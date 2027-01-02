import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUp,
  Check,
  Copy,
  CornerDownRight,
  FolderGit2,
  Globe,
  Paperclip,
  Search,
} from 'lucide-react';
import { DialogueMessage, DiscourseState } from '../engine/dialogue';
import type { EmittedFile } from '../engine/systemCompiler';
import { shouldShowArabicSurfaceHeader } from '../engine/crossLingual';
import { CraftArtifactCard } from './CraftArtifactCard';
import { CraftPlanReportCard } from './CraftPlanReportCard';
import { JsonAgentCard } from './JsonAgentCard';
import { AlgebraicSynthesisCard } from './AlgebraicSynthesisCard';
import { UniversalTheoryCard } from './UniversalTheoryCard';
import { ArabicRulesCoverageCard } from './ArabicRulesCoverageCard';
import {
  AbductiveHypothesesCard,
  isolateLatinInRtl,
  isPrimarilyArabic,
  resolveTextDirection,
} from './AbductiveHypothesesCard';
import { UnmappedSpansDisclosure } from './UnmappedSpansDisclosure';
import { VerifierPacketCard } from './VerifierPacketCard';
import { SchemaAdapterPanel } from './SchemaAdapterPanel';
import {
  LivePendingTurnState,
  ProgressiveThinkingThrobber,
  TurnActionBriefPanel,
} from './ProgressiveThinkingThrobber';

interface MinimalChatViewProps {
  messages: DialogueMessage[];
  discourseState: DiscourseState;
  pendingTurn?: LivePendingTurnState | null;
  autoResearchEnabled?: boolean;
  onToggleAutoResearch?: () => void;
  onSendTurn: (text: string) => Promise<void>;
  onUploadSkillFiles: (files: FileList | null) => Promise<void>;
  onAdaptExistingRepo?: (
    existingFiles: EmittedFile[],
    rulesSpec: string,
    label: string
  ) => Promise<void>;
}

const INLINE_ARABIC_ROOT_RE =
  /(\(?[\u0600-\u06FF\u064B-\u0652]{1,4}(?:-[\u0600-\u06FF\u064B-\u0652]{1,4}){1,4}\)?)/g;

export function renderTextWithUnbrokenRoots(text: string, rtlContext: boolean) {
  const parts = text.split(INLINE_ARABIC_ROOT_RE);
  return parts.map((part, idx) => {
    if (part && /[\u0600-\u06FF]-[\u0600-\u06FF]/.test(part)) {
      return (
        <span
          key={`root-${idx}`}
          dir="rtl"
          lang="ar"
          className="inline-block whitespace-nowrap font-arabic"
        >
          {part}
        </span>
      );
    }
    return rtlContext ? (
      <span key={`seg-${idx}`}>{isolateLatinInRtl(part)}</span>
    ) : (
      <span key={`seg-${idx}`}>{part}</span>
    );
  });
}

interface EmptySuggestion {
  readonly id: string;
  readonly label: string;
  readonly prompt: string;
  readonly isArabic?: boolean;
}

