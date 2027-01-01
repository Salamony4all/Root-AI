import {
  computeServerSha256,
  sanitizeTopicQuery,
  stripHtmlToPlainText,
} from './webSotGuard';
import { fetchAllowlistedUrl } from './webSotService';
import type {
  RawEquivalenceCandidate,
  RawTaxonomyCandidate,
} from './lexicalResearchService';

/**
 * ============================================================================
 * BROAD WEB KNOWLEDGE SEARCH & LIVE MULTI-HOP WIKIDATA GRAPH HARVESTER
 * ============================================================================
 *
 * Unlocks broad general & scientific web grounding across curated, SSRF-guarded
 * open-knowledge sources (Wikipedia EN/AR, Wikidata Knowledge Graph, OpenAlex
 * Scholarly Graph, DuckDuckGo Instant Reference) and compiles live multi-hop
 * Wikidata relational triples directly for Mīzān's Arabic-core IR + Fault-Tolerant
 * BigInt GCD + `أ-ص-ل_k` latent prime discovery.
 *
 * Security:
 *   - Every outbound fetch uses `fetchAllowlistedUrl` (HTTPS-only, allowlisted
 *     hosts, redirect re-validation, SSRF IP blocking, 256 KB cap, 8s timeout).
 *   - Zero arbitrary URLs; all endpoints are constructed from sanitized queries
 *     and strictly validated Wikidata Q-IDs.
 *   - Pure zero-regex parsing for Q-IDs, properties, and JSON extraction.
 */

export interface WikidataRelationSpec {
  readonly propertyId: string;
  readonly predicate: string;
  readonly arabicRoot: string;
  readonly arabicLabel: string;
  readonly expandInHop2: boolean;
}

/**
 * Broad structured Wikidata relational properties mapped to canonical binary
 * predicates AND classical Arabic triliteral roots for Mīzān's processing core.
 */
export const WIKIDATA_RELATION_SPECS: ReadonlyArray<WikidataRelationSpec> = [
  { propertyId: 'P131', predicate: 'located_in', arabicRoot: 'و-ق-ع', arabicLabel: 'يقع في', expandInHop2: true },
  { propertyId: 'P17', predicate: 'country', arabicRoot: 'د-و-ل', arabicLabel: 'دولة', expandInHop2: true },
  { propertyId: 'P30', predicate: 'continent', arabicRoot: 'ق-ر-ر', arabicLabel: 'قارة', expandInHop2: false },
  { propertyId: 'P37', predicate: 'official_language', arabicRoot: 'ل-غ-و', arabicLabel: 'لغة رسمية', expandInHop2: false },
  { propertyId: 'P36', predicate: 'capital', arabicRoot: 'ع-ص-م', arabicLabel: 'عاصمة', expandInHop2: false },
  { propertyId: 'P1376', predicate: 'capital_of', arabicRoot: 'ع-ص-م', arabicLabel: 'عاصمة لـ', expandInHop2: true },
  { propertyId: 'P361', predicate: 'part_of', arabicRoot: 'ج-ز-أ', arabicLabel: 'جزء من', expandInHop2: true },
  { propertyId: 'P22', predicate: 'father', arabicRoot: 'ن-س-ب', arabicLabel: 'الأب', expandInHop2: true },
  { propertyId: 'P25', predicate: 'mother', arabicRoot: 'ن-س-ب', arabicLabel: 'الأم', expandInHop2: true },
  { propertyId: 'P112', predicate: 'founded_by', arabicRoot: 'أ-س-س', arabicLabel: 'أسسه', expandInHop2: true },
  { propertyId: 'P159', predicate: 'headquarters', arabicRoot: 'م-ق-ر', arabicLabel: 'مقر', expandInHop2: true },
  { propertyId: 'P19', predicate: 'born_in', arabicRoot: 'و-ل-د', arabicLabel: 'ولد في', expandInHop2: true },
  { propertyId: 'P27', predicate: 'citizen_of', arabicRoot: 'و-ط-ن', arabicLabel: 'مواطنة', expandInHop2: true },
  { propertyId: 'P69', predicate: 'educated_at', arabicRoot: 'ع-ل-م', arabicLabel: 'تعلم في', expandInHop2: true },
  { propertyId: 'P106', predicate: 'occupation', arabicRoot: 'ع-م-ل', arabicLabel: 'مهنة', expandInHop2: false },
  { propertyId: 'P50', predicate: 'author', arabicRoot: 'أ-ل-ف', arabicLabel: 'مؤلف', expandInHop2: true },
  { propertyId: 'P170', predicate: 'creator', arabicRoot: 'ص-ن-ع', arabicLabel: 'مبدع', expandInHop2: true },
  { propertyId: 'P138', predicate: 'named_after', arabicRoot: 'س-م-و', arabicLabel: 'سمي باسم', expandInHop2: false },
];

