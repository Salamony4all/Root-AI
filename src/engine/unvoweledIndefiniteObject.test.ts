import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_ARABIC_ONTOLOGY } from './arabicOntology';
import { buildDictionaryEnrichedCorpus } from './dictionary';
import { DEFAULT_LEXICON } from './lexicon';
import {
  disambiguateUnvoweledSentence,
  isCompatibleWithUserDiacritics,
} from './unvoweledBeam';
import { verifySentence } from './verifier';

const ENRICHED = buildDictionaryEnrichedCorpus(DEFAULT_LEXICON);

test('Unvoweled indefinite accusative objects restore trailing Alif-tanwīn and disambiguate cleanly to VSO', () => {
  // Trailing accusative Alif extension respects user-supplied conflicting case vowels
  assert.equal(isCompatibleWithUserDiacritics('دَرْسًا', 'درس', true), true);
  assert.equal(isCompatibleWithUserDiacritics('دَرْسًا', 'دَرس', true), true);
  assert.equal(isCompatibleWithUserDiacritics('دَرْسًا', 'دَرْسُ', true), false);
  assert.equal(isCompatibleWithUserDiacritics('دَرْسًا', 'دَرْسٌ', true), false);
  assert.equal(isCompatibleWithUserDiacritics('دَرْسًا', 'دَرْسٍ', true), false);

  const cases: Array<[string, string]> = [
    ['كتب الطبيب درس', 'كَتَبَ الطَّبِيبُ دَرْسًا'],
    ['كتب الطبيب الدرس', 'كَتَبَ الطَّبِيبُ الدَّرْسَ'],
    ['كتب الطالب درس', 'كَتَبَ الطَّالِبُ دَرْسًا'],
    ['كتب الطالب الدرس', 'كَتَبَ الطَّالِبُ الدَّرْسَ'],
    ['علم الطبيب درس', 'عَلِمَ الطَّبِيبُ دَرْسًا'],
    ['كتب طبيب درس', 'كَتَبَ طَبِيبٌ دَرْسًا'],
  ];

  for (const [input, expected] of cases) {
    const res = disambiguateUnvoweledSentence(input, ENRICHED, DEFAULT_ARABIC_ONTOLOGY);
    assert.equal(
      res.status,
      'DISAMBIGUATED',
      `Expected DISAMBIGUATED for "${input}", got ${res.status} (${res.haltReason ?? ''})`
    );
    assert.equal(res.restoredVocalization, expected);
    assert.equal(res.winnerVerification?.status, 'VERIFIED');
    assert.equal(res.winnerVerification?.winner?.order, 'VSO');
  }
});

test('Strict M=0 soundness preserved: unvoweled nouns do not falsely verify as PHRASE_NAT, case errors HALT, genuine ties stay AMBIGUOUS_TIE', () => {
  // Unvoweled clauses passed directly to strict verifySentence must NOT falsely pass as PHRASE_NAT
  const unvoweledDef = verifySentence('كتب الطبيب الدرس', ENRICHED);
  assert.equal(unvoweledDef.status, 'HALT');

  const unvoweledIndef = verifySentence('كتب الطبيب درس', ENRICHED);
  assert.equal(unvoweledIndef.status, 'HALT');

  // Explicit vocalized Naʿt continues to verify cleanly
  const validNat = verifySentence('الطَّالِبُ الْمُجْتَهِدُ', ENRICHED);
  assert.equal(validNat.status, 'VERIFIED');
  assert.equal(validNat.winner?.order, 'PHRASE_NAT');

  // Explicit case violation (two Nominatives in transitive VSO) still HALTs
  const doubleNom = verifySentence('كَتَبَ الطَّبِيبُ الدَّرْسُ', ENRICHED);
  assert.equal(doubleNom.status, 'HALT');

  // Genuine Maqṣūr structural tie remains AMBIGUOUS_TIE (never guessed)
  const maqsurTie = disambiguateUnvoweledSentence('ضرب موسى عيسى', ENRICHED, DEFAULT_ARABIC_ONTOLOGY);
  assert.equal(maqsurTie.status, 'AMBIGUOUS_TIE');
  assert.equal(maqsurTie.tiedReadings.length, 2);

  // Genuine V vs Iḍāfah tie remains AMBIGUOUS_TIE
  const verbIdafahTie = disambiguateUnvoweledSentence('علم الطالب', DEFAULT_LEXICON, DEFAULT_ARABIC_ONTOLOGY);
  assert.equal(verbIdafahTie.status, 'AMBIGUOUS_TIE');
  assert.ok(verbIdafahTie.tiedReadings.length >= 2);
});