// Drop 5: bilingual EN/AR solver/audit starters (exact catalog commands)
// plus two classics. Solver growth stays verified:false — Mohamed verifies.
const EMPTY_SUGGESTIONS: readonly EmptySuggestion[] = [
  {
    id: 'sug-solve-lp',
    label: 'Exact LP · بَرْمَجَةٌ خَطِّيَّةٌ دَقِيقَة',
    prompt: 'كل صندوق تمر يربح ١٠٠ ويحتاج ساعتين تغليف وساعة تخزين. كل علبة عسل تربح ٧٠ وتحتاج ساعة تغليف وساعتين تخزين. المتاح ١٢ ساعة تغليف و١٢ ساعة تخزين. عظم الربح.',
    isArabic: true,
  },
  {
    id: 'sug-solve-cpm',
    label: 'CPM Gantt · الْمَسَارُ الْحَرِج',
    prompt: 'Task A takes 3 days. Task B takes 2 days after A. Task C takes 4 days after A and B. The deadline is 8 days.',
  },
  {
    id: 'sug-solve-nest2d',
    label: 'Nest2D cut-plan · تَعْشِيشُ الْأَلْوَاح',
    prompt: 'لوح 2400×1200 مم وسمك المنشار 4 مم. نحتاج 4 أرفف بمقاس 1000×500 مم و2 أبواب بمقاس 800×400 مم.',
    isArabic: true,
  },
  {
    id: 'sug-tabayyun',
    label: 'Tabayyun audit · التَّبَيُّن وَالْفُرْقَان',
    prompt: 'Source A says the wall height is 4.2 m and slab area is 25 m^2. Source B says the wall height is 4200 mm and slab area is 20000000 mm^2. Are they consistent?',
  },
  {
    id: 'sug-root-seed',
    label: 'Compose fluent text from root ك-ت-ب',
    prompt: 'Compose fluent Arabic and English text from root ك-ت-ب',
  },
  {
    id: 'sug-why-soil',
    label: 'Why does ice float on water?',
    prompt: 'Why does ice float on water?',
  },
];

