import type { RootEntry } from './lexicon';

export interface V7KernelEntry {
  root: string;
  kernels: string[];
  formula: string;
  head: string;
}

export type EnrichedRootEntry = RootEntry & {
  kernel?: string;
  kernelFormula?: string;
  kernelHead?: string;
};

export function attachV7Kernels(
  roots: RootEntry[],
  kernels: V7KernelEntry[],
): { enriched: number; entries: number } {
  const byRoot = new Map(kernels.map((k) => [k.root, k]));
  let enriched = 0;
  for (const root of roots) {
    const k = byRoot.get(root.root);
    if (!k) continue;
    const entry = root as EnrichedRootEntry;
    entry.kernel = k.kernels.join('; ');
    entry.kernelFormula = k.formula;
    entry.kernelHead = k.head;
    enriched++;
  }
  return { enriched, entries: kernels.length };
}