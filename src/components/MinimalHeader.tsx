import { Moon, PanelRight, SquarePen, Sun } from 'lucide-react';

interface MinimalHeaderProps {
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  workspaceOpen: boolean;
  onToggleWorkspace: () => void;
  onNewChat: () => void;
  hasMessages: boolean;
}

const buttonClass =
  'inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 dark:text-slate-300 dark:hover:bg-slate-800/80 dark:hover:text-slate-100';

export function MinimalHeader({
  theme,
  onToggleTheme,
  workspaceOpen,
  onToggleWorkspace,
  onNewChat,
  hasMessages,
}: MinimalHeaderProps) {
  return (
    <header className="sticky top-0 z-30 h-14 bg-white/90 backdrop-blur-md dark:bg-[#0B1120]/90">
      <div className="mx-auto flex h-full max-w-5xl items-center justify-between gap-4 px-4 sm:px-6">
        <span className="shrink-0 whitespace-nowrap text-base font-semibold tracking-tight text-slate-900 dark:text-slate-50">
          Mizan
        </span>

        <div className="flex shrink-0 items-center gap-1.5">
          {hasMessages && (
            <button
              type="button"
              onClick={onNewChat}
              aria-label="New chat"
              title="New chat (Ctrl/Cmd+K)"
              className={buttonClass}
            >
              <SquarePen className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">New chat</span>
            </button>
          )}

          <button
            type="button"
            onClick={onToggleWorkspace}
            aria-label={workspaceOpen ? 'Close workspace' : 'Open workspace'}
            aria-expanded={workspaceOpen}
            title="Workspace (Ctrl/Cmd+.)"
            className={buttonClass}
          >
            <PanelRight className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="hidden sm:inline">Workspace</span>
          </button>

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}
            title={theme === 'light' ? 'Dark mode' : 'Light mode'}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 dark:text-slate-300 dark:hover:bg-slate-800/80 dark:hover:text-slate-100"
          >
            {theme === 'light' ? (
              <Moon className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Sun className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>
    </header>
  );
}
