import { Moon, PanelRight, SquarePen, Sun } from 'lucide-react';

export type DrawerSection = 'tests' | 'kb' | 'skills' | 'ontology' | 'balance';

interface MinimalHeaderProps {
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onOpenDrawer: (section?: DrawerSection) => void;
  onResetChat: () => void;
  messageCount: number;
}

export function MinimalHeader({
  theme,
  onToggleTheme,
  onOpenDrawer,
  onResetChat,
  messageCount,
}: MinimalHeaderProps) {
  return (
    <header className="sticky top-0 z-30 h-14 bg-white/90 backdrop-blur-md dark:bg-[#0B1120]/90">
      <div className="mx-auto flex h-full max-w-5xl items-center justify-between gap-4 px-4 sm:px-6">
        <a
          href="#top"
          onClick={(e) => {
            if (messageCount > 0) {
              e.preventDefault();
              onResetChat();
            }
          }}
          className="shrink-0 whitespace-nowrap text-base font-semibold tracking-tight text-slate-900 transition-colors hover:text-slate-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 dark:text-slate-50 dark:hover:text-slate-300"
        >
          Mīzān
        </a>

        <div className="flex shrink-0 items-center gap-1.5">
          {messageCount > 0 && (
            <button
              type="button"
              onClick={onResetChat}
              aria-label="New chat"
              title="New chat"
              className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 dark:text-slate-300 dark:hover:bg-slate-800/80 dark:hover:text-slate-100"
            >
              <SquarePen className="h-4 w-4 shrink-0" />
              <span className="hidden sm:inline">New chat</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => onOpenDrawer('balance')}
            aria-label="Open workspace"
            title="Workspace (Balance, Knowledge, Skills, Tests)"
            className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 dark:text-slate-300 dark:hover:bg-slate-800/80 dark:hover:text-slate-100"
          >
            <PanelRight className="h-4 w-4 shrink-0" />
            <span className="hidden sm:inline">Workspace</span>
          </button>

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}
            title={theme === 'light' ? 'Dark mode' : 'Light mode'}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 dark:text-slate-300 dark:hover:bg-slate-800/80 dark:hover:text-slate-100"
          >
            {theme === 'light' ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
          </button>
        </div>
      </div>
    </header>
  );
}
