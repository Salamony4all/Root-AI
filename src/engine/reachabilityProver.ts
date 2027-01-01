/**
 * Bounded multi-step reachability, counterexample & algebraic repair prover.
 *
 * Pure algebra over the SystemIR (Arabic Root×Wazn actions): initial worlds
 * are derived from the domain itself (enum members, booleans, numeric
 * min/max and every guard threshold ±1, date bounds/thresholds ±1 day,
 * string pattern samples, ref links) — no domain templates, no hardcoded
 * cases. BFS explores action sequences to depth k (1..6) under raw spec
 * semantics (an action fires when its preconditions hold, honouring
 * precedence overrides) and detects:
 *   a) a Forbidden rule whose condition is *brought about* by the trace
 *      while the forbidden action's preconditions hold (a loophole: the
 *      guard is load-bearing because a precondition is missing — a
 *      forbidden condition already exposed in the initial state is the
 *      guard working as intended, not a counterexample),
 *   b) a numeric/enum/string/date domain bound breached by effects, or
 *   c) a deadlock: a reached non-terminal state with zero enabled actions
 *      (terminal = the state sits in an explicit enum sink: a value set by
 *      an effect that no action precondition requires with ==; a system
 *      with no enum sink — e.g. numeric threshold guards — can deadlock).
 * Safety (forbidden/bound) has priority: BFS never short-circuits on a
 * deadlock; the shortest deadlock is recorded as a fallback/secondary
 * field and only becomes the counterexample when the full bounded search
 * finds no safety violation.
 * Returns the shortest concrete trace, or provedSafeUpToDepth with counts.
 * On a violation it abduces a minimal guard repair (negated forbidden
 * condition / bound guard / deadlock-entry guard) and verifies it by
 * re-running the BFS with the guard applied, requiring valid states to
 * stay reachable. verified:false always — Mohamed is the verifier.
 */
import { AWZAN } from './awzanAlgebra';
import {
  addDays, isIsoDate, samplePattern, satisfyingArgs,
  type SysAction, type SysCond, type SysEntity, type SysField, type SystemIR,
} from './systemCompiler';
import type { SpecValue } from './specCompiler';
import {
  parseRational, subRational, addRational, rationalToExactDecimal, rationalToString,
} from './exactAlgebraSolver';

type Inst = Record<string, unknown>;
type World = Record<string, Inst[]>;
type Args = Record<string, unknown>;

export interface TraceStep {
  action: string;
  args: Args;
  before: World;
  after: World;
}
export interface Counterexample {
  kind: 'forbidden' | 'bound' | 'deadlock';
  rule: string;
  depth: number;
  steps: TraceStep[];
  detail: string;
}
export interface GuardRepair {
  action: string;
  /** Exact missing precondition, as an expression over the action params. */
  guard: string;
  /** Structured form when the guard is a single SysCond. */
  cond: SysCond | null;
  detail: string;
  /** Re-running BFS with the guard found no violation of this kind/rule. */
  eliminatesCounterexample: boolean;
  /** Valid states/actions remain reachable under the guard. */
  keepsValidStatesReachable: boolean;
  verified: false;
}
export interface SafetyCertificate {
  arabic: string[];
  english: string[];
  rootWazn: { action: string; root: string; form: string; pattern: string; role: string }[];
  verified: false;
}
export interface ReachabilityReport {
  provedSafeUpToDepth: number | null;
  /** Shortest forbidden/bound violation; deadlock only if no safety hit. */
  counterexample: Counterexample | null;
  /** Shortest deadlock recorded during the full search (secondary). */
  deadlock: Counterexample | null;
  repair: GuardRepair | null;
  exploredStates: number;
  exploredTransitions: number;
  initialStates: number;
  truncated: boolean;
  certificate: SafetyCertificate;
  verified: false;
}
export interface ProveOptions {
  maxDepth?: number;
  maxStates?: number;
  maxTransitions?: number;
  maxInitialStates?: number;
}

// ---------- generic value/path algebra ----------
const clone = <T,>(v: T): T => structuredClone(v);
const getPath = (obj: unknown, path: string): unknown => {
  let v: unknown = obj;
  for (const seg of path.split('.')) v = (v as Record<string, unknown> | undefined)?.[seg];
  return v;
};
const condValue = (c: SysCond, args: Args): SpecValue =>
  c.valueRef && getPath(args, c.valueRef) !== undefined
    ? (getPath(args, c.valueRef) as SpecValue) : c.value;
const condHolds = (c: SysCond, args: Args): boolean => {
  const v = getPath(args, c.path), w = condValue(c, args);
  switch (c.op) {
    case '==': return v === w;
    case '!=': return v !== w;
    case '<': return (v as number) < (w as number);
    case '<=': return (v as number) <= (w as number);
    case '>': return (v as number) > (w as number);
    case '>=': return (v as number) >= (w as number);
  }
};
const canon = (v: unknown): string => JSON.stringify(v, (_k, val) =>
  val && typeof val === 'object' && !Array.isArray(val)
    ? Object.fromEntries(Object.entries(val as object).sort(([a], [b]) => a.localeCompare(b)))
    : val);

