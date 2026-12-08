import { useState } from 'react';
import { Check, Copy, Database, ShieldAlert, ShieldCheck, Zap } from 'lucide-react';
import { PipelineRunResult } from '../engine/proof';

interface PipelineStageProofProps {
  run: PipelineRunResult;
  isCommitted: boolean;
  contradictionAlert?: string | null;
  onCommitFact: (run: PipelineRunResult) => void;
}

export function PipelineStageProof({
  run,
  isCommitted,
  contradictionAlert,
  onCommitFact,
}: PipelineStageProofProps) {
  const [copiedField, setCopiedField] = useState<'hash' | 'json' | null>(null);

  const handleCopy = async (text: string, field: 'hash' | 'json') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(field);
      window.setTimeout(() => setCopiedField(null), 1600);
    } catch {
      // Ignore clipboard failures in restricted environments
    }
  };

  const { verification, certificate, cacheHit, executionMs } = run;

  if (verification.status === 'HALT' || !certificate || !verification.winner) {
    const distinctDiagnostics = Array.from(
      new Set(verification.parses.flatMap((p) => p.violations))
    );

    return (
      <section
        role="alert"
        aria-labelledby="stage-c-halt-heading"
        className="rounded-xl border border-red-300 bg-red-50 p-6 dark:border-red-900/80 dark:bg-red-950/35"
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <ShieldAlert
              className="mt-0.5 h-5 w-5 shrink-0 text-red-700 dark:text-red-400"
              aria-hidden="true"
            />
            <div>
              <h2
                id="stage-c-halt-heading"
                className="text-base font-semibold text-red-900 dark:text-red-200"
              >
                Stage C. HALT — 0 Valid Parses (Proof Sealed: None)
              </h2>
              <p className="mt-1 text-sm text-red-800 dark:text-red-300">
                {verification.haltReason} Rejected parses are strictly blocked from entering the
                Verified Fact Store.
              </p>
            </div>
          </div>

          <div className="font-mono text-xs tabular-nums text-red-800 dark:text-red-300">
            Execution: {executionMs.toFixed(2)} ms
          </div>
        </div>

        {distinctDiagnostics.length > 0 && (
          <div className="mt-4 border-t border-red-200 pt-4 dark:border-red-900/60">
            <div className="text-xs font-semibold text-red-900 dark:text-red-200">
              Blocking Guard Diagnostics
            </div>
            <ul className="mt-2 space-y-1.5 text-xs text-red-800 dark:text-red-300">
              {distinctDiagnostics.map((diag, idx) => (
                <li key={idx} className="font-mono">
                  • {diag}
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>
    );
  }

  const winner = verification.winner;
  const isNominal = winner.clauseType === 'IS_A';
  const isPrepIn = winner.clauseType === 'IN';
  const isNegated = winner.polarity === 'NEGATIVE';

  const verbLabel = isNominal
    ? 'Relation (IS-A Copula)'
    : isPrepIn
      ? 'Preposition (حرف جر)'
      : isNegated
        ? 'Negated Verb (لَمْ + جزم)'
        : 'Verb (الفعل)';
  const subjLabel = isNominal || isPrepIn ? 'Subject (المبتدأ · Nom)' : 'Subject (الفاعل · Nom)';
  const objLabel = isNominal
    ? 'Predicate (الخبر · Nom)'
    : isPrepIn
      ? 'Location (المجرور · Gen)'
      : 'Object (المفعول به · Acc)';

  return (
    <section
      aria-labelledby="stage-c-proof-heading"
      className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900/70"
    >
      {contradictionAlert && (
        <div
          role="alert"
          data-testid="contradiction-halt-banner"
          className="flex items-start gap-3 rounded-t-xl border-b border-red-300 bg-red-50 px-5 py-4 text-sm text-red-900 dark:border-red-900/80 dark:bg-red-950/50 dark:text-red-200"
        >
          <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-red-700 dark:text-red-400" aria-hidden="true" />
          <div>
            <div className="font-mono text-xs font-bold uppercase tracking-wider text-red-800 dark:text-red-300">
              CONTRADICTION HALT — Fact Store Commit Blocked
            </div>
            <p className="mt-1 text-xs leading-relaxed text-red-800 dark:text-red-300">
              {contradictionAlert}
            </p>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
        <div className="flex items-center gap-2.5">
          <ShieldCheck
            className="h-5 w-5 shrink-0 text-emerald-700 dark:text-emerald-400"
            aria-hidden="true"
          />
          <div>
            <h2
              id="stage-c-proof-heading"
              className="text-base font-semibold text-slate-900 dark:text-slate-100"
            >
              Stage C. Canonical JSON &amp; SHA-256 Proof Certificate
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Sealed locally via native Web Crypto SHA-256 over sorted-key UTF-8 JSON.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 font-mono text-xs tabular-nums">
          {cacheHit && (
            <span
              data-testid="cache-hit-badge"
              className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-amber-50 px-2.5 py-1 font-semibold text-amber-800 dark:border-amber-700/70 dark:bg-amber-950/50 dark:text-amber-300"
            >
              <Zap className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              CACHE HIT
            </span>
          )}
          <span className="text-slate-600 dark:text-slate-300">
            {executionMs.toFixed(2)} ms
          </span>
          {isCommitted ? (
            <span
              data-testid="fact-committed-status"
              className="inline-flex items-center gap-1.5 rounded-md border border-emerald-300 bg-emerald-50 px-3 py-1.5 font-sans text-xs font-semibold text-emerald-800 whitespace-nowrap shrink-0 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
            >
              <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              Committed to Memory
            </span>
          ) : (
            <button
              type="button"
              onClick={() => onCommitFact(run)}
              className="inline-flex items-center gap-1.5 rounded-md bg-emerald-700 px-3 py-1.5 font-sans text-xs font-semibold text-white transition-colors hover:bg-emerald-800 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 dark:bg-emerald-500 dark:text-slate-950 dark:hover:bg-emerald-400"
            >
              <Database className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Commit to Knowledge Base</span>
            </button>
          )}
        </div>
      </div>

      {/* Winning Parse Breakdown */}
      <div className="grid grid-cols-1 divide-y divide-slate-200 border-b border-slate-200 sm:grid-cols-4 sm:divide-x sm:divide-y-0 dark:divide-slate-800 dark:border-slate-800">
        <div className="px-5 py-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Winning Order
          </div>
          <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
            {winner.order} · cost {winner.cost}
          </div>
        </div>

        <div className="px-5 py-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {verbLabel}
          </div>
          <div className="mt-1 flex items-baseline justify-between gap-2">
            <span
              dir="rtl"
              lang="ar"
              className="font-arabic text-2xl leading-snug text-slate-900 dark:text-slate-50"
            >
              {isNegated ? `لَمْ ${winner.verb.surface}` : winner.verb.surface}
            </span>
            <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
              {winner.verb.root} · {winner.verb.gender}
            </span>
          </div>
        </div>

        <div className="px-5 py-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {subjLabel}
          </div>
          <div className="mt-1 flex items-baseline justify-between gap-2">
            <span
              dir="rtl"
              lang="ar"
              className="font-arabic text-2xl leading-snug text-slate-900 dark:text-slate-50"
            >
              {winner.subject.surface}
            </span>
            <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
              {winner.subject.gender} · {winner.subject.case_type}
            </span>
          </div>
        </div>

        <div className="px-5 py-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {objLabel}
          </div>
          <div className="mt-1 flex items-baseline justify-between gap-2">
            <span
              dir="rtl"
              lang="ar"
              className="font-arabic text-2xl leading-snug text-slate-900 dark:text-slate-50"
            >
              {winner.object.surface}
            </span>
            <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
              {winner.object.gender} · {winner.object.case_type}
            </span>
          </div>
        </div>
      </div>

      {/* SHA-256 Digest & Canonical JSON */}
      <div className="space-y-5 p-5">
        <div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
              SHA-256 Proof Digest
            </span>
            <button
              type="button"
              onClick={() => handleCopy(certificate.sha256, 'hash')}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-950 whitespace-nowrap shrink-0 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 dark:hover:text-white"
            >
              {copiedField === 'hash' ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Copy Hash</span>
                </>
              )}
            </button>
          </div>
          <div
            data-testid="sha256-digest"
            className="mt-2 overflow-x-auto rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 font-mono text-xs tracking-tight text-slate-900 select-all dark:border-slate-800 dark:bg-slate-950 dark:text-emerald-300"
          >
            {certificate.sha256}
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
              Canonical Sorted-Key UTF-8 JSON (Preimage)
            </span>
            <button
              type="button"
              onClick={() => handleCopy(certificate.canonicalJson, 'json')}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-950 whitespace-nowrap shrink-0 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 dark:hover:text-white"
            >
              {copiedField === 'json' ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Copy JSON</span>
                </>
              )}
            </button>
          </div>
          <pre
            dir="ltr"
            data-testid="canonical-json"
            className="mt-2 overflow-x-auto rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-3 font-mono text-xs leading-relaxed whitespace-pre-wrap break-words text-slate-800 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200"
          >
            {certificate.canonicalJson}
          </pre>
        </div>
      </div>
    </section>
  );
}
