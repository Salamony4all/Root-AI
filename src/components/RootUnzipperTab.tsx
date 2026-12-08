import { ChangeEvent, useMemo, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Download, RotateCcw, Upload } from 'lucide-react';
import {
  DEFAULT_LEXICON,
  LexiconCorpus,
  parseAndValidateCorpus,
} from '../engine/lexicon';
import { synthesizeWord } from '../engine/unzipper';

interface RootUnzipperTabProps {
  corpus: LexiconCorpus;
  isCustomCorpus: boolean;
  onCorpusLoaded: (corpus: LexiconCorpus, fileName: string) => void;
  onResetCorpus: () => void;
}

type CorpusViewSection = 'roots' | 'patterns' | 'proper_nouns';

export function RootUnzipperTab({
  corpus,
  isCustomCorpus,
  onCorpusLoaded,
  onResetCorpus,
}: RootUnzipperTabProps) {
  // Default to ف-ل-ق (index 5 in default lexicon) if present so the canonical فَلْق/فَلَق/فَالِق contrast is immediately visible
  const defaultRootIndex = Math.max(
    0,
    corpus.roots.findIndex((r) => r.root === 'ف-ل-ق')
  );
  const defaultPatternIndex = Math.max(
    0,
    corpus.patterns.findIndex((p) => p.pattern === 'فَعْل')
  );

  const [selectedRootIndex, setSelectedRootIndex] = useState<number>(defaultRootIndex);
  const [selectedPatternIndex, setSelectedPatternIndex] = useState<number>(defaultPatternIndex);
  const [corpusSection, setCorpusSection] = useState<CorpusViewSection>('roots');
  const [uploadErrors, setUploadErrors] = useState<string[]>([]);
  const [uploadSuccess, setUploadSuccess] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const safeRootIndex = selectedRootIndex < corpus.roots.length ? selectedRootIndex : 0;
  const safePatternIndex = selectedPatternIndex < corpus.patterns.length ? selectedPatternIndex : 0;

  const activeRoot = corpus.roots[safeRootIndex];
  const activePattern = corpus.patterns[safePatternIndex];

  const activeSynthesis = useMemo(() => {
    if (!activeRoot || !activePattern) return null;
    return synthesizeWord(activeRoot, activePattern);
  }, [activeRoot, activePattern]);

  const fullParadigm = useMemo(() => {
    if (!activeRoot) return [];
    return corpus.patterns.map((pat, idx) => ({
      index: idx,
      patternEntry: pat,
      synthesis: synthesizeWord(activeRoot, pat),
    }));
  }, [activeRoot, corpus.patterns]);

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadErrors([]);
    setUploadSuccess(null);

    try {
      const text = await file.text();
      const validation = parseAndValidateCorpus(text);
      if (!validation.valid || !validation.corpus) {
        setUploadErrors(validation.errors);
      } else {
        onCorpusLoaded(validation.corpus, file.name);
        setSelectedRootIndex(0);
        setSelectedPatternIndex(0);
        setUploadSuccess(
          `Loaded "${file.name}" (${validation.corpus.roots.length} roots, ${validation.corpus.patterns.length} patterns, ${validation.corpus.proper_nouns.length} proper nouns).`
        );
      }
    } catch (err) {
      setUploadErrors([
        `Failed to read file: ${err instanceof Error ? err.message : 'Unknown error'}`,
      ]);
    } finally {
      e.target.value = '';
    }
  };

  const handleExportJson = () => {
    const jsonText = JSON.stringify(corpus, null, 2);
    const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = isCustomCorpus ? 'mizan-custom-corpus.json' : 'mizan-default-corpus.json';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    URL.revokeObjectURL(url);
  };

  const handleReset = () => {
    setUploadErrors([]);
    setUploadSuccess(null);
    onResetCorpus();
    const falaqIdx = DEFAULT_LEXICON.roots.findIndex((r) => r.root === 'ف-ل-ق');
    const fa3lIdx = DEFAULT_LEXICON.patterns.findIndex((p) => p.pattern === 'فَعْل');
    setSelectedRootIndex(Math.max(0, falaqIdx));
    setSelectedPatternIndex(Math.max(0, fa3lIdx));
  };

  return (
    <div id="panel-unzipper" role="tabpanel" aria-labelledby="tab-unzipper" className="space-y-6">
      {/* Interactive Root × Pattern Synthesizer */}
      <section
        aria-labelledby="synthesizer-heading"
        className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 dark:border-slate-800 dark:bg-slate-900/70"
      >
        <div>
          <h1
            id="synthesizer-heading"
            className="text-xl font-semibold tracking-tight text-slate-950 text-balance dark:text-white"
          >
            Root Unzipper (Root × Pattern Algebra)
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Select any triliteral root and morphological pattern from the active lexicon to
            deterministically synthesize its surface form and structural meaning.
          </p>
        </div>

        <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-stretch">
          {/* Left: Root & Pattern Selectors */}
          <div className="space-y-5 lg:col-span-6">
            <div>
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                1. Select Triliteral Root ({corpus.roots.length})
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
                {corpus.roots.map((r, idx) => {
                  const active = idx === safeRootIndex;
                  return (
                    <button
                      key={`${r.root}-${idx}`}
                      type="button"
                      onClick={() => setSelectedRootIndex(idx)}
                      className={`flex flex-col items-start rounded-lg border px-3 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                        active
                          ? 'border-blue-600 bg-blue-50/80 text-slate-950 dark:border-blue-400 dark:bg-blue-950/40 dark:text-white'
                          : 'border-slate-200 bg-slate-50 text-slate-800 hover:border-slate-300 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-200 dark:hover:border-slate-600'
                      }`}
                    >
                      <span dir="rtl" lang="ar" className="font-arabic text-xl leading-snug">
                        {r.root}
                      </span>
                      <span className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                        {r.core_meaning}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                2. Select Morphological Pattern ({corpus.patterns.length})
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
                {corpus.patterns.map((p, idx) => {
                  const active = idx === safePatternIndex;
                  return (
                    <button
                      key={`${p.pattern}-${idx}`}
                      type="button"
                      onClick={() => setSelectedPatternIndex(idx)}
                      className={`flex flex-col items-start rounded-lg border px-3 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                        active
                          ? 'border-blue-600 bg-blue-50/80 text-slate-950 dark:border-blue-400 dark:bg-blue-950/40 dark:text-white'
                          : 'border-slate-200 bg-slate-50 text-slate-800 hover:border-slate-300 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-200 dark:hover:border-slate-600'
                      }`}
                    >
                      <span dir="rtl" lang="ar" className="font-arabic text-xl leading-snug">
                        {p.pattern}
                      </span>
                      <span className="mt-0.5 font-mono text-xs text-slate-500 dark:text-slate-400">
                        {p.pos} · {p.gender} · {p.role}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Right: Live Synthesis Output */}
          <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/70 p-6 lg:col-span-6 dark:border-slate-800 dark:bg-slate-950/70">
            {activeSynthesis ? (
              <>
                <div>
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span>Synthesized Surface Form</span>
                    <span className="font-mono">
                      {activeSynthesis.pos} · {activeSynthesis.gender} · {activeSynthesis.role}
                    </span>
                  </div>

                  <div
                    dir="rtl"
                    lang="ar"
                    data-testid="synthesized-word"
                    className="mt-4 py-4 text-center font-arabic text-6xl leading-relaxed font-bold text-slate-950 dark:text-white"
                  >
                    {activeSynthesis.word}
                  </div>

                  <p
                    data-testid="synthesized-meaning"
                    className="mt-2 text-center text-sm font-medium text-slate-700 dark:text-slate-300"
                  >
                    {activeSynthesis.structural_meaning}
                  </p>
                </div>

                {/* Radical Slot Alignment */}
                <div className="mt-6 space-y-4 border-t border-slate-200 pt-5 dark:border-slate-800">
                  <div className="grid grid-cols-3 gap-3 text-center">
                    {activeSynthesis.slots.map((s) => (
                      <div
                        key={s.slot}
                        className="rounded-lg border border-slate-200 bg-white px-3 py-2.5 dark:border-slate-800 dark:bg-slate-900"
                      >
                        <div className="font-mono text-xs text-slate-500 dark:text-slate-400">
                          {s.slot} ({s.patternLetter})
                        </div>
                        <div
                          dir="rtl"
                          lang="ar"
                          className="mt-1 font-arabic text-2xl font-bold text-slate-900 dark:text-slate-100"
                        >
                          {s.radical}
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-400">
                    <span>
                      Template:{' '}
                      <code className="font-mono font-medium text-slate-900 dark:text-slate-200">
                        {activeSynthesis.vowel_template}
                      </code>
                    </span>
                    <span>
                      Inflection:{' '}
                      <span className="font-medium text-slate-900 dark:text-slate-200">
                        {activeSynthesis.pos === 'V'
                          ? 'Invariable past verb'
                          : activeSynthesis.is_maqsur
                            ? 'Maqsur (taqdīrī Nom/Acc)'
                            : 'Explicit case (ُ Nom / َ Acc / ِ Gen)'}
                      </span>
                    </span>
                  </div>
                </div>
              </>
            ) : (
              <div className="py-12 text-center text-sm text-slate-500 dark:text-slate-400">
                Load at least one root and one pattern to synthesize words.
              </div>
            )}
          </div>
        </div>

        {/* Full Paradigm Expansion for Selected Root */}
        {activeRoot && fullParadigm.length > 0 && (
          <div className="mt-6 border-t border-slate-200 pt-5 dark:border-slate-800">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Full Paradigm Expansion for{' '}
                <span dir="rtl" lang="ar" className="font-arabic text-lg">
                  {activeRoot.root}
                </span>{' '}
                ({activeRoot.core_meaning})
              </h2>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                Click any row to inspect slot alignment
              </span>
            </div>

            <div className="mt-3 overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
                    <th className="px-4 py-2.5">Pattern</th>
                    <th className="px-4 py-2.5">Synthesized Word</th>
                    <th className="px-4 py-2.5">Template</th>
                    <th className="px-4 py-2.5">POS / Gender</th>
                    <th className="px-4 py-2.5">Structural Meaning</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {fullParadigm.map(({ index, synthesis }) => {
                    const isSelected = index === safePatternIndex;
                    return (
                      <tr
                        key={`${synthesis.pattern}-${index}`}
                        onClick={() => setSelectedPatternIndex(index)}
                        className={`cursor-pointer transition-colors ${
                          isSelected
                            ? 'bg-blue-50/60 dark:bg-blue-950/30'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                        }`}
                      >
                        <td
                          dir="rtl"
                          lang="ar"
                          className="px-4 py-2.5 font-arabic text-lg text-slate-800 dark:text-slate-200"
                        >
                          {synthesis.pattern}
                        </td>
                        <td
                          dir="rtl"
                          lang="ar"
                          className="px-4 py-2.5 font-arabic text-2xl font-bold text-slate-950 dark:text-white"
                        >
                          {synthesis.word}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-xs text-slate-600 dark:text-slate-400">
                          {synthesis.vowel_template}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-xs text-slate-700 dark:text-slate-300">
                          {synthesis.pos} / {synthesis.gender}
                        </td>
                        <td className="px-4 py-2.5 text-xs text-slate-600 dark:text-slate-300">
                          {synthesis.structural_meaning}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>

      {/* Corpus Manager (JSON Upload & Export + Lexicon Table Inspector) */}
      <section
        aria-labelledby="corpus-manager-heading"
        className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 dark:border-slate-800 dark:bg-slate-900/70"
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2
              id="corpus-manager-heading"
              className="text-base font-semibold text-slate-900 dark:text-slate-100"
            >
              Active Lexicon Corpus &amp; JSON Loader
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Import a custom root/pattern/proper-noun JSON corpus at runtime or export the active
              lexicon as a template.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              onChange={handleFileChange}
              aria-label="Upload custom corpus JSON file"
              className="sr-only"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-700 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:bg-blue-500 dark:text-slate-950 dark:hover:bg-blue-400"
            >
              <Upload className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Load Custom Corpus (JSON)</span>
            </button>

            <button
              type="button"
              onClick={handleExportJson}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Export JSON</span>
            </button>

            {isCustomCorpus && (
              <button
                type="button"
                onClick={handleReset}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-950 whitespace-nowrap shrink-0 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
              >
                <RotateCcw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Reset Default</span>
              </button>
            )}
          </div>
        </div>

        {uploadErrors.length > 0 && (
          <div
            role="alert"
            className="mt-4 rounded-lg border border-red-300 bg-red-50 p-3.5 text-xs text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300"
          >
            <div className="flex items-center gap-2 font-semibold">
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Corpus JSON Validation Failed</span>
            </div>
            <ul className="mt-1.5 space-y-1 font-mono">
              {uploadErrors.map((err, i) => (
                <li key={i}>• {err}</li>
              ))}
            </ul>
          </div>
        )}

        {uploadSuccess && (
          <div
            role="status"
            className="mt-4 flex items-center gap-2 rounded-lg border border-emerald-300 bg-emerald-50 p-3.5 text-xs font-medium text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300"
          >
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{uploadSuccess}</span>
          </div>
        )}

        {/* Section Selector for Corpus Tables */}
        <div className="mt-5 flex max-w-full flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1 w-fit dark:bg-slate-800">
          <button
            type="button"
            onClick={() => setCorpusSection('roots')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              corpusSection === 'roots'
                ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
            }`}
          >
            Roots ({corpus.roots.length})
          </button>
          <button
            type="button"
            onClick={() => setCorpusSection('patterns')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              corpusSection === 'patterns'
                ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
            }`}
          >
            Patterns ({corpus.patterns.length})
          </button>
          <button
            type="button"
            onClick={() => setCorpusSection('proper_nouns')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              corpusSection === 'proper_nouns'
                ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
            }`}
          >
            Maqsur Proper Nouns ({corpus.proper_nouns.length})
          </button>
        </div>

        <div className="mt-4 overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
          {corpusSection === 'roots' && (
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
                  <th className="px-4 py-2.5">Root</th>
                  <th className="px-4 py-2.5">Core Meaning</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {corpus.roots.map((r, i) => (
                  <tr key={`${r.root}-${i}`}>
                    <td
                      dir="rtl"
                      lang="ar"
                      className="px-4 py-2.5 font-arabic text-xl text-slate-900 dark:text-slate-100"
                    >
                      {r.root}
                    </td>
                    <td className="px-4 py-2.5 text-xs text-slate-700 dark:text-slate-300">
                      {r.core_meaning}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {corpusSection === 'patterns' && (
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
                  <th className="px-4 py-2.5">Pattern</th>
                  <th className="px-4 py-2.5">POS</th>
                  <th className="px-4 py-2.5">Gender</th>
                  <th className="px-4 py-2.5">Role</th>
                  <th className="px-4 py-2.5">Vowel Template</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {corpus.patterns.map((p, i) => (
                  <tr key={`${p.pattern}-${i}`}>
                    <td
                      dir="rtl"
                      lang="ar"
                      className="px-4 py-2.5 font-arabic text-xl text-slate-900 dark:text-slate-100"
                    >
                      {p.pattern}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-xs text-slate-800 dark:text-slate-200">
                      {p.pos}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-xs text-slate-800 dark:text-slate-200">
                      {p.gender}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-xs text-slate-600 dark:text-slate-400">
                      {p.role}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-xs text-slate-700 dark:text-slate-300">
                      {p.vowel_template}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {corpusSection === 'proper_nouns' && (
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
                  <th className="px-4 py-2.5">Surface</th>
                  <th className="px-4 py-2.5">Gender</th>
                  <th className="px-4 py-2.5">Implicit Cases (Taqdīrī)</th>
                  <th className="px-4 py-2.5">Gloss</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {corpus.proper_nouns.map((n, i) => (
                  <tr key={`${n.surface}-${i}`}>
                    <td
                      dir="rtl"
                      lang="ar"
                      className="px-4 py-2.5 font-arabic text-xl text-slate-900 dark:text-slate-100"
                    >
                      {n.surface}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-xs text-slate-800 dark:text-slate-200">
                      {n.gender}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-xs text-slate-700 dark:text-slate-300">
                      {n.implicit_cases.join(' / ')}
                    </td>
                    <td className="px-4 py-2.5 text-xs text-slate-600 dark:text-slate-400">
                      {n.gloss ?? '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>
    </div>
  );
}
