import {
  computeServerSha256,
  extractReadableArticleText,
  sanitizeTopicQuery,
  stripHtmlToPlainText,
  validatePublicWebUrl,
  validateTrustedSotUrl,
  verifyPublicHostDns,
} from './webSotGuard';

const MAX_RESPONSE_BYTES = 262_144; // 256 KB cap for structured API calls
const MAX_PUBLIC_PAGE_BYTES = 524_288; // 512 KB cap for arbitrary open-web pages
const FETCH_TIMEOUT_MS = 8_000;
const PUBLIC_FETCH_TIMEOUT_MS = 10_000;
const USER_AGENT = 'Mozilla/5.0 (compatible; MizanSymbolicVerifier/2.0; +open-web-research)';

export interface SafeFetchOutcome {
  ok: boolean;
  httpStatus: number;
  finalUrl: string;
  host: string;
  contentType: string;
  bodyText: string;
  error?: string;
}

export interface ParsedSotDocument {
  title: string;
  description: string;
  extract: string;
  canonicalUrl: string;
  pageType: string;
}

const CONCEPTUAL_TOPIC_ALIASES_EN: Readonly<Record<string, string>> = {
  analyze: 'Analysis',
  analyse: 'Analysis',
  analyzing: 'Analysis',
  analysing: 'Analysis',
  relate: 'Relation',
  relates: 'Relation',
  relating: 'Relation',
  think: 'Thought',
  thinking: 'Thought',
  learn: 'Learning',
  learning: 'Learning',
  understand: 'Understanding',
  understanding: 'Understanding',
  explain: 'Explanation',
  decide: 'Decision-making',
  solve: 'Problem solving',
  create: 'Creativity',
  verify: 'Verification',
  feel: 'Emotion',
  feeling: 'Emotion',
  grow: 'Growth',
  connect: 'Connection',
  communicate: 'Communication',
  compare: 'Comparison',
  deduce: 'Deductive reasoning',
  infer: 'Inference',
};

const USER_MEDIA_INTENT_RE =
  /\b(?:film|movie|song|album|band|singer|musician|music|game|novel|book|tv|series|actor|actress|director|anime|manga|comic|soundtrack|cinema|episode)\b/i;

const MEDIA_TITLE_SUFFIX_RE =
  /\((?:song|film|album|band|tv series|television|novel|episode|single|disambiguation|video game|magazine|manga|anime|comic|franchise|play|musical|short story|poem|soundtrack|ep|mixtape|\d{4}\s+film|marvel\s+cinematic\s+universe|marvel\s+comics|dc\s+comics|star\s+wars|character)\)$/i;

const POP_CULTURE_CONTENT_RE =
  /\b(?:(?:heavy metal|rock|pop|punk|indie|jazz|alternative|metal|boy|girl)\s+band|musical\s+group|studio\s+album|debut\s+album|compilation\s+album|recorded\s+by|single\s+by|song\s+by|written\s+and\s+recorded\s+by|film\s+directed\s+by|directed\s+by\s+[A-Z]|starring\s+[A-Z]|(?:romantic|drama|comedy|action|horror|thriller|sci-fi|science fiction|animated|documentary|biographical|silent|short|feature)\s+film|television\s+series|tv\s+series|sitcom|soap\s+opera|video\s+game|role-playing\s+game|comic\s+book|manga\s+series|anime\s+series|fantasy\s+novel|novel\s+by|fictional\s+(?:character|armor|armour|suit|weapon|device|organization|universe|superhero|villain|place|technology)|marvel\s+cinematic\s+universe|marvel\s+comics|dc\s+comics|superhero|wrestler|footballer|football\s+club|basketball\s+player|rapper|discography)\b/i;

const YEAR_MEDIA_WORK_RE =
  /\b(?:19|20)\d{2}\s+(?:[A-Za-z-]+\s+){0,4}(?:film|movie|song|album|single|novel|series|video\s+game|miniseries|television|play|musical|comic)\b/i;

const SOT_QUERY_STOP_WORDS = new Set([
  'a', 'an', 'the', 'what', 'who', 'how', 'why', 'where', 'when', 'is', 'are', 'was', 'were',
  'you', 'your', 'yours', 'yourself', 'my', 'our', 'it', 'its', 'this', 'that', 'concept',
  'about', 'explain', 'describe', 'define',
]);

