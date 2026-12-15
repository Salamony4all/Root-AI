import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TRUSTED_SOT_HOSTS,
  validateTrustedSotUrl,
} from '../src/server/webSotGuard';
import {
  parseDuckDuckGoPayload,
  parseOpenAlexSearchPayload,
  parseWikidataRelationalClaims,
  parseWikipediaSearchPayload,
  type BroadWebSearchResponse,
  type RawRelationalTripleCandidate,
  type WikidataGraphResponse,
} from '../src/server/broadKnowledgeService';
import { verifyAndCompileSelfResearch } from '../src/engine/selfResearch';
import { inducePrimeLawsByGcd } from '../src/engine/criticalBalance';
import { DEFAULT_LEXICON } from '../src/engine/lexicon';
import {
  createInitialDiscourseState,
  processDialogueTurn,
} from '../src/engine/dialogue';
import { ProofCache } from '../src/engine/proof';
import { createEmptySituationState } from '../src/engine/situationEngine';
import type { IRFactNode } from '../src/engine/canonicalIR';

test('BW-1: Broad open-knowledge allowlist unlocks academic/reference APIs while strictly blocking SSRF targets', () => {
  const hostSet = new Set(TRUSTED_SOT_HOSTS.map((h) => h.host));
  assert.equal(TRUSTED_SOT_HOSTS.length >= 12, true);
  assert.equal(hostSet.has('api.openalex.org'), true);
  assert.equal(hostSet.has('api.crossref.org'), true);
  assert.equal(hostSet.has('export.arxiv.org'), true);
  assert.equal(hostSet.has('api.duckduckgo.com'), true);

  assert.equal(validateTrustedSotUrl('https://api.openalex.org/works?search=riemann').valid, true);
  assert.equal(validateTrustedSotUrl('https://api.duckduckgo.com/?q=cairo&format=json').valid, true);
  assert.equal(validateTrustedSotUrl('https://www.wikidata.org/w/api.php?action=wbgetclaims').valid, true);

  // Strict SSRF & protocol rejection
  assert.equal(validateTrustedSotUrl('http://api.openalex.org/works').valid, false);
  assert.equal(validateTrustedSotUrl('https://127.0.0.1/api').valid, false);
  assert.equal(validateTrustedSotUrl('https://localhost/secret').valid, false);
  assert.equal(validateTrustedSotUrl('https://169.254.169.254/latest/meta-data/').valid, false);
  assert.equal(validateTrustedSotUrl('https://10.0.0.1/internal').valid, false);
  assert.equal(validateTrustedSotUrl('https://evil.example.com/payload').valid, false);
});