export const WIKIDATA_RELATION_MAP: ReadonlyMap<string, WikidataRelationSpec> = new Map(
  WIKIDATA_RELATION_SPECS.map((s) => [s.propertyId, s])
);

export interface RawRelationalTripleCandidate {
  readonly subject: string;
  readonly subjectAr?: string;
  readonly subjectQid: string;
  readonly predicate: string;
  readonly arabicRoot: string;
  readonly propertyId: string;
  readonly object: string;
  readonly objectAr?: string;
  readonly objectQid: string;
  readonly hop: number;
  readonly sourceUrl: string;
}

export interface BroadWebSearchItem {
  readonly source: 'wikipedia_en' | 'wikipedia_ar' | 'wikidata' | 'openalex' | 'duckduckgo';
  readonly sourceHost: string;
  readonly title: string;
  readonly subtitle?: string;
  readonly snippet: string;
  readonly url: string;
  readonly qid?: string;
  readonly year?: number;
  readonly citedByCount?: number;
}

export interface BroadWebSearchPayload {
  readonly ok: true;
  readonly query: string;
  readonly lang: 'en' | 'ar';
  readonly fetchedAt: string;
  readonly sourceSha256: string;
  readonly results: readonly BroadWebSearchItem[];
  readonly equivalences: readonly RawEquivalenceCandidate[];
  readonly taxonomy: readonly RawTaxonomyCandidate[];
  readonly relationalTriples: readonly RawRelationalTripleCandidate[];
  readonly sourcesQueried: readonly string[];
}

export interface BroadWebSearchError {
  readonly ok: false;
  readonly error: string;
}

export type BroadWebSearchResponse = BroadWebSearchPayload | BroadWebSearchError;

export interface WikidataGraphPayload {
  readonly ok: true;
  readonly topics: readonly string[];
  readonly seedQids: readonly string[];
  readonly hops: number;
  readonly fetchedAt: string;
  readonly sourceSha256: string;
  readonly triples: readonly RawRelationalTripleCandidate[];
  readonly equivalences: readonly RawEquivalenceCandidate[];
  readonly taxonomy: readonly RawTaxonomyCandidate[];
  readonly sources: readonly { host: string; url: string }[];
}

export interface WikidataGraphError {
  readonly ok: false;
  readonly error: string;
}

export type WikidataGraphResponse = WikidataGraphPayload | WikidataGraphError;

// Pure zero-regex Q-ID validator (e.g. Q79, Q85)
export function isStrictQid(id: unknown): id is string {
  if (typeof id !== 'string' || id.length < 2 || id.length > 16 || id[0] !== 'Q') {
    return false;
  }
  for (let i = 1; i < id.length; i++) {
    const code = id.charCodeAt(i);
    if (code < 48 || code > 57) return false;
  }
  return true;
}

function isArabicString(text: string): boolean {
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c >= 0x0600 && c <= 0x06ff) return true;
  }
  return false;
}

function sanitizeSafeHttpsUrl(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (!trimmed.startsWith('https://') || trimmed.length > 512) return fallback;
  try {
    const u = new URL(trimmed);
    if (u.protocol !== 'https:') return fallback;
    return u.toString();
  } catch {
    return fallback;
  }
}

// Short-TTL bounded server cache for broad knowledge lookups
const BROAD_CACHE_TTL_MS = 10 * 60 * 1000;
const BROAD_CACHE_MAX_ENTRIES = 260;
const broadResponseCache = new Map<
  string,
  { expiresAt: number; res: Awaited<ReturnType<typeof fetchAllowlistedUrl>> }
>();

async function fetchBroadCached(
  url: string
): Promise<Awaited<ReturnType<typeof fetchAllowlistedUrl>>> {
  const now = Date.now();
  const hit = broadResponseCache.get(url);
  if (hit && hit.expiresAt > now) {
    return hit.res;
  }
  let res = await fetchAllowlistedUrl(url);
  if (!res.ok && (res.httpStatus === 429 || res.httpStatus >= 500 || res.httpStatus === 0)) {
    await new Promise((resolve) => setTimeout(resolve, 750));
    res = await fetchAllowlistedUrl(url);
  }
  if (res.ok && res.bodyText) {
    if (broadResponseCache.size >= BROAD_CACHE_MAX_ENTRIES) {
      const oldest = broadResponseCache.keys().next().value;
      if (oldest) broadResponseCache.delete(oldest);
    }
    broadResponseCache.set(url, {
      expiresAt: Date.now() + BROAD_CACHE_TTL_MS,
      res,
    });
  }
  return res;
}

