import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DEFAULT_LEXICON, LexiconCorpus } from './lexicon';
import { buildDictionaryEnrichedCorpus } from './dictionary';
import { DEFAULT_ARABIC_ONTOLOGY } from './arabicOntology';
import { DEFAULT_HORN_RULES } from './generalReasoner';
import { ProofCache } from './proof';
import { VerifiedFactStore } from './factStore';
import { createEmptyMultiClauseMemory } from './multiClause';
import { createEmptyQuantTemporalStore } from './quantTemporal';
import { createInitialDiscourseState, processDialogueTurn } from './dialogue';
import { disambiguateUnvoweledSentence } from './unvoweledBeam';
import { normalizeArabicDialect } from './dialectNormalizer';
import { RootGraphNeuralTransformer } from './rootGraphTransformer';

function loadFullCorpus(): LexiconCorpus {
  const base = buildDictionaryEnrichedCorpus(DEFAULT_LEXICON);
  const rootsPath = path.join(process.cwd(), 'public/data/v6-roots.pack.json');
  const nounsPath = path.join(process.cwd(), 'public/data/v6-nouns-10k.pack.json');
  if (!fs.existsSync(rootsPath) || !fs.existsSync(nounsPath)) return base;
  const rootsPack = JSON.parse(fs.readFileSync(rootsPath, 'utf8'));
  const nounsPack = JSON.parse(fs.readFileSync(nounsPath, 'utf8'));
  return {
    ...base,
    roots: [...base.roots, ...(rootsPack.roots ?? [])],
    proper_nouns: [...base.proper_nouns, ...(nounsPack.proper_nouns ?? [])],
  };
}

function makeHarness(corpus: LexiconCorpus = buildDictionaryEnrichedCorpus(DEFAULT_LEXICON)) {
  let state = createInitialDiscourseState();
  const factStore = new VerifiedFactStore();
  const proofCache = new ProofCache();
  let quantStore = createEmptyQuantTemporalStore();
  let multiClauseMemory = createEmptyMultiClauseMemory();
  const neuralModel = new RootGraphNeuralTransformer();

  return {
    async send(userInput: string) {
      const res = await processDialogueTurn({
        userInput,
        state,
        corpus,
        ontology: DEFAULT_ARABIC_ONTOLOGY,
        facts: factStore.getAll(),
        rules: DEFAULT_HORN_RULES,
        proofCache,
        quantStore,
        multiClauseMemory,
        codeArtifacts: [],
        neuralModel,
        webSotFetcher: async () => ({
          ok: false,
          error: 'offline',
          sourceUrl: '',
          sourceHost: '',
          title: '',
          description: '',
          extract: '',
          language: 'en',
          fetchedAt: '',
          sourceSha256: '',
        }),
        onCommitVerifiedRun: (run) => {
          const committed = factStore.commit(run);
          return { committedFact: committed.fact, updatedFacts: factStore.getAll() };
        },
      });
      state = res.nextState;
      if (res.nextQuantStore) quantStore = res.nextQuantStore;
      if (res.nextMultiClauseMemory) multiClauseMemory = res.nextMultiClauseMemory;
      return res;
    },
  };
}

