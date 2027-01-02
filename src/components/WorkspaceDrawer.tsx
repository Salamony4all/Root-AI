import { useEffect, useState } from 'react';
import { Download, Play, Trash2, Upload, X } from 'lucide-react';
import type { ArabicOntologyPack } from '../engine/arabicOntology';
import { runGoldenRegressionSuite } from '../engine/coverageRunner';
import type { VerifiedFact } from '../engine/factStore';
import { runUnifiedCapabilitiesBenchmark } from '../engine/frontierBenchmark';
import type { HornRule } from '../engine/generalReasoner';
import type { LearnedLambdaSkill } from '../engine/lambdaLogicCore';
import type { LexiconCorpus } from '../engine/lexicon';
import {
  parseMarkdownSkill,
  type InstalledMarkdownSkill,
} from '../engine/skillMdAdapter';

type WorkspaceTab = 'session' | 'benchmarks' | 'knowledge';

interface BenchmarkRow {
  id: string;
  caseName: string;
  passed: boolean;
  timeMs: number;
  proof: string;
}

interface BenchmarkRun {
  label: string;
  passed: number;
  total: number;
  durationMs: number;
  bundleHash: string;
  rows: BenchmarkRow[];
}

export interface WorkspaceDrawerProps {
  open: boolean;
  onClose: () => void;
  messageCount: number;
  corpus: LexiconCorpus;
  ontology: ArabicOntologyPack;
  facts: VerifiedFact[];
  rules: HornRule[];
  installedSkills: InstalledMarkdownSkill[];
  learnedSkills: readonly LearnedLambdaSkill[];
  webSearchEnabled: boolean;
  onToggleWebSearch: () => void;
  onClearChat: () => void;
  onClearMemory: () => void;
  onUpdateInstalledSkills: (next: InstalledMarkdownSkill[]) => void;
  onExportState: () => Promise<void>;
}

const tabClass = (active: boolean) =>
  `rounded-lg px-3 py-1.5 text-xs font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 ${
    active
      ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-950'
      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100'
  }`;

const actionClass =
  'inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800';

function CountRow({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex items-center justify-between gap-4 py-1.5 text-sm">
      <span className="text-slate-600 dark:text-slate-300">{label}</span>
      <span className="font-mono text-xs tabular-nums text-slate-900 dark:text-slate-100">
        {value}
      </span>
    </div>
  );
}