// Pure Arabic-root-indexed inquiry dimensions for matching Wikipedia article sections
// to any cross-lingual user aspect follow-up.
const ASPECT_INQUIRY_AXES: ReadonlyArray<{
  root: string;
  queryTriggers: ReadonlyArray<string>;
  sectionStems: ReadonlyArray<string>;
}> = [
  {
    root: 'ف-ي-د',
    queryTriggers: [
      'benefit', 'benefits', 'advantage', 'advantages', 'health', 'healthy', 'nutrition',
      'nutritional', 'value', 'useful', 'good', 'medicine', 'medicinal', 'importance', 'important',
      'فائد', 'فوائد', 'نفع', 'منافع', 'مزايا', 'تغذ', 'غذائ', 'صح', 'أهمي', 'قيم',
    ],
    sectionStems: [
      'benefit', 'nutrit', 'health', 'medic', 'human use', 'edible', 'food', 'vitamin',
      'value', 'advantage', 'importan', 'use', 'application', 'role', 'function',
      'فائد', 'فوائد', 'تغذ', 'قيم', 'صح', 'طب', 'استخدام', 'استعمال', 'أهمي', 'غذاء',
    ],
  },
  {
    root: 'ض-ر-ر',
    queryTriggers: [
      'risk', 'risks', 'danger', 'dangerous', 'harm', 'harmful', 'toxic', 'toxicity',
      'poison', 'poisonous', 'side effect', 'disadvantage', 'disadvantages', 'hazard', 'bad', 'safe', 'safety',
      'خطر', 'مخاطر', 'ضرر', 'أضرار', 'سم', 'سام', 'سلبي', 'عيب', 'عيوب', 'أمان', 'سلام',
    ],
    sectionStems: [
      'toxic', 'poison', 'risk', 'danger', 'hazard', 'safety', 'harm', 'adverse',
      'side effect', 'health risk', 'disadvantage', 'problem', 'disease', 'threat', 'criticism',
      'سام', 'سمي', 'خطر', 'مخاطر', 'أضرار', 'ضرر', 'أمراض', 'إصاب', 'سلام', 'تحذير',
    ],
  },
  {
    root: 'ع-م-ل',
    queryTriggers: [
      'use', 'uses', 'usage', 'used', 'application', 'applications', 'purpose', 'function',
      'functions', 'role', 'work', 'works', 'do',
      'استخدام', 'استخدامات', 'استعمال', 'تطبيق', 'تطبيقات', 'وظيف', 'دور', 'غرض', 'عمل', 'يعمل',
    ],
    sectionStems: [
      'human use', 'use', 'application', 'function', 'purpose', 'role', 'utiliz', 'cultivat', 'culinar', 'industr',
      'استخدام', 'استعمال', 'تطبيق', 'وظيف', 'دور', 'عمل', 'إنتاج', 'صناع',
    ],
  },
  {
    root: 'أ-ص-ل',
    queryTriggers: [
      'origin', 'origins', 'history', 'etymology', 'source', 'sources', 'discovery', 'discovered', 'evolution',
      'أصل', 'أصول', 'تاريخ', 'تسمي', 'مصدر', 'نشأ', 'اكتشاف', 'تطور',
    ],
    sectionStems: [
      'history', 'origin', 'etymology', 'evolution', 'discover', 'background', 'source', 'naming',
      'تاريخ', 'أصل', 'تسمي', 'نشأ', 'اكتشاف', 'تطور', 'مصدر',
    ],
  },
  {
    root: 'ن-م-و',
    queryTriggers: [
      'grow', 'growth', 'grown', 'form', 'formation', 'produce', 'production', 'made',
      'make', 'mechanism', 'process', 'cycle', 'reproduce', 'reproduction',
      'نمو', 'ينمو', 'تكوين', 'تكون', 'إنتاج', 'آلي', 'عملي', 'تكاثر', 'دور',
    ],
    sectionStems: [
      'growth', 'production', 'formation', 'mechanism', 'process', 'life cycle', 'reproduction',
      'biology', 'cultivation', 'synthesis', 'manufacturing', 'development', 'how it works',
      'نمو', 'إنتاج', 'تكوين', 'آلي', 'عملي', 'تكاثر', 'زراع', 'تطوير',
    ],
  },
  {
    root: 'ن-و-ع',
    queryTriggers: [
      'type', 'types', 'kind', 'kinds', 'species', 'classification', 'variety', 'varieties',
      'category', 'categories', 'example', 'examples',
      'نوع', 'أنواع', 'تصنيف', 'أصناف', 'صنف', 'أمثل', 'فصائل',
    ],
    sectionStems: [
      'classif', 'type', 'species', 'variet', 'categor', 'taxonom', 'kind', 'example', 'edible', 'forms',
      'تصنيف', 'أنواع', 'أصناف', 'فصائل', 'أمثل',
    ],
  },
  {
    root: 'ر-ك-ب',
    queryTriggers: [
      'structure', 'composition', 'contain', 'contains', 'ingredients', 'property', 'properties',
      'characteristic', 'characteristics', 'feature', 'features', 'morphology', 'anatomy', 'chemistry', 'chemical',
      'تركيب', 'بني', 'مكونات', 'خصائص', 'صفات', 'ميزات', 'شكل', 'كيمي', 'تشريح',
    ],
    sectionStems: [
      'structur', 'composit', 'morpholog', 'propert', 'characterist', 'featur', 'anatom',
      'chemist', 'constituent', 'nutrit', 'physical', 'identif',
      'تركيب', 'بني', 'خصائص', 'صفات', 'شكل', 'مكونات', 'كيمي', 'تشريح',
    ],
  },
  {
    root: 'م-ك-ن',
    queryTriggers: [
      'habitat', 'where', 'found', 'location', 'distribution', 'environment', 'ecology', 'climate',
      'أين', 'موطن', 'بيئ', 'توزيع', 'مكان', 'مناخ', 'انتشار',
    ],
    sectionStems: [
      'habitat', 'distribution', 'ecolog', 'environment', 'geograph', 'range', 'occurrence', 'location',
      'موطن', 'توزيع', 'بيئ', 'انتشار', 'جغراف', 'مناخ',
    ],
  },
];

