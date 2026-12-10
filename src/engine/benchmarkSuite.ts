import { DEFAULT_ARABIC_ONTOLOGY } from './arabicOntology';
import { buildDictionaryEnrichedCorpus } from './dictionary';
import { DEFAULT_LEXICON } from './lexicon';
import { disambiguateUnvoweledSentence } from './unvoweledBeam';
import { verifySentence } from './verifier';

export type ExpectedOutcome = 'VERIFIED' | 'DISAMBIGUATED' | 'AMBIGUOUS_TIE' | 'HALT';

export interface BenchCase {
  id: string;
  text: string;
  /** voweled -> strict verifySentence; unvoweled -> disambiguateUnvoweledSentence */
  kind: 'voweled' | 'unvoweled';
  expected: ExpectedOutcome;
  category: 'positive' | 'adversarial-negative' | 'tie';
  note: string;
}

export const benchmarkSuite: BenchCase[] = [
  // --- Positive: unvoweled, disambiguated with restored vocalization ---
  { id: 'pos-01', text: 'كتب خالد الدرس', kind: 'unvoweled', expected: 'DISAMBIGUATED', category: 'positive', note: 'VSO write-Khalid-book' },
  { id: 'pos-02', text: 'كتب الطبيب درس', kind: 'unvoweled', expected: 'DISAMBIGUATED', category: 'positive', note: 'indefinite accusative درس -> دَرْسًا' },
  { id: 'pos-03', text: 'كتب الطبيب الدرس', kind: 'unvoweled', expected: 'DISAMBIGUATED', category: 'positive', note: 'definite accusative' },
  { id: 'pos-04', text: 'كتب الطالب الدرس', kind: 'unvoweled', expected: 'DISAMBIGUATED', category: 'positive', note: 'VSO student-book' },
  { id: 'pos-05', text: 'كتب الطالب درس', kind: 'unvoweled', expected: 'DISAMBIGUATED', category: 'positive', note: 'indefinite accusative' },
  { id: 'pos-06', text: 'قرأ الطالب الكتاب', kind: 'unvoweled', expected: 'DISAMBIGUATED', category: 'positive', note: 'VSO read-book' },
  { id: 'pos-07', text: 'شرب الطالب الماء', kind: 'unvoweled', expected: 'DISAMBIGUATED', category: 'positive', note: 'VSO drink-water' },

  // --- Adversarial negative: intentional HALT, never forced ---
  { id: 'neg-01', text: 'كتبت الطالب الدرس', kind: 'unvoweled', expected: 'HALT', category: 'adversarial-negative', note: 'feminine كتبت vs masculine طالب: gender agreement' },
  { id: 'neg-02', text: 'كَتَبَ الطَّبِيبُ الدَّرْسُ', kind: 'voweled', expected: 'HALT', category: 'adversarial-negative', note: 'double nominative / case violation' },
  { id: 'neg-03', text: 'شرب الطالب اُلْمَاءَ', kind: 'unvoweled', expected: 'HALT', category: 'adversarial-negative', note: 'malformed definite article vocalization' },

  // --- Ties: genuine ambiguity, never guessed ---
  { id: 'tie-01', text: 'ضرب موسى عيسى', kind: 'unvoweled', expected: 'AMBIGUOUS_TIE', category: 'tie', note: 'Maqṣūr hidden case: subject vs object' },
  { id: 'tie-02', text: 'علم الطالب', kind: 'unvoweled', expected: 'AMBIGUOUS_TIE', category: 'tie', note: 'V vs Iḍāfah structural tie' },
];

// Voweled positive cases (strict verifier)
export const voweledPositiveSuite: BenchCase[] = [
  { id: 'pos-v01', text: 'كَتَبَ الطَّالِبُ الدَّرْسَ', kind: 'voweled', expected: 'VERIFIED', category: 'positive', note: 'vocalized VSO with known noun' },
  { id: 'pos-v02', text: 'كَتَبَ الطَّبِيبُ الدَّرْسَ', kind: 'voweled', expected: 'VERIFIED', category: 'positive', note: 'vocalized VSO with definite object' },
  { id: 'pos-v03', text: 'الطَّالِبُ مُجْتَهِدٌ', kind: 'voweled', expected: 'VERIFIED', category: 'positive', note: 'nominal Naʿt phrase' },
];

export type BenchResult = {
  case: BenchCase;
  actual: ExpectedOutcome;
  ok: boolean;
  detail?: string;
};

export function runBenchmarkSuite(
  corpus = buildDictionaryEnrichedCorpus(DEFAULT_LEXICON),
): BenchResult[] {
  const all = [...benchmarkSuite, ...voweledPositiveSuite];
  return all.map((c) => {
    let actual: ExpectedOutcome;
    let detail: string | undefined;
    if (c.kind === 'unvoweled') {
      const r = disambiguateUnvoweledSentence(c.text, corpus, DEFAULT_ARABIC_ONTOLOGY);
      actual = r.status;
      if (r.status !== c.expected) detail = r.haltReason ?? r.restoredVocalization ?? '';
    } else {
      const r = verifySentence(c.text, corpus);
      actual = r.status === 'VERIFIED' ? 'VERIFIED' : r.ambiguityTie ? 'AMBIGUOUS_TIE' : 'HALT';
      if (actual !== c.expected) detail = r.haltReason ?? '';
    }
    return { case: c, actual, ok: actual === c.expected, detail };
  });
}

export function summarizeBenchmark(results: BenchResult[]): Record<string, number> {
  const tally: Record<string, number> = {};
  for (const r of results) tally[r.actual] = (tally[r.actual] ?? 0) + 1;
  return tally;
}