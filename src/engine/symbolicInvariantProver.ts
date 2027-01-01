/**
 * Unbounded symbolic & invariant prover (Track 2).
 *
 * Abstract interpretation over the SystemIR with exact BigInt rationals
 * (exactAlgebraSolver): per entity-field abstract domain = rational
 * interval [lo,hi] (+-inf, open/closed ends) for number/date fields,
 * finite/cofinite value sets for enum/boolean/string fields. The
 * candidate invariant is the fixed point of guard-refinement + effect
 * transfer iterated from the initial abstract state (the spec field
 * bounds, universally over all instances), with widening to +-inf for
 * endpoints that keep expanding. Relational (affine) reasoning is exact
 * where the IR allows it: guard conjunctions and post-effect affine
 * forms that are difference constraints (a - b <= c, strictness tracked)
 * are checked/tightened via a difference-bound matrix over rationals;
 * other affine forms fall back to sound interval arithmetic.
 *
 * A `proven_unbounded` verdict requires ALL of, checked exactly against
 * the candidate invariant: Base (initial subset Inv), Step (every action
 * variant — including override variants and every aliasing partition of
 * same-entity params — refined by its guards and transferred through its
 * effects stays inside Inv), Safe (Inv inside spec bounds and no
 * forbidden rule is satisfiable together with its action's guards).
 * The certificate carries the structured invariant + per-check results
 * and can be re-verified independently via verifyUnboundedCertificate.
 *
 * Soundness contract: zero false-SAFE. Anything unsupported or
 * inconclusive (ref-traversal paths, nonlinear/unsupported effect or
 * guard shapes, widening too coarse, fixed point not reached) yields
 * 'unknown' or a concrete bounded counterexample — never proven.
 * verified:false always — the certificate is machine-checkable, but
 * Mohamed is the verifier. Deadlock/liveness is out of scope for the
 * unbounded safety claim (the bounded fallback may still report it).
 *
 * Integer lattice: a number field whose bounds are integral (or absent)
 * and whose every write is integer-preserving (integer literal, or a
 * copy/delta of another integer field) is treated as integer-valued, so
 * `x < 100` refines to `x <= 99`. A write from a scalar param or a
 * non-integer source demotes the field to dense rationals. This
 * assumption is listed in the certificate.
 */
import {
  rational, parseRational, addRational, subRational, negRational,
  cmpRational, rationalToString, rationalToExactDecimal, R_ZERO, type Rational,
} from './exactAlgebraSolver';
import type {
  SysAction, SysCond, SysEffect, SysField, SystemIR,
} from './systemCompiler';
import {
  proveReachability, type Counterexample, type GuardRepair,
  type ProveOptions, type ReachabilityReport,
} from './reachabilityProver';

// ------------------------------------------------------------------ types
export type UnboundedStatus = 'proven_unbounded' | 'counterexample' | 'unknown';

export interface AbstractFieldInvariant {
  entity: string;
  field: string;
  kind: 'number' | 'date' | 'enum' | 'boolean' | 'string' | 'unsupported';
  /** Rational string ("p/q" or integer); null = unbounded on that side. */
  lo: string | null;
  hi: string | null;
  loInclusive: boolean;
  hiInclusive: boolean;
  integer: boolean;
  /** Finite value set; null = top/cofinite (see excluded). */
  values: string[] | null;
  excluded: string[];
  /** Top string set known to lie inside the spec pattern/length domain. */
  domainConstrained: boolean;
  description: string;
}
export interface InvariantCheck {
  kind: 'base' | 'step' | 'safe-bound' | 'safe-forbidden';
  action?: string;
  rule?: string;
  ok: boolean;
  detail: string;
}
export interface UnboundedCertificate {
  invariant: AbstractFieldInvariant[];
  checks: InvariantCheck[];
  actionsCovered: string[];
  iterations: number;
  widened: string[];
  assumptions: string[];
  verified: false;
}
export interface SymbolicInvariantReport {
  status: UnboundedStatus;
  invariant: AbstractFieldInvariant[];
  certificate: UnboundedCertificate | null;
  counterexample: Counterexample | null;
  repair: GuardRepair | null;
  boundedFallback: ReachabilityReport | null;
  unknownReasons: string[];
  summary: string;
  traceEn: string[];
  traceAr: string[];
  verified: false;
}
export interface ProveUnboundedOptions extends ProveOptions {
  skipBoundedFallback?: boolean;
  skipRepair?: boolean;
}

// ------------------------------------------------------- abstract domain
type Bound = { inf: -1 | 1 } | { r: Rational; incl: boolean };
const LO_INF: Bound = { inf: -1 };
const HI_INF: Bound = { inf: 1 };
const bnd = (r: Rational, incl = true): Bound => ({ r, incl });

interface NumAbs { kind: 'num'; lo: Bound; hi: Bound; integer: boolean }
interface SetAbs {
  kind: 'set'; values: Set<string> | null; excluded: Set<string>;
  domainConstrained: boolean;
}
type Abs = NumAbs | SetAbs;
const topNum = (integer = false): NumAbs => ({ kind: 'num', lo: LO_INF, hi: HI_INF, integer });
const topSet = (domainConstrained = false): SetAbs =>
  ({ kind: 'set', values: null, excluded: new Set(), domainConstrained });
const cloneAbs = (a: Abs): Abs => a.kind === 'num' ? { ...a }
  : { kind: 'set', values: a.values ? new Set(a.values) : null,
      excluded: new Set(a.excluded), domainConstrained: a.domainConstrained };

const ceilRat = (r: Rational): Rational => {
  const q = r.num / r.den; // truncates toward zero
  return rational(r.num % r.den !== 0n && r.num > 0n ? q + 1n : q);
};
const floorRat = (r: Rational): Rational => {
  const q = r.num / r.den;
  return rational(r.num % r.den !== 0n && r.num < 0n ? q - 1n : q);
};
const isIntRat = (r: Rational): boolean => r.den === 1n;
const ratOf = (n: number): Rational => parseRational(String(n));

/** Tighten an integer interval's endpoints onto the integer lattice. */
function integerTighten(a: NumAbs): NumAbs {
  if (!a.integer) return a;
  let { lo, hi } = a;
  if ('r' in lo) lo = bnd(lo.incl ? ceilRat(lo.r) : addRational(floorRat(lo.r), rational(1n)));
  if ('r' in hi) hi = bnd(hi.incl ? floorRat(hi.r) : subRational(ceilRat(hi.r), rational(1n)));
  return { ...a, lo, hi };
}
function numEmpty(a: NumAbs): boolean {
  if ('r' in a.lo && 'r' in a.hi) {
    const c = cmpRational(a.lo.r, a.hi.r);
    if (c > 0) return true;
    if (c === 0 && (!a.lo.incl || !a.hi.incl)) return true;
  }
  return false;
}
const absEmpty = (a: Abs): boolean =>
  a.kind === 'num' ? numEmpty(integerTighten(a)) : a.values !== null && a.values.size === 0;

