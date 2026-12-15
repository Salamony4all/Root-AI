import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_LEXICON } from '../src/engine/lexicon';
import { ProofCache } from '../src/engine/proof';
import { VerifiedFactStore } from '../src/engine/factStore';
import { DEFAULT_HORN_RULES, HornRule } from '../src/engine/generalReasoner';
import { createInitialDiscourseState, processDialogueTurn } from '../src/engine/dialogue';
import { isValidProofCertificate } from '../src/engine/proofCertificate';
import { runCCGChartParse, supertagArabicMorphology } from '../src/engine/ccgSemanticParser';
import {
  LexicalResearchProvider,
  verifyAndCompileSelfResearch,
  verifyCandidateArabicRootWithFST,
} from '../src/engine/selfResearch';
import {
  parseWikidataEntityPayload,
  parseWiktionaryArabicWikitextPayload,
  parseWiktionaryDefinitionPayload,
  selectBestWikidataCandidate,
  ServerResearchPayload,
} from '../src/server/lexicalResearchService';
import { evaluateAutoResearchEligibility } from '../src/engine/autoResearchGuard';
import { validateTrustedSotUrl } from '../src/server/webSotGuard';

function createHarness(
  lexicalResearchProvider?: LexicalResearchProvider,
  options?: { autoResearchGaps?: boolean }
) {
  let corpus = {
    ...DEFAULT_LEXICON,
    roots: [...DEFAULT_LEXICON.roots],
    proper_nouns: [...(DEFAULT_LEXICON.proper_nouns ?? [])],
  };
  const store = new VerifiedFactStore();
  let rules: HornRule[] = [...DEFAULT_HORN_RULES];
  const proofCache = new ProofCache();
  let state = createInitialDiscourseState();

  const send = async (userInput: string) => {
    const out = await processDialogueTurn({
      userInput,
      state,
      facts: store.getAll(),
      rules,
      corpus,
      proofCache,
      lexicalResearchProvider,
      autoResearchGaps: options?.autoResearchGaps ?? false,
      onCommitVerifiedRun: (run, provenance) => {
        const res = store.commit(run, provenance);
        return {
          committedFact: res.fact,
          updatedFacts: store.getAll(),
          contradiction: res.contradiction,
        };
      },
      onCorpusUpdated: (nextCorpus) => {
        corpus = nextCorpus;
      },
      onRuleCompiled: (rule) => {
        if (!rules.some((r) => r.id === rule.id)) {
          rules = [...rules, rule];
        }
      },
    });
    state = out.nextState;
    return out;
  };

  return { send, getState: () => state, getCorpus: () => corpus };
}

test('SR-1 (Server Guard & Structured Parsers): Allowlist blocks SSRF/untrusted hosts and extracts Wiktionary + Wikidata cleanly', () => {
  // Security allowlist checks
  assert.equal(validateTrustedSotUrl('https://en.wiktionary.org/api/rest_v1/page/definition/sublimate').valid, true);
  assert.equal(validateTrustedSotUrl('https://www.wikidata.org/w/api.php?action=wbgetentities&ids=Q153').valid, true);
  assert.equal(validateTrustedSotUrl('http://en.wiktionary.org/wiki/test').valid, false);
  assert.equal(validateTrustedSotUrl('https://127.0.0.1/api').valid, false);
  assert.equal(validateTrustedSotUrl('https://169.254.169.254/latest/meta-data').valid, false);
  assert.equal(validateTrustedSotUrl('https://evil.example.com/wiki/test').valid, false);

  // Wiktionary REST definition parser (HTML stripped, POS & valence derived)
  const wiktCands = parseWiktionaryDefinitionPayload({
    term: 'sublimate',
    lang: 'en',
    payload: {
      en: [
        {
          partOfSpeech: 'Verb',
          definitions: [
            { definition: '<span>(intransitive)</span> To pass directly from solid to gas.<script>alert(1)</script>' },
          ],
        },
      ],
    },
    sourceHost: 'en.wiktionary.org',
    sourceUrl: 'https://en.wiktionary.org/wiki/sublimate',
  });
  assert.equal(wiktCands.length, 1);
  assert.equal(wiktCands[0].pos, 'V');
  assert.equal(wiktCands[0].valence, 1);
  assert.ok(!wiktCands[0].gloss.includes('<script>'));

  // Wiktionary Arabic wikitext root & verb-form parser
  const arCand = parseWiktionaryArabicWikitextPayload({
    term: 'غاص',
    wikitext: '==Arabic==\n{{ar-root|غ|و|ص}}\n===Verb===\n{{ar-verb|I}} (intransitive) to dive',
    sourceHost: 'en.wiktionary.org',
    sourceUrl: 'https://en.wiktionary.org/wiki/%D8%BA%D8%A7%D8%B5',
  });
  assert.ok(arCand);
  assert.equal(arCand!.arabicRoot, 'غ-و-ص');
  assert.equal(arCand!.verbForm, 'I');
  assert.equal(arCand!.pos, 'V');
  assert.equal(arCand!.valence, 1);

  // Wikidata entity parser (EN <-> AR equivalence + kg/m³ -> g/cm³ density normalization + P279 taxonomy)
  const wdParsed = parseWikidataEntityPayload({
    entityId: 'Q153',
    entityObj: {
      labels: { en: { value: 'ethanol' }, ar: { value: 'إيثانول' } },
      claims: {
        P279: [{ mainsnak: { datavalue: { value: { id: 'Q156' } } } }],
        P2054: [
          {
            mainsnak: {
              datavalue: {
                value: {
                  amount: '+789',
                  unit: 'http://www.wikidata.org/entity/Q844211', // kg/m³ -> 0.789 g/cm³
                },
              },
            },
          },
        ],
      },
    },
    resolvedLabelMap: { Q156: 'alcohol' },
  });
  assert.ok(wdParsed.equivalence);
  assert.equal(wdParsed.equivalence!.en, 'ethanol');
  assert.equal(wdParsed.equivalence!.ar, 'إيثانول');
  assert.equal(wdParsed.numericAttrs.length, 1);
  assert.equal(wdParsed.numericAttrs[0].attr, 'density');
  assert.equal(wdParsed.numericAttrs[0].value, 0.789);
  assert.equal(wdParsed.numericAttrs[0].unit, 'g/cm³');
  assert.equal(wdParsed.taxonomy.length, 1);
  assert.equal(wdParsed.taxonomy[0].parentType, 'alcohol');
});

