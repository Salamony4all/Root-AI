import type {
  IRAtom, IRAttrFactNode, IRFactNode, IRRuleNode, MizanIR,
} from './canonicalIR';
import type { SituationWorldState } from './situationEngine';
import { solveDefeasibleGoal, type AbductiveGap } from './defeasibleSolver';
import { extractRootFromBareStem } from './unzipper';
import { parseDocumentClaims, arRelationOf, arVerbRoot } from './clauseParser';
import { composeReasoning } from './proofCompose';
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
  | 'IS_A' | 'PROPERTY' | 'COMPARATIVE' | 'ATTR_VALUE' | 'CONDITIONAL';

export interface SoilAtom {
  id: string;
  root: string;
  wazn: WaznOperator;
  predicate: string;
  args: string[];
  polarity: 'POSITIVE' | 'NEGATIVE';
  provenance: { tier: ProvenanceTier; source: string; claim: string };
  verified: false;
  attr?: {
    name: string; value: number; unit: string;
    /** Symmetric measurement uncertainty ±σ, same unit as value
     *  (pixel-derived perception); Tabayyun compares exact rational
     *  intervals [v−σ, v+σ] instead of point values. */
    uncertainty?: number;
    /** Discrete exact count (doors, Euler characteristic): Tabayyun
     *  requires exact BigInt equality, never a % tolerance. */
    exactDiscrete?: boolean;
  };
}

const STOP = new Set(['the','a','an','is','are','was','were','be','been','about','approximately','it','its','this','that','of','on','in','to','than','because','due']);
export function normalizeSoilKey(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9\u0621-\u064a]+/g, '_').replace(/^_+|_+$/g, '')
    .split('_').filter((w) => w && !STOP.has(w)).join('_');
}
function displayKey(s: string): string { return normalizeSoilKey(s).replace(/_/g, ' '); }
/** Comparative adjective -> attribute noun by derivational algebra
 *  (dense->density, heavy->heaviness) so comparative goals match
 *  numeric-attr derivations (less_density_than). */
