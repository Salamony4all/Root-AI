/**
 * Mīzān Coding Milestone 2 — multi-entity systems + plug-and-play
 * generators + folder-structure mechanism.
 *
 * Same pure algebra as specCompiler.ts, lifted to systems: entities are
 * material, relations (contains/part_of/references) are typed edges,
 * parameterized Form IV actions mutate several entities at once, and
 * conservation laws are DERIVED from the effect algebra (equal opposite
 * deltas on the same field cancel — nothing domain-specific is coded).
 * One SystemIR feeds every TargetGenerator (LLVM-style): TypeScript,
 * SQL, REST routes, tests+workflows. emitProjectTree merges them into a
 * runnable folder tree. verified:false until generated tests pass;
 * Mohamed is the verifier.
 *
 * Grammar (structured; Arabic keyword aliases; free-form below):
 *   Entity Account: balance:number[0..1000000], status:enum[open,frozen],
 *                   owner:ref[Customer], items:collection[Item]
 *   Relation Order.account references Account
 *   Relation Warehouse.items contains Item
 *   Action transfer(from: Account, to: Account, amount: number):
 *     when from.balance >= amount and amount > 0
 *     then from.balance -= amount, to.balance += amount
 *   Forbidden noFrozen: never transfer when from.status == frozen
 *   Override vip precedence 10: transfer when amount > 100 bypass from.balance
 * Free-form (EN/AR, same IR): "Account has balance number between 0 and 1000."
 *   "محفظة لها رصيد رقم من 0 إلى 1000" · "transfer requires <conds> then <effects>"
 */
import { AWZAN, mkAtom, planToGoal, type VerbForm } from './awzanAlgebra';
import type { AuditFinding, SpecAudit, SpecValue } from './specCompiler';
import { proveReachability, type ReachabilityReport } from './reachabilityProver';
export type { ReachabilityReport } from './reachabilityProver';

export interface SysField { name: string;
  type: 'number'|'string'|'boolean'|'enum'|'ref'|'collection'|'date';
  min?: number; max?: number; values?: string[]; target?: string;
  pattern?: string; minLen?: number; maxLen?: number;
  dateMin?: string; dateMax?: string }
export interface SysEntity { name: string; fields: SysField[] }
export interface SysRelation { from: string; field: string;
  kind: 'contains'|'part_of'|'references'; to: string }
export interface SysParam { name: string; type: string } // entity name | number|string|boolean
export interface SysCond { path: string; op: '=='|'!='|'<'|'<='|'>'|'>=';
  value: SpecValue; valueRef?: string }
export interface SysEffect { path: string; kind: 'set'|'add'|'sub';
  value: SpecValue; valueRef?: string }
export interface SysAction { name: string; form: VerbForm; root: string;
  params: SysParam[]; preconditions: SysCond[]; effects: SysEffect[] }
export interface SysForbidden { name: string; action: string; when: SysCond[] }
export interface SysOverride { name: string; precedence: number; action: string;
  when: SysCond[]; bypass: string[] }
export interface SysInvariant { kind: 'conservation'; action: string; field: string; detail: string }
export interface SystemIR { entities: SysEntity[]; relations: SysRelation[];
  actions: SysAction[]; forbidden: SysForbidden[]; overrides: SysOverride[];
  invariants: SysInvariant[]; verified: false }
export interface EmittedFile { path: string; content: string }
export interface TargetGenerator { name: string; generate: (ir: SystemIR) => EmittedFile[] }

const ID = '[\\p{L}\\p{M}\\p{N}_]+';
const KW: Record<string, string> = { 'كيان':'Entity','فعل':'Action','ممنوع':'Forbidden',
  'أولوية':'Override','عندما':'when','ثم':'then','أبدا':'never','أبداً':'never','صيغة':'Form','جذر':'root',
  'تجاوز':'bypass','أسبقية':'precedence','علاقة':'Relation','يحتوي':'contains',
  'يشير':'references','جزء':'part_of','رقم':'number','نص':'string','منطقي':'boolean',
  'قائمة':'enum','تعداد':'enum','مرجع':'ref','مجموعة':'collection','صحيح':'true','خطأ':'false','تاريخ':'date' };
const normalizeKw = (s: string) => s.replace(/[\u0621-\u0652]+/g, w => KW[w] ?? w);

export const isIsoDate = (v: unknown): boolean =>
  typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) &&
  !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) &&
  new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;
