import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Code2,
  Copy,
  Database,
  Download,
  FileCode2,
  Play,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  XCircle,
} from 'lucide-react';
import {
  CODE_VERIFIER_PRESETS,
  CodeTargetLanguage,
  StaticCodeVerificationResult,
  SynthesizedCodeArtifact,
} from '../engine/codeSynthesizer';
import { TestRunnerResult } from '../engine/tools';

interface CodeStudioTabProps {
  target: CodeTargetLanguage;
  onTargetChange: (target: CodeTargetLanguage) => void;
  artifact: SynthesizedCodeArtifact | null;
  testResult: TestRunnerResult | null;
  staticVerifyResult: StaticCodeVerificationResult | null;
  factCount: number;
  activeRuleCount: number;
  onCompileFromKB: (target: CodeTargetLanguage) => Promise<void>;
  onRunGeneratedTests: () => Promise<void>;
  onVerifyCodeSnippet: (snippet: string) => Promise<void>;
  onSeedDemoKB: () => Promise<void>;
}

const KEYWORD_PATTERN =
  /\b(export|import|from|interface|class|extends|type|readonly|private|public|const|let|return|if|else|for|of|new|throw|break|continue|function|def|pass|in|not|and|or|True|False|assert|raise|CREATE|TABLE|VIEW|TRIGGER|BEFORE|INSERT|INTO|VALUES|SELECT|FROM|WHERE|JOIN|ON|UNION|WITH|RECURSIVE|DISTINCT|GROUP|BY|CHECK|EXISTS|PRIMARY|KEY|REFERENCES|NOT|NULL|UNIQUE|TEXT|BEGIN|END|AS|IF|RAISE|ABORT|test)\b/g;

function highlightCodeLine(line: string, lang: CodeTargetLanguage) {
  const trimmed = line.trim();
  if (
    (lang === 'typescript' && (trimmed.startsWith('//') || trimmed.startsWith('/*') || trimmed.startsWith('*'))) ||
    (lang === 'python' && (trimmed.startsWith('#') || trimmed.startsWith('"""'))) ||
    (lang === 'sql' && trimmed.startsWith('--'))
  ) {
    return <span className="text-slate-400 italic">{line}</span>;
  }

  // Deterministic lightweight token split for strings and keywords
  const parts: Array<{ text: string; kind: 'plain' | 'string' | 'keyword' }> = [];
  const strRegex = /('(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|`(?:\\.|[^`\\])*`)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = strRegex.exec(line)) !== null) {
    if (match.index > lastIndex) {
      pushKeywordSegments(line.slice(lastIndex, match.index), parts);
    }
    parts.push({ text: match[0], kind: 'string' });
    lastIndex = match.index + match[0].length;
  }
  if (lastIndex < line.length) {
    pushKeywordSegments(line.slice(lastIndex), parts);
  }

  return parts.map((seg, i) => {
    if (seg.kind === 'string') {
      return (
        <span key={i} className="text-emerald-300">
          {seg.text}
        </span>
      );
    }
    if (seg.kind === 'keyword') {
      return (
        <span key={i} className="font-semibold text-sky-300">
          {seg.text}
        </span>
      );
    }
    return <span key={i}>{seg.text}</span>;
  });
}

function pushKeywordSegments(
  chunk: string,
  out: Array<{ text: string; kind: 'plain' | 'string' | 'keyword' }>
) {
  let idx = 0;
  KEYWORD_PATTERN.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = KEYWORD_PATTERN.exec(chunk)) !== null) {
    if (m.index > idx) {
      out.push({ text: chunk.slice(idx, m.index), kind: 'plain' });
    }
    out.push({ text: m[0], kind: 'keyword' });
    idx = m.index + m[0].length;
  }
  if (idx < chunk.length) {
    out.push({ text: chunk.slice(idx), kind: 'plain' });
  }
}