/**
 * Pure deterministic parser for Wikidata entity claims -> binary relational triples
 * + pending target Q-IDs needing label resolution.
 */
export function parseWikidataRelationalClaims(params: {
  subjectQid: string;
  subjectEn: string;
  subjectAr?: string;
  claims: Readonly<Record<string, unknown>>;
  resolvedLabels?: Readonly<Record<string, { en?: string; ar?: string }>>;
  hop: number;
  maxTargetsPerProp?: number;
}): {
  triples: RawRelationalTripleCandidate[];
  targetQidsToResolve: string[];
  taxonomyQidsToResolve: string[];
  taxonomy: RawTaxonomyCandidate[];
} {
  const triples: RawRelationalTripleCandidate[] = [];
  const targetQidsToResolve: string[] = [];
  const taxonomyQidsToResolve: string[] = [];
  const taxonomy: RawTaxonomyCandidate[] = [];
  const maxPerProp = params.maxTargetsPerProp ?? 2;
  const sourceUrl = `https://www.wikidata.org/wiki/${encodeURIComponent(params.subjectQid)}`;
  const cleanSubj = (params.subjectEn || params.subjectAr || params.subjectQid).trim().toLowerCase();

  const extractTargetQidsFromClaimList = (rawList: unknown, limit: number): string[] => {
    if (!Array.isArray(rawList)) return [];
    const preferred: string[] = [];
    const normal: string[] = [];
    for (const stmt of rawList) {
      if (!stmt || typeof stmt !== 'object') continue;
      const rec = stmt as {
        rank?: unknown;
        mainsnak?: { datavalue?: { value?: { id?: unknown } } };
      };
      if (rec.rank === 'deprecated') continue;
      const targetId = rec.mainsnak?.datavalue?.value?.id;
      if (!isStrictQid(targetId)) continue;
      if (rec.rank === 'preferred') preferred.push(targetId);
      else normal.push(targetId);
    }
    const ordered = [...preferred, ...normal];
    const unique: string[] = [];
    for (const id of ordered) {
      if (!unique.includes(id)) unique.push(id);
      if (unique.length >= limit) break;
    }
    return unique;
  };

  for (const spec of WIKIDATA_RELATION_SPECS) {
    const targets = extractTargetQidsFromClaimList(params.claims[spec.propertyId], maxPerProp);
    for (const targetQid of targets) {
      if (targetQid === params.subjectQid) continue;
      const resolved = params.resolvedLabels?.[targetQid];
      const objEn = resolved?.en?.trim();
      const objAr = resolved?.ar?.trim();
      if (objEn || objAr) {
        triples.push({
          subject: cleanSubj,
          subjectAr: params.subjectAr?.trim() || undefined,
          subjectQid: params.subjectQid,
          predicate: spec.predicate,
          arabicRoot: spec.arabicRoot,
          propertyId: spec.propertyId,
          object: (objEn || objAr || targetQid).toLowerCase(),
          objectAr: objAr || undefined,
          objectQid: targetQid,
          hop: params.hop,
          sourceUrl,
        });
      } else {
        targetQidsToResolve.push(targetQid);
      }
    }
  }

  // Also collect taxonomy edges (P279 subclass_of, P31 instance_of)
  const extractTax = (propId: 'P279' | 'P31', relation: 'SUBCLASS_OF' | 'INSTANCE_OF') => {
    const parents = extractTargetQidsFromClaimList(params.claims[propId], 2);
    for (const parentQid of parents) {
      const resolved = params.resolvedLabels?.[parentQid];
      const pLabel = resolved?.en?.trim() || resolved?.ar?.trim();
      if (pLabel) {
        taxonomy.push({
          subject: cleanSubj,
          parentType: pLabel.toLowerCase(),
          relation,
          qid: params.subjectQid,
          parentQid,
          sourceUrl,
        });
      } else {
        taxonomyQidsToResolve.push(parentQid);
      }
    }
  };
  extractTax('P279', 'SUBCLASS_OF');
  extractTax('P31', 'INSTANCE_OF');

  return { triples, targetQidsToResolve, taxonomyQidsToResolve, taxonomy };
}

/**
 * Pure deterministic parser for Wikipedia Action API `list=search` responses.
 */
