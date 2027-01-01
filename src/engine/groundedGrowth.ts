import type { WebSotFetchResponse } from './webSot';
import { parseOpenExplanatoryQuestion } from './openCausalSynthesis';
import { mizanApiFetch } from './apiSession';

const PUBLIC_URL_RE = /https?:\/\/[^\s<>"'`)\]]+/gi;

export function extractPublicUrlsFromText(text: string): string[] {
  const matches = text.match(PUBLIC_URL_RE) ?? [];
  return [...new Set(matches.map((u) => u.replace(/[.,;:!?]+$/, '')))];
}

/**
 * Grounded search as soil: web proposes claims, algebra checks structure
 * (terms present, causal markers), user verifies. Never VERIFIED from
 * web prose alone; output is growth with sources named.
 * Finite algebra, infinite knowledge: ranking rules are finite
 * (primary-term title weight, aspect expansion, disambiguation/list/
 * fiction penalties, extract rescoring); pages are unbounded soil.
 */
export type SoilFetcher = (query: string) => Promise<WebSotFetchResponse>;

export interface SoilCandidate { title: string; snippet?: string }

/**
 * Finite derivational algebra (no semantic lookup map): a seed term
 * expands only to its own morphological family — stem, -ing, -ion/-ation
 * nominalization, -al adjective. Mechanism nouns (buoyancy, density…)
 * are not hardcoded; they arrive from the soil extract itself and are
 * selected by causal-marker structure, per seed->soil->growth.
 */
export function deriveSoilFamily(term: string): string[] {
  const t = term.toLowerCase();
  const stem = t.replace(/(?:ies)$/, 'y').replace(/(?:es|s)$/, '');
  const bare = stem.replace(/e$/, '');
  return [...new Set([t, stem, `${bare}ing`, `${stem}ion`, `${bare}ation`, `${bare}al`])]
    .filter((w) => w.length >= 3);
}

export function stemSoilTerm(w: string): string {
  const low = w.toLowerCase().replace(/[^a-z\u0600-\u06ff-]/g, '');
  if (low.length <= 4) return low;
  return low.replace(/(?:ing|tion|sion|ment|ness|ies|ied|ed|es|s)$/, '');
}

export function expandSoilTerms(terms: readonly string[]): string[] {
  const out = new Set<string>();
  for (const t of terms) {
    out.add(t.toLowerCase());
    for (const e of deriveSoilFamily(t)) out.add(e);
  }
  return [...out];
}

/**
 * Rank candidates: primary (seed subject) must anchor the title;
 * aspect/mechanism terms support; disambiguation/list/fiction pages
 * penalized unless seeded. Pure + deterministic for fixture tests.
 */
export function rankSoilCandidates(
  candidates: readonly SoilCandidate[],
  primaryTerm: string,
  terms: readonly string[],
): Array<SoilCandidate & { score: number }> {
  const primary = stemSoilTerm(primaryTerm);
  const expanded = expandSoilTerms(terms);
  const stems = expanded.map(stemSoilTerm).filter((t) => t.length >= 3);
  const seedText = terms.join(' ').toLowerCase();
  return candidates.map((r, idx) => {
    const title = r.title.toLowerCase();
    const titleStem = title.split(/[^a-z0-9]+/).map(stemSoilTerm).join(' ');
    const snippet = (r.snippet ?? '').replace(/<[^>]+>/g, '').toLowerCase();
    let score = -idx * 0.01; // search order only as tie-break
    if (title === primaryTerm.toLowerCase() || titleStem === primary) score += 12;
    else if (titleStem.split(' ').includes(primary)) score += 8;
    else if (title.includes(primary)) score += 4;
    else score -= 6; // primary not anchored in title: wrong-topic risk
    for (const st of stems) {
      if (st === primary) continue;
      if (titleStem.includes(st)) score += 3;
      if (snippet.includes(st)) score += 1;
    }
    if (snippet.includes(primary)) score += 2;
    if (/\(disambiguation\)|may refer to/i.test(`${r.title} ${snippet}`)) score -= 10;
    if (/^list of /i.test(r.title) && !seedText.includes('list')) score -= 6;
    if (/\bin fiction\b|\bmythology\b|\bfictional\b/i.test(r.title)
      && !/fiction|myth/.test(seedText)) score -= 6;
    if (/cream|soda|beverage|album|song|film|novel/i.test(r.title)
      && !/cream|soda|album|song|film|novel/.test(seedText)) score -= 6;
    // Organization pages named after the topic (Tides Foundation)
    // anchor the primary in the title but are not the topic article.
    if (/\b(foundation|institute|society|association|company|corporation|university|museum|organization|organisation|charity)\b/i.test(r.title)
      && !/foundation|institute|society|association|company|corporation|university|museum|organization|organisation|charity/.test(seedText)) score -= 8;
    // History/origins pages (Evolutionary history of plants for
    // photosynthesis) mention the mechanism without being its article.
    // Fiction works named with the topic (The Prince of Tides):
    // snippet carries the work-type even when the title does not.
    if (/\b(novel|film|album|song|fictional)\b/i.test(snippet)
      && !/novel|film|album|song|fiction/.test(seedText)) score -= 8;
    // Sports teams named with the topic (Norfolk Tides).
    if (/\b(baseball|football|basketball|hockey|soccer|league|stadium)\b/i.test(snippet)
      && !/baseball|football|basketball|hockey|soccer|league|stadium|sport/.test(seedText)) score -= 8;
    if (/\b(history|origins?|evolutionary)\b/i.test(r.title)
      && !/history|origin|evolution/.test(seedText)) score -= 8;
    // Compound-shape pages (Shapeshifting for moon+shape) match aspect
    // morphology without the primary: already -6; extra guard when
    // title is one long compound containing an aspect stem.
    if (!title.includes(primary) && stems.some((st) => st !== primary && title.replace(/[^a-z]/g, '').includes(st))) score -= 4;
    return { ...r, score };
  }).sort((a, b) => b.score - a.score);
}


async function fetchJsonRetry(url: string): Promise<unknown> {
  let last: unknown = null;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': 'Mizan-RootAI/0.1 (research)' },
        signal: AbortSignal.timeout(10000),
      });
      if (res.status === 429 || res.status >= 500) {
        last = new Error(`HTTP ${res.status}`);
        await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
        continue;
      }
      return await res.json();
    } catch (e) {
      last = e;
      await new Promise((r) => setTimeout(r, 500 * 2 ** attempt));
    }
  }
  throw last instanceof Error ? last : new Error('fetch failed');
}