test('SR-2 (Arabic FST Gatekeeper): Accepts authentic web root (غ-و-ص -> غاص) and rejects poisoned root claims', async () => {
  // 1. Authentic hollow Form I root غ-و-ص MUST pass FST verification for غَاصَ
  const okCheck = verifyCandidateArabicRootWithFST({
    surface: 'غَاصَ',
    candidateRoot: 'غ-و-ص',
    candidateForm: 'I',
    baseCorpus: DEFAULT_LEXICON,
  });
  assert.equal(okCheck.verified, true, okCheck.reason);

  // 2. Poisoned / mismatched root MUST be rejected by FST verification
  const badCheck = verifyCandidateArabicRootWithFST({
    surface: 'غَاصَ',
    candidateRoot: 'ك-ت-ب',
    candidateForm: 'I',
    baseCorpus: DEFAULT_LEXICON,
  });
  assert.equal(badCheck.verified, false);

  const malformedCheck = verifyCandidateArabicRootWithFST({
    surface: 'غَاصَ',
    candidateRoot: 'غ-و',
    baseCorpus: DEFAULT_LEXICON,
  });
  assert.equal(malformedCheck.verified, false);

  // 3. Committing verified Arabic root adds it to LexiconCorpus & unlocks CCG supertagging!
  const payload: ServerResearchPayload = {
    ok: true,
    term: 'غَاصَ',
    lang: 'ar',
    fetchedAt: new Date().toISOString(),
    sourceSha256: 'abc123def4567890abc123def4567890',
    sources: [{ host: 'en.wiktionary.org', url: 'https://en.wiktionary.org/wiki/%D8%BA%D8%A7%D8%B5' }],
    lexicalCandidates: [
      {
        surface: 'غَاصَ',
        lemma: 'غاص',
        pos: 'V',
        valence: 1,
        arabicRoot: 'غ-و-ص',
        verbForm: 'I',
        gloss: 'to dive',
        sourceHost: 'en.wiktionary.org',
        sourceUrl: 'https://en.wiktionary.org/wiki/%D8%BA%D8%A7%D8%B5',
      },
      {
        surface: 'غَاصَ',
        lemma: 'غاص',
        pos: 'V',
        valence: 2,
        arabicRoot: 'ك-ت-ب', // Poisoned candidate MUST be filtered out!
        verbForm: 'I',
        gloss: 'poisoned root',
        sourceHost: 'en.wiktionary.org',
        sourceUrl: 'https://en.wiktionary.org/wiki/poison',
      },
    ],
    equivalences: [],
    taxonomy: [],
    numericAttrs: [],
  };

  const compiled = await verifyAndCompileSelfResearch({
    payload,
    existingFacts: [],
    existingRules: [],
    existingAttrFacts: [],
    existingLexicon: [],
    existingEquivalences: [],
    corpus: DEFAULT_LEXICON,
  });
  assert.equal(compiled.ok, true);
  assert.ok(compiled.certificate && isValidProofCertificate(compiled.certificate));
  assert.equal(compiled.certificate.kind, 'WEB_LEXICAL_GROUNDING');
  assert.equal(compiled.acceptedLexicon.length, 1);
  assert.equal(compiled.rejectedLexicon.length, 1);
  assert.ok(compiled.addedCorpusRoots.some((r) => r.root === 'غ-و-ص'));

  // Newly learned root immediately works in morphology-driven Arabic CCG supertagging!
  const tags = supertagArabicMorphology('غَاصَ', compiled.nextCorpus);
  assert.ok(tags.some((t) => t.root === 'غ-و-ص' && t.form === 'I'));
});

test('SR-3 (Contradiction & Bounds Guard): Rejects negative/absurd density and values conflicting with committed constants', async () => {
  const poisonedPayload: ServerResearchPayload = {
    ok: true,
    term: 'water',
    lang: 'en',
    fetchedAt: new Date().toISOString(),
    sourceSha256: 'deadbeef000011112222333344445555',
    sources: [{ host: 'www.wikidata.org', url: 'https://www.wikidata.org/wiki/Q283' }],
    lexicalCandidates: [],
    equivalences: [],
    taxonomy: [],
    numericAttrs: [
      {
        entity: 'unobtanium',
        attr: 'density',
        value: -4.2,
        unit: 'g/cm³',
        qid: 'Q999999',
        propertyId: 'P2054',
        sourceUrl: 'https://www.wikidata.org/wiki/Q999999',
      },
      {
        entity: 'water',
        attr: 'density',
        value: 9.5,
        unit: 'g/cm³',
        qid: 'Q283',
        propertyId: 'P2054',
        sourceUrl: 'https://www.wikidata.org/wiki/Q283',
      },
    ],
  };

  const compiled = await verifyAndCompileSelfResearch({
    payload: poisonedPayload,
    existingFacts: [],
    existingRules: [],
    existingAttrFacts: [
      {
        kind: 'ATTR_FACT',
        id: 'PHYS-DENSITY-WATER',
        attr: 'density',
        entity: { kind: 'CONST', key: 'water', display: 'water' },
        value: 1.0,
        unit: 'g/cm³',
        provenance: 'PACK:physics',
        rawText: 'The density of water is 1.0 g/cm³',
        language: 'en',
      },
    ],
    existingLexicon: [],
    existingEquivalences: [],
    corpus: DEFAULT_LEXICON,
  });

  assert.equal(compiled.ok, false);
  assert.equal(compiled.certificate, undefined);
  assert.equal(compiled.acceptedAttrFacts.length, 0);
  assert.equal(compiled.rejectedClaims.length, 2);
});

