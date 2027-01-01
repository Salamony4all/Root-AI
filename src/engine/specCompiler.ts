/**
 * Mīzān Coding — deterministic Spec -> Code + Tests compiler.
 *
 * Pure algebra, no domain templates: a spec (English or Arabic keywords)
 * compiles to an Awzan IR — entities are material (root), Form IV actions
 * mutate state (causative أَفْعَلَ), Form VII names resultant states
 * (اِنْفَعَلَ), NEGATIVE rules forbid, precedence overrides defeat lower
 * rules. The same IR is audited (contradictions + active abduction of
 * missing edge cases) BEFORE code emission, then emitted as strict
 * self-contained TypeScript plus a node:test suite. Nothing is verified
 * until the generated tests actually compile and pass — and even then
 * Mohamed is the verifier; `verified:false` here always.
 *
 * Spec grammar (one rule per line; Arabic keyword aliases in brackets):
 *   Entity [كيان] Name: field:number[min..max], f:enum[a,b], g:boolean, h:string
 *   Action [فعل] name (Form IV, root ح-ر-ر): when [عندما] cond and cond
 *        then [ثم] field = value, n -= 1, m += 2     (Form VII = resultant check)
 *   Forbidden [ممنوع] name: never [أبدا] action when cond
 *   Override [أولوية] name precedence N: action when cond bypass field,field
 *   cond := field (==|!=|<|<=|>|>=) (number|'string'|true|false|bareword)
 */
import { AWZAN, type VerbForm } from './awzanAlgebra';

export type SpecValue = number | string | boolean;
export interface SpecField { name: string; type: 'number'|'string'|'boolean'|'enum';
  min?: number; max?: number; values?: string[] }
export interface SpecEntity { name: string; fields: SpecField[] }
export interface SpecCond { field: string; op: '=='|'!='|'<'|'<='|'>'|'>='; value: SpecValue }
export interface SpecEffect { field: string; kind: 'set'|'add'|'sub'; value: SpecValue }
export interface SpecAction { name: string; form: VerbForm; root: string;
  preconditions: SpecCond[]; effects: SpecEffect[] }
export interface SpecForbidden { name: string; action: string; when: SpecCond[] }
export interface SpecOverride { name: string; precedence: number; action: string;
  when: SpecCond[]; bypass: string[] }
export interface SpecIR { entity: SpecEntity; actions: SpecAction[];
  forbidden: SpecForbidden[]; overrides: SpecOverride[]; verified: false }
export interface AuditFinding { kind: 'contradiction'|'missing'|'unknown';
  rule: string; detail: string; question?: string }
export interface SpecAudit { contradictions: AuditFinding[]; missing: AuditFinding[];
  questions: string[]; verified: false }

const KW: Record<string, string> = { 'كيان':'Entity','فعل':'Action','ممنوع':'Forbidden',
  'أولوية':'Override','عندما':'when','ثم':'then','أبدا':'never','صيغة':'Form','جذر':'root',
  'تجاوز':'bypass','أسبقية':'precedence','أبداً':'never','رقم':'number','نص':'string',
  'منطقي':'boolean','قائمة':'enum','تعداد':'enum','صحيح':'true','خطأ':'false' };
const normalizeKw = (s: string) => s.replace(/[\u0621-\u0652]+/g, w => KW[w] ?? w);