export function comparativeAttr(adj: string): string {
  const a = adj.toLowerCase();
  if (/se$/.test(a)) return a.replace(/se$/, 'sity');
  if (/[^aeiou]y$/.test(a)) return a.replace(/y$/, 'iness');
  return a;
}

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
    // Temporal ordering: "X happened before Y" / "X before Y" / Arabic قبل/بعد
    if ((m = claim.match(/^(.+?)(?:\s+(?:happened|occurred|came|was|took place))?\s+(before|after)\s+(.+)$/i))
        && !/\b(?:is|are)\s+(?:less|more)\b/i.test(claim)) {
      const pred = m[2].toLowerCase();
      out.push(atom({ root: pred === 'before' ? 'ق-ب-ل' : 'ب-ع-د', wazn: 'FORM_I_ACTION', predicate: pred,
        args: [normalizeSoilKey(m[1]), normalizeSoilKey(m[3])], polarity: 'POSITIVE', provenance: prov(raw) }));
      continue;
    }
    if ((m = claim.match(/^(.+?)(?:\s+(?:حدث|وقع|كان|كانت))?\s+(قبل|بعد)\s+(.+)$/))) {
      const pred = m[2] === 'قبل' ? 'before' : 'after';
      out.push(atom({ root: pred === 'before' ? 'ق-ب-ل' : 'ب-ع-د', wazn: 'FORM_I_ACTION', predicate: pred,
        args: [normalizeSoilKey(m[1]), normalizeSoilKey(m[3])], polarity: 'POSITIVE', provenance: prov(raw) }));
      continue;
    }
    // Numeric value with optional unit: "The pipe diameter is 500 (seconds)"
    // — unitless stays unitless (Tabayyun flags it), never a numeric predicate.
    if ((m = claim.match(/^(?:the\s+)?([a-z][a-z ]*?)\s+is\s+(?:about\s+|approximately\s+)?(-?\d+(?:\.\d+)?)\s*([a-z%][a-z0-9/%^]*)?$/i))) {
      out.push(atom({ root: soilRootOf(m[1], corpus), wazn: 'ATTR_VALUE', predicate: 'value',
        args: [normalizeSoilKey(m[1])], polarity: 'POSITIVE', provenance: prov(raw),
        attr: { name: 'value', value: Number(m[2]), unit: m[3] ?? '' } }));
      continue;
    }
    // Comparative handled per causal part below
    const comparativeMatch = claim.match(/^(.+?)\s+is\s+(less|more)\s+([a-z]+)\s+than\s+(.+)$/i);
    if (comparativeMatch && (false as boolean)) {
      const [, subj, dir, adj, obj] = comparativeMatch;
      out.push(atom({ root: soilRootOf(adj, corpus), wazn: 'COMPARATIVE',
        predicate: `${dir.toLowerCase()}_${comparativeAttr(adj)}_than`,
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
          predicate: `${m[2].toLowerCase()}_${comparativeAttr(m[3])}_than`,
          args: [normalizeSoilKey(m[1]), normalizeSoilKey(m[4])], polarity: 'POSITIVE', provenance: prov(raw) }));
      } else if ((m = part.match(/^(.+?)\s+(?:is|are|was|were)\s+(not\s+)?(?:a\s+|an\s+|the\s+)?(?:part|member|component|element)\s+of\s+(.+)$/i))) {
        out.push(atom({ root: 'ج-ز-ء', wazn: 'IS_A', predicate: 'part_of',
          args: [normalizeSoilKey(m[1]), normalizeSoilKey(m[3])], polarity: m[2] ? 'NEGATIVE' : 'POSITIVE', provenance: prov(raw) }));
      } else if ((m = part.match(/^(.+?)\s+(?:does not|do not|did not|cannot|can not|never)\s+causes?\s+(.+)$/i))) {
        out.push(atom({ root: 'س-ب-ب', wazn: 'FORM_IV_CAUSATIVE', predicate: 'causes',
          args: [normalizeSoilKey(m[1]), normalizeSoilKey(m[2])], polarity: 'NEGATIVE', provenance: prov(raw) }));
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
      } else if ((m = part.match(/^([A-Za-z][A-Za-z ]*?)\s+([a-z]{3,}s)\s+(.+)$/))
        && !/^(is|was|has|does)$/.test(m[2])) {
        // 3rd-person -s marks the operator slot; subject/object are arguments.
        const verb = m[2].replace(/ies$/, 'y').replace(/s$/, '');
        const op = ['contain','include','comprise','consist'].includes(verb) ? { p: 'contains', w: 'IS_A' as const } : verb === 'belong' ? { p: 'part_of', w: 'IS_A' as const }
          : ['prevent', 'increase', 'decrease'].includes(verb) ? { p: `${verb}s`, w: 'FORM_IV_CAUSATIVE' as const }
          : verb === 'depend' ? { p: 'depends_on', w: 'FORM_I_ACTION' as const }
          : { p: verb, w: 'FORM_I_ACTION' as const };
        out.push(atom({ root: soilRootOf(verb, corpus), wazn: op.w, predicate: op.p,
          args: [normalizeSoilKey(m[1]), normalizeSoilKey(m[3])], polarity: 'POSITIVE', provenance: prov(raw) }));
      }
    }
    // because-clause as causative link between the two compiled sides
    if (causalParts.length === 2) {
      const subj = normalizeSoilKey(causalParts[0].split(/\s+/).slice(0, 2).join(' '));
      out.push(atom({ root: 'س-ب-ب', wazn: 'FORM_IV_CAUSATIVE', predicate: 'causes',
        args: [normalizeSoilKey(causalParts[1]), subj], polarity: 'POSITIVE', provenance: prov(raw) }));
    }
  }
  // Whole-document compositional clauses (passive/negation/conditional/
  // coreference/multi-clause/Arabic) merge, deduped by predicate+args+polarity.
  const seen = new Set(out.map((a) => `${a.predicate}|${a.args.join(',')}|${a.polarity}`));
  // A CLAUSE-* fallback atom for a claim the structured grammar already
  // compiled is garbage (river(drought_reduces, flow)) — drop it; clause
  // atoms for uncovered claims still merge.
  const structuredClaims = new Set(out.filter((a) => !a.id.startsWith('CLAUSE-'))
    .map((a) => a.provenance.claim.toLowerCase().replace(/[.!?\s]+$/g, '').trim()));
  for (const a of parseDocumentClaims(claims.join('. '), source, tier)) {
    if (a.id.startsWith('CLAUSE-') &&
        structuredClaims.has(a.provenance.claim.toLowerCase().replace(/[.!?\s]+$/g, '').trim())) continue;
    const k = `${a.predicate}|${a.args.join(',')}|${a.polarity}`;
    if (!seen.has(k)) { seen.add(k); out.push(a); }
  }
  const seenAll = new Set<string>();
  return out.filter((a) => a.predicate && a.args.every(Boolean))
    .map((a) => ({ ...a, args: a.args.map((x) => x.split('_').slice(0, 4).join('_')) }))
    .filter((a) => { const k = `${a.predicate}|${a.args.join(',')}|${a.polarity}|${a.attr?.value ?? ''}`; if (seenAll.has(k)) return false; seenAll.add(k); return true; });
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
    { kind: 'RULE', id: 'AX-PART-TRANS', forallVars: ['x', 'y', 'z'],
      premises: [pred('part_of', [v('x'), v('y')]), pred('part_of', [v('y'), v('z')])],
      conclusion: pred('part_of', [v('x'), v('z')]), rawText: 'part_of transitivity', language: 'en' },
    { kind: 'RULE', id: 'AX-CONTAINS-PART', forallVars: ['x', 'y'],
      premises: [pred('contains', [v('x'), v('y')])],
      conclusion: pred('part_of', [v('y'), v('x')]), rawText: 'contains inverse part_of', language: 'en' },
    { kind: 'RULE', id: 'AX-PART-CONTAINS', forallVars: ['x', 'y'],
      premises: [pred('part_of', [v('y'), v('x')])],
      conclusion: pred('contains', [v('x'), v('y')]), rawText: 'part_of inverse contains', language: 'en' },
    { kind: 'RULE', id: 'AX-DEPENDS-CHAIN', forallVars: ['x', 'y', 'z'],
      premises: [pred('depends_on', [v('x'), v('y')]), pred('depends_on', [v('y'), v('z')])],
      conclusion: pred('depends_on', [v('x'), v('z')]), rawText: 'depends_on chain', language: 'en' },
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
  /** Weakest premise tier the conclusion inherits; null when UNPROVED.
   *  Even USER tier stays verified:false — Mohamed is the verifier. */
  inheritedTier: ProvenanceTier | null;
  verified: false;
}

