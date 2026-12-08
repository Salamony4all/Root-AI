import express from 'express';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';
import {
  computeServerSha256,
  sanitizeTopicQuery,
  stripHtmlToPlainText,
  TRUSTED_SOT_HOSTS,
  validateTrustedSotUrl,
} from './src/server/webSotGuard';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const MAX_RESPONSE_BYTES = 262_144; // 256 KB hard cap
const FETCH_TIMEOUT_MS = 8_000;
const USER_AGENT = 'MizanSymbolicVerifier/1.0 (+deterministic-web-sot)';

interface SafeFetchOutcome {
  ok: boolean;
  httpStatus: number;
  finalUrl: string;
  host: string;
  contentType: string;
  bodyText: string;
  error?: string;
}

async function fetchAllowlistedUrl(rawUrl: string, maxRedirects = 2): Promise<SafeFetchOutcome> {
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

      // Handle redirects safely by validating the redirect target against the allowlist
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

interface ParsedSotDocument {
  title: string;
  description: string;
  extract: string;
  canonicalUrl: string;
  pageType: string;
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

function parseSotDocument(outcome: SafeFetchOutcome): ParsedSotDocument {
  if (outcome.contentType.includes('application/json')) {
    try {
      const data = JSON.parse(outcome.bodyText) as Record<string, unknown>;
      // Wikipedia REST v1 summary shape
      if (typeof data.extract === 'string' || typeof data.title === 'string') {
        const contentUrls = data.content_urls as
          | { desktop?: { page?: string } }
          | undefined;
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
      // REST Countries array shape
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
        description: 'Structured JSON Source of Truth',
        extract: JSON.stringify(data).slice(0, 1500),
        canonicalUrl: outcome.finalUrl,
        pageType: 'json',
      };
    } catch {
      // Fall through to plain text
    }
  }

  const plain = stripHtmlToPlainText(outcome.bodyText, 2000);
  const titleMatch = outcome.bodyText.match(/<title[^>]*>([^<]+)<\/title>/i);
  return {
    title: titleMatch ? stripHtmlToPlainText(titleMatch[1], 120) : outcome.host,
    description: 'Web Source of Truth Document',
    extract: plain,
    canonicalUrl: outcome.finalUrl,
    pageType: 'html',
  };
}

async function startServer() {
  const app = express();
  const PORT = 3000;

  const memoryCheckpointPath = path.resolve(__dirname, '.mizan-memory.json');

  // Durable Cross-Session Knowledge & Neural Checkpoint Endpoints (registered before 64kb limit)
  app.get('/api/memory/snapshot', async (_req, res) => {
    try {
      const raw = await fs.readFile(memoryCheckpointPath, 'utf-8');
      const snapshot = JSON.parse(raw);
      res.json({ ok: true, snapshot });
    } catch {
      res.json({ ok: true, snapshot: null });
    }
  });

  app.post('/api/memory/snapshot', express.json({ limit: '4mb' }), async (req, res) => {
    try {
      const snapshot = req.body?.snapshot;
      if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) {
        res.status(400).json({ ok: false, error: 'Invalid memory snapshot payload.' });
        return;
      }
      await fs.writeFile(memoryCheckpointPath, JSON.stringify(snapshot), 'utf-8');
      res.json({ ok: true, updatedAt: snapshot.updatedAt ?? Date.now() });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to write memory checkpoint.',
      });
    }
  });

  app.delete('/api/memory/snapshot', async (_req, res) => {
    try {
      await fs.unlink(memoryCheckpointPath);
    } catch {
      // File may not exist
    }
    res.json({ ok: true });
  });

  app.use(express.json({ limit: '64kb' }));

  // 1. Return curated allowlisted Web SOT hosts
  app.get('/api/web-sot/sources', (_req, res) => {
    res.json({
      ok: true,
      sources: TRUSTED_SOT_HOSTS,
    });
  });

  // 2. Live Topic Lookup against Wikipedia REST Summary API (EN or AR)
  app.get('/api/web-sot/lookup', async (req, res) => {
    const rawQ = typeof req.query.q === 'string' ? req.query.q : '';
    const lang = req.query.lang === 'ar' ? 'ar' : 'en';
    const rawTopic = sanitizeTopicQuery(rawQ);

    if (!rawTopic) {
      res.status(400).json({
        ok: false,
        error: 'Provide a clean topic name (e.g. "Muscat", "Cairo", "Socrates", or "مسقط").',
      });
      return;
    }

    const topic =
      lang === 'en'
        ? CONCEPTUAL_TOPIC_ALIASES_EN[rawTopic.toLowerCase()] ?? rawTopic
        : rawTopic;

    const host = lang === 'ar' ? 'ar.wikipedia.org' : 'en.wikipedia.org';
    const slug = encodeURIComponent(topic.replace(/\s+/g, '_'));
    let targetUrl = `https://${host}/api/rest_v1/page/summary/${slug}`;

    let outcome = await fetchAllowlistedUrl(targetUrl);
    let doc: ParsedSotDocument | null = outcome.ok ? parseSotDocument(outcome) : null;

    const needsSearchFallback =
      !outcome.ok ||
      !doc ||
      isDisambiguationSotDoc(doc) ||
      isPopCultureMediaSotDoc(doc, rawTopic);

    // Fallback: if exact title summary returned 404, a disambiguation page, or a pop-culture
    // media work (song/band/film) when the user asked a conceptual question, search MediaWiki
    // on the exact same allowlisted host and pick the first clean encyclopedic article.
    if (needsSearchFallback) {
      let foundCleanCandidate = false;
      try {
        const searchQueries =
          doc && (isDisambiguationSotDoc(doc) || isPopCultureMediaSotDoc(doc, rawTopic)) && lang === 'en'
            ? [`${topic} concept`, topic]
            : [topic];

        for (const sq of searchQueries) {
          if (foundCleanCandidate) break;
          const searchUrl = `https://${host}/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(sq)}&srlimit=8&format=json`;
          const searchOutcome = await fetchAllowlistedUrl(searchUrl);
          if (!searchOutcome.ok || !searchOutcome.bodyText) continue;

          const searchJson = JSON.parse(searchOutcome.bodyText) as {
            query?: { search?: Array<{ title?: string; snippet?: string }> };
          };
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

          for (const cand of filteredCandidates.slice(0, 5)) {
            const candUrl = `https://${host}/api/rest_v1/page/summary/${encodeURIComponent(cand.title.replace(/\s+/g, '_'))}`;
            const candOutcome = await fetchAllowlistedUrl(candUrl);
            if (!candOutcome.ok) continue;
            const candDoc = parseSotDocument(candOutcome);
            if (isDisambiguationSotDoc(candDoc)) continue;
            if (isPopCultureMediaSotDoc(candDoc, rawTopic)) continue;

            targetUrl = candUrl;
            outcome = candOutcome;
            doc = candDoc;
            foundCleanCandidate = true;
            break;
          }
        }
      } catch {
        // Fall through cleanly
      }

      if (!foundCleanCandidate && doc && (isDisambiguationSotDoc(doc) || isPopCultureMediaSotDoc(doc, rawTopic))) {
        // Reject pop-culture/disambiguation hijack cleanly so Mīzān uses its Arabic Core Lexicon/Ontology
        res.status(200).json({
          ok: false,
          sourceHost: host,
          sourceUrl: targetUrl,
          httpStatus: 404,
          error: `Filtered non-conceptual/media result ("${doc.title}") for "${rawTopic}".`,
        });
        return;
      }
    }

    if (!outcome.ok || !doc) {
      const isExpectedMiss = outcome.httpStatus === 404;
      res.status(isExpectedMiss ? 200 : outcome.httpStatus >= 400 ? outcome.httpStatus : 502).json({
        ok: false,
        sourceHost: host,
        sourceUrl: targetUrl,
        httpStatus: outcome.httpStatus,
        error: outcome.error ?? `No Wikipedia summary found for "${rawTopic}".`,
      });
      return;
    }

    // Resolve the official cross-language Wikipedia title (AR title for EN topics, EN title for AR topics)
    // using the allowlisted Wikipedia MediaWiki API on the exact same host.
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
      // Optional cross-language bridge; never fail primary lookup
    }

    const fetchedAt = new Date().toISOString();
    const canonicalPayload = JSON.stringify({
      canonicalUrl: doc.canonicalUrl,
      crossLangTitle: crossLangTitle ?? null,
      description: doc.description,
      extract: doc.extract,
      lang,
      sourceHost: outcome.host,
      title: doc.title,
    });
    const sourceSha256 = computeServerSha256(canonicalPayload);

    res.json({
      ok: true,
      lang,
      sourceHost: outcome.host,
      sourceUrl: doc.canonicalUrl,
      apiUrl: outcome.finalUrl,
      title: doc.title,
      crossLangTitle,
      description: doc.description,
      extract: doc.extract,
      httpStatus: outcome.httpStatus,
      fetchedAt,
      sourceSha256,
    });
  });

  // 3. Direct Allowlisted HTTPS Source-of-Truth URL Fetch
  app.post('/api/web-sot/fetch', async (req, res) => {
    const rawUrl = typeof req.body?.url === 'string' ? req.body.url : '';
    const check = validateTrustedSotUrl(rawUrl);
    if (!check.valid || !check.normalizedUrl) {
      res.status(403).json({
        ok: false,
        error: check.reason ?? 'URL blocked by Source-of-Truth security allowlist.',
      });
      return;
    }

    const outcome = await fetchAllowlistedUrl(check.normalizedUrl);
    if (!outcome.ok) {
      res.status(outcome.httpStatus >= 400 ? outcome.httpStatus : 502).json({
        ok: false,
        sourceHost: outcome.host,
        sourceUrl: outcome.finalUrl,
        httpStatus: outcome.httpStatus,
        error: outcome.error ?? 'Failed to fetch Source-of-Truth URL.',
      });
      return;
    }

    const doc = parseSotDocument(outcome);
    const fetchedAt = new Date().toISOString();
    const canonicalPayload = JSON.stringify({
      canonicalUrl: doc.canonicalUrl,
      description: doc.description,
      extract: doc.extract,
      sourceHost: outcome.host,
      title: doc.title,
    });
    const sourceSha256 = computeServerSha256(canonicalPayload);

    res.json({
      ok: true,
      lang: outcome.host.startsWith('ar.') ? 'ar' : 'en',
      sourceHost: outcome.host,
      sourceUrl: doc.canonicalUrl,
      apiUrl: outcome.finalUrl,
      title: doc.title,
      description: doc.description,
      extract: doc.extract,
      httpStatus: outcome.httpStatus,
      fetchedAt,
      sourceSha256,
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Mīzān server with Web SOT proxy listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
