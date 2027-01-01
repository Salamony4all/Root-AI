import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileCode2,
  FolderOpen,
  Loader2,
  Play,
  XCircle,
} from 'lucide-react';
import { mizanApiFetch } from '../engine/apiSession';
import { createZipArchive } from '../engine/craftSynthesizers';
import type { CompiledSpec } from '../engine/specCompiler';
import type { AdaptedRepo, CompiledSystem, EmittedFile } from '../engine/systemCompiler';

export interface LiveVerifyResult {
  ok: boolean;
  verified: boolean;
  stage: 'validation' | 'audit' | 'compile' | 'test' | 'complete';
  passed: number;
  failed: number;
  total: number;
  durationMs: number;
  fileCount: number;
  tests: Array<{ name: string; ok: boolean }>;
  compilerErrors?: string;
  error?: string;
}

interface MizanProjectWorkbenchProps {
  seed: string;
  systemCode?: CompiledSystem | null;
  specCode?: CompiledSpec | null;
  adaptedRepo?: AdaptedRepo | null;
  adaptSource?: { existingFiles: EmittedFile[]; rulesSpec: string } | null;
  onLiveVerifyChange?: (result: LiveVerifyResult | null) => void;
  externalVerifyResult?: LiveVerifyResult | null;
}

interface DirectoryGroup {
  dir: string;
  files: EmittedFile[];
}

function groupFilesByDirectory(files: EmittedFile[]): DirectoryGroup[] {
  const map = new Map<string, EmittedFile[]>();
  for (const file of files) {
    const slash = file.path.lastIndexOf('/');
    const dir = slash === -1 ? 'root' : file.path.slice(0, slash);
    const list = map.get(dir) ?? [];
    list.push(file);
    map.set(dir, list);
  }
  const order = ['ir', 'domain', 'actions', 'policies', 'prisma', 'targets/db', 'targets/api', 'tests', 'root'];
  return [...map.entries()]
    .sort(([a], [b]) => {
      const ia = order.indexOf(a);
      const ib = order.indexOf(b);
      if (ia !== -1 && ib !== -1) return ia - ib;
      if (ia !== -1) return -1;
      if (ib !== -1) return 1;
      return a.localeCompare(b);
    })
    .map(([dir, list]) => ({ dir, files: list }));
}

