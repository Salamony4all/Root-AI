import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_LEXICON } from '../src/engine/lexicon';
import { DEFAULT_ARABIC_ONTOLOGY } from '../src/engine/arabicOntology';
import { DEFAULT_HORN_RULES } from '../src/engine/generalReasoner';
import { createInitialDiscourseState, processDialogueTurn } from '../src/engine/dialogue';
import { ProofCache } from '../src/engine/proof';
import { LexicalResearchProvider } from '../src/engine/selfResearch';
import {
  convertMassToGrams,
  convertTemperatureToCelsius,
  convertVolumeToCm3,
  evaluatePhysicalPhase,
  parseEntityCompareQueryIR,
  parseScientificComputeQueryIR,
} from '../src/engine/scientificReasoning';
import {
  performLexicalAndKnowledgeResearch,
  ServerResearchResponse,
} from '../src/server/lexicalResearchService';

const noopCommit = () => ({ updatedFacts: [] });

function makeMockProvider(
  calls: Array<{ term: string; attrs?: readonly string[]; expectedType?: string; qid?: string }>
): LexicalResearchProvider {
  return async ({ term, attrs, expectedType, qid }) => {
    calls.push({ term, attrs, expectedType, qid });
    const low = term.trim().toLowerCase();

    if (low === 'gold' || low === 'الذهب' || low === 'ذهب') {
      return {
        ok: true,
        term,
        lang: 'en',
        fetchedAt: '2026-12-15T00:00:00Z',
        sourceSha256: 'a'.repeat(64),
        sources: [{ host: 'www.wikidata.org', url: 'https://www.wikidata.org/wiki/Q897' }],
        lexicalCandidates: [],
        equivalences: [
          { en: 'gold', ar: 'ذهب', qid: 'Q897', sourceHost: 'www.wikidata.org', sourceUrl: 'https://www.wikidata.org/wiki/Q897' },
        ],
        taxonomy: [],
        numericAttrs: [
          {
            entity: 'gold',
            attr: 'density',
            value: 19.32,
            unit: 'g/cm³',
            qid: 'Q897',
            propertyId: 'P2054',
            sourceUrl: 'https://www.wikidata.org/wiki/Q897',
          },
          {
            entity: 'gold',
            attr: 'melting_point',
            value: 1064.18,
            unit: '°C',
            qid: 'Q897',
            propertyId: 'P2101',
            sourceUrl: 'https://www.wikidata.org/wiki/Q897',
          },
          {
            entity: 'gold',
            attr: 'boiling_point',
            value: 2970,
            unit: '°C',
            qid: 'Q897',
            propertyId: 'P2102',
            sourceUrl: 'https://www.wikidata.org/wiki/Q897',
          },
        ],
      };
    }

    if (low === 'tungsten' || low === 'التنجستن' || low === 'تنجستن') {
      return {
        ok: true,
        term,
        lang: 'en',
        fetchedAt: '2026-12-15T00:00:00Z',
        sourceSha256: 'b'.repeat(64),
        sources: [{ host: 'www.wikidata.org', url: 'https://www.wikidata.org/wiki/Q743' }],
        lexicalCandidates: [],
        equivalences: [
          { en: 'tungsten', ar: 'تنجستن', qid: 'Q743', sourceHost: 'www.wikidata.org', sourceUrl: 'https://www.wikidata.org/wiki/Q743' },
        ],
        taxonomy: [],
        numericAttrs: [
          {
            entity: 'tungsten',
            attr: 'density',
            value: 19.3,
            unit: 'g/cm³',
            qid: 'Q743',
            propertyId: 'P2054',
            sourceUrl: 'https://www.wikidata.org/wiki/Q743',
          },
        ],
      };
    }

    if (low === 'iron' || low === 'الحديد' || low === 'حديد') {
      return {
        ok: true,
        term,
        lang: 'en',
        fetchedAt: '2026-12-15T00:00:00Z',
        sourceSha256: 'c'.repeat(64),
        sources: [{ host: 'www.wikidata.org', url: 'https://www.wikidata.org/wiki/Q677' }],
        lexicalCandidates: [],
        equivalences: [
          { en: 'iron', ar: 'حديد', qid: 'Q677', sourceHost: 'www.wikidata.org', sourceUrl: 'https://www.wikidata.org/wiki/Q677' },
        ],
        taxonomy: [],
        numericAttrs: [
          {
            entity: 'iron',
            attr: 'density',
            value: 7.874,
            unit: 'g/cm³',
            qid: 'Q677',
            propertyId: 'P2054',
            sourceUrl: 'https://www.wikidata.org/wiki/Q677',
          },
          {
            entity: 'iron',
            attr: 'melting_point',
            value: 1538,
            unit: '°C',
            qid: 'Q677',
            propertyId: 'P2101',
            sourceUrl: 'https://www.wikidata.org/wiki/Q677',
          },
          {
            entity: 'iron',
            attr: 'boiling_point',
            value: 2862,
            unit: '°C',
            qid: 'Q677',
            propertyId: 'P2102',
            sourceUrl: 'https://www.wikidata.org/wiki/Q677',
          },
        ],
      };
    }

    if (low === 'ethanol') {
      return {
        ok: true,
        term,
        lang: 'en',
        fetchedAt: '2026-12-15T00:00:00Z',
        sourceSha256: 'd'.repeat(64),
        sources: [{ host: 'www.wikidata.org', url: 'https://www.wikidata.org/wiki/Q153' }],
        lexicalCandidates: [],
        equivalences: [
          { en: 'ethanol', ar: 'إيثانول', qid: 'Q153', sourceHost: 'www.wikidata.org', sourceUrl: 'https://www.wikidata.org/wiki/Q153' },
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

    if (low === 'egypt' || low === 'مصر') {
      return {
        ok: true,
        term,
        lang: 'en',
        fetchedAt: '2026-12-15T00:00:00Z',
        sourceSha256: 'e'.repeat(64),
        sources: [{ host: 'www.wikidata.org', url: 'https://www.wikidata.org/wiki/Q79' }],
        lexicalCandidates: [],
        equivalences: [
          { en: 'egypt', ar: 'مصر', qid: 'Q79', sourceHost: 'www.wikidata.org', sourceUrl: 'https://www.wikidata.org/wiki/Q79' },
        ],
        taxonomy: [],
        numericAttrs: [
          {
            entity: 'egypt',
            attr: 'population',
            value: 110000000,
            unit: 'people',
            qid: 'Q79',
            propertyId: 'P1082',
            sourceUrl: 'https://www.wikidata.org/wiki/Q79',
          },
          {
            entity: 'egypt',
            attr: 'area',
            value: 1000000,
            unit: 'km²',
            qid: 'Q79',
            propertyId: 'P2046',
            sourceUrl: 'https://www.wikidata.org/wiki/Q79',
          },
        ],
      };
    }

    if (low === 'mercury') {
      if (qid === 'Q925') {
        return {
          ok: true,
          term,
          lang: 'en',
          fetchedAt: '2026-12-15T00:00:00Z',
          sourceSha256: 'f'.repeat(64),
          sources: [{ host: 'www.wikidata.org', url: 'https://www.wikidata.org/wiki/Q925' }],
          lexicalCandidates: [],
          equivalences: [
            { en: 'mercury', ar: 'زئبق', qid: 'Q925', sourceHost: 'www.wikidata.org', sourceUrl: 'https://www.wikidata.org/wiki/Q925' },
          ],
          taxonomy: [],
          numericAttrs: [
            {
              entity: 'mercury',
              attr: 'density',
              value: 13.53,
              unit: 'g/cm³',
              qid: 'Q925',
              propertyId: 'P2054',
              sourceUrl: 'https://www.wikidata.org/wiki/Q925',
            },
          ],
        };
      }
      if (qid === 'Q308') {
        return {
          ok: true,
          term,
          lang: 'en',
          fetchedAt: '2026-12-15T00:00:00Z',
          sourceSha256: '9'.repeat(64),
          sources: [{ host: 'www.wikidata.org', url: 'https://www.wikidata.org/wiki/Q308' }],
          lexicalCandidates: [],
          equivalences: [
            { en: 'mercury', ar: 'عطارد', qid: 'Q308', sourceHost: 'www.wikidata.org', sourceUrl: 'https://www.wikidata.org/wiki/Q308' },
          ],
          taxonomy: [],
          numericAttrs: [
            {
              entity: 'mercury',
              attr: 'density',
              value: 5.427,
              unit: 'g/cm³',
              qid: 'Q308',
              propertyId: 'P2054',
              sourceUrl: 'https://www.wikidata.org/wiki/Q308',
            },
          ],
        };
      }
      const ambigResp: ServerResearchResponse = {
        ok: false,
        ambiguous: true,
        error: 'Ambiguous Wikidata candidates for "mercury" on density: Q925 (chemical element) vs Q308 (planet).',
        ambiguousCandidates: [
          { qid: 'Q925', label: 'mercury', description: 'chemical element with symbol Hg', value: 13.53, unit: 'g/cm³' },
          { qid: 'Q308', label: 'Mercury', description: 'first planet from the Sun', value: 5.427, unit: 'g/cm³' },
        ],
      };
      return ambigResp;
    }

    return { ok: false, error: `Not found: ${term}` };
  };
}

test('PA-0 (Pure Unit & Parser Algebra): dimensional conversions, phase intervals, and EN/AR parsers', () => {
  assert.equal(convertVolumeToCm3(2, 'L')?.cm3, 2000);
  assert.equal(convertVolumeToCm3(25, 'cm³')?.cm3, 25);
  assert.equal(convertMassToGrams(1.5, 'kg')?.grams, 1500);
  assert.equal(convertTemperatureToCelsius(3500, 'K')?.celsius, 3226.85);
  assert.equal(convertTemperatureToCelsius(212, '°F')?.celsius, 100);

  const phSolid = evaluatePhysicalPhase({ tempCelsius: 500, meltingPointC: 1538, boilingPointC: 2862 });
  assert.equal(phSolid.status, 'PROVED');
  if (phSolid.status === 'PROVED') assert.equal(phSolid.phase, 'solid');

  const phLiquid = evaluatePhysicalPhase({ tempCelsius: 1600, meltingPointC: 1538, boilingPointC: 2862 });
  assert.equal(phLiquid.status, 'PROVED');
  if (phLiquid.status === 'PROVED') assert.equal(phLiquid.phase, 'liquid');

  const phGas = evaluatePhysicalPhase({ tempCelsius: 3000, meltingPointC: 1538, boilingPointC: 2862 });
  assert.equal(phGas.status, 'PROVED');
  if (phGas.status === 'PROVED') assert.equal(phGas.phase, 'gas');

  const cmpEn = parseEntityCompareQueryIR('Which is denser, gold or tungsten?', 'en');
  assert.equal(cmpEn?.mode, 'WHICH');
  assert.equal(cmpEn?.attr, 'density');
  assert.deepEqual(
    cmpEn?.entities.map((e) => e.key),
    ['gold', 'tungsten']
  );

  const cmpAr = parseEntityCompareQueryIR('أيهما أكثر كثافة: الذهب أم التنجستن؟', 'ar');
  assert.equal(cmpAr?.mode, 'WHICH');
  assert.equal(cmpAr?.attr, 'density');
  assert.equal(cmpAr?.entities.length, 2);

  const massEn = parseScientificComputeQueryIR('What is the mass of 25 cm³ of tungsten?', 'en');
  assert.equal(massEn?.compute.op, 'MASS_FROM_DENSITY_VOLUME');

  const phaseEn = parseScientificComputeQueryIR('Is iron solid, liquid, or gas at 1600°C?', 'en');
  assert.equal(phaseEn?.compute.op, 'PHASE_AT_TEMPERATURE');
});

test('PA-1 (Cross-Entity Comparative Auto-Research EN & AR): 1-turn multi-entity grounding + 0-fetch Arabic replay', async () => {
  const proofCache = new ProofCache();
  let state = createInitialDiscourseState();
  const calls: Array<{ term: string; attrs?: readonly string[]; expectedType?: string; qid?: string }> = [];
  const provider = makeMockProvider(calls);

  // 1. Single-turn WHICH query grounds both gold & tungsten in 1 hop
  const r1 = await processDialogueTurn({
    userInput: 'Which is denser, gold or tungsten?',
    corpus: DEFAULT_LEXICON,
    facts: [],
    rules: DEFAULT_HORN_RULES,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    proofCache,
    state,
    autoResearchGaps: true,
    lexicalResearchProvider: provider,
    onCommitVerifiedRun: noopCommit,
  });
  assert.equal(r1.assistantMessage.status, 'DEDUCED');
  assert.equal(r1.assistantMessage.autoResearched, true);
  assert.ok(r1.assistantMessage.text.toLowerCase().includes('gold has the highest density'));
  assert.ok(r1.assistantMessage.proofCertificate);
  assert.equal(calls.length, 2);
  state = r1.nextState;

  // 2. Reverse YES/NO query hits verified cache -> 0 new calls
  const r2 = await processDialogueTurn({
    userInput: 'Is tungsten denser than gold?',
    corpus: DEFAULT_LEXICON,
    facts: [],
    rules: DEFAULT_HORN_RULES,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    proofCache,
    state,
    autoResearchGaps: true,
    lexicalResearchProvider: provider,
    onCommitVerifiedRun: noopCommit,
  });
  assert.equal(r2.assistantMessage.status, 'DEDUCED');
  assert.ok(r2.assistantMessage.text.startsWith('No,'));
  assert.equal(calls.length, 2);
  state = r2.nextState;

  // 3. Arabic comparative query unifies via bilingual E-Graph links -> 0 new calls!
  const r3 = await processDialogueTurn({
    userInput: 'أيهما أكثر كثافة: الذهب أم التنجستن؟',
    corpus: DEFAULT_LEXICON,
    facts: [],
    rules: DEFAULT_HORN_RULES,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    proofCache,
    state,
    autoResearchGaps: true,
    lexicalResearchProvider: provider,
    onCommitVerifiedRun: noopCommit,
  });
  assert.equal(r3.assistantMessage.status, 'DEDUCED');
  assert.ok(r3.assistantMessage.text.includes('الذهب'));
  assert.equal(calls.length, 2);
  state = r3.nextState;

  // 4. 3-way superlative fetches ONLY iron (1 call) and ranks gold >= tungsten >= iron
  const r4 = await processDialogueTurn({
    userInput: 'Which is denser: iron, gold, or tungsten?',
    corpus: DEFAULT_LEXICON,
    facts: [],
    rules: DEFAULT_HORN_RULES,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    proofCache,
    state,
    autoResearchGaps: true,
    lexicalResearchProvider: provider,
    onCommitVerifiedRun: noopCommit,
  });
  assert.equal(r4.assistantMessage.status, 'DEDUCED');
  assert.ok(r4.assistantMessage.text.toLowerCase().includes('gold has the highest density'));
  assert.equal(calls.length, 3);
});

test('PA-2 (Unit-Aware Scientific Formula Composition): mass, volume, population density (EN & AR)', async () => {
  const proofCache = new ProofCache();
  let state = createInitialDiscourseState();
  const calls: Array<{ term: string; attrs?: readonly string[]; expectedType?: string; qid?: string }> = [];
  const provider = makeMockProvider(calls);

  // 1. Mass from density * volume (25 cm³ of tungsten -> 482.5 g)
  const m1 = await processDialogueTurn({
    userInput: 'What is the mass of 25 cm³ of tungsten?',
    corpus: DEFAULT_LEXICON,
    facts: [],
    rules: DEFAULT_HORN_RULES,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    proofCache,
    state,
    autoResearchGaps: true,
    lexicalResearchProvider: provider,
    onCommitVerifiedRun: noopCommit,
  });
  assert.equal(m1.assistantMessage.status, 'DEDUCED');
  assert.ok(m1.assistantMessage.text.includes('482.5 g'));
  assert.equal(m1.assistantMessage.autoResearched, true);
  state = m1.nextState;

  // 2. Unit conversion: 2 L of ethanol -> 2000 cm³ * 0.789 = 1,578 g (1.578 kg)
  const m2 = await processDialogueTurn({
    userInput: 'What is the mass of 2 L of ethanol?',
    corpus: DEFAULT_LEXICON,
    facts: [],
    rules: DEFAULT_HORN_RULES,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    proofCache,
    state,
    autoResearchGaps: true,
    lexicalResearchProvider: provider,
    onCommitVerifiedRun: noopCommit,
  });
  assert.equal(m2.assistantMessage.status, 'DEDUCED');
  assert.ok(m2.assistantMessage.text.includes('1,578 g'));
  assert.ok(m2.assistantMessage.text.includes('1.578 kg'));
  state = m2.nextState;

  // 3. Volume from mass / density: 1 kg of gold -> 1000 / 19.32 = 51.7598 cm³
  const v1 = await processDialogueTurn({
    userInput: 'What is the volume of 1 kg of gold?',
    corpus: DEFAULT_LEXICON,
    facts: [],
    rules: DEFAULT_HORN_RULES,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    proofCache,
    state,
    autoResearchGaps: true,
    lexicalResearchProvider: provider,
    onCommitVerifiedRun: noopCommit,
  });
  assert.equal(v1.assistantMessage.status, 'DEDUCED');
  assert.ok(v1.assistantMessage.text.includes('51.7598 cm³'));
  state = v1.nextState;

  // 4. Arabic mass query reuses grounded gold -> 10 cm³ * 19.32 = 193.2 جم
  const mAr = await processDialogueTurn({
    userInput: 'ما كتلة 10 سم³ من الذهب؟',
    corpus: DEFAULT_LEXICON,
    facts: [],
    rules: DEFAULT_HORN_RULES,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    proofCache,
    state,
    autoResearchGaps: true,
    lexicalResearchProvider: provider,
    onCommitVerifiedRun: noopCommit,
  });
  assert.equal(mAr.assistantMessage.status, 'DEDUCED');
  assert.ok(mAr.assistantMessage.text.includes('193.2'));
  state = mAr.nextState;

  // 5. Population density of Egypt: 110,000,000 / 1,000,000 = 110 people/km² in ONE single call
  const callsBeforeEgypt = calls.length;
  const pd = await processDialogueTurn({
    userInput: 'What is the population density of Egypt?',
    corpus: DEFAULT_LEXICON,
    facts: [],
    rules: DEFAULT_HORN_RULES,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    proofCache,
    state,
    autoResearchGaps: true,
    lexicalResearchProvider: provider,
    onCommitVerifiedRun: noopCommit,
  });
  assert.equal(pd.assistantMessage.status, 'DEDUCED');
  assert.ok(pd.assistantMessage.text.includes('110 people/km²'));
  assert.equal(calls.length - callsBeforeEgypt, 1);
});

test('PA-3 (Physical Phase of Matter Deduction): solid, liquid, gas across °C & K (EN & AR)', async () => {
  const proofCache = new ProofCache();
  let state = createInitialDiscourseState();
  const calls: Array<{ term: string; attrs?: readonly string[]; expectedType?: string; qid?: string }> = [];
  const provider = makeMockProvider(calls);

  const p1 = await processDialogueTurn({
    userInput: 'Is iron solid, liquid, or gas at 1600°C?',
    corpus: DEFAULT_LEXICON,
    facts: [],
    rules: DEFAULT_HORN_RULES,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    proofCache,
    state,
    autoResearchGaps: true,
    lexicalResearchProvider: provider,
    onCommitVerifiedRun: noopCommit,
  });
  assert.equal(p1.assistantMessage.status, 'DEDUCED');
  assert.ok(p1.assistantMessage.text.toLowerCase().includes('is liquid'));
  assert.equal(calls.length, 1);
  state = p1.nextState;

  // Yes/No phase check (0 new calls)
  const p2 = await processDialogueTurn({
    userInput: 'Is iron solid at 1600°C?',
    corpus: DEFAULT_LEXICON,
    facts: [],
    rules: DEFAULT_HORN_RULES,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    proofCache,
    state,
    autoResearchGaps: true,
    lexicalResearchProvider: provider,
    onCommitVerifiedRun: noopCommit,
  });
  assert.equal(p2.assistantMessage.status, 'DEDUCED');
  assert.ok(p2.assistantMessage.text.includes('No, iron is not solid'));
  assert.ok(p2.assistantMessage.text.includes('liquid'));
  assert.equal(calls.length, 1);
  state = p2.nextState;

  // Kelvin conversion -> 3500 K = 3226.85°C > 2862°C -> gas
  const p3 = await processDialogueTurn({
    userInput: 'What state is iron at 3500 K?',
    corpus: DEFAULT_LEXICON,
    facts: [],
    rules: DEFAULT_HORN_RULES,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    proofCache,
    state,
    autoResearchGaps: true,
    lexicalResearchProvider: provider,
    onCommitVerifiedRun: noopCommit,
  });
  assert.equal(p3.assistantMessage.status, 'DEDUCED');
  assert.ok(p3.assistantMessage.text.toLowerCase().includes('is gas'));
  assert.equal(calls.length, 1);
  state = p3.nextState;

  // Arabic phase query -> 0 new calls, deduces سائل
  const pAr = await processDialogueTurn({
    userInput: 'ما حالة الحديد عند 1600 درجة مئوية؟',
    corpus: DEFAULT_LEXICON,
    facts: [],
    rules: DEFAULT_HORN_RULES,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    proofCache,
    state,
    autoResearchGaps: true,
    lexicalResearchProvider: provider,
    onCommitVerifiedRun: noopCommit,
  });
  assert.equal(pAr.assistantMessage.status, 'DEDUCED');
  assert.ok(pAr.assistantMessage.text.includes('سائل'));
  assert.equal(calls.length, 1);
});

test('PA-4 (Interactive Disambiguation Flow): ambiguous halt offers Q-ID options and click immediately re-proves', async () => {
  const proofCache = new ProofCache();
  let state = createInitialDiscourseState();
  const calls: Array<{ term: string; attrs?: readonly string[]; expectedType?: string; qid?: string }> = [];
  const provider = makeMockProvider(calls);

  const t1 = await processDialogueTurn({
    userInput: 'What is the density of mercury?',
    corpus: DEFAULT_LEXICON,
    facts: [],
    rules: DEFAULT_HORN_RULES,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    proofCache,
    state,
    autoResearchGaps: true,
    lexicalResearchProvider: provider,
    onCommitVerifiedRun: noopCommit,
  });
  assert.equal(t1.assistantMessage.status, 'HALTED');
  assert.equal(t1.assistantMessage.abductiveGapAction, undefined);
  assert.ok((t1.assistantMessage.disambiguationOptions?.length ?? 0) === 2);
  const elemOpt = t1.assistantMessage.disambiguationOptions!.find((o) => o.qid === 'Q925');
  assert.ok(elemOpt);
  assert.equal(elemOpt!.command, '/research qid Q925 mercury');
  state = t1.nextState;

  // User clicks the Q925 button -> binds element Mercury and immediately re-proves original query
  const t2 = await processDialogueTurn({
    userInput: elemOpt!.command,
    corpus: DEFAULT_LEXICON,
    facts: [],
    rules: DEFAULT_HORN_RULES,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    proofCache,
    state,
    autoResearchGaps: true,
    lexicalResearchProvider: provider,
    onCommitVerifiedRun: noopCommit,
  });
  assert.equal(t2.assistantMessage.status, 'DEDUCED');
  assert.ok(t2.assistantMessage.text.includes('13.53 g/cm³'));
  assert.ok(t2.assistantMessage.proofCertificate);
  assert.equal(calls[calls.length - 1].qid, 'Q925');
});

test('PA-5 (Server Q-ID Input Validation Security Gate): rejects malformed rawQid with HTTP 400', async () => {
  const badPipe = await performLexicalAndKnowledgeResearch({
    rawTerm: 'mercury',
    rawQid: 'Q925|Q308',
  });
  assert.equal(badPipe.status, 400);
  assert.equal(badPipe.body.ok, false);

  const badTraversal = await performLexicalAndKnowledgeResearch({
    rawTerm: 'mercury',
    rawQid: '../etc/passwd',
  });
  assert.equal(badTraversal.status, 400);
  assert.equal(badTraversal.body.ok, false);
});