function parseValue(raw: string): SpecValue {
  const t = raw.trim();
  if (/^-?\d+(\.\d+)?$/.test(t)) return Number(t);
  if (t === 'true') return true; if (t === 'false') return false;
  return t.replace(/^['"]|['"]$/g, '');
}
function parseConds(raw: string): SpecCond[] {
  if (!raw.trim() || raw.trim() === 'always') return [];
  return raw.split(/\s+(?:and|و|&&)\s+/i).map(part => {
    const m = part.trim().match(/^([\p{L}\p{M}\p{N}_]+)\s*(==|!=|<=|>=|<|>)\s*(.+)$/u);
    if (!m) throw new Error(`unparseable condition: ${part}`);
    return { field: m[1], op: m[2] as SpecCond['op'], value: parseValue(m[3]) };
  });
}
function parseEffects(raw: string): SpecEffect[] {
  if (!raw.trim()) return [];
  return raw.split(/[,،]/).map(part => {
    const m = part.trim().match(/^([\p{L}\p{M}\p{N}_]+)\s*(\+=|-=|=)\s*(.+)$/u);
    if (!m) throw new Error(`unparseable effect: ${part}`);
    return { field: m[1], kind: m[2] === '=' ? 'set' : m[2] === '+=' ? 'add' : 'sub',
      value: parseValue(m[3]) };
  });
}

/** Parse a spec into Awzan IR. Throws on malformed lines (never guesses). */
export function parseSpec(text: string): SpecIR {
  let entity: SpecEntity | null = null;
  const actions: SpecAction[] = [], forbidden: SpecForbidden[] = [], overrides: SpecOverride[] = [];
  for (const rawLine of text.split(/\n|;/)) {
    const line = normalizeKw(rawLine.trim());
    if (!line || line.startsWith('#') || line.startsWith('//')) continue;
    let m: RegExpMatchArray | null;
    if ((m = line.match(/^Entity\s+([\p{L}\p{M}\p{N}_]+)\s*:\s*(.+)$/iu))) {
      const fields = m[2].split(/[,،](?![^\[]*\])/).map(part => {
        const f = part.trim().match(/^([\p{L}\p{M}\p{N}_]+)\s*:\s*(number|string|boolean|enum)(?:\[([^\]]*)\])?$/iu);
        if (!f) throw new Error(`unparseable field: ${part}`);
        const field: SpecField = { name: f[1], type: f[2].toLowerCase() as SpecField['type'] };
        if (field.type === 'number' && f[3]) {
          const b = f[3].match(/^(-?[\d.]+)\.\.(-?[\d.]+)$/);
          if (!b) throw new Error(`unparseable bounds: ${part}`);
          field.min = Number(b[1]); field.max = Number(b[2]);
        }
        if (field.type === 'enum') field.values = (f[3] ?? '').split(/[,،]/).map(v => v.trim()).filter(Boolean);
        return field;
      });
      entity = { name: m[1], fields };
    } else if ((m = line.match(/^Action\s+([\p{L}\p{M}\p{N}_]+)\s*(?:\(\s*Form\s+(X|IX|VIII|VII|VI|V|IV|III|II|I)\s*(?:,\s*root\s+([^\s)]+))?\s*\))?\s*:\s*(?:when\s+(.+?)\s+)?then\s+(.+)$/iu))) {
      actions.push({ name: m[1], form: (m[2]?.toUpperCase() as VerbForm) ?? 'IV',
        root: m[3] ?? '—', preconditions: parseConds(m[4] ?? ''), effects: parseEffects(m[5]) });
    } else if ((m = line.match(/^Forbidden\s+([\p{L}\p{M}\p{N}_]+)\s*:\s*never\s+([\p{L}\p{M}\p{N}_]+)(?:\s+when\s+(.+))?$/iu))) {
      forbidden.push({ name: m[1], action: m[2], when: parseConds(m[3] ?? '') });
    } else if ((m = line.match(/^Override\s+([\p{L}\p{M}\p{N}_]+)\s+precedence\s+(-?\d+)\s*:\s*([\p{L}\p{M}\p{N}_]+)\s+when\s+(.+?)\s+bypass\s+([\p{L}\p{N}_,\s]+)$/iu))) {
      overrides.push({ name: m[1], precedence: Number(m[2]), action: m[3],
        when: parseConds(m[4]), bypass: m[5].split(/[,،]/).map(s => s.trim()).filter(Boolean) });
    } else throw new Error(`unparseable spec line: ${rawLine.trim()}`);
  }
  if (!entity) throw new Error('spec has no Entity line');
  if (!actions.length) throw new Error('spec has no Action lines');
  return { entity, actions, forbidden, overrides, verified: false };
}