// ---------- domain-derived boundary values ----------
function fieldThresholds(ir: SystemIR, entity: string, field: string): SpecValue[] {
  const out: SpecValue[] = [];
  const scan = (action: SysAction, conds: SysCond[]) => {
    for (const c of conds) {
      const segs = c.path.split('.');
      const param = action.params.find(p => p.name === segs[0]);
      if (!param || c.valueRef) continue;
      // direct field, or nested ref field ending in this field name
      if ((param.type === entity && segs[1] === field) ||
          (segs.length > 2 && segs[segs.length - 1] === field)) out.push(c.value);
    }
  };
  for (const a of ir.actions) {
    scan(a, a.preconditions);
    for (const e of a.effects) {
      const segs = e.path.split('.');
      const param = a.params.find(p => p.name === segs[0]);
      if (param?.type === entity && segs[1] === field && !e.valueRef) out.push(e.value);
    }
  }
  for (const f of ir.forbidden) {
    const a = ir.actions.find(x => x.name === f.action);
    if (a) scan(a, f.when);
  }
  for (const o of ir.overrides) {
    const a = ir.actions.find(x => x.name === o.action);
    if (a) scan(a, o.when);
  }
  return out;
}

function boundaryValues(ir: SystemIR, entity: SysEntity, f: SysField): unknown[] {
  const th = fieldThresholds(ir, entity.name, f.name);
  const vals: unknown[] = [];
  const push = (v: unknown) => { if (!vals.some(x => canon(x) === canon(v))) vals.push(v); };
  if (f.type === 'enum') (f.values ?? []).forEach(push);
  else if (f.type === 'boolean') { push(false); push(true); }
  else if (f.type === 'number') {
    const lo = f.min ?? Number.NEGATIVE_INFINITY, hi = f.max ?? Number.POSITIVE_INFINITY;
    const cand = [f.min, f.max, 0, 1,
      ...th.filter((v): v is number => typeof v === 'number')
        .flatMap(v => [v - 1, v, v + 1])];
    for (const v of cand) if (v !== undefined && v >= lo && v <= hi) push(v);
    if (!vals.length) push(0);
  } else if (f.type === 'date') {
    const cand = [f.dateMin, f.dateMax,
      ...th.filter((v): v is string => isIsoDate(v)).flatMap(v => [addDays(v, -1), v, addDays(v, 1)])];
    for (const v of cand) if (v && (!f.dateMin || v >= f.dateMin) && (!f.dateMax || v <= f.dateMax)) push(v);
    if (!vals.length) push('2027-01-01');
  } else if (f.type === 'string') {
    if (f.pattern) { const s = samplePattern(f.pattern); if (s !== null) push(s); }
    th.filter(v => typeof v === 'string').forEach(push);
    if (f.minLen !== undefined) push('x'.repeat(f.minLen));
    if (f.maxLen !== undefined) push('x'.repeat(f.maxLen));
    if (!vals.length) push('');
  }
  return vals.slice(0, 12);
}

function defaultField(ir: SystemIR, entity: SysEntity, f: SysField): unknown {
  const vals = boundaryValues(ir, entity, f);
  if (f.type === 'number') {
    const mid = Math.min(f.max ?? 100, Math.max(f.min ?? 0, 50));
    return vals.includes(mid) ? mid : (vals[0] ?? 0);
  }
  return vals[0] ?? null;
}

function instanceCount(ir: SystemIR, entity: string): number {
  let n = 1;
  for (const a of ir.actions)
    n = Math.max(n, a.params.filter(p => p.type === entity).length);
  return Math.min(n, 2);
}

function baseWorld(ir: SystemIR): World {
  const world: World = {};
  for (const e of ir.entities) {
    world[e.name] = Array.from({ length: instanceCount(ir, e.name) }, () => {
      const inst: Inst = {};
      for (const f of e.fields)
        inst[f.name] = f.type === 'ref' ? null : f.type === 'collection' ? []
          : defaultField(ir, e, f);
      return inst;
    });
  }
  linkRefs(ir, world);
  return world;
}

/** ref fields point at the first world instance of their target (shared). */
function linkRefs(ir: SystemIR, world: World): void {
  for (const e of ir.entities)
    for (const inst of world[e.name] ?? [])
      for (const f of e.fields)
        if (f.type === 'ref' && f.target && world[f.target]?.[0])
          inst[f.name] = world[f.target][0];
}

