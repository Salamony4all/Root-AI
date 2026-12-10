import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createInitialDiscourseState,
  processDialogueTurn,
  splitCoordinatedSituationClauses,
} from './dialogue';
import { DEFAULT_LEXICON } from './lexicon';
import { buildDictionaryEnrichedCorpus } from './dictionary';
import { DEFAULT_ARABIC_ONTOLOGY } from './arabicOntology';
import { DEFAULT_HORN_RULES } from './generalReasoner';
import { ProofCache } from './proof';
import { extractOpenWorldClaimsFromWebDoc, WebSotDocument } from './webSot';
import { isolateLatinInRtl, isPrimarilyArabic } from '../components/AbductiveHypothesesCard';

const ENRICHED_CORPUS = buildDictionaryEnrichedCorpus(DEFAULT_LEXICON);
const noopCommit = () => ({ updatedFacts: [], contradiction: false });

test('Chat Router Bug 1: Paragraph Form X + epistemic query preserves HALTED status, forwards abductiveHypotheses[], and promotes on Confirm', async () => {
  const t1 = await processDialogueTurn({
    userInput: 'استعلم زيد الخبر. هل علم زيد الخبر؟',
    state: createInitialDiscourseState(),
    corpus: ENRICHED_CORPUS,
    proofCache: new ProofCache(),
    facts: [],
    rules: DEFAULT_HORN_RULES,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    onCommitVerifiedRun: noopCommit,
  });

  // Strict No Status Laundering: Form X seeks NEVER proves knows
  assert.equal(t1.assistantMessage.status, 'HALTED');
  assert.equal(t1.assistantMessage.thinkingTrace?.halted, true);
  assert.equal(t1.paragraphResults?.length, 2);
  assert.equal(t1.paragraphResults?.[0].status, 'VERIFIED');
  assert.equal(t1.paragraphResults?.[1].status, 'HALTED');

  // Abductive hypotheses MUST be forwarded onto the paragraph assistantMessage & pending state
  const hyps = t1.assistantMessage.abductiveHypotheses;
  assert.ok(hyps && hyps.length >= 1 && hyps.length <= 3, 'Expected 1..3 abductive hypotheses');
  for (const h of hyps) {
    assert.equal(h.kind, 'ABDUCTIVE_HYPOTHESIS');
    assert.equal(h.status, 'UNPROVEN_HYPOTHESIS');
    assert.equal(h.requiresUserConfirmation, true);
  }
  assert.ok(
    hyps.some((h) => /تعلّم زيد الخبر|علم زيد الخبر/.test(h.proposedPremiseAr)),
    'Expected learning/knowing premise for زيد and الخبر'
  );
  assert.ok(t1.nextState.pendingAbductiveHypotheses, 'Pending abduction context must be saved on nextState');

  // Clicking "Confirm & Promote" sends `تأكيد 1` on the next turn
  const t2 = await processDialogueTurn({
    userInput: 'تأكيد 1',
    state: t1.nextState,
    corpus: ENRICHED_CORPUS,
    proofCache: new ProofCache(),
    facts: [],
    rules: DEFAULT_HORN_RULES,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    onCommitVerifiedRun: noopCommit,
  });

  assert.equal(t2.assistantMessage.status, 'DEDUCED');
  assert.equal(t2.assistantMessage.thinkingTrace?.halted, false);
  assert.match(t2.assistantMessage.text, /نعم/);
  assert.equal(t2.nextState.pendingAbductiveHypotheses, null);
});

