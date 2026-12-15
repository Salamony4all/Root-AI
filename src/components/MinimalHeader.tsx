import { BookCheck, Globe, Moon, RotateCcw, Sun } from 'lucide-react';

export type DrawerSection = 'tests' | 'kb' | 'skills' | 'ontology' | 'balance';

interface MinimalHeaderProps {
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  autoResearchEnabled: boolean;
  onToggleAutoResearch: () => void;
  onOpenDrawer: (section?: DrawerSection) => void;
  onResetChat: () => void;
  factCount: number;
  skillCount: number;
  messageCount: number;
}

export function MinimalHeader({
  theme,
  onToggleTheme,
  autoResearchEnabled,
  onToggleAutoResearch,
  onOpenDrawer,
  onResetChat,
  factCount,
  skillCount,
  messageCount,
}: MinimalHeaderProps) {
  return (
    <header className="sticky top-0 z-30 h-14 border-b border-slate-200/80 bg-white/90 backdrop-blur-md dark:border-slate-800/80 dark:bg-[#0B1120]/90">
      <div className="mx-auto flex h-full max-w-4xl items-center justify-between gap-4 px-4 sm:gap-8 sm:px-6">
        {/* Zone 1: Single-element Brand Wordmark */}
        <a
          href="#top"
          className="shrink-0 whitespace-nowrap text-base font-semibold tracking-tight text-slate-900 transition-colors hover:text-emerald-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 dark:text-slate-50 dark:hover:text-emerald-400"
        >
          Mīzān
        </a>

        {/* Zone 2: Clean Single-Line Text Navigation Shortcuts */}
        <nav
          aria-label="Engine sections"
          className="hidden items-center gap-6 text-xs font-medium text-slate-500 sm:flex dark:text-slate-400"
        >
          <button
            type="button"
            onClick={() => onOpenDrawer('tests')}
            className="shrink-0 whitespace-nowrap underline-offset-4 transition-colors hover:text-slate-900 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 dark:hover:text-slate-100"
          >
            Tests
          </button>
          <button
            type="button"
            onClick={() => onOpenDrawer('kb')}
            className="shrink-0 whitespace-nowrap tabular-nums underline-offset-4 transition-colors hover:text-slate-900 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 dark:hover:text-slate-100"
          >
            Knowledge ({factCount})
          </button>
          <button
            type="button"
            onClick={() => onOpenDrawer('skills')}
            className="shrink-0 whitespace-nowrap tabular-nums underline-offset-4 transition-colors hover:text-slate-900 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 dark:hover:text-slate-100"
          >
            Skills ({skillCount})
          </button>
          <button
            type="button"
            onClick={() => onOpenDrawer('ontology')}
            className="shrink-0 whitespace-nowrap underline-offset-4 transition-colors hover:text-slate-900 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 dark:hover:text-slate-100"
          >
            Roots
          </button>
          <button
            type="button"
            onClick={() => onOpenDrawer('balance')}
            className="shrink-0 whitespace-nowrap underline-offset-4 transition-colors hover:text-slate-900 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 dark:hover:text-slate-100"
          >
            Balance
          </button>
        </nav>

        {/* Zone 3: Primary Action & Display Controls */}
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={onToggleAutoResearch}
            aria-pressed={autoResearchEnabled}
            aria-label={
              autoResearchEnabled
                ? 'Auto-Research enabled. Click to switch to local-only mode'
                : 'Auto-Research disabled. Click to enable automatic web gap resolution'
            }
            title={
              autoResearchEnabled
                ? 'Auto-Research ON: automatically grounds eligible missing facts from Wikidata/Wiktionary and re-verifies'
                : 'Auto-Research OFF: local-only mode (halts on missing facts with manual Research button)'
            }
            className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
              autoResearchEnabled
                ? 'border-emerald-200 bg-emerald-50/75 text-emerald-900 hover:bg-emerald-100/80 dark:border-emerald-800/80 dark:bg-emerald-950/40 dark:text-emerald-200 dark:hover:bg-emerald-950/70'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <Globe
              className={`h-3.5 w-3.5 shrink-0 ${
                autoResearchEnabled
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-slate-400 dark:text-slate-500'
              }`}
            />
            <span className="hidden md:inline">Auto-Research</span>
            <span className="text-[11px] font-semibold">
              {autoResearchEnabled ? 'ON' : 'OFF'}
            </span>
          </button>

          {messageCount > 0 && (
            <button
              type="button"
              onClick={onResetChat}
              aria-label="New chat"
              title="Start new conversation"
              className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">New Chat</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => onOpenDrawer('tests')}
            aria-label="Open Tests & KB"
            className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 transition-colors hover:border-slate-300 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 sm:hidden dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100 dark:hover:border-slate-700 dark:hover:bg-slate-800"
          >
            <BookCheck className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
            <span>Tests &amp; KB</span>
          </button>

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}
            title={theme === 'light' ? 'Dark mode' : 'Light mode'}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            {theme === 'light' ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
          </button>
        </div>
      </div>
    </header>
  );
}