function initialWorlds(ir: SystemIR, cap: number): World[] {
  const worlds: World[] = [];
  const seen = new Set<string>();
  const add = (w: World) => {
    const k = canon(w);
    if (!seen.has(k) && worlds.length < cap) { seen.add(k); worlds.push(w); }
  };
  add(baseWorld(ir));
  // One-field-at-a-time boundary variations of the first instance.
  for (const e of ir.entities)
    for (const f of e.fields) {
      if (f.type === 'ref' || f.type === 'collection') continue;
      for (const v of boundaryValues(ir, e, f)) {
        const w = baseWorld(ir);
        if (w[e.name]?.[0]) w[e.name][0][f.name] = v;
        add(w);
      }
    }
  // Worlds satisfying each action (so enabled paths are explored).
  for (const a of ir.actions) {
    try {
      const sat = satisfyingArgs(ir, a) as Args;
      const w = baseWorld(ir);
      const used = new Map<string, number>();
      for (const p of a.params) {
        const ent = ir.entities.find(e => e.name === p.type);
        if (!ent || !sat[p.name] || typeof sat[p.name] !== 'object') continue;
        const idx = Math.min(used.get(p.type) ?? 0, (w[p.type]?.length ?? 1) - 1);
        used.set(p.type, (used.get(p.type) ?? 0) + 1);
        if (w[p.type]?.[idx])
          for (const f of ent.fields)
            if (f.type !== 'ref' && f.type !== 'collection' && f.name in (sat[p.name] as Inst))
              w[p.type][idx][f.name] = (sat[p.name] as Inst)[f.name];
      }
      linkRefs(ir, w);
      add(w);
    } catch { /* satisfyingArgs is best-effort */ }
  }
  return worlds;
}

function scalarValues(ir: SystemIR, action: SysAction, paramName: string, type: string): unknown[] {
  const vals: unknown[] = [];
  const push = (v: unknown) => { if (!vals.some(x => canon(x) === canon(v))) vals.push(v); };
  const th: SpecValue[] = [];
  const scan = (conds: SysCond[]) => conds.forEach(c => {
    if (c.path === paramName && !c.valueRef) th.push(c.value);
    if (c.valueRef === paramName && typeof c.value === 'number') th.push(c.value);
  });
  scan(action.preconditions);
  ir.forbidden.filter(f => f.action === action.name).forEach(f => scan(f.when));
  ir.overrides.filter(o => o.action === action.name).forEach(o => scan(o.when));
  // Params feeding a set-effect inherit the target field's domain
  // boundaries (bound-1/bound/bound+1, date bounds ±1 day, enum members).
  const targetFields: SysField[] = [];
  for (const e of action.effects) {
    if (e.kind !== 'set' || e.valueRef !== paramName) continue;
    const segs = e.path.split('.');
    const param = action.params.find(p => p.name === segs[0]);
    let ent = ir.entities.find(x => x.name === param?.type);
    let field = ent?.fields.find(x => x.name === segs[1]);
    for (let i = 1; i < segs.length - 1 && field; i++) {
      ent = ir.entities.find(x => x.name === field!.target);
      field = ent?.fields.find(x => x.name === segs[i + 1]);
    }
    if (field) targetFields.push(field);
  }
  if (type === 'number') {
    [0, 1, -1, ...th.filter((v): v is number => typeof v === 'number')
      .flatMap(v => [v - 1, v, v + 1]),
     ...targetFields.flatMap(f => [f.min, f.max]
       .filter((v): v is number => v !== undefined).flatMap(v => [v - 1, v, v + 1]))].forEach(push);
  } else if (type === 'boolean') { push(false); push(true); }
  else {
    th.forEach(push);
    for (const f of targetFields) {
      if (f.type === 'enum') (f.values ?? []).forEach(push);
      if (f.type === 'date') [f.dateMin, f.dateMax].forEach(v => {
        if (v) [addDays(v, -1), v, addDays(v, 1)].forEach(push); });
      if (f.type === 'string' && f.pattern) {
        const sample = samplePattern(f.pattern); if (sample !== null) push(sample);
      }
    }
    if (!vals.length) push('');
  }
  return vals.slice(0, 10);
}

// ---------- transition semantics ----------
interface Binding { args: Args; choice: Record<string, number> }

function bindings(ir: SystemIR, world: World, action: SysAction): Binding[] {
  let combos: Binding[] = [{ args: {}, choice: {} }];
  for (const p of action.params) {
    const ent = ir.entities.find(e => e.name === p.type);
    const next: Binding[] = [];
    for (const c of combos) {
      if (ent) {
        const insts = world[p.type] ?? [];
        insts.forEach((inst, idx) => {
          // distinct instances for same-entity params when available
          const sameEntityParams = action.params.filter(x => x.type === p.type).length;
          if (sameEntityParams > 1 && insts.length >= sameEntityParams &&
              Object.entries(c.choice).some(([k, v]) =>
                action.params.find(x => x.name === k)?.type === p.type && v === idx)) return;
          next.push({ args: { ...c.args, [p.name]: inst },
            choice: { ...c.choice, [p.name]: idx } });
        });
      } else {
        for (const v of scalarValues(ir, action, p.name, p.type))
          next.push({ args: { ...c.args, [p.name]: v }, choice: c.choice });
      }
    }
    combos = next.slice(0, 256);
    if (!combos.length) break;
  }
  return combos;
}

