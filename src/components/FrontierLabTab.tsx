import { Fragment, useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Download,
  Play,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import {
  BENCHMARK_CATEGORY_LABELS,
  BenchmarkCategory,
  FrontierBenchmarkSuiteResult,
  runFrontierBenchmarkSuite,
} from '../engine/frontierBenchmark';
import {
  CspSolveResult,
  ExactMathResult,
  MultiHopStressResult,
  PRESET_CSP_PROBLEMS,
  runDeepMultiHopStressTest,
  runExactMathSolver,
  solveCspProblem,
} from '../engine/frontierSolver';

const MATH_PRESETS: ReadonlyArray<{ label: string; expr: string }> = [
  { label: '50!', expr: '50!' },
  { label: '2^256 - 1', expr: '2^256 - 1' },
  {
    label: '40×40-digit product',
    expr: '9876543210987654321098765432109876543210 * 1234567890123456789012345678901234567890',
  },
  { label: 'Exact fraction identity', expr: '(1/7 + 3/14 + 9/14) - 1' },
];

export function FrontierLabTab() {
  // 1. Benchmark Suite state
  const [suite, setSuite] = useState<FrontierBenchmarkSuiteResult | null>(null);
  const [runningSuite, setRunningSuite] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | BenchmarkCategory>('ALL');
  const [expandedCaseId, setExpandedCaseId] = useState<string | null>(null);

  // 2. Scale Stress-Test state
  const [chainDepth, setChainDepth] = useState<number>(100);
  const [distractorCount, setDistractorCount] = useState<number>(200);
  const [relation, setRelation] = useState<'IN' | 'IS_A'>('IN');
  const [injectContradiction, setInjectContradiction] = useState<boolean>(false);
  const [stressResult, setStressResult] = useState<MultiHopStressResult | null>(null);
  const [runningStress, setRunningStress] = useState(false);

  // 3. Exact Arithmetic state
  const [mathExpr, setMathExpr] = useState<string>(MATH_PRESETS[0].expr);
  const [mathResult, setMathResult] = useState<ExactMathResult | null>(null);

  // 4. CSP Solver state
  const [selectedCspId, setSelectedCspId] = useState<string>(PRESET_CSP_PROBLEMS[0].id);
  const [cspResult, setCspResult] = useState<CspSolveResult | null>(null);

  const handleRunSuite = useCallback(async () => {
    setRunningSuite(true);
    try {
      const next = await runFrontierBenchmarkSuite();
      setSuite(next);
    } finally {
      setRunningSuite(false);
    }
  }, []);

  const handleRunStress = useCallback(
    async (overrides?: {
      chainDepth?: number;
      distractorCount?: number;
      relation?: 'IN' | 'IS_A';
      injectContradiction?: boolean;
    }) => {
      setRunningStress(true);
      try {
        const res = await runDeepMultiHopStressTest({
          chainDepth: overrides?.chainDepth ?? chainDepth,
          distractorCount: overrides?.distractorCount ?? distractorCount,
          relation: overrides?.relation ?? relation,
          injectContradiction: overrides?.injectContradiction ?? injectContradiction,
        });
        setStressResult(res);
      } finally {
        setRunningStress(false);
      }
    },
    [chainDepth, distractorCount, injectContradiction, relation]
  );

  const handleRunMath = useCallback(async (expr: string) => {
    const res = await runExactMathSolver(expr);
    setMathResult(res);
  }, []);

  const handleRunCsp = useCallback(async (problemId: string) => {
    const problem =
      PRESET_CSP_PROBLEMS.find((p) => p.id === problemId) ?? PRESET_CSP_PROBLEMS[0];
    setSelectedCspId(problem.id);
    const res = await solveCspProblem(problem);
    setCspResult(res);
  }, []);

  useEffect(() => {
    void handleRunSuite();
    void handleRunStress({
      chainDepth: 100,
      distractorCount: 200,
      relation: 'IN',
      injectContradiction: false,
    });
    void handleRunMath(MATH_PRESETS[0].expr);
    void handleRunCsp(PRESET_CSP_PROBLEMS[0].id);
    // Run deterministic initial benchmarks once on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleExportProofBundle = () => {
    if (!suite) return;
    const blob = new Blob([JSON.stringify(suite, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `mizan-frontier-proof-${suite.bundleSha256.slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const visibleCases = suite
    ? categoryFilter === 'ALL'
      ? suite.cases
      : suite.cases.filter((c) => c.category === categoryFilter)
    : [];

  const selectedCspProblem =
    PRESET_CSP_PROBLEMS.find((p) => p.id === selectedCspId) ?? PRESET_CSP_PROBLEMS[0];

  return (
    <section
      id="panel-frontier"
      role="tabpanel"
      aria-labelledby="tab-frontier"
      className="space-y-8"
    >
      {/* Section 1: Live Frontier Verification Suite */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 dark:border-slate-800 dark:bg-slate-900/70">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 max-w-2xl">
            <h1 className="text-balance text-xl font-bold tracking-tight text-slate-900 sm:text-2xl dark:text-slate-50">
              Frontier Verification Lab
            </h1>
            <p className="mt-1 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
              Live CPU-local proofs across tasks where probabilistic frontier LLMs structurally fail: deep multi-hop chains, 80-digit exact math, complete CSP/UNSAT refutation, Classical Arabic syntax traps, and cryptographic tamper auditing.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={runningSuite}
              onClick={() => void handleRunSuite()}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap sm:px-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-slate-900"
            >
              <Play className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              {runningSuite ? 'Running…' : 'Run 10 Benchmarks'}
            </button>
            <button
              type="button"
              disabled={!suite}
              onClick={handleExportProofBundle}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-950 disabled:opacity-50 whitespace-nowrap sm:px-3.5 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              Export JSON
            </button>
          </div>
        </div>

        {/* Unboxed 4-Metric Live Summary Row */}
        <div className="mt-6 grid grid-cols-2 gap-y-4 border-y border-slate-200 py-4 sm:grid-cols-4 sm:divide-x sm:divide-slate-200 dark:border-slate-800 dark:sm:divide-slate-800">
          <div className="pr-4">
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Verified Benchmarks
            </div>
            <div className="mt-1 font-mono text-xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
              {suite ? `${suite.passedCases} / ${suite.totalCases}` : '—'}
            </div>
          </div>
          <div className="sm:px-4">
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Total Local CPU Time
            </div>
            <div className="mt-1 font-mono text-xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
              {suite ? `${suite.totalDurationMs.toFixed(2)} ms` : '—'}
            </div>
          </div>
          <div className="pr-4 sm:px-4">
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Hallucinations
            </div>
            <div className="mt-1 font-mono text-xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
              {suite ? `${suite.hallucinations}` : '—'}
            </div>
          </div>
          <div className="sm:pl-4">
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Bundle SHA-256 Seal
            </div>
            <div
              className="mt-1 truncate font-mono text-sm font-semibold tabular-nums text-slate-800 dark:text-slate-200"
              title={suite?.bundleSha256}
            >
              {suite ? `${suite.bundleSha256.slice(0, 14)}…` : '—'}
            </div>
          </div>
        </div>

        {/* Category Filter Segmented Control */}
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
          <div
            role="group"
            aria-label="Filter benchmark categories"
            className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800/80"
          >
            <button
              type="button"
              onClick={() => setCategoryFilter('ALL')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                categoryFilter === 'ALL'
                  ? 'bg-white text-slate-950 shadow-xs dark:bg-slate-900 dark:text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              All ({suite?.totalCases ?? 10})
            </button>
            {(Object.keys(BENCHMARK_CATEGORY_LABELS) as BenchmarkCategory[]).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  categoryFilter === cat
                    ? 'bg-white text-slate-950 shadow-xs dark:bg-slate-900 dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                }`}
              >
                {BENCHMARK_CATEGORY_LABELS[cat]}
              </button>
            ))}
          </div>

          <div className="text-xs text-slate-500 dark:text-slate-400">
            Click any row to inspect proof steps and SHA-256 certificate
          </div>
        </div>

        {/* High-Density Benchmark Results Table */}
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[720px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                <th className="py-2.5 pr-3 font-semibold">Benchmark Task</th>
                <th className="px-3 py-2.5 font-semibold">Probabilistic LLM Failure Mode</th>
                <th className="px-3 py-2.5 font-semibold">Mīzān Live Computed Output</th>
                <th className="px-3 py-2.5 text-right font-semibold">Latency</th>
                <th className="py-2.5 pl-3 text-right font-semibold">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {visibleCases.map((c) => {
                const isOpen = expandedCaseId === c.id;
                return (
                  <Fragment key={c.id}>
                    <tr className="transition-colors hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                      <td className="py-3 pr-3 align-top">
                        <button
                          type="button"
                          aria-expanded={isOpen}
                          onClick={() => setExpandedCaseId(isOpen ? null : c.id)}
                          className="group flex items-start gap-1.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                        >
                          {isOpen ? (
                            <ChevronDown className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400 group-hover:text-slate-700 dark:group-hover:text-slate-200" />
                          ) : (
                            <ChevronRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400 group-hover:text-slate-700 dark:group-hover:text-slate-200" />
                          )}
                          <div>
                            <div className="font-semibold text-slate-900 dark:text-slate-100">
                              {c.title}
                            </div>
                            <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                              {c.categoryLabel} · {c.promptSummary}
                            </div>
                          </div>
                        </button>
                      </td>
                      <td className="max-w-xs px-3 py-3 align-top text-slate-600 dark:text-slate-400">
                        {c.llmStructuralWeakness}
                      </td>
                      <td className="max-w-xs px-3 py-3 align-top font-mono text-[11px] text-slate-800 dark:text-slate-200">
                        {c.mizanOutput}
                      </td>
                      <td className="px-3 py-3 text-right align-top font-mono tabular-nums text-slate-700 whitespace-nowrap dark:text-slate-300">
                        {c.durationMs.toFixed(2)} ms
                      </td>
                      <td className="py-3 pl-3 text-right align-top whitespace-nowrap">
                        {c.passed ? (
                          <span className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                            PASS
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-rose-700 dark:text-rose-400">
                            <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                            FAIL
                          </span>
                        )}
                      </td>
                    </tr>
                    {isOpen && (
                      <tr className="bg-slate-50/70 dark:bg-slate-950/60">
                        <td colSpan={5} className="px-6 py-3.5">
                          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                            <div>
                              <div className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                                Deterministic Verification Trace
                              </div>
                              <ul className="mt-1.5 space-y-1 font-mono text-[11px] text-slate-600 dark:text-slate-400">
                                {c.traceSteps.map((step, i) => (
                                  <li key={i} className="break-all">
                                    {i + 1}. {step}
                                  </li>
                                ))}
                              </ul>
                            </div>
                            <div>
                              <div className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                                Mechanism &amp; Cryptographic Proof
                              </div>
                              <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-400">
                                {c.mizanMechanism}
                              </p>
                              <div className="mt-2 font-mono text-[11px] break-all text-emerald-700 dark:text-emerald-400">
                                SHA-256: {c.proofHash || '—'}
                              </div>
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Section 2: Interactive Multi-Hop Scale & Contradiction Stress-Tester */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 dark:border-slate-800 dark:bg-slate-900/70">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 max-w-2xl">
            <h2 className="text-lg font-bold tracking-tight text-slate-900 dark:text-slate-50">
              Interactive Multi-Hop &amp; Contradiction Stress-Test
            </h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Scale relational chain depth up to 200 hops with up to 500 adversarial distractors, or inject a hidden negation mid-chain to verify instant formal halting.
            </p>
          </div>
          <button
            type="button"
            disabled={runningStress}
            onClick={() => void handleRunStress()}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap dark:bg-blue-600 dark:hover:bg-blue-700"
          >
            <Play className="h-3.5 w-3.5" aria-hidden="true" />
            {runningStress ? 'Solving…' : 'Run Stress Test'}
          </button>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label
              htmlFor="stress-depth"
              className="flex items-center justify-between text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              <span>Chain Depth</span>
              <span className="font-mono font-semibold tabular-nums">{chainDepth} hops</span>
            </label>
            <input
              id="stress-depth"
              type="range"
              min={10}
              max={200}
              step={10}
              value={chainDepth}
              onChange={(e) => setChainDepth(Number(e.target.value))}
              className="mt-2 w-full accent-blue-600"
            />
          </div>

          <div>
            <label
              htmlFor="stress-distractors"
              className="flex items-center justify-between text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              <span>Adversarial Distractors</span>
              <span className="font-mono font-semibold tabular-nums">{distractorCount}</span>
            </label>
            <input
              id="stress-distractors"
              type="range"
              min={0}
              max={500}
              step={25}
              value={distractorCount}
              onChange={(e) => setDistractorCount(Number(e.target.value))}
              className="mt-2 w-full accent-blue-600"
            />
          </div>

          <div>
            <div className="text-xs font-medium text-slate-700 dark:text-slate-300">
              Arabic Relation Type
            </div>
            <div className="mt-2 flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setRelation('IN')}
                className={`flex-1 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  relation === 'IN'
                    ? 'bg-white text-slate-950 shadow-xs dark:bg-slate-900 dark:text-white'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Spatial (فِي)
              </button>
              <button
                type="button"
                onClick={() => setRelation('IS_A')}
                className={`flex-1 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  relation === 'IS_A'
                    ? 'bg-white text-slate-950 shadow-xs dark:bg-slate-900 dark:text-white'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Taxonomic
              </button>
            </div>
          </div>

          <div className="flex items-end pb-1">
            <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={injectContradiction}
                onChange={(e) => setInjectContradiction(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
              />
              <span>Inject buried contradiction</span>
            </label>
          </div>
        </div>

        {stressResult && (
          <div className="mt-5 border-t border-slate-200 pt-4 dark:border-slate-800">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
              <span
                className={`inline-flex items-center gap-1.5 font-mono font-bold ${
                  stressResult.status === 'CONTRADICTION_HALT'
                    ? 'text-rose-700 dark:text-rose-400'
                    : 'text-emerald-700 dark:text-emerald-400'
                }`}
              >
                {stressResult.status === 'CONTRADICTION_HALT' ? (
                  <ShieldAlert className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                )}
                {stressResult.status}
              </span>
              <span className="text-slate-400" aria-hidden="true">·</span>
              <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                {stressResult.totalFactsScanned} facts scanned
              </span>
              <span className="text-slate-400" aria-hidden="true">·</span>
              <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                {stressResult.durationMs.toFixed(2)} ms
              </span>
              <span className="text-slate-400" aria-hidden="true">·</span>
              <span className="font-mono tabular-nums text-slate-600 dark:text-slate-400">
                Merkle SHA-256: {stressResult.merkleRootSha256.slice(0, 16)}…
              </span>
            </div>

            {stressResult.contradictionWitness ? (
              <div className="mt-3 text-xs leading-relaxed text-rose-800 dark:text-rose-300">
                Conflict detected at fact #{stressResult.contradictionWitness.buriedAtIndex + 1}: positive premise{' '}
                <span dir="rtl" className="font-arabic text-sm font-semibold">
                  {stressResult.contradictionWitness.positiveEdge.arabicClause}
                </span>{' '}
                contradicts{' '}
                <span dir="rtl" className="font-arabic text-sm font-semibold">
                  {stressResult.contradictionWitness.negativeEdge.arabicClause}
                </span>
                . Reasoning halted immediately.
              </div>
            ) : (
              <div className="mt-3 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                Verified shortest path across{' '}
                <strong className="font-mono tabular-nums">{stressResult.hopCount}</strong> hops:{' '}
                <span dir="rtl" className="font-arabic text-sm text-slate-900 dark:text-slate-100">
                  {stressResult.proofPath[0]} ← {stressResult.proofPath[1]} ← … ←{' '}
                  {stressResult.proofPath[stressResult.proofPath.length - 1]}
                </span>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Section 3: Exact Solvers Playground (BigInt/Rational + Complete CSP/UNSAT) */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Left: Arbitrary-Precision Exact Calculator */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 dark:border-slate-800 dark:bg-slate-900/70">
          <h2 className="text-lg font-bold tracking-tight text-slate-900 dark:text-slate-50">
            Arbitrary-Precision Exact Arithmetic
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
            Pure BigInt and exact p/q rational recursive-descent evaluator. Handles 100+ digit products, factorials, and exact fraction cancellation with zero floating-point drift.
          </p>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleRunMath(mathExpr);
            }}
            className="mt-4 flex items-center gap-2"
          >
            <input
              type="text"
              value={mathExpr}
              onChange={(e) => setMathExpr(e.target.value)}
              aria-label="Exact arithmetic expression"
              placeholder="e.g. 50! or 2^256 - 1 or (1/7 + 3/14 + 9/14) - 1"
              className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
            <button
              type="submit"
              className="inline-flex min-h-9 shrink-0 items-center rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-700 whitespace-nowrap"
            >
              Compute Exact
            </button>
          </form>

          <div className="mt-3 flex flex-wrap gap-1.5">
            {MATH_PRESETS.map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() => {
                  setMathExpr(p.expr);
                  void handleRunMath(p.expr);
                }}
                className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono text-[11px] font-medium text-slate-700 transition-colors hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-blue-700 dark:hover:bg-blue-950/60"
              >
                {p.label}
              </button>
            ))}
          </div>

          {mathResult && (
            <div className="mt-4 border-t border-slate-200 pt-4 dark:border-slate-800">
              {mathResult.ok ? (
                <>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                      EXACT
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">{mathResult.digitCount} digits</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      {mathResult.durationMs.toFixed(2)} ms
                    </span>
                  </div>
                  <div
                    data-testid="exact-math-output"
                    className="mt-2 break-all font-mono text-sm font-semibold leading-relaxed text-slate-900 dark:text-slate-100"
                  >
                    {mathResult.exactString}
                  </div>
                  {mathResult.decimalPreview && (
                    <div className="mt-1 font-mono text-xs text-slate-500 dark:text-slate-400">
                      Decimal preview: {mathResult.decimalPreview}
                    </div>
                  )}
                  <div className="mt-2 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                    SHA-256: {mathResult.proofHash.slice(0, 20)}…
                  </div>
                </>
              ) : (
                <div className="text-xs font-medium text-rose-700 dark:text-rose-400">
                  Halted: {mathResult.error}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right: Exact Finite-Domain CSP & UNSAT Solver */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 dark:border-slate-800 dark:bg-slate-900/70">
          <h2 className="text-lg font-bold tracking-tight text-slate-900 dark:text-slate-50">
            Complete Constraint Satisfaction &amp; UNSAT Solver
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
            Exhaustive finite-domain search with unary pruning and minimum-remaining-values ordering. Guarantees unique solutions or formal impossibility (UNSAT) proofs.
          </p>

          <div
            role="group"
            aria-label="Select CSP logic puzzle"
            className="mt-4 flex flex-wrap gap-1.5"
          >
            {PRESET_CSP_PROBLEMS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => void handleRunCsp(p.id)}
                className={`rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                  selectedCspId === p.id
                    ? 'border-blue-600 bg-blue-50 text-blue-700 dark:border-blue-500 dark:bg-blue-950/60 dark:text-blue-300'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                }`}
              >
                {p.id === 'csp-five-scholars'
                  ? '5-Scholar House'
                  : p.id === 'csp-unsat-trap'
                    ? 'UNSAT Trap'
                    : '4-City Route'}
              </button>
            ))}
          </div>

          <ul className="mt-3 space-y-1 text-xs text-slate-600 dark:text-slate-400">
            {selectedCspProblem.constraints.map((c, idx) => (
              <li key={c.id}>
                <span className="font-mono text-slate-400">{idx + 1}.</span> {c.label}
              </li>
            ))}
          </ul>

          {cspResult && (
            <div className="mt-4 border-t border-slate-200 pt-4 dark:border-slate-800">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                <span
                  data-testid="csp-status"
                  className={`font-mono font-bold ${
                    cspResult.status === 'UNSAT'
                      ? 'text-rose-700 dark:text-rose-400'
                      : 'text-emerald-700 dark:text-emerald-400'
                  }`}
                >
                  {cspResult.status}
                </span>
                <span className="text-slate-400" aria-hidden="true">·</span>
                <span className="font-mono tabular-nums text-slate-600 dark:text-slate-400">
                  {cspResult.nodesExplored} states · {cspResult.backtracks} prunings
                </span>
                <span className="text-slate-400" aria-hidden="true">·</span>
                <span className="font-mono tabular-nums text-slate-600 dark:text-slate-400">
                  {cspResult.durationMs.toFixed(2)} ms
                </span>
              </div>

              {cspResult.formattedSolution ? (
                <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1.5 font-mono text-xs sm:grid-cols-3">
                  {cspResult.formattedSolution.map((item) => (
                    <div
                      key={item.variable}
                      className="flex items-center justify-between border-b border-slate-100 py-1 dark:border-slate-800"
                    >
                      <span className="font-semibold text-slate-900 dark:text-slate-100">
                        {item.variable}
                      </span>
                      <span className="text-blue-700 dark:text-blue-400">{item.label}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="mt-2.5 text-xs leading-relaxed text-rose-800 dark:text-rose-300">
                  {cspResult.conflictWitness}
                </p>
              )}

              <div className="mt-2.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                SHA-256: {cspResult.proofHash.slice(0, 20)}…
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
