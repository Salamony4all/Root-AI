import { useEffect, useState } from 'react';
import { Check, ChevronDown, ChevronRight } from 'lucide-react';
import type { ReasoningTraceStep } from '../engine/livingReasoningTrace';

export interface LivePendingTurnState {
  readonly prompt: string;
  readonly startedAtMs: number;
  readonly steps: readonly ReasoningTraceStep[];
  readonly headline: { readonly ar: string; readonly en: string };
}

interface ThinkingThrobberProps {
  pending?: LivePendingTurnState | null;
  steps?: readonly ReasoningTraceStep[];
  durationMs?: number;
  digest?: string;
}

type LivePhaseLabel = 'Thinking' | 'Solving' | 'Verifying';

function livePhaseLabel(steps: readonly ReasoningTraceStep[]): LivePhaseLabel {
  const active = [...steps].reverse().find((s) => s.status === 'active') ?? steps[steps.length - 1];
  if (!active) return 'Thinking';
  const haystack = `${active.phase} ${active.titleEn} ${active.detailEn ?? ''}`.toLowerCase();
  if (/verif|proof|seal|audit|check|guard/.test(haystack)) return 'Verifying';
  if (/solv|comput|calcul|synthes|generat|grow|search|research|tool|execut/.test(haystack)) {
    return 'Solving';
  }
  return 'Thinking';
}

function StepList({ steps }: { steps: readonly ReasoningTraceStep[] }) {
  if (steps.length === 0) return null;
  return (
    <ol className="mt-2 space-y-1.5">
      {steps.map((step) => (
        <li key={step.id} className="flex items-start justify-between gap-3 text-xs">
          <span className="flex min-w-0 items-start gap-2">
            {step.status === 'active' ? (
              <span
                aria-hidden="true"
                className="mt-1 h-1.5 w-1.5 shrink-0 bg-slate-500 motion-safe:animate-pulse dark:bg-slate-400"
                style={{ borderRadius: '50%' }}
              />
            ) : (
              <Check
                className="mt-0.5 h-3 w-3 shrink-0 text-emerald-600 dark:text-emerald-400"
                aria-hidden="true"
              />
            )}
            <span className="min-w-0">
              <span
                dir="auto"
                className={
                  step.status === 'active'
                    ? 'font-medium text-slate-800 dark:text-slate-100'
                    : 'text-slate-600 dark:text-slate-300'
                }
              >
                {step.titleEn}
              </span>
              {step.detailEn && (
                <span dir="auto" className="block text-slate-500 dark:text-slate-400">
                  {step.detailEn}
                </span>
              )}
            </span>
          </span>
          {step.elapsedMs !== undefined && (
            <span className="shrink-0 font-mono text-[11px] tabular-nums text-slate-400 dark:text-slate-500">
              {Math.round(step.elapsedMs)}ms
            </span>
          )}
        </li>
      ))}
    </ol>
  );
}

export function ThinkingThrobber({ pending, steps, durationMs, digest }: ThinkingThrobberProps) {
  const [open, setOpen] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(() =>
    pending ? Math.max(0, Date.now() - pending.startedAtMs) : 0
  );

  useEffect(() => {
    if (!pending) return;
    setElapsedMs(Math.max(0, Date.now() - pending.startedAtMs));
    const id = window.setInterval(() => {
      setElapsedMs(Math.max(0, Date.now() - pending.startedAtMs));
    }, 100);
    return () => window.clearInterval(id);
  }, [pending]);

  if (pending) {
    const label = livePhaseLabel(pending.steps);
    return (
      <div role="status" aria-live="polite" aria-label={`${label}...`}>
        <div className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300">
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            className="h-3.5 w-3.5 shrink-0 animate-spin text-slate-500 motion-reduce:animate-none dark:text-slate-400"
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
          <span className="font-medium">{label}...</span>
          <span className="font-mono text-[11px] tabular-nums text-slate-400 dark:text-slate-500">
            {(elapsedMs / 1000).toFixed(1)}s
          </span>
        </div>
        <StepList steps={pending.steps} />
      </div>
    );
  }

  const completedSteps = steps ?? [];
  const totalMs = Math.max(
    0,
    Math.round(
      durationMs ?? completedSteps.reduce((acc, s) => acc + (s.elapsedMs ?? 0), 0)
    )
  );
  if (completedSteps.length === 0 && !durationMs && !digest) return null;

  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className="inline-flex max-w-full items-center gap-1.5 rounded-lg py-1 text-left text-xs text-slate-500 transition-colors hover:text-slate-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 dark:text-slate-400 dark:hover:text-slate-200"
      >
        {open ? (
          <ChevronDown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        ) : (
          <ChevronRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        )}
        <span className="font-medium text-slate-600 dark:text-slate-300">Thinking</span>
        <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
          ·
        </span>
        <span className="font-mono text-[11px] tabular-nums">{totalMs}ms</span>
      </button>
      {open && (
        <div className="pb-1 pl-5">
          <StepList steps={completedSteps} />
          {digest && (
            <p className="mt-2 break-all font-mono text-[11px] text-slate-400 dark:text-slate-500">
              {digest}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