describe('Generalization Breakthrough Suite (Algebraic, Cross-Lingual, Logical & Epistemic)', () => {
  it('GB-01: full-corpus Arabic morphology & unvoweled disambiguation (dual, ليس, enclitic harmony, ما, clitic obj, passive vs active)', () => {
    const fullCorpus = loadFullCorpus();
    const cases: Array<[string, string]> = [
      ['الطالبتان مجتهدتان', 'الطَّالِبَتَانِ مُجْتَهِدَتَانِ'],
      ['ليس الطالب كسولا', 'لَيْسَ الطَّالِبُ كَسُولًا'],
      ['ذهب إلى مدرسته', 'ذَهَبَ إِلَى مَدْرَسَتِهِ'],
      ['كتابه جديد', 'كِتَابُهُ جَدِيدٌ'],
      ['ما كتب الطالب الدرس', 'مَا كَتَبَ الطَّالِبُ الدَّرْسَ'],
      ['قرأه الطالب', 'قَرَأَهُ الطَّالِبُ'],
      ['كتب الدرس', 'كُتِبَ الدَّرْسُ'],
      ['فتح الباب', 'فُتِحَ الْبَابُ'],
      ['انكسر الزجاج', 'اِنْكَسَرَ الزُّجَاجُ'],
      ['سقط الكتاب', 'سَقَطَ الْكِتَابُ'],
      ['كتب الطالب', 'كَتَبَ الطَّالِبُ'],
      ['رسم الفنان لوحة', 'رَسَمَ الْفَنَّانُ لَوْحَةً'],
      ['طبخ الطباخ الطعام', 'طَبَخَ الطَّبَّاخُ الطَّعَامَ'],
    ];

    for (const [input, expected] of cases) {
      const res = disambiguateUnvoweledSentence(input, fullCorpus, DEFAULT_ARABIC_ONTOLOGY);
      assert.equal(
        res.status,
        'DISAMBIGUATED',
        `Expected DISAMBIGUATED for "${input}", got ${res.status} (${res.restoredVocalization ?? 'none'})`
      );
      assert.equal(
        res.restoredVocalization,
        expected,
        `Mismatch for "${input}": got "${res.restoredVocalization}", expected "${expected}"`
      );
    }
  });

  it('GB-02: bidirectional cross-lingual syllogisms (EN->AR and AR->EN) unify via Arabic root lattice', async () => {
    const hEnToAr = makeHarness();
    assert.equal((await hEnToAr.send('All metals conduct electricity')).assistantMessage.status, 'VERIFIED');
    assert.equal((await hEnToAr.send('Copper is a metal')).assistantMessage.status, 'VERIFIED');
    const qAr = await hEnToAr.send('هل النحاس يوصل الكهرباء؟');
    assert.equal(qAr.assistantMessage.status, 'DEDUCED');
    assert.match(qAr.assistantMessage.text, /نعم/);

    const hArToEn = makeHarness();
    assert.equal((await hArToEn.send('كل الطيور تطير')).assistantMessage.status, 'VERIFIED');
    assert.equal((await hArToEn.send('النسر طائر')).assistantMessage.status, 'VERIFIED');
    const qEn = await hArToEn.send('Does an eagle fly?');
    assert.equal(qEn.assistantMessage.status, 'DEDUCED');
    assert.match(qEn.assistantMessage.text, /^Yes/i);
  });

  it('GB-03: pleonastic weather-it guard, non-monotonic spatial updates (EN & AR), and Arabic relative localization', async () => {
    // Pleonastic weather "it" never binds to prior inanimate "Mars"
    const hWeather = makeHarness();
    assert.equal((await hWeather.send('Mars is a planet')).assistantMessage.status, 'VERIFIED');
    assert.equal((await hWeather.send('If it rains, the street gets wet')).assistantMessage.status, 'VERIFIED');
    const rainTurn = await hWeather.send('It rains');
    assert.equal(rainTurn.assistantMessage.status, 'VERIFIED');
    assert.doesNotMatch(rainTurn.assistantMessage.text, /Mars/i);
    const qWet = await hWeather.send('Is the street wet?');
    assert.equal(qWet.assistantMessage.status, 'DEDUCED');
    assert.match(qWet.assistantMessage.text, /^Yes/i);

    // EN non-monotonic spatial update
    const hSpaceEn = makeHarness();
    assert.equal((await hSpaceEn.send('Ali is in the kitchen')).assistantMessage.status, 'VERIFIED');
    const qK1 = await hSpaceEn.send('Is Ali in the kitchen?');
    assert.equal(qK1.assistantMessage.status, 'DEDUCED');
    assert.match(qK1.assistantMessage.text, /^Yes/i);
    assert.equal((await hSpaceEn.send('Ali went to the garden')).assistantMessage.status, 'VERIFIED');
    const qK2 = await hSpaceEn.send('Is Ali in the kitchen?');
    assert.equal(qK2.assistantMessage.status, 'DEDUCED');
    assert.match(qK2.assistantMessage.text, /^No/i);

    // AR non-monotonic spatial update
    const hSpaceAr = makeHarness();
    assert.equal((await hSpaceAr.send('علي في المطبخ')).assistantMessage.status, 'VERIFIED');
    const qArK1 = await hSpaceAr.send('هل علي في المطبخ؟');
    assert.equal(qArK1.assistantMessage.status, 'DEDUCED');
    assert.match(qArK1.assistantMessage.text, /نعم/);
    assert.equal((await hSpaceAr.send('ذهب علي إلى الحديقة')).assistantMessage.status, 'VERIFIED');
    const qArK2 = await hSpaceAr.send('هل علي في المطبخ؟');
    assert.equal(qArK2.assistantMessage.status, 'DEDUCED');
    assert.match(qArK2.assistantMessage.text, /لا/);

    // Arabic relative clause localization (no English wrapper leak)
    const hRel = makeHarness();
    const relOut = await hRel.send('الطالب الذي كتب الدرس نجح');
    assert.equal(relOut.assistantMessage.status, 'VERIFIED');
    assert.match(relOut.assistantMessage.text, /تم التحقق من الجملة الموصولة/);
    assert.doesNotMatch(relOut.assistantMessage.text, /Verified relative clause/i);
  });

  it('GB-04: exact BigInt fractional & percentage inventory word problems (EN & AR + indivisibility halt)', async () => {
    const hEn = makeHarness();
    const resEn = await hEn.send('Sara has 20 apples. She gives half to Ali. How many apples does Sara have?');
    assert.equal(resEn.assistantMessage.status, 'VERIFIED');
    assert.match(resEn.assistantMessage.text, /\b10\b/);

    const hAr = makeHarness();
    const resAr = await hAr.send('مع سارة 20 تفاحة. أعطت سارة نصفها لعلي. كم تفاحة مع سارة؟');
    assert.equal(resAr.assistantMessage.status, 'VERIFIED');
    assert.match(resAr.assistantMessage.text, /\b10\b/);

    const hPct = makeHarness();
    const resPct = await hPct.send('Sara has 40 books. She gives 25% to Ali. How many books does Ali have?');
    assert.equal(resPct.assistantMessage.status, 'VERIFIED');
    assert.match(resPct.assistantMessage.text, /\b10\b/);

    // Indivisible discrete item split halts cleanly without mutating state
    const hBad = makeHarness();
    assert.equal((await hBad.send('Sara has 5 apples')).assistantMessage.status, 'VERIFIED');
    const badHalf = await hBad.send('Sara gives half to Ali');
    assert.equal(badHalf.assistantMessage.status, 'HALTED');
  });

  it('GB-05: exact arbitrary-precision BigInt /json math and valid Python @dataclass field ordering', async () => {
    const h = makeHarness();
    const big = await h.send('/json Calculate 12345678901234567890 * 98765432109876543210');
    assert.equal(big.assistantMessage.status, 'VERIFIED');
    assert.match(big.assistantMessage.text, /1219326311370217952237463801111263526900/);
    assert.doesNotMatch(big.assistantMessage.text, /e\+39/i);

    const py = await h.send('/code python search knowledge base');
    assert.equal(py.assistantMessage.status, 'VERIFIED');
    const code = py.assistantMessage.codePreview ?? '';
    const dcMatch = code.match(/@dataclass\(frozen=True\)\nclass \w+Input:\n([\s\S]*?)\n\n/);
    assert.ok(dcMatch, 'Expected @dataclass(frozen=True) class in synthesized Python code');
    const fieldLines = dcMatch![1].split('\n').map((l) => l.trim()).filter(Boolean);
    let seenDefault = false;
    for (const line of fieldLines) {
      const hasDefault = /=\s*None\b/.test(line);
      if (hasDefault) {
        seenDefault = true;
      } else {
        assert.equal(
          seenDefault,
          false,
          `Invalid Python @dataclass field ordering: non-default field "${line}" follows defaulted field`
        );
      }
    }
  });

  it('GB-06: epistemic honesty on ungrounded Compare & OOV /neural, plus generalized dialect volitive normalization', async () => {
    const h = makeHarness();
    const cmp = await h.send('Compare Python and Rust');
    assert.equal(cmp.assistantMessage.status, 'HALTED');
    assert.match(cmp.assistantMessage.text, /Honest Abstention|Insufficient Grounding/i);
    assert.doesNotMatch(cmp.assistantMessage.text, /ع-ل-م and ع-ل-م/);

    const norm = normalizeArabicDialect('عايز اشرب مية');
    assert.equal(norm.detectedDialect, 'egyptian');
    assert.equal(norm.normalizedArabic, 'أريد أن أشرب ماء');
    const dialOut = await h.send('عايز اشرب مية');
    assert.doesNotMatch(dialOut.assistantMessage.text, /رَادَتْ مية|مية رَائِدَةٌ/);

    const oovNeural = await h.send('/neural quantum gravity');
    assert.equal(oovNeural.assistantMessage.status, 'HALTED');
    assert.match(oovNeural.assistantMessage.text, /Honest Abstention|Out-of-Vocabulary/i);

    const inVocabNeural = await h.send('/neural Arabic roots');
    assert.equal(inVocabNeural.assistantMessage.status, 'VERIFIED');
  });
});
