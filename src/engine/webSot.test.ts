import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeServerSha256,
  sanitizeTopicQuery,
  stripHtmlToPlainText,
  validateTrustedSotUrl,
} from '../server/webSotGuard';
import {
  extractDeterministicClaimsFromWebDoc,
  ingestWebSotDocument,
  WebSotDocument,
} from './webSot';
import { DEFAULT_LEXICON, LexiconCorpus } from './lexicon';
import { ProofCache } from './proof';
import { VerifiedFactStore } from './factStore';
import { DEFAULT_HORN_RULES } from './generalReasoner';
import {
  createInitialDiscourseState,
  processDialogueTurn,
} from './dialogue';

describe('Web SOT Security Guard (URL Allowlist & Network Isolation)', () => {
  it('blocks non-HTTPS schemes, credentials, non-standard ports, private/loopback IPs, and untrusted domains', () => {
    const blockedUrls = [
      'http://en.wikipedia.org/wiki/Muscat',
      'javascript:alert(1)',
      'file:///etc/passwd',
      'https://127.0.0.1/admin',
      'https://localhost/api',
      'https://[::1]/secret',
      'https://169.254.169.254/latest/meta-data/',
      'https://10.0.0.5/internal',
      'https://192.168.1.1/router',
      'https://user:pass@en.wikipedia.org/wiki/Muscat',
      'https://en.wikipedia.org:8443/wiki/Muscat',
      'https://untrusted.example.com/wiki/Muscat',
    ];

    for (const url of blockedUrls) {
      const res = validateTrustedSotUrl(url);
      assert.equal(res.valid, false, `Expected URL to be blocked: ${url}`);
    }
  });

  it('permits curated HTTPS Source-of-Truth hosts', () => {
    const allowedUrls = [
      'https://en.wikipedia.org/api/rest_v1/page/summary/Muscat',
      'https://ar.wikipedia.org/api/rest_v1/page/summary/%D9%85%D8%B3%D9%82%D8%B7',
      'https://www.wikidata.org/wiki/Q3826',
      'https://restcountries.com/v3.1/name/oman',
    ];

    for (const url of allowedUrls) {
      const res = validateTrustedSotUrl(url);
      assert.equal(res.valid, true, `Expected URL to be allowed: ${url}`);
      assert.ok(res.host);
    }
  });

  it('sanitizes HTML and rejects unsafe topic queries', () => {
    const cleaned = stripHtmlToPlainText(
      '<html><head><script>alert(1)</script><style>body{color:red}</style></head><body><p>Muscat &amp; Oman</p></body></html>'
    );
    assert.equal(cleaned, 'Muscat & Oman');
    assert.equal(sanitizeTopicQuery('Muscat'), 'Muscat');
    assert.equal(sanitizeTopicQuery('../etc/passwd'), null);
    assert.equal(sanitizeTopicQuery('Cairo?foo=bar'), null);
    assert.equal(computeServerSha256('mizan').length, 64);
  });
});