const condHolds = (c: SpecCond, s: Record<string, SpecValue>): boolean => {
  const v = s[c.field];
  switch (c.op) { case '==': return v === c.value; case '!=': return v !== c.value;
    case '<': return (v as number) < (c.value as number);
    case '<=': return (v as number) <= (c.value as number);
    case '>': return (v as number) > (c.value as number);
    case '>=': return (v as number) >= (c.value as number); }
};
/** IR semantics — the single evaluator emitter and tests are checked against. */
export function evaluateTransition(ir: SpecIR, state: Record<string, SpecValue>, actionName: string):
  { ok: true; state: Record<string, SpecValue> } | { ok: false; reason: string } {
  const action = ir.actions.find(a => a.name === actionName);
  if (!action) return { ok: false, reason: `unknown action ${actionName}` };
  const activeOverride = ir.overrides.filter(o => o.action === actionName &&
    o.when.every(c => condHolds(c, state))).sort((a, b) => b.precedence - a.precedence)[0];
  for (const f of ir.forbidden.filter(f => f.action === actionName))
    if (f.when.every(c => condHolds(c, state)) &&
        !(activeOverride && f.when.length > 0 && f.when.every(c => activeOverride.bypass.includes(c.field))))
      return { ok: false, reason: `forbidden:${f.name}` };
  for (const c of action.preconditions)
    if (!condHolds(c, state) && !activeOverride?.bypass.includes(c.field))
      return { ok: false, reason: `precondition:${c.field}${c.op}${String(c.value)}` };
  const next = { ...state };
  for (const e of action.effects) {
    if (e.kind === 'set') next[e.field] = e.value;
    else { const delta = typeof e.value === 'string' && e.value in state
        ? (state[e.value] as number) : (e.value as number);
      next[e.field] = (next[e.field] as number) + (e.kind === 'add' ? 1 : -1) * delta; }
  }
  for (const f of ir.entity.fields) {
    const v = next[f.name];
    if (f.type === 'number' && ((f.min !== undefined && (v as number) < f.min) ||
        (f.max !== undefined && (v as number) > f.max)))
      return { ok: false, reason: `bound:${f.name}` };
    if (f.type === 'enum' && f.values && !f.values.includes(v as string))
      return { ok: false, reason: `enum:${f.name}` };
  }
  return { ok: true, state: next };
}

