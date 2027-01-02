/**
 * Mīzān Live GitHub Connector & Reactive Execution Planner (ZERO-LLM, ZERO-HARDCODE)
 *
 * Connects to any public GitHub organization, repository, or direct SKILL.md / AGENTS.md URL
 * via Mīzān's allowlisted server proxy (`/api/github/connect` & `/api/github/fetch-file`),
 * auto-discovers and dynamically compiles `AGENTS.md` / `SKILL.md` guards, persists live
 * connector context in DiscourseState, and generates reactive follow-up executions.
 */

import { mizanApiFetch } from './apiSession';

export interface GithubRepoSummary {
  name: string;
  fullName: string;
  description: string;
  language: string;
  stars: number;
  defaultBranch: string;
  htmlUrl: string;
}

export interface GithubRootFileEntry {
  name: string;
  path: string;
  type: 'file' | 'dir';
  size: number;
}

export interface GithubFetchedFilePayload {
  path: string;
  rawUrl: string;
  content: string;
  sha256: string;
}

export interface GithubRepoInspectData {
  owner: string;
  repo: string;
  fullName: string;
  description: string;
  language: string;
  stars: number;
  defaultBranch: string;
  htmlUrl: string;
  topics: string[];
  rootFiles: GithubRootFileEntry[];
  discoveredSkillFile?: GithubFetchedFilePayload;
  discoveredSkillFiles?: GithubFetchedFilePayload[];
  readmeExcerpt?: string;
}

export type GithubConnectApiResponse =
  | {
      ok: true;
      kind: 'ORG_OR_USER';
      owner: string;
      profileName: string;
      profileBio: string;
      profileType: string;
      canonicalUrl: string;
      repos: GithubRepoSummary[];
      activeRepo?: GithubRepoInspectData;
      fetchedAt: string;
      sourceSha256: string;
    }
  | {
      ok: true;
      kind: 'REPO';
      owner: string;
      canonicalUrl: string;
      activeRepo: GithubRepoInspectData;
      repos: GithubRepoSummary[];
      fetchedAt: string;
      sourceSha256: string;
    }
  | {
      ok: true;
      kind: 'FILE';
      owner: string;
      repo: string;
      ref: string;
      canonicalUrl: string;
      file: GithubFetchedFilePayload;
      fetchedAt: string;
      sourceSha256: string;
    }
  | {
      ok: false;
      error: string;
      sourceUrl?: string;
      httpStatus?: number;
    };

export type GithubFileApiResponse =
  | {
      ok: true;
      owner: string;
      repo: string;
      ref: string;
      path: string;
      canonicalUrl: string;
      rawUrl: string;
      content: string;
      sha256: string;
      fetchedAt: string;
    }
  | {
      ok: false;
      error: string;
      httpStatus?: number;
    };

export interface GithubFollowUpAction {
  label: string;
  prompt: string;
}

export interface ConnectedGithubContext {
  owner: string;
  profileName?: string;
  canonicalUrl: string;
  activeRepo?: {
    owner: string;
    repo: string;
    fullName: string;
    description: string;
    language: string;
    stars: number;
    defaultBranch: string;
    htmlUrl: string;
    rootFiles: GithubRootFileEntry[];
    installedSkillSlug?: string;
    discoveredSkillPath?: string;
    compiledGuardCount: number;
  };
  repos: GithubRepoSummary[];
  lastSourceSha256: string;
  connectedAt: string;
}

export interface GithubSkillSearchCandidate {
  fullName: string;
  description: string;
  stars: number;
  htmlUrl: string;
  defaultBranch: string;
  topics: string[];
}
export type GithubSkillSearchApiResponse =
  | { ok: true; query: string; candidates: GithubSkillSearchCandidate[]; fetchedAt: string; sourceSha256: string }
  | { ok: false; error: string; httpStatus?: number };

export type ParsedGithubIntent =
  | { kind: 'SEARCH_SKILLS'; query: string }
  | { kind: 'CONNECT'; target: string }
  | { kind: 'AUDIT_FILE'; filePath: string; owner?: string; repo?: string; ref?: string }
  | { kind: 'STATUS' };

const GITHUB_URL_RE = /https?:\/\/(?:www\.)?(?:github\.com|raw\.githubusercontent\.com)\/[^\s)>\]"']+/i;

/**
 * Parses slash commands, bare GitHub URLs, or natural-language follow-up commands
 * against an active `ConnectedGithubContext`.
 */
