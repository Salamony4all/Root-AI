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
import {
  parseAndValidateGithubTarget,
  sanitizeGithubFilePath,
  validateGithubOwner,
  validateGithubRef,
  validateGithubRepo,
  validateTrustedGithubUrl,
} from './src/server/githubConnectorGuard';
import {
  extractTextFromCompressedPdf,
  runIsolatedJsSandbox,
} from './src/server/craftSandbox';
import { handleCraftJsonRpcRequest } from './src/engine/craftMcpBridge';
import { CRAFT_TOOL_REGISTRY } from './src/engine/craftRuntime';
import {
  createPdfDocument,
  createSvgBarChart,
  createWavAudio,
  synthesizeRasterCanvas,
} from './src/engine/craftSynthesizers';
import { parseRasterImageToSvg } from './src/engine/svgVisualParser';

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

async function fetchAllowlistedGithubUrl(rawUrl: string, maxRedirects = 2): Promise<SafeFetchOutcome> {
  let currentUrl = rawUrl;
  const ghToken = process.env.GITHUB_TOKEN?.trim();

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const check = validateTrustedGithubUrl(currentUrl);
    if (!check.valid || !check.normalizedUrl || !check.host) {
      return {
        ok: false,
        httpStatus: 403,
        finalUrl: rawUrl,
        host: check.host ?? '',
        contentType: '',
        bodyText: '',
        error: check.reason ?? 'Blocked GitHub URL.',
      };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

    try {
      const headers: Record<string, string> = {
        Accept:
          check.host === 'api.github.com'
            ? 'application/vnd.github+json'
            : 'text/plain, text/markdown;q=0.9, */*;q=0.5',
        'User-Agent': USER_AGENT,
      };
      if (ghToken && check.host === 'api.github.com') {
        headers.Authorization = `Bearer ${ghToken}`;
      }

      const response = await fetch(check.normalizedUrl, {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers,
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
            error: 'GitHub redirect limit exceeded or missing Location header.',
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
        error: response.ok ? undefined : `GitHub upstream returned HTTP ${response.status}.`,
      };
    } catch (err) {
      const msg =
        err instanceof Error && err.name === 'AbortError'
          ? 'GitHub connector request timed out after 8 seconds.'
          : err instanceof Error
            ? err.message
            : 'Network error contacting GitHub.';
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

const PRIORITY_INSTRUCTION_FILES = [
  'AGENTS.md',
  'SKILL.md',
  'CLAUDE.md',
  'CONTRIBUTING.md',
  'SECURITY.md',
  'README.md',
] as const;

interface GithubRepoInspectPayload {
  owner: string;
  repo: string;
  fullName: string;
  description: string;
  language: string;
  stars: number;
  defaultBranch: string;
  htmlUrl: string;
  topics: string[];
  rootFiles: Array<{ name: string; path: string; type: 'file' | 'dir'; size: number }>;
  discoveredSkillFile?: {
    path: string;
    rawUrl: string;
    content: string;
    sha256: string;
  };
  readmeExcerpt?: string;
}

async function inspectGithubRepository(
  owner: string,
  repo: string,
  preferredRef?: string
): Promise<{ ok: true; data: GithubRepoInspectPayload } | { ok: false; httpStatus: number; error: string }> {
  const metaOut = await fetchAllowlistedGithubUrl(
    `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`
  );
  if (!metaOut.ok) {
    return {
      ok: false,
      httpStatus: metaOut.httpStatus,
      error: metaOut.error ?? `Unable to fetch GitHub repository ${owner}/${repo}.`,
    };
  }

  let meta: Record<string, unknown>;
  try {
    meta = JSON.parse(metaOut.bodyText) as Record<string, unknown>;
  } catch {
    return { ok: false, httpStatus: 502, error: 'Malformed repository metadata from GitHub API.' };
  }

  const defaultBranch =
    preferredRef ||
    (typeof meta.default_branch === 'string' && validateGithubRef(meta.default_branch)) ||
    'main';

  const contentsOut = await fetchAllowlistedGithubUrl(
    `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents?ref=${encodeURIComponent(defaultBranch)}`
  );
  const rootFiles: Array<{ name: string; path: string; type: 'file' | 'dir'; size: number }> = [];
  if (contentsOut.ok) {
    try {
      const arr = JSON.parse(contentsOut.bodyText) as unknown;
      if (Array.isArray(arr)) {
        for (const item of arr) {
          if (item && typeof item === 'object') {
            const rec = item as Record<string, unknown>;
            const name = typeof rec.name === 'string' ? rec.name : '';
            const itemPath = typeof rec.path === 'string' ? rec.path : name;
            const itemType = rec.type === 'dir' ? 'dir' : 'file';
            const size = typeof rec.size === 'number' ? rec.size : 0;
            if (name) rootFiles.push({ name, path: itemPath, type: itemType, size });
          }
        }
      }
    } catch {
      // Non-fatal
    }
  }

  // Pick the highest-priority agent/skill instruction file (skip tiny redirect stubs like 11-byte CLAUDE.md)
  const fileNamesLower = new Map(rootFiles.filter((f) => f.type === 'file').map((f) => [f.name.toLowerCase(), f]));
  let discoveredSkillFile: GithubRepoInspectPayload['discoveredSkillFile'];
  for (const candidate of PRIORITY_INSTRUCTION_FILES) {
    const found = fileNamesLower.get(candidate.toLowerCase());
    if (!found || found.size < 80) continue;
    const rawUrl = `https://raw.githubusercontent.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/${encodeURIComponent(defaultBranch)}/${found.path}`;
    const rawOut = await fetchAllowlistedGithubUrl(rawUrl);
    if (rawOut.ok && rawOut.bodyText.trim().length >= 80) {
      discoveredSkillFile = {
        path: found.path,
        rawUrl: rawOut.finalUrl,
        content: rawOut.bodyText,
        sha256: computeServerSha256(rawOut.bodyText),
      };
      break;
    }
  }

  let readmeExcerpt: string | undefined;
  const readmeEntry = fileNamesLower.get('readme.md');
  if (readmeEntry && discoveredSkillFile?.path.toLowerCase() !== 'readme.md') {
    const readmeUrl = `https://raw.githubusercontent.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/${encodeURIComponent(defaultBranch)}/${readmeEntry.path}`;
    const readmeOut = await fetchAllowlistedGithubUrl(readmeUrl);
    if (readmeOut.ok && readmeOut.bodyText) {
      readmeExcerpt = stripHtmlToPlainText(readmeOut.bodyText, 480);
    }
  }

  const topicsRaw = Array.isArray(meta.topics)
    ? meta.topics.filter((t): t is string => typeof t === 'string')
    : [];

  return {
    ok: true,
    data: {
      owner,
      repo,
      fullName: typeof meta.full_name === 'string' ? meta.full_name : `${owner}/${repo}`,
      description: typeof meta.description === 'string' ? meta.description : '',
      language: typeof meta.language === 'string' ? meta.language : 'Unknown',
      stars: typeof meta.stargazers_count === 'number' ? meta.stargazers_count : 0,
      defaultBranch,
      htmlUrl: `https://github.com/${owner}/${repo}`,
      topics: topicsRaw.slice(0, 8),
      rootFiles: rootFiles.slice(0, 40),
      discoveredSkillFile,
      readmeExcerpt,
    },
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

const SOT_QUERY_STOP_WORDS = new Set([
  'a', 'an', 'the', 'what', 'who', 'how', 'why', 'where', 'when', 'is', 'are', 'was', 'were',
  'you', 'your', 'yours', 'yourself', 'my', 'our', 'it', 'its', 'this', 'that', 'concept',
  'about', 'explain', 'describe', 'define',
]);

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

  // Craft Legs: Safe FlateDecode PDF text extraction (2 MB cap, decompression-bomb-safe)
  app.post('/api/craft/inflate-pdf', express.json({ limit: '2mb' }), (req, res) => {
    const b64 = typeof req.body?.base64Data === 'string' ? req.body.base64Data : '';
    if (!b64 || b64.length > 2_800_000) {
      res.status(400).json({ ok: false, error: 'Invalid or oversized PDF payload.' });
      return;
    }
    try {
      const pdfBytes = new Uint8Array(Buffer.from(b64, 'base64'));
      const out = extractTextFromCompressedPdf(pdfBytes);
      res.json({ ok: true, extractedText: out.extractedText, inflatedStreams: out.inflatedStreams });
    } catch {
      res.status(400).json({ ok: false, error: 'Unable to inflate PDF streams.' });
    }
  });

  app.use(express.json({ limit: '64kb' }));

  // Craft Legs: Isolated JavaScript VM Sandbox (zero host/shell access, 1.2s timeout)
  app.post('/api/craft/exec', (req, res) => {
    const code = typeof req.body?.code === 'string' ? req.body.code : '';
    const input = req.body?.input;
    const outcome = runIsolatedJsSandbox(code, input);
    res.status(outcome.ok ? 200 : 400).json(outcome);
  });

  // Craft App MCP / JSON-RPC 2.0 Bridge (storytold best-practice tool protocol)
  app.post('/api/craft/rpc', async (req, res) => {
    try {
      const rpcRes = await handleCraftJsonRpcRequest(
        req.body,
        CRAFT_TOOL_REGISTRY,
        async (mcpName, args) => {
          if (mcpName === 'exec_js') {
            const code = typeof args.code === 'string' ? args.code : '';
            const out = runIsolatedJsSandbox(code, args.input);
            return {
              ok: out.ok,
              text: out.ok
                ? `Result: ${out.resultPreview}${out.stdout.length ? `\nStdout: ${out.stdout.join('\n')}` : ''}`
                : out.error ?? 'Sandbox execution failed.',
              structured: { ...out },
            };
          }
          if (mcpName === 'photo_create') {
            const width = typeof args.width === 'number' ? args.width : 360;
            const height = typeof args.height === 'number' ? args.height : 220;
            const palRaw = typeof args.palette === 'string' ? args.palette : 'emerald';
            const palette = (['emerald', 'slate', 'amber', 'cobalt'].includes(palRaw) ? palRaw : 'emerald') as
              | 'emerald'
              | 'slate'
              | 'amber'
              | 'cobalt';
            const synth = synthesizeRasterCanvas(width, height, palette);
            return {
              ok: true,
              text: `Synthesized PNG ${synth.width}x${synth.height} (${synth.png.length} bytes, palette=${palette}).`,
              structured: {
                mimeType: 'image/png',
                width: synth.width,
                height: synth.height,
                byteLength: synth.png.length,
                sha256: computeServerSha256(Buffer.from(synth.png).toString('base64')),
              },
            };
          }
          if (mcpName === 'svg_parse') {
            const width = typeof args.width === 'number' ? args.width : 360;
            const height = typeof args.height === 'number' ? args.height : 220;
            const palRaw = typeof args.palette === 'string' ? args.palette : 'emerald';
            const palette = (['emerald', 'slate', 'amber', 'cobalt'].includes(palRaw) ? palRaw : 'emerald') as
              | 'emerald'
              | 'slate'
              | 'amber'
              | 'cobalt';
            const synth = synthesizeRasterCanvas(width, height, palette);
            const parsed = parseRasterImageToSvg(synth.rgba, synth.width, synth.height, {
              maxColors: typeof args.colors === 'number' ? args.colors : 7,
              maxNodes: typeof args.maxNodes === 'number' ? args.maxNodes : 48,
            });
            return {
              ok: true,
              text: `Parsed ${synth.width}x${synth.height} raster canvas into editable SVG (${parsed.scene.stats.totalNodes} nodes, ${parsed.svgBytes.length} bytes).`,
              structured: {
                mimeType: 'image/svg+xml',
                stats: parsed.scene.stats,
                paletteHex: parsed.scene.paletteHex,
                byteLength: parsed.svgBytes.length,
                sha256: computeServerSha256(parsed.svgText),
              },
            };
          }
          if (mcpName === 'pdf_create') {
            const title = typeof args.title === 'string' ? args.title : 'Mizan Craft Report';
            const body = typeof args.body === 'string' ? args.body : 'Generated via /api/craft/rpc.';
            const pdf = createPdfDocument({
              title,
              sections: [{ heading: 'Content', body }],
            });
            return {
              ok: true,
              text: `Authored PDF 1.4 "${title}" (${pdf.pageCount} page(s), ${pdf.bytes.length} bytes).`,
              structured: {
                mimeType: 'application/pdf',
                pageCount: pdf.pageCount,
                byteLength: pdf.bytes.length,
                sha256: computeServerSha256(Buffer.from(pdf.bytes).toString('base64')),
              },
            };
          }
          if (mcpName === 'audio_synthesize') {
            const mRaw = typeof args.mode === 'string' ? args.mode : 'chime';
            const mode = (['chime', 'chord', 'sine', 'arpeggio'].includes(mRaw) ? mRaw : 'chime') as
              | 'chime'
              | 'chord'
              | 'sine'
              | 'arpeggio';
            const wav = createWavAudio({
              mode,
              frequencyHz: typeof args.freq === 'number' ? args.freq : 440,
              durationSec: typeof args.duration === 'number' ? args.duration : 1.2,
            });
            return {
              ok: true,
              text: `Synthesized WAV audio (${wav.durationSec}s @ ${wav.sampleRate} Hz, ${wav.bytes.length} bytes).`,
              structured: {
                mimeType: 'audio/wav',
                durationSec: wav.durationSec,
                sampleRate: wav.sampleRate,
                byteLength: wav.bytes.length,
              },
            };
          }
          if (mcpName === 'vector_chart') {
            const title = typeof args.title === 'string' ? args.title : 'Mizan MCP Chart';
            const svgBytes = createSvgBarChart(title, [
              { label: 'Eyes', value: 96 },
              { label: 'Hands', value: 98 },
              { label: 'Legs', value: 100 },
            ]);
            return {
              ok: true,
              text: `Generated SVG bar chart "${title}" (${svgBytes.length} bytes).`,
              structured: {
                mimeType: 'image/svg+xml',
                byteLength: svgBytes.length,
              },
            };
          }
          return {
            ok: true,
            text: `Craft MCP tool "${mcpName}" is registered in the workspace session runtime.`,
            structured: { tool: mcpName, statelessSupported: false },
          };
        }
      );
      res.status(rpcRes.error ? 400 : 200).json(rpcRes);
    } catch {
      res.status(500).json({
        jsonrpc: '2.0',
        id: null,
        error: { code: -32603, message: 'Internal Craft JSON-RPC error.' },
      });
    }
  });

  // 1. Return curated allowlisted Web SOT hosts
  app.get('/api/web-sot/sources', (_req, res) => {
    res.json({
      ok: true,
      sources: TRUSTED_SOT_HOSTS,
    });
  });

  // Pure Arabic-root-indexed inquiry dimensions for matching Wikipedia article sections
  // to any user aspect follow-up ("benefit", "risk", "use", "origin", "structure", "فائدة", "أضرار", etc.)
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

    // 1. Direct lexical stem match between user aspect and Wikipedia section heading
    for (const tok of aspectTokens) {
      const stem = tok.length >= 5 ? tok.slice(0, Math.max(4, tok.length - 2)) : tok;
      if (lowLine === tok) score += 20;
      else if (lowLine.includes(tok)) score += 14;
      else if (stem.length >= 3 && lowLine.includes(stem)) score += 10;
    }

    // 2. Arabic-root semantic inquiry axis match
    for (const axis of ASPECT_INQUIRY_AXES) {
      const axisHit = aspectTokens.some((tok) =>
        axis.queryTriggers.some((tr) => tok === tr || tok.startsWith(tr) || tr.startsWith(tok))
      );
      if (!axisHit) continue;
      for (let i = 0; i < axis.sectionStems.length; i++) {
        const stem = axis.sectionStems[i];
        if (lowLine.includes(stem)) {
          // Earlier stems in the axis are higher priority (e.g. benefit/nutrition before generic use)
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

    // Trim cleanly on sentence boundary
    const sentences = joined.match(/[^.!?؟]+[.!?؟]+/g) ?? [joined];
    let acc = '';
    for (const sent of sentences) {
      const next = acc ? `${acc} ${sent.trim()}` : sent.trim();
      if (next.length > maxChars && acc.length >= 120) break;
      acc = next;
    }
    return acc || joined.slice(0, maxChars).trim();
  }

  // 2. Live Topic Lookup against Wikipedia REST Summary API (EN or AR)
  //    Supports optional ?aspect=<aspect> to ground an active-turn follow-up against
  //    the active topic's own verified encyclopedic section (never hijacking to unrelated articles).
  app.get('/api/web-sot/lookup', async (req, res) => {
    const rawQ = typeof req.query.q === 'string' ? req.query.q : '';
    const rawAspect = typeof req.query.aspect === 'string' ? sanitizeTopicQuery(req.query.aspect) : '';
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
            if (!hasLexicalRelevanceToTopic(candDoc, topic)) continue;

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

    // Topic-Anchored Aspect Section Grounding (e.g. q=Mushroom&aspect=benefit):
    // Inspect the active topic's OWN Wikipedia sections first so follow-up turns stay
    // strictly grounded in the active topic rather than drifting to unrelated articles.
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

          for (const best of ranked.slice(0, 3)) {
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
        // Non-fatal: fall through to anchored search or primary topic summary
      }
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
      sectionTitle,
      aspectMatched,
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

  // 4. Live Allowlisted GitHub Connector (Org/User, Repository, or Direct SKILL.md / AGENTS.md File)
  app.post('/api/github/connect', async (req, res) => {
    const rawTarget = typeof req.body?.target === 'string' ? req.body.target : '';
    const parsed = parseAndValidateGithubTarget(rawTarget);
    if (!parsed.valid || !parsed.target) {
      res.status(400).json({
        ok: false,
        error: parsed.reason ?? 'Invalid or disallowed GitHub target.',
      });
      return;
    }

    const fetchedAt = new Date().toISOString();
    const target = parsed.target;

    // Mode A: Direct File (e.g. SKILL.md, AGENTS.md, or source file)
    if (target.kind === 'FILE') {
      const rawOut = await fetchAllowlistedGithubUrl(target.rawUrl);
      if (!rawOut.ok) {
        res.status(rawOut.httpStatus >= 400 ? rawOut.httpStatus : 502).json({
          ok: false,
          error: rawOut.error ?? `Failed to fetch ${target.filePath} from ${target.owner}/${target.repo}.`,
          sourceUrl: target.canonicalUrl,
          httpStatus: rawOut.httpStatus,
        });
        return;
      }
      const fileSha256 = computeServerSha256(rawOut.bodyText);
      const sourceSha256 = computeServerSha256(
        JSON.stringify({ kind: 'FILE', url: target.canonicalUrl, fileSha256 })
      );
      res.json({
        ok: true,
        kind: 'FILE',
        owner: target.owner,
        repo: target.repo,
        ref: target.ref,
        canonicalUrl: target.canonicalUrl,
        file: {
          path: target.filePath,
          rawUrl: rawOut.finalUrl,
          content: rawOut.bodyText,
          sha256: fileSha256,
        },
        fetchedAt,
        sourceSha256,
      });
      return;
    }

    // Mode B: Single Repository
    if (target.kind === 'REPO') {
      const inspected = await inspectGithubRepository(target.owner, target.repo, target.ref);
      if (!inspected.ok) {
        res.status(inspected.httpStatus >= 400 ? inspected.httpStatus : 502).json({
          ok: false,
          error: inspected.error,
          sourceUrl: target.canonicalUrl,
          httpStatus: inspected.httpStatus,
        });
        return;
      }
      const sourceSha256 = computeServerSha256(
        JSON.stringify({
          kind: 'REPO',
          fullName: inspected.data.fullName,
          branch: inspected.data.defaultBranch,
          skillSha: inspected.data.discoveredSkillFile?.sha256 ?? null,
          rootCount: inspected.data.rootFiles.length,
        })
      );
      res.json({
        ok: true,
        kind: 'REPO',
        owner: target.owner,
        canonicalUrl: target.canonicalUrl,
        activeRepo: inspected.data,
        repos: [
          {
            name: inspected.data.repo,
            fullName: inspected.data.fullName,
            description: inspected.data.description,
            language: inspected.data.language,
            stars: inspected.data.stars,
            defaultBranch: inspected.data.defaultBranch,
            htmlUrl: inspected.data.htmlUrl,
          },
        ],
        fetchedAt,
        sourceSha256,
      });
      return;
    }

    // Mode C: GitHub Organization or User Profile (e.g. https://github.com/storytold)
    const [profileOut, reposOut] = await Promise.all([
      fetchAllowlistedGithubUrl(`https://api.github.com/users/${encodeURIComponent(target.owner)}`),
      fetchAllowlistedGithubUrl(
        `https://api.github.com/users/${encodeURIComponent(target.owner)}/repos?per_page=15&sort=updated`
      ),
    ]);

    if (!reposOut.ok) {
      res.status(reposOut.httpStatus >= 400 ? reposOut.httpStatus : 502).json({
        ok: false,
        error: reposOut.error ?? `Unable to list repositories for GitHub owner "${target.owner}".`,
        sourceUrl: target.canonicalUrl,
        httpStatus: reposOut.httpStatus,
      });
      return;
    }

    let profileBio = '';
    let profileName = target.owner;
    let profileType = 'Organization';
    if (profileOut.ok) {
      try {
        const prof = JSON.parse(profileOut.bodyText) as Record<string, unknown>;
        if (typeof prof.name === 'string' && prof.name.trim()) profileName = prof.name.trim();
        if (typeof prof.bio === 'string' && prof.bio.trim()) profileBio = prof.bio.trim();
        if (typeof prof.type === 'string') profileType = prof.type;
      } catch {
        // Non-fatal
      }
    }

    const repos: Array<{
      name: string;
      fullName: string;
      description: string;
      language: string;
      stars: number;
      defaultBranch: string;
      htmlUrl: string;
    }> = [];
    try {
      const rawRepos = JSON.parse(reposOut.bodyText) as unknown;
      if (Array.isArray(rawRepos)) {
        for (const r of rawRepos) {
          if (!r || typeof r !== 'object') continue;
          const rec = r as Record<string, unknown>;
          const name = typeof rec.name === 'string' ? rec.name : '';
          if (!name) continue;
          repos.push({
            name,
            fullName: typeof rec.full_name === 'string' ? rec.full_name : `${target.owner}/${name}`,
            description: typeof rec.description === 'string' ? rec.description : '',
            language: typeof rec.language === 'string' ? rec.language : 'Unknown',
            stars: typeof rec.stargazers_count === 'number' ? rec.stargazers_count : 0,
            defaultBranch: typeof rec.default_branch === 'string' ? rec.default_branch : 'main',
            htmlUrl: `https://github.com/${target.owner}/${name}`,
          });
        }
      }
    } catch {
      res.status(502).json({ ok: false, error: 'Malformed repository list returned by GitHub API.' });
      return;
    }

    // Rank flagship repositories by stars descending for automatic inspection
    const rankedRepos = [...repos].sort((a, b) => b.stars - a.stars);
    let activeRepo: GithubRepoInspectPayload | undefined;
    if (rankedRepos.length > 0) {
      const flagship = rankedRepos[0];
      const inspected = await inspectGithubRepository(target.owner, flagship.name, flagship.defaultBranch);
      if (inspected.ok) {
        activeRepo = inspected.data;
      }
    }

    const sourceSha256 = computeServerSha256(
      JSON.stringify({
        kind: 'ORG_OR_USER',
        owner: target.owner,
        repoNames: rankedRepos.slice(0, 12).map((r) => r.name),
        activeRepo: activeRepo?.fullName ?? null,
        skillSha: activeRepo?.discoveredSkillFile?.sha256 ?? null,
      })
    );

    res.json({
      ok: true,
      kind: 'ORG_OR_USER',
      owner: target.owner,
      profileName,
      profileBio,
      profileType,
      canonicalUrl: target.canonicalUrl,
      repos: rankedRepos.slice(0, 12),
      activeRepo,
      fetchedAt,
      sourceSha256,
    });
  });

  // 5. Fetch a Specific Source/Config/Skill File from a Connected GitHub Repo for Reactive Auditing
  app.post('/api/github/fetch-file', async (req, res) => {
    const owner = validateGithubOwner(typeof req.body?.owner === 'string' ? req.body.owner : '');
    const repo = validateGithubRepo(typeof req.body?.repo === 'string' ? req.body.repo : '');
    const filePath = sanitizeGithubFilePath(typeof req.body?.path === 'string' ? req.body.path : '');
    const ref = validateGithubRef(typeof req.body?.ref === 'string' ? req.body.ref : 'main') ?? 'main';

    if (!owner || !repo || !filePath) {
      res.status(400).json({
        ok: false,
        error: 'Provide valid GitHub owner, repo, and safe relative file path.',
      });
      return;
    }

    const rawUrl = `https://raw.githubusercontent.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/${encodeURIComponent(ref)}/${filePath}`;
    const rawOut = await fetchAllowlistedGithubUrl(rawUrl);
    if (!rawOut.ok) {
      res.status(rawOut.httpStatus >= 400 ? rawOut.httpStatus : 502).json({
        ok: false,
        error: rawOut.error ?? `File "${filePath}" not found in ${owner}/${repo}@${ref}.`,
        httpStatus: rawOut.httpStatus,
      });
      return;
    }

    const fileSha256 = computeServerSha256(rawOut.bodyText);
    res.json({
      ok: true,
      owner,
      repo,
      ref,
      path: filePath,
      canonicalUrl: `https://github.com/${owner}/${repo}/blob/${ref}/${filePath}`,
      rawUrl: rawOut.finalUrl,
      content: rawOut.bodyText,
      sha256: fileSha256,
      fetchedAt: new Date().toISOString(),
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
