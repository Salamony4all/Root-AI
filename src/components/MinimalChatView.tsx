import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUp, Braces, Check, ChevronRight, Copy, CornerDownRight, FileUp, Globe, Search } from 'lucide-react';
import { DialogueMessage, DiscourseState } from '../engine/dialogue';
import { shouldShowArabicSurfaceHeader } from '../engine/crossLingual';
import type { DrawerSection } from './MinimalHeader';
import { ThinkingTraceDisclosure } from './ThinkingTraceDisclosure';
import { CraftArtifactCard } from './CraftArtifactCard';
import { CraftPlanReportCard } from './CraftPlanReportCard';
import { JsonAgentCard } from './JsonAgentCard';
import {
  AbductiveHypothesesCard,
  isolateLatinInRtl,
  isPrimarilyArabic,
  resolveTextDirection,
} from './AbductiveHypothesesCard';
import { UnmappedSpansDisclosure } from './UnmappedSpansDisclosure';

interface MinimalChatViewProps {
  messages: DialogueMessage[];
  discourseState: DiscourseState;
  factCount: number;
  jsonOutputMode?: boolean;
  onToggleJsonOutputMode?: () => void;
  onSendTurn: (text: string) => Promise<void>;
  onUploadSkillFiles: (files: FileList | null) => Promise<void>;
  onOpenDrawer: (section?: DrawerSection) => void;
}

const INLINE_ARABIC_ROOT_RE = /(\(?[\u0600-\u06FF\u064B-\u0652]{1,4}(?:-[\u0600-\u06FF\u064B-\u0652]{1,4}){1,4}\)?)/g;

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

interface CapabilityCardItem {
  id: string;
  domain: string;
  title: string;
  description: string;
  prompt: string;
  previewLabel: string;
  isArabic?: boolean;
}

interface StarterChipItem {
  id: string;
  label: string;
  prompt: string;
  isArabic?: boolean;
}

const CAPABILITY_CARDS: ReadonlyArray<CapabilityCardItem> = [
  {
    id: 'cap-syntax',
    domain: 'Cross-Lingual Spec Core',
    title: 'Deductive Verification & Inference',
    description: 'Compile English or Arabic claims into root-pattern mathematical specs, enforce agreement, and deduce entailed facts.',
    prompt: 'The student wrote the lesson',
    previewLabel: 'The student wrote the lesson',
  },
  {
    id: 'cap-code',
    domain: 'Code & Audit',
    title: 'Skill-Grounded Code Synthesis',
    description: 'Generate strict TypeScript, React, Python, or SQL guarded by installed .md skills.',
    prompt: '/compile ts rest api for contract payments',
    previewLabel: '/compile ts rest api for contract payments',
  },
  {
    id: 'cap-neural',
    domain: 'Neural Engine',
    title: 'Root-Graph Self-Development',
    description: 'Train CPU Float32 root-graph self-attention with symbolic gatekeeper feedback.',
    prompt: '/loop develop',
    previewLabel: '/loop develop',
  },
  {
    id: 'cap-craft',
    domain: 'Craft Eyes · Hands · Legs',
    title: 'Media, PDF, Audio & JS Sandbox',
    description: 'Inspect PNG/PDF/ZIP/CSV/WASM, author binaries & run isolated JS pipelines.',
    prompt: '/craft tools',
    previewLabel: '/craft tools',
  },
];