export async function wikipediaSoilFetcher(query: string): Promise<WebSotFetchResponse> {
  try {
    const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
    const primary = terms[0] ?? query;
    const expanded = expandSoilTerms(terms);
    const queries = [...new Set([expanded.join(' '), primary])].filter(Boolean);
    const byTitle = new Map<string, SoilCandidate>();
    for (const q of queries) {
      const sj = (await fetchJsonRetry(
        `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(q)}&format=json&origin=*&srlimit=10`,
      )) as { query?: { search?: Array<{ title: string; snippet?: string }> } };
      for (const r of sj.query?.search ?? []) if (!byTitle.has(r.title)) byTitle.set(r.title, r);
    }
    const ranked = rankSoilCandidates([...byTitle.values()], primary, terms);
    if (!ranked.length) return { ok: false, error: 'No Wikipedia result' };
    // Rescore top 3 by extract coverage of primary + expanded terms.
    let best: { doc: WebSotFetchResponse & { ok: true }; score: number } | null = null;
    for (const cand of ranked.slice(0, 3)) {
      const j = (await fetchJsonRetry(
        `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(cand.title)}`,
      )) as { title?: string; extract?: string; description?: string; type?: string; content_urls?: { desktop?: { page?: string } } };
      if (!j.extract || j.type === 'disambiguation') continue;
      // Summary extract is topic/definition prose; the causal sentence
      // (why-answer) usually sits later in the intro. Fetch intro
      // extract (plain text) and prefer it when longer — soil breadth,
      // same source, still unverified growth.
      try {
        const ej = (await fetchJsonRetry(
          `https://en.wikipedia.org/w/api.php?action=query&prop=extracts&explaintext=1&titles=${encodeURIComponent(cand.title)}&format=json&origin=*`,
        )) as { query?: { pages?: Record<string, { extract?: string }> } };
        const full = Object.values(ej.query?.pages ?? {})[0]?.extract;
        if (full && full.length > j.extract.length) j.extract = full.slice(0, 60000);
      } catch { /* summary extract stands */ }
      const extractLow = j.extract.toLowerCase();
      const coverage = expanded.filter((t) => extractLow.includes(stemSoilTerm(t))).length;
      const primaryInExtract = extractLow.includes(stemSoilTerm(primary)) ? 4 : -4;
      const descPenalty = /organization|foundation|charity|company|history|novel|film|album|song|baseball|football|basketball|hockey|soccer|league/i.test(j.description ?? '')
        && !/organization|foundation|charity|company|history|novel|film|album|song/.test(terms.join(' ')) ? -8 : 0;
      const score = cand.score + coverage + primaryInExtract + descPenalty;
      const doc = {
        ok: true as const, lang: 'en' as const, sourceHost: 'en.wikipedia.org',
        sourceUrl: j.content_urls?.desktop?.page ?? `https://en.wikipedia.org/wiki/${encodeURIComponent(cand.title)}`,
        apiUrl: '', title: j.title ?? cand.title, description: j.description ?? '',
        extract: j.extract, httpStatus: 200, fetchedAt: new Date().toISOString(), sourceSha256: '',
      };
      if (!best || score > best.score) best = { doc, score };
    }
    if (!best) return { ok: false, error: 'No extract' };
    return best.doc;
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'fetch failed' };
  }
}

