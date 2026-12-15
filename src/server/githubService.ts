import { computeServerSha256, stripHtmlToPlainText } from './webSotGuard';
import { validateGithubRef, validateTrustedGithubUrl } from './githubConnectorGuard';
import type { SafeFetchOutcome } from './webSotService';

const MAX_RESPONSE_BYTES = 262_144;
const FETCH_TIMEOUT_MS = 8_000;
const USER_AGENT = 'MizanSymbolicVerifier/1.0 (+deterministic-web-sot)';

const PRIORITY_INSTRUCTION_FILES = [
  'AGENTS.md',
  'SKILL.md',
  'CLAUDE.md',
  'CONTRIBUTING.md',
  'SECURITY.md',
  'README.md',
] as const;

export interface GithubRepoInspectPayload {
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

export async function fetchAllowlistedGithubUrl(
  rawUrl: string,
  maxRedirects = 2
): Promise<SafeFetchOutcome> {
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

export async function inspectGithubRepository(
  owner: string,
  repo: string,
  preferredRef?: string
): Promise<
  { ok: true; data: GithubRepoInspectPayload } | { ok: false; httpStatus: number; error: string }
> {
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

  const fileNamesLower = new Map(
    rootFiles.filter((f) => f.type === 'file').map((f) => [f.name.toLowerCase(), f])
  );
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