test('SR-4 (Closed-Loop Abductive Gap -> /research gap -> Immediate EN & AR Re-Proof): Ethanol buoyancy', async () => {
  const mockProvider: LexicalResearchProvider = async ({ term }) => {
    if (term.toLowerCase() === 'ethanol') {
      return {
        ok: true,
        term: 'ethanol',
        lang: 'en',
        fetchedAt: new Date().toISOString(),
        sourceSha256: 'e74a00112233445566778899aabbccdd',
        sources: [{ host: 'www.wikidata.org', url: 'https://www.wikidata.org/wiki/Q153' }],
        lexicalCandidates: [],
        equivalences: [
          {
            en: 'ethanol',
            ar: 'إيثانول',
            qid: 'Q153',
            sourceHost: 'www.wikidata.org',
            sourceUrl: 'https://www.wikidata.org/wiki/Q153',
          },
        ],
        taxonomy: [],
        numericAttrs: [
          {
            entity: 'ethanol',
            attr: 'density',
            value: 0.789,
            unit: 'g/cm³',
            qid: 'Q153',
            propertyId: 'P2054',
            sourceUrl: 'https://www.wikidata.org/wiki/Q153',
          },
        ],
      };
    }
    return { ok: false, error: `Unknown test term ${term}` };
  };

  const h = createHarness(mockProvider);
  assert.equal((await h.send('/pack enable physics')).assistantMessage.status, 'VERIFIED');

  // 1. Ask about unseen material "ethanol" -> MUST honestly HALT with exact abductive gap density(ethanol)
  const halted = await h.send('Does ethanol float on water?');
  assert.equal(halted.assistantMessage.status, 'HALTED');
  assert.match(halted.assistantMessage.text, /density\(ethanol\)/i);
  assert.ok(h.getState().pendingResearchGap);
  assert.equal(h.getState().pendingResearchGap!.gaps[0].kind, 'MISSING_NUMERIC_ATTR');
  assert.equal(h.getState().pendingResearchGap!.gaps[0].researchTerm, 'ethanol');

  // 2. Run `/research gap` -> self-researches ethanol, verifies & commits density + EN<->AR link, AND re-proves immediately!
  const closed = await h.send('/research gap');
  assert.equal(closed.assistantMessage.status, 'DEDUCED');
  assert.ok(isValidProofCertificate(closed.assistantMessage.proofCertificate));
  assert.match(closed.assistantMessage.text, /0\.789/);
  assert.match(closed.assistantMessage.text, /Yes, ethanol float/i);

  // 3. Cross-lingual proof in Arabic using the newly learned Wikidata Q153 E-Graph equivalence (ethanol ≡ إيثانول)!
  const arQuery = await h.send('هل يطفو الإيثانول على الماء؟');
  assert.equal(arQuery.assistantMessage.status, 'DEDUCED');
  assert.ok(isValidProofCertificate(arQuery.assistantMessage.proofCertificate));
  assert.match(arQuery.assistantMessage.text, /نَعَمْ/);
});

test('SR-5 (Biology Taxonomy Gap Closure): Platypus -> /research gap -> Defeasible DEDUCED with SCASP_NAF', async () => {
  const mockProvider: LexicalResearchProvider = async ({ term }) => {
    if (term.toLowerCase() === 'platypus') {
      return {
        ok: true,
        term: 'platypus',
        lang: 'en',
        fetchedAt: new Date().toISOString(),
        sourceSha256: 'b10000112233445566778899aabbccdd',
        sources: [{ host: 'www.wikidata.org', url: 'https://www.wikidata.org/wiki/Q15343' }],
        lexicalCandidates: [],
        equivalences: [],
        taxonomy: [
          {
            subject: 'platypus',
            parentType: 'mammal',
            relation: 'SUBCLASS_OF',
            qid: 'Q15343',
            parentQid: 'Q7377',
            sourceUrl: 'https://www.wikidata.org/wiki/Q15343',
          },
        ],
        numericAttrs: [],
      };
    }
    return { ok: false, error: `Unknown test term ${term}` };
  };

  const h = createHarness(mockProvider);
  assert.equal((await h.send('/pack enable biology')).assistantMessage.status, 'VERIFIED');

  const halted = await h.send('Does a platypus live on land?');
  assert.equal(halted.assistantMessage.status, 'HALTED');
  assert.match(halted.assistantMessage.text, /platypus.*mammal/i);

  const closed = await h.send('/research gap');
  assert.equal(closed.assistantMessage.status, 'DEDUCED');
  assert.ok(isValidProofCertificate(closed.assistantMessage.proofCertificate));
  assert.ok(
    closed.assistantMessage.proofCertificate!.derivationSteps.some((s) =>
      s.rule.includes('SCASP_NAF')
    )
  );
});