const BOILERPLATE_SECTION_RE =
  /^(?:references|citations|sources|external\s+links|see\s+also|gallery|notes|further\s+reading|bibliography|footnotes|انظر\s+أيضا|انظر\s+أيضاً|مراجع|المراجع|روابط\s+خارجية|وصلات\s+خارجية|مصادر|المصادر|معرض\s+الصور)$/i;

export async function fetchPublicWebUrl(
  rawUrl: string,
  options?: { maxRedirects?: number; maxBytes?: number; timeoutMs?: number }
): Promise<SafeFetchOutcome> {
  const maxRedirects = options?.maxRedirects ?? 4;
  const maxBytes = options?.maxBytes ?? MAX_PUBLIC_PAGE_BYTES;
  const timeoutMs = options?.timeoutMs ?? PUBLIC_FETCH_TIMEOUT_MS;
  let currentUrl = rawUrl;

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const check = validatePublicWebUrl(currentUrl);
    if (!check.valid || !check.normalizedUrl || !check.host) {
      return {
        ok: false,
        httpStatus: 403,
        finalUrl: rawUrl,
        host: check.host ?? '',
        contentType: '',
        bodyText: '',
        error: check.reason ?? 'Blocked URL.',
      };
    }

    const dnsCheck = await verifyPublicHostDns(check.host);
    if (!dnsCheck.ok) {
      return {
        ok: false,
        httpStatus: 403,
        finalUrl: check.normalizedUrl,
        host: check.host,
        contentType: '',
        bodyText: '',
        error: dnsCheck.reason ?? 'Blocked private DNS target.',
      };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(check.normalizedUrl, {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,application/json;q=0.9,text/plain;q=0.8,*/*;q=0.5',
          'Accept-Language': 'en-US,en;q=0.9,ar;q=0.8',
          'User-Agent': USER_AGENT,
        },
      });

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        if (!location || hop === maxRedirects) {
          return {
            ok: false,
            httpStatus: response.status,
            finalUrl: check.normalizedUrl,
            host: check.host,
            contentType: '',
            bodyText: '',
            error: 'Redirect limit exceeded or missing redirect target.',
          };
        }
        currentUrl = new URL(location, check.normalizedUrl).toString();
        continue;
      }

      const contentType = response.headers.get('content-type') ?? 'text/plain';
      const reader = response.body?.getReader();
      let received = 0;
      const chunks: Uint8Array[] = [];

      if (reader) {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) {
            received += value.byteLength;
            if (received > maxBytes) {
              const allowed = value.slice(0, value.byteLength - (received - maxBytes));
              if (allowed.byteLength > 0) chunks.push(allowed);
              await reader.cancel();
              break;
            }
            chunks.push(value);
          }
        }
      }

      const combined = new Uint8Array(chunks.reduce((acc, c) => acc + c.byteLength, 0));
      let offset = 0;
      for (const c of chunks) {
        combined.set(c, offset);
        offset += c.byteLength;
      }
      const bodyText = new TextDecoder('utf-8').decode(combined);

      return {
        ok: response.ok,
        httpStatus: response.status,
        finalUrl: check.normalizedUrl,
        host: check.host,
        contentType,
        bodyText,
        error: response.ok ? undefined : `Upstream returned HTTP ${response.status}.`,
      };
    } catch (err) {
      const msg =
        err instanceof Error && err.name === 'AbortError'
          ? `Web request timed out after ${Math.round(timeoutMs / 1000)} seconds.`
          : err instanceof Error
            ? err.message
            : 'Network error fetching public web URL.';
      return {
        ok: false,
        httpStatus: 502,
        finalUrl: check.normalizedUrl,
        host: check.host,
        contentType: '',
        bodyText: '',
        error: msg,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    ok: false,
    httpStatus: 502,
    finalUrl: rawUrl,
    host: '',
    contentType: '',
    bodyText: '',
    error: 'Too many redirects.',
  };
}

export async function fetchAllowlistedUrl(rawUrl: string, maxRedirects = 2): Promise<SafeFetchOutcome> {
  let currentUrl = rawUrl;

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const check = validateTrustedSotUrl(currentUrl);
    if (!check.valid || !check.normalizedUrl || !check.host) {
      return {
        ok: false,
        httpStatus: 403,
        finalUrl: rawUrl,
        host: check.host ?? '',
        contentType: '',
        bodyText: '',
        error: check.reason ?? 'Blocked URL.',
      };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

    try {
      const response = await fetch(check.normalizedUrl, {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          Accept: 'application/json, text/plain, text/html;q=0.8',
          'User-Agent': USER_AGENT,
        },
      });

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        if (!location || hop === maxRedirects) {
          return {
            ok: false,
            httpStatus: response.status,
            finalUrl: check.normalizedUrl,
            host: check.host,
            contentType: '',
            bodyText: '',
            error: 'Redirect limit exceeded or missing redirect target.',
          };
        }
        currentUrl = new URL(location, check.normalizedUrl).toString();
        continue;
      }

      const contentType = response.headers.get('content-type') ?? 'text/plain';
      const reader = response.body?.getReader();
      let received = 0;
      const chunks: Uint8Array[] = [];

      if (reader) {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) {
            received += value.byteLength;
            if (received > MAX_RESPONSE_BYTES) {
              const allowed = value.slice(0, value.byteLength - (received - MAX_RESPONSE_BYTES));
              if (allowed.byteLength > 0) chunks.push(allowed);
              await reader.cancel();
              break;
            }
            chunks.push(value);
          }
        }
      }

      const combined = new Uint8Array(chunks.reduce((acc, c) => acc + c.byteLength, 0));
      let offset = 0;
      for (const c of chunks) {
        combined.set(c, offset);
        offset += c.byteLength;
      }
      const bodyText = new TextDecoder('utf-8').decode(combined);

      return {
        ok: response.ok,
        httpStatus: response.status,
        finalUrl: check.normalizedUrl,
        host: check.host,
        contentType,
        bodyText,
        error: response.ok ? undefined : `Upstream returned HTTP ${response.status}.`,
      };
    } catch (err) {
      const msg =
        err instanceof Error && err.name === 'AbortError'
          ? 'Source-of-Truth request timed out after 8 seconds.'
          : err instanceof Error
            ? err.message
            : 'Network error fetching Source-of-Truth.';
      return {
        ok: false,
        httpStatus: 502,
        finalUrl: check.normalizedUrl,
        host: check.host,
        contentType: '',
        bodyText: '',
        error: msg,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    ok: false,
    httpStatus: 502,
    finalUrl: rawUrl,
    host: '',
    contentType: '',
    bodyText: '',
    error: 'Too many redirects.',
  };
}

function isDisambiguationSotDoc(doc: ParsedSotDocument): boolean {
  if (doc.pageType.toLowerCase() === 'disambiguation') return true;
  if (/\(disambiguation\)/i.test(doc.title)) return true;
  if (/\bdisambiguation\b/i.test(doc.description)) return true;
  if (/\bmay refer to:/i.test(doc.extract.slice(0, 220))) return true;
  if (/قد تشير إلى|صفحة توضيح/.test(doc.extract.slice(0, 180))) return true;
  return false;
}

function isPopCultureMediaSotDoc(doc: ParsedSotDocument, rawQuery: string): boolean {
  if (USER_MEDIA_INTENT_RE.test(rawQuery)) return false;
  if (MEDIA_TITLE_SUFFIX_RE.test(doc.title)) return true;
  const lead = `${doc.description}. ${doc.extract.slice(0, 260)}`;
  if (POP_CULTURE_CONTENT_RE.test(lead)) return true;
  if (YEAR_MEDIA_WORK_RE.test(lead)) return true;
  return false;
}

function hasLexicalRelevanceToTopic(doc: ParsedSotDocument, rawQuery: string): boolean {
  const qTokens = rawQuery
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 3 && !SOT_QUERY_STOP_WORDS.has(t));

  if (qTokens.length === 0) return false;

  const haystack = `${doc.title} ${doc.description} ${doc.extract.slice(0, 160)}`.toLowerCase();
  return qTokens.some((tok) => {
    const stem = tok.length >= 5 ? tok.slice(0, Math.max(4, tok.length - 2)) : tok;
    return haystack.includes(stem);
  });
}

export function parseSotDocument(outcome: SafeFetchOutcome): ParsedSotDocument {
  if (outcome.contentType.includes('application/json')) {
    try {
      const data = JSON.parse(outcome.bodyText) as Record<string, unknown>;
      if (typeof data.extract === 'string' || typeof data.title === 'string') {
        const contentUrls = data.content_urls as { desktop?: { page?: string } } | undefined;
        const canonicalPage = contentUrls?.desktop?.page;
        const safeCanonical =
          canonicalPage && validateTrustedSotUrl(canonicalPage).valid
            ? canonicalPage
            : outcome.finalUrl;

        return {
          title: typeof data.title === 'string' ? data.title : outcome.host,
          description: typeof data.description === 'string' ? data.description : '',
          extract: typeof data.extract === 'string' ? data.extract : JSON.stringify(data).slice(0, 1200),
          canonicalUrl: safeCanonical,
          pageType: typeof data.type === 'string' ? data.type : '',
        };
      }
      if (Array.isArray(data) && data.length > 0 && typeof data[0] === 'object' && data[0] !== null) {
        const country = data[0] as Record<string, unknown>;
        const nameObj = country.name as { common?: string } | undefined;
        const name = nameObj?.common ?? 'Country';
        const capitals = Array.isArray(country.capital) ? country.capital.join(', ') : '';
        const region = typeof country.region === 'string' ? country.region : '';
        const extract = capitals
          ? `${capitals} is the capital of ${name}. ${name} is in ${region || 'the world'}.`
          : `${name} is in ${region || 'the world'}.`;
        return {
          title: name,
          description: region ? `Country in ${region}` : 'Country',
          extract,
          canonicalUrl: outcome.finalUrl,
          pageType: 'standard',
        };
      }
      return {
        title: outcome.host,
        description: 'Structured JSON Document',
        extract: JSON.stringify(data, null, 2).slice(0, 14000),
        canonicalUrl: outcome.finalUrl,
        pageType: 'json',
      };
    } catch {
      // Fall through to plain text
    }
  }

  const lowerCt = outcome.contentType.toLowerCase();
  const isPlainTextOrCode =
    lowerCt.includes('text/plain') ||
    lowerCt.includes('text/markdown') ||
    lowerCt.includes('application/yaml') ||
    lowerCt.includes('text/yaml') ||
    lowerCt.includes('application/typescript') ||
    /\.(?:prisma|ts|tsx|js|json|sql|md|txt|yaml|yml|graphql)$/i.test(outcome.finalUrl);

  if (isPlainTextOrCode && !/<html\b/i.test(outcome.bodyText.slice(0, 400))) {
    const urlParts = outcome.finalUrl.split('/');
    const fileLabel = urlParts[urlParts.length - 1] || outcome.host;
    return {
      title: fileLabel,
      description: `Live text from ${outcome.host}`,
      extract: outcome.bodyText.slice(0, 32000),
      canonicalUrl: outcome.finalUrl,
      pageType: 'text',
    };
  }

  const extracted = extractReadableArticleText(outcome.bodyText, 14000);
  return {
    title: extracted.title || outcome.host,
    description: extracted.description || `Web page from ${outcome.host}`,
    extract: extracted.text,
    canonicalUrl: outcome.finalUrl,
    pageType: 'html',
  };
}

function scoreWikipediaSectionForAspect(sectionLine: string, rawAspect: string): number {
  const cleanLine = stripHtmlToPlainText(sectionLine, 120).trim();
  if (!cleanLine || BOILERPLATE_SECTION_RE.test(cleanLine)) return -100;
  const lowLine = cleanLine.toLowerCase();
  const lowAspect = rawAspect.toLowerCase().trim();
  if (!lowAspect) return 0;

  let score = 0;
  const aspectTokens = lowAspect
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2);

  for (const tok of aspectTokens) {
    const stem = tok.length >= 5 ? tok.slice(0, Math.max(4, tok.length - 2)) : tok;
    if (lowLine === tok) score += 20;
    else if (lowLine.includes(tok)) score += 14;
    else if (stem.length >= 3 && lowLine.includes(stem)) score += 10;
  }

  for (const axis of ASPECT_INQUIRY_AXES) {
    const axisHit = aspectTokens.some((tok) =>
      axis.queryTriggers.some((tr) => tok === tr || tok.startsWith(tr) || tr.startsWith(tok))
    );
    if (!axisHit) continue;
    for (let i = 0; i < axis.sectionStems.length; i++) {
      const stem = axis.sectionStems[i];
      if (lowLine.includes(stem)) {
        score += Math.max(4, 12 - Math.floor(i / 2));
        break;
      }
    }
  }

  return score;
}

function decodeBasicHtmlEntities(text: string): string {
  return text
    .replace(/&#160;|&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&ndash;|&#8211;/gi, '–')
    .replace(/&mdash;|&#8212;/gi, '—')
    .replace(/&#(\d+);/g, (_, code) => {
      const num = Number(code);
      return Number.isFinite(num) && num >= 32 && num <= 0x10ffff ? String.fromCodePoint(num) : ' ';
    });
}

function extractCleanProseFromWikipediaSectionHtml(html: string, maxChars = 520): string {
  const cleaned = html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<table[\s\S]*?<\/table>/gi, ' ')
    .replace(/<figure[\s\S]*?<\/figure>/gi, ' ')
    .replace(/<div[^>]*class="[^"]*(?:thumb|infobox|navbox|hatnote|shortdescription|mbox|toc|mw-heading)[^"]*"[\s\S]*?<\/div>/gi, ' ')
    .replace(/<sup[\s\S]*?<\/sup>/gi, '')
    .replace(/<span[^>]*class="[^"]*mw-editsection[^"]*"[\s\S]*?<\/span>/gi, '');

  const paragraphs: string[] = [];
  const pRe = /<p\b[^>]*>([\s\S]*?)<\/p>/gi;
  let m: RegExpExecArray | null;
  while ((m = pRe.exec(cleaned)) !== null) {
    const rawP = decodeBasicHtmlEntities(m[1].replace(/<[^>]+>/g, ' '))
      .replace(/\[\s*\d+\s*\]/g, '')
      .replace(/\(\s*table\s*\)/gi, '')
      .replace(/\s+([,.;:!?،؛؟])/g, '$1')
      .replace(/(\d)\.\s+(\d)/g, '$1.$2')
      .replace(/\s+/g, ' ')
      .trim();
    if (rawP.length >= 40) {
      paragraphs.push(rawP);
    }
    if (paragraphs.join(' ').length >= maxChars * 1.3) break;
  }

  if (paragraphs.length === 0) return '';
  const joined = paragraphs.join(' ');
  if (joined.length <= maxChars) return joined;

  const sentences = joined.match(/[^.!?؟]+[.!?؟]+/g) ?? [joined];
  let acc = '';
  for (const sent of sentences) {
    const next = acc ? `${acc} ${sent.trim()}` : sent.trim();
    if (next.length > maxChars && acc.length >= 120) break;
    acc = next;
  }
  return acc || joined.slice(0, maxChars).trim();
}

const WEB_SOT_CACHE_TTL_MS = 10 * 60 * 1000;
const WEB_SOT_CACHE_MAX = 200;
const webSotLookupCache = new Map<
  string,
  { expiresAt: number; result: { status: number; body: Record<string, unknown> } }
>();

export async function performWebSotLookup(input: {
  rawQ: string;
  rawAspect?: string;
  lang: 'en' | 'ar';
}): Promise<{ status: number; body: Record<string, unknown> }> {
  const rawTopic = sanitizeTopicQuery(input.rawQ);
  const rawAspect = input.rawAspect ? sanitizeTopicQuery(input.rawAspect) ?? '' : '';
  const lang = input.lang;

  if (!rawTopic) {
    return {
      status: 400,
      body: {
        ok: false,
        error: 'Provide a clean topic name (e.g. "Muscat", "Cairo", "Socrates", or "مسقط").',
      },
    };
  }

  const cacheKey = `${lang}:${rawTopic.toLowerCase()}:${rawAspect.toLowerCase()}`;
  const cachedHit = webSotLookupCache.get(cacheKey);
  if (cachedHit && cachedHit.expiresAt > Date.now()) {
    return cachedHit.result;
  }

  const topic =
    lang === 'en' ? CONCEPTUAL_TOPIC_ALIASES_EN[rawTopic.toLowerCase()] ?? rawTopic : rawTopic;

  const host = lang === 'ar' ? 'ar.wikipedia.org' : 'en.wikipedia.org';
  const slug = encodeURIComponent(topic.replace(/\s+/g, '_'));
  let targetUrl = `https://${host}/api/rest_v1/page/summary/${slug}`;

  let outcome = await fetchAllowlistedUrl(targetUrl);
  if (!outcome.ok && outcome.httpStatus === 429) {
    await new Promise((resolve) => setTimeout(resolve, 900));
    outcome = await fetchAllowlistedUrl(targetUrl);
  }
  let doc: ParsedSotDocument | null = outcome.ok ? parseSotDocument(outcome) : null;

  const needsSearchFallback =
    !outcome.ok || !doc || isDisambiguationSotDoc(doc) || isPopCultureMediaSotDoc(doc, rawTopic);

  if (needsSearchFallback) {
    let foundCleanCandidate = false;
    try {
      const searchQueries =
        doc && (isDisambiguationSotDoc(doc) || isPopCultureMediaSotDoc(doc, rawTopic)) && lang === 'en'
          ? [`${topic} concept`, topic]
          : [topic];

      const queue = [...searchQueries];
      const visitedQueries = new Set<string>(queue.map((q) => q.toLowerCase()));
      let effectiveTopic = topic;

      while (queue.length > 0 && !foundCleanCandidate) {
        const sq = queue.shift()!;
        const searchUrl = `https://${host}/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(sq)}&srlimit=6&format=json`;
        const searchOutcome = await fetchAllowlistedUrl(searchUrl);
        if (!searchOutcome.ok || !searchOutcome.bodyText) continue;

        const searchJson = JSON.parse(searchOutcome.bodyText) as {
          query?: {
            searchinfo?: { suggestion?: string };
            search?: Array<{ title?: string; snippet?: string }>;
          };
        };
        const suggestion = searchJson?.query?.searchinfo?.suggestion?.trim();
        const candidates = (searchJson?.query?.search ?? [])
          .map((s) => ({
            title: s.title?.trim() ?? '',
            snippet: stripHtmlToPlainText(s.snippet ?? '', 200),
          }))
          .filter((c) => Boolean(c.title));

        const filteredCandidates = candidates.filter((c) => {
          if (!USER_MEDIA_INTENT_RE.test(rawTopic)) {
            if (MEDIA_TITLE_SUFFIX_RE.test(c.title)) return false;
            if (POP_CULTURE_CONTENT_RE.test(c.snippet) || YEAR_MEDIA_WORK_RE.test(c.snippet)) {
              return false;
            }
          }
          return true;
        });

        for (const cand of filteredCandidates.slice(0, 3)) {
          const candUrl = `https://${host}/api/rest_v1/page/summary/${encodeURIComponent(cand.title.replace(/\s+/g, '_'))}`;
          const candOutcome = await fetchAllowlistedUrl(candUrl);
          if (!candOutcome.ok) continue;
          const candDoc = parseSotDocument(candOutcome);
          if (isDisambiguationSotDoc(candDoc)) continue;
          if (isPopCultureMediaSotDoc(candDoc, rawTopic)) continue;
          if (!hasLexicalRelevanceToTopic(candDoc, effectiveTopic)) continue;

          targetUrl = candUrl;
          outcome = candOutcome;
          doc = candDoc;
          foundCleanCandidate = true;
          break;
        }

        if (!foundCleanCandidate && suggestion && !visitedQueries.has(suggestion.toLowerCase())) {
          visitedQueries.add(suggestion.toLowerCase());
          effectiveTopic = suggestion;
          queue.push(suggestion);
        }
      }
    } catch {
      // Fall through cleanly
    }

    if (!foundCleanCandidate && doc && (isDisambiguationSotDoc(doc) || isPopCultureMediaSotDoc(doc, rawTopic))) {
      return {
        status: 200,
        body: {
          ok: false,
          sourceHost: host,
          sourceUrl: targetUrl,
          httpStatus: 404,
          error: `Filtered non-conceptual/media result ("${doc.title}") for "${rawTopic}".`,
        },
      };
    }
  }

  if (!outcome.ok || !doc) {
    const isExpectedMiss = outcome.httpStatus === 404 || outcome.httpStatus === 429;
    return {
      status: isExpectedMiss ? 200 : outcome.httpStatus >= 400 ? outcome.httpStatus : 502,
      body: {
        ok: false,
        sourceHost: host,
        sourceUrl: targetUrl,
        httpStatus: outcome.httpStatus,
        error: outcome.error ?? `No Wikipedia summary found for "${rawTopic}".`,
      },
    };
  }

  let sectionTitle: string | undefined;
  let aspectMatched: string | undefined;
  if (rawAspect) {
    try {
      const pageParam = encodeURIComponent((doc.title || topic).replace(/\s+/g, '_'));
      const sectionsUrl = `https://${host}/w/api.php?action=parse&page=${pageParam}&prop=sections&redirects=1&format=json`;
      const secOutcome = await fetchAllowlistedUrl(sectionsUrl);
      if (secOutcome.ok && secOutcome.bodyText) {
        const secJson = JSON.parse(secOutcome.bodyText) as {
          parse?: { sections?: Array<{ index?: string; line?: string; anchor?: string }> };
        };
        const sections = secJson?.parse?.sections ?? [];
        const ranked = sections
          .map((s) => ({
            index: s.index ?? '',
            line: stripHtmlToPlainText(s.line ?? '', 120).trim(),
            anchor: s.anchor ?? '',
            score: scoreWikipediaSectionForAspect(s.line ?? '', rawAspect),
          }))
          .filter((s) => Boolean(s.index) && s.score > 0)
          .sort((a, b) => b.score - a.score);

        for (const best of ranked.slice(0, 2)) {
          const textUrl = `https://${host}/w/api.php?action=parse&page=${pageParam}&prop=text&section=${encodeURIComponent(best.index)}&redirects=1&format=json`;
          const textOutcome = await fetchAllowlistedUrl(textUrl);
          if (!textOutcome.ok || !textOutcome.bodyText) continue;
          const textJson = JSON.parse(textOutcome.bodyText) as {
            parse?: { text?: { '*'?: string } };
          };
          const prose = extractCleanProseFromWikipediaSectionHtml(textJson?.parse?.text?.['*'] ?? '', 520);
          if (prose.length >= 60) {
            sectionTitle = best.line;
            aspectMatched = rawAspect;
            doc = {
              ...doc,
              extract: prose,
              canonicalUrl: best.anchor ? `${doc.canonicalUrl}#${best.anchor}` : doc.canonicalUrl,
            };
            break;
          }
        }
      }
    } catch {
      // Non-fatal
    }
  }

  let crossLangTitle: string | undefined;
  try {
    const targetLang = lang === 'en' ? 'ar' : 'en';
    const llUrl = `https://${host}/w/api.php?action=query&prop=langlinks&lllang=${targetLang}&redirects=1&titles=${encodeURIComponent(doc.title || topic)}&format=json`;
    const llOutcome = await fetchAllowlistedUrl(llUrl);
    if (llOutcome.ok && llOutcome.bodyText) {
      const llJson = JSON.parse(llOutcome.bodyText) as {
        query?: { pages?: Record<string, { langlinks?: Array<{ '*': string }> }> };
      };
      const pages = llJson?.query?.pages;
      if (pages) {
        for (const page of Object.values(pages)) {
          const first = page?.langlinks?.[0]?.['*'];
          if (typeof first === 'string' && first.trim().length > 0) {
            crossLangTitle = first.trim();
            break;
          }
        }
      }
    }
  } catch {
    // Optional cross-language bridge
  }

  const fetchedAt = new Date().toISOString();
  const canonicalPayload = JSON.stringify({
    aspectMatched: aspectMatched ?? null,
    canonicalUrl: doc.canonicalUrl,
    crossLangTitle: crossLangTitle ?? null,
    description: doc.description,
    extract: doc.extract,
    lang,
    sectionTitle: sectionTitle ?? null,
    sourceHost: outcome.host,
    title: doc.title,
  });
  const sourceSha256 = computeServerSha256(canonicalPayload);

  const result = {
    status: 200,
    body: {
      ok: true,
      lang,
      sourceHost: outcome.host,
      sourceUrl: doc.canonicalUrl,
      apiUrl: outcome.finalUrl,
      title: doc.title,
      crossLangTitle,
      description: doc.description,
      extract: doc.extract,
      sectionTitle,
      aspectMatched,
      httpStatus: outcome.httpStatus,
      fetchedAt,
      sourceSha256,
    },
  };
  if (webSotLookupCache.size >= WEB_SOT_CACHE_MAX) {
    const oldestKey = webSotLookupCache.keys().next().value;
    if (oldestKey) webSotLookupCache.delete(oldestKey);
  }
  webSotLookupCache.set(cacheKey, { expiresAt: Date.now() + WEB_SOT_CACHE_TTL_MS, result });
  return result;
}
