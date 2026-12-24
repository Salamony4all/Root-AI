import { useEffect, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  CornerDownRight,
} from 'lucide-react';
import type {
  ReasoningTraceStep,
  TurnActionBrief,
} from '../engine/livingReasoningTrace';

export interface LivePendingTurnState {
  readonly prompt: string;
  readonly startedAtMs: number;
  readonly steps: readonly ReasoningTraceStep[];
  readonly headline: { readonly ar: string; readonly en: string };
}

function hasArabicScript(text: string): boolean {
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c >= 0x0600 && c <= 0x06ff) return true;
  }
  return false;
}

/**
 * Live progressive thinking throbber rendered while Mīzān is reasoning,
 * probing unseen rules, seeding living roots, calling web tools, and
 * summarizing findings.
 */
export function ProgressiveThinkingThrobber({
  pending,
}: {
  pending: LivePendingTurnState;
}) {
  const [elapsedMs, setElapsedMs] = useState<number>(() =>
    Math.max(0, Date.now() - pending.startedAtMs)
  );

  useEffect(() => {
    const id = window.setInterval(() => {
      setElapsedMs(Math.max(0, Date.now() - pending.startedAtMs));
    }, 80);
    return () => window.clearInterval(id);
  }, [pending.startedAtMs]);

  const isAr = hasArabicScript(pending.prompt);
  const secondsDisplay = (elapsedMs / 1000).toFixed(1);

  return (
    <div
      data-testid="progressive-thinking-throbber"
      role="status"
      aria-live="polite"
      className="rounded-xl border border-slate-200/80 bg-slate-50/75 px-3.5 py-3 dark:border-slate-800 dark:bg-slate-900/60"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            className="h-3.5 w-3.5 shrink-0 animate-spin text-indigo-600 motion-reduce:animate-none dark:text-indigo-400"
          >
            <circle
              cx="12"
              cy="12"
              r="9"
              fill="none"
              stroke="currentColor"
              strokeOpacity="0.2"
              strokeWidth="2.5"
            />
            <path
              d="M12 3a9 9 0 0 1 9 9"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
            />
          </svg>
          <span
            dir={isAr ? 'rtl' : 'ltr'}
            lang={isAr ? 'ar' : undefined}
            className={`truncate text-xs font-medium text-slate-800 dark:text-slate-200 ${
              isAr ? 'font-arabic text-sm' : ''
            }`}
          >
            {isAr ? pending.headline.ar : pending.headline.en}
          </span>
        </div>

        <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
          {secondsDisplay}s
        </span>
      </div>

      {pending.steps.length > 0 && (
        <div className="mt-2.5 space-y-1.5 border-t border-slate-200/60 pt-2 dark:border-slate-800/60">
          {pending.steps.map((step) => {
            const isActive = step.status === 'active';
            return (
              <div
                key={step.id}
                data-step-phase={step.phase}
                data-step-status={step.status}
                className="flex items-start justify-between gap-3 text-xs"
              >
                <div className="flex min-w-0 items-start gap-2">
                  <span className="mt-0.5 flex h-3.5 w-3.5 shrink-0 items-center justify-center">
                    {isActive ? (
                      <span
                        aria-hidden="true"
                        className="h-1.5 w-1.5 rounded-full bg-indigo-600 animate-pulse motion-reduce:animate-none dark:bg-indigo-400"
                      />
                    ) : (
                      <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                    )}
                  </span>
                  <div className="min-w-0">
                    <div
                      dir={isAr ? 'rtl' : 'ltr'}
                      lang={isAr ? 'ar' : undefined}
                      className={`${
                        isActive
                          ? 'font-medium text-slate-800 dark:text-slate-100'
                          : 'text-slate-600 dark:text-slate-300'
                      } ${isAr ? 'font-arabic text-[13px]' : 'text-[11px]'}`}
                    >
                      {isAr ? step.titleAr : step.titleEn}
                    </div>
                    {(isAr ? step.detailAr : step.detailEn) && (
                      <div
                        dir={isAr ? 'rtl' : 'ltr'}
                        lang={isAr ? 'ar' : undefined}
                        className={`text-slate-500 dark:text-slate-400 ${
                          isAr ? 'font-arabic text-xs' : 'text-[11px]'
                        }`}
                      >
                        {isAr ? step.detailAr : step.detailEn}
                      </div>
                    )}
                  </div>
                </div>
                {step.elapsedMs !== undefined && (
                  <span className="shrink-0 font-mono text-[10px] tabular-nums text-slate-400 dark:text-slate-500">
                    {step.elapsedMs}ms
                  </span>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/**
 * Compact, retractable Thinking dropdown (collapsed by default) attached to
 * completed assistant turns. Keeps chat replies clean and uncluttered while
 * letting the user expand living roots, steps, findings brief, and cross-domain
 * next prompts whenever needed.
 */
export function TurnActionBriefPanel({
  brief,
  trace,
  isArabicContext,
  durationMs,
  onRunPrompt,
  disabled,
}: {
  brief: TurnActionBrief;
  trace?: readonly ReasoningTraceStep[];
  isArabicContext: boolean;
  durationMs?: number;
  onRunPrompt?: (prompt: string) => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);

  const totalMs = Math.max(
    1,
    Math.round(
      durationMs ?? (trace ?? []).reduce((acc, s) => acc + (s.elapsedMs ?? 0), 0)
    )
  );
  const timeLabel =
    totalMs >= 1000 ? `${(totalMs / 1000).toFixed(1)}s` : `${totalMs}ms`;
  const actionsList = isArabicContext ? brief.actionsDoneAr : brief.actionsDoneEn;

  return (
    <div
      data-testid="turn-action-brief"
      data-equation-status={brief.equationStatus}
      className="pt-0.5"
    >
      {/* Single-line Retractable Thinking Trigger (Collapsed by default) */}
      <button
        type="button"
        data-testid="toggle-thinking-trace"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className="inline-flex max-w-full items-center gap-1.5 rounded-lg py-1 text-left text-xs text-slate-500 transition-colors hover:text-slate-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:text-slate-400 dark:hover:text-slate-200"
      >
        {open ? (
          <ChevronDown className="h-3.5 w-3.5 shrink-0" />
        ) : (
          <ChevronRight className="h-3.5 w-3.5 shrink-0" />
        )}
        <span className="font-medium text-slate-600 dark:text-slate-300">
          {isArabicContext ? 'التفكير' : 'Thinking'}
        </span>
        <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
          ·
        </span>
        <span className="font-mono text-[11px] tabular-nums">{timeLabel}</span>
        {brief.composedOperators && brief.composedOperators.length > 0 && (
          <>
            <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
              ·
            </span>
            <span className="font-mono text-[11px] font-medium tabular-nums text-indigo-700 dark:text-indigo-400">
              {brief.composedOperators.length} {isArabicContext ? 'مشغّلات' : 'ops'}
            </span>
          </>
        )}
        {brief.rulesExpandedCount > 0 && (
          <>
            <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
              ·
            </span>
            <span className="font-mono text-[11px] font-medium tabular-nums text-emerald-700 dark:text-emerald-400">
              +{brief.rulesExpandedCount} {isArabicContext ? 'قواعد' : 'rules'}
            </span>
          </>
        )}
        {brief.livingRootsFound.length > 0 && (
          <>
            <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
              ·
            </span>
            <span className="font-mono text-[11px] tabular-nums">
              {brief.livingRootsFound.length} {isArabicContext ? 'جذور' : 'roots'}
            </span>
          </>
        )}
      </button>

      {/* Retractable Thinking Body */}
      {open && (
        <div
          data-testid="thinking-trace-steps"
          className="mt-1.5 space-y-2.5 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 text-xs dark:border-slate-800 dark:bg-slate-900/55"
        >
          {/* Concise Brief Summary */}
          <p
            dir={isArabicContext ? 'rtl' : 'ltr'}
            lang={isArabicContext ? 'ar' : undefined}
            className={`leading-relaxed text-slate-700 dark:text-slate-200 ${
              isArabicContext ? 'font-arabic text-[13px]' : 'text-xs'
            }`}
          >
            {isArabicContext ? brief.enthusiasticLeadAr : brief.enthusiasticLeadEn}
          </p>

          {/* Compact Action Summary Lines */}
          {actionsList.length > 0 && (
            <div
              dir={isArabicContext ? 'rtl' : 'ltr'}
              lang={isArabicContext ? 'ar' : undefined}
              className={`space-y-1 border-t border-slate-200/60 pt-2 text-slate-600 dark:border-slate-800/60 dark:text-slate-300 ${
                isArabicContext ? 'font-arabic text-xs' : 'text-[11px]'
              }`}
            >
              {actionsList.map((act, idx) => (
                <div key={idx} className="leading-relaxed">
                  {act}
                </div>
              ))}
            </div>
          )}

          {/* Cross-Turn Composed Executable Rule Operators */}
          {brief.composedOperators && brief.composedOperators.length > 0 && (
            <div
              data-testid="composed-operators-list"
              className="space-y-1.5 border-t border-slate-200/60 pt-2 dark:border-slate-800/60"
            >
              <div className="font-mono text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                {isArabicContext
                  ? 'مشغّلات القواعد المركّبة'
                  : 'Composed Rule Operators'}
              </div>
              {brief.composedOperators.map((op) => {
                const isLearned =
                  op.sourceRuleId.startsWith('WEB-') ||
                  op.sourceRuleId.startsWith('AUTO-');
                return (
                  <div
                    key={`${op.operatorId}-${op.sourceRuleId}`}
                    className="flex items-start justify-between gap-2 text-[11px]"
                  >
                    <div className="min-w-0">
                      <span
                        dir={isArabicContext ? 'rtl' : 'ltr'}
                        lang={isArabicContext ? 'ar' : undefined}
                        className={`font-medium text-slate-700 dark:text-slate-200 ${
                          isArabicContext ? 'font-arabic text-xs' : ''
                        }`}
                      >
                        {isArabicContext ? op.nameAr : op.nameEn}
                      </span>
                      <span
                        dir={isArabicContext ? 'rtl' : 'ltr'}
                        lang={isArabicContext ? 'ar' : undefined}
                        className={`block text-slate-500 dark:text-slate-400 ${
                          isArabicContext ? 'font-arabic text-xs' : ''
                        }`}
                      >
                        {isArabicContext ? op.effectAr : op.effectEn}
                      </span>
                    </div>
                    <span
                      className={`shrink-0 font-mono text-[10px] font-medium ${
                        isLearned
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-slate-400 dark:text-slate-500'
                      }`}
                    >
                      {op.sourceRuleId}
                    </span>
                  </div>
                );
              })}
              {brief.groundedSource && (
                <div className="pt-1 text-[11px] text-slate-500 dark:text-slate-400">
                  <a
                    href={brief.groundedSource.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline decoration-slate-300 underline-offset-2 transition-colors hover:text-indigo-700 dark:decoration-slate-700 dark:hover:text-indigo-400"
                  >
                    {brief.groundedSource.title} · {brief.groundedSource.sourceHost}
                  </a>
                </div>
              )}
            </div>
          )}

          {/* Recorded Reasoning Steps */}
          {trace && trace.length > 0 && (
            <div className="space-y-1.5 border-t border-slate-200/60 pt-2 dark:border-slate-800/60">
              {trace.map((step) => (
                <div
                  key={step.id}
                  className="flex items-start justify-between gap-3 text-[11px]"
                >
                  <div className="flex min-w-0 items-start gap-1.5">
                    <Check className="mt-0.5 h-3 w-3 shrink-0 text-emerald-600 dark:text-emerald-400" />
                    <div className="min-w-0">
                      <div
                        dir={isArabicContext ? 'rtl' : 'ltr'}
                        lang={isArabicContext ? 'ar' : undefined}
                        className={`font-medium text-slate-700 dark:text-slate-200 ${
                          isArabicContext ? 'font-arabic text-xs' : ''
                        }`}
                      >
                        {isArabicContext ? step.titleAr : step.titleEn}
                      </div>
                      {(isArabicContext ? step.detailAr : step.detailEn) && (
                        <div
                          dir={isArabicContext ? 'rtl' : 'ltr'}
                          lang={isArabicContext ? 'ar' : undefined}
                          className={`text-slate-500 dark:text-slate-400 ${
                            isArabicContext ? 'font-arabic text-xs' : ''
                          }`}
                        >
                          {isArabicContext ? step.detailAr : step.detailEn}
                        </div>
                      )}
                    </div>
                  </div>
                  <span className="shrink-0 font-mono text-[10px] tabular-nums text-slate-400">
                    {step.elapsedMs ?? 1}ms
                  </span>
                </div>
              ))}
            </div>
          )}

          {/* Optional Cross-Domain Follow-Up Prompts */}
          {onRunPrompt && brief.nextOpenLoops.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-200/60 pt-2 dark:border-slate-800/60">
              {brief.nextOpenLoops.map((loop, idx) => (
                <button
                  key={`next-loop-${idx}`}
                  type="button"
                  disabled={disabled}
                  onClick={() => onRunPrompt(loop.prompt)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 transition-colors hover:border-indigo-300 hover:bg-indigo-50/50 hover:text-indigo-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-indigo-700 dark:hover:bg-indigo-950/40"
                >
                  <CornerDownRight className="h-3 w-3 shrink-0 text-indigo-600 dark:text-indigo-400" />
                  <span
                    dir={isArabicContext ? 'rtl' : 'ltr'}
                    lang={isArabicContext ? 'ar' : undefined}
                    className={isArabicContext ? 'font-arabic text-xs' : ''}
                  >
                    {isArabicContext ? loop.labelAr : loop.labelEn}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