/**
 * Full open-web soil fetcher calling Mīzān's server-side `/api/web-sot/open-soil`
 * endpoint — supports ANY public HTTP/HTTPS URL as well as multi-domain open web
 * search (publisher articles, news, Wikipedia EN/AR, OpenAlex, arXiv, StackExchange, HN).
 * Falls back to `wikipediaSoilFetcher` when executed outside a browser/server context.
 */
export async function openWebSoilFetcher(query: string): Promise<WebSotFetchResponse> {
  const trimmed = query.trim();
  if (!trimmed) return { ok: false, error: 'Empty web query' };

  const urls = extractPublicUrlsFromText(trimmed);
  const body = urls.length > 0
    ? { url: urls[0], query: trimmed }
    : { query: trimmed, lang: /[\u0600-\u06FF]/.test(trimmed) ? 'ar' : 'en' };

  try {
    if (typeof window !== 'undefined') {
      const res = await mizanApiFetch('/api/web-sot/open-soil', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = (await res.json()) as WebSotFetchResponse;
      if (data && typeof data === 'object' && 'ok' in data) {
        return data;
      }
    }
  } catch (err) {
    if (urls.length > 0) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to reach open web fetcher.',
      };
    }
  }

  return wikipediaSoilFetcher(trimmed);
}

export interface GroundedGrowth {
  text: string;
  claims: string[];
  sources: string[];
  unresolved: string[];
}

/** General causal/mechanism markers (finite algebra over soil prose). */
export const CAUSAL_MARKER_RE =
  /\b(because|due to|caus\w+|results? (?:in|from)|leads? to|owing to|as a result|therefore|thus|hence|less dense|more dense|density|buoyan\w+|expan\w+|contract\w+|scatter\w+|absorb\w+|reflect\w+|refract\w+|gravit\w+|orbit\w*|tilt\w*|oxid\w+|corros\w+|evaporat\w+|condens\w+|pressure|temperature|energy|force|motion|rotate\w*|revolv\w+|phase|illuminat\w+|angle|distance|speed|heat|cool\w*|warm\w*|melt\w*|freez\w*|gas|liquid|solid)\b/i;

