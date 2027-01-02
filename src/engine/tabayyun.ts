import { compileSoilClaims, normalizeSoilKey, TIER_RANK, weakestTier, type ProvenanceTier, type SoilAtom } from './soilIr';
import {
  parseQuantity, parseRational, mulRational, addRational, subRational, cmpRational, dimToString,
  rationalToString, type Rational,
} from './exactAlgebraSolver';

/**
 * Tabayyun (تَبَيُّن) — multi-source contradiction & source-verification
 * over canonical Arabic Root×Wazn SoilAtom IR. Pure algebra over atoms:
 * no domain templates, no invented citations (provenance is copied
 * verbatim from atoms), verified:false throughout — Mohamed verifies.
 *
 * Partition: مُحْكَم anchored consensus (independent sources, no
 * conflict) / مُتَشَابِه underspecified (missing scope/unit/anchor or
 * single-source) / تَعَارُض exact contradiction (+ الفُرْقَان minimal
 * distinguishing question per contradiction).
 */
export type TabayyunClass = 'MUHKAM' | 'MUTASHABIH' | 'TAARUD';
export interface TabayyunClaim {
  key: string; predicate: string; args: string[]; polarity: SoilAtom['polarity'];
  atoms: SoilAtom[]; sources: string[]; roots: string[]; wazn: string[];
  classification: TabayyunClass; reasons: string[]; verified: false;
}
export interface Furqan {
  questionEn: string; questionAr: string; checkEn: string; checkAr: string;
  weakestTier: ProvenanceTier | null; tiers: ProvenanceTier[];
  sources: string[]; // verbatim provenance only — never invented
  verified: false;
}
export interface TabayyunContradiction {
  kind: 'polarity' | 'antonym' | 'taxonomy' | 'state' | 'numeric' | 'temporal' | 'multihop';
  a: SoilAtom[]; b: SoilAtom[]; detail: string; chain?: string[];
  furqan: Furqan; verified: false;
}
export interface TabayyunReport {
  muhkam: TabayyunClaim[]; mutashabih: TabayyunClaim[]; taarud: TabayyunContradiction[];
  counts: { atoms: number; sources: number; muhkam: number; mutashabih: number; taarud: number };
  reportEn: string; reportAr: string; verified: false;
}

// ---------- canonicalisation (finite algebra, EN+AR surface) ----------
const PRED_ALIAS: Record<string, string> = {
  causes: 'causes', cause: 'causes', caused: 'causes', leads_to: 'causes', results_in: 'causes', produces: 'causes',
  'يسبب': 'causes', 'يؤدي': 'causes', 'ينتج': 'causes', 'سبب': 'causes',
  prevents: 'prevents', prevent: 'prevents', blocks: 'prevents', 'يمنع': 'prevents',
  increases: 'increases', increase: 'increases', raises: 'increases', 'يزيد': 'increases', 'يرفع': 'increases',
  decreases: 'decreases', decrease: 'decreases', lowers: 'decreases', reduces: 'decreases', 'ينقص': 'decreases', 'يخفض': 'decreases', 'يقلل': 'decreases',
  is_a: 'is_a', isa: 'is_a', type_of: 'is_a', kind_of: 'is_a', 'هو': 'is_a', 'هي': 'is_a', 'يعتبر': 'is_a', 'يعد': 'is_a',
  part_of: 'part_of', 'جزء_من': 'part_of', contains: 'contains', includes: 'contains', 'يحتوي': 'contains', 'يضم': 'contains',
  before: 'before', precedes: 'before', 'قبل': 'before', after: 'after', follows: 'after', 'بعد': 'after',
  equals: 'equals', equal: 'equals', 'يساوي': 'equals',
  located_in: 'located_in', 'يقع_في': 'located_in', 'في': 'located_in',
  depends_on: 'depends_on', requires: 'depends_on', 'يعتمد_على': 'depends_on',
};
const ANTONYM: Record<string, string> = { increases: 'decreases', decreases: 'increases', before: 'after', after: 'before', causes: 'prevents', prevents: 'causes' };
const STATE_PRED = new Set(['status', 'state', 'phase', 'mode', 'حالة', 'وضع', 'مرحلة']);
const VAGUE = new Set(['it', 'this', 'that', 'they', 'he', 'she', 'unknown', 'something', 'هذا', 'هذه', 'ذلك', 'تلك', 'هو', 'هي', 'هم', 'شيء']);
const VAGUE_PRED = new Set(['related_to', 'associated_with', 'linked_to', 'مرتبط', 'علاقة']);