test('BW-2: Pure parsers deterministically extract Wikidata triples with Arabic roots, OpenAlex papers, Wikipedia & DuckDuckGo hits', () => {
  const claims = {
    P131: [{ rank: 'preferred', mainsnak: { datavalue: { value: { id: 'Q30805' } } } }],
    P17: [{ rank: 'normal', mainsnak: { datavalue: { value: { id: 'Q79' } } } }],
    P30: [{ rank: 'normal', mainsnak: { datavalue: { value: { id: 'Q15' } } } }],
    P37: [{ rank: 'normal', mainsnak: { datavalue: { value: { id: 'Q13955' } } } }],
  };
  const labelMap = {
    Q30805: { en: 'Cairo Governorate', ar: 'محافظة القاهرة' },
    Q79: { en: 'Egypt', ar: 'مصر' },
    Q15: { en: 'Africa', ar: 'أفريقيا' },
    Q13955: { en: 'Arabic', ar: 'العربية' },
  };
  const parsed = parseWikidataRelationalClaims({
    subjectQid: 'Q85',
    subjectEn: 'Cairo',
    subjectAr: 'القاهرة',
    claims,
    resolvedLabels: labelMap,
    hop: 1,
  });

  assert.equal(parsed.triples.length, 4);
  const located = parsed.triples.find((t) => t.predicate === 'located_in');
  assert.ok(located);
  assert.equal(located.arabicRoot, 'و-ق-ع');
  assert.equal(located.object, 'cairo governorate');
  assert.equal(located.objectAr, 'محافظة القاهرة');

  const country = parsed.triples.find((t) => t.predicate === 'country');
  assert.ok(country);
  assert.equal(country.arabicRoot, 'د-و-ل');

  const oa = parseOpenAlexSearchPayload({
    payload: {
      results: [
        {
          id: 'https://openalex.org/W123',
          display_name: 'On the Zeros of the Riemann Zeta Function',
          publication_year: 2024,
          cited_by_count: 88,
          doi: 'https://doi.org/10.1000/test',
          primary_location: { source: { display_name: 'Annals of Mathematics' } },
          authorships: [{ author: { display_name: 'A. Al-Mizan' } }],
        },
      ],
    },
  });
  assert.equal(oa.length, 1);
  assert.equal(oa[0].source, 'openalex');
  assert.equal(oa[0].year, 2024);
  assert.equal(oa[0].citedByCount, 88);

  const wp = parseWikipediaSearchPayload({
    lang: 'en',
    payload: {
      query: {
        search: [{ title: 'Riemann hypothesis', snippet: 'In <span>mathematics</span>, the Riemann hypothesis...' }],
      },
    },
  });
  assert.equal(wp.length, 1);
  assert.equal(wp[0].url, 'https://en.wikipedia.org/wiki/Riemann_hypothesis');
  assert.equal(wp[0].snippet.includes('<span>'), false);

  const ddg = parseDuckDuckGoPayload({
    payload: {
      Heading: 'Riemann hypothesis',
      AbstractText: 'A conjecture that the Riemann zeta function has its zeros only at negative even integers and complex numbers with real part 1/2.',
      AbstractURL: 'https://en.wikipedia.org/wiki/Riemann_hypothesis',
      AbstractSource: 'Wikipedia',
    },
  });
  assert.equal(ddg.length, 1);
  assert.equal(ddg[0].source, 'duckduckgo');
});

