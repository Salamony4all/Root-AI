import test from 'node:test';
import assert from 'node:assert/strict';
import {
  algebraicallyGenerateArabic,
  algebraicallyReadArabic,
  algebraicallyWriteArabic,
  ARABIC_ALPHABET_29,
  attachDefiniteAlAlgebraically,
  getCompleteArabicCanonInventory,
  lookupArabicLetterAlgebra,
  parseCompleteArabicCodecRequest,
} from '../src/engine/arabicCompleteAlgebraEngine';
import { analyzeArabicFourPillars } from '../src/engine/arabicFourPillarRules';
import { createInitialDiscourseState, processDialogueTurn } from '../src/engine/dialogue';
import { DEFAULT_LEXICON } from '../src/engine/lexicon';
import { ProofCache } from '../src/engine/proof';
import type { BroadWebSearchProvider } from '../src/engine/selfResearch';

const MOCK_SUN_WEB_SEARCH: BroadWebSearchProvider = async ({ query }) => ({
  ok: true as const,
  query,
  lang: 'ar' as const,
  fetchedAt: new Date().toISOString(),
  sourceSha256: 'sha256-complete-codec-sun-test',
  sourcesQueried: ['wikipedia_ar'],
  totalResults: 1,
  results: [
    {
      source: 'wikipedia_ar' as const,
      sourceHost: 'ar.wikipedia.org',
      title: 'الشمس',
      url: 'https://ar.wikipedia.org/wiki/الشمس',
      snippet: 'الشمس هي النجم المركزي للمجموعة الشمسية وتمد الأرض بالضوء والحرارة اللازمين للحياة.',
    },
  ],
  consensus: {
    summary: 'الشمس نجم مركزي يمد الأرض بالضوء والحرارة.',
    confidence: 0.95,
    sourceCount: 1,
    agreementRatio: 1,
    supportingSources: ['ar.wikipedia.org'],
  },
  conflicts: [],
  equivalences: [],
  taxonomy: [],
  relationalTriples: [],
  auditLog: ['mock:wikipedia_ar'],
});

test('Complete Arabic Alphabet covers 29 letters, 17 Makhārij, Sun/Moon الـ, and 47/47 canonical chapters', () => {
  assert.equal(ARABIC_ALPHABET_29.length, 29, 'Must cover all 29 Classical Arabic letters including Hamzah');

  const makhrajIds = new Set(ARABIC_ALPHABET_29.map((l) => l.makhrajId));
  assert.equal(makhrajIds.size, 17, 'Must span all 17 Ibn al-Jazarī / Al-Khalīl Makhārij');
  for (let id = 1; id <= 17; id++) {
    assert.ok(makhrajIds.has(id), `Makhraj #${id} must be represented`);
  }

  const sunCount = ARABIC_ALPHABET_29.filter((l) => l.sunLetter).length;
  assert.equal(sunCount, 14, 'Exactly 14 Sun letters');

  const alShams = attachDefiniteAlAlgebraically('شمس');
  assert.equal(alShams.isSunAssimilated, true);
  assert.ok(alShams.surface.includes('شّ'), `Sun letter must assimilate with shaddah, got: ${alShams.surface}`);

  const alQamar = attachDefiniteAlAlgebraically('قمر');
  assert.equal(alQamar.isSunAssimilated, false);
  assert.ok(alQamar.surface.startsWith('الْق'), `Moon letter must retain sukūn on lām, got: ${alQamar.surface}`);

  const ayn = lookupArabicLetterAlgebra('ع');
  assert.ok(ayn);
  assert.equal(ayn.abjadValue, 70);
  assert.equal(ayn.region, 'HALQ');

  const inv = getCompleteArabicCanonInventory([]);
  assert.equal(inv.alphabetLetters, 29);
  assert.equal(inv.makharijPoints, 17);
  assert.equal(inv.sarfChapters, 12);
  assert.equal(inv.nahwChapters, 14);
  assert.equal(inv.balaghahChapters, 12);
  assert.equal(inv.fasahahConditions, 9);
  assert.equal(inv.totalCanonicalChapters, 47);
  assert.ok(inv.totalSlabBaseRules >= 47);
});

