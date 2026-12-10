import { DEFAULT_LEXICON, LexiconCorpus } from './lexicon';
import { validateAndImportBulkRootPack } from './lexiconIndex';
import { verifySentence } from './verifier';

export const V6_ROM_URL = '/data/v6-roots.pack.json?v=2';

/**
 * Load the v6 root pack through the gatekeeper. Returns null when the pack is
 * missing, rejected, or the fetch fails — the caller then stays on the seed.
 */
export async function loadV6RomCorpus(): Promise<LexiconCorpus | null> {
  try {
    const res0 = await fetch(V6_ROM_URL);
    if (!res0.ok) return null;
    const res = validateAndImportBulkRootPack(await res0.text(), DEFAULT_LEXICON);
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
 * a correct refusal, not a missing word. Only a hard halt on the seed justifies
 * the larger corpus, and only if it yields a different corpus.
 */
export async function selectTurnCorpus(
  text: string,
  seed: LexiconCorpus,
  loadRom: () => Promise<LexiconCorpus | null> = loadV6RomCorpus,
): Promise<RolloutResult> {
  if (seed.roots.length > DEFAULT_LEXICON.roots.length) {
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

  const rom = await loadRom();
  if (!rom) return { corpus: seed, escalated: false, reason: 'rom-unavailable' };
  return { corpus: rom, escalated: true, reason: 'seed-halt' };
}