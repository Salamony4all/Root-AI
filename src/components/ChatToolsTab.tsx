import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  ChevronRight,
  Code2,
  ExternalLink,
  Globe,
  MessageSquare,
  RotateCcw,
  Send,
  ShieldCheck,
  Terminal,
  Wrench,
} from 'lucide-react';
import {
  CHAT_STARTER_CHIPS,
  DialogueMessage,
  DiscourseState,
} from '../engine/dialogue';
import { TOOL_REGISTRY } from '../engine/tools';
import { WEB_SOT_PRESETS } from '../engine/webSot';

function isSafeHttpsUrl(url?: string): url is string {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

interface ChatToolsTabProps {
  messages: DialogueMessage[];
  discourseState: DiscourseState;
  factCount: number;
  activeRuleCount: number;
  onSendTurn: (text: string) => Promise<void>;
  onResetDialogue: () => void;
  onOpenCodeStudio: () => void;
}

type BadgePanel = 'ir' | 'tool' | 'proof';

export function ChatToolsTab({
  messages,
  discourseState,
  factCount,
  activeRuleCount,
  onSendTurn,
  onResetDialogue,
  onOpenCodeStudio,
}: ChatToolsTabProps) {
  const [input, setInput] = useState('');
  const [webQuery, setWebQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [expandedPanels, setExpandedPanels] = useState<Record<string, BadgePanel | null>>({});
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages.length]);

  const submitTurn = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    setInput('');
    try {
      await onSendTurn(trimmed);
    } finally {
      setBusy(false);
    }
  };

  const togglePanel = (msgId: string, panel: BadgePanel) => {
    setExpandedPanels((prev) => ({
      ...prev,
      [msgId]: prev[msgId] === panel ? null : panel,
    }));
  };

  const statusBorder = (status: DialogueMessage['status']) => {
    if (status === 'AWAITING_FACT') {
      return 'border-l-4 border-l-amber-500 border-slate-200 dark:border-slate-800';
    }
    if (status === 'HALTED') {
      return 'border-l-4 border-l-rose-500 border-slate-200 dark:border-slate-800';
    }
    if (status === 'VERIFIED' || status === 'DEDUCED') {
      return 'border-l-4 border-l-emerald-500 border-slate-200 dark:border-slate-800';
    }
    return 'border-slate-200 dark:border-slate-800';
  };

  return (
    <section
      id="panel-chat"
      role="tabpanel"
      aria-labelledby="tab-chat"
      className="space-y-5"
    >
      {/* Header + Discourse State Monitor */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5 dark:border-slate-800 dark:bg-slate-900/70">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-lg font-bold tracking-tight text-slate-900 sm:text-xl dark:text-slate-50">
              Two-Way Dialogue &amp; Verified Tooling
            </h1>
            <p className="mt-0.5 text-xs text-slate-600 sm:text-sm dark:text-slate-400">
              Multi-turn English &amp; Classical Arabic conversation with deterministic pronoun resolution, proactive clarification loops, and SHA-256 sealed tools.
            </p>
          </div>
          <button
            type="button"
            onClick={onResetDialogue}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-950 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 dark:hover:text-white"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            Reset Thread
          </button>
        </div>

        {/* Discourse State Grid */}
        <div className="mt-4 grid grid-cols-2 gap-2.5 border-t border-slate-100 pt-3.5 sm:grid-cols-5 dark:border-slate-800">
          <div className="rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 dark:border-slate-800 dark:bg-slate-950/60">
            <div className="text-[10px] font-semibold tracking-wider text-slate-500 uppercase dark:text-slate-400">
              Dialogue State
            </div>
            <div
              className={`mt-0.5 font-mono text-xs font-semibold ${
                discourseState.mode === 'AWAITING_FACT'
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-emerald-600 dark:text-emerald-400'
              }`}
            >
              {discourseState.mode}
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 dark:border-slate-800 dark:bg-slate-950/60">
            <div className="text-[10px] font-semibold tracking-wider text-slate-500 uppercase dark:text-slate-400">
              Last Male (he/هو)
            </div>
            <div className="mt-0.5 truncate text-xs font-medium text-slate-900 dark:text-slate-100">
              {discourseState.lastMale ? (
                <span>
                  {discourseState.lastMale.english}{' '}
                  <span className="font-arabic text-slate-500 dark:text-slate-400" dir="rtl">
                    ({discourseState.lastMale.arabic})
                  </span>
                </span>
              ) : (
                <span className="text-slate-400">—</span>
              )}
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 dark:border-slate-800 dark:bg-slate-950/60">
            <div className="text-[10px] font-semibold tracking-wider text-slate-500 uppercase dark:text-slate-400">
              Last Female (she/هي)
            </div>
            <div className="mt-0.5 truncate text-xs font-medium text-slate-900 dark:text-slate-100">
              {discourseState.lastFemale ? (
                <span>
                  {discourseState.lastFemale.english}{' '}
                  <span className="font-arabic text-slate-500 dark:text-slate-400" dir="rtl">
                    ({discourseState.lastFemale.arabic})
                  </span>
                </span>
              ) : (
                <span className="text-slate-400">—</span>
              )}
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 dark:border-slate-800 dark:bg-slate-950/60">
            <div className="text-[10px] font-semibold tracking-wider text-slate-500 uppercase dark:text-slate-400">
              Last Location
            </div>
            <div className="mt-0.5 truncate text-xs font-medium text-slate-900 dark:text-slate-100">
              {discourseState.lastLocation ? (
                <span>
                  {discourseState.lastLocation.english}{' '}
                  <span className="font-arabic text-slate-500 dark:text-slate-400" dir="rtl">
                    ({discourseState.lastLocation.arabic})
                  </span>
                </span>
              ) : (
                <span className="text-slate-400">—</span>
              )}
            </div>
          </div>

          <div className="col-span-2 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 sm:col-span-1 dark:border-slate-800 dark:bg-slate-950/60">
            <div className="text-[10px] font-semibold tracking-wider text-slate-500 uppercase dark:text-slate-400">
              Live Arabic KB
            </div>
            <div className="mt-0.5 font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
              {factCount} facts · {activeRuleCount} rules
            </div>
          </div>
        </div>
      </div>

      {/* Main Chat Container + Tool Sidebar */}
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12">
        <div className="flex flex-col rounded-xl border border-slate-200 bg-white shadow-xs lg:col-span-8 dark:border-slate-800 dark:bg-slate-900/70">
          {/* Starter Prompts Strip */}
          <div className="border-b border-slate-200 px-4 py-3 dark:border-slate-800">
            <div className="mb-2 text-[11px] font-semibold tracking-wider text-slate-500 uppercase dark:text-slate-400">
              Quick Dialogue &amp; Command Prompts
            </div>
            <div className="flex flex-wrap gap-1.5">
              {CHAT_STARTER_CHIPS.map((chip) => (
                <button
                  key={chip.id}
                  type="button"
                  disabled={busy}
                  onClick={() => void submitTurn(chip.prompt)}
                  dir={chip.category === 'arabic' ? 'rtl' : 'ltr'}
                  className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors disabled:opacity-50 ${
                    chip.category === 'tool' || chip.category === 'code'
                      ? 'border-blue-200 bg-blue-50/70 font-mono text-blue-700 hover:bg-blue-100 dark:border-blue-900/60 dark:bg-blue-950/50 dark:text-blue-300 dark:hover:bg-blue-900/60'
                      : chip.category === 'arabic'
                        ? 'border-slate-200 bg-slate-50 font-arabic text-sm text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 hover:text-slate-950 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 dark:hover:text-white'
                  }`}
                >
                  {chip.label}
                </button>
              ))}
            </div>
          </div>

          {/* Messages Feed */}
          <div
            ref={scrollRef}
            className="flex min-h-[340px] max-h-[520px] flex-1 flex-col gap-3.5 overflow-y-auto p-4"
          >
            {messages.length === 0 ? (
              <div className="my-auto flex flex-col items-center justify-center py-8 text-center">
                <MessageSquare
                  className="h-8 w-8 text-slate-300 dark:text-slate-700"
                  aria-hidden="true"
                />
                <p className="mt-3 text-sm font-medium text-slate-700 dark:text-slate-300">
                  Start a deterministic multi-turn conversation
                </p>
                <p className="mt-1 max-w-md text-xs text-slate-500 dark:text-slate-400">
                  Try clicking <span className="font-semibold text-slate-700 dark:text-slate-200">&ldquo;Musa is a student&rdquo;</span>, then <span className="font-semibold text-slate-700 dark:text-slate-200">&ldquo;Where is he?&rdquo;</span> to trigger the Proactive Clarification Loop, then answer <span className="font-semibold text-slate-700 dark:text-slate-200">&ldquo;In Muscat&rdquo;</span>.
                </p>
              </div>
            ) : (
              messages.map((msg) => {
                const openPanel = expandedPanels[msg.id] ?? null;

                if (msg.role === 'user') {
                  return (
                    <div key={msg.id} className="flex justify-end">
                      <div className="max-w-[85%] rounded-xl rounded-br-xs bg-blue-600 px-3.5 py-2.5 text-sm text-white shadow-xs dark:bg-blue-600">
                        <div
                          dir={/[\u0600-\u06FF]/.test(msg.text) ? 'rtl' : 'ltr'}
                          className={/[\u0600-\u06FF]/.test(msg.text) ? 'font-arabic text-base' : ''}
                        >
                          {msg.text}
                        </div>
                        <div className="mt-1 text-right font-mono text-[10px] text-blue-100/90">
                          {msg.speechAct}
                        </div>
                      </div>
                    </div>
                  );
                }

                return (
                  <div key={msg.id} className="flex justify-start">
                    <div
                      className={`min-w-0 w-full max-w-[92%] rounded-xl rounded-bl-xs border bg-slate-50/60 p-3.5 shadow-xs dark:bg-slate-950/60 ${statusBorder(
                        msg.status
                      )}`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                        <span className="font-mono uppercase tracking-wider">
                          Mīzān Core · {msg.status}
                        </span>
                        {msg.resolvedInput && (
                          <span className="font-mono text-[10px] text-blue-600 dark:text-blue-400">
                            Resolved: &ldquo;{msg.resolvedInput}&rdquo;
                          </span>
                        )}
                      </div>

                      <p className="mt-1.5 text-sm leading-relaxed text-slate-900 dark:text-slate-100">
                        {msg.text}
                      </p>

                      {msg.arabicText && (
                        <div
                          dir="rtl"
                          className="mt-2 rounded-lg border border-slate-200/80 bg-white px-3 py-1.5 font-arabic text-base text-slate-800 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100"
                        >
                          {msg.arabicText}
                        </div>
                      )}

                      {isSafeHttpsUrl(msg.sourceUrl) && (
                        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-blue-200/80 bg-blue-50/60 px-3 py-1.5 text-xs dark:border-blue-900/60 dark:bg-blue-950/30">
                          <a
                            href={msg.sourceUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex min-w-0 items-center gap-1.5 font-medium text-blue-700 hover:underline dark:text-blue-300"
                          >
                            <Globe className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span className="truncate">
                              Web SOT: {msg.sourceHost ?? msg.sourceUrl}
                            </span>
                            <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                          </a>
                          {msg.sourceSha256 && (
                            <span className="font-mono text-[10px] text-slate-600 dark:text-slate-400">
                              Snapshot: {msg.sourceSha256.slice(0, 12)}…
                            </span>
                          )}
                        </div>
                      )}

                      {msg.codePreview && (
                        <div className="mt-2.5 overflow-hidden rounded-lg border border-slate-200 bg-slate-950 text-slate-100 dark:border-slate-700">
                          <div className="flex items-center justify-between border-b border-slate-800 px-3 py-1.5 text-[11px]">
                            <span className="font-mono text-slate-300">
                              AST Output ({msg.codeTarget})
                            </span>
                            <button
                              type="button"
                              onClick={onOpenCodeStudio}
                              className="inline-flex items-center gap-1 font-medium text-blue-400 hover:text-blue-300"
                            >
                              Open Code Studio
                              <ArrowRight className="h-3 w-3" aria-hidden="true" />
                            </button>
                          </div>
                          <pre className="max-h-40 overflow-x-auto p-3 font-mono text-[11px] leading-relaxed text-slate-200">
                            {msg.codePreview}
                          </pre>
                        </div>
                      )}

                      {/* Compact Expandable Proof / IR / Tool Disclosure Row */}
                      <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-slate-200/80 pt-2.5 dark:border-slate-800">
                        {msg.arabicIR && (
                          <button
                            type="button"
                            onClick={() => togglePanel(msg.id, 'ir')}
                            className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-mono text-[11px] transition-colors ${
                              openPanel === 'ir'
                                ? 'border-blue-400 bg-blue-50 text-blue-700 dark:border-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                                : 'border-slate-200 bg-white text-slate-600 hover:text-slate-950 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:text-white'
                            }`}
                          >
                            {openPanel === 'ir' ? (
                              <ChevronDown className="h-3 w-3" />
                            ) : (
                              <ChevronRight className="h-3 w-3" />
                            )}
                            Arabic IR
                          </button>
                        )}

                        {msg.toolUsed && (
                          <button
                            type="button"
                            onClick={() => togglePanel(msg.id, 'tool')}
                            className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-mono text-[11px] transition-colors ${
                              openPanel === 'tool'
                                ? 'border-blue-400 bg-blue-50 text-blue-700 dark:border-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                                : 'border-slate-200 bg-white text-slate-600 hover:text-slate-950 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:text-white'
                            }`}
                          >
                            <Wrench className="h-3 w-3" aria-hidden="true" />
                            Tool: {msg.toolUsed}
                          </button>
                        )}

                        {msg.proofHash && (
                          <button
                            type="button"
                            onClick={() => togglePanel(msg.id, 'proof')}
                            className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-mono text-[11px] transition-colors ${
                              openPanel === 'proof'
                                ? 'border-emerald-400 bg-emerald-50 text-emerald-700 dark:border-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                                : 'border-slate-200 bg-white text-slate-600 hover:text-slate-950 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:text-white'
                            }`}
                          >
                            <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                            SHA-256: {msg.proofHash.slice(0, 10)}…
                          </button>
                        )}
                      </div>

                      {/* Expanded Disclosure Detail Box */}
                      {openPanel === 'ir' && msg.arabicIR && (
                        <div className="mt-2 rounded-lg border border-slate-200 bg-white p-2.5 text-xs dark:border-slate-800 dark:bg-slate-900">
                          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                            Compiled Classical Arabic IR
                          </div>
                          <div dir="rtl" className="mt-1 font-arabic text-base text-slate-900 dark:text-slate-100">
                            {msg.arabicIR}
                          </div>
                          {msg.details && msg.details.length > 0 && (
                            <ul className="mt-1.5 space-y-0.5 font-mono text-[11px] text-slate-600 dark:text-slate-400">
                              {msg.details.map((d, idx) => (
                                <li key={idx}>• {d}</li>
                              ))}
                            </ul>
                          )}
                        </div>
                      )}

                      {openPanel === 'tool' && msg.toolUsed && (
                        <div className="mt-2 rounded-lg border border-slate-200 bg-white p-2.5 text-xs dark:border-slate-800 dark:bg-slate-900">
                          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                            Deterministic Procedural Attachment: {msg.toolUsed}
                          </div>
                          {msg.details && msg.details.length > 0 ? (
                            <ul className="mt-1 space-y-0.5 font-mono text-[11px] text-slate-600 dark:text-slate-400">
                              {msg.details.map((d, idx) => (
                                <li key={idx}>• {d}</li>
                              ))}
                            </ul>
                          ) : (
                            <p className="mt-1 font-mono text-[11px] text-slate-600 dark:text-slate-400">
                              Executed 100% locally on client CPU with zero LLM involvement.
                            </p>
                          )}
                        </div>
                      )}

                      {openPanel === 'proof' && msg.proofHash && (
                        <div className="mt-2 rounded-lg border border-slate-200 bg-white p-2.5 text-xs dark:border-slate-800 dark:bg-slate-900">
                          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                            Cryptographic SHA-256 Turn Proof
                          </div>
                          <div className="mt-1 break-all font-mono text-[11px] text-emerald-700 dark:text-emerald-400">
                            {msg.proofHash}
                          </div>
                          {msg.parentFactHashes && msg.parentFactHashes.length > 0 && (
                            <div className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                              Parent Arabic KB Seals ({msg.parentFactHashes.length}):{' '}
                              <span className="font-mono">
                                {msg.parentFactHashes.slice(0, 3).map((h) => h.slice(0, 10)).join(', ')}
                                {msg.parentFactHashes.length > 3 ? '…' : ''}
                              </span>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Composer Input Bar */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submitTurn(input);
            }}
            className="border-t border-slate-200 p-3 dark:border-slate-800"
          >
            {discourseState.mode === 'AWAITING_FACT' && discourseState.pendingClarification && (
              <div className="mb-2 flex items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
                <span>
                  Awaiting clarification for{' '}
                  <strong>{discourseState.pendingClarification.targetEntityEn}</strong> — reply e.g.{' '}
                  <code className="font-mono font-semibold">In Muscat</code> or{' '}
                  <span className="font-arabic">فِي مَسْقَطَ</span>
                </span>
              </div>
            )}
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                aria-label="Dialogue or tool command input"
                placeholder={
                  discourseState.mode === 'AWAITING_FACT'
                    ? 'Answer clarification (e.g. "In Muscat" or "في مسقط")…'
                    : 'Type English, Arabic, or /web Muscat, /calc, /audit, /compile ts…'
                }
                className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500"
              />
              <button
                type="submit"
                disabled={busy || !input.trim()}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" aria-hidden="true" />
                Send
              </button>
            </div>
          </form>
        </div>

        {/* Right Column: Live Web SOT + Verified Tool Registry */}
        <aside className="space-y-4 lg:col-span-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900/70">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
              <Globe className="h-4 w-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
              Live Web Source of Truth
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Fetch live reference entries from trusted HTTPS sources, extract structured claims deterministically, and verify every clause in Classical Arabic.
            </p>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                const q = webQuery.trim();
                if (!q || busy) return;
                setWebQuery('');
                void submitTurn(`/web ${q}`);
              }}
              className="mt-3 flex items-center gap-1.5"
            >
              <input
                type="text"
                value={webQuery}
                onChange={(e) => setWebQuery(e.target.value)}
                aria-label="Web SOT topic or trusted HTTPS URL"
                placeholder="Topic (Cairo, Socrates) or https:// URL"
                className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500"
              />
              <button
                type="submit"
                disabled={busy || !webQuery.trim()}
                className="inline-flex shrink-0 items-center rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Fetch
              </button>
            </form>

            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {WEB_SOT_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  disabled={busy}
                  title={preset.hint}
                  dir={preset.lang === 'ar' ? 'rtl' : 'ltr'}
                  onClick={() => void submitTurn(`/web ${preset.topic}`)}
                  className={`rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-blue-700 dark:hover:bg-blue-950/60 dark:hover:text-blue-300 ${
                    preset.lang === 'ar' ? 'font-arabic text-sm' : ''
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>

            <div className="mt-2.5 border-t border-slate-100 pt-2 font-mono text-[10px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
              Trusted HTTPS: en.wikipedia.org · ar.wikipedia.org · wikidata.org · restcountries.com
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900/70">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
              <Terminal className="h-4 w-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
              Verified Tool Registry
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Procedural attachments invoked deterministically via slash commands. Every result is sealed with SHA-256.
            </p>

            <div className="mt-3 space-y-2.5">
              {TOOL_REGISTRY.map((t) => (
                <div
                  key={t.name}
                  className="rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-950/60"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-semibold text-blue-700 dark:text-blue-400">
                      {t.command}
                    </span>
                    <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                      {t.name}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
                    {t.description}
                  </p>
                </div>
              ))}

              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-950/60">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-semibold text-blue-700 dark:text-blue-400">
                    /compile &lt;ts|py|sql&gt;
                  </span>
                  <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                    code_synthesizer
                  </span>
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
                  Compiles the live Arabic Knowledge Base into an AST and emits strict TypeScript, Python, or SQL.
                </p>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900/70">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
              <Code2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
              Clarification Loop Walkthrough
            </div>
            <ol className="mt-2.5 space-y-2 text-xs text-slate-600 dark:text-slate-400">
              <li>
                <span className="font-semibold text-slate-900 dark:text-slate-100">1. Assert:</span>{' '}
                Send <code className="font-mono text-blue-600 dark:text-blue-400">Musa is a student</code> → binds{' '}
                <code className="font-mono">lastMale = Musa</code>.
              </li>
              <li>
                <span className="font-semibold text-slate-900 dark:text-slate-100">2. Pronoun Query:</span>{' '}
                Send <code className="font-mono text-blue-600 dark:text-blue-400">Where is he?</code> → resolves{' '}
                <code className="font-mono">he → Musa</code> and enters <code className="font-mono">AWAITING_FACT</code>.
              </li>
              <li>
                <span className="font-semibold text-slate-900 dark:text-slate-100">3. Clarify:</span>{' '}
                Reply <code className="font-mono text-blue-600 dark:text-blue-400">In Muscat</code> → commits{' '}
                <span className="font-arabic text-sm text-slate-800 dark:text-slate-200">مُوسَى فِي مَسْقَطَ</span> and auto-answers.
              </li>
            </ol>
          </div>
        </aside>
      </div>
    </section>
  );
}
