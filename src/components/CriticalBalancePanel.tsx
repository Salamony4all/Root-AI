import { useMemo, useState } from 'react';
import { BarChart3, GitBranch, GitMerge, Globe, Scale, Sparkles } from 'lucide-react';
import {
  analyzePrimeShadow,
  CriticalBalanceReport,
  formatPrimeFactorization,
  formatRegimeLabel,
  parseStrictPositiveBigInt,
  PrimeShadowAnalysis,
} from '../engine/criticalBalance';
import {
  evaluateRiemannMizan,
  parseStrictRealNumber,
  RiemannBalanceAudit,
} from '../engine/riemannMizan';
import {
  MizanBenchmarkReport,
  runMizanVsUngovernedBenchmark,
} from '../engine/mizanBenchmark';
import {
  runTreePrimeMultiSuiteBenchmark,
  TreePrimeMultiSuiteBenchmarkReport,
} from '../engine/treePrimeBenchmark';
import { RootIntelligenceTreePanel } from './RootIntelligenceTreePanel';

interface CriticalBalancePanelProps {
  report: CriticalBalanceReport;
  onRunRebalance: () => Promise<void> | void;
  onRunBalanceCommand: (cmd: string) => Promise<void> | void;
}

export function CriticalBalancePanel({
  report,
  onRunRebalance,
  onRunBalanceCommand,
}: CriticalBalancePanelProps) {
  const [probeInput, setProbeInput] = useState('360');
  const [probeError, setProbeError] = useState<string | null>(null);
  const [probeResult, setProbeResult] = useState<PrimeShadowAnalysis | null>(() =>
    analyzePrimeShadow(360n)
  );
  const [rebalancing, setRebalancing] = useState(false);
  const [inducing, setInducing] = useState(false);

  const [riemannSigmaInput, setRiemannSigmaInput] = useState('0.5');
  const [riemannTInput, setRiemannTInput] = useState('14.134725');
  const [riemannError, setRiemannError] = useState<string | null>(null);
  const [riemannResult, setRiemannResult] = useState<RiemannBalanceAudit>(() =>
    evaluateRiemannMizan(0.5, 14.134725)
  );

  const handleAnalyzeProbe = () => {
    const parsed = parseStrictPositiveBigInt(probeInput);
    if (parsed === null) {
      setProbeError('Enter an integer between 2 and 10,000,000,000,000.');
      return;
    }
    const res = analyzePrimeShadow(parsed);
    if (!res) {
      setProbeError('Unable to factorize input within exact BigInt bounds.');
      return;
    }
    setProbeError(null);
    setProbeResult(res);
  };

  const handleEvaluateRiemann = () => {
    const parsedSigma = parseStrictRealNumber(riemannSigmaInput);
    const parsedT = parseStrictRealNumber(riemannTInput);
    if (parsedSigma === null || parsedSigma < -0.5 || parsedSigma > 1.5) {
      setRiemannError('Enter σ between -0.5 and 1.5 (critical line is σ* = 0.5).');
      return;
    }
    if (parsedT === null || Math.abs(parsedT) > 55) {
      setRiemannError('Enter spectral height t between -55 and 55.');
      return;
    }
    setRiemannError(null);
    setRiemannResult(evaluateRiemannMizan(parsedSigma, parsedT));
  };

  const handleRebalanceClick = async () => {
    setRebalancing(true);
    try {
      await onRunRebalance();
    } finally {
      setRebalancing(false);
    }
  };

  const [benchmarkRunning, setBenchmarkRunning] = useState(false);
  const [benchmarkReport, setBenchmarkReport] = useState<MizanBenchmarkReport | null>(null);
  const [treeBenchmarkRunning, setTreeBenchmarkRunning] = useState(false);
  const [treeBenchmarkReport, setTreeBenchmarkReport] =
    useState<TreePrimeMultiSuiteBenchmarkReport | null>(null);
  const [webTopicInput, setWebTopicInput] = useState('Cairo, Alexandria, Giza');
  const [webRunning, setWebRunning] = useState<'search' | 'graph' | null>(null);

  const handleInduceClick = async () => {
    setInducing(true);
    try {
      await onRunBalanceCommand('/balance induce');
    } finally {
      setInducing(false);
    }
  };

  const handleRunBenchmark = async () => {
    setBenchmarkRunning(true);
    try {
      const res = await runMizanVsUngovernedBenchmark();
      setBenchmarkReport(res);
    } finally {
      setBenchmarkRunning(false);
    }
  };

  const handleRunTreeBenchmark = async () => {
    setTreeBenchmarkRunning(true);
    try {
      const res = await runTreePrimeMultiSuiteBenchmark();
      setTreeBenchmarkReport(res);
    } finally {
      setTreeBenchmarkRunning(false);
    }
  };

  const handleRunBroadWebAction = async (mode: 'search' | 'graph') => {
    const clean = webTopicInput.trim();
    if (!clean) return;
    setWebRunning(mode);
    try {
      await onRunBalanceCommand(
        mode === 'search' ? `/search ${clean}` : `/research graph ${clean}`
      );
    } finally {
      setWebRunning(null);
    }
  };

  // Exact SVG curve coordinates for y = 4σ(1-σ) across σ ∈ [0.02, 0.98]
  const curvePath = useMemo(() => {
    const pts: string[] = [];
    const xStart = 28;
    const xSpan = 384;
    const yBase = 112;
    const yAmp = 82;
    for (let i = 0; i <= 48; i++) {
      const s = 0.02 + (i / 48) * 0.96;
      const yVal = 4 * s * (1 - s);
      const x = xStart + s * xSpan;
      const y = yBase - yVal * yAmp;
      pts.push(`${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`);
    }
    return pts.join(' ');
  }, []);

  const markerX = 28 + report.sigma * 384;
  const markerY = 112 - report.symmetryFactor * 82;

  const regimeTone =
    report.regime === 'CRITICAL_BALANCE'
      ? 'border-emerald-200 bg-emerald-50/80 text-emerald-900 dark:border-emerald-800/70 dark:bg-emerald-950/40 dark:text-emerald-200'
      : report.regime === 'COLLAPSE'
        ? 'border-sky-200 bg-sky-50/80 text-sky-900 dark:border-sky-800/70 dark:bg-sky-950/40 dark:text-sky-200'
        : 'border-amber-200 bg-amber-50/80 text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200';

  const markerFill =
    report.regime === 'CRITICAL_BALANCE'
      ? '#059669'
      : report.regime === 'COLLAPSE'
        ? '#0284c7'
        : '#d97706';

  return (
    <div className="space-y-3">
      {/* Header Summary Card */}
      <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-900/60">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <Scale className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Al-Mīzān Critical Line · <span className="font-arabic">ميزان الاتزان الحرج</span>
              </h2>
            </div>
            <p className="mt-0.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
              Structure and intelligence peak on σ* = 0.5 between closed collapse and explosion.
            </p>
          </div>
          <span
            className={`inline-flex shrink-0 items-center rounded-md border px-2 py-0.5 font-mono text-[11px] font-semibold ${regimeTone}`}
          >
            {formatRegimeLabel(report.regime, 'en')}
          </span>
        </div>

        {/* Critical-Line Equilibrium SVG Curve */}
        <div className="mt-2.5 rounded-lg border border-slate-200/80 bg-white p-2.5 dark:border-slate-800 dark:bg-slate-950/70">
          <svg
            viewBox="0 0 440 138"
            role="img"
            aria-label={`Critical balance curve showing sigma ${report.sigma.toFixed(3)} in ${report.regime} regime`}
            className="h-24 w-full"
          >
            {/* Critical Zone Band [0.38, 0.62] */}
            <rect
              x={28 + 0.38 * 384}
              y={18}
              width={(0.62 - 0.38) * 384}
              height={94}
              fill="#10b981"
              fillOpacity={0.09}
            />
            {/* Exact Critical Line σ* = 0.5 */}
            <line
              x1={220}
              y1={16}
              x2={220}
              y2={114}
              stroke="#059669"
              strokeWidth={1.25}
              strokeDasharray="3 3"
            />
            {/* Baseline Axis */}
            <line x1={28} y1={112} x2={412} y2={112} stroke="#94a3b8" strokeWidth={1} />
            {/* Symmetry Envelope 4σ(1-σ) */}
            <path d={curvePath} fill="none" stroke="#64748b" strokeWidth={1.75} />
            {/* Live Session Marker */}
            <line
              x1={markerX}
              y1={markerY}
              x2={markerX}
              y2={112}
              stroke={markerFill}
              strokeWidth={1.25}
              strokeOpacity={0.7}
            />
            <circle cx={markerX} cy={markerY} r={5.5} fill={markerFill} />
            <circle cx={markerX} cy={markerY} r={2} fill="#ffffff" />

            {/* Axis Labels */}
            <text x={28} y={129} fontSize={10} fill="#64748b" fontFamily="monospace">
              0.0 Collapse
            </text>
            <text
              x={220}
              y={129}
              fontSize={10}
              fill="#059669"
              fontWeight={600}
              textAnchor="middle"
              fontFamily="monospace"
            >
              σ* = 0.5 Al-Mīzān
            </text>
            <text
              x={412}
              y={129}
              fontSize={10}
              fill="#64748b"
              textAnchor="end"
              fontFamily="monospace"
            >
              1.0 Explosion
            </text>
          </svg>

          <div className="mt-1 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2 font-mono text-[11px] text-slate-600 dark:border-slate-800/80 dark:text-slate-400">
            <span>
              σ = <strong className="text-slate-900 dark:text-slate-100">{report.sigma.toFixed(4)}</strong>
            </span>
            <span>
              Δ = <strong className="text-slate-900 dark:text-slate-100">{report.defect.toFixed(4)}</strong>
            </span>
            <span>
              4σ(1−σ) ={' '}
              <strong className="text-slate-900 dark:text-slate-100">
                {report.symmetryFactor.toFixed(4)}
              </strong>
            </span>
            <span>
              B_χ ={' '}
              <strong className="text-slate-900 dark:text-slate-100">
                {report.riemannReflection.reflectionBalance.toFixed(4)}
              </strong>
            </span>
            <span>
              M ={' '}
              <strong className="text-emerald-700 dark:text-emerald-400">
                {report.balanceScore.toFixed(4)}
              </strong>
            </span>
          </div>

          <div
            data-testid="unified-mdl-summary"
            className="mt-2 rounded-md border border-emerald-200/70 bg-emerald-50/50 px-2.5 py-2 font-mono text-[11px] text-slate-700 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-slate-300"
          >
            <div className="flex items-center justify-between gap-2 border-b border-emerald-200/60 pb-1 dark:border-emerald-900/50">
              <span className="font-semibold text-emerald-800 dark:text-emerald-300">
                Zero-LLM MDL Core
              </span>
              <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
                {report.mdl.regime}
              </span>
            </div>
            <div className="mt-1.5 grid grid-cols-4 gap-2 text-[11px] tabular-nums">
              <div>
                <div className="text-[10px] text-slate-500 dark:text-slate-400">L_raw</div>
                <strong className="text-slate-900 dark:text-slate-100">
                  {report.mdl.rawDataBits.toFixed(1)}b
                </strong>
              </div>
              <div>
                <div className="text-[10px] text-slate-500 dark:text-slate-400">L_theory</div>
                <strong className="text-slate-900 dark:text-slate-100">
                  {report.mdl.theoryBits.toFixed(1)}b
                </strong>
              </div>
              <div>
                <div className="text-[10px] text-slate-500 dark:text-slate-400">Δ_MDL</div>
                <strong
                  className={
                    report.mdl.compressionGainBits >= 0
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-amber-700 dark:text-amber-400'
                  }
                >
                  {report.mdl.compressionGainBits >= 0 ? '+' : ''}
                  {report.mdl.compressionGainBits.toFixed(1)}b
                </strong>
              </div>
              <div>
                <div className="text-[10px] text-slate-500 dark:text-slate-400">Ratio η</div>
                <strong className="text-slate-900 dark:text-slate-100">
                  {report.mdl.compressionRatio.toFixed(2)}
                </strong>
              </div>
            </div>
          </div>
        </div>

        {/* Conjugate Forces + Primes vs Shadow Grid */}
        <div className="mt-3 grid grid-cols-2 gap-2.5">
          <div className="rounded-lg border border-slate-200/80 bg-white p-3 dark:border-slate-800 dark:bg-slate-950/60">
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Prime Generators (G)
            </div>
            <div className="mt-0.5 font-mono text-lg font-semibold tabular-nums text-slate-900 dark:text-slate-100">
              {report.primes.totalPrimeMass}
            </div>
            <div className="mt-1 font-mono text-[10px] text-slate-500 dark:text-slate-400">
              {report.primes.primeRoots} roots · {report.primes.primeVerifiedFacts} facts ·{' '}
              {report.primes.primeRules} rules · {report.primes.primeFormulaLaws} laws
            </div>
          </div>

          <div className="rounded-lg border border-slate-200/80 bg-white p-3 dark:border-slate-800 dark:bg-slate-950/60">
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Deductive Shadow (S)
            </div>
            <div className="mt-0.5 font-mono text-lg font-semibold tabular-nums text-slate-900 dark:text-slate-100">
              {report.shadow.totalShadowMass}
            </div>
            <div className="mt-1 font-mono text-[10px] text-slate-500 dark:text-slate-400">
              {report.shadow.entailedClosureFacts} closure · {report.shadow.crossLingualEquivalences} equiv ·{' '}
              {report.shadow.formulaReachableProjections} projections
            </div>
          </div>

          <div className="rounded-lg border border-slate-200/80 bg-white p-3 dark:border-slate-800 dark:bg-slate-950/60">
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Expansion Pressure (Λ+)
            </div>
            <div className="mt-0.5 font-mono text-base font-semibold tabular-nums text-slate-900 dark:text-slate-100">
              {report.expansionPressure.toFixed(4)}
            </div>
            <div className="mt-1 font-mono text-[10px] text-slate-500 dark:text-slate-400">
              {report.diagnostics.duplicateRuleCount} duplicates · {report.diagnostics.subsumedRuleCount} subsumed · {report.diagnostics.contradictionCount}{' '}
              conflicts
            </div>
          </div>

          <div className="rounded-lg border border-slate-200/80 bg-white p-3 dark:border-slate-800 dark:bg-slate-950/60">
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Contraction Pressure (Λ−)
            </div>
            <div className="mt-0.5 font-mono text-base font-semibold tabular-nums text-slate-900 dark:text-slate-100">
              {report.contractionPressure.toFixed(4)}
            </div>
            <div className="mt-1 font-mono text-[10px] text-slate-500 dark:text-slate-400">
              {report.diagnostics.openGapCount} open gaps · {report.diagnostics.isolatedFactCount}{' '}
              isolated facts
            </div>
          </div>
        </div>

        {/* Adaptive Policy + Unified Prime-Basis Governance */}
        <div className="mt-2.5 rounded-lg border border-slate-200/80 bg-white p-3 dark:border-slate-800 dark:bg-slate-950/60">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Adaptive Control Policy
            </span>
            <span className="font-mono text-[11px] text-slate-600 dark:text-slate-300">
              maxHops={report.policy.maxAutoResearchHops} · maxTargets=
              {report.policy.maxAutoResearchTargetsPerHop}
            </span>
          </div>
          <p className="mt-1 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
            {report.policy.rationaleEn}
          </p>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-1.5 border-t border-slate-100 pt-2 font-mono text-[10px] text-slate-500 dark:border-slate-800/80 dark:text-slate-400">
            <span>
              Basis: <strong className="text-slate-800 dark:text-slate-200">ω={report.primeBasis.basisPrimeCount}</strong> · rad(KB)={report.primeBasis.radicalBitLength}b
            </span>
            <span className="text-emerald-700 dark:text-emerald-400">
              Governing: Abduction · E-Graph · Self-Develop · Auto-Research
            </span>
          </div>
          <div className="mt-2.5 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={rebalancing}
              onClick={() => void handleRebalanceClick()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-slate-800 disabled:opacity-50 dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-white"
            >
              <Sparkles className="h-3.5 w-3.5" />
              {rebalancing ? 'Rebalancing…' : 'Rebalance to Critical Line'}
            </button>
            <button
              type="button"
              disabled={inducing}
              onClick={() => void handleInduceClick()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50/70 px-3 py-1.5 text-xs font-medium text-emerald-900 transition-colors hover:bg-emerald-100/80 disabled:opacity-50 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200 dark:hover:bg-emerald-900/60"
            >
              <GitMerge className="h-3.5 w-3.5" />
              {inducing ? 'Inducing…' : 'Induce Prime Laws (GCD)'}
            </button>
            <button
              type="button"
              onClick={() => void onRunBalanceCommand('/balance')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Seal Audit (/balance)
            </button>
          </div>
        </div>
      </div>

      {/* Exact BigInt Prime-Shadow Explorer */}
      <div className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900/50">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-700 dark:text-slate-300">
          Prime–Shadow Probe · <span className="font-arabic">الأصول والظلال</span>
        </h3>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          Inspect how irreducible primes cast a divisor shadow lattice and where an integer sits on
          the critical balance line.
        </p>

        <div className="mt-3 flex items-center gap-2">
          <label htmlFor="prime-shadow-probe-input" className="sr-only">
            Integer to factorize into primes and divisor shadows
          </label>
          <input
            id="prime-shadow-probe-input"
            type="text"
            inputMode="numeric"
            value={probeInput}
            onChange={(e) => setProbeInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleAnalyzeProbe();
            }}
            placeholder="e.g. 360, 97, 2025"
            className="flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 font-mono text-xs text-slate-900 focus:border-emerald-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
          <button
            type="button"
            onClick={handleAnalyzeProbe}
            className="rounded-lg border border-slate-200 bg-slate-900 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-slate-800 dark:border-slate-700 dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-white"
          >
            Analyze
          </button>
        </div>

        {probeError && (
          <p className="mt-2 text-xs text-rose-600 dark:text-rose-400">{probeError}</p>
        )}

        {probeResult && (
          <div className="mt-3 space-y-2 rounded-lg border border-slate-200/80 bg-slate-50/70 p-3 font-mono text-xs dark:border-slate-800 dark:bg-slate-950/60">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                {probeResult.input} = {formatPrimeFactorization(probeResult.factors)}
              </span>
              <span className="text-[11px] text-emerald-700 dark:text-emerald-400">
                σ = {probeResult.arithmeticSigma.toFixed(4)} · 4σ(1−σ) ={' '}
                {probeResult.arithmeticBalance.toFixed(4)}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-2 text-[11px] text-slate-600 dark:text-slate-400">
              <div>
                rad(n) = <strong className="text-slate-900 dark:text-slate-100">{probeResult.radical}</strong>
              </div>
              <div>
                τ(n) ={' '}
                <strong className="text-slate-900 dark:text-slate-100">
                  {probeResult.divisorShadowCount}
                </strong>
              </div>
              <div>
                σ₁(n) ={' '}
                <strong className="text-slate-900 dark:text-slate-100">
                  {probeResult.divisorShadowSum}
                </strong>
              </div>
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              Shadow lattice: [{probeResult.sampleDivisors.join(', ')}]
            </div>
            <div className="border-t border-slate-200/70 pt-2 text-[11px] text-slate-700 dark:border-slate-800 dark:text-slate-300">
              {probeResult.arabicAlgebraExpr}
            </div>
          </div>
        )}
      </div>

      {/* Riemann Functional Equation Probe: ξ(s) = ξ(1 - s) */}
      <div className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900/50">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-700 dark:text-slate-300">
            Riemann Functional Equation · <span className="font-arabic">معادلة ريمان</span>
          </h3>
          <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
            ξ(s) = ξ(1 − s)
          </span>
        </div>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          Evaluates ζ(s) = χ(s)ζ(1−s), reflection balance B_χ, Hardy Z(t), and algorithmic
          critical-line zeros.
        </p>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <label htmlFor="riemann-sigma-input" className="font-mono text-[11px] text-slate-500">
            σ
          </label>
          <input
            id="riemann-sigma-input"
            type="text"
            inputMode="decimal"
            value={riemannSigmaInput}
            onChange={(e) => setRiemannSigmaInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleEvaluateRiemann();
            }}
            placeholder="0.5"
            className="w-20 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-emerald-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
          <label htmlFor="riemann-t-input" className="font-mono text-[11px] text-slate-500">
            t
          </label>
          <input
            id="riemann-t-input"
            type="text"
            inputMode="decimal"
            value={riemannTInput}
            onChange={(e) => setRiemannTInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleEvaluateRiemann();
            }}
            placeholder="14.134725"
            className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-emerald-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
          <button
            type="button"
            onClick={handleEvaluateRiemann}
            className="rounded-lg border border-slate-200 bg-slate-900 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-slate-800 dark:border-slate-700 dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-white"
          >
            Evaluate
          </button>
        </div>

        {riemannError && (
          <p className="mt-2 text-xs text-rose-600 dark:text-rose-400">{riemannError}</p>
        )}

        <div className="mt-3 space-y-2 rounded-lg border border-slate-200/80 bg-slate-50/70 p-3 font-mono text-xs dark:border-slate-800 dark:bg-slate-950/60">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-slate-900 dark:text-slate-100">
              s = {riemannResult.sigma} + {riemannResult.t}i
            </span>
            <span
              className={`text-[11px] font-semibold ${
                riemannResult.onCriticalLine
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-amber-700 dark:text-amber-400'
              }`}
            >
              |χ(s)| = {riemannResult.chiAbs.toFixed(6)} · B_χ ={' '}
              {riemannResult.reflectionBalance.toFixed(6)}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-2 text-[11px] text-slate-600 dark:text-slate-400">
            <div>
              |ζ(s)| ={' '}
              <strong className="text-slate-900 dark:text-slate-100">
                {riemannResult.zetaAbs.toFixed(5)}
              </strong>
            </div>
            <div>
              Z(t) ={' '}
              <strong className="text-slate-900 dark:text-slate-100">
                {riemannResult.hardyZValue.toFixed(5)}
              </strong>
            </div>
            <div>
              residual ={' '}
              <strong className="text-slate-900 dark:text-slate-100">
                {riemannResult.functionalResidual.toExponential(1)}
              </strong>
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
            <span>
              {riemannResult.nearestZeroT !== null
                ? `Nearest algorithmic zero: ρ ≈ 0.5 + ${riemannResult.nearestZeroT.toFixed(6)}i${
                    riemannResult.nearNontrivialZero ? ' (on zero)' : ''
                  }`
                : 'No critical-line zero in local [t−3, t+3] window'}
            </span>
            <button
              type="button"
              onClick={() =>
                void onRunBalanceCommand(
                  `/balance zeta ${riemannResult.sigma} ${riemannResult.t}`
                )
              }
              className="text-[11px] font-medium text-emerald-700 underline-offset-2 hover:underline dark:text-emerald-400"
            >
              Seal in Chat
            </button>
          </div>
          <div className="border-t border-slate-200/70 pt-2 text-[11px] text-slate-700 dark:border-slate-800 dark:text-slate-300">
            {riemannResult.arabicAlgebraExpr}
          </div>
        </div>
      </div>

      {/* Live Head-to-Head Benchmark: Al-Mīzān Governed vs. Ungoverned Baseline */}
      <div className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900/50">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <BarChart3 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-700 dark:text-slate-300">
              Head-to-Head Benchmark · <span className="font-arabic">اختبار الميزان</span>
            </h3>
          </div>
          {benchmarkReport && (
            <span className="font-mono text-[10px] text-emerald-700 dark:text-emerald-400">
              {benchmarkReport.durationMs}ms ·{' '}
              {benchmarkReport.delta.governedWinsAllAxes ? 'Al-Mīzān leads all axes' : 'Evaluated'}
            </span>
          )}
        </div>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          Runs multi-hop Arabic &amp; IR relational law induction live against an ungoverned baseline
          on noisy graphs with counterexample traps and redundant rules.
        </p>

        <div className="mt-2.5 flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={benchmarkRunning}
            onClick={() => void handleRunBenchmark()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-slate-800 disabled:opacity-50 dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-white"
          >
            <BarChart3 className="h-3.5 w-3.5" />
            {benchmarkRunning ? 'Running…' : 'Run Head-to-Head Benchmark'}
          </button>
          <button
            type="button"
            onClick={() => void onRunBalanceCommand('/balance benchmark')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            Seal in Chat (/balance benchmark)
          </button>
        </div>

        {benchmarkReport && (
          <div className="mt-3 space-y-2 rounded-lg border border-slate-200/80 bg-slate-50/70 p-3 font-mono text-[11px] dark:border-slate-800 dark:bg-slate-950/60">
            <div className="grid grid-cols-3 gap-1.5 border-b border-slate-200/80 pb-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:border-slate-800 dark:text-slate-400">
              <span>Metric</span>
              <span>Ungoverned</span>
              <span className="text-emerald-700 dark:text-emerald-400">Al-Mīzān</span>
            </div>
            <div className="grid grid-cols-3 gap-1.5 text-slate-700 dark:text-slate-300">
              <span>Held-Out F1</span>
              <span>{benchmarkReport.ungoverned.f1Score.toFixed(4)}</span>
              <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                {benchmarkReport.governed.f1Score.toFixed(4)} (+
                {benchmarkReport.delta.f1Gain.toFixed(2)})
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1.5 text-slate-700 dark:text-slate-300">
              <span>3-Hop Recall</span>
              <span>{benchmarkReport.ungoverned.recall.toFixed(4)}</span>
              <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                {benchmarkReport.governed.recall.toFixed(4)} (+
                {benchmarkReport.delta.recallGain.toFixed(2)})
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1.5 text-slate-700 dark:text-slate-300">
              <span>False Positives</span>
              <span className="text-rose-600 dark:text-rose-400">
                {benchmarkReport.ungoverned.falsePositives}
              </span>
              <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                {benchmarkReport.governed.falsePositives}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1.5 text-slate-700 dark:text-slate-300">
              <span>Contradictions</span>
              <span className="text-rose-600 dark:text-rose-400">
                {benchmarkReport.ungoverned.closureContradictions}
              </span>
              <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                {benchmarkReport.governed.closureContradictions}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1.5 text-slate-700 dark:text-slate-300">
              <span>Prime Rules</span>
              <span>{benchmarkReport.ungoverned.totalRules}</span>
              <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                {benchmarkReport.governed.totalRules} ({benchmarkReport.delta.ruleCompressionRatio.toFixed(2)}×)
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1.5 text-slate-700 dark:text-slate-300">
              <span>Latent Primes π</span>
              <span>{benchmarkReport.ungoverned.inventedLatentPredicates}</span>
              <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                {benchmarkReport.governed.inventedLatentPredicates} (FT:{benchmarkReport.governed.faultTolerantRecoveries})
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1.5 text-slate-700 dark:text-slate-300">
              <span>Defect Δ / B_χ</span>
              <span>
                {benchmarkReport.ungoverned.sigmaDefect.toFixed(3)} /{' '}
                {benchmarkReport.ungoverned.riemannReflectionBalance.toFixed(3)}
              </span>
              <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                {benchmarkReport.governed.sigmaDefect.toFixed(3)} /{' '}
                {benchmarkReport.governed.riemannReflectionBalance.toFixed(3)}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1.5 text-slate-700 dark:text-slate-300">
              <span>Mīzān Score M</span>
              <span>{benchmarkReport.ungoverned.balanceScore.toFixed(4)}</span>
              <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                {benchmarkReport.governed.balanceScore.toFixed(4)}
              </span>
            </div>
            <div className="space-y-1 border-t border-slate-200/70 pt-2 text-[10px] text-slate-600 dark:border-slate-800 dark:text-slate-400">
              <div>
                Discovered {benchmarkReport.governed.inducedMultiHopLaws} laws ·{' '}
                {benchmarkReport.governed.inventedLatentPredicates} shared latent primes ·{' '}
                {benchmarkReport.governed.faultTolerantRecoveries} missing-link recoveries ·{' '}
                {benchmarkReport.governed.prunedRedundantRules} compressed
              </div>
              {benchmarkReport.inventedLatentDetails.map((detail, idx) => (
                <div key={idx} className="text-emerald-700 dark:text-emerald-400">
                  π{idx + 1}: {detail}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Unbounded Root Intelligence Tree (Fixed Root, Infinite Growth) */}
      <RootIntelligenceTreePanel onSealInChat={onRunBalanceCommand} />

      {/* Balanced Prime Tree Multi-Suite Benchmark (Filtered MRR / Hits@1 / Hits@3 / F1) */}
      <div className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900/50">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <GitBranch className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-700 dark:text-slate-300">
              Balanced Prime Tree · <span className="font-arabic">الشجرة الموزونة</span>
            </h3>
          </div>
          {treeBenchmarkReport && (
            <span className="font-mono text-[10px] text-emerald-700 dark:text-emerald-400">
              {treeBenchmarkReport.executionMs}ms · MRR{' '}
              {treeBenchmarkReport.macroGoverned.mrr.toFixed(4)}
            </span>
          )}
        </div>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          Bidirectional Tree-Geodesic Prime Algebra (inverse r⁻¹, symmetry, LCA fork, variable-depth
          trunk r⁺, 3-hop latent) evaluated via Filtered MRR &amp; Hits@1 across 3 suites.
        </p>

        <div className="mt-2.5 flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={treeBenchmarkRunning}
            onClick={() => void handleRunTreeBenchmark()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-emerald-800 disabled:opacity-50 dark:bg-emerald-600 dark:hover:bg-emerald-500"
          >
            <GitBranch className="h-3.5 w-3.5" />
            {treeBenchmarkRunning ? 'Evaluating…' : 'Run Tree MRR Suite'}
          </button>
          <button
            type="button"
            onClick={() => void onRunBalanceCommand('/balance tree')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            Seal in Chat (/balance tree)
          </button>
        </div>

        {treeBenchmarkReport && (
          <div className="mt-3 space-y-2.5 rounded-lg border border-slate-200/80 bg-slate-50/70 p-3 font-mono text-[11px] dark:border-slate-800 dark:bg-slate-950/60">
            <div className="grid grid-cols-3 gap-1.5 border-b border-slate-200/80 pb-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:border-slate-800 dark:text-slate-400">
              <span>Macro Metric (3 Suites)</span>
              <span>Forward Base</span>
              <span className="text-emerald-700 dark:text-emerald-400">Prime Tree</span>
            </div>
            <div className="grid grid-cols-3 gap-1.5 text-slate-700 dark:text-slate-300">
              <span>Filtered MRR</span>
              <span>{treeBenchmarkReport.macroBaseline.mrr.toFixed(4)}</span>
              <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                {treeBenchmarkReport.macroGoverned.mrr.toFixed(4)}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1.5 text-slate-700 dark:text-slate-300">
              <span>Hits@1 / Hits@3</span>
              <span>
                {treeBenchmarkReport.macroBaseline.hitsAt1.toFixed(3)} /{' '}
                {treeBenchmarkReport.macroBaseline.hitsAt3.toFixed(3)}
              </span>
              <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                {treeBenchmarkReport.macroGoverned.hitsAt1.toFixed(3)} /{' '}
                {treeBenchmarkReport.macroGoverned.hitsAt3.toFixed(3)}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1.5 text-slate-700 dark:text-slate-300">
              <span>Set F1 / FP</span>
              <span>
                {treeBenchmarkReport.macroBaseline.f1.toFixed(3)} /{' '}
                {treeBenchmarkReport.macroBaseline.totalFalsePositives}
              </span>
              <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                {treeBenchmarkReport.macroGoverned.f1.toFixed(3)} /{' '}
                {treeBenchmarkReport.macroGoverned.totalFalsePositives}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1.5 text-slate-700 dark:text-slate-300">
              <span>Contradictions</span>
              <span className="text-rose-600 dark:text-rose-400">
                {treeBenchmarkReport.macroBaseline.totalContradictions}
              </span>
              <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                {treeBenchmarkReport.macroGoverned.totalContradictions}
              </span>
            </div>

            <div className="space-y-1 border-t border-slate-200/70 pt-2 text-[10px] text-slate-600 dark:border-slate-800 dark:text-slate-400">
              {treeBenchmarkReport.suites.map((suite) => (
                <div
                  key={suite.suiteId}
                  className="flex flex-wrap items-center justify-between gap-1"
                >
                  <span className="font-sans font-medium text-slate-700 dark:text-slate-300">
                    {suite.title}
                  </span>
                  <span className="text-emerald-700 dark:text-emerald-400">
                    MRR {suite.governed.ranking.mrr.toFixed(3)} · H@1{' '}
                    {suite.governed.ranking.hitsAt1.toFixed(3)} · F1{' '}
                    {suite.governed.ranking.f1.toFixed(3)}
                  </span>
                </div>
              ))}
              <div className="pt-1 text-slate-500 dark:text-slate-400">
                Motifs: Ascent {treeBenchmarkReport.totalMotifCounts.ascentChain} · Inv{' '}
                {treeBenchmarkReport.totalMotifCounts.inverseMirror} · Sym{' '}
                {treeBenchmarkReport.totalMotifCounts.symmetry} · LCA{' '}
                {treeBenchmarkReport.totalMotifCounts.lcaFork} · Trunk r⁺{' '}
                {treeBenchmarkReport.totalMotifCounts.treeTrunkAscent} · 3-Hop{' '}
                {treeBenchmarkReport.totalMotifCounts.latent3Hop}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Broad Open-Knowledge Web & Live Wikidata Graph Grounding */}
      <div className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="flex items-center gap-1.5">
              <Globe className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
              <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Broad Web &amp; Wikidata Graph Grounding
              </h3>
            </div>
            <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
              12 curated open-knowledge sources (Wikipedia EN/AR, Wikidata, Wiktionary, OpenAlex,
              Crossref, arXiv, DuckDuckGo, REST Countries, DBpedia) wired into TCB &amp; GCD induction.
            </p>
          </div>
        </div>

        <div className="mt-2.5 flex flex-col gap-2">
          <label htmlFor="mizan-broad-web-input" className="sr-only">
            Broad web topic or comma-separated Wikidata entities
          </label>
          <input
            id="mizan-broad-web-input"
            type="text"
            value={webTopicInput}
            onChange={(e) => setWebTopicInput(e.target.value)}
            placeholder="e.g. Riemann hypothesis or Cairo, Alexandria, Giza"
            className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={webRunning !== null || !webTopicInput.trim()}
              onClick={() => void handleRunBroadWebAction('search')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              {webRunning === 'search' ? 'Searching…' : 'Broad Web Search'}
            </button>
            <button
              type="button"
              disabled={webRunning !== null || !webTopicInput.trim()}
              onClick={() => void handleRunBroadWebAction('graph')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-[11px] font-medium text-white hover:bg-emerald-700 disabled:opacity-50 dark:bg-emerald-500 dark:hover:bg-emerald-600"
            >
              {webRunning === 'graph' ? 'Harvesting…' : 'Harvest Wikidata Graph + Induce'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