/** Weakest (lowest-rank) tier among premises; null for no premises. */
export function weakestTier(atoms: readonly SoilAtom[]): ProvenanceTier | null {
  let weakest: ProvenanceTier | null = null;
  for (const a of atoms) {
    if (!weakest || TIER_RANK[a.provenance.tier] < TIER_RANK[weakest]) weakest = a.provenance.tier;
  }
  return weakest;
}

/** Parse a turn-2 yes/no goal into an atom-shaped query, or null. */
export function parseSoilGoal(input: string): SoilAtom | null {
  const s = input.trim().replace(/[?.!]+$/, '');
  let m: RegExpMatchArray | null;
  if ((m = s.match(/^هل\s+(.+?)\s+جزء\s+من\s+(.+)$/))) {
    return atom({ root: 'ج-ز-ء', wazn: 'IS_A', predicate: 'part_of',
      args: [normalizeSoilKey(m[1]), normalizeSoilKey(m[2])], polarity: 'POSITIVE',
      provenance: { tier: 'USER', source: 'query', claim: input } });
  }
  if ((m = s.match(/^هل\s+([\u0621-\u064a]+)\s+(.+?)\s+(?:على|من|إلى)\s+(.+)$/)) && arRelationOf(m[1])) {
    return atom({ root: arVerbRoot(m[1]), wazn: 'IS_A', predicate: arRelationOf(m[1])!,
      args: [normalizeSoilKey(m[2]), normalizeSoilKey(m[3])], polarity: 'POSITIVE',
      provenance: { tier: 'USER', source: 'query', claim: input } });
  }
  if ((m = s.match(/^is\s+(.+?)\s+(?:a\s+|an\s+|the\s+)?(?:part|member|component|element)\s+of\s+(.+)$/i))) {
    return atom({ root: 'ج-ز-ء', wazn: 'IS_A', predicate: 'part_of',
      args: [normalizeSoilKey(m[1]), normalizeSoilKey(m[2])], polarity: 'POSITIVE',
      provenance: { tier: 'USER', source: 'query', claim: input } });
  }
  if ((m = s.match(/^is\s+(.+?)\s+(?:a|an|the)\s+(.+)$/i))) {
    return atom({ root: soilRootOf(m[2]), wazn: 'IS_A', predicate: 'is_a',
      args: [normalizeSoilKey(m[1]), normalizeSoilKey(m[2])], polarity: 'POSITIVE',
      provenance: { tier: 'USER', source: 'query', claim: input } });
  }
  if ((m = s.match(/^(?:do|does|did)\s+(.+)$/i)) && !/\b(cause|interact with|contain|include|belong|consist|depend on|prevent|increase|decrease|require)\b/i.test(m[1])) {
    const toks=m[1].split(/\s+/).filter(Boolean);
    const vi=/^(the|a|an)$/i.test(toks[0])?2:1;
    if(toks.length>vi+1){const verb=toks[vi].toLowerCase().replace(/ies$/,'y').replace(/s$/,'');
      return atom({root:soilRootOf(verb),wazn:'FORM_I_ACTION',predicate:verb,
        args:[normalizeSoilKey(toks.slice(0,vi).join(' ')),normalizeSoilKey(toks.slice(vi+1).join(' '))],polarity:'POSITIVE',
        provenance:{tier:'USER',source:'query',claim:input}});}
  }
  if ((m = s.match(/^does\s+(.+?)\s+(cause|interact with)\s+(.+)$/i))) {
    const pred = m[2].toLowerCase().startsWith('cause') ? 'causes' : 'interacts_with';
    return atom({ root: 'س-ب-ب', wazn: pred === 'causes' ? 'FORM_IV_CAUSATIVE' : 'FORM_VI_MUTUAL',
      predicate: pred, args: [normalizeSoilKey(m[1]), normalizeSoilKey(m[3])], polarity: 'POSITIVE',
      provenance: { tier: 'USER', source: 'query', claim: input } });
  }
  if ((m = s.match(/^is\s+(.+?)\s+(?:a\s+)?part of\s+(.+)$/i))) {
    return atom({ root: 'ج-ز-ء', wazn: 'IS_A', predicate: 'part_of',
      args: [normalizeSoilKey(m[1]), normalizeSoilKey(m[2])], polarity: 'POSITIVE',
      provenance: { tier: 'USER', source: 'query', claim: input } });
  }
  if ((m = s.match(/^does\s+(.+?)\s+(contain|include|belong to|consist of|depend on|prevent|increase|decrease|require)\s+(.+)$/i))) {
    const verb = m[2].toLowerCase().replace(' ', '_');
    return atom({ root: soilRootOf(verb), wazn: 'FORM_I_ACTION',
      predicate: verb === 'depend_on' ? 'depends_on' : verb === 'belong_to' ? 'part_of' : ['contain','include','consist_of'].includes(verb) ? 'contains' : `${verb}s`,
      args: [normalizeSoilKey(m[1]), normalizeSoilKey(m[3])], polarity: 'POSITIVE',
      provenance: { tier: 'USER', source: 'query', claim: input } });
  }
  if ((m = s.match(/^does\s+(.+?)\s+([a-z]+)(?:\s+(?:on|in|around)\s+(.+))?$/i))) {
    return atom({ root: soilRootOf(m[2]), wazn: 'FORM_I_ACTION', predicate: m[2].toLowerCase(),
      args: [normalizeSoilKey(m[1]), ...(m[3] ? [normalizeSoilKey(m[3])] : [])], polarity: 'POSITIVE',
      provenance: { tier: 'USER', source: 'query', claim: input } });
  }
  if ((m = s.match(/^is\s+(.+?)\s+(less|more)\s+([a-z]+)\s+than\s+(.+)$/i))) {
    return atom({ root: soilRootOf(m[3]), wazn: 'COMPARATIVE',
      predicate: `${m[2].toLowerCase()}_${comparativeAttr(m[3])}_than`,
      args: [normalizeSoilKey(m[1]), normalizeSoilKey(m[4])], polarity: 'POSITIVE',
      provenance: { tier: 'USER', source: 'query', claim: input } });
  }
  return null;
}

