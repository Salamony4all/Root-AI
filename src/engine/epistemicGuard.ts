/**
 * Mīzān Epistemic Abstention & Grounding Gate (Zero-LLM, Deterministic)
 *
 * Prevents false-confidence VERIFIED filler on out-of-domain creative prompts
 * (poems, stories, jokes, songs, roleplay, open-ended analogies/opinions) or
 * ungrounded open-world queries with zero verified KB, lexicon, or Web SOT backing.
 */

export type EpistemicAbstentionCategory =
  | 'CREATIVE_GENERATION'
  | 'OPEN_ANALOGY_OR_OPINION'
  | 'UNGROUNDED_OPEN_QUERY';

export interface EpistemicAbstentionResult {
  shouldAbstain: boolean;
  category: EpistemicAbstentionCategory;
  language: 'EN' | 'AR';
  headlineAr: string;
  explanationText: string;
  guardSummary: string;
  suggestedActions: string[];
}

const CREATIVE_EN_RE =
  /^\s*(?:please\s+)?(?:write|compose|create|generate|tell|make|draft|sing|recite)\s+(?:me\s+)?(?:a\s+|an\s+|some\s+)?(?:short\s+|funny\s+|sad\s+|romantic\s+|epic\s+)?(?:poem|poetry|haiku|sonnet|verse|song|lyrics|rap|story|short\s+story|fairy\s+tale|fable|novel|fiction|joke|riddle|limerick|screenplay|movie\s+script|bedtime\s+story|essay\s+about|speech\s+about|love\s+letter)\b/i;

const CREATIVE_ROLEPLAY_EN_RE =
  /^\s*(?:act\s+as|pretend\s+(?:to\s+be|you\s+are)|roleplay\s+as|imagine\s+you\s+are)\b/i;

const CREATIVE_AR_RE =
  /^\s*(?:اكتب|أكتب|اكتب\s+لي|ألف|الّف|أنشد|احكي|احك|قول|قل)\s+(?:لي\s+)?(?:قصيدة|شعرًا|شعرا|شعر|أبيات|ابيات|قصة|حكاية|رواية|أغنية|اغنية|نكتة|طرفة|مسرحية)(?:\s|$|[؟?.!،])/;

