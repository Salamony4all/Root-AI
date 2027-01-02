import { FormEvent, useEffect, useRef, useState } from 'react';
import { ArrowUp, Globe, Paperclip, Search } from 'lucide-react';
import type { DialogueMessage, DiscourseState } from '../engine/dialogue';
import {
  isolateLatinInRtl,
  isPrimarilyArabic,
  resolveTextDirection,
  shouldShowArabicSurfaceHeader,
} from '../engine/crossLingual';
import { ArtifactPreview } from './ArtifactPreview';
import { ThinkingThrobber, type LivePendingTurnState } from './ThinkingThrobber';

interface MinimalChatViewProps {
  messages: DialogueMessage[];
  discourseState: Pick<DiscourseState, 'mode' | 'pendingClarification'>;
  pendingTurn?: LivePendingTurnState | null;
  webSearchEnabled?: boolean;
  onToggleWebSearch?: () => void;
  onSendTurn: (text: string) => Promise<void>;
  onUploadFiles: (files: FileList | null) => Promise<void>;
}

function epistemicDot(msg: DialogueMessage): { color: string; label: string } {
  const meta = msg.craftArtifact?.inspection?.metadata as Record<string, unknown> | undefined;
  if (msg.status === 'VERIFIED' || msg.status === 'DEDUCED' || meta?.exactMathVerified === true) {
    return { color: '#059669', label: 'Proven / Exact math' };
  }
  if (msg.status === 'HALTED' || msg.status === 'AWAITING_FACT') {
    return { color: '#d97706', label: 'Abstained / Conflict' };
  }
  return { color: '#64748b', label: 'Perceived / Unverified' };
}