/** Reason over accumulated soil atoms. Conclusion stays unverified
 *  growth with provenance; unproved -> active abduction. */
/** Transitive closure over wazn-chain predicates (finite algebra):
 *  multi-hop chains deeper than the E-graph saturation governor still
 *  compose, as derived unverified atoms with chain provenance. */
export function transitiveClosure(atoms: readonly SoilAtom[]): SoilAtom[] {
  const TRANSITIVE = new Set(['is_a', 'causes', 'part_of', 'depends_on', 'contains']);
  const out: SoilAtom[] = [];
  for (const pred of TRANSITIVE) {
    const edges = atoms.filter((a) => a.predicate === pred && a.polarity === 'POSITIVE' && a.args.length === 2);
    const adj = new Map<string, SoilAtom[]>();
    for (const e of edges) adj.set(e.args[0], [...(adj.get(e.args[0]) ?? []), e]);
    const direct = new Set(edges.map((e) => `${e.args[0]}>${e.args[1]}`));
    for (const start of adj.keys()) {
      // BFS carrying weakest premise tier + path: derived atom never
      // promoted above its weakest link (WEB_PROSE chain stays
      // WEB_PROSE). Alternative derivations keep the strongest
      // weakest-link (maximin), one atom per conclusion.
      const best = new Map<string, ProvenanceTier>([[start, 'USER']]);
      const queue: Array<{node:string;tier:ProvenanceTier;root:string;wazn:SoilAtom['wazn'];path:string[]}> =
        (adj.get(start) ?? []).map((e) => ({node:e.args[1],tier:e.provenance.tier,root:e.root,wazn:e.wazn,path:[start,e.args[1]]}));
      while (queue.length) {
        const cur = queue.shift()!;
        const prev = best.get(cur.node);
        if (prev && TIER_RANK[prev] >= TIER_RANK[cur.tier]) continue;
        best.set(cur.node, cur.tier);
        if (cur.node !== start && !direct.has(`${start}>${cur.node}`)) {
          const derived: SoilAtom = { id: `CLOSURE-${pred}-${start}-${cur.node}`, root: cur.root, wazn: cur.wazn,
            predicate: pred, args: [start, cur.node], polarity: 'POSITIVE', verified: false,
            provenance: { tier: cur.tier, source: `transitive-closure:${pred}`,
              claim: `${pred} chain ${cur.path.join(' -> ')} (weakest premise ${cur.tier})` } };
          const at = out.findIndex((a) => a.id === derived.id);
          if (at >= 0) out[at] = derived; else out.push(derived);
        }
        for (const e of adj.get(cur.node) ?? []) {
          const tier = TIER_RANK[e.provenance.tier] < TIER_RANK[cur.tier] ? e.provenance.tier : cur.tier;
          queue.push({node:e.args[1],tier,root:e.root,wazn:e.wazn,path:[...cur.path,e.args[1]]});
        }
      }
    }
  }
  return out;
}

