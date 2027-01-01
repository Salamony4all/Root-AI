import { useState } from 'react';
import type {
  AlgebraicTextBundle,
  BalaghaRegister,
  SurfaceLanguage,
} from '../engine/algebraicTextGenerator';

interface AlgebraicTextPanelProps {
  bundle: AlgebraicTextBundle;
  register?: BalaghaRegister;
  language?: SurfaceLanguage;
  onRegisterChange?: (r: BalaghaRegister) => void;
  onLanguageChange?: (l: SurfaceLanguage) => void;
  /** Drawer variant: controls + primary text live in the message header. */
  hideControlsAndText?: boolean;
}

export function RegisterControls({ bundle, register, language, onRegisterChange, onLanguageChange }: {
  bundle: AlgebraicTextBundle;
  register: BalaghaRegister;
  language: SurfaceLanguage;
  onRegisterChange: (r: BalaghaRegister) => void;
  onLanguageChange: (l: SurfaceLanguage) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
      <div className="flex flex-wrap items-center gap-1" role="tablist" aria-label="Balagha register">
        {REGISTERS.map((reg) => {
          const item = bundle.registers[reg];
          const selected = reg === register;
          return (
            <button key={reg} type="button" role="tab" aria-selected={selected}
              onClick={() => onRegisterChange(reg)}
              className={`rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${selected ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100'}`}>
              <span>{item.labelEn}</span>
              <span className="ms-1 font-arabic opacity-80">{item.labelAr}</span>
            </button>
          );
        })}
      </div>
      <div className="inline-flex rounded-md border border-slate-200 p-0.5 dark:border-slate-800" role="group" aria-label="Output language">
        {LANG_OPTIONS.map((opt) => {
          const selected = opt.id === language;
          return (
            <button key={opt.id} type="button" aria-pressed={selected}
              onClick={() => onLanguageChange(opt.id)}
              className={`rounded px-2 py-0.5 text-[11px] font-medium transition-colors ${selected ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900' : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'}`}>
              {opt.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

const REGISTERS: readonly BalaghaRegister[] = [
  'neutral',
  'emphatic',
  'restrictive',
  'causal',
  'participial',
];

const LANG_OPTIONS: readonly { id: SurfaceLanguage; label: string }[] = [
  { id: 'ar', label: 'العربية' },
  { id: 'en', label: 'English' },
  { id: 'bilingual', label: 'Bilingual' },
];

export function AlgebraicTextPanel({ bundle, register: regProp, language: langProp, onRegisterChange, onLanguageChange, hideControlsAndText }: AlgebraicTextPanelProps) {
  const [regState, setRegState] = useState<BalaghaRegister>(bundle.defaultRegister);
  const [langState, setLangState] = useState<SurfaceLanguage>(bundle.defaultLanguage);
  const register = regProp ?? regState;
  const language = langProp ?? langState;
  const setRegister = (r: BalaghaRegister) => { setRegState(r); onRegisterChange?.(r); };
  const setLanguage = (l: SurfaceLanguage) => { setLangState(l); onLanguageChange?.(l); };
  const active = bundle.registers[register];

  return (
    <div className="space-y-3 rounded-lg border border-slate-200/80 bg-white/90 p-3 dark:border-slate-800 dark:bg-slate-950/60">
      {!hideControlsAndText && (
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/70 pb-2 dark:border-slate-800">
        <div className="flex flex-wrap items-center gap-1" role="tablist" aria-label="Balagha register">
          {REGISTERS.map((reg) => {
            const item = bundle.registers[reg];
            const selected = reg === register;
            return (
              <button
                key={reg}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => setRegister(reg)}
                className={`rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
                  selected
                    ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100'
                }`}
              >
                <span>{item.labelEn}</span>
                <span className="ms-1 font-arabic opacity-80">{item.labelAr}</span>
              </button>
            );
          })}
        </div>

        <div
          className="inline-flex rounded-md border border-slate-200 p-0.5 dark:border-slate-800"
          role="group"
          aria-label="Output language"
        >
          {LANG_OPTIONS.map((opt) => {
            const selected = opt.id === language;
            return (
              <button
                key={opt.id}
                type="button"
                aria-pressed={selected}
                onClick={() => setLanguage(opt.id)}
                className={`rounded px-2 py-0.5 text-[11px] font-medium transition-colors ${
                  selected
                    ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                    : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      )}
      {!hideControlsAndText && (
      <div className="space-y-2.5">
        {(language === 'ar' || language === 'bilingual') && (
          <p
            dir="rtl"
            lang="ar"
            className="font-arabic text-lg leading-loose text-slate-900 dark:text-slate-100"
          >
            {active.arabicText}
          </p>
        )}
        {(language === 'en' || language === 'bilingual') && (
          <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-300">
            {active.englishText}
          </p>
        )}
      </div>
      )}

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-slate-200/60 pt-2 text-[11px] text-slate-500 dark:border-slate-800/80 dark:text-slate-400">
        <span className="font-mono">
          core root{' '}
          <span dir="rtl" lang="ar" className="font-arabic text-xs font-medium text-slate-700 dark:text-slate-200">
            {bundle.primaryRoot}
          </span>
        </span>
        <span aria-hidden="true">·</span>
        <span className="font-mono tabular-nums">
          fasaha {Math.round(active.fasahaScore * 100)}%
        </span>
        {active.rhetoricMarkers.length > 0 && (
          <>
            <span aria-hidden="true">·</span>
            <span dir="rtl" lang="ar" className="font-arabic">
              {active.rhetoricMarkers.slice(0, 4).join('، ')}
            </span>
          </>
        )}
      </div>

      {bundle.derivations.length > 0 && (
        <div className="flex flex-wrap gap-x-3.5 gap-y-1.5 text-[11px] text-slate-500 dark:text-slate-400">
          {bundle.derivations.slice(0, 6).map((d, i) => (
            <span
              key={`${d.root}-${d.form}-${i}`}
              className="inline-flex items-baseline gap-1.5 rounded bg-slate-100/80 px-1.5 py-0.5 dark:bg-slate-900/70"
            >
              <span dir="rtl" lang="ar" className="font-arabic text-sm font-medium text-slate-800 dark:text-slate-200">
                {d.surfaceAr}
              </span>
              <span className="text-[10px] opacity-80">
                {d.roleEn}
              </span>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
