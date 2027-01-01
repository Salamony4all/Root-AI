/**
 * Exact deep-chain rational, dimensional & temporal-interval solver.
 *
 * Pure mathematical algebra over the Arabic Root×Wazn IR: quantities are
 * (Rational, DimVector) pairs, equations are linear forms over exact
 * BigInt rationals, inequalities/temporal constraints propagate as exact
 * intervals to a fixed point. Zero floating point anywhere in the core:
 * decimals are parsed as exact fractions (1.5 = 3/2), conversions use exact
 * rational factors, and division by zero / dimension mismatch HALT
 * deterministically instead of coercing silently.
 *
 * Honesty contract: every result carries `verified: false`. The algebra
 * derives; Mohamed verifies. A contradiction is reported, never smoothed.
 */

// ---------------------------------------------------------------- rationals

export interface Rational { num: bigint; den: bigint }

export class ExactHalt extends Error {
  readonly halt = true;
  constructor(message: string) { super(message); this.name = 'ExactHalt'; }
}

const absB = (x: bigint): bigint => (x < 0n ? -x : x);
export function gcd(a: bigint, b: bigint): bigint {
  a = absB(a); b = absB(b);
  while (b !== 0n) { const t = a % b; a = b; b = t; }
  return a;
}

export function rational(num: bigint | number, den: bigint | number = 1n): Rational {
  let n = BigInt(num); let d = BigInt(den);
  if (d === 0n) throw new ExactHalt('division by zero: rational with denominator 0 (HALT)');
  if (d < 0n) { n = -n; d = -d; }
  if (n === 0n) return { num: 0n, den: 1n };
  const g = gcd(n, d);
  return { num: n / g, den: d / g };
}

export const R_ZERO: Rational = { num: 0n, den: 1n };
export const R_ONE: Rational = { num: 1n, den: 1n };

const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';
export function normalizeNumerals(s: string): string {
  return s
    .replace(/[٠-٩]/g, (c) => String(AR_DIGITS.indexOf(c)))
    .replace(/[۰-۹]/g, (c) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(c)))
    .replace(/٫/g, '.')
    .replace(/٬/g, '')
    .replace(/٪/g, '%')
    .replace(/−/g, '-');
}

/** Arabic fraction words (ʿilm al-farāʾiḍ shares included) as exact rationals. */
export const ARABIC_FRACTIONS: Record<string, Rational> = {
  'النصف': rational(1n, 2n), 'نصف': rational(1n, 2n),
  'الثلث': rational(1n, 3n), 'ثلث': rational(1n, 3n),
  'الثلثان': rational(2n, 3n), 'ثلثان': rational(2n, 3n), 'الثلثين': rational(2n, 3n),
  'الربع': rational(1n, 4n), 'ربع': rational(1n, 4n),
  'الخمس': rational(1n, 5n), 'خمس': rational(1n, 5n),
  'السدس': rational(1n, 6n), 'سدس': rational(1n, 6n),
  'السبع': rational(1n, 7n), 'الثمن': rational(1n, 8n), 'ثمن': rational(1n, 8n),
  'التسع': rational(1n, 9n), 'العشر': rational(1n, 10n), 'عشر': rational(1n, 10n),
  'الكامل': rational(1n), 'الكل': rational(1n),
};

export function parseRational(input: string | number | bigint): Rational {
  if (typeof input === 'bigint') return rational(input);
  if (typeof input === 'number') {
    if (!Number.isFinite(input)) throw new ExactHalt(`non-finite number ${input} (HALT)`);
    return parseRational(String(input));
  }
  let s = normalizeNumerals(input.trim());
  if (ARABIC_FRACTIONS[s]) return ARABIC_FRACTIONS[s];
  let pct = false;
  if (s.endsWith('%')) { pct = true; s = s.slice(0, -1).trim(); }
  // mixed number "1 1/2"
  const mixed = s.match(/^(-?\d+)\s+(\d+)\s*\/\s*(\d+)$/);
  let r: Rational;
  if (mixed) {
    const whole = BigInt(mixed[1]);
    const frac = rational(BigInt(mixed[2]), BigInt(mixed[3]));
    r = whole < 0n ? subRational(rational(whole), frac) : addRational(rational(whole), frac);
  } else if (/^-?\d+\s*\/\s*-?\d+$/.test(s)) {
    const [a, b] = s.split('/').map((x) => BigInt(x.trim()));
    r = rational(a, b);
  } else if (/^-?\d+$/.test(s)) {
    r = rational(BigInt(s));
  } else if (/^-?(?:\d+\.\d*|\.\d+)$/.test(s)) {
    const neg = s.startsWith('-');
    const [ip, fp = ''] = s.replace('-', '').split('.');
    const den = 10n ** BigInt(fp.length);
    r = rational(BigInt(ip || '0') * den + BigInt(fp || '0'), den);
    if (neg) r = negRational(r);
  } else if (/^-?\d+(?:\.\d+)?[eE]-?\d+$/.test(s)) {
    const [mant, expS] = s.split(/[eE]/);
    const exp = BigInt(expS);
    const base = parseRational(mant);
    r = exp >= 0n ? mulRational(base, rational(10n ** exp)) : divRational(base, rational(10n ** -exp));
  } else {
    throw new ExactHalt(`unparseable exact number: "${input}" (HALT)`);
  }
  return pct ? divRational(r, rational(100n)) : r;
}

export const negRational = (a: Rational): Rational => ({ num: -a.num, den: a.den });
export const addRational = (a: Rational, b: Rational): Rational =>
  rational(a.num * b.den + b.num * a.den, a.den * b.den);
export const subRational = (a: Rational, b: Rational): Rational =>
  rational(a.num * b.den - b.num * a.den, a.den * b.den);
export const mulRational = (a: Rational, b: Rational): Rational =>
  rational(a.num * b.num, a.den * b.den);
export function divRational(a: Rational, b: Rational): Rational {
  if (b.num === 0n) throw new ExactHalt('division by zero (HALT)');
  return rational(a.num * b.den, a.den * b.num);
}
export const cmpRational = (a: Rational, b: Rational): number => {
  const l = a.num * b.den; const r = b.num * a.den;
  return l < r ? -1 : l > r ? 1 : 0;
};
export const eqRational = (a: Rational, b: Rational): boolean => a.num === b.num && a.den === b.den;
export const isZeroRational = (a: Rational): boolean => a.num === 0n;
// short aliases
export const rAdd = addRational; export const rSub = subRational;
export const rMul = mulRational; export const rDiv = divRational;
export const rCmp = cmpRational; export const rEq = eqRational; export const rNeg = negRational;

export function rationalToString(r: Rational): string {
  return r.den === 1n ? `${r.num}` : `${r.num}/${r.den}`;
}
export const formatRational = rationalToString;

/** Exact decimal expansion when it terminates; otherwise null (never rounded). */
export function rationalToExactDecimal(r: Rational): string | null {
  let d = r.den;
  while (d % 2n === 0n) d /= 2n;
  while (d % 5n === 0n) d /= 5n;
  if (d !== 1n) return null;
  const neg = r.num < 0n;
  let n = absB(r.num);
  const ip = n / r.den; let rem = n % r.den;
  if (rem === 0n) return `${neg ? '-' : ''}${ip}`;
  let digits = '';
  while (rem !== 0n && digits.length < 60) {
    rem *= 10n;
    digits += `${rem / r.den}`;
    rem %= r.den;
  }
  return `${neg ? '-' : ''}${ip}.${digits}`;
}

// ---------------------------------------------------------------- dimensions

/** [M, L, T, V, Cur] — mass, length, time, volume, currency exponents. */
export type DimVector = readonly [number, number, number, number, number];
export const DIMLESS: DimVector = [0, 0, 0, 0, 0];
export const dimEq = (a: DimVector, b: DimVector): boolean => a.every((v, i) => v === b[i]);
export const dimAdd = (a: DimVector, b: DimVector): DimVector =>
  [a[0] + b[0], a[1] + b[1], a[2] + b[2], a[3] + b[3], a[4] + b[4]] as const;
export const dimSub = (a: DimVector, b: DimVector): DimVector =>
  [a[0] - b[0], a[1] - b[1], a[2] - b[2], a[3] - b[3], a[4] - b[4]] as const;
export const dimScale = (a: DimVector, k: number): DimVector =>
  [a[0] * k, a[1] * k, a[2] * k, a[3] * k, a[4] * k] as const;

/** Canonicalise L^3 as volume V (so m^3 and litres share one dimension). */
export function canonicalDim(d: DimVector): DimVector {
  if (d[1] === 3 && d[3] === 0) return [d[0], 0, d[2], 1, d[4]] as const;
  if (d[1] === -3 && d[3] === 0) return [d[0], 0, d[2], -1, d[4]] as const;
  return d;
}