/** Turn-2 relevance gate: goal must share an entity or predicate with
 *  prior atoms, else soil state must not hijack an unrelated topic. */
const headMatch=(x:string,y:string)=>{const a=new Set(x.split('_')),b=new Set(y.split('_'));return [...a].every(t=>b.has(t))||[...b].every(t=>a.has(t));};
export function soilGoalRelevant(goal: SoilAtom, atoms: readonly SoilAtom[]): boolean {
  return atoms.some((a)=>a.args.some((x)=>goal.args.some((g)=>headMatch(x,g))));
}

export function solveSoilGoal(goal: SoilAtom, atoms: readonly SoilAtom[]): SoilSolveResult {
  // Huge documents: reason over the goal's entity neighbourhood (2 hops),
  // not every atom ever absorbed — keeps solver latency bounded and
  // prevents unrelated soil from hijacking the proof.
  let scoped: readonly SoilAtom[] = atoms;
  if (atoms.length > 200) {
    let frontier = new Set(goal.args); const keep = new Set<string>();
    for (let hop = 0; hop < 2; hop++) {
      const next = new Set<string>();
      for (const a of atoms) if (a.args.some((x) => frontier.has(x))) { keep.add(a.id); a.args.forEach((x) => next.add(x)); }
      frontier = next;
    }
    scoped = atoms.filter((a) => keep.has(a.id));
  }
  const { kept: baseKept, defeated: baseDefeated } = resolveSoilAtoms(scoped);
  // Derived closure atoms face the same defeasible precedence as base
  // atoms, at their inherited weakest tier: a USER-tier chain defeats
  // a WEB_PROSE direct negation, and a USER direct negation defeats a
  // WEB_PROSE chain. Equal-tier conflict keeps the direct atom.
  const resolved = resolveSoilAtoms([...baseKept, ...transitiveClosure(baseKept), ...composeReasoning(baseKept)]);
  const kept = resolved.kept;
  const defeated = [...baseDefeated, ...resolved.defeated];
  const facts: IRFactNode[] = kept.filter((a) => !a.attr).map((a) => ({
    kind: 'FACT', id: a.id, atoms: [atomToIR(a)],
    provenance: `${a.provenance.tier}:${a.provenance.source}`, rawText: a.provenance.claim,
    language: 'en', anaphora: [],
  }));
  if(/^(less|more)_.+_than$/.test(goal.predicate)&&goal.args.length===2&&goal.args[0]===goal.args[1])
    return{status:'PROVED_FALSE',explanation:`comparative is irreflexive: ${goal.predicate}(${goal.args[0]}, ${goal.args[1]})`,provenance:[],defeated,abduction:null,inheritedTier:'AXIOM',verified:false};
  const direct=kept.find((a)=>a.predicate===goal.predicate&&a.args.length===goal.args.length&&a.args.every((x,i)=>headMatch(x,goal.args[i])));
  if(direct)return{status:direct.polarity===goal.polarity?'PROVED_TRUE':'PROVED_FALSE',explanation:`${direct.predicate}(${direct.args.join(', ')})`,provenance:[direct,...kept.filter((a)=>a.attr&&a.args.some((x)=>goal.args.some((g)=>headMatch(x,g))))].slice(0,24).map((a)=>`${a.predicate}(${a.args.join(', ')}) [${a.root}/${a.wazn}] \u2190 ${a.provenance.tier} ${a.provenance.source}: ${a.provenance.claim}`),defeated,abduction:null,inheritedTier:direct.provenance.tier,verified:false};
  const res = solveDefeasibleGoal({
    goal: atomToIR(goal), irFacts: facts,
    irAttrFacts: kept.filter((a) => a.attr).map((a) => ({ kind: 'ATTR_FACT' as const, id: a.id,
      entity: { kind: 'CONST' as const, key: a.args[0], display: displayKey(a.args[0]) },
      attr: a.attr!.name, value: a.attr!.value, unit: a.attr!.unit,
      provenance: `${a.provenance.tier}:${a.provenance.source}`, rawText: a.provenance.claim, language: 'en' as const })), irRules: waznAxiomRules(), language: 'en',
  });
  const line = (a: SoilAtom) => `${a.predicate}(${a.args.join(', ')}) [${a.root}/${a.wazn}] ← ${a.provenance.tier} ${a.provenance.source}: ${a.provenance.claim}`;
  if (res.status !== 'UNPROVED') {
    // Premises are the solver's referenced facts when it names them;
    // otherwise fall back conservatively to kept atoms sharing the
    // goal's entities/predicate — inherited tier is their weakest,
    // never promoted, and the conclusion stays unverified growth.
    const byId = new Map(kept.map((a) => [a.id, a]));
    const referenced = [...new Set(res.refs)].map((id) => byId.get(id)).filter((a): a is SoilAtom => Boolean(a));
    const premises = referenced.length ? referenced
      : kept.filter((a) => a.predicate === goal.predicate || a.args.some((x) => goal.args.some((g) => headMatch(x, g))));
    return { status: res.status, explanation: res.explanationEn,
      provenance: (premises.length ? premises : kept).slice(0, 24).map(line),
      defeated, abduction: null, inheritedTier: weakestTier(premises.length ? premises : kept), verified: false };
  }
  const provenance = kept.slice(0, 24).map(line);
  const gap: AbductiveGap | undefined = res.abductiveGaps?.[0];
  const missing = gap?.promptEn ?? `Missing premise linking ${goal.args.join(' and ')} via ${goal.predicate}`;
  const lookup = gap?.researchTerm ?? `${displayKey(goal.args[0] ?? '')} ${displayKey(goal.predicate)}`.trim();
  return { status: 'UNPROVED', explanation: '', provenance, defeated, inheritedTier: null, verified: false,
    abduction: { missingPremise: missing, lookupQuery: lookup,
      question: `To close this proof I need one premise: is ${displayKey(goal.args[0] ?? '')} linked by ${displayKey(goal.predicate)}${goal.args[1] ? ` to ${displayKey(goal.args[1])}` : ''}? Assert it, or I fetch soil for "${lookup}".` } };
}