export function parseWikipediaSearchPayload(params: {
  payload: unknown;
  lang: 'en' | 'ar';
  limit?: number;
}): BroadWebSearchItem[] {
  const out: BroadWebSearchItem[] = [];
  if (!params.payload || typeof params.payload !== 'object') return out;
  const host = params.lang === 'ar' ? 'ar.wikipedia.org' : 'en.wikipedia.org';
  const source: BroadWebSearchItem['source'] = params.lang === 'ar' ? 'wikipedia_ar' : 'wikipedia_en';
  const search = (params.payload as { query?: { search?: unknown } }).query?.search;
  if (!Array.isArray(search)) return out;

  const limit = params.limit ?? 4;
  for (const item of search.slice(0, limit)) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as { title?: unknown; snippet?: unknown };
    const title = typeof rec.title === 'string' ? rec.title.trim() : '';
    if (!title) continue;
    const snippet =
      typeof rec.snippet === 'string' ? stripHtmlToPlainText(rec.snippet, 260) : '';
    const slug = encodeURIComponent(title.split(' ').join('_'));
    out.push({
      source,
      sourceHost: host,
      title,
      subtitle: params.lang === 'ar' ? 'ويكيبيديا العربية' : 'Wikipedia',
      snippet: snippet || title,
      url: `https://${host}/wiki/${slug}`,
    });
  }
  return out;
}

/**
 * Pure deterministic parser for OpenAlex `/works?search=...` JSON payloads.
 */
export function parseOpenAlexSearchPayload(params: {
  payload: unknown;
  limit?: number;
}): BroadWebSearchItem[] {
  const out: BroadWebSearchItem[] = [];
  if (!params.payload || typeof params.payload !== 'object') return out;
  const results = (params.payload as { results?: unknown }).results;
  if (!Array.isArray(results)) return out;

  const limit = params.limit ?? 3;
  for (const work of results.slice(0, limit)) {
    if (!work || typeof work !== 'object') continue;
    const rec = work as {
      id?: unknown;
      display_name?: unknown;
      publication_year?: unknown;
      cited_by_count?: unknown;
      doi?: unknown;
      primary_location?: { source?: { display_name?: unknown } };
      authorships?: Array<{ author?: { display_name?: unknown } }>;
    };
    const title = typeof rec.display_name === 'string' ? rec.display_name.trim() : '';
    if (!title) continue;
    const year = typeof rec.publication_year === 'number' ? rec.publication_year : undefined;
    const citedByCount = typeof rec.cited_by_count === 'number' ? rec.cited_by_count : undefined;
    const venue =
      typeof rec.primary_location?.source?.display_name === 'string'
        ? rec.primary_location.source.display_name.trim()
        : '';
    const authors = Array.isArray(rec.authorships)
      ? rec.authorships
          .slice(0, 3)
          .map((a) => (typeof a?.author?.display_name === 'string' ? a.author.display_name.trim() : ''))
          .filter((a) => a.length > 0)
      : [];
    const snippetParts: string[] = [];
    if (authors.length > 0) snippetParts.push(authors.join(', '));
    if (venue) snippetParts.push(venue);
    if (year !== undefined) snippetParts.push(String(year));
    if (citedByCount !== undefined) snippetParts.push(`${citedByCount} citations`);

    const fallbackUrl = 'https://openalex.org/';
    const rawLink = typeof rec.doi === 'string' && rec.doi.startsWith('https://')
      ? rec.doi
      : typeof rec.id === 'string'
        ? rec.id
        : fallbackUrl;

    out.push({
      source: 'openalex',
      sourceHost: 'api.openalex.org',
      title,
      subtitle: 'OpenAlex Scholarly Work',
      snippet: snippetParts.join(' · ') || 'Peer-reviewed scholarly record',
      url: sanitizeSafeHttpsUrl(rawLink, fallbackUrl),
      year,
      citedByCount,
    });
  }
  return out;
}

/**
 * Pure deterministic parser for DuckDuckGo Instant Answer JSON (`?q=...&format=json&no_html=1`).
 */
export function parseDuckDuckGoPayload(params: { payload: unknown }): BroadWebSearchItem[] {
  const out: BroadWebSearchItem[] = [];
  if (!params.payload || typeof params.payload !== 'object') return out;
  const rec = params.payload as {
    Heading?: unknown;
    AbstractText?: unknown;
    AbstractURL?: unknown;
    AbstractSource?: unknown;
    RelatedTopics?: unknown;
  };
  const heading = typeof rec.Heading === 'string' ? rec.Heading.trim() : '';
  const abstractText = typeof rec.AbstractText === 'string' ? rec.AbstractText.trim() : '';
  if (heading && abstractText) {
    out.push({
      source: 'duckduckgo',
      sourceHost: 'api.duckduckgo.com',
      title: heading,
      subtitle:
        typeof rec.AbstractSource === 'string' && rec.AbstractSource.trim()
          ? `DuckDuckGo · ${rec.AbstractSource.trim()}`
          : 'DuckDuckGo Instant Reference',
      snippet: abstractText.length > 280 ? `${abstractText.slice(0, 280)}…` : abstractText,
      url: sanitizeSafeHttpsUrl(rec.AbstractURL, 'https://duckduckgo.com/'),
    });
  }
  return out;
}