export function MinimalChatView({
  messages,
  discourseState,
  pendingTurn = null,
  autoResearchEnabled = true,
  onToggleAutoResearch,
  onSendTurn,
  onUploadSkillFiles,
  onAdaptExistingRepo,
}: MinimalChatViewProps) {
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [adaptOpen, setAdaptOpen] = useState(false);
  const feedEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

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

  const hasAskedKnowsLesson = useMemo(
    () =>
      messages.some(
        (m) =>
          m.role === 'user' &&
          m.text.trim().toLowerCase() === 'does the student know the lesson?'
      ),
    [messages]
  );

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

  const handleCopyText = (key: string, text: string) => {
    void navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1600);
  };

  const inputIsArabic = /[\u0600-\u06FF]/.test(input);
  const isEmpty = messages.length === 0 && !pendingTurn;

  const placeholderText =
    discourseState.mode === 'AWAITING_FACT' && discourseState.pendingClarification
      ? 'Reply to clarify…'
      : 'Message Mīzān…';

  // Drop 5: workspace memory strip — only when perceived atoms / artifacts
  // exist in the craft workspace; never shown on a fresh empty workspace.
  const craftWs = discourseState.craftWorkspace;
  const perceivedAtomCount = craftWs?.perceivedAtoms?.length ?? 0;
  const artifactCount = craftWs?.artifacts.length ?? 0;
  const workspaceStrip =
    perceivedAtomCount > 0 || artifactCount > 0 ? (
      <div
        data-testid="craft-workspace-strip"
        className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-2xl border border-slate-200/90 bg-slate-50/80 px-3.5 py-2 font-mono text-[11px] tabular-nums text-slate-600 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-300"
      >
        <span className="font-semibold text-slate-700 dark:text-slate-200">
          Workspace memory · ذَاكِرَةُ الْعَمَل
        </span>
        <span>{perceivedAtomCount} perceived atom(s)</span>
        <span>{artifactCount} artifact(s)</span>
        {craftWs?.lastAudit?.verdict && <span>last audit: {craftWs.lastAudit.verdict}</span>}
        <span className="text-slate-400 dark:text-slate-500">verified: false</span>
        <button
          type="button"
          disabled={sending}
          onClick={() => void submitPrompt('/craft audit.cross_modal')}
          className="ml-auto inline-flex shrink-0 items-center whitespace-nowrap rounded-full border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 transition-colors hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-emerald-700 dark:hover:bg-emerald-950/50 dark:hover:text-emerald-300"
        >
          Cross-Modal Audit · التَّبَيُّن
        </button>
      </div>
    ) : null;

  const composerElement = (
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
        dir={inputIsArabic ? 'rtl' : 'ltr'}
        placeholder={placeholderText}
        aria-label="Message Mīzān"
        className={`max-h-44 min-h-[2.5rem] w-full resize-none bg-transparent px-1.5 py-1.5 text-[15px] leading-relaxed text-slate-900 placeholder:text-slate-400 focus:outline-none dark:text-slate-100 dark:placeholder:text-slate-500 ${
          inputIsArabic ? 'font-arabic text-lg' : ''
        }`}
      />

      <div className="mt-1 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <label
            title="Attach file or skill"
            className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800 focus-within:ring-2 focus-within:ring-slate-400 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <Paperclip className="h-4 w-4" />
            <span className="sr-only">Attach file</span>
            <input
              type="file"
              multiple
              className="sr-only"
              onChange={(e) => {
                void onUploadSkillFiles(e.target.files);
                e.target.value = '';
              }}
            />
          </label>

          {onToggleAutoResearch && (
            <button
              type="button"
              aria-pressed={autoResearchEnabled}
              aria-label={
                autoResearchEnabled
                  ? 'Open web access on (all public sites). Click to disable'
                  : 'Open web access off (local only). Click to enable'
              }
              title={
                autoResearchEnabled
                  ? 'Open web access ON — search or paste any public URL'
                  : 'Open web access OFF (local only)'
              }
              onClick={onToggleAutoResearch}
              className={`inline-flex h-8 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 ${
                autoResearchEnabled
                  ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100/80 dark:bg-emerald-950/50 dark:text-emerald-300 dark:hover:bg-emerald-950/80'
                  : 'text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <Globe className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden sm:inline">Search</span>
            </button>
          )}

          {onAdaptExistingRepo && (
            <button
              type="button"
              onClick={() => setAdaptOpen(true)}
              aria-label="Adapt existing schema"
              title="Ingest Prisma, OpenAPI 3.1, or TypeScript schema and layer verified rules"
              className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100"
            >
              <FolderGit2 className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden sm:inline">Adapt schema</span>
            </button>
          )}
        </div>

        <button
          type="submit"
          disabled={!input.trim() || sending}
          aria-label="Send message"
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-900 text-white transition-colors hover:bg-slate-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400 dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-white dark:disabled:bg-slate-800 dark:disabled:text-slate-600"
        >
          <ArrowUp className="h-4 w-4" />
        </button>
      </div>
    </form>
  );

  if (isEmpty) {
    return (
      <div className="flex h-[calc(100dvh-3.5rem)] flex-col items-center justify-center px-4 pb-12 sm:px-6">
        <div className="w-full max-w-2xl">
          <div className="mb-7 text-center">
            <div
              dir="rtl"
              lang="ar"
              className="font-arabic text-2xl font-bold text-slate-400 dark:text-slate-500"
            >
              مِيزَان
            </div>
            <h1 className="mt-1.5 [text-wrap:balance] text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl dark:text-slate-100">
              How can I help?
            </h1>
          </div>

          {workspaceStrip}
          {composerElement}

          <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
            {EMPTY_SUGGESTIONS.map((item) => (
              <button
                key={item.id}
                type="button"
                disabled={sending}
                onClick={() => void submitPrompt(item.prompt)}
                dir={item.isArabic ? 'rtl' : 'ltr'}
                lang={item.isArabic ? 'ar' : undefined}
                className={`whitespace-nowrap rounded-full border border-slate-200/90 bg-white px-3.5 py-1.5 text-slate-600 transition-colors hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 disabled:opacity-50 dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-400 dark:hover:border-slate-700 dark:hover:bg-slate-900 dark:hover:text-slate-200 ${
                  item.isArabic ? 'font-arabic text-sm leading-tight' : 'text-xs'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
        {onAdaptExistingRepo && (
          <SchemaAdapterPanel
            open={adaptOpen}
            onClose={() => setAdaptOpen(false)}
            onSubmitAdapt={onAdaptExistingRepo}
          />
        )}
      </div>
    );
  }

  return (
    <div className="flex h-[calc(100dvh-3.5rem)] flex-col">
      {/* Scrollable Conversation Thread */}
      <div className="flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-3xl space-y-7 px-4 py-6 sm:px-6 sm:py-8">
          {messages.map((msg, msgIdx) => {
            if (msg.role === 'user') {
              const isAr = isPrimarilyArabic(msg.text);
              return (
                <div key={msg.id} className="flex justify-end">
                  <div
                    dir={resolveTextDirection(msg.text)}
                    lang={isAr ? 'ar' : undefined}
                    className={`max-w-[82%] break-words [overflow-wrap:anywhere] rounded-3xl bg-slate-100 px-4 py-2.5 text-slate-900 dark:bg-slate-800 dark:text-slate-100 ${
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

            const showFollowUpQuery =
              msg.status === 'VERIFIED' &&
              msg.arabicIR === 'كَتَبَ الطَّالِبُ الدَّرْسَ' &&
              !hasAskedKnowsLesson;

            const normalizeDedup = (s: string) =>
              s
                .replace(/كما\s+أنّ\s+/g, '')
                .replace(/\s+/g, ' ')
                .trim();
            const normalizedArabicHeader = msg.arabicText?.trim() ?? '';
            const normalizedBodyText = msg.text.trim();
            const isRedundantArabicHeader =
              Boolean(normalizedArabicHeader) &&
              (normalizedArabicHeader === normalizedBodyText ||
                normalizeDedup(normalizedArabicHeader) === normalizeDedup(normalizedBodyText) ||
                normalizedBodyText.includes(normalizedArabicHeader));
            const isParagraphBody = normalizedBodyText.startsWith('Paragraph Execution (');
            const bodyLines = normalizedBodyText.split('\n');

            const pendingHypHashes = new Set(
              (discourseState.pendingAbductiveHypotheses?.hypotheses ?? []).map(
                (h) => h.proposalHash
              )
            );
            const isPendingAbductionActive = Boolean(
              msg.abductiveHypotheses &&
                msg.abductiveHypotheses.length > 0 &&
                pendingHypHashes.size > 0 &&
                msg.abductiveHypotheses.every((h) => pendingHypHashes.has(h.proposalHash))
            );

            const showImmediateJsonCard = Boolean(msg.jsonAgentEnvelope && msg.showJsonOutput);
            const suppressFragmentArHeader =
              msg.structuredArtifact?.language === 'EN' &&
              msg.structuredArtifact.kind === 'KNOWLEDGE_GROWTH';
            const allowArabicSurfaceHeader = shouldShowArabicSurfaceHeader({
              userInput: prevUserText,
              traceLanguage: msg.thinkingTrace?.step1IngressIR.language,
              arabicText: msg.arabicText,
              bodyText: normalizedBodyText,
            });

            return (
              <div key={msg.id} className="group flex justify-start">
                <div className="w-full min-w-0">
                  <div className="min-w-0 space-y-2.5 text-[15px] leading-[1.65] text-slate-800 dark:text-slate-200">
                    {showImmediateJsonCard && msg.jsonAgentEnvelope && (
                      <JsonAgentCard envelope={msg.jsonAgentEnvelope} />
                    )}

                    {!msg.verifierPacket &&
                      !showImmediateJsonCard &&
                      !suppressFragmentArHeader &&
                      allowArabicSurfaceHeader &&
                      msg.arabicText &&
                      !isRedundantArabicHeader &&
                      !isParagraphBody &&
                      (() => {
                        const headerIsAr = isPrimarilyArabic(msg.arabicText);
                        return (
                          <div
                            dir={resolveTextDirection(msg.arabicText)}
                            lang={headerIsAr ? 'ar' : undefined}
                            className={
                              headerIsAr
                                ? 'font-arabic text-right text-2xl leading-relaxed text-slate-900 dark:text-slate-50'
                                : msg.status === 'HALTED'
                                  ? 'text-left font-mono text-sm leading-relaxed text-rose-700 dark:text-rose-400'
                                  : 'text-left text-base font-medium leading-relaxed text-slate-900 dark:text-slate-100'
                            }
                          >
                            {renderTextWithUnbrokenRoots(msg.arabicText, headerIsAr)}
                          </div>
                        );
                      })()}

                    {!showImmediateJsonCard && isParagraphBody && msg.pragmaticSummaryAr && (
                      <div
                        dir="rtl"
                        lang="ar"
                        className="rounded-xl border border-slate-200 bg-white px-4 py-3 font-arabic text-right text-xl leading-relaxed text-slate-900 dark:border-slate-800 dark:bg-slate-900/70 dark:text-slate-50"
                      >
                        {renderTextWithUnbrokenRoots(msg.pragmaticSummaryAr, true)}
                      </div>
                    )}

                    {!showImmediateJsonCard && !msg.verifierPacket?.algebraicText &&
                      (bodyLines.length > 1 ? (
                        <div className="space-y-1.5">
                          {bodyLines.map((line, lineIdx) => {
                            const clauseMatch = line.match(
                              /^(\d+\.\s*)\[(VERIFIED|HALTED|DEDUCED)\]\s*(.+)$/
                            );
                            if (clauseMatch) {
                              const [, idxPrefix, clauseStatus, clauseBody] = clauseMatch;
                              const clauseIsAr = isPrimarilyArabic(clauseBody);
                              const isClauseHalted = clauseStatus === 'HALTED';
                              return (
                                <div
                                  key={`${msg.id}-line-${lineIdx}`}
                                  className="flex flex-col gap-1 rounded-xl border border-slate-200/75 bg-slate-50/70 px-3.5 py-2.5 dark:border-slate-800/80 dark:bg-slate-900/45"
                                >
                                  <div className="flex items-center gap-2 font-mono text-[11px]">
                                    <span className="text-slate-400 dark:text-slate-500">
                                      {idxPrefix.trim()}
                                    </span>
                                    <span
                                      className={`font-semibold ${
                                        isClauseHalted
                                          ? 'text-rose-700 dark:text-rose-400'
                                          : 'text-emerald-700 dark:text-emerald-400'
                                      }`}
                                    >
                                      {clauseStatus}
                                    </span>
                                  </div>
                                  <div
                                    dir={resolveTextDirection(clauseBody)}
                                    lang={clauseIsAr ? 'ar' : undefined}
                                    className={`${
                                      clauseIsAr
                                        ? 'font-arabic text-right text-lg leading-relaxed'
                                        : 'text-left text-sm leading-relaxed'
                                    } ${
                                      isClauseHalted
                                        ? 'text-rose-700 dark:text-rose-400'
                                        : 'text-slate-800 dark:text-slate-200'
                                    }`}
                                  >
                                    {renderTextWithUnbrokenRoots(clauseBody, clauseIsAr)}
                                  </div>
                                </div>
                              );
                            }

                            const lineIsAr = isPrimarilyArabic(line);
                            return (
                              <p
                                key={`${msg.id}-line-${lineIdx}`}
                                dir={resolveTextDirection(line)}
                                lang={lineIsAr ? 'ar' : undefined}
                                className={`${
                                  lineIsAr
                                    ? 'font-arabic text-right text-lg leading-relaxed'
                                    : 'text-left text-[15px] leading-relaxed'
                                } ${
                                  msg.status === 'HALTED' && lineIdx === 0 && !isParagraphBody
                                    ? 'text-rose-700 dark:text-rose-400'
                                    : msg.status === 'HALTED' && !isParagraphBody
                                      ? 'text-rose-700/95 dark:text-rose-300'
                                      : 'text-slate-800 dark:text-slate-200'
                                }`}
                              >
                                {renderTextWithUnbrokenRoots(line, lineIsAr)}
                              </p>
                            );
                          })}
                        </div>
                      ) : (
                        (() => {
                          const singleIsAr = isPrimarilyArabic(msg.text);
                          return (
                            <p
                              dir={resolveTextDirection(msg.text)}
                              lang={singleIsAr ? 'ar' : undefined}
                              className={`whitespace-pre-line ${
                                singleIsAr
                                  ? 'font-arabic text-right text-xl leading-relaxed'
                                  : 'text-left'
                              } ${
                                msg.status === 'HALTED'
                                  ? 'text-rose-700 dark:text-rose-400'
                                  : 'text-slate-800 dark:text-slate-200'
                              }`}
                            >
                              {renderTextWithUnbrokenRoots(msg.text, singleIsAr)}
                            </p>
                          );
                        })()
                      ))}

                    {msg.verifierPacket && (
                      <VerifierPacketCard
                        packet={msg.verifierPacket}
                        disabled={sending}
                        onChoose={(nextSeed) => void submitPrompt(nextSeed)}
                      />
                    )}

                    {msg.abductiveHypotheses && msg.abductiveHypotheses.length > 0 && (
                      <AbductiveHypothesesCard
                        hypotheses={msg.abductiveHypotheses}
                        isActivePending={isPendingAbductionActive}
                        sending={sending}
                        onConfirmRank={(rank) => void submitPrompt(`تأكيد ${rank}`)}
                      />
                    )}

                    {msg.unmappedSpans && msg.unmappedSpans.length > 0 && (
                      <UnmappedSpansDisclosure
                        unmappedSpans={msg.unmappedSpans}
                        summary={msg.losslessSummary}
                        activeUnmappedSpans={discourseState.activeUnmappedSpans}
                        autoExpand={
                          Boolean(discourseState.pendingBlockedExecution) &&
                          msg.status === 'HALTED'
                        }
                        sending={sending}
                        onDismissSpan={(entry) =>
                          void submitPrompt(`/residue dismiss ${entry.id}`)
                        }
                        onPromoteSpan={(entry) =>
                          void submitPrompt(`/residue promote ${entry.id}`)
                        }
                      />
                    )}

                    {msg.correspondenceDraft && (
                      <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50/90 text-slate-900 dark:border-slate-800 dark:bg-slate-900/80 dark:text-slate-100">
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-3 py-2 font-mono text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
                          <span>
                            {msg.correspondenceDraft.tone} · {msg.correspondenceDraft.language} ·{' '}
                            {msg.correspondenceDraft.category.replace(/_/g, ' ')}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              handleCopyText(`draft-${msg.id}`, msg.correspondenceDraft!.fullText)
                            }
                            className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-2 py-0.5 text-slate-600 transition-colors hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                          >
                            {copiedKey === `draft-${msg.id}` ? (
                              <>
                                <Check className="h-3 w-3 text-emerald-500" />
                                Copied
                              </>
                            ) : (
                              <>
                                <Copy className="h-3 w-3" />
                                Copy
                              </>
                            )}
                          </button>
                        </div>
                        <div
                          dir={msg.correspondenceDraft.language === 'AR' ? 'rtl' : 'ltr'}
                          lang={msg.correspondenceDraft.language === 'AR' ? 'ar' : undefined}
                          className={`whitespace-pre-wrap p-3.5 leading-relaxed ${
                            msg.correspondenceDraft.language === 'AR'
                              ? 'font-arabic text-lg text-slate-900 dark:text-slate-50'
                              : 'text-sm text-slate-800 dark:text-slate-200'
                          }`}
                        >
                          {msg.correspondenceDraft.fullText}
                        </div>
                      </div>
                    )}

                    {msg.structuredArtifact &&
                      msg.structuredArtifact.kind !== 'KNOWLEDGE_GROWTH' && (
                        <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50/60 text-slate-900 dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-100">
                          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 font-mono text-[11px] text-slate-600 dark:text-slate-400">
                            <span className="flex flex-wrap items-center gap-1">
                              <span>{msg.structuredArtifact.kind.replace(/_/g, ' ')} ·</span>
                              {msg.structuredArtifact.activeRoots.slice(0, 4).map((r) => (
                                <span
                                  key={r}
                                  dir="rtl"
                                  lang="ar"
                                  className="inline-block whitespace-nowrap font-arabic"
                                >
                                  ({r})
                                </span>
                              ))}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                handleCopyText(
                                  `art-${msg.id}`,
                                  msg.structuredArtifact!.contentText
                                )
                              }
                              className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-2 py-0.5 text-slate-600 transition-colors hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                            >
                              {copiedKey === `art-${msg.id}` ? (
                                <>
                                  <Check className="h-3 w-3 text-emerald-500" />
                                  Copied
                                </>
                              ) : (
                                <>
                                  <Copy className="h-3 w-3" />
                                  Copy
                                </>
                              )}
                            </button>
                          </div>
                          <div
                            dir={msg.structuredArtifact.language === 'AR' ? 'rtl' : 'ltr'}
                            lang={msg.structuredArtifact.language === 'AR' ? 'ar' : undefined}
                            className={`whitespace-pre-wrap break-words border-t border-slate-200/80 p-3.5 leading-relaxed dark:border-slate-800 ${
                              msg.structuredArtifact.language === 'AR'
                                ? 'font-arabic text-lg text-slate-900 dark:text-slate-50'
                                : 'text-sm text-slate-800 dark:text-slate-200'
                            }`}
                          >
                            {msg.structuredArtifact.contentText}
                          </div>
                        </div>
                      )}

                    {msg.algebraicBlueprint && (
                      <AlgebraicSynthesisCard blueprint={msg.algebraicBlueprint} />
                    )}

                    {msg.universalTheoryCard && (
                      <UniversalTheoryCard
                        payload={msg.universalTheoryCard}
                        onRunPrompt={(cmd) => {
                          if (!sending) void submitPrompt(cmd);
                        }}
                      />
                    )}

                    {msg.arabicRulesCoverageCard && (
                      <ArabicRulesCoverageCard
                        payload={msg.arabicRulesCoverageCard}
                        onRunPrompt={(cmd) => {
                          if (!sending) void submitPrompt(cmd);
                        }}
                      />
                    )}

                    {msg.turnActionBrief && (
                      <TurnActionBriefPanel
                        brief={msg.turnActionBrief}
                        trace={msg.reasoningTrace}
                        isArabicContext={isPrimarilyArabic(msg.text)}
                        durationMs={msg.durationMs}
                        disabled={sending}
                        onRunPrompt={(cmd) => {
                          if (!sending) void submitPrompt(cmd);
                        }}
                      />
                    )}

                    {(msg.craftGoalSummary || msg.craftCrossVerification) && (
                      <CraftPlanReportCard
                        goalSummary={msg.craftGoalSummary}
                        crossVerification={msg.craftCrossVerification}
                        onRunCommand={(cmd) => {
                          if (!sending) void submitPrompt(cmd);
                        }}
                      />
                    )}

                    {msg.craftArtifact && (
                      <CraftArtifactCard
                        artifact={msg.craftArtifact}
                        onRunCommand={(cmd) => {
                          if (!sending) void submitPrompt(cmd);
                        }}
                      />
                    )}

                    {msg.codePreview && (
                      <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-950 text-slate-100 dark:border-slate-800">
                        <div className="flex items-center justify-between border-b border-slate-800 px-3 py-1.5 font-mono text-[11px] text-slate-400">
                          <span>
                            {msg.codePreview.trimStart().startsWith('<?xml') ||
                            msg.codePreview.trimStart().startsWith('<svg')
                              ? 'svg'
                              : msg.codePreview.trimStart().startsWith('{') ||
                                  msg.codePreview.trimStart().startsWith('[')
                                ? 'json'
                                : (msg.codeTarget ?? 'typescript')}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleCopyText(`code-${msg.id}`, msg.codePreview!)}
                            className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-slate-300 hover:text-white"
                          >
                            {copiedKey === `code-${msg.id}` ? (
                              <>
                                <Check className="h-3 w-3 text-emerald-400" />
                                Copied
                              </>
                            ) : (
                              <>
                                <Copy className="h-3 w-3" />
                                Copy
                              </>
                            )}
                          </button>
                        </div>
                        <pre className="overflow-x-auto p-3 font-mono text-xs leading-relaxed text-slate-200">
                          <code>{msg.codePreview}</code>
                        </pre>
                      </div>
                    )}


                    {msg.disambiguationOptions && msg.disambiguationOptions.length > 0 && (
                      <div
                        className="space-y-1.5 pt-1"
                        aria-label="Entity disambiguation choices"
                      >
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          {isPrimarilyArabic(msg.text)
                            ? 'اختر المقصود:'
                            : 'Select the intended entity:'}
                        </div>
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
                              <span>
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
                      <div className="pt-1">
                        <button
                          type="button"
                          disabled={sending}
                          onClick={() => void submitPrompt(msg.abductiveGapAction!.command)}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                        >
                          <Search className="h-3.5 w-3.5 shrink-0" />
                          <span>
                            {isPrimarilyArabic(msg.text)
                              ? msg.abductiveGapAction.labelAr
                              : msg.abductiveGapAction.labelEn}
                          </span>
                        </button>
                      </div>
                    )}

                    {showFollowUpQuery && (
                      <div className="pt-1">
                        <button
                          type="button"
                          onClick={() => void submitPrompt('Does the student know the lesson?')}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                        >
                          <CornerDownRight className="h-3.5 w-3.5" />
                          Does the student know the lesson?
                        </button>
                      </div>
                    )}

                    {msg.suggestedActions && msg.suggestedActions.length > 0 && (
                      <div
                        className="flex flex-wrap items-center gap-2 pt-1"
                        aria-label="Suggested follow-ups"
                      >
                        {msg.suggestedActions.map((act) => (
                          <button
                            key={`${msg.id}-${act.label}`}
                            type="button"
                            disabled={sending}
                            onClick={() => void submitPrompt(act.prompt)}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 disabled:opacity-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                          >
                            <CornerDownRight className="h-3 w-3 shrink-0" />
                            {act.label}
                          </button>
                        ))}
                      </div>
                    )}

                    {/* Subtle Standard Message Action Bar */}
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => handleCopyText(`msg-${msg.id}`, msg.text)}
                        aria-label="Copy response"
                        className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-xs text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 dark:text-slate-500 dark:hover:bg-slate-800 dark:hover:text-slate-300"
                      >
                        {copiedKey === `msg-${msg.id}` ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-emerald-500" />
                            <span>Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" />
                            <span>Copy</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
          {pendingTurn && (
            <div className="space-y-4">
              <div className="flex justify-end">
                <div
                  dir={resolveTextDirection(pendingTurn.prompt)}
                  lang={isPrimarilyArabic(pendingTurn.prompt) ? 'ar' : undefined}
                  className={`max-w-[82%] whitespace-pre-wrap break-words rounded-3xl bg-slate-100 px-4 py-2.5 text-slate-900 dark:bg-slate-800 dark:text-slate-50 ${
                    isPrimarilyArabic(pendingTurn.prompt)
                      ? 'font-arabic text-lg leading-relaxed'
                      : 'text-[15px] leading-relaxed'
                  }`}
                >
                  {pendingTurn.prompt}
                </div>
              </div>
              <div className="flex items-start gap-3">
                <div
                  aria-hidden="true"
                  className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-slate-200 bg-white font-arabic text-sm font-bold text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                >
                  م
                </div>
                <div className="min-w-0 flex-1">
                  <ProgressiveThinkingThrobber pending={pendingTurn} />
                </div>
              </div>
            </div>
          )}
          <div ref={feedEndRef} />
        </div>
      </div>

      {/* Minimal Bottom Composer Dock */}
      <div className="bg-gradient-to-t from-white via-white to-white/80 pb-4 pt-2 dark:from-[#0B1120] dark:via-[#0B1120] dark:to-[#0B1120]/80">
        <div className="mx-auto max-w-3xl px-4 sm:px-6">{workspaceStrip}{composerElement}</div>
      </div>

      {onAdaptExistingRepo && (
        <SchemaAdapterPanel
          open={adaptOpen}
          onClose={() => setAdaptOpen(false)}
          onSubmitAdapt={onAdaptExistingRepo}
        />
      )}
    </div>
  );
}
