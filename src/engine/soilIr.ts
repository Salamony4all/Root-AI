import type { IRAtom, IRFactNode, IRRuleNode } from './canonicalIR';
import { solveDefeasibleGoal, type AbductiveGap } from './defeasibleSolver';
import { extractRootFromBareStem } from './unzipper';
import { DEFAULT_LEXICON, type LexiconCorpus } from './lexicon';

/**
 * Soil -> Arabic Algebraic IR -> Solver loop (#1 architectural leap).
 * Finite algebra, infinite knowledge: fetched prose is compiled into
 * typed (Root, Wazn-Operator, Arguments, Provenance) atoms, tagged
 * unverified, so Horn/E-graph reasoning can use new world knowledge
 * on turn 2 — not just display it. Precedence is defeasible:
 * verified user premise > algebraic axiom > structured data > web prose.
 * A derived conclusion from soil atoms is growth, never VERIFIED.
 */
export type ProvenanceTier = 'USER' | 'AXIOM' | 'STRUCTURED' | 'WEB_PROSE';
export const TIER_RANK: Record<ProvenanceTier, number> = { USER: 4, AXIOM: 3, STRUCTURED: 2, WEB_PROSE: 1 };

export type WaznOperator =
  | 'FORM_I_ACTION'      // فَعَلَ action
  | 'FORM_IV_CAUSATIVE'  // أَفْعَلَ precondition -> effect
  | 'FORM_VII_RESULTANT' // اِنْفَعَلَ resultant state
  | 'FORM_VI_MUTUAL'     // تَفَاعَلَ mutual interaction
  | 'IS_A' | 'PROPERTY' | 'COMPARATIVE' | 'ATTR_VALUE';

export interface SoilAtom {
  id: string;
  root: string;
  wazn: WaznOperator;
  predicate: string;
  args: string[];
  polarity: 'POSITIVE' | 'NEGATIVE';
  provenance: { tier: ProvenanceTier; source: string; claim: string };
  verified: false;
  attr?: { name: string; value: number; unit: string };
}

const STOP = new Set(['the','a','an','is','are','was','were','be','been','about','approximately','it','its','this','that','of','on','in','to','than','because','due']);
export function normalizeSoilKey(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9\u0621-\u064a]+/g, '_').replace(/^_+|_+$/g, '')
    .split('_').filter((w) => w && !STOP.has(w)).join('_');
}
function displayKey(s: string): string { return normalizeSoilKey(s).replace(/_/g, ' '); }

/** Root of a term: Arabic terms via pattern-template extraction;
 *  other terms by consonant-skeleton algebra (finite, no lookup map). */
export function soilRootOf(term: string, corpus: LexiconCorpus = DEFAULT_LEXICON): string {
  const ar = term.match(/[\u0621-\u064a]+/)?.[0];
  if (ar) { const r = extractRootFromBareStem(ar, corpus); if (r && !r.includes('NON')) return r; }
  const skel = normalizeSoilKey(term).replace(/_/g, '').replace(/[aeiou]/g, '');
  return (skel.slice(0, 3).split('').join('-') || normalizeSoilKey(term));
}

let seq = 0;
function atom(p: Omit<SoilAtom, 'id' | 'verified'>): SoilAtom {
  return { ...p, id: `SOIL-${++seq}`, verified: false };
}

/**
 * Compile soil claims into typed atoms by finite structural grammar:
 * copula IS_A/property, comparative, numeric attribute, causative
 * (Form IV), mutual (Form VI), resultant (Form VII), generic S-V-O
 * (Form I). Unparseable claims yield no atom — never invented.
 */
