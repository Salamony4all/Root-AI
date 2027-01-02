import {
  computeServerSha256,
  stripHtmlToPlainText,
  validatePublicWebUrl,
} from './webSotGuard';
import { fetchPublicWebUrl, parseSotDocument } from './webSotService';

export interface OpenWebSearchResult {
  readonly source:
    | 'web_article'
    | 'news'
    | 'wikipedia_en'
    | 'wikipedia_ar'
    | 'openalex'
    | 'arxiv'
    | 'hackernews'
    | 'stackexchange';
  readonly sourceHost: string;
  readonly title: string;
  readonly snippet: string;
  readonly url: string;
  readonly score: number;
}

export interface OpenWebSoilResponse {
  readonly ok: true;
  readonly lang: 'en' | 'ar';
  readonly mode: 'direct_url' | 'open_web_search';
  readonly sourceHost: string;
  readonly sourceUrl: string;
  readonly apiUrl: string;
  readonly title: string;
  readonly description: string;
  readonly extract: string;
  readonly extraSources: readonly { title: string; url: string; host: string; snippet: string }[];
  readonly httpStatus: number;
  readonly fetchedAt: string;
  readonly sourceSha256: string;
}

export interface OpenWebSoilError {
  readonly ok: false;
  readonly error: string;
  readonly httpStatus?: number;
}

const PUBLIC_URL_RE = /https?:\/\/[^\s<>"'`)\]]+/i;

function isArabicText(text: string): boolean {
  return /[\u0600-\u06FF]/.test(text);
}

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/^<!\[CDATA\[([\s\S]*?)\]\]>$/i, '$1')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const n = parseInt(hex, 16);
      return Number.isFinite(n) && n >= 32 && n <= 0x10ffff ? String.fromCodePoint(n) : ' ';
    })
    .replace(/&#(\d+);/g, (_, code) => {
      const n = Number(code);
      return Number.isFinite(n) && n >= 32 && n <= 0x10ffff ? String.fromCodePoint(n) : ' ';
    })
    .trim();
}

/**
 * Unwraps Bing News RSS redirect links (`apiclick.aspx?...&url=...`) into the
 * direct public publisher URL, validated via `validatePublicWebUrl`.
 */
export function unwrapBingApiclickUrl(rawLink: string): string | null {
  const decoded = decodeXmlEntities(rawLink);
  try {
    const parsed = new URL(decoded);
    const inner = parsed.searchParams.get('url');
    const candidate = inner ? inner.trim() : decoded;
    const check = validatePublicWebUrl(candidate);
    return check.valid && check.normalizedUrl ? check.normalizedUrl : null;
  } catch {
    return null;
  }
}

export function extractFirstPublicUrl(text: string): string | null {
  const m = text.match(PUBLIC_URL_RE);
  if (!m) return null;
  const cleaned = m[0].replace(/[.,;:!?]+$/, '');
  const check = validatePublicWebUrl(cleaned);
  return check.valid && check.normalizedUrl ? check.normalizedUrl : null;
}

function parseRssItems(xml: string, limit = 6): Array<{ title: string; link: string; description: string }> {
  const out: Array<{ title: string; link: string; description: string }> = [];
  const itemRe = /<item\b[^>]*>([\s\S]*?)<\/item>/gi;
  let m: RegExpExecArray | null;
  while ((m = itemRe.exec(xml)) !== null && out.length < limit) {
    const block = m[1];
    const titleM = block.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
    const linkM = block.match(/<link\b[^>]*>([\s\S]*?)<\/link>/i);
    const descM = block.match(/<description\b[^>]*>([\s\S]*?)<\/description>/i);
    const title = titleM ? stripHtmlToPlainText(decodeXmlEntities(titleM[1]), 220) : '';
    const link = linkM ? decodeXmlEntities(linkM[1]) : '';
    const description = descM ? stripHtmlToPlainText(decodeXmlEntities(descM[1]), 420) : '';
    if (title && link) {
      out.push({ title, link, description });
    }
  }
  return out;
}

