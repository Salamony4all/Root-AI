import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_LEXICON } from './lexicon';
import { buildDictionaryEnrichedCorpus } from './dictionary';
import {
  disambiguateUnvoweledSentence,
  generateTokenVocalizations,
} from './unvoweledBeam';

// Arabic algebra coverage round (authored smoke): finite sarf/nahw rules
// deriving shapes the lexicon does not list — quadriliteral فَعْلَلَ,
// five-verbs 2fs, five nouns case-by-long-vowel, elative أَفْعَل,
// defective imperative, tens number + tamyiz, V+subject+prep-proclitic.
const corpus = buildDictionaryEnrichedCorpus(DEFAULT_LEXICON);
const cands = (t: string) => generateTokenVocalizations(t, corpus);

test('quadriliteral verb candidate by four-radical algebra', () => {
  assert.ok(cands('دحرج').some((c) => c.pos === 'V' && c.root === 'د-ح-ر-ج' && c.pattern === 'فَعْلَلَ'));
  assert.ok(cands('يدحرج').some((c) => c.pos === 'V' && c.root === 'د-ح-ر-ج'));
});

test('five-verbs 2fs and defective imperative candidates', () => {
  assert.ok(cands('تكتبين').some((c) => c.pos === 'V' && c.gender === 'F' && c.person === 2));
  assert.ok(cands('ارم').some((c) => c.mood === 'imperative' && c.root === 'ر-م-ي'));
});

test('five nouns: case is the long vowel; ذاك is not a five noun', () => {
  assert.ok(cands('أخاك').some((c) => c.pattern === 'FIVE_NOUN' && c.case === 'Acc'));
  assert.ok(cands('أخوك').some((c) => c.pattern === 'FIVE_NOUN' && c.case === 'Nom'));
  assert.ok(cands('أخيك').some((c) => c.pattern === 'FIVE_NOUN' && c.case === 'Gen'));
  assert.ok(!cands('ذاك').some((c) => c.pattern === 'FIVE_NOUN'));
});

test('elative candidate attested-root gated', () => {
  assert.ok(cands('أكبر').some((c) => c.pattern === 'ELATIVE' && c.case === 'Nom'));
});

test('beam: five-verbs, prep-proclitic PP, negatives hold', () => {
  assert.equal(disambiguateUnvoweledSentence('أنت تكتبين الدرس', corpus).status, 'DISAMBIGUATED');
  assert.equal(disambiguateUnvoweledSentence('اتصل الطالب بالمعلم', corpus).status, 'DISAMBIGUATED');
  assert.equal(disambiguateUnvoweledSentence('ضرب موسى عيسى', corpus).status, 'AMBIGUOUS_TIE');
  assert.equal(disambiguateUnvoweledSentence('اشتريت عشرين الكتاب', corpus).status, 'HALT');
});
