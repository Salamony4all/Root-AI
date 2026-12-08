import { ChangeEvent, FormEvent, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Code2,
  Copy,
  Download,
  FileJson,
  Plus,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Trash2,
  Upload,
} from 'lucide-react';
import { HornRule } from '../engine/generalReasoner';
import { LexiconCorpus } from '../engine/lexicon';
import {
  ARABIC_RULE_PRESETS,
  exportRulePackJson,
  RuleCompileResult,
  RulePackImportResult,
  VisualRuleDraft,
} from '../engine/ruleCompiler';

interface DynamicHornRulesSectionProps {
  corpus: LexiconCorpus;
  rules: HornRule[];
  onCompileArabicRule: (rawArabic: string) => Promise<RuleCompileResult>;
  onCompileVisualRule: (draft: VisualRuleDraft) => Promise<RuleCompileResult>;
  onImportJsonRules: (rawJson: string) => Promise<RulePackImportResult>;
  onToggleRule: (ruleId: string) => Promise<RuleCompileResult>;
  onRemoveRule: (ruleId: string) => void;
}

type CompilerMode = 'arabic' | 'visual' | 'json';

interface GatekeeperFeedback {
  tone: 'success' | 'error' | 'warning';
  title: string;
  messages: string[];
  ruleHash?: string;
}

const SAMPLE_JSON_PACK = JSON.stringify(
  [
    {
      name: 'Strike Entails Harm',
      kind: 'implication',
      premiseRoot: 'ض-ر-ب',
      consequentRoot: 'أ-ذ-ى',
      description: 'Striking an entity deterministically entails harming that entity.',
    },
    {
      name: 'Split Entails Knowledge',
      kind: 'implication',
      premiseRoot: 'ف-ل-ق',
      consequentRoot: 'ع-ل-م',
      description: 'Analyzing/splitting a topic entails knowing it.',
    },
  ],
  null,
  2
);