export const addDays = (iso: string, days: number): string => {
  const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
/** Sample string for the common regex subset (anchors, literals, classes,
 *  \d\w\s, {n} {n,m} plus/star/question, groups, first alternation branch). Returns
 *  null when the pattern is outside the subset or the sample fails it —
 *  never fakes a satisfying value. */
export function samplePattern(pattern: string): string | null {
  let i = 0;
  const parseAlt = (stop: string): string | null => {
    let out = '';
    while (i < pattern.length && !stop.includes(pattern[i])) {
      if (pattern[i] === '|') { // keep first branch, skip rest of group
        let depth = 0;
        while (i < pattern.length && (depth > 0 || !stop.includes(pattern[i]))) {
          if (pattern[i] === '(') depth++; if (pattern[i] === ')') depth--; i++; }
        break;
      }
      const atom = parseAtom(); if (atom === null) return null;
      let count = 1;
      const q = pattern.slice(i).match(/^\{(\d+)(?:,(\d*))?\}/);
      if (q) { count = Number(q[1]); i += q[0].length; }
      else if (pattern[i] === '+') { count = 1; i++; }
      else if (pattern[i] === '*') { count = 0; i++; }
      else if (pattern[i] === '?') { count = 0; i++; }
      if (pattern[i] === '?') i++; // lazy marker
      out += atom.repeat(count);
    }
    return out;
  };
  const parseAtom = (): string | null => {
    const c = pattern[i++];
    if (c === '^' || c === '$') return '';
    if (c === '.') return 'x';
    if (c === '(') {
      if (pattern.startsWith('?:', i)) i += 2;
      else if (pattern.startsWith('?=', i) || pattern.startsWith('?!', i) ||
               pattern.startsWith('?<=', i) || pattern.startsWith('?<!', i)) return null;
      const inner = parseAlt(')');
      if (pattern[i] !== ')') return null; i++;
      return inner;
    }
    if (c === '[') {
      let neg = false; if (pattern[i] === '^') { neg = true; i++; }
      const chars: string[] = [];
      while (i < pattern.length && pattern[i] !== ']') {
        if (pattern[i] === '\\') { const e = pattern[++i]; i++;
          chars.push(e === 'd' ? '0' : e === 'w' ? 'a' : e === 's' ? ' ' : e); continue; }
        if (pattern[i + 1] === '-' && pattern[i + 2] && pattern[i + 2] !== ']') {
          chars.push(pattern[i]); i += 3; continue; }
        chars.push(pattern[i++]);
      }
      if (pattern[i] !== ']') return null; i++;
      if (!neg) return chars[0] ?? null;
      return ['x', '0', 'A', '-'].find(ch => !chars.includes(ch)) ?? null;
    }
    if (c === '\\') { const e = pattern[i++];
      return e === 'd' ? '0' : e === 'w' ? 'a' : e === 's' ? ' ' :
        e === 'D' ? 'x' : e === 'W' ? '-' : e === 'S' ? 'x' : e; }
    return c;
  };
  const sample = parseAlt('');
  if (sample === null || i < pattern.length) return null;
  try { return new RegExp(pattern).test(sample) ? sample : null; } catch { return null; }
}

function parseValue(raw: string): { value: SpecValue; valueRef?: string } {
  const t = raw.trim();
  if (isIsoDate(t)) return { value: t }; // temporal literal, never a ref
  if (/^-?\d+(\.\d+)?$/.test(t)) return { value: Number(t) };
  if (t === 'true') return { value: true };
  if (t === 'false') return { value: false };
  // Param / dotted path / idafa chain (<attribute> <entity|param>,
  // e.g. مخزون المستودع): a reference candidate; parseSystem resolves
  // it against the action's parameter entities, audit flags the rest.
  if (new RegExp(`^${ID}(?:\\.${ID})*$`, 'u').test(t) && !/^['"]/.test(t))
    return { value: t, valueRef: t };
  if (new RegExp(`^${ID}\\s+${ID}$`, 'u').test(t))
    return { value: t, valueRef: t };
  return { value: t.replace(/^['"]|['"]$/g, '') };
}
// A path is dotted (param.field), bare (field alone — resolved by
// idafa algebra against the action's parameter entities), or an
// idafa construct chain (<attribute> <entity|param>).
const PATH = `(?:${ID}(?:\\.${ID})*|${ID}\\s+${ID})`;
function parseConds(raw: string): SysCond[] {
  if (!raw.trim() || raw.trim() === 'always') return [];
  return raw.split(/\s+(?:and|و|&&)\s+/i).map(part => {
    const m = part.trim().match(new RegExp(`^(${PATH})\\s*(==|!=|<=|>=|<|>)\\s*(.+)$`, 'u'));
    if (!m) throw new Error(`unparseable condition: ${part}`);
    return { path: m[1], op: m[2] as SysCond['op'], ...parseValue(m[3]) };
  });
}
function parseEffects(raw: string): SysEffect[] {
  if (!raw.trim()) return [];
  return raw.split(/[,،]/).map(part => {
    const m = part.trim().match(new RegExp(`^(${PATH})\\s*(\\+=|-=|=)\\s*(.+)$`, 'u'));
    if (!m) throw new Error(`unparseable effect: ${part}`);
    return { path: m[1], kind: m[2] === '=' ? 'set' : m[2] === '+=' ? 'add' : 'sub',
      ...parseValue(m[3]) } as SysEffect;
  });
}
function parseFields(raw: string): SysField[] {
  // Split on top-level commas only: bracket depth tracking keeps enum
  // values, {2,4} quantifiers and [0-9] classes inside patterns intact.
  const parts: string[] = []; let depth = 0, cur = '';
  for (const ch of raw) {
    if (ch === '[') depth++;
    if (ch === ']') depth = Math.max(0, depth - 1);
    if ((ch === ',' || ch === '،') && depth === 0) { parts.push(cur); cur = ''; }
    else cur += ch;
  }
  if (cur.trim()) parts.push(cur);
  return parts.map(part => {
    const f = part.trim().match(new RegExp(
      `^(${ID})\\s*:\\s*(number|string|boolean|enum|ref|collection|date)(?:\\[(.*)\\])?$`, 'iu'));
    if (!f) throw new Error(`unparseable field: ${part}`);
    const field: SysField = { name: f[1], type: f[2].toLowerCase() as SysField['type'] };
    if (field.type === 'number' && f[3]) {
      const b = f[3].match(/^(-?[\d.]+)\.\.(-?[\d.]+)$/);
      if (!b) throw new Error(`unparseable bounds: ${part}`);
      field.min = Number(b[1]); field.max = Number(b[2]);
    }
    if (field.type === 'string' && f[3]) {
      // string[2..40] length, string[pattern:^...$], or both split by ';'
      for (const part of f[3].split(';')) {
        const len = part.trim().match(/^(\d+)\.\.(\d+)$/);
        if (len) { field.minLen = Number(len[1]); field.maxLen = Number(len[2]); }
        else if (part.trim().startsWith('pattern:')) field.pattern = part.trim().slice(8);
        else throw new Error(`unparseable string constraint: ${part}`);
      }
    }
    if (field.type === 'date' && f[3]) {
      const b = f[3].match(/^(\d{4}-\d{2}-\d{2})\.\.(\d{4}-\d{2}-\d{2})$/);
      if (!b) throw new Error(`unparseable date bounds: ${part}`);
      field.dateMin = b[1]; field.dateMax = b[2];
    }
    if (field.type === 'enum') field.values = (f[3] ?? '').split(/[,،]/).map(v => v.trim()).filter(Boolean);
    if (field.type === 'ref' || field.type === 'collection') field.target = (f[3] ?? '').trim();
    return field;
  });
}

/** Free-form surface -> structured lines (same IR). EN + AR patterns only;
 *  anything unmatched is left for the structured parser to reject loudly. */
export function freeformToStructured(text: string): string {
  const out: string[] = [];
  for (const raw of text.split(/\n|(?<=[.。])\s+/)) {
    const line = raw.trim().replace(/[.。]$/, '');
    if (!line) continue;
    let m: RegExpMatchArray | null;
    if ((m = line.match(new RegExp(`^(${ID}) has (${ID}) number between (-?[\\d.]+) and (-?[\\d.]+)$`, 'iu'))))
      out.push(`Entity ${m[1]}: ${m[2]}:number[${m[3]}..${m[4]}]`);
    else if ((m = line.match(new RegExp(`^(${ID}) has (${ID}) one of (.+)$`, 'iu'))))
      out.push(`Entity ${m[1]}: ${m[2]}:enum[${m[3].split(/\s*(?:,|or)\s*/).join(',')}]`);
    else if ((m = line.match(new RegExp(`^(${ID}) has (${ID}) string matching (.+)$`, 'iu'))))
      out.push(`Entity ${m[1]}: ${m[2]}:string[pattern:${m[3].trim()}]`);
    else if ((m = line.match(new RegExp(`^(${ID}) has (${ID}) string length between (\\d+) and (\\d+)$`, 'iu'))))
      out.push(`Entity ${m[1]}: ${m[2]}:string[${m[3]}..${m[4]}]`);
    else if ((m = line.match(new RegExp(`^(${ID}) has (${ID}) date between (\\d{4}-\\d{2}-\\d{2}) and (\\d{4}-\\d{2}-\\d{2})$`, 'iu'))))
      out.push(`Entity ${m[1]}: ${m[2]}:date[${m[3]}..${m[4]}]`);
    else if ((m = line.match(new RegExp(`^(${ID}) has (${ID}) (boolean|string|number|date)$`, 'iu'))))
      out.push(`Entity ${m[1]}: ${m[2]}:${m[3].toLowerCase()}`);
    else if ((m = line.match(new RegExp(`^(${ID}) references (${ID}) as (${ID})$`, 'iu'))))
      out.push(`Entity ${m[1]}: ${m[3]}:ref[${m[2]}]`);
    else if ((m = line.match(new RegExp(`^(${ID}) contains (${ID}) as (${ID})$`, 'iu'))))
      out.push(`Entity ${m[1]}: ${m[3]}:collection[${m[2]}]`);
    else if ((m = line.match(new RegExp(`^(${ID}) (?:لها|له|يملك|تملك) (${ID}) رقم من (-?[\\d.]+) إلى (-?[\\d.]+)$`, 'u'))))
      out.push(`Entity ${m[1]}: ${m[2]}:number[${m[3]}..${m[4]}]`);
    else if ((m = line.match(new RegExp(`^(${ID}) (?:لها|له|يملك|تملك) (${ID}) (?:واحدة|واحد) من (.+)$`, 'u'))))
      out.push(`Entity ${m[1]}: ${m[2]}:enum[${m[3].split(/\s*(?:،|,|أو)\s*/).join(',')}]`);
    else if ((m = line.match(new RegExp(`^(${ID}) (?:لها|له|يملك|تملك) (${ID}) نص يطابق (.+)$`, 'u'))))
      out.push(`Entity ${m[1]}: ${m[2]}:string[pattern:${m[3].trim()}]`);
    else if ((m = line.match(new RegExp(`^(${ID}) (?:لها|له|يملك|تملك) (${ID}) نص طوله من (\\d+) إلى (\\d+)$`, 'u'))))
      out.push(`Entity ${m[1]}: ${m[2]}:string[${m[3]}..${m[4]}]`);
    else if ((m = line.match(new RegExp(`^(${ID}) (?:لها|له|يملك|تملك) (${ID}) تاريخ من (\\d{4}-\\d{2}-\\d{2}) إلى (\\d{4}-\\d{2}-\\d{2})$`, 'u'))))
      out.push(`Entity ${m[1]}: ${m[2]}:date[${m[3]}..${m[4]}]`);
    else if ((m = line.match(new RegExp(`^(${ID}) (?:لها|له|يملك|تملك) (${ID}) (منطقي|نص|رقم|تاريخ)$`, 'u'))))
      out.push(`Entity ${m[1]}: ${m[2]}:${m[3]}`);
    else if ((m = line.match(new RegExp(`^(${ID}) يشير إلى (${ID}) (?:باسم|عبر) (${ID})$`, 'u'))))
      out.push(`Entity ${m[1]}: ${m[3]}:ref[${m[2]}]`);
    else if ((m = line.match(new RegExp(`^(${ID}) يحتوي على (${ID}) (?:باسم|عبر) (${ID})$`, 'u'))))
      out.push(`Entity ${m[1]}: ${m[3]}:collection[${m[2]}]`);
    else if ((m = line.match(new RegExp(`^(${ID})\\s*(\\([^)]*\\))?\\s+requires (.+?) then (.+)$`, 'iu'))))
      out.push(`Action ${m[1]}${m[2] ?? ''}: when ${m[3]} then ${m[4]}`);
    else if ((m = line.match(new RegExp(`^(${ID})\\s*(\\([^)]*\\))?\\s+(?:يتطلب|تتطلب) (.+?) ثم (.+)$`, 'u'))))
      out.push(`Action ${m[1]}${m[2] ?? ''}: when ${m[3]} then ${m[4]}`);
    else if ((m = line.match(new RegExp(`^(${ID})\\s*(\\([^)]*\\))?\\s+sets (${ID}(?:\\.${ID})*) to (.+?) when (.+)$`, 'iu'))))
      out.push(`Action ${m[1]}${m[2] ?? ''}: when ${m[5]} then ${m[3]} = ${m[4]}`);
    else if ((m = line.match(new RegExp(`^never (${ID}) when (.+)$`, 'iu'))))
      out.push(`Forbidden no_${m[1]}: never ${m[1]} when ${m[2]}`);
    else if ((m = line.match(new RegExp(`^(?:ممنوع|أبدا|أبداً) (${ID}) عندما (.+)$`, 'u'))))
      out.push(`Forbidden منع_${m[1]}: never ${m[1]} when ${m[2]}`);
    else out.push(raw.trim());
  }
  // Merge repeated Entity lines (free-form declares one field per sentence).
  const merged = new Map<string, string[]>(); const rest: string[] = [];
  for (const l of out) {
    const e = l.match(new RegExp(`^Entity (${ID}): (.+)$`, 'iu'));
    if (e) merged.set(e[1], [...(merged.get(e[1]) ?? []), e[2]]);
    else rest.push(l);
  }
  return [...[...merged].map(([n, fs]) => `Entity ${n}: ${fs.join(', ')}`), ...rest].join('\n');
}

/** Derive conservation invariants from effect algebra: opposite equal
 *  deltas on the same field across two entity params cancel exactly. */
export function deriveInvariants(actions: SysAction[]): SysInvariant[] {
  const out: SysInvariant[] = [];
  for (const a of actions) {
    const deltas = a.effects.filter(e => e.kind !== 'set' && e.path.includes('.'));
    for (const d of deltas.filter(e => e.kind === 'sub')) {
      const field = d.path.split('.')[1];
      const match = deltas.find(e => e.kind === 'add' && e.path.split('.')[1] === field &&
        e.path !== d.path && e.value === d.value && e.valueRef === d.valueRef);
      if (match && !out.some(i => i.action === a.name && i.field === field))
        out.push({ kind: 'conservation', action: a.name, field,
          detail: `${a.name} conserves total ${field}: ${d.path} -= ${String(d.value)} and ${match.path} += ${String(match.value)} cancel` });
    }
  }
  return out;
}

/** Parse a (possibly multi-entity, parameterized, free-form) spec. */
export function parseSystem(text: string): SystemIR {
  const entities: SysEntity[] = [], relations: SysRelation[] = [],
    actions: SysAction[] = [], forbidden: SysForbidden[] = [], overrides: SysOverride[] = [];
  for (const rawLine of freeformToStructured(text).split(/\n|;/)) {
    const line = normalizeKw(rawLine.trim());
    if (!line || line.startsWith('#') || line.startsWith('//')) continue;
    let m: RegExpMatchArray | null;
    if ((m = line.match(new RegExp(`^Entity\\s+(${ID})\\s*:\\s*(.+)$`, 'iu')))) {
      const fields = parseFields(m[2]);
      const existing = entities.find(e => e.name === m![1]);
      if (existing) existing.fields = [...existing.fields.filter(f =>
        !fields.some(n => n.name === f.name)), ...fields]; // re-declaration overrides by field name
      else entities.push({ name: m[1], fields });
    } else if ((m = line.match(new RegExp(
        `^Relation\\s+(${ID})\\.(${ID})\\s+(contains|part_of|references)\\s+(${ID})$`, 'iu')))) {
      relations.push({ from: m[1], field: m[2], kind: m[3] as SysRelation['kind'], to: m[4] });
    } else if ((m = line.match(new RegExp(
        `^Action\\s+(${ID})\\s*(?:\\(([^)]*)\\))?\\s*(?:\\(\\s*Form\\s+(X|IX|VIII|VII|VI|V|IV|III|II|I)\\s*(?:,\\s*root\\s+([^\\s)]+))?\\s*\\))?\\s*:\\s*(?:when\\s+(.+?)\\s+)?then\\s+(.+)$`, 'iu')))) {
      const params: SysParam[] = (m[2] ?? '').split(',').map(s => s.trim()).filter(Boolean)
        .map(p => {
          const pm = p.match(new RegExp(`^(${ID})\\s*:\\s*(${ID})$`, 'u'));
          if (!pm) throw new Error(`unparseable param: ${p}`);
          return { name: pm[1], type: pm[2] };
        });
      actions.push({ name: m[1], form: (m[3]?.toUpperCase() as VerbForm) ?? 'IV',
        root: m[4] ?? '—', params, preconditions: parseConds(m[5] ?? ''),
        effects: parseEffects(m[6]) });
    } else if ((m = line.match(new RegExp(
        `^Forbidden\\s+(${ID})\\s*:\\s*never\\s+(${ID})(?:\\s+when\\s+(.+))?$`, 'iu')))) {
      forbidden.push({ name: m[1], action: m[2], when: parseConds(m[3] ?? '') });
    } else if ((m = line.match(new RegExp(
        `^Override\\s+(${ID})\\s+precedence\\s+(-?\\d+)\\s*:\\s*(${ID})\\s+when\\s+(.+?)\\s+bypass\\s+([\\p{L}\\p{N}_.\\s,]+)$`, 'iu')))) {
      overrides.push({ name: m[1], precedence: Number(m[2]), action: m[3],
        when: parseConds(m[4]), bypass: m[5].split(',').map(s => s.trim()).filter(Boolean) });
    } else throw new Error(`unparseable spec line: ${rawLine.trim()}`);
  }
  if (!entities.length) throw new Error('spec has no Entity lines');
  if (!actions.length) throw new Error('spec has no Action lines');
  // Relations also derive from ref/collection fields (one source of truth).
  for (const e of entities) for (const f of e.fields)
    if ((f.type === 'ref' || f.type === 'collection') && f.target &&
        !relations.some(r => r.from === e.name && r.field === f.name))
      relations.push({ from: e.name, field: f.name,
        kind: f.type === 'collection' ? 'contains' : 'references', to: f.target });
  // Idafa algebra for bare / construct-chain field references
  // (مخزون, مخزون المستودع, مخزون م): a bare field binds to the action
  // parameter whose entity carries it — only when exactly one
  // parameter entity carries that field. Ambiguous across entities
  // or across two params of one entity (from/to both Account.balance)
  // stays bare for the audit to pinpoint; never guessed. A construct
  // chain names its entity (definite ال optional) or param directly,
  // and binds only if that entity carries the field and exactly one
  // param of the action has that entity type (or the named param).
  const stripAl = (s: string) => s.replace(/^ال/, '');
  const resolveFieldRef = (a: SysAction, ref: string): string | null => {
    if (ref.includes('.')) return null; // already qualified
    const words = ref.trim().split(/\s+/);
    const field = words[0];
    const carriers = a.params.filter(p =>
      entities.find(e => e.name === p.type)?.fields.some(f => f.name === field));
    if (words.length === 1) {
      if (a.params.some(p => p.name === field)) return null; // scalar param
      return carriers.length === 1 ? `${carriers[0].name}.${field}` : null;
    }
    if (words.length !== 2) return null;
    const named = a.params.find(p => p.name === words[1]);
    if (named) return carriers.includes(named) ? `${named.name}.${field}` : null;
    const ofEntity = carriers.filter(p => stripAl(p.type) === stripAl(words[1]));
    return ofEntity.length === 1 ? `${ofEntity[0].name}.${field}` : null;
  };
  const resolveCondRefs = (a: SysAction, conds: SysCond[]) => conds.forEach(c => {
    const p = resolveFieldRef(a, c.path); if (p) c.path = p;
    if (c.valueRef) {
      // Bare value word that is also a member of the compared enum
      // field stays a literal (حالة == مغلق); otherwise an
      // unambiguous bare/idafa field is a field reference.
      const lhs = resolvePathField({ entities } as SystemIR, a, c.path)?.field;
      const enumLiteral = lhs?.type === 'enum' && (lhs.values ?? []).includes(c.valueRef);
      const v = enumLiteral ? null : resolveFieldRef(a, c.valueRef);
      if (v) { c.valueRef = v; c.value = v; }
    }
  });
  for (const a of actions) {
    resolveCondRefs(a, a.preconditions);
    a.effects.forEach(e => {
      const p = resolveFieldRef(a, e.path); if (p) e.path = p;
      if (e.valueRef) {
        const lhs = resolvePathField({ entities } as SystemIR, a, e.path)?.field;
        const enumLiteral = lhs?.type === 'enum' && (lhs.values ?? []).includes(e.valueRef);
        const v = enumLiteral ? null : resolveFieldRef(a, e.valueRef);
        if (v) { e.valueRef = v; e.value = v; }
      }
    });
  }
  for (const f of forbidden) { const a = actions.find(x => x.name === f.action); if (a) resolveCondRefs(a, f.when); }
  for (const o of overrides) {
    const a = actions.find(x => x.name === o.action); if (!a) continue;
    resolveCondRefs(a, o.when);
    o.bypass = o.bypass.map(b => resolveFieldRef(a, b) ?? b);
  }
  // Unparameterized actions bind the single entity (backward compatible).
  for (const a of actions) if (!a.params.length && entities.length === 1) {
    const p = entities[0].name.charAt(0).toLowerCase() + entities[0].name.slice(1);
    a.params = [{ name: p, type: entities[0].name }];
    const fix = (path: string) => resolveFieldRef(a, path) ??
      (path.includes('.') || path.includes(' ') ? path : `${p}.${path}`);
    a.preconditions.forEach(c => { c.path = fix(c.path); });
    a.effects.forEach(e => { e.path = fix(e.path); });
    for (const f of forbidden.filter(f => f.action === a.name)) f.when.forEach(c => { c.path = fix(c.path); });
    for (const o of overrides.filter(o => o.action === a.name)) {
      o.when.forEach(c => { c.path = fix(c.path); }); o.bypass = o.bypass.map(fix);
    }
    resolveCondRefs(a, a.preconditions);
    for (const f of forbidden.filter(f => f.action === a.name)) resolveCondRefs(a, f.when);
    for (const o of overrides.filter(o => o.action === a.name)) resolveCondRefs(a, o.when);
  }
  // A bareword is a value reference only if its head is an action param;
  // otherwise it is an enum/string literal (open, مفتوحة, ...). Dotted
  // and idafa-chain references stay references so the audit pinpoints
  // an unresolvable one instead of silently treating it as a literal.
  const isLiteralBareword = (a: SysAction, ref: string) =>
    !ref.includes('.') && !ref.includes(' ') &&
    !a.params.some(p => p.name === ref);
  const resolveRefs = (a: SysAction, conds: SysCond[]) => conds.forEach(c => {
    if (c.valueRef && isLiteralBareword(a, c.valueRef)) delete c.valueRef; });
  for (const a of actions) { resolveRefs(a, a.preconditions);
    a.effects.forEach(e => { if (e.valueRef && isLiteralBareword(a, e.valueRef)) delete e.valueRef; }); }
  for (const f of forbidden) { const a = actions.find(x => x.name === f.action); if (a) resolveRefs(a, f.when); }
  for (const o of overrides) { const a = actions.find(x => x.name === o.action); if (a) resolveRefs(a, o.when); }
  return { entities, relations, actions, forbidden, overrides,
    invariants: deriveInvariants(actions), verified: false };
}

export const looksLikeSystem = (s: string) =>
  (s.match(/^\s*(Entity|كيان)\s+[\p{L}\p{M}\p{N}_]+\s*:/gimu) ?? []).length >= 2 ||
  /^\s*(Relation|علاقة)\s+/imu.test(s) ||
  /^\s*(Action|فعل)\s+[\p{L}\p{M}\p{N}_]+\s*\([^)]*:/imu.test(s) ||
  /^[\p{L}\p{M}\p{N}_]+ has [\p{L}\p{M}\p{N}_]+ (number between|one of|boolean|string|number)/imu.test(s) ||
  /^[\p{L}\p{M}\p{N}_]+ (?:references|contains) [\p{L}\p{M}\p{N}_]+ as [\p{L}\p{M}\p{N}_]+/imu.test(s) ||
  /^[\p{L}\p{M}\p{N}_]+ (?:لها|له|يملك|تملك) [\p{L}\p{M}\p{N}_]+ (?:رقم من|(?:واحدة|واحد) من|منطقي|نص|رقم|تاريخ)/mu.test(s) ||
  /^[\p{L}\p{M}\p{N}_]+ has [\p{L}\p{M}\p{N}_]+ (?:string matching|string length between|date between)/imu.test(s);

type Args = Record<string, SpecValue | string[] | Record<string, SpecValue | string[]>>;
const getPath = (args: Args, path: string): SpecValue | undefined => {
  let v: unknown = args;
  for (const seg of path.split('.'))
    v = (v as Record<string, unknown> | undefined)?.[seg];
  return v as SpecValue | undefined;
};
/** Resolve a (possibly nested ref) path to its terminal field, walking
 *  ref[T] edges: o.scope.dome -> Telescope.dome. Null if any hop is
 *  unknown or traverses a non-ref field. */
function resolvePathField(ir: SystemIR, action: SysAction | undefined, path: string):
  { field: SysField; entity: SysEntity } | null {
  const segs = path.split('.');
  const param = action?.params.find(p => p.name === segs[0]);
  if (!param) return null;
  let ent = ir.entities.find(e => e.name === param.type);
  for (let i = 1; i < segs.length; i++) {
    const f = ent?.fields.find(x => x.name === segs[i]);
    if (!f || !ent) return null;
    if (i === segs.length - 1) return { field: f, entity: ent };
    if (f.type !== 'ref' || !f.target) return null;
    ent = ir.entities.find(e => e.name === f.target);
  }
  return null;
}
const condValue = (c: SysCond, args: Args): SpecValue =>
  c.valueRef && getPath(args, c.valueRef) !== undefined ? getPath(args, c.valueRef)! : c.value;
const condHolds = (c: SysCond, args: Args): boolean => {
  const v = getPath(args, c.path), w = condValue(c, args);
  switch (c.op) { case '==': return v === w; case '!=': return v !== w;
    case '<': return (v as number) < (w as number);
    case '<=': return (v as number) <= (w as number);
    case '>': return (v as number) > (w as number);
    case '>=': return (v as number) >= (w as number); }
};

/** IR semantics — single evaluator every target is checked against. */
export function evaluateSystem(ir: SystemIR, actionName: string, args: Args):
  { ok: true; state: Args } | { ok: false; reason: string } {
  const action = ir.actions.find(a => a.name === actionName);
  if (!action) return { ok: false, reason: `unknown action ${actionName}` };
  const activeOverride = ir.overrides.filter(o => o.action === actionName &&
    o.when.every(c => condHolds(c, args))).sort((a, b) => b.precedence - a.precedence)[0];
  for (const f of ir.forbidden.filter(f => f.action === actionName))
    if (f.when.every(c => condHolds(c, args)) &&
        !(activeOverride && f.when.length > 0 && f.when.every(c => activeOverride.bypass.includes(c.path))))
      return { ok: false, reason: `forbidden:${f.name}` };
  for (const c of action.preconditions)
    if (!condHolds(c, args) && !activeOverride?.bypass.includes(c.path))
      return { ok: false, reason: `precondition:${c.path}${c.op}${String(c.value)}` };
  const next: Args = {};
  for (const p of action.params)
    next[p.name] = typeof args[p.name] === 'object' && args[p.name] !== null
      ? structuredClone(args[p.name]) : args[p.name];
  for (const e of action.effects) {
    const segs = e.path.split('.');
    let target = next as Record<string, unknown>;
    for (const seg of segs.slice(0, -1))
      target = target?.[seg] as Record<string, unknown>;
    const field = segs[segs.length - 1];
    if (!target || typeof target !== 'object' || segs.length < 2)
      return { ok: false, reason: `effect:${e.path}` };
    const delta = e.valueRef && getPath(args, e.valueRef) !== undefined
      ? getPath(args, e.valueRef)! : e.value;
    target[field] = e.kind === 'set' ? delta
      : (target[field] as number) + (e.kind === 'add' ? 1 : -1) * (delta as number);
  }
  const checkBounds = (ent: SysEntity, inst: Record<string, unknown>, prefix: string,
      depth: number): string | null => {
    if (!inst || typeof inst !== 'object' || depth > 4) return null;
    for (const f of ent.fields) {
      const v = inst[f.name];
      if (f.type === 'number' && typeof v === 'number' &&
          ((f.min !== undefined && v < f.min) || (f.max !== undefined && v > f.max)))
        return `bound:${prefix}.${f.name}`;
      if (f.type === 'enum' && f.values && typeof v === 'string' && !f.values.includes(v))
        return `enum:${prefix}.${f.name}`;
      if (f.type === 'string' && typeof v === 'string' &&
          ((f.pattern && !new RegExp(f.pattern).test(v)) ||
           (f.minLen !== undefined && v.length < f.minLen) ||
           (f.maxLen !== undefined && v.length > f.maxLen)))
        return `pattern:${prefix}.${f.name}`;
      if (f.type === 'date' && typeof v === 'string' &&
          (!isIsoDate(v) || (f.dateMin && v < f.dateMin) || (f.dateMax && v > f.dateMax)))
        return `date:${prefix}.${f.name}`;
      if (f.type === 'ref' && f.target && v && typeof v === 'object') {
        const sub = ir.entities.find(e => e.name === f.target);
        const bad = sub && checkBounds(sub, v as Record<string, unknown>, `${prefix}.${f.name}`, depth + 1);
        if (bad) return bad;
      }
    }
    return null;
  };
  for (const p of action.params) {
    const ent = ir.entities.find(e => e.name === p.type);
    if (!ent) continue;
    const bad = checkBounds(ent, next[p.name] as Record<string, unknown>, p.name, 0);
    if (bad) return { ok: false, reason: bad };
  }
  return { ok: true, state: next };
}

/** Pre-code audit over the system IR (contradictions + abduction). */
export function auditSystem(ir: SystemIR): SpecAudit {
  const contradictions: AuditFinding[] = [], missing: AuditFinding[] = [];
  const entityNames = new Set(ir.entities.map(e => e.name));
  const dup = (names: string[], kind: string) => names.filter((n, i) => names.indexOf(n) !== i)
    .forEach(n => contradictions.push({ kind: 'contradiction', rule: n, detail: `duplicate ${kind} name` }));
  dup(ir.entities.map(e => e.name), 'entity'); dup(ir.actions.map(a => a.name), 'action');
  for (const e of ir.entities) {
    dup(e.fields.map(f => f.name), 'field');
    for (const f of e.fields) {
      if (f.min !== undefined && f.max !== undefined && f.min > f.max)
        contradictions.push({ kind: 'contradiction', rule: e.name, detail: `${f.name} bounds ${f.min}..${f.max} empty` });
      if (f.pattern) { try { new RegExp(f.pattern); } catch {
        contradictions.push({ kind: 'contradiction', rule: e.name, detail: `${f.name} pattern is not a valid regex: ${f.pattern}` }); } }
      if (f.minLen !== undefined && f.maxLen !== undefined && f.minLen > f.maxLen)
        contradictions.push({ kind: 'contradiction', rule: e.name, detail: `${f.name} length ${f.minLen}..${f.maxLen} empty` });
      if (f.type === 'date' && ((f.dateMin && !isIsoDate(f.dateMin)) || (f.dateMax && !isIsoDate(f.dateMax)) ||
          (f.dateMin && f.dateMax && f.dateMin > f.dateMax)))
        contradictions.push({ kind: 'contradiction', rule: e.name, detail: `${f.name} date bounds ${f.dateMin}..${f.dateMax} invalid/empty` });
      if (f.type === 'enum' && !f.values?.length)
        contradictions.push({ kind: 'contradiction', rule: e.name, detail: `${f.name} enum with no values` });
      if (((f.type === 'ref' && !entityNames.has(f.target ?? '')) ||
           (f.type === 'collection' && f.target && !entityNames.has(f.target))))
        contradictions.push({ kind: 'unknown', rule: e.name, detail: `${f.name} targets unknown entity ${f.target}` });
    }
  }
  for (const r of ir.relations) {
    if (!entityNames.has(r.from) || !entityNames.has(r.to))
      contradictions.push({ kind: 'unknown', rule: `${r.from}.${r.field}`,
        detail: `relation ${r.kind} to unknown entity ${entityNames.has(r.from) ? r.to : r.from}` });
  }
  // A bare/idafa field reference that parseSystem could not bind is
  // either ambiguous (several parameter entities carry the field —
  // qualify it, e.g. م.مخزون) or unknown; say which, never guess.
  const bareFieldDetail = (action: SysAction | undefined, ref: string): string | null => {
    if (!action || ref.includes('.')) return null;
    const field = ref.trim().split(/\s+/)[0];
    const carriers = action.params.filter(p =>
      ir.entities.find(e => e.name === p.type)?.fields.some(f => f.name === field));
    if (carriers.length > 1)
      return `ambiguous bare field ${ref} (carried by ${carriers.map(p => `${p.name}:${p.type}`).join(', ')}); qualify with a param`;
    if (carriers.length === 1 && ref.includes(' '))
      return `unresolved idafa field ${ref} (entity named does not match the carrying param ${carriers[0].name}:${carriers[0].type})`;
    return null;
  };
  const checkPaths = (rule: string, action: SysAction | undefined, conds: SysCond[]) => {
    const eq = new Map<string, SpecValue>(), ne = new Map<string, Set<SpecValue>>();
    const lo = new Map<string, { v: number; incl: boolean }>(), hi = new Map<string, { v: number; incl: boolean }>();
    const dlo = new Map<string, { v: string; incl: boolean }>(), dhi = new Map<string, { v: string; incl: boolean }>();
    for (const c of conds) {
      const segs = c.path.split('.');
      const param = action?.params.find(p => p.name === segs[0]);
      const resolved = segs.length > 1 ? resolvePathField(ir, action, c.path) : null;
      if (segs.length > 1) {
        if (!resolved)
          contradictions.push({ kind: 'unknown', rule, detail: `unknown path ${c.path}` });
      } else if (!param)
        contradictions.push({ kind: 'unknown', rule,
          detail: bareFieldDetail(action, c.path) ?? `unknown param ${c.path}` });
      if (c.valueRef && !action?.params.some(p => p.name === c.valueRef!.split('.')[0]))
        contradictions.push({ kind: 'unknown', rule, detail: `unknown value reference ${c.valueRef}` });
      // Enum literal audit: comparing an enum field to a non-member can
      // never hold (==) or always holds (!=) — flag before emission.
      if (segs.length > 1 && !c.valueRef) {
        const fld = resolved?.field;
        if (fld?.type === 'enum' && !(fld.values ?? []).includes(c.value as string))
          contradictions.push({ kind: 'contradiction', rule,
            detail: `${c.path} ${c.op} ${String(c.value)} is not a member of enum [${(fld.values ?? []).join(',')}]` });
      }
      if (segs.length > 1 && !c.valueRef) {
        const fld = resolved?.field;
        if (fld?.type === 'date' && !isIsoDate(c.value))
          contradictions.push({ kind: 'contradiction', rule, detail: `${c.path} ${c.op} ${String(c.value)} is not an ISO date` });
        if (fld?.type === 'string' && typeof c.value === 'string' && c.op === '==') {
          if (fld.pattern && !(new RegExp(fld.pattern).test(c.value)))
            contradictions.push({ kind: 'contradiction', rule, detail: `${c.path} == ${c.value} violates pattern ${fld.pattern}` });
          if ((fld.minLen !== undefined && c.value.length < fld.minLen) ||
              (fld.maxLen !== undefined && c.value.length > fld.maxLen))
            contradictions.push({ kind: 'contradiction', rule, detail: `${c.path} == ${c.value} violates length ${fld.minLen}..${fld.maxLen}` });
        }
        if (fld?.type === 'date' && isIsoDate(c.value)) {
          if (c.op === '>' || c.op === '>=') { const incl = c.op === '>=';
            const cur = dlo.get(c.path); if (!cur || (c.value as string) > cur.v) dlo.set(c.path, { v: c.value as string, incl }); }
          if (c.op === '<' || c.op === '<=') { const incl = c.op === '<=';
            const cur = dhi.get(c.path); if (!cur || (c.value as string) < cur.v) dhi.set(c.path, { v: c.value as string, incl }); }
          if (c.op === '==') { dlo.set(c.path, { v: c.value as string, incl: true }); dhi.set(c.path, { v: c.value as string, incl: true }); }
        }
      }
      if (typeof c.value === 'number' && !c.valueRef) {
        if (c.op === '>' || c.op === '>=') { const incl = c.op === '>=';
          const cur = lo.get(c.path); if (!cur || c.value > cur.v) lo.set(c.path, { v: c.value, incl }); }
        if (c.op === '<' || c.op === '<=') { const incl = c.op === '<=';
          const cur = hi.get(c.path); if (!cur || c.value < cur.v) hi.set(c.path, { v: c.value, incl }); }
        if (c.op === '==') { lo.set(c.path, { v: c.value, incl: true }); hi.set(c.path, { v: c.value, incl: true }); }
      }
      if (c.op === '!=') { if (eq.get(c.path) === c.value)
          contradictions.push({ kind: 'contradiction', rule, detail: `${c.path} == and != ${String(c.value)}` });
        if (!ne.has(c.path)) ne.set(c.path, new Set()); ne.get(c.path)!.add(c.value); }
      if (c.op === '==') { if (ne.get(c.path)?.has(c.value) || (eq.has(c.path) && eq.get(c.path) !== c.value))
          contradictions.push({ kind: 'contradiction', rule, detail: `${c.path} conflicting == ${String(c.value)}` });
        eq.set(c.path, c.value); }
    }
    for (const [path, l] of dlo) { const h = dhi.get(path);
      if (h && (l.v > h.v || (l.v === h.v && (!l.incl || !h.incl))))
        contradictions.push({ kind: 'contradiction', rule, detail: `${path} date interval empty` }); }
    for (const [path, l] of lo) { const h = hi.get(path);
      if (h && (l.v > h.v || (l.v === h.v && (!l.incl || !h.incl))))
        contradictions.push({ kind: 'contradiction', rule, detail: `${path} interval empty` }); }
  };
  for (const a of ir.actions) {
    checkPaths(a.name, a, a.preconditions);
    if (!a.preconditions.length)
      missing.push({ kind: 'missing', rule: a.name, detail: 'action has no precondition (unguarded Form IV)',
        question: `Should ${a.name} really run in every state, or is a guard missing?` });
    for (const p of a.params)
      if (!entityNames.has(p.type) && !['number', 'string', 'boolean'].includes(p.type))
        contradictions.push({ kind: 'unknown', rule: a.name, detail: `param ${p.name} has unknown type ${p.type}` });
    for (const e of a.effects) {
      const resolved = resolvePathField(ir, a, e.path);
      if (!resolved)
        contradictions.push({ kind: 'unknown', rule: a.name,
          detail: bareFieldDetail(a, e.path) ?? `effect on unknown path ${e.path}` });
      const fld = resolved?.field;
      if (fld?.type === 'date' && !e.valueRef && (e.kind !== 'set' || !isIsoDate(e.value)))
        contradictions.push({ kind: 'contradiction', rule: a.name, detail: `effect ${e.path} = ${String(e.value)} is not an ISO date` });
      if (fld?.type === 'string' && !e.valueRef && e.kind === 'set' && typeof e.value === 'string' &&
          ((fld.pattern && !new RegExp(fld.pattern).test(e.value)) ||
           (fld.minLen !== undefined && e.value.length < fld.minLen) ||
           (fld.maxLen !== undefined && e.value.length > fld.maxLen)))
        contradictions.push({ kind: 'contradiction', rule: a.name, detail: `effect ${e.path} = ${e.value} violates string pattern/length` });
      if (fld?.type === 'enum' && !e.valueRef &&
          (e.kind !== 'set' || !(fld.values ?? []).includes(e.value as string)))
        contradictions.push({ kind: 'contradiction', rule: a.name,
          detail: `effect ${e.path} = ${String(e.value)} is not a member of enum [${(fld.values ?? []).join(',')}]` });
    }
  }
  for (const f of ir.forbidden) {
    const a = ir.actions.find(x => x.name === f.action);
    checkPaths(f.name, a, f.when);
    if (!a) contradictions.push({ kind: 'unknown', rule: f.name, detail: `forbids unknown action ${f.action}` });
    else if (f.when.every(c => a.preconditions.some(p => p.path === c.path && p.op === c.op && p.value === c.value)) &&
        (f.when.length === 0 || !ir.overrides.some(o => o.action === f.action)))
      contradictions.push({ kind: 'contradiction', rule: f.name,
        detail: f.when.length === 0 ? `unconditional forbidden — ${f.action} can never run`
          : `forbidden implied by ${f.action} preconditions — can never run, no override` });
  }
  for (const o of ir.overrides) {
    const a = ir.actions.find(x => x.name === o.action);
    checkPaths(o.name, a, o.when);
    if (!a) contradictions.push({ kind: 'unknown', rule: o.name, detail: `override on unknown action ${o.action}` });
  }
  const reached = new Set(ir.actions.flatMap(a => a.effects.filter(e => e.kind === 'set')
    .map(e => `${e.path.split('.')[1]}=${String(e.value)}`)));
  for (const e of ir.entities) for (const f of e.fields)
    if (f.type === 'enum') for (const v of f.values ?? [])
      if (!reached.has(`${f.name}=${v}`))
        missing.push({ kind: 'missing', rule: e.name, detail: `state ${e.name}.${f.name} = ${v} unreachable`,
          question: `Is ${e.name}.${f.name} = ${v} an initial state, or is the action reaching it missing?` });
  return { contradictions, missing,
    questions: missing.map(x => x.question).filter((q): q is string => !!q), verified: false };
}

/** Args satisfying an action's conditions (defaults + solving, incl. refs). */
/** Default instance; ref[T] fields nest a default T (depth-capped so
 *  cyclic refs terminate), matching the emitted nested TS types. */
function defaultInstance(ir: SystemIR, ent: SysEntity, depth: number): Record<string, unknown> {
  const inst: Record<string, unknown> = {};
  for (const f of ent.fields) {
    if (f.type === 'ref' && f.target && depth < 3) {
      const sub = ir.entities.find(e => e.name === f.target);
      inst[f.name] = sub ? defaultInstance(ir, sub, depth + 1) : '';
    } else inst[f.name] = f.type === 'number' ? Math.min(f.max ?? 100, Math.max(f.min ?? 0, 50))
      : f.type === 'boolean' ? false : f.type === 'enum' ? (f.values?.[0] ?? '')
      : f.type === 'collection' ? []
      : f.type === 'date' ? (f.dateMin ?? '2027-01-01')
      : f.pattern ? (samplePattern(f.pattern) ?? '')
      : 'x'.repeat(Math.max(f.minLen ?? 0, 0));
  }
  return inst;
}

export function satisfyingArgs(ir: SystemIR, action: SysAction, extra: SysCond[] = []): Args {
  const args: Args = {};
  for (const p of action.params) {
    const ent = ir.entities.find(e => e.name === p.type);
    if (ent) args[p.name] = defaultInstance(ir, ent, 0) as Args[string];
    else args[p.name] = p.type === 'number' ? 5 : p.type === 'boolean' ? false : '';
  }
  const setPath = (path: string, v: SpecValue) => {
    const segs = path.split('.');
    let target = args as Record<string, unknown>;
    for (const seg of segs.slice(0, -1)) {
      if (!target[seg] || typeof target[seg] !== 'object') target[seg] = {};
      target = target[seg] as Record<string, unknown>;
    }
    target[segs[segs.length - 1]] = v;
  };
  for (const c of [...action.preconditions, ...extra]) {
    const w = c.valueRef ? (getPath(args, c.valueRef) ?? 5) : c.value;
    const fld0 = resolvePathField(ir, action, c.path)?.field;
    if (fld0?.type === 'date' && isIsoDate(w)) {
      setPath(c.path, c.op === '==' || c.op === '<=' || c.op === '>=' ? (w as string)
        : c.op === '<' ? addDays(w as string, -1) : addDays(w as string, 1));
      continue;
    }
    if (c.op === '==') setPath(c.path, w);
    else if (c.op === '!=') {
      const fld = resolvePathField(ir, action, c.path)?.field;
      setPath(c.path, typeof w === 'number' ? w + 1
        : fld?.type === 'enum' ? (fld.values?.find(v => v !== w) ?? w)
        : typeof w === 'boolean' ? !w
        : fld?.pattern ? (samplePattern(fld.pattern) ?? 'other') : 'other');
    }
    else if (c.op === '<') setPath(c.path, (w as number) - 1);
    else if (c.op === '<=') setPath(c.path, w);
    else if (c.op === '>') setPath(c.path, (w as number) + 1);
    else if (c.op === '>=') setPath(c.path, Math.max(getPath(args, c.path) as number ?? 0, w as number));
  }
  return args;
}

// ---- Target generators (plug-and-play: IR in, files out) ----
const lit = (v: SpecValue) => JSON.stringify(v);
const tsType = (f: SysField) => f.type === 'enum' ? (f.values ?? []).map(lit).join(' | ')
  : f.type === 'ref' ? (f.target || 'string') : f.type === 'collection' ? 'string[]'
  : f.type === 'date' ? 'string' : f.type;
// read() defeats TS control-flow narrowing (TS2367) when a Forbidden guard
// and a precondition test the same enum field: each guard re-reads the
// typed snapshot instead of comparing against a narrowed literal type.
const condTs = (c: SysCond) =>
  `read(${c.path}) ${c.op === '==' ? '===' : c.op === '!=' ? '!==' : c.op} ${c.valueRef ?? lit(c.value)}`;

export const typescriptTarget: TargetGenerator = { name: 'typescript', generate(ir) {
  const files: EmittedFile[] = ir.entities.map(e => {
    const refImports = [...new Set(e.fields.filter(f => f.type === 'ref' && f.target && f.target !== e.name)
      .map(f => f.target!))].map(t => `import type { ${t} } from './${t}.js';`).join('\n');
    return {
    path: `domain/${e.name}.ts`,
    content: `// Generated by Mīzān Coding from Awzan IR. verified: false until tests pass; you verify.\n` +
      (refImports ? `${refImports}\n` : '') +
      `export interface ${e.name} {\n${e.fields.map(f => `  ${f.name}: ${tsType(f)};`).join('\n')}\n}\n` }; });
  files.push({ path: 'domain/index.ts', content:
    ir.entities.map(e => `export type { ${e.name} } from './${e.name}.js';`).join('\n') +
    `\nexport type Result<T> = { ok: true; state: T } | { ok: false; reason: string };\n` });
  files.push({ path: 'policies/rules.ts', content:
    `// Forbidden/override policy metadata + derived invariants (Awzan IR).\n` +
    `export const FORBIDDEN = ${JSON.stringify(ir.forbidden.map(f => ({ name: f.name, action: f.action })), null, 2)} as const;\n` +
    `export const OVERRIDES = ${JSON.stringify(ir.overrides.map(o => ({ name: o.name, precedence: o.precedence, action: o.action, bypass: o.bypass })), null, 2)} as const;\n` +
    `export const INVARIANTS = ${JSON.stringify(ir.invariants, null, 2)} as const;\n` });
  for (const a of ir.actions) {
    const entityParams = a.params.filter(p => ir.entities.some(e => e.name === p.type));
    const sig = a.params.map(p => `${p.name}: ${p.type}`).join(', ');
    const outType = `{ ${entityParams.map(p => `${p.name}: ${p.type}`).join('; ')} }`;
    const imports = [...new Set(entityParams.map(p => p.type))]
      .map(t => `import type { ${t} } from '../domain/${t}.js';`).join('\n');
    const hasOverride = ir.overrides.some(o => o.action === a.name);
    const overrideDecl = hasOverride
      ? `  const override = OVERRIDE_CHECKS.filter((o) => o.action === ${lit(a.name)} && o.when(${a.params.map(p => p.name).join(', ')}))` +
        `.sort((x, y) => y.precedence - x.precedence)[0];\n` : '';
    const overrideDefs = hasOverride
      ? `const OVERRIDE_CHECKS: { precedence: number; action: string; bypass: string[]; ` +
        `when: (${sig}) => boolean }[] = [\n` +
        ir.overrides.filter(o => o.action === a.name).map(o =>
          `  { precedence: ${o.precedence}, action: ${lit(o.action)}, bypass: ${JSON.stringify(o.bypass)}, when: (${a.params.map(p => p.name).join(', ')}) => ${o.when.map(condTs).join(' && ') || 'true'} },`).join('\n') +
        `\n];\n` : '';
    const forb = ir.forbidden.filter(f => f.action === a.name).map(f =>
      `  if (${f.when.length ? f.when.map(condTs).join(' && ') : 'true'})` +
      (hasOverride
        ? ` { if (!(override && ${f.when.length} > 0 && ${JSON.stringify(f.when.map(c => c.path))}.every((f) => override.bypass.includes(f)))) return { ok: false, reason: ${lit('forbidden:' + f.name)} }; }`
        : ` return { ok: false, reason: ${lit('forbidden:' + f.name)} };`)).join('\n');
    const pre = a.preconditions.map(c =>
      `  if (!(${condTs(c)})${hasOverride ? ` && !override?.bypass.includes(${lit(c.path)})` : ''}) ` +
      `return { ok: false, reason: ${lit(`precondition:${c.path}${c.op}${String(c.value)}`)} };`).join('\n');
    const copies = entityParams.map(p => `  const ${p.name}Next: ${p.type} = structuredClone(${p.name});`).join('\n');
    const eff = a.effects.map(e => {
      const segs = e.path.split('.');
      const lhs = `${segs[0]}Next${segs.slice(1).map(s => `.${s}`).join('')}`;
      const rhs = e.valueRef ?? lit(e.value);
      return e.kind === 'set' ? `  ${lhs} = ${rhs};`
        : `  ${lhs} ${e.kind === 'add' ? '+=' : '-='} ${rhs};`;
    }).join('\n');
    const bounds = entityParams.flatMap(p => {
      const ent = ir.entities.find(e => e.name === p.type)!;
      return ent.fields.flatMap(f => [
        ...(f.type === 'number' && f.min !== undefined ? [`  if (${p.name}Next.${f.name} < ${f.min}) return { ok: false, reason: ${lit(`bound:${p.name}.${f.name}`)} };`] : []),
        ...(f.type === 'number' && f.max !== undefined ? [`  if (${p.name}Next.${f.name} > ${f.max}) return { ok: false, reason: ${lit(`bound:${p.name}.${f.name}`)} };`] : []),
        ...(f.type === 'enum' ? [`  if (!${JSON.stringify(f.values ?? [])}.includes(${p.name}Next.${f.name})) return { ok: false, reason: ${lit(`enum:${p.name}.${f.name}`)} };`] : []),
        ...(f.pattern ? [`  if (!new RegExp(${lit(f.pattern)}).test(${p.name}Next.${f.name})) return { ok: false, reason: ${lit(`pattern:${p.name}.${f.name}`)} };`] : []),
        ...(f.minLen !== undefined ? [`  if (${p.name}Next.${f.name}.length < ${f.minLen}) return { ok: false, reason: ${lit(`pattern:${p.name}.${f.name}`)} };`] : []),
        ...(f.maxLen !== undefined ? [`  if (${p.name}Next.${f.name}.length > ${f.maxLen}) return { ok: false, reason: ${lit(`pattern:${p.name}.${f.name}`)} };`] : []),
        ...(f.type === 'date' && f.dateMin ? [`  if (${p.name}Next.${f.name} < ${lit(f.dateMin)}) return { ok: false, reason: ${lit(`date:${p.name}.${f.name}`)} };`] : []),
        ...(f.type === 'date' && f.dateMax ? [`  if (${p.name}Next.${f.name} > ${lit(f.dateMax)}) return { ok: false, reason: ${lit(`date:${p.name}.${f.name}`)} };`] : []),
      ]);
    }).join('\n');
    const op = AWZAN[a.form];
    files.push({ path: `actions/${a.name}.ts`, content:
      `// Generated by Mīzān Coding. Form ${a.form} ${op.pattern} root ${a.root} — ${op.role}.\n` +
      `${imports}\nimport type { Result } from '../domain/index.js';\n` +
      `const read = <T>(v: T): T => v;\n${overrideDefs}` +
      `export function ${a.name}(${sig}): Result<${outType}> {\n` +
      [overrideDecl.trimEnd(), forb, pre, copies, eff, bounds,
       `  return { ok: true, state: { ${entityParams.map(p => `${p.name}: ${p.name}Next`).join(', ')} } };`]
        .filter(Boolean).join('\n') + `\n}\n` });
  }
  files.push({ path: 'actions/index.ts', content:
    ir.actions.map(a => `export { ${a.name} } from './${a.name}.js';`).join('\n') + '\n' });
  return files;
} };

export const sqlTarget: TargetGenerator = { name: 'sql', generate(ir) {
  const q = (s: string) => `"${s.replace(/"/g, '""')}"`;
  const tables: string[] = [];
  for (const e of ir.entities) {
    const cols = [`  ${q('id')} TEXT PRIMARY KEY`];
    for (const f of e.fields) {
      if (f.type === 'collection' && f.target) continue;
      let col = `  ${q(f.name)} ${f.type === 'number' ? 'REAL' : f.type === 'boolean' ? 'INTEGER' : 'TEXT'}`;
      if (f.type === 'ref' && f.target) col += ` REFERENCES ${q(f.target)}(${q('id')})`;
      const checks: string[] = [];
      if (f.type === 'number' && f.min !== undefined) checks.push(`${q(f.name)} >= ${f.min}`);
      if (f.type === 'number' && f.max !== undefined) checks.push(`${q(f.name)} <= ${f.max}`);
      if (f.type === 'enum') checks.push(`${q(f.name)} IN (${(f.values ?? []).map(v => `'${v.replace(/'/g, "''")}'`).join(', ')})`);
      if (f.type === 'boolean') checks.push(`${q(f.name)} IN (0, 1)`);
      if (f.minLen !== undefined) checks.push(`length(${q(f.name)}) >= ${f.minLen}`);
      if (f.maxLen !== undefined) checks.push(`length(${q(f.name)}) <= ${f.maxLen}`);
      if (f.type === 'date' && f.dateMin) checks.push(`${q(f.name)} >= '${f.dateMin}'`);
      if (f.type === 'date' && f.dateMax) checks.push(`${q(f.name)} <= '${f.dateMax}'`);
      if (checks.length) col += ` CHECK (${checks.join(' AND ')})`;
      cols.push(col);
    }
    tables.push(`CREATE TABLE ${q(e.name)} (\n${cols.join(',\n')}\n);`);
    for (const f of e.fields.filter(f => f.type === 'collection' && f.target))
      tables.push(`CREATE TABLE ${q(`${e.name}_${f.name}`)} (\n  ${q('owner_id')} TEXT REFERENCES ${q(e.name)}(${q('id')}),\n  ${q('item_id')} TEXT REFERENCES ${q(f.target!)}(${q('id')}),\n  PRIMARY KEY (${q('owner_id')}, ${q('item_id')})\n);`);
  }
  return [{ path: 'targets/db/schema.sql',
    content: `-- Generated by Mīzān Coding from Awzan IR (${ir.entities.map(e => e.name).join(', ')}). verified: false; you verify.\n` +
      tables.join('\n\n') + '\n' }];
} };

export const restTarget: TargetGenerator = { name: 'rest', generate(ir) {
  const routes = ir.actions.map(a => {
    const args = a.params.map(p => `body[${lit(p.name)}] as ${p.type}`).join(', ');
    const checks = a.params.map(p =>
      `      if (!(${lit(p.name)} in body)) return { status: 400, body: { ok: false, reason: ${lit('missing:' + p.name)} } };`).join('\n');
    return `  { method: 'POST', path: ${lit('/actions/' + a.name)},\n` +
      `    handler: (body: Record<string, unknown>) => {\n${checks}\n` +
      `      const r = ${a.name}(${args});\n` +
      `      return r.ok ? { status: 200, body: r } : { status: 422, body: r };\n    } },`;
  }).join('\n');
  const typeImports = [...new Set(ir.actions.flatMap(a => a.params.map(p => p.type))
    .filter(t => ir.entities.some(e => e.name === t)))]
    .map(t => `import type { ${t} } from '../../domain/${t}.js';`).join('\n');
  return [{ path: 'targets/api/routes.ts', content:
    `// Generated by Mīzān Coding: framework-free REST routes over domain actions.\n` +
    `import { ${ir.actions.map(a => a.name).join(', ')} } from '../../actions/index.js';\n${typeImports}\n` +
    `export interface Route { method: string; path: string;\n` +
    `  handler: (body: Record<string, unknown>) => { status: number; body: unknown } }\n` +
    `export const routes: Route[] = [\n${routes}\n];\n` }];
} };

function unitTests(ir: SystemIR): string {
  const cases: string[] = [];
  const push = (name: string, action: SysAction, args: Args) => {
    const expected = evaluateSystem(ir, action.name, structuredClone(args));
    const call = `${action.name}(${action.params.map((p, i) => `${JSON.stringify(args[p.name])} as unknown as Parameters<typeof ${action.name}>[${i}]`).join(', ')})`;
    cases.push(`test(${lit(name)}, () => {\n  const r = ${call};\n  assert.equal(r.ok, ${expected.ok});\n` +
      (expected.ok ? `  if (r.ok) assert.deepEqual(r.state, ${JSON.stringify(
          Object.fromEntries(Object.entries(expected.state).filter(([k]) =>
            action.params.some(p => p.name === k && ir.entities.some(e => e.name === p.type)))))});\n`
                   : `  if (!r.ok) assert.equal(r.reason, ${lit(expected.reason)});\n`) + `});`);
    return expected;
  };
  for (const a of ir.actions) {
    const base = satisfyingArgs(ir, a);
    const pos = push(`${a.name}: positive path`, a, base);
    for (const inv of ir.invariants.filter(i => i.action === a.name)) {
      const params = a.params.filter(p => ir.entities.some(e => e.name === p.type));
      const sum = (src: Args) => params.reduce((s, p) =>
        s + ((src[p.name] as Record<string, SpecValue>)[inv.field] as number ?? 0), 0);
      if (pos.ok) cases.push(`test(${lit(`${a.name}: conservation of ${inv.field}`)}, () => {\n` +
        `  const r = ${a.name}(${a.params.map((p, i) => `${JSON.stringify(base[p.name])} as unknown as Parameters<typeof ${a.name}>[${i}]`).join(', ')});\n` +
        `  assert.equal(r.ok, true);\n  if (r.ok) assert.equal(` +
        `${params.map(p => `r.state.${p.name}.${inv.field}`).join(' + ')}, ${sum(base)});\n});`);
    }
    for (const c of a.preconditions.filter(c => typeof c.value === 'number' && !c.valueRef))
      for (const v of [(c.value as number) - 1, c.value as number, (c.value as number) + 1]) {
        const args = structuredClone(base);
        const segs = c.path.split('.');
        let target = args as Record<string, unknown>;
        for (const seg of segs.slice(0, -1)) target = target[seg] as Record<string, unknown>;
        target[segs[segs.length - 1]] = v;
        push(`${a.name}: boundary ${c.path}=${v}`, a, args);
      }
    for (const c of a.preconditions.filter(c => isIsoDate(c.value) && !c.valueRef))
      for (const v of [addDays(c.value as string, -1), c.value as string, addDays(c.value as string, 1)]) {
        const args = structuredClone(base);
        const segs = c.path.split('.');
        let target = args as Record<string, unknown>;
        for (const seg of segs.slice(0, -1)) target = target[seg] as Record<string, unknown>;
        target[segs[segs.length - 1]] = v;
        push(`${a.name}: date boundary ${c.path}=${v}`, a, args);
      }
    for (const p of a.params) {
      const ent = ir.entities.find(e => e.name === p.type);
      for (const f of ent?.fields.filter(f => f.type === 'number') ?? [])
        for (const bound of [f.min, f.max]) if (bound !== undefined)
          for (const v of [bound - 1, bound, bound + 1]) {
            const args = structuredClone(base);
            (args[p.name] as Record<string, SpecValue>)[f.name] = v;
            push(`${a.name}: bound ${p.name}.${f.name}=${v}`, a, args);
          }
      for (const f of ent?.fields.filter(f => f.type === 'date') ?? [])
        for (const bound of [f.dateMin, f.dateMax]) if (bound)
          for (const v of [addDays(bound, -1), bound, addDays(bound, 1)]) {
            const args = structuredClone(base);
            (args[p.name] as Record<string, SpecValue>)[f.name] = v;
            push(`${a.name}: date bound ${p.name}.${f.name}=${v}`, a, args);
          }
    }
  }
  for (const f of ir.forbidden) {
    const a = ir.actions.find(x => x.name === f.action);
    if (a) push(`forbidden ${f.name}: ${f.action} rejected`, a, satisfyingArgs(ir, a, f.when));
  }
  for (const o of ir.overrides) {
    const a = ir.actions.find(x => x.name === o.action);
    if (a) push(`override ${o.name}: ${o.action}`, a, satisfyingArgs(ir, a, o.when));
  }
  return `// Generated by Mīzān Coding. Expected values from IR semantics; execution is the oracle.\n` +
    `import { test } from 'node:test';\nimport assert from 'node:assert/strict';\n` +
    `import { ${ir.actions.map(a => a.name).join(', ')} } from '../actions/index.js';\n\n` +
    cases.join('\n\n') + '\n';
}

/** Multi-step workflows synthesized via planToGoal over enum-state atoms,
 *  then simulated against IR semantics; only executable chains emitted. */
export function synthesizeWorkflows(ir: SystemIR): { actions: string[]; goal: string }[] {
  const atoms = [];
  for (const a of ir.actions) {
    const pre = a.preconditions.filter(c => c.op === '==' && typeof c.value === 'string');
    const post = a.effects.filter(e => e.kind === 'set' && typeof e.value === 'string');
    for (const p of post) {
      const key = (path: string, v: SpecValue) => {
        const param = a.params.find(x => x.name === path.split('.')[0]);
        return `${param?.type ?? path.split('.')[0]}.${path.split('.')[1]}=${String(v)}`;
      };
      if (pre.length) for (const c of pre)
        atoms.push(mkAtom('causes', [key(c.path, c.value), key(p.path, p.value)], 'FORM_IV_CAUSATIVE', a.name));
      else atoms.push(mkAtom('causes', [`start:${a.name}`, key(p.path, p.value)], 'FORM_IV_CAUSATIVE', a.name));
    }
  }
  const goals = [...new Set(atoms.map(a => a.args[1]))];
  const out: { actions: string[]; goal: string }[] = [];
  for (const goal of goals) {
    const plan = planToGoal(atoms, `resultant(${goal})`);
    if (!plan.reached || !plan.path.length) continue;
    // Chain by state-edge BFS (planToGoal proves reachability; edges give
    // the executable order, e.g. pay: pending->paid then ship: paid->shipped).
    const edges = atoms.map(a => ({ from: a.args[0], to: a.args[1], action: a.root }));
    const starts = [...new Set(edges.map(e => e.from).filter(f => !edges.some(e => e.to === f)))];
    let chain: string[] = [];
    const queue: { state: string; path: string[] }[] =
      starts.map(state => ({ state, path: [] }));
    const seen = new Set<string>();
    while (queue.length) {
      const cur = queue.shift()!;
      if (cur.state === goal && cur.path.length) { chain = cur.path; break; }
      const key = `${cur.state}|${cur.path.join(',')}`;
      if (seen.has(key) || cur.path.length >= 6) continue;
      seen.add(key);
      for (const e of edges.filter(e => e.from === cur.state))
        queue.push({ state: e.to, path: [...cur.path, e.action] });
    }
    if (!chain.length) chain = plan.path.map(t => t.root)
      .filter(n => ir.actions.some(a => a.name === n));
    if (chain.length && !out.some(w => w.goal === goal)) out.push({ actions: chain, goal });
  }
  return out;
}

function workflowTests(ir: SystemIR): string {
  const cases: string[] = [];
  for (const w of synthesizeWorkflows(ir)) {
    // Simulate: thread entity-param outputs into later actions by type.
    let pool = new Map<string, Record<string, SpecValue>>();
    const lines: string[] = []; let ok = true;
    w.actions.forEach((name, i) => {
      const a = ir.actions.find(x => x.name === name)!;
      const args = satisfyingArgs(ir, a);
      for (const p of a.params) if (pool.has(p.type)) args[p.name] = structuredClone(pool.get(p.type)!);
      const r = evaluateSystem(ir, name, structuredClone(args));
      if (!r.ok) { ok = false; return; }
      lines.push(`  const r${i} = ${name}(${a.params.map((p, j) => `${JSON.stringify(args[p.name])} as unknown as Parameters<typeof ${name}>[${j}]`).join(', ')});`);
      lines.push(`  assert.equal(r${i}.ok, true);`);
      for (const p of a.params) if (ir.entities.some(e => e.name === p.type))
        pool.set(p.type, (r.state[p.name] as Record<string, SpecValue>));
    });
    if (ok && lines.length)
      cases.push(`test(${lit(`workflow -> ${w.goal} via ${w.actions.join(' then ')}`)}, () => {\n${lines.join('\n')}\n});`);
  }
  if (!cases.length)
    cases.push(`test('workflow: no executable multi-step chain in this spec (abduced, not faked)', () => {\n  assert.ok(true);\n});`);
  return `// Generated by Mīzān Coding: planToGoal-synthesized workflows, simulated before emission.\n` +
    `import { test } from 'node:test';\nimport assert from 'node:assert/strict';\n` +
    `import { ${ir.actions.map(a => a.name).join(', ')} } from '../actions/index.js';\n\n` +
    cases.join('\n\n') + '\n';
}

export const testsTarget: TargetGenerator = { name: 'tests', generate: ir => [
  { path: 'tests/unit.test.ts', content: unitTests(ir) },
  { path: 'tests/workflows.test.ts', content: workflowTests(ir) },
] };


// ---- Bidirectional plugins: OpenAPI 3.1 / Prisma / SQL / TS interfaces ----
// Emit reads strictly from IR; ingest parses the external format back into
// (partial) IR — entities/relations/action signatures round-trip, while
// preconditions/effects (not expressible in those formats) stay in the IR
// and are named as the lossy boundary, never invented on ingest.
const jsonSchemaOf = (f: SysField): Record<string, unknown> =>
  f.type === 'enum' ? { type: 'string', enum: f.values ?? [] }
  : f.type === 'number' ? { type: 'number', ...(f.min !== undefined ? { minimum: f.min } : {}),
      ...(f.max !== undefined ? { maximum: f.max } : {}) }
  : f.type === 'boolean' ? { type: 'boolean' }
  : f.type === 'date' ? { type: 'string', format: 'date',
      ...(f.dateMin ? { 'x-min-date': f.dateMin } : {}),
      ...(f.dateMax ? { 'x-max-date': f.dateMax } : {}) }
  : f.type === 'string' && (f.pattern || f.minLen !== undefined || f.maxLen !== undefined)
    ? { type: 'string', ...(f.pattern ? { pattern: f.pattern } : {}),
        ...(f.minLen !== undefined ? { minLength: f.minLen } : {}),
        ...(f.maxLen !== undefined ? { maxLength: f.maxLen } : {}) }
  : f.type === 'collection' ? { type: 'array',
      items: f.target ? { $ref: `#/components/schemas/${f.target}` } : { type: 'string' } }
  : f.type === 'ref' && f.target ? { $ref: `#/components/schemas/${f.target}` }
  : { type: 'string' };

export const openApiTarget: TargetGenerator = { name: 'openapi', generate(ir) {
  const schemas: Record<string, unknown> = {};
  for (const e of ir.entities) schemas[e.name] = { type: 'object',
    properties: Object.fromEntries(e.fields.map(f => [f.name, jsonSchemaOf(f)])),
    required: e.fields.map(f => f.name), additionalProperties: false };
  const paths: Record<string, unknown> = {};
  for (const a of ir.actions) paths[`/actions/${a.name}`] = { post: {
    operationId: a.name,
    summary: `Form ${a.form} ${AWZAN[a.form].pattern} root ${a.root}`,
    requestBody: { required: true, content: { 'application/json': { schema: {
      type: 'object', additionalProperties: false,
      properties: Object.fromEntries(a.params.map(p => [p.name,
        ir.entities.some(e => e.name === p.type)
          ? { $ref: `#/components/schemas/${p.type}` }
          : { type: p.type === 'number' ? 'number' : p.type === 'boolean' ? 'boolean' : 'string' }])),
      required: a.params.map(p => p.name) } } } },
    responses: { '200': { description: 'transition applied' },
      '400': { description: 'missing parameter' },
      '422': { description: 'forbidden / precondition / bound rejection' } } } };
  return [{ path: 'targets/api/openapi.json', content: JSON.stringify({
    openapi: '3.1.0',
    info: { title: 'Mīzān generated system', version: '0.1.0',
      description: 'Generated from Awzan IR. verified: false until tests pass; you verify.' },
    paths, components: { schemas } }, null, 2) + '\n' }];
} };

/** Ingest OpenAPI 3.1 JSON -> partial IR (entities + action signatures).
 *  Foreign shapes: integer, $ref, items.$ref, allOf/anyOf/oneOf,
 *  nullable type arrays (["string","null"]), formats (date/date-time ->
 *  date, uuid/email/uri -> string), pattern/minLength/maxLength, inline
 *  nested objects (synthetic entity), path-level parameters, requestBody
 *  $ref, and get/put/patch/delete beside post. */
export function ingestOpenApi(json: string): SystemIR {
  type Schema = { type?: string | string[]; enum?: string[]; minimum?: number;
    maximum?: number; $ref?: string; items?: Schema; format?: string;
    pattern?: string; minLength?: number; maxLength?: number;
    properties?: Record<string, Schema>; allOf?: Schema[]; anyOf?: Schema[];
    oneOf?: Schema[]; 'x-min-date'?: string; 'x-max-date'?: string };
  type Op = { operationId?: string;
    parameters?: { name: string; schema?: Schema; $ref?: string }[];
    requestBody?: { $ref?: string; content?: { 'application/json'?: { schema?: Schema } } } };
  const doc = JSON.parse(json) as { components?: {
      schemas?: Record<string, Schema>;
      parameters?: Record<string, { name: string; schema?: Schema }>;
      requestBodies?: Record<string, { content?: { 'application/json'?: { schema?: Schema } } }> };
    paths?: Record<string, Record<string, Op> & { parameters?: Op['parameters'] }> };
  const refName = (r?: string) => r?.split('/').pop();
  const scalar = (t?: string) => t === 'number' || t === 'integer' ? 'number'
    : t === 'boolean' ? 'boolean' : 'string';
  const entities: SysEntity[] = [], relations: SysRelation[] = [];
  const deref = (sch: Schema, depth = 0): Schema => {
    if (depth > 6) return sch;
    if (sch.$ref) {
      const target = doc.components?.schemas?.[refName(sch.$ref)!];
      return target ? deref(target, depth + 1) : sch;
    }
    const branches = sch.allOf ?? sch.anyOf ?? sch.oneOf;
    if (branches?.length) {
      // allOf merges every branch; anyOf/oneOf take the first non-null
      // branch merged with sibling properties (named lossy boundary).
      const parts = sch.allOf ? branches.map(b => deref(b, depth + 1))
        : [deref(branches.find(b => b.type !== 'null') ?? branches[0], depth + 1)];
      const merged: Schema = { ...sch, type: 'object', properties: {} };
      delete merged.allOf; delete merged.anyOf; delete merged.oneOf;
      for (const part of parts) {
        Object.assign(merged.properties!, part.properties ?? {});
        if (part.type && part.type !== 'object' && !merged.enum) {
          const { properties: _p, ...rest } = part; Object.assign(merged, rest);
        }
      }
      Object.assign(merged.properties!, sch.properties ?? {});
      return merged;
    }
    return sch;
  };
  const fieldOf = (owner: string, fname: string, raw: Schema): SysField => {
    const f = deref(raw);
    const types = Array.isArray(f.type) ? f.type.filter(t => t !== 'null') : [f.type];
    const type = types[0];
    if (raw.$ref && !doc.components?.schemas?.[refName(raw.$ref)!]?.properties &&
        !doc.components?.schemas?.[refName(raw.$ref)!]?.allOf) {
      // $ref to a scalar/enum schema: inline it, no relation.
      return fieldOf(owner, fname, f);
    }
    if (raw.$ref) { const to = refName(raw.$ref)!;
      relations.push({ from: owner, field: fname, kind: 'references', to });
      return { name: fname, type: 'ref', target: to }; }
    if (f.enum) return { name: fname, type: 'enum', values: f.enum.map(String) };
    if (type === 'array' && f.items?.$ref) { const to = refName(f.items.$ref)!;
      relations.push({ from: owner, field: fname, kind: 'contains', to });
      return { name: fname, type: 'collection', target: to }; }
    if (type === 'array') return { name: fname, type: 'collection' };
    if (type === 'object' && f.properties) {
      const synth = `${owner}_${fname}`;
      if (!entities.some(e => e.name === synth))
        entities.push({ name: synth,
          fields: Object.entries(f.properties).map(([n, sub]) => fieldOf(synth, n, sub)) });
      relations.push({ from: owner, field: fname, kind: 'references', to: synth });
      return { name: fname, type: 'ref', target: synth };
    }
    if (type === 'number' || type === 'integer')
      return { name: fname, type: 'number', min: f.minimum, max: f.maximum };
    if (type === 'boolean') return { name: fname, type: 'boolean' };
    if (f.format === 'date' || f.format === 'date-time')
      return { name: fname, type: 'date', dateMin: f['x-min-date'], dateMax: f['x-max-date'] };
    return { name: fname, type: 'string', pattern: f.pattern,
      minLen: f.minLength, maxLen: f.maxLength };
  };
  for (const [name, sch] of Object.entries(doc.components?.schemas ?? {})) {
    const resolved = deref(sch);
    if (!resolved.properties) continue; // scalar/enum alias schema, inlined at use
    entities.push({ name,
      fields: Object.entries(resolved.properties).map(([fname, f]) => fieldOf(name, fname, f)) });
  }
  const actions: SysAction[] = [];
  for (const [path, ops] of Object.entries(doc.paths ?? {}))
    for (const [method, rawOp] of Object.entries(ops)) {
      const op = rawOp as Op;
      if (!['get', 'post', 'put', 'patch', 'delete'].includes(method) || !op) continue;
      const bodyRef = op.requestBody?.$ref
        ? doc.components?.requestBodies?.[refName(op.requestBody.$ref)!] : op.requestBody;
      const bodySchema = bodyRef?.content?.['application/json']?.schema;
      const params: SysParam[] = [];
      if (bodySchema?.$ref) params.push({ name: 'body', type: refName(bodySchema.$ref)! });
      else for (const [name, pr] of Object.entries(deref(bodySchema ?? {}).properties ?? {}))
        params.push({ name, type: pr.$ref ? refName(pr.$ref)!
          : pr.type === 'array' && pr.items?.$ref ? refName(pr.items.$ref)!
          : scalar(Array.isArray(pr.type) ? pr.type.find(t => t !== 'null') : pr.type) });
      for (const rawPar of [...(ops.parameters ?? []), ...(op.parameters ?? [])]) {
        const par = rawPar.$ref
          ? doc.components?.parameters?.[refName(rawPar.$ref)!] : rawPar;
        if (par && !params.some(x => x.name === par.name))
          params.push({ name: par.name,
            type: par.schema?.$ref ? refName(par.schema.$ref)!
              : scalar(Array.isArray(par.schema?.type)
                  ? par.schema!.type!.find((t: string) => t !== 'null') : par.schema?.type) });
      }
      const fallback = `${method}_${path.split('/').filter(x => x && !x.startsWith('{')).join('_')}`;
      actions.push({ name: op.operationId ?? fallback,
        form: 'IV', root: '—', params, preconditions: [], effects: [] });
    }
  return { entities, relations, actions, forbidden: [], overrides: [],
    invariants: [], verified: false };
}

export const prismaTarget: TargetGenerator = { name: 'prisma', generate(ir) {
  const blocks: string[] = [
    '// Generated by Mīzān Coding from Awzan IR. verified: false; you verify.',
    'generator client {', '  provider = "prisma-client-js"', '}', '',
    'datasource db {', '  provider = "sqlite"', '  url = env("DATABASE_URL")', '}', ''];
  for (const e of ir.entities) for (const f of e.fields)
    if (f.type === 'enum') blocks.push(`enum ${e.name}_${f.name} {`,
      ...(f.values ?? []).map(v => `  ${v}`), '}', '');
  for (const e of ir.entities) {
    blocks.push(`model ${e.name} {`, '  id String @id @default(cuid())');
    for (const f of e.fields) {
      if (f.type === 'collection' && f.target) blocks.push(`  ${f.name} ${f.target}[]`);
      else if (f.type === 'collection') blocks.push(`  ${f.name} String[]`);
      else if (f.type === 'ref' && f.target) {
        blocks.push(`  ${f.name}Id String?`);
        blocks.push(`  ${f.name} ${f.target}? @relation(fields: [${f.name}Id], references: [id])`);
      } else {
        if (f.pattern) blocks.push(`  // pattern: ${f.pattern}`);
        blocks.push(`  ${f.name} ${f.type === 'number' ? 'Float'
          : f.type === 'boolean' ? 'Boolean' : f.type === 'enum' ? `${e.name}_${f.name}`
          : f.type === 'date' ? 'DateTime' : 'String'}${f.maxLen ? ` @db.VarChar(${f.maxLen})` : ''}`);
      }
    }
    // Back-relations so Prisma accepts the schema.
    for (const other of ir.entities) for (const f of other.fields)
      if ((f.type === 'ref' || f.type === 'collection') && f.target === e.name && other.name !== e.name)
        blocks.push(`  ${other.name}_${f.name}_back ${other.name}[]`);
    blocks.push('}', '');
  }
  return [{ path: 'targets/db/schema.prisma', content: blocks.join('\n') }];
} };

/** Ingest Prisma schema -> partial IR (models, enums, relations).
 *  Foreign shapes: @map/@@map/@@unique/@@index, @default/@updatedAt,
 *  @db.VarChar(n) -> maxLen, optional ?, scalar lists String[]/Int[],
 *  named @relation("..."), DateTime -> date, Bytes/Json -> string,
 *  enum values with @map, /// doc comments, composite `type` blocks
 *  (treated as entities), Unsupported(...) skipped. Synthetic *_back
 *  back-relations are emitter scaffolding, never IR fields, so
 *  IR -> Prisma -> IR -> Prisma stays idempotent. */
export function ingestPrisma(text: string): SystemIR {
  const clean = text.replace(/\/\/\/.*$/gm, '').replace(/\/\/.*$/gm, '');
  const enums = new Map<string, string[]>();
  for (const m of clean.matchAll(/enum\s+([\p{L}\p{M}\p{N}_]+)\s*\{([^}]*)\}/gu))
    enums.set(m[1], m[2].replace(/@@\w+(\([^)]*\))?/g, ' ')
      .replace(/@map\("[^"]*"\)/g, ' ').split(/\s+/).filter(Boolean));
  const entities: SysEntity[] = [], relations: SysRelation[] = [];
  const modelNames = [...clean.matchAll(/(?:model|type)\s+([\p{L}\p{M}\p{N}_]+)\s*\{/gu)].map(m => m[1]);
  for (const m of clean.matchAll(/(?:model|type)\s+([\p{L}\p{M}\p{N}_]+)\s*\{([^}]*)\}/gu)) {
    const fields: SysField[] = [];
    for (const line of m[2].split('\n')) {
      const f = line.trim().match(/^([\p{L}\p{M}\p{N}_]+)\s+([\p{L}\p{M}\p{N}_]+)(\[\]|\?)?/u);
      if (!f || f[1] === 'id' || f[1].endsWith('_back') || line.trim().startsWith('@@')) continue;
      const [, fname, ftype, suffix] = f;
      if (ftype === 'Unsupported') continue;
      const varchar = line.match(/@db\.(?:VarChar|Char|NVarChar)\((\d+)\)/);
      if (enums.has(ftype)) fields.push({ name: fname, type: 'enum', values: enums.get(ftype) });
      else if (modelNames.includes(ftype)) {
        const kind = suffix === '[]' ? 'collection' : 'ref';
        fields.push({ name: fname, type: kind, target: ftype });
        relations.push({ from: m[1], field: fname,
          kind: kind === 'collection' ? 'contains' : 'references', to: ftype });
      } else if (suffix === '[]') fields.push({ name: fname, type: 'collection' });
      else if (['Float', 'Int', 'Decimal', 'BigInt'].includes(ftype)) fields.push({ name: fname, type: 'number' });
      else if (ftype === 'Boolean') fields.push({ name: fname, type: 'boolean' });
      else if (ftype === 'DateTime') fields.push({ name: fname, type: 'date' });
      else if (['Json', 'Bytes'].includes(ftype)) fields.push({ name: fname, type: 'string' });
      else if (ftype === 'String' && !fname.endsWith('Id'))
        fields.push({ name: fname, type: 'string',
          ...(varchar ? { maxLen: Number(varchar[1]) } : {}) });
    }
    entities.push({ name: m[1], fields });
  }
  return { entities, relations, actions: [], forbidden: [], overrides: [],
    invariants: [], verified: false };
}

/** Ingest SQL DDL (our emitted shape + plain CREATE TABLE) -> partial IR. */
export function ingestSql(text: string): SystemIR {
  const entities: SysEntity[] = [], relations: SysRelation[] = [];
  for (const m of text.matchAll(/CREATE TABLE\s+"?([\p{L}\p{M}\p{N}_]+)"?\s*\(([\s\S]*?)\);/gu)) {
    const fields: SysField[] = [];
    for (const part of m[2].split(/,\n/)) {
      const f = part.trim().match(/^"?([\p{L}\p{M}\p{N}_]+)"?\s+(TEXT|REAL|INTEGER|NUMERIC|BOOLEAN|DATE|TIMESTAMP|VARCHAR|CHAR)(?:\((\d+)\))?/iu);
      if (!f || f[1] === 'id') continue;
      const ref = part.match(/REFERENCES\s+"?([\p{L}\p{M}\p{N}_]+)"?/iu);
      const enumVals = part.match(/IN\s*\(([^)]*)\)/i)?.[1]
        .split(',').map(v => v.trim().replace(/^'|'$/g, '')).filter(v => v && !/^\d+$/.test(v));
      const lo = part.match(/>=\s*(-?[\d.]+)/), hi = part.match(/<=\s*(-?[\d.]+)/);
      if (ref) { fields.push({ name: f[1], type: 'ref', target: ref[1] });
        relations.push({ from: m[1], field: f[1], kind: 'references', to: ref[1] }); }
      else if (enumVals?.length) fields.push({ name: f[1], type: 'enum', values: enumVals });
      else if (/REAL|NUMERIC/i.test(f[2])) fields.push({ name: f[1], type: 'number',
        min: lo ? Number(lo[1]) : undefined, max: hi ? Number(hi[1]) : undefined });
      else if (/DATE|TIMESTAMP/i.test(f[2])) fields.push({ name: f[1], type: 'date' });
      else if (/INTEGER|BOOLEAN/i.test(f[2])) fields.push({ name: f[1], type: 'boolean' });
      else if (/VARCHAR|CHAR/i.test(f[2])) fields.push({ name: f[1], type: 'string',
        ...(f[3] ? { maxLen: Number(f[3]) } : {}) });
      else fields.push({ name: f[1], type: 'string' });
    }
    entities.push({ name: m[1], fields });
  }
  return { entities, relations, actions: [], forbidden: [], overrides: [],
    invariants: [], verified: false };
}

/** Ingest TypeScript interfaces -> partial IR (domain/*.ts round-trips). */
export function ingestTypeScriptInterfaces(text: string): SystemIR {
  const entities: SysEntity[] = [];
  for (const m of text.matchAll(/interface\s+([\p{L}\p{M}\p{N}_]+)\s*\{([^}]*)\}/gu)) {
    const fields: SysField[] = [];
    for (const line of m[2].split('\n')) {
      const f = line.trim().match(/^([\p{L}\p{M}\p{N}_]+)\??:\s*(.+?);?$/u);
      if (!f) continue;
      const t = f[2].replace(/;$/, '').trim();
      const union = t.split('|').map(v => v.trim().replace(/^['"]|['"]$/g, ''))
        .filter(v => v !== 'null' && v !== 'undefined');
      if (union.length > 1) fields.push({ name: f[1], type: 'enum', values: union });
      else if (union[0] === 'Date') fields.push({ name: f[1], type: 'date' });
      else if (union[0]?.endsWith('[]') && union[0] !== 'string[]')
        fields.push({ name: f[1], type: 'collection', target: union[0].slice(0, -2) });
      else if (t === 'number') fields.push({ name: f[1], type: 'number' });
      else if (t === 'boolean') fields.push({ name: f[1], type: 'boolean' });
      else if (t === 'string[]') fields.push({ name: f[1], type: 'collection' });
      else fields.push({ name: f[1], type: 'string' });
    }
    if (fields.length) entities.push({ name: m[1], fields });
  }
  return { entities, relations: [], actions: [], forbidden: [], overrides: [],
    invariants: [], verified: false };
}

/** Adapt into an existing tree non-destructively: existing files are never
 *  overwritten; a generated file that differs lands beside it as
 *  `<path>.mizan-new` and is reported as a conflict for Mohamed to merge.
 *  Greenfield is just emitProjectTree (no existing files). */
export function adaptProjectTree(existing: EmittedFile[] | Record<string, string>,
    ir: SystemIR, targets: TargetGenerator[] = TARGETS):
  { files: EmittedFile[]; added: string[]; kept: string[]; conflicts: string[] } {
  const have = new Map<string, string>(Array.isArray(existing)
    ? existing.map(f => [f.path, f.content]) : Object.entries(existing));
  const files: EmittedFile[] = [...have].map(([path, content]) => ({ path, content }));
  const added: string[] = [], kept: string[] = [], conflicts: string[] = [];
  for (const gen of emitProjectTree(ir, targets)) {
    const cur = have.get(gen.path);
    if (cur === undefined) { files.push(gen); added.push(gen.path); }
    else if (cur === gen.content) kept.push(gen.path);
    else { files.push({ path: `${gen.path}.mizan-new`, content: gen.content });
      conflicts.push(gen.path); }
  }
  return { files: files.sort((a, b) => a.path.localeCompare(b.path)), added, kept, conflicts };
}

export const TARGETS: TargetGenerator[] = [typescriptTarget, sqlTarget, prismaTarget, restTarget, openApiTarget, testsTarget];

/** Folder-structure mechanism: complete runnable project tree. */
export function emitProjectTree(ir: SystemIR, targets: TargetGenerator[] = TARGETS): EmittedFile[] {
  const files = targets.flatMap(t => t.generate(ir));
  files.push({ path: 'ir/spec.ir.json', content: JSON.stringify(ir, null, 2) + '\n' });
  files.push({ path: 'package.json', content: JSON.stringify({
    name: 'mizan-generated-system', private: true, type: 'module',
    scripts: { build: 'tsc', test: 'tsc && node --test dist/tests/' },
    devDependencies: { typescript: '^5', '@types/node': '^22' } }, null, 2) + '\n' });
  files.push({ path: 'tsconfig.json', content: JSON.stringify({
    compilerOptions: { target: 'ES2022', module: 'NodeNext', moduleResolution: 'NodeNext',
      strict: true, outDir: 'dist', rootDir: '.', types: ['node'] },
    include: ['domain', 'actions', 'policies', 'targets', 'tests'] }, null, 2) + '\n' });
  return files.sort((a, b) => a.path.localeCompare(b.path));
}


export interface AdaptedRepo { ir: SystemIR | null; audit: SpecAudit;
  files: EmittedFile[]; added: string[]; kept: string[]; conflicts: string[];
  ingested: string[]; prose: string; verified: false; error?: string;
  safety?: ReachabilityReport | null }

/** True existing-repo adapter: ingest the repo's own prisma/schema.prisma,
 *  openapi.json and/or TS interfaces into the Arabic IR, merge the new
 *  actions/rules spec on top, audit the merged system, and emit back
 *  respecting the repo's existing paths (prisma/schema.prisma stays
 *  prisma/schema.prisma) non-destructively — a differing generated file
 *  lands as `<path>.mizan-new`, never overwriting hand-written code.
 *  Ingested formats carry entities/relations/signatures only; the rules
 *  spec supplies preconditions/effects/forbidden/overrides (lossy boundary
 *  named, never invented). Never throws. */
export function adaptExistingRepo(
    existing: EmittedFile[] | Record<string, string>, rulesSpec: string): AdaptedRepo {
  const have = new Map<string, string>(Array.isArray(existing)
    ? existing.map(f => [f.path, f.content]) : Object.entries(existing));
  const ingested: string[] = [];
  const partials: SystemIR[] = [];
  const findPath = (pred: (p: string) => boolean) => [...have.keys()].find(pred);
  const prismaPath = findPath(p => p === 'prisma/schema.prisma' || p.endsWith('/schema.prisma'));
  if (prismaPath) { try { partials.push(ingestPrisma(have.get(prismaPath)!)); ingested.push(prismaPath); } catch { /* named below via audit if empty */ } }
  const openApiPath = findPath(p => p === 'openapi.json' || p.endsWith('/openapi.json'));
  if (openApiPath) { try { partials.push(ingestOpenApi(have.get(openApiPath)!)); ingested.push(openApiPath); } catch { /* malformed JSON: not ingested */ } }
  for (const [path, content] of have)
    if (path.endsWith('.ts') && /interface\s+[\p{L}\p{M}\p{N}_]+\s*\{/u.test(content) &&
        !/^(actions|targets|policies|tests)\//.test(path) && !path.endsWith('.test.ts')) {
      const part = ingestTypeScriptInterfaces(content);
      if (part.entities.length) { partials.push(part); ingested.push(path); }
    }
  // Merge ingested entities: same entity/field from several sources keeps
  // the richest field (enum values, bounds, relation target win).
  const richness = (f: SysField) => (f.values?.length ? 4 : 0) + (f.target ? 3 : 0) +
    (f.min !== undefined || f.max !== undefined ? 2 : 0) + (f.type !== 'string' ? 1 : 0);
  const entities = new Map<string, Map<string, SysField>>();
  const relations: SysRelation[] = [], ingestedActions: SysAction[] = [];
  for (const part of partials) {
    for (const e of part.entities) {
      if (!entities.has(e.name)) entities.set(e.name, new Map());
      for (const f of e.fields) {
        const cur = entities.get(e.name)!.get(f.name);
        if (!cur || richness(f) > richness(cur)) entities.get(e.name)!.set(f.name, f);
      }
    }
    for (const r of part.relations)
      if (!relations.some(x => x.from === r.from && x.field === r.field)) relations.push(r);
    for (const a of part.actions)
      if (!ingestedActions.some(x => x.name === a.name)) ingestedActions.push(a);
  }
  const serializeField = (f: SysField) => f.type === 'date'
    ? `${f.name}:date${f.dateMin && f.dateMax ? `[${f.dateMin}..${f.dateMax}]` : ''}`
    : f.type === 'string' && (f.pattern || f.minLen !== undefined)
      ? `${f.name}:string[${[f.minLen !== undefined && f.maxLen !== undefined ? `${f.minLen}..${f.maxLen}` : '',
          f.pattern ? `pattern:${f.pattern}` : ''].filter(Boolean).join(';')}]`
    : f.type === 'number'
    ? `${f.name}:number${f.min !== undefined && f.max !== undefined ? `[${f.min}..${f.max}]` : ''}`
    : f.type === 'enum' ? `${f.name}:enum[${(f.values ?? []).join(',')}]`
    : (f.type === 'ref' || f.type === 'collection') && f.target
      ? `${f.name}:${f.type}[${f.target}]` : `${f.name}:${f.type}`;
  const entityLines = [...entities].map(([name, fields]) =>
    `Entity ${name}: ${[...fields.values()].map(serializeField).join(', ')}`);
  let ir: SystemIR;
  try {
    // Rules spec may be actions/rules only: prepend ingested entities so
    // the structured parser sees the whole system. If the spec declares
    // its own entities, they merge over the ingested ones by name.
    const specHasEntity = /^\s*(Entity|كيان)\s+/imu.test(rulesSpec);
    ir = parseSystem(specHasEntity
      ? `${entityLines.join('\n')}\n${rulesSpec}` : `${entityLines.join('\n')}\n${rulesSpec}`);
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    return { ir: null, error, ingested, verified: false,
      files: [...have].map(([path, content]) => ({ path, content })),
      added: [], kept: [], conflicts: [],
      audit: { contradictions: [{ kind: 'unknown', rule: 'spec', detail: error }],
        missing: [], questions: [], verified: false },
      prose: `I ingested ${ingested.join(', ') || 'nothing'} but couldn't parse the rules spec — ${error}. Nothing was overwritten.` };
  }
  for (const r of relations)
    if (!ir.relations.some(x => x.from === r.from && x.field === r.field)) ir.relations.push(r);
  for (const a of ingestedActions)
    if (!ir.actions.some(x => x.name === a.name) && a.params.length) ir.actions.push(a);
  ir.invariants = deriveInvariants(ir.actions);
  const audit = auditSystem(ir);
  // Emit respecting existing repo paths, then adapt non-destructively.
  const remap = (path: string) =>
    path === 'targets/db/schema.prisma' && prismaPath ? prismaPath
    : path === 'targets/api/openapi.json' && openApiPath ? openApiPath : path;
  const generated = emitProjectTree(ir).map(f => ({ ...f, path: remap(f.path) }));
  const files: EmittedFile[] = [...have].map(([path, content]) => ({ path, content }));
  const added: string[] = [], kept: string[] = [], conflicts: string[] = [];
  for (const gen of generated) {
    const cur = have.get(gen.path);
    if (cur === undefined) { files.push(gen); added.push(gen.path); }
    else if (cur === gen.content) kept.push(gen.path);
    else { files.push({ path: `${gen.path}.mizan-new`, content: gen.content });
      conflicts.push(gen.path); }
  }
  const prose = audit.contradictions.length
    ? `Ingested ${ingested.join(', ') || 'no standard files'} into the IR and merged your rules, ` +
      `but found ${audit.contradictions.length} contradiction(s): ` +
      `${audit.contradictions.map(c => c.detail).join('; ')}. Nothing was overwritten; ` +
      `${conflicts.length} generated file(s) landed as .mizan-new for you to merge.`
    : `Ingested ${ingested.join(', ') || 'no standard files'} into the Arabic IR, merged your ` +
      `actions/rules on top, audited clean, and emitted ${added.length} new file(s) respecting ` +
      `your existing paths (${conflicts.length} conflict(s) as .mizan-new, nothing overwritten). ` +
      `Unverified until its tests pass — yours to verify.`;
  let safety: ReachabilityReport | null = null;
  try { if (ir) safety = proveReachability(ir); } catch { safety = null; }
  return { ir, audit, ingested, verified: false, prose, safety,
    files: files.sort((a, b) => a.path.localeCompare(b.path)), added, kept, conflicts };
}

export interface CompiledSystem { ir: SystemIR | null; audit: SpecAudit;
  files: EmittedFile[]; prose: string; verified: false; error?: string;
  safety: ReachabilityReport | null }
/** Full pipeline; never throws (malformed spec -> clean audit packet). */
export function compileSystem(text: string): CompiledSystem {
  let ir: SystemIR;
  try { ir = parseSystem(text); } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    return { ir: null, error, files: [], verified: false, safety: null,
      audit: { contradictions: [{ kind: 'unknown', rule: 'spec', detail: error }],
        missing: [], questions: [], verified: false },
      prose: `I couldn't parse that system spec — ${error}. Fix that line and I'll compile it; the audit detail is in the card.` };
  }
  const audit = auditSystem(ir);
  const files = emitProjectTree(ir);
  let safety: ReachabilityReport | null = null;
  try { safety = proveReachability(ir); } catch { safety = null; }
  const safetyNote = safety?.counterexample
    ? ` Reachability prover found a ${safety.counterexample.depth}-step ${safety.counterexample.kind} counterexample (${safety.counterexample.rule})` +
      `${safety.repair ? `; minimal guard repair: add precondition ${safety.repair.guard} to ${safety.repair.action}` : ''} — trace and Arabic certificate in the card.`
    : safety ? ` Reachability prover: no counterexample up to depth ${safety.provedSafeUpToDepth} (${safety.exploredStates} states explored).` : '';
  const prose = audit.contradictions.length
    ? `I found ${audit.contradictions.length} contradiction(s) in your system spec before generating — ` +
      `${audit.contradictions.map(c => c.detail).join('; ')}. The draft project tree is in the card; fix the spec and I'll recompile.`
    : `Compiled your ${ir.entities.map(e => e.name).join(' + ')} system into a ${files.length}-file project ` +
      `(TypeScript, SQL, Prisma, OpenAPI 3.1, REST routes, unit + workflow tests)` +
      `${ir.invariants.length ? `; derived invariant: ${ir.invariants[0].detail}` : ''}.` +
      (audit.questions.length ? ` One thing to check: ${audit.questions[0]}` : '') +
      ` The browsable tree is in the card — unverified until its tests pass, and yours to verify.` + safetyNote;
  return { ir, audit, files, prose, verified: false, safety };
}