function activeOverride(ir: SystemIR, action: SysAction, args: Args) {
  return ir.overrides.filter(o => o.action === action.name &&
    o.when.every(c => condHolds(c, args)))
    .sort((a, b) => b.precedence - a.precedence)[0];
}
function preconditionsHold(ir: SystemIR, action: SysAction, args: Args): boolean {
  const ov = activeOverride(ir, action, args);
  return action.preconditions.every(c => condHolds(c, args) || ov?.bypass.includes(c.path));
}

/** Apply effects to a cloned world via args referencing its instances. */
function applyEffects(world: World, action: SysAction, choice: Record<string, number>,
    scalarArgs: Args): { world: World; args: Args } | null {
  const next = clone(world);
  const args: Args = { ...scalarArgs };
  for (const p of action.params)
    if (next[p.type]) args[p.name] = next[p.type][choice[p.name] ?? 0];
  // Pre-state snapshot: evaluateSystem reads every effect valueRef
  // from the PRE-state args while targets update sequentially.
  // Reading valueRef from the mutated args hid bound breaches
  // (false SAFE), so deltas come from this snapshot only.
  const preArgs: Args = structuredClone(args);
  for (const e of action.effects) {
    const segs = e.path.split('.');
    let target = args as Record<string, unknown>;
    for (const seg of segs.slice(0, -1))
      target = target?.[seg] as Record<string, unknown>;
    if (!target || typeof target !== 'object' || segs.length < 2) return null;
    const field = segs[segs.length - 1];
    const delta = e.valueRef && getPath(preArgs, e.valueRef) !== undefined
      ? getPath(preArgs, e.valueRef) : e.value;
    target[field] = e.kind === 'set' ? delta
      : (target[field] as number) + (e.kind === 'add' ? 1 : -1) * (delta as number);
  }
  return { world: next, args };
}

function boundBreach(ir: SystemIR, world: World): string | null {
  const seen = new Set<unknown>();
  const check = (ent: SysEntity, inst: Inst, prefix: string): string | null => {
    if (!inst || typeof inst !== 'object' || seen.has(inst)) return null;
    seen.add(inst);
    for (const f of ent.fields) {
      const v = inst[f.name];
      if (f.type === 'number' && typeof v === 'number' &&
          ((f.min !== undefined && v < f.min) || (f.max !== undefined && v > f.max)))
        return `${prefix}.${f.name} = ${v} outside [${f.min ?? '-inf'}..${f.max ?? 'inf'}]`;
      if (f.type === 'enum' && f.values && typeof v === 'string' && !f.values.includes(v))
        return `${prefix}.${f.name} = ${v} not in enum [${f.values.join(',')}]`;
      if (f.type === 'string' && typeof v === 'string' &&
          ((f.pattern && !new RegExp(f.pattern).test(v)) ||
           (f.minLen !== undefined && v.length < f.minLen) ||
           (f.maxLen !== undefined && v.length > f.maxLen)))
        return `${prefix}.${f.name} = ${JSON.stringify(v)} violates string pattern/length`;
      if (f.type === 'date' && typeof v === 'string' &&
          (!isIsoDate(v) || (f.dateMin && v < f.dateMin) || (f.dateMax && v > f.dateMax)))
        return `${prefix}.${f.name} = ${v} outside date bounds`;
      if (f.type === 'ref' && f.target && v && typeof v === 'object') {
        const sub = ir.entities.find(e => e.name === f.target);
        const bad = sub && check(sub, v as Inst, `${prefix}.${f.name}`);
        if (bad) return bad;
      }
    }
    return null;
  };
  for (const e of ir.entities)
    for (let i = 0; i < (world[e.name]?.length ?? 0); i++) {
      const bad = check(e, world[e.name][i], `${e.name}[${i}]`);
      if (bad) return bad;
    }
  return null;
}

function enabledCount(ir: SystemIR, world: World,
    guard?: (action: SysAction, args: Args) => boolean): number {
  let n = 0;
  for (const a of ir.actions)
    for (const b of bindings(ir, world, a))
      if (preconditionsHold(ir, a, b.args) && (!guard || guard(a, b.args))) n++;
  return n;
}

/** Resolve a param path (possibly through refs) to its entity + field. */
function resolveField(ir: SystemIR, action: SysAction, path: string):
    { entity: SysEntity; field: SysField } | null {
  const segs = path.split('.');
  const param = action.params.find(p => p.name === segs[0]);
  let ent: SysEntity | undefined = ir.entities.find(e => e.name === param?.type);
  if (!ent || segs.length < 2) return null;
  for (let i = 1; i < segs.length; i++) {
    const field: SysField | undefined = ent.fields.find(f => f.name === segs[i]);
    if (!field) return null;
    if (i === segs.length - 1) return { entity: ent, field };
    const next: SysEntity | undefined = ir.entities.find(e => e.name === field.target);
    if (!next) return null;
    ent = next;
  }
  return null;
}