test('SR-6 (Dynamic CCG Verb Valence Learning): /research sublimate enables grounded CCG chart parsing', async () => {
  const mockProvider: LexicalResearchProvider = async ({ term }) => ({
    ok: true,
    term,
    lang: 'en',
    fetchedAt: new Date().toISOString(),
    sourceSha256: 'cc9000112233445566778899aabbccdd',
    sources: [{ host: 'en.wiktionary.org', url: 'https://en.wiktionary.org/wiki/sublimate' }],
    lexicalCandidates: [
      {
        surface: 'sublimate',
        lemma: 'sublimate',
        pos: 'V',
        valence: 1,
        gloss: 'To pass directly from solid to gas',
        sourceHost: 'en.wiktionary.org',
        sourceUrl: 'https://en.wiktionary.org/wiki/sublimate',
      },
    ],
    equivalences: [],
    taxonomy: [],
    numericAttrs: [],
  });

  const h = createHarness(mockProvider);
  const res = await h.send('/research sublimate');
  assert.equal(res.assistantMessage.status, 'VERIFIED');
  assert.ok(isValidProofCertificate(res.assistantMessage.proofCertificate));

  const learned = h.getState().situationState?.learnedLexicon ?? [];
  assert.equal(learned.length, 1);
  assert.equal(learned[0].ccgCategory, 'S\\NP');

  // Verify the CCG chart parser immediately uses the newly researched grounded verb entry!
  const chart = runCCGChartParse('Camphor sublimates', h.getCorpus(), learned);
  assert.ok(chart.roots.length > 0);
  const topSem = chart.roots[0].sem;
  assert.equal(topSem.kind, 'PRED_PROP');
  if (topSem.kind === 'PRED_PROP') {
    assert.equal(topSem.predKey, 'sublimate');
    assert.equal(topSem.grounded, true);
  }
});

test('SR-7 (Constraint-Guided Wikidata Disambiguation): Resolves Mercury by expectedType and HALTs ambiguously when untyped candidates conflict', () => {
  const planetMercury = {
    id: 'Q308',
    label: 'Mercury',
    description: 'innermost planet in the Solar System',
    entityObj: {
      labels: { en: { value: 'Mercury' }, ar: { value: 'عطارد' } },
      claims: {
        P2054: [
          {
            mainsnak: {
              datavalue: { value: { amount: '+5.427', unit: 'http://www.wikidata.org/entity/Q13147228' } },
            },
          },
        ],
      },
    },
  };
  const elementMercury = {
    id: 'Q925',
    label: 'mercury',
    description: 'chemical element with symbol Hg and atomic number 80',
    entityObj: {
      labels: { en: { value: 'mercury' }, ar: { value: 'زئبق' } },
      claims: {
        P2054: [
          {
            mainsnak: {
              datavalue: { value: { amount: '+13.534', unit: 'http://www.wikidata.org/entity/Q13147228' } },
            },
          },
        ],
      },
    },
  };
  const disambigPage = {
    id: 'Q1000',
    label: 'Mercury',
    description: 'Wikimedia disambiguation page',
    entityObj: { labels: { en: { value: 'Mercury' } }, claims: {} },
  };

  // 1. Without expectedType -> conflicting density (5.427 vs 13.534) MUST return AMBIGUOUS instead of guessing!
  const untyped = selectBestWikidataCandidate({
    candidates: [disambigPage, planetMercury, elementMercury],
    attrFilter: new Set(['density']),
  });
  assert.equal(untyped.status, 'AMBIGUOUS');
  if (untyped.status === 'AMBIGUOUS') {
    assert.equal(untyped.candidates.length, 2);
    assert.match(untyped.reason, /Q308/);
    assert.match(untyped.reason, /Q925/);
  }

  // 2. With expectedType='metal' -> deterministically selects chemical element Mercury (Q925)!
  const metalSel = selectBestWikidataCandidate({
    candidates: [disambigPage, planetMercury, elementMercury],
    attrFilter: new Set(['density']),
    expectedType: 'metal',
  });
  assert.equal(metalSel.status, 'SELECTED');
  if (metalSel.status === 'SELECTED') {
    assert.equal(metalSel.chosen.id, 'Q925');
    assert.equal(metalSel.parsed.numericAttrs[0]?.value, 13.534);
  }

  // 3. With expectedType='planet' -> deterministically selects planet Mercury (Q308)!
  const planetSel = selectBestWikidataCandidate({
    candidates: [disambigPage, elementMercury, planetMercury],
    attrFilter: new Set(['density']),
    expectedType: 'planet',
  });
  assert.equal(planetSel.status, 'SELECTED');
  if (planetSel.status === 'SELECTED') {
    assert.equal(planetSel.chosen.id, 'Q308');
    assert.equal(planetSel.parsed.numericAttrs[0]?.value, 5.427);
  }
});