export function DynamicHornRulesSection({
  corpus,
  rules,
  onCompileArabicRule,
  onCompileVisualRule,
  onImportJsonRules,
  onToggleRule,
  onRemoveRule,
}: DynamicHornRulesSectionProps) {
  const [expanded, setExpanded] = useState<boolean>(true);
  const [mode, setMode] = useState<CompilerMode>('arabic');

  // Arabic Conditional Parser state
  const [arabicInput, setArabicInput] = useState<string>(ARABIC_RULE_PRESETS[0].arabic);

  // Visual Rule Builder state
  const [premiseRoot, setPremiseRoot] = useState<string>(corpus.roots[0]?.root ?? 'ض-ر-ب');
  const [secondPremiseRoot, setSecondPremiseRoot] = useState<string>(
    corpus.roots[0]?.root ?? 'ض-ر-ب'
  );
  const [consequentRoot, setConsequentRoot] = useState<string>(
    corpus.roots[corpus.roots.length - 1]?.root ?? 'أ-ذ-ى'
  );
  const [binding, setBinding] = useState<'direct' | 'transitive'>('direct');
  const [visualName, setVisualName] = useState<string>('');

  // JSON Rule Pack state
  const [jsonText, setJsonText] = useState<string>(SAMPLE_JSON_PACK);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Gatekeeper banner & copy state
  const [feedback, setFeedback] = useState<GatekeeperFeedback | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const enabledCount = rules.filter((r) => r.enabled).length;

  const formatFeedbackFromResult = (res: RuleCompileResult): GatekeeperFeedback => {
    if (res.status === 'ACCEPTED' && res.rule) {
      return {
        tone: 'success',
        title: `Rule ${res.rule.id} Sealed & Activated`,
        messages: res.diagnostics,
        ruleHash: res.rule.ruleHash,
      };
    }
    const labelMap: Record<RuleCompileResult['status'], string> = {
      ACCEPTED: 'Accepted',
      REJECTED_CYCLE: 'Gatekeeper Rejected — Cycle Detected',
      REJECTED_CONTRADICTION: 'Gatekeeper Rejected — Logical Contradiction',
      REJECTED_DUPLICATE: 'Gatekeeper Rejected — Duplicate Rule',
      REJECTED_LEXICON: 'Gatekeeper Rejected — Unknown Lexicon Root',
      REJECTED_SYNTAX: 'Arabic Rule Syntax Error',
    };
    return {
      tone: 'error',
      title: labelMap[res.status],
      messages: res.diagnostics,
    };
  };

  const handleArabicSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const res = await onCompileArabicRule(arabicInput);
    setFeedback(formatFeedbackFromResult(res));
  };

  const handleVisualSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const res = await onCompileVisualRule({
      premiseRoot,
      secondPremiseRoot: binding === 'transitive' ? secondPremiseRoot : undefined,
      consequentRoot,
      binding,
      name: visualName,
    });
    setFeedback(formatFeedbackFromResult(res));
    if (res.status === 'ACCEPTED') {
      setVisualName('');
    }
  };

  const handleJsonImportText = async () => {
    const res = await onImportJsonRules(jsonText);
    if (res.accepted.length > 0 && res.rejected.length === 0) {
      setFeedback({
        tone: 'success',
        title: 'JSON Rule Pack Imported & Sealed',
        messages: res.diagnostics,
      });
    } else if (res.accepted.length > 0 && res.rejected.length > 0) {
      setFeedback({
        tone: 'warning',
        title: 'Partial JSON Import (Gatekeeper Filtered Conflicts)',
        messages: [
          ...res.diagnostics,
          ...res.rejected.map((r) => `[${r.label}] ${r.diagnostics.join(' ')}`),
        ],
      });
    } else {
      setFeedback({
        tone: 'error',
        title: 'JSON Rule Pack Rejected by Gatekeeper',
        messages: [
          ...res.diagnostics,
          ...res.rejected.map((r) => `[${r.label}] ${r.diagnostics.join(' ')}`),
        ],
      });
    }
  };

  const handleFileUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setJsonText(text);
    const res = await onImportJsonRules(text);
    setFeedback({
      tone:
        res.accepted.length > 0 && res.rejected.length === 0
          ? 'success'
          : res.accepted.length > 0
            ? 'warning'
            : 'error',
      title: `Loaded "${file.name}"`,
      messages: [
        ...res.diagnostics,
        ...res.rejected.map((r) => `[${r.label}] ${r.diagnostics.join(' ')}`),
      ],
    });
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleExportJson = () => {
    const json = exportRulePackJson(rules);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'mizan-horn-rules.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleToggle = async (ruleId: string) => {
    const res = await onToggleRule(ruleId);
    if (res.status !== 'ACCEPTED') {
      setFeedback(formatFeedbackFromResult(res));
    }
  };

  const handleCopy = async (text: string, id: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId(null), 1500);
    } catch {
      // Ignore clipboard failures
    }
  };

  return (
    <section
      aria-labelledby="dynamic-horn-rules-heading"
      className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900/70"
    >
      {/* Collapsible Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          aria-expanded={expanded}
          aria-controls="dynamic-horn-rules-body"
          className="flex flex-1 items-center justify-between gap-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded-md"
        >
          <div className="flex items-start gap-2.5">
            <Sliders
              className="mt-0.5 h-4 w-4 shrink-0 text-slate-600 dark:text-slate-400"
              aria-hidden="true"
            />
            <div>
              <h2
                id="dynamic-horn-rules-heading"
                className="text-base font-semibold text-slate-900 dark:text-slate-100"
              >
                Dynamic Horn Rules (Compiler &amp; JSON)
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Compile Arabic <span dir="rtl" lang="ar" className="font-arabic text-sm">إِذَا</span>{' '}
                conditionals, build visual rules, or import/export JSON rule packs with cycle &amp;
                contradiction gatekeeping · {enabledCount}/{rules.length} active
              </p>
            </div>
          </div>

          <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 dark:text-slate-300 shrink-0">
            <span>{expanded ? 'Collapse' : 'Expand'}</span>
            {expanded ? (
              <ChevronUp className="h-4 w-4" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-4 w-4" aria-hidden="true" />
            )}
          </span>
        </button>
      </div>

      {expanded && (
        <div
          id="dynamic-horn-rules-body"
          className="divide-y divide-slate-200 border-t border-slate-200 dark:divide-slate-800 dark:border-slate-800"
        >
          {/* Gatekeeper Diagnostic Banner */}
          {feedback && (
            <div
              role={feedback.tone === 'error' ? 'alert' : 'status'}
              data-testid="gatekeeper-banner"
              className={`px-5 py-3.5 text-xs ${
                feedback.tone === 'success'
                  ? 'bg-emerald-50/80 text-emerald-950 dark:bg-emerald-950/35 dark:text-emerald-200'
                  : feedback.tone === 'warning'
                    ? 'bg-amber-50/80 text-amber-950 dark:bg-amber-950/35 dark:text-amber-200'
                    : 'bg-red-50/85 text-red-950 dark:bg-red-950/35 dark:text-red-200'
              }`}
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="flex items-start gap-2">
                  {feedback.tone === 'success' ? (
                    <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-400" />
                  ) : feedback.tone === 'warning' ? (
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700 dark:text-amber-400" />
                  ) : (
                    <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-red-700 dark:text-red-400" />
                  )}
                  <div>
                    <div className="font-semibold">{feedback.title}</div>
                    <ul className="mt-1 space-y-0.5">
                      {feedback.messages.map((msg, idx) => (
                        <li key={idx}>{msg}</li>
                      ))}
                    </ul>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setFeedback(null)}
                  className="text-xs underline opacity-75 hover:opacity-100"
                >
                  Dismiss
                </button>
              </div>
            </div>
          )}

          {/* Ingestion Mode Bar & Forms */}
          <div className="bg-slate-50/60 p-5 dark:bg-slate-950/35">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div
                role="group"
                aria-label="Rule ingestion methods"
                className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-200/70 p-1 dark:bg-slate-800"
              >
                <button
                  type="button"
                  onClick={() => setMode('arabic')}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    mode === 'arabic'
                      ? 'bg-white text-slate-950 shadow-xs dark:bg-slate-700 dark:text-white'
                      : 'text-slate-600 hover:text-slate-950 dark:text-slate-300 dark:hover:text-white'
                  }`}
                >
                  <Code2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Arabic إِذَا Parser</span>
                </button>
                <button
                  type="button"
                  onClick={() => setMode('visual')}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    mode === 'visual'
                      ? 'bg-white text-slate-950 shadow-xs dark:bg-slate-700 dark:text-white'
                      : 'text-slate-600 hover:text-slate-950 dark:text-slate-300 dark:hover:text-white'
                  }`}
                >
                  <Plus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Visual Builder</span>
                </button>
                <button
                  type="button"
                  onClick={() => setMode('json')}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    mode === 'json'
                      ? 'bg-white text-slate-950 shadow-xs dark:bg-slate-700 dark:text-white'
                      : 'text-slate-600 hover:text-slate-950 dark:text-slate-300 dark:hover:text-white'
                  }`}
                >
                  <FileJson className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>JSON Rule Pack</span>
                </button>
              </div>

              <div className="flex items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="application/json,.json"
                  onChange={(e) => void handleFileUpload(e)}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-950 whitespace-nowrap dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 dark:hover:text-white"
                >
                  <Upload className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Import JSON</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportJson}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-950 whitespace-nowrap dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 dark:hover:text-white"
                >
                  <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Export JSON</span>
                </button>
              </div>
            </div>

            {/* Method 1: Arabic إِذَا Conditional Parser */}
            {mode === 'arabic' && (
              <form onSubmit={(e) => void handleArabicSubmit(e)} className="mt-4 space-y-3">
                <div>
                  <label
                    htmlFor="arabic-conditional-input"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                  >
                    Structured Arabic Conditional Rule (verb roots extracted dynamically via
                    unzipper.ts)
                  </label>
                  <div className="mt-1.5 flex flex-col gap-2.5 sm:flex-row">
                    <input
                      id="arabic-conditional-input"
                      data-testid="arabic-rule-input"
                      type="text"
                      dir="rtl"
                      lang="ar"
                      value={arabicInput}
                      onChange={(e) => setArabicInput(e.target.value)}
                      placeholder="إِذَا ضَرَبَ X Y فَإِنَّهُ أَذَى X Y"
                      className="flex-1 rounded-lg border border-slate-300 bg-white px-4 py-2.5 font-arabic text-xl text-slate-950 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20 dark:border-slate-700 dark:bg-slate-900 dark:text-white dark:placeholder:text-slate-500"
                    />
                    <button
                      type="submit"
                      data-testid="compile-arabic-rule-btn"
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-blue-700 whitespace-nowrap shrink-0 dark:bg-blue-500 dark:text-slate-950 dark:hover:bg-blue-400"
                    >
                      <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>Compile &amp; Seal Rule</span>
                    </button>
                  </div>
                </div>

                {/* Preset Arabic conditional rules (including Gatekeeper cycle/contradiction tests) */}
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {ARABIC_RULE_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => setArabicInput(preset.arabic)}
                      className="flex flex-col items-start gap-0.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-left transition-colors hover:border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:hover:border-slate-600 dark:hover:bg-slate-800"
                    >
                      <span
                        dir="rtl"
                        lang="ar"
                        className="w-full text-right font-arabic text-lg text-slate-900 dark:text-slate-100"
                      >
                        {preset.arabic}
                      </span>
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        {preset.label}
                      </span>
                    </button>
                  ))}
                </div>
              </form>
            )}

            {/* Method 2: Visual Rule Builder */}
            {mode === 'visual' && (
              <form onSubmit={(e) => void handleVisualSubmit(e)} className="mt-4 space-y-3">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-12 sm:items-end">
                  <div className="sm:col-span-3">
                    <label
                      htmlFor="visual-binding-select"
                      className="block text-xs text-slate-600 dark:text-slate-400"
                    >
                      Variable Binding
                    </label>
                    <select
                      id="visual-binding-select"
                      value={binding}
                      onChange={(e) => setBinding(e.target.value as 'direct' | 'transitive')}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    >
                      <option value="direct">(X, Y) → (X, Y) Implication</option>
                      <option value="transitive">(X, Y) ∧ (Y, Z) → (X, Z) Transitive</option>
                    </select>
                  </div>

                  <div className={binding === 'transitive' ? 'sm:col-span-3' : 'sm:col-span-3'}>
                    <label
                      htmlFor="visual-premise-select"
                      className="block text-xs text-slate-600 dark:text-slate-400"
                    >
                      Antecedent Root (X, Y)
                    </label>
                    <select
                      id="visual-premise-select"
                      value={premiseRoot}
                      onChange={(e) => setPremiseRoot(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    >
                      {corpus.roots.map((r) => (
                        <option key={`vp-${r.root}`} value={r.root}>
                          {r.root} ({r.core_meaning})
                        </option>
                      ))}
                    </select>
                  </div>

                  {binding === 'transitive' && (
                    <div className="sm:col-span-3">
                      <label
                        htmlFor="visual-second-premise-select"
                        className="block text-xs text-slate-600 dark:text-slate-400"
                      >
                        2nd Premise Root (Y, Z)
                      </label>
                      <select
                        id="visual-second-premise-select"
                        value={secondPremiseRoot}
                        onChange={(e) => setSecondPremiseRoot(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                      >
                        {corpus.roots.map((r) => (
                          <option key={`vp2-${r.root}`} value={r.root}>
                            {r.root} ({r.core_meaning})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div className="sm:col-span-3">
                    <label
                      htmlFor="visual-consequent-select"
                      className="block text-xs text-slate-600 dark:text-slate-400"
                    >
                      Consequent Root {binding === 'transitive' ? '(X, Z)' : '(X, Y)'}
                    </label>
                    <select
                      id="visual-consequent-select"
                      value={consequentRoot}
                      onChange={(e) => setConsequentRoot(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    >
                      {corpus.roots.map((r) => (
                        <option key={`vc-${r.root}`} value={r.root}>
                          {r.root} ({r.core_meaning})
                        </option>
                      ))}
                    </select>
                  </div>

                  {binding === 'direct' && (
                    <div className="sm:col-span-3">
                      <label
                        htmlFor="visual-rule-label"
                        className="block text-xs text-slate-600 dark:text-slate-400"
                      >
                        Rule Label (optional)
                      </label>
                      <input
                        id="visual-rule-label"
                        type="text"
                        value={visualName}
                        onChange={(e) => setVisualName(e.target.value)}
                        placeholder="e.g. Strike entails Harm"
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500"
                      />
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                    {binding === 'direct'
                      ? `Preview: IF ${premiseRoot}(X, Y) THEN ${consequentRoot}(X, Y)`
                      : `Preview: IF ${premiseRoot}(X, Y) ∧ ${secondPremiseRoot}(Y, Z) THEN ${consequentRoot}(X, Z)`}
                  </span>
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-700 whitespace-nowrap dark:bg-blue-500 dark:text-slate-950 dark:hover:bg-blue-400"
                  >
                    <Plus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>Validate &amp; Add Rule</span>
                  </button>
                </div>
              </form>
            )}

            {/* Method 3: JSON Rule Pack Editor & Importer */}
            {mode === 'json' && (
              <div className="mt-4 space-y-2.5">
                <label
                  htmlFor="json-rule-pack-textarea"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Paste or Upload a JSON Array of Horn Rules (every rule passes the Cycle &amp;
                  Contradiction Gatekeeper before activation)
                </label>
                <textarea
                  id="json-rule-pack-textarea"
                  rows={6}
                  value={jsonText}
                  onChange={(e) => setJsonText(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white p-3 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => void handleJsonImportText()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-700 whitespace-nowrap dark:bg-blue-500 dark:text-slate-950 dark:hover:bg-blue-400"
                  >
                    <Upload className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>Validate &amp; Activate JSON Pack</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Active & Registered Horn Rules List */}
          <div className="divide-y divide-slate-100 dark:divide-slate-800/80" data-testid="horn-rules-list">
            {rules.map((rule) => {
              const isSeed = rule.source === 'seed' || rule.id.startsWith('R');
              return (
                <div
                  key={rule.id}
                  data-testid="horn-rule-row"
                  className="flex flex-wrap items-start justify-between gap-3 px-5 py-3.5"
                >
                  <label className="flex flex-1 cursor-pointer items-start gap-3 min-w-0">
                    <input
                      type="checkbox"
                      checked={rule.enabled}
                      onChange={() => void handleToggle(rule.id)}
                      className="mt-1 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600 dark:border-slate-600 dark:bg-slate-800"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                        <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                          {rule.id}
                        </span>
                        <span className="font-semibold text-slate-800 dark:text-slate-200">
                          {rule.name}
                        </span>
                        {rule.source && rule.source !== 'seed' && (
                          <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                            · {rule.source.replace('_', ' ')}
                          </span>
                        )}
                      </div>
                      <div className="mt-1 font-mono text-xs text-blue-700 dark:text-blue-400 break-words">
                        {rule.formalNotation}
                      </div>
                      {rule.arabicRule && (
                        <div
                          dir="rtl"
                          lang="ar"
                          className="mt-1 font-arabic text-base text-slate-800 dark:text-slate-200"
                        >
                          {rule.arabicRule}
                        </div>
                      )}
                      <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                        {rule.description}
                      </p>
                    </div>
                  </label>

                  <div className="flex items-center gap-2 shrink-0">
                    {rule.ruleHash && (
                      <button
                        type="button"
                        onClick={() => void handleCopy(rule.ruleHash!, rule.id)}
                        title={`SHA-256 Rule Seal: ${rule.ruleHash}`}
                        className="inline-flex items-center gap-1 rounded border border-slate-200 px-2 py-1 font-mono text-[11px] text-slate-600 hover:bg-slate-50 hover:text-slate-950 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
                      >
                        {copiedId === rule.id ? (
                          <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                        ) : (
                          <CheckCircle2 className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                        )}
                        <span>{rule.ruleHash.slice(0, 10)}…</span>
                        <Copy className="h-2.5 w-2.5 opacity-60" />
                      </button>
                    )}

                    {!isSeed && (
                      <button
                        type="button"
                        onClick={() => onRemoveRule(rule.id)}
                        aria-label={`Remove rule ${rule.id}`}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs text-slate-600 hover:bg-slate-100 hover:text-red-700 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-red-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Remove</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
