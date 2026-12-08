import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  FlaskConical,
  Layers,
  Play,
  ShieldCheck,
  Upload,
  XCircle,
} from 'lucide-react';
import {
  exportRootsPackJson,
  LexiconCorpus,
  parseAndMergeRootsJson,
} from '../engine/lexicon';
import {
  BatchCoverageReport,
  GoldenRegressionReport,
  GoldenTestCategory,
  inspectSingleWordFull,
  runBatchCoverage,
  runGoldenRegressionSuite,
  SAMPLE_ARABIC_PASSAGES,
} from '../engine/coverageRunner';
import {
  inflectNominalStem,
  splitRootRadicals,
  synthesizeAllTenForms,
} from '../engine/morphology';
import { classifyRoot, rootClassArabicLabel } from '../engine/phonology';
import { PhraseNode } from '../engine/phraseParser';

type LabSubView = 'batch' | 'golden' | 'inspector';

interface CoverageLabTabProps {
  corpus: LexiconCorpus;
  corpusLabel: string;
  onCorpusMerged: (nextCorpus: LexiconCorpus, label: string) => void;
  onResetCorpus: () => void;
}

const INSPECTOR_PRESET_WORDS = [
  { word: 'قَالَ', tag: 'Hollow (ق-و-ل)' },
  { word: 'بَاعَ', tag: 'Hollow (ب-ي-ع)' },
  { word: 'دَعَا', tag: 'Defective (د-ع-و)' },
  { word: 'رَمَى', tag: 'Defective (ر-م-ي)' },
  { word: 'يَصِلُ', tag: 'Assimilated (و-ص-ل)' },
  { word: 'مَدَّ', tag: 'Doubled (م-د-د)' },
  { word: 'وَكَتَبَهُ', tag: 'Clitics (وَ + هُ)' },
  { word: 'بِكِتَابِهِ', tag: 'Clitics (بِ + هِ)' },
  { word: 'اِسْتَخْرَجَ', tag: 'Form X' },
  { word: 'الطَّالِبَانِ', tag: 'Dual Nom' },
  { word: 'الطَّالِبَاتُ', tag: 'Fem Plural' },
  { word: 'الْمُجْتَهِدُونَ', tag: 'Form VIII Pl' },
];

const GOLDEN_CATEGORIES: Array<'All' | GoldenTestCategory> = [
  'All',
  'Core VSO/VOS',
  'Forms I–X & Clitics',
  'Weak & Doubled Roots',
  'Dual & Plural',
  'Phrase Grammar',
  'Kāna & Inna',
  'Negative HALT Guards',
];

function PhraseTreeView({ node, depth = 0 }: { node: PhraseNode; depth?: number }) {
  return (
    <div className={depth > 0 ? 'ml-4 border-l border-slate-200 pl-3 dark:border-slate-700' : ''}>
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 py-0.5 text-xs">
        <span className="font-mono font-semibold text-blue-700 dark:text-blue-400">
          {node.kind}
        </span>
        <span dir="rtl" className="font-arabic text-sm text-slate-900 dark:text-slate-100">
          {node.surface}
        </span>
        <span className="text-slate-500 dark:text-slate-400">
          [{node.case} · {node.gender} · {node.number} · {node.definite ? 'Def' : 'Indef'}]
        </span>
        <span className="text-slate-400 dark:text-slate-500">{node.ruleLabel}</span>
      </div>
      {node.children && node.children.length > 0 && (
        <div className="mt-0.5 space-y-0.5">
          {node.children.map((ch, idx) => (
            <PhraseTreeView key={`${ch.kind}-${ch.startIdx}-${idx}`} node={ch} depth={depth + 1} />
          ))}
        </div>
      )}
    </div>
  );
}