/** Cross-lingual concept bridge: Arabic entity nouns that name the
 *  same concept as an English perception label canonicalise to that
 *  label, so a spec about البرج / الأبواب compares against perception
 *  atoms labelled tower / doors. Unmapped Arabic nouns stay Arabic —
 *  honestly separate, never guessed. This is a concept equivalence
 *  table, not an entity-extraction whitelist: extraction itself is
 *  structural grammar (craftBrainBridge.compileTextSpec). */
const ENTITY_BRIDGE: Record<string, string> = {
  'أبواب': 'doors', 'ابواب': 'doors', 'نوافذ': 'windows', 'أعمدة': 'columns',
  'اعمدة': 'columns', 'عناصر': 'items', 'برج': 'tower', 'مبنى': 'building',
  'رافعة': 'crane', 'جدار': 'wall', 'غرفة': 'room', 'نموذج': 'model',
  'مخطط': 'drawing', 'مجسم': 'solid', 'مشهد': 'scene', 'صورة': 'image',
  'فاتورة': 'invoice', 'جدول': 'table',
};
export function canonEntity(s: string): string {
  const stripped = normalizeSoilKey(s.replace(/[\u064b-\u0652]/g, ''))
    .split('_').map((w) => (w.startsWith('ال') && w.length > 3 ? w.slice(2) : w)).join('_');
  return ENTITY_BRIDGE[stripped] ?? stripped;
}
/** Shared cross-lingual entity match key (Arabic spec entity vs
 *  English perception label). */
export const entityMatchKey = canonEntity;
export function canonPredicate(p: string): string {
  const k = normalizeSoilKey(p.replace(/[\u064b-\u0652]/g, ''));
  return PRED_ALIAS[k] ?? PRED_ALIAS[p.trim()] ?? k;
}
interface Canon { pred: string; args: string[]; polarity: SoilAtom['polarity']; key: string }
function canon(a: SoilAtom): Canon {
  let pred = canonPredicate(a.predicate);
  let args = a.args.map(canonEntity);
  // inverse relations canonicalised to one direction
  if (pred === 'contains' && args.length >= 2) { pred = 'part_of'; args = [args[1], args[0], ...args.slice(2)]; }
  if (pred === 'after' && args.length >= 2) { pred = 'before'; args = [args[1], args[0], ...args.slice(2)]; }
  return { pred, args, polarity: a.polarity, key: `${pred}|${args.join(',')}` };
}