/** -1/0/1 comparing lower bounds by permissiveness (smaller = wider). */
function cmpLo(a: Bound, b: Bound): number {
  if ('inf' in a && 'inf' in b) return 0;
  if ('inf' in a) return -1;
  if ('inf' in b) return 1;
  const c = cmpRational(a.r, b.r);
  if (c !== 0) return c;
  return a.incl === b.incl ? 0 : a.incl ? -1 : 1; // inclusive is wider
}
function cmpHi(a: Bound, b: Bound): number {
  if ('inf' in a && 'inf' in b) return 0;
  if ('inf' in a) return 1;
  if ('inf' in b) return -1;
  const c = cmpRational(a.r, b.r);
  if (c !== 0) return c;
  return a.incl === b.incl ? 0 : a.incl ? 1 : -1;
}
const maxLo = (a: Bound, b: Bound): Bound => cmpLo(a, b) >= 0 ? a : b;
const minLo = (a: Bound, b: Bound): Bound => cmpLo(a, b) <= 0 ? a : b;
const minHi = (a: Bound, b: Bound): Bound => cmpHi(a, b) <= 0 ? a : b;
const maxHi = (a: Bound, b: Bound): Bound => cmpHi(a, b) >= 0 ? a : b;

function stringSatisfies(f: SysField, v: string): boolean {
  if (f.pattern) { try { if (!new RegExp(f.pattern).test(v)) return false; } catch { return false; } }
  if (f.minLen !== undefined && v.length < f.minLen) return false;
  if (f.maxLen !== undefined && v.length > f.maxLen) return false;
  return true;
}
const hasStringConstraints = (f?: SysField): boolean =>
  !!f && (f.pattern !== undefined || f.minLen !== undefined || f.maxLen !== undefined);

function joinAbs(a: Abs, b: Abs, field?: SysField): Abs {
  if (absEmpty(a)) return cloneAbs(b);
  if (absEmpty(b)) return cloneAbs(a);
  if (a.kind === 'num' && b.kind === 'num')
    return integerTighten({ kind: 'num', lo: minLo(a.lo, b.lo), hi: maxHi(a.hi, b.hi),
      integer: a.integer && b.integer });
  if (a.kind === 'set' && b.kind === 'set') {
    const finiteOk = (s: SetAbs): boolean => s.values !== null
      ? (!hasStringConstraints(field) || [...s.values].every(v => stringSatisfies(field!, v)))
      : s.domainConstrained;
    const constrained = finiteOk(a) && finiteOk(b);
    if (a.values !== null && b.values !== null)
      return { kind: 'set', values: new Set([...a.values, ...b.values]),
        excluded: new Set(), domainConstrained: constrained };
    if (a.values === null && b.values === null)
      return { kind: 'set', values: null,
        excluded: new Set([...a.excluded].filter(v => b.excluded.has(v))),
        domainConstrained: constrained };
    const top = a.values === null ? a : b;
    const fin = a.values === null ? b : a;
    return { kind: 'set', values: null,
      excluded: new Set([...top.excluded].filter(v => !fin.values!.has(v))),
      domainConstrained: constrained };
  }
  return topSet(); // kind mismatch: widest, never proves anything
}

function subsetAbs(a: Abs, b: Abs, field?: SysField): boolean {
  if (absEmpty(a)) return true;
  if (a.kind === 'num' && b.kind === 'num')
    return cmpLo(a.lo, b.lo) >= 0 && cmpHi(a.hi, b.hi) <= 0;
  if (a.kind === 'set' && b.kind === 'set') {
    if (b.domainConstrained && hasStringConstraints(field)) {
      if (a.values !== null) return [...a.values].every(v => stringSatisfies(field!, v));
      if (!a.domainConstrained) return false;
    }
    if (a.values !== null)
      return [...a.values].every(v =>
        b.values !== null ? b.values.has(v) : !b.excluded.has(v));
    if (b.values !== null) return false;
    return [...b.excluded].every(v => a.excluded.has(v));
  }
  return false;
}

const absKey = (a: Abs): string => a.kind === 'num'
  ? `n:${'inf' in a.lo ? '-inf' : rationalToString(a.lo.r) + (a.lo.incl ? 'i' : 'e')}:` +
    `${'inf' in a.hi ? 'inf' : rationalToString(a.hi.r) + (a.hi.incl ? 'i' : 'e')}:${a.integer}`
  : `s:${a.values === null ? `top-${[...a.excluded].sort().join(',')}` : [...a.values].sort().join(',')}:${a.domainConstrained}`;

// ------------------------------------------------------------- IR helpers
const fieldKey = (entity: string, field: string) => `${entity}.${field}`;
const dateDays = (iso: string): Rational =>
  rational(BigInt(Math.round(Date.parse(`${iso}T00:00:00Z`) / 86400000)));
const isIso = (v: unknown): v is string =>
  typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));

interface Resolved {
  key: string; entity?: string; field?: SysField; scalarType?: string;
}
/** Resolve a cond/effect path. Only param, param.field shapes are modeled;
 *  ref traversal (param.ref.field) is unsupported, never approximated. */
function resolvePath(ir: SystemIR, action: SysAction, path: string,
    canon?: Map<string, string>): Resolved | null {
  const segs = path.split('.');
  const param = action.params.find(p => p.name === segs[0]);
  if (!param) return null;
  const head = canon?.get(param.name) ?? param.name;
  const ent = ir.entities.find(e => e.name === param.type);
  if (segs.length === 1)
    return ent ? null : { key: head, scalarType: param.type };
  if (!ent || segs.length !== 2) return null;
  const field = ent.fields.find(f => f.name === segs[1]);
  if (!field) return null;
  return { key: `${head}.${field.name}`, entity: ent.name, field };
}
const category = (r: Resolved): 'num' | 'date' | 'set' | 'unsupported' => {
  const t = r.field?.type ?? r.scalarType;
  if (t === 'number') return 'num';
  if (t === 'date') return 'date';
  if (t === 'enum' || t === 'boolean' || t === 'string') return 'set';
  return 'unsupported';
};

/** Integer-valued fields: integral bounds + every write integer-preserving. */
function integerFields(ir: SystemIR): Map<string, boolean> {
  const map = new Map<string, boolean>();
  for (const e of ir.entities) for (const f of e.fields)
    if (f.type === 'number')
      map.set(fieldKey(e.name, f.name),
        (f.min === undefined || Number.isInteger(f.min)) &&
        (f.max === undefined || Number.isInteger(f.max)));
  let changed = true;
  while (changed) {
    changed = false;
    for (const a of ir.actions) for (const ef of a.effects) {
      const tgt = resolvePath(ir, a, ef.path);
      if (!tgt?.entity || !tgt.field || tgt.field.type !== 'number') continue;
      const k = fieldKey(tgt.entity, tgt.field.name);
      if (!map.get(k)) continue;
      let preserving = false;
      if (ef.valueRef) {
        const src = resolvePath(ir, a, ef.valueRef);
        preserving = !!src?.entity && !!src.field && src.field.type === 'number' &&
          map.get(fieldKey(src.entity, src.field.name)) === true;
      } else preserving = typeof ef.value === 'number' && Number.isInteger(ef.value);
      if (!preserving) { map.set(k, false); changed = true; }
    }
  }
  return map;
}

