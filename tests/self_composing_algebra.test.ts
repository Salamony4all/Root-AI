import test from 'node:test';
import assert from 'node:assert/strict';
import {
  composeConceptsAlgebraically,
  createEmptyRootAlgebraLattice,
  parseSelfCompositionIntent,
  registerConceptInLattice,
} from '../src/engine/selfComposingAlgebra';
import { DEFAULT_LEXICON } from '../src/engine/lexicon';
import { ProofCache } from '../src/engine/proof';
import { createInitialDiscourseState, processDialogueTurn } from '../src/engine/dialogue';

test('SCA-1: Exact BigInt lattice Meet/Join/Delta, Form I-X FST operator composition, and parametric SVG blueprint', () => {
  let lattice = createEmptyRootAlgebraLattice();

  const regWater = registerConceptInLattice({
    lattice,
    term: 'water',
    arabicSurface: 'مَاء',
    root: 'م-و-ه',
    categories: [{ en: 'chemical compound', ar: 'مُرَكَّب', root: 'ر-ك-ب' }],
    properties: ['formula: H2O', 'solvent medium', 'hydrosphere'],
    extract:
      'Water is an inorganic compound with formula H2O that serves as a universal solvent and sustains life.',
    corpus: DEFAULT_LEXICON,
  });
  lattice = regWater.nextLattice;

  const regIron = registerConceptInLattice({
    lattice,
    term: 'iron',
    arabicSurface: 'حَدِيد',
    root: 'ح-د-د',
    categories: [{ en: 'chemical element', ar: 'عُنْصُر', root: 'ع-ن-ص' }],
    properties: ['atomic number: 26', 'magnetic metal', 'transition series'],
    extract:
      'Iron is a metallic chemical element with symbol Fe and atomic number 26 forming much of Earth core.',
    corpus: DEFAULT_LEXICON,
  });
  lattice = regIron.nextLattice;

  // Distinct roots receive distinct primes
  assert.notEqual(regWater.atom.rootPrimeStr, regIron.atom.rootPrimeStr);

  const composed = composeConceptsAlgebraically({
    lattice,
    conceptKeys: [regWater.atom.key, regIron.atom.key],
    mode: 'COMPOSE',
    language: 'EN',
    wantsVisualBlueprint: true,
  });

  assert.ok(composed, 'Expected valid algebraic composition');
  const radA = BigInt(regWater.atom.radicalStr);
  const radB = BigInt(regIron.atom.radicalStr);

  // Exact number-theoretic lattice identities
  assert.equal(radA * composed.deltaLeftToRight, composed.composedLcm);
  assert.equal(radB * composed.deltaRightToLeft, composed.composedLcm);
  assert.equal((radA * radB) / composed.sharedGcd, composed.composedLcm);
  assert.ok(composed.couplingScore > 0.2 && composed.couplingScore <= 0.99);

  // Authentic FST Arabic operator synthesis + induced law + SVG blueprint
  assert.equal(composed.synthesizedForms.length, 2);
  assert.ok(composed.synthesizedForms[0].masdar.length > 0);
  assert.ok(composed.inducedLaw.symbolicFormula.includes('م-و-ه'));
  assert.ok(composed.inducedLaw.symbolicFormula.includes('ح-د-د'));
  assert.equal(composed.nextLattice.laws.length, 1);
  assert.ok(composed.blueprint);
  assert.ok(composed.blueprint.svgPrimitives.length >= 10);
  assert.ok(composed.blueprint.emergentCapabilities.length >= 3);
});