const DIM_NAMES: Array<[string, string]> = [
  ['kg', 'كجم'], ['m', 'م'], ['s', 'ث'], ['L', 'لتر'], ['cur', 'عملة'],
];
export function dimToString(d: DimVector): string {
  const parts: string[] = [];
  d.forEach((e, i) => {
    if (e === 0) return;
    parts.push(e === 1 ? DIM_NAMES[i][0] : `${DIM_NAMES[i][0]}^${e}`);
  });
  return parts.length ? parts.join('·') : 'dimensionless';
}
export function dimToArabic(d: DimVector): string {
  const parts: string[] = [];
  d.forEach((e, i) => {
    if (e === 0) return;
    parts.push(e === 1 ? DIM_NAMES[i][1] : `${DIM_NAMES[i][1]}^${e}`);
  });
  return parts.length ? parts.join('·') : 'بلا بُعد';
}

export interface UnitDef { dim: DimVector; /** exact factor to base units */ factor: Rational; canonical: string }

const U = (dim: DimVector, num: bigint, den: bigint = 1n): [DimVector, Rational] => [dim, rational(num, den)];
const M1: DimVector = [1, 0, 0, 0, 0]; const L1: DimVector = [0, 1, 0, 0, 0];
const T1: DimVector = [0, 0, 1, 0, 0]; const V1: DimVector = [0, 0, 0, 1, 0];
const C1: DimVector = [0, 0, 0, 0, 1];

/** Unit lexicon: symbol/word -> (dimension, exact factor to base). Closed
 *  physical/financial unit algebra, not domain templates. */
const UNITS: Record<string, [DimVector, Rational]> = {
  // mass (base kg)
  kg: U(M1, 1n), kilogram: U(M1, 1n), kilograms: U(M1, 1n), 'كجم': U(M1, 1n), 'كيلوغرام': U(M1, 1n), 'كيلو': U(M1, 1n),
  g: U(M1, 1n, 1000n), gram: U(M1, 1n, 1000n), grams: U(M1, 1n, 1000n), 'غرام': U(M1, 1n, 1000n), 'جرام': U(M1, 1n, 1000n), 'غ': U(M1, 1n, 1000n),
  mg: U(M1, 1n, 1000000n), 'ملغ': U(M1, 1n, 1000000n),
  t: U(M1, 1000n), tonne: U(M1, 1000n), tonnes: U(M1, 1000n), ton: U(M1, 1000n), 'طن': U(M1, 1000n),
  lb: U(M1, 45359237n, 100000000n), 'رطل': U(M1, 45359237n, 100000000n),
  // length (base m)
  m: U(L1, 1n), meter: U(L1, 1n), meters: U(L1, 1n), metre: U(L1, 1n), metres: U(L1, 1n), 'متر': U(L1, 1n), 'أمتار': U(L1, 1n), 'م': U(L1, 1n),
  km: U(L1, 1000n), kilometer: U(L1, 1000n), kilometers: U(L1, 1000n), kilometre: U(L1, 1000n), kilometres: U(L1, 1000n), 'كم': U(L1, 1000n), 'كيلومتر': U(L1, 1000n),
  cm: U(L1, 1n, 100n), centimeter: U(L1, 1n, 100n), centimeters: U(L1, 1n, 100n), 'سم': U(L1, 1n, 100n), 'سنتيمتر': U(L1, 1n, 100n),
  mm: U(L1, 1n, 1000n), millimeter: U(L1, 1n, 1000n), millimeters: U(L1, 1n, 1000n), 'مم': U(L1, 1n, 1000n), 'مليمتر': U(L1, 1n, 1000n),
  mi: U(L1, 1609344n, 1000n), mile: U(L1, 1609344n, 1000n), miles: U(L1, 1609344n, 1000n), 'ميل': U(L1, 1609344n, 1000n),
  ft: U(L1, 3048n, 10000n), foot: U(L1, 3048n, 10000n), feet: U(L1, 3048n, 10000n), 'قدم': U(L1, 3048n, 10000n),
  in: U(L1, 254n, 10000n), inch: U(L1, 254n, 10000n), inches: U(L1, 254n, 10000n), 'بوصة': U(L1, 254n, 10000n),
  yd: U(L1, 9144n, 10000n), yard: U(L1, 9144n, 10000n), yards: U(L1, 9144n, 10000n),
  // time (base s)
  s: U(T1, 1n), sec: U(T1, 1n), second: U(T1, 1n), seconds: U(T1, 1n), 'ث': U(T1, 1n), 'ثانية': U(T1, 1n), 'ثوان': U(T1, 1n), 'ثواني': U(T1, 1n),
  min: U(T1, 60n), minute: U(T1, 60n), minutes: U(T1, 60n), 'دقيقة': U(T1, 60n), 'دقائق': U(T1, 60n), 'د': U(T1, 60n),
  h: U(T1, 3600n), hr: U(T1, 3600n), hour: U(T1, 3600n), hours: U(T1, 3600n), 'ساعة': U(T1, 3600n), 'ساعات': U(T1, 3600n),
  day: U(T1, 86400n), days: U(T1, 86400n), 'يوم': U(T1, 86400n), 'أيام': U(T1, 86400n),
  week: U(T1, 604800n), weeks: U(T1, 604800n), 'أسبوع': U(T1, 604800n), 'أسابيع': U(T1, 604800n),
  year: U(T1, 31536000n), years: U(T1, 31536000n), 'سنة': U(T1, 31536000n), 'سنوات': U(T1, 31536000n),
  // volume (base L)
  l: U(V1, 1n), liter: U(V1, 1n), liters: U(V1, 1n), litre: U(V1, 1n), litres: U(V1, 1n), 'لتر': U(V1, 1n), 'لترات': U(V1, 1n),
  ml: U(V1, 1n, 1000n), milliliter: U(V1, 1n, 1000n), milliliters: U(V1, 1n, 1000n), 'مل': U(V1, 1n, 1000n), 'مليلتر': U(V1, 1n, 1000n),
  // currency (base: one currency unit; distinct currencies are not converted)
  usd: U(C1, 1n), dollar: U(C1, 1n), dollars: U(C1, 1n), '$': U(C1, 1n), 'دولار': U(C1, 1n),
  eur: U(C1, 1n), euro: U(C1, 1n), euros: U(C1, 1n), 'يورو': U(C1, 1n),
  omr: U(C1, 1n), rial: U(C1, 1n), rials: U(C1, 1n), 'ريال': U(C1, 1n),
  sar: U(C1, 1n), aed: U(C1, 1n), 'درهم': U(C1, 1n), 'دينار': U(C1, 1n),
  // dimensionless markers
  '%': U(DIMLESS, 1n, 100n), percent: U(DIMLESS, 1n, 100n), 'بالمئة': U(DIMLESS, 1n, 100n),
};

const SUPERSCRIPTS: Record<string, string> = { '²': '2', '³': '3', '⁻': '-', '¹': '1', '⁰': '0' };

/** Parse a (possibly compound) unit: km/h, m/s, m^2, L/min, kg/m^3,
 *  كم/ساعة, م/ث, كجم/م3, m², km·h^-1. Returns null when unknown. */
export function parseUnit(raw: string): UnitDef | null {
  let s = normalizeNumerals(raw.trim())
    .replace(/[²³¹⁰⁻]/g, (c) => `^${SUPERSCRIPTS[c]}`)
    .replace(/\s+/g, '');
  if (!s) return null;
  // tokenise into factors separated by * · or / (division flips exponents)
  const tokens = s.split(/([*/·])/).filter(Boolean);
  let dim: DimVector = DIMLESS;
  let factor: Rational = R_ONE;
  let sign = 1;
  let expectFactor = true;
  for (const tok of tokens) {
    if (tok === '*' || tok === '·') { if (expectFactor) return null; expectFactor = true; continue; }
    if (tok === '/') { if (expectFactor) return null; sign = -1; expectFactor = true; continue; }
    if (!expectFactor) return null;
    const m = tok.match(/^(.+?)(?:\^(-?\d+)|(\d+))?$/);
    if (!m) return null;
    let base = m[1];
    let exp = m[2] !== undefined ? parseInt(m[2], 10) : 1;
    // trailing digit exponent only when the stem is a known unit (م3, m3)
    if (m[2] === undefined && m[3] !== undefined) {
      if (UNITS[base.toLowerCase()] || UNITS[base]) exp = parseInt(m[3], 10);
      else { base = tok; exp = 1; }
    }
    const def = UNITS[base] ?? UNITS[base.toLowerCase()];
    if (!def) return null;
    const e = sign * exp;
    dim = dimAdd(dim, dimScale(def[0], e));
    let f = R_ONE;
    for (let i = 0; i < Math.abs(e); i++) f = mulRational(f, def[1]);
    factor = e >= 0 ? mulRational(factor, f) : divRational(factor, f);
    expectFactor = false;
    // after a denominator factor, a following * returns to numerator
    // (sign stays -1 across further / factors, standard left-assoc)
  }
  if (expectFactor) return null;
  return { dim: canonicalDim(dim), factor, canonical: raw.trim() };
}

export const isUnitToken = (s: string): boolean => parseUnit(s) !== null;

// ---------------------------------------------------------------- quantities

export interface Quantity { value: Rational; dim: DimVector; unit?: string }

export function quantity(value: Rational, dim: DimVector = DIMLESS, unit?: string): Quantity {
  return { value, dim: canonicalDim(dim), unit };
}