function triggerZipDownload(files: EmittedFile[], archiveName: string) {
  const encoder = new TextEncoder();
  const bytes = createZipArchive(
    files.map((f) => ({ name: f.path, bytes: encoder.encode(f.content) }))
  );
  const blob = new Blob([bytes.buffer as ArrayBuffer], { type: 'application/zip' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = archiveName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function MizanProjectWorkbench({
  seed,
  systemCode,
  specCode,
  adaptedRepo,
  adaptSource,
  onLiveVerifyChange,
  externalVerifyResult,
}: MizanProjectWorkbenchProps) {
  const files: EmittedFile[] = useMemo(() => {
    if (adaptedRepo) return adaptedRepo.files;
    if (systemCode) return systemCode.files;
    if (specCode) {
      return [
        { path: 'spec.ts', content: specCode.code },
        { path: 'spec.test.ts', content: specCode.tests },
      ];
    }
    return [];
  }, [adaptedRepo, systemCode, specCode]);

  const groups = useMemo(() => groupFilesByDirectory(files), [files]);
  const [selectedPath, setSelectedPath] = useState<string>(() => {
    const preferred =
      files.find((f) => f.path.startsWith('actions/') && f.path !== 'actions/index.ts') ??
      files.find((f) => f.path.startsWith('domain/')) ??
      files[0];
    return preferred?.path ?? '';
  });
  const [copiedPath, setCopiedPath] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [verifyResult, setVerifyResult] = useState<LiveVerifyResult | null>(null);
  const [showAllTests, setShowAllTests] = useState(false);
  // Header run button (VerifierPacketCard) feeds its result here so the
  // drawer shows the same executed test list.
  useEffect(() => {
    if (externalVerifyResult) setVerifyResult(externalVerifyResult);
  }, [externalVerifyResult]);

  const activeFile = files.find((f) => f.path === selectedPath) ?? files[0] ?? null;
  const audit = adaptedRepo?.audit ?? systemCode?.audit ?? specCode?.audit ?? null;
  const ir = adaptedRepo?.ir ?? systemCode?.ir ?? null;
  const entityCount = ir ? ir.entities.length : specCode?.ir ? 1 : 0;
  const actionCount = ir ? ir.actions.length : specCode?.ir?.actions.length ?? 0;
  const invariants = ir?.invariants ?? [];
  const safety = adaptedRepo?.safety ?? systemCode?.safety ?? null;
  const hasContradictions = (audit?.contradictions.length ?? 0) > 0;
  const conflictSet = useMemo(
    () => new Set(adaptedRepo?.conflicts ?? []),
    [adaptedRepo]
  );

  const handleCopyActiveFile = () => {
    if (!activeFile) return;
    void navigator.clipboard?.writeText(activeFile.content).catch(() => {});
    setCopiedPath(activeFile.path);
    window.setTimeout(() => {
      setCopiedPath((prev) => (prev === activeFile.path ? null : prev));
    }, 1500);
  };

  const handleRunLiveVerification = async () => {
    if (verifying) return;
    setVerifying(true);
    try {
      const payload = adaptSource
        ? { kind: 'adapt', existingFiles: adaptSource.existingFiles, rulesSpec: adaptSource.rulesSpec }
        : systemCode
          ? { kind: 'system', spec: seed }
          : { kind: 'spec', spec: seed };

      const res = await mizanApiFetch('/api/mizan/verify-system', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as LiveVerifyResult;
      setVerifyResult(data);
      onLiveVerifyChange?.(data);
    } catch (err) {
      const failed: LiveVerifyResult = {
        ok: false,
        verified: false,
        stage: 'validation',
        passed: 0,
        failed: 0,
        total: 0,
        durationMs: 0,
        fileCount: files.length,
        tests: [],
        error: err instanceof Error ? err.message : 'Unable to reach verification server.',
      };
      setVerifyResult(failed);
      onLiveVerifyChange?.(failed);
    } finally {
      setVerifying(false);
    }
  };

  const lineCount = activeFile ? activeFile.content.split('\n').length : 0;

  return (
    <div className="space-y-3 text-xs text-slate-600 dark:text-slate-300">
      {/* Unboxed Audit & Algebraic Summary */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 pb-2.5 dark:border-slate-800">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
          <span className="font-medium text-slate-800 dark:text-slate-200">
            {entityCount} {entityCount === 1 ? 'entity' : 'entities'}
          </span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums">
            {actionCount} {actionCount === 1 ? 'action' : 'actions'}
          </span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums">{files.length} files</span>
          <span aria-hidden="true">·</span>
          <span
            className={
              hasContradictions
                ? 'font-medium text-rose-700 dark:text-rose-400'
                : 'text-slate-600 dark:text-slate-300'
            }
          >
            {audit?.contradictions.length ?? 0} contradictions
          </span>
          {adaptedRepo && adaptedRepo.ingested.length > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span>Ingested {adaptedRepo.ingested.join(', ')}</span>
            </>
          )}
        </div>

        {/* Primary & Secondary Actions */}
        <div className="flex shrink-0 items-center gap-2">
          {files.length > 0 && (
            <button
              type="button"
              onClick={() =>
                triggerZipDownload(
                  files,
                  adaptedRepo ? 'mizan-adapted-repo.zip' : 'mizan-generated-system.zip'
                )
              }
              className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Download className="h-3.5 w-3.5 shrink-0" />
              <span>Download .zip</span>
            </button>
          )}
          <button
            type="button"
            disabled={verifying || files.length === 0 || hasContradictions}
            onClick={() => void handleRunLiveVerification()}
            className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-slate-900 px-3 text-xs font-medium text-white transition-colors hover:bg-slate-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-white"
          >
            {verifying ? (
              <>
                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
                <span>Compiling & testing…</span>
              </>
            ) : (
              <>
                <Play className="h-3.5 w-3.5 shrink-0" />
                <span>Run live verification</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Audit Findings / Invariants */}
      {audit && audit.contradictions.length > 0 && (
        <div className="space-y-1 rounded-lg border border-rose-200/80 bg-rose-50/70 px-3 py-2 text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-300">
          <div className="font-medium">Pre-code audit contradictions</div>
          <ul className="list-disc space-y-0.5 ps-4">
            {audit.contradictions.map((c, idx) => (
              <li key={`${c.rule}-${idx}`}>
                <span className="font-mono text-[11px]">{c.rule}</span>: {c.detail}
              </li>
            ))}
          </ul>
        </div>
      )}

      {invariants.length > 0 && (
        <div className="text-xs text-slate-600 dark:text-slate-300">
          <span className="font-medium text-slate-800 dark:text-slate-100">Derived invariants: </span>
          {invariants.map((inv) => inv.detail).join(' · ')}
        </div>
      )}

      {safety && (
        <div className="space-y-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-200">
          <div className="font-medium">
            Reachability prover — {safety.counterexample
              ? `${safety.counterexample.depth}-step ${safety.counterexample.kind} counterexample (${safety.counterexample.rule})`
              : `no counterexample up to depth ${safety.provedSafeUpToDepth}`}
            {' '}· {safety.exploredStates} states · unverified — you verify
          </div>
          {safety.counterexample && (
            <div className="font-mono text-[11px]">
              {safety.counterexample.steps.map((st) => st.action).join(' → ')}
              {' — '}{safety.counterexample.detail}
            </div>
          )}
          {safety.repair && (
            <div>Algebraic repair: add precondition <span className="font-mono text-[11px]">{safety.repair.guard}</span> to {safety.repair.action}
              {' '}(eliminates: {String(safety.repair.eliminatesCounterexample)}, keeps valid states: {String(safety.repair.keepsValidStatesReachable)})</div>
          )}
          <div dir="rtl" lang="ar" className="text-right">{safety.certificate.arabic.join(' · ')}</div>
        </div>
      )}

      {adaptedRepo && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
          <span className="tabular-nums">Added {adaptedRepo.added.length}</span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums">Kept {adaptedRepo.kept.length}</span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums">
            Merge proposals (.mizan-new): {adaptedRepo.conflicts.length}
          </span>
        </div>
      )}

      {/* Real Execution Result (only appears after user clicks Run live verification) */}
      {verifyResult && (
        <div
          role="status"
          className={`space-y-2 rounded-lg border px-3 py-2.5 ${
            verifyResult.verified
              ? 'border-emerald-200 bg-emerald-50/70 text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200'
              : 'border-rose-200 bg-rose-50/70 text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-medium">
              {verifyResult.verified ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <XCircle className="h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
              )}
              <span>
                {verifyResult.verified
                  ? `Verified — tsc --strict compiled & ${verifyResult.passed}/${verifyResult.total} tests passed`
                  : verifyResult.error || `Failed at ${verifyResult.stage} stage`}
              </span>
            </div>
            <span className="font-mono text-[11px] tabular-nums opacity-80">
              {verifyResult.durationMs} ms
            </span>
          </div>

          {verifyResult.compilerErrors && (
            <pre className="max-h-40 overflow-auto rounded bg-slate-950 p-2 font-mono text-[11px] text-rose-200">
              {verifyResult.compilerErrors}
            </pre>
          )}

          {verifyResult.tests.length > 0 && (
            <div className="space-y-1">
              <button
                type="button"
                onClick={() => setShowAllTests((prev) => !prev)}
                className="text-[11px] font-medium underline underline-offset-2 opacity-80 hover:opacity-100"
              >
                {showAllTests
                  ? 'Hide test cases'
                  : `Show all ${verifyResult.tests.length} executed test cases`}
              </button>
              {showAllTests && (
                <ul className="max-h-44 space-y-0.5 overflow-auto font-mono text-[11px]">
                  {verifyResult.tests.map((t, idx) => (
                    <li key={`${t.name}-${idx}`} className="flex items-baseline gap-1.5">
                      <span>{t.ok ? 'PASS' : 'FAIL'}</span>
                      <span className="truncate">{t.name}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      )}

      {/* Split-Pane Folder Structure Explorer + Code Viewer */}
      {files.length > 0 && (
        <div className="grid grid-cols-1 overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-950/60 md:grid-cols-[220px_1fr]">
          {/* Left Pane: Directory-Grouped File Tree */}
          <nav
            aria-label="Generated project files"
            className="max-h-80 overflow-y-auto border-b border-slate-200 bg-slate-50/70 p-2 md:border-b-0 md:border-r dark:border-slate-800 dark:bg-slate-900/50"
          >
            <div className="space-y-2.5">
              {groups.map((group) => (
                <div key={group.dir} className="space-y-0.5">
                  <div className="flex items-center gap-1.5 px-1.5 py-0.5 font-mono text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    <FolderOpen className="h-3 w-3 shrink-0" />
                    <span className="truncate">{group.dir}</span>
                  </div>
                  {group.files.map((file) => {
                    const isSelected = activeFile?.path === file.path;
                    const baseName = file.path.includes('/')
                      ? file.path.slice(file.path.lastIndexOf('/') + 1)
                      : file.path;
                    const isProposal = file.path.endsWith('.mizan-new');
                    const isConflicted = conflictSet.has(file.path);
                    return (
                      <button
                        key={file.path}
                        type="button"
                        aria-pressed={isSelected}
                        title={file.path}
                        onClick={() => setSelectedPath(file.path)}
                        className={`flex w-full items-center justify-between gap-1.5 rounded-md px-2 py-1.5 text-left font-mono text-[11px] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 ${
                          isSelected
                            ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-950'
                            : 'text-slate-700 hover:bg-slate-200/70 dark:text-slate-300 dark:hover:bg-slate-800/80'
                        }`}
                      >
                        <span className="flex min-w-0 items-center gap-1.5">
                          <FileCode2 className="h-3 w-3 shrink-0 opacity-70" />
                          <span className="truncate">{baseName}</span>
                        </span>
                        {isProposal && (
                          <span className="shrink-0 text-[10px] opacity-80">new</span>
                        )}
                        {!isProposal && isConflicted && (
                          <span className="shrink-0 text-[10px] opacity-80">kept</span>
                        )}
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
          </nav>

          {/* Right Pane: Active File Viewer */}
          <div className="flex min-w-0 flex-col">
            <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-3 py-1.5 font-mono text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
              <span className="truncate font-medium text-slate-700 dark:text-slate-200">
                {activeFile?.path ?? 'No file selected'}
              </span>
              <div className="flex shrink-0 items-center gap-3">
                <span className="tabular-nums">{lineCount} lines</span>
                <button
                  type="button"
                  onClick={handleCopyActiveFile}
                  className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-slate-600 transition-colors hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
                >
                  {copiedPath === activeFile?.path ? (
                    <>
                      <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" />
                      <span>Copy file</span>
                    </>
                  )}
                </button>
              </div>
            </div>
            <pre className="max-h-72 flex-1 overflow-auto p-3 font-mono text-[11px] leading-relaxed text-slate-800 dark:text-slate-200">
              <code>{activeFile?.content ?? ''}</code>
            </pre>
          </div>
        </div>
      )}

      {audit && audit.questions.length > 0 && (
        <div className="text-xs text-slate-500 dark:text-slate-400">
          <span className="font-medium text-slate-700 dark:text-slate-300">Open questions: </span>
          {audit.questions.join(' ')}
        </div>
      )}
    </div>
  );
}