/** Pre-code audit: contradictions + abduced missing edge cases. */
export function auditSpec(ir: SpecIR): SpecAudit {
  const contradictions: AuditFinding[] = [], missing: AuditFinding[] = [];
  const fieldNames = new Set(ir.entity.fields.map(f => f.name));
  const actionNames = new Set(ir.actions.map(a => a.name));
  const dup = (names: string[], kind: string) => names.filter((n, i) => names.indexOf(n) !== i)
    .forEach(n => contradictions.push({ kind: 'contradiction', rule: n, detail: `duplicate ${kind} name` }));
  dup(ir.actions.map(a => a.name), 'action'); dup(ir.entity.fields.map(f => f.name), 'field');
  for (const f of ir.entity.fields) {
    if (f.min !== undefined && f.max !== undefined && f.min > f.max)
      contradictions.push({ kind: 'contradiction', rule: f.name, detail: `bounds ${f.min}..${f.max} empty` });
    if (f.type === 'enum' && !f.values?.length)
      contradictions.push({ kind: 'contradiction', rule: f.name, detail: 'enum with no values' });
  }
  const checkConds = (rule: string, conds: SpecCond[]) => {
    const eq = new Map<string, SpecValue>();
    const ne = new Map<string, Set<SpecValue>>();
    // Interval per numeric field: strict/inclusive lower+upper bounds.
    const lo = new Map<string, { v: number; incl: boolean }>();
    const hi = new Map<string, { v: number; incl: boolean }>();
    const tightenLo = (field: string, v: number, incl: boolean) => {
      const cur = lo.get(field);
      if (!cur || v > cur.v || (v === cur.v && !incl)) lo.set(field, { v, incl });
    };
    const tightenHi = (field: string, v: number, incl: boolean) => {
      const cur = hi.get(field);
      if (!cur || v < cur.v || (v === cur.v && !incl)) hi.set(field, { v, incl });
    };
    for (const c of conds) {
      if (!fieldNames.has(c.field))
        contradictions.push({ kind: 'unknown', rule, detail: `unknown field ${c.field}` });
      if (typeof c.value === 'number') {
        if (c.op === '>') tightenLo(c.field, c.value, false);
        else if (c.op === '>=') tightenLo(c.field, c.value, true);
        else if (c.op === '<') tightenHi(c.field, c.value, false);
        else if (c.op === '<=') tightenHi(c.field, c.value, true);
        else if (c.op === '==') { tightenLo(c.field, c.value, true); tightenHi(c.field, c.value, true); }
      }
      if (c.op === '!=') {
        if (eq.has(c.field) && eq.get(c.field) === c.value)
          contradictions.push({ kind: 'contradiction', rule,
            detail: `${c.field} == ${String(c.value)} and != ${String(c.value)}` });
        if (!ne.has(c.field)) ne.set(c.field, new Set());
        ne.get(c.field)!.add(c.value);
      }
      if (c.op === '==') {
        if (ne.get(c.field)?.has(c.value))
          contradictions.push({ kind: 'contradiction', rule,
            detail: `${c.field} == ${String(c.value)} and != ${String(c.value)}` });
        if (eq.has(c.field) && eq.get(c.field) !== c.value)
          contradictions.push({ kind: 'contradiction', rule,
            detail: `${c.field} == ${String(eq.get(c.field))} and == ${String(c.value)}` });
        eq.set(c.field, c.value);
        const f = ir.entity.fields.find(x => x.name === c.field);
        if (f?.type === 'enum' && f.values && !f.values.includes(c.value as string))
          contradictions.push({ kind: 'contradiction', rule, detail: `${c.field} == ${String(c.value)} not in enum` });
        if (f?.type === 'number' && ((f.min !== undefined && (c.value as number) < f.min) ||
            (f.max !== undefined && (c.value as number) > f.max)))
          contradictions.push({ kind: 'contradiction', rule, detail: `${c.field} == ${String(c.value)} outside bounds` });
      }
    }
    // Empty interval: lo above hi, or lo == hi with either side strict
    // (temp > 50 and temp < 20; temp >= 20 and temp < 20).
    for (const [field, l] of lo) {
      const h = hi.get(field);
      if (h && (l.v > h.v || (l.v === h.v && (!l.incl || !h.incl))))
        contradictions.push({ kind: 'contradiction', rule,
          detail: `${field} interval empty: ${field} ${l.incl ? '>=' : '>'} ${l.v} and ${field} ${h.incl ? '<=' : '<'} ${h.v}` });
    }
  };
  for (const a of ir.actions) {
    checkConds(a.name, a.preconditions);
    if (!a.preconditions.length)
      missing.push({ kind: 'missing', rule: a.name, detail: 'action has no precondition (unguarded Form IV)',
        question: `Should ${a.name} really run in every state, or is a guard missing?` });
    for (const e of a.effects) {
      if (!fieldNames.has(e.field))
        contradictions.push({ kind: 'unknown', rule: a.name, detail: `effect on unknown field ${e.field}` });
      const f = ir.entity.fields.find(x => x.name === e.field);
      if (e.kind === 'set' && f?.type === 'enum' && f.values && !f.values.includes(e.value as string))
        contradictions.push({ kind: 'contradiction', rule: a.name, detail: `sets ${e.field} = ${String(e.value)} not in enum` });
      if (e.kind === 'set' && f?.type === 'number' &&
          ((f.min !== undefined && (e.value as number) < f.min) || (f.max !== undefined && (e.value as number) > f.max)))
        contradictions.push({ kind: 'contradiction', rule: a.name, detail: `sets ${e.field} = ${String(e.value)} outside bounds` });
    }
    if (a.form === 'VII' && a.effects.length)
      missing.push({ kind: 'missing', rule: a.name,
        detail: `Form VII (${AWZAN.VII.pattern} resultant) carries effects; resultant states should be reached by a Form IV causative`,
        question: `Which Form IV action brings about the resultant state ${a.name} names?` });
  }
  for (const f of ir.forbidden) {
    checkConds(f.name, f.when);
    if (!actionNames.has(f.action))
      contradictions.push({ kind: 'unknown', rule: f.name, detail: `forbids unknown action ${f.action}` });
    const a = ir.actions.find(x => x.name === f.action);
    if (a && f.when.every(c => a.preconditions.some(p => p.field === c.field && p.op === c.op && p.value === c.value)) &&
        (f.when.length === 0 || !ir.overrides.some(o => o.action === f.action)))
      contradictions.push({ kind: 'contradiction', rule: f.name,
        detail: f.when.length === 0
          ? `unconditional forbidden — ${f.action} can never run and no override can bypass it`
          : `forbidden condition is implied by ${f.action} preconditions — action can never run, no override` });
  }
  for (const o of ir.overrides) {
    checkConds(o.name, o.when);
    if (!actionNames.has(o.action))
      contradictions.push({ kind: 'unknown', rule: o.name, detail: `override on unknown action ${o.action}` });
    for (const b of o.bypass) if (!fieldNames.has(b))
      contradictions.push({ kind: 'unknown', rule: o.name, detail: `bypasses unknown field ${b}` });
  }
  // Abduction: resultant enum states no action reaches; numeric fields no rule guards.
  const reached = new Set(ir.actions.flatMap(a => a.effects.filter(e => e.kind === 'set')
    .map(e => `${e.field}=${String(e.value)}`)));
  for (const f of ir.entity.fields) {
    if (f.type === 'enum') for (const v of f.values ?? [])
      if (!reached.has(`${f.name}=${v}`))
        missing.push({ kind: 'missing', rule: f.name, detail: `state ${f.name} = ${v} is unreachable (no Form IV effect sets it)`,
          question: `Is ${f.name} = ${v} an initial state, or is the action reaching it missing?` });
    if (f.type === 'number' && (f.min !== undefined || f.max !== undefined) &&
        !ir.actions.some(a => a.preconditions.some(c => c.field === f.name)))
      missing.push({ kind: 'missing', rule: f.name, detail: `bounded field ${f.name} is never guarded by a precondition`,
        question: `What should happen at the ${f.name} boundary — reject, clamp, or allow?` });
  }
  const questions = missing.map(x => x.question).filter((q): q is string => !!q);
  return { contradictions, missing, questions, verified: false };
}