test('BW-3: Live Wikidata multi-hop triples compile through TCB gatekeeper and feed Fault-Tolerant BigInt GCD + latent أ-ص-ل_k invention', async () => {
  const triples: RawRelationalTripleCandidate[] = [
    // 5 cities -> region -> country -> continent & official_language (with 1 deliberate missing bridge on Giza!)
    { subject: 'cairo', subjectQid: 'Q85', predicate: 'located_in', arabicRoot: 'و-ق-ع', propertyId: 'P131', object: 'cairo_gov', objectQid: 'Q30805', hop: 1, sourceUrl: 'https://www.wikidata.org/wiki/Q85' },
    { subject: 'cairo_gov', subjectQid: 'Q30805', predicate: 'part_of_country', arabicRoot: 'د-و-ل', propertyId: 'P17', object: 'egypt', objectQid: 'Q79', hop: 2, sourceUrl: 'https://www.wikidata.org/wiki/Q30805' },
    { subject: 'egypt', subjectQid: 'Q79', predicate: 'continent', arabicRoot: 'ق-ر-ر', propertyId: 'P30', object: 'africa', objectQid: 'Q15', hop: 2, sourceUrl: 'https://www.wikidata.org/wiki/Q79' },
    { subject: 'egypt', subjectQid: 'Q79', predicate: 'official_language', arabicRoot: 'ل-غ-و', propertyId: 'P37', object: 'arabic', objectQid: 'Q13955', hop: 2, sourceUrl: 'https://www.wikidata.org/wiki/Q79' },
    { subject: 'cairo', subjectQid: 'Q85', predicate: 'city_continent', arabicRoot: 'ق-ر-ر', propertyId: 'P30', object: 'africa', objectQid: 'Q15', hop: 1, sourceUrl: 'https://www.wikidata.org/wiki/Q85' },
    { subject: 'cairo', subjectQid: 'Q85', predicate: 'city_language', arabicRoot: 'ل-غ-و', propertyId: 'P37', object: 'arabic', objectQid: 'Q13955', hop: 1, sourceUrl: 'https://www.wikidata.org/wiki/Q85' },

    { subject: 'alexandria', subjectQid: 'Q87', predicate: 'located_in', arabicRoot: 'و-ق-ع', propertyId: 'P131', object: 'alex_gov', objectQid: 'Q29943', hop: 1, sourceUrl: 'https://www.wikidata.org/wiki/Q87' },
    { subject: 'alex_gov', subjectQid: 'Q29943', predicate: 'part_of_country', arabicRoot: 'د-و-ل', propertyId: 'P17', object: 'egypt', objectQid: 'Q79', hop: 2, sourceUrl: 'https://www.wikidata.org/wiki/Q29943' },
    { subject: 'alexandria', subjectQid: 'Q87', predicate: 'city_continent', arabicRoot: 'ق-ر-ر', propertyId: 'P30', object: 'africa', objectQid: 'Q15', hop: 1, sourceUrl: 'https://www.wikidata.org/wiki/Q87' },
    { subject: 'alexandria', subjectQid: 'Q87', predicate: 'city_language', arabicRoot: 'ل-غ-و', propertyId: 'P37', object: 'arabic', objectQid: 'Q13955', hop: 1, sourceUrl: 'https://www.wikidata.org/wiki/Q87' },

    { subject: 'lyon', subjectQid: 'Q456', predicate: 'located_in', arabicRoot: 'و-ق-ع', propertyId: 'P131', object: 'auvergne', objectQid: 'Q18338206', hop: 1, sourceUrl: 'https://www.wikidata.org/wiki/Q456' },
    { subject: 'auvergne', subjectQid: 'Q18338206', predicate: 'part_of_country', arabicRoot: 'د-و-ل', propertyId: 'P17', object: 'france', objectQid: 'Q142', hop: 2, sourceUrl: 'https://www.wikidata.org/wiki/Q18338206' },
    { subject: 'france', subjectQid: 'Q142', predicate: 'continent', arabicRoot: 'ق-ر-ر', propertyId: 'P30', object: 'europe', objectQid: 'Q46', hop: 2, sourceUrl: 'https://www.wikidata.org/wiki/Q142' },
    { subject: 'france', subjectQid: 'Q142', predicate: 'official_language', arabicRoot: 'ل-غ-و', propertyId: 'P37', object: 'french', objectQid: 'Q150', hop: 2, sourceUrl: 'https://www.wikidata.org/wiki/Q142' },
    { subject: 'lyon', subjectQid: 'Q456', predicate: 'city_continent', arabicRoot: 'ق-ر-ر', propertyId: 'P30', object: 'europe', objectQid: 'Q46', hop: 1, sourceUrl: 'https://www.wikidata.org/wiki/Q456' },
    { subject: 'lyon', subjectQid: 'Q456', predicate: 'city_language', arabicRoot: 'ل-غ-و', propertyId: 'P37', object: 'french', objectQid: 'Q150', hop: 1, sourceUrl: 'https://www.wikidata.org/wiki/Q456' },

    { subject: 'munich', subjectQid: 'Q1726', predicate: 'located_in', arabicRoot: 'و-ق-ع', propertyId: 'P131', object: 'bavaria', objectQid: 'Q980', hop: 1, sourceUrl: 'https://www.wikidata.org/wiki/Q1726' },
    { subject: 'bavaria', subjectQid: 'Q980', predicate: 'part_of_country', arabicRoot: 'د-و-ل', propertyId: 'P17', object: 'germany', objectQid: 'Q183', hop: 2, sourceUrl: 'https://www.wikidata.org/wiki/Q980' },
    { subject: 'germany', subjectQid: 'Q183', predicate: 'continent', arabicRoot: 'ق-ر-ر', propertyId: 'P30', object: 'europe', objectQid: 'Q46', hop: 2, sourceUrl: 'https://www.wikidata.org/wiki/Q183' },
    { subject: 'germany', subjectQid: 'Q183', predicate: 'official_language', arabicRoot: 'ل-غ-و', propertyId: 'P37', object: 'german', objectQid: 'Q188', hop: 2, sourceUrl: 'https://www.wikidata.org/wiki/Q183' },
    { subject: 'munich', subjectQid: 'Q1726', predicate: 'city_continent', arabicRoot: 'ق-ر-ر', propertyId: 'P30', object: 'europe', objectQid: 'Q46', hop: 1, sourceUrl: 'https://www.wikidata.org/wiki/Q1726' },
    { subject: 'munich', subjectQid: 'Q1726', predicate: 'city_language', arabicRoot: 'ل-غ-و', propertyId: 'P37', object: 'german', objectQid: 'Q188', hop: 1, sourceUrl: 'https://www.wikidata.org/wiki/Q1726' },

    // Missing link example (Giza has city_continent & city_language, but missing located_in!)
    { subject: 'giza', subjectQid: 'Q81788', predicate: 'city_continent', arabicRoot: 'ق-ر-ر', propertyId: 'P30', object: 'africa', objectQid: 'Q15', hop: 1, sourceUrl: 'https://www.wikidata.org/wiki/Q81788' },
    { subject: 'giza', subjectQid: 'Q81788', predicate: 'city_language', arabicRoot: 'ل-غ-و', propertyId: 'P37', object: 'arabic', objectQid: 'Q13955', hop: 1, sourceUrl: 'https://www.wikidata.org/wiki/Q81788' },

    // Contradiction trap: cairo in europe (must be blocked by existing negative fact!)
    { subject: 'cairo', subjectQid: 'Q85', predicate: 'city_continent', arabicRoot: 'ق-ر-ر', propertyId: 'P30', object: 'europe', objectQid: 'Q46', hop: 1, sourceUrl: 'https://www.wikidata.org/wiki/Q85' },
  ];

  const existingNegFact: IRFactNode = {
    kind: 'FACT',
    id: 'NEG-CAIRO-EUROPE',
    atoms: [
      {
        kind: 'PRED',
        predKey: 'city_continent',
        predDisplay: 'city_continent',
        arabicRoot: 'ق-ر-ر',
        grounded: true,
        args: [
          { kind: 'CONST', key: 'cairo', display: 'cairo' },
          { kind: 'CONST', key: 'europe', display: 'europe' },
        ],
        polarity: 'NEGATIVE',
      },
    ],
    provenance: 'USER_VERIFIED',
    rawText: 'Cairo is not in Europe',
    language: 'en',
    anaphora: [],
  };

  const compiled = await verifyAndCompileSelfResearch({
    payload: {
      ok: true,
      term: 'Cairo, Alexandria, Lyon, Munich, Giza',
      lang: 'en',
      fetchedAt: '2026-12-15T00:00:00Z',
      sourceSha256: 'a'.repeat(64),
      sources: [{ host: 'www.wikidata.org', url: 'https://www.wikidata.org/wiki/Q85' }],
      lexicalCandidates: [],
      equivalences: [
        { en: 'cairo', ar: 'القاهرة', qid: 'Q85', sourceHost: 'www.wikidata.org', sourceUrl: 'https://www.wikidata.org/wiki/Q85' },
      ],
      taxonomy: [],
      numericAttrs: [],
      relationalTriples: triples,
    },
    existingFacts: [existingNegFact],
    existingRules: [],
    existingAttrFacts: [],
    existingLexicon: [],
    existingEquivalences: [],
    corpus: DEFAULT_LEXICON,
  });

  assert.equal(compiled.ok, true);
  assert.ok(compiled.certificate);
  assert.equal(compiled.rejectedClaims.length, 1);
  assert.equal(compiled.acceptedFacts.length, triples.length - 1);

  // Run Al-Mīzān's Fault-Tolerant BigInt GCD & 3-hop shared latent prime invention directly on compiled Wikidata facts!
  const sit = createEmptySituationState();
  const induced = await inducePrimeLawsByGcd({
    facts: [],
    rules: [],
    situationState: {
      ...sit,
      irFacts: [existingNegFact, ...compiled.acceptedFacts],
      irRules: [...compiled.acceptedRules],
    },
    maxNewLaws: 12,
  });

  assert.ok(induced.inducedIRRules.length >= 3, 'Expected decomposed 3-hop rules from live Wikidata triples');
  assert.ok(induced.inventedLatentPredicates.length >= 1, 'Expected shared latent prime أ-ص-ل_k invention');
  assert.ok(induced.faultTolerantRecoveries >= 1, 'Expected fault-tolerant recovery despite Giza missing bridge');
  const sharedLatent = induced.inventedLatentPredicates[0];
  assert.equal(sharedLatent.firstRelation, 'located_in');
  assert.equal(sharedLatent.secondRelation, 'part_of_country');
  assert.equal(sharedLatent.reusedByConsequents.includes('city_continent'), true);
  assert.equal(sharedLatent.reusedByConsequents.includes('city_language'), true);
});

