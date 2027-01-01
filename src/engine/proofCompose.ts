import type { SoilAtom, ProvenanceTier } from './soilIr';
const TIER_RANK: Record<ProvenanceTier, number> = { USER: 4, AXIOM: 3, STRUCTURED: 2, WEB_PROSE: 1 };

/**
 * Mixed-relation proof composition (general reasoning core).
 * Finite relation algebra over typed soil atoms: relations compose
 * like operators — is_a∘part_of, part_of∘is_a, contains∘is_a,
 * comparative transitivity/inverse, property inheritance through
 * is_a, negative is_a propagation, numeric-attr comparative
 * derivation. Every derived atom inherits the weakest premise tier,
 * stays verified:false (Mohamed is the verifier), and carries its
 * chain in provenance. Direct atoms always outrank derived ones at
 * equal tier in defeasible resolution (base atoms come first).
 * Undecidable goals stay UNPROVED — composition never invents a
 * relation the algebra does not license (e.g. part_of∘contains
 * does NOT yield contains).
 */
const COMPOSE: Record<string, Record<string, string>> = {
  is_a: { is_a: 'is_a', part_of: 'part_of', contains: 'contains' },
  part_of: { part_of: 'part_of', is_a: 'part_of' },
  contains: { contains: 'contains', is_a: 'contains', part_of: 'part_of' },
  causes: { causes: 'causes' },
  depends_on: { depends_on: 'depends_on' },
  // equality is an equivalence: equals∘equals/is_a/part_of/contains
  // transports the relation across the equal term (تساوي algebra).
  equals: { equals: 'equals', is_a: 'is_a', part_of: 'part_of', contains: 'contains' },
};
const weakest = (a: ProvenanceTier, b: ProvenanceTier): ProvenanceTier =>
  TIER_RANK[a] <= TIER_RANK[b] ? a : b;
const key = (a: SoilAtom) => `${a.predicate}|${a.args.join(',')}|${a.polarity}`;
const compPred = (p: string) => p.match(/^(less|more)_(.+)_than$/);
/** Causal-direction verb classes (Form IV semantics): down-verbs and
 *  up-verbs compose through a state-qualified middle entity —
 *  reduce(drought, river_flow) ∘ lower(reduced_river_flow, reservoir)
 *  ⇒ causes/lower(drought, reservoir). The middle term is entity ×
 *  state (reduced/low/increased/high …); stripping the state prefix
 *  must land exactly on the other side's entity. */
const CAUSAL_DOWN = new Set(['reduce', 'reduces', 'lower', 'lowers', 'decrease', 'decreases',
  'restrict', 'restricts', 'limit', 'limits', 'diminish', 'diminishes', 'shrink', 'shrinks']);
const CAUSAL_UP = new Set(['increase', 'increases', 'raise', 'raises', 'boost', 'boosts',
  'expand', 'expands', 'grow', 'grows', 'elevate', 'elevates']);
const causalSign = (p: string): 'down' | 'up' | 'neutral' | null =>
  p === 'causes' ? 'neutral' : CAUSAL_DOWN.has(p) ? 'down' : CAUSAL_UP.has(p) ? 'up' : null;
const STATE_PREFIX = /^(?:reduced|lowered|decreased|diminished|restricted|limited|low|increased|raised|elevated|boosted|expanded|high)_/;
const stateBase = (e: string) => e.replace(STATE_PREFIX, '');