/**
 * Batch-fetches English and Arabic labels for up to 40 Wikidata Q-IDs in one request.
 */
async function fetchWikidataBilingualLabels(
  qids: readonly string[]
): Promise<Record<string, { en?: string; ar?: string }>> {
  const unique = Array.from(new Set(qids.filter(isStrictQid))).slice(0, 40);
  if (unique.length === 0) return {};
  const url = `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${unique.join('|')}&props=labels&languages=en|ar&format=json`;
  const res = await fetchBroadCached(url);
  if (!res.ok || !res.bodyText) return {};
  try {
    const json = JSON.parse(res.bodyText) as {
      entities?: Record<string, { labels?: { en?: { value?: string }; ar?: { value?: string } } }>;
    };
    const map: Record<string, { en?: string; ar?: string }> = {};
    for (const qid of unique) {
      const ent = json.entities?.[qid];
      const en = typeof ent?.labels?.en?.value === 'string' ? ent.labels.en.value.trim() : undefined;
      const ar = typeof ent?.labels?.ar?.value === 'string' ? ent.labels.ar.value.trim() : undefined;
      if (en || ar) map[qid] = { en, ar };
    }
    return map;
  } catch {
    return {};
  }
}

/**
 * Fetches selected Wikidata relational & taxonomy claims for a single entity safely
 * via compact `wbgetclaims` calls (immune to 256 KB truncation on mega-entities).
 */
async function fetchEntityRelationalClaims(
  qid: string,
  propIds: readonly string[]
): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = {};
  if (!isStrictQid(qid)) return out;
  const uniqueProps = Array.from(new Set(propIds)).slice(0, 12);
  const results = await Promise.all(
    uniqueProps.map(async (propId) => {
      const url = `https://www.wikidata.org/w/api.php?action=wbgetclaims&entity=${qid}&property=${propId}&format=json`;
      const res = await fetchBroadCached(url);
      if (!res.ok || !res.bodyText) return { propId, list: null as unknown };
      try {
        const json = JSON.parse(res.bodyText) as { claims?: Record<string, unknown> };
        const arr = json.claims?.[propId];
        return { propId, list: Array.isArray(arr) ? arr : null };
      } catch {
        return { propId, list: null };
      }
    })
  );
  for (const item of results) {
    if (Array.isArray(item.list) && item.list.length > 0) {
      out[item.propId] = item.list;
    }
  }
  return out;
}

const CORE_HOP1_PROPS = [
  'P131',
  'P17',
  'P30',
  'P37',
  'P36',
  'P361',
  'P22',
  'P25',
  'P112',
  'P19',
  'P27',
  'P69',
] as const;

const CORE_HOP2_PROPS = ['P17', 'P30', 'P37', 'P36', 'P131', 'P361', 'P22', 'P25'] as const;

/**
 * Searches Wikidata for a topic and returns the best non-disambiguation Q-ID.
 */
async function resolveTopicToWikidataQid(
  topic: string,
  lang: 'en' | 'ar'
): Promise<{ qid: string; label: string; description: string } | null> {
  if (isStrictQid(topic)) {
    return { qid: topic, label: topic, description: '' };
  }
  const url = `https://www.wikidata.org/w/api.php?action=wbsearchentities&search=${encodeURIComponent(topic)}&language=${lang}&limit=5&format=json`;
  const res = await fetchBroadCached(url);
  if (!res.ok || !res.bodyText) return null;
  try {
    const json = JSON.parse(res.bodyText) as {
      search?: Array<{ id?: string; label?: string; description?: string }>;
    };
    const hits = (Array.isArray(json.search) ? json.search : []).filter((h) => isStrictQid(h?.id));
    if (hits.length === 0) return null;
    const preferred =
      hits.find((h) => {
        const desc = (h.description ?? '').toLowerCase();
        return !desc.includes('disambiguation') && !desc.includes('wikimedia') && !desc.includes('film') && !desc.includes('song');
      }) ?? hits[0];
    return {
      qid: preferred.id!,
      label: preferred.label ?? topic,
      description: preferred.description ?? '',
    };
  } catch {
    return null;
  }
}

/**
 * Live Multi-Hop Wikidata Relational Graph Harvester:
 * Given 1–6 topics (e.g. "Cairo, Alexandria, Giza" or "Al-Khwarizmi"),
 * extracts hop-1 and hop-2 structured Wikidata relational triples, resolves
 * bilingual EN + AR labels for all nodes, and seals the graph with SHA-256.
 */
