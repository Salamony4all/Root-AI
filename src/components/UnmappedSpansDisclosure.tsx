import { useEffect, useState } from 'react';
import { ArrowUpRight, Check, ChevronRight, XCircle } from 'lucide-react';
import type { LosslessFrontendSummary, UnmappedSpanEntry } from '../engine/dialogue';
import {
  isolateLatinInRtl,
  isPrimarilyArabic,
  resolveTextDirection,
} from './AbductiveHypothesesCard';

interface UnmappedSpansDisclosureProps {
  unmappedSpans: UnmappedSpanEntry[];
  summary?: LosslessFrontendSummary;
  activeUnmappedSpans?: UnmappedSpanEntry[];
  autoExpand?: boolean;
  sending?: boolean;
  onDismissSpan?: (entry: UnmappedSpanEntry) => void;
  onPromoteSpan?: (entry: UnmappedSpanEntry) => void;
}

export function UnmappedSpansDisclosure({
  unmappedSpans,
  summary,
  activeUnmappedSpans,
  autoExpand = false,
  sending = false,
  onDismissSpan,
  onPromoteSpan,
}: UnmappedSpansDisclosureProps) {
  const [open, setOpen] = useState(autoExpand);

  useEffect(() => {
    if (autoExpand) {
      setOpen(true);
    }
  }, [autoExpand]);

  if (unmappedSpans.length === 0) return null;

  const liveById = new Map((activeUnmappedSpans ?? []).map((u) => [u.id, u]));
  const count = unmappedSpans.length;
  const compiledCount = summary?.compiledCount ?? 0;
  const pendingCount = unmappedSpans.filter((entry) => {
    const status = liveById.get(entry.id)?.resolutionStatus ?? entry.resolutionStatus ?? 'PENDING';
    return status === 'PENDING';
  }).length;

  return (
    <div className="pt-1">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className="inline-flex items-center gap-1.5 rounded-md border border-amber-200/90 bg-amber-50/75 px-2.5 py-1 font-mono text-[11px] text-amber-800 transition-colors hover:bg-amber-100/80 dark:border-amber-900/60 dark:bg-amber-950/35 dark:text-amber-300 dark:hover:bg-amber-950/55"
      >
        <ChevronRight
          className={`h-3 w-3 shrink-0 transition-transform duration-150 ${
            open ? 'rotate-90' : ''
          }`}
        />
        <span className="tabular-nums">
          {compiledCount > 0
            ? `100% input accounted · ${count} unmapped span${count === 1 ? '' : 's'}${pendingCount === 0 ? ' (resolved)' : ''}`
            : `${count} unmapped span${count === 1 ? '' : 's'} preserved${pendingCount === 0 ? ' (resolved)' : ''}`}
        </span>
      </button>

      {open && (
        <div className="mt-2 space-y-2.5 rounded-lg border border-amber-200/80 bg-amber-50/45 px-3 py-2.5 text-xs dark:border-amber-900/50 dark:bg-amber-950/20">
          {unmappedSpans.map((entry) => {
            const live = liveById.get(entry.id);
            const status = live?.resolutionStatus ?? entry.resolutionStatus ?? 'PENDING';
            const promotedId = live?.promotedRuleId ?? entry.promotedRuleId;
            const isAr = isPrimarilyArabic(entry.text);

            return (
              <div
                key={entry.id}
                className="space-y-1.5 border-b border-amber-200/50 pb-2.5 last:border-b-0 last:pb-0 dark:border-amber-900/40"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] text-amber-700/90 dark:text-amber-300/90">
                    <span className="font-semibold">{entry.id}</span>
                    <span>·</span>
                    <span className="tabular-nums">L{entry.span.line}</span>
                    <span>·</span>
                    <span>{entry.reason}</span>
                  </div>
                  <span
                    className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                      status === 'PROMOTED'
                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                        : status === 'DISMISSED'
                          ? 'bg-slate-200/80 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                          : 'bg-amber-200/80 text-amber-900 dark:bg-amber-900/60 dark:text-amber-200'
                    }`}
                  >
                    {status === 'PROMOTED'
                      ? `PROMOTED${promotedId ? ` (${promotedId})` : ''}`
                      : status === 'DISMISSED'
                        ? 'DISMISSED (Non-Blocking)'
                        : 'PENDING GATE'}
                  </span>
                </div>

                <div
                  dir={resolveTextDirection(entry.text)}
                  lang={isAr ? 'ar' : undefined}
                  className={`text-slate-800 dark:text-slate-200 ${
                    isAr ? 'font-arabic text-right text-sm' : 'text-left font-mono text-[11px]'
                  }`}
                >
                  {isAr ? isolateLatinInRtl(entry.text) : entry.text}
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">{entry.detail}</p>

                {status === 'PENDING' && (onDismissSpan || onPromoteSpan) && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {onDismissSpan && (
                      <button
                        type="button"
                        disabled={sending}
                        onClick={() => onDismissSpan(entry)}
                        aria-label={`Dismiss (Non-Blocking) ${entry.id}`}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-1 font-mono text-[11px] font-medium text-slate-700 transition-colors hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        <XCircle className="h-3 w-3 shrink-0 text-slate-500" />
                        Dismiss (Non-Blocking)
                      </button>
                    )}
                    {onPromoteSpan && (
                      <button
                        type="button"
                        disabled={sending}
                        onClick={() => onPromoteSpan(entry)}
                        aria-label={`Promote to K ${entry.id}`}
                        className="inline-flex items-center gap-1 rounded-md border border-emerald-600 bg-emerald-600 px-2 py-1 font-mono text-[11px] font-medium text-white transition-colors hover:bg-emerald-700 disabled:opacity-50 dark:border-emerald-500 dark:bg-emerald-600 dark:hover:bg-emerald-500"
                      >
                        <ArrowUpRight className="h-3 w-3 shrink-0" />
                        Promote to 𝒦
                      </button>
                    )}
                  </div>
                )}

                {status === 'DISMISSED' && (
                  <div className="inline-flex items-center gap-1 font-mono text-[10px] text-slate-500 dark:text-slate-400">
                    <Check className="h-3 w-3 text-slate-500" />
                    Acknowledged &amp; excluded from blocking execution
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

