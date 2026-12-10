import { stripDiacritics } from './lexicon';

export interface V7Partition {
  id: string;
  whole: string;
  parts: string[];
}

export interface V7DisjointGroup {
  id: string;
  name: string;
  places: string[];
}

export interface V7CommonsensePack {
  schema: string;
  partitions: V7Partition[];
  disjointGroups: V7DisjointGroup[];
}

export interface NominalSubsumptionEdgeLike {
  id: string;
  childArabic: string;
  parentArabic: string;
}

/** Partitions are subsumptions: each part is-a the whole (طفل = ولد + بنت). */
export function commonsenseToSubsumptions(pack: V7CommonsensePack): NominalSubsumptionEdgeLike[] {
  const edges: NominalSubsumptionEdgeLike[] = [];
  for (const p of pack.partitions) {
    for (const part of p.parts) {
      edges.push({ id: `PART-${p.id}-${part}`, childArabic: part, parentArabic: p.whole });
    }
  }
  return edges;
}

/** Transitive IS-A over subsumption edges (v7 commonsense partitions included). */
export function isSubsumed(
  edges: NominalSubsumptionEdgeLike[],
  child: string,
  parent: string,
): boolean {
  const c = stripDiacritics(child);
  const p = stripDiacritics(parent);
  if (c === p) return true;
  const adj = new Map<string, string[]>();
  for (const e of edges) {
    const cs = stripDiacritics(e.childArabic);
    const ps = stripDiacritics(e.parentArabic);
    if (!adj.has(cs)) adj.set(cs, []);
    adj.get(cs)!.push(ps);
  }
  const seen = new Set<string>([c]);
  const queue = [c];
  while (queue.length) {
    const cur = queue.pop()!;
    for (const next of adj.get(cur) ?? []) {
      if (next === p) return true;
      if (seen.has(next)) continue;
      seen.add(next);
      queue.push(next);
    }
  }
  return false;
}

/** Two places are disjoint when they co-occur in one v7 disjoint group. */
export function areDisjoint(groups: V7DisjointGroup[], a: string, b: string): boolean {
  const x = stripDiacritics(a);
  const y = stripDiacritics(b);
  return groups.some((g) => {
    const s = new Set(g.places.map((p) => stripDiacritics(p)));
    return s.has(x) && s.has(y);
  });
}