/** Parse "90 km/h", "٩٠ كم/ساعة", "1/3", "2.5 kg", "50%". Value is stored
 *  in base units; `unit` remembers the surface unit for display. */
export function parseQuantity(raw: string): Quantity {
  const s = normalizeNumerals(raw.trim());
  const m = s.match(/^(-?(?:\d+\s+\d+\s*\/\s*\d+|\d+\s*\/\s*\d+|\d+(?:\.\d+)?|\.\d+))\s*(%|[\p{L}$][\p{L}\p{N}$]*(?:\s*[/·*]\s*[\p{L}$][\p{L}\p{N}$]*(?:\^-?\d+)?|\^-?\d+|[²³])*)?$/u);
  if (m) {
    const v = parseRational(m[1]);
    if (!m[2]) return quantity(v);
    const u = parseUnit(m[2]);
    if (!u) throw new ExactHalt(`unknown unit "${m[2]}" (HALT)`);
    return quantity(mulRational(v, u.factor), u.dim, m[2].trim());
  }
  if (ARABIC_FRACTIONS[s]) return quantity(ARABIC_FRACTIONS[s]);
  throw new ExactHalt(`unparseable quantity: "${raw}" (HALT)`);
}

function assertSameDim(a: Quantity, b: Quantity, op: string): void {
  if (!dimEq(a.dim, b.dim)) {
    throw new ExactHalt(
      `dimension mismatch in ${op}: ${dimToString(a.dim)} vs ${dimToString(b.dim)} — illegal, no silent coercion (HALT)`);
  }
}
export function addQuantity(a: Quantity, b: Quantity): Quantity {
  assertSameDim(a, b, 'addition');
  return quantity(addRational(a.value, b.value), a.dim, a.unit ?? b.unit);
}
export function subQuantity(a: Quantity, b: Quantity): Quantity {
  assertSameDim(a, b, 'subtraction');
  return quantity(subRational(a.value, b.value), a.dim, a.unit ?? b.unit);
}
export function mulQuantity(a: Quantity, b: Quantity): Quantity {
  return quantity(mulRational(a.value, b.value), dimAdd(a.dim, b.dim));
}
export function divQuantity(a: Quantity, b: Quantity): Quantity {
  if (isZeroRational(b.value)) throw new ExactHalt('division by zero quantity (HALT)');
  return quantity(divRational(a.value, b.value), dimSub(a.dim, b.dim));
}
export function cmpQuantity(a: Quantity, b: Quantity): number {
  assertSameDim(a, b, 'comparison');
  return cmpRational(a.value, b.value);
}
/** Non-throwing variants: { ok:false, halt } instead of ExactHalt. */
export function tryQuantityOp<T>(fn: () => T): { ok: true; value: T } | { ok: false; halt: string } {
  try { return { ok: true, value: fn() }; }
  catch (e) { return { ok: false, halt: e instanceof Error ? e.message : String(e) }; }
}

/** Exact conversion to a target unit; HALTs on dimension mismatch. */
export function convertQuantity(q: Quantity, targetUnit: string): Quantity {
  const u = parseUnit(targetUnit);
  if (!u) throw new ExactHalt(`unknown target unit "${targetUnit}" (HALT)`);
  if (!dimEq(q.dim, u.dim)) {
    throw new ExactHalt(
      `cannot convert ${dimToString(q.dim)} to ${targetUnit} (${dimToString(u.dim)}) (HALT)`);
  }
  return { value: q.value, dim: q.dim, unit: targetUnit.trim() };
}

/** Value of q expressed in its display unit (or base units). */
export function quantityInUnit(q: Quantity): Rational {
  if (!q.unit) return q.value;
  const u = parseUnit(q.unit);
  return u ? divRational(q.value, u.factor) : q.value;
}

export function quantityToString(q: Quantity): string {
  const v = rationalToString(quantityInUnit(q));
  if (q.unit) return `${v} ${q.unit}`;
  const d = dimToString(q.dim);
  return d === 'dimensionless' ? v : `${v} ${d}`;
}

// ------------------------------------------------------- linear expressions
// A linear form: sum(coeff_i * var_i) + constant(Quantity). Coefficients are
// exact rationals; the constant carries the dimension. Multiplication of two
// variable-bearing forms is non-linear and HALTs (named, never approximated).

export interface LinearForm {
  coeffs: Map<string, Rational>;
  constant: Quantity;
}

const formConst = (q: Quantity): LinearForm => ({ coeffs: new Map(), constant: q });
const formVar = (name: string): LinearForm => ({
  coeffs: new Map([[name, R_ONE]]), constant: quantity(R_ZERO),
});
function formAdd(a: LinearForm, b: LinearForm, sign: 1 | -1): LinearForm {
  const coeffs = new Map(a.coeffs);
  for (const [v, c] of b.coeffs) {
    const next = addRational(coeffs.get(v) ?? R_ZERO, sign === 1 ? c : negRational(c));
    if (isZeroRational(next)) coeffs.delete(v); else coeffs.set(v, next);
  }
  // constants: zero adopts the other's dimension; nonzero must match
  let constant: Quantity;
  if (isZeroRational(a.constant.value)) {
    constant = sign === 1 ? b.constant : quantity(negRational(b.constant.value), b.constant.dim, b.constant.unit);
  } else if (isZeroRational(b.constant.value)) {
    constant = a.constant;
  } else {
    constant = sign === 1 ? addQuantity(a.constant, b.constant) : subQuantity(a.constant, b.constant);
  }
  return { coeffs, constant };
}
function formScale(a: LinearForm, k: Rational): LinearForm {
  const coeffs = new Map<string, Rational>();
  for (const [v, c] of a.coeffs) {
    const next = mulRational(c, k);
    if (!isZeroRational(next)) coeffs.set(v, next);
  }
  return { coeffs, constant: quantity(mulRational(a.constant.value, k), a.constant.dim, a.constant.unit) };
}
function formMul(a: LinearForm, b: LinearForm): LinearForm {
  const aConst = a.coeffs.size === 0; const bConst = b.coeffs.size === 0;
  if (aConst && bConst) return formConst(mulQuantity(a.constant, b.constant));
  if (aConst) {
    if (!dimEq(a.constant.dim, DIMLESS)) {
      // quantity * variable: variable inherits dimension via scaling only
      // when dimensionless coefficient; a dimensional factor is kept as a
      // scaled form only if the variable side is a bare variable.
      throw new ExactHalt('dimensional quantity times variable expression is non-linear here (HALT)');
    }
    return formScale(b, a.constant.value);
  }
  if (bConst) {
    if (!dimEq(b.constant.dim, DIMLESS)) {
      throw new ExactHalt('variable expression times dimensional quantity is non-linear here (HALT)');
    }
    return formScale(a, b.constant.value);
  }
  throw new ExactHalt('non-linear product of two variable expressions (HALT)');
}
function formDiv(a: LinearForm, b: LinearForm): LinearForm {
  if (b.coeffs.size !== 0) throw new ExactHalt('division by a variable expression is non-linear here (HALT)');
  if (isZeroRational(b.constant.value)) throw new ExactHalt('division by zero (HALT)');
  if (a.coeffs.size === 0) return formConst(divQuantity(a.constant, b.constant));
  if (!dimEq(b.constant.dim, DIMLESS)) {
    throw new ExactHalt('variable expression divided by dimensional quantity is non-linear here (HALT)');
  }
  return formScale(a, divRational(R_ONE, b.constant.value));
}

interface Tok { kind: 'num' | 'ident' | 'op' | 'unit'; text: string }

function tokenizeExpr(raw: string): Tok[] {
  const s = normalizeNumerals(raw);
  const toks: Tok[] = [];
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (/\s/.test(c)) { i++; continue; }
    if ('+-*/()^'.includes(c)) { toks.push({ kind: 'op', text: c }); i++; continue; }
    const num = s.slice(i).match(/^(?:\d+(?:\.\d+)?|\.\d+)/);
    if (num) { toks.push({ kind: 'num', text: num[0] }); i += num[0].length; continue; }
    if (c === '%') { toks.push({ kind: 'unit', text: '%' }); i++; continue; }
    const id = s.slice(i).match(/^[\p{L}_$][\p{L}\p{M}\p{N}_$]*/u);
    if (id) { toks.push({ kind: 'ident', text: id[0] }); i += id[0].length; continue; }
    throw new ExactHalt(`unexpected character "${c}" in expression "${raw}" (HALT)`);
  }
  return toks;
}

/** Try to read a compound unit starting at toks[pos] (ident ([/·*] ident[^e])*).
 *  Returns the unit text and next position, or null. Greedy but backtracks:
 *  only consumes while the whole compound stays a known unit. */