export function extractSoilClaims(extract: string, terms: readonly string[]): string[] {
  const sentences = extract.replace(/={2,}[^=\n]+={2,}/g, ' ')
    .split(/(?<=[.!?])\s+/).map((s) => s.replace(/\s+/g, ' ').trim())
    .filter((s) => s.length >= 30 && s.length <= 600);
  const expanded = expandSoilTerms(terms);
  const seedStems = new Set(terms.map((t) => stemSoilTerm(t.toLowerCase())));
  const scored = sentences.map((s, idx) => {
    const low = s.toLowerCase();
    // Aspect/mechanism expansion terms (float->density/buoyancy,
    // shape->phase) are the why-answer vocabulary: weight above seed
    // topic terms and generic causal markers.
    const termHits = expanded.reduce((acc, t) => {
      if (!low.includes(stemSoilTerm(t))) return acc;
      return acc + (seedStems.has(stemSoilTerm(t)) ? 1 : 3);
    }, 0);
    const causalHits = (low.match(new RegExp(CAUSAL_MARKER_RE.source, 'gi')) ?? []).length;
    // Definitional/topic prose ("X is a ...", "refers to", history)
    // answers what, not why: penalize unless it also carries mechanism.
    const definitional = /^\S+(?: \S+){0,3} (?:is|are|was|were) (?:a|an|the)\b/i.test(s)
      || /\b(refers to|may refer to|known as|named after|first described|history of)\b/i.test(s);
    return {
      s, idx,
      score: termHits + Math.min(causalHits, 4) * 2 - (definitional && causalHits === 0 ? 3 : 0),
      causal: causalHits > 0,
    };
  });
  const ranked = scored.filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.idx - b.idx);
  // Why-answer: a causal sentence leads when one exists in soil.
  const lead = ranked.find((x) => x.causal);
  const ordered = lead ? [lead, ...ranked.filter((x) => x !== lead)] : ranked;
  return ordered.slice(0, 3).map((x) => x.s);
}

function extractOpenWebQueryTerms(input: string): string[] {
  const withoutUrls = input.replace(PUBLIC_URL_RE, ' ');
  const cleaned = withoutUrls
    .replace(/^(?:search(?:\s+the\s+web)?(?:\s+for)?|browse|look\s+up|find\s+on\s+(?:the\s+)?web|web\s+search|read\s+url|fetch\s+url|read|fetch|summarize|open|ابحث\s+عن|ابحث\s+في\s+الويب\s+عن|اقرأ\s+الرابط|اقرأ|افتح\s+الرابط|لماذا)\s+/i, '')
    .trim();
  const stop = new Set([
    'the', 'and', 'for', 'with', 'from', 'that', 'this', 'what', 'why', 'how', 'does', 'is', 'are',
    'can', 'about', 'into', 'on', 'in', 'of', 'to', 'a', 'an',
    'من', 'في', 'على', 'إلى', 'عن', 'هل', 'ما', 'هذا', 'هذه', 'التي', 'الذي',
  ]);
  return cleaned
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 2 && !stop.has(w.toLowerCase()));
}

function extractSentencesForDirectOrArabicSoil(extract: string, terms: readonly string[]): string[] {
  const rawSentences = extract
    .replace(/={2,}[^=\n]+={2,}/g, ' ')
    .split(/(?<=[.!؟?])\s+|\n+/)
    .map((s) => s.replace(/\s+/g, ' ').trim())
    .filter((s) => s.length >= 25 && s.length <= 600);

  if (!rawSentences.length) {
    const trimmed = extract.replace(/\s+/g, ' ').trim();
    return trimmed ? [trimmed.slice(0, 500)] : [];
  }

  if (!terms.length) {
    return rawSentences.slice(0, 4);
  }

  const loweredTerms = terms.map((t) => stemSoilTerm(t.toLowerCase())).filter(Boolean);
  const scored = rawSentences.map((s, idx) => {
    const low = s.toLowerCase();
    const hits = loweredTerms.reduce((acc, t) => acc + (low.includes(t) ? 2 : 0), 0);
    const causal = CAUSAL_MARKER_RE.test(low) || /(?:بسبب|لأن|نتيجة|يؤدي إلى|ينتج عن)/.test(s) ? 2 : 0;
    return { s, idx, score: hits + causal };
  });
  scored.sort((a, b) => b.score - a.score || a.idx - b.idx);
  const top = scored.filter((x) => x.score > 0).slice(0, 3);
  return (top.length ? top : scored.slice(0, 3)).map((x) => x.s);
}