test('BW-4: Dialogue commands /search and /research graph execute end-to-end and mint TCB ProofCertificates', async () => {
  const mockSearchProvider = async (): Promise<BroadWebSearchResponse> => ({
    ok: true,
    query: 'Riemann hypothesis',
    lang: 'en',
    fetchedAt: '2026-12-15T00:00:00Z',
    sourceSha256: 'b'.repeat(64),
    sourcesQueried: ['en.wikipedia.org', 'www.wikidata.org', 'api.openalex.org', 'api.duckduckgo.com'],
    results: [
      {
        source: 'wikipedia_en',
        sourceHost: 'en.wikipedia.org',
        title: 'Riemann hypothesis',
        snippet: 'Conjecture that nontrivial zeros of zeta(s) lie on Re(s) = 1/2.',
        url: 'https://en.wikipedia.org/wiki/Riemann_hypothesis',
      },
      {
        source: 'openalex',
        sourceHost: 'api.openalex.org',
        title: 'The Riemann Hypothesis',
        snippet: 'E. Bombieri · Clay Mathematics Institute · 2000 · 410 citations',
        url: 'https://openalex.org/W1',
        year: 2000,
        citedByCount: 410,
      },
    ],
    equivalences: [
      {
        en: 'riemann hypothesis',
        ar: 'فرضية ريمان',
        qid: 'Q205966',
        sourceHost: 'www.wikidata.org',
        sourceUrl: 'https://www.wikidata.org/wiki/Q205966',
      },
    ],
    taxonomy: [],
    relationalTriples: [
      {
        subject: 'riemann hypothesis',
        subjectQid: 'Q205966',
        predicate: 'named_after',
        arabicRoot: 'س-م-و',
        propertyId: 'P138',
        object: 'bernhard riemann',
        objectQid: 'Q41269',
        hop: 1,
        sourceUrl: 'https://www.wikidata.org/wiki/Q205966',
      },
    ],
  });

  const mockGraphProvider = async (): Promise<WikidataGraphResponse> => ({
    ok: true,
    topics: ['Cairo', 'Alexandria'],
    seedQids: ['Q85', 'Q87'],
    hops: 2,
    fetchedAt: '2026-12-15T00:00:00Z',
    sourceSha256: 'c'.repeat(64),
    sources: [{ host: 'www.wikidata.org', url: 'https://www.wikidata.org/wiki/Q85' }],
    equivalences: [
      { en: 'cairo', ar: 'القاهرة', qid: 'Q85', sourceHost: 'www.wikidata.org', sourceUrl: 'https://www.wikidata.org/wiki/Q85' },
    ],
    taxonomy: [],
    triples: [
      { subject: 'cairo', subjectQid: 'Q85', predicate: 'country', arabicRoot: 'د-و-ل', propertyId: 'P17', object: 'egypt', objectQid: 'Q79', hop: 1, sourceUrl: 'https://www.wikidata.org/wiki/Q85' },
      { subject: 'alexandria', subjectQid: 'Q87', predicate: 'country', arabicRoot: 'د-و-ل', propertyId: 'P17', object: 'egypt', objectQid: 'Q79', hop: 1, sourceUrl: 'https://www.wikidata.org/wiki/Q87' },
      { subject: 'giza', subjectQid: 'Q81788', predicate: 'country', arabicRoot: 'د-و-ل', propertyId: 'P17', object: 'egypt', objectQid: 'Q79', hop: 1, sourceUrl: 'https://www.wikidata.org/wiki/Q81788' },
      { subject: 'egypt', subjectQid: 'Q79', predicate: 'continent', arabicRoot: 'ق-ر-ر', propertyId: 'P30', object: 'africa', objectQid: 'Q15', hop: 2, sourceUrl: 'https://www.wikidata.org/wiki/Q79' },
      { subject: 'cairo', subjectQid: 'Q85', predicate: 'in_continent', arabicRoot: 'ق-ر-ر', propertyId: 'P30', object: 'africa', objectQid: 'Q15', hop: 1, sourceUrl: 'https://www.wikidata.org/wiki/Q85' },
      { subject: 'alexandria', subjectQid: 'Q87', predicate: 'in_continent', arabicRoot: 'ق-ر-ر', propertyId: 'P30', object: 'africa', objectQid: 'Q15', hop: 1, sourceUrl: 'https://www.wikidata.org/wiki/Q87' },
      { subject: 'giza', subjectQid: 'Q81788', predicate: 'in_continent', arabicRoot: 'ق-ر-ر', propertyId: 'P30', object: 'africa', objectQid: 'Q15', hop: 1, sourceUrl: 'https://www.wikidata.org/wiki/Q81788' },
    ],
  });

  let state = createInitialDiscourseState();
  const cache = new ProofCache();
  const res1 = await processDialogueTurn({
    userInput: '/search Riemann hypothesis',
    state,
    facts: [],
    rules: [],
    corpus: DEFAULT_LEXICON,
    proofCache: cache,
    onCommitVerifiedRun: () => ({ updatedFacts: [] }),
    broadWebSearchProvider: mockSearchProvider,
  });

  assert.equal(res1.assistantMessage.status, 'VERIFIED');
  assert.ok(res1.assistantMessage.proofCertificate);
  assert.equal(res1.assistantMessage.text.includes('[OpenAlex]'), true);
  assert.equal((res1.nextState.situationState?.irFacts?.length ?? 0) >= 1, true);
  assert.equal((res1.nextState.situationState?.learnedEquivalences?.length ?? 0) >= 1, true);

  state = res1.nextState;
  const res2 = await processDialogueTurn({
    userInput: '/research graph Cairo, Alexandria',
    state,
    facts: [],
    rules: [],
    corpus: DEFAULT_LEXICON,
    proofCache: cache,
    onCommitVerifiedRun: () => ({ updatedFacts: [] }),
    wikidataGraphProvider: mockGraphProvider,
  });

  assert.equal(res2.assistantMessage.status, 'VERIFIED');
  assert.ok(res2.assistantMessage.proofCertificate);
  assert.equal(res2.assistantMessage.text.includes('Live Wikidata Relational Graph Grounded'), true);
  assert.equal(res2.assistantMessage.text.includes('in_continent'), true);
  assert.ok((res2.nextState.situationState?.irRules?.length ?? 0) >= 1, 'Expected induced live Wikidata 2-hop law to be committed');
});