// ---------- units ----------
const UNITS: Record<string, { base: string; factor: number }> = {};
function unit(names: string[], base: string, factor: number) { for (const n of names) UNITS[n] = { base, factor }; }
unit(['km', 'kilometer', 'kilometers', 'kilometre', 'kilometres', 'كيلومتر', 'كم'], 'm', 1000);
unit(['m', 'meter', 'meters', 'metre', 'metres', 'متر', 'أمتار', 'امتار'], 'm', 1);
unit(['cm', 'centimeter', 'centimeters', 'سنتيمتر', 'سم'], 'm', 0.01);
unit(['mm', 'millimeter', 'millimeters', 'مليمتر'], 'm', 0.001);
unit(['mi', 'mile', 'miles', 'ميل'], 'm', 1609.344);
unit(['kg', 'kilogram', 'kilograms', 'كيلوغرام', 'كيلوجرام'], 'kg', 1);
unit(['g', 'gram', 'grams', 'غرام', 'جرام'], 'kg', 0.001);
unit(['t', 'ton', 'tons', 'tonne', 'tonnes', 'طن'], 'kg', 1000);
unit(['l', 'liter', 'liters', 'litre', 'litres', 'لتر'], 'l', 1);
unit(['ml', 'milliliter', 'milliliters', 'مليلتر'], 'l', 0.001);
unit(['s', 'sec', 'second', 'seconds', 'ثانية', 'ثوان'], 's', 1);
unit(['min', 'minute', 'minutes', 'دقيقة', 'دقائق'], 's', 60);
unit(['h', 'hr', 'hour', 'hours', 'ساعة', 'ساعات'], 's', 3600);
unit(['day', 'days', 'يوم', 'أيام', 'ايام'], 's', 86400);
unit(['year', 'years', 'سنة', 'سنوات', 'عام'], 's', 31557600);
unit(['%', 'percent', 'بالمئة', 'بالمائة'], '%', 1);
// Area -> m^2, volume -> m^3 (exact solver already covers m^2/cm2/mm^3
// surface forms; these cover Arabic compound names it lacks).
unit(['m^2', 'm2', 'متر_مربع', 'متر مربع'], 'm^2', 1);
unit(['cm^2', 'cm2', 'سم2', 'سم^2'], 'm^2', 0.0001);
unit(['mm^2', 'mm2', 'مم2', 'مم^2'], 'm^2', 0.000001);
unit(['m^3', 'm3', 'متر_مكعب', 'متر مكعب'], 'm^3', 1);
unit(['cm^3', 'cm3', 'سم3', 'سم^3'], 'm^3', 0.000001);
unit(['mm^3', 'mm3', 'مم3', 'مم^3'], 'm^3', 0.000000001);
// Discrete counts: exact BigInt equality, never % tolerance.
unit(['count', 'pcs', 'unit', 'units', 'ea', 'each', 'عدد', 'قطعة', 'قطع'], 'count', 1);
// Uncalibrated perception units stay their own dimension: a px/pt
// measurement against a metric spec is a dimension mismatch, never
// silently coerced into metres.
unit(['px', 'pixel', 'pixels', 'بكسل'], 'px', 1);
unit(['pt', 'point', 'points'], 'pt', 1);
unit(['deg', 'degree', 'degrees', 'درجة', 'درجات'], 'deg', 1);
// Structural sim units: stress/force keep their own dimension so a
// MPa spec never coerces against a length or a bare ratio.
unit(['mpa', 'megapascal', 'megapascals'], 'mpa', 1);
unit(['pa', 'pascal', 'pascals'], 'mpa', 0.000001);
unit(['n', 'newton', 'newtons', 'نيوتن'], 'n', 1);
unit(['kn', 'kilonewton', 'kilonewtons'], 'n', 1000);
/** Exact unit normalisation via exactAlgebraSolver.parseQuantity:
 *  compound/volume units share one dimension algebra, so
 *  2000 L == 2 m^3 and 36 km/h == 10 m/s exactly (BigInt rational,
 *  no float factor table). The legacy table is only a fallback for
 *  surface names the exact lexicon lacks (e.g. عام), with its base
 *  translated into the same dimension string. */
export function normalizeUnitExact(value: number, unitName: string):
    { rational: Rational; base: string; currencyCode?: string } | null {
  const rawUnit = unitName.trim().replace(/\.$/, '');
  if (!rawUnit) return null;
  // Arabic compound area/volume names -> exact-solver surface forms.
  const unit = rawUnit
    .replace(/^متر[_\s]مربع$/, 'm^2').replace(/^متر[_\s]مكعب$/, 'm^3')
    .replace(/^سم2$/, 'cm^2').replace(/^مم2$/, 'mm^2')
    .replace(/^سم3$/, 'cm^3').replace(/^مم3$/, 'mm^3');
  try {
    const q = parseQuantity(`${value} ${unit}`);
    return { rational: q.value, base: dimToString(q.dim),
      ...(q.currencyCode ? { currencyCode: q.currencyCode } : {}) };
  } catch { /* fall through to legacy surface table */ }
  const u = UNITS[unit.toLowerCase()];
  if (!u) return null;
  const base = u.base === 'l' ? 'm^3' : u.base === '%' ? 'dimensionless' : u.base;
  const factor = u.base === 'l' ? parseRational('1/1000') : parseRational(String(u.factor));
  return { rational: mulRational(parseRational(String(value)), factor), base };
}
export function normalizeUnitValue(value: number, unitName: string): { value: number; base: string } | null {
  const n = normalizeUnitExact(value, unitName);
  return n ? { value: Number(n.rational.num) / Number(n.rational.den), base: n.base } : null;
}

const DIMENSION_KIND: Array<[RegExp, string, string]> = [
  [/(area|مساحة)/, 'm^2', 'area'],
  [/(count|doors|windows|columns|items|qty|quantity|عدد|أبواب|نوافذ|أعمدة|كمية)/, 'count', 'count'],
  [/(length|diameter|span|height|distance|width|depth|radius|طول|قطر|عرض|ارتفاع|مسافة|عمق|محيط)/, 'm', 'length'],
  [/(mass|weight|وزن|كتلة)/, 'kg', 'mass'],
  [/(duration|elapsed|مدة)/, 's', 'time'],
  [/(volume|حجم)/, 'm^3', 'volume'],
];
export function expectedDimension(entity: string, attrName: string): { base: string; kind: string } | null {
  const hay = `${entity} ${attrName}`;
  for (const [re, base, kind] of DIMENSION_KIND) if (re.test(hay)) return { base, kind };
  return null;
}