function parseArxivEntries(xml: string, limit = 3): OpenWebSearchResult[] {
  const out: OpenWebSearchResult[] = [];
  const entryRe = /<entry\b[^>]*>([\s\S]*?)<\/entry>/gi;
  let m: RegExpExecArray | null;
  while ((m = entryRe.exec(xml)) !== null && out.length < limit) {
    const block = m[1];
    const idM = block.match(/<id>([\s\S]*?)<\/id>/i);
    const titleM = block.match(/<title>([\s\S]*?)<\/title>/i);
    const sumM = block.match(/<summary>([\s\S]*?)<\/summary>/i);
    const rawUrl = idM ? decodeXmlEntities(idM[1]).replace(/^http:\/\//i, 'https://') : '';
    const check = validatePublicWebUrl(rawUrl);
    if (!check.valid || !check.normalizedUrl || !check.host) continue;
    const title = titleM ? stripHtmlToPlainText(decodeXmlEntities(titleM[1]), 200) : '';
    const snippet = sumM ? stripHtmlToPlainText(decodeXmlEntities(sumM[1]), 420) : '';
    if (title) {
      out.push({
        source: 'arxiv',
        sourceHost: check.host,
        title,
        snippet,
        url: check.normalizedUrl,
        score: 0,
      });
    }
  }
  return out;
}

function extractQueryStems(query: string): string[] {
  const stop = new Set([
    'the', 'and', 'for', 'with', 'from', 'that', 'this', 'what', 'why', 'how', 'when', 'where',
    'does', 'did', 'are', 'was', 'were', 'can', 'will', 'about', 'into', 'over', 'read', 'search',
    'find', 'web', 'open', 'tell', 'explain',
    'ما', 'من', 'في', 'على', 'إلى', 'عن', 'هل', 'كيف', 'لماذا', 'هو', 'هي', 'هذا', 'هذه', 'ابحث', 'اقرأ',
  ]);
  return query
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 2 && !stop.has(w))
    .map((w) => (w.length > 5 && /^[a-z]+$/.test(w) ? w.replace(/(?:ing|tion|sion|ment|ies|ed|es|s)$/, '') : w));
}

const NOISE_TITLE_TERMS = [
  'cream', 'soda', 'beverage', 'drink', 'cocktail', 'recipe',
  'album', 'song', 'film', 'movie', 'novel', 'fictional', 'episode',
  'band', 'character', 'video game', 'tv series', 'foundation', 'corporation',
];

function scoreResultRelevance(
  item: { title: string; snippet: string; source: OpenWebSearchResult['source'] },
  stems: readonly string[],
  rawQueryLower: string
): number {
  const lowTitle = item.title.toLowerCase();
  const lowSnip = item.snippet.toLowerCase();
  const combined = `${lowTitle} ${lowSnip}`;
  let score = 0;
  let titleHits = 0;
  for (const st of stems) {
    if (lowTitle.includes(st)) {
      score += 4;
      titleHits += 1;
    }
    if (lowSnip.includes(st)) score += 2;
  }
  if (stems.length > 0 && titleHits >= Math.min(2, stems.length)) score += 2;
  if (item.snippet.length >= 60) score += 1;
  if (item.source === 'wikipedia_en' || item.source === 'wikipedia_ar') {
    score += 1.5;
    // Reward exact canonical title alignment and penalize unrequested extra title words
    const normTitle = lowTitle.replace(/[^\p{L}\p{N}\s-]/gu, '').trim();
    const normQuery = rawQueryLower.replace(/[^\p{L}\p{N}\s-]/gu, '').trim();
    if (
      normTitle === normQuery ||
      normTitle === `${normQuery}s` ||
      normQuery === `${normTitle}s`
    ) {
      score += 10;
    } else {
      const titleWords = normTitle.split(/\s+/).filter(Boolean);
      const extraWords = titleWords.filter(
        (tw) => !stems.some((st) => tw.includes(st) || st.includes(tw))
      ).length;
      if (titleWords.length <= 2 && titleHits >= 1 && extraWords === 0) score += 2;
      if (extraWords > 0) score -= extraWords * 2;
    }
  }
  if (item.source === 'web_article') score += 1.5;
  if (/\(disambiguation\)|may refer to/i.test(combined)) score -= 12;
  for (const noise of NOISE_TITLE_TERMS) {
    if (!rawQueryLower.includes(noise) && combined.includes(noise)) {
      score -= 8;
    }
  }
  return score;
}

