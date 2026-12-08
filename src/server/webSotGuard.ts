import { createHash } from 'node:crypto';
import net from 'node:net';

export interface TrustedSotHost {
  host: string;
  label: string;
  category: 'encyclopedia' | 'knowledge_graph' | 'open_data';
}

export const TRUSTED_SOT_HOSTS: ReadonlyArray<TrustedSotHost> = [
  { host: 'en.wikipedia.org', label: 'Wikipedia (English)', category: 'encyclopedia' },
  { host: 'ar.wikipedia.org', label: 'Wikipedia (Arabic)', category: 'encyclopedia' },
  { host: 'www.wikidata.org', label: 'Wikidata Knowledge Graph', category: 'knowledge_graph' },
  { host: 'api.wikimedia.org', label: 'Wikimedia API', category: 'encyclopedia' },
  { host: 'restcountries.com', label: 'REST Countries Open Data', category: 'open_data' },
  { host: 'dbpedia.org', label: 'DBpedia Linked Data', category: 'knowledge_graph' },
];

const ALLOWLIST_SET = new Set(TRUSTED_SOT_HOSTS.map((h) => h.host));

export interface UrlValidationResult {
  valid: boolean;
  normalizedUrl?: string;
  host?: string;
  reason?: string;
}

function isPrivateOrLoopbackIp(ip: string): boolean {
  const family = net.isIP(ip);
  if (family === 4) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
      return true;
    }
    const [a, b] = parts;
    if (a === 127) return true; // 127.0.0.0/8 loopback
    if (a === 10) return true; // 10.0.0.0/8 RFC1918
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 RFC1918
    if (a === 192 && b === 168) return true; // 192.168.0.0/16 RFC1918
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    return false;
  }
  if (family === 6) {
    const lower = ip.toLowerCase();
    if (
      lower === '::1' ||
      lower === '::' ||
      lower.startsWith('fc') ||
      lower.startsWith('fd') ||
      lower.startsWith('fe80') ||
      lower.startsWith('::ffff:127.') ||
      lower.startsWith('::ffff:10.') ||
      lower.startsWith('::ffff:169.254.') ||
      lower.startsWith('::ffff:192.168.')
    ) {
      return true;
    }
    return false;
  }
  return false;
}

/**
 * Strictly validates an outbound Source-of-Truth URL:
 * 1. Must parse cleanly as an HTTPS URL (no file:, javascript:, data:, http:).
 * 2. Must not include embedded credentials or non-standard ports.
 * 3. Must reject localhost, loopback, link-local metadata, and private IP ranges.
 * 4. Hostname must be explicitly listed in TRUSTED_SOT_HOSTS.
 */
export function validateTrustedSotUrl(rawUrl: string): UrlValidationResult {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 1024) {
    return { valid: false, reason: 'URL is empty or exceeds maximum length (1024 chars).' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, reason: 'Invalid URL syntax.' };
  }

  if (parsed.protocol !== 'https:') {
    return {
      valid: false,
      reason: `Only HTTPS Source-of-Truth URLs are permitted (received "${parsed.protocol}").`,
    };
  }

  if (parsed.username || parsed.password) {
    return { valid: false, reason: 'URLs with embedded credentials are prohibited.' };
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
    return {
      valid: false,
      reason: `Blocked internal/private network host "${bareHost}".`,
    };
  }

  if (!ALLOWLIST_SET.has(host)) {
    return {
      valid: false,
      reason: `Host "${host}" is not on the curated Trusted Source-of-Truth allowlist (${Array.from(ALLOWLIST_SET).join(', ')}).`,
    };
  }

  return {
    valid: true,
    normalizedUrl: parsed.toString(),
    host,
  };
}

/**
 * Deterministically strips HTML tags, scripts, and styles into clean plain UTF-8 text.
 */
export function stripHtmlToPlainText(rawHtml: string, maxChars = 2400): string {
  const withoutScripts = rawHtml
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, ' ');

  const text = withoutScripts
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();

  return text.length > maxChars ? `${text.slice(0, maxChars)}…` : text;
}

/**
 * Computes a deterministic SHA-256 hex digest on the server for Web SOT provenance sealing.
 */
export function computeServerSha256(content: string): string {
  return createHash('sha256').update(content, 'utf8').digest('hex');
}

export function sanitizeTopicQuery(rawQuery: string): string | null {
  const cleaned = rawQuery.trim().replace(/\s+/g, ' ');
  if (!cleaned || cleaned.length > 120) {
    return null;
  }
  // Reject control characters or path-traversal/URL injection characters
  if (/[\x00-\x1F\x7F/?#\\]/.test(cleaned)) {
    return null;
  }
  return cleaned;
}