const ANALOGY_OPINION_EN_RE =
  /\b(?:with\s+an\s+analogy|like\s+i(?:'m|\s+am)\s+five|eli5|in\s+simple\s+terms\s+with|what\s+is\s+your\s+(?:favorite|opinion)|give\s+me\s+(?:life|dating|career|relationship)\s+advice|predict\s+the\s+future)\b/i;

const ANALOGY_OPINION_AR_RE =
  /(?:بتشبيه\s+بسيط|بأسلوب\s+قصصي|ما\s+رأيك\s+الشخصي|أعطني\s+نصيحة\s+حياتية)/;

/**
 * Checks whether a user prompt asks for freeform creative generation, roleplay,
 * or subjective opinion/analogy that Mīzān's deterministic symbolic core cannot
 * truthfully verify without fabricating prose.
 */
export function detectOutOfScopeCreativePrompt(
  rawInput: string
): EpistemicAbstentionResult | null {
  const trimmed = rawInput.trim();
  if (!trimmed || trimmed.startsWith('/')) return null;
  // Do not intercept explicit business/formal correspondence or code/skill requests
  if (/\b(?:email|letter|memo|reply|complaint|invoice|contract|api|sql|typescript|python|react|skill\.md)\b/i.test(trimmed)) {
    return null;
  }

  const isAr = /[\u0600-\u06FF]/.test(trimmed);

  if (CREATIVE_EN_RE.test(trimmed) || CREATIVE_ROLEPLAY_EN_RE.test(trimmed) || CREATIVE_AR_RE.test(trimmed)) {
    const suggestedActions = isAr
      ? [
          'أدخل جملة عربية للتحقق النحوي والصرفي (مثل: كَانَ الطَّالِبُ مُجْتَهِدًا)',
          'استخدم /web <الموضوع> للاستدلال الموثّق من مصادر معرفية',
          'استخدم /help لعرض جميع أوامر ميزان المتاحة',
        ]
      : [
          'Commit or verify a factual claim (e.g., "The student wrote the lesson" or "كَانَ الطَّالِبُ مُجْتَهِدًا")',
          'Run /web <topic> to ground open-world facts from trusted sources',
          'Run /compile or /parse-ast for deterministic code synthesis and AST auditing, or /help for all commands',
        ];
    return {
      shouldAbstain: true,
      category: 'CREATIVE_GENERATION',
      language: isAr ? 'AR' : 'EN',
      headlineAr: 'تَوَقُّفٌ مَعْرِفِيٌّ: خَارِجَ نِطَاقِ التَّحَقُّقِ الرَّمْزِيِّ (ص-د-ق · ح-ق-ق)',
      explanationText: isAr
        ? 'توقّف معرفي صادق: «ميزان» محرّك استدلال وتحقق حتمي قائم على الجذور العربية والمنطق الصوري، ولا يولّد قصائد أو قصصًا إبداعية حرة دون سند موثّق. لتجنّب اختلاق نصوص غير موثّقة، أمتنع عن الإجابة الإبداعية؛ يمكنك استخدام /web <موضوع> للبحث الموثّق أو /help لعرض القدرات المتاحة.'
        : 'Honest Abstention (Out of Scope): Mīzān is a deterministic Arabic-core verifier and deductive reasoning engine—not a freeform creative LLM—so it abstains from generating poems, stories, jokes, or roleplay rather than emitting ungrounded template text. Use /web <topic> for verified factual lookup, commit logical premises directly, or run /help to see supported commands.',
      guardSummary: 'Epistemic Abstention: creative/freeform generation request outside deterministic verification scope.',
      suggestedActions,
    };
  }

  if (ANALOGY_OPINION_EN_RE.test(trimmed) || ANALOGY_OPINION_AR_RE.test(trimmed)) {
    const topicHint = trimmed
      .replace(/^(?:please\s+)?(?:explain|describe|tell\s+me\s+about)\s+/i, '')
      .replace(/\b(?:in\s+simple\s+terms|with\s+an\s+analogy|like\s+i'?m\s+five|eli5)\b/gi, '')
      .replace(/[?.!]+$/g, '')
      .trim()
      .slice(0, 48);
    const webHint = topicHint.length >= 3 ? `/web ${topicHint}` : '/web <topic>';
    return {
      shouldAbstain: true,
      category: 'OPEN_ANALOGY_OR_OPINION',
      language: isAr ? 'AR' : 'EN',
      headlineAr: 'تَوَقُّفٌ مَعْرِفِيٌّ: لَا يُوجَدُ سَنَدٌ مُوَثَّقٌ لِلشَّرْحِ التَّمْثِيلِيِّ (و-ث-ق · ع-ل-م)',
      explanationText: isAr
        ? `توقّف معرفي صادق: لا تتوفر في قاعدة المعرفة الحالية مقدمات موثّقة لبناء شرح تمثيلي أو رأي حر حول هذا السؤال. بدلاً من اختلاق إجابة غير مسنودة، يمكنك تشغيل ${webHint} لجلب تعريف موثّق أولاً، أو كتابة /help لعرض الأوامر.`
        : `Honest Abstention (No Grounded Support): Mīzān has no verified Knowledge Base premises for a freeform analogy or subjective explanation here, and will not fabricate unverified prose. Run "${webHint}" to ingest a verified factual summary first, commit premises directly, or type /help to explore verified workflows.`,
      guardSummary: 'Epistemic Abstention: open-ended analogy/opinion prompt lacks verified KB or Web SOT premises.',
      suggestedActions: [
        `Ground the topic first via ${webHint}`,
        'Query committed KB facts or Horn deductions directly',
        'Type /help to inspect verified commands',
      ],
    };
  }

  return null;
}

/**
 * Evaluates whether an open-language multi-seed bridge actually has verified
 * factual/lexicon/Web SOT grounding. If zero nodes are grounded, abstains honestly
 * rather than stamping a synthetic echo template as VERIFIED.
 */
export function buildUngroundedAbstention(params: {
  rawInput: string;
  terms: string[];
  language: 'EN' | 'AR';
}): EpistemicAbstentionResult {
  const cleanTerms = params.terms.filter(Boolean).slice(0, 3);
  const firstTopic = cleanTerms[0] ?? 'topic';
  const isAr = params.language === 'AR';
  return {
    shouldAbstain: true,
    category: 'UNGROUNDED_OPEN_QUERY',
    language: params.language,
    headlineAr: 'تَوَقُّفٌ مَعْرِفِيٌّ: لَا تَتَوَفَّرُ مَعْلُومَاتٌ مُوَثَّقَةٌ بَعْدُ (ع-ل-م · و-ث-ق)',
    explanationText: isAr
      ? `توقّف معرفي صادق: لم أجد حقائق موثّقة في قاعدة المعرفة ولا سندًا معجميًا أو مصدريًا مباشرًا للمفاهيم (${cleanTerms.join('، ') || params.rawInput}). بدلاً من توليد ربط شكلي غير موثّق، أمتنع عن الإجابة؛ استخدم /web ${firstTopic} لجلب مرجع موثّق أو أضف مقدمةً منطقيةً أولاً.`
      : `Honest Abstention (Insufficient Grounding): No verified Knowledge Base facts, dictionary definitions, or live Web Source-of-Truth records currently ground "${cleanTerms.join(', ') || params.rawInput}". Rather than marking an unverified bridge as VERIFIED, Mīzān abstains. Run "/web ${firstTopic}" to ingest a verified source, commit factual premises first, or type /help.`,
    guardSummary: `Epistemic Abstention: 0 grounded sources found for [${cleanTerms.join(', ')}].`,
    suggestedActions: [
      `/web ${firstTopic}`,
      'Commit a verified premise first (e.g., "Musa is a scholar")',
      '/help',
    ],
  };
}