function BenchmarkTable({ run }: { run: BenchmarkRun }) {
  return (
    <div className="space-y-2">
      <p className="text-sm text-slate-700 dark:text-slate-300">
        {run.label}: {run.passed}/{run.total} passed in {Math.round(run.durationMs)}ms
      </p>
      {run.bundleHash && (
        <p className="break-all font-mono text-[11px] text-slate-400 dark:text-slate-500">
          bundle {run.bundleHash}
        </p>
      )}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[520px] border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
              <th scope="col" className="py-2 pr-3 font-medium">Case</th>
              <th scope="col" className="py-2 pr-3 font-medium">Status</th>
              <th scope="col" className="py-2 pr-3 font-medium">Time</th>
              <th scope="col" className="py-2 font-medium">Proof</th>
            </tr>
          </thead>
          <tbody>
            {run.rows.map((row) => (
              <tr
                key={row.id}
                className="border-b border-slate-100 align-top dark:border-slate-800/60"
              >
                <td dir="auto" className="break-words py-2 pr-3 text-slate-800 dark:text-slate-200">
                  {row.caseName}
                </td>
                <td
                  className={`whitespace-nowrap py-2 pr-3 font-medium ${
                    row.passed
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-rose-700 dark:text-rose-400'
                  }`}
                >
                  {row.passed ? 'Passed' : 'Failed'}
                </td>
                <td className="whitespace-nowrap py-2 pr-3 font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  {row.timeMs.toFixed(1)}ms
                </td>
                <td className="break-all py-2 font-mono text-[11px] text-slate-400 dark:text-slate-500">
                  {row.proof ? `${row.proof.slice(0, 16)}...` : 'none'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function WorkspaceDrawer({
  open,
  onClose,
  messageCount,
  corpus,
  ontology,
  facts,
  rules,
  installedSkills,
  learnedSkills,
  webSearchEnabled,
  onToggleWebSearch,
  onClearChat,
  onClearMemory,
  onUpdateInstalledSkills,
  onExportState,
}: WorkspaceDrawerProps) {
  const [tab, setTab] = useState<WorkspaceTab>('session');
  const [running, setRunning] = useState<'unified' | 'core' | null>(null);
  const [unifiedRun, setUnifiedRun] = useState<BenchmarkRun | null>(null);
  const [coreRun, setCoreRun] = useState<BenchmarkRun | null>(null);
  const [benchmarkError, setBenchmarkError] = useState<string | null>(null);
  const [skillStatus, setSkillStatus] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const activeRuleCount = rules.filter((r) => r.enabled).length;
  const activeSkillCount =
    installedSkills.filter((s) => s.enabled).length + learnedSkills.length;

  const runUnified = async () => {
    setRunning('unified');
    setBenchmarkError(null);
    await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
    try {
      const result = await runUnifiedCapabilitiesBenchmark();
      setUnifiedRun({
        label: 'Unified Benchmark',
        passed: result.passedCases,
        total: result.totalCases,
        durationMs: result.totalDurationMs,
        bundleHash: result.bundleSha256,
        rows: result.cases.map((c) => ({
          id: c.id,
          caseName: c.title,
          passed: c.passed,
          timeMs: c.durationMs,
          proof: c.proofHash,
        })),
      });
    } catch (e) {
      setBenchmarkError(e instanceof Error ? e.message : String(e));
    } finally {
      setRunning(null);
    }
  };

  const runCore = async () => {
    setRunning('core');
    setBenchmarkError(null);
    await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
    try {
      const report = await runGoldenRegressionSuite(corpus);
      setCoreRun({
        label: 'Core Suite',
        passed: report.passed,
        total: report.total,
        durationMs: report.totalExecutionMs,
        bundleHash: report.suiteSha256,
        rows: report.results.map((r) => ({
          id: r.testCase.id,
          caseName: r.testCase.name,
          passed: r.passed,
          timeMs: r.executionMs,
          proof: report.suiteSha256,
        })),
      });
    } catch (e) {
      setBenchmarkError(e instanceof Error ? e.message : String(e));
    } finally {
      setRunning(null);
    }
  };

  const uploadSkills = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const bySlug = new Map(installedSkills.map((s) => [s.slug, s]));
    let added = 0;
    for (const file of Array.from(files)) {
      const content = await file.text();
      if (!content.trim()) continue;
      const parsed = await parseMarkdownSkill(content, {
        corpus,
        ontology,
        sourceKind: 'USER_MD',
      });
      bySlug.set(parsed.slug, parsed);
      added += 1;
    }
    const merged = Array.from(bySlug.values());
    onUpdateInstalledSkills(merged);
    setSkillStatus(
      added > 0
        ? `Uploaded ${added} skill file(s); ${merged.filter((s) => s.enabled).length} active.`
        : 'No valid Markdown skill content found in the uploaded file(s).'
    );
  };

  const exportState = async () => {
    setExporting(true);
    try {
      await onExportState();
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true" aria-label="Workspace">
      <button
        type="button"
        aria-label="Close workspace"
        onClick={onClose}
        className="fixed inset-0 bg-slate-950/35 backdrop-blur-[2px]"
      />
      <aside className="relative z-10 flex h-full w-full max-w-xl flex-col border-l border-slate-200 bg-white dark:border-slate-800 dark:bg-[#0B1120]">
        <div className="flex h-14 shrink-0 items-center justify-between border-b border-slate-200 px-5 dark:border-slate-800">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Workspace</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close workspace"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex shrink-0 gap-1 border-b border-slate-200 px-5 py-3 dark:border-slate-800" role="tablist" aria-label="Workspace sections">
          <button type="button" role="tab" aria-selected={tab === 'session'} onClick={() => setTab('session')} className={tabClass(tab === 'session')}>
            Session
          </button>
          <button type="button" role="tab" aria-selected={tab === 'benchmarks'} onClick={() => setTab('benchmarks')} className={tabClass(tab === 'benchmarks')}>
            Benchmarks
          </button>
          <button type="button" role="tab" aria-selected={tab === 'knowledge'} onClick={() => setTab('knowledge')} className={tabClass(tab === 'knowledge')}>
            Knowledge
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          {tab === 'session' && (
            <div className="space-y-6">
              <section aria-label="Session counts">
                <CountRow label="Messages" value={messageCount} />
                <CountRow label="Verified facts" value={facts.length} />
                <CountRow label="Active rules" value={activeRuleCount} />
                <CountRow label="Rules" value={rules.length} />
                <CountRow label="Active skills" value={activeSkillCount} />
                <CountRow label="Installed skills" value={installedSkills.length} />
                <CountRow label="Learned skills" value={learnedSkills.length} />
                <CountRow label="Corpus roots" value={corpus.roots.length} />
              </section>

              <section aria-label="Web search" className="flex items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-medium text-slate-900 dark:text-slate-100">Web search</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {webSearchEnabled ? 'Open web access is on.' : 'Local only; web access is off.'}
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={webSearchEnabled}
                  aria-label="Web search"
                  onClick={onToggleWebSearch}
                  className={`relative h-6 w-11 shrink-0 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 ${
                    webSearchEnabled ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'
                  }`}
                  style={{ borderRadius: '999px' }}
                >
                  <span
                    aria-hidden="true"
                    className="absolute top-0.5 h-5 w-5 bg-white transition-all"
                    style={{
                      borderRadius: '50%',
                      left: webSearchEnabled ? '22px' : '2px',
                    }}
                  />
                </button>
              </section>

              <section aria-label="Clear" className="flex flex-wrap gap-2">
                <button type="button" onClick={onClearChat} className={actionClass}>
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Clear chat
                </button>
                <button type="button" onClick={onClearMemory} className={actionClass}>
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Clear memory
                </button>
              </section>
            </div>
          )}

          {tab === 'benchmarks' && (
            <div className="space-y-6">
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={running !== null}
                  onClick={() => void runUnified()}
                  className={actionClass}
                >
                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                  {running === 'unified' ? 'Running...' : 'Run Unified Benchmark'}
                </button>
                <button
                  type="button"
                  disabled={running !== null}
                  onClick={() => void runCore()}
                  className={actionClass}
                >
                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                  {running === 'core' ? 'Running...' : 'Run Core Suite'}
                </button>
              </div>
              {benchmarkError && (
                <p role="alert" className="break-words text-sm text-rose-700 dark:text-rose-400">
                  {benchmarkError}
                </p>
              )}
              {unifiedRun && <BenchmarkTable run={unifiedRun} />}
              {coreRun && <BenchmarkTable run={coreRun} />}
              {!unifiedRun && !coreRun && !benchmarkError && (
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  No benchmark run yet this session.
                </p>
              )}
            </div>
          )}

          {tab === 'knowledge' && (
            <div className="space-y-6">
              <section aria-label="Verified facts">
                <h3 className="mb-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Verified facts ({facts.length})
                </h3>
                {facts.length === 0 ? (
                  <p className="text-sm text-slate-500 dark:text-slate-400">No verified facts yet.</p>
                ) : (
                  <ul className="space-y-2">
                    {facts.map((fact) => (
                      <li key={fact.id} className="text-sm">
                        <span dir="auto" className="break-words text-slate-800 dark:text-slate-200">
                          {fact.sentence}
                        </span>
                        <span className="block break-all font-mono text-[11px] text-slate-400 dark:text-slate-500">
                          proof {fact.proofHash.slice(0, 16)}...
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <section aria-label="Rules and skills">
                <h3 className="mb-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Rules ({activeRuleCount} active of {rules.length})
                </h3>
                <ul className="space-y-1">
                  {rules.slice(0, 50).map((rule) => (
                    <li key={rule.id} className="flex items-baseline justify-between gap-3 text-sm">
                      <span dir="auto" className="min-w-0 break-words text-slate-700 dark:text-slate-300">
                        {rule.name}
                      </span>
                      <span className="shrink-0 text-xs text-slate-400 dark:text-slate-500">
                        {rule.enabled ? 'enabled' : 'disabled'}
                      </span>
                    </li>
                  ))}
                </ul>
                {rules.length > 50 && (
                  <p className="mt-1 text-xs text-slate-400 dark:text-slate-500">
                    Showing first 50 rules.
                  </p>
                )}

                <h3 className="mb-2 mt-5 text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Skills ({activeSkillCount} active)
                </h3>
                {installedSkills.length === 0 && learnedSkills.length === 0 ? (
                  <p className="text-sm text-slate-500 dark:text-slate-400">No skills installed.</p>
                ) : (
                  <ul className="space-y-1">
                    {installedSkills.map((skill) => (
                      <li key={skill.id} className="flex items-baseline justify-between gap-3 text-sm">
                        <span dir="auto" className="min-w-0 break-words text-slate-700 dark:text-slate-300">
                          {skill.name}
                        </span>
                        <span className="shrink-0 text-xs text-slate-400 dark:text-slate-500">
                          {skill.enabled ? 'enabled' : 'disabled'}
                        </span>
                      </li>
                    ))}
                    {learnedSkills.map((skill) => (
                      <li key={skill.id} className="flex items-baseline justify-between gap-3 text-sm">
                        <span dir="auto" className="min-w-0 break-words text-slate-700 dark:text-slate-300">
                          {skill.name}
                        </span>
                        <span className="shrink-0 text-xs text-slate-400 dark:text-slate-500">
                          learned
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <section aria-label="Skill and state actions" className="space-y-3">
                <div className="flex flex-wrap gap-2">
                  <label className={`${actionClass} cursor-pointer focus-within:ring-2 focus-within:ring-slate-400`}>
                    <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                    Upload skill (.md)
                    <input
                      type="file"
                      multiple
                      accept=".md,.mdc,text/markdown"
                      className="sr-only"
                      onChange={(e) => {
                        void uploadSkills(e.target.files);
                        e.target.value = '';
                      }}
                    />
                  </label>
                  <button
                    type="button"
                    disabled={exporting}
                    onClick={() => void exportState()}
                    className={actionClass}
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    {exporting ? 'Exporting...' : 'Export state JSON'}
                  </button>
                </div>
                {skillStatus && (
                  <p role="status" className="break-words text-sm text-slate-600 dark:text-slate-300">
                    {skillStatus}
                  </p>
                )}
              </section>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
