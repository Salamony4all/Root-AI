import { createHash } from 'node:crypto';
import dns from 'node:dns/promises';
import { isPrivateOrLoopbackIp } from './ssrfGuard';

export interface TrustedSotHost {
  host: string;
  label: string;
  category: 'encyclopedia' | 'knowledge_graph' | 'open_data' | 'dictionary' | 'academic' | 'web_reference';
}

export const TRUSTED_SOT_HOSTS: ReadonlyArray<TrustedSotHost> = [
  { host: 'en.wikipedia.org', label: 'Wikipedia (English)', category: 'encyclopedia' },
  { host: 'ar.wikipedia.org', label: 'Wikipedia (Arabic)', category: 'encyclopedia' },
  { host: 'en.wiktionary.org', label: 'Wiktionary (English)', category: 'dictionary' },
  { host: 'ar.wiktionary.org', label: 'Wiktionary (Arabic)', category: 'dictionary' },
  { host: 'www.wikidata.org', label: 'Wikidata Knowledge Graph', category: 'knowledge_graph' },
  { host: 'api.wikimedia.org', label: 'Wikimedia API', category: 'encyclopedia' },
  { host: 'restcountries.com', label: 'REST Countries Open Data', category: 'open_data' },
  { host: 'dbpedia.org', label: 'DBpedia Linked Data', category: 'knowledge_graph' },
  { host: 'api.openalex.org', label: 'OpenAlex Scholarly Graph', category: 'academic' },
  { host: 'api.crossref.org', label: 'Crossref Academic Metadata', category: 'academic' },
  { host: 'export.arxiv.org', label: 'arXiv Scientific Preprints', category: 'academic' },
  { host: 'api.duckduckgo.com', label: 'DuckDuckGo Instant Reference', category: 'web_reference' },
];

const ALLOWLIST_SET = new Set(TRUSTED_SOT_HOSTS.map((h) => h.host));

export interface UrlValidationResult {
  valid: boolean;
  normalizedUrl?: string;
  host?: string;
  reason?: string;
}

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'metadata.google.internal',
  'metadata.goog',
  'instance-data',
]);

/**
 * Validates ANY public web URL (all public HTTP/HTTPS domains, no domain allowlist)
 * while strictly blocking non-HTTP schemes, embedded credentials, non-standard ports,
 * and private/loopback/link-local/cloud-metadata hosts.
 */
export function validatePublicWebUrl(rawUrl: string): UrlValidationResult {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048) {
    return { valid: false, reason: 'URL is empty or exceeds maximum length (2048 chars).' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, reason: 'Invalid URL syntax.' };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return {
      valid: false,
      reason: `Only HTTP/HTTPS public web URLs are permitted (received "${parsed.protocol}").`,
    };
  }

  if (parsed.username || parsed.password) {
    return { valid: false, reason: 'URLs with embedded credentials are prohibited.' };
  }

  if (parsed.port && parsed.port !== '443' && parsed.port !== '80') {
    return { valid: false, reason: `Non-standard port ":${parsed.port}" is prohibited.` };
  }

  const host = parsed.hostname.toLowerCase();
  const bareHost = host.replace(/^\[|\]$/g, '');
  if (
    !bareHost ||
    BLOCKED_HOSTNAMES.has(bareHost) ||
    bareHost.endsWith('.local') ||
    bareHost.endsWith('.internal') ||
    bareHost.endsWith('.localhost') ||
    bareHost.endsWith('.home.arpa') ||
    isPrivateOrLoopbackIp(bareHost)
  ) {
    return {
      valid: false,
      reason: `Blocked internal/private network host "${bareHost}".`,
    };
  }

  // Require at least one dot for non-IP public domains (blocks bare intranet hostnames like "db" or "redis")
  if (!bareHost.includes('.')) {
    return {
      valid: false,
      reason: `Blocked non-public single-label hostname "${bareHost}".`,
    };
  }

  return {
    valid: true,
    normalizedUrl: parsed.toString(),
    host: bareHost,
  };
}

/**
 * Resolves DNS records for a public hostname and verifies every resolved address
 * is strictly public (prevents DNS rebinding / private-IP aliases like nip.io).
 */