function readUnit(toks: Tok[], pos: number): { text: string; next: number } | null {
  if (pos >= toks.length) return null;
  if (toks[pos].kind === 'unit') return { text: toks[pos].text, next: pos + 1 };
  if (toks[pos].kind !== 'ident') return null;
  let best: { text: string; next: number } | null = null;
  let text = '';
  let p = pos;
  // first factor, optional ^exp or superscript digit glued (m3 / م3 handled in parseUnit via ident text)
  const readFactor = (q: number): { text: string; next: number } | null => {
    if (q >= toks.length || toks[q].kind !== 'ident') return null;
    let t = toks[q].text; let n = q + 1;
    if (toks[n]?.text === '^') {
      // ^ is not tokenised as op; handled below via raw check — unreachable
    }
    return { text: t, next: n };
  };
  let f = readFactor(p);
  if (!f) return null;
  text = f.text; p = f.next;
  if (parseUnit(text)) best = { text, next: p };
  while (p < toks.length && (toks[p].text === '/' || toks[p].text === '*')) {
    const op = toks[p].text;
    const nf = readFactor(p + 1);
    if (!nf) break;
    const cand = `${text}${op}${nf.text}`;
    if (!parseUnit(cand)) break;
    text = cand; p = nf.next; best = { text, next: p };
  }
  return best;
}

class ExprParser {
  private pos = 0;
  constructor(private toks: Tok[], private raw: string) {}
  parse(): LinearForm {
    const f = this.expr();
    if (this.pos < this.toks.length) {
      throw new ExactHalt(`trailing tokens in expression "${this.raw}" (HALT)`);
    }
    return f;
  }
  private peek(): Tok | undefined { return this.toks[this.pos]; }
  private expr(): LinearForm {
    let left = this.term();
    for (;;) {
      const t = this.peek();
      if (t?.text === '+') { this.pos++; left = formAdd(left, this.term(), 1); }
      else if (t?.text === '-') { this.pos++; left = formAdd(left, this.term(), -1); }
      else return left;
    }
  }
  private term(): LinearForm {
    let left = this.factor();
    for (;;) {
      const t = this.peek();
      if (t?.text === '*') { this.pos++; left = formMul(left, this.factor()); }
      else if (t?.text === '/') {
        // a '/' may belong to a compound unit already consumed in factor();
        // here it is genuine division
        this.pos++; left = formDiv(left, this.factor());
      } else if (t?.text === '^') {
        throw new ExactHalt('non-linear power in linear expression (HALT)');
      } else if (t && (t.kind === 'ident' || t.kind === 'num' || t.text === '(')) {
        // implicit multiplication: 2x, 2(x+1), x y is rejected by formMul if both vars
        left = formMul(left, this.factor());
      } else return left;
    }
  }
  private factor(): LinearForm {
    const t = this.peek();
    if (!t) throw new ExactHalt(`unexpected end of expression "${this.raw}" (HALT)`);
    if (t.text === '-') { this.pos++; return formScale(this.factor(), rational(-1n)); }
    if (t.text === '+') { this.pos++; return this.factor(); }
    if (t.text === '(') {
      this.pos++;
      const f = this.expr();
      if (this.peek()?.text !== ')') throw new ExactHalt(`missing ) in "${this.raw}" (HALT)`);
      this.pos++;
      return f;
    }
    if (t.kind === 'num') {
      this.pos++;
      const v = parseRational(t.text);
      const u = readUnit(this.toks, this.pos);
      if (u) {
        this.pos = u.next;
        const def = parseUnit(u.text)!;
        return formConst(quantity(mulRational(v, def.factor), def.dim, u.text));
      }
      return formConst(quantity(v));
    }
    if (t.kind === 'ident') {
      if (ARABIC_FRACTIONS[t.text]) { this.pos++; return formConst(quantity(ARABIC_FRACTIONS[t.text])); }
      this.pos++;
      return formVar(t.text);
    }
    throw new ExactHalt(`unexpected token "${t.text}" in "${this.raw}" (HALT)`);
  }
}

export function parseLinearExpression(raw: string): LinearForm {
  // ^ exponents in units (m^2): fold into ident text before tokenising
  const folded = raw
    .replace(/([\p{L}]+)\^(-?\d+)/gu, (m, stem: string, e: string) => (parseUnit(stem) ? `${stem}${e}` : m))
    .replace(/([\p{L}])([²³])/gu, (m, stem: string, sup: string) => (parseUnit(stem) ? `${stem}${SUPERSCRIPTS[sup]}` : `${stem}^${SUPERSCRIPTS[sup]}`));
  return new ExprParser(tokenizeExpr(folded), raw).parse();
}

// ------------------------------------------------------------------- solver

export interface ExactTraceStep {
  step: number;
  en: string;
  ar: string;
  root: string;
  wazn: string;
}

export interface ExactValue {
  /** exact rational in base units, "num/den" */
  rational: string;
  /** exact decimal when it terminates, else null */
  decimal: string | null;
  dim: DimVector;
  unit: string | null;
  /** display string, in `unit` when present */
  quantity: string;
}

export interface ExactInterval {
  lo: string | null;
  hi: string | null;
  dim: DimVector;
  unit: string | null;
}

export type ExactStatus = 'SOLVED' | 'CONTRADICTION' | 'HALT' | 'UNDERDETERMINED';

export interface ExactSolveResult {
  status: ExactStatus;
  ok: boolean;
  values: Record<string, ExactValue>;
  intervals: Record<string, ExactInterval>;
  contradictions: string[];
  unresolved: string[];
  trace: ExactTraceStep[];
  prose: string;
  proseAr: string;
  verified: false;
}

export interface ExactSystemInput {
  equations?: string[];
  constraints?: string[];
  /** proportional allocation: total split among names by exact ratios */
  allocate?: { total: string; names: string[]; ratios: Array<string | number> };
  /** declared shares (farāʾiḍ / proportional): name -> fraction; sum checked */
  shares?: Record<string, string | number>;
  query?: string;
}

interface Ineq { form: LinearForm; op: '>=' | '<=' | '>' | '<'; raw: string }

const ROOT_TAG: Record<string, [string, string]> = {
  solve: ['ح-س-ب', 'فِعال'], add: ['ج-م-ع', 'فَعْل'], sub: ['ط-ر-ح', 'فَعْل'],
  mul: ['ض-ر-ب', 'فَعْل'], div: ['ق-س-م', 'فِعْلَة'], ratio: ['ن-س-ب', 'فِعْلَة'],
  time: ['ز-م-ن', 'فَعَل'], contra: ['ن-ق-ض', 'تَفاعُل'], unit: ['و-ح-د', 'تَفْعِيل'],
  share: ['ف-ر-ض', 'فَرائِض'],
};

class Tracer {
  steps: ExactTraceStep[] = [];
  add(kind: keyof typeof ROOT_TAG, en: string, ar: string): void {
    const [root, wazn] = ROOT_TAG[kind];
    this.steps.push({ step: this.steps.length + 1, en, ar, root, wazn });
  }
}

const IDENT_RE = /^[\p{L}_$][\p{L}\p{N}_$]*$/u;

function splitStatements(text: string): string[] {
  return text
    .split(/[\n;؛]+/)
    .map((s) => s.trim().replace(/[.?؟]+$/, '').trim())
    .filter(Boolean);
}

/** Temporal surface -> inequality statement string, or null.
 *  "A before B by >= 2 hours" / "A after B by 3 days" / Arabic قبل/بعد. */
function temporalToInequality(stmt: string): string | null {
  const s = normalizeNumerals(stmt);
  let m = s.match(/^([\p{L}_$][\p{L}\p{N}_$]*)\s+(?:happens?\s+|occurs?\s+|starts?\s+|ends?\s+)?(before|after)\s+([\p{L}_$][\p{L}\p{N}_$]*)(?:\s+by\s*(>=|<=|>|<|=)?\s*(.+))?$/iu);
  if (m) {
    const [, a, rel, b, op, amt] = m;
    if (!amt) return rel === 'before' ? `${b} - ${a} > 0 s` : `${a} - ${b} > 0 s`;
    const o = op ?? '=';
    if (o === '=') return rel === 'before' ? `${b} = ${a} + ${amt}` : `${a} = ${b} + ${amt}`;
    return rel === 'before' ? `${b} - ${a} ${o} ${amt}` : `${a} - ${b} ${o} ${amt}`;
  }
  m = s.match(/^([\p{L}_$][\p{L}\p{N}_$]*)\s+(?:يحدث\s+|يقع\s+|يبدأ\s+|ينتهي\s+)?(قبل|بعد)\s+([\p{L}_$][\p{L}\p{N}_$]*)(?:\s+بـ?\s*(>=|<=|>|<|=)?\s*(.+))?$/u);
  if (m) {
    const [, a, rel, b, op, amt] = m;
    if (!amt) return rel === 'قبل' ? `${b} - ${a} > 0 s` : `${a} - ${b} > 0 s`;
    const o = op ?? '=';
    if (o === '=') return rel === 'قبل' ? `${b} = ${a} + ${amt}` : `${a} = ${b} + ${amt}`;
    return rel === 'قبل' ? `${b} - ${a} ${o} ${amt}` : `${a} - ${b} ${o} ${amt}`;
  }
  // "A starts at 2 h" / "A ends at 5 h" / Arabic يبدأ/ينتهي عند
  m = s.match(/^([\p{L}_$][\p{L}\p{N}_$]*)\s+(starts?|ends?|begins?)\s+(?:at\s+)?(.+)$/iu);
  if (m) return `${m[1]}_${/end/i.test(m[2]) ? 'end' : 'start'} = ${m[3]}`;
  m = s.match(/^([\p{L}_$][\p{L}\p{N}_$]*)\s+(يبدأ|ينتهي)\s+(?:عند\s+|في\s+)?(.+)$/u);
  if (m) return `${m[1]}_${m[2] === 'ينتهي' ? 'end' : 'start'} = ${m[3]}`;
  // interval literal "A: [0 h, 5 h]" / "A = [0, 5] hours"
  m = s.match(/^([\p{L}_$][\p{L}\p{N}_$]*)\s*[:=]\s*\[\s*([^,\]]+?)\s*,\s*([^\]]+?)\s*\]\s*(.*)$/u);
  if (m) {
    const unit = m[4].trim();
    const lo = /[\p{L}%]/u.test(m[2]) ? m[2] : `${m[2]} ${unit}`.trim();
    const hi = /[\p{L}%]/u.test(m[3]) ? m[3] : `${m[3]} ${unit}`.trim();
    return `${m[1]}_start = ${lo}; ${m[1]}_end = ${hi}; ${m[1]}_end >= ${m[1]}_start`;
  }
  return null;
}