export async function performWikidataRelationalGraphResearch(params: {
  rawTopics: string;
  lang?: 'en' | 'ar';
  hops?: number;
}): Promise<{ status: number; body: WikidataGraphResponse }> {
  // Split comma/semicolon/Arabic-comma separated topics (pure zero-regex)
  const rawList: string[] = [];
  let buf = '';
  for (let i = 0; i < params.rawTopics.length; i++) {
    const ch = params.rawTopics[i];
    if (ch === ',' || ch === ';' || ch === '،' || ch === '؛') {
      if (buf.trim()) rawList.push(buf.trim());
      buf = '';
    } else {
      buf += ch;
    }
  }
  if (buf.trim()) rawList.push(buf.trim());

  const cleanTopics: string[] = [];
  for (const item of rawList.slice(0, 6)) {
    const clean = sanitizeTopicQuery(item);
    if (clean && !cleanTopics.includes(clean)) cleanTopics.push(clean);
  }

  if (cleanTopics.length === 0) {
    return {
      status: 400,
      body: {
        ok: false,
        error: 'Provide 1 to 6 clean topic names or Wikidata Q-IDs (e.g. "Cairo, Alexandria, Giza").',
      },
    };
  }

  const hops = params.hops === 1 ? 1 : 2;
  const seedQids: string[] = [];
  const seedClaimsByQid = new Map<string, Record<string, unknown>>();
  const sources: Array<{ host: string; url: string }> = [];

  // Resolve seed topics -> Wikidata Q-IDs
  const resolvedSeeds = await Promise.all(
    cleanTopics.map((topic) => {
      const lang: 'en' | 'ar' = params.lang ?? (isArabicString(topic) ? 'ar' : 'en');
      return resolveTopicToWikidataQid(topic, lang);
    })
  );

  for (const hit of resolvedSeeds) {
    if (hit && !seedQids.includes(hit.qid)) {
      seedQids.push(hit.qid);
      sources.push({
        host: 'www.wikidata.org',
        url: `https://www.wikidata.org/wiki/${hit.qid}`,
      });
    }
  }

  if (seedQids.length === 0) {
    return {
      status: 200,
      body: {
        ok: false,
        error: `No Wikidata entities matched: ${cleanTopics.join(', ')}.`,
      },
    };
  }

  // Hop 1: Fetch core relational claims for all seed Q-IDs
  const hop1Entries = await Promise.all(
    seedQids.map(async (qid) => ({
      qid,
      claims: await fetchEntityRelationalClaims(qid, [...CORE_HOP1_PROPS, 'P31', 'P279']),
    }))
  );

  const qidsNeedingLabels = new Set<string>(seedQids);
  const hop2Frontier = new Set<string>();

  for (const { qid, claims } of hop1Entries) {
    seedClaimsByQid.set(qid, claims);
    const firstPass = parseWikidataRelationalClaims({
      subjectQid: qid,
      subjectEn: qid,
      claims,
      hop: 1,
      maxTargetsPerProp: 2,
    });
    for (const tq of firstPass.targetQidsToResolve) qidsNeedingLabels.add(tq);
    for (const pq of firstPass.taxonomyQidsToResolve) qidsNeedingLabels.add(pq);

    // Select expandable intermediate nodes for Hop 2 (e.g., admin region, country, parent, founder)
    if (hops >= 2) {
      for (const spec of WIKIDATA_RELATION_SPECS) {
        if (!spec.expandInHop2) continue;
        const arr = claims[spec.propertyId];
        if (!Array.isArray(arr)) continue;
        for (const stmt of arr.slice(0, 1)) {
          const id = (stmt as { mainsnak?: { datavalue?: { value?: { id?: unknown } } } })?.mainsnak
            ?.datavalue?.value?.id;
          if (isStrictQid(id) && !seedQids.includes(id) && hop2Frontier.size < 8) {
            hop2Frontier.add(id);
          }
        }
      }
    }
  }

  // Hop 2: Expand intermediate target entities so multi-hop paths (e.g. city -> region -> country -> continent/language) complete!
  const hop2ClaimsByQid = new Map<string, Record<string, unknown>>();
  if (hops >= 2 && hop2Frontier.size > 0) {
    const hop2List = Array.from(hop2Frontier);
    const hop2Entries = await Promise.all(
      hop2List.map(async (qid) => ({
        qid,
        claims: await fetchEntityRelationalClaims(qid, [...CORE_HOP2_PROPS]),
      }))
    );
    for (const { qid, claims } of hop2Entries) {
      hop2ClaimsByQid.set(qid, claims);
      qidsNeedingLabels.add(qid);
      const pass = parseWikidataRelationalClaims({
        subjectQid: qid,
        subjectEn: qid,
        claims,
        hop: 2,
        maxTargetsPerProp: 2,
      });
      for (const tq of pass.targetQidsToResolve) qidsNeedingLabels.add(tq);
    }
  }

  // Resolve ALL entity labels (English + Arabic) in 1 batched call
  const labelMap = await fetchWikidataBilingualLabels(Array.from(qidsNeedingLabels));

  const triples: RawRelationalTripleCandidate[] = [];
  const taxonomy: RawTaxonomyCandidate[] = [];
  const equivalences: RawEquivalenceCandidate[] = [];
  const seenTripleKeys = new Set<string>();
  const seenEqKeys = new Set<string>();
  const seenTaxKeys = new Set<string>();

  const registerEquiv = (qid: string) => {
    const lbl = labelMap[qid];
    if (!lbl?.en || !lbl?.ar) return;
    const key = `${qid}:${lbl.en.toLowerCase()}`;
    if (seenEqKeys.has(key)) return;
    seenEqKeys.add(key);
    equivalences.push({
      en: lbl.en.toLowerCase(),
      ar: lbl.ar,
      qid,
      sourceHost: 'www.wikidata.org',
      sourceUrl: `https://www.wikidata.org/wiki/${qid}`,
    });
  };

  for (const qid of qidsNeedingLabels) {
    registerEquiv(qid);
  }

  const collectFromMap = (claimsMap: Map<string, Record<string, unknown>>, hop: number) => {
    for (const [qid, claims] of claimsMap.entries()) {
      const lbl = labelMap[qid];
      const subjEn = lbl?.en ?? lbl?.ar ?? qid;
      const parsed = parseWikidataRelationalClaims({
        subjectQid: qid,
        subjectEn: subjEn,
        subjectAr: lbl?.ar,
        claims,
        resolvedLabels: labelMap,
        hop,
        maxTargetsPerProp: 2,
      });
      for (const tr of parsed.triples) {
        const key = `${tr.subject}|${tr.predicate}|${tr.object}`;
        if (!seenTripleKeys.has(key)) {
          seenTripleKeys.add(key);
          triples.push(tr);
        }
      }
      for (const tx of parsed.taxonomy) {
        const key = `${tx.subject}|${tx.relation}|${tx.parentType}`;
        if (!seenTaxKeys.has(key)) {
          seenTaxKeys.add(key);
          taxonomy.push(tx);
        }
      }
    }
  };

  collectFromMap(seedClaimsByQid, 1);
  collectFromMap(hop2ClaimsByQid, 2);

  const fetchedAt = new Date().toISOString();
  const sourceSha256 = computeServerSha256(
    JSON.stringify({
      topics: cleanTopics,
      seedQids,
      hops,
      triples,
      equivalences,
      taxonomy,
    })
  );

  return {
    status: 200,
    body: {
      ok: true,
      topics: cleanTopics,
      seedQids,
      hops,
      fetchedAt,
      sourceSha256,
      triples,
      equivalences,
      taxonomy,
      sources,
    },
  };
}