/**
 * Explicit enum sinks: values set by an effect that no action
 * precondition requires with ==. Only sitting in such a sink makes a
 * zero-enabled state terminal; numeric/boolean threshold systems have
 * no sink, so their zero-enabled states are genuine deadlocks.
 */
function enumSinks(ir: SystemIR): Set<string> {
  const setByEffect = new Set<string>(), required = new Set<string>();
  for (const a of ir.actions) {
    for (const e of a.effects) {
      if (e.kind !== 'set' || e.valueRef || typeof e.value !== 'string') continue;
      const r = resolveField(ir, a, e.path);
      if (r?.field.type === 'enum')
        setByEffect.add(`${r.entity.name}.${r.field.name}=${e.value}`);
    }
    for (const c of a.preconditions) {
      if (c.op !== '==' || c.valueRef || typeof c.value !== 'string') continue;
      const r = resolveField(ir, a, c.path);
      if (r?.field.type === 'enum')
        required.add(`${r.entity.name}.${r.field.name}=${c.value}`);
    }
  }
  return new Set([...setByEffect].filter(s => !required.has(s)));
}

function isTerminal(ir: SystemIR, world: World, sinks: Set<string>): boolean {
  if (!sinks.size) return false;
  for (const e of ir.entities)
    for (const inst of world[e.name] ?? [])
      for (const f of e.fields)
        if (f.type === 'enum' && sinks.has(`${e.name}.${f.name}=${String(inst[f.name])}`))
          return true;
  return false;
}

// ---------- BFS ----------
interface Node { world: World; initial: World; steps: TraceStep[] }
interface BfsResult {
  violation: Counterexample | null;
  deadlock: Counterexample | null;
  exploredStates: number; exploredTransitions: number;
  truncated: boolean; completedDepth: number;
  reachableEnumValues: Set<string>; anyEnabled: boolean;
  /** Distinct non-initial worlds reached by firing an action. */
  reachablePostStates: Set<string>;
}