/** Allocation surface -> equations, or null.
 *  "allocate 1200 among a:b:c = 1:2:3", "divide 90 km in ratio 1:2 among a, b",
 *  Arabic "اقسم ٩٠ على a:b بنسبة ١:٢". */
function allocationToEquations(stmt: string, tracer: Tracer): string[] | null {
  const s = normalizeNumerals(stmt);
  const ratioNums = (t: string): Rational[] | null => {
    const parts = t.split(':').map((x) => x.trim()).filter(Boolean);
    if (parts.length < 2) return null;
    try { return parts.map((p) => parseRational(p)); } catch { return null; }
  };
  const build = (total: string, names: string[], ratios: Rational[]): string[] => {
    const sum = ratios.reduce(addRational, R_ZERO);
    if (isZeroRational(sum)) throw new ExactHalt('allocation ratios sum to zero (HALT)');
    tracer.add('ratio',
      `Proportional allocation of ${total} by ratios ${ratios.map(rationalToString).join(':')} (sum ${rationalToString(sum)}).`,
      `توزيع تناسبي لـ ${total} بنسب ${ratios.map(rationalToString).join(':')} (المجموع ${rationalToString(sum)}).`);
    return names.map((n, i) => `${n} = (${total}) * ${rationalToString(divRational(ratios[i], sum))}`);
  };
  let m = s.match(/^(?:allocate|divide|split|distribute|share)\s+(.+?)\s+(?:among|between|to)\s+([\p{L}_$][\p{L}\p{N}_$]*(?:\s*[:،,]\s*[\p{L}_$][\p{L}\p{N}_$]*)+)\s*(?:=|in\s+(?:the\s+)?ratio|by\s+ratio|:)?\s*([\d\s:./]+)$/iu);
  if (m) {
    const names = m[2].split(/\s*[:،,]\s*/).filter(Boolean);
    const ratios = ratioNums(m[3]);
    if (ratios && names.length === ratios.length) return build(m[1], names, ratios);
  }
  m = s.match(/^(?:allocate|divide|split|distribute|share)\s+(.+?)\s+in\s+(?:the\s+)?ratio\s+([\d\s:./]+?)\s+(?:among|between|to)\s+(.+)$/iu);
  if (m) {
    const names = m[3].split(/\s*(?:[:،,]|\band\b)\s*/).filter((x) => IDENT_RE.test(x));
    const ratios = ratioNums(m[2]);
    if (ratios && names.length === ratios.length) return build(m[1], names, ratios);
  }
  m = s.match(/^(?:اقسم|وزع|وزّع|قسّم)\s+(.+?)\s+على\s+(.+?)\s+بنسبة\s+([\d\s:./]+)$/u);
  if (m) {
    const names = m[2].split(/\s*(?:[:،,]|\sو\s)\s*/).filter((x) => IDENT_RE.test(x));
    const ratios = ratioNums(m[3]);
    if (ratios && names.length === ratios.length) return build(m[1], names, ratios);
  }
  return null;
}

interface ParsedSystem {
  equations: Array<{ form: LinearForm; raw: string }>;
  nonlinear: Array<{ lhs: string; rhs: string; raw: string }>;
  inequalities: Ineq[];
  queryVars: string[];
  declaredShares: boolean;
}

function parseStatements(statements: string[], tracer: Tracer): ParsedSystem {
  const equations: ParsedSystem['equations'] = [];
  const nonlinear: ParsedSystem['nonlinear'] = [];
  const inequalities: Ineq[] = [];
  const queryVars: string[] = [];
  let declaredShares = false;
  const queue = [...statements];
  while (queue.length) {
    const stmt = queue.shift()!;
    if (/share|farā|faraid|inherit|حصص|فرائض|ميراث|نصيب/i.test(stmt)) declaredShares = true;
    const shareHead = stmt.match(/^(?:shares?|حصص|فرائض|ميراث)\s*[:：]\s*(.+)$/iu);
    if (shareHead) { declaredShares = true; queue.unshift(shareHead[1]); continue; }
    const alloc = allocationToEquations(stmt, tracer);
    if (alloc) { queue.unshift(...alloc); continue; }
    const temporal = temporalToInequality(stmt);
    if (temporal) { queue.unshift(...splitStatements(temporal)); continue; }
    const q = stmt.match(/^(?:find|solve\s+for|what\s+is|compute|احسب|أوجد|ما\s+(?:قيمة|هو|هي))\s+(.+)$/iu);
    if (q) {
      const target = q[1].trim();
      if (IDENT_RE.test(target)) { queryVars.push(target); continue; }
      // "what is <expr>" -> anonymous result variable
      queue.unshift(`result = ${target}`);
      queryVars.push('result');
      continue;
    }
    if (/^[\p{L}_$][\p{L}\p{N}_$]*\s*=\s*\?$/u.test(stmt)) {
      queryVars.push(stmt.split('=')[0].trim());
      continue;
    }
    const ineq = stmt.match(/^(.+?)\s*(>=|<=|>|<|≥|≤)\s*(.+)$/);
    if (ineq) {
      const op = ({ '≥': '>=', '≤': '<=' } as Record<string, string>)[ineq[2]] ?? ineq[2];
      const form = formAdd(parseLinearExpression(ineq[1]), parseLinearExpression(ineq[3]), -1);
      inequalities.push({ form, op: op as Ineq['op'], raw: stmt });
      continue;
    }
    const eq = stmt.match(/^(.+?)\s*==?\s*(.+)$/);
    if (eq) {
      try {
        const form = formAdd(parseLinearExpression(eq[1]), parseLinearExpression(eq[2]), -1);
        equations.push({ form, raw: stmt });
      } catch (e) {
        // non-linear monomial (v = e / t, a = x * y): defer until its
        // variables are determined by the linear core, then evaluate exactly
        if (e instanceof ExactHalt && /non-linear/.test(e.message) && IDENT_RE.test(eq[1].trim())) {
          nonlinear.push({ lhs: eq[1].trim(), rhs: eq[2].trim(), raw: stmt });
        } else throw e;
      }
      continue;
    }
    // bare expression statement -> result
    queue.unshift(`result = ${stmt}`);
    queryVars.push('result');
  }
  return { equations, nonlinear, inequalities, queryVars, declaredShares };
}