export function MinimalChatView({
  messages,
  discourseState,
  pendingTurn = null,
  webSearchEnabled = true,
  onToggleWebSearch,
  onSendTurn,
  onUploadFiles,
}: MinimalChatViewProps) {
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [dragging, setDragging] = useState(false);
  const feedEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const dragDepthRef = useRef(0);

  useEffect(() => {
    if (messages.length > 0 || pendingTurn) {
      feedEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [messages.length, pendingTurn]);

  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [input, messages.length]);

  useEffect(() => {
    const hasFiles = (e: DragEvent) =>
      Array.from(e.dataTransfer?.types ?? []).includes('Files');
    const onDragEnter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragDepthRef.current += 1;
      setDragging(true);
    };
    const onDragOver = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    };
    const onDragLeave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
      if (dragDepthRef.current === 0) setDragging(false);
    };
    const onDrop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragDepthRef.current = 0;
      setDragging(false);
      void onUploadFiles(e.dataTransfer?.files ?? null);
    };
    window.addEventListener('dragenter', onDragEnter);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragenter', onDragEnter);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
    };
  }, [onUploadFiles]);

  const submitPrompt = async (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed || sending) return;
    setSending(true);
    try {
      await onSendTurn(trimmed);
      setInput('');
    } finally {
      setSending(false);
      inputRef.current?.focus();
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void submitPrompt(input);
  };

  const isEmpty = messages.length === 0 && !pendingTurn;
  const placeholderText =
    discourseState.mode === 'AWAITING_FACT' && discourseState.pendingClarification
      ? 'Reply to clarify…'
      : 'Message Mizan…';

  const composer = (
    <form
      onSubmit={handleSubmit}
      className="w-full rounded-3xl border border-slate-200/90 bg-white px-3.5 py-2.5 shadow-[0_2px_12px_rgba(15,23,42,0.04)] transition-colors focus-within:border-slate-300 dark:border-slate-800 dark:bg-slate-900/90 dark:shadow-none dark:focus-within:border-slate-700"
    >
      <textarea
        ref={inputRef}
        rows={1}
        value={input}
        onChange={(e) => setInput(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            void submitPrompt(input);
          }
        }}
        dir="auto"
        placeholder={placeholderText}
        aria-label="Message Mizan"
        className="max-h-44 min-h-[2.5rem] w-full resize-none bg-transparent px-1.5 py-1.5 text-[15px] leading-relaxed text-slate-900 placeholder:text-slate-400 focus:outline-none dark:text-slate-100 dark:placeholder:text-slate-500"
      />
      <div className="mt-1 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <label
            title="Attach files"
            className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800 focus-within:ring-2 focus-within:ring-slate-400 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <Paperclip className="h-4 w-4" aria-hidden="true" />
            <span className="sr-only">Attach files</span>
            <input
              type="file"
              multiple
              className="sr-only"
              onChange={(e) => {
                void onUploadFiles(e.target.files);
                e.target.value = '';
              }}
            />
          </label>
          {onToggleWebSearch && (
            <button
              type="button"
              onClick={onToggleWebSearch}
              aria-pressed={webSearchEnabled}
              aria-label={webSearchEnabled ? 'Web search on' : 'Web search off'}
              title={webSearchEnabled ? 'Web search: On (click to turn off)' : 'Web search: Off (click to turn on)'}
              className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-2 text-xs font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 ${
                webSearchEnabled
                  ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-950/50 dark:text-emerald-300 dark:hover:bg-emerald-950/80'
                  : 'text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <Globe className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Web</span>
            </button>
          )}
        </div>
        <button
          type="submit"
          disabled={!input.trim() || sending}
          aria-label="Send message"
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-900 text-white transition-colors hover:bg-slate-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400 dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-white dark:disabled:bg-slate-800 dark:disabled:text-slate-600"
        >
          <ArrowUp className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    </form>
  );

  const dropOverlay = dragging ? (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-40 flex items-center justify-center bg-slate-950/45 p-6 backdrop-blur-[2px]"
    >
      <div className="rounded-3xl border-2 border-dashed border-white/80 px-8 py-10 text-center text-base font-medium text-white">
        Drop files to attach to session
      </div>
    </div>
  ) : null;

  if (isEmpty) {
    return (
      <div className="flex h-[calc(100dvh-3.5rem)] flex-col items-center justify-center px-4 pb-12 sm:px-6">
        {dropOverlay}
        <div className="w-full max-w-2xl">
          <h1 className="mb-7 text-center text-2xl font-semibold tracking-tight text-slate-900 [text-wrap:balance] sm:text-3xl dark:text-slate-100">
            How can I help?
          </h1>
          {composer}
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-[calc(100dvh-3.5rem)] flex-col">
      {dropOverlay}
      <div className="flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-3xl space-y-7 px-4 py-6 sm:px-6 sm:py-8">
          {messages.map((msg, msgIdx) => {
            if (msg.role === 'user') {
              const isAr = isPrimarilyArabic(msg.text);
              return (
                <div key={msg.id} className="flex justify-end">
                  <div
                    dir="auto"
                    lang={isAr ? 'ar' : undefined}
                    className={`max-w-[82%] break-words rounded-3xl bg-slate-100 px-4 py-2.5 text-slate-900 [overflow-wrap:anywhere] dark:bg-slate-800 dark:text-slate-100 ${
                      isAr ? 'font-arabic text-xl leading-relaxed' : 'text-[15px] leading-relaxed'
                    }`}
                  >
                    {isAr ? isolateLatinInRtl(msg.text) : msg.text}
                  </div>
                </div>
              );
            }

            const prevUserText =
              msgIdx > 0 && messages[msgIdx - 1]?.role === 'user'
                ? messages[msgIdx - 1].text
                : msg.thinkingTrace?.step1IngressIR.rawInput;
            const bodyText = msg.text.trim() || msg.verifierPacket?.prose?.trim() || '';
            const bodyIsAr = isPrimarilyArabic(bodyText);
            const showArabicHeader =
              Boolean(msg.arabicText?.trim()) &&
              msg.arabicText!.trim() !== bodyText &&
              !bodyText.includes(msg.arabicText!.trim()) &&
              shouldShowArabicSurfaceHeader({
                userInput: prevUserText,
                traceLanguage: msg.thinkingTrace?.step1IngressIR.language,
                arabicText: msg.arabicText,
                bodyText,
              });
            const dot = epistemicDot(msg);
            const digest = msg.proofHash
              ? `proof ${msg.proofHash}`
              : msg.turnActionBrief
                ? `${msg.turnActionBrief.domainEn} · ${msg.turnActionBrief.equationStatus}`
                : undefined;

            return (
              <article key={msg.id} className="min-w-0">
                <div className="flex items-start gap-2.5">
                  <span
                    role="img"
                    aria-label={dot.label}
                    title={dot.label}
                    className="mt-2 h-2 w-2 shrink-0"
                    style={{ backgroundColor: dot.color, borderRadius: '50%' }}
                  />
                  <div className="min-w-0 flex-1 space-y-3">
                    {showArabicHeader && msg.arabicText && (
                      <p
                        dir={resolveTextDirection(msg.arabicText)}
                        lang={isPrimarilyArabic(msg.arabicText) ? 'ar' : undefined}
                        className={
                          isPrimarilyArabic(msg.arabicText)
                            ? 'font-arabic text-right text-2xl leading-relaxed text-slate-900 dark:text-slate-50'
                            : 'text-base font-medium leading-relaxed text-slate-900 dark:text-slate-100'
                        }
                      >
                        {isPrimarilyArabic(msg.arabicText)
                          ? isolateLatinInRtl(msg.arabicText)
                          : msg.arabicText}
                      </p>
                    )}

                    {bodyText && (
                      <p
                        dir={resolveTextDirection(bodyText)}
                        lang={bodyIsAr ? 'ar' : undefined}
                        className={`whitespace-pre-wrap break-words [overflow-wrap:anywhere] ${
                          bodyIsAr
                            ? 'font-arabic text-right text-xl leading-relaxed'
                            : 'text-[15px] leading-[1.65]'
                        } ${
                          msg.status === 'HALTED'
                            ? 'text-rose-700 dark:text-rose-400'
                            : 'text-slate-800 dark:text-slate-200'
                        }`}
                      >
                        {bodyIsAr ? isolateLatinInRtl(bodyText) : bodyText}
                      </p>
                    )}

                    {(msg.craftArtifact || msg.codePreview || msg.craftCrossVerification) && (
                      <ArtifactPreview
                        craftArtifact={msg.craftArtifact}
                        codePreview={msg.codePreview}
                        codeTarget={msg.codeTarget}
                        craftCrossVerification={msg.craftCrossVerification}
                        proofHash={msg.proofHash}
                      />
                    )}

                    {msg.disambiguationOptions && msg.disambiguationOptions.length > 0 && (
                      <div className="space-y-1.5" aria-label="Entity disambiguation choices">
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          Select the intended entity:
                        </p>
                        <div className="flex flex-wrap items-center gap-2">
                          {msg.disambiguationOptions.map((opt) => (
                            <button
                              key={`${msg.id}-${opt.qid}`}
                              type="button"
                              disabled={sending}
                              aria-label={`Choose ${opt.label}${opt.description ? ` (${opt.description})` : ''} [${opt.qid}]`}
                              onClick={() => void submitPrompt(opt.command)}
                              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-left text-xs font-medium text-slate-800 transition-colors hover:border-slate-300 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                            >
                              <span dir="auto">
                                {opt.label}
                                {opt.description ? ` — ${opt.description}` : ''}
                                {opt.value !== undefined
                                  ? ` (${opt.value}${opt.unit ? ` ${opt.unit}` : ''})`
                                  : ''}
                              </span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {msg.abductiveGapAction && (
                      <div>
                        <button
                          type="button"
                          disabled={sending}
                          onClick={() => void submitPrompt(msg.abductiveGapAction!.command)}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                        >
                          <Search className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span>Research &amp; verify</span>
                        </button>
                      </div>
                    )}

                    <ThinkingThrobber
                      steps={msg.reasoningTrace}
                      durationMs={msg.durationMs}
                      digest={digest}
                    />
                  </div>
                </div>
              </article>
            );
          })}

          {pendingTurn && (
            <div className="space-y-4">
              <div className="flex justify-end">
                <div
                  dir="auto"
                  lang={isPrimarilyArabic(pendingTurn.prompt) ? 'ar' : undefined}
                  className={`max-w-[82%] whitespace-pre-wrap break-words rounded-3xl bg-slate-100 px-4 py-2.5 text-slate-900 [overflow-wrap:anywhere] dark:bg-slate-800 dark:text-slate-50 ${
                    isPrimarilyArabic(pendingTurn.prompt)
                      ? 'font-arabic text-lg leading-relaxed'
                      : 'text-[15px] leading-relaxed'
                  }`}
                >
                  {pendingTurn.prompt}
                </div>
              </div>
              <ThinkingThrobber pending={pendingTurn} />
            </div>
          )}
          <div ref={feedEndRef} />
        </div>
      </div>

      <div className="bg-gradient-to-t from-white via-white to-white/80 pb-4 pt-2 dark:from-[#0B1120] dark:via-[#0B1120] dark:to-[#0B1120]/80">
        <div className="mx-auto max-w-3xl px-4 sm:px-6">{composer}</div>
      </div>
    </div>
  );
}
