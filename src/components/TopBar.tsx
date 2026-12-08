import { Moon, Sun } from 'lucide-react';

export type ActiveTab =
  | 'verifier'
  | 'unzipper'
  | 'reasoning'
  | 'bridge'
  | 'chat'
  | 'code'
  | 'frontier'
  | 'coverage';

interface TopBarProps {
  activeTab: ActiveTab;
  onTabChange: (tab: ActiveTab) => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  factCount: number;
}

export function TopBar({
  activeTab,
  onTabChange,
  theme,
  onToggleTheme,
  factCount,
}: TopBarProps) {
  const tabClass = (tab: ActiveTab) =>
    `relative py-4 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 sm:text-xs lg:text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#0B1120] ${
      activeTab === tab
        ? 'text-slate-950 dark:text-white'
        : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
    }`;

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-sm dark:border-slate-800 dark:bg-[#0B1120]/95">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-2 px-3 sm:gap-4 sm:px-6">
        {/* Zone 1: Brand wordmark */}
        <a
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            onTabChange('verifier');
          }}
          className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 sm:text-lg dark:text-slate-50"
        >
          Mīzān
        </a>

        {/* Zone 2: Primary navigation tabs */}
        <nav
          role="tablist"
          aria-label="Workbench Views"
          className="flex min-w-0 flex-1 items-center justify-start gap-2 overflow-x-auto px-0.5 sm:justify-center sm:gap-4 lg:gap-5"
        >
          <button
            type="button"
            role="tab"
            id="tab-verifier"
            aria-selected={activeTab === 'verifier'}
            aria-controls="panel-verifier"
            onClick={() => onTabChange('verifier')}
            className={tabClass('verifier')}
          >
            <span className="sm:hidden">Verify</span>
            <span className="hidden sm:inline xl:hidden">Verifier</span>
            <span className="hidden xl:inline">Sentence Verifier</span>
            {activeTab === 'verifier' && (
              <span
                aria-hidden="true"
                className="absolute inset-x-0 bottom-0 h-0.5 bg-blue-600 dark:bg-blue-400"
              />
            )}
          </button>

          <button
            type="button"
            role="tab"
            id="tab-unzipper"
            aria-selected={activeTab === 'unzipper'}
            aria-controls="panel-unzipper"
            onClick={() => onTabChange('unzipper')}
            className={tabClass('unzipper')}
          >
            <span className="sm:hidden">Unzip</span>
            <span className="hidden sm:inline xl:hidden">Unzipper</span>
            <span className="hidden xl:inline">Root Unzipper</span>
            {activeTab === 'unzipper' && (
              <span
                aria-hidden="true"
                className="absolute inset-x-0 bottom-0 h-0.5 bg-blue-600 dark:bg-blue-400"
              />
            )}
          </button>

          <button
            type="button"
            role="tab"
            id="tab-reasoning"
            aria-selected={activeTab === 'reasoning'}
            aria-controls="panel-reasoning"
            onClick={() => onTabChange('reasoning')}
            className={tabClass('reasoning')}
          >
            <span className="sm:hidden">KB({factCount})</span>
            <span className="hidden sm:inline lg:hidden">Reason ({factCount})</span>
            <span className="hidden lg:inline">
              Reasoning{factCount > 0 ? ` · ${factCount}` : ''}
            </span>
            {activeTab === 'reasoning' && (
              <span
                aria-hidden="true"
                className="absolute inset-x-0 bottom-0 h-0.5 bg-blue-600 dark:bg-blue-400"
              />
            )}
          </button>

          <button
            type="button"
            role="tab"
            id="tab-bridge"
            aria-selected={activeTab === 'bridge'}
            aria-controls="panel-bridge"
            onClick={() => onTabChange('bridge')}
            className={tabClass('bridge')}
          >
            <span className="lg:hidden">EN↔AR</span>
            <span className="hidden lg:inline">UX Bridge</span>
            {activeTab === 'bridge' && (
              <span
                aria-hidden="true"
                className="absolute inset-x-0 bottom-0 h-0.5 bg-blue-600 dark:bg-blue-400"
              />
            )}
          </button>

          <button
            type="button"
            role="tab"
            id="tab-chat"
            aria-selected={activeTab === 'chat'}
            aria-controls="panel-chat"
            onClick={() => onTabChange('chat')}
            className={tabClass('chat')}
          >
            <span className="sm:hidden">Chat</span>
            <span className="hidden sm:inline">Chat &amp; Tools</span>
            {activeTab === 'chat' && (
              <span
                aria-hidden="true"
                className="absolute inset-x-0 bottom-0 h-0.5 bg-blue-600 dark:bg-blue-400"
              />
            )}
          </button>

          <button
            type="button"
            role="tab"
            id="tab-code"
            aria-selected={activeTab === 'code'}
            aria-controls="panel-code"
            onClick={() => onTabChange('code')}
            className={tabClass('code')}
          >
            <span className="sm:hidden">Code</span>
            <span className="hidden sm:inline lg:hidden">Code Studio</span>
            <span className="hidden lg:inline">Code Studio (AST)</span>
            {activeTab === 'code' && (
              <span
                aria-hidden="true"
                className="absolute inset-x-0 bottom-0 h-0.5 bg-blue-600 dark:bg-blue-400"
              />
            )}
          </button>

          <button
            type="button"
            role="tab"
            id="tab-frontier"
            aria-selected={activeTab === 'frontier'}
            aria-controls="panel-frontier"
            onClick={() => onTabChange('frontier')}
            className={tabClass('frontier')}
          >
            <span className="sm:hidden">Lab</span>
            <span className="hidden sm:inline lg:hidden">Frontier</span>
            <span className="hidden lg:inline">Frontier Lab</span>
            {activeTab === 'frontier' && (
              <span
                aria-hidden="true"
                className="absolute inset-x-0 bottom-0 h-0.5 bg-blue-600 dark:bg-blue-400"
              />
            )}
          </button>

          <button
            type="button"
            role="tab"
            id="tab-coverage"
            aria-selected={activeTab === 'coverage'}
            aria-controls="panel-coverage"
            onClick={() => onTabChange('coverage')}
            className={tabClass('coverage')}
          >
            <span className="sm:hidden">Cover</span>
            <span className="hidden sm:inline lg:hidden">Coverage</span>
            <span className="hidden lg:inline">Coverage Lab</span>
            {activeTab === 'coverage' && (
              <span
                aria-hidden="true"
                className="absolute inset-x-0 bottom-0 h-0.5 bg-blue-600 dark:bg-blue-400"
              />
            )}
          </button>
        </nav>

        {/* Zone 3: Theme Toggle */}
        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            className="inline-flex min-h-9 min-w-9 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-950 whitespace-nowrap shrink-0 sm:px-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            {theme === 'dark' ? (
              <>
                <Sun className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="hidden sm:inline">Light</span>
              </>
            ) : (
              <>
                <Moon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="hidden sm:inline">Dark</span>
              </>
            )}
          </button>
        </div>
      </div>
    </header>
  );
}