function initialAbs(f: SysField, integer: boolean): Abs {
  switch (f.type) {
    case 'number': return integerTighten({ kind: 'num', integer,
      lo: f.min !== undefined && Number.isFinite(f.min) ? bnd(ratOf(f.min)) : LO_INF,
      hi: f.max !== undefined && Number.isFinite(f.max) ? bnd(ratOf(f.max)) : HI_INF });
    case 'date': return { kind: 'num', integer: true,
      lo: f.dateMin && isIso(f.dateMin) ? bnd(dateDays(f.dateMin)) : LO_INF,
      hi: f.dateMax && isIso(f.dateMax) ? bnd(dateDays(f.dateMax)) : HI_INF };
    case 'enum': return { kind: 'set', values: new Set(f.values ?? []),
      excluded: new Set(), domainConstrained: false };
    case 'boolean': return { kind: 'set', values: new Set(['true', 'false']),
      excluded: new Set(), domainConstrained: false };
    case 'string': return topSet(hasStringConstraints(f));
    default: return topSet();
  }
}
type Invariant = Map<string, Abs>;
function initialInvariant(ir: SystemIR, ints: Map<string, boolean>): Invariant {
  const inv: Invariant = new Map();
  for (const e of ir.entities) for (const f of e.fields)
    inv.set(fieldKey(e.name, f.name),
      initialAbs(f, ints.get(fieldKey(e.name, f.name)) ?? false));
  return inv;
}

// ------------------------------------------------------- unsupported scan
function partitionsOf(action: SysAction, ir: SystemIR): Map<string, string>[] {
  // All aliasing partitions of same-entity params (distinct .. all same).
  const entityParams = action.params.filter(p => ir.entities.some(e => e.name === p.type));
  const byType = new Map<string, string[]>();
  for (const p of entityParams) byType.set(p.type, [...(byType.get(p.type) ?? []), p.name]);
  let combos: Map<string, string>[] = [new Map()];
  for (const names of byType.values()) {
    const parts: Map<string, string>[] = [];
    const rec = (i: number, groups: string[][]) => {
      if (i === names.length) {
        const m = new Map<string, string>();
        for (const g of groups) for (const n of g) m.set(n, g[0]);
        parts.push(m); return;
      }
      for (let g = 0; g < groups.length; g++) { groups[g].push(names[i]); rec(i + 1, groups); groups[g].pop(); }
      groups.push([names[i]]); rec(i + 1, groups); groups.pop();
    };
    rec(0, []);
    combos = combos.flatMap(c => parts.map(p => new Map([...c, ...p])));
    if (combos.length > 24) return combos; // caller flags unsupported
  }
  return combos;
}

function unsupportedReasons(ir: SystemIR): string[] {
  const reasons: string[] = [];
  const push = (r: string) => { if (!reasons.includes(r)) reasons.push(r); };
  if (!ir.entities.length) push('spec has no entities');
  for (const e of ir.entities) for (const f of e.fields) {
    if (f.type === 'number' && ((f.min !== undefined && Number.isNaN(f.min)) ||
        (f.max !== undefined && Number.isNaN(f.max)) ||
        (f.min !== undefined && f.max !== undefined && f.min > f.max)))
      push(`field ${e.name}.${f.name} has empty/invalid numeric bounds`);
    if (f.type === 'enum' && !(f.values ?? []).length)
      push(`field ${e.name}.${f.name} is an enum with no values`);
    if (f.type === 'date' && f.dateMin && f.dateMax && f.dateMin > f.dateMax)
      push(`field ${e.name}.${f.name} has empty date bounds`);
  }
  const checkCond = (action: SysAction, c: SysCond, where: string) => {
    const lhs = resolvePath(ir, action, c.path);
    if (!lhs) { push(`${where}: unsupported condition path ${c.path} (ref traversal or unknown)`); return; }
    const cat = category(lhs);
    if (cat === 'unsupported') { push(`${where}: condition on unsupported field ${c.path}`); return; }
    if (cat === 'set' && c.op !== '==' && c.op !== '!=')
      push(`${where}: ordering condition ${c.path} ${c.op} on non-numeric field`);
    if (c.valueRef) {
      const rhs = resolvePath(ir, action, c.valueRef);
      if (!rhs) { push(`${where}: unsupported value reference ${c.valueRef}`); return; }
      const rc = category(rhs);
      if (rc === 'unsupported' || (cat === 'num') !== (rc === 'num') ||
          (cat === 'date') !== (rc === 'date'))
        push(`${where}: type-mismatched comparison ${c.path} ${c.op} ${c.valueRef}`);
    } else if (cat === 'num' && typeof c.value !== 'number')
      push(`${where}: numeric condition ${c.path} against non-number literal`);
    else if (cat === 'date' && !isIso(c.value))
      push(`${where}: date condition ${c.path} against non-date literal`);
  };
  for (const a of ir.actions) {
    for (const p of a.params)
      if (!ir.entities.some(e => e.name === p.type) &&
          !['number', 'string', 'boolean'].includes(p.type))
        push(`action ${a.name}: param ${p.name} has unknown type ${p.type}`);
    if (partitionsOf(a, ir).length > 24)
      push(`action ${a.name}: too many same-entity params to enumerate aliasing`);
    a.preconditions.forEach(c => checkCond(a, c, `action ${a.name}`));
    for (const ef of a.effects) {
      const tgt = resolvePath(ir, a, ef.path);
      if (!tgt?.field) { push(`action ${a.name}: unsupported effect path ${ef.path}`); continue; }
      const cat = category(tgt);
      if (cat === 'unsupported') { push(`action ${a.name}: effect on unsupported field ${ef.path}`); continue; }
      if (ef.kind !== 'set' && cat !== 'num')
        push(`action ${a.name}: ${ef.kind} effect on non-numeric field ${ef.path}`);
      if (ef.valueRef) {
        const src = resolvePath(ir, a, ef.valueRef);
        if (!src) { push(`action ${a.name}: unsupported effect source ${ef.valueRef}`); continue; }
        const sc = category(src);
        if (sc === 'unsupported' || (cat === 'num') !== (sc === 'num') ||
            (cat === 'date') !== (sc === 'date'))
          push(`action ${a.name}: type-mismatched effect ${ef.path} from ${ef.valueRef}`);
      } else if (cat === 'num' && typeof ef.value !== 'number')
        push(`action ${a.name}: numeric effect ${ef.path} with non-number literal`);
      else if (cat === 'date' && !isIso(ef.value))
        push(`action ${a.name}: date effect ${ef.path} with non-date literal`);
    }
  }
  for (const f of ir.forbidden) {
    const a = ir.actions.find(x => x.name === f.action);
    if (!a) push(`forbidden ${f.name}: unknown action ${f.action}`);
    else f.when.forEach(c => checkCond(a, c, `forbidden ${f.name}`));
  }
  for (const o of ir.overrides) {
    const a = ir.actions.find(x => x.name === o.action);
    if (!a) push(`override ${o.name}: unknown action ${o.action}`);
    else o.when.forEach(c => checkCond(a, c, `override ${o.name}`));
  }
  return reasons;
}