export function CodeStudioTab({
  target,
  onTargetChange,
  artifact,
  testResult,
  staticVerifyResult,
  factCount,
  activeRuleCount,
  onCompileFromKB,
  onRunGeneratedTests,
  onVerifyCodeSnippet,
  onSeedDemoKB,
}: CodeStudioTabProps) {
  const [viewMode, setViewMode] = useState<'module' | 'tests'>('module');
  const [astExpanded, setAstExpanded] = useState(false);
  const [copied, setCopied] = useState(false);
  const [busyCompile, setBusyCompile] = useState(false);
  const [busyTests, setBusyTests] = useState(false);
  const [busyVerify, setBusyVerify] = useState(false);
  const [snippet, setSnippet] = useState<string>(CODE_VERIFIER_PRESETS[1].snippet);

  const displayedCode = useMemo(() => {
    if (!artifact) return '';
    return viewMode === 'module' ? artifact.code : artifact.testCode;
  }, [artifact, viewMode]);

  const codeLines = useMemo(() => displayedCode.split('\n'), [displayedCode]);

  const handleTargetClick = async (nextTarget: CodeTargetLanguage) => {
    onTargetChange(nextTarget);
    setBusyCompile(true);
    try {
      await onCompileFromKB(nextTarget);
    } finally {
      setBusyCompile(false);
    }
  };

  const handleCompile = async () => {
    setBusyCompile(true);
    try {
      await onCompileFromKB(target);
    } finally {
      setBusyCompile(false);
    }
  };

  const handleRunTests = async () => {
    setBusyTests(true);
    try {
      await onRunGeneratedTests();
    } finally {
      setBusyTests(false);
    }
  };

  const handleVerify = async (codeToCheck?: string) => {
    const activeSnippet = codeToCheck ?? snippet;
    if (!activeSnippet.trim()) return;
    setBusyVerify(true);
    try {
      await onVerifyCodeSnippet(activeSnippet);
    } finally {
      setBusyVerify(false);
    }
  };

  const handleCopy = async () => {
    if (!displayedCode) return;
    try {
      await navigator.clipboard.writeText(displayedCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API may be restricted in headless contexts
    }
  };

  const handleDownload = () => {
    if (!artifact) return;
    const filename = viewMode === 'module' ? artifact.filename : artifact.testFilename;
    const blob = new Blob([displayedCode], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <section
      id="panel-code"
      role="tabpanel"
      aria-labelledby="tab-code"
      className="space-y-5"
    >
      {/* Top Workbench Action Bar */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5 dark:border-slate-800 dark:bg-slate-900/70">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-lg font-bold tracking-tight text-slate-900 sm:text-xl dark:text-slate-50">
              Deterministic Code Studio (AST)
            </h1>
            <p className="mt-0.5 text-xs text-slate-600 sm:text-sm dark:text-slate-400">
              Compile the live Classical Arabic Knowledge Base ({factCount} facts · {activeRuleCount} active rules) into strict TypeScript, Python, or SQL via AST traversal, execute synthesized sandbox tests, and statically verify external code against the Arabic core.
            </p>
          </div>

          {factCount < 2 && (
            <button
              type="button"
              onClick={() => void onSeedDemoKB()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-700 transition-colors hover:bg-blue-100 dark:border-blue-800 dark:bg-blue-950/60 dark:text-blue-300 dark:hover:bg-blue-900/60"
            >
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              Seed Full Demo KB (7 Facts)
            </button>
          )}
        </div>

        {/* Target Selector + Action Controls */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3.5 dark:border-slate-800">
          {/* Target Language Segmented Selector */}
          <div
            role="group"
            aria-label="Target Language"
            className="inline-flex flex-wrap rounded-lg border border-slate-200 bg-slate-50 p-1 dark:border-slate-700 dark:bg-slate-950"
          >
            {(
              [
                { id: 'typescript', label: 'TypeScript' },
                { id: 'python', label: 'Python' },
                { id: 'sql', label: 'SQL' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => void handleTargetClick(opt.id)}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                  target === opt.id
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-950 dark:text-slate-300 dark:hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Primary Actions */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busyCompile}
              onClick={() => void handleCompile()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-50"
            >
              <Code2 className="h-3.5 w-3.5" aria-hidden="true" />
              {busyCompile ? 'Compiling…' : 'Compile from Live KB'}
            </button>

            <button
              type="button"
              disabled={busyTests}
              onClick={() => void handleRunTests()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-emerald-700 disabled:opacity-50"
            >
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
              {busyTests ? 'Running…' : 'Run Generated Tests'}
            </button>

            <button
              type="button"
              disabled={!artifact}
              onClick={() => void handleCopy()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-950 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 dark:hover:text-white"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? 'Copied' : 'Copy'}
            </button>

            <button
              type="button"
              disabled={!artifact}
              onClick={handleDownload}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-950 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 dark:hover:text-white"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Download File
            </button>
          </div>
        </div>
      </div>

      {/* Split-Pane Workbench: Left = Generated Code + AST + Live Tests | Right = Reverse Static Verifier */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left/Main Pane (7 cols) */}
        <div className="space-y-4 lg:col-span-7">
          {/* Code Output Panel */}
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900/70">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-2.5 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <FileCode2 className="h-4 w-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
                <span className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
                  {artifact
                    ? viewMode === 'module'
                      ? artifact.filename
                      : artifact.testFilename
                    : 'Not compiled yet'}
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setViewMode('module')}
                  className={`rounded px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                    viewMode === 'module'
                      ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-950'
                      : 'text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'
                  }`}
                >
                  Generated Module
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('tests')}
                  className={`rounded px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                    viewMode === 'tests'
                      ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-950'
                      : 'text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'
                  }`}
                >
                  Unit Tests ({artifact?.ast.tests.length ?? 0})
                </button>
              </div>
            </div>

            {artifact ? (
              <>
                <div className="max-h-[390px] overflow-auto bg-[#0F172A] p-4 font-mono text-xs leading-relaxed text-slate-100">
                  <table className="w-full border-collapse">
                    <tbody>
                      {codeLines.map((line, idx) => (
                        <tr key={idx}>
                          <td className="w-9 select-none pr-3 text-right align-top text-[11px] text-slate-500">
                            {idx + 1}
                          </td>
                          <td className="whitespace-pre align-top">
                            {highlightCodeLine(
                              line,
                              viewMode === 'tests' ? 'typescript' : artifact.target
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Artifact SHA-256 Proof Footer */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-4 py-2 text-[11px] dark:border-slate-800 dark:bg-slate-950/60">
                  <div className="flex items-center gap-1.5 font-mono text-emerald-700 dark:text-emerald-400">
                    <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>Artifact SHA-256: {artifact.proofHash.slice(0, 20)}…</span>
                  </div>
                  <div className="font-mono text-slate-500 dark:text-slate-400">
                    {artifact.parentFactHashes.length} parent KB seals · {artifact.generatedMs.toFixed(2)} ms
                  </div>
                </div>
              </>
            ) : (
              <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                Click <strong className="text-slate-800 dark:text-slate-200">Compile from Live KB</strong> to generate a cryptographic AST artifact.
              </div>
            )}
          </div>

          {/* Collapsible AST Inspector (JSON) */}
          <div className="rounded-xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900/70">
            <button
              type="button"
              onClick={() => setAstExpanded((prev) => !prev)}
              className="flex w-full items-center justify-between px-4 py-3 text-left text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 dark:text-slate-100 dark:hover:bg-slate-800/60"
            >
              <span className="flex items-center gap-2">
                {astExpanded ? (
                  <ChevronDown className="h-4 w-4 text-slate-500" />
                ) : (
                  <ChevronRight className="h-4 w-4 text-slate-500" />
                )}
                <Database className="h-4 w-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
                AST Inspector (JSON)
              </span>
              {artifact && (
                <span className="font-mono text-[11px] font-normal text-slate-500 dark:text-slate-400">
                  {artifact.ast.types.length} types · {artifact.ast.facts.length} facts · {artifact.ast.rules.length} rules · {artifact.ast.guards.length} guards
                </span>
              )}
            </button>

            {astExpanded && artifact && (
              <div className="border-t border-slate-200 bg-slate-950 p-4 dark:border-slate-800">
                <pre className="max-h-72 overflow-auto font-mono text-[11px] leading-relaxed text-slate-200">
                  {JSON.stringify(artifact.ast, null, 2)}
                </pre>
              </div>
            )}
          </div>

          {/* Live Test Runner Output Panel */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900/70">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Play className="h-4 w-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                <h2 className="text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-slate-100">
                  Live Sandbox Test Runner Output
                </h2>
              </div>
              {testResult && (
                <span
                  className={`font-mono text-xs font-bold ${
                    testResult.ok
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {testResult.passed}/{testResult.total} PASSED · {testResult.durationMs.toFixed(2)} ms
                </span>
              )}
            </div>

            {testResult ? (
              <div className="mt-3 space-y-3">
                <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-[10px] uppercase tracking-wider text-slate-500 dark:bg-slate-950 dark:text-slate-400">
                      <tr>
                        <th className="px-3 py-2">Status</th>
                        <th className="px-3 py-2">Assertion</th>
                        <th className="px-3 py-2">Category</th>
                        <th className="px-3 py-2 text-right">Time</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {testResult.cases.map((tc, i) => (
                        <tr key={i} className="bg-white dark:bg-slate-900/60">
                          <td className="px-3 py-2">
                            {tc.passed ? (
                              <span className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                PASS
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-rose-600 dark:text-rose-400">
                                <XCircle className="h-3.5 w-3.5" />
                                FAIL
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2 font-medium text-slate-800 dark:text-slate-200">
                            <div>{tc.name}</div>
                            {tc.error && (
                              <div className="mt-0.5 font-mono text-[11px] text-rose-600 dark:text-rose-400">
                                {tc.error}
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-2 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                            {tc.category}
                          </td>
                          <td className="px-3 py-2 text-right font-mono text-[11px] text-slate-500 dark:text-slate-400">
                            {tc.durationMs.toFixed(2)} ms
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="rounded-lg border border-emerald-200/80 bg-emerald-50/60 px-3 py-2 font-mono text-[11px] text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-300">
                  Sandbox Run SHA-256 Seal: <span className="break-all">{testResult.proofHash}</span>
                </div>
              </div>
            ) : (
              <p className="mt-2.5 text-xs text-slate-500 dark:text-slate-400">
                Click <strong className="text-slate-800 dark:text-slate-200">Run Generated Tests</strong> to execute synthesized entailment, transitive inheritance, and contradiction guard assertions inside the isolated sandbox.
              </p>
            )}
          </div>
        </div>

        {/* Right Pane (5 cols): Reverse Static Code Verifier */}
        <div className="space-y-4 lg:col-span-5">
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900/70">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-50">
                Static Code Verifier (Reverse Arabic IR)
              </h2>
            </div>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
              Paste TypeScript or Python classes, assertions, or Horn rules. Mīzān compiles each line into Classical Arabic IR and checks it against the live Knowledge Base &amp; Cycle/Contradiction Gatekeeper.
            </p>

            {/* Preset Snippets */}
            <div className="mt-3 flex flex-wrap gap-1.5">
              {CODE_VERIFIER_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => {
                    setSnippet(preset.snippet);
                    void handleVerify(preset.snippet);
                  }}
                  className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-950 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 dark:hover:text-white"
                >
                  {preset.label}
                </button>
              ))}
            </div>

            <textarea
              rows={5}
              value={snippet}
              onChange={(e) => setSnippet(e.target.value)}
              aria-label="Code snippet to verify against Arabic core"
              placeholder="e.g. class Student extends Human {} or assert(!struck(Musa, Isa));"
              className="mt-3 w-full rounded-lg border border-slate-300 bg-slate-950 p-3 font-mono text-xs leading-relaxed text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/30 dark:border-slate-700"
            />

            <button
              type="button"
              disabled={busyVerify || !snippet.trim()}
              onClick={() => void handleVerify()}
              className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-slate-800 disabled:opacity-50 dark:bg-blue-600 dark:hover:bg-blue-500"
            >
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              {busyVerify ? 'Verifying…' : 'Verify Against Arabic Core'}
            </button>

            {/* Verification Verdict & Diagnostics */}
            {staticVerifyResult && (
              <div className="mt-4 space-y-3 border-t border-slate-200 pt-4 dark:border-slate-800">
                <div
                  className={`flex items-start gap-2.5 rounded-lg border p-3 ${
                    staticVerifyResult.overallStatus === 'VERIFIED'
                      ? 'border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200'
                      : staticVerifyResult.overallStatus === 'CONFLICT_HALT'
                        ? 'border-rose-300 bg-rose-50 text-rose-900 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-200'
                        : 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200'
                  }`}
                >
                  {staticVerifyResult.overallStatus === 'VERIFIED' ? (
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                  ) : staticVerifyResult.overallStatus === 'CONFLICT_HALT' ? (
                    <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
                  ) : (
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="font-mono text-xs font-bold">
                      {staticVerifyResult.overallStatus === 'VERIFIED'
                        ? 'VERIFIED (Consistent)'
                        : staticVerifyResult.overallStatus === 'CONFLICT_HALT'
                          ? 'CONFLICT HALT'
                          : 'SYNTAX HALT'}
                    </div>
                    <div className="mt-0.5 text-[11px] opacity-90">
                      {staticVerifyResult.verifiedCount} verified · {staticVerifyResult.conflictCount} conflicts ·{' '}
                      {staticVerifyResult.durationMs.toFixed(2)} ms
                    </div>
                  </div>
                </div>

                {/* Per-line checks */}
                <div className="space-y-2.5">
                  {staticVerifyResult.checks.map((chk, idx) => (
                    <div
                      key={idx}
                      className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 text-xs dark:border-slate-800 dark:bg-slate-950/60"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                          Line {chk.lineNumber} · {chk.kind}
                        </span>
                        <span
                          className={`font-mono text-[10px] font-bold ${
                            chk.status === 'VERIFIED'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : chk.status === 'CONFLICT_HALT'
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-amber-600 dark:text-amber-400'
                          }`}
                        >
                          {chk.status}
                        </span>
                      </div>

                      <div className="mt-1.5 rounded bg-slate-900 px-2.5 py-1 font-mono text-[11px] text-slate-100">
                        {chk.sourceLine}
                      </div>

                      {chk.arabicIR && (
                        <div className="mt-2 flex items-center justify-between gap-2 rounded border border-slate-200 bg-white px-2.5 py-1.5 dark:border-slate-800 dark:bg-slate-900">
                          <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                            Arabic IR
                          </span>
                          <span dir="rtl" className="font-arabic text-base text-slate-900 dark:text-slate-100">
                            {chk.arabicIR}
                          </span>
                        </div>
                      )}

                      <p className="mt-2 text-[11px] leading-relaxed text-slate-700 dark:text-slate-300">
                        {chk.detail}
                      </p>

                      {chk.conflictingFactId && (
                        <div className="mt-2 rounded border border-rose-200 bg-rose-50/70 p-2 font-mono text-[11px] text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
                          <div>
                            Conflicting KB Fact: <strong>{chk.conflictingFactId}</strong>{' '}
                            {chk.conflictingSentence && (
                              <span dir="rtl" className="font-arabic text-sm">
                                ({chk.conflictingSentence})
                              </span>
                            )}
                          </div>
                          {chk.conflictingProofHash && (
                            <div className="mt-0.5 break-all text-[10px] opacity-90">
                              SHA-256: {chk.conflictingProofHash}
                            </div>
                          )}
                        </div>
                      )}

                      {chk.cyclePath && chk.cyclePath.length > 0 && (
                        <div className="mt-2 rounded border border-rose-200 bg-rose-50/70 p-2 font-mono text-[11px] text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
                          Cycle Path: {chk.cyclePath.join(' → ')}
                        </div>
                      )}
                    </div>
                  ))}
                </div>

                <div className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                  Audit SHA-256: {staticVerifyResult.proofHash.slice(0, 24)}…
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