function bfs(ir: SystemIR, maxDepth: number, maxStates: number, maxTransitions: number,
    initials: World[], guard?: (action: SysAction, args: Args) => boolean): BfsResult {
  const visited = new Set<string>();
  let frontier: Node[] = [];
  for (const w of initials) {
    const k = canon(w);
    if (!visited.has(k)) { visited.add(k); frontier.push({ world: w, initial: w, steps: [] }); }
  }
  let exploredStates = frontier.length, exploredTransitions = 0;
  let truncated = false, completedDepth = 0;
  const reachableEnumValues = new Set<string>();
  const reachablePostStates = new Set<string>();
  const initialKeys = new Set(frontier.map(n => canon(n.world)));
  const sinks = enumSinks(ir);
  let deadlock: Counterexample | null = null;
  let anyEnabled = false;
  const noteEnums = (w: World) => {
    for (const e of ir.entities) for (const inst of w[e.name] ?? [])
      for (const f of e.fields)
        if (f.type === 'enum') reachableEnumValues.add(`${e.name}.${f.name}=${String(inst[f.name])}`);
  };
  frontier.forEach(n => noteEnums(n.world));

  for (let depth = 0; depth < maxDepth; depth++) {
    const nextFrontier: Node[] = [];
    for (const node of frontier) {
      for (const action of ir.actions) {
        for (const b of bindings(ir, node.world, action)) {
          if (!preconditionsHold(ir, action, b.args)) continue;
          if (guard && !guard(action, b.args)) continue;
          anyEnabled = true;
          exploredTransitions++;
          if (exploredTransitions > maxTransitions) { truncated = true; break; }
          const scalarArgs: Args = {};
          for (const p of action.params)
            if (!ir.entities.some(e => e.name === p.type)) scalarArgs[p.name] = b.args[p.name];
          const applied = applyEffects(node.world, action, b.choice, scalarArgs);
          if (!applied) continue;
          const step: TraceStep = { action: action.name, args: clone(b.args),
            before: clone(node.world), after: clone(applied.world) };
          // (a) Forbidden brought about by the trace.
          const ov = activeOverride(ir, action, b.args);
          for (const f of ir.forbidden.filter(x => x.action === action.name)) {
            if (!f.when.every(c => condHolds(c, b.args))) continue;
            if (ov && f.when.length > 0 && f.when.every(c => ov.bypass.includes(c.path))) continue;
            // Was this binding already exposed (forbidden + preconditions)
            // in the initial world? Then the guard is working, not a loophole.
            const initBinding = bindings(ir, node.initial, action)
              .find(x => canon(x.choice) === canon(b.choice) &&
                Object.keys(scalarArgs).every(k => canon(x.args[k]) === canon(scalarArgs[k])));
            const exposedInitially = initBinding !== undefined &&
              preconditionsHold(ir, action, initBinding.args) &&
              f.when.every(c => condHolds(c, initBinding.args));
            if (exposedInitially && node.steps.length === 0) continue;
            if (exposedInitially) continue;
            return { violation: { kind: 'forbidden', rule: f.name, depth: depth + 1,
                steps: [...node.steps, step],
                detail: `${action.name} becomes runnable while forbidden ${f.name} holds ` +
                  `(${f.when.map(c => `${c.path} ${c.op} ${String(condValue(c, b.args))}`).join(' && ') || 'unconditional'}) ` +
                  `after ${depth + 1} step(s) — a precondition is missing` },
              exploredStates, exploredTransitions, truncated, completedDepth: depth,
              deadlock, reachableEnumValues, anyEnabled, reachablePostStates };
          }
          // (b) Bound breach after effects.
          const breach = boundBreach(ir, applied.world);
          if (breach)
            return { violation: { kind: 'bound', rule: breach.split(' = ')[0], depth: depth + 1,
                steps: [...node.steps, step],
                detail: `${action.name} breaches domain bound: ${breach} after ${depth + 1} step(s)` },
              exploredStates, exploredTransitions, truncated, completedDepth: depth,
              deadlock, reachableEnumValues, anyEnabled, reachablePostStates };
          const postKey = canon(applied.world);
          if (!initialKeys.has(postKey)) reachablePostStates.add(postKey);
          const key = `${postKey}|${canon(node.initial)}`;
          if (visited.has(key)) continue;
          if (exploredStates >= maxStates) { truncated = true; continue; }
          visited.add(key);
          exploredStates++;
          noteEnums(applied.world);
          const child: Node = { world: applied.world, initial: node.initial,
            steps: [...node.steps, step] };
          nextFrontier.push(child);
          // (c) Deadlock: record the shortest as fallback only — never
          // short-circuit; safety violations at any depth outrank it.
          if (!deadlock && enabledCount(ir, applied.world, guard) === 0 &&
              !isTerminal(ir, applied.world, sinks))
            deadlock = { kind: 'deadlock', rule: action.name, depth: depth + 1,
              steps: child.steps,
              detail: `after ${depth + 1} step(s) no action is enabled and the state ` +
                `sits in no explicit enum sink (non-terminal deadlock)` };
        }
        if (truncated) break;
      }
      if (truncated) break;
    }
    if (!truncated) completedDepth = depth + 1;
    frontier = nextFrontier;
    if (!frontier.length) { completedDepth = maxDepth; break; }
    if (truncated) break;
  }
  // Full bounded search done: deadlock surfaces only with zero safety hits.
  return { violation: deadlock, exploredStates, exploredTransitions, truncated,
    completedDepth, deadlock, reachableEnumValues, anyEnabled, reachablePostStates };
}

// ---------- algebraic repair (abduction) ----------
const FLIP: Record<SysCond['op'], SysCond['op']> =
  { '==': '!=', '!=': '==', '<': '>=', '<=': '>', '>': '<=', '>=': '<' };
const condText = (c: SysCond) =>
  `${c.path} ${c.op} ${c.valueRef ?? JSON.stringify(c.value)}`;

interface RepairCandidate {
  action: string; guardText: string; cond: SysCond | null;
  predicate: (args: Args) => boolean; detail: string;
}