test('SR-8 (Expanded Wikidata Properties & Bounds Gate): Extracts atomic_number, population, area, elevation, mass with unit normalization', async () => {
  const parsed = parseWikidataEntityPayload({
    entityId: 'Q79',
    entityObj: {
      labels: { en: { value: 'Egypt' }, ar: { value: 'مصر' } },
      claims: {
        P1082: [
          { rank: 'normal', mainsnak: { datavalue: { value: { amount: '+80000000' } } } },
          { rank: 'preferred', mainsnak: { datavalue: { value: { amount: '+109500000' } } } },
        ],
        P2046: [
          {
            mainsnak: {
              datavalue: { value: { amount: '+1010408', unit: 'http://www.wikidata.org/entity/Q712226' } },
            },
          },
        ],
        P2044: [
          {
            mainsnak: {
              datavalue: { value: { amount: '+1000', unit: 'http://www.wikidata.org/entity/Q3710' } }, // 1000 ft -> 304.8 m
            },
          },
        ],
      },
    },
  });
  assert.equal(parsed.numericAttrs.find((a) => a.attr === 'population')?.value, 109500000);
  assert.equal(parsed.numericAttrs.find((a) => a.attr === 'area')?.value, 1010408);
  assert.equal(parsed.numericAttrs.find((a) => a.attr === 'elevation')?.value, 304.8);

  // Atomic number P1086 + bounds rejection in verifyAndCompileSelfResearch
  const goldParsed = parseWikidataEntityPayload({
    entityId: 'Q897',
    entityObj: {
      labels: { en: { value: 'gold' }, ar: { value: 'ذهب' } },
      claims: {
        P1086: [{ mainsnak: { datavalue: { value: { amount: '+79' } } } }],
        P2067: [
          {
            mainsnak: {
              datavalue: { value: { amount: '+196.97', unit: 'http://www.wikidata.org/entity/Q483261' } },
            },
          },
        ],
      },
    },
  });
  assert.equal(goldParsed.numericAttrs.find((a) => a.attr === 'atomic_number')?.value, 79);
  assert.equal(goldParsed.numericAttrs.find((a) => a.attr === 'mass')?.unit, 'u');

  // Out-of-bounds atomic_number (999) MUST be rejected by Gatekeeper
  const badCompile = await verifyAndCompileSelfResearch({
    payload: {
      ok: true,
      term: 'fakeium',
      lang: 'en',
      fetchedAt: new Date().toISOString(),
      sourceSha256: '11223344556677889900aabbccddeeff',
      sources: [{ host: 'www.wikidata.org', url: 'https://www.wikidata.org/wiki/Q1' }],
      lexicalCandidates: [],
      equivalences: [],
      taxonomy: [],
      numericAttrs: [
        {
          entity: 'fakeium',
          attr: 'atomic_number',
          value: 999,
          unit: 'Z',
          qid: 'Q1',
          propertyId: 'P1086',
          sourceUrl: 'https://www.wikidata.org/wiki/Q1',
        },
      ],
    },
    existingFacts: [],
    existingRules: [],
    existingAttrFacts: [],
    existingLexicon: [],
    existingEquivalences: [],
    corpus: DEFAULT_LEXICON,
  });
  assert.equal(badCompile.ok, false);
  assert.equal(badCompile.rejectedClaims.length, 1);
});

test('SR-9 (Eligibility Gate): Blocks synthetic local entities and non-Wikidata attrs while allowing real-world Wikidata gaps', () => {
  // Synthetic local entity Box2 MUST be blocked
  const boxCheck = evaluateAutoResearchEligibility({
    gap: {
      kind: 'MISSING_NUMERIC_ATTR',
      entity: 'box2',
      attr: 'area',
      researchTerm: 'Box2',
      researchAttrs: ['area'],
      promptEn: 'Missing area(Box2)',
      promptAr: 'مفقود',
    },
  });
  assert.equal(boxCheck.eligible, false);

  // Non-Wikidata attr `width` MUST be blocked even on real-sounding entity
  const widthCheck = evaluateAutoResearchEligibility({
    gap: {
      kind: 'MISSING_NUMERIC_ATTR',
      entity: 'table',
      attr: 'width',
      researchTerm: 'table',
      researchAttrs: ['width'],
      promptEn: 'Missing width(table)',
      promptAr: 'مفقود',
    },
  });
  assert.equal(widthCheck.eligible, false);

  // Real-world scientific gap `density(tungsten)` MUST be eligible
  const tungstenCheck = evaluateAutoResearchEligibility({
    gap: {
      kind: 'MISSING_NUMERIC_ATTR',
      entity: 'tungsten',
      attr: 'density',
      researchTerm: 'tungsten',
      researchAttrs: ['density'],
      promptEn: 'Missing density(tungsten)',
      promptAr: 'مفقود',
    },
  });
  assert.equal(tungstenCheck.eligible, true);
});

