import net from 'node:net';

export const TRUSTED_GITHUB_HOSTS = new Set<string>([
  'github.com',
  'api.github.com',
  'raw.githubusercontent.com',
]);

export type ParsedGithubTarget =
  | {
      kind: 'ORG_OR_USER';
      owner: string;
      canonicalUrl: string;
    }
  | {
      kind: 'REPO';
      owner: string;
      repo: string;
      ref?: string;
      canonicalUrl: string;
    }
  | {
      kind: 'FILE';
      owner: string;
      repo: string;
      ref: string;
      filePath: string;
      canonicalUrl: string;
      rawUrl: string;
    };

export interface GithubTargetValidation {
  valid: boolean;
  target?: ParsedGithubTarget;
  reason?: string;
}

export interface GithubUrlValidation {
  valid: boolean;
  normalizedUrl?: string;
  host?: string;
  reason?: string;
}

const OWNER_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/;
const REPO_RE = /^[A-Za-z0-9._-]{1,100}$/;
const REF_RE = /^[A-Za-z0-9._/-]{1,120}$/;

function isPrivateOrLoopbackIp(ip: string): boolean {
  const family = net.isIP(ip);
  if (family === 4) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
      return true;
    }
    const [a, b] = parts;
    if (a === 127 || a === 10 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
  }
  if (family === 6) {
    const lower = ip.toLowerCase();
    return (
      lower === '::1' ||
      lower === '::' ||
      lower.startsWith('fc') ||
      lower.startsWith('fd') ||
      lower.startsWith('fe80') ||
      lower.startsWith('::ffff:127.') ||
      lower.startsWith('::ffff:10.') ||
      lower.startsWith('::ffff:169.254.') ||
      lower.startsWith('::ffff:192.168.')
    );
  }
  return false;
}

