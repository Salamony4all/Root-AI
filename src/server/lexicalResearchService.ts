import {
  computeServerSha256,
  sanitizeTopicQuery,
  stripHtmlToPlainText,
} from './webSotGuard';
import { fetchAllowlistedUrl } from './webSotService';
import {
  parseWikidataRelationalClaims,
  type RawRelationalTripleCandidate,
} from './broadKnowledgeService';

/**
 * ============================================================================
 * STRUCTURED WEB SOT LEXICAL & KNOWLEDGE RESEARCH SERVICE (SERVER-SIDE)
 * ============================================================================
 *
 * Queries ONLY curated, allowlisted Wikimedia structured APIs:
 *   1. Wiktionary REST/Action API (`en.wiktionary.org` / `ar.wiktionary.org`):
 *      - Part of speech, transitivity -> CCG valence (`1 | 2`), Arabic triliteral
 *        root & verb form candidates (which MUST still pass Mīzān's FST Gatekeeper!).
 *   2. Wikidata Action API (`www.wikidata.org`):
 *      - Canonical Q-ID, exact EN <-> AR labels for bilingual E-Graph unification,
 *        `P279` (subclass of) / `P31` (instance of) taxonomy, and physical numeric
 *        attributes (`P2054` density, `P2101` melting point, `P2102` boiling point).
 *
 * Security:
 *   - All outbound URLs pass through `fetchAllowlistedUrl` (HTTPS-only, allowlisted
 *     hosts, redirect hop re-validation, SSRF IP block, 256 KB cap, 8s timeout).
 *   - All user query parameters are sanitized via `sanitizeTopicQuery`.
 *   - All parsed JSON fields are defensively type-checked and bounded.
 */

export interface RawLexicalCandidate {
  readonly surface: string;
  readonly lemma: string;
  readonly pos: 'V' | 'N' | 'ADJ';
  readonly valence: 0 | 1 | 2;
  readonly arabicRoot?: string;
  readonly verbForm?: 'I' | 'II' | 'III' | 'IV' | 'V' | 'VI' | 'VII' | 'VIII' | 'IX' | 'X';
  readonly gloss: string;
  readonly sourceHost: string;
  readonly sourceUrl: string;
}

export interface RawEquivalenceCandidate {
  readonly en: string;
  readonly ar: string;
  readonly qid: string;
  readonly sourceHost: string;
  readonly sourceUrl: string;
}

export interface RawTaxonomyCandidate {
  readonly subject: string;
  readonly parentType: string;
  readonly relation: 'SUBCLASS_OF' | 'INSTANCE_OF';
  readonly qid: string;
  readonly parentQid: string;
  readonly sourceUrl: string;
}

export type SupportedWikidataNumericAttr =
  | 'density'
  | 'melting_point'
  | 'boiling_point'
  | 'atomic_number'
  | 'mass'
  | 'population'
  | 'area'
  | 'elevation';

export interface RawNumericAttrCandidate {
  readonly entity: string;
  readonly attr: SupportedWikidataNumericAttr;
  readonly value: number;
  readonly unit: string;
  readonly qid: string;
  readonly propertyId: string;
  readonly sourceUrl: string;
}

export interface ServerResearchPayload {
  readonly ok: true;
  readonly term: string;
  readonly lang: 'en' | 'ar';
  readonly fetchedAt: string;
  readonly sourceSha256: string;
  readonly sources: readonly { host: string; url: string }[];
  readonly lexicalCandidates: readonly RawLexicalCandidate[];
  readonly equivalences: readonly RawEquivalenceCandidate[];
  readonly taxonomy: readonly RawTaxonomyCandidate[];
  readonly numericAttrs: readonly RawNumericAttrCandidate[];
  readonly relationalTriples?: readonly RawRelationalTripleCandidate[];
}

export interface ServerResearchError {
  readonly ok: false;
  readonly error: string;
  readonly ambiguous?: boolean;
  readonly ambiguousCandidates?: readonly { qid: string; label: string; description?: string; value?: number; unit?: string }[];
}

export type ServerResearchResponse = ServerResearchPayload | ServerResearchError;

// Wikidata unit Q-IDs for density normalization to canonical g/cm³
const DENSITY_UNIT_TO_G_PER_CM3: Readonly<Record<string, { factor: number; label: string }>> = {
  Q13147228: { factor: 1, label: 'g/cm³' }, // gram per cubic centimetre
  Q844211: { factor: 0.001, label: 'g/cm³' }, // kilogram per cubic metre (1000 kg/m³ = 1 g/cm³)
  Q21061369: { factor: 1, label: 'g/cm³' }, // gram per millilitre
  Q21064807: { factor: 0.001, label: 'g/cm³' }, // gram per litre
};

// Wikidata unit Q-IDs for temperature normalization to °C
const TEMP_UNIT_QIDS: Readonly<Record<string, 'C' | 'K' | 'F'>> = {
  Q25267: 'C', // degree Celsius
  Q11579: 'K', // kelvin
  Q42289: 'F', // degree Fahrenheit
};

// Wikidata unit Q-IDs for area normalization to km²
const AREA_UNIT_TO_KM2: Readonly<Record<string, { factor: number; label: string }>> = {
  Q712226: { factor: 1, label: 'km²' }, // square kilometre
  Q25343: { factor: 1e-6, label: 'km²' }, // square metre
  Q35852: { factor: 0.01, label: 'km²' }, // hectare
  Q232291: { factor: 2.589988, label: 'km²' }, // square mile
};

// Wikidata unit Q-IDs for elevation/height normalization to m
const LENGTH_UNIT_TO_M: Readonly<Record<string, { factor: number; label: string }>> = {
  Q11573: { factor: 1, label: 'm' }, // metre
  Q828224: { factor: 1000, label: 'm' }, // kilometre
  Q3710: { factor: 0.3048, label: 'm' }, // foot
};

// Wikidata unit Q-IDs for mass normalization (macro kg or atomic u)
const MASS_UNIT_CONVERSIONS: Readonly<Record<string, { factor: number; label: string }>> = {
  Q11570: { factor: 1, label: 'kg' }, // kilogram
  Q41803: { factor: 0.001, label: 'kg' }, // gram
  Q191118: { factor: 1000, label: 'kg' }, // tonne
  Q483261: { factor: 1, label: 'u' }, // dalton / atomic mass unit
};