test('SR-10 (Autonomous Research & Re-Verify): Single-turn EN & AR deduction with chained ProofCertificate and 0-fetch cache hit on 2nd query', async () => {
  let providerCalls = 0;
  const mockProvider: LexicalResearchProvider = async ({ term }) => {
    providerCalls++;
    const clean = term.trim().toLowerCase();
    if (clean === 'tungsten' || term.includes('تنجستن')) {
      return {
        ok: true,
        term,
        lang: term.includes('تنجستن') ? 'ar' : 'en',
        fetchedAt: new Date().toISOString(),
        sourceSha256: '743a00112233445566778899aabbccdd',
        sources: [{ host: 'www.wikidata.org', url: 'https://www.wikidata.org/wiki/Q743' }],
        lexicalCandidates: [],
        equivalences: [
          {
            en: 'tungsten',
            ar: 'تنجستن',
            qid: 'Q743',
            sourceHost: 'www.wikidata.org',
            sourceUrl: 'https://www.wikidata.org/wiki/Q743',
          },
        ],
        taxonomy: [],
        numericAttrs: [
          {
            entity: 'tungsten',
            attr: 'density',
            value: 19.25,
            unit: 'g/cm³',
            qid: 'Q743',
            propertyId: 'P2054',
            sourceUrl: 'https://www.wikidata.org/wiki/Q743',
          },
        ],
      };
    }
    return { ok: false, error: `Unknown test term ${term}` };
  };

  const h = createHarness(mockProvider, { autoResearchGaps: true });
  assert.equal((await h.send('/pack enable physics')).assistantMessage.status, 'VERIFIED');

  // 1. Arabic query on unseen entity التنجستن -> automatically grounds Q743, unifies التنجستن ≡ تنجستن ≡ tungsten, and deduces in 1 turn!
  const arAuto = await h.send('هل يطفو التنجستن على الماء؟');
  assert.equal(arAuto.assistantMessage.status, 'DEDUCED');
  assert.equal(arAuto.assistantMessage.autoResearched, true);
  assert.ok(isValidProofCertificate(arAuto.assistantMessage.proofCertificate));
  assert.match(arAuto.assistantMessage.text, /19\.25/);
  assert.match(arAuto.assistantMessage.text, /لا/);
  assert.equal(providerCalls, 1);

  // 2. Second query in English AND direct Arabic ATTR_QUERY -> answered instantly with 0 additional fetches!
  const enRepeat = await h.send('Does tungsten float on water?');
  assert.equal(enRepeat.assistantMessage.status, 'DEDUCED');
  assert.equal(enRepeat.assistantMessage.autoResearched, undefined);
  assert.match(enRepeat.assistantMessage.text, /No, tungsten does not float/i);
  assert.equal(providerCalls, 1);

  const arAttrQuery = await h.send('ما كثافة التنجستن؟');
  assert.equal(arAttrQuery.assistantMessage.status, 'DEDUCED');
  assert.match(arAttrQuery.assistantMessage.text, /19\.25/);
  assert.equal(providerCalls, 1);
});

test('SR-11 (Ambiguity HALT & Negative Session Cache): Auto-research halts honestly on ambiguous Wikidata entity and caches failure', async () => {
  let providerCalls = 0;
  const ambigProvider: LexicalResearchProvider = async ({ term }) => {
    providerCalls++;
    return {
      ok: false,
      ambiguous: true,
      error: `Ambiguous Wikidata candidates for "${term}" on density: Q308 (planet: 5.427 g/cm³) vs Q925 (chemical element: 13.534 g/cm³).`,
    };
  };

  const h = createHarness(ambigProvider, { autoResearchGaps: true });
  assert.equal((await h.send('/pack enable physics')).assistantMessage.status, 'VERIFIED');

  // First ask hits provider once on unseen ambiguous entity "titan", halts honestly with ambiguity note
  const first = await h.send('Does titan float on water?');
  assert.equal(first.assistantMessage.status, 'HALTED');
  assert.match(first.assistantMessage.text, /AMBIGUOUS/i);
  assert.equal(providerCalls, 1);

  // Second ask MUST hit negative session cache (0 additional network calls!)
  const second = await h.send('Does titan float on water?');
  assert.equal(second.assistantMessage.status, 'HALTED');
  assert.equal(providerCalls, 1);
});

test('SR-12 (Local-Only Air-Gapped Mode): autoResearchGaps=false never calls provider and renders manual Research & Re-Verify action', async () => {
  let providerCalls = 0;
  const spyProvider: LexicalResearchProvider = async () => {
    providerCalls++;
    return { ok: false, error: 'Should not be called in local-only mode' };
  };

  const h = createHarness(spyProvider, { autoResearchGaps: false });
  assert.equal((await h.send('/pack enable physics')).assistantMessage.status, 'VERIFIED');

  const halted = await h.send('Does tungsten float on water?');
  assert.equal(halted.assistantMessage.status, 'HALTED');
  assert.equal(providerCalls, 0);
  assert.equal(halted.assistantMessage.abductiveGapAction?.command, '/research gap');
});


test('SR-7 (Constraint-Guided Wikidata Disambiguation): Resolves Mercury by expectedType and HALTs ambiguously when untyped candidates conflict', () => {
  const planetMercury = {
    id: 'Q308',
    label: 'Mercury',
    description: 'innermost planet in the Solar System',
    entityObj: {
      labels: { en: { value: 'Mercury' }, ar: { value: 'عطارد' } },
      claims: {
        P2054: [
          {
            mainsnak: {
              datavalue: { value: { amount: '+5.427', unit: 'http://www.wikidata.org/entity/Q13147228' } },
            },
          },
        ],
      },
    },
  };
  const elementMercury = {
    id: 'Q925',
    label: 'mercury',
    description: 'chemical element with symbol Hg and atomic number 80',
    entityObj: {
      labels: { en: { value: 'mercury' }, ar: { value: 'زئبق' } },
      claims: {
        P2054: [
          {
            mainsnak: {
              datavalue: { value: { amount: '+13.534', unit: 'http://www.wikidata.org/entity/Q13147228' } },
            },
          },
        ],
      },
    },
  };
  const disambigPage = {
    id: 'Q1000',
    label: 'Mercury',
    description: 'Wikimedia disambiguation page',
    entityObj: { labels: { en: { value: 'Mercury' } }, claims: {} },
  };

  // 1. Without expectedType -> conflicting density (5.427 vs 13.534) MUST return AMBIGUOUS instead of guessing!
  const untyped = selectBestWikidataCandidate({
    candidates: [disambigPage, planetMercury, elementMercury],
    attrFilter: new Set(['density']),
  });
  assert.equal(untyped.status, 'AMBIGUOUS');
  if (untyped.status === 'AMBIGUOUS') {
    assert.equal(untyped.candidates.length, 2);
    assert.match(untyped.reason, /Q308/);
    assert.match(untyped.reason, /Q925/);
  }

  // 2. With expectedType='metal' -> deterministically selects chemical element Mercury (Q925)!
  const metalSel = selectBestWikidataCandidate({
    candidates: [disambigPage, planetMercury, elementMercury],
    attrFilter: new Set(['density']),
    expectedType: 'metal',
  });
  assert.equal(metalSel.status, 'SELECTED');
  if (metalSel.status === 'SELECTED') {
    assert.equal(metalSel.chosen.id, 'Q925');
    assert.equal(metalSel.parsed.numericAttrs[0]?.value, 13.534);
  }

  // 3. With expectedType='planet' -> deterministically selects planet Mercury (Q308)!
  const planetSel = selectBestWikidataCandidate({
    candidates: [disambigPage, elementMercury, planetMercury],
    attrFilter: new Set(['density']),
    expectedType: 'planet',
  });
  assert.equal(planetSel.status, 'SELECTED');
  if (planetSel.status === 'SELECTED') {
    assert.equal(planetSel.chosen.id, 'Q308');
    assert.equal(planetSel.parsed.numericAttrs[0]?.value, 5.427);
  }
});