/**
 * Full open-web search across multiple live public web sources (publisher articles,
 * news, Wikipedia EN/AR, OpenAlex, arXiv, Hacker News, StackExchange) with zero
 * domain allowlist restrictions on resulting publisher URLs.
 */
export async function searchFullOpenWeb(params: {
  rawQuery: string;
  lang?: 'en' | 'ar';
  limit?: number;
  _allowSuggestionRetry?: boolean;
}): Promise<{
  ok: true;
  query: string;
  correctedQuery?: string;
  lang: 'en' | 'ar';
  results: OpenWebSearchResult[];
  sourcesQueried: string[];
}> {
  const query = params.rawQuery.trim().replace(/\s+/g, ' ').slice(0, 200);
  const lang: 'en' | 'ar' = params.lang ?? (isArabicText(query) ? 'ar' : 'en');
  const limit = Math.min(Math.max(params.limit ?? 12, 3), 20);
  const stems = extractQueryStems(query);

  const wikiHost = lang === 'ar' ? 'ar.wikipedia.org' : 'en.wikipedia.org';
  const bingSetLang = lang === 'ar' ? 'ar' : 'en-US';
  const gnewsHl = lang === 'ar' ? 'ar&gl=EG&ceid=EG:ar' : 'en-US&gl=US&ceid=US:en';

  const urls = {
    bingNews: `https://www.bing.com/news/search?format=rss&setlang=${bingSetLang}&q=${encodeURIComponent(query)}`,
    googleNews: `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=${gnewsHl}`,
    wiki: `https://${wikiHost}/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&srlimit=4&format=json`,
    openAlex: `https://api.openalex.org/works?search=${encodeURIComponent(query)}&per-page=3&select=id,display_name,publication_year,cited_by_count,doi,primary_location`,
    arxiv: `https://export.arxiv.org/api/query?search_query=all:${encodeURIComponent(query)}&max_results=3`,
    hn: `https://hn.algolia.com/api/v1/search?query=${encodeURIComponent(query)}&hitsPerPage=3`,
    stackExchange: `https://api.stackexchange.com/2.3/search/advanced?order=desc&sort=relevance&q=${encodeURIComponent(query)}&site=stackoverflow&pagesize=3`,
  };

  const sourcesQueried = [
    'open-web:bing-articles',
    'open-web:google-news',
    wikiHost,
    'api.openalex.org',
    'export.arxiv.org',
    'hn.algolia.com',
    'api.stackexchange.com',
  ];

  const wordCount = query.split(/\s+/).filter(Boolean).length;
  const wikiDirectUrl =
    wordCount >= 1 && wordCount <= 4
      ? `https://${wikiHost}/api/rest_v1/page/summary/${encodeURIComponent(query.replace(/\s+/g, '_'))}`
      : '';

  const [bingRes, gnewsRes, wikiRes, wikiDirectRes, oaRes, arxivRes, hnRes, seRes] = await Promise.all([
    fetchPublicWebUrl(urls.bingNews, { timeoutMs: 6000, maxBytes: 180_000 }),
    fetchPublicWebUrl(urls.googleNews, { timeoutMs: 6000, maxBytes: 180_000 }),
    fetchPublicWebUrl(urls.wiki, { timeoutMs: 6000, maxBytes: 180_000 }),
    wikiDirectUrl
      ? fetchPublicWebUrl(wikiDirectUrl, { timeoutMs: 5000, maxBytes: 120_000 })
      : Promise.resolve({ ok: false, httpStatus: 0, finalUrl: '', host: '', contentType: '', bodyText: '' }),
    fetchPublicWebUrl(urls.openAlex, { timeoutMs: 6000, maxBytes: 180_000 }),
    fetchPublicWebUrl(urls.arxiv, { timeoutMs: 6000, maxBytes: 180_000 }),
    lang === 'en'
      ? fetchPublicWebUrl(urls.hn, { timeoutMs: 5000, maxBytes: 120_000 })
      : Promise.resolve({ ok: false, httpStatus: 0, finalUrl: '', host: '', contentType: '', bodyText: '' }),
    lang === 'en'
      ? fetchPublicWebUrl(urls.stackExchange, { timeoutMs: 5000, maxBytes: 120_000 })
      : Promise.resolve({ ok: false, httpStatus: 0, finalUrl: '', host: '', contentType: '', bodyText: '' }),
  ]);

  const rawResults: OpenWebSearchResult[] = [];

  if (wikiDirectRes.ok && wikiDirectRes.bodyText) {
    try {
      const direct = JSON.parse(wikiDirectRes.bodyText) as {
        type?: string;
        title?: string;
        extract?: string;
        content_urls?: { desktop?: { page?: string } };
      };
      if (
        direct.title &&
        direct.type !== 'disambiguation' &&
        direct.extract &&
        !/may refer to:/i.test(direct.extract)
      ) {
        const pageUrl =
          direct.content_urls?.desktop?.page ||
          `https://${wikiHost}/wiki/${encodeURIComponent(direct.title.replace(/ /g, '_'))}`;
        rawResults.push({
          source: lang === 'ar' ? 'wikipedia_ar' : 'wikipedia_en',
          sourceHost: wikiHost,
          title: direct.title,
          snippet: direct.extract.slice(0, 360),
          url: pageUrl,
          score: 0,
        });
      }
    } catch {
      // Non-fatal
    }
  }

  if (bingRes.ok && bingRes.bodyText) {
    for (const item of parseRssItems(bingRes.bodyText, 6)) {
      const targetUrl = unwrapBingApiclickUrl(item.link);
      if (!targetUrl) continue;
      const host = new URL(targetUrl).hostname.toLowerCase();
      rawResults.push({
        source: 'web_article',
        sourceHost: host,
        title: decodeXmlEntities(item.title),
        snippet: decodeXmlEntities(item.description),
        url: targetUrl,
        score: 0,
      });
    }
  }

  if (gnewsRes.ok && gnewsRes.bodyText) {
    for (const item of parseRssItems(gnewsRes.bodyText, 4)) {
      const check = validatePublicWebUrl(item.link);
      if (!check.valid || !check.normalizedUrl || !check.host) continue;
      rawResults.push({
        source: 'news',
        sourceHost: check.host,
        title: item.title,
        snippet: item.description,
        url: check.normalizedUrl,
        score: 0,
      });
    }
  }

  let wikiSuggestion: string | undefined;
  if (wikiRes.ok && wikiRes.bodyText) {
    try {
      const parsed = JSON.parse(wikiRes.bodyText) as {
        query?: {
          searchinfo?: { suggestion?: string };
          search?: Array<{ title?: string; snippet?: string }>;
        };
      };
      const rawSugg = parsed.query?.searchinfo?.suggestion?.trim();
      if (rawSugg && rawSugg.toLowerCase() !== query.toLowerCase()) {
        wikiSuggestion = rawSugg;
      }
      for (const hit of parsed.query?.search ?? []) {
        if (!hit.title) continue;
        const pageUrl = `https://${wikiHost}/wiki/${encodeURIComponent(hit.title.replace(/ /g, '_'))}`;
        rawResults.push({
          source: lang === 'ar' ? 'wikipedia_ar' : 'wikipedia_en',
          sourceHost: wikiHost,
          title: hit.title,
          snippet: stripHtmlToPlainText(hit.snippet ?? '', 360),
          url: pageUrl,
          score: 0,
        });
      }
    } catch {
      // Non-fatal
    }
  }

  if (oaRes.ok && oaRes.bodyText) {
    try {
      const parsed = JSON.parse(oaRes.bodyText) as {
        results?: Array<{
          display_name?: string;
          publication_year?: number;
          cited_by_count?: number;
          doi?: string;
          id?: string;
          primary_location?: { landing_page_url?: string };
        }>;
      };
      for (const w of parsed.results ?? []) {
        const candidateUrl = w.primary_location?.landing_page_url || w.doi || w.id || '';
        const check = validatePublicWebUrl(candidateUrl);
        if (!w.display_name || !check.valid || !check.normalizedUrl || !check.host) continue;
        rawResults.push({
          source: 'openalex',
          sourceHost: check.host,
          title: w.display_name,
          snippet: `Academic paper${w.publication_year ? ` (${w.publication_year})` : ''}${typeof w.cited_by_count === 'number' ? `, ${w.cited_by_count} citations` : ''}.`,
          url: check.normalizedUrl,
          score: 0,
        });
      }
    } catch {
      // Non-fatal
    }
  }

  if (arxivRes.ok && arxivRes.bodyText) {
    rawResults.push(...parseArxivEntries(arxivRes.bodyText, 3));
  }

  if (hnRes.ok && hnRes.bodyText) {
    try {
      const parsed = JSON.parse(hnRes.bodyText) as {
        hits?: Array<{ title?: string; url?: string; story_text?: string; objectID?: string }>;
      };
      for (const h of parsed.hits ?? []) {
        const target = h.url || (h.objectID ? `https://news.ycombinator.com/item?id=${h.objectID}` : '');
        const check = validatePublicWebUrl(target);
        if (!h.title || !check.valid || !check.normalizedUrl || !check.host) continue;
        rawResults.push({
          source: 'hackernews',
          sourceHost: check.host,
          title: h.title,
          snippet: stripHtmlToPlainText(h.story_text ?? `Article on ${check.host}`, 320),
          url: check.normalizedUrl,
          score: 0,
        });
      }
    } catch {
      // Non-fatal
    }
  }

  if (seRes.ok && seRes.bodyText) {
    try {
      const parsed = JSON.parse(seRes.bodyText) as {
        items?: Array<{ title?: string; link?: string; tags?: string[]; score?: number }>;
      };
      for (const it of parsed.items ?? []) {
        const check = validatePublicWebUrl(it.link ?? '');
        if (!it.title || !check.valid || !check.normalizedUrl || !check.host) continue;
        rawResults.push({
          source: 'stackexchange',
          sourceHost: check.host,
          title: decodeXmlEntities(it.title),
          snippet: `Stack Overflow Q&A${it.tags?.length ? ` [${it.tags.slice(0, 4).join(', ')}]` : ''}.`,
          url: check.normalizedUrl,
          score: 0,
        });
      }
    } catch {
      // Non-fatal
    }
  }

  const seenUrls = new Set<string>();
  const rawQueryLower = query.toLowerCase();
  const scored: OpenWebSearchResult[] = [];
  for (const r of rawResults) {
    const key = r.url.replace(/\/$/, '').toLowerCase();
    if (seenUrls.has(key)) continue;
    seenUrls.add(key);
    scored.push({
      ...r,
      score: scoreResultRelevance(r, stems, rawQueryLower),
    });
  }

  scored.sort((a, b) => b.score - a.score);

  const allowRetry = params._allowSuggestionRetry !== false;
  const topScore = scored[0]?.score ?? 0;
  const hasWikiHit = rawResults.some(
    (r) => r.source === 'wikipedia_en' || r.source === 'wikipedia_ar'
  );
  if (allowRetry && !hasWikiHit && !wikiSuggestion && query.length >= 4 && !query.includes('~')) {
    const fuzzyQuery = query
      .split(/\s+/)
      .map((w) => (w.length >= 4 ? `${w}~` : w))
      .join(' ');
    const fuzzyUrl = `https://${wikiHost}/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(fuzzyQuery)}&srlimit=6&format=json`;
    const fuzzyRes = await fetchPublicWebUrl(fuzzyUrl, { timeoutMs: 5000, maxBytes: 120_000 });
    if (fuzzyRes.ok && fuzzyRes.bodyText) {
      try {
        const fp = JSON.parse(fuzzyRes.bodyText) as {
          query?: { search?: Array<{ title?: string }> };
        };
        const titles = (fp.query?.search ?? [])
          .map((h) => h.title?.trim() ?? '')
          .filter((t) => Boolean(t) && !/\(disambiguation\)/i.test(t));
        const damerau = (a: string, b: string): number => {
          const m = a.length;
          const n = b.length;
          const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
          for (let i = 0; i <= m; i++) dp[i][0] = i;
          for (let j = 0; j <= n; j++) dp[0][j] = j;
          for (let i = 1; i <= m; i++) {
            for (let j = 1; j <= n; j++) {
              const cost = a[i - 1] === b[j - 1] ? 0 : 1;
              let best = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
              if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
                best = Math.min(best, dp[i - 2][j - 2] + 1);
              }
              dp[i][j] = best;
            }
          }
          return dp[m][n];
        };
        const qLow = query.toLowerCase();
        const maxDist = Math.max(2, Math.floor(qLow.length * 0.35));
        const ranked = titles
          .map((t) => ({ title: t, dist: damerau(qLow, t.toLowerCase()) }))
          .filter((c) => c.dist <= maxDist)
          .sort((a, b) => a.dist - b.dist || a.title.length - b.title.length);
        if (ranked[0]) {
          wikiSuggestion = ranked[0].title;
        }
      } catch {
        // Non-fatal
      }
    }
  }
  const topWikiScore = scored
    .filter((r) => r.source === 'wikipedia_en' || r.source === 'wikipedia_ar')
    .reduce((best, r) => Math.max(best, r.score), 0);
  if (allowRetry && wikiSuggestion && (!hasWikiHit || topWikiScore < 3 || topScore < 3)) {
    const retried = await searchFullOpenWeb({
      rawQuery: wikiSuggestion,
      lang,
      limit,
      _allowSuggestionRetry: false,
    });
    if (retried.results.length > 0) {
      return {
        ...retried,
        correctedQuery: wikiSuggestion,
      };
    }
  }

  return {
    ok: true,
    query,
    lang,
    results: scored.slice(0, limit),
    sourcesQueried,
  };
}