/** A state satisfying the given conditions (defaults + condition solving). */
export function satisfyingState(ir: SpecIR, conds: SpecCond[]): Record<string, SpecValue> {
  const s: Record<string, SpecValue> = {};
  for (const f of ir.entity.fields)
    s[f.name] = f.type === 'number' ? (f.min ?? 0) : f.type === 'boolean' ? false
      : f.type === 'enum' ? (f.values?.[0] ?? '') : '';
  for (const c of conds) {
    const f = ir.entity.fields.find(x => x.name === c.field);
    if (c.op === '==') s[c.field] = c.value;
    else if (c.op === '!=') s[c.field] = typeof c.value === 'number' ? (c.value as number) + 1
      : f?.values?.find(v => v !== c.value) ?? 'other';
    else if (c.op === '<') s[c.field] = (c.value as number) - 1;
    else if (c.op === '<=') s[c.field] = c.value as number;
    else if (c.op === '>') s[c.field] = (c.value as number) + 1;
    else if (c.op === '>=') s[c.field] = c.value as number;
    if (f?.type === 'number') {
      if (f.min !== undefined) s[c.field] = Math.max(f.min, s[c.field] as number);
      if (f.max !== undefined) s[c.field] = Math.min(f.max, s[c.field] as number);
    }
  }
  return s;
}

const lit = (v: SpecValue) => JSON.stringify(v);
const condTs = (c: SpecCond) => `s.${c.field} ${c.op === '==' ? '===' : c.op === '!=' ? '!==' : c.op} ${lit(c.value)}`;

