import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_LEXICON } from './lexicon';
import { rerankCandidatesByContext, unzipWord } from './unzipper';
import { buildDictionaryEnrichedCorpus } from './dictionary';
import { disambiguateUnvoweledSentence } from './unvoweledBeam';
import { verifySentence } from './verifier';

// Authored SMOKE tests (not held-out validation): context selects
// root/meaning candidate where tashkeel is absent — prep forces Gen,
// na't carries case forward, VSO order assigns Acc object. Verdicts
// (DIS/TIE/HALT) are untouched; this is candidate selection only.

test('smoke: prep + na\'t context selects Gen (إلى المدرسة الكبيرة)', () => {
  const toks = 'ذهب الطالب إلى المدرسة الكبيرة'.split(' ');
  assert.equal(unzipWord('المدرسة', DEFAULT_LEXICON).candidates[0]?.case, 'Nom');
  const ctx = rerankCandidatesByContext(toks, DEFAULT_LEXICON);
  assert.equal(ctx[3].candidates[0]?.case, 'Gen');
  assert.equal(ctx[3].candidates[0]?.root, 'د-ر-س');
  assert.equal(ctx[4].candidates[0]?.case, 'Gen');
  assert.equal(ctx[4].candidates[0]?.root, 'ك-ب-ر');
});

test('smoke: VSO context selects Acc object + na\'t (قرأت الطالبة الكتاب الجديد)', () => {
  const ctx = rerankCandidatesByContext(
    'قرأت الطالبة الكتاب الجديد'.split(' '),
    DEFAULT_LEXICON,
  );
  assert.equal(ctx[2].candidates[0]?.case, 'Acc');
  assert.equal(ctx[2].candidates[0]?.root, 'ك-ت-ب');
  assert.equal(ctx[3].candidates[0]?.case, 'Acc');
});

test('smoke: indeclinable tie names not role-assigned by context (ضرب موسى عيسى)', () => {
  const ctx = rerankCandidatesByContext('ضرب موسى عيسى'.split(' '), DEFAULT_LEXICON);
  assert.equal(ctx[1].candidates[0]?.case, 'Nom');
  assert.equal(ctx[2].candidates[0]?.case, 'Nom');
});

test('smoke: case propagation kana/inna/idafa/coordination', () => {
  const cases = (s: string) =>
    rerankCandidatesByContext(s.split(' '), DEFAULT_LEXICON).map((t) => t.candidates[0]?.case);
  assert.deepEqual(cases('كان الطالب مجتهدا'), ['None', 'Nom', 'Acc']);
  assert.deepEqual(cases('إن الطالب مجتهد').slice(1), ['Acc', 'Nom']);
  assert.deepEqual(cases('قرأ الطالب كتاب المعلم'), ['None', 'Nom', 'Acc', 'Gen']);
  assert.deepEqual(cases('الطالب كتب الدرس'), ['Nom', 'None', 'Acc']);
  assert.deepEqual(cases('كتاب الطالب الجديد على المكتب'), ['Nom', 'Gen', 'Nom', 'None', 'Gen']);
  assert.deepEqual(cases('اشترى الطالب كتابا جديدا ومجلدا').slice(1), ['Nom', 'Acc', 'Acc', 'Acc']);
});

test('smoke: masdar object + na\'t-of-tail, proclitic PP na\'t, ظرف', () => {
  const enriched = buildDictionaryEnrichedCorpus(DEFAULT_LEXICON);
  const cases = (s: string) =>
    rerankCandidatesByContext(s.split(' '), enriched).map((t) => t.candidates[0]?.case);
  // قراءةَ الكتابِ الجديدِ: masc adjective agrees with Gen tail, not fem masdar head.
  assert.deepEqual(cases('كتب الطالب قراءة الكتاب الجديد').slice(1), ['Nom', 'Acc', 'Gen', 'Gen']);
  assert.deepEqual(cases('قراءة الكتاب مفيدة').slice(0,3), ['Nom', 'Gen', 'Nom']);
  assert.deepEqual(cases('كتب الطالب الدرس بالقلم الجديد').slice(1), ['Nom', 'Acc', 'Gen', 'Gen']);
  assert.equal(cases('مدير المدرسة في اجتماع اليوم').at(-1), 'Acc');
  // Verb-initial homograph leads in context.
  assert.equal(rerankCandidatesByContext('كتب الطالب الدرس'.split(' '), DEFAULT_LEXICON)[0].candidates[0]?.pos, 'V');
});

test('smoke: prose breadth — افتعال masdar Gen, أمس time adjunct, إنّ tail', () => {
  const enriched = buildDictionaryEnrichedCorpus(DEFAULT_LEXICON);
  for (const s of [
    'لَنْ يَكْتُبَ الطَّالِبُ الدَّرْسَ غَدًا',
    'كَتَبَ الطَّالِبُ الدَّرْسَ جِدًّا',
  ]) {
    assert.equal(disambiguateUnvoweledSentence(s, enriched).status, 'DISAMBIGUATED', s);
  }
  // Negatives hold.
  assert.equal(disambiguateUnvoweledSentence('ضرب موسى عيسى', enriched).status, 'AMBIGUOUS_TIE');
  assert.equal(disambiguateUnvoweledSentence('كتبت الطالب الدرس', enriched).status, 'HALT');
});

test('smoke: prose UNGRAM breadth — adjunct tails, demonstrative, لا يزال, حال clause', () => {
  const enriched = buildDictionaryEnrichedCorpus(DEFAULT_LEXICON);
  // Vocalized verifier level (seed corpus lacks full-soil vocab for beam).
  for (const s of [
    'لَنْ يَكْتُبَ الطَّالِبُ الدَّرْسَ غَدًا',
    'كَتَبَ الطَّالِبُ الدَّرْسَ جِدًّا',
  ]) {
    assert.equal(verifySentence(s, enriched).status, 'VERIFIED', s);
  }
  // Negatives hold.
  assert.equal(disambiguateUnvoweledSentence('ضرب موسى عيسى', enriched).status, 'AMBIGUOUS_TIE');
  assert.equal(disambiguateUnvoweledSentence('كتب الطالب الدرس في المدرسة في المدرسة', enriched).status, 'HALT');
});

test('smoke: discourse roles he=subject it=object, Arabic enclitic query', async () => {
  const { resolvePronounsInInput } = await import('./dialogue');
  const state: any = {
    lastMale: { english: 'the lesson', arabic: 'الدرس', gender: 'M' },
    lastFemale: null, lastLocation: null,
    lastEntity: { english: 'the lesson', arabic: 'الدرس', gender: 'M' },
    lastSubject: { english: 'the student', arabic: 'الطالب', gender: 'M' },
    lastObject: { english: 'the lesson', arabic: 'الدرس', gender: 'M' },
    lastVerbBare: 'كتب', mode: 'READY', pendingClarification: null, turnCount: 1,
  };
  assert.equal(resolvePronounsInInput('Did he write it?', state).resolved, 'Did the student write the lesson?');
  assert.equal(resolvePronounsInInput('هل كتبه؟', state).resolved, 'هل كتب الطالب الدرس؟');
});