// ------------------------------------------- difference-bound matrix (DBM)
interface DiffConstraint { a: string | null; b: string | null; bound: Rational; strict: boolean }
const CONST_VAR = '\0const';
interface Dbm { vars: string[]; dist: ({ v: Rational; strict: boolean } | null)[][] }
function buildDbm(env: Map<string, Abs>, cons: DiffConstraint[]): Dbm {
  const vars = [CONST_VAR];
  for (const [k, a] of env) if (a.kind === 'num') vars.push(k);
  for (const c of cons) for (const v of [c.a, c.b])
    if (v !== null && !vars.includes(v)) vars.push(v);
  const n = vars.length, idx = new Map(vars.map((v, i) => [v, i]));
  const dist: Dbm['dist'] = Array.from({ length: n }, () => Array(n).fill(null));
  const relax = (i: number, j: number, v: Rational, strict: boolean) => {
    const cur = dist[i][j];
    if (!cur || cmpRational(v, cur.v) < 0 || (cmpRational(v, cur.v) === 0 && strict && !cur.strict))
      dist[i][j] = { v, strict };
  };
  for (let i = 0; i < n; i++) dist[i][i] = { v: R_ZERO, strict: false };
  // env interval bounds: x - 0 <= hi, 0 - x <= -lo
  for (const [k, a] of env) {
    if (a.kind !== 'num') continue;
    const i = idx.get(k)!;
    if ('r' in a.hi) relax(0, i, a.hi.r, !a.hi.incl);
    if ('r' in a.lo) relax(i, 0, negRational(a.lo.r), !a.lo.incl);
  }
  for (const c of cons)
    relax(idx.get(c.b ?? CONST_VAR)!, idx.get(c.a ?? CONST_VAR)!, c.bound, c.strict);
  for (let k = 0; k < n; k++) for (let i = 0; i < n; i++) {
    const dik = dist[i][k]; if (!dik) continue;
    for (let j = 0; j < n; j++) {
      const dkj = dist[k][j]; if (!dkj) continue;
      relax(i, j, addRational(dik.v, dkj.v), dik.strict || dkj.strict);
    }
  }
  return { vars, dist };
}
const dbmSat = (d: Dbm): boolean => d.vars.every((_, i) => {
  const s = d.dist[i][i];
  return !s || cmpRational(s.v, R_ZERO) > 0 || (cmpRational(s.v, R_ZERO) === 0 && !s.strict);
});
/** Exact bounds of an affine form when it is a difference of <=2 vars. */
function formBounds(d: Dbm, coeffs: Map<string, Rational>, constant: Rational):
    { lo: Bound; hi: Bound } | null {
  const terms = [...coeffs].filter(([, c]) => cmpRational(c, R_ZERO) !== 0);
  const idx = new Map(d.vars.map((v, i) => [v, i]));
  const edge = (from: string, to: string): Bound => {
    const e = d.dist[idx.get(from) ?? -1]?.[idx.get(to) ?? -1];
    return e ? bnd(addRational(e.v, constant), !e.strict) : HI_INF;
  };
  const negEdge = (from: string, to: string): Bound => {
    const e = d.dist[idx.get(from) ?? -1]?.[idx.get(to) ?? -1];
    return e ? bnd(subRational(constant, e.v), !e.strict) : LO_INF;
  };
  if (!terms.length) return { lo: bnd(constant), hi: bnd(constant) };
  const isOne = (c: Rational) => cmpRational(c, rational(1n)) === 0;
  const isNegOne = (c: Rational) => cmpRational(c, rational(-1n)) === 0;
  if (terms.length === 1 && isOne(terms[0][1]))
    return { lo: negEdge(terms[0][0], CONST_VAR), hi: edge(CONST_VAR, terms[0][0]) };
  if (terms.length === 1 && isNegOne(terms[0][1]))
    return { lo: negEdge(CONST_VAR, terms[0][0]), hi: edge(terms[0][0], CONST_VAR) };
  if (terms.length === 2) {
    const pos = terms.find(([, c]) => isOne(c));
    const neg = terms.find(([, c]) => isNegOne(c));
    if (pos && neg)
      return { lo: negEdge(pos[0], neg[0]), hi: edge(neg[0], pos[0]) };
  }
  return null;
}

// ---------------------------------------------------- guard refinement
interface EnvEntry { abs: Abs; field?: SysField; entity?: string }
type Env = Map<string, EnvEntry>;

