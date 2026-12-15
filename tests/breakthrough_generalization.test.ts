import test from 'node:test';
import assert from 'node:assert/strict';

import {
  EgglogKernel,
  seedCoreBilingualEquivalences,
} from '../src/engine/egraphDatalog';
import {
  formatCCGCategory,
  parseCompositionalCCGToIR,
  runCCGChartParse,
  supertagArabicMorphology,
} from '../src/engine/ccgSemanticParser';
import { DEFAULT_LEXICON } from '../src/engine/lexicon';
import {
  createMizanEngineState,
  runMizan,
  type MizanEngineState,
} from '../src/engine/mizanCore';
import { isValidProofCertificate } from '../src/engine/proofCertificate';
import { DomainPackId } from '../src/engine/domainPacks';

async function createSession(packs: DomainPackId[] = ['general']) {
  let state: MizanEngineState = await createMizanEngineState(packs);
  return {
    async run(input: string) {
      const res = await runMizan(input, state);
      state = res.newState;
      return res;
    },
  };
}

// ============================================================================
// PILLAR 1: EGGLOG-LITE E-GRAPH CONGRUENCE CLOSURE + DATALOG SATURATION
// ============================================================================

test('PILLAR 1A (Egglog E-Graph): Congruence closure propagates bilingual equivalence with minimal proof chain', () => {
  const k = new EgglogKernel();
  seedCoreBilingualEquivalences(k);

  const iceEn = k.internConst('ice', 'ice');
  const waterEn = k.internConst('water', 'water');
  const iceAr = k.internConst('الجليد', 'الجليد');
  const waterAr = k.internConst('الماء', 'الماء');

  const termEn = k.add('floats_on', [iceEn, waterEn], 'floats_on(ice, water)');
  const termAr = k.add('floats_on', [iceAr, waterAr], 'floats_on(الجليد, الماء)');

  k.rebuild();

  assert.equal(
    k.areEquivalent(termEn, termAr),
    true,
    'Congruence closure must unify floats_on(ice, water) and floats_on(الجليد, الماء)'
  );

  const proofChain = k.explainEquivalence(iceEn, iceAr);
  assert.ok(proofChain.length >= 1, 'Expected non-empty proof chain for ice ≡ الجليد');
  assert.ok(
    proofChain.some((s) => s.rule.includes('BILINGUAL_LEXICON')),
    `Expected BILINGUAL_LEXICON rule in explanation: ${JSON.stringify(proofChain)}`
  );
});

test('PILLAR 1B (Egglog Datalog + Numeric Attributes): Derives buoyancy across EN↔AR equivalence classes', () => {
  const k = new EgglogKernel();
  seedCoreBilingualEquivalences(k);

  const ice = k.internConst('ice', 'ice');
  const water = k.internConst('water', 'water');
  const liquid = k.internConst('liquid', 'liquid');

  k.setNumericAttribute('density', ice, 0.917, 'g/cm³', 'PHY-A1', 'density(ice)=0.917');
  k.setNumericAttribute('density', water, 1.0, 'g/cm³', 'PHY-A2', 'density(water)=1.000');
  k.assertFact({
    pred: 'is_a',
    args: [water, liquid],
    rule: 'ASSERTED_FACT',
    inputs: ['Water is a liquid'],
    refs: ['PHY-F1'],
  });

  const sat = k.saturate([
    {
      id: 'ARCHIMEDES',
      vars: ['x', 'y'],
      premises: [
        { kind: 'REL', pred: 'is_a', args: [{ kind: 'VAR', name: 'y' }, { kind: 'CONST', key: 'liquid' }] },
        { kind: 'ATTR_COMP', attr: 'density', op: 'lt', lhs: { kind: 'VAR', name: 'x' }, rhs: { kind: 'VAR', name: 'y' } },
      ],
      conclusion: {
        pred: 'float',
        args: [{ kind: 'VAR', name: 'x' }, { kind: 'VAR', name: 'y' }],
      },
    },
  ]);

  assert.ok(sat.derivedFacts >= 1, 'Expected Archimedes rule to derive float(ice, water)');

  // Query using Arabic surface symbols -> matches via E-Graph congruence closure!
  const iceAr = k.internConst('الجليد', 'الجليد');
  const waterAr = k.internConst('الماء', 'الماء');
  const match = k.queryFact('float', [iceAr, waterAr]);

  assert.equal(match.found, true, 'Arabic query float(الجليد, الماء) must unify with derived float(ice, water)');
  assert.ok(match.steps.some((s) => s.rule === 'NUMERIC_ATTR_COMPARE(density)'));
  assert.ok(match.steps.some((s) => s.rule.includes('BILINGUAL_LEXICON')));
});

// ============================================================================
// PILLAR 2: MORPHOLOGY-DRIVEN LEXICALIZED CCG / ACCG PARSER
// ============================================================================