describe('Deterministic Web SOT Extractor & Arabic Core Grounding', () => {
  it('extracts and verifies Muscat IN Oman from English Wikipedia summary without an LLM', async () => {
    const doc: WebSotDocument = {
      ok: true,
      lang: 'en',
      sourceHost: 'en.wikipedia.org',
      sourceUrl: 'https://en.wikipedia.org/wiki/Muscat',
      apiUrl: 'https://en.wikipedia.org/api/rest_v1/page/summary/Muscat',
      title: 'Muscat',
      description: 'Capital city of Oman',
      extract: 'Muscat is the capital and largest city of Oman. It is located on the Gulf of Oman.',
      httpStatus: 200,
      fetchedAt: '2026-12-04T00:00:00.000Z',
      sourceSha256: computeServerSha256('muscat-en-snapshot'),
    };

    const extracted = extractDeterministicClaimsFromWebDoc(doc);
    assert.ok(extracted.length >= 1);
    assert.equal(extracted[0].relation, 'IN');
    assert.equal(extracted[0].englishStatement, 'Muscat is in Oman');

    const store = new VerifiedFactStore();
    const cache = new ProofCache();
    let liveCorpus: LexiconCorpus = DEFAULT_LEXICON;

    const ingestion = await ingestWebSotDocument({
      document: doc,
      corpus: liveCorpus,
      proofCache: cache,
      onCorpusUpdated: (next) => {
        liveCorpus = next;
      },
      onCommitVerifiedRun: (run, provenance) => {
        const out = store.commit(run, provenance);
        return {
          committedFact: out.fact,
          updatedFacts: store.getAll(),
          contradiction: out.contradiction,
          contradictionReason: out.reason,
        };
      },
    });

    assert.equal(ingestion.overallStatus, 'GROUNDED');
    assert.equal(ingestion.committedFactIds.length, 1);
    const facts = store.getAll();
    assert.equal(facts.length, 1);
    assert.equal(facts[0].clauseType, 'IN');
    assert.equal(facts[0].webSotSource?.sourceHost, 'en.wikipedia.org');
    assert.equal(facts[0].webSotSource?.sourceSha256, doc.sourceSha256);
  });

  it('extracts Arabic Wikipedia summary (مسقط في عُمان) directly into verified Classical Arabic IR', async () => {
    const doc: WebSotDocument = {
      ok: true,
      lang: 'ar',
      sourceHost: 'ar.wikipedia.org',
      sourceUrl: 'https://ar.wikipedia.org/wiki/%D9%85%D8%B3%D9%82%D8%B7',
      apiUrl: 'https://ar.wikipedia.org/api/rest_v1/page/summary/%D9%85%D8%B3%D9%82%D8%B7',
      title: 'مسقط',
      description: 'عاصمة سلطنة عمان',
      extract: 'مسقط هي عاصمة سلطنة عُمان وأكبر مدنها وتقع في شمال شرق السلطنة.',
      httpStatus: 200,
      fetchedAt: '2026-12-04T00:00:00.000Z',
      sourceSha256: computeServerSha256('muscat-ar-snapshot'),
    };

    const store = new VerifiedFactStore();
    const ingestion = await ingestWebSotDocument({
      document: doc,
      corpus: DEFAULT_LEXICON,
      proofCache: new ProofCache(),
      onCommitVerifiedRun: (run, provenance) => {
        const out = store.commit(run, provenance);
        return {
          committedFact: out.fact,
          updatedFacts: store.getAll(),
          contradiction: out.contradiction,
          contradictionReason: out.reason,
        };
      },
    });

    assert.equal(ingestion.overallStatus, 'GROUNDED');
    assert.equal(store.getAll().length, 1);
    assert.equal(store.getAll()[0].webSotSource?.sourceHost, 'ar.wikipedia.org');
  });

  it('dynamically registers Cairo/Egypt and Socrates/Philosopher via /web, then answers follow-up queries and passes /audit', async () => {
    let corpus: LexiconCorpus = DEFAULT_LEXICON;
    const store = new VerifiedFactStore();
    const cache = new ProofCache();
    let state = createInitialDiscourseState();

    const mockFetcher = async (query: string): Promise<WebSotDocument> => {
      if (query.toLowerCase() === 'cairo') {
        return {
          ok: true,
          lang: 'en',
          sourceHost: 'en.wikipedia.org',
          sourceUrl: 'https://en.wikipedia.org/wiki/Cairo',
          apiUrl: 'https://en.wikipedia.org/api/rest_v1/page/summary/Cairo',
          title: 'Cairo',
          description: 'Capital city of Egypt',
          extract: 'Cairo is the capital of Egypt and the largest city in Africa.',
          httpStatus: 200,
          fetchedAt: '2026-12-04T00:00:00.000Z',
          sourceSha256: computeServerSha256('cairo-snapshot'),
        };
      }
      return {
        ok: true,
        lang: 'en',
        sourceHost: 'en.wikipedia.org',
        sourceUrl: 'https://en.wikipedia.org/wiki/Socrates',
        apiUrl: 'https://en.wikipedia.org/api/rest_v1/page/summary/Socrates',
        title: 'Socrates',
        description: 'Greek philosopher',
        extract: 'Socrates was a Greek philosopher from Athens who is credited as a founder of Western philosophy.',
        httpStatus: 200,
        fetchedAt: '2026-12-04T00:00:00.000Z',
        sourceSha256: computeServerSha256('socrates-snapshot'),
      };
    };

    // Turn 1: /web Cairo
    const t1 = await processDialogueTurn({
      userInput: '/web Cairo',
      state,
      corpus,
      proofCache: cache,
      facts: store.getAll(),
      rules: DEFAULT_HORN_RULES,
      codeArtifacts: [],
      webSotFetcher: mockFetcher,
      onCorpusUpdated: (next) => {
        corpus = next;
      },
      onCommitVerifiedRun: (run, provenance) => {
        const out = store.commit(run, provenance);
        return {
          committedFact: out.fact,
          updatedFacts: store.getAll(),
          contradiction: out.contradiction,
          contradictionReason: out.reason,
        };
      },
    });
    state = t1.nextState;
    assert.equal(t1.assistantMessage.status, 'VERIFIED');
    assert.equal(t1.assistantMessage.toolUsed, 'web_sot');
    assert.equal(t1.assistantMessage.sourceUrl, 'https://en.wikipedia.org/wiki/Cairo');

    // Turn 2: Ask "Where is Cairo?"
    const t2 = await processDialogueTurn({
      userInput: 'Where is Cairo?',
      state,
      corpus,
      proofCache: cache,
      facts: store.getAll(),
      rules: DEFAULT_HORN_RULES,
      codeArtifacts: [],
      onCommitVerifiedRun: (run, provenance) => {
        const out = store.commit(run, provenance);
        return {
          committedFact: out.fact,
          updatedFacts: store.getAll(),
          contradiction: out.contradiction,
          contradictionReason: out.reason,
        };
      },
    });
    state = t2.nextState;
    assert.equal(t2.assistantMessage.status, 'DEDUCED');
    assert.match(t2.assistantMessage.text, /Cairo is in Egypt/i);

    // Turn 3: /web Socrates
    const t3 = await processDialogueTurn({
      userInput: '/web Socrates',
      state,
      corpus,
      proofCache: cache,
      facts: store.getAll(),
      rules: DEFAULT_HORN_RULES,
      codeArtifacts: [],
      webSotFetcher: mockFetcher,
      onCorpusUpdated: (next) => {
        corpus = next;
      },
      onCommitVerifiedRun: (run, provenance) => {
        const out = store.commit(run, provenance);
        return {
          committedFact: out.fact,
          updatedFacts: store.getAll(),
          contradiction: out.contradiction,
          contradictionReason: out.reason,
        };
      },
    });
    state = t3.nextState;
    assert.equal(t3.assistantMessage.status, 'VERIFIED');

    // Turn 4: Run /audit across all web-grounded facts
    const t4 = await processDialogueTurn({
      userInput: '/audit',
      state,
      corpus,
      proofCache: cache,
      facts: store.getAll(),
      rules: DEFAULT_HORN_RULES,
      codeArtifacts: [],
      onCommitVerifiedRun: (run, provenance) => {
        const out = store.commit(run, provenance);
        return {
          committedFact: out.fact,
          updatedFacts: store.getAll(),
          contradiction: out.contradiction,
          contradictionReason: out.reason,
        };
      },
    });
    assert.equal(t4.assistantMessage.status, 'VERIFIED');
    assert.match(t4.assistantMessage.text, /VALID/i);
  });
});