const VALID_ATTR_FILTERS = new Set([
  'density',
  'melting_point',
  'boiling_point',
  'atomic_number',
  'mass',
  'population',
  'area',
  'elevation',
  'subclass',
  'instance_of',
]);

function extractQidFromUnitUri(unitUri: unknown): string | null {
  if (typeof unitUri !== 'string') return null;
  const idx = unitUri.lastIndexOf('/Q');
  if (idx < 0) return null;
  const qid = unitUri.slice(idx + 1).trim();
  return /^Q\d+$/.test(qid) ? qid : null;
}

function parseQuantityAmount(rawAmount: unknown): number | null {
  if (typeof rawAmount === 'number' && Number.isFinite(rawAmount)) return rawAmount;
  if (typeof rawAmount !== 'string') return null;
  const n = Number(rawAmount.trim());
  return Number.isFinite(n) ? n : null;
}

function extractArabicRootFromWikitext(text: string): {
  root?: string;
  verbForm?: 'I' | 'II' | 'III' | 'IV' | 'V' | 'VI' | 'VII' | 'VIII' | 'IX' | 'X';
} {
  // Match structured Wiktionary Arabic root templates e.g. {{ar-root|غ|و|ص}} or root: غ-و-ص
  const tplMatch = text.match(/\{\{ar-root\|([\u0621-\u064A])\|([\u0621-\u064A])\|([\u0621-\u064A])/);
  let root: string | undefined;
  if (tplMatch) {
    root = `${tplMatch[1]}-${tplMatch[2]}-${tplMatch[3]}`;
  } else {
    const dashMatch = text.match(/([\u0621-\u064A])[-–\s]([\u0621-\u064A])[-–\s]([\u0621-\u064A])/);
    if (dashMatch && text.toLowerCase().includes('root')) {
      root = `${dashMatch[1]}-${dashMatch[2]}-${dashMatch[3]}`;
    }
  }

  let verbForm: 'I' | 'II' | 'III' | 'IV' | 'V' | 'VI' | 'VII' | 'VIII' | 'IX' | 'X' | undefined;
  const formMatch = text.match(/\{\{ar-verb\|(X|IX|VIII|VII|VI|V|IV|III|II|I)\b|\bForm\s+(X|IX|VIII|VII|VI|V|IV|III|II|I)\b/);
  if (formMatch) {
    verbForm = (formMatch[1] ?? formMatch[2]) as typeof verbForm;
  }

  return { root, verbForm };
}

/**
 * Pure deterministic parser for Wiktionary REST `/api/rest_v1/page/definition/<term>`
 * JSON payloads. Extracts POS, transitivity -> CCG valence (`1 | 2`), and glosses.
 */
export function parseWiktionaryDefinitionPayload(params: {
  term: string;
  lang: 'en' | 'ar';
  payload: unknown;
  sourceHost: string;
  sourceUrl: string;
}): RawLexicalCandidate[] {
  const out: RawLexicalCandidate[] = [];
  if (!params.payload || typeof params.payload !== 'object') return out;
  const rootObj = params.payload as Record<string, unknown>;
  const langKey = params.lang === 'ar' ? 'ar' : 'en';
  const sections = Array.isArray(rootObj[langKey]) ? (rootObj[langKey] as unknown[]) : [];

  const seen = new Set<string>();
  for (const sec of sections) {
    if (!sec || typeof sec !== 'object') continue;
    const secRec = sec as Record<string, unknown>;
    const rawPos = typeof secRec.partOfSpeech === 'string' ? secRec.partOfSpeech.toLowerCase().trim() : '';
    let pos: 'V' | 'N' | 'ADJ' | null = null;
    if (rawPos === 'verb' || rawPos === 'فعل') pos = 'V';
    else if (rawPos === 'noun' || rawPos === 'proper noun' || rawPos === 'اسم') pos = 'N';
    else if (rawPos === 'adjective' || rawPos === 'صفة') pos = 'ADJ';
    if (!pos) continue;

    const defs = Array.isArray(secRec.definitions) ? (secRec.definitions as unknown[]) : [];
    const plainDefs: string[] = [];
    for (const d of defs.slice(0, 6)) {
      if (d && typeof d === 'object' && typeof (d as Record<string, unknown>).definition === 'string') {
        plainDefs.push(stripHtmlToPlainText((d as Record<string, unknown>).definition as string, 240));
      }
    }
    const joinedDefs = plainDefs.join(' | ');
    const lowerJoined = joinedDefs.toLowerCase();

    const extractedMorph =
      params.lang === 'ar' ? extractArabicRootFromWikitext(joinedDefs) : {};

    if (pos === 'V') {
      const hasTransitive = /\btransitive\b|متعد/.test(lowerJoined);
      const hasIntransitive = /\bintransitive\b|لازم/.test(lowerJoined);
      const valences: Array<1 | 2> = [];
      if (hasIntransitive) valences.push(1);
      if (hasTransitive) valences.push(2);
      if (valences.length === 0) valences.push(1, 2);

      for (const v of valences) {
        const key = `V:${v}:${extractedMorph.root ?? ''}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({
          surface: params.term,
          lemma: params.term.toLowerCase(),
          pos: 'V',
          valence: v,
          arabicRoot: extractedMorph.root,
          verbForm: extractedMorph.verbForm,
          gloss: plainDefs[0] ?? `${params.term} (verb)`,
          sourceHost: params.sourceHost,
          sourceUrl: params.sourceUrl,
        });
      }
    } else {
      const key = `${pos}:0:${extractedMorph.root ?? ''}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        surface: params.term,
        lemma: params.term.toLowerCase(),
        pos,
        valence: 0,
        arabicRoot: extractedMorph.root,
        verbForm: extractedMorph.verbForm,
        gloss: plainDefs[0] ?? `${params.term} (${pos})`,
        sourceHost: params.sourceHost,
        sourceUrl: params.sourceUrl,
      });
    }
  }

  return out;
}

/**
 * Pure deterministic parser for Wiktionary Action API raw wikitext revisions
 * (`action=query&prop=revisions&rvprop=content&format=json`) used specifically to
 * extract structured `{{ar-root|C1|C2|C3}}` and `{{ar-verb|Form}}` metadata when
 * REST definitions omit root templates.
 */
export function parseWiktionaryArabicWikitextPayload(params: {
  term: string;
  wikitext: string;
  sourceHost: string;
  sourceUrl: string;
}): RawLexicalCandidate | null {
  const { root, verbForm } = extractArabicRootFromWikitext(params.wikitext);
  if (!root) return null;
  const isVerb = /===\s*Verb\s*===|\{\{ar-verb\|/.test(params.wikitext);
  const isTransitive = /\btransitive\b|\{\{lb\|ar\|[^}]*transitive/.test(params.wikitext);
  const isIntransitive = /\bintransitive\b|\{\{lb\|ar\|[^}]*intransitive/.test(params.wikitext);
  const pos: 'V' | 'N' = isVerb ? 'V' : 'N';
  const valence: 0 | 1 | 2 = pos === 'V' ? (isTransitive && !isIntransitive ? 2 : 1) : 0;

  return {
    surface: params.term,
    lemma: params.term,
    pos,
    valence,
    arabicRoot: root,
    verbForm: verbForm ?? (pos === 'V' ? 'I' : undefined),
    gloss: `Wiktionary Arabic root ${root}${verbForm ? ` (Form ${verbForm})` : ''}`,
    sourceHost: params.sourceHost,
    sourceUrl: params.sourceUrl,
  };
}

/**
 * Pure deterministic parser for Wikidata `wbgetentities` JSON payloads.
 * Extracts:
 *   - Bilingual EN <-> AR label equivalence (`labels.en.value` <-> `labels.ar.value`)
 *   - `P279` (subclass of) & `P31` (instance of) taxonomy edges (resolved via `labelMap`)
 *   - Physical numeric quantities (`P2054` density -> g/cm³, `P2101` melting point -> °C, `P2102` boiling point -> °C)
 */
export function parseWikidataEntityPayload(params: {
  entityId: string;
  entityObj: unknown;
  resolvedLabelMap?: Readonly<Record<string, string>>;
  attrFilter?: ReadonlySet<string>;
}): {
  equivalence?: RawEquivalenceCandidate;
  taxonomy: RawTaxonomyCandidate[];
  numericAttrs: RawNumericAttrCandidate[];
  parentQidsToResolve: string[];
} {
  const taxonomy: RawTaxonomyCandidate[] = [];
  const numericAttrs: RawNumericAttrCandidate[] = [];
  const parentQidsToResolve: string[] = [];

  if (!params.entityObj || typeof params.entityObj !== 'object') {
    return { taxonomy, numericAttrs, parentQidsToResolve };
  }

  const ent = params.entityObj as Record<string, unknown>;
  const labels = (ent.labels && typeof ent.labels === 'object' ? ent.labels : {}) as Record<
    string,
    { value?: unknown }
  >;
  const enLabel = typeof labels.en?.value === 'string' ? labels.en.value.trim() : '';
  const arLabel = typeof labels.ar?.value === 'string' ? labels.ar.value.trim() : '';
  const sourceUrl = `https://www.wikidata.org/wiki/${encodeURIComponent(params.entityId)}`;

  const equivalence: RawEquivalenceCandidate | undefined =
    enLabel && arLabel
      ? {
          en: enLabel.toLowerCase(),
          ar: arLabel,
          qid: params.entityId,
          sourceHost: 'www.wikidata.org',
          sourceUrl,
        }
      : undefined;

  const claims = (ent.claims && typeof ent.claims === 'object' ? ent.claims : {}) as Record<
    string,
    unknown
  >;

  const subjectKey = (enLabel || arLabel || params.entityId).toLowerCase();

  // 1. Taxonomy: P279 (subclass of) & P31 (instance of)
  const extractRelClaims = (propId: 'P279' | 'P31', relKind: 'SUBCLASS_OF' | 'INSTANCE_OF') => {
    const arr = Array.isArray(claims[propId]) ? (claims[propId] as unknown[]) : [];
    for (const stmt of arr.slice(0, 4)) {
      if (!stmt || typeof stmt !== 'object') continue;
      const dv = (stmt as { mainsnak?: { datavalue?: { value?: { id?: unknown } } } }).mainsnak
        ?.datavalue?.value;
      const parentQid = typeof dv?.id === 'string' && /^Q\d+$/.test(dv.id) ? dv.id : null;
      if (!parentQid) continue;
      const parentLabel = params.resolvedLabelMap?.[parentQid];
      if (parentLabel) {
        taxonomy.push({
          subject: subjectKey,
          parentType: parentLabel.toLowerCase(),
          relation: relKind,
          qid: params.entityId,
          parentQid,
          sourceUrl,
        });
      } else {
        parentQidsToResolve.push(parentQid);
      }
    }
  };
  extractRelClaims('P279', 'SUBCLASS_OF');
  extractRelClaims('P31', 'INSTANCE_OF');

  // 2. Numeric attributes: P2054 (density), P2101 (melting point), P2102 (boiling point)
  const wantAttr = (name: string) => !params.attrFilter || params.attrFilter.size === 0 || params.attrFilter.has(name);

  if (wantAttr('density') && Array.isArray(claims.P2054)) {
    for (const stmt of (claims.P2054 as unknown[]).slice(0, 4)) {
      const valObj = (stmt as { mainsnak?: { datavalue?: { value?: { amount?: unknown; unit?: unknown } } } })
        ?.mainsnak?.datavalue?.value;
      const amount = parseQuantityAmount(valObj?.amount);
      const unitQid = extractQidFromUnitUri(valObj?.unit);
      if (amount === null || amount <= 0 || !unitQid) continue;
      const conv = DENSITY_UNIT_TO_G_PER_CM3[unitQid];
      if (!conv) continue;
      const normalized = Number((amount * conv.factor).toPrecision(5));
      if (normalized > 0 && normalized < 100) {
        numericAttrs.push({
          entity: subjectKey,
          attr: 'density',
          value: normalized,
          unit: conv.label,
          qid: params.entityId,
          propertyId: 'P2054',
          sourceUrl,
        });
        break;
      }
    }
  }

  const extractTemp = (propId: 'P2101' | 'P2102', attrName: 'melting_point' | 'boiling_point') => {
    if (!wantAttr(attrName) || !Array.isArray(claims[propId])) return;
    for (const stmt of (claims[propId] as unknown[]).slice(0, 4)) {
      const valObj = (stmt as { mainsnak?: { datavalue?: { value?: { amount?: unknown; unit?: unknown } } } })
        ?.mainsnak?.datavalue?.value;
      const amount = parseQuantityAmount(valObj?.amount);
      const unitQid = extractQidFromUnitUri(valObj?.unit);
      if (amount === null || !unitQid) continue;
      const scale = TEMP_UNIT_QIDS[unitQid];
      if (!scale) continue;
      const celsius =
        scale === 'C'
          ? amount
          : scale === 'K'
            ? amount - 273.15
            : ((amount - 32) * 5) / 9;
      if (Number.isFinite(celsius) && celsius >= -273.2 && celsius <= 10000) {
        numericAttrs.push({
          entity: subjectKey,
          attr: attrName,
          value: Number(celsius.toFixed(2)),
          unit: '°C',
          qid: params.entityId,
          propertyId: propId,
          sourceUrl,
        });
        break;
      }
    }
  };
  extractTemp('P2101', 'melting_point');
  extractTemp('P2102', 'boiling_point');

  // Atomic number (P1086, dimensionless integer 1..118)
  if (wantAttr('atomic_number') && Array.isArray(claims.P1086)) {
    for (const stmt of (claims.P1086 as unknown[]).slice(0, 4)) {
      const valObj = (stmt as { mainsnak?: { datavalue?: { value?: { amount?: unknown } } } })
        ?.mainsnak?.datavalue?.value;
      const amount = parseQuantityAmount(valObj?.amount);
      if (amount !== null && Number.isInteger(amount) && amount >= 1 && amount <= 118) {
        numericAttrs.push({
          entity: subjectKey,
          attr: 'atomic_number',
          value: amount,
          unit: 'Z',
          qid: params.entityId,
          propertyId: 'P1086',
          sourceUrl,
        });
        break;
      }
    }
  }

  // Mass (P2067, kg / g / tonne / atomic u)
  if (wantAttr('mass') && Array.isArray(claims.P2067)) {
    for (const stmt of (claims.P2067 as unknown[]).slice(0, 4)) {
      const valObj = (stmt as { mainsnak?: { datavalue?: { value?: { amount?: unknown; unit?: unknown } } } })
        ?.mainsnak?.datavalue?.value;
      const amount = parseQuantityAmount(valObj?.amount);
      const unitQid = extractQidFromUnitUri(valObj?.unit);
      if (amount === null || amount <= 0 || !unitQid) continue;
      const conv = MASS_UNIT_CONVERSIONS[unitQid];
      if (!conv) continue;
      const rawNorm = amount * conv.factor;
      const normalized = conv.factor === 1 ? rawNorm : Number(rawNorm.toPrecision(6));
      if (Number.isFinite(normalized) && normalized > 0) {
        numericAttrs.push({
          entity: subjectKey,
          attr: 'mass',
          value: normalized,
          unit: conv.label,
          qid: params.entityId,
          propertyId: 'P2067',
          sourceUrl,
        });
        break;
      }
    }
  }

  // Population (P1082, scan all statements for preferred-rank first, else latest non-deprecated)
  if (wantAttr('population') && Array.isArray(claims.P1082)) {
    const allStmts = claims.P1082 as Array<{
      rank?: string;
      mainsnak?: { datavalue?: { value?: { amount?: unknown } } };
    }>;
    const preferred = allStmts.filter((s) => s?.rank === 'preferred');
    const normalReversed = allStmts
      .filter((s) => s?.rank !== 'preferred' && s?.rank !== 'deprecated')
      .slice()
      .reverse();
    const ordered = [...preferred, ...normalReversed];
    for (const stmt of ordered) {
      const amount = parseQuantityAmount(stmt?.mainsnak?.datavalue?.value?.amount);
      if (amount !== null && amount >= 0 && amount <= 1e11) {
        numericAttrs.push({
          entity: subjectKey,
          attr: 'population',
          value: Math.round(amount),
          unit: 'people',
          qid: params.entityId,
          propertyId: 'P1082',
          sourceUrl,
        });
        break;
      }
    }
  }

  // Area (P2046, normalized to km²)
  if (wantAttr('area') && Array.isArray(claims.P2046)) {
    for (const stmt of (claims.P2046 as unknown[]).slice(0, 4)) {
      const valObj = (stmt as { mainsnak?: { datavalue?: { value?: { amount?: unknown; unit?: unknown } } } })
        ?.mainsnak?.datavalue?.value;
      const amount = parseQuantityAmount(valObj?.amount);
      const unitQid = extractQidFromUnitUri(valObj?.unit);
      if (amount === null || amount <= 0 || !unitQid) continue;
      const conv = AREA_UNIT_TO_KM2[unitQid];
      if (!conv) continue;
      const rawNorm = amount * conv.factor;
      const normalized = conv.factor === 1 ? rawNorm : Math.round(rawNorm * 1000) / 1000;
      if (Number.isFinite(normalized) && normalized > 0 && normalized <= 1e12) {
        numericAttrs.push({
          entity: subjectKey,
          attr: 'area',
          value: normalized,
          unit: conv.label,
          qid: params.entityId,
          propertyId: 'P2046',
          sourceUrl,
        });
        break;
      }
    }
  }

  // Elevation above sea level (P2044, normalized to m)
  if (wantAttr('elevation') && Array.isArray(claims.P2044)) {
    for (const stmt of (claims.P2044 as unknown[]).slice(0, 4)) {
      const valObj = (stmt as { mainsnak?: { datavalue?: { value?: { amount?: unknown; unit?: unknown } } } })
        ?.mainsnak?.datavalue?.value;
      const amount = parseQuantityAmount(valObj?.amount);
      const unitQid = extractQidFromUnitUri(valObj?.unit);
      if (amount === null || !unitQid) continue;
      const conv = LENGTH_UNIT_TO_M[unitQid];
      if (!conv) continue;
      const normalized = Number((amount * conv.factor).toFixed(2));
      if (Number.isFinite(normalized) && normalized >= -12000 && normalized <= 30000) {
        numericAttrs.push({
          entity: subjectKey,
          attr: 'elevation',
          value: normalized,
          unit: conv.label,
          qid: params.entityId,
          propertyId: 'P2044',
          sourceUrl,
        });
        break;
      }
    }
  }

  return { equivalence, taxonomy, numericAttrs, parentQidsToResolve };
}

const MEDIA_OR_DISAMBIG_KEYWORDS = [
  'disambiguation',
  'film',
  'movie',
  'song',
  'album',
  'single',
  'band',
  'television',
  'tv series',
  'novel',
  'video game',
  'municipality',
  'commune',
  'record label',
  'automobile',
  'marque',
  'recording by',
  'genus of',
  'family name',
  'given name',
  'surname',
];

const EXPECTED_TYPE_SYNONYMS: Readonly<Record<string, readonly string[]>> = {
  metal: ['metal', 'chemical element', 'transition metal', 'alkali', 'alloy'],
  element: ['chemical element', 'metal', 'noble gas', 'metalloid', 'nonmetal'],
  substance: ['chemical compound', 'chemical element', 'substance', 'material', 'liquid', 'solid', 'metal', 'alloy', 'wood'],
  material: ['material', 'substance', 'wood', 'metal', 'chemical compound', 'chemical element', 'polymer'],
  liquid: ['liquid', 'chemical compound', 'alcohol', 'solvent', 'chemical element'],
  planet: ['planet', 'terrestrial planet', 'gas giant', 'astronomical'],
  city: ['city', 'capital', 'metropolis', 'urban'],
  country: ['country', 'sovereign state', 'nation', 'republic', 'kingdom'],
  mammal: ['mammal', 'species', 'taxon', 'animal'],
  bird: ['bird', 'species', 'taxon', 'animal'],
  animal: ['animal', 'species', 'taxon', 'mammal', 'bird', 'reptile', 'fish'],
};

const NUMERIC_ATTR_FILTER_KEYS = new Set<string>([
  'density',
  'melting_point',
  'boiling_point',
  'atomic_number',
  'mass',
  'population',
  'area',
  'elevation',
]);

const ATTR_TO_WIKIDATA_PROP: Readonly<Record<SupportedWikidataNumericAttr, string>> = {
  density: 'P2054',
  melting_point: 'P2101',
  boiling_point: 'P2102',
  atomic_number: 'P1086',
  mass: 'P2067',
  population: 'P1082',
  area: 'P2046',
  elevation: 'P2044',
};

const DEFAULT_NUMERIC_PROPS = ['P2054', 'P2101', 'P2102'] as const;
const TAXONOMY_PROPS = ['P279', 'P31'] as const;

function isMediaOrDisambigDescription(desc: string): boolean {
  const low = desc.toLowerCase();
  for (const kw of MEDIA_OR_DISAMBIG_KEYWORDS) {
    if (low.includes(kw)) return true;
  }
  return false;
}

function matchesExpectedTypeHint(
  desc: string,
  expectedType: string,
  taxonomyParents: readonly string[]
): boolean {
  const cleanExp = expectedType.trim().toLowerCase();
  if (!cleanExp) return false;
  const haystacks = [desc.toLowerCase(), ...taxonomyParents.map((t) => t.toLowerCase())];
  const hints = EXPECTED_TYPE_SYNONYMS[cleanExp] ?? [cleanExp];
  for (const h of haystacks) {
    if (!h) continue;
    for (const hint of hints) {
      if (h.includes(hint)) return true;
    }
  }
  return false;
}

export interface WikidataDisambiguationCandidate {
  readonly id: string;
  readonly label?: string;
  readonly description?: string;
  readonly entityObj: unknown;
}

export type WikidataDisambiguationResult =
  | {
      readonly status: 'SELECTED';
      readonly chosen: WikidataDisambiguationCandidate;
      readonly parsed: ReturnType<typeof parseWikidataEntityPayload>;
    }
  | {
      readonly status: 'AMBIGUOUS';
      readonly reason: string;
      readonly candidates: readonly { qid: string; label: string; description?: string; value?: number; unit?: string }[];
    }
  | {
      readonly status: 'NONE';
    };

/**
 * Pure zero-regex constraint-guided Wikidata candidate selector.
 * Scores candidates by requested numeric attributes, expected entity type, and
 * non-media relevance. If two non-media candidates tie at the top with conflicting
 * values for the requested numeric attribute and no expectedType resolves the tie,
 * returns `status: 'AMBIGUOUS'` so Mīzān halts honestly instead of silently binding
 * the wrong real-world entity (e.g. planet Mercury vs. chemical element Mercury).
 */
export function selectBestWikidataCandidate(params: {
  candidates: readonly WikidataDisambiguationCandidate[];
  attrFilter?: ReadonlySet<string>;
  expectedType?: string;
  resolvedLabelMap?: Readonly<Record<string, string>>;
}): WikidataDisambiguationResult {
  if (params.candidates.length === 0) return { status: 'NONE' };

  const requestedNumericAttrs = params.attrFilter
    ? Array.from(params.attrFilter).filter((a) => NUMERIC_ATTR_FILTER_KEYS.has(a))
    : [];
  const expectedType = (params.expectedType ?? '').trim().toLowerCase();

  const evaluated = params.candidates.map((cand, idx) => {
    const parsed = parseWikidataEntityPayload({
      entityId: cand.id,
      entityObj: cand.entityObj,
      resolvedLabelMap: params.resolvedLabelMap,
      attrFilter: params.attrFilter,
    });
    const desc = cand.description ?? '';
    const isMedia = isMediaOrDisambigDescription(desc);
    const parentTypes = parsed.taxonomy.map((t) => t.parentType);
    const typeMatched = expectedType ? matchesExpectedTypeHint(desc, expectedType, parentTypes) : false;

    const matchingAttrs =
      requestedNumericAttrs.length > 0
        ? parsed.numericAttrs.filter((na) => requestedNumericAttrs.includes(na.attr))
        : parsed.numericAttrs;

    let score = 0;
    if (isMedia) score -= 20;
    if (requestedNumericAttrs.length > 0) {
      score += matchingAttrs.length * 10;
    } else if (parsed.numericAttrs.length > 0 || parsed.taxonomy.length > 0) {
      score += 4;
    }
    if (typeMatched) score += 15;
    if (parsed.equivalence) score += 1;

    return {
      cand,
      idx,
      parsed,
      isMedia,
      typeMatched,
      matchingAttrs,
      score,
    };
  });

  evaluated.sort((a, b) => b.score - a.score || a.idx - b.idx);
  const top = evaluated[0];
  if (!top) return { status: 'NONE' };

  // Strict Ambiguity Gate:
  // If a specific numeric attribute was requested and multiple non-media candidates
  // tie for the top score with materially conflicting values (relDiff > 0.25), HALT!
  if (requestedNumericAttrs.length > 0 && evaluated.length >= 2) {
    const primaryAttr = requestedNumericAttrs[0];
    const topAttrVal = top.matchingAttrs.find((a) => a.attr === primaryAttr);
    if (topAttrVal && !top.isMedia) {
      const tiedConflicting = evaluated.slice(1).filter((other) => {
        if (other.isMedia) return false;
        if (other.score !== top.score) return false;
        const otherVal = other.matchingAttrs.find((a) => a.attr === primaryAttr);
        if (!otherVal) return false;
        const relDiff =
          Math.abs(topAttrVal.value - otherVal.value) /
          Math.max(Math.abs(topAttrVal.value), Math.abs(otherVal.value), 1e-6);
        return relDiff > 0.25;
      });
      if (tiedConflicting.length > 0) {
        const conflictList = [top, ...tiedConflicting].map((e) => {
          const val = e.matchingAttrs.find((a) => a.attr === primaryAttr);
          return {
            qid: e.cand.id,
            label: e.cand.label ?? e.parsed.equivalence?.en ?? e.cand.id,
            description: e.cand.description,
            value: val?.value,
            unit: val?.unit,
          };
        });
        const summary = conflictList
          .map(
            (c) =>
              `${c.qid} (${c.description ?? c.label}: ${primaryAttr}=${c.value ?? '?'} ${c.unit ?? ''})`
          )
          .join(' vs ');
        return {
          status: 'AMBIGUOUS',
          reason: `Ambiguous Wikidata candidates for "${top.cand.label ?? top.cand.id}" on ${primaryAttr}: ${summary}. Clarify the entity type before committing.`,
          candidates: conflictList,
        };
      }
    }
  }

  return {
    status: 'SELECTED',
    chosen: top.cand,
    parsed: top.parsed,
  };
}

function isStrictWikidataQid(id: unknown): id is string {
  if (typeof id !== 'string' || id.length < 2 || id.length > 16 || id[0] !== 'Q') return false;
  for (let i = 1; i < id.length; i++) {
    const c = id.charCodeAt(i);
    if (c < 48 || c > 57) return false;
  }
  return true;
}

// Short-TTL bounded server cache for Wikimedia structured API responses to avoid
// redundant upstream requests and stay well within Wikimedia API rate limits.
const WIKIMEDIA_CACHE_TTL_MS = 10 * 60 * 1000;
const WIKIMEDIA_CACHE_MAX_ENTRIES = 240;
const wikimediaResponseCache = new Map<
  string,
  { expiresAt: number; res: Awaited<ReturnType<typeof fetchAllowlistedUrl>> }
>();

async function fetchWikimediaCached(
  url: string
): Promise<Awaited<ReturnType<typeof fetchAllowlistedUrl>>> {
  const now = Date.now();
  const hit = wikimediaResponseCache.get(url);
  if (hit && hit.expiresAt > now) {
    return hit.res;
  }

  let res = await fetchAllowlistedUrl(url);
  // Single polite retry on transient HTTP 429 rate-limit response
  if (!res.ok && res.httpStatus === 429) {
    await new Promise((resolve) => setTimeout(resolve, 1200));
    res = await fetchAllowlistedUrl(url);
  }

  if (res.ok && res.bodyText) {
    if (wikimediaResponseCache.size >= WIKIMEDIA_CACHE_MAX_ENTRIES) {
      const oldestKey = wikimediaResponseCache.keys().next().value;
      if (oldestKey) wikimediaResponseCache.delete(oldestKey);
    }
    wikimediaResponseCache.set(url, {
      expiresAt: Date.now() + WIKIMEDIA_CACHE_TTL_MS,
      res,
    });
  }
  return res;
}

/**
 * Live allowlisted server-side research across Wiktionary + Wikidata.
 * Zero arbitrary URL scraping; every request uses validated Wikimedia REST/Action endpoints.
 */
export async function performLexicalAndKnowledgeResearch(params: {
  rawTerm: string;
  lang?: 'en' | 'ar';
  rawAttrs?: string;
  rawExpectedType?: string;
  rawQid?: string;
}): Promise<{ status: number; body: ServerResearchResponse }> {
  const term = sanitizeTopicQuery(params.rawTerm);
  if (!term) {
    return {
      status: 400,
      body: { ok: false, error: 'Invalid or empty research term (max 120 chars, no URL control characters).' },
    };
  }

  let explicitQid: string | null = null;
  if (params.rawQid !== undefined && params.rawQid.trim().length > 0) {
    const trimmedQid = params.rawQid.trim();
    if (!isStrictWikidataQid(trimmedQid)) {
      return {
        status: 400,
        body: { ok: false, error: 'Invalid Wikidata Q-ID format (expected Q followed by ASCII digits).' },
      };
    }
    explicitQid = trimmedQid;
  }

  const expectedType = params.rawExpectedType ? sanitizeTopicQuery(params.rawExpectedType) ?? '' : '';

  const isAr = params.lang === 'ar' || /[\u0600-\u06FF]/.test(term);
  const lang: 'en' | 'ar' = isAr ? 'ar' : 'en';

  const attrFilter = new Set<string>();
  if (params.rawAttrs) {
    for (const part of params.rawAttrs.split(',')) {
      const clean = part.trim().toLowerCase();
      if (VALID_ATTR_FILTERS.has(clean)) attrFilter.add(clean);
    }
  }

  const requestedNumericProps: string[] = [];
  for (const attr of attrFilter) {
    const prop = ATTR_TO_WIKIDATA_PROP[attr as SupportedWikidataNumericAttr];
    if (prop) requestedNumericProps.push(prop);
  }
  const hasExplicitNumericFilter = requestedNumericProps.length > 0;
  const wantsTaxonomy =
    !hasExplicitNumericFilter || attrFilter.has('subclass') || attrFilter.has('instance_of');
  const candidateClaimProps = hasExplicitNumericFilter
    ? requestedNumericProps
    : [...DEFAULT_NUMERIC_PROPS, ...TAXONOMY_PROPS];

  const sources: Array<{ host: string; url: string }> = [];
  const lexicalCandidates: RawLexicalCandidate[] = [];
  const equivalences: RawEquivalenceCandidate[] = [];
  const taxonomy: RawTaxonomyCandidate[] = [];
  const numericAttrs: RawNumericAttrCandidate[] = [];
  const relationalTriples: RawRelationalTripleCandidate[] = [];

  // 1. Wiktionary REST Definition API (only when lexical/open research is requested;
  // skipped for targeted numeric Wikidata lookups to preserve Wikimedia API budget)
  if (!hasExplicitNumericFilter && !explicitQid) {
    const wiktHost = 'en.wiktionary.org';
    const wiktDefUrl = `https://${wiktHost}/api/rest_v1/page/definition/${encodeURIComponent(term)}`;
    const wiktRes = await fetchWikimediaCached(wiktDefUrl);
    if (wiktRes.ok && wiktRes.bodyText) {
      try {
        const parsedJson = JSON.parse(wiktRes.bodyText);
        const cands = parseWiktionaryDefinitionPayload({
          term,
          lang,
          payload: parsedJson,
          sourceHost: wiktHost,
          sourceUrl: `https://${wiktHost}/wiki/${encodeURIComponent(term)}`,
        });
        if (cands.length > 0) {
          lexicalCandidates.push(...cands);
          sources.push({ host: wiktHost, url: `https://${wiktHost}/wiki/${encodeURIComponent(term)}` });
        }
      } catch {
        // Malformed JSON ignored safely
      }
    }

    // 1B. For Arabic terms without an extracted root template, query en.wiktionary.org Action API wikitext
    if (lang === 'ar' && !lexicalCandidates.some((c) => Boolean(c.arabicRoot))) {
      const wiktActionUrl = `https://${wiktHost}/w/api.php?action=query&prop=revisions&rvprop=content&rvslots=main&format=json&titles=${encodeURIComponent(term)}`;
      const actRes = await fetchWikimediaCached(wiktActionUrl);
      if (actRes.ok && actRes.bodyText) {
        try {
          const json = JSON.parse(actRes.bodyText) as {
            query?: { pages?: Record<string, { revisions?: Array<{ slots?: { main?: { '*'?: string } } }> }> };
          };
          const pages = json?.query?.pages ?? {};
          for (const p of Object.values(pages)) {
            const wt = p?.revisions?.[0]?.slots?.main?.['*'];
            if (typeof wt === 'string' && wt.length > 0) {
              const arCand = parseWiktionaryArabicWikitextPayload({
                term,
                wikitext: wt,
                sourceHost: wiktHost,
                sourceUrl: `https://${wiktHost}/wiki/${encodeURIComponent(term)}`,
              });
              if (arCand) {
                lexicalCandidates.push(arCand);
                sources.push({ host: wiktHost, url: arCand.sourceUrl });
              }
            }
          }
        } catch {
          // Ignore safely
        }
      }
    }
  }

  // Lightweight Wikidata helpers:
  // Mega-entities (iron Q677, mercury Q308/Q925, Egypt Q79) exceed 256 KB if all claims
  // are requested via wbgetentities&props=claims. Fetching labels via props=labels (~1 KB)
  // and ONLY the requested properties via wbgetclaims (~1-3 KB each) prevents truncation.
  const fetchWikidataLabelsMap = async (
    qids: readonly string[]
  ): Promise<Record<string, Record<string, { value?: string }>>> => {
    const valid = Array.from(new Set(qids.filter(isStrictWikidataQid))).slice(0, 20);
    if (valid.length === 0) return {};
    const url = `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${valid.join('|')}&props=labels&languages=en|ar&format=json`;
    const res = await fetchWikimediaCached(url);
    if (!res.ok || !res.bodyText) return {};
    try {
      const json = JSON.parse(res.bodyText) as {
        entities?: Record<string, { labels?: Record<string, { value?: string }> }>;
      };
      const out: Record<string, Record<string, { value?: string }>> = {};
      for (const qid of valid) {
        const lbls = json?.entities?.[qid]?.labels;
        if (lbls && typeof lbls === 'object') out[qid] = lbls;
      }
      return out;
    } catch {
      return {};
    }
  };

  const fetchTargetedClaimsForEntity = async (
    qid: string,
    propIds: readonly string[],
    existingClaims?: Record<string, unknown>
  ): Promise<Record<string, unknown>> => {
    const collected: Record<string, unknown> = existingClaims ? { ...existingClaims } : {};
    if (!isStrictWikidataQid(qid)) return collected;
    const uniqueProps = Array.from(new Set(propIds)).filter((p) => !(p in collected));
    for (const propId of uniqueProps) {
      const claimUrl = `https://www.wikidata.org/w/api.php?action=wbgetclaims&entity=${qid}&property=${propId}&format=json`;
      const claimRes = await fetchWikimediaCached(claimUrl);
      if (!claimRes.ok || !claimRes.bodyText) continue;
      try {
        const claimJson = JSON.parse(claimRes.bodyText) as { claims?: Record<string, unknown> };
        const arr = claimJson?.claims?.[propId];
        if (Array.isArray(arr)) {
          collected[propId] = arr;
        }
      } catch {
        // Ignore safely
      }
    }
    return collected;
  };

  // Helper to commit a selected Wikidata entity + bilingual EN/AR labels (+ optional taxonomy)
  const commitSelectedWikidataEntity = async (
    qid: string,
    seedLabels: Record<string, { value?: string }>,
    claimsObj: Record<string, unknown>
  ) => {
    const fetchedLabelsMap = await fetchWikidataLabelsMap([qid]);
    const labelsObj = fetchedLabelsMap[qid] ?? seedLabels;
    const fullClaims = wantsTaxonomy
      ? await fetchTargetedClaimsForEntity(qid, TAXONOMY_PROPS, claimsObj)
      : claimsObj;
    const entObj = { labels: labelsObj, claims: fullClaims };
    const initialParsed = parseWikidataEntityPayload({
      entityId: qid,
      entityObj: entObj,
      attrFilter,
    });

    let labelMap: Record<string, string> = {};
    if (wantsTaxonomy) {
      const uniqueParents = Array.from(new Set(initialParsed.parentQidsToResolve))
        .filter(isStrictWikidataQid)
        .slice(0, 4);
      if (uniqueParents.length > 0) {
        const parentUrl = `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${uniqueParents.join('|')}&props=labels&languages=en&format=json`;
        const pRes = await fetchWikimediaCached(parentUrl);
        if (pRes.ok && pRes.bodyText) {
          try {
            const pJson = JSON.parse(pRes.bodyText) as {
              entities?: Record<string, { labels?: { en?: { value?: string } } }>;
            };
            for (const pq of uniqueParents) {
              const lbl = pJson?.entities?.[pq]?.labels?.en?.value;
              if (typeof lbl === 'string' && lbl.trim()) {
                labelMap[pq] = lbl.trim();
              }
            }
          } catch {
            // Ignore safely
          }
        }
      }
    }

    const finalParsed = parseWikidataEntityPayload({
      entityId: qid,
      entityObj: entObj,
      resolvedLabelMap: labelMap,
      attrFilter,
    });

    if (finalParsed.equivalence) equivalences.push(finalParsed.equivalence);
    taxonomy.push(...finalParsed.taxonomy);
    numericAttrs.push(...finalParsed.numericAttrs);

    // 2B. Extract hop-1 broad relational triples (country, located_in, continent, language, capital, etc.)
    if (!hasExplicitNumericFilter) {
      const relPropIds = ['P131', 'P17', 'P30', 'P37', 'P36', 'P361', 'P112', 'P19', 'P27'];
      const relClaims = await fetchTargetedClaimsForEntity(qid, relPropIds, fullClaims);
      const enSubj = typeof labelsObj.en?.value === 'string' ? labelsObj.en.value.trim() : '';
      const arSubj = typeof labelsObj.ar?.value === 'string' ? labelsObj.ar.value.trim() : '';
      const pass1 = parseWikidataRelationalClaims({
        subjectQid: qid,
        subjectEn: enSubj || arSubj || qid,
        subjectAr: arSubj || undefined,
        claims: relClaims,
        hop: 1,
        maxTargetsPerProp: 2,
      });
      const targetQids = Array.from(new Set(pass1.targetQidsToResolve))
        .filter(isStrictWikidataQid)
        .slice(0, 12);
      if (targetQids.length > 0) {
        const targetLabelMapRaw = await fetchWikidataLabelsMap(targetQids);
        const targetLabelMap: Record<string, { en?: string; ar?: string }> = {};
        for (const tq of targetQids) {
          const tlbls = targetLabelMapRaw[tq];
          const tEn = typeof tlbls?.en?.value === 'string' ? tlbls.en.value.trim() : undefined;
          const tAr = typeof tlbls?.ar?.value === 'string' ? tlbls.ar.value.trim() : undefined;
          if (tEn || tAr) {
            targetLabelMap[tq] = { en: tEn, ar: tAr };
            if (tEn && tAr && !equivalences.some((e) => e.qid === tq)) {
              equivalences.push({
                en: tEn.toLowerCase(),
                ar: tAr,
                qid: tq,
                sourceHost: 'www.wikidata.org',
                sourceUrl: `https://www.wikidata.org/wiki/${tq}`,
              });
            }
          }
        }
        const pass2 = parseWikidataRelationalClaims({
          subjectQid: qid,
          subjectEn: enSubj || arSubj || qid,
          subjectAr: arSubj || undefined,
          claims: relClaims,
          resolvedLabels: targetLabelMap,
          hop: 1,
          maxTargetsPerProp: 2,
        });
        relationalTriples.push(...pass2.triples);
      }
    }

    sources.push({
      host: 'www.wikidata.org',
      url: `https://www.wikidata.org/wiki/${qid}`,
    });
  };

  // 2. Wikidata Resolution: Direct Q-ID binding (interactive disambiguation) OR top search + disambiguation
  if (explicitQid) {
    const claimsObj = await fetchTargetedClaimsForEntity(explicitQid, candidateClaimProps);
    await commitSelectedWikidataEntity(explicitQid, { [lang]: { value: term } }, claimsObj);
  } else {
    const wdSearchUrl = `https://www.wikidata.org/w/api.php?action=wbsearchentities&search=${encodeURIComponent(term)}&language=${lang}&limit=7&format=json`;
    const wdSearchRes = await fetchWikimediaCached(wdSearchUrl);
    if (wdSearchRes.ok && wdSearchRes.bodyText) {
      try {
        const searchJson = JSON.parse(wdSearchRes.bodyText) as {
          search?: Array<{ id?: string; label?: string; description?: string }>;
        };
        const rawHits = (Array.isArray(searchJson.search) ? searchJson.search : [])
          .filter((h): h is { id: string; label?: string; description?: string } => isStrictWikidataQid(h?.id))
          .slice(0, 7);

        const nonMediaHits = rawHits.filter((h) => !isMediaOrDisambigDescription(h.description ?? ''));
        const maxCandidates = hasExplicitNumericFilter ? 3 : 2;
        const selectedHits = (nonMediaHits.length > 0 ? nonMediaHits : rawHits).slice(0, maxCandidates);

        if (selectedHits.length > 0) {
          const candidates: WikidataDisambiguationCandidate[] = [];
          const candidateDataById = new Map<
            string,
            { labels: Record<string, { value?: string }>; claims: Record<string, unknown> }
          >();

          for (const h of selectedHits) {
            const labels = h.label ? { [lang]: { value: h.label } } : {};
            const claims = await fetchTargetedClaimsForEntity(h.id, candidateClaimProps);
            candidateDataById.set(h.id, { labels, claims });
            candidates.push({
              id: h.id,
              label: h.label,
              description: h.description,
              entityObj: { labels, claims },
            });
          }

          const selection = selectBestWikidataCandidate({
            candidates,
            attrFilter,
            expectedType,
          });

          if (selection.status === 'AMBIGUOUS') {
            return {
              status: 200,
              body: {
                ok: false,
                ambiguous: true,
                ambiguousCandidates: selection.candidates,
                error: selection.reason,
              },
            };
          }

          if (selection.status === 'SELECTED') {
            const chosenData = candidateDataById.get(selection.chosen.id);
            if (chosenData) {
              await commitSelectedWikidataEntity(selection.chosen.id, chosenData.labels, chosenData.claims);
            }
          }
        }
      } catch {
        // Ignore safely
      }
    }
  }

  const fetchedAt = new Date().toISOString();
  const canonicalPayload = JSON.stringify({
    term,
    lang,
    lexicalCandidates,
    equivalences,
    taxonomy,
    numericAttrs,
    relationalTriples,
  });
  const sourceSha256 = computeServerSha256(canonicalPayload);

  return {
    status: 200,
    body: {
      ok: true,
      term,
      lang,
      fetchedAt,
      sourceSha256,
      sources,
      lexicalCandidates,
      equivalences,
      taxonomy,
      numericAttrs,
      relationalTriples,
    },
  };
}