test('Chat Router Bug 2: Coordinated Form VII paragraph (انفتح الباب وانكسر الزجاج. من فتح الباب؟) avoids Lexical OOV halt, executes states, and surfaces valid agent hypotheses', async () => {
  // Verify coordinated splitter splits valid situation clauses but never splits nominal coordination
  assert.deepEqual(
    splitCoordinatedSituationClauses('انفتح الباب وانكسر الزجاج'),
    ['انفتح الباب', 'انكسر الزجاج']
  );
  assert.deepEqual(
    splitCoordinatedSituationClauses('زيد وعلي في المطبخ'),
    ['زيد وعلي في المطبخ']
  );

  const t1 = await processDialogueTurn({
    userInput: 'انفتح الباب وانكسر الزجاج. من فتح الباب؟',
    state: createInitialDiscourseState(),
    corpus: ENRICHED_CORPUS,
    proofCache: new ProofCache(),
    facts: [],
    rules: DEFAULT_HORN_RULES,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    onCommitVerifiedRun: noopCommit,
  });

  assert.doesNotMatch(t1.assistantMessage.text, /Lexical OOV/);
  assert.equal(t1.paragraphResults?.length, 3);
  assert.equal(t1.paragraphResults?.[0].status, 'VERIFIED');
  assert.equal(t1.paragraphResults?.[1].status, 'VERIFIED');
  assert.equal(t1.paragraphResults?.[2].status, 'HALTED');
  assert.equal(t1.assistantMessage.status, 'HALTED');

  // Abductive hypotheses must exist and MUST NOT propose inanimate الزجاج as door-opener
  const hyps = t1.assistantMessage.abductiveHypotheses;
  assert.ok(hyps && hyps.length >= 1 && hyps.length <= 3, 'Expected bounded agent hypotheses');
  assert.ok(
    hyps.every((h) => !h.proposedPremiseAr.includes('الزجاج')),
    'Inanimate Form VII patient (الزجاج) must not be proposed as external agent'
  );

  // State queries prove both Form VII state transitions actually executed in live state
  const qDoor = await processDialogueTurn({
    userInput: 'هل الباب مفتوح؟',
    state: t1.nextState,
    corpus: ENRICHED_CORPUS,
    proofCache: new ProofCache(),
    facts: [],
    rules: DEFAULT_HORN_RULES,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    onCommitVerifiedRun: noopCommit,
  });
  assert.equal(qDoor.assistantMessage.status, 'DEDUCED');

  const qGlass = await processDialogueTurn({
    userInput: 'هل الزجاج مكسور؟',
    state: qDoor.nextState,
    corpus: ENRICHED_CORPUS,
    proofCache: new ProofCache(),
    facts: [],
    rules: DEFAULT_HORN_RULES,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    onCommitVerifiedRun: noopCommit,
  });
  assert.equal(qGlass.assistantMessage.status, 'DEDUCED');

  // Confirming hypothesis #1 directly after t1 promotes the agent cleanly
  const tConfirm = await processDialogueTurn({
    userInput: 'تأكيد 1',
    state: t1.nextState,
    corpus: ENRICHED_CORPUS,
    proofCache: new ProofCache(),
    facts: [],
    rules: DEFAULT_HORN_RULES,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    onCommitVerifiedRun: noopCommit,
  });
  assert.equal(tConfirm.assistantMessage.status, 'DEDUCED');
  assert.equal(tConfirm.assistantMessage.thinkingTrace?.halted, false);
});

