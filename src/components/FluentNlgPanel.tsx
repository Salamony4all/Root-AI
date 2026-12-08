import { Sparkles, Link2 } from 'lucide-react';
import { NlgFocusMode, NlgLinearization } from '../engine/nlg';

interface FluentNlgPanelProps {
  nlgByMode: Record<NlgFocusMode, NlgLinearization>;
  focusMode: NlgFocusMode;
  onFocusModeChange: (mode: NlgFocusMode) => void;
  compact?: boolean;
}

const FOCUS_MODES: ReadonlyArray<{ id: NlgFocusMode; label: string }> = [
  { id: 'neutral', label: 'Neutral Active' },
  { id: 'causal', label: 'Causal Explanation' },
  { id: 'participial', label: 'Participial / State' },
];

export function FluentNlgPanel({
  nlgByMode,
  focusMode,
  onFocusModeChange,
  compact = false,
}: FluentNlgPanelProps) {
  const active = nlgByMode[focusMode];

  return (
    <div
      data-testid="fluent-nlg-panel"
      className={
        compact
          ? 'mt-4 rounded-lg border border-blue-200/80 bg-white/90 p-3.5 dark:border-blue-900/60 dark:bg-slate-900/80'
          : 'border-b border-slate-200 bg-slate-50/60 px-5 py-4 dark:border-slate-800 dark:bg-slate-950/40'
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200">
          <Sparkles className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" aria-hidden="true" />
          <span>Deterministic Fluency Linearizer (Zero-LLM NLG)</span>
        </div>

        <div
          role="group"
          aria-label="NLG Focus Mode"
          className="flex max-w-full flex-wrap rounded-lg border border-slate-200 bg-white p-0.5 dark:border-slate-700 dark:bg-slate-900"
        >
          {FOCUS_MODES.map((m) => {
            const isActive = focusMode === m.id;
            return (
              <button
                key={m.id}
                type="button"
                data-testid={`nlg-mode-${m.id}`}
                onClick={() => onFocusModeChange(m.id)}
                aria-pressed={isActive}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  isActive
                    ? 'bg-blue-600 text-white dark:bg-blue-500 dark:text-slate-950'
                    : 'text-slate-600 hover:text-slate-950 dark:text-slate-300 dark:hover:text-white'
                }`}
              >
                {m.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Bilingual Fluent Outputs */}
      <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
        <div className="rounded-lg border border-slate-200 bg-white px-3.5 py-3 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-[11px] font-mono font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Fluent Arabic ({active.modeLabel})
          </div>
          <div
            dir="rtl"
            lang="ar"
            data-testid="nlg-arabic-output"
            className="mt-1.5 font-arabic text-2xl leading-relaxed font-semibold text-slate-950 dark:text-white"
          >
            {active.arabicText}
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white px-3.5 py-3 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-[11px] font-mono font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Fluent English ({active.modeLabel})
          </div>
          <p
            data-testid="nlg-english-output"
            className="mt-1.5 text-base font-medium leading-relaxed text-slate-900 dark:text-slate-100"
          >
            {active.englishText}
          </p>
        </div>
      </div>

      {/* Anaphora & Proof Metadata */}
      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-500 dark:text-slate-400">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {active.anaphora.length > 0 ? (
            <span>
              Anaphora:{' '}
              {active.anaphora
                .map((a) => `${a.pronoun} → ${a.referent}`)
                .join(' · ')}
            </span>
          ) : (
            <span>
              {active.connectives.length > 0
                ? `Connectives: ${active.connectives.join(', ')}`
                : 'Direct realization (no pronoun substitution needed)'}
            </span>
          )}
        </div>

        <div className="inline-flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
          <Link2 className="h-3 w-3 shrink-0" aria-hidden="true" />
          <span>
            Premises: {active.premiseIds.join(' ∧ ') || 'Direct'}
            {active.appliedRuleIds.length > 0 ? ` · Rules: ${active.appliedRuleIds.join(' → ')}` : ''}
            {active.proofHash ? ` · ${active.proofHash.slice(0, 10)}…` : ''}
          </span>
        </div>
      </div>
    </div>
  );
}