function literalAbs(value: unknown, cat: 'num' | 'date' | 'set'): Abs {
  if (cat === 'num') return { kind: 'num', lo: bnd(ratOf(value as number)),
    hi: bnd(ratOf(value as number)), integer: Number.isInteger(value as number) };
  if (cat === 'date') return { kind: 'num', lo: bnd(dateDays(value as string)),
    hi: bnd(dateDays(value as string)), integer: true };
  return { kind: 'set', values: new Set([String(value)]), excluded: new Set(),
    domainConstrained: false };
}
function refineNumLit(a: NumAbs, op: SysCond['op'], c: Rational): NumAbs {
  let { lo, hi } = a;
  switch (op) {
    case '==': lo = maxLo(lo, bnd(c)); hi = minHi(hi, bnd(c)); break;
    case '!=':
      if ('r' in lo && 'r' in hi && cmpRational(lo.r, c) === 0 && cmpRational(hi.r, c) === 0)
        return { ...a, lo: bnd(c, false), hi: bnd(c, false) };
      break; // hole not representable: sound over-approximation
    case '<': hi = minHi(hi, bnd(c, false)); break;
    case '<=': hi = minHi(hi, bnd(c)); break;
    case '>': lo = maxLo(lo, bnd(c, false)); break;
    case '>=': lo = maxLo(lo, bnd(c)); break;
  }
  return integerTighten({ ...a, lo, hi });
}
function refineSetLit(a: SetAbs, op: SysCond['op'], v: string): SetAbs {
  if (op === '==') {
    if (a.values !== null)
      return { ...a, values: new Set(a.values.has(v) ? [v] : []) };
    return { ...a, values: new Set(a.excluded.has(v) ? [] : [v]), excluded: new Set() };
  }
  if (op === '!=') {
    if (a.values !== null)
      return { ...a, values: new Set([...a.values].filter(x => x !== v)) };
    return { ...a, excluded: new Set([...a.excluded, v]) };
  }
  return a;
}
/** Refine env by a conjunction of conds; also collect DBM constraints. */
function refineEnv(ir: SystemIR, action: SysAction, env: Env, conds: SysCond[],
    canon: Map<string, string>): { env: Env; cons: DiffConstraint[] } {
  const out: Env = new Map([...env].map(([k, e]) => [k, { ...e, abs: cloneAbs(e.abs) }]));
  const cons: DiffConstraint[] = [];
  const numCons = (lhsKey: string, op: SysCond['op'], rhsKey: string | null, c: Rational) => {
    // lhs op (rhsKey + c); c = literal when rhsKey null, else 0
    const add = (a: string | null, b: string | null, bound: Rational, strict: boolean) =>
      cons.push({ a, b, bound, strict });
    switch (op) {
      case '<=': add(lhsKey, rhsKey, c, false); break;
      case '<': add(lhsKey, rhsKey, c, true); break;
      case '>=': add(rhsKey, lhsKey, negRational(c), false); break;
      case '>': add(rhsKey, lhsKey, negRational(c), true); break;
      case '==': add(lhsKey, rhsKey, c, false); add(rhsKey, lhsKey, negRational(c), false); break;
      case '!=': break;
    }
  };
  for (let round = 0; round < 50; round++) {
    const before = [...out].map(([k, e]) => k + absKey(e.abs)).join('|');
    for (const c of conds) {
      const lhs = resolvePath(ir, action, c.path, canon)!;
      const cat = category(lhs);
      const entry = out.get(lhs.key);
      if (!entry) continue;
      if (c.valueRef) {
        const rhs = resolvePath(ir, action, c.valueRef, canon)!;
        const rEntry = out.get(rhs.key);
        if (!rEntry) continue;
        if (cat === 'num' || cat === 'date') {
          if (round === 0) numCons(lhs.key, c.op, rhs.key, R_ZERO);
          const l = entry.abs as NumAbs, r = rEntry.abs as NumAbs;
          // Bound propagation both ways (DBM carries the exact relation).
          const strict = c.op === '<' || c.op === '>';
          if (c.op === '<=' || c.op === '<' || c.op === '==') {
            entry.abs = integerTighten({ ...l, hi: minHi(l.hi,
              'r' in r.hi ? bnd(r.hi.r, r.hi.incl && !strict) : HI_INF) });
            rEntry.abs = integerTighten({ ...r, lo: maxLo(r.lo,
              'r' in l.lo ? bnd(l.lo.r, l.lo.incl && !strict) : LO_INF) });
          }
          if (c.op === '>=' || c.op === '>' || c.op === '==') {
            entry.abs = integerTighten({ ...(entry.abs as NumAbs), lo: maxLo((entry.abs as NumAbs).lo,
              'r' in r.lo ? bnd(r.lo.r, r.lo.incl && !strict) : LO_INF) });
            rEntry.abs = integerTighten({ ...(rEntry.abs as NumAbs), hi: minHi((rEntry.abs as NumAbs).hi,
              'r' in l.hi ? bnd(l.hi.r, l.hi.incl && !strict) : HI_INF) });
          }
          if (c.op === '!=' && absEmpty(joinAbs(entry.abs, rEntry.abs)) === false &&
              absKey(entry.abs) === absKey(rEntry.abs) &&
              entry.abs.kind === 'num' && 'r' in entry.abs.lo && 'r' in entry.abs.hi &&
              cmpRational(entry.abs.lo.r, entry.abs.hi.r) === 0)
            entry.abs = { ...entry.abs, lo: bnd(entry.abs.lo.r, false) };
        } else {
          const l = entry.abs as SetAbs, r = rEntry.abs as SetAbs;
          if (c.op === '==') {
            const inter = l.values !== null && r.values !== null
              ? new Set([...l.values].filter(v => r.values!.has(v)))
              : l.values !== null ? new Set([...l.values].filter(v => !r.excluded.has(v)))
              : r.values !== null ? new Set([...r.values].filter(v => !l.excluded.has(v)))
              : null;
            if (inter !== null) {
              entry.abs = { ...l, values: new Set(inter), excluded: new Set() };
              rEntry.abs = { ...r, values: new Set(inter), excluded: new Set() };
            } else {
              const ex = new Set([...l.excluded, ...r.excluded]);
              entry.abs = { ...l, excluded: ex }; rEntry.abs = { ...r, excluded: new Set(ex) };
            }
          } else if (c.op === '!=') {
            if (l.values?.size === 1) rEntry.abs = refineSetLit(r, '!=', [...l.values][0]);
            if (r.values?.size === 1) entry.abs = refineSetLit(entry.abs as SetAbs, '!=', [...r.values][0]);
          }
        }
      } else if (cat === 'num' || cat === 'date') {
        const cRat = cat === 'date' ? dateDays(c.value as string) : ratOf(c.value as number);
        if (round === 0) numCons(lhs.key, c.op, null, cRat);
        entry.abs = refineNumLit(entry.abs as NumAbs, c.op, cRat);
      } else {
        entry.abs = refineSetLit(entry.abs as SetAbs, c.op, String(c.value));
      }
    }
    if ([...out].map(([k, e]) => k + absKey(e.abs)).join('|') === before) break;
  }
  return { env: out, cons };
}
const envEmpty = (env: Env): boolean => [...env.values()].some(e => absEmpty(e.abs));