/** Emit strict self-contained TypeScript: types + pure transitions. */
export function emitTypeScript(ir: SpecIR): string {
  const E = ir.entity.name;
  const fieldTs = ir.entity.fields.map(f => `  ${f.name}: ${f.type === 'enum'
    ? (f.values ?? []).map(v => lit(v)).join(' | ') : f.type};`).join('\n');
  const fns = ir.actions.map(a => {
    const op = AWZAN[a.form];
    const forb = ir.forbidden.filter(f => f.action === a.name).map(f =>
      `  if (${f.when.length ? f.when.map(condTs).join(' && ') : 'true'})` +
      `${ir.overrides.some(o => o.action === a.name)
        ? ` { if (!(override && ${f.when.length} > 0 && ${JSON.stringify(f.when.map(c => c.field))}.every((f) => override.bypass.includes(f)))) return { ok: false, reason: ${lit('forbidden:' + f.name)} }; }`
        : ` return { ok: false, reason: ${lit('forbidden:' + f.name)} };`}`).join('\n');
    const pre = a.preconditions.map(c =>
      `  if (!(${condTs(c)})${ir.overrides.some(o => o.action === a.name)
        ? ` && !override?.bypass.includes(${lit(c.field)})` : ''}) return { ok: false, reason: ${lit(`precondition:${c.field}${c.op}${String(c.value)}`)} };`).join('\n');
    const eff = a.effects.map(e => e.kind === 'set'
      ? `  next.${e.field} = ${lit(e.value)};`
      : `  next.${e.field} ${e.kind === 'add' ? '+=' : '-='} ${typeof e.value === 'string' && ir.entity.fields.some(f => f.name === e.value) ? 's.' + e.value : lit(e.value)};`).join('\n');
    const bounds = ir.entity.fields.flatMap(f => [
      ...(f.type === 'number' && f.min !== undefined ? [`  if (next.${f.name} < ${f.min}) return { ok: false, reason: ${lit('bound:' + f.name)} };`] : []),
      ...(f.type === 'number' && f.max !== undefined ? [`  if (next.${f.name} > ${f.max}) return { ok: false, reason: ${lit('bound:' + f.name)} };`] : []),
      ...(f.type === 'enum' ? [`  if (!${JSON.stringify(f.values ?? [])}.includes(next.${f.name})) return { ok: false, reason: ${lit('enum:' + f.name)} };`] : []),
    ]).join('\n');
    return `/** Form ${a.form} ${op.pattern} root ${a.root} — ${op.role}: ${op.pre} -> ${op.effect}. */\n` +
      `export function ${a.name}(s: ${E}): Result<${E}> {\n` +
      (ir.overrides.some(o => o.action === a.name)
        ? `  const override = OVERRIDES.filter((o) => o.action === ${lit(a.name)} && o.when(s)).sort((x, y) => y.precedence - x.precedence)[0];\n` : '') +
      [forb, pre, `  const next: ${E} = { ...s };`, eff, bounds, `  return { ok: true, state: next };`]
        .filter(Boolean).join('\n') + `\n}`;
  }).join('\n\n');
  const overrides = ir.overrides.length
    ? `const OVERRIDES: { name: string; precedence: number; action: string; bypass: string[]; when: (s: ${E}) => boolean }[] = [\n` +
      ir.overrides.map(o => `  { name: ${lit(o.name)}, precedence: ${o.precedence}, action: ${lit(o.action)}, bypass: ${JSON.stringify(o.bypass)}, when: (s) => ${o.when.map(condTs).join(' && ') || 'true'} },`).join('\n') +
      `\n];\n\n` : '';
  return `// Generated by Mīzān Coding from Awzan IR (${E}). verified: false until tests pass; you verify.\n` +
    `export interface ${E} {\n${fieldTs}\n}\n` +
    `export type Result<T> = { ok: true; state: T } | { ok: false; reason: string };\n\n` +
    overrides + fns + '\n';
}