test('Chat Router Bug 3: Single-word سائل halts with AMBIGUOUS_TIE (س-أ-ل | س-ي-ل), never emits السائلُ غَازُ, and Web SOT strips mutually-exclusive gas category', async () => {
  const mockLiquidDoc: WebSotDocument = {
    ok: true,
    title: 'سائل',
    crossLangTitle: 'Liquid',
    lang: 'ar',
    description: 'حالة من حالات المادة',
    extract: 'السائل هو أحد حالات المادة الأربع (الصلب، السائل، الغاز، البلازما) ويتميز بأنه مائع يأخذ شكل الوعاء.',
    sourceUrl: 'https://ar.wikipedia.org/wiki/سائل',
    apiUrl: 'https://ar.wikipedia.org/api/rest_v1/page/summary/سائل',
    sourceHost: 'ar.wikipedia.org',
    httpStatus: 200,
    fetchedAt: new Date().toISOString(),
    sourceSha256: 'deadbeef01',
  };

  // Direct Web SOT extraction guard: liquid must NEVER extract IS_A gas!
  const extractedAr = extractOpenWorldClaimsFromWebDoc(mockLiquidDoc);
  assert.ok(
    extractedAr.isACategories.every((c) => c.en !== 'gas' && c.ar !== 'غَاز'),
    `Liquid extract must never yield gas IS_A category, got: ${JSON.stringify(extractedAr.isACategories)}`
  );

  const mockLiquidEnDoc: WebSotDocument = {
    ok: true,
    title: 'Liquid',
    crossLangTitle: 'سائل',
    lang: 'en',
    description: 'State of matter',
    extract: 'A liquid is a nearly incompressible fluid that conforms to the shape of its container, unlike a gas.',
    sourceUrl: 'https://en.wikipedia.org/wiki/Liquid',
    apiUrl: 'https://en.wikipedia.org/api/rest_v1/page/summary/Liquid',
    sourceHost: 'en.wikipedia.org',
    httpStatus: 200,
    fetchedAt: new Date().toISOString(),
    sourceSha256: 'deadbeef02',
  };
  const extractedEn = extractOpenWorldClaimsFromWebDoc(mockLiquidEnDoc);
  assert.ok(
    extractedEn.isACategories.every((c) => c.en !== 'gas' && c.ar !== 'غَاز'),
    `English liquid extract must never yield gas IS_A category, got: ${JSON.stringify(extractedEn.isACategories)}`
  );

  // Live chat router with bare `سائل` must halt as AMBIGUOUS_TIE before Web SOT ever runs
  let webFetcherCalled = false;
  const t1 = await processDialogueTurn({
    userInput: 'سائل',
    state: createInitialDiscourseState(),
    corpus: ENRICHED_CORPUS,
    proofCache: new ProofCache(),
    facts: [],
    rules: DEFAULT_HORN_RULES,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    onCommitVerifiedRun: noopCommit,
    webSotFetcher: async () => {
      webFetcherCalled = true;
      return mockLiquidDoc;
    },
  });

  assert.equal(webFetcherCalled, false, 'Ambiguous single word سائل must halt before Web SOT collapse');
  assert.equal(t1.assistantMessage.status, 'HALTED');
  assert.equal(t1.assistantMessage.thinkingTrace?.halted, true);
  assert.doesNotMatch(t1.assistantMessage.text, /غَاز|غاز/);
  assert.doesNotMatch(t1.assistantMessage.arabicText ?? '', /غَاز|غاز/);

  const hyps = t1.assistantMessage.abductiveHypotheses;
  assert.ok(hyps && hyps.length >= 2, 'Expected both FST-verified root hypotheses for سائل');
  const roots = hyps.map((h) => h.disambiguatedRoot);
  assert.ok(roots.includes('س-أ-ل'), 'Must include hamza-medial root س-أ-ل');
  assert.ok(roots.includes('س-ي-ل'), 'Must include hollow root س-ي-ل');

  // Confirming #2 selects س-ي-ل cleanly
  const t2 = await processDialogueTurn({
    userInput: 'تأكيد 2',
    state: t1.nextState,
    corpus: ENRICHED_CORPUS,
    proofCache: new ProofCache(),
    facts: [],
    rules: DEFAULT_HORN_RULES,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    onCommitVerifiedRun: noopCommit,
  });
  assert.equal(t2.assistantMessage.status, 'VERIFIED');
  assert.match(t2.assistantMessage.text, /س-ي-ل/);
  assert.doesNotMatch(t2.assistantMessage.text, /غَاز|غاز/);
});

test('Chat Router Bug 4: Mixed Arabic/Latin morphological output classifies as RTL and isolates Latin tokens cleanly', async () => {
  const t = await processDialogueTurn({
    userInput: 'مر زيد',
    state: createInitialDiscourseState(),
    corpus: ENRICHED_CORPUS,
    proofCache: new ProofCache(),
    facts: [],
    rules: DEFAULT_HORN_RULES,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    onCommitVerifiedRun: noopCommit,
  });

  assert.equal(t.assistantMessage.status, 'VERIFIED');
  assert.equal(isPrimarilyArabic(t.assistantMessage.text), true);
  const isolated = isolateLatinInRtl(t.assistantMessage.text);
  assert.ok(isolated.includes('\u2066I\u2069'), 'Expected Roman numeral I to be LTR-isolated inside RTL Arabic');
  assert.equal(isPrimarilyArabic('Paragraph Execution (2/3 verified, 1 halted)'), false);
});
