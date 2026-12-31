import type { LexiconCorpus } from './lexicon';
import { synthesizeWord, stripDiacritics } from './unzipper';

/**
 * Seed -> growth: generate the pattern family of a user-seeded root.
 * Calculation only; attestation marks which growths Arabic lexicalized.
 * The user verifies. Never returns nothing for a triliteral seed.
 */
export interface RootFamilyEntry {
  word: string;
  pattern: string;
  role: string;
  meaning: string;
  attested: boolean;
}

export function parseRootSeed(input: string): string | null {
  const m = input.match(/(?:root|جذر)\s*[:：]?\s*([\u0621-\u064A])\s*[-ـ]\s*([\u0621-\u064A])\s*[-ـ]\s*([\u0621-\u064A])/i)
    ?? input.match(/(?:generate|derive|grow|ولّد|اشتق|كوّن)[^\u0621-\u064A]*([\u0621-\u064A])\s*[-ـ]\s*([\u0621-\u064A])\s*[-ـ]\s*([\u0621-\u064A])/i);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

export function generateRootFamily(root: string, corpus: LexiconCorpus): RootFamilyEntry[] {
  const rootEntry = corpus.roots.find((r) => r.root === root)
    ?? { root, core_meaning: root, jussive_vowel: 'damma' as const };
  const attested = new Set(
    corpus.proper_nouns
      .filter((p) => p.category === 'attested')
      .map((p) => stripDiacritics(p.surface)),
  );
  const seen = new Set<string>();
  const out: RootFamilyEntry[] = [];
  for (const pattern of corpus.patterns) {
    try {
      const s = synthesizeWord(rootEntry as never, pattern);
      if (seen.has(s.word)) continue;
      seen.add(s.word);
      out.push({
        word: s.word,
        pattern: s.pattern,
        role: s.role,
        meaning: s.structural_meaning,
        attested: attested.has(stripDiacritics(s.word)),
      });
    } catch { /* pattern not applicable to this root class */ }
  }
  return out.sort((a, b) => Number(b.attested) - Number(a.attested));
}