export function composeReasoning(atoms: readonly SoilAtom[]): SoilAtom[] {
  const base = atoms.filter((a) => a.args.length >= 1 && a.args.every(Boolean));
  const known = new Map<string, SoilAtom>();
  for (const a of base) if (!known.has(key(a))) known.set(key(a), a);
  const derived: SoilAtom[] = [];
  const add = (pred: string, args: string[], pol: 'POSITIVE' | 'NEGATIVE',
    p1: SoilAtom, p2: SoilAtom, rule: string): boolean => {
    if (args.length === 2 && args[0] === args[1] && pol === 'POSITIVE' && pred !== 'is_a') return false;
    const tier = weakest(p1.provenance.tier, p2.provenance.tier);
    const cand: SoilAtom = {
      id: `COMPOSE-${pred}-${args.join('-')}-${pol}`, root: p1.root, wazn: p1.wazn,
      predicate: pred, args, polarity: pol, verified: false,
      provenance: { tier, source: `proof-compose:${rule}`,
        claim: `${p1.predicate}(${p1.args.join(', ')}) ∘ ${p2.predicate}(${p2.args.join(', ')}) ⇒ ${pred}(${args.join(', ')}) [${rule}, weakest ${tier}]` },
    };
    const k = key(cand); const prev = known.get(k);
    if (prev) {
      // keep strongest weakest-link derivation; direct atoms never replaced
      if (!prev.id.startsWith('COMPOSE-') || TIER_RANK[prev.provenance.tier] >= TIER_RANK[tier]) return false;
      const at = derived.findIndex((d) => key(d) === k);
      if (at >= 0) derived[at] = cand;
      known.set(k, cand); return true;
    }
    known.set(k, cand); derived.push(cand); return true;
  };

  // numeric attr -> comparative (same attr name + unit only)
  const attrs = base.filter((a) => a.attr && a.args.length === 1);
  for (const x of attrs) for (const y of attrs) {
    if (x === y || x.attr!.name !== y.attr!.name || x.attr!.unit !== y.attr!.unit) continue;
    if (x.attr!.value < y.attr!.value)
      add(`less_${x.attr!.name}_than`, [x.args[0], y.args[0]], 'POSITIVE', x, y, 'attr-comparative');
    if (x.attr!.value > y.attr!.value)
      add(`more_${x.attr!.name}_than`, [x.args[0], y.args[0]], 'POSITIVE', x, y, 'attr-comparative');
  }

  for (let round = 0; round < 6 && derived.length < 500; round++) {
    const all = [...known.values()];
    const bin = all.filter((a) => a.args.length === 2);
    let grew = false;
    for (const a of bin) for (const b of bin) {
      // Causal state linking: exact middle, or state-qualified middle
      // (river_flow ~ reduced_river_flow) with causal verbs both sides.
      const sa = causalSign(a.predicate), sb = causalSign(b.predicate);
      if (sa && sb && a.polarity === 'POSITIVE' && b.polarity === 'POSITIVE' &&
          stateBase(a.args[1]) === stateBase(b.args[0]) &&
          (a.args[1] !== b.args[0] || (a.predicate !== 'causes' && b.predicate !== 'causes'))) {
        grew = add('causes', [a.args[0], b.args[1]], 'POSITIVE', a, b,
          `causal-state:${a.predicate}∘${b.predicate}`) || grew;
        // Same-direction chain keeps the final verb (down∘down ⇒ the
        // head ultimately restricts/lowers the tail); sign-flip chains
        // yield causes only, never the flipped verb.
        if (sa === sb && sb !== 'neutral')
          grew = add(b.predicate, [a.args[0], b.args[1]], 'POSITIVE', a, b,
            `causal-state:${a.predicate}∘${b.predicate}`) || grew;
        if (a.args[1] !== b.args[0]) continue;
      }
      if (a.args[1] !== b.args[0]) continue;
      const ca = compPred(a.predicate); const cb = compPred(b.predicate);
      if (ca && cb && ca[2] === cb[2] && ca[1] === cb[1] && a.polarity === 'POSITIVE' && b.polarity === 'POSITIVE') {
        grew = add(a.predicate, [a.args[0], b.args[1]], 'POSITIVE', a, b, 'comparative-trans') || grew;
        continue;
      }
      const out = COMPOSE[a.predicate]?.[b.predicate];
      if (!out) continue;
      if (a.polarity === 'POSITIVE' && b.polarity === 'POSITIVE')
        grew = add(out, [a.args[0], b.args[1]], 'POSITIVE', a, b, `${a.predicate}∘${b.predicate}`) || grew;
      else if (a.polarity === 'POSITIVE' && b.polarity === 'NEGATIVE' && (out === 'is_a' || out === 'part_of'))
        grew = add(out, [a.args[0], b.args[1]], 'NEGATIVE', a, b, `${a.predicate}∘¬${b.predicate}`) || grew;
    }
    // comparative inverse: less_X_than(x,y) ⇔ more_X_than(y,x)
    for (const a of bin) {
      const c = compPred(a.predicate);
      if (c && a.polarity === 'POSITIVE')
        grew = add(`${c[1] === 'less' ? 'more' : 'less'}_${c[2]}_than`,
          [a.args[1], a.args[0]], 'POSITIVE', a, a, 'comparative-inverse') || grew;
    }
    // equality symmetry: equals(x,y) ⇒ equals(y,x)
    for (const a of bin) {
      if (a.predicate === 'equals' && a.polarity === 'POSITIVE')
        grew = add('equals', [a.args[1], a.args[0]], 'POSITIVE', a, a, 'equals-symmetry') || grew;
    }
    // property inheritance: is_a/equals(x,y) + P(y) ⇒ P(x), single-arg
    // P only, never attr/comparative; direct ¬P(x) defeats in resolution.
    const props = all.filter((a) => a.args.length === 1 && !a.attr && a.polarity === 'POSITIVE');
    for (const a of bin) {
      if ((a.predicate !== 'is_a' && a.predicate !== 'equals') || a.polarity !== 'POSITIVE') continue;
      for (const p of props) {
        if (p.args[0] !== a.args[1]) continue;
        grew = add(p.predicate, [a.args[0]], 'POSITIVE', a, p, 'property-inheritance') || grew;
      }
    }
    if (!grew) break;
  }
  return derived.slice(0, 500);
}