// --------------------------------------------------------- action transfer
interface Variant { label: string; conds: SysCond[]; bypass: string[] }
function variantsOf(ir: SystemIR, action: SysAction): Variant[] {
  const out: Variant[] = [{ label: 'normal', conds: action.preconditions, bypass: [] }];
  for (const o of ir.overrides.filter(x => x.action === action.name))
    out.push({ label: `override:${o.name}`, bypass: o.bypass,
      conds: [...o.when, ...action.preconditions.filter(c => !o.bypass.includes(c.path))] });
  return out;
}
function baseEnv(ir: SystemIR, action: SysAction, inv: Invariant,
    canon: Map<string, string>): Env {
  const env: Env = new Map();
  for (const p of action.params) {
    const head = canon.get(p.name) ?? p.name;
    const ent = ir.entities.find(e => e.name === p.type);
    if (ent) {
      for (const f of ent.fields) {
        const key = `${head}.${f.name}`;
        if (!env.has(key))
          env.set(key, { abs: cloneAbs(inv.get(fieldKey(ent.name, f.name)) ?? topSet()),
            field: f, entity: ent.name });
      }
    } else if (!env.has(head)) {
      env.set(head, { abs: p.type === 'number' ? topNum() : topSet() });
    }
  }
  return env;
}
interface TransferResult {
  reachable: boolean;
  /** Post abstract values of written fields, keyed entity.field. */
  post: Map<string, { abs: Abs; field: SysField }>;
}
function transfer(ir: SystemIR, action: SysAction, variant: Variant,
    canon: Map<string, string>, inv: Invariant): TransferResult {
  const { env, cons } = refineEnv(ir, action, baseEnv(ir, action, inv, canon),
    variant.conds, canon);
  if (envEmpty(env)) return { reachable: false, post: new Map() };
  const dbm = buildDbm(new Map([...env].map(([k, e]) => [k, e.abs])), cons);
  if (!dbmSat(dbm)) return { reachable: false, post: new Map() };
  // Affine forms over pre-state vars, for exact DBM tightening of posts.
  const forms = new Map<string, { coeffs: Map<string, Rational>; constant: Rational }>();
  for (const [k, e] of env)
    if (e.abs.kind === 'num') forms.set(k, { coeffs: new Map([[k, rational(1n)]]), constant: R_ZERO });
  // Pre-state snapshot: evaluateSystem reads every effect valueRef
  // from the PRE-state args, while the effect target base updates
  // sequentially. Source abs/forms must therefore come from the
  // snapshot taken before any effect writes, never the mutated env.
  const preAbs = new Map([...env].map(([k, e]) => [k, cloneAbs(e.abs)]));
  const preForms = new Map([...forms].map(([k, f]) =>
    [k, { coeffs: new Map(f.coeffs), constant: f.constant }]));
  const sourceForm = (ef: SysEffect): { coeffs: Map<string, Rational>; constant: Rational } | null => {
    if (!ef.valueRef) {
      const tgt = resolvePath(ir, action, ef.path, canon)!;
      const cat = category(tgt);
      if (cat !== 'num' && cat !== 'date') return null;
      return { coeffs: new Map(), constant: cat === 'date'
        ? dateDays(ef.value as string) : ratOf(ef.value as number) };
    }
    const src = resolvePath(ir, action, ef.valueRef, canon)!;
    const f = preForms.get(src.key);
    return f ? { coeffs: new Map(f.coeffs), constant: f.constant } : null;
  };
  const written = new Map<string, { abs: Abs; field: SysField }>();
  for (const ef of action.effects) {
    const tgt = resolvePath(ir, action, ef.path, canon)!;
    const entry = env.get(tgt.key)!;
    const cat = category(tgt);
    let srcAbs: Abs;
    if (ef.valueRef) {
      const src = resolvePath(ir, action, ef.valueRef, canon)!;
      srcAbs = cloneAbs(preAbs.get(src.key)!); // pre-state, as evaluateSystem
    } else srcAbs = literalAbs(ef.value, cat as 'num' | 'date' | 'set');
    if (ef.kind === 'set') {
      entry.abs = srcAbs.kind === 'num'
        ? integerTighten({ ...srcAbs, integer: (entry.abs as NumAbs).integer })
        : srcAbs;
      const f = sourceForm(ef);
      if (f) forms.set(tgt.key, f); else forms.delete(tgt.key);
    } else {
      const cur = entry.abs as NumAbs, src = srcAbs as NumAbs;
      const sign = ef.kind === 'add' ? 1 : -1;
      const addBound = (a: Bound, b: Bound, isLo: boolean): Bound => {
        if ('inf' in a || 'inf' in b) return isLo ? LO_INF : HI_INF;
        return bnd(sign === 1 ? addRational(a.r, b.r) : subRational(a.r, b.r),
          a.incl && b.incl);
      };
      entry.abs = integerTighten({ kind: 'num', integer: cur.integer,
        lo: addBound(cur.lo, sign === 1 ? src.lo : src.hi, true),
        hi: addBound(cur.hi, sign === 1 ? src.hi : src.lo, false) });
      const curForm = forms.get(tgt.key), srcForm = sourceForm(ef);
      if (curForm && srcForm) {
        const coeffs = new Map(curForm.coeffs);
        for (const [v, c] of srcForm.coeffs) {
          const next = sign === 1 ? addRational(coeffs.get(v) ?? R_ZERO, c)
            : subRational(coeffs.get(v) ?? R_ZERO, c);
          if (cmpRational(next, R_ZERO) === 0) coeffs.delete(v); else coeffs.set(v, next);
        }
        forms.set(tgt.key, { coeffs, constant: sign === 1
          ? addRational(curForm.constant, srcForm.constant)
          : subRational(curForm.constant, srcForm.constant) });
      } else forms.delete(tgt.key);
    }
    // Exact tightening when the post form is a difference constraint.
    const form = forms.get(tgt.key);
    if (form && entry.abs.kind === 'num') {
      const fb = formBounds(dbm, form.coeffs, form.constant);
      if (fb) entry.abs = integerTighten({ ...entry.abs,
        lo: maxLo(entry.abs.lo, fb.lo), hi: minHi(entry.abs.hi, fb.hi) });
    }
    // Distinct params of the same entity write the same entity.field
    // key: JOIN their post values, never overwrite — overwriting hid
    // the first param's bound violation behind the second param's
    // safe post (false SAFE). Join is the sound universal summary.
    const wk = fieldKey(tgt.entity!, tgt.field!.name);
    const prevWritten = written.get(wk);
    written.set(wk, { field: tgt.field!, abs: prevWritten
      ? joinAbs(prevWritten.abs, cloneAbs(entry.abs), tgt.field!)
      : cloneAbs(entry.abs) });
  }
  return { reachable: true, post: written };
}

// ---------------------------------------------------- invariant checking
interface CheckOutcome { checks: InvariantCheck[]; allOk: boolean;
  stepPosts: Map<string, { abs: Abs; field: SysField }> }
function checkInvariant(ir: SystemIR, inv: Invariant, ints: Map<string, boolean>): CheckOutcome {
  const checks: InvariantCheck[] = [];
  const stepPosts = new Map<string, { abs: Abs; field: SysField }>();
  for (const e of ir.entities) for (const f of e.fields) {
    const k = fieldKey(e.name, f.name);
    const init = initialAbs(f, ints.get(k) ?? false);
    const cur = inv.get(k) ?? topSet();
    checks.push({ kind: 'base', ok: subsetAbs(init, cur, f),
      detail: `initial ${k} subset of invariant` });
    checks.push({ kind: 'safe-bound', ok: f.type === 'ref' || f.type === 'collection'
        ? true : subsetAbs(cur, init, f),
      detail: f.type === 'ref' || f.type === 'collection'
        ? `${k}: ref/collection target fields checked under their own entity`
        : `invariant ${k} inside spec bounds` });
  }
  for (const action of ir.actions) {
    const parts = partitionsOf(action, ir);
    let stepOk = true; const stepNotes: string[] = [];
    for (const variant of variantsOf(ir, action)) {
      for (const canon of parts) {
        const t = transfer(ir, action, variant, canon, inv);
        if (!t.reachable) { stepNotes.push(`${variant.label}: guard unsatisfiable in invariant`); continue; }
        for (const [k, post] of t.post) {
          const prev = stepPosts.get(k);
          stepPosts.set(k, { field: post.field,
            abs: prev ? joinAbs(prev.abs, post.abs, post.field) : post.abs });
          if (!subsetAbs(post.abs, inv.get(k) ?? topSet(), post.field)) {
            stepOk = false;
            stepNotes.push(`${variant.label}: post ${k} escapes invariant`);
          }
        }
      }
      // Forbidden: variant guards + forbidden condition must be unsat.
      for (const rule of ir.forbidden.filter(f => f.action === action.name)) {
        if (variant.bypass.length && rule.when.length &&
            rule.when.every(c => variant.bypass.includes(c.path))) {
          checks.push({ kind: 'safe-forbidden', action: action.name, rule: rule.name,
            ok: true, detail: `${variant.label} override bypasses ${rule.name} by spec` });
          continue;
        }
        let sat = false;
        for (const canon of parts) {
          const { env, cons } = refineEnv(ir, action, baseEnv(ir, action, inv, canon),
            [...variant.conds, ...rule.when], canon);
          if (envEmpty(env)) continue;
          const dbm = buildDbm(new Map([...env].map(([k, e]) => [k, e.abs])), cons);
          if (dbmSat(dbm)) { sat = true; break; }
        }
        checks.push({ kind: 'safe-forbidden', action: action.name, rule: rule.name,
          ok: !sat, detail: sat
            ? `${action.name} (${variant.label}) can fire while forbidden ${rule.name} holds inside invariant`
            : `${action.name} (${variant.label}) guards contradict forbidden ${rule.name} inside invariant` });
      }
    }
    checks.push({ kind: 'step', action: action.name, ok: stepOk,
      detail: stepNotes.length ? stepNotes.join('; ')
        : `${action.name}: all variants/partitions stay inside invariant` });
  }
  return { checks, allOk: checks.every(c => c.ok), stepPosts };
}