/**
 * Bidirectional MizanIR <-> SoilAtom bridge (Core Consolidation).
 * World-model beliefs asserted in dialogue (SituationWorldState /
 * MizanIR facts) project into the SAME canonical Arabic-root SoilAtom
 * universe as Craft perception, so Tabayyun / audit.cross_modal can
 * audit belief against measurement. Projection is always
 * verified:false — it never promotes a belief into VerifiedFactStore,
 * and rules/queries/problem nodes project to nothing (they are not
 * facts; inventing atoms for them would fabricate evidence).
 */
export interface MizanIrSoilOptions {
  tier?: ProvenanceTier;
  source?: string;
}

function irAtomToSoil(
  a: IRAtom, claim: string, tier: ProvenanceTier, source: string,
): SoilAtom | null {
  const prov = { tier, source, claim };
  if (a.kind === 'IS_A') {
    if (a.subject.kind !== 'CONST') return null;
    return atom({ root: soilRootOf(a.typeKey), wazn: 'IS_A', predicate: 'is_a',
      args: [normalizeSoilKey(a.subject.key), normalizeSoilKey(a.typeKey)],
      polarity: a.polarity, provenance: prov });
  }
  if (a.kind === 'PRED') {
    if (a.args.some((t) => t.kind !== 'CONST')) return null;
    const args = a.args.map((t) => normalizeSoilKey((t as { key: string }).key));
    if (!args.length || args.some((x) => !x)) return null;
    const pred = normalizeSoilKey(a.predKey);
    return atom({ root: a.arabicRoot ?? soilRootOf(a.predKey),
      wazn: pred === 'is_a' || pred === 'part_of' ? 'IS_A'
        : args.length === 1 ? 'PROPERTY' : 'FORM_I_ACTION',
      predicate: pred, args, polarity: a.polarity, provenance: prov });
  }
  // COMP / ATTR_COMP are constraints, not measured values: projecting
  // them as ATTR_VALUE would turn a bound into a fact. Skip honestly.
  return null;
}