test('FAS-S06 detects excessive chained genitives (تتابع الإضافات) without false positives', () => {
  const chained = analyzeArabicFourPillars('باب دار ابن عم صديق جار البيت');
  const hasS06 = chained.defects.some((d) => d.ruleId === 'FAS-S06');
  assert.equal(hasS06, true, '4+ chained construct nouns must trigger FAS-S06');

  const clean = analyzeArabicFourPillars('إنما العلم كالنور يهدي العقول إلى الصواب');
  const cleanHasS06 = clean.defects.some((d) => d.ruleId === 'FAS-S06');
  assert.equal(cleanHasS06, false, 'Clean eloquent prose must not trigger FAS-S06');
});

test('Algebraic READ decodes 17-Makhārij phonetics, living roots, syntax, Balāghah, and 9/9 Faṣāḥah', async () => {
  const res = await algebraicallyReadArabic('إنما العلم كالنور يهدي العقول إلى الصواب');
  assert.ok(res.phoneticProfile.totalLetters > 20);
  assert.ok(res.phoneticProfile.distinctMakharijUsed >= 7);
  assert.ok(res.phoneticProfile.abjadSum > 0);
  assert.ok(res.phoneticProfile.sunAssimilations >= 1, 'الصواب contains sun-letter assimilation');
  assert.ok(res.livingRoots.includes('ع-ل-م'), `Expected living root ع-ل-م, got: ${res.livingRoots.join(', ')}`);
  assert.ok(res.fourPillarReport.overallFluencyScore >= 85);
  assert.ok(res.certificate.digest.length >= 16);
  assert.ok(res.summaryAr.includes('القراءة الجبرية الشاملة'));
});

test('Algebraic WRITE synthesizes certified Arabic across roots & Balāghah styles with closed-loop Read-back', async () => {
  const cases = [
    { root: 'ح-ك-م', style: 'QASR' as const, includeHal: true },
    { root: 'ك-ت-ب', style: 'SHART' as const, includeHal: false },
    { root: 'ع-ل-م', style: 'PASSIVE' as const, includeMafulMutlaq: true },
    { root: 'ن-و-ر', style: 'TASHBIH' as const, includeTamyiz: true },
  ];

  for (const spec of cases) {
    const res = await algebraicallyWriteArabic(spec);
    assert.ok(res.writtenAr.length >= 15, `Written Arabic must be substantial for ${spec.root}/${spec.style}`);
    assert.ok(res.derivatives.pastActive.length >= 3);
    assert.ok(res.derivatives.presentActive.length >= 4);
    assert.ok(res.derivatives.masdar.length >= 3);
    assert.ok(
      res.readBackVerification.fourPillarReport.overallFluencyScore >= 85,
      `Closed-loop Read-back fluency must be >= 85 for ${spec.root}/${spec.style}, got ${res.readBackVerification.fourPillarReport.overallFluencyScore}`
    );
    assert.equal(
      res.readBackVerification.fourPillarReport.defects.length,
      0,
      `Closed-loop Read-back must have 0 Faṣāḥah defects for ${spec.root}/${spec.style}`
    );
    assert.ok(res.certificate.digest.length >= 16);
  }
});

test('Algebraic GENERATE builds multi-sentence Arabic from roots and web-grounded unseen topics', async () => {
  const rootGen = await algebraicallyGenerateArabic({
    topicOrRoot: 'ع-ل-م',
    autoResearchEnabled: false,
  });
  assert.equal(rootGen.primaryRoot, 'ع-ل-م');
  assert.equal(rootGen.paradigmMatrix.length, 5);
  assert.ok(rootGen.generatedTextAr.length >= 40);
  assert.ok(rootGen.readBackVerification.fourPillarReport.overallFluencyScore >= 85);
  assert.ok(rootGen.certificate.digest.length >= 16);

  const topicGen = await algebraicallyGenerateArabic({
    topicOrRoot: 'الشمس',
    autoResearchEnabled: true,
    searchProvider: MOCK_SUN_WEB_SEARCH,
  });
  assert.ok(topicGen.groundedSources.length >= 1);
  assert.ok(topicGen.generatedTextAr.includes('الشمس'));
  assert.ok(topicGen.readBackVerification.fourPillarReport.overallFluencyScore >= 85);
  assert.ok(topicGen.certificate.digest.length >= 16);
});