function solveParsed(parsed: ParsedSystem, tracer: Tracer): ExactSolveResult {
  const contradictions: string[] = [];
  const vars = new Set<string>();
  for (const e of parsed.equations) for (const v of e.form.coeffs.keys()) vars.add(v);
  for (const i of parsed.inequalities) for (const v of i.form.coeffs.keys()) vars.add(v);
  for (const n of parsed.nonlinear) {
    vars.add(n.lhs);
    for (const tok of tokenizeExpr(normalizeNumerals(n.rhs))) if (tok.kind === 'ident' && (vars.has(tok.text) || !isUnitToken(tok.text))) vars.add(tok.text);
  }
  const varList = [...vars];

  // --- dimension assignment: union-find over variables linked by a form;
  // a component's dimension comes from any nonzero constant in its forms.
  const parent = new Map<string, string>(varList.map((v) => [v, v]));
  const find = (x: string): string => {
    let r = x;
    while (parent.get(r) !== r) r = parent.get(r)!;
    return r;
  };
  const union = (a: string, b: string) => { parent.set(find(a), find(b)); };
  const linkForm = (f: LinearForm) => {
    const vs = [...f.coeffs.keys()];
    for (let i = 1; i < vs.length; i++) union(vs[0], vs[i]);
  };
  parsed.equations.forEach((e) => linkForm(e.form));
  parsed.inequalities.forEach((i) => linkForm(i.form));
  const compDim = new Map<string, DimVector>();
  const compUnit = new Map<string, string>();
  const noteDim = (f: LinearForm, raw: string) => {
    if (isZeroRational(f.constant.value) && f.coeffs.size > 0) return;
    const vs = [...f.coeffs.keys()];
    if (!vs.length) return;
    const root = find(vs[0]);
    const existing = compDim.get(root);
    if (existing && !dimEq(existing, f.constant.dim)) {
      contradictions.push(
        `dimension contradiction in "${raw}": ${dimToString(f.constant.dim)} vs ${dimToString(existing)} for the same variables`);
    } else {
      compDim.set(root, f.constant.dim);
      if (f.constant.unit && !compUnit.has(root)) compUnit.set(root, f.constant.unit);
    }
  };
  parsed.equations.forEach((e) => noteDim(e.form, e.raw));
  parsed.inequalities.forEach((i) => noteDim(i.form, i.raw));
  const varDim = (v: string): DimVector => compDim.get(find(v)) ?? DIMLESS;
  const varUnit = (v: string): string | null => compUnit.get(find(v)) ?? null;

  // --- exact Gaussian elimination over rationals: A x = b
  // equation form: sum(coeff * var) + constant = 0  =>  sum = -constant
  const rows: Array<{ coeffs: Rational[]; rhs: Rational; raw: string }> = parsed.equations.map((e) => ({
    coeffs: varList.map((v) => e.form.coeffs.get(v) ?? R_ZERO),
    rhs: negRational(e.form.constant.value),
    raw: e.raw,
  }));
  const pivotColOfRow: number[] = [];
  const rowOfPivotCol = new Map<number, number>();
  let r = 0;
  for (let c = 0; c < varList.length && r < rows.length; c++) {
    let piv = -1;
    for (let i = r; i < rows.length; i++) if (!isZeroRational(rows[i].coeffs[c])) { piv = i; break; }
    if (piv === -1) continue;
    [rows[r], rows[piv]] = [rows[piv], rows[r]];
    const pv = rows[r].coeffs[c];
    rows[r].coeffs = rows[r].coeffs.map((x) => divRational(x, pv));
    rows[r].rhs = divRational(rows[r].rhs, pv);
    for (let i = 0; i < rows.length; i++) {
      if (i === r || isZeroRational(rows[i].coeffs[c])) continue;
      const k = rows[i].coeffs[c];
      rows[i].coeffs = rows[i].coeffs.map((x, j) => subRational(x, mulRational(k, rows[r].coeffs[j])));
      rows[i].rhs = subRational(rows[i].rhs, mulRational(k, rows[r].rhs));
    }
    pivotColOfRow[r] = c;
    rowOfPivotCol.set(c, r);
    r++;
  }
  for (const row of rows) {
    if (row.coeffs.every(isZeroRational) && !isZeroRational(row.rhs)) {
      contradictions.push(
        `exact contradiction: equations force 0 = ${rationalToString(row.rhs)} (from "${row.raw}")`);
    }
  }
  const freeCols = varList.map((_, i) => i).filter((i) => !rowOfPivotCol.has(i));
  // particular solution (free vars = 0) + expression of pivot vars in free vars
  const particular = new Map<string, Rational>();
  const pivotExpr = new Map<string, { constant: Rational; free: Map<string, Rational> }>();
  for (const [c, rowIdx] of rowOfPivotCol) {
    const row = rows[rowIdx];
    particular.set(varList[c], row.rhs);
    const free = new Map<string, Rational>();
    for (const fc of freeCols) {
      if (!isZeroRational(row.coeffs[fc])) free.set(varList[fc], negRational(row.coeffs[fc]));
    }
    pivotExpr.set(varList[c], { constant: row.rhs, free });
  }
  for (const fc of freeCols) particular.set(varList[fc], R_ZERO);
  const determined = new Set<string>(
    [...pivotExpr.entries()].filter(([, e]) => e.free.size === 0).map(([v]) => v));

  // --- intervals: seed from determined values, propagate inequalities
  interface Bound { lo: Rational | null; hi: Rational | null; loStrict: boolean; hiStrict: boolean }
  const bounds = new Map<string, Bound>();
  const boundOf = (v: string): Bound => {
    let b = bounds.get(v);
    if (!b) { b = { lo: null, hi: null, loStrict: false, hiStrict: false }; bounds.set(v, b); }
    return b;
  };
  for (const v of determined) {
    const b = boundOf(v);
    b.lo = particular.get(v)!; b.hi = particular.get(v)!;
  }
  // substitute pivot expressions into inequalities -> forms over free vars only
  const reducedIneqs: Ineq[] = parsed.inequalities.map((ineq) => {
    let coeffs = new Map<string, Rational>();
    let constant = ineq.form.constant;
    for (const [v, coeff] of ineq.form.coeffs) {
      const expr = pivotExpr.get(v);
      if (!expr) {
        coeffs.set(v, addRational(coeffs.get(v) ?? R_ZERO, coeff));
      } else {
        constant = quantity(
          addRational(constant.value, mulRational(coeff, expr.constant)),
          constant.dim, constant.unit);
        for (const [fv, fc] of expr.free) {
          coeffs.set(fv, addRational(coeffs.get(fv) ?? R_ZERO, mulRational(coeff, fc)));
        }
      }
    }
    coeffs = new Map([...coeffs].filter(([, c]) => !isZeroRational(c)));
    return { form: { coeffs, constant }, op: ineq.op, raw: ineq.raw };
  });

  const tighten = (v: string, kind: 'lo' | 'hi', value: Rational, strict: boolean): boolean => {
    const b = boundOf(v);
    if (kind === 'lo') {
      if (b.lo === null || cmpRational(value, b.lo) > 0 || (eqRational(value, b.lo) && strict && !b.loStrict)) {
        b.lo = value; b.loStrict = strict; return true;
      }
    } else if (b.hi === null || cmpRational(value, b.hi) < 0 || (eqRational(value, b.hi) && strict && !b.hiStrict)) {
      b.hi = value; b.hiStrict = strict; return true;
    }
    return false;
  };

  // fixed-point propagation (deep chains: iterate until stable, bounded)
  for (let iter = 0; iter < 200; iter++) {
    let changed = false;
    for (const ineq of reducedIneqs) {
      const { coeffs, constant } = ineq.form;
      if (coeffs.size === 0) {
        const c = cmpRational(constant.value, R_ZERO);
        const holds = ineq.op === '>=' ? c >= 0 : ineq.op === '<=' ? c <= 0 : ineq.op === '>' ? c > 0 : c < 0;
        if (!holds && !contradictions.some((x) => x.includes(ineq.raw))) {
          contradictions.push(
            `exact contradiction: constraint "${ineq.raw}" reduces to ${rationalToString(constant.value)} ${ineq.op} 0, which is false`);
        }
        continue;
      }
      // isolate each variable in turn using interval bounds of the rest
      for (const [v, coeff] of coeffs) {
        let restLo: Rational | null = constant.value;
        let restHi: Rational | null = constant.value;
        for (const [w, cw] of coeffs) {
          if (w === v) continue;
          const bw = boundOf(w);
          const loW = cmpRational(cw, R_ZERO) > 0 ? bw.lo : bw.hi;
          const hiW = cmpRational(cw, R_ZERO) > 0 ? bw.hi : bw.lo;
          restLo = restLo !== null && loW !== null ? addRational(restLo, mulRational(cw, loW)) : null;
          restHi = restHi !== null && hiW !== null ? addRational(restHi, mulRational(cw, hiW)) : null;
        }
        // coeff*v + rest OP 0
        const strict = ineq.op === '>' || ineq.op === '<';
        const lowerBoundForm = ineq.op === '>=' || ineq.op === '>';
        // v >= -rest/coeff (coeff>0, lower form) using restHi for soundness;
        // v <= -rest/coeff using restLo. Signs flip with coeff.
        if (lowerBoundForm) {
          if (cmpRational(coeff, R_ZERO) > 0 && restHi !== null) {
            changed = tighten(v, 'lo', divRational(negRational(restHi), coeff), strict) || changed;
          } else if (cmpRational(coeff, R_ZERO) < 0 && restHi !== null) {
            changed = tighten(v, 'hi', divRational(negRational(restHi), coeff), strict) || changed;
          }
        } else {
          if (cmpRational(coeff, R_ZERO) > 0 && restLo !== null) {
            changed = tighten(v, 'hi', divRational(negRational(restLo), coeff), strict) || changed;
          } else if (cmpRational(coeff, R_ZERO) < 0 && restLo !== null) {
            changed = tighten(v, 'lo', divRational(negRational(restLo), coeff), strict) || changed;
          }
        }
      }
    }
    // pivot vars inherit bounds from free vars (and vice versa via equality)
    for (const [v, expr] of pivotExpr) {
      if (expr.free.size === 0) continue;
      let lo: Rational | null = expr.constant;
      let hi: Rational | null = expr.constant;
      for (const [fv, fc] of expr.free) {
        const bf = boundOf(fv);
        const loF = cmpRational(fc, R_ZERO) > 0 ? bf.lo : bf.hi;
        const hiF = cmpRational(fc, R_ZERO) > 0 ? bf.hi : bf.lo;
        lo = lo !== null && loF !== null ? addRational(lo, mulRational(fc, loF)) : null;
        hi = hi !== null && hiF !== null ? addRational(hi, mulRational(fc, hiF)) : null;
      }
      if (lo !== null) changed = tighten(v, 'lo', lo, false) || changed;
      if (hi !== null) changed = tighten(v, 'hi', hi, false) || changed;
    }
    if (!changed) break;
  }
  for (const v of varList) {
    const b = boundOf(v);
    if (b.lo !== null && b.hi !== null) {
      const c = cmpRational(b.lo, b.hi);
      if (c > 0 || (c === 0 && (b.loStrict || b.hiStrict))) {
        contradictions.push(
          `exact contradiction: ${v} must satisfy ${rationalToString(b.lo)} ${b.loStrict ? '<' : '<='} ${v} ${b.hiStrict ? '<' : '<='} ${rationalToString(b.hi)} — empty interval`);
      } else if (c === 0 && !determined.has(v)) {
        determined.add(v);
        particular.set(v, b.lo);
      }
    }
  }

  // --- deferred non-linear monomials, evaluated exactly once determined
  const determinedQuantity = (v: string): Quantity =>
    quantity(particular.get(v)!, varDim(v), varUnit(v) ?? undefined);
  for (let pass = 0; pass < 10; pass++) {
    let progressed = false;
    for (const n of parsed.nonlinear) {
      const rhsVars = tokenizeExpr(normalizeNumerals(n.rhs))
        .filter((t) => t.kind === 'ident' && (determined.has(t.text) || vars.has(t.text) && !determined.has(t.text) && pivotExpr.has(t.text) || !isUnitToken(t.text))).map((t) => t.text);
      if (!rhsVars.every((v) => determined.has(v))) continue;
      let q: Quantity;
      try {
        q = evalQuantityExpression(n.rhs, new Map(rhsVars.map((v) => [v, determinedQuantity(v)])));
      } catch (e) {
        if (e instanceof ExactHalt && !contradictions.some((c) => c.includes(n.raw))) {
          contradictions.push(`${e.message} in "${n.raw}"`);
        }
        continue;
      }
      if (determined.has(n.lhs)) {
        const existing = determinedQuantity(n.lhs);
        if (!dimEq(existing.dim, q.dim) || !eqRational(existing.value, q.value)) {
          if (!contradictions.some((c) => c.includes(n.raw))) {
            contradictions.push(
              `exact contradiction: "${n.raw}" gives ${quantityToString(q)} but ${n.lhs} is already ${quantityToString(existing)}`);
          }
        }
        continue;
      }
      particular.set(n.lhs, q.value);
      determined.add(n.lhs);
      // record dimension for the newly determined variable
      compDim.set(find(n.lhs), q.dim);
      if (q.unit) compUnit.set(find(n.lhs), q.unit);
      const b = boundOf(n.lhs); b.lo = q.value; b.hi = q.value;
      tracer.add('div', `Non-linear step: ${n.raw} = ${quantityToString(q)} (exact).`,
        `خطوة غير خطية: ${n.raw} = ${quantityToString(q)} (بالضبط).`);
      progressed = true;
    }
    // pivot vars whose free vars are now all determined complete exactly
    for (const [v, expr] of pivotExpr) {
      if (determined.has(v)) continue;
      if (![...expr.free.keys()].every((fv) => determined.has(fv))) continue;
      let val = expr.constant;
      for (const [fv, fc] of expr.free) val = addRational(val, mulRational(fc, particular.get(fv)!));
      particular.set(v, val);
      determined.add(v);
      const b = boundOf(v); b.lo = val; b.hi = val;
      progressed = true;
    }
    if (!progressed) break;
  }

  // --- declared shares: exact sum check (farāʾiḍ / proportional)
  if (parsed.declaredShares && determined.size > 0) {
    const shareVars = [...determined].filter((v) => dimEq(varDim(v), DIMLESS));
    if (shareVars.length >= 2) {
      const sum = shareVars.reduce((acc, v) => addRational(acc, particular.get(v)!), R_ZERO);
      tracer.add('share',
        `Declared shares ${shareVars.map((v) => `${v}=${rationalToString(particular.get(v)!)}`).join(', ')} sum to exactly ${rationalToString(sum)}.`,
        `الحصص المعلنة ${shareVars.map((v) => `${v}=${rationalToString(particular.get(v)!)}`).join('، ')} مجموعها بالضبط ${rationalToString(sum)}.`);
      if (cmpRational(sum, R_ONE) > 0) {
        contradictions.push(`exact contradiction: declared shares sum to ${rationalToString(sum)} > 1 (over-allocated)`);
      }
    }
  }

  // --- trace: one step per equation in dependency-friendly order
  for (const e of parsed.equations) {
    tracer.add('solve', `Equation: ${e.raw}`, `معادلة: ${e.raw}`);
  }
  for (const i of parsed.inequalities) {
    tracer.add('time', `Constraint: ${i.raw}`, `قيد: ${i.raw}`);
  }

  const values: Record<string, ExactValue> = {};
  for (const v of varList) {
    if (!determined.has(v)) continue;
    const val = particular.get(v)!;
    const dim = varDim(v);
    const unit = varUnit(v);
    const q = quantity(val, dim, unit ?? undefined);
    values[v] = {
      rational: rationalToString(val),
      decimal: rationalToExactDecimal(val),
      dim, unit,
      quantity: quantityToString(q),
    };
    tracer.add('solve',
      `${v} = ${quantityToString(q)} (exact${values[v].decimal && values[v].decimal !== values[v].rational ? `, = ${values[v].decimal}` : ''}).`,
      `${v} = ${quantityToString(q)} (بالضبط).`);
  }
  const intervals: Record<string, ExactInterval> = {};
  for (const v of varList) {
    if (determined.has(v)) continue;
    const b = boundOf(v);
    if (b.lo === null && b.hi === null) continue;
    intervals[v] = {
      lo: b.lo !== null ? rationalToString(b.lo) : null,
      hi: b.hi !== null ? rationalToString(b.hi) : null,
      dim: varDim(v), unit: varUnit(v),
    };
    tracer.add('time',
      `${v} ∈ [${intervals[v].lo ?? '-∞'}, ${intervals[v].hi ?? '+∞'}] ${dimToString(varDim(v))} (exact interval).`,
      `${v} ∈ [${intervals[v].lo ?? '-∞'}، ${intervals[v].hi ?? '+∞'}] ${dimToArabic(varDim(v))} (فترة دقيقة).`);
  }
  for (const c of contradictions) tracer.add('contra', c, `تناقض دقيق: ${c}`);

  const unresolved = varList.filter((v) => !determined.has(v));
  const status: ExactStatus = contradictions.length
    ? 'CONTRADICTION'
    : unresolved.length ? 'UNDERDETERMINED' : 'SOLVED';

  const valueLines = Object.entries(values).map(([v, x]) => `${v} = ${x.quantity}`);
  const prose = contradictions.length
    ? `Exact algebra found a contradiction: ${contradictions[0]} Still yours to verify.`
    : valueLines.length
      ? `${valueLines.join('; ')} — computed exactly (no floating point). Still yours to verify.`
      : `The system is underdetermined; unresolved: ${unresolved.join(', ') || 'none'}. Still yours to verify.`;
  const proseAr = contradictions.length
    ? `وجد الجبر الدقيق تناقضًا: ${contradictions[0]} والتحقق لك.`
    : valueLines.length
      ? `${valueLines.join('؛ ')} — حُسب بالضبط دون أي تقريب عشري. والتحقق لك.`
      : `النظام غير محدد تمامًا؛ غير المحسوم: ${unresolved.join('، ') || 'لا شيء'}. والتحقق لك.`;

  return {
    status, ok: status === 'SOLVED' || status === 'UNDERDETERMINED',
    values, intervals, contradictions, unresolved,
    trace: tracer.steps, prose, proseAr, verified: false,
  };
}