function attrFactToSoil(
  f: IRAttrFactNode, tier: ProvenanceTier, source: string,
): SoilAtom | null {
  if (f.entity.kind !== 'CONST' || !Number.isFinite(f.value)) return null;
  const name = normalizeSoilKey(f.attr);
  return atom({ root: soilRootOf(f.attr), wazn: 'ATTR_VALUE', predicate: name,
    args: [normalizeSoilKey(f.entity.key)], polarity: 'POSITIVE',
    provenance: { tier, source, claim: f.rawText },
    attr: { name, value: f.value, unit: f.unit ?? '' } });
}

/** Project one MizanIR node into SoilAtoms (facts only). */
export function mizanIrToSoilAtoms(
  ir: MizanIR, opts: MizanIrSoilOptions = {},
): SoilAtom[] {
  const tier = opts.tier ?? 'USER';
  const source = opts.source ?? 'dialogue-world';
  if (ir.kind === 'COMPOUND') {
    return ir.items.flatMap((item) => mizanIrToSoilAtoms(item, opts));
  }
  if (ir.kind === 'FACT') {
    return ir.atoms
      .map((a) => irAtomToSoil(a, ir.rawText, tier, source))
      .filter((a): a is SoilAtom => a !== null);
  }
  if (ir.kind === 'ATTR_FACT') {
    const a = attrFactToSoil(ir, tier, source);
    return a ? [a] : [];
  }
  if (ir.kind === 'QUANTITY_CLAIMS') {
    const ratNum = (v: string): number => {
      const [n, d] = v.split('/');
      return Number(n) / Number(d ?? 1);
    };
    return ir.claims.map((c) => {
      const isRange = c.low !== undefined && c.high !== undefined;
      const mid = isRange
        ? (ratNum(c.low!) + ratNum(c.high!)) / 2 : ratNum(c.value ?? '0');
      const half = isRange
        ? Math.abs(ratNum(c.high!) - ratNum(c.low!)) / 2 : 0;
      return atom({
        root: soilRootOf(c.attr), wazn: 'ATTR_VALUE', predicate: c.attr,
        args: [normalizeSoilKey(c.entity)], polarity: 'POSITIVE',
        provenance: {
          tier, source,
          claim: isRange
            ? `${c.attr} of ${c.entity.replace(/_/g, ' ')} is between ${c.low} and ${c.high} ${c.unit} (range preserved, exact)`
            : `${c.attr} of ${c.entity.replace(/_/g, ' ')} is ${c.value} ${c.unit} (exact, unit-normalized)`,
        },
        attr: {
          name: c.attr, value: mid, unit: c.unit,
          ...(half > 0 ? { uncertainty: half } : {}),
        },
      });
    });
  }
  return [];
}