/** Emit a node:test suite: positive, every NEGATIVE, override, v-1/v/v+1. */
export function emitTests(ir: SpecIR, moduleName: string): string {
  const cases: string[] = [];
  const push = (name: string, state: Record<string, SpecValue>, action: string) => {
    const expected = evaluateTransition(ir, state, action);
    cases.push(`test(${lit(name)}, () => {\n  const r = ${action}(${JSON.stringify(state)});\n` +
      `  assert.equal(r.ok, ${expected.ok});\n` +
      (expected.ok ? `  if (r.ok) assert.deepEqual(r.state, ${JSON.stringify(expected.state)});\n`
                   : `  if (!r.ok) assert.equal(r.reason, ${lit(expected.reason)});\n`) + `});`);
  };
  for (const a of ir.actions) {
    push(`${a.name}: positive path`, satisfyingState(ir, a.preconditions), a.name);
    for (const c of a.preconditions.filter(c => typeof c.value === 'number'))
      for (const v of [(c.value as number) - 1, c.value as number, (c.value as number) + 1]) {
        const s = satisfyingState(ir, a.preconditions); s[c.field] = v;
        push(`${a.name}: boundary ${c.field}=${v} (${c.op}${String(c.value)})`, s, a.name);
      }
    for (const f of ir.entity.fields.filter(f => f.type === 'number'))
      for (const bound of [f.min, f.max]) if (bound !== undefined)
        for (const v of [bound - 1, bound, bound + 1]) {
          const s = satisfyingState(ir, a.preconditions); s[f.name] = v;
          push(`${a.name}: bound ${f.name}=${v}`, s, a.name);
        }
  }
  for (const f of ir.forbidden) {
    const a = ir.actions.find(x => x.name === f.action);
    if (a) push(`forbidden ${f.name}: ${f.action} rejected`,
      satisfyingState(ir, [...a.preconditions, ...f.when]), f.action);
  }
  for (const o of ir.overrides) {
    const a = ir.actions.find(x => x.name === o.action);
    if (!a) continue;
    const s = satisfyingState(ir, o.when);
    for (const c of a.preconditions) if (!o.bypass.includes(c.field) && !o.when.some(w => w.field === c.field))
      s[c.field] = satisfyingState(ir, [c])[c.field];
    push(`override ${o.name}: ${o.action} bypasses ${o.bypass.join(',')}`, s, o.action);
  }
  const imports = ir.actions.map(a => a.name).join(', ');
  return `// Generated by Mīzān Coding. Expected values from IR semantics; execution is the oracle.\n` +
    `import { test } from 'node:test';\nimport assert from 'node:assert/strict';\n` +
    `import { ${imports} } from './${moduleName}.js';\n\n` + cases.join('\n\n') + '\n';
}

export interface CompiledSpec { ir: SpecIR | null; audit: SpecAudit; code: string; tests: string;
  prose: string; verified: false; error?: string }
/** Full pipeline: parse -> audit (before code) -> emit code + tests.
 *  Never throws: a malformed spec returns a clean prose + audit error
 *  packet (ir null, no code) instead of crashing the chat turn. */
export function compileSpec(text: string, moduleName = 'spec'): CompiledSpec {
  let ir: SpecIR;
  try { ir = parseSpec(text); } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    return { ir: null, error, code: '', tests: '', verified: false,
      audit: { contradictions: [{ kind: 'unknown', rule: 'spec', detail: error }],
        missing: [], questions: [], verified: false },
      prose: `I couldn't parse that spec — ${error}. Fix that line and I'll compile it; ` +
        `the audit detail is in the card.` };
  }
  const audit = auditSpec(ir);
  const code = emitTypeScript(ir);
  const tests = emitTests(ir, moduleName);
  const prose = audit.contradictions.length
    ? `I found ${audit.contradictions.length} contradiction(s) in your spec before writing code — ` +
      `${audit.contradictions.map(c => c.detail).join('; ')}. The draft code and tests are in the card; fix the spec and I'll recompile.`
    : `Compiled your ${ir.entity.name} spec into TypeScript with tests: ${ir.actions.length} action(s)` +
      `${ir.forbidden.length ? `, ${ir.forbidden.length} forbidden rule(s)` : ''}` +
      `${ir.overrides.length ? `, ${ir.overrides.length} override(s)` : ''}.` +
      (audit.questions.length ? ` One thing to check: ${audit.questions[0]}` : '') +
      ` Code, audit and tests are in the card — unverified until the tests pass, and yours to verify.`;
  return { ir, audit, code, tests, prose, verified: false };
}
/** Cheap gate: does this seed look like a spec (not prose/document/command)? */
export const looksLikeSpec = (s: string) =>
  /^\s*(Entity|كيان)\s+[\p{L}\p{M}\p{N}_]+\s*:/imu.test(s) && /^\s*(Action|فعل)\s+[\p{L}\p{M}\p{N}_]+/imu.test(s);
