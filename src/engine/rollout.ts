import { DEFAULT_LEXICON, LexiconCorpus } from './lexicon';
import { validateAndImportBulkRootPack } from './lexiconIndex';
import { disambiguateUnvoweledSentence, isUnvoweledOrPartiallyVoweled } from './unvoweledBeam';
import { verifySentence } from './verifier';

export const V6_ROM_URL = '/data/v6-roots.pack.json?v=2';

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