export function MinimalChatView({
  messages,
  discourseState,
  factCount,
  jsonOutputMode = false,
  onToggleJsonOutputMode,
  onSendTurn,
  onUploadSkillFiles,
  onOpenDrawer,
}: MinimalChatViewProps) {
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [expandedArtifacts, setExpandedArtifacts] = useState<Record<string, boolean>>({});
  const [expandedJsonMsgs, setExpandedJsonMsgs] = useState<Record<string, boolean>>({});
  const feedEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    feedEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length]);

  const hasSentWroteLesson = useMemo(
    () =>
      messages.some(
        (m) => m.role === 'user' && m.text.trim().toLowerCase() === 'the student wrote the lesson'
      ),
    [messages]
  );

  const hasAskedKnowsLesson = useMemo(
    () =>
      messages.some(
        (m) =>
          m.role === 'user' &&
          m.text.trim().toLowerCase() === 'does the student know the lesson?'
      ),
    [messages]
  );

  const quickChips: StarterChipItem[] = useMemo(
    () => [
      {
        id: 'starter-json-calc-morph',
        label: '/json 18 * 24 + ك-ت-ب',
        prompt: '/json Calculate 18 * 24 and conjugate root ك-ت-ب',
      },
      {
        id: 'starter-json-clause',
        label: '/json clause ع-ل-م',
        prompt: '/json Generate Arabic clause with root ع-ل-م in past for خَالِد about دَرْس in مَسْقَط',
      },
      {
        id: 'starter-arabic-kana',
        label: 'كَانَ الطَّالِبُ مُجْتَهِدًا',
        prompt: 'كَانَ الطَّالِبُ مُجْتَهِدًا',
        isArabic: true,
      },
      hasSentWroteLesson && !hasAskedKnowsLesson
        ? {
            id: 'starter-en-query',
            label: 'Does the student know the lesson?',
            prompt: 'Does the student know the lesson?',
          }
        : {
            id: 'starter-en-assert',
            label: 'The student wrote the lesson',
            prompt: 'The student wrote the lesson',
          },
      {
        id: 'starter-compile-api',
        label: '/compile ts rest api',
        prompt: '/compile ts rest api for contract payments',
      },
      {
        id: 'starter-audit-code',
        label: '/audit-code',
        prompt: '/audit-code const rows: any = db.query("SELECT * FROM contracts WHERE id = " + reqId);',
      },
      {
        id: 'starter-loop-develop',
        label: '/loop develop',
        prompt: '/loop develop',
      },
      {
        id: 'starter-craft-tools',
        label: '/craft tools',
        prompt: '/craft tools',
      },
    ],
    [hasAskedKnowsLesson, hasSentWroteLesson]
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

  const handleCopyCode = (msgId: string, code: string) => {
    void navigator.clipboard?.writeText(code).catch(() => {});
    setCopiedMsgId(msgId);
    window.setTimeout(() => setCopiedMsgId(null), 1600);
  };

  const activeSkillCount =
    (discourseState.installedSkills ?? []).filter((s) => s.enabled).length +
    (discourseState.situationState?.learnedSkills?.length ?? 0) +
    (discourseState.situationState?.irRules ?? []).filter((r) => (r.id ?? '').startsWith('IRR-IND-')).length +
    (discourseState.situationState?.irFormulaLaws?.length ?? 0);
  const inputIsArabic = /[\u0600-\u06FF]/.test(input);

  return (
    <div className="flex h-[calc(100dvh-3.5rem)] flex-col">
      {/* Scrollable Chat Feed / Empty Workspace */}
      <div className="flex-1 overflow-y-auto">
        <div className="mx-auto flex min-h-full max-w-4xl flex-col px-4 py-6 sm:px-6 sm:py-8">
          {messages.length === 0 ? (
            <div className="flex flex-1 flex-col">
              <div className="min-h-2 flex-1" aria-hidden="true" />
              <div className="py-2 sm:py-4">
                <div className="mx-auto max-w-2xl text-center">
                  <div
                    dir="rtl"
                    lang="ar"
                    className="font-arabic text-3xl font-bold text-slate-900 sm:text-4xl dark:text-slate-50"
                  >
                    مِيزَان
                  </div>
                  <h1 className="mt-2 [text-wrap:balance] text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl dark:text-slate-100">
                    Cross-Lingual Mathematical Spec Engine
                  </h1>
                  <p className="mx-auto mt-2 max-w-xl text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                    Uses Arabic root-pattern algebra as an internal mathematical specification
                    processor—reason across languages with tropical-semiring verification,
                    Horn-clause Datalog, and SHA-256 proofs.
                  </p>
                </div>

                {/* E2E Zero-LLM JSON Tool Calling Spotlight */}
                <div className="mx-auto mt-4 max-w-3xl rounded-xl border border-emerald-200/80 bg-emerald-50/45 p-3.5 dark:border-emerald-900/60 dark:bg-emerald-950/20">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-1.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                        <Braces className="h-3.5 w-3.5 shrink-0" />
                        <span>Arabic Spec Algebra · Cross-Lingual JSON Output &amp; Tool Calling</span>
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                        One mathematical IR — project any English or Arabic prompt or custom{' '}
                        <code className="font-mono text-[11px]">schema &#123;...&#125;</code> into{' '}
                        <code className="font-mono text-[11px]">tool_calls</code>,{' '}
                        <code className="font-mono text-[11px]">structured_output</code>, and sealed proofs.
                      </p>
                    </div>
                  </div>
                  <div className="mt-2.5 flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={sending}
                      onClick={() =>
                        void submitPrompt('/json Calculate 18 * 24 and conjugate root ك-ت-ب')
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300/80 bg-white px-3 py-1.5 font-mono text-[11px] font-medium text-emerald-900 transition-colors hover:bg-emerald-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 disabled:opacity-50 dark:border-emerald-800 dark:bg-slate-900 dark:text-emerald-200 dark:hover:bg-slate-800"
                    >
                      <CornerDownRight className="h-3 w-3 shrink-0 text-emerald-600 dark:text-emerald-400" />
                      <span>Multi-tool: 18 * 24 + ك-ت-ب</span>
                    </button>
                    <button
                      type="button"
                      disabled={sending}
                      onClick={() =>
                        void submitPrompt(
                          '/json Generate Arabic clause with root ع-ل-م in past for خَالِد about دَرْس in مَسْقَط'
                        )
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-mono text-[11px] font-medium text-slate-800 transition-colors hover:border-emerald-300 hover:bg-emerald-50/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-emerald-700 dark:hover:bg-slate-800"
                    >
                      <CornerDownRight className="h-3 w-3 shrink-0 text-emerald-600 dark:text-emerald-400" />
                      <span>Clause algebra: ع-ل-م + خَالِد + مَسْقَط</span>
                    </button>
                  </div>
                </div>

                {/* Architectural 4-Pillar Capability Matrix */}
                <div className="mx-auto mt-3.5 grid max-w-3xl grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {CAPABILITY_CARDS.map((card) => (
                    <button
                      key={card.id}
                      type="button"
                      disabled={sending}
                      onClick={() => void submitPrompt(card.prompt)}
                      className="group flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-3.5 text-left transition-colors hover:border-slate-300 hover:bg-slate-50/70 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 disabled:opacity-50 dark:border-slate-800 dark:bg-slate-900/60 dark:hover:border-slate-700 dark:hover:bg-slate-900"
                    >
                      <div>
                        <div className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                          {card.domain}
                        </div>
                        <div className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {card.title}
                        </div>
                        <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                          {card.description}
                        </p>
                      </div>
                      <div
                        dir={card.isArabic ? 'rtl' : 'ltr'}
                        lang={card.isArabic ? 'ar' : undefined}
                        className={`mt-2.5 truncate border-t border-slate-100 pt-2 text-slate-700 transition-colors group-hover:text-slate-950 dark:border-slate-800/80 dark:text-slate-300 dark:group-hover:text-white ${
                          card.isArabic ? 'font-arabic text-base' : 'font-mono text-[11px]'
                        }`}
                      >
                        {card.previewLabel}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
              <div className="min-h-2 flex-1" aria-hidden="true" />
            </div>
          ) : (
            <div className="mx-auto w-full max-w-3xl space-y-6 pb-4">
              {messages.map((msg, msgIdx) => {
                if (msg.role === 'user') {
                  const isAr = isPrimarilyArabic(msg.text);
                  return (
                    <div key={msg.id} className="flex justify-end">
                      <div
                        dir={resolveTextDirection(msg.text)}
                        lang={isAr ? 'ar' : undefined}
                        className={`max-w-[85%] break-words [overflow-wrap:anywhere] rounded-2xl bg-slate-900 px-4 py-2.5 text-white dark:bg-slate-100 dark:text-slate-950 ${
                          isAr
                            ? 'font-arabic text-xl leading-relaxed'
                            : 'text-[15px] leading-relaxed'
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
                const showExpandedJsonCard = Boolean(
                  msg.jsonAgentEnvelope && !msg.showJsonOutput && expandedJsonMsgs[msg.id]
                );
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
                  <div key={msg.id} className="flex justify-start">
                    <div className="w-full min-w-0">
                      {msg.thinkingTrace && <ThinkingTraceDisclosure trace={msg.thinkingTrace} />}

                      <div className="min-w-0 space-y-2.5 text-[15px] leading-relaxed text-slate-800 dark:text-slate-200">
                        {showImmediateJsonCard && msg.jsonAgentEnvelope && (
                          <JsonAgentCard envelope={msg.jsonAgentEnvelope} />
                        )}

                        {!showImmediateJsonCard &&
                          !suppressFragmentArHeader &&
                          allowArabicSurfaceHeader &&
                          msg.arabicText &&
                          !isRedundantArabicHeader &&
                          !isParagraphBody && (() => {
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
                            className="rounded-xl border border-slate-200 bg-white px-4 py-3 font-arabic text-right text-xl leading-relaxed text-slate-900 shadow-xs dark:border-slate-800 dark:bg-slate-900/70 dark:text-slate-50"
                          >
                            {renderTextWithUnbrokenRoots(msg.pragmaticSummaryAr, true)}
                          </div>
                        )}

                        {!showImmediateJsonCard &&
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
                                      className="flex flex-col gap-1 rounded-lg border border-slate-200/75 bg-slate-50/70 px-3 py-2 dark:border-slate-800/80 dark:bg-slate-900/45"
                                    >
                                      <div className="flex items-center gap-2 font-mono text-[11px]">
                                        <span className="text-slate-400 dark:text-slate-500">
                                          {idxPrefix.trim()}
                                        </span>
                                        <span
                                          className={`rounded px-1.5 py-0.5 font-semibold ${
                                            isClauseHalted
                                              ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                                              : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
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
                                        : 'text-left text-sm leading-relaxed'
                                    } ${
                                      msg.status === 'HALTED' && lineIdx === 0 && !isParagraphBody
                                        ? 'text-rose-700 dark:text-rose-400'
                                        : msg.status === 'HALTED' && !isParagraphBody
                                          ? 'text-rose-700/95 dark:text-rose-300'
                                          : 'text-slate-700 dark:text-slate-300'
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
                                  handleCopyCode(msg.id, msg.correspondenceDraft!.fullText)
                                }
                                className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-slate-200 bg-white px-2 py-0.5 text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                              >
                                {copiedMsgId === msg.id ? (
                                  <>
                                    <Check className="h-3 w-3 text-emerald-500" />
                                    Copied
                                  </>
                                ) : (
                                  <>
                                    <Copy className="h-3 w-3" />
                                    Copy Draft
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

                        {msg.structuredArtifact && (() => {
                          const isGrowthCard = msg.structuredArtifact.kind === 'KNOWLEDGE_GROWTH';
                          const isOpen = isGrowthCard ? Boolean(expandedArtifacts[msg.id]) : true;
                          return (
                            <div className="overflow-hidden rounded-xl border border-emerald-200/80 bg-emerald-50/40 text-slate-900 dark:border-emerald-900/60 dark:bg-emerald-950/20 dark:text-slate-100">
                              <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 font-mono text-[11px] text-emerald-800 dark:text-emerald-300">
                                {isGrowthCard ? (
                                  <button
                                    type="button"
                                    aria-expanded={isOpen}
                                    onClick={() =>
                                      setExpandedArtifacts((prev) => ({
                                        ...prev,
                                        [msg.id]: !prev[msg.id],
                                      }))
                                    }
                                    className="inline-flex items-center gap-1.5 text-left hover:text-emerald-950 dark:hover:text-emerald-100"
                                  >
                                    <ChevronRight
                                      className={`h-3.5 w-3.5 shrink-0 transition-transform duration-150 ${
                                        isOpen ? 'rotate-90' : ''
                                      }`}
                                    />
                                      <span className="flex flex-wrap items-center gap-1">
                                        <span>Grounded Root Map ·</span>
                                        {msg.structuredArtifact.activeRoots
                                          .slice(0, 4)
                                          .map((r) => (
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
                                    </button>
                                  ) : (
                                    <span className="flex flex-wrap items-center gap-1">
                                      <span>{msg.structuredArtifact.kind.replace(/_/g, ' ')} ·</span>
                                      {msg.structuredArtifact.activeRoots
                                        .slice(0, 4)
                                        .map((r) => (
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
                                  )}
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleCopyCode(msg.id, msg.structuredArtifact!.contentText)
                                  }
                                  className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-emerald-200 bg-white px-2 py-0.5 text-emerald-800 transition-colors hover:bg-emerald-50 dark:border-emerald-800 dark:bg-slate-900 dark:text-emerald-200 dark:hover:bg-slate-800"
                                >
                                  {copiedMsgId === msg.id ? (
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
                              {isOpen && (
                                <div
                                  dir={msg.structuredArtifact.language === 'AR' ? 'rtl' : 'ltr'}
                                  lang={msg.structuredArtifact.language === 'AR' ? 'ar' : undefined}
                                  className={`whitespace-pre-wrap break-words border-t border-emerald-200/70 p-3.5 leading-relaxed dark:border-emerald-900/60 ${
                                    msg.structuredArtifact.language === 'AR'
                                      ? 'font-arabic text-lg text-slate-900 dark:text-slate-50'
                                      : 'text-sm text-slate-800 dark:text-slate-200'
                                  }`}
                                >
                                  {msg.structuredArtifact.contentText}
                                </div>
                              )}
                            </div>
                          );
                        })()}

                        {(msg.craftGoalSummary || msg.craftCrossVerification) && (
                          <CraftPlanReportCard
                            goalSummary={msg.craftGoalSummary}
                            crossVerification={msg.craftCrossVerification}
                            onRunCommand={(cmd) => {
                              if (!sending) {
                                void submitPrompt(cmd);
                              }
                            }}
                          />
                        )}

                        {msg.craftArtifact && (
                          <CraftArtifactCard
                            artifact={msg.craftArtifact}
                            onRunCommand={(cmd) => {
                              if (!sending) {
                                void submitPrompt(cmd);
                              }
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
                                onClick={() => handleCopyCode(msg.id, msg.codePreview!)}
                                className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-slate-300 hover:text-white"
                              >
                                {copiedMsgId === msg.id ? (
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

                        {msg.autoResearched && (
                          <div className="flex items-center gap-1.5 pt-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                            <Globe className="h-3 w-3 shrink-0" />
                            <span>
                              {isPrimarilyArabic(msg.text)
                                ? 'موثّق تلقائيًا من الويب وأُعيد البرهان'
                                : 'Auto-grounded via verified Web SOT & re-proved'}
                            </span>
                          </div>
                        )}

                        {msg.disambiguationOptions && msg.disambiguationOptions.length > 0 && (
                          <div
                            className="space-y-1.5 pt-1"
                            aria-label="Entity disambiguation choices"
                          >
                            <div className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                              {isPrimarilyArabic(msg.text)
                                ? 'اختر المقصود لتوثيقه وإعادة البرهان:'
                                : 'Select the intended entity to verify & re-prove:'}
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                              {msg.disambiguationOptions.map((opt) => (
                                <button
                                  key={`${msg.id}-${opt.qid}`}
                                  type="button"
                                  disabled={sending}
                                  aria-label={`Choose ${opt.label}${opt.description ? ` (${opt.description})` : ''} [${opt.qid}]`}
                                  onClick={() => void submitPrompt(opt.command)}
                                  className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50/80 px-3 py-1.5 text-left text-xs font-medium text-amber-950 transition-colors hover:bg-amber-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 disabled:opacity-50 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100 dark:hover:bg-amber-950/70"
                                >
                                  <Globe className="h-3.5 w-3.5 shrink-0 text-amber-700 dark:text-amber-400" />
                                  <span>
                                    {opt.label}
                                    {opt.description ? ` — ${opt.description}` : ''}
                                    {opt.value !== undefined
                                      ? ` (${opt.value}${opt.unit ? ` ${opt.unit}` : ''})`
                                      : ''}
                                  </span>
                                  <span className="font-mono text-[10px] opacity-70">{opt.qid}</span>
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
                              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50/80 px-3 py-1.5 text-xs font-medium text-emerald-900 transition-colors hover:bg-emerald-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 disabled:opacity-50 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200 dark:hover:bg-emerald-950/80"
                            >
                              <Search className="h-3.5 w-3.5 shrink-0 text-emerald-700 dark:text-emerald-400" />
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
                              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-1.5 text-xs font-medium text-emerald-800 transition-colors hover:bg-emerald-100/80 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300 dark:hover:bg-emerald-950/70"
                            >
                              <CornerDownRight className="h-3.5 w-3.5" />
                              Ask next: &ldquo;Does the student know the lesson?&rdquo;
                            </button>
                          </div>
                        )}

                        {msg.suggestedActions && msg.suggestedActions.length > 0 && (
                          <div className="flex flex-wrap items-center gap-2 pt-1.5" aria-label="Reactive next executions">
                            {msg.suggestedActions.map((act) => (
                              <button
                                key={`${msg.id}-${act.label}`}
                                type="button"
                                disabled={sending}
                                onClick={() => void submitPrompt(act.prompt)}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:border-emerald-300 hover:bg-emerald-50/60 hover:text-emerald-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-emerald-700 dark:hover:bg-emerald-950/40 dark:hover:text-emerald-200"
                              >
                                <CornerDownRight className="h-3 w-3 shrink-0 text-emerald-600 dark:text-emerald-400" />
                                {act.label}
                              </button>
                            ))}
                          </div>
                        )}
                        {msg.jsonAgentEnvelope && !msg.showJsonOutput && (
                          <div className="space-y-2 pt-0.5">
                            <button
                              type="button"
                              aria-expanded={showExpandedJsonCard}
                              onClick={() =>
                                setExpandedJsonMsgs((prev) => ({
                                  ...prev,
                                  [msg.id]: !prev[msg.id],
                                }))
                              }
                              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-mono text-[11px] font-medium text-slate-600 transition-colors hover:border-emerald-300 hover:bg-emerald-50/50 hover:text-emerald-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-emerald-700 dark:hover:bg-emerald-950/40 dark:hover:text-emerald-200"
                            >
                              <Braces className="h-3 w-3 shrink-0 text-emerald-600 dark:text-emerald-400" />
                              <span>{showExpandedJsonCard ? 'Hide JSON' : 'View JSON'}</span>
                            </button>
                            {showExpandedJsonCard && (
                              <JsonAgentCard envelope={msg.jsonAgentEnvelope} />
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
              <div ref={feedEndRef} />
            </div>
          )}
        </div>
      </div>

      {/* Bottom Input Dock */}
      <div className="border-t border-slate-200/80 bg-white/95 backdrop-blur-md dark:border-slate-800/80 dark:bg-[#0B1120]/95">
        <div className="mx-auto max-w-3xl px-4 py-3 sm:px-6">
          {messages.length > 0 && (
            <div className="mb-2 flex items-center gap-1.5 overflow-x-auto pb-0.5">
              {quickChips.map((chip) => (
                <button
                  key={chip.id}
                  type="button"
                  disabled={sending}
                  onClick={() => void submitPrompt(chip.prompt)}
                  dir={chip.isArabic ? 'rtl' : 'ltr'}
                  lang={chip.isArabic ? 'ar' : undefined}
                  className={`shrink-0 whitespace-nowrap rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-100 hover:text-slate-950 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 disabled:opacity-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-100 ${
                    chip.isArabic ? 'font-arabic text-sm leading-tight' : 'font-mono text-[11px]'
                  }`}
                >
                  {chip.label}
                </button>
              ))}
            </div>
          )}

          <form
            onSubmit={handleSubmit}
            className="rounded-2xl border border-slate-200 bg-white p-2 shadow-xs transition-colors focus-within:border-slate-400 focus-within:ring-2 focus-within:ring-slate-900/5 dark:border-slate-800 dark:bg-slate-900 dark:focus-within:border-slate-600 dark:focus-within:ring-white/5"
          >
            <textarea
              ref={inputRef}
              rows={2}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void submitPrompt(input);
                }
              }}
              dir={inputIsArabic ? 'rtl' : 'ltr'}
              placeholder={
                discourseState.mode === 'AWAITING_FACT' && discourseState.pendingClarification
                  ? `Reply to clarify (e.g. "In Muscat")…`
                  : jsonOutputMode
                    ? 'JSON Output active — ask any question, use /json tools, or prefix schema { field1, field2 }…'
                    : discourseState.connectedGithub?.activeRepo
                      ? `Connected to ${discourseState.connectedGithub.activeRepo.fullName} — type "inspect <repo>", "/github-audit <file>", or /craft…`
                      : 'Ask a question, use /json or schema { ... }, attach media/PDF/code, or type /craft, /exec…'
              }
              aria-label="Message Mīzān"
              className={`max-h-36 min-h-[2.75rem] w-full resize-none bg-transparent px-2.5 py-1.5 text-sm leading-snug text-slate-900 placeholder:text-slate-400 focus:outline-none dark:text-slate-100 dark:placeholder:text-slate-500 ${
                inputIsArabic ? 'font-arabic text-lg' : ''
              }`}
            />

            <div className="mt-1 flex items-center justify-between gap-2 border-t border-slate-100 px-1.5 pt-2 dark:border-slate-800/80">
              <div className="flex min-w-0 items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <label className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg px-2 py-1 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100">
                  <FileUp className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>Attach Media / Skill</span>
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

                {onToggleJsonOutputMode && (
                  <button
                    type="button"
                    aria-pressed={jsonOutputMode}
                    onClick={onToggleJsonOutputMode}
                    className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border px-2 py-1 font-mono text-[11px] font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                      jsonOutputMode
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                        : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-slate-600 dark:hover:bg-slate-800'
                    }`}
                  >
                    <Braces className="h-3.5 w-3.5 shrink-0" />
                    <span>JSON Output</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => onOpenDrawer(factCount === 0 ? 'skills' : 'kb')}
                  className="hidden truncate whitespace-nowrap font-mono text-[11px] tabular-nums text-slate-400 transition-colors hover:text-slate-700 sm:inline-block dark:text-slate-500 dark:hover:text-slate-300"
                >
                  {factCount} fact{factCount === 1 ? '' : 's'} · {activeSkillCount} active skill
                  {activeSkillCount === 1 ? '' : 's'}
                  {(discourseState.craftWorkspace?.artifacts.length ?? 0) > 0
                    ? ` · ${discourseState.craftWorkspace!.artifacts.length} artifact${discourseState.craftWorkspace!.artifacts.length === 1 ? '' : 's'}`
                    : ''}
                  {discourseState.connectedGithub?.activeRepo
                    ? ` · ${discourseState.connectedGithub.activeRepo.fullName}`
                    : ''}
                </button>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                <span className="hidden font-mono text-[11px] text-slate-400 sm:inline dark:text-slate-500">
                  Enter to run
                </span>
                <button
                  type="submit"
                  disabled={!input.trim() || sending}
                  aria-label="Send message"
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-900 text-white transition-colors hover:bg-slate-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 disabled:cursor-not-allowed disabled:opacity-35 dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-white"
                >
                  <ArrowUp className="h-4 w-4" />
                </button>
              </div>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
