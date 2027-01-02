import { useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Database,
  Download,
  FileJson,
  FileText,
  Gauge,
  Layers,
  Network,
  Package,
  Play,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import {
  ArabicOntologyPack,
  DEFAULT_ARABIC_ONTOLOGY,
  exportOntologyJson,
  importOntologyJson,
} from '../engine/arabicOntology';
import { GoldenRegressionReport, runGoldenRegressionSuite } from '../engine/coverageRunner';
import {
  DialogueMessage,
  ParagraphSentenceSummary,
  UnifiedHornLaw,
} from '../engine/dialogue';
import {
  DOMAIN_PACK_CATALOG,
  DomainPackId,
  exportDomainPackJson,
} from '../engine/domainPacks';
import { formatAttrDisplay, formatIRAtom, IRFormulaLawNode, IRRuleNode } from '../engine/canonicalIR';
import { VerifiedFact } from '../engine/factStore';
import { FstRoundTripReport, verifyFstRoundTrip } from '../engine/fstMorphology';
import { HornRule, InferenceClosureResult } from '../engine/generalReasoner';
import type { LearnedLambdaSkill } from '../engine/lambdaLogicCore';
import { DEFAULT_LEXICON, LexiconCorpus } from '../engine/lexicon';
import {
  exportBulkRootPackJson,
  generate500RootStressPack,
  getOrBuildLexiconIndex,
  validateAndImportBulkRootPack,
} from '../engine/lexiconIndex';
import { exportMizanStateBundle } from '../engine/mizanCore';
import { MultiClauseMemory } from '../engine/multiClause';
import { QuantTemporalStore } from '../engine/quantTemporal';
import {
  InstalledMarkdownSkill,
  parseMarkdownSkill,
  STARTER_MODERN_MD_SKILLS,
} from '../engine/skillMdAdapter';
import { BottleneckStressReport, runBottleneckStressSuite } from '../engine/stressSuite';
import { projectLambdaToArabicRootAlgebra } from '../engine/stitchCompression';
import { evaluateCriticalBalance } from '../engine/criticalBalance';
import { computeArabicRuleCoverageLedger } from '../engine/arabicFourPillarRules';
import { getArabicSlabBaseSnapshot } from '../engine/arabicAutonomousRuleLearner';
import { compileLearnedRulesToOperators } from '../engine/executableRuleComposer';
import { getCompleteArabicCanonInventory } from '../engine/arabicCompleteAlgebraEngine';
import type { SituationWorldState } from '../engine/situationEngine';
import { runUnifiedCapabilitiesBenchmark } from '../engine/frontierBenchmark';
import { CriticalBalancePanel } from './CriticalBalancePanel';

// Drop 5: unified capabilities benchmark result (shape per frontierBenchmark;
// normalized defensively so minor field-name drift still renders).
interface UnifiedBenchmarkCase {
  id: string;
  title: string;
  passed: boolean;
  durationMs: number;
  detail: string;
  proofHash: string;
  exactMathVerified?: boolean;
}
interface UnifiedBenchmarkResult {
  totalCases: number;
  passedCases: number;
  passRate: number;
  hallucinations: number;
  totalDurationMs: number;
  bundleSha256: string;
  cases: UnifiedBenchmarkCase[];
}

function normalizeUnifiedBenchmark(raw: unknown): UnifiedBenchmarkResult {
  const r = (raw ?? {}) as Record<string, unknown>;
  const num = (v: unknown, fallback = 0) =>
    typeof v === 'number' && Number.isFinite(v) ? v : fallback;
  const str = (v: unknown) => (typeof v === 'string' ? v : '');
  const cases: UnifiedBenchmarkCase[] = (Array.isArray(r.cases) ? r.cases : []).map(
    (c, i) => {
      const o = (c ?? {}) as Record<string, unknown>;
      return {
        id: str(o.id) || `case-${i + 1}`,
        title: str(o.title) || str(o.name) || str(o.id) || `Case ${i + 1}`,
        passed: o.passed === true,
        durationMs: num(o.durationMs),
        detail: str(o.detail) || str(o.output) || str(o.mizanOutput) || str(o.summary),
        proofHash: str(o.proofHash) || str(o.proofSha256),
        exactMathVerified: o.exactMathVerified === true,
      };
    }
  );
  const totalCases = num(r.totalCases, cases.length);
  const passedCases = num(r.passedCases, cases.filter((c) => c.passed).length);
  const rawRate = num(r.passRate, totalCases > 0 ? passedCases / totalCases : 0);
  return {
    totalCases,
    passedCases,
    // Accept either a 0–1 fraction or a 0–100 percentage.
    passRate: rawRate > 1 ? rawRate / 100 : rawRate,
    hallucinations: num(r.hallucinations),
    totalDurationMs: num(r.totalDurationMs),
    bundleSha256: str(r.bundleSha256),
    cases,
  };
}
import type { DrawerSection } from './MinimalHeader';

function BidiText({ text }: { text: string }) {
  const parts = text.split(
    /([\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]+(?:[\s\-]+[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]+)*)/g
  );
  return (
    <span dir="ltr">
      {parts.map((part, idx) =>
        /[\u0600-\u06FF]/.test(part) ? (
          <bdi key={idx} dir="rtl" lang="ar" className="font-arabic">
            {part}
          </bdi>
        ) : (
          <span key={idx}>
            {'\u200E'}
            {part}
            {'\u200E'}
          </span>
        )
      )}
    </span>
  );
}

interface TestsKbDrawerProps {
  open: boolean;
  initialSection?: DrawerSection;
  onClose: () => void;
  activePacks: DomainPackId[];
  onApplyDomainPacks: (packIds: DomainPackId[]) => Promise<{ valid: boolean; errors: string[] }>;
  corpus: LexiconCorpus;
  onUpdateCorpus: (next: LexiconCorpus) => void;
  ontology: ArabicOntologyPack;
  onUpdateOntology: (next: ArabicOntologyPack) => void;
  installedSkills: InstalledMarkdownSkill[];
  learnedSkills?: readonly LearnedLambdaSkill[];
  synthesizedIRRules?: readonly IRRuleNode[];
  synthesizedFormulaLaws?: readonly IRFormulaLawNode[];
  verifiedProgramCount?: number;
  onRunSleepCompression?: () => Promise<void> | void;
  onClearLearnedSkills?: () => void;
  onUpdateInstalledSkills: (next: InstalledMarkdownSkill[]) => void;
  facts: VerifiedFact[];
  rules: HornRule[];
  unifiedLaws?: UnifiedHornLaw[];
  ruleDependencyGraph?: Record<string, string[]>;
  onReviseRule?: (ruleId: string, action: 'RETRACT' | 'RESTORE') => void;
  closure: InferenceClosureResult | null;
  quantStore: QuantTemporalStore;
  multiClauseMemory: MultiClauseMemory;
  proofChain: string[];
  onToggleRule: (ruleId: string) => void;
  onSeedFacts: () => Promise<void>;
  onClearMemory: () => void;
  onResetChat: () => void;
  onRunParagraph: (paragraph: string) => Promise<{
    merkleRoot: string;
    sentences: ParagraphSentenceSummary[];
    status: DialogueMessage['status'];
  }>;
  situationState?: SituationWorldState;
  openGapCount?: number;
  failedGapCount?: number;
  onRunBalanceCommand?: (cmd: string) => Promise<void> | void;
}

const SAMPLE_PARAGRAPH =
  'إذا قرأ الطالب الدرس فهمه.\nقرأ الطالب الدرس.\nالطالب الذي كتب الدرس مجتهد.';

export function TestsKbDrawer({
  open,
  initialSection = 'tests',
  onClose,
  activePacks,
  onApplyDomainPacks,
  corpus,
  onUpdateCorpus,
  ontology,
  onUpdateOntology,
  installedSkills,
  learnedSkills = [],
  synthesizedIRRules = [],
  synthesizedFormulaLaws = [],
  verifiedProgramCount = 0,
  onRunSleepCompression,
  onClearLearnedSkills,
  onUpdateInstalledSkills,
  facts,
  rules,
  unifiedLaws = [],
  ruleDependencyGraph = {},
  onReviseRule,
  closure,
  quantStore,
  multiClauseMemory,
  proofChain,
  onToggleRule,
  onSeedFacts,
  onClearMemory,
  onResetChat,
  onRunParagraph,
  situationState,
  openGapCount = 0,
  failedGapCount = 0,
  onRunBalanceCommand,
}: TestsKbDrawerProps) {
  const [section, setSection] = useState<DrawerSection>(initialSection);

  useEffect(() => {
    if (open) {
      setSection(initialSection);
    }
  }, [open, initialSection]);
  const [goldenReport, setGoldenReport] = useState<GoldenRegressionReport | null>(null);
  const [fstReport, setFstReport] = useState<FstRoundTripReport | null>(null);
  const [stressReport, setStressReport] = useState<BottleneckStressReport | null>(null);
  const [unifiedBenchmark, setUnifiedBenchmark] = useState<UnifiedBenchmarkResult | null>(null);
  const [runningUnifiedBenchmark, setRunningUnifiedBenchmark] = useState(false);
  const [unifiedBenchmarkError, setUnifiedBenchmarkError] = useState<string | null>(null);
  const [runningTests, setRunningTests] = useState(false);
  const [runningStress, setRunningStress] = useState(false);
  const [runningSleep, setRunningSleep] = useState(false);

  const [paragraphDraft, setParagraphDraft] = useState(SAMPLE_PARAGRAPH);
  const [runningParagraph, setRunningParagraph] = useState(false);
  const [paragraphOutput, setParagraphOutput] = useState<{
    merkleRoot: string;
    sentences: ParagraphSentenceSummary[];
    status: DialogueMessage['status'];
  } | null>(null);

  const [bundleExportStatus, setBundleExportStatus] = useState<string | null>(null);
  const [packStatusMsg, setPackStatusMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [copiedPackId, setCopiedPackId] = useState<DomainPackId | null>(null);

  const [showImportEditor, setShowImportEditor] = useState(false);
  const [importDraft, setImportDraft] = useState('');
  const [importError, setImportError] = useState<string | null>(null);
  const [copiedOntology, setCopiedOntology] = useState(false);

  const [showRootPackEditor, setShowRootPackEditor] = useState(false);
  const [rootPackDraft, setRootPackDraft] = useState('');
  const [rootPackMessage, setRootPackMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [copiedRootPack, setCopiedRootPack] = useState(false);

  const [showSkillEditor, setShowSkillEditor] = useState(false);
  const [skillDraft, setSkillDraft] = useState('');
  const [skillStatusMsg, setSkillStatusMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const handleRunParagraph = async () => {
    const clean = paragraphDraft.trim();
    if (!clean) return;
    setRunningParagraph(true);
    try {
      const res = await onRunParagraph(clean);
      setParagraphOutput(res);
    } finally {
      setRunningParagraph(false);
    }
  };

  const handleExportStateBundle = async () => {
    const bundle = await exportMizanStateBundle({
      activePacks,
      corpus,
      ontology,
      facts,
      rules,
      quantStore,
      multiClauseMemory,
      proofChain,
    });
    const json = JSON.stringify(bundle, null, 2);
    void navigator.clipboard?.writeText(json).catch(() => {});
    try {
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `mizan-proof-bundle-${bundle.bundleSha256.slice(0, 8)}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch {
      // Fallback already copied to clipboard
    }
    setBundleExportStatus(`Exported SHA-256 ${bundle.bundleSha256.slice(0, 12)}…`);
    window.setTimeout(() => setBundleExportStatus(null), 3200);
  };

  const handleToggleDomainPack = async (packId: DomainPackId) => {
    if (packId === 'general') {
      const res = await onApplyDomainPacks(['general']);
      setPackStatusMsg({
        ok: res.valid,
        text: res.valid
          ? 'Active Pack: General Classical/MSA Core.'
          : `Gatekeeper Rejected: ${res.errors.join(' ')}`,
      });
      return;
    }
    const exists = activePacks.includes(packId);
    const nextIds: DomainPackId[] = exists
      ? activePacks.filter((id) => id !== packId)
      : [...activePacks, packId];
    const res = await onApplyDomainPacks(nextIds.length > 0 ? nextIds : ['general']);
    setPackStatusMsg({
      ok: res.valid,
      text: res.valid
        ? `${exists ? 'Unloaded' : 'Loaded & Gatekeeper-verified'} ${DOMAIN_PACK_CATALOG[packId].name} pack.`
        : `Gatekeeper Rejected: ${res.errors.join(' ')}`,
    });
  };

  const handleCopyDomainPackJson = (packId: DomainPackId) => {
    void navigator.clipboard?.writeText(exportDomainPackJson(packId)).catch(() => {});
    setCopiedPackId(packId);
    window.setTimeout(() => setCopiedPackId(null), 1600);
  };

  const handleRunUnifiedBenchmark = async () => {
    setRunningUnifiedBenchmark(true);
    setUnifiedBenchmarkError(null);
    await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
    try {
      setUnifiedBenchmark(normalizeUnifiedBenchmark(await runUnifiedCapabilitiesBenchmark()));
    } catch (e) {
      setUnifiedBenchmarkError(e instanceof Error ? e.message : String(e));
    } finally {
      setRunningUnifiedBenchmark(false);
    }
  };

  const handleRunStressSuite = async () => {
    setRunningStress(true);
    try {
      const report = await runBottleneckStressSuite(corpus, ontology);
      setStressReport(report);
    } finally {
      setRunningStress(false);
    }
  };

  const handleRunAllSuites = async () => {
    setRunningTests(true);
    await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
    try {
      const [golden, fst] = await Promise.all([
        runGoldenRegressionSuite(corpus),
        verifyFstRoundTrip(corpus),
      ]);
      setGoldenReport(golden);
      setFstReport(fst);
    } finally {
      setRunningTests(false);
    }
  };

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

  const handleExportOntology = () => {
    const json = exportOntologyJson(ontology);
    void navigator.clipboard?.writeText(json).catch(() => {});
    setCopiedOntology(true);
    window.setTimeout(() => setCopiedOntology(false), 1800);
  };

  const handleOpenImport = () => {
    setImportDraft(exportOntologyJson(ontology));
    setImportError(null);
    setShowImportEditor(true);
  };

  const handleApplyImport = () => {
    const res = importOntologyJson(importDraft);
    if (!res.valid || !res.ontology) {
      setImportError(res.errors.join(' '));
      return;
    }
    onUpdateOntology(res.ontology);
    setImportError(null);
    setShowImportEditor(false);
  };

  const indexStats = getOrBuildLexiconIndex(corpus);

  const handleLoad500StressPack = () => {
    const pack = generate500RootStressPack(corpus, ontology, 500);
    onUpdateCorpus(pack.corpus);
    onUpdateOntology(pack.ontology);
    const idx = getOrBuildLexiconIndex(pack.corpus);
    setRootPackMessage({
      ok: true,
      text: `Loaded ${idx.indexedRootCount} roots (${idx.totalIndexedSkeletons.toLocaleString()} O(1) skeletons built in ${idx.buildMs.toFixed(2)} ms · Sound ${pack.classBreakdown.sound} · Hollow ${pack.classBreakdown.hollow} · Defective ${pack.classBreakdown.defective} · Assim ${pack.classBreakdown.assimilated} · Doubled ${pack.classBreakdown.doubled}).`,
    });
  };

  const handleLoadV6Rom = async () => {
    try {
      const res0 = await fetch('/data/v6-roots.pack.json');
      if (!res0.ok) throw new Error(`HTTP ${res0.status}`);
      const res = validateAndImportBulkRootPack(await res0.text(), corpus, ontology);
      if (!res.valid || !res.corpus || !res.ontology) {
        setRootPackMessage({ ok: false, text: `ROM rejected: ${res.errors.join(' ')}` });
        return;
      }
      onUpdateCorpus(res.corpus);
      onUpdateOntology(res.ontology);
      const idx = getOrBuildLexiconIndex(res.corpus);
      setRootPackMessage({
        ok: true,
        text: `Loaded v6 ROM: +${res.addedRoots} roots (${res.skippedRoots} duplicates). ${idx.indexedRootCount} roots / ${idx.totalIndexedSkeletons.toLocaleString()} skeletons indexed in ${idx.buildMs.toFixed(0)} ms.`,
      });
    } catch (err) {
      setRootPackMessage({ ok: false, text: `ROM load failed: ${err instanceof Error ? err.message : String(err)}` });
    }
  };

  const handleResetSeedRoots = () => {
    onUpdateCorpus(DEFAULT_LEXICON);
    onUpdateOntology(DEFAULT_ARABIC_ONTOLOGY);
    setRootPackMessage({
      ok: true,
      text: `Restored ${DEFAULT_LEXICON.roots.length} curated Classical/MSA seed roots.`,
    });
  };

  const handleExportRootPack = () => {
    const json = exportBulkRootPackJson(corpus, ontology);
    void navigator.clipboard?.writeText(json).catch(() => {});
    setCopiedRootPack(true);
    window.setTimeout(() => setCopiedRootPack(false), 1800);
  };

  const handleOpenRootPackImport = () => {
    setRootPackDraft(
      JSON.stringify(
        [
          {
            root: 'س-ف-ر',
            class: 'sound',
            bitmask10: 7,
            gloss: 'travel / journey',
            human: false,
            ontologyLinks: [{ kind: 'ENTAILS', target: 'ذ-ه-ب', label: 'Traveling entails departing' }],
          },
        ],
        null,
        2
      )
    );
    setRootPackMessage(null);
    setShowRootPackEditor(true);
  };

  const handleApplyRootPackImport = () => {
    const res = validateAndImportBulkRootPack(rootPackDraft, corpus, ontology);
    if (!res.valid || !res.corpus || !res.ontology) {
      setRootPackMessage({
        ok: false,
        text: `Gatekeeper Rejected: ${res.errors.join(' ')}`,
      });
      return;
    }
    onUpdateCorpus(res.corpus);
    onUpdateOntology(res.ontology);
    setRootPackMessage({
      ok: true,
      text: `Imported +${res.addedRoots} root(s) and +${res.addedOntologyLinks} ontology link(s) (${res.indexStats?.indexedRootCount ?? res.corpus.roots.length} roots indexed in ${res.indexStats?.buildMs.toFixed(2) ?? '0.00'} ms).`,
    });
    setShowRootPackEditor(false);
  };

  const handleLoadStarterMdSkills = async () => {
    const parsedList = await Promise.all(
      STARTER_MODERN_MD_SKILLS.map((item) =>
        parseMarkdownSkill(item.markdown, {
          corpus,
          ontology,
          sourceKind: 'BUILTIN',
        })
      )
    );
    const bySlug = new Map(installedSkills.map((s) => [s.slug, s]));
    for (const sk of parsedList) {
      bySlug.set(sk.slug, sk);
    }
    const merged = Array.from(bySlug.values());
    onUpdateInstalledSkills(merged);
    setSkillStatusMsg({
      ok: true,
      text: `Loaded ${parsedList.length} modern .md skill preset(s) (${merged.filter((s) => s.enabled).length} active).`,
    });
  };

  const handleInstallPastedSkill = async () => {
    const clean = skillDraft.trim();
    if (!clean) {
      setSkillStatusMsg({ ok: false, text: 'Paste a SKILL.md or .mdc specification before installing.' });
      return;
    }
    const parsed = await parseMarkdownSkill(clean, {
      corpus,
      ontology,
      sourceKind: 'USER_MD',
    });
    const next = [...installedSkills.filter((s) => s.slug !== parsed.slug), parsed];
    onUpdateInstalledSkills(next);
    setSkillDraft('');
    setShowSkillEditor(false);
    setSkillStatusMsg({
      ok: true,
      text: `Installed "${parsed.name}" (${parsed.directives.length} rules, ${parsed.activeRoots.length} Arabic roots).`,
    });
  };

  const handleUploadMdSkillFiles = async (files: FileList | null) => {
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
      added++;
    }
    const merged = Array.from(bySlug.values());
    onUpdateInstalledSkills(merged);
    setSkillStatusMsg({
      ok: added > 0,
      text:
        added > 0
          ? `Uploaded & grounded ${added} .md skill file(s) (${merged.filter((s) => s.enabled).length} active).`
          : 'No valid Markdown skill content found in uploaded file(s).',
    });
  };

  const handleToggleInstalledSkill = (slug: string) => {
    onUpdateInstalledSkills(
      installedSkills.map((s) => (s.slug === slug ? { ...s, enabled: !s.enabled } : s))
    );
  };

  const handleRemoveInstalledSkill = (slug: string) => {
    onUpdateInstalledSkills(installedSkills.filter((s) => s.slug !== slug));
    setSkillStatusMsg({ ok: true, text: `Removed skill "${slug}".` });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label="Tests and Knowledge Base"
    >
      {/* Backdrop */}
      <button
        type="button"
        aria-label="Close drawer backdrop"
        onClick={onClose}
        className="fixed inset-0 bg-slate-950/35 backdrop-blur-[2px]"
      />

      {/* Slide-Over Panel */}
      <aside className="relative z-10 flex h-full w-full max-w-xl flex-col border-l border-slate-200 bg-white dark:border-slate-800 dark:bg-[#0B1120]">
        {/* Drawer Header */}
        <div className="flex h-14 shrink-0 items-center justify-between border-b border-slate-200 px-5 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Tests &amp; Knowledge Base
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close drawer"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Drawer Segmented Switch */}
        <div className="shrink-0 border-b border-slate-200 px-5 py-2.5 dark:border-slate-800">
          <div className="grid grid-cols-5 gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-900">
            <button
              type="button"
              onClick={() => setSection('tests')}
              className={`whitespace-nowrap rounded-md px-1.5 py-1.5 text-xs font-medium tabular-nums transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                section === 'tests'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-50'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              Tests ({goldenReport ? `${goldenReport.passed}/${goldenReport.total}` : '26'})
            </button>
            <button
              type="button"
              onClick={() => setSection('kb')}
              className={`whitespace-nowrap rounded-md px-1.5 py-1.5 text-xs font-medium tabular-nums transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                section === 'kb'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-50'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              KB ({facts.length})
            </button>
            <button
              type="button"
              onClick={() => setSection('skills')}
              className={`whitespace-nowrap rounded-md px-1.5 py-1.5 text-xs font-medium tabular-nums transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                section === 'skills'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-50'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              Skills ({installedSkills.filter((s) => s.enabled).length + learnedSkills.length + synthesizedIRRules.filter((r) => (r.id ?? '').startsWith('IRR-IND-')).length + synthesizedFormulaLaws.length})
            </button>
            <button
              type="button"
              onClick={() => setSection('ontology')}
              className={`whitespace-nowrap rounded-md px-1.5 py-1.5 text-xs font-medium tabular-nums transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                section === 'ontology'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-50'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              Roots ({corpus.roots.length})
            </button>
            <button
              type="button"
              onClick={() => setSection('balance')}
              className={`whitespace-nowrap rounded-md px-1.5 py-1.5 text-xs font-medium tabular-nums transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                section === 'balance'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-50'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              Balance
            </button>
          </div>
        </div>

        {/* Drawer Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4">
          {section === 'balance' ? (
            <div className="space-y-3">
              {(() => {
                const arLedger = computeArabicRuleCoverageLedger(
                  situationState?.webArabicRules ?? []
                );
                const slabBase = getArabicSlabBaseSnapshot();
                const autoState = situationState?.autonomousLanguageLearning;
                const seededRootsCount = autoState?.seededRoots.length ?? 0;
                const drillsPassed = autoState?.totalDrillsPassed ?? 0;
                const drillsTotal = autoState?.totalDrillsRun ?? 0;
                const masteryPct = autoState?.cumulativeFluencyMasteryPct ?? 0;
                const episodesCount = autoState?.trainingEpisodes.length ?? 0;
                const compiledOps = compileLearnedRulesToOperators(
                  situationState?.webArabicRules ?? [],
                  autoState
                );
                const learnedCompiledOps = compiledOps.filter(
                  (o) => o.origin === 'WEB_LEARNED'
                );
                const compositionsExecuted = autoState?.compositionsExecuted ?? 0;
                const canonInv = getCompleteArabicCanonInventory(situationState?.webArabicRules ?? []);
                return (
                  <div
                    data-testid="drawer-arabic-four-pillar-coverage"
                    className="rounded-xl border border-indigo-200/80 bg-indigo-50/35 p-3.5 dark:border-indigo-900/60 dark:bg-indigo-950/25"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-indigo-200/60 pb-2 dark:border-indigo-900/50">
                      <div>
                        <h3 className="text-xs font-semibold uppercase tracking-wide text-indigo-900 dark:text-indigo-300">
                          Complete Arabic Algebra · Read · Write · Generate
                        </h3>
                        <div className="mt-0.5 font-mono text-[10px] text-slate-600 dark:text-slate-300">
                          {canonInv.alphabetLetters} Letters · {canonInv.makharijPoints} Makhārij · {canonInv.totalCanonicalChapters}/{canonInv.totalCanonicalChapters} Canonical Chapters · {canonInv.fasahahConditions}/9 Faṣāḥah
                        </div>
                        <div dir="rtl" lang="ar" className="font-arabic text-[11px] text-slate-500 dark:text-slate-400">
                          الأساس البرمجي ({slabBase.totalSlabBaseRules} قاعدة) ← قراءة وكتابة وتوليد وتوسّع تلقائي
                        </div>
                      </div>
                      <span className="font-mono text-[11px] font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                        {arLedger.totalActiveRules}/{arLedger.finiteCanonicalTarget} ({arLedger.overallCoveragePercent}%)
                      </span>
                    </div>
                    <div className="mt-2.5 grid grid-cols-4 gap-2 font-mono text-[11px] tabular-nums">
                      {arLedger.pillars.map((p) => (
                        <div
                          key={p.pillar}
                          className="rounded-lg border border-slate-200/80 bg-white/90 px-2 py-1.5 dark:border-slate-800 dark:bg-slate-950/60"
                        >
                          <div dir="rtl" lang="ar" className="font-arabic text-xs font-semibold text-slate-900 dark:text-slate-100">
                            {p.labelAr}
                          </div>
                          <div className="mt-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                            {p.coveragePercent}%
                          </div>
                          <div className="text-[10px] text-slate-500 dark:text-slate-400">
                            {p.builtInRules}+{p.webAcquiredRules}w
                          </div>
                        </div>
                      ))}
                    </div>
                    <div className="mt-2.5 grid grid-cols-3 gap-2 rounded-lg border border-indigo-200/60 bg-white/85 px-2.5 py-2 font-mono text-[10px] tabular-nums dark:border-indigo-900/50 dark:bg-slate-950/60 sm:grid-cols-6">
                      <div>
                        <div className="text-slate-500 dark:text-slate-400">Slab Base</div>
                        <strong className="text-xs text-slate-900 dark:text-slate-100">
                          {slabBase.totalSlabBaseRules}
                        </strong>
                      </div>
                      <div>
                        <div className="text-slate-500 dark:text-slate-400">Seeded Roots</div>
                        <strong className="text-xs text-emerald-700 dark:text-emerald-400">
                          {seededRootsCount}
                        </strong>
                      </div>
                      <div>
                        <div className="text-slate-500 dark:text-slate-400">FST Drills</div>
                        <strong className="text-xs text-slate-900 dark:text-slate-100">
                          {drillsPassed}/{drillsTotal}
                        </strong>
                      </div>
                      <div>
                        <div className="text-slate-500 dark:text-slate-400">Live Ops</div>
                        <strong
                          data-testid="drawer-live-ops-count"
                          className="text-xs text-indigo-700 dark:text-indigo-300"
                        >
                          {compiledOps.length}
                          {learnedCompiledOps.length > 0 ? ` (+${learnedCompiledOps.length}w)` : ''}
                        </strong>
                      </div>
                      <div>
                        <div className="text-slate-500 dark:text-slate-400">Composed</div>
                        <strong
                          data-testid="drawer-compositions-count"
                          className="text-xs text-emerald-700 dark:text-emerald-400"
                        >
                          {compositionsExecuted}
                        </strong>
                      </div>
                      <div>
                        <div className="text-slate-500 dark:text-slate-400">Mastery</div>
                        <strong className="text-xs text-indigo-700 dark:text-indigo-300">
                          {episodesCount > 0 ? `${masteryPct}%` : 'Auto'}
                        </strong>
                      </div>
                    </div>
                    {autoState && autoState.seededRoots.length > 0 && (
                      <div dir="rtl" lang="ar" className="mt-2 flex flex-wrap gap-1.5 font-arabic text-[11px]">
                        {autoState.seededRoots.slice(0, 8).map((r) => (
                          <span
                            key={r.root}
                            className="rounded-md border border-emerald-200/80 bg-white px-2 py-0.5 text-emerald-900 dark:border-emerald-900/50 dark:bg-slate-950/70 dark:text-emerald-300"
                          >
                            ({r.root}) · {r.rootClassAr}
                          </span>
                        ))}
                      </div>
                    )}
                    {onRunBalanceCommand && (
                      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-1.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            data-testid="drawer-codec-read-btn"
                            onClick={async () => {
                              await onRunBalanceCommand('اقرأ جبرياً: إنما العلم كالنور يهدي العقول');
                              onClose();
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-white px-2.5 py-1 text-[11px] font-medium text-indigo-700 transition-colors hover:bg-indigo-50 dark:border-indigo-800 dark:bg-slate-900 dark:text-indigo-300"
                          >
                            Read
                          </button>
                          <button
                            type="button"
                            data-testid="drawer-codec-write-btn"
                            onClick={async () => {
                              await onRunBalanceCommand('اكتب جملة من جذر ح-ك-م بأسلوب القصر والحال');
                              onClose();
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-white px-2.5 py-1 text-[11px] font-medium text-indigo-700 transition-colors hover:bg-indigo-50 dark:border-indigo-800 dark:bg-slate-900 dark:text-indigo-300"
                          >
                            Write
                          </button>
                          <button
                            type="button"
                            data-testid="drawer-codec-generate-btn"
                            onClick={async () => {
                              await onRunBalanceCommand('ولّد نصاً فصيحاً عن الشمس');
                              onClose();
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-white px-2.5 py-1 text-[11px] font-medium text-indigo-700 transition-colors hover:bg-indigo-50 dark:border-indigo-800 dark:bg-slate-900 dark:text-indigo-300"
                          >
                            Generate
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            await onRunBalanceCommand('التغطية الكاملة للعربية');
                            onClose();
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                        >
                          Inspect Canon
                        </button>
                      </div>
                    )}
                  </div>
                );
              })()}
              {situationState?.morphoTheoryState &&
                (situationState.morphoTheoryState.concreteLaws.length > 0 ||
                  situationState.morphoTheoryState.rootMetaLaws.length > 0 ||
                  (situationState.morphoTheoryState.latentHypotheses?.length ?? 0) > 0) && (
                  <div
                    data-testid="drawer-morpho-theory-summary"
                    className="rounded-xl border border-emerald-200/80 bg-emerald-50/50 p-3.5 dark:border-emerald-900/60 dark:bg-emerald-950/30"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-emerald-200/60 pb-2 dark:border-emerald-900/50">
                      <h3 className="text-xs font-semibold uppercase tracking-wide text-emerald-800 dark:text-emerald-300">
                        Active Arabic Morpho-Algebraic Theory
                      </h3>
                      <span className="font-mono text-[11px] font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                        Δ_MDL +{situationState.morphoTheoryState.totalMdlGainBits.toFixed(1)}b
                      </span>
                    </div>
                    <div className="mt-2 grid grid-cols-4 gap-2 font-mono text-[11px] tabular-nums">
                      <div>
                        <div className="text-[10px] text-slate-500 dark:text-slate-400">Episodes</div>
                        <strong className="text-slate-900 dark:text-slate-100">
                          {situationState.morphoTheoryState.episodes.length}
                        </strong>
                      </div>
                      <div>
                        <div className="text-[10px] text-slate-500 dark:text-slate-400">Meta-Laws</div>
                        <strong className="text-emerald-700 dark:text-emerald-400">
                          {situationState.morphoTheoryState.rootMetaLaws.length}
                        </strong>
                      </div>
                      <div>
                        <div className="text-[10px] text-slate-500 dark:text-slate-400">Causal / Ref</div>
                        <strong className="text-slate-900 dark:text-slate-100">
                          {situationState.morphoTheoryState.concreteLaws.length}
                          {situationState.morphoTheoryState.concreteLaws.some((l) => l.status === 'REFINED')
                            ? ` (${situationState.morphoTheoryState.concreteLaws.filter((l) => l.status === 'REFINED').length}R)`
                            : ''}
                        </strong>
                      </div>
                      <div>
                        <div className="text-[10px] text-slate-500 dark:text-slate-400">Latent π</div>
                        <strong className="text-amber-700 dark:text-amber-400">
                          {situationState.morphoTheoryState.latentHypotheses?.length ?? 0}
                        </strong>
                      </div>
                    </div>
                    <div className="mt-2 space-y-1.5 border-t border-emerald-200/60 pt-2 dark:border-emerald-900/50">
                      {situationState.morphoTheoryState.rootMetaLaws.map((m) => (
                        <div
                          key={m.id}
                          dir="ltr"
                          className="truncate font-mono text-[11px] text-emerald-900 dark:text-emerald-200"
                        >
                          {m.id}: {m.formalNotation}
                        </div>
                      ))}
                      {situationState.morphoTheoryState.concreteLaws.map((l) => (
                        <div
                          key={l.id}
                          dir="ltr"
                          className={`truncate font-mono text-[11px] ${
                            l.status === 'REFINED'
                              ? 'text-sky-800 dark:text-sky-300'
                              : 'text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {l.id}{l.status === 'REFINED' ? ' [REFINED]' : ''}: {l.formalNotation}
                        </div>
                      ))}
                      {(situationState.morphoTheoryState.latentHypotheses ?? []).map((lc) => (
                        <div
                          key={lc.id}
                          dir="ltr"
                          className="truncate font-mono text-[11px] text-amber-800 dark:text-amber-300"
                        >
                          {lc.id}({lc.targetVarName}): S+=[{lc.positiveEntities.join(',')}] vs S-=[{lc.counterexampleEntities.join(',')}]
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              <CriticalBalancePanel
                report={evaluateCriticalBalance({
                  corpus,
                  facts,
                  rules,
                  closure,
                  situationState,
                  learnedSkills,
                  openGapCount,
                  failedGapCount,
                })}
                onRunRebalance={async () => {
                  if (onRunBalanceCommand) {
                    await onRunBalanceCommand('/balance stabilize');
                  }
                }}
                onRunBalanceCommand={async (cmd) => {
                  if (onRunBalanceCommand) {
                    await onRunBalanceCommand(cmd);
                    onClose();
                  }
                }}
              />
            </div>
          ) : section === 'tests' ? (
            <div className="space-y-4">
              {/* Drop 5: Unified Capabilities Benchmark (10 cases) */}
              <div
                data-testid="unified-benchmark"
                className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-950/60"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-1.5">
                      <Sparkles className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                      <span className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
                        Unified Capabilities Benchmark
                        {unifiedBenchmark
                          ? ` (${unifiedBenchmark.passedCases}/${unifiedBenchmark.totalCases} PASS · ${(unifiedBenchmark.passRate * 100).toFixed(0)}%)`
                          : ' (10 cases)'}
                      </span>
                    </div>
                    <p className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                      {unifiedBenchmarkError
                        ? `Benchmark failed: ${unifiedBenchmarkError}`
                        : unifiedBenchmark
                          ? `${unifiedBenchmark.totalDurationMs.toFixed(1)} ms · hallucinations ${unifiedBenchmark.hallucinations} · bundle SHA-256 ${unifiedBenchmark.bundleSha256.slice(0, 14)}… · verified: false`
                          : 'EN/AR LP · CPM · Nest2D · truss · stability · cross-modal · MizanIR bridge · MUTASHABIH · cyclic DAG HALT — authored smoke, not sealed; verified: false'}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={runningUnifiedBenchmark}
                    onClick={() => void handleRunUnifiedBenchmark()}
                    className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-emerald-700 disabled:opacity-50 dark:bg-emerald-500 dark:text-slate-950 dark:hover:bg-emerald-400"
                  >
                    <Play className="h-3.5 w-3.5" />
                    {runningUnifiedBenchmark ? 'Running…' : 'Run Unified Benchmark (10 cases)'}
                  </button>
                </div>

                {unifiedBenchmark && unifiedBenchmark.cases.length > 0 && (
                  <div className="mt-3 overflow-x-auto rounded-lg border border-slate-200/80 dark:border-slate-800">
                    <table className="w-full min-w-[560px] text-left text-[11px]">
                      <thead>
                        <tr className="border-b border-slate-200/80 font-mono text-[10px] text-slate-400 dark:border-slate-800 dark:text-slate-500">
                          <th className="min-w-[11rem] px-2.5 py-1.5 font-medium">Case</th>
                          <th className="px-2.5 py-1.5 font-medium">Result</th>
                          <th className="px-2.5 py-1.5 font-medium">Detail</th>
                          <th className="px-2.5 py-1.5 text-right font-medium">ms</th>
                          <th className="px-2.5 py-1.5 font-medium">Proof</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200/60 dark:divide-slate-800/80">
                        {unifiedBenchmark.cases.map((c) => (
                          <tr key={c.id}>
                            <td className="px-2.5 py-1.5">
                              <span className="font-mono text-[10px] text-slate-400">{c.id}</span>{' '}
                              <span className="font-medium text-slate-900 dark:text-slate-100">
                                <BidiText text={c.title} />
                              </span>
                            </td>
                            <td className="px-2.5 py-1.5">
                              {c.exactMathVerified && (
                                <span className="mr-1 font-mono text-[9px] text-emerald-600 dark:text-emerald-400" title="exactMathVerified">exact✓</span>
                              )}
                              {c.passed ? (
                                <span className="inline-flex items-center gap-1 font-mono text-emerald-700 dark:text-emerald-400">
                                  <CheckCircle2 className="h-3.5 w-3.5" /> PASS
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 font-mono text-rose-700 dark:text-rose-400">
                                  <XCircle className="h-3.5 w-3.5" /> FAIL
                                </span>
                              )}
                            </td>
                            <td className="max-w-[12rem] truncate px-2.5 py-1.5 font-mono text-slate-600 dark:text-slate-300" title={c.detail}>
                              {c.detail}
                            </td>
                            <td className="px-2.5 py-1.5 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400">
                              {c.durationMs.toFixed(1)}
                            </td>
                            <td className="whitespace-nowrap px-2.5 py-1.5">
                              {c.proofHash ? (
                                <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-500 dark:bg-slate-800 dark:text-slate-400" title={c.proofHash}>
                                  {c.proofHash.slice(0, 8)}
                                </span>
                              ) : '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Golden Suite Header */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-900/60">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-base font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                      {goldenReport
                        ? `${goldenReport.passed} / ${goldenReport.total} PASS`
                        : 'Ready'}
                    </span>
                    {goldenReport?.allPassed && (
                      <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                    )}
                  </div>
                  {goldenReport ? (
                    <div className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                      Golden Spec Suite · {goldenReport.totalExecutionMs.toFixed(2)} ms · SHA-256{' '}
                      {goldenReport.suiteSha256.slice(0, 12)}…
                    </div>
                  ) : (
                    <div className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                      26 Golden Spec checks + 25 Bidirectional FST invariants · Click to run
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  disabled={runningTests}
                  onClick={() => void handleRunAllSuites()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-slate-800 disabled:opacity-50 dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-white"
                >
                  <Play className="h-3.5 w-3.5" />
                  {runningTests ? 'Running…' : 'Run All Suites'}
                </button>
              </div>

              {/* 8-Part General Deductive & Stress-Test Suite Card */}
              <div className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-1.5">
                      <Gauge className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                      <span className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
                        Deductive &amp; Stress Suite
                        {stressReport ? ` (${stressReport.passed}/${stressReport.total} PASS)` : ' (8 Tests)'}
                      </span>
                    </div>
                    <p className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                      {stressReport
                        ? `Sealed in ${stressReport.totalDurationMs.toFixed(2)} ms · SHA-256 ${stressReport.suiteSha256.slice(0, 14)}…`
                        : 'Plurals · Bitmask/OPPOSES · Unvoweled · 500-Root · Maqṣūr Tie · Self-Taught · Relative · Temporal Cycle'}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={runningStress}
                    onClick={() => void handleRunStressSuite()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-600/30 bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-emerald-700 disabled:opacity-50 dark:bg-emerald-500 dark:text-slate-950 dark:hover:bg-emerald-400"
                  >
                    <Play className="h-3.5 w-3.5" />
                    {runningStress ? 'Running…' : 'Run 8-Test Stress Suite'}
                  </button>
                </div>

                {stressReport && (
                  <div className="mt-3 divide-y divide-slate-200/80 rounded-lg border border-slate-200/80 dark:divide-slate-800 dark:border-slate-800">
                    {stressReport.tests.map((st) => (
                      <div key={st.id} className="px-3 py-2 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                              {st.id}
                            </span>
                            <span className="font-medium text-slate-900 dark:text-slate-100">
                              {st.name}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono text-[11px] tabular-nums text-slate-400">
                              {st.durationMs.toFixed(2)} ms
                            </span>
                            {st.passed ? (
                              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                            ) : (
                              <XCircle className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400" />
                            )}
                          </div>
                        </div>
                        <p className="mt-0.5 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                          {st.summary}
                        </p>
                        {st.metrics.map((m, idx) => (
                          <div
                            key={`${st.id}-m-${idx}`}
                            className="mt-0.5 font-mono text-[10px] text-slate-500 dark:text-slate-400"
                          >
                            • {m}
                          </div>
                        ))}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Multi-Sentence Paragraph Runner Card */}
              <div className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-1.5">
                      <FileText className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                      <span className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
                        Multi-Sentence Paragraph Runner
                      </span>
                    </div>
                    <p className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                      Splits by periods/newlines, executes sequentially, and seals under 1 Merkle Root SHA-256.
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setParagraphDraft(SAMPLE_PARAGRAPH)}
                      className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      Sample
                    </button>
                    <button
                      type="button"
                      disabled={runningParagraph}
                      onClick={() => void handleRunParagraph()}
                      className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-white"
                    >
                      <Play className="h-3 w-3" />
                      {runningParagraph ? 'Running…' : 'Run Paragraph'}
                    </button>
                  </div>
                </div>

                <textarea
                  dir="auto"
                  rows={3}
                  value={paragraphDraft}
                  onChange={(e) => setParagraphDraft(e.target.value)}
                  placeholder="Enter multi-sentence Arabic or English text separated by periods or newlines…"
                  className="font-arabic mt-2.5 w-full rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100"
                />

                {paragraphOutput && (
                  <div className="mt-2.5 rounded-lg border border-slate-200/80 bg-slate-50/50 p-2.5 dark:border-slate-800 dark:bg-slate-900/50">
                    <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
                      <span className="font-semibold text-slate-700 dark:text-slate-200">
                        Merkle Root ({paragraphOutput.sentences.length} sentences)
                      </span>
                      <span className="tabular-nums text-emerald-700 dark:text-emerald-400">
                        SHA-256 {paragraphOutput.merkleRoot.slice(0, 14)}…
                      </span>
                    </div>
                    <div className="mt-1.5 space-y-1">
                      {paragraphOutput.sentences.map((s) => (
                        <div
                          key={`para-${s.index}`}
                          className="flex items-start justify-between gap-2 text-[11px]"
                        >
                          <span className="min-w-0 flex-1 font-mono text-slate-600 dark:text-slate-300">
                            #{s.index} [{s.status}] {s.restoredArabic ?? s.input}
                          </span>
                          <span className="shrink-0 font-mono text-[10px] tabular-nums text-slate-400">
                            {s.proofHash.slice(0, 8)}…
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Bidirectional FST Round-Trip Self-Check Strip */}
              {fstReport && (
                <div className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
                        Bidirectional FST Round-Trip: {fstReport.passedCases} /{' '}
                        {fstReport.totalCases} PASS
                      </span>
                      {fstReport.allPassed ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                      ) : (
                        <XCircle className="h-4 w-4 text-rose-600 dark:text-rose-400" />
                      )}
                    </div>
                    <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                      {fstReport.durationMs.toFixed(2)} ms
                    </span>
                  </div>
                  <p className="mt-1 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                    Invariant: analyze(generate(r, m)) ≡ (r, m) across sound, hollow, defective,
                    assimilated, doubled roots + Forms I–X + clitics.
                  </p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {fstReport.cases.slice(0, 8).map((c, idx) => (
                      <span
                        key={`${c.root}-${c.form}-${idx}`}
                        dir="rtl"
                        lang="ar"
                        className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs ${
                          c.recovered
                            ? 'border-emerald-200 bg-emerald-50/70 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200'
                            : 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200'
                        }`}
                      >
                        <span className="font-arabic text-sm">{c.generatedSurface}</span>
                        <span dir="ltr" className="font-mono text-[10px] opacity-75">
                          {c.form}
                        </span>
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {/* Golden 26 Case List */}
              {goldenReport && (
                <div className="divide-y divide-slate-200/80 rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                  {goldenReport.results.map((item) => (
                    <div
                      key={item.testCase.id}
                      className="flex items-start justify-between gap-3 px-3.5 py-2.5 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                            {item.testCase.id}
                          </span>
                          <span className="font-medium text-slate-900 dark:text-slate-100">
                            <BidiText text={item.testCase.name} />
                          </span>
                        </div>
                        <div
                          dir="rtl"
                          lang="ar"
                          className="font-arabic mt-0.5 text-base text-slate-800 dark:text-slate-200"
                        >
                          {item.testCase.arabic}
                        </div>
                        <div className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                          {item.diagnostics}
                        </div>
                      </div>
                      <div className="shrink-0 pt-0.5">
                        {item.passed ? (
                          <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                        ) : (
                          <XCircle className="h-4 w-4 text-rose-600 dark:text-rose-400" />
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : section === 'kb' ? (
            <div className="space-y-5">
              {/* Quick Actions + Export Proof Bundle */}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void onSeedFacts()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <Sparkles className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                  Seed Demo Facts
                </button>
                <button
                  type="button"
                  onClick={() => void handleExportStateBundle()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-white"
                >
                  <FileJson className="h-3.5 w-3.5" />
                  {bundleExportStatus ?? 'Export Engine State & Proof Bundle'}
                </button>
                <button
                  type="button"
                  onClick={onResetChat}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Clear Chat
                </button>
                <button
                  type="button"
                  onClick={onClearMemory}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-rose-600 transition-colors hover:bg-rose-50 dark:border-slate-800 dark:bg-slate-900 dark:text-rose-400 dark:hover:bg-rose-950/30"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Clear KB
                </button>
              </div>

              {/* Quantitative, Temporal & Multi-Clause Summary Strip */}
              {(quantStore.quantFacts.length > 0 ||
                quantStore.temporalEdges.length > 0 ||
                multiClauseMemory.epistemicLinks.length > 0 ||
                multiClauseMemory.causalLinks.length > 0 ||
                multiClauseMemory.relativeBindings.length > 0) && (
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 font-mono text-[11px] text-slate-600 dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-300">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span>Quant Facts: {quantStore.quantFacts.length}</span>
                    <span>Temporal Edges: {quantStore.temporalEdges.length}</span>
                    <span>Epistemic (أَنَّ): {multiClauseMemory.epistemicLinks.length}</span>
                    <span>Causal (لِأَنَّ): {multiClauseMemory.causalLinks.length}</span>
                    <span>Relative Bindings: {multiClauseMemory.relativeBindings.length}</span>
                  </div>
                </div>
              )}

              {/* Verified Arabic Fact Store */}
              <div>
                <div className="mb-2 flex items-center justify-between">
                  <h3 className="flex items-center gap-1.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    <Database className="h-3.5 w-3.5" />
                    Verified Arabic Fact Store ({facts.length})
                  </h3>
                  {closure && closure.derivedFacts.length > 0 && (
                    <span className="font-mono text-[11px] text-emerald-700 dark:text-emerald-400">
                      +{closure.derivedFacts.length} entailed
                    </span>
                  )}
                </div>

                {facts.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-slate-200 px-4 py-5 text-center text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                    No facts committed yet. Send a statement in Chat or click &ldquo;Seed Demo
                    Facts&rdquo;.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-200/80 rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                    {facts.map((fact) => (
                      <div key={fact.id} className="px-3.5 py-2.5 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                            {fact.id} · {fact.clauseType}
                          </span>
                          <span className="font-mono text-[11px] tabular-nums text-slate-400 dark:text-slate-500">
                            {fact.proofHash.slice(0, 12)}…
                          </span>
                        </div>
                        <div
                          dir="rtl"
                          lang="ar"
                          className="font-arabic mt-0.5 text-base text-slate-900 dark:text-slate-100"
                        >
                          {fact.sentence}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Unified Semantic-Episodic Laws (Ω_t / Belief Revision) */}
              {unifiedLaws.length > 0 && (
                <div>
                  <h3 className="mb-2 font-mono text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Unified Semantic–Episodic Laws 𝒦 ({unifiedLaws.filter((l) => !l.retracted).length}/{unifiedLaws.length})
                  </h3>
                  <div className="divide-y divide-slate-200/80 rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                    {unifiedLaws.map((law) => {
                      const depCount = (ruleDependencyGraph[law.id] ?? []).length;
                      return (
                        <div
                          key={law.id}
                          className="flex items-start justify-between gap-3 px-3.5 py-2.5 text-xs"
                        >
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                                {law.id}
                              </span>
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                                v{law.version}
                              </span>
                              <span
                                className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                                  law.retracted
                                    ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                                    : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                                }`}
                              >
                                {law.retracted ? 'Retracted' : 'Active'}
                              </span>
                              {depCount > 0 && (
                                <span className="font-mono text-[10px] tabular-nums text-emerald-700 dark:text-emerald-400">
                                  {depCount} derived fact{depCount === 1 ? '' : 's'}
                                </span>
                              )}
                            </div>
                            <div className="font-mono text-[11px] text-slate-600 dark:text-slate-400">
                              {law.formalNotation}
                            </div>
                            {(law.arabicRule || law.englishRule) && (
                              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                {law.arabicRule ? (
                                  <span dir="rtl" lang="ar" className="font-arabic text-sm text-slate-700 dark:text-slate-300">
                                    {law.arabicRule}
                                  </span>
                                ) : (
                                  law.englishRule
                                )}
                              </div>
                            )}
                          </div>
                          {onReviseRule && (
                            <button
                              type="button"
                              onClick={() =>
                                onReviseRule(law.id, law.retracted ? 'RESTORE' : 'RETRACT')
                              }
                              aria-label={`${law.retracted ? 'Restore' : 'Retract'} ${law.id}`}
                              className={`shrink-0 rounded-md border px-2 py-0.5 font-mono text-[11px] font-medium transition-colors ${
                                law.retracted
                                  ? 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                                  : 'border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300'
                              }`}
                            >
                              {law.retracted ? 'Restore' : 'Retract'}
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Active Horn Rules */}
              <div>
                <h3 className="mb-2 font-mono text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Horn-Clause Datalog Rules ({activeRuleCount}/{rules.length})
                </h3>
                <div className="divide-y divide-slate-200/80 rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                  {rules.map((rule) => (
                    <div
                      key={rule.id}
                      className="flex items-start justify-between gap-3 px-3.5 py-2.5 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                            {rule.id}
                          </span>
                          <span className="font-medium text-slate-900 dark:text-slate-100">
                            {rule.name}
                          </span>
                          {rule.source === 'ontology' && (
                            <span className="rounded bg-blue-100 px-1.5 py-0.5 font-mono text-[10px] text-blue-700 dark:bg-blue-950/60 dark:text-blue-300">
                              Ontology
                            </span>
                          )}
                          {rule.source === 'self_taught' && (
                            <span className="rounded bg-emerald-100 px-1.5 py-0.5 font-mono text-[10px] text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                              Self-Taught
                            </span>
                          )}
                          {rule.source === 'domain_pack' && (
                            <span className="rounded bg-amber-100 px-1.5 py-0.5 font-mono text-[10px] text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                              Domain Pack
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                          {rule.formalNotation}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onToggleRule(rule.id)}
                        className={`shrink-0 rounded-md px-2 py-0.5 font-mono text-[11px] font-medium transition-colors ${
                          rule.enabled
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                            : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                        }`}
                      >
                        {rule.enabled ? 'ON' : 'OFF'}
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : section === 'skills' ? (
            <div className="space-y-4">
              {/* Verified Compositional Functional & Wake-Sleep Skills Card */}
              <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-950/60">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                      <Sparkles className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                      Verified Compositional &amp; Wake–Sleep Skills ({learnedSkills.length})
                    </div>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      Functions taught in chat, certified multi-step helpers, and Stitch sleep abstractions verified by Mīzān&apos;s TCB.
                    </p>
                    <p className="mt-1 font-mono text-[10px] text-slate-400 dark:text-slate-500">
                      Saved locally in browser · TCB-verified on load · {verifiedProgramCount} verified {verifiedProgramCount === 1 ? 'program' : 'programs'} in sleep corpus
                    </p>
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-1.5">
                  {onRunSleepCompression && (
                    <button
                      type="button"
                      disabled={runningSleep}
                      onClick={() => {
                        setRunningSleep(true);
                        void Promise.resolve(onRunSleepCompression()).finally(() => {
                          setRunningSleep(false);
                        });
                      }}
                      className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-slate-800 disabled:opacity-50 dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-white"
                    >
                      <Layers className="h-3.5 w-3.5" />
                      {runningSleep ? 'Compressing…' : 'Run Sleep Compression (/sleep)'}
                    </button>
                  )}
                  {onClearLearnedSkills && (learnedSkills.length > 0 || verifiedProgramCount > 0 || synthesizedIRRules.length > 0 || synthesizedFormulaLaws.length > 0) && (
                    <button
                      type="button"
                      onClick={onClearLearnedSkills}
                      className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:border-rose-300 hover:text-rose-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-rose-800 dark:hover:text-rose-400"
                    >
                      <Trash2 className="h-3 w-3" />
                      Clear Saved
                    </button>
                  )}
                </div>
                {learnedSkills.length === 0 ? (
                  <p className="mt-3 rounded-lg border border-dashed border-slate-200 px-3 py-2.5 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                    No compositional skills learned yet. Type <span className="font-mono text-slate-700 dark:text-slate-200">Define double_plus_one of x as 2 * x + 1</span> in chat or solve 2+ related queries and click <span className="font-mono text-slate-700 dark:text-slate-200">Run Sleep Compression</span>.
                  </p>
                ) : (
                  <div className="mt-3 space-y-2">
                    {learnedSkills.map((sk) => {
                      const badgeLabel =
                        sk.origin === 'STITCH_SLEEP'
                          ? 'STITCH SLEEP'
                          : sk.origin === 'AUTOFORMALIZER'
                            ? 'AUTOFORMALIZED'
                            : sk.kind === 'FUNCTION'
                              ? 'FUNCTION'
                              : 'WAKE–SLEEP TEMPLATE';
                      const badgeClass =
                        sk.origin === 'STITCH_SLEEP'
                          ? 'border-indigo-200 bg-indigo-50 text-indigo-700 dark:border-indigo-900/70 dark:bg-indigo-950/50 dark:text-indigo-300'
                          : sk.origin === 'AUTOFORMALIZER'
                            ? 'border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-900/70 dark:bg-sky-950/50 dark:text-sky-300'
                            : sk.kind === 'FUNCTION'
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/70 dark:bg-emerald-950/50 dark:text-emerald-300'
                              : 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900/70 dark:bg-amber-950/50 dark:text-amber-300';
                      const arabicRootExpr = projectLambdaToArabicRootAlgebra(sk.bodyProgram);
                      return (
                        <div
                          key={sk.id}
                          className="rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 dark:border-slate-800 dark:bg-slate-900/60"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
                              {sk.kind === 'FUNCTION'
                                ? `${sk.name}(${sk.params.join(', ')})`
                                : sk.templateTokens?.join(' ') ?? sk.sourceRaw}
                            </span>
                            <span
                              className={`shrink-0 rounded border px-1.5 py-0.5 font-mono text-[10px] font-medium ${badgeClass}`}
                            >
                              {badgeLabel}
                            </span>
                          </div>
                          <div className="mt-1 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                            = {sk.bodyProgram}
                          </div>
                          <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                            <span className="font-mono text-[10px] uppercase tracking-wide text-slate-400 dark:text-slate-500">
                              Root Algebra:
                            </span>
                            <bdi dir="ltr" className="font-arabic text-xs text-slate-700 dark:text-slate-300">
                              {arabicRootExpr}
                            </bdi>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
                {synthesizedIRRules.length > 0 && (
                  <div className="mt-3 border-t border-slate-200/80 pt-3 dark:border-slate-800">
                    <div className="mb-2 font-mono text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Compiled &amp; Sleep-Induced Logic Rules ({synthesizedIRRules.length})
                    </div>
                    <div className="space-y-1.5">
                      {synthesizedIRRules.map((rule, rIdx) => {
                        const isInduced = (rule.id ?? '').startsWith('IRR-IND-');
                        const premParts = [
                          ...rule.premises.map(formatIRAtom),
                          ...(rule.attrConstraints ?? []).map((ac) => {
                            const lhsStr = ac.lhs.kind === 'VAR' ? ac.lhs.name : ac.lhs.display;
                            const rhsStr =
                              ac.rhs.kind === 'VAR'
                                ? `${ac.attr}(${ac.rhs.name})`
                                : typeof ac.rhs.numericValue === 'number'
                                  ? ac.rhs.display
                                  : `${ac.attr}(${ac.rhs.display})`;
                            const opSym =
                              ac.op === 'gt'
                                ? '>'
                                : ac.op === 'lt'
                                  ? '<'
                                  : ac.op === 'gte'
                                    ? '>='
                                    : ac.op === 'lte'
                                      ? '<='
                                      : '=';
                            return `${ac.attr}(${lhsStr}) ${opSym} ${rhsStr}`;
                          }),
                        ];
                        const formal = `∀${rule.forallVars.join(',')}: ${premParts.join(' ∧ ')} ⇒ ${formatIRAtom(rule.conclusion)}`;
                        return (
                          <div
                            key={`${rule.id ?? 'IRR'}-${rIdx}`}
                            className="rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 dark:border-slate-800 dark:bg-slate-900/60"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-mono text-[11px] font-semibold text-slate-800 dark:text-slate-100">
                                {rule.id ?? `IRR-${rIdx + 1}`}
                              </span>
                              <span
                                className={`shrink-0 rounded border px-1.5 py-0.5 font-mono text-[10px] font-medium ${
                                  isInduced
                                    ? 'border-violet-200 bg-violet-50 text-violet-700 dark:border-violet-900/70 dark:bg-violet-950/50 dark:text-violet-300'
                                    : rule.modality === 'DEFEASIBLE'
                                      ? 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900/70 dark:bg-amber-950/50 dark:text-amber-300'
                                      : 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/70 dark:bg-emerald-950/50 dark:text-emerald-300'
                                }`}
                              >
                                {isInduced ? 'INDUCED SLEEP' : rule.modality}
                              </span>
                            </div>
                            <div className="mt-1 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                              <BidiText text={formal} />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
                {synthesizedFormulaLaws.length > 0 && (
                  <div className="mt-3 border-t border-slate-200/80 pt-3 dark:border-slate-800">
                    <div className="mb-2 font-mono text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Algebraic Formula Laws ({synthesizedFormulaLaws.length})
                    </div>
                    <div className="space-y-1.5">
                      {synthesizedFormulaLaws.map((law, lIdx) => {
                        const targetDisp = formatAttrDisplay(law.targetAttr, law.language);
                        const bindings = law.inputBindings
                          .map((b) => `${formatAttrDisplay(b.attr, law.language)}=${b.varName}`)
                          .join(', ');
                        return (
                          <div
                            key={`${law.id ?? 'IRFL'}-${lIdx}`}
                            className="rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 dark:border-slate-800 dark:bg-slate-900/60"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-mono text-[11px] font-semibold text-slate-800 dark:text-slate-100">
                                {law.id ?? `IRFL-${lIdx + 1}`}
                              </span>
                              <span className="shrink-0 rounded border border-sky-200 bg-sky-50 px-1.5 py-0.5 font-mono text-[10px] font-medium text-sky-700 dark:border-sky-900/70 dark:bg-sky-950/50 dark:text-sky-300">
                                FORMULA LAW
                              </span>
                            </div>
                            <div className="mt-1 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                              <BidiText
                                text={`${law.entityTypeDisplay ? `${law.entityTypeDisplay}: ` : ''}${targetDisp} = ${law.expression} (${bindings})`}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* Plug-and-Play Modern AI Markdown (.md / .mdc) Skills Card */}
              <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-950/60">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                      <FileText className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                      Plug-and-Play .md Skills ({installedSkills.filter((s) => s.enabled).length}/
                      {installedSkills.length})
                    </div>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      Ingest SKILL.md or Cursor .mdc files to steer code generation, `/audit-code`, and `/loop develop` on CPU.
                    </p>
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleLoadStarterMdSkills()}
                    className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-white"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    Load 3 Modern Presets
                  </button>
                  <label className="inline-flex shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800">
                    <Upload className="h-3 w-3" />
                    Upload .md / .mdc
                    <input
                      type="file"
                      accept=".md,.mdc,.txt"
                      multiple
                      className="sr-only"
                      onChange={(e) => {
                        void handleUploadMdSkillFiles(e.target.files);
                        e.target.value = '';
                      }}
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowSkillEditor((prev) => !prev)}
                    className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    {showSkillEditor ? 'Close Editor' : 'Paste SKILL.md'}
                  </button>
                </div>

                {skillStatusMsg && (
                  <p
                    className={`mt-2.5 font-mono text-[11px] ${
                      skillStatusMsg.ok
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {skillStatusMsg.text}
                  </p>
                )}

                {showSkillEditor && (
                  <div className="mt-3 border-t border-slate-200 pt-3 dark:border-slate-800">
                    <label
                      htmlFor="skill-md-paste-input"
                      className="mb-1.5 block font-mono text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400"
                    >
                      Paste SKILL.md or Cursor .mdc (with YAML frontmatter + directives)
                    </label>
                    <textarea
                      id="skill-md-paste-input"
                      value={skillDraft}
                      onChange={(e) => setSkillDraft(e.target.value)}
                      placeholder={`---\nname: my-api-skill\ndescription: Validates inputs and rejects any casts\nglobs: ["**/*.ts"]\n---\n- NEVER use eval() or any casts\n- MUST validate request input`}
                      rows={6}
                      className="w-full rounded-lg border border-slate-200 bg-slate-50 p-2.5 font-mono text-[11px] text-slate-800 focus:border-emerald-500 focus:outline-none dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
                    />
                    <div className="mt-2 flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setShowSkillEditor(false)}
                        className="rounded-lg px-2.5 py-1 text-xs text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleInstallPastedSkill()}
                        className="rounded-lg bg-emerald-600 px-3 py-1 text-xs font-medium text-white hover:bg-emerald-700 dark:bg-emerald-500 dark:text-slate-950"
                      >
                        Install .md Skill
                      </button>
                    </div>
                  </div>
                )}

                {installedSkills.length === 0 ? (
                  <div className="mt-3 rounded-lg border border-dashed border-slate-200 px-4 py-5 text-center text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                    No `.md` skills installed yet. Load the 3 modern engineering/security presets above or upload any `SKILL.md` file.
                  </div>
                ) : (
                  <div className="mt-3 divide-y divide-slate-200/80 rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                    {installedSkills.map((sk) => (
                      <div
                        key={sk.slug}
                        className="flex items-start justify-between gap-2 px-3 py-2.5 text-xs"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-baseline gap-2">
                            <span className="font-semibold text-slate-900 dark:text-slate-100">
                              {sk.name}
                            </span>
                            <span className="font-mono text-[10px] text-slate-400 dark:text-slate-500">
                              {sk.format}
                            </span>
                          </div>
                          <div className="mt-0.5 font-mono text-[10px] tabular-nums text-slate-500 dark:text-slate-400">
                            {sk.directives.length} rule(s) · {sk.checklistItems.length} check(s)
                            {sk.activeRoots.length > 0 ? (
                              <>
                                {' · '}
                                <BidiText text={`roots ${sk.activeRoots.slice(0, 3).join(', ')}`} />
                              </>
                            ) : (
                              ''
                            )}
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleToggleInstalledSkill(sk.slug)}
                            className={`whitespace-nowrap rounded-md px-2 py-0.5 font-mono text-[11px] font-medium transition-colors ${
                              sk.enabled
                                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                                : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                            }`}
                          >
                            {sk.enabled ? 'ON' : 'OFF'}
                          </button>
                          <button
                            type="button"
                            aria-label={`Remove ${sk.name}`}
                            onClick={() => handleRemoveInstalledSkill(sk.slug)}
                            className="inline-flex h-6 w-6 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40 dark:hover:text-rose-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Swappable Domain Ontology Packs Card */}
              <div className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                      <Package className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                      Domain Ontology Packs ({activePacks.length} active)
                    </div>
                    <p className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                      Load or stack domain roots, ontology bridges, and numeric/penalty rules in 1 click.
                    </p>
                  </div>
                </div>

                <div className="mt-2.5 grid grid-cols-1 gap-2">
                  {(['general', 'contracts', 'engineering'] as DomainPackId[]).map((pid) => {
                    const pack = DOMAIN_PACK_CATALOG[pid];
                    const isActive = activePacks.includes(pid);
                    return (
                      <div
                        key={pid}
                        className={`flex items-start justify-between gap-2 rounded-lg border px-3 py-2 text-xs transition-colors ${
                          isActive
                            ? 'border-emerald-300 bg-emerald-50/50 dark:border-emerald-900/70 dark:bg-emerald-950/20'
                            : 'border-slate-200 bg-slate-50/40 dark:border-slate-800 dark:bg-slate-900/40'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-slate-900 dark:text-slate-100">
                              {pack.name}
                            </span>
                            <span
                              dir="rtl"
                              lang="ar"
                              className="font-arabic text-xs text-slate-500 dark:text-slate-400"
                            >
                              {pack.arabicName}
                            </span>
                          </div>
                          <p className="mt-0.5 font-mono text-[10px] text-slate-500 dark:text-slate-400">
                            {pack.description}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleCopyDomainPackJson(pid)}
                            className="rounded-md border border-slate-200 bg-white px-2 py-1 font-mono text-[10px] text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                          >
                            {copiedPackId === pid ? 'Copied' : 'JSON'}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleToggleDomainPack(pid)}
                            className={`rounded-md px-2.5 py-1 font-mono text-[11px] font-medium transition-colors ${
                              isActive
                                ? 'bg-emerald-600 text-white hover:bg-emerald-700 dark:bg-emerald-500 dark:text-slate-950'
                                : 'bg-slate-900 text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-950'
                            }`}
                          >
                            {pid === 'general'
                              ? 'Base ON'
                              : isActive
                                ? 'Active ✓'
                                : 'Load Pack'}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {packStatusMsg && (
                  <p
                    className={`mt-2 font-mono text-[11px] ${
                      packStatusMsg.ok
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {packStatusMsg.text}
                  </p>
                )}
              </div>

              {/* Bulk Root & O(1) Index Scaling Card */}
              <div className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                      <Layers className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                      Bulk Root &amp; O(1) Skeleton Index ({indexStats.indexedRootCount} roots)
                    </div>
                    <div className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                      {indexStats.totalIndexedSkeletons.toLocaleString()} O(1) skeletons · built in{' '}
                      {indexStats.buildMs.toFixed(2)} ms · 10-bit bitmask precompiled
                    </div>
                  </div>
                </div>

                <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleLoad500StressPack}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-white"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                                        Load 500-Root Stress Pack
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => void handleLoadV6Rom()}
                                        className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 text-xs font-medium text-emerald-900 transition-colors hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200 dark:hover:bg-emerald-900/40"
                                      >
                                        <Layers className="h-3.5 w-3.5" />
                                        Load v6 ROM (5,421 roots)
                                      </button>
                  <button
                    type="button"
                    onClick={handleOpenRootPackImport}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <Upload className="h-3 w-3" />
                    Import Root Pack JSON
                  </button>
                  <button
                    type="button"
                    onClick={handleExportRootPack}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    {copiedRootPack ? (
                      <>
                        <Check className="h-3 w-3 text-emerald-600" />
                        Copied Pack
                      </>
                    ) : (
                      <>
                        <Download className="h-3 w-3" />
                        Export Pack
                      </>
                    )}
                  </button>
                  {corpus.roots.length > DEFAULT_LEXICON.roots.length && (
                    <button
                      type="button"
                      onClick={handleResetSeedRoots}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      <RotateCcw className="h-3 w-3" />
                      Reset ({DEFAULT_LEXICON.roots.length})
                    </button>
                  )}
                </div>

                {rootPackMessage && (
                  <p
                    className={`mt-2 font-mono text-[11px] ${
                      rootPackMessage.ok
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {rootPackMessage.text}
                  </p>
                )}

                {showRootPackEditor && (
                  <div className="mt-2.5 rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-900/60">
                    <label className="mb-1 block font-mono text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Paste Bulk Root Pack JSON (validated by Cycle &amp; Contradiction Gatekeeper)
                    </label>
                    <textarea
                      value={rootPackDraft}
                      onChange={(e) => setRootPackDraft(e.target.value)}
                      rows={6}
                      className="w-full rounded-lg border border-slate-200 bg-white p-2 font-mono text-[11px] text-slate-800 focus:border-emerald-500 focus:outline-none dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200"
                    />
                    <div className="mt-2 flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setShowRootPackEditor(false)}
                        className="rounded-lg px-2.5 py-1 text-xs text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={handleApplyRootPackImport}
                        className="rounded-lg bg-emerald-600 px-3 py-1 text-xs font-medium text-white hover:bg-emerald-700 dark:bg-emerald-500 dark:text-slate-950"
                      >
                        Validate &amp; Index Pack
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Ontology JSON Actions */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-900/60">
                <div>
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                    <Network className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                    {ontology.name}
                  </div>
                  <div className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                    {ontology.subsumptions.length} IS_A edges ·{' '}
                    {ontology.verbBridges.filter((b) => b.kind === 'ENTAILS').length} ENTAILS ·{' '}
                    {ontology.verbBridges.filter((b) => b.kind === 'OPPOSES').length} OPPOSES
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleExportOntology}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    {copiedOntology ? (
                      <>
                        <Check className="h-3 w-3 text-emerald-600" />
                        Copied JSON
                      </>
                    ) : (
                      <>
                        <Download className="h-3 w-3" />
                        Export JSON
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={handleOpenImport}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <Upload className="h-3 w-3" />
                    Import JSON
                  </button>
                  <button
                    type="button"
                    onClick={() => onUpdateOntology(DEFAULT_ARABIC_ONTOLOGY)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Reset
                  </button>
                </div>
              </div>

              {showImportEditor && (
                <div className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-950/60">
                  <label className="mb-1.5 block font-mono text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Paste Arabic Ontology JSON
                  </label>
                  <textarea
                    value={importDraft}
                    onChange={(e) => setImportDraft(e.target.value)}
                    rows={8}
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 p-2 font-mono text-[11px] text-slate-800 focus:border-emerald-500 focus:outline-none dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
                  />
                  {importError && (
                    <p className="mt-1 font-mono text-[11px] text-rose-600 dark:text-rose-400">
                      {importError}
                    </p>
                  )}
                  <div className="mt-2 flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowImportEditor(false)}
                      className="rounded-lg px-3 py-1 text-xs text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={handleApplyImport}
                      className="rounded-lg bg-slate-900 px-3 py-1 text-xs font-medium text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-950"
                    >
                      Apply &amp; Recompile Rules
                    </button>
                  </div>
                </div>
              )}

              {/* Nominal Subsumption IS_A */}
              <div>
                <h3 className="mb-2 font-mono text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Nominal Subsumption (IS_A ⊑)
                </h3>
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  {ontology.subsumptions.map((edge) => (
                    <div
                      key={edge.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-slate-200/80 px-3 py-1.5 text-xs dark:border-slate-800"
                    >
                      <span
                        dir="rtl"
                        lang="ar"
                        className="font-arabic text-base text-slate-900 dark:text-slate-100"
                      >
                        {edge.childArabic} ⊑ {edge.parentArabic}
                      </span>
                      <span className="font-mono text-[10px] text-slate-400 dark:text-slate-500">
                        {edge.childGloss} ⊑ {edge.parentGloss}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Cross-Root Verb Bridges */}
              <div>
                <h3 className="mb-2 font-mono text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Cross-Root Verb Bridges (ENTAILS → / OPPOSES ⊥)
                </h3>
                <div className="divide-y divide-slate-200/80 rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                  {ontology.verbBridges.map((bridge) => (
                    <div
                      key={bridge.id}
                      className="flex items-start justify-between gap-3 px-3.5 py-2 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                              bridge.kind === 'ENTAILS'
                                ? 'bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300'
                                : 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                            }`}
                          >
                            {bridge.kind}
                          </span>
                          <span className="font-medium text-slate-900 dark:text-slate-100">
                            {bridge.name}
                          </span>
                        </div>
                        <div className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                          {bridge.formalNotation}
                        </div>
                      </div>
                      <span className="shrink-0 font-mono text-[10px] text-slate-400 dark:text-slate-500">
                        {bridge.id}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