test('PILLAR 2A (Arabic Morphology CCG Supertagging): Verb form & object enclitic determine CCG valence', () => {
  // Bare transitive verb قَرَأَ -> includes (S/NP)/NP (VSO transitive)
  const bareTags = supertagArabicMorphology('قَرَأَ', DEFAULT_LEXICON);
  assert.ok(bareTags.length > 0, 'Expected morphological CCG supertags for قَرَأَ');
  assert.ok(
    bareTags.some((t) => formatCCGCategory(t.category) === '(S/NP)/NP' && t.root === 'ق-ر-أ'),
    `Expected (S/NP)/NP with root ق-ر-أ, got: ${bareTags.map((t) => `${formatCCGCategory(t.category)}[${t.root}]`).join(', ')}`
  );

  // Enclitic-attached verb قَرَأَهُ -> object NP is saturated, yielding S/NP (valence 1)
  const encTags = supertagArabicMorphology('قَرَأَهُ', DEFAULT_LEXICON);
  assert.ok(
    encTags.some((t) => formatCCGCategory(t.category) === 'S/NP' && t.hasEnclitic && t.valence === 1),
    `Expected enclitic-saturated S/NP for قَرَأَهُ, got: ${encTags.map((t) => formatCCGCategory(t.category)).join(', ')}`
  );
});

test('PILLAR 2B (CCG Chart & Compositional Compilation): Compiles defeasible defaults, relative exceptions, and Arabic clauses', () => {
  // CKY chart parses Arabic VSO clause directly to S via CCG combinators
  const chart = runCCGChartParse('كَتَبَ الطَّالِبُ الدَّرْسَ', DEFAULT_LEXICON);
  assert.ok(chart.roots.length > 0, 'Expected CKY CCG chart to derive S for Arabic VSO clause');

  // Relative-clause taxonomy + exception -> COMPOUND([STRICT, EXCEPTION])
  const compEn = parseCompositionalCCGToIR('Penguins are birds that do not fly.', DEFAULT_LEXICON);
  assert.equal(compEn?.kind, 'COMPOUND');
  if (compEn?.kind === 'COMPOUND') {
    assert.equal(compEn.items.length, 2);
    assert.equal(compEn.items[0].kind, 'RULE');
    assert.equal(compEn.items[1].kind, 'RULE');
    if (compEn.items[1].kind === 'RULE') {
      assert.equal(compEn.items[1].modality, 'EXCEPTION');
      assert.equal(compEn.items[1].conclusion.polarity, 'NEGATIVE');
    }
  }

  // Arabic defeasible default & relative exception
  const defAr = parseCompositionalCCGToIR('الطيور تطير عادة', DEFAULT_LEXICON);
  assert.equal(defAr?.kind, 'RULE');
  if (defAr?.kind === 'RULE') {
    assert.equal(defAr.modality, 'DEFEASIBLE');
  }

  const excAr = parseCompositionalCCGToIR('البطريق طائر لا يطير', DEFAULT_LEXICON);
  assert.equal(excAr?.kind, 'COMPOUND');
});

// ============================================================================
// PILLAR 3: GOAL-DIRECTED s(CASP) DEFEASIBLE LOGIC & OPT-IN AXIOM PACKS
// ============================================================================

test('PILLAR 3A (Live Defeasible Teaching): Defaults + Specificity Exceptions with ProofCertificates (zero packs)', async () => {
  const session = await createSession(['general']);

  const r1 = await session.run('Birds normally fly.');
  assert.equal(r1.status, 'VERIFIED', `Expected VERIFIED, got ${r1.status}: ${r1.answer}`);
  assert.ok(isValidProofCertificate(r1.proofCertificate));

  const r2 = await session.run('Penguins are birds that do not fly.');
  assert.equal(r2.status, 'VERIFIED', `Expected VERIFIED, got ${r2.status}: ${r2.answer}`);
  assert.ok(isValidProofCertificate(r2.proofCertificate));

  const r3 = await session.run('Tweety is a bird.');
  assert.equal(r3.status, 'VERIFIED');

  const r4 = await session.run('Pingu is a penguin.');
  assert.equal(r4.status, 'VERIFIED');

  // Default applies to Tweety via s(CASP) Negation-As-Failure (no exception)
  const qTweety = await session.run('Does Tweety fly?');
  assert.equal(qTweety.status, 'DEDUCED', `Expected DEDUCED for Tweety, got ${qTweety.status}: ${qTweety.answer}`);
  assert.match(qTweety.answer, /\byes\b/i);
  assert.ok(isValidProofCertificate(qTweety.proofCertificate));
  assert.ok(
    qTweety.proofCertificate!.derivationSteps.some((s) => s.rule.includes('SCASP_NAF')),
    'Expected SCASP_NAF step in defeasible ProofCertificate'
  );

  // Exception overrides default for Pingu!
  const qPingu = await session.run('Does Pingu fly?');
  assert.equal(qPingu.status, 'DEDUCED', `Expected DEDUCED for Pingu, got ${qPingu.status}: ${qPingu.answer}`);
  assert.match(qPingu.answer, /\bno\b/i);
  assert.match(qPingu.answer, /exception|does not fly/i);
  assert.ok(isValidProofCertificate(qPingu.proofCertificate));
});