export async function verifyPublicHostDns(
  hostname: string
): Promise<{ ok: boolean; reason?: string }> {
  const bare = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!bare || isPrivateOrLoopbackIp(bare)) {
    return { ok: false, reason: `Blocked internal/private network host "${bare}".` };
  }

  try {
    const records = await dns.lookup(bare, { all: true, verbatim: true });
    if (!records || records.length === 0) {
      return { ok: false, reason: `Could not resolve DNS for "${bare}".` };
    }
    for (const rec of records) {
      if (isPrivateOrLoopbackIp(rec.address)) {
        return {
          ok: false,
          reason: `Blocked host "${bare}" resolving to private/internal address.`,
        };
      }
    }
    return { ok: true };
  } catch {
    return { ok: false, reason: `DNS lookup failed for "${bare}".` };
  }
}

/**
 * Strictly validates an outbound curated Source-of-Truth URL:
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
    .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<svg\b[^>]*>[\s\S]*?<\/svg>/gi, ' ');

  const text = withoutScripts
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&ndash;|&#8211;/gi, '–')
    .replace(/&mdash;|&#8212;/gi, '—')
    .replace(/&#(\d+);/g, (_, code) => {
      const num = Number(code);
      return Number.isFinite(num) && num >= 32 && num <= 0x10ffff ? String.fromCodePoint(num) : ' ';
    })
    .replace(/\s+/g, ' ')
    .trim();

  return text.length > maxChars ? `${text.slice(0, maxChars)}…` : text;
}

/**
 * Extracts readable article/page prose from arbitrary public HTML pages,
 * removing chrome (<nav>, <header>, <footer>, <aside>, <form>, <script>, <style>)
 * and preferring <article>/<main> paragraphs when present.
 */
export function extractReadableArticleText(rawHtml: string, maxChars = 14000): {
  title: string;
  description: string;
  text: string;
} {
  const titleMatch = rawHtml.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? stripHtmlToPlainText(titleMatch[1], 180) : '';

  const descMatch =
    rawHtml.match(/<meta\b[^>]*name=["']description["'][^>]*content=["']([^"']+)["'][^>]*>/i) ??
    rawHtml.match(/<meta\b[^>]*content=["']([^"']+)["'][^>]*name=["']description["'][^>]*>/i) ??
    rawHtml.match(/<meta\b[^>]*property=["']og:description["'][^>]*content=["']([^"']+)["'][^>]*>/i);
  const description = descMatch ? stripHtmlToPlainText(descMatch[1], 320) : '';

  const strippedChrome = rawHtml
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<svg\b[^>]*>[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<nav\b[^>]*>[\s\S]*?<\/nav>/gi, ' ')
    .replace(/<footer\b[^>]*>[\s\S]*?<\/footer>/gi, ' ')
    .replace(/<aside\b[^>]*>[\s\S]*?<\/aside>/gi, ' ')
    .replace(/<form\b[^>]*>[\s\S]*?<\/form>/gi, ' ');

  const mainMatch =
    strippedChrome.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i) ??
    strippedChrome.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i);
  const scopeHtml = mainMatch && mainMatch[1].length >= 240 ? mainMatch[1] : strippedChrome;

  const blocks: string[] = [];
  const blockRe = /<(?:p|h1|h2|h3|h4|li|blockquote|pre)\b[^>]*>([\s\S]*?)<\/(?:p|h1|h2|h3|h4|li|blockquote|pre)>/gi;
  let match: RegExpExecArray | null;
  let totalLen = 0;
  while ((match = blockRe.exec(scopeHtml)) !== null) {
    const clean = stripHtmlToPlainText(match[1], 1600);
    if (clean.length < 20) continue;
    blocks.push(clean);
    totalLen += clean.length + 2;
    if (totalLen >= maxChars) break;
  }

  let text = blocks.join('\n\n').trim();
  if (text.length < 120) {
    text = stripHtmlToPlainText(scopeHtml, maxChars);
  } else if (text.length > maxChars) {
    text = `${text.slice(0, maxChars)}…`;
  }

  return { title, description, text };
}

/**
 * Computes a deterministic SHA-256 hex digest on the server for Web SOT provenance sealing.
 */
export function computeServerSha256(content: string): string {
  return createHash('sha256').update(content, 'utf8').digest('hex');
}

export function sanitizeTopicQuery(rawQuery: string): string | null {
  const cleaned = rawQuery.trim().replace(/\s+/g, ' ');
  if (!cleaned || cleaned.length > 200) {
    return null;
  }
  // Reject control characters or path-traversal/URL injection characters
  if (/[\x00-\x1F\x7F/?#\\]/.test(cleaned)) {
    return null;
  }
  return cleaned;
}