// Short-TTL bounded cache for live open-web soil queries
const OPEN_SOIL_CACHE_TTL_MS = 10 * 60 * 1000;
const OPEN_SOIL_CACHE_MAX = 120;
const openSoilCache = new Map<string, { expiresAt: number; payload: OpenWebSoilResponse }>();

async function fetchWikipediaPlainExtract(title: string, lang: 'en' | 'ar'): Promise<string> {
  const host = lang === 'ar' ? 'ar.wikipedia.org' : 'en.wikipedia.org';
  const apiUrl = `https://${host}/w/api.php?action=query&prop=extracts&explaintext=1&titles=${encodeURIComponent(title)}&format=json`;
  const res = await fetchPublicWebUrl(apiUrl, { timeoutMs: 6000, maxBytes: 256_000 });
  if (res.ok && res.bodyText) {
    try {
      const data = JSON.parse(res.bodyText) as {
        query?: { pages?: Record<string, { extract?: string }> };
      };
      const pages = Object.values(data.query?.pages ?? {});
      const text = (pages[0]?.extract ?? '').slice(0, 18000);
      if (text.length >= 120) return text;
    } catch {
      // Fall through to REST summary fallback
    }
  }
  const restUrl = `https://${host}/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/\s+/g, '_'))}`;
  const restRes = await fetchPublicWebUrl(restUrl, { timeoutMs: 5000, maxBytes: 120_000 });
  if (!restRes.ok || !restRes.bodyText) return '';
  try {
    const data = JSON.parse(restRes.bodyText) as { extract?: string };
    return (data.extract ?? '').slice(0, 18000);
  } catch {
    return '';
  }
}