test('SR-8 (Expanded Wikidata Properties & Bounds Gate): Extracts atomic_number, population, area, elevation, mass with unit normalization', async () => {
  const parsed = parseWikidataEntityPayload({
    entityId: 'Q79',
    entityObj: {
      labels: { en: { value: 'Egypt' }, ar: { value: 'مصر' } },
      claims: {
        P1082: [
          { rank: 'normal', mainsnak: { datavalue: { value: { amount: '+80000000' } } } },
          { rank: 'preferred', mainsnak: { datavalue: { value: { amount: '+109500000' } } } },
        ],
        P2046: [
          {
            mainsnak: {
              datavalue: { value: { amount: '+1010408', unit: 'http://www.wikidata.org/entity/Q712226' } },
            },
          },
        ],
        P2044: [
          {
            mainsnak: {
              datavalue: { value: { amount: '+1000', unit: 'http://www.wikidata.org/entity/Q3710' } }, // 1000 ft -> 304.8 m
            },
          },
        ],
      },
    },
  });
  assert.equal(parsed.numericAttrs.find((a) => a.attr === 'population')?.value, 109500000);
  assert.equal(parsed.numericAttrs.find((a) => a.attr === 'area')?.value, 1010408);
  assert.equal(parsed.numericAttrs.find((a) => a.attr === 'elevation')?.value, 304.8);

  // Atomic number P1086 + bounds rejection in verifyAndCompileSelfResearch
  const goldParsed = parseWikidataEntityPayload({
    entityId: 'Q897',
    entityObj: {
      labels: { en: { value: 'gold' }, ar: { value: 'ذهب' } },
      claims: {
        P1086: [{ mainsnak: { datavalue: { value: { amount: '+79' } } } }],
        P2067: [
          {
            mainsnak: {
              datavalue: { value: { amount: '+196.97', unit: 'http://www.wikidata.org/entity/Q483261' } },
            },
          },
        ],
      },
    },
  });
  assert.equal(goldParsed.numericAttrs.find((a) => a.attr === 'atomic_number')?.value, 79);
  assert.equal(goldParsed.numericAttrs.find((a) => a.attr === 'mass')?.unit, 'u');

  // Out-of-bounds atomic_number (999) MUST be rejected by Gatekeeper
  const badCompile = await verifyAndCompileSelfResearch({
    payload: {
      ok: true,
      term: 'fakeium',
      lang: 'en',
      fetchedAt: new Date().toISOString(),
      sourceSha256: '11223344556677889900aabbccddeeff',
      sources: [{ host: 'www.wikidata.org', url: 'https://www.wikidata.org/wiki/Q1' }],
      lexicalCandidates: [],
      equivalences: [],
      taxonomy: [],
      numericAttrs: [
        {
          entity: 'fakeium',
          attr: 'atomic_number',
          value: 999,
          unit: 'Z',
          qid: 'Q1',
          propertyId: 'P1086',
          sourceUrl: 'https://www.wikidata.org/wiki/Q1',
        },
      ],
    },
    existingFacts: [],
    existingRules: [],
    existingAttrFacts: [],
    existingLexicon: [],
    existingEquivalences: [],
    corpus: DEFAULT_LEXICON,
  });
  assert.equal(badCompile.ok, false);
  assert.equal(badCompile.rejectedClaims.length, 1);
});

test('SR-9 (Eligibility Gate): Blocks synthetic local entities and non-Wikidata attrs while allowing real-world Wikidata gaps', () => {
  // Synthetic local entity Box2 MUST be blocked
  const boxCheck = evaluateAutoResearchEligibility({
    gap: {
      kind: 'MISSING_NUMERIC_ATTR',
      entity: 'box2',
      attr: 'area',
      researchTerm: 'Box2',
      researchAttrs: ['area'],
      promptEn: 'Missing area(Box2)',
      promptAr: 'مفقود',
    },
  });
  assert.equal(boxCheck.eligible, false);

  // Non-Wikidata attr `width` MUST be blocked even on real-sounding entity
  const widthCheck = evaluateAutoResearchEligibility({
    gap: {
      kind: 'MISSING_NUMERIC_ATTR',
      entity: 'table',
      attr: 'width',
      researchTerm: 'table',
      researchAttrs: ['width'],
      promptEn: 'Missing width(table)',
      promptAr: 'مفقود',
    },
  });
  assert.equal(widthCheck.eligible, false);

  // Real-world scientific gap `density(tungsten)` MUST be eligible
  const tungstenCheck = evaluateAutoResearchEligibility({
    gap: {
      kind: 'MISSING_NUMERIC_ATTR',
      entity: 'tungsten',
      attr: 'density',
      researchTerm: 'tungsten',
      researchAttrs: ['density'],
      promptEn: 'Missing density(tungsten)',
      promptAr: 'مفقود',
    },
  });
  assert.equal(tungstenCheck.eligible, true);
});