test('PILLAR 3B (Cross-Lingual E-Graph + Defeasible): Teach in English, query in Arabic with pure Arabic output', async () => {
  const session = await createSession(['general']);
  await session.run('Birds normally fly.');
  await session.run('Penguins are birds that do not fly.');
  await session.run('Pingu is a penguin.');

  // Query in Arabic using Arabic verb يطير (fly) -> matches via E-Graph congruence!
  const qAr = await session.run('هل يطير Pingu؟');
  assert.equal(qAr.status, 'DEDUCED', `Expected DEDUCED in Arabic, got ${qAr.status}: ${qAr.answer}`);
  assert.match(qAr.answer, /^لا،/);
  assert.ok(isValidProofCertificate(qAr.proofCertificate));
});

test('PILLAR 3C (Opt-In Physics Axiom Pack): Base mode HALTs; /pack enable physics unlocks EN & AR buoyancy + unseen materials', async () => {
  // 1. Base mode MUST still HALT honestly (zero hallucination preserved!)
  const session = await createSession(['general']);
  const beforePack = await session.run('Why does ice float on water?');
  assert.equal(beforePack.status, 'HALT');
  assert.equal(beforePack.haltCategory, 'UNGROUNDED_PREDICATE');
  assert.equal(beforePack.proofCertificate, undefined);

  // 2. Enable opt-in verifiable physics axiom pack live via /pack command
  const loadRes = await session.run('/pack enable physics');
  assert.equal(loadRes.status, 'VERIFIED');
  assert.ok(isValidProofCertificate(loadRes.proofCertificate));

  // 3. Same query now deduces via Archimedes axiom + numeric density comparison!
  const whyIceEn = await session.run('Why does ice float on water?');
  assert.equal(whyIceEn.status, 'DEDUCED', `Expected DEDUCED after physics pack, got ${whyIceEn.status}: ${whyIceEn.answer}`);
  assert.match(whyIceEn.answer, /0\.917/);
  assert.match(whyIceEn.answer, /1/);
  assert.ok(isValidProofCertificate(whyIceEn.proofCertificate));

  // 4. Same physics axioms answer in ARABIC automatically via E-Graph congruence (جليد≡ice, ماء≡water, يطفو≡float)!
  const whyIceAr = await session.run('لماذا يطفو الجليد على الماء؟');
  assert.equal(whyIceAr.status, 'DEDUCED', `Expected Arabic DEDUCED, got ${whyIceAr.status}: ${whyIceAr.answer}`);
  assert.match(whyIceAr.answer, /لأنّ/);
  assert.match(whyIceAr.answer, /0\.917/);
  assert.ok(isValidProofCertificate(whyIceAr.proofCertificate));

  // 5. Contrastive deduction: Iron sinks in water (7.874 > 1.0) BUT floats on mercury (7.874 < 13.534)!
  const ironWater = await session.run('Does iron float on water?');
  assert.equal(ironWater.status, 'DEDUCED');
  assert.match(ironWater.answer, /\bno\b/i);
  assert.ok(isValidProofCertificate(ironWater.proofCertificate));

  const ironMercury = await session.run('Does iron float on mercury?');
  assert.equal(ironMercury.status, 'DEDUCED');
  assert.match(ironMercury.answer, /\byes\b/i);
  assert.ok(isValidProofCertificate(ironMercury.proofCertificate));

  // 6. Zero-template generalization to an UNSEEN user-introduced material!
  const corkAttr = await session.run('The density of cork is 0.24 g/cm3.');
  assert.equal(corkAttr.status, 'VERIFIED');
  assert.ok(isValidProofCertificate(corkAttr.proofCertificate));

  const whyCork = await session.run('Why does cork float on water?');
  assert.equal(whyCork.status, 'DEDUCED', `Expected DEDUCED for unseen cork, got ${whyCork.status}: ${whyCork.answer}`);
  assert.match(whyCork.answer, /0\.24/);
  assert.ok(isValidProofCertificate(whyCork.proofCertificate));
});

test('PILLAR 3D (Opt-In Biology Pack): Defeasible mammal/whale defaults and exceptions via createMizanEngineState', async () => {
  const session = await createSession(['general', 'biology']);

  await session.run('Simba is a mammal.');
  await session.run('Moby is a whale.');

  const qSimba = await session.run('Does Simba live on land?');
  assert.equal(qSimba.status, 'DEDUCED', `Expected DEDUCED for Simba, got ${qSimba.status}: ${qSimba.answer}`);
  assert.match(qSimba.answer, /\byes\b/i);
  assert.ok(isValidProofCertificate(qSimba.proofCertificate));

  const qMoby = await session.run('Does Moby live on land?');
  assert.equal(qMoby.status, 'DEDUCED', `Expected DEDUCED for Moby, got ${qMoby.status}: ${qMoby.answer}`);
  assert.match(qMoby.answer, /\bno\b/i);
  assert.ok(isValidProofCertificate(qMoby.proofCertificate));
});
