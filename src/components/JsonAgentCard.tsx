import { useState } from 'react';
import { Braces, Check, Copy, Cpu, Sparkles, Terminal, Wrench } from 'lucide-react';
import type { JsonAgentEnvelope } from '../engine/jsonToolAgent';
import { renderTextWithUnbrokenRoots } from './MinimalChatView';

interface JsonAgentCardProps {
  envelope: JsonAgentEnvelope;
}

export function JsonAgentCard({ envelope }: JsonAgentCardProps) {
  const [activeTab, setActiveTab] = useState<'pipeline' | 'raw'>('pipeline');
  const [copied, setCopied] = useState(false);

  const rawEnvelopeJson = JSON.stringify(envelope, null, 2);
  const structuredJson = JSON.stringify(envelope.structured_output, null, 2);

  const handleCopyJson = () => {
    void navigator.clipboard?.writeText(rawEnvelopeJson).catch(() => {});
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  const isVerified = envelope.status === 'VERIFIED';

  return (
    <section
      aria-label="Structured JSON tool-calling and algebraic generation trace"
      className="overflow-hidden rounded-xl border border-slate-200 bg-white text-slate-900 shadow-xs dark:border-slate-800 dark:bg-slate-900/90 dark:text-slate-100"
    >
      {/* Card Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/90 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-950/60">
        <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
          <span
            className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-semibold ${
              isVerified
                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300'
                : 'bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-300'
            }`}
          >
            <Cpu className="h-3 w-3 shrink-0" />
            {envelope.status}
          </span>
          <span className="font-semibold text-slate-800 dark:text-slate-200">
            {envelope.object}
          </span>
          <span className="text-slate-400 dark:text-slate-500">·</span>
          <span className="tabular-nums text-slate-500 dark:text-slate-400">
            {envelope.tool_calls.length} tool call{envelope.tool_calls.length === 1 ? '' : 's'}
          </span>
          <span className="text-slate-400 dark:text-slate-500">·</span>
          <span className="tabular-nums text-slate-500 dark:text-slate-400">
            {envelope.duration_ms.toFixed(2)} ms
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <div
            role="tablist"
            aria-label="Structured JSON Output View"
            className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 dark:border-slate-700 dark:bg-slate-900"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'pipeline'}
              onClick={() => setActiveTab('pipeline')}
              className={`rounded-md px-2 py-0.5 font-mono text-[11px] font-medium transition-colors ${
                activeTab === 'pipeline'
                  ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-950'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
              }`}
            >
              E2E Flow
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'raw'}
              onClick={() => setActiveTab('raw')}
              className={`rounded-md px-2 py-0.5 font-mono text-[11px] font-medium transition-colors ${
                activeTab === 'raw'
                  ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-950'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
              }`}
            >
              JSON Envelope
            </button>
          </div>

          <button
            type="button"
            onClick={handleCopyJson}
            aria-label="Copy JSON envelope"
            className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-2 py-1 font-mono text-[11px] text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            {copied ? (
              <>
                <Check className="h-3 w-3 text-emerald-500" />
                Copied
              </>
            ) : (
              <>
                <Copy className="h-3 w-3" />
                Copy JSON
              </>
            )}
          </button>
        </div>
      </div>

      {activeTab === 'pipeline' ? (
        <div className="divide-y divide-slate-200/80 dark:divide-slate-800">
          {/* 1. Generated Algebraic Arabic & English Output */}
          <div className="space-y-2 p-3.5">
            <div className="flex items-center gap-1.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
              <Sparkles className="h-3.5 w-3.5 shrink-0" />
              <span>Generated Text · FST &amp; Clause Algebra (Zero-LLM)</span>
            </div>

            {envelope.generated_text.ar && (
              <div
                dir="rtl"
                lang="ar"
                className={`rounded-lg border px-3.5 py-2.5 font-arabic text-right text-xl leading-relaxed ${
                  isVerified
                    ? 'border-emerald-200/80 bg-emerald-50/40 text-slate-900 dark:border-emerald-900/50 dark:bg-emerald-950/20 dark:text-slate-50'
                    : 'border-rose-200/80 bg-rose-50/40 text-rose-900 dark:border-rose-900/50 dark:bg-rose-950/20 dark:text-rose-200'
                }`}
              >
                {renderTextWithUnbrokenRoots(envelope.generated_text.ar, true)}
              </div>
            )}

            {envelope.generated_text.en && (
              <p
                dir="ltr"
                className="text-sm leading-relaxed text-slate-700 dark:text-slate-300"
              >
                {renderTextWithUnbrokenRoots(envelope.generated_text.en, false)}
              </p>
            )}
          </div>

          {/* 2. Finite Words vs. Unbounded Knowledge Split */}
          <div className="grid grid-cols-1 gap-3 p-3.5 sm:grid-cols-2">
            <div className="rounded-lg border border-slate-200/80 bg-slate-50/60 p-2.5 dark:border-slate-800 dark:bg-slate-950/40">
              <div className="font-mono text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Finite Morphology ({envelope.structured_output.finite_morphology.active_roots.length} roots)
              </div>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {envelope.structured_output.finite_morphology.active_roots.map((r) => (
                  <span
                    key={r}
                    dir="rtl"
                    lang="ar"
                    className="whitespace-nowrap rounded border border-slate-200 bg-white px-2 py-0.5 font-arabic text-sm text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                  >
                    {r}
                  </span>
                ))}
                {envelope.structured_output.finite_morphology.forms_used.map((f) => (
                  <span
                    key={f}
                    className="rounded border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 font-mono text-[11px] font-medium text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
                  >
                    Form {f}
                  </span>
                ))}
              </div>
            </div>

            <div className="rounded-lg border border-slate-200/80 bg-slate-50/60 p-2.5 dark:border-slate-800 dark:bg-slate-950/40">
              <div className="font-mono text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Unbounded Knowledge Bindings
              </div>
              <div className="mt-1.5 space-y-1 font-mono text-[11px] text-slate-700 dark:text-slate-300">
                <div>
                  Expressions:{' '}
                  {envelope.arabic_ir.unbounded_knowledge.expressions.length > 0
                    ? envelope.arabic_ir.unbounded_knowledge.expressions.join(', ')
                    : 'none'}
                </div>
                <div>
                  Entities / Commits:{' '}
                  {envelope.structured_output.unbounded_knowledge.facts_committed.length > 0
                    ? envelope.structured_output.unbounded_knowledge.facts_committed.join(', ')
                    : envelope.arabic_ir.unbounded_knowledge.entities.join(', ') || 'stateless'}
                </div>
              </div>
            </div>
          </div>

          {/* 3. Tool Calls & Tool Results Loop */}
          <div className="space-y-2.5 p-3.5">
            <div className="flex items-center gap-1.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400">
              <Wrench className="h-3.5 w-3.5 shrink-0" />
              <span>Function Calling Loop (tool_calls → tool_results)</span>
            </div>

            <div className="space-y-2">
              {envelope.tool_calls.map((call, idx) => {
                const res = envelope.tool_results[idx];
                const ok = res?.status === 'VERIFIED';
                return (
                  <div
                    key={call.id}
                    className="overflow-hidden rounded-lg border border-slate-200 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-950/50"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 px-3 py-1.5 font-mono text-[11px] dark:border-slate-800">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          {call.function.name}
                        </span>
                        <span className="text-slate-400 dark:text-slate-500">{call.id}</span>
                        {res && (
                          <span
                            dir="rtl"
                            lang="ar"
                            className="whitespace-nowrap font-arabic text-sm text-emerald-700 dark:text-emerald-400"
                          >
                            ({res.arabic_root})
                          </span>
                        )}
                      </div>
                      {res && (
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                            ok
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                              : 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                          }`}
                        >
                          {res.status} · {res.duration_ms.toFixed(2)} ms
                        </span>
                      )}
                    </div>

                    <div className="grid grid-cols-1 divide-y divide-slate-200/80 md:grid-cols-2 md:divide-x md:divide-y-0 dark:divide-slate-800">
                      <div className="min-w-0 p-2.5">
                        <div className="mb-1 flex items-center gap-1 font-mono text-[10px] uppercase tracking-wide text-slate-500 dark:text-slate-400">
                          <Terminal className="h-3 w-3" />
                          <span>arguments</span>
                        </div>
                        <pre dir="ltr" className="overflow-x-auto font-mono text-[11px] leading-relaxed text-slate-800 dark:text-slate-200">
                          <code>{JSON.stringify(call.function.arguments, null, 2)}</code>
                        </pre>
                      </div>
                      {res && (
                        <div className="min-w-0 p-2.5">
                          <div className="mb-1 flex items-center gap-1 font-mono text-[10px] uppercase tracking-wide text-slate-500 dark:text-slate-400">
                            <Braces className="h-3 w-3" />
                            <span>{ok ? 'tool_result' : 'halt_diagnostic'}</span>
                          </div>
                          <pre dir="ltr" className="overflow-x-auto font-mono text-[11px] leading-relaxed text-slate-800 dark:text-slate-200">
                            <code>
                              {JSON.stringify(
                                ok ? res.output : { error: res.error, ...res.output },
                                null,
                                2
                              )}
                            </code>
                          </pre>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* 4. Custom Schema Projection (if requested via schema { ... }) */}
          {envelope.structured_output.custom_projection && (
            <div className="space-y-2 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                <span>
                  custom_projection ({(envelope.structured_output.custom_schema ?? []).join(', ')})
                </span>
              </div>
              <pre
                dir="ltr"
                className="max-h-52 overflow-auto rounded-lg border border-emerald-200/80 bg-slate-950 p-3 font-mono text-[11px] leading-relaxed text-emerald-200 dark:border-emerald-900/60"
              >
                <code>{JSON.stringify(envelope.structured_output.custom_projection, null, 2)}</code>
              </pre>
            </div>
          )}

          {/* 5. Structured Output JSON Preview */}
          <div className="p-3.5">
            <div className="mb-1.5 flex items-center justify-between font-mono text-[11px] font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400">
              <span>structured_output ({envelope.structured_output.schema})</span>
            </div>
            <pre
              dir="ltr"
              className="max-h-56 overflow-auto rounded-lg border border-slate-200 bg-slate-950 p-3 font-mono text-[11px] leading-relaxed text-slate-100 dark:border-slate-800"
            >
              <code>{structuredJson}</code>
            </pre>
          </div>
        </div>
      ) : (
        <div className="p-3.5">
          <pre
            dir="ltr"
            className="max-h-[28rem] overflow-auto rounded-lg border border-slate-800 bg-slate-950 p-3 font-mono text-[11px] leading-relaxed text-slate-100"
          >
            <code>{rawEnvelopeJson}</code>
          </pre>
        </div>
      )}
    </section>
  );
}