function furqan(kind: TabayyunContradiction['kind'], a: SoilAtom[], b: SoilAtom[], detail: string): Furqan {
  const all = [...a, ...b];
  const sources = [...new Set(all.map((x) => x.provenance.source))];
  const tiers = [...new Set(all.map((x) => x.provenance.tier))].sort((x, y) => TIER_RANK[x] - TIER_RANK[y]);
  const subj = canon(a[0]).args[0]?.replace(/_/g, ' ') ?? 'the subject';
  const q: Record<string, [string, string]> = {
    numeric: [`What is the measured value for ${subj}, in one stated unit, from a primary measurement?`,
      `مَا الْقِيمَةُ الْمَقِيسَةُ لِـ${subj} بِوَحْدَةٍ وَاحِدَةٍ مُصَرَّحٍ بِهَا مِنْ قِيَاسٍ أَوَّلِيٍّ؟`],
    temporal: [`Which event came first in dated records: ${detail}?`,
      `أَيُّ الْحَدَثَيْنِ وَقَعَ أَوَّلًا فِي السِّجِلَّاتِ الْمُؤَرَّخَةِ؟`],
    taxonomy: [`Under one stated classification scheme, what class does ${subj} belong to?`,
      `وَفْقَ نِظَامِ تَصْنِيفٍ وَاحِدٍ مُصَرَّحٍ بِهِ، إِلَى أَيِّ صِنْفٍ يَنْتَمِي ${subj}؟`],
    state: [`What is the state of ${subj} at one stated time?`,
      `مَا حَالَةُ ${subj} فِي وَقْتٍ وَاحِدٍ مُصَرَّحٍ بِهِ؟`],
  };
  const [questionEn, questionAr] = q[kind] ?? [
    `Does ${detail} hold, under one stated scope and time?`,
    `هَلْ يَثْبُتُ هَذَا الْحُكْمُ ضِمْنَ نِطَاقٍ وَوَقْتٍ مُصَرَّحٍ بِهِمَا؟`];
  return {
    questionEn, questionAr,
    checkEn: `Settle by checking that single fact against the cited sources (${sources.join('; ') || 'no source recorded'}); weakest premise tier ${weakestTier(all) ?? 'none'} governs — no source beyond those cited is claimed.`,
    checkAr: `يُحْسَمُ بِالتَّحَقُّقِ مِنْ هَذِهِ الْحَقِيقَةِ الْوَاحِدَةِ فِي الْمَصَادِرِ الْمَذْكُورَةِ فَقَطْ، وَأَضْعَفُ طَبَقَةِ إِسْنَادٍ هِيَ الْحَاكِمَةُ، وَلَا يُدَّعَى مَصْدَرٌ غَيْرُهَا.`,
    weakestTier: weakestTier(all), tiers, sources, verified: false,
  };
}