function repairCandidates(ir: SystemIR, cx: Counterexample): RepairCandidate[] {
  const last = cx.steps[cx.steps.length - 1];
  const action = ir.actions.find(a => a.name === last.action);
  if (!action) return [];
  const out: RepairCandidate[] = [];
  if (cx.kind === 'forbidden') {
    const f = ir.forbidden.find(x => x.name === cx.rule);
    if (!f) return [];
    // Prefer negating a condition whose truth changed during the trace.
    const changed = f.when.filter(c => {
      const first = cx.steps[0];
      return !condHolds(c, first.args as Args) && condHolds(c, last.args as Args);
    });
    for (const c of [...changed, ...f.when.filter(c => !changed.includes(c))]) {
      const neg: SysCond = { ...c, op: FLIP[c.op] };
      out.push({ action: action.name, guardText: condText(neg), cond: neg,
        predicate: args => condHolds(neg, args),
        detail: `add precondition ${condText(neg)} to ${action.name} so forbidden ${f.name} can never be entered` });
    }
    if (!f.when.length)
      out.push({ action: action.name, guardText: 'false', cond: null,
        predicate: () => false,
        detail: `${action.name} is unconditionally forbidden — remove it or the rule` });
  } else if (cx.kind === 'bound') {
    // Guard each add/sub effect on the breached field by its domain bound.
    for (const e of action.effects) {
      if (e.kind === 'set') continue;
      const segs = e.path.split('.');
      const param = action.params.find(p => p.name === segs[0]);
      const ent = ir.entities.find(x => x.name === param?.type);
      let field: SysField | undefined = ent?.fields.find(x => x.name === segs[1]);
      let curEnt = ent;
      for (let i = 1; i < segs.length && field; i++) {
        if (i === segs.length - 1) break;
        curEnt = ir.entities.find(x => x.name === field!.target);
        field = curEnt?.fields.find(x => x.name === segs[i + 1]);
      }
      if (!field || field.type !== 'number') continue;
      const deltaText = e.valueRef ?? String(e.value);
      if (e.kind === 'add' && field.max !== undefined) {
        const max = field.max;
        out.push({ action: action.name, cond: null,
          guardText: `${e.path} + ${deltaText} <= ${max}`,
          predicate: args => (getPath(args, e.path) as number) +
            (e.valueRef ? (getPath(args, e.valueRef) as number) : (e.value as number)) <= max,
          detail: `add precondition ${e.path} + ${deltaText} <= ${max} to ${action.name}` });
      }
      if (e.kind === 'sub' && field.min !== undefined) {
        const min = field.min;
        out.push({ action: action.name, cond: null,
          guardText: `${e.path} - ${deltaText} >= ${min}`,
          predicate: args => (getPath(args, e.path) as number) -
            (e.valueRef ? (getPath(args, e.valueRef) as number) : (e.value as number)) >= min,
          detail: `add precondition ${e.path} - ${deltaText} >= ${min} to ${action.name}` });
      }
    }
    // Set-effect breach: guard the set value's source.
    for (const e of action.effects) {
      if (e.kind !== 'set' || !e.valueRef) continue;
      out.push({ action: action.name, cond: null,
        guardText: `${e.valueRef} within domain of ${e.path}`,
        predicate: args => {
          const trial = clone(last.before);
          const applied = applyEffects(trial, action,
            Object.fromEntries(action.params.filter(p => ir.entities.some(x => x.name === p.type))
              .map(p => [p.name, 0])),
            Object.fromEntries(Object.entries(args)
              .filter(([k]) => !ir.entities.some(x => x.name ===
                action.params.find(p => p.name === k)?.type))));
          return applied !== null && boundBreach(ir, applied.world) === null;
        },
        detail: `guard ${action.name} so ${e.path} stays in domain` });
    }
  } else {
    // Deadlock: require, before entering, a successor precondition that
    // fails in the deadlocked state (mapped onto this action's params).
    const dead = last.after;
    for (const succ of ir.actions)
      for (const c of succ.preconditions) {
        const segs = c.path.split('.');
        const succParam = succ.params.find(p => p.name === segs[0]);
        const myParam = action.params.find(p => p.type === succParam?.type);
        if (!succParam || !myParam) continue;
        const mapped: SysCond = { ...c, path: [myParam.name, ...segs.slice(1)].join('.'),
          valueRef: c.valueRef && action.params.some(p => p.name === c.valueRef)
            ? c.valueRef : undefined };
        if (c.valueRef && !mapped.valueRef) continue;
        // Only propose if it actually fails in the deadlocked state.
        const probe: Args = {};
        for (const p of action.params)
          if (dead[p.type]?.[0]) probe[p.name] = dead[p.type][0];
        if (condHolds(mapped, probe)) continue;
        // Resource-preserving form: if entering action shifts the same
        // field by a literal delta, the pre-state must satisfy the
        // successor guard after that shift (value - delta), e.g. a
        // successor fuel >= 20 after fuel -= 25 needs fuel >= 45 before.
        let guard: SysCond = mapped;
        if (!mapped.valueRef && typeof mapped.value === 'number') {
          const target = resolveField(ir, action, mapped.path);
          // Exact BigInt rational delta: 0.3 - 0.1 = 1/5, never float.
          let delta = parseRational('0');
          for (const e of action.effects) {
            if (e.kind === 'set' || e.valueRef || typeof e.value !== 'number') continue;
            const r = resolveField(ir, action, e.path);
            if (target && r && r.entity.name === target.entity.name &&
                r.field.name === target.field.name) {
              const d = parseRational(String(e.value));
              delta = e.kind === 'add' ? addRational(delta, d) : subRational(delta, d);
            }
          }
          if (delta.num !== 0n) {
            const bound = subRational(parseRational(String(mapped.value)), delta);
            guard = { ...mapped,
              value: Number(rationalToExactDecimal(bound) ?? rationalToString(bound)) };
          }
        }
        out.push({ action: action.name, guardText: condText(guard), cond: guard,
          predicate: args => condHolds(guard, args),
          detail: `add precondition ${condText(guard)} to ${action.name} so it cannot ` +
            `enter the deadlocked state (successor ${succ.name} stays enabled)` });
      }
  }
  return out;
}

// ---------- certificate (Arabic Root×Wazn + English) ----------
const KIND_AR: Record<Counterexample['kind'], string> =
  { forbidden: 'ممنوع', bound: 'خرق حدّ', deadlock: 'جمود' };

