interface HypothesisBoardProps {
  readings: string[];
  caption?: string;
}

/**
 * Renders tied engine readings as numbered hypothesis cards.
 * The readings are equally minimal (same Tropical cost); the engine refuses to guess.
 */
export function HypothesisBoard({ readings, caption = 'Hypotheses' }: HypothesisBoardProps) {
  if (!readings?.length) return null;
  return (
    <div className="mt-2 space-y-1.5">
      <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
        {caption} ({readings.length})
      </div>
      <div className="grid gap-1.5">
        {readings.map((r, i) => (
          <div
            key={`${i}-${r}`}
            className="rounded-lg border border-amber-300/50 bg-amber-50/70 px-2.5 py-1.5 dark:border-amber-700/40 dark:bg-amber-950/20"
          >
            <div className="font-mono text-[10px] text-amber-800/70 dark:text-amber-200/60">
              hypothesis {i + 1} of {readings.length} · equal min cost
            </div>
            <div dir="rtl" lang="ar" className="font-arabic text-sm font-semibold">
              {r}
            </div>
          </div>
        ))}
      </div>
      <div className="text-[10px] text-slate-500 dark:text-slate-400">
        The engine refuses to guess among these equally minimal readings.
      </div>
    </div>
  );
}