test('Dialogue router handles CANON_INVENTORY, READ, WRITE, and GENERATE end-to-end cleanly', async () => {
  const parsedRead = parseCompleteArabicCodecRequest('اقرأ جبرياً: إنما العلم كالنور يهدي العقول');
  assert.equal(parsedRead?.kind, 'ALGEBRAIC_READ');
  assert.equal(parsedRead?.textAr, 'إنما العلم كالنور يهدي العقول');

  const cache = new ProofCache();
  let state = createInitialDiscourseState();

  const rCanon = await processDialogueTurn({
    userInput: 'التغطية الكاملة للعربية',
    corpus: DEFAULT_LEXICON,
    facts: [],
    rules: [],
    proofCache: cache,
    state,
    autoResearchGaps: false,
    onCommitVerifiedRun: () => ({ updatedFacts: [] }),
  });
  state = rCanon.nextState;
  assert.equal(rCanon.assistantMessage.status, 'VERIFIED');
  assert.equal(rCanon.assistantMessage.arabicText, undefined, 'Arabic prompt must not duplicate arabicText header');
  assert.ok(rCanon.assistantMessage.text.includes('47/47'));
  assert.ok(rCanon.assistantMessage.text.includes('29'));

  const rRead = await processDialogueTurn({
    userInput: 'اقرأ جبرياً: إنما العلم كالنور يهدي العقول',
    corpus: DEFAULT_LEXICON,
    facts: [],
    rules: [],
    proofCache: cache,
    state,
    autoResearchGaps: false,
    onCommitVerifiedRun: () => ({ updatedFacts: [] }),
  });
  state = rRead.nextState;
  assert.equal(rRead.assistantMessage.status, 'VERIFIED');
  assert.equal(rRead.assistantMessage.arabicText, undefined);
  assert.ok(rRead.assistantMessage.proofHash);
  assert.ok(rRead.assistantMessage.turnActionBrief?.livingRootsFound.includes('ع-ل-م'));

  const rWrite = await processDialogueTurn({
    userInput: 'اكتب جملة من جذر ح-ك-م بأسلوب القصر والحال',
    corpus: DEFAULT_LEXICON,
    facts: [],
    rules: [],
    proofCache: cache,
    state,
    autoResearchGaps: false,
    onCommitVerifiedRun: () => ({ updatedFacts: [] }),
  });
  state = rWrite.nextState;
  assert.equal(rWrite.assistantMessage.status, 'VERIFIED');
  assert.equal(rWrite.assistantMessage.arabicText, undefined);
  assert.ok(rWrite.assistantMessage.text.includes('ح-ك-م'));
  assert.ok(rWrite.assistantMessage.proofCertificate);

  const rGen = await processDialogueTurn({
    userInput: 'ولّد نصاً فصيحاً عن الشمس',
    corpus: DEFAULT_LEXICON,
    facts: [],
    rules: [],
    proofCache: cache,
    state,
    autoResearchGaps: true,
    broadWebSearchProvider: MOCK_SUN_WEB_SEARCH,
    onCommitVerifiedRun: () => ({ updatedFacts: [] }),
  });
  assert.equal(rGen.assistantMessage.status, 'VERIFIED');
  assert.equal(rGen.assistantMessage.arabicText, undefined);
  assert.ok(rGen.assistantMessage.text.includes('الشمس'));
  assert.equal(rGen.assistantMessage.sourceHost, 'ar.wikipedia.org');
  assert.ok(rGen.assistantMessage.turnActionBrief?.toolsInvoked.some((t) => t.startsWith('Complete Arabic Codec')));
});