function haltResult(message: string, tracer: Tracer): ExactSolveResult {
  tracer.add('contra', message, `توقف دقيق: ${message}`);
  return {
    status: 'HALT', ok: false, values: {}, intervals: {},
    contradictions: [message], unresolved: [], trace: tracer.steps,
    prose: `Exact algebra halted: ${message} Still yours to verify.`,
    proseAr: `توقف الجبر الدقيق: ${message} والتحقق لك.`,
    verified: false,
  };
}

/** Conversion surface: "convert 90 km/h to m/s", "90 km/h in m/s",
 *  "حوّل ٩٠ كم/ساعة إلى م/ث". Returns a result or null when not a conversion. */
function tryConversion(text: string, tracer: Tracer): ExactSolveResult | null {
  const s = normalizeNumerals(text.trim().replace(/[.?؟]+$/, ''));
  const m = s.match(/^(?:حوّل|حول|حوّلي)\s+(.+?)\s+(?:إلى|الى)\s+(.+)$/u)
    ?? s.match(/^(?:convert\s+)?(.+?)\s+(?:to|in|into|إلى|الى)\s+([\p{L}$%][\p{L}\p{N}$%]*(?:\s*[/·*]\s*[\p{L}$][\p{L}\p{N}$]*)?)$/iu);
  if (!m) return null;
  const target = m[2].trim();
  if (!parseUnit(target)) return null;
  let q: Quantity;
  try { q = parseQuantity(m[1].trim()); } catch { return null; }
  const converted = convertQuantity(q, target); // HALTs on dimension mismatch
  const inTarget = quantityInUnit(converted);
  tracer.add('unit',
    `${quantityToString(q)} = ${rationalToString(inTarget)} ${target} exactly (factor applied as a rational, no rounding).`,
    `${quantityToString(q)} = ${rationalToString(inTarget)} ${target} بالضبط (عامل تحويل كسري دقيق دون تقريب).`);
  const value: ExactValue = {
    rational: rationalToString(converted.value),
    decimal: rationalToExactDecimal(inTarget),
    dim: converted.dim, unit: target,
    quantity: `${rationalToString(inTarget)} ${target}`,
  };
  return {
    status: 'SOLVED', ok: true, values: { result: value }, intervals: {},
    contradictions: [], unresolved: [], trace: tracer.steps,
    prose: `${quantityToString(q)} = ${value.quantity} exactly. Still yours to verify.`,
    proseAr: `${quantityToString(q)} = ${value.quantity} بالضبط. والتحقق لك.`,
    verified: false,
  };
}