test('SCA-2: Multi-turn session seeding ("What is water" -> "What is iron" -> "Combine them" -> "What laws have you discovered?")', async () => {
  const cache = new ProofCache();
  let state = createInitialDiscourseState();

  const mockFetcher = async (topic: string) => {
    const low = topic.toLowerCase();
    if (low.includes('water')) {
      return {
        ok: true as const,
        lang: 'en' as const,
        sourceHost: 'en.wikipedia.org',
        sourceUrl: 'https://en.wikipedia.org/wiki/Water',
        apiUrl: 'https://en.wikipedia.org/api/rest_v1/page/summary/Water',
        title: 'Water',
        crossLangTitle: 'ماء',
        description: 'chemical compound with formula H2O',
        extract:
          'Water is an inorganic compound with the chemical formula H2O. It is a transparent chemical substance and the main constituent of Earth\'s hydrosphere.',
        httpStatus: 200,
        fetchedAt: '2026-12-21T00:00:00Z',
        sourceSha256: '1'.repeat(64),
      };
    }
    return {
      ok: true as const,
      lang: 'en' as const,
      sourceHost: 'en.wikipedia.org',
      sourceUrl: 'https://en.wikipedia.org/wiki/Iron',
      apiUrl: 'https://en.wikipedia.org/api/rest_v1/page/summary/Iron',
      title: 'Iron',
      crossLangTitle: 'حديد',
      description: 'chemical element with symbol Fe and atomic number 26',
      extract:
        'Iron is a chemical element with symbol Fe and atomic number 26. It is a metal that belongs to the first transition series.',
      httpStatus: 200,
      fetchedAt: '2026-12-21T00:00:00Z',
      sourceSha256: '2'.repeat(64),
    };
  };

  // Turn 1: Seed Water
  const t1 = await processDialogueTurn({
    userInput: 'What is water',
    state,
    corpus: DEFAULT_LEXICON,
    facts: [],
    rules: [],
    proofCache: cache,
    webSotFetcher: mockFetcher,
    onCommitVerifiedRun: () => ({ updatedFacts: [] }),
  });
  state = t1.nextState;
  assert.ok(state.rootAlgebraLattice?.concepts['water'], 'Water must auto-register into rootAlgebraLattice');

  // Turn 2: Seed Iron
  const t2 = await processDialogueTurn({
    userInput: 'What is iron',
    state,
    corpus: DEFAULT_LEXICON,
    facts: [],
    rules: [],
    proofCache: cache,
    webSotFetcher: mockFetcher,
    onCommitVerifiedRun: () => ({ updatedFacts: [] }),
  });
  state = t2.nextState;
  assert.ok(state.rootAlgebraLattice?.concepts['iron'], 'Iron must auto-register into rootAlgebraLattice');

  // Turn 3: Anaphoric natural composition ("Combine them")
  const t3 = await processDialogueTurn({
    userInput: 'Combine them',
    state,
    corpus: DEFAULT_LEXICON,
    facts: [],
    rules: [],
    proofCache: cache,
    webSotFetcher: mockFetcher,
    onCommitVerifiedRun: () => ({ updatedFacts: [] }),
  });
  state = t3.nextState;
  assert.equal(t3.assistantMessage.status, 'VERIFIED');
  assert.ok(t3.assistantMessage.algebraicBlueprint, 'Combine them must synthesize a live dual-pole blueprint');
  assert.match(t3.assistantMessage.text, /Water/i);
  assert.match(t3.assistantMessage.text, /Iron/i);
  assert.equal(state.rootAlgebraLattice?.laws.length, 1);

  // Turn 4: Recall induced laws naturally
  const t4 = await processDialogueTurn({
    userInput: 'What laws have you discovered?',
    state,
    corpus: DEFAULT_LEXICON,
    facts: [],
    rules: [],
    proofCache: cache,
    onCommitVerifiedRun: () => ({ updatedFacts: [] }),
  });
  assert.equal(t4.assistantMessage.status, 'VERIFIED');
  assert.match(t4.assistantMessage.text, /Induced cross-domain laws/i);
  assert.match(t4.assistantMessage.text, /Water.*Iron|Iron.*Water/i);
});

test('SCA-3: Direct English design synthesis and Arabic composition work naturally with zero slash commands', async () => {
  assert.equal(parseSelfCompositionIntent('Design a system from light and water')?.mode, 'DESIGN');
  assert.equal(parseSelfCompositionIntent('اربط العلم والتصميم')?.language, 'AR');

  const cache = new ProofCache();
  let state = createInitialDiscourseState();

  const tDesign = await processDialogueTurn({
    userInput: 'Design a system from knowledge and writing',
    state,
    corpus: DEFAULT_LEXICON,
    facts: [],
    rules: [],
    proofCache: cache,
    onCommitVerifiedRun: () => ({ updatedFacts: [] }),
  });
  assert.equal(tDesign.assistantMessage.status, 'VERIFIED');
  assert.ok(tDesign.assistantMessage.algebraicBlueprint);
  assert.match(tDesign.assistantMessage.text, /unified architecture/i);
  state = tDesign.nextState;

  const tAr = await processDialogueTurn({
    userInput: 'اربط العلم والتصميم',
    state,
    corpus: DEFAULT_LEXICON,
    facts: [],
    rules: [],
    proofCache: cache,
    onCommitVerifiedRun: () => ({ updatedFacts: [] }),
  });
  assert.equal(tAr.assistantMessage.status, 'VERIFIED');
  assert.ok(tAr.assistantMessage.algebraicBlueprint);
  assert.match(tAr.assistantMessage.text, /التركيب الجذري/);
  assert.ok((tAr.nextState.rootAlgebraLattice?.laws.length ?? 0) >= 2);
});