export function compileSoilClaims(
  claims: readonly string[], source: string,
  tier: ProvenanceTier = 'WEB_PROSE', corpus: LexiconCorpus = DEFAULT_LEXICON,
): SoilAtom[] {
  const out: SoilAtom[] = [];
  const prov = (claim: string) => ({ tier, source, claim });
  for (const raw of claims) {
    const claim = raw.replace(/\s+/g, ' ').trim().replace(/[.!?]+$/, '');
    let m: RegExpMatchArray | null;
    // Numeric attribute: "The density of ice is about 0.92 g/cm3"
    if ((m = claim.match(/^(?:the\s+)?([a-z][a-z ]*?)\s+of\s+([a-z][a-z ]*?)\s+is\s+(?:about\s+)?(-?\d+(?:\.\d+)?)\s*([a-z0-9/%^]*)$/i))) {
      const [, attr, ent, val, unit] = m;
      out.push(atom({ root: soilRootOf(attr, corpus), wazn: 'ATTR_VALUE', predicate: normalizeSoilKey(attr),
        args: [normalizeSoilKey(ent)], polarity: 'POSITIVE', provenance: prov(raw),
        attr: { name: normalizeSoilKey(attr), value: Number(val), unit } }));
      continue;
    }
    // Comparative handled per causal part below
    if (false && (m = claim.match(/^(.+?)\s+is\s+(less|more)\s+([a-z]+)\s+than\s+(.+)$/i))) {
      const [, subj, dir, adj, obj] = m;
      out.push(atom({ root: soilRootOf(adj, corpus), wazn: 'COMPARATIVE',
        predicate: `${dir.toLowerCase()}_${normalizeSoilKey(adj)}_than`,
        args: [normalizeSoilKey(subj), normalizeSoilKey(obj)], polarity: 'POSITIVE', provenance: prov(raw) }));
      continue;
    }
    // Causative Form IV: "X causes/leads to/results in Y" (+ because-clause split)
    const causalParts = claim.split(/\s+because\s+/i);
    const headSubject = causalParts[0].split(/\s+/)[0];
    for (const rawPart of causalParts) {
      const part = rawPart.replace(/^it\s+is\b/i, `${headSubject} is`);
      if ((m = part.match(/^(.+?)\s+is\s+(less|more)\s+([a-z]+)\s+than\s+(.+)$/i))) {
        out.push(atom({ root: soilRootOf(m[3], corpus), wazn: 'COMPARATIVE',
          predicate: `${m[2].toLowerCase()}_${normalizeSoilKey(m[3])}_than`,
          args: [normalizeSoilKey(m[1]), normalizeSoilKey(m[4])], polarity: 'POSITIVE', provenance: prov(raw) }));
      } else if ((m = part.match(/^(.+?)\s+(?:causes?|leads to|results in|produces?|makes?)\s+(.+)$/i))) {
        out.push(atom({ root: 'س-ب-ب', wazn: 'FORM_IV_CAUSATIVE', predicate: 'causes',
          args: [normalizeSoilKey(m[1]), normalizeSoilKey(m[2])], polarity: 'POSITIVE', provenance: prov(raw) }));
      } else if ((m = part.match(/^(.+?)\s+is\s+(not\s+)?(?:a|an|the)\s+(.+)$/i))) {
        const neg = Boolean(m[2]);
        out.push(atom({ root: soilRootOf(m[3], corpus), wazn: 'IS_A', predicate: 'is_a',
          args: [normalizeSoilKey(m[1]), normalizeSoilKey(m[3])],
          polarity: neg ? 'NEGATIVE' : 'POSITIVE', provenance: prov(raw) }));
      } else if ((m = part.match(/^(.+?)\s+(?:is|are|was|were)\s+(not\s+)?([a-z][a-z ]*)$/i)) && !/\b(less|more)\b/i.test(part)) {
        out.push(atom({ root: soilRootOf(m[3], corpus), wazn: 'PROPERTY', predicate: normalizeSoilKey(m[3]),
          args: [normalizeSoilKey(m[1])], polarity: m[2] ? 'NEGATIVE' : 'POSITIVE', provenance: prov(raw) }));
      } else if ((m = part.match(/^([A-Z][\w ]*?|[a-z]+)\s+(interacts? with|reacts? with)\s+(.+)$/i))) {
        out.push(atom({ root: 'ف-ع-ل', wazn: 'FORM_VI_MUTUAL', predicate: 'interacts_with',
          args: [normalizeSoilKey(m[1]), normalizeSoilKey(m[3])], polarity: 'POSITIVE', provenance: prov(raw) }));
      } else if ((m = part.match(/^(.+?)\s+(floats?|sinks?|melts?|freezes?|evaporates?|condenses?|expands?|contracts?|orbits?|rotates?|revolves?|absorbs?|reflects?|scatters?)\s*(?:on|in|around|from|into)?\s*(.*)$/i))) {
        const verb = m[2].toLowerCase().replace(/s$/, '');
        const args = [normalizeSoilKey(m[1]), ...(m[3] ? [normalizeSoilKey(m[3])] : [])].filter(Boolean);
        out.push(atom({ root: soilRootOf(verb, corpus), wazn: 'FORM_I_ACTION', predicate: verb,
          args, polarity: 'POSITIVE', provenance: prov(raw) }));
      }
    }
    // because-clause as causative link between the two compiled sides
    if (causalParts.length === 2) {
      const subj = normalizeSoilKey(causalParts[0].split(/\s+/).slice(0, 2).join(' '));
      out.push(atom({ root: 'س-ب-ب', wazn: 'FORM_IV_CAUSATIVE', predicate: 'causes',
        args: [normalizeSoilKey(causalParts[1]), subj], polarity: 'POSITIVE', provenance: prov(raw) }));
    }
  }
  return out.filter((a) => a.args.every(Boolean));
}