export function sanitizeGithubFilePath(rawPath: string): string | null {
  const trimmed = rawPath.trim().replace(/^\/+|\/+$/g, '');
  if (!trimmed || trimmed.length > 320) return null;
  if (/[\x00-\x1F\x7F\\?#]/.test(trimmed)) return null;
  const segments = trimmed.split('/');
  for (const seg of segments) {
    if (!seg || seg === '.' || seg === '..') return null;
    if (!/^[A-Za-z0-9._@+\-\s]+$/.test(seg)) return null;
  }
  return segments.join('/');
}

export function validateGithubRef(ref: string): string | null {
  const trimmed = ref.trim();
  if (!trimmed || !REF_RE.test(trimmed)) return null;
  if (trimmed.includes('..') || trimmed.startsWith('/') || trimmed.endsWith('/')) return null;
  return trimmed;
}

export function validateGithubOwner(owner: string): string | null {
  const trimmed = owner.trim();
  if (!OWNER_RE.test(trimmed)) return null;
  return trimmed;
}

export function validateGithubRepo(repo: string): string | null {
  const cleaned = repo.trim().replace(/\.git$/i, '');
  if (!REPO_RE.test(cleaned) || cleaned === '.' || cleaned === '..') return null;
  return cleaned;
}

/**
 * Strictly validates an outbound GitHub HTTPS URL against the exact host allowlist
 * (`github.com`, `api.github.com`, `raw.githubusercontent.com`).
 */
export function validateTrustedGithubUrl(rawUrl: string): GithubUrlValidation {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 1024) {
    return { valid: false, reason: 'GitHub URL is empty or exceeds 1024 characters.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, reason: 'Invalid GitHub URL syntax.' };
  }

  if (parsed.protocol !== 'https:') {
    return { valid: false, reason: `Only HTTPS GitHub URLs are allowed (got "${parsed.protocol}").` };
  }
  if (parsed.username || parsed.password) {
    return { valid: false, reason: 'Embedded URL credentials are prohibited.' };
  }
  if (parsed.port && parsed.port !== '443') {
    return { valid: false, reason: `Non-standard port ":${parsed.port}" is prohibited.` };
  }

  const host = parsed.hostname.toLowerCase();
  const bareHost = host.replace(/^\[|\]$/g, '');
  if (
    bareHost === 'localhost' ||
    bareHost.endsWith('.local') ||
    bareHost.endsWith('.internal') ||
    isPrivateOrLoopbackIp(bareHost)
  ) {
    return { valid: false, reason: `Blocked private/internal host "${bareHost}".` };
  }

  if (!TRUSTED_GITHUB_HOSTS.has(host)) {
    return {
      valid: false,
      reason: `Host "${host}" is not on the GitHub connector allowlist (github.com, api.github.com, raw.githubusercontent.com).`,
    };
  }

  return { valid: true, normalizedUrl: parsed.toString(), host };
}

/**
 * Parses and validates any GitHub connector target:
 *   - Org/user URL: `https://github.com/storytold` or `storytold`
 *   - Repo URL:     `https://github.com/storytold/craft-anything` or `storytold/craft-anything`
 *   - File URL:     `https://github.com/owner/repo/blob/main/SKILL.md`
 *   - Raw URL:      `https://raw.githubusercontent.com/owner/repo/main/AGENTS.md`
 */
export function parseAndValidateGithubTarget(rawInput: string): GithubTargetValidation {
  const trimmed = rawInput.trim().replace(/[),.;!?]+$/, '');
  if (!trimmed || trimmed.length > 1024) {
    return { valid: false, reason: 'GitHub target is empty or too long.' };
  }

  // Case 1: Full HTTPS URL
  if (/^https?:\/\//i.test(trimmed)) {
    const urlCheck = validateTrustedGithubUrl(trimmed);
    if (!urlCheck.valid || !urlCheck.normalizedUrl || !urlCheck.host) {
      return { valid: false, reason: urlCheck.reason ?? 'Blocked GitHub URL.' };
    }
    const parsed = new URL(urlCheck.normalizedUrl);
    const parts = parsed.pathname.split('/').filter(Boolean);

    if (urlCheck.host === 'raw.githubusercontent.com') {
      if (parts.length < 4) {
        return { valid: false, reason: 'Raw GitHub URL must include /<owner>/<repo>/<ref>/<path>.' };
      }
      const owner = validateGithubOwner(parts[0]);
      const repo = validateGithubRepo(parts[1]);
      const ref = validateGithubRef(parts[2]);
      const filePath = sanitizeGithubFilePath(parts.slice(3).join('/'));
      if (!owner || !repo || !ref || !filePath) {
        return { valid: false, reason: 'Invalid owner, repository, branch, or file path in raw GitHub URL.' };
      }
      return {
        valid: true,
        target: {
          kind: 'FILE',
          owner,
          repo,
          ref,
          filePath,
          canonicalUrl: `https://github.com/${owner}/${repo}/blob/${ref}/${filePath}`,
          rawUrl: `https://raw.githubusercontent.com/${owner}/${repo}/${ref}/${filePath}`,
        },
      };
    }

    if (urlCheck.host === 'github.com') {
      if (parts.length === 0) {
        return { valid: false, reason: 'Specify a GitHub organization, user, or repository path.' };
      }
      const owner = validateGithubOwner(parts[0]);
      if (!owner) {
        return { valid: false, reason: `Invalid GitHub owner "${parts[0]}".` };
      }
      if (parts.length === 1) {
        return {
          valid: true,
          target: {
            kind: 'ORG_OR_USER',
            owner,
            canonicalUrl: `https://github.com/${owner}`,
          },
        };
      }
      const repo = validateGithubRepo(parts[1]);
      if (!repo) {
        return { valid: false, reason: `Invalid GitHub repository "${parts[1]}".` };
      }
      if (parts.length >= 5 && (parts[2] === 'blob' || parts[2] === 'raw')) {
        const ref = validateGithubRef(parts[3]);
        const filePath = sanitizeGithubFilePath(parts.slice(4).join('/'));
        if (!ref || !filePath) {
          return { valid: false, reason: 'Invalid branch ref or file path in GitHub file URL.' };
        }
        return {
          valid: true,
          target: {
            kind: 'FILE',
            owner,
            repo,
            ref,
            filePath,
            canonicalUrl: `https://github.com/${owner}/${repo}/blob/${ref}/${filePath}`,
            rawUrl: `https://raw.githubusercontent.com/${owner}/${repo}/${ref}/${filePath}`,
          },
        };
      }
      if (parts.length >= 4 && parts[2] === 'tree') {
        const ref = validateGithubRef(parts[3]);
        return {
          valid: true,
          target: {
            kind: 'REPO',
            owner,
            repo,
            ...(ref ? { ref } : {}),
            canonicalUrl: `https://github.com/${owner}/${repo}`,
          },
        };
      }
      return {
        valid: true,
        target: {
          kind: 'REPO',
          owner,
          repo,
          canonicalUrl: `https://github.com/${owner}/${repo}`,
        },
      };
    }

    return { valid: false, reason: 'Use a github.com or raw.githubusercontent.com URL.' };
  }

  // Case 2: Shorthand `owner` or `owner/repo` or `github.com/owner[/repo]`
  const strippedHost = trimmed.replace(/^github\.com\//i, '');
  const segs = strippedHost.split('/').filter(Boolean);
  if (segs.length === 1) {
    const owner = validateGithubOwner(segs[0]);
    if (!owner) return { valid: false, reason: `Invalid GitHub owner "${segs[0]}".` };
    return {
      valid: true,
      target: {
        kind: 'ORG_OR_USER',
        owner,
        canonicalUrl: `https://github.com/${owner}`,
      },
    };
  }
  if (segs.length === 2) {
    const owner = validateGithubOwner(segs[0]);
    const repo = validateGithubRepo(segs[1]);
    if (!owner || !repo) {
      return { valid: false, reason: `Invalid GitHub owner/repo "${trimmed}".` };
    }
    return {
      valid: true,
      target: {
        kind: 'REPO',
        owner,
        repo,
        canonicalUrl: `https://github.com/${owner}/${repo}`,
      },
    };
  }

  return { valid: false, reason: `Unrecognized GitHub target "${trimmed}".` };
}