export function analyzeTabayyun(atoms: readonly SoilAtom[]): TabayyunReport {
  const normClaim = (x: string) => x.toLowerCase().replace(/[^a-z0-9\u0621-\u064a]+/g, ' ').trim();
  const structuredKeys = new Set(atoms.filter((a) => !a.id.startsWith('CLAUSE-'))
    .map((a) => `${a.provenance.source}|${normClaim(a.provenance.claim)}`));
  const list = atoms.filter((a) => !(a.id.startsWith('CLAUSE-') &&
    structuredKeys.has(`${a.provenance.source}|${normClaim(a.provenance.claim)}`)));
  const canons = list.map(canon);
  const contradictions: TabayyunContradiction[] = [];
  const conflicted = new Set<number>();
  const add = (kind: TabayyunContradiction['kind'], ia: number[], ib: number[], detail: string, chain?: string[]) => {
    const sig = `${kind}|${[...ia].sort().join(',')}|${[...ib].sort().join(',')}`;
    if (contradictions.some((c) => (c as unknown as { sig?: string }).sig === sig)) return;
    [...ia, ...ib].forEach((i) => conflicted.add(i));
    const c: TabayyunContradiction = { kind, a: ia.map((i) => list[i]), b: ib.map((i) => list[i]), detail, chain, furqan: furqan(kind, ia.map((i) => list[i]), ib.map((i) => list[i]), detail), verified: false };
    (c as unknown as { sig: string }).sig = sig;
    contradictions.push(c);
  };

  // group identical canonical claims
  const groups = new Map<string, number[]>();
  canons.forEach((c, i) => groups.set(c.key, [...(groups.get(c.key) ?? []), i]));

  // 1 polarity + antonym
  for (const idxs of groups.values()) {
    const pos = idxs.filter((i) => canons[i].polarity === 'POSITIVE');
    const neg = idxs.filter((i) => canons[i].polarity === 'NEGATIVE');
    if (pos.length && neg.length) add('polarity', pos, neg, `${canons[pos[0]].pred}(${canons[pos[0]].args.join(', ')}) asserted and denied`);
  }
  list.forEach((a, i) => {
    const ant = ANTONYM[canons[i].pred]; if (!ant || canons[i].polarity !== 'POSITIVE') return;
    const j = canons.findIndex((c, k) => k > i && c.pred === ant && c.args.join(',') === canons[i].args.join(',') && c.polarity === 'POSITIVE');
    if (j >= 0) add(canons[i].pred === 'before' || ant === 'before' ? 'temporal' : 'antonym', [i], [j],
      `${canons[i].pred} vs ${ant} on (${canons[i].args.join(', ')})`);
  });

  // 2 taxonomy / state: same subject, different object, with disjointness evidence
  const isA = canons.map((c, i) => ({ c, i })).filter(({ c }) => c.pred === 'is_a' && c.polarity === 'POSITIVE' && c.args.length >= 2);
  const parents = new Map<string, Set<string>>();
  isA.forEach(({ c }) => parents.set(c.args[0], new Set([...(parents.get(c.args[0]) ?? []), c.args[1]])));
  const ancestor = (x: string, y: string, seen = new Set<string>()): boolean =>
    x === y || (!seen.has(x) && (seen.add(x), [...(parents.get(x) ?? [])].some((p) => ancestor(p, y, seen))));
  for (let x = 0; x < isA.length; x++) for (let y = x + 1; y < isA.length; y++) {
    const A = isA[x].c, B = isA[y].c;
    if (A.args[0] !== B.args[0] || A.args[1] === B.args[1]) continue;
    const siblings = [...(parents.get(A.args[1]) ?? [])].some((p) => parents.get(B.args[1])?.has(p));
    const negDisjoint = canons.some((c) => c.pred === 'is_a' && c.polarity === 'NEGATIVE' &&
      ((c.args[0] === A.args[1] && c.args[1] === B.args[1]) || (c.args[0] === B.args[1] && c.args[1] === A.args[1])));
    if ((siblings || negDisjoint) && !ancestor(A.args[1], B.args[1]) && !ancestor(B.args[1], A.args[1]))
      add('taxonomy', [isA[x].i], [isA[y].i], `${A.args[0]} is_a ${A.args[1]} vs is_a ${B.args[1]} (disjoint classes)`);
  }
  list.forEach((a, i) => {
    if (!STATE_PRED.has(canons[i].pred) || canons[i].polarity !== 'POSITIVE' || canons[i].args.length < 2) return;
    const j = canons.findIndex((c, k) => k > i && c.pred === canons[i].pred && c.args[0] === canons[i].args[0] && c.args[1] !== canons[i].args[1] && c.polarity === 'POSITIVE');
    if (j >= 0) add('state', [i], [j], `${canons[i].args[0]} ${canons[i].pred}=${canons[i].args[1]} vs ${canons[j].args[1]}`);
  });

  // 3 numeric intervals (unit-normalised) + temporal date/year values
  const numeric = list.map((a, i) => ({ a, i })).filter(({ a }) => a.attr && Number.isFinite(a.attr.value));
  for (let x = 0; x < numeric.length; x++) for (let y = x + 1; y < numeric.length; y++) {
    const A = numeric[x], B = numeric[y];
    const entA = canons[A.i].args[0], entB = canons[B.i].args[0];
    const nameA = canonEntity(A.a.attr!.name), nameB = canonEntity(B.a.attr!.name);
    if (entA !== entB || nameA !== nameB) continue;
    const na = normalizeUnitExact(A.a.attr!.value, A.a.attr!.unit);
    const nb = normalizeUnitExact(B.a.attr!.value, B.a.attr!.unit);
    if ((na && nb && (na.base !== nb.base || na.currencyCode !== nb.currencyCode)) ||
        (!A.a.attr!.unit !== !B.a.attr!.unit)) {
      add('numeric', [A.i], [B.i],
        `${entA}.${nameA}: incompatible unit dimensions ${A.a.attr!.value} ${A.a.attr!.unit || '(unitless)'} vs ${B.a.attr!.value} ${B.a.attr!.unit || '(unitless)'}` +
        (na && nb ? ` (${na.base} vs ${nb.base})` : ' (unitless vs stated unit)'));
      continue;
    }
    // Exact rational comparison. Three regimes, in order:
    //  1. discrete count / exactDiscrete with σ=0: exact BigInt
    //     equality — 100 vs 101 doors is TAARUD, never 1%-forgiven.
    //  2. either side carries uncertainty σ>0: exact rational interval
    //     overlap |vA−vB| <= σA+σB (both converted to base units).
    //  3. legacy continuous atoms without uncertainty: 1% tolerance.
    // 2000 L vs 2 m^3 is equality, never a float-factor near-miss.
    let differs: boolean; let normText = '';
    const sigA = Math.abs(A.a.attr!.uncertainty ?? 0);
    const sigB = Math.abs(B.a.attr!.uncertainty ?? 0);
    const unitless = !A.a.attr!.unit && !B.a.attr!.unit;
    const ea = na ?? (unitless
      ? { rational: parseRational(String(A.a.attr!.value)), base: '' } : null);
    const eb = nb ?? (unitless
      ? { rational: parseRational(String(B.a.attr!.value)), base: '' } : null);
    if (ea && eb) {
      const diffRaw = subRational(ea.rational, eb.rational);
      const diff = diffRaw.num < 0n ? { num: -diffRaw.num, den: diffRaw.den } : diffRaw;
      const discrete = (ea.base === 'count' || A.a.attr!.exactDiscrete || B.a.attr!.exactDiscrete)
        && sigA === 0 && sigB === 0;
      if (discrete) {
        differs = diff.num !== 0n;
        normText = ` (exact discrete count: ${rationalToString(ea.rational)} vs ${rationalToString(eb.rational)} ${ea.base || 'count'}, delta ${rationalToString(diff)})`;
      } else if (sigA > 0 || sigB > 0) {
        const sA = A.a.attr!.unit
          ? normalizeUnitExact(sigA, A.a.attr!.unit)?.rational ?? parseRational(String(sigA))
          : parseRational(String(sigA));
        const sB = B.a.attr!.unit
          ? normalizeUnitExact(sigB, B.a.attr!.unit)?.rational ?? parseRational(String(sigB))
          : parseRational(String(sigB));
        const tol = addRational(sA, sB);
        differs = cmpRational(diff, tol) > 0;
        const gap = differs ? subRational(diff, tol) : { num: 0n, den: 1n };
        normText = ` (exact intervals [${rationalToString(subRational(ea.rational, sA))}, ${rationalToString(addRational(ea.rational, sA))}] vs [${rationalToString(subRational(eb.rational, sB))}, ${rationalToString(addRational(eb.rational, sB))}] ${ea.base}; |Δ| ${rationalToString(diff)} vs σA+σB ${rationalToString(tol)}${differs ? `, exact gap ${rationalToString(gap)}` : ', overlap'})`;
      } else {
        const mag = cmpRational(
          ea.rational.num < 0n ? { num: -ea.rational.num, den: ea.rational.den } : ea.rational,
          eb.rational.num < 0n ? { num: -eb.rational.num, den: eb.rational.den } : eb.rational) >= 0
          ? ea.rational : eb.rational;
        const magAbs = mag.num < 0n ? { num: -mag.num, den: mag.den } : mag;
        differs = cmpRational(diff, { num: magAbs.num, den: magAbs.den * 100n }) > 0
          && diff.num !== 0n;
        normText = ` (normalised ${rationalToString(ea.rational)} vs ${rationalToString(eb.rational)} ${ea.base})`;
      }
    } else {
      const va = A.a.attr!.value, vb = B.a.attr!.value;
      differs = Math.abs(va - vb) > Math.max(0.01 * Math.max(Math.abs(va), Math.abs(vb)), 1e-9);
    }
    if (differs) {
      // Temporal kind ONLY for genuine date/time claims: a date-named
      // attribute with no unit or a time unit. A numeric/unit
      // mismatch (2000 L vs 3 m^3) is numeric, never temporal —
      // a 4-digit quantity is not a calendar year.
      const unitBase = na?.base ?? nb?.base;
      const temporal = /date|year|time|تاريخ|سنة|عام/.test(nameA) &&
        (!unitBase || unitBase === 's');
      add(temporal ? 'temporal' : 'numeric', [A.i], [B.i],
        `${entA}.${nameA}: ${A.a.attr!.value} ${A.a.attr!.unit} vs ${B.a.attr!.value} ${B.a.attr!.unit}` + normText);
    }
  }

  // 4 multi-hop: transitive closure (causes/is_a/part_of/before) vs denial
  for (const pred of ['causes', 'is_a', 'part_of', 'before']) {
    const edges = canons.map((c, i) => ({ c, i })).filter(({ c }) => c.pred === pred && c.polarity === 'POSITIVE' && c.args.length >= 2);
    const adj = new Map<string, Array<{ to: string; i: number }>>();
    edges.forEach(({ c, i }) => adj.set(c.args[0], [...(adj.get(c.args[0]) ?? []), { to: c.args[1], i }]));
    const reach = (from: string, to: string): number[] | null => {
      const q: Array<{ node: string; path: number[] }> = [{ node: from, path: [] }];
      const seen = new Set([from]);
      while (q.length) {
        const cur = q.shift()!;
        for (const e of adj.get(cur.node) ?? []) {
          const path = [...cur.path, e.i];
          if (e.to === to && path.length >= 2) return path;
          if (!seen.has(e.to)) { seen.add(e.to); q.push({ node: e.to, path }); }
        }
      }
      return null;
    };
    canons.forEach((c, i) => {
      if (c.pred !== pred || c.polarity !== 'NEGATIVE' || c.args.length < 2) return;
      const path = reach(c.args[0], c.args[1]);
      if (path) add(pred === 'before' ? 'temporal' : 'multihop', path, [i],
        `${pred} chain ${c.args[0]} -> ${c.args[1]} (${path.length} hops) vs denial`,
        path.map((k) => `${canons[k].args[0]} -${pred}-> ${canons[k].args[1]}`));
    });
  }

  // 5 strict-order cycles: before/part_of directed cycle = contradiction
  for (const pred of ['before', 'part_of']) {
    const edges = canons.map((c, i) => ({ c, i })).filter(({ c }) => c.pred === pred && c.polarity === 'POSITIVE' && c.args.length >= 2);
    const adj = new Map<string, Array<{ to: string; i: number }>>();
    edges.forEach(({ c, i }) => adj.set(c.args[0], [...(adj.get(c.args[0]) ?? []), { to: c.args[1], i }]));
    const seenCycles = new Set<string>();
    for (const start of adj.keys()) {
      const stack: Array<{ node: string; path: number[]; nodes: string[] }> = [{ node: start, path: [], nodes: [start] }];
      while (stack.length) {
        const cur = stack.pop()!;
        for (const e of adj.get(cur.node) ?? []) {
          if (e.to === start && cur.path.length + 1 >= 2) {
            const cyc = [...cur.path, e.i];
            const sig = [...cyc].sort((x, y) => x - y).join(',');
            if (!seenCycles.has(sig)) {
              seenCycles.add(sig);
              const nodes = [...cur.nodes, start];
              add(pred === 'before' ? 'temporal' : 'multihop', cyc.slice(0, -1), [cyc[cyc.length - 1]],
                `${pred} cycle: ${nodes.join(' -> ')}`,
                cyc.map((k) => `${canons[k].args[0]} -${pred}-> ${canons[k].args[1]}`));
            }
          } else if (!cur.nodes.includes(e.to) && cur.path.length < 8) {
            stack.push({ node: e.to, path: [...cur.path, e.i], nodes: [...cur.nodes, e.to] });
          }
        }
      }
    }
  }

  // partition remaining claims
  const muhkam: TabayyunClaim[] = []; const mutashabih: TabayyunClaim[] = [];
  for (const [key, idxs] of groups) {
    const live = idxs.filter((i) => !conflicted.has(i));
    if (!live.length) continue;
    const c = canons[live[0]];
    const sources = [...new Set(live.map((i) => list[i].provenance.source).filter(Boolean))];
    const reasons: string[] = [];
    if (c.args.some((a) => VAGUE.has(a) || !a)) reasons.push('missing scope: vague/unresolved argument');
    if (VAGUE_PRED.has(c.pred)) reasons.push('underspecified predicate: relation kind unstated');
    const attrAtoms = live.filter((i) => list[i].attr);
    if (attrAtoms.some((i) => !list[i].attr!.unit)) reasons.push('numeric value without unit');
    if (attrAtoms.some((i) => list[i].attr!.unit && !normalizeUnitValue(1, list[i].attr!.unit) && !/^(count|عدد)$/.test(canonEntity(list[i].attr!.name))))
      reasons.push(`unrecognised unit: ${attrAtoms.map((i) => list[i].attr!.unit).join(', ')}`);
    for (const i of attrAtoms) {
      const exp = expectedDimension(c.args[0] ?? '', canonEntity(list[i].attr!.name));
      const got = list[i].attr!.unit ? normalizeUnitValue(1, list[i].attr!.unit) : null;
      if (exp && got && got.base !== exp.base)
        reasons.push(`dimension mismatch: ${exp.kind} quantity measured in ${list[i].attr!.unit} (${got.base}), expected ${exp.base}`);
    }
    const claimText = live.map((i) => list[i].provenance.claim).join(' ');
    if (/\b(current|currently|now|today|latest)\b|حاليا|حالياً|الآن|اليوم/.test(claimText) && !/\d{4}/.test(claimText))
      reasons.push('temporal anchor missing for time-sensitive claim');
    if (c.pred === 'causes' && c.args.length < 2) reasons.push('causal anchor missing: effect unstated');
    if (sources.length < 2) reasons.push('single-source: no independent corroboration');
    const claim: TabayyunClaim = {
      key, predicate: c.pred, args: c.args, polarity: c.polarity,
      atoms: live.map((i) => list[i]), sources,
      roots: [...new Set(live.map((i) => list[i].root))], wazn: [...new Set(live.map((i) => list[i].wazn))],
      classification: reasons.length ? 'MUTASHABIH' : 'MUHKAM', reasons, verified: false,
    };
    (reasons.length ? mutashabih : muhkam).push(claim);
  }

  const sourcesAll = new Set(list.map((a) => a.provenance.source).filter(Boolean));
  const line = (c: TabayyunClaim) => `${c.predicate}(${c.args.join(', ')}) [${c.roots.join('/')}] ← ${c.sources.join('; ')}`;
  return {
    muhkam, mutashabih, taarud: contradictions,
    counts: { atoms: list.length, sources: sourcesAll.size, muhkam: muhkam.length, mutashabih: mutashabih.length, taarud: contradictions.length },
    reportEn: `Tabayyun (unverified): ${muhkam.length} anchored consensus, ${mutashabih.length} underspecified, ${contradictions.length} contradiction(s) across ${sourcesAll.size} source(s).` +
      contradictions.map((c) => `\nTAARUD ${c.kind}: ${c.detail}. Furqan: ${c.furqan.questionEn}`).join('') +
      muhkam.map((c) => `\nMUHKAM: ${line(c)}`).join('') +
      mutashabih.map((c) => `\nMUTASHABIH: ${line(c)} — ${c.reasons.join('; ')}`).join(''),
    reportAr: `التَّبَيُّنُ (غَيْرُ مُتَحَقَّقٍ): مُحْكَمٌ ${muhkam.length}، مُتَشَابِهٌ ${mutashabih.length}، تَعَارُضٌ ${contradictions.length}، مِنْ ${sourcesAll.size} مَصْدَرٍ.` +
      contradictions.map((c) => `\nتَعَارُضٌ: ${c.detail}. الْفُرْقَانُ: ${c.furqan.questionAr}`).join(''),
    verified: false,
  };
}

/** Multi-source entry: compile each source separately so provenance
 *  stays exact per source, then partition. Never invents a source. */
export function analyzeTabayyunSources(
  sources: readonly { source: string; text: string; tier?: ProvenanceTier }[],
): TabayyunReport {
  const atoms = sources.flatMap((s) => compileSoilClaims(
    s.text.split(/(?<=[.!؟])\s+|\n+/).map((x) => x.trim()).filter(Boolean), s.source, s.tier ?? 'WEB_PROSE'));
  return analyzeTabayyun(atoms);
}
export const tabayyun = analyzeTabayyun;