/** Defeasible precedence: same predicate+args, opposite polarity (or
 *  conflicting attr value) — higher tier wins, loser named defeated. */
export function resolveSoilAtoms(atoms: readonly SoilAtom[]): { kept: SoilAtom[]; defeated: SoilAtom[] } {
  const groups = new Map<string, SoilAtom[]>();
  for (const a of atoms) {
    const k = `${a.predicate}|${a.args.join(',')}`;
    groups.set(k, [...(groups.get(k) ?? []), a]);
  }
  const kept: SoilAtom[] = []; const defeated: SoilAtom[] = [];
  for (const g of groups.values()) {
    const sorted = [...g].sort((x, y) => TIER_RANK[y.provenance.tier] - TIER_RANK[x.provenance.tier]);
    const winner = sorted[0];
    kept.push(winner);
    for (const a of sorted.slice(1)) {
      const conflict = a.polarity !== winner.polarity
        || (a.attr && winner.attr && a.attr.value !== winner.attr.value);
      if (conflict) defeated.push(a); else kept.push(a);
    }
  }
  return { kept, defeated };
}

function atomToIR(a: SoilAtom): IRAtom {
  const term = (k: string) => ({ kind: 'CONST' as const, key: k, display: displayKey(k) });
  // is_a as PRED so type position can be a variable in Horn rules
  return { kind: 'PRED', predKey: a.predicate, predDisplay: displayKey(a.predicate),
    args: a.args.map(term), polarity: a.polarity, arabicRoot: a.root, grounded: false };
}

/** Algebraic axiom rules over wazn operators (finite): IS_A transitivity,
 *  causative chain, mutual symmetry, resultant from causative. */
export function waznAxiomRules(): IRRuleNode[] {
  const v = (name: string) => ({ kind: 'VAR' as const, name });
  const pred = (p: string, args: ReturnType<typeof v>[]): IRAtom =>
    ({ kind: 'PRED', predKey: p, predDisplay: p, args, polarity: 'POSITIVE', arabicRoot: null, grounded: true });
  const isA = (s: ReturnType<typeof v>, t: string): IRAtom => pred('is_a', [s, v(t)]);
  return [
    { kind: 'RULE', id: 'AX-ISA-TRANS', forallVars: ['x', 'y', 'z'],
      premises: [isA(v('x'), 'y'), isA(v('y'), 'z')], conclusion: isA(v('x'), 'z'),
      rawText: 'is_a transitivity', language: 'en' },
    { kind: 'RULE', id: 'AX-CAUSE-CHAIN', forallVars: ['x', 'y', 'z'],
      premises: [pred('causes', [v('x'), v('y')]), pred('causes', [v('y'), v('z')])],
      conclusion: pred('causes', [v('x'), v('z')]), rawText: 'Form IV causative chain', language: 'en' },
    { kind: 'RULE', id: 'AX-MUTUAL-SYM', forallVars: ['x', 'y'],
      premises: [pred('interacts_with', [v('x'), v('y')])],
      conclusion: pred('interacts_with', [v('y'), v('x')]), rawText: 'Form VI mutual symmetry', language: 'en' },
  ];
}

export interface SoilSolveResult {
  status: 'PROVED_TRUE' | 'PROVED_FALSE' | 'UNPROVED';
  explanation: string;
  provenance: string[];
  defeated: SoilAtom[];
  abduction: { missingPremise: string; lookupQuery: string; question: string } | null;
  verified: false;
}