/**
 * Full open-web soil retrieval:
 *  - Mode 1 (Direct URL): Fetches ANY public http/https webpage live and extracts readable text.
 *  - Mode 2 (Open-Web Search): Searches across public web articles, news, Wikipedia EN/AR,
 *    OpenAlex, arXiv, StackExchange, and Hacker News, then live-fetches top public pages
 *    from any domain to assemble rich, source-attributed soil for Mīzān's algebraic engine.
 */
export async function fetchOpenWebSoil(params: {
  rawQuery?: string;
  rawUrl?: string;
  lang?: 'en' | 'ar';
}): Promise<{ status: number; body: OpenWebSoilResponse | OpenWebSoilError }> {
  const explicitUrl = params.rawUrl?.trim() || extractFirstPublicUrl(params.rawQuery ?? '');
  const rawQuery = (params.rawQuery ?? '').trim();

  if (explicitUrl) {
    const check = validatePublicWebUrl(explicitUrl);
    if (!check.valid || !check.normalizedUrl || !check.host) {
      return {
        status: 403,
        body: { ok: false, error: check.reason ?? 'Blocked URL.', httpStatus: 403 },
      };
    }

    const cacheKey = `url:${check.normalizedUrl}`;
    const hit = openSoilCache.get(cacheKey);
    if (hit && hit.expiresAt > Date.now()) {
      return { status: 200, body: hit.payload };
    }

    const outcome = await fetchPublicWebUrl(check.normalizedUrl);
    if (!outcome.ok) {
      return {
        status: outcome.httpStatus >= 400 ? outcome.httpStatus : 502,
        body: {
          ok: false,
          error: outcome.error ?? `Failed to fetch ${check.normalizedUrl}.`,
          httpStatus: outcome.httpStatus,
        },
      };
    }

    const doc = parseSotDocument(outcome);
    const detectedLang: 'en' | 'ar' =
      params.lang ?? (isArabicText(`${doc.title} ${doc.extract.slice(0, 400)}`) ? 'ar' : 'en');
    const fetchedAt = new Date().toISOString();
    const payload: OpenWebSoilResponse = {
      ok: true,
      lang: detectedLang,
      mode: 'direct_url',
      sourceHost: outcome.host,
      sourceUrl: doc.canonicalUrl,
      apiUrl: outcome.finalUrl,
      title: doc.title,
      description: doc.description,
      extract: doc.extract,
      extraSources: [],
      httpStatus: outcome.httpStatus,
      fetchedAt,
      sourceSha256: computeServerSha256(
        JSON.stringify({ url: doc.canonicalUrl, title: doc.title, extract: doc.extract })
      ),
    };

    if (openSoilCache.size >= OPEN_SOIL_CACHE_MAX) {
      const oldest = openSoilCache.keys().next().value;
      if (oldest) openSoilCache.delete(oldest);
    }
    openSoilCache.set(cacheKey, { expiresAt: Date.now() + OPEN_SOIL_CACHE_TTL_MS, payload });
    return { status: 200, body: payload };
  }

  if (!rawQuery || rawQuery.length > 300) {
    return {
      status: 400,
      body: { ok: false, error: 'Provide a search query or a public HTTP/HTTPS URL.' },
    };
  }

  const lang: 'en' | 'ar' = params.lang ?? (isArabicText(rawQuery) ? 'ar' : 'en');
  const cacheKey = `q:${lang}:${rawQuery.toLowerCase()}`;
  const hit = openSoilCache.get(cacheKey);
  if (hit && hit.expiresAt > Date.now()) {
    return { status: 200, body: hit.payload };
  }

  const search = await searchFullOpenWeb({ rawQuery, lang, limit: 12 });
  if (!search.results.length) {
    return {
      status: 404,
      body: { ok: false, error: `No public web results found for "${rawQuery}".` },
    };
  }

  // Gather live full-text content from top relevant Wikipedia hit (if any) + top 2 external public web pages
  const wikiCandidate = search.results.find(
    (r) => (r.source === 'wikipedia_en' || r.source === 'wikipedia_ar') && r.score >= 3
  );
  const externalCandidates = search.results
    .filter(
      (r) =>
        r.source !== 'wikipedia_en' &&
        r.source !== 'wikipedia_ar' &&
        r.sourceHost !== 'news.google.com' &&
        r.score >= 2
    )
    .slice(0, 2);

  const [wikiExtract, ...externalPages] = await Promise.all([
    wikiCandidate ? fetchWikipediaPlainExtract(wikiCandidate.title, lang) : Promise.resolve(''),
    ...externalCandidates.map((c) => fetchPublicWebUrl(c.url, { timeoutMs: 6500, maxBytes: 256_000 })),
  ]);

  const extractBlocks: string[] = [];
  const extraSources: Array<{ title: string; url: string; host: string; snippet: string }> = [];

  if (wikiCandidate && wikiExtract.length >= 120) {
    extractBlocks.push(wikiExtract.slice(0, 12000));
    extraSources.push({
      title: wikiCandidate.title,
      url: wikiCandidate.url,
      host: wikiCandidate.sourceHost,
      snippet: wikiCandidate.snippet,
    });
  }

  for (let i = 0; i < externalCandidates.length; i++) {
    const cand = externalCandidates[i];
    const page = externalPages[i];
    if (page && page.ok && page.bodyText) {
      const parsedDoc = parseSotDocument(page);
      if (parsedDoc.extract && parsedDoc.extract.length >= 120) {
        extractBlocks.push(parsedDoc.extract.slice(0, 6000));
        extraSources.push({
          title: parsedDoc.title || cand.title,
          url: parsedDoc.canonicalUrl || cand.url,
          host: page.host || cand.sourceHost,
          snippet: cand.snippet || parsedDoc.description,
        });
        continue;
      }
    }
    if (cand.snippet && cand.snippet.length >= 30) {
      extractBlocks.push(`${cand.title}. ${cand.snippet}`);
      extraSources.push({
        title: cand.title,
        url: cand.url,
        host: cand.sourceHost,
        snippet: cand.snippet,
      });
    }
  }

  // Prefer direct publisher URLs first; only fall back to opaque news.google.com redirect links if needed
  const remainingDirect = search.results.filter(
    (r) => r.score >= 2 && r.sourceHost !== 'news.google.com' && !extraSources.some((s) => s.url === r.url)
  );
  const remainingFallback = search.results.filter(
    (r) => r.score >= 2 && r.sourceHost === 'news.google.com' && !extraSources.some((s) => s.url === r.url)
  );
  for (const r of remainingDirect.slice(0, 6)) {
    if (extraSources.length >= 6) break;
    if (r.snippet && r.snippet.length >= 30) {
      extractBlocks.push(`${r.title}. ${r.snippet}`);
    }
    extraSources.push({
      title: r.title,
      url: r.url,
      host: r.sourceHost,
      snippet: r.snippet,
    });
  }
  if (extraSources.length < 3) {
    for (const r of remainingFallback.slice(0, 3 - extraSources.length)) {
      if (r.snippet && r.snippet.length >= 30) {
        extractBlocks.push(`${r.title}. ${r.snippet}`);
      }
      extraSources.push({
        title: r.title,
        url: r.url,
        host: r.sourceHost,
        snippet: r.snippet,
      });
    }
  }

  const primary = extraSources[0] ?? {
    title: search.results[0].title,
    url: search.results[0].url,
    host: search.results[0].sourceHost,
    snippet: search.results[0].snippet,
  };

  const combinedExtract = extractBlocks.join('\n\n').slice(0, 22000) || primary.snippet;
  const fetchedAt = new Date().toISOString();
  const payload: OpenWebSoilResponse = {
    ok: true,
    lang,
    mode: 'open_web_search',
    sourceHost: primary.host,
    sourceUrl: primary.url,
    apiUrl: `/api/web-sot/open-soil`,
    title: primary.title,
    description: search.correctedQuery
      ? `Live open-web research for "${search.correctedQuery}" (spelling corrected from "${rawQuery}") across ${extraSources.length} source(s)`
      : `Live open-web research across ${extraSources.length} source(s)`,
    extract: combinedExtract,
    extraSources: extraSources.slice(0, 6),
    httpStatus: 200,
    fetchedAt,
    sourceSha256: computeServerSha256(
      JSON.stringify({
        query: rawQuery,
        primaryUrl: primary.url,
        sources: extraSources.slice(0, 6).map((s) => s.url),
        extractLen: combinedExtract.length,
      })
    ),
  };

  if (openSoilCache.size >= OPEN_SOIL_CACHE_MAX) {
    const oldest = openSoilCache.keys().next().value;
    if (oldest) openSoilCache.delete(oldest);
  }
  openSoilCache.set(cacheKey, { expiresAt: Date.now() + OPEN_SOIL_CACHE_TTL_MS, payload });

  return { status: 200, body: payload };
}