/**
 * Live Broad Web Knowledge Search across curated open-knowledge APIs:
 *   1. Wikipedia (EN + AR) full-text search
 *   2. Wikidata Knowledge Graph (entities + hop-1 relational triples + EN↔AR labels)
 *   3. OpenAlex Scholarly Knowledge Graph (peer-reviewed works & citation counts)
 *   4. DuckDuckGo Instant Reference API
 */
export async function performBroadWebSearch(params: {
  rawQuery: string;
  lang?: 'en' | 'ar';
}): Promise<{ status: number; body: BroadWebSearchResponse }> {
  const query = sanitizeTopicQuery(params.rawQuery);
  if (!query) {
    return {
      status: 400,
      body: {
        ok: false,
        error: 'Provide a clean search query (1–120 chars, no URL control characters).',
      },
    };
  }

  const lang: 'en' | 'ar' = params.lang ?? (isArabicString(query) ? 'ar' : 'en');
  const wikiHost = lang === 'ar' ? 'ar.wikipedia.org' : 'en.wikipedia.org';

  const wikiSearchUrl = `https://${wikiHost}/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&srlimit=4&format=json`;
  const wdSearchUrl = `https://www.wikidata.org/w/api.php?action=wbsearchentities&search=${encodeURIComponent(query)}&language=${lang}&limit=4&format=json`;
  const openAlexUrl = `https://api.openalex.org/works?search=${encodeURIComponent(query)}&per-page=3&select=id,display_name,publication_year,cited_by_count,doi,primary_location,authorships`;
  const ddgUrl = `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=1`;

  const [wikiRes, wdRes, oaRes, ddgRes] = await Promise.all([
    fetchBroadCached(wikiSearchUrl),
    fetchBroadCached(wdSearchUrl),
    fetchBroadCached(openAlexUrl),
    fetchBroadCached(ddgUrl),
  ]);

  const results: BroadWebSearchItem[] = [];
  const sourcesQueried: string[] = [wikiHost, 'www.wikidata.org', 'api.openalex.org', 'api.duckduckgo.com'];
  const equivalences: RawEquivalenceCandidate[] = [];
  const taxonomy: RawTaxonomyCandidate[] = [];
  const relationalTriples: RawRelationalTripleCandidate[] = [];

  if (ddgRes.ok && ddgRes.bodyText) {
    try {
      results.push(...parseDuckDuckGoPayload({ payload: JSON.parse(ddgRes.bodyText) }));
    } catch {
      // Non-fatal
    }
  }

  if (wikiRes.ok && wikiRes.bodyText) {
    try {
      results.push(
        ...parseWikipediaSearchPayload({
          payload: JSON.parse(wikiRes.bodyText),
          lang,
          limit: 4,
        })
      );
    } catch {
      // Non-fatal
    }
  }

  let topWikidataQid: string | null = null;
  if (wdRes.ok && wdRes.bodyText) {
    try {
      const wdJson = JSON.parse(wdRes.bodyText) as {
        search?: Array<{ id?: string; label?: string; description?: string }>;
      };
      const hits = (Array.isArray(wdJson.search) ? wdJson.search : []).filter((h) =>
        isStrictQid(h?.id)
      );
      const substantiveHit = hits.slice(0, 4).find((h) => {
        const desc = (h.description ?? '').toLowerCase();
        return (
          desc.length > 0 &&
          !desc.includes('family name') &&
          !desc.includes('given name') &&
          !desc.includes('surname') &&
          !desc.includes('disambiguation')
        );
      });
      if (substantiveHit?.id) topWikidataQid = substantiveHit.id;
      for (const h of hits.slice(0, 3)) {
        const qid = h.id!;
        if (!topWikidataQid) topWikidataQid = qid;
        results.push({
          source: 'wikidata',
          sourceHost: 'www.wikidata.org',
          title: h.label ?? qid,
          subtitle: `Wikidata ${qid}`,
          snippet: h.description ?? 'Structured knowledge graph entity',
          url: `https://www.wikidata.org/wiki/${qid}`,
          qid,
        });
      }
    } catch {
      // Non-fatal
    }
  }

  if (oaRes.ok && oaRes.bodyText) {
    try {
      results.push(
        ...parseOpenAlexSearchPayload({
          payload: JSON.parse(oaRes.bodyText),
          limit: 3,
        })
      );
    } catch {
      // Non-fatal
    }
  }

  // Enrich the top Wikidata hit with hop-1 relational triples & bilingual equivalence
  if (topWikidataQid) {
    const claims = await fetchEntityRelationalClaims(topWikidataQid, [
      'P17',
      'P131',
      'P159',
      'P452',
      'P30',
      'P37',
      'P36',
      'P361',
      'P112',
      'P31',
      'P279',
    ]);
    const initial = parseWikidataRelationalClaims({
      subjectQid: topWikidataQid,
      subjectEn: topWikidataQid,
      claims,
      hop: 1,
      maxTargetsPerProp: 2,
    });
    const toResolve = [topWikidataQid, ...initial.targetQidsToResolve, ...initial.taxonomyQidsToResolve];
    const lblMap = await fetchWikidataBilingualLabels(toResolve);
    const subjLbl = lblMap[topWikidataQid];
    const resolved = parseWikidataRelationalClaims({
      subjectQid: topWikidataQid,
      subjectEn: subjLbl?.en ?? subjLbl?.ar ?? query,
      subjectAr: subjLbl?.ar,
      claims,
      resolvedLabels: lblMap,
      hop: 1,
      maxTargetsPerProp: 2,
    });
    relationalTriples.push(...resolved.triples);
    taxonomy.push(...resolved.taxonomy);
    for (const qid of toResolve) {
      const l = lblMap[qid];
      if (l?.en && l?.ar && !equivalences.some((e) => e.qid === qid)) {
        equivalences.push({
          en: l.en.toLowerCase(),
          ar: l.ar,
          qid,
          sourceHost: 'www.wikidata.org',
          sourceUrl: `https://www.wikidata.org/wiki/${qid}`,
        });
      }
    }
  }

  const fetchedAt = new Date().toISOString();
  const sourceSha256 = computeServerSha256(
    JSON.stringify({
      query,
      lang,
      results,
      equivalences,
      taxonomy,
      relationalTriples,
    })
  );

  return {
    status: 200,
    body: {
      ok: true,
      query,
      lang,
      fetchedAt,
      sourceSha256,
      results,
      equivalences,
      taxonomy,
      relationalTriples,
      sourcesQueried,
    },
  };
}