/** Parse a turn-2 yes/no goal into an atom-shaped query, or null. */
export function parseSoilGoal(input: string): SoilAtom | null {
  const s = input.trim().replace(/[?.!]+$/, '');
  let m: RegExpMatchArray | null;
  if ((m = s.match(/^is\s+(.+?)\s+(?:a|an|the)\s+(.+)$/i))) {
    return atom({ root: soilRootOf(m[2]), wazn: 'IS_A', predicate: 'is_a',
      args: [normalizeSoilKey(m[1]), normalizeSoilKey(m[2])], polarity: 'POSITIVE',
      provenance: { tier: 'USER', source: 'query', claim: input } });
  }
  if ((m = s.match(/^does\s+(.+?)\s+(cause|interact with)\s+(.+)$/i))) {
    const pred = m[2].toLowerCase().startsWith('cause') ? 'causes' : 'interacts_with';
    return atom({ root: 'س-ب-ب', wazn: pred === 'causes' ? 'FORM_IV_CAUSATIVE' : 'FORM_VI_MUTUAL',
      predicate: pred, args: [normalizeSoilKey(m[1]), normalizeSoilKey(m[3])], polarity: 'POSITIVE',
      provenance: { tier: 'USER', source: 'query', claim: input } });
  }
  if ((m = s.match(/^does\s+(.+?)\s+([a-z]+)(?:\s+(?:on|in|around)\s+(.+))?$/i))) {
    return atom({ root: soilRootOf(m[2]), wazn: 'FORM_I_ACTION', predicate: m[2].toLowerCase(),
      args: [normalizeSoilKey(m[1]), ...(m[3] ? [normalizeSoilKey(m[3])] : [])], polarity: 'POSITIVE',
      provenance: { tier: 'USER', source: 'query', claim: input } });
  }
  if ((m = s.match(/^is\s+(.+?)\s+(less|more)\s+([a-z]+)\s+than\s+(.+)$/i))) {
    return atom({ root: soilRootOf(m[3]), wazn: 'COMPARATIVE',
      predicate: `${m[2].toLowerCase()}_${normalizeSoilKey(m[3])}_than`,
      args: [normalizeSoilKey(m[1]), normalizeSoilKey(m[4])], polarity: 'POSITIVE',
      provenance: { tier: 'USER', source: 'query', claim: input } });
  }
  return null;
}

/** Reason over accumulated soil atoms. Conclusion stays unverified
 *  growth with provenance; unproved -> active abduction. */
export function solveSoilGoal(goal: SoilAtom, atoms: readonly SoilAtom[]): SoilSolveResult {
  const { kept, defeated } = resolveSoilAtoms(atoms);
  const facts: IRFactNode[] = kept.filter((a) => !a.attr).map((a) => ({
    kind: 'FACT', id: a.id, atoms: [atomToIR(a)],
    provenance: `${a.provenance.tier}:${a.provenance.source}`, rawText: a.provenance.claim,
    language: 'en', anaphora: [],
  }));
  const res = solveDefeasibleGoal({
    goal: atomToIR(goal), irFacts: facts, irAttrFacts: [], irRules: waznAxiomRules(), language: 'en',
  });
  const provenance = kept.map((a) => `${a.predicate}(${a.args.join(', ')}) [${a.root}/${a.wazn}] ← ${a.provenance.tier} ${a.provenance.source}`);
  if (res.status !== 'UNPROVED') {
    return { status: res.status, explanation: res.explanationEn, provenance, defeated, abduction: null, verified: false };
  }
  const gap: AbductiveGap | undefined = res.abductiveGaps?.[0];
  const missing = gap?.promptEn ?? `Missing premise linking ${goal.args.join(' and ')} via ${goal.predicate}`;
  const lookup = gap?.researchTerm ?? `${displayKey(goal.args[0] ?? '')} ${displayKey(goal.predicate)}`.trim();
  return { status: 'UNPROVED', explanation: '', provenance, defeated, verified: false,
    abduction: { missingPremise: missing, lookupQuery: lookup,
      question: `To close this proof I need one premise: is ${displayKey(goal.args[0] ?? '')} linked by ${displayKey(goal.predicate)}${goal.args[1] ? ` to ${displayKey(goal.args[1])}` : ''}? Assert it, or I fetch soil for "${lookup}".` } };
}