function certificate(ir: SystemIR, cx: Counterexample | null, repair: GuardRepair | null,
    provedSafeUpToDepth: number | null, states: number, transitions: number): SafetyCertificate {
  const rootWazn = ir.actions.map(a => ({ action: a.name, root: a.root, form: a.form,
    pattern: AWZAN[a.form].pattern, role: AWZAN[a.form].role }));
  const arActions = rootWazn.map(r => `${r.action}(${r.root}×${r.pattern})`).join('، ');
  const arabic: string[] = [], english: string[] = [];
  if (cx) {
    arabic.push(`مثال مضاد (${KIND_AR[cx.kind]}: ${cx.rule}) في ${cx.depth} خطوة: ` +
      cx.steps.map(s => s.action).join(' ← '));
    english.push(`Counterexample (${cx.kind}: ${cx.rule}) in ${cx.depth} step(s): ` +
      cx.steps.map(s => s.action).join(' -> '));
    if (repair) {
      arabic.push(`إصلاح جبري: شرط مسبق على ${repair.action}: ${repair.guard} ` +
        `(يزيل المثال المضاد: ${repair.eliminatesCounterexample ? 'نعم' : 'لا'}، ` +
        `يبقي الحالات الصالحة: ${repair.keepsValidStatesReachable ? 'نعم' : 'لا'})`);
      english.push(`Algebraic repair: precondition on ${repair.action}: ${repair.guard} ` +
        `(eliminates counterexample: ${repair.eliminatesCounterexample}, ` +
        `keeps valid states reachable: ${repair.keepsValidStatesReachable})`);
    }
  } else {
    arabic.push(`شهادة سلامة محدودة: لا مثال مضاد حتى عمق ${provedSafeUpToDepth} ` +
      `(${states} حالة، ${transitions} انتقال)`);
    english.push(`Bounded safety certificate: no counterexample up to depth ` +
      `${provedSafeUpToDepth} (${states} states, ${transitions} transitions)`);
  }
  arabic.push(`الأفعال بجذر×وزن: ${arActions || '—'} — غير مُتحقَّق، أنت المُتحقِّق`);
  english.push(`Actions as root×wazn: ${rootWazn.map(r => `${r.action}(${r.root}x${r.pattern})`).join(', ') || '—'} — unverified, you verify`);
  return { arabic, english, rootWazn, verified: false };
}

// ---------- public API ----------
export function proveReachability(ir: SystemIR, opts: ProveOptions = {}): ReachabilityReport {
  const maxDepth = Math.max(1, Math.min(6, opts.maxDepth ?? 6));
  const maxStates = opts.maxStates ?? 30000;
  const maxTransitions = opts.maxTransitions ?? 200000;
  const initials = initialWorlds(ir, opts.maxInitialStates ?? 240);
  const res = bfs(ir, maxDepth, maxStates, maxTransitions, initials);
  const cx = res.violation;
  let repair: GuardRepair | null = null;
  if (cx) {
    for (const cand of repairCandidates(ir, cx)) {
      const check = bfs(ir, maxDepth, maxStates, maxTransitions, initials,
        (a, args) => a.name !== cand.action || cand.predicate(args));
      const eliminates = !check.violation ||
        check.violation.kind !== cx.kind || check.violation.rule !== cx.rule;
      // Enum-independent: numeric/boolean/date-only systems have zero
      // enums, so valid reachability = transitions still fire AND
      // non-initial post-action states remain reachable (plus enum
      // coverage > 0 when the spec does have enum fields).
      const hasEnums = ir.entities.some(e => e.fields.some(f => f.type === 'enum'));
      const keeps = check.anyEnabled && check.reachablePostStates.size > 0 &&
        (!hasEnums || check.reachableEnumValues.size > 0);
      repair = { action: cand.action, guard: cand.guardText, cond: cand.cond,
        detail: cand.detail, eliminatesCounterexample: eliminates,
        keepsValidStatesReachable: keeps, verified: false };
      if (eliminates && keeps) break;
    }
  }
  const provedSafeUpToDepth = cx ? null : res.completedDepth;
  return { provedSafeUpToDepth, counterexample: cx, deadlock: res.deadlock, repair,
    exploredStates: res.exploredStates, exploredTransitions: res.exploredTransitions,
    initialStates: initials.length, truncated: res.truncated,
    certificate: certificate(ir, cx, repair, provedSafeUpToDepth,
      res.exploredStates, res.exploredTransitions),
    verified: false };
}
export const proveSystemReachability = proveReachability;
export const analyzeReachability = proveReachability;
// Unbounded symbolic invariant prover (abstract interpretation over exact
// rationals); re-exported here so safety callers have one entry module.
// Backward compatible: bounded report shape above is unchanged.
export { proveUnbounded, proveSafety, verifyUnboundedCertificate } from './symbolicInvariantProver';
export type { SymbolicInvariantReport, UnboundedCertificate, UnboundedStatus } from './symbolicInvariantProver';
