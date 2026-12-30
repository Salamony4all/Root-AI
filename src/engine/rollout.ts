import { DEFAULT_LEXICON, LexiconCorpus } from './lexicon';
import { validateAndImportBulkRootPack } from './lexiconIndex';
import { disambiguateUnvoweledSentence, isUnvoweledOrPartiallyVoweled } from './unvoweledBeam';
import { verifySentence } from './verifier';

export const V6_ROM_URL = '/data/v6-roots.pack.json?v=2';
// Noun attestation split in two (provider push size limit); loader merges
// both halves in order — corpus identical to the single pack.
export const V8_ATTESTATION_URLS = [
  '/data/v8-attestation-1.pack.json',
  '/data/v8-attestation-2.pack.json',
];
export const V8_VERB_ATTESTATION_URL = '/data/v8-verb-attestation.pack.json';
export const FULL_NOUNS_URL = '/data/v6-nouns.pack.json';
export const NAMES_URL = '/data/v7-names.pack.json';

/**
 * Full soil tier (measured 2026-12-29): full 34k nouns + names +
 * noun/verb attestation. Sealed dev DIS 15->20, curriculum 34->35;
 * latency ~1.3s/sent curriculum vs 0.66s filtered. Load on escalation,
 * not seed path. Returns null on any failure.
 */
export async function loadFullSoilCorpus(
  baseCorpus: LexiconCorpus,
): Promise<LexiconCorpus | null> {
  try {
    // Parallel fetch, canonical import order, index deferred to first
    // use (built once, not after every pack). Corpus identical.
    const urls = [FULL_NOUNS_URL, NAMES_URL, ...V8_ATTESTATION_URLS, V8_VERB_ATTESTATION_URL];
    const texts = await Promise.all(urls.map(async (url) => {
      const res0 = await fetch(url);
      if (!res0.ok) throw new Error(url);
      return res0.text();
    }));
    let corpus = baseCorpus;
    for (const text of texts) {
      const res = validateAndImportBulkRootPack(text, corpus, undefined, { deferIndex: true });
      if (!res.valid || !res.corpus) return null;
      corpus = res.corpus;
    }
    return corpus;
  } catch {
    return null;
  }
}

/**
 * Load the attestation pack (vocalized noun stems from Wiktionary via
 * kaikki.org, CC BY-SA) on top of `baseCorpus`. Entries are category
 * 'attested': tie-breaking evidence only — they never generate
 * candidates or alter search cost. Returns null on any failure.
 */
export async function loadAttestationCorpus(
  baseCorpus: LexiconCorpus,
): Promise<LexiconCorpus | null> {
  try {
    const texts = await Promise.all(V8_ATTESTATION_URLS.map(async (url) => {
      const res0 = await fetch(url);
      if (!res0.ok) throw new Error(url);
      return res0.text();
    }));
    let corpus = baseCorpus;
    for (const text of texts) {
      const res = validateAndImportBulkRootPack(text, corpus, undefined, { deferIndex: true });
      if (!res.valid || !res.corpus) return null;
      corpus = res.corpus;
    }
    return corpus;
  } catch {
    return null;
  }
}

/**
 * Load the v6 root pack through the gatekeeper, merging on top of `baseCorpus`
 * so any dictionary or noun enrichment already loaded is preserved.
 * Returns null when the pack is missing, rejected, or the fetch fails.
 */
export async function loadV6RomCorpus(
  baseCorpus: LexiconCorpus = DEFAULT_LEXICON,
): Promise<LexiconCorpus | null> {
  try {
    const res0 = await fetch(V6_ROM_URL);
    if (!res0.ok) return null;
    const res = validateAndImportBulkRootPack(await res0.text(), baseCorpus);
    return res.valid && res.corpus ? res.corpus : null;
  } catch {
    return null;
  }
}

export type RolloutReason =
  | 'seed-verified'
  | 'seed-tie'
  | 'seed-halt'
  | 'rom-unavailable'
  | 'already-extended';

export interface RolloutResult {
  corpus: LexiconCorpus;
  escalated: boolean;
  reason: RolloutReason;
}

/**
 * Seed-first / expand-on-unknown. Never expand to break a tie: an ambiguity is
 * a correct refusal, not a missing word. Only a hard halt on the seed (after
 * checking unvoweled beam when input is unvoweled) justifies loading the v6 ROM.
 */
export const BULK_ROM_MIN_ROOTS = 500;

export async function selectTurnCorpus(
  text: string,
  seed: LexiconCorpus,
  loadRom: () => Promise<LexiconCorpus | null> = () => loadV6RomCorpus(seed),
): Promise<RolloutResult> {
  if (seed.roots.length >= BULK_ROM_MIN_ROOTS) {
    return { corpus: seed, escalated: false, reason: 'already-extended' };
  }

  const probe = verifySentence(text, seed);
  if (probe.status === 'VERIFIED') {
    return { corpus: seed, escalated: false, reason: 'seed-verified' };
  }
  if (probe.status === 'HALT' && (probe as { ambiguityTie?: boolean }).ambiguityTie) {
    return { corpus: seed, escalated: false, reason: 'seed-tie' };
  }
  if (probe.status !== 'HALT') {
    return { corpus: seed, escalated: false, reason: 'seed-verified' };
  }

  if (isUnvoweledOrPartiallyVoweled(text)) {
    const beamProbe = disambiguateUnvoweledSentence(text, seed);
    if (beamProbe.status === 'DISAMBIGUATED') {
      return { corpus: seed, escalated: false, reason: 'seed-verified' };
    }
    if (beamProbe.status === 'AMBIGUOUS_TIE') {
      return { corpus: seed, escalated: false, reason: 'seed-tie' };
    }
  }

  const rom = await loadRom();
  if (!rom) return { corpus: seed, escalated: false, reason: 'rom-unavailable' };
  return { corpus: rom, escalated: true, reason: 'seed-halt' };
}