export function parseGithubConnectorIntent(
  rawInput: string,
  connected?: ConnectedGithubContext | null
): ParsedGithubIntent | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  const skillSearch =
    trimmed.match(/^\/(?:skill-search|search-skills|find-skill)\s+(.+)$/i) ??
    trimmed.match(/^(?:please\s+)?(?:search|find|look for)(?:\s+for)?\s+(?:an?\s+)?(?:agent\s+)?skill(?:s)?(?:\s+for)?\s+(.+)$/i) ??
    trimmed.match(/^(?:ابحث|دور)\s+(?:عن\s+)?مهارة(?:\s+لـ?|\s+في)?\s*(.+)$/);
  if (skillSearch?.[1]?.trim()) {
    return { kind: 'SEARCH_SKILLS', query: skillSearch[1].trim().replace(/[.!?؟]+$/, '') };
  }

  // 1. Explicit `/github-audit <path>` or `/gh-audit <path>`
  const ghAuditSlash = trimmed.match(/^\/(?:github-audit|gh-audit|github-file|gh-file)\s+(.+)$/i);
  if (ghAuditSlash && ghAuditSlash[1]) {
    return {
      kind: 'AUDIT_FILE',
      filePath: ghAuditSlash[1].trim().replace(/^["'`]|["'`]$/g, ''),
    };
  }

  // 2. Explicit `/github` / `/gh` / `/connect-github` / `/install-skill https://github...`
  const ghSlash = trimmed.match(/^\/(?:github|gh|connect-github)(?:\s+(.*))?$/i);
  if (ghSlash) {
    const arg = (ghSlash[1] ?? '').trim();
    if (!arg || /^(?:status|list|repos|info)$/i.test(arg)) {
      return { kind: 'STATUS' };
    }
    // If single repo name matches a connected org's repo, expand to owner/repo automatically
    if (connected && !arg.includes('/') && !arg.includes('://')) {
      const matchedRepo = connected.repos.find(
        (r) => r.name.toLowerCase() === arg.toLowerCase()
      );
      if (matchedRepo) {
        return { kind: 'CONNECT', target: matchedRepo.fullName };
      }
    }
    return { kind: 'CONNECT', target: arg };
  }

  // `/skill-install https://github.com/...` or `/install-skill https://...`
  const skillUrlSlash = trimmed.match(/^\/(?:skill-install|install-skill)\s+((?:https?:\/\/(?:www\.)?(?:github\.com|raw\.githubusercontent\.com)\/\S+)|(?:[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+))$/i);
  if (skillUrlSlash && skillUrlSlash[1]) {
    return { kind: 'CONNECT', target: skillUrlSlash[1].trim() };
  }

  // 3. Any message containing a direct github.com or raw.githubusercontent.com URL
  //    (skip if the user pasted a large SKILL.md document that merely references a GitHub link inside prose!)
  const looksLikeFullSkillDoc =
    trimmed.startsWith('---') || (trimmed.split('\n').length >= 6 && /^#\s+/m.test(trimmed));
  if (!looksLikeFullSkillDoc) {
    const urlMatch = trimmed.match(GITHUB_URL_RE);
    if (urlMatch && urlMatch[0]) {
      const url = urlMatch[0].replace(/[),.;!?]+$/, '');
      return { kind: 'CONNECT', target: url };
    }
  }

  // 4. Reactive natural-language follow-up commands when a GitHub org/repo is already connected!
  if (connected) {
    // 4a. "list github repos", "show connected repos", "github status"
    if (
      /^(?:list|show|what(?:'s|\s+are)?)\s+(?:the\s+)?(?:connected\s+)?(?:github\s+)?repos(?:itories)?\??$/i.test(
        trimmed
      ) ||
      /^github\s+status$/i.test(trimmed)
    ) {
      return { kind: 'STATUS' };
    }

    // 4b. "inspect figcraft", "open photocraft", "switch to artcraft", "load storytold/artcraft"
    const inspectRepoMatch = trimmed.match(
      /^(?:please\s+)?(?:inspect|open|load|switch\s+to|connect\s+to|explore|show)\s+(?:repo\s+|repository\s+)?([A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)?)\s*[.!?]?$/i
    );
    if (inspectRepoMatch && inspectRepoMatch[1]) {
      const candidate = inspectRepoMatch[1].trim();
      if (candidate.includes('/')) {
        return { kind: 'CONNECT', target: candidate };
      }
      const matchedRepo = connected.repos.find(
        (r) => r.name.toLowerCase() === candidate.toLowerCase()
      );
      if (matchedRepo) {
        return { kind: 'CONNECT', target: matchedRepo.fullName };
      }
    }

    // 4c. "audit Cargo.toml", "audit file SECURITY.md", "fetch AGENTS.md", "inspect file package.json"
    const fileAuditMatch = trimmed.match(
      /^(?:please\s+)?(?:audit|fetch|read|inspect|check)\s+(?:file\s+)?([A-Za-z0-9._/-]+\.[A-Za-z0-9]{1,8})\s*[.!?]?$/i
    );
    if (fileAuditMatch && fileAuditMatch[1] && connected.activeRepo) {
      return {
        kind: 'AUDIT_FILE',
        filePath: fileAuditMatch[1].trim(),
        owner: connected.activeRepo.owner,
        repo: connected.activeRepo.repo,
        ref: connected.activeRepo.defaultBranch,
      };
    }
  }

  return null;
}

/**
 * Dynamically derives clickable reactive follow-up executions directly from
 * the live GitHub connector state — zero hardcoded repo names or domains.
 */
export function buildReactiveGithubActions(
  ctx: ConnectedGithubContext
): GithubFollowUpAction[] {
  const actions: GithubFollowUpAction[] = [];
  const active = ctx.activeRepo;

  // 1. Inspect a sibling repository from the connected org (if multiple repos exist)
  const siblingRepo = ctx.repos.find(
    (r) => !active || r.fullName.toLowerCase() !== active.fullName.toLowerCase()
  );
  if (siblingRepo) {
    actions.push({
      label: `Inspect ${siblingRepo.name}`,
      prompt: `/github ${siblingRepo.fullName}`,
    });
  }

  // 2. Audit a real non-markdown manifest/config/source file discovered in the active repo root
  if (active) {
    const auditableFile =
      active.rootFiles.find(
        (f) =>
          f.type === 'file' &&
          /^(?:Cargo\.toml|package\.json|SECURITY\.md|CONTRIBUTING\.md|deny\.toml|clippy\.toml|tsconfig\.json|pyproject\.toml)$/i.test(
            f.name
          ) &&
          f.path.toLowerCase() !== active.discoveredSkillPath?.toLowerCase()
      ) ??
      active.rootFiles.find(
        (f) =>
          f.type === 'file' &&
          f.size > 20 &&
          f.size < 40_000 &&
          f.path.toLowerCase() !== active.discoveredSkillPath?.toLowerCase()
      );

    if (auditableFile) {
      actions.push({
        label: `Audit ${auditableFile.name}`,
        prompt: `/github-audit ${auditableFile.path}`,
      });
    }

    // 3. Execute a skill-grounded multi-stage Agent DAG workflow for the active repo
    actions.push({
      label: `Run ${active.repo} PR workflow`,
      prompt: `/agent PR compliance and code audit workflow for ${active.fullName}`,
    });

    // 4. Synthesize a typed MCP/JSON tool schema bound to the repo's compiled guards
    actions.push({
      label: `Build ${active.repo} tool schema`,
      prompt: `/tool automation handler for ${active.fullName}`,
    });
  }

  return actions.slice(0, 4);
}

/**
 * Client-side proxy wrapper for `POST /api/github/connect`.
 */
export async function fetchGithubConnect(target: string): Promise<GithubConnectApiResponse> {
  try {
    const res = await mizanApiFetch('/api/github/connect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ target: target.trim() }),
    });
    return (await res.json()) as GithubConnectApiResponse;
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to reach GitHub connector proxy.',
    };
  }
}

/**
 * Client-side proxy wrapper for `POST /api/github/fetch-file`.
 */
export async function fetchGithubRepoFile(params: {
  owner: string;
  repo: string;
  path: string;
  ref?: string;
}): Promise<GithubFileApiResponse> {
  try {
    const res = await mizanApiFetch('/api/github/fetch-file', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    return (await res.json()) as GithubFileApiResponse;
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to fetch GitHub file.',
    };
  }
}

/** Search public GitHub repositories for declarative agent skills. Search never installs. */
export async function fetchGithubSkillSearch(query: string): Promise<GithubSkillSearchApiResponse> {
  try {
    const res = await mizanApiFetch('/api/github/search-skills', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: query.trim() }),
    });
    return (await res.json()) as GithubSkillSearchApiResponse;
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Unable to search GitHub skills.' };
  }
}