/** Project the live SituationWorldState into SoilAtoms: committed IR
 *  facts/attributes, conceptual relations, property assertions and
 *  locations. User assertions keep USER tier; web/dictionary-grounded
 *  relations stay STRUCTURED. Everything verified:false. */
export function situationStateToSoilAtoms(
  state: SituationWorldState, opts: MizanIrSoilOptions = {},
): SoilAtom[] {
  const source = opts.source ?? 'situation-world';
  const out: SoilAtom[] = [];
  for (const f of state.irFacts ?? []) {
    out.push(...mizanIrToSoilAtoms(f, { tier: opts.tier ?? 'USER', source }));
  }
  for (const f of state.irAttrFacts ?? []) {
    const a = attrFactToSoil(f, opts.tier ?? 'USER', source);
    if (a) out.push(a);
  }
  for (const rel of Object.values(state.conceptualRelations ?? {})) {
    const tier: ProvenanceTier = opts.tier
      ?? (rel.source === 'USER_ASSERTION' ? 'USER' : 'STRUCTURED');
    const claim = rel.clauseEn || rel.clauseAr || rel.premise;
    const subj = normalizeSoilKey(rel.subjectEn || rel.subjectKey);
    const obj = normalizeSoilKey(rel.objectEn || rel.objectKey);
    if (!subj || !obj) continue;
    if (rel.relationKind === 'IS_A') {
      out.push(atom({ root: rel.objectRoot || soilRootOf(obj), wazn: 'IS_A',
        predicate: 'is_a', args: [subj, obj], polarity: rel.polarity,
        provenance: { tier, source, claim } }));
    } else if (rel.relationKind === 'IN_STATE') {
      out.push(atom({ root: rel.objectRoot || soilRootOf(obj), wazn: 'PROPERTY',
        predicate: obj, args: [subj], polarity: rel.polarity,
        provenance: { tier, source, claim } }));
    } else if (rel.relationEn || rel.relationKey) {
      const pred = normalizeSoilKey(rel.relationEn || rel.relationKey);
      out.push(atom({ root: rel.relationRoot || soilRootOf(pred),
        wazn: 'FORM_I_ACTION', predicate: pred, args: [subj, obj],
        polarity: rel.polarity, provenance: { tier, source, claim } }));
    }
  }
  for (const p of state.unifiedProperties ?? []) {
    const subj = normalizeSoilKey(p.entityKey);
    const pred = normalizeSoilKey(p.propKey);
    if (!subj || !pred) continue;
    out.push(atom({ root: p.capableRoot || soilRootOf(pred), wazn: 'PROPERTY',
      predicate: pred, args: [subj], polarity: p.polarity,
      provenance: { tier: opts.tier ?? 'USER', source, claim: p.premise } }));
  }
  for (const loc of Object.values(state.locations ?? {})) {
    const subj = normalizeSoilKey(loc.entityKey);
    const place = normalizeSoilKey(loc.placeKey);
    if (!subj || !place) continue;
    out.push(atom({ root: 'م-ك-ن', wazn: 'FORM_I_ACTION', predicate: 'located_in',
      args: [subj, place], polarity: 'POSITIVE',
      provenance: { tier: opts.tier ?? 'USER', source, claim: loc.premise } }));
  }
  const seen = new Set<string>();
  return out.filter((a) => {
    const k = `${a.predicate}|${a.args.join(',')}|${a.polarity}|`
      + `${a.attr?.value ?? ''}|${a.attr?.unit ?? ''}|${a.provenance.source}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}