// --------------------------------------------------------- serialization
function describeInvariant(ir: SystemIR, inv: Invariant): AbstractFieldInvariant[] {
  const out: AbstractFieldInvariant[] = [];
  for (const e of ir.entities) for (const f of e.fields) {
    const a = inv.get(fieldKey(e.name, f.name)) ?? topSet();
    const kind = (['number', 'date', 'enum', 'boolean', 'string'].includes(f.type)
      ? f.type : 'unsupported') as AbstractFieldInvariant['kind'];
    if (a.kind === 'num') {
      const lo = 'inf' in a.lo ? null : rationalToString(a.lo.r);
      const hi = 'inf' in a.hi ? null : rationalToString(a.hi.r);
      out.push({ entity: e.name, field: f.name, kind, lo, hi,
        loInclusive: 'inf' in a.lo ? false : a.lo.incl,
        hiInclusive: 'inf' in a.hi ? false : a.hi.incl,
        integer: a.integer, values: null, excluded: [], domainConstrained: false,
        description: `${e.name}.${f.name} in ${a.lo && 'inf' in a.lo ? '(-inf' : `${a.lo && 'r' in a.lo && a.lo.incl ? '[' : '('}${lo}`}` +
          `, ${hi ?? 'inf'}${'inf' in a.hi ? ')' : a.hi.incl ? ']' : ')'}` +
          `${a.integer ? ' (integer)' : ''}` });
    } else {
      out.push({ entity: e.name, field: f.name, kind, lo: null, hi: null,
        loInclusive: false, hiInclusive: false, integer: false,
        values: a.values === null ? null : [...a.values].sort(),
        excluded: [...a.excluded].sort(), domainConstrained: a.domainConstrained,
        description: `${e.name}.${f.name} in ${a.values === null
          ? `any${a.excluded.size ? ` except {${[...a.excluded].sort().join(',')}}` : ''}` +
            `${a.domainConstrained ? ' within spec domain' : ''}`
          : `{${[...a.values].sort().join(',')}}`}` });
    }
  }
  return out;
}
function invariantFromCertificate(ir: SystemIR, cert: UnboundedCertificate): Invariant | null {
  const inv: Invariant = new Map();
  for (const e of ir.entities) for (const f of e.fields) {
    const entry = cert.invariant.find(x => x.entity === e.name && x.field === f.name);
    if (!entry) return null;
    try {
      if (f.type === 'number' || f.type === 'date')
        inv.set(fieldKey(e.name, f.name), { kind: 'num', integer: entry.integer,
          lo: entry.lo === null ? LO_INF : bnd(parseRational(entry.lo), entry.loInclusive),
          hi: entry.hi === null ? HI_INF : bnd(parseRational(entry.hi), entry.hiInclusive) });
      else if (f.type === 'ref' || f.type === 'collection')
        inv.set(fieldKey(e.name, f.name), topSet());
      else
        inv.set(fieldKey(e.name, f.name), { kind: 'set',
          values: entry.values === null ? null : new Set(entry.values),
          excluded: new Set(entry.excluded), domainConstrained: entry.domainConstrained });
    } catch { return null; }
  }
  return inv;
}
/** Machine-checkable re-verification: Base + Step + Safe against the
 *  certificate's own invariant, independent of how it was derived. */
export function verifyUnboundedCertificate(ir: SystemIR, cert: UnboundedCertificate): boolean {
  if (unsupportedReasons(ir).length) return false;
  const inv = invariantFromCertificate(ir, cert);
  if (!inv) return false;
  return checkInvariant(ir, inv, integerFields(ir)).allOk;
}

// ---------------------------------------------------------------- repairs
const FLIP: Record<SysCond['op'], SysCond['op']> =
  { '==': '!=', '!=': '==', '<': '>=', '<=': '>', '>': '<=', '>=': '<' };
interface RepairCandidate { action: string; cond: SysCond; guard: string; detail: string }
function wpRepairCandidates(ir: SystemIR): RepairCandidate[] {
  const out: RepairCandidate[] = [];
  for (const a of ir.actions) {
    for (const ef of a.effects) {
      const tgt = resolvePath(ir, a, ef.path);
      if (!tgt?.field || tgt.field.type !== 'number' || ef.valueRef ||
          typeof ef.value !== 'number') continue;
      const d = ef.value, f = tgt.field;
      // Weakest precondition over EXACT rational bounds: bound - delta
      // in BigInt rationals (0.3 - 0.1 = 1/5 exactly, never the float
      // 0.19999999999999998). Decimal spec inputs give terminating
      // decimals, so the exact decimal is the guard value.
      const exact = (bound: number, delta: Rational): { value: number; text: string } => {
        const r = subRational(ratOf(bound), delta);
        const text = rationalToExactDecimal(r) ?? rationalToString(r);
        return { value: Number(text), text };
      };
      const dR = ratOf(d), negDR = negRational(dR);
      if (ef.kind === 'add' && d > 0 && f.max !== undefined) {
        const b = exact(f.max, dR);
        out.push({ action: a.name, cond: { path: ef.path, op: '<=', value: b.value },
          guard: `${ef.path} + ${d} <= ${f.max}`,
          detail: `weakest-precondition guard ${ef.path} <= ${b.text} keeps ${ef.path} within max ${f.max}` });
      }
      if (ef.kind === 'sub' && d > 0 && f.min !== undefined) {
        const b = exact(f.min, negDR);
        out.push({ action: a.name, cond: { path: ef.path, op: '>=', value: b.value },
          guard: `${ef.path} - ${d} >= ${f.min}`,
          detail: `weakest-precondition guard ${ef.path} >= ${b.text} keeps ${ef.path} within min ${f.min}` });
      }
      if (ef.kind === 'add' && d < 0 && f.min !== undefined) {
        const b = exact(f.min, dR);
        out.push({ action: a.name, cond: { path: ef.path, op: '>=', value: b.value },
          guard: `${ef.path} + ${d} >= ${f.min}`,
          detail: `weakest-precondition guard ${ef.path} >= ${b.text} keeps ${ef.path} within min ${f.min}` });
      }
      if (ef.kind === 'sub' && d < 0 && f.max !== undefined) {
        const b = exact(f.max, negDR);
        out.push({ action: a.name, cond: { path: ef.path, op: '<=', value: b.value },
          guard: `${ef.path} - ${d} <= ${f.max}`,
          detail: `weakest-precondition guard ${ef.path} <= ${b.text} keeps ${ef.path} within max ${f.max}` });
      }
    }
    for (const rule of ir.forbidden.filter(x => x.action === a.name))
      for (const c of rule.when) {
        const neg: SysCond = { ...c, op: FLIP[c.op] };
        out.push({ action: a.name, cond: neg,
          guard: `${neg.path} ${neg.op} ${neg.valueRef ?? JSON.stringify(neg.value)}`,
          detail: `negate forbidden ${rule.name} condition as a precondition on ${a.name}` });
      }
  }
  return out.slice(0, 16);
}
function withGuard(ir: SystemIR, cand: RepairCandidate): SystemIR {
  const copy: SystemIR = structuredClone(ir);
  const action = copy.actions.find(a => a.name === cand.action)!;
  action.preconditions = [...action.preconditions, structuredClone(cand.cond)];
  return copy;
}