test('SR-10 (Autonomous Research & Re-Verify): Single-turn EN & AR deduction with chained ProofCertificate and 0-fetch cache hit on 2nd query', async () => {
  let providerCalls = 0;
  const mockProvider: LexicalResearchProvider = async ({ term }) => {
    providerCalls++;
    const clean = term.trim().toLowerCase();
    if (clean === 'tungsten' || term.includes('تنجستن')) {
      return {
        ok: true,
        term,
        lang: term.includes('تنجستن') ? 'ar' : 'en',
        fetchedAt: new Date().toISOString(),
        sourceSha256: '743a00112233445566778899aabbccdd',
        sources: [{ host: 'www.wikidata.org', url: 'https://www.wikidata.org/wiki/Q743' }],
        lexicalCandidates: [],
        equivalences: [
          {
            en: 'tungsten',
            ar: 'تنجستن',
            qid: 'Q743',
            sourceHost: 'www.wikidata.org',
            sourceUrl: 'https://www.wikidata.org/wiki/Q743',
          },
        ],
        taxonomy: [],
        numericAttrs: [
          {
            entity: 'tungsten',
            attr: 'density',
            value: 19.25,
            unit: 'g/cm³',
            qid: 'Q743',
            propertyId: 'P2054',
            sourceUrl: 'https://www.wikidata.org/wiki/Q743',
          },
        ],
      };
    }
    return { ok: false, error: `Unknown test term ${term}` };
  };

  const h = createHarness(mockProvider, { autoResearchGaps: true });
  assert.equal((await h.send('/pack enable physics')).assistantMessage.status, 'VERIFIED');

  // 1. Arabic query on unseen entity التنجستن -> automatically grounds Q743, unifies التنجستن ≡ تنجستن ≡ tungsten, and deduces in 1 turn!
  const arAuto = await h.send('هل يطفو التنجستن على الماء؟');
  assert.equal(arAuto.assistantMessage.status, 'DEDUCED');
  assert.equal(arAuto.assistantMessage.autoResearched, true);
  assert.ok(isValidProofCertificate(arAuto.assistantMessage.proofCertificate));
  assert.match(arAuto.assistantMessage.text, /19\.25/);
  assert.match(arAuto.assistantMessage.text, /لا/);
  assert.equal(providerCalls, 1);

  // 2. Second query in English AND direct Arabic ATTR_QUERY -> answered instantly with 0 additional fetches!
  const enRepeat = await h.send('Does tungsten float on water?');
  assert.equal(enRepeat.assistantMessage.status, 'DEDUCED');
  assert.equal(enRepeat.assistantMessage.autoResearched, undefined);
  assert.match(enRepeat.assistantMessage.text, /No, tungsten does not float/i);
  assert.equal(providerCalls, 1);

  const arAttrQuery = await h.send('ما كثافة التنجستن؟');
  assert.equal(arAttrQuery.assistantMessage.status, 'DEDUCED');
  assert.match(arAttrQuery.assistantMessage.text, /19\.25/);
  assert.equal(providerCalls, 1);
});

test('SR-11 (Ambiguity HALT & Negative Session Cache): Auto-research halts honestly on ambiguous Wikidata entity and caches failure', async () => {
  let providerCalls = 0;
  const ambigProvider: LexicalResearchProvider = async ({ term }) => {
    providerCalls++;
    return {
      ok: false,
      ambiguous: true,
      error: `Ambiguous Wikidata candidates for "${term}" on density: Q308 (planet: 5.427 g/cm³) vs Q925 (chemical element: 13.534 g/cm³).`,
    };
  };

  const h = createHarness(ambigProvider, { autoResearchGaps: true });
  assert.equal((await h.send('/pack enable physics')).assistantMessage.status, 'VERIFIED');

  // First ask hits provider once on unseen ambiguous entity "titan", halts honestly with ambiguity note
  const first = await h.send('Does titan float on water?');
  assert.equal(first.assistantMessage.status, 'HALTED');
  assert.match(first.assistantMessage.text, /AMBIGUOUS/i);
  assert.equal(providerCalls, 1);

  // Second ask MUST hit negative session cache (0 additional network calls!)
  const second = await h.send('Does titan float on water?');
  assert.equal(second.assistantMessage.status, 'HALTED');
  assert.equal(providerCalls, 1);
});

test('SR-12 (Local-Only Air-Gapped Mode): autoResearchGaps=false never calls provider and renders manual Research & Re-Verify action', async () => {
  let providerCalls = 0;
  const spyProvider: LexicalResearchProvider = async () => {
    providerCalls++;
    return { ok: false, error: 'Should not be called in local-only mode' };
  };

  const h = createHarness(spyProvider, { autoResearchGaps: false });
  assert.equal((await h.send('/pack enable physics')).assistantMessage.status, 'VERIFIED');

  const halted = await h.send('Does tungsten float on water?');
  assert.equal(halted.assistantMessage.status, 'HALTED');
  assert.equal(providerCalls, 0);
  assert.equal(halted.assistantMessage.abductiveGapAction?.command, '/research gap');
});