/**
 * Solve an exact system from text (multi-line equations / constraints /
 * temporal / allocation / shares) or a structured input. Never throws:
 * dimension mismatches and division by zero return status HALT.
 */
export function solveExactSystem(input: string | ExactSystemInput): ExactSolveResult {
  const tracer = new Tracer();
  try {
    if (typeof input === 'string') {
      const conv = tryConversion(input, tracer);
      if (conv) return conv;
      const parsed = parseStatements(splitStatements(input), tracer);
      return solveParsed(parsed, tracer);
    }
    const statements: string[] = [...(input.equations ?? []), ...(input.constraints ?? [])];
    if (input.allocate) {
      const { total, names, ratios } = input.allocate;
      statements.push(`allocate ${total} among ${names.join(':')} = ${ratios.join(':')}`);
    }
    if (input.shares) {
      for (const [name, frac] of Object.entries(input.shares)) {
        statements.push(`${name} = ${frac}`);
      }
      statements.push('shares declared');
      // the marker line is not an equation; drop it and set the flag via text
      statements.pop();
      const parsed = parseStatements(statements, tracer);
      parsed.declaredShares = true;
      if (input.query) parsed.queryVars.push(input.query);
      return solveParsed(parsed, tracer);
    }
    const parsed = parseStatements(statements, tracer);
    if (input.query) parsed.queryVars.push(input.query);
    return solveParsed(parsed, tracer);
  } catch (e) {
    if (e instanceof ExactHalt) return haltResult(e.message, tracer);
    return haltResult(e instanceof Error ? e.message : String(e), tracer);
  }
}

export const solveExact = solveExactSystem;
export const solveExactQuery = solveExactSystem;

/** Does this seed look like an exact math / unit / temporal / proportional
 *  query (English or Arabic)? Conservative: needs a number or fraction word
 *  plus an operator, equation, conversion, allocation or temporal marker. */
export function looksLikeExactQuery(seed: string): boolean {
  const s = normalizeNumerals(seed.trim());
  if (!s || s.startsWith('/')) return false; // slash commands are not exact queries
  const hasNumber = /\d/.test(s) || Object.keys(ARABIC_FRACTIONS).some((w) => s.includes(w));
  if (!hasNumber) return false;
  if (/^(?:convert|حوّل|حول)\b/iu.test(s)) return true;
  if (/\b(?:allocate|divide|split|distribute)\b.+\b(?:among|ratio)\b/iu.test(s)) return true;
  if (/^(?:اقسم|وزع|وزّع|قسّم)\b/u.test(s)) return true;
  if (/\b(?:before|after)\b.+\bby\b/iu.test(s) || /(?:قبل|بعد)\s+\S+\s+بـ?\s*(?:>=|<=|>|<|=)?\s*\d/u.test(s)) return true;
  // equation / inequality lines with a variable or unit present
  const lines = splitStatements(s);
  const eqLines = lines.filter((l) => /[=<>≥≤]/.test(l) && /[\p{L}]/u.test(l));
  if (eqLines.length >= 1 && lines.every((l) => /[=<>≥≤]/.test(l) || /^(?:find|solve|what|compute|احسب|أوجد|ما)\b/iu.test(l) || /\b(?:before|after|starts?|ends?)\b/iu.test(l) || /(?:قبل|بعد|يبدأ|ينتهي)/u.test(l))) {
    return true;
  }
  // bare arithmetic: "1/3 + 1/6", "what is 3 km + 500 m", "احسب ١/٣ + ١/٦"
  const bare = s.replace(/^(?:what\s+is|compute|calculate|احسب|أوجد|ما\s+(?:قيمة|هو|هي))\s+/iu, '').replace(/[?؟]$/, '');
  if (/^[\d\s.+\-*/()٪%]+$/.test(bare) && /[+\-*/]/.test(bare)) return true;
  if (/^(?:what\s+is|compute|calculate|احسب|أوجد)\b/iu.test(s) && /[+\-*/]/.test(s)) return true;
  // quantity conversion without the word convert: "90 km/h in m/s"
  if (/^\d/.test(s) && /\s(?:to|in|into|إلى|الى)\s+[\p{L}$%]/u.test(s)) return true;
  return false;
}

/** Evaluate a quantity expression over known variable quantities, exactly.
 *  Supports + - * / ^integer, parentheses, units, Arabic fraction words. */
export function evalQuantityExpression(
  raw: string,
  vars: ReadonlyMap<string, Quantity> = new Map(),
): Quantity {
  const folded = raw
    .replace(/([\p{L}]+)\^(-?\d+)/gu, (m, stem: string, e: string) => (parseUnit(stem) ? `${stem}${e}` : m))
    .replace(/([\p{L}])([²³])/gu, (m, stem: string, sup: string) => (parseUnit(stem) ? `${stem}${SUPERSCRIPTS[sup]}` : `${stem}^${SUPERSCRIPTS[sup]}`));
  const toks = tokenizeExpr(folded);
  let pos = 0;
  const peek = (): Tok | undefined => toks[pos];
  const expr = (): Quantity => {
    let left = term();
    for (;;) {
      if (peek()?.text === '+') { pos++; left = addQuantity(left, term()); }
      else if (peek()?.text === '-') { pos++; left = subQuantity(left, term()); }
      else return left;
    }
  };
  const term = (): Quantity => {
    let left = factor();
    for (;;) {
      if (peek()?.text === '^') {
        pos++;
        const e = factor();
        if (!dimEq(e.dim, DIMLESS) || e.value.den !== 1n) throw new ExactHalt('exponent must be an exact integer (HALT)');
        const k = Number(e.value.num);
        if (Math.abs(k) > 12) throw new ExactHalt('exponent magnitude too large (HALT)');
        let v = R_ONE;
        for (let i = 0; i < Math.abs(k); i++) v = mulRational(v, left.value);
        if (k < 0) v = divRational(R_ONE, v);
        left = quantity(v, dimScale(left.dim, k));
      }
      else if (peek()?.text === '*') { pos++; left = mulQuantity(left, factor()); }
      else if (peek()?.text === '/') { pos++; left = divQuantity(left, factor()); }
      else if (peek() && (peek()!.kind === 'ident' || peek()!.kind === 'num' || peek()!.text === '(')) {
        left = mulQuantity(left, factor());
      } else return left;
    }
  };
  const factor = (): Quantity => {
    const t = peek();
    if (!t) throw new ExactHalt(`unexpected end of expression "${raw}" (HALT)`);
    if (t.text === '-') { pos++; const q = factor(); return quantity(negRational(q.value), q.dim, q.unit); }
    if (t.text === '+') { pos++; return factor(); }
    if (t.text === '(') {
      pos++;
      const q = expr();
      if (peek()?.text !== ')') throw new ExactHalt(`missing ) in "${raw}" (HALT)`);
      pos++;
      return q;
    }
    if (t.kind === 'num') {
      pos++;
      const v = parseRational(t.text);
      const u = readUnit(toks, pos);
      if (u) {
        pos = u.next;
        const def = parseUnit(u.text)!;
        return quantity(mulRational(v, def.factor), def.dim, u.text);
      }
      return quantity(v);
    }
    if (t.kind === 'ident') {
      pos++;
      if (ARABIC_FRACTIONS[t.text]) return quantity(ARABIC_FRACTIONS[t.text]);
      const q = vars.get(t.text);
      if (!q) throw new ExactHalt(`unknown variable "${t.text}" in exact expression (HALT)`);
      return q;
    }
    throw new ExactHalt(`unexpected token "${t.text}" in "${raw}" (HALT)`);
  };
  const q = expr();
  if (pos < toks.length) throw new ExactHalt(`trailing tokens in expression "${raw}" (HALT)`);
  return q;
}
