import { useState } from 'react';
import { ChevronRight } from 'lucide-react';
import type { LosslessFrontendSummary, UnmappedSpanEntry } from '../engine/dialogue';
import {
  isolateLatinInRtl,
  isPrimarilyArabic,
  resolveTextDirection,
} from './AbductiveHypothesesCard';

interface UnmappedSpansDisclosureProps {
  unmappedSpans: UnmappedSpanEntry[];
  summary?: LosslessFrontendSummary;
}

export function UnmappedSpansDisclosure({
  unmappedSpans,
  summary,
}: UnmappedSpansDisclosureProps) {
  const [open, setOpen] = useState(false);

  if (unmappedSpans.length === 0) return null;

  const count = unmappedSpans.length;
  const compiledCount = summary?.compiledCount ?? 0;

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
            ? `100% input accounted · ${count} unmapped span${count === 1 ? '' : 's'}`
            : `${count} unmapped span${count === 1 ? '' : 's'} preserved`}
        </span>
      </button>

      {open && (
        <div className="mt-2 space-y-2 rounded-lg border border-amber-200/80 bg-amber-50/45 px-3 py-2.5 text-xs dark:border-amber-900/50 dark:bg-amber-950/20">
          {unmappedSpans.map((entry) => {
            const isAr = isPrimarilyArabic(entry.text);
            return (
              <div
                key={entry.id}
                className="space-y-0.5 border-b border-amber-200/50 pb-2 last:border-b-0 last:pb-0 dark:border-amber-900/40"
              >
                <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] text-amber-700/90 dark:text-amber-300/90">
                  <span className="tabular-nums">L{entry.span.line}</span>
                  <span>·</span>
                  <span>{entry.reason}</span>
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
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