// ------------------------------------------------------------------- main
function proveInternal(ir: SystemIR, opts: ProveUnboundedOptions, depth: number):
    SymbolicInvariantReport {
  const ints = integerFields(ir);
  const unsupported = unsupportedReasons(ir);
  const integerNames = [...ints].filter(([, v]) => v).map(([k]) => k);
  const assumptions = [
    'initial state: every instance field ranges over its full spec domain',
    ...(integerNames.length
      ? [`integer-valued fields (integral bounds, integer-preserving writes): ${integerNames.join(', ')}`]
      : []),
    'safety scope: spec bounds + forbidden rules; deadlock/liveness not claimed',
  ];
  let inv = initialInvariant(ir, ints);
  let checks: InvariantCheck[] = [];
  let iterations = 0, converged = false;
  const widened: string[] = [];
  if (!unsupported.length) {
    for (let iter = 1; iter <= 32; iter++) {
      iterations = iter;
      const outcome = checkInvariant(ir, inv, ints);
      checks = outcome.checks;
      let next: Invariant = new Map(inv);
      for (const [k, post] of outcome.stepPosts)
        next.set(k, joinAbs(next.get(k) ?? topSet(), post.abs, post.field));
      if (iter > 6) { // widening: endpoints still expanding go to +-inf
        for (const [k, a] of next) {
          const prev = inv.get(k);
          if (a.kind !== 'num' || prev?.kind !== 'num') continue;
          let { lo, hi } = a;
          if (cmpLo(lo, prev.lo) < 0) { lo = LO_INF; if (!widened.includes(k)) widened.push(k); }
          if (cmpHi(hi, prev.hi) > 0) { hi = HI_INF; if (!widened.includes(k)) widened.push(k); }
          next.set(k, { ...a, lo, hi });
        }
      }
      const stable = [...next].every(([k, a]) => absKey(a) === absKey(inv.get(k) ?? topSet()));
      inv = next;
      if (stable) { converged = true; break; }
    }
    if (converged) checks = checkInvariant(ir, inv, ints).checks;
  }
  const abstractProven = !unsupported.length && converged && checks.length > 0 &&
    checks.every(c => c.ok);
  const unknownReasons = [...unsupported];
  if (!unsupported.length && !converged)
    unknownReasons.push('abstract fixed point not reached within iteration cap');
  if (!unsupported.length && converged && !abstractProven)
    for (const c of checks.filter(x => !x.ok))
      unknownReasons.push(`${c.kind}${c.action ? ` ${c.action}` : ''}${c.rule ? ` ${c.rule}` : ''}: ${c.detail}`);

  let bounded: ReachabilityReport | null = null;
  if (!opts.skipBoundedFallback) {
    try { bounded = proveReachability(ir, opts); } catch { bounded = null; }
  }
  const boundedCx = bounded?.counterexample ?? null;
  const boundedSafetyCx = boundedCx && boundedCx.kind !== 'deadlock' ? boundedCx : null;

  let status: UnboundedStatus;
  let counterexample: Counterexample | null = null;
  if (abstractProven && !boundedSafetyCx) status = 'proven_unbounded';
  else if (boundedCx) { status = 'counterexample'; counterexample = boundedCx; }
  else status = 'unknown';
  if (abstractProven && boundedSafetyCx)
    unknownReasons.push('bounded search found a safety counterexample contradicting the abstract proof; proof withdrawn');

  // Repair: prefer a weakest-precondition guard re-proven unbounded;
  // otherwise surface the bounded prover's verified-bounded repair.
  let repair: GuardRepair | null = null;
  if (status !== 'proven_unbounded' && !opts.skipRepair && depth === 0) {
    for (const cand of wpRepairCandidates(ir)) {
      const modified = withGuard(ir, cand);
      const recheck = proveInternal(modified,
        { skipBoundedFallback: true, skipRepair: true }, depth + 1);
      if (recheck.status !== 'proven_unbounded') continue;
      const action = ir.actions.find(a => a.name === cand.action)!;
      const canon = partitionsOf(action, ir)[0] ?? new Map();
      const { env } = refineEnv(ir, action, baseEnv(ir, action, inv, canon),
        [...action.preconditions, cand.cond], canon);
      repair = { action: cand.action, guard: cand.guard, cond: cand.cond,
        detail: `${cand.detail}; re-proven proven_unbounded with this guard`,
        eliminatesCounterexample: true,
        keepsValidStatesReachable: !envEmpty(env), verified: false };
      break;
    }
    if (!repair && bounded?.repair) repair = bounded.repair;
  }

  const invariant = describeInvariant(ir, inv);
  const certificate: UnboundedCertificate | null = unsupported.length ? null : {
    invariant, checks, actionsCovered: ir.actions.map(a => a.name),
    iterations, widened, assumptions, verified: false };
  const summary = status === 'proven_unbounded'
    ? `Proven safe for unboundedly many steps (bounds + forbidden) by inductive invariant ` +
      `over exact rationals; ${checks.length} checks, ${iterations} fixed-point iteration(s). ` +
      (boundedCx?.kind === 'deadlock'
        ? 'Bounded search separately found a deadlock (liveness, outside this safety claim). ' : '') +
      'verified:false — you verify.'
    : status === 'counterexample'
      ? `Counterexample (${counterexample!.kind}: ${counterexample!.rule}) in ` +
        `${counterexample!.depth} step(s); not safe. verified:false — you verify.`
      : `Unknown: no unbounded proof and no concrete counterexample` +
        `${bounded?.provedSafeUpToDepth ? ` (bounded-safe up to depth ${bounded.provedSafeUpToDepth} only)` : ''}. ` +
        'Not claimed safe. verified:false — you verify.';
  const traceEn = [summary,
    ...invariant.map(i => `invariant: ${i.description}`),
    ...(repair ? [`repair: precondition on ${repair.action}: ${repair.guard} ` +
      `(eliminates: ${repair.eliminatesCounterexample}, keeps valid reachable: ${repair.keepsValidStatesReachable})`] : []),
    ...unknownReasons.map(r => `unknown reason: ${r}`)];
  const traceAr = [status === 'proven_unbounded'
      ? 'سلامة غير محدودة الخطوات مُثبتة بثابت استقرائي على أعداد كسرية دقيقة — غير مُتحقَّق، أنت المُتحقِّق'
      : status === 'counterexample'
        ? 'وُجد مثال مضاد — ليست آمنة — غير مُتحقَّق، أنت المُتحقِّق'
        : 'غير معروف: لا إثبات غير محدود ولا مثال مضاد — لا تُدَّعى السلامة — غير مُتحقَّق، أنت المُتحقِّق',
    ...invariant.map(i => `الثابت: ${i.description}`)];
  return { status, invariant, certificate, counterexample, repair,
    boundedFallback: bounded, unknownReasons, summary, traceEn, traceAr,
    verified: false };
}

/** Unbounded proof first; bounded prover as counterexample search /
 *  cross-check (a bounded safety counterexample withdraws the proof). */
export function proveUnbounded(ir: SystemIR, opts: ProveUnboundedOptions = {}):
    SymbolicInvariantReport {
  return proveInternal(ir, opts, 0);
}
/** Combined safety: unbounded invariant proof, then bounded search. */
export function proveSafety(ir: SystemIR, opts: ProveUnboundedOptions = {}):
    SymbolicInvariantReport {
  return proveInternal(ir, { ...opts, skipBoundedFallback: false }, 0);
}