export function CoverageLabTab({
  corpus,
  corpusLabel,
  onCorpusMerged,
  onResetCorpus,
}: CoverageLabTabProps) {
  const [subView, setSubView] = useState<LabSubView>('batch');

  // Panel 1: Batch Coverage Runner state
  const [passageText, setPassageText] = useState<string>(SAMPLE_ARABIC_PASSAGES[0].text);
  const [batchReport, setBatchReport] = useState<BatchCoverageReport | null>(null);
  const [expandedSentenceIdx, setExpandedSentenceIdx] = useState<number | null>(null);

  // Bulk JSON Root Import state
  const [showImportBox, setShowImportBox] = useState<boolean>(false);
  const [importJsonText, setImportJsonText] = useState<string>(
    JSON.stringify(
      [
        { root: 'ص-ب-ر', core_meaning: 'patience / endure', jussive_vowel: 'kasra' },
        { root: 'ش-ك-ر', core_meaning: 'thank / gratitude', jussive_vowel: 'damma' },
      ],
      null,
      2
    )
  );
  const [importFeedback, setImportFeedback] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  // Panel 2: Golden Regression Suite state
  const [goldenReport, setGoldenReport] = useState<GoldenRegressionReport | null>(null);
  const [goldenCategory, setGoldenCategory] = useState<'All' | GoldenTestCategory>('All');
  const [copiedSeal, setCopiedSeal] = useState<string | null>(null);

  // Panel 3: Morphology & Phonology Inspector state
  const [inspectWord, setInspectWord] = useState<string>('قَالَ');
  const [selectedSynthRoot, setSelectedSynthRoot] = useState<string>('ق-و-ل');

  const handleRunBatch = useCallback(
    async (textOverride?: string) => {
      const target = textOverride ?? passageText;
      const report = await runBatchCoverage(target, corpus);
      setBatchReport(report);
      setExpandedSentenceIdx(null);
    },
    [corpus, passageText]
  );

  const handleRunGolden = useCallback(async () => {
    const report = await runGoldenRegressionSuite(corpus);
    setGoldenReport(report);
  }, [corpus]);

  // Run initial batch coverage automatically on mount & corpus change
  useEffect(() => {
    void handleRunBatch(passageText);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [corpus]);

  const handleExportRoots = () => {
    const json = exportRootsPackJson(corpus);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `mizan-roots-${corpus.roots.length}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportRoots = () => {
    const res = parseAndMergeRootsJson(importJsonText, corpus);
    if (!res.valid || !res.corpus) {
      setImportFeedback({
        ok: false,
        message: res.errors.join(' '),
      });
      return;
    }
    onCorpusMerged(
      res.corpus,
      `Expanded Seed (${res.corpus.roots.length} roots)`
    );
    setImportFeedback({
      ok: true,
      message: `Merged ${res.addedCount} new root(s) (${res.skippedCount} already present). Active lexicon now holds ${res.corpus.roots.length} triliteral roots.`,
    });
  };

  const handleCopyHash = (hash: string) => {
    if (navigator.clipboard) {
      void navigator.clipboard.writeText(hash);
      setCopiedSeal(hash);
      setTimeout(() => setCopiedSeal(null), 1600);
    }
  };

  const wordInspection = useMemo(
    () => inspectSingleWordFull(inspectWord, corpus),
    [inspectWord, corpus]
  );

  const synthParadigms = useMemo(
    () => synthesizeAllTenForms(selectedSynthRoot),
    [selectedSynthRoot]
  );

  const synthRootClass = useMemo(() => {
    const rads = splitRootRadicals(selectedSynthRoot);
    return rads ? classifyRoot(rads) : 'sound';
  }, [selectedSynthRoot]);

  const inflectionPreview = useMemo(() => {
    const form1AP = synthParadigms[0]?.activeParticiple.surface ?? 'فَاعِل';
    return [
      inflectNominalStem(form1AP, { gender: 'M', number: 'SG', case: 'Nom', definite: true }),
      inflectNominalStem(form1AP, { gender: 'M', number: 'SG', case: 'Acc', definite: false }),
      inflectNominalStem(form1AP, { gender: 'M', number: 'DU', case: 'Nom', definite: true }),
      inflectNominalStem(form1AP, { gender: 'M', number: 'DU', case: 'Acc', definite: true }),
      inflectNominalStem(form1AP, { gender: 'M', number: 'PL', case: 'Nom', definite: true }),
      inflectNominalStem(form1AP, { gender: 'M', number: 'PL', case: 'Gen', definite: true }),
      inflectNominalStem(form1AP, { gender: 'F', number: 'PL', case: 'Nom', definite: true }),
      inflectNominalStem(form1AP, { gender: 'F', number: 'PL', case: 'Gen', definite: false }),
    ];
  }, [synthParadigms]);

  const filteredGoldenResults = useMemo(() => {
    if (!goldenReport) return [];
    if (goldenCategory === 'All') return goldenReport.results;
    return goldenReport.results.filter((r) => r.testCase.category === goldenCategory);
  }, [goldenReport, goldenCategory]);

  const rootClassCounts = useMemo(() => {
    const counts = { sound: 0, hollow: 0, defective: 0, assimilated: 0, doubled: 0 };
    for (const r of corpus.roots) {
      const rads = splitRootRadicals(r.root);
      if (rads) counts[classifyRoot(rads)]++;
    }
    return counts;
  }, [corpus.roots]);

  return (
    <section id="panel-coverage" role="tabpanel" aria-labelledby="tab-coverage" className="space-y-6">
      {/* Header & KPI Strip */}
      <div className="flex flex-col gap-4 border-b border-slate-200 pb-5 dark:border-slate-800 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-50">
            Arabic Coverage &amp; Regression Lab
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Deterministic Forms I–X morphology, clitic peeling, weak-root phonology, recursive phrase grammar, and SHA-256 sealed regression testing.
          </p>
        </div>

        <div className="grid grid-cols-3 gap-4 sm:gap-6">
          <div>
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Active Roots
            </div>
            <div className="mt-0.5 text-lg font-semibold tabular-nums text-slate-900 dark:text-slate-100">
              {corpus.roots.length}
            </div>
          </div>
          <div>
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Batch Coverage
            </div>
            <div className="mt-0.5 text-lg font-semibold tabular-nums text-slate-900 dark:text-slate-100">
              {batchReport ? `${batchReport.coveragePct}%` : '—'}
            </div>
          </div>
          <div>
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Golden Suite
            </div>
            <div className="mt-0.5 text-lg font-semibold tabular-nums text-slate-900 dark:text-slate-100">
              {goldenReport ? `${goldenReport.passed}/${goldenReport.total}` : '26 tests'}
            </div>
          </div>
        </div>
      </div>

      {/* Sub-view Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Coverage Lab Panels"
          className="flex max-w-full flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-slate-100/80 p-1 sm:inline-flex sm:flex-nowrap dark:border-slate-800 dark:bg-slate-900"
        >
          <button
            type="button"
            role="tab"
            aria-selected={subView === 'batch'}
            onClick={() => setSubView('batch')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap sm:text-sm ${
              subView === 'batch'
                ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
            }`}
          >
            <Layers className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            Batch Coverage Runner
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subView === 'golden'}
            onClick={() => {
              setSubView('golden');
              if (!goldenReport) void handleRunGolden();
            }}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap sm:text-sm ${
              subView === 'golden'
                ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
            }`}
          >
            <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            Golden Regression Suite
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subView === 'inspector'}
            onClick={() => setSubView('inspector')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap sm:text-sm ${
              subView === 'inspector'
                ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
            }`}
          >
            <FlaskConical className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            Morphology &amp; Phonology
          </button>
        </div>

        <div className="text-xs text-slate-500 dark:text-slate-400">
          Lexicon: <span className="font-medium text-slate-700 dark:text-slate-300">{corpusLabel}</span>
          {' · '}
          Sound {rootClassCounts.sound} · Hollow {rootClassCounts.hollow} · Defective{' '}
          {rootClassCounts.defective} · Assimilated {rootClassCounts.assimilated} · Doubled{' '}
          {rootClassCounts.doubled}
        </div>
      </div>

      {/* ===================================================================== */}
      {/* PANEL 1: BATCH COVERAGE RUNNER & BULK LEXICON IMPORT/EXPORT           */}
      {/* ===================================================================== */}
      {subView === 'batch' && (
        <div className="space-y-6">
          <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900/70">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Multi-Sentence Arabic Passage Input
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Separate sentences by newlines or punctuation (period / Arabic semicolon). Every sentence runs through Clitics → Forms I–X / Phonology → Phrase Parser → Tropical Verifier.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleExportRoots}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  Export Roots JSON
                </button>
                <button
                  type="button"
                  onClick={() => setShowImportBox((v) => !v)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  Bulk Import Roots
                </button>
              </div>
            </div>

            {/* Sample Passage Presets */}
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {SAMPLE_ARABIC_PASSAGES.map((sample) => (
                <button
                  key={sample.id}
                  type="button"
                  onClick={() => {
                    setPassageText(sample.text);
                    void handleRunBatch(sample.text);
                  }}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-300 dark:hover:border-blue-500/50 dark:hover:text-blue-300"
                >
                  {sample.label}
                </button>
              ))}
            </div>

            <textarea
              dir="rtl"
              rows={6}
              value={passageText}
              onChange={(e) => setPassageText(e.target.value)}
              aria-label="Arabic multi-sentence passage input"
              placeholder="أدخل جملاً عربية مفصولة بسطر جديد أو نقطة..."
              className="font-arabic mt-3 w-full rounded-lg border border-slate-300 bg-slate-50/70 p-3.5 text-base leading-relaxed text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/20 dark:border-slate-700 dark:bg-slate-950/60 dark:text-slate-100 dark:focus:border-blue-400"
            />

            <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => void handleRunBatch()}
                className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 dark:bg-blue-500 dark:hover:bg-blue-600"
              >
                <Play className="h-4 w-4" aria-hidden="true" />
                Run Batch Coverage
              </button>

              {batchReport && (
                <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 tabular-nums dark:text-slate-400">
                  <span>
                    Verified{' '}
                    <strong className="text-slate-900 dark:text-slate-100">
                      {batchReport.verifiedCount}/{batchReport.totalSentences}
                    </strong>{' '}
                    ({batchReport.coveragePct}%)
                  </span>
                  <span>
                    Tokens{' '}
                    <strong className="text-slate-900 dark:text-slate-100">
                      {batchReport.matchedTokens}/{batchReport.totalTokens}
                    </strong>{' '}
                    ({batchReport.tokenCoveragePct}%)
                  </span>
                  <span>{batchReport.totalExecutionMs} ms</span>
                </div>
              )}
            </div>

            {/* Optional Bulk JSON Root Import Box */}
            {showImportBox && (
              <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-950/50">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                    Bulk JSON Root Pack Merger
                  </h3>
                  <button
                    type="button"
                    onClick={onResetCorpus}
                    className="text-xs font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                  >
                    Reset to Default Seed
                  </button>
                </div>
                <textarea
                  rows={5}
                  value={importJsonText}
                  onChange={(e) => setImportJsonText(e.target.value)}
                  aria-label="JSON root pack input"
                  className="mt-2 w-full rounded-md border border-slate-300 bg-white p-2.5 font-mono text-xs text-slate-800 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                />
                <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={handleImportRoots}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
                  >
                    Merge Roots into Active Lexicon
                  </button>
                  {importFeedback && (
                    <span
                      className={`text-xs font-medium ${
                        importFeedback.ok
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-rose-700 dark:text-rose-400'
                      }`}
                    >
                      {importFeedback.message}
                    </span>
                  )}
                </div>
              </div>
            )}
          </div>

          {batchReport && (
            <>
              {/* Coverage Progress Bar + Bottleneck Breakdown */}
              <div className="grid gap-6 lg:grid-cols-5">
                <div className="min-w-0 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900/70 lg:col-span-2">
                  <div className="flex items-baseline justify-between">
                    <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Passage Coverage Score
                    </h2>
                    <span className="text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
                      {batchReport.coveragePct}%
                    </span>
                  </div>

                  <div className="mt-3 h-2.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                    <div
                      className="h-full rounded-full bg-emerald-600 transition-all dark:bg-emerald-500"
                      style={{ width: `${batchReport.coveragePct}%` }}
                    />
                  </div>

                  <dl className="mt-4 grid grid-cols-2 gap-3 border-t border-slate-100 pt-4 text-xs dark:border-slate-800">
                    <div>
                      <dt className="text-slate-500 dark:text-slate-400">Sentences Verified</dt>
                      <dd className="mt-0.5 text-base font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                        {batchReport.verifiedCount}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500 dark:text-slate-400">Sentences HALTed</dt>
                      <dd className="mt-0.5 text-base font-semibold tabular-nums text-rose-700 dark:text-rose-400">
                        {batchReport.haltedCount}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500 dark:text-slate-400">Token Match Rate</dt>
                      <dd className="mt-0.5 font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                        {batchReport.matchedTokens} / {batchReport.totalTokens} ({batchReport.tokenCoveragePct}%)
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500 dark:text-slate-400">CPU Latency</dt>
                      <dd className="mt-0.5 font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                        {batchReport.totalExecutionMs} ms
                      </dd>
                    </div>
                  </dl>

                  <div className="mt-4 border-t border-slate-100 pt-3 dark:border-slate-800">
                    <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                      <span>SHA-256 Coverage Seal</span>
                      <button
                        type="button"
                        onClick={() => handleCopyHash(batchReport.reportSha256)}
                        className="inline-flex items-center gap-1 text-blue-600 hover:underline dark:text-blue-400"
                      >
                        <Copy className="h-3 w-3" aria-hidden="true" />
                        {copiedSeal === batchReport.reportSha256 ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                    <code className="mt-1 block truncate font-mono text-[11px] text-slate-700 dark:text-slate-300">
                      {batchReport.reportSha256}
                    </code>
                  </div>
                </div>

                <div className="min-w-0 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900/70 lg:col-span-3">
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Categorized Bottleneck Report
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    Every HALT is deterministically attributed to missing lexicon roots, unmatched morphological patterns, or strict agreement/case guards.
                  </p>

                  <div className="mt-4 overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                          <th className="pb-2 pr-3 font-medium">Category</th>
                          <th className="pb-2 px-3 font-medium text-right">Count</th>
                          <th className="pb-2 pl-3 font-medium">Diagnostics / Examples</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                        {batchReport.bottlenecks.map((b) => (
                          <tr key={b.category}>
                            <td className="py-2.5 pr-3 font-medium text-slate-800 dark:text-slate-200">
                              {b.label}
                            </td>
                            <td className="py-2.5 px-3 text-right font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                              {b.count}
                            </td>
                            <td className="py-2.5 pl-3 text-slate-600 dark:text-slate-400">
                              {b.examples.length > 0 ? (
                                <span dir="auto" className="font-arabic">
                                  {b.examples.slice(0, 3).join(' · ')}
                                </span>
                              ) : (
                                <span className="text-emerald-700 dark:text-emerald-400">
                                  0 issues
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>

              {/* Per-Sentence Verification Table */}
              <div className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900/70">
                <div className="border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Per-Sentence Verification &amp; Phrase Tree Breakdown
                  </h2>
                </div>
                <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {batchReport.sentences.map((row) => {
                    const isOpen = expandedSentenceIdx === row.index;
                    return (
                      <div key={`${row.index}-${row.sentence}`} className="px-5 py-3">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedSentenceIdx(isOpen ? null : row.index)
                          }
                          className="flex w-full flex-wrap items-center justify-between gap-2 text-left"
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            {isOpen ? (
                              <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
                            ) : (
                              <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
                            )}
                            {row.status === 'VERIFIED' ? (
                              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                            ) : (
                              <XCircle className="h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
                            )}
                            <span
                              dir="rtl"
                              className="font-arabic text-base font-medium text-slate-900 dark:text-slate-100"
                            >
                              {row.sentence}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-3 text-xs tabular-nums">
                            <span
                              className={`font-semibold ${
                                row.status === 'VERIFIED'
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-rose-700 dark:text-rose-400'
                              }`}
                            >
                              {row.status}
                            </span>
                            <span className="font-mono text-slate-600 dark:text-slate-400">
                              {row.order ?? row.bottleneck ?? 'HALT'}
                            </span>
                            <span className="text-slate-400 dark:text-slate-500">
                              {row.executionMs} ms
                            </span>
                          </div>
                        </button>

                        {row.haltReason && !isOpen && (
                          <p className="mt-1 pl-10 text-xs text-rose-700 dark:text-rose-400">
                            {row.haltReason}
                          </p>
                        )}

                        {isOpen && (
                          <div className="mt-3 space-y-3 border-t border-slate-100 pt-3 pl-6 dark:border-slate-800">
                            {row.haltReason && (
                              <div className="rounded-lg border border-rose-200 bg-rose-50/70 px-3 py-2 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-300">
                                <strong>Diagnostic:</strong> {row.haltReason}
                              </div>
                            )}

                            {/* Token Morphological Breakdown */}
                            <div className="overflow-x-auto">
                              <table className="w-full text-left text-xs">
                                <thead>
                                  <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                                    <th className="pb-1.5 pr-3 font-medium">Token</th>
                                    <th className="pb-1.5 px-2 font-medium">Root</th>
                                    <th className="pb-1.5 px-2 font-medium">Form / Pattern</th>
                                    <th className="pb-1.5 px-2 font-medium">Features</th>
                                    <th className="pb-1.5 pl-2 font-medium">Clitics / Phonology</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
                                  {row.tokens.map((tk, idx) => (
                                    <tr key={`${tk.surface}-${idx}`}>
                                      <td
                                        dir="rtl"
                                        className="font-arabic py-1.5 pr-3 text-sm font-medium text-slate-900 dark:text-slate-100"
                                      >
                                        {tk.surface}
                                      </td>
                                      <td className="py-1.5 px-2 font-arabic text-slate-700 dark:text-slate-300">
                                        {tk.topRoot ?? (
                                          <span className="font-sans text-rose-600 dark:text-rose-400">
                                            {tk.failureCategory}
                                          </span>
                                        )}
                                      </td>
                                      <td className="py-1.5 px-2 text-slate-600 dark:text-slate-400">
                                        {tk.verbForm ? `Form ${tk.verbForm} · ` : ''}
                                        <span className="font-arabic">{tk.topPattern ?? '—'}</span>
                                      </td>
                                      <td className="py-1.5 px-2 font-mono text-[11px] text-slate-600 dark:text-slate-400">
                                        {tk.matched
                                          ? `${tk.topPos} · ${tk.number} · ${tk.case} · ${tk.definite ? 'Def' : 'Indef'}`
                                          : '0 candidates'}
                                      </td>
                                      <td className="py-1.5 pl-2 text-[11px] text-slate-500 dark:text-slate-400">
                                        {[tk.cliticsSummary, ...tk.phonologyRules]
                                          .filter(Boolean)
                                          .join(' | ') || '—'}
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>

                            {row.verification.phraseTree && (
                              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/50">
                                <div className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                  Recursive Phrase AST
                                </div>
                                <PhraseTreeView node={row.verification.phraseTree} />
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* PANEL 2: GOLDEN REGRESSION SUITE (26 TESTS + SHA-256 SEAL)            */}
      {/* ===================================================================== */}
      {subView === 'golden' && (
        <div className="space-y-5">
          <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900/70">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Golden Classical/MSA Regression Suite (26 Tests)
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Verifies zero regressions on original VSO/VOS/Maqsur cases alongside Forms I–X, clitics, weak/doubled phonology, dual/plural, Iḍāfah, 4-way Naʿt, Kāna/Inna, and strict negative HALT guards.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleRunGolden()}
                className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-700 dark:bg-blue-500 dark:hover:bg-blue-600"
              >
                <Play className="h-4 w-4" aria-hidden="true" />
                Run All 26 Golden Tests
              </button>
            </div>

            {goldenReport && (
              <div className="mt-4 flex flex-wrap items-center justify-between gap-4 border-t border-slate-100 pt-4 text-xs dark:border-slate-800">
                <div className="flex flex-wrap items-center gap-5 tabular-nums">
                  <span
                    className={`font-semibold ${
                      goldenReport.allPassed
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-rose-700 dark:text-rose-400'
                    }`}
                  >
                    {goldenReport.allPassed ? 'ALL PASS' : 'REGRESSION DETECTED'} ·{' '}
                    {goldenReport.passed} / {goldenReport.total}
                  </span>
                  <span className="text-slate-500 dark:text-slate-400">
                    Total runtime: {goldenReport.totalExecutionMs} ms
                  </span>
                </div>
                <div className="flex min-w-0 items-center gap-2">
                  <span className="text-slate-500 dark:text-slate-400">SHA-256 Seal:</span>
                  <code className="max-w-[220px] truncate font-mono text-[11px] text-slate-700 dark:text-slate-300 sm:max-w-xs">
                    {goldenReport.suiteSha256}
                  </code>
                  <button
                    type="button"
                    onClick={() => handleCopyHash(goldenReport.suiteSha256)}
                    className="text-blue-600 hover:underline dark:text-blue-400"
                  >
                    {copiedSeal === goldenReport.suiteSha256 ? 'Copied' : 'Copy'}
                  </button>
                </div>
              </div>
            )}

            {/* Category Filter */}
            <div className="mt-4 flex flex-wrap gap-1.5">
              {GOLDEN_CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setGoldenCategory(cat)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                    goldenCategory === cat
                      ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>

          {goldenReport && (
            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900/70">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500 dark:border-slate-800 dark:bg-slate-950/40 dark:text-slate-400">
                    <th className="py-2.5 pl-4 pr-2 font-medium">ID</th>
                    <th className="py-2.5 px-2 font-medium">Test Case</th>
                    <th className="py-2.5 px-2 font-medium">Arabic Input</th>
                    <th className="py-2.5 px-2 font-medium">Result</th>
                    <th className="py-2.5 px-2 font-medium">Diagnostics</th>
                    <th className="py-2.5 pl-2 pr-4 font-medium text-right">Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {filteredGoldenResults.map((r) => (
                    <tr key={r.testCase.id}>
                      <td className="py-2.5 pl-4 pr-2 font-mono font-semibold text-slate-700 dark:text-slate-300">
                        {r.testCase.id}
                      </td>
                      <td className="py-2.5 px-2">
                        <div className="font-medium text-slate-900 dark:text-slate-100">
                          {r.testCase.name}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {r.testCase.category}
                        </div>
                      </td>
                      <td
                        dir="rtl"
                        className="font-arabic py-2.5 px-2 text-sm text-slate-900 dark:text-slate-100"
                      >
                        {r.testCase.arabic}
                      </td>
                      <td className="py-2.5 px-2">
                        <span
                          className={`inline-flex items-center gap-1 font-semibold ${
                            r.passed
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-rose-700 dark:text-rose-400'
                          }`}
                        >
                          {r.passed ? (
                            <CheckCircle2 className="h-3.5 w-3.5" />
                          ) : (
                            <XCircle className="h-3.5 w-3.5" />
                          )}
                          {r.passed ? 'PASS' : 'FAIL'}
                        </span>
                      </td>
                      <td className="py-2.5 px-2 text-slate-600 dark:text-slate-400">
                        {r.diagnostics}
                      </td>
                      <td className="py-2.5 pl-2 pr-4 text-right font-mono tabular-nums whitespace-nowrap text-slate-500 dark:text-slate-400">
                        {r.executionMs} ms
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* PANEL 3: MORPHOLOGY & PHONOLOGY INSPECTOR + FORMS I–X SYNTHESIZER     */}
      {/* ===================================================================== */}
      {subView === 'inspector' && (
        <div className="space-y-6">
          {/* Interactive Word Analyzer */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900/70">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Word Clitic, Morphology &amp; Phonology Inspector
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Inspect step-by-step proclitic/enclitic peeling, Forms I–X template resolution, number/gender inflection, and weak-root iʿlāl / ibdāl / idghām rewrite rules.
            </p>

            <div className="mt-3 flex flex-wrap items-center gap-2">
              <input
                type="text"
                dir="rtl"
                value={inspectWord}
                onChange={(e) => setInspectWord(e.target.value)}
                aria-label="Arabic word to inspect"
                className="font-arabic w-full max-w-xs rounded-lg border border-slate-300 bg-slate-50 px-3.5 py-2 text-lg text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
              <span className="text-xs text-slate-500 dark:text-slate-400">
                {wordInspection.analyses.length} derivation(s) ·{' '}
                {wordInspection.cliticHypotheses.length} clitic segmentation(s)
              </span>
            </div>

            <div className="mt-3 flex flex-wrap gap-1.5">
              {INSPECTOR_PRESET_WORDS.map((item) => (
                <button
                  key={item.word}
                  type="button"
                  onClick={() => setInspectWord(item.word)}
                  className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs transition-colors ${
                    inspectWord === item.word
                      ? 'border-blue-600 bg-blue-50 text-blue-800 dark:border-blue-400 dark:bg-blue-950/50 dark:text-blue-200'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-300'
                  }`}
                >
                  <span dir="rtl" className="font-arabic text-sm">
                    {item.word}
                  </span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    {item.tag}
                  </span>
                </button>
              ))}
            </div>

            {/* Matched Derivations + Traces */}
            <div className="mt-4 space-y-3">
              {wordInspection.analyses.length === 0 ? (
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-950/40 dark:text-slate-400">
                  No Forms I–X root derivation matched{' '}
                  <span dir="rtl" className="font-arabic font-semibold">
                    {inspectWord}
                  </span>{' '}
                  in the current lexicon. Clitic hypotheses generated:{' '}
                  {wordInspection.cliticHypotheses.map((h) => h.stem).join(' · ')}.
                </div>
              ) : (
                wordInspection.analyses.slice(0, 6).map((a, idx) => (
                  <div
                    key={`${a.root}-${a.verbForm}-${a.slot}-${a.case}-${idx}`}
                    className="rounded-lg border border-slate-200 bg-slate-50/60 p-4 dark:border-slate-800 dark:bg-slate-950/40"
                  >
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <div className="flex flex-wrap items-baseline gap-2">
                        <span
                          dir="rtl"
                          className="font-arabic text-base font-semibold text-slate-900 dark:text-white"
                        >
                          {a.root}
                        </span>
                        <span className="text-xs font-medium text-blue-700 dark:text-blue-400">
                          Form {a.verbForm} · {a.pattern}
                        </span>
                        <span className="text-xs text-slate-500 dark:text-slate-400">
                          {rootClassArabicLabel(a.rootClass)}
                        </span>
                      </div>
                      <span className="font-mono text-xs text-slate-600 dark:text-slate-300">
                        {a.pos} · {a.gender} · {a.number} · {a.case} ·{' '}
                        {a.definite ? 'Def' : 'Indef'}
                      </span>
                    </div>

                    <div className="mt-1.5 text-xs text-slate-600 dark:text-slate-400">
                      {a.inflectionLabel}
                    </div>

                    {/* Clitic Peel Steps */}
                    {(a.clitics.proclitics.length > 0 || a.clitics.enclitic) && (
                      <div className="mt-2.5 border-t border-slate-200/80 pt-2 text-xs dark:border-slate-800">
                        <span className="font-semibold text-slate-700 dark:text-slate-300">
                          Clitic Segmentation:{' '}
                        </span>
                        {a.clitics.proclitics.map((p, i) => (
                          <span key={i} className="mr-2 text-slate-600 dark:text-slate-400">
                            [{p.surface} · {p.kind}]
                          </span>
                        ))}
                        <span
                          dir="rtl"
                          className="font-arabic mx-1 font-semibold text-slate-900 dark:text-slate-100"
                        >
                          {a.clitics.stem}
                        </span>
                        {a.clitics.enclitic && (
                          <span className="ml-2 text-blue-700 dark:text-blue-400">
                            [+{a.clitics.enclitic.surface} ·{' '}
                            {a.pos === 'V' ? 'OBJ' : 'GEN_POSS'} · P{a.clitics.enclitic.person}/
                            {a.clitics.enclitic.gender}/{a.clitics.enclitic.number}]
                          </span>
                        )}
                      </div>
                    )}

                    {/* Phonology Rewrite Trace */}
                    {a.phonologyTrace.length > 0 && (
                      <div className="mt-2.5 border-t border-slate-200/80 pt-2 dark:border-slate-800">
                        <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                          Phonological Rewrite Trace
                        </div>
                        <div className="mt-1 space-y-1">
                          {a.phonologyTrace.map((step, sIdx) => (
                            <div key={sIdx} className="text-xs text-slate-700 dark:text-slate-300">
                              <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                                {step.ruleId}
                              </span>{' '}
                              <span dir="rtl" className="font-arabic mx-1 font-semibold">
                                {step.before} ← {step.after}
                              </span>
                              <span className="text-slate-500 dark:text-slate-400">
                                ({step.arabicTerm}) — {step.explanation}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Interactive Root × Forms I–X Algorithmic Synthesizer */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900/70">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Algorithmic Root × Forms I–X Synthesizer (الأوزان العشرة)
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Select any root from the {corpus.roots.length}-root lexicon to derive all 10 verb measures with automatic weak/doubled phonology.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <label
                  htmlFor="synth-root-select"
                  className="text-xs font-medium text-slate-600 dark:text-slate-400"
                >
                  Root:
                </label>
                <select
                  id="synth-root-select"
                  value={selectedSynthRoot}
                  onChange={(e) => setSelectedSynthRoot(e.target.value)}
                  className="font-arabic rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                >
                  {corpus.roots.map((r) => (
                    <option key={r.root} value={r.root}>
                      {r.root} — {r.core_meaning}
                    </option>
                  ))}
                </select>
                <span className="text-xs font-medium text-blue-700 dark:text-blue-400">
                  {rootClassArabicLabel(synthRootClass)}
                </span>
              </div>
            </div>

            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                    <th className="pb-2 pr-2 font-medium">Form</th>
                    <th className="pb-2 px-2 font-medium">Past Active</th>
                    <th className="pb-2 px-2 font-medium">Past Passive</th>
                    <th className="pb-2 px-2 font-medium">Present Active</th>
                    <th className="pb-2 px-2 font-medium">Active Part.</th>
                    <th className="pb-2 px-2 font-medium">Passive Part.</th>
                    <th className="pb-2 pl-2 font-medium">Maṣdar</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {synthParadigms.map((p) => (
                    <tr key={p.form}>
                      <td className="py-2 pr-2 font-mono font-semibold text-slate-700 dark:text-slate-300">
                        {p.form}{' '}
                        <span className="font-arabic font-normal text-slate-500">
                          {p.arabicName}
                        </span>
                      </td>
                      <td dir="rtl" className="font-arabic py-2 px-2 text-base text-slate-900 dark:text-slate-100">
                        {p.pastActive.surface}
                        {p.pastActive.rulesApplied.length > 0 && (
                          <span className="ml-1 font-sans text-[10px] text-emerald-600 dark:text-emerald-400">
                            *
                          </span>
                        )}
                      </td>
                      <td dir="rtl" className="font-arabic py-2 px-2 text-base text-slate-700 dark:text-slate-300">
                        {p.pastPassive.surface}
                      </td>
                      <td dir="rtl" className="font-arabic py-2 px-2 text-base text-slate-900 dark:text-slate-100">
                        {p.presentActive.surface}
                        {p.presentActive.rulesApplied.length > 0 && (
                          <span className="ml-1 font-sans text-[10px] text-emerald-600 dark:text-emerald-400">
                            *
                          </span>
                        )}
                      </td>
                      <td dir="rtl" className="font-arabic py-2 px-2 text-base text-slate-900 dark:text-slate-100">
                        {p.activeParticiple.surface}
                      </td>
                      <td dir="rtl" className="font-arabic py-2 px-2 text-base text-slate-700 dark:text-slate-300">
                        {p.passiveParticiple.surface}
                      </td>
                      <td dir="rtl" className="font-arabic py-2 pl-2 text-base text-slate-700 dark:text-slate-300">
                        {p.masdar.surface}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Number & Gender Inflection Matrix for Active Participle */}
            <div className="mt-5 border-t border-slate-100 pt-4 dark:border-slate-800">
              <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Number &amp; Gender Inflection Matrix (Form I Active Participle)
              </div>
              <div className="mt-2.5 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                {inflectionPreview.map((inf, i) => (
                  <div
                    key={i}
                    className="rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 dark:border-slate-800 dark:bg-slate-950/40"
                  >
                    <div
                      dir="rtl"
                      className="font-arabic text-base font-medium text-slate-900 dark:text-slate-100"
                    >
                      {inf.surface}
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                      {inf.inflectionLabel}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