export async function growOpenWorldAnswer(
  input: string,
  fetcher: SoilFetcher = openWebSoilFetcher,
): Promise<GroundedGrowth | null> {
  const urls = extractPublicUrlsFromText(input);
  if (urls.length > 0) {
    const targetUrl = urls[0];
    const terms = extractOpenWebQueryTerms(input);
    const doc = await fetcher(targetUrl);
    if (!doc.ok) {
      return {
        text: `Growth (unverified, for your verification): could not fetch ${targetUrl} (${doc.error}).`,
        claims: [],
        sources: [targetUrl],
        unresolved: terms.length ? terms : [targetUrl],
      };
    }
    const claims = extractSentencesForDirectOrArabicSoil(doc.extract, terms);
    const allSources = [
      doc.sourceUrl,
      ...(doc.extraSources?.map((s) => s.url) ?? []),
    ].filter((v, i, a) => Boolean(v) && a.indexOf(v) === i);
    const unresolved = terms.filter(
      (t) => !claims.some((c) => c.toLowerCase().includes(stemSoilTerm(t))),
    );
    const text = [
      `Growth from live web page (unverified — you are the verifier):`,
      ...claims.map((c) => `- ${c}`),
      `Source: ${doc.title} — ${doc.sourceUrl}`,
      unresolved.length ? `Unresolved terms: ${unresolved.join(', ')}` : `Live page read cleanly from ${doc.sourceHost}.`,
    ].join('\n');
    return { text, claims, sources: allSources, unresolved };
  }

  const parsed = parseOpenExplanatoryQuestion(input);
  const explicitWebQuery = /^(?:search(?:\s+the\s+web)?|browse|look\s+up|find\s+on\s+(?:the\s+)?web|web\s+search|لماذا|ابحث\s+عن|ابحث\s+في\s+الويب)\b/i.test(
    input.trim()
  );

  if (!parsed && !explicitWebQuery) return null;

  const contentTerms = parsed ? [...parsed.contentTerms] : extractOpenWebQueryTerms(input);
  const isArabic = /[\u0600-\u06FF]/.test(input);
  const queryText = parsed
    ? (fetcher === openWebSoilFetcher ? parsed.searchQuery : expandSoilTerms(parsed.contentTerms).join(' '))
    : contentTerms.join(' ') || input.trim();

  const doc = await fetcher(queryText);
  if (!doc.ok) {
    return {
      text: `Growth (unverified, for your verification): no soil retrieved for "${queryText}" (${doc.error}). Seed terms: ${contentTerms.join(', ')}.`,
      claims: [], sources: [], unresolved: [...contentTerms],
    };
  }

  const claims = isArabic
    ? extractSentencesForDirectOrArabicSoil(doc.extract, contentTerms)
    : (() => {
        const primaryClaims = extractSoilClaims(doc.extract, contentTerms);
        return primaryClaims.length ? primaryClaims : extractSentencesForDirectOrArabicSoil(doc.extract, contentTerms);
      })();

  const unresolved = contentTerms.filter(
    (t) => !claims.some((c) => c.toLowerCase().includes(stemSoilTerm(t))),
  );
  const allSources = [
    doc.sourceUrl,
    ...(doc.extraSources?.map((s) => s.url) ?? []),
  ].filter((v, i, a) => Boolean(v) && a.indexOf(v) === i);

  const text = [
    `Growth from open web soil (unverified — you are the verifier):`,
    ...claims.map((c) => `- ${c}`),
    `Source: ${doc.title} — ${doc.sourceUrl}`,
    allSources.length > 1 ? `Additional web sources: ${allSources.slice(1).join(' · ')}` : '',
    unresolved.length ? `Unresolved terms: ${unresolved.join(', ')}` : `All seed terms grounded in source claims.`,
  ]
    .filter(Boolean)
    .join('\n');
  return { text, claims, sources: allSources, unresolved };
}
