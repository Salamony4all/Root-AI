/**
 * ArtCraft geometry core — exact BigInt rational geometry.
 *
 * Every quantity that enters or leaves this module as a string is an exact
 * rational ("3", "-5/2", "1.25" parsed as 5/4). Arithmetic is delegated to
 * exactAlgebraSolver (BigInt rationals); floating point appears only in
 * `rationalToNumber`, the explicit render-boundary conversion, never in a
 * stored/computed value. Rotation takes rational cos/sin parameters (the
 * caller supplies the exact pair, e.g. cos=3/5, sin=4/5) because cos/sin of
 * an arbitrary angle are generally irrational and cannot be exact rationals.
 * verified: false throughout — the algebra derives, Mohamed verifies.
 */
import {
  Rational, parseRational, rational, rationalToString,
  addRational, subRational, mulRational, divRational, cmpRational,
  negRational, ExactHalt,
} from './exactAlgebraSolver';

export type { Rational };
export { parseRational, rational, rationalToString, ExactHalt };

/** Serializable exact rational: canonical string form, e.g. "-5/2". */
export type RatStr = string;
export type RatInput = RatStr | number | bigint | Rational;

export const rat = (v: RatInput): Rational =>
  typeof v === 'object' ? rational(v.num, v.den) : parseRational(v as string);
export const rstr = (v: RatInput): RatStr => rationalToString(rat(v));
/** Render-boundary only: exact rational -> nearest double for SVG/PNG/PDF. */
export const rationalToNumber = (v: RatInput): number => {
  const r = rat(v); return Number(r.num) / Number(r.den);
};
export const rnum = rationalToNumber;

export const add = (a: RatInput, b: RatInput): RatStr => rstr(addRational(rat(a), rat(b)));
export const sub = (a: RatInput, b: RatInput): RatStr => rstr(subRational(rat(a), rat(b)));
export const mul = (a: RatInput, b: RatInput): RatStr => rstr(mulRational(rat(a), rat(b)));
export const div = (a: RatInput, b: RatInput): RatStr => rstr(divRational(rat(a), rat(b)));
export const cmp = (a: RatInput, b: RatInput): number => cmpRational(rat(a), rat(b));
export const neg = (a: RatInput): RatStr => rstr(negRational(rat(a)));
export const absR = (a: RatInput): RatStr => { const r = rat(a); return rstr(r.num < 0n ? negRational(r) : r); };
export const minR = (a: RatInput, b: RatInput): RatStr => (cmp(a, b) <= 0 ? rstr(a) : rstr(b));
export const maxR = (a: RatInput, b: RatInput): RatStr => (cmp(a, b) >= 0 ? rstr(a) : rstr(b));
export const clampR = (v: RatInput, lo: RatInput, hi: RatInput): RatStr =>
  cmp(v, lo) < 0 ? rstr(lo) : cmp(v, hi) > 0 ? rstr(hi) : rstr(v);
export const isNegative = (a: RatInput): boolean => rat(a).num < 0n;
export const isZero = (a: RatInput): boolean => rat(a).num === 0n;

/** Exact floor/ceil of a rational as bigint. */
export function floorR(a: RatInput): bigint {
  const r = rat(a);
  return r.num >= 0n ? r.num / r.den : -((-r.num + r.den - 1n) / r.den);
}
export function ceilR(a: RatInput): bigint {
  const r = rat(a);
  return r.num >= 0n ? (r.num + r.den - 1n) / r.den : -((-r.num) / r.den);
}
/** Decimal string rounded to `places` for renderers (display only, not stored). */
export function decimalString(a: RatInput, places = 6): string {
  const n = rationalToNumber(a);
  if (!Number.isFinite(n)) throw new ExactHalt(`non-finite render value ${rstr(a)} (HALT)`);
  const s = n.toFixed(places).replace(/\.?0+$/, '');
  return s === '-0' ? '0' : s;
}

// ------------------------------------------------------------------ points/boxes
export interface Point { x: RatStr; y: RatStr }
export interface Box { x: RatStr; y: RatStr; w: RatStr; h: RatStr }
export const point = (x: RatInput, y: RatInput): Point => ({ x: rstr(x), y: rstr(y) });
export const box = (x: RatInput, y: RatInput, w: RatInput, h: RatInput): Box => {
  if (isNegative(w) || isNegative(h)) throw new ExactHalt(`negative box size ${rstr(w)}x${rstr(h)} (HALT)`);
  return { x: rstr(x), y: rstr(y), w: rstr(w), h: rstr(h) };
};
export const boxRight = (b: Box): RatStr => add(b.x, b.w);
export const boxBottom = (b: Box): RatStr => add(b.y, b.h);
export const boxCenter = (b: Box): Point => point(add(b.x, div(b.w, 2)), add(b.y, div(b.h, 2)));
export const boxArea = (b: Box): RatStr => mul(b.w, b.h);

export const translatePoint = (p: Point, dx: RatInput, dy: RatInput): Point =>
  point(add(p.x, dx), add(p.y, dy));
export const translateBox = (b: Box, dx: RatInput, dy: RatInput): Box =>
  box(add(b.x, dx), add(b.y, dy), b.w, b.h);
export function scaleBox(b: Box, sx: RatInput, sy: RatInput = sx, origin: Point = point(0, 0)): Box {
  if (isNegative(sx) || isNegative(sy)) throw new ExactHalt('negative scale (HALT)');
  return box(
    add(origin.x, mul(sub(b.x, origin.x), sx)),
    add(origin.y, mul(sub(b.y, origin.y), sy)),
    mul(b.w, sx), mul(b.h, sy));
}
/** Exact rotation with caller-supplied rational cos/sin about `center`. */
export function rotatePoint(p: Point, center: Point, cos: RatInput, sin: RatInput): Point {
  const dx = sub(p.x, center.x), dy = sub(p.y, center.y);
  return point(
    add(center.x, sub(mul(dx, cos), mul(dy, sin))),
    add(center.y, add(mul(dx, sin), mul(dy, cos))));
}
/** Axis-aligned bbox of a box rotated by rational cos/sin about its center. */
export function rotatedBoxBBox(b: Box, cos: RatInput, sin: RatInput): Box {
  const c = boxCenter(b);
  const corners = [
    point(b.x, b.y), point(boxRight(b), b.y),
    point(b.x, boxBottom(b)), point(boxRight(b), boxBottom(b)),
  ].map((p) => rotatePoint(p, c, cos, sin));
  return pointsBBox(corners);
}

export interface Affine { a: RatStr; b: RatStr; c: RatStr; d: RatStr; e: RatStr; f: RatStr }
export const affineIdentity = (): Affine => ({ a: '1', b: '0', c: '0', d: '1', e: '0', f: '0' });
export const affineTranslate = (dx: RatInput, dy: RatInput): Affine =>
  ({ ...affineIdentity(), e: rstr(dx), f: rstr(dy) });
export const affineScale = (sx: RatInput, sy: RatInput = sx): Affine =>
  ({ ...affineIdentity(), a: rstr(sx), d: rstr(sy) });
export const affineRotate = (cos: RatInput, sin: RatInput): Affine =>
  ({ a: rstr(cos), b: rstr(sin), c: neg(sin), d: rstr(cos), e: '0', f: '0' });
export const applyAffine = (m: Affine, p: Point): Point => point(
  add(add(mul(m.a, p.x), mul(m.c, p.y)), m.e),
  add(add(mul(m.b, p.x), mul(m.d, p.y)), m.f));
/** m ∘ n (apply n first, then m), exact. */
export function composeAffine(m: Affine, n: Affine): Affine {
  return {
    a: add(mul(m.a, n.a), mul(m.c, n.b)),
    b: add(mul(m.b, n.a), mul(m.d, n.b)),
    c: add(mul(m.a, n.c), mul(m.c, n.d)),
    d: add(mul(m.b, n.c), mul(m.d, n.d)),
    e: add(add(mul(m.a, n.e), mul(m.c, n.f)), m.e),
    f: add(add(mul(m.b, n.e), mul(m.d, n.f)), m.f),
  };
}
export function transformBoxBBox(b: Box, m: Affine): Box {
  return pointsBBox([
    point(b.x, b.y), point(boxRight(b), b.y),
    point(b.x, boxBottom(b)), point(boxRight(b), boxBottom(b)),
  ].map((p) => applyAffine(m, p)));
}

export function pointsBBox(points: Point[]): Box {
  if (!points.length) throw new ExactHalt('bbox of empty point set (HALT)');
  let minX = points[0].x, maxX = points[0].x, minY = points[0].y, maxY = points[0].y;
  for (const p of points) {
    minX = minR(minX, p.x); maxX = maxR(maxX, p.x);
    minY = minR(minY, p.y); maxY = maxR(maxY, p.y);
  }
  return box(minX, minY, sub(maxX, minX), sub(maxY, minY));
}

export type PathSegment =
  | { kind: 'M' | 'L'; to: Point }
  | { kind: 'C'; c1: Point; c2: Point; to: Point }
  | { kind: 'Q'; c: Point; to: Point }
  | { kind: 'Z' };
/**
 * Path bbox. Line segments are exact; cubic/quadratic segments use the
 * control-point hull, a conservative exact bound (the true curve bbox can be
 * tighter — its extrema are generally irrational, so hull is the honest
 * exact-rational answer). Flatten with `flattenPath` for a tighter estimate.
 */
export function pathBBox(segments: PathSegment[], start: Point = point(0, 0)): Box {
  const pts: Point[] = [start];
  for (const s of segments) {
    if (s.kind === 'C') pts.push(s.c1, s.c2, s.to);
    else if (s.kind === 'Q') pts.push(s.c, s.to);
    else if (s.kind === 'M' || s.kind === 'L') pts.push(s.to);
  }
  return pointsBBox(pts);
}
/** Exact rational point on a cubic Bézier at parameter t (0..1). */
export function cubicPoint(p0: Point, c1: Point, c2: Point, p1: Point, t: RatInput): Point {
  const u = sub(1, t);
  const w0 = mul(mul(u, u), u), w1 = mul(3, mul(mul(u, u), t));
  const w2 = mul(3, mul(u, mul(t, t))), w3 = mul(mul(t, t), t);
  const mix = (a: RatStr, b: RatStr, c: RatStr, d: RatStr) =>
    add(add(mul(w0, a), mul(w1, b)), add(mul(w2, c), mul(w3, d)));
  return point(mix(p0.x, c1.x, c2.x, p1.x), mix(p0.y, c1.y, c2.y, p1.y));
}
/** Flatten curves to polyline points at exact rational parameter steps. */
export function flattenPath(segments: PathSegment[], stepsPerCurve = 16): Point[] {
  const out: Point[] = [];
  let cur = point(0, 0); let start = cur;
  for (const s of segments) {
    if (s.kind === 'M') { cur = s.to; start = cur; out.push(cur); }
    else if (s.kind === 'L') { cur = s.to; out.push(cur); }
    else if (s.kind === 'Z') { cur = start; out.push(cur); }
    else if (s.kind === 'C') {
      for (let i = 1; i <= stepsPerCurve; i++) out.push(cubicPoint(cur, s.c1, s.c2, s.to, `${i}/${stepsPerCurve}`));
      cur = s.to;
    } else if (s.kind === 'Q') {
      for (let i = 1; i <= stepsPerCurve; i++) {
        const t = `${i}/${stepsPerCurve}`, u = sub(1, t);
        const mix = (a: RatStr, b: RatStr, c: RatStr) =>
          add(add(mul(mul(u, u), a), mul(2, mul(mul(u, t), b))), mul(mul(t, t), c));
        out.push(point(mix(cur.x, s.c.x, s.to.x), mix(cur.y, s.c.y, s.to.y)));
      }
      cur = s.to;
    }
  }
  return out;
}

// ------------------------------------------------------------------ units
export type LengthUnit = 'px' | 'mm' | 'cm' | 'm' | 'pt' | 'in';
/** Exact mm per unit. CSS reference pixel: 96px = 25.4mm exactly (127/480). */
export const MM_PER_UNIT: Record<LengthUnit, RatStr> = {
  px: '127/480', mm: '1', cm: '10', m: '1000', pt: '127/360', in: '127/5',
};
export const UNIT_ALIASES: Record<string, LengthUnit> = {
  px: 'px', pixel: 'px', pixels: 'px', 'بكسل': 'px',
  mm: 'mm', millimeter: 'mm', millimetre: 'mm', 'مم': 'mm', 'ملم': 'mm',
  cm: 'cm', centimeter: 'cm', centimetre: 'cm', 'سم': 'cm',
  m: 'm', meter: 'm', metre: 'm', 'م': 'm', 'متر': 'm',
  pt: 'pt', point: 'pt', in: 'in', inch: 'in', 'بوصة': 'in',
};
export function parseLengthUnit(raw: string): LengthUnit {
  const u = UNIT_ALIASES[raw.trim().toLowerCase()];
  if (!u) throw new ExactHalt(`unknown length unit "${raw}" (HALT)`);
  return u;
}
/** Exact conversion, e.g. convertLength('96','px','mm') === '127/5' (25.4). */
export const convertLength = (value: RatInput, from: LengthUnit, to: LengthUnit): RatStr =>
  div(mul(value, MM_PER_UNIT[from]), MM_PER_UNIT[to]);
/** Parse "25.4mm" / "96px" / "١٠سم" into {value, unit}; bare number => px. */
export function parseLength(raw: string): { value: RatStr; unit: LengthUnit } {
  const m = raw.trim().match(/^(-?[\d٠-٩]+(?:[./٫][\d٠-٩]+)?)\s*([a-zA-Z\u0600-\u06FF]+)?$/);
  if (!m) throw new ExactHalt(`unparseable length "${raw}" (HALT)`);
  return { value: rstr(m[1]), unit: m[2] ? parseLengthUnit(m[2]) : 'px' };
}
export const lengthIn = (raw: string, to: LengthUnit): RatStr => {
  const p = parseLength(raw); return convertLength(p.value, p.unit, to);
};

// ------------------------------------------------------------------ overlap / clipping
export function intersectionBox(a: Box, b: Box): Box | null {
  const x = maxR(a.x, b.x), y = maxR(a.y, b.y);
  const r = minR(boxRight(a), boxRight(b)), bot = minR(boxBottom(a), boxBottom(b));
  if (cmp(r, x) <= 0 || cmp(bot, y) <= 0) return null;
  return box(x, y, sub(r, x), sub(bot, y));
}
export const boxesOverlap = (a: Box, b: Box): boolean => intersectionBox(a, b) !== null;
export const overlapArea = (a: Box, b: Box): RatStr => {
  const i = intersectionBox(a, b); return i ? boxArea(i) : '0';
};
export const boxContainsBox = (outer: Box, inner: Box): boolean =>
  cmp(inner.x, outer.x) >= 0 && cmp(inner.y, outer.y) >= 0 &&
  cmp(boxRight(inner), boxRight(outer)) <= 0 && cmp(boxBottom(inner), boxBottom(outer)) <= 0;
export const pointInBox = (p: Point, b: Box): boolean =>
  cmp(p.x, b.x) >= 0 && cmp(p.y, b.y) >= 0 &&
  cmp(p.x, boxRight(b)) <= 0 && cmp(p.y, boxBottom(b)) <= 0;
/** True when `inner` sticks out of `viewport` (would be clipped). */
export const isClippedBy = (inner: Box, viewport: Box): boolean => !boxContainsBox(viewport, inner);
/** Intersection with viewport, or null when fully outside. */
export const clipBoxTo = (inner: Box, viewport: Box): Box | null => intersectionBox(inner, viewport);
/** Exact gap between boxes: '0' when overlapping/touching in projection terms.
 *  Returns per-axis separation; clearance distance is max(dx,dy) Chebyshev-style
 *  (Euclidean distance is generally irrational, so axes are reported exact). */
export function boxSeparation(a: Box, b: Box): { dx: RatStr; dy: RatStr } {
  const dx = maxR(maxR(sub(b.x, boxRight(a)), sub(a.x, boxRight(b))), '0');
  const dy = maxR(maxR(sub(b.y, boxBottom(a)), sub(a.y, boxBottom(b))), '0');
  return { dx, dy };
}

// ------------------------------------------------------------------ easing
export type Easing =
  | { kind: 'linear' }
  | { kind: 'step'; steps: number; position: 'start' | 'end' }
  | { kind: 'cubic-bezier'; x1: RatStr; y1: RatStr; x2: RatStr; y2: RatStr }
  | { kind: 'spring'; stiffness: RatStr; damping: RatStr; mass: RatStr };

export const EASING_PRESETS: Record<string, Easing> = {
  linear: { kind: 'linear' },
  ease: { kind: 'cubic-bezier', x1: '1/4', y1: '1/10', x2: '1/4', y2: '1' },
  'ease-in': { kind: 'cubic-bezier', x1: '21/50', y1: '0', x2: '1', y2: '1' },
  'ease-out': { kind: 'cubic-bezier', x1: '0', y1: '0', x2: '29/50', y2: '1' },
  'ease-in-out': { kind: 'cubic-bezier', x1: '21/50', y1: '0', x2: '29/50', y2: '1' },
  'خطي': { kind: 'linear' },
};
export function parseEasing(raw: string | Easing): Easing {
  if (typeof raw !== 'string') return raw;
  const s = raw.trim().toLowerCase();
  if (EASING_PRESETS[s]) return EASING_PRESETS[s];
  let m = s.match(/^cubic-bezier\(\s*([^,]+),([^,]+),([^,]+),([^)]+)\)$/);
  if (m) {
    const e: Easing = { kind: 'cubic-bezier', x1: rstr(m[1]), y1: rstr(m[2]), x2: rstr(m[3]), y2: rstr(m[4]) };
    if (cmp(e.x1, 0) < 0 || cmp(e.x1, 1) > 0 || cmp(e.x2, 0) < 0 || cmp(e.x2, 1) > 0)
      throw new ExactHalt('cubic-bezier x1/x2 must be in [0,1] (HALT)');
    return e;
  }
  m = s.match(/^steps?\(\s*(\d+)\s*(?:,\s*(start|end))?\s*\)$/);
  if (m) return { kind: 'step', steps: Math.max(1, parseInt(m[1], 10)), position: (m[2] as 'start' | 'end') ?? 'end' };
  m = s.match(/^spring\(\s*([^,]+),([^,)]+)(?:,([^)]+))?\)$/);
  if (m) return { kind: 'spring', stiffness: rstr(m[1]), damping: rstr(m[2]), mass: m[3] ? rstr(m[3]) : '1' };
  throw new ExactHalt(`unknown easing "${raw}" (HALT)`);
}
export function easingToString(e: Easing): string {
  switch (e.kind) {
    case 'linear': return 'linear';
    case 'step': return `steps(${e.steps},${e.position})`;
    case 'cubic-bezier': return `cubic-bezier(${decimalString(e.x1)},${decimalString(e.y1)},${decimalString(e.x2)},${decimalString(e.y2)})`;
    case 'spring': return `spring(${decimalString(e.stiffness)},${decimalString(e.damping)},${decimalString(e.mass)})`;
  }
}
const bezierCoord = (p1: RatStr, p2: RatStr, u: RatStr): RatStr => {
  const v = sub(1, u);
  return add(mul(3, mul(mul(v, v), mul(u, p1))), add(mul(3, mul(v, mul(mul(u, u), p2))), mul(mul(u, u), u)));
};
/**
 * Exact rational easing evaluation at t in [0,1].
 * cubic-bezier: x(u)=t is solved by exact rational bisection (24 iterations,
 * parameter error < 2^-24) then y(u) is evaluated exactly at that rational u.
 * spring: semi-implicit Euler rational iteration of m·x'' = -k(x-1) - c·x'
 * from x=0,v=0 over [0,t]; step count scales with t for stability.
 */
export function evalEasing(easing: string | Easing, t: RatInput): RatStr {
  const e = parseEasing(easing as string);
  const tt = clampR(t, 0, 1);
  switch (e.kind) {
    case 'linear': return tt;
    case 'step': {
      if (cmp(tt, 1) >= 0) return '1';
      const k = floorR(mul(tt, e.steps));
      const idx = e.position === 'start' ? k + 1n : k;
      return rstr(rational(idx, BigInt(e.steps)));
    }
    case 'cubic-bezier': {
      if (isZero(tt)) return '0';
      if (cmp(tt, 1) >= 0) return '1';
      let lo = '0', hi = '1';
      for (let i = 0; i < 24; i++) {
        const mid = div(add(lo, hi), 2);
        if (cmp(bezierCoord(e.x1, e.x2, mid), tt) < 0) lo = mid; else hi = mid;
      }
      return bezierCoord(e.y1, e.y2, div(add(lo, hi), 2));
    }
    case 'spring': {
      if (isZero(tt)) return '0';
      if (cmp(e.mass, 0) <= 0 || isNegative(e.stiffness) || isNegative(e.damping))
        throw new ExactHalt('spring mass>0, stiffness/damping>=0 required (HALT)');
      const steps = 60;
      const dt = div(tt, steps);
      let x = '0', v = '0';
      for (let i = 0; i < steps; i++) {
        const acc = div(sub(mul(neg(e.stiffness), sub(x, 1)), mul(e.damping, v)), e.mass);
        v = add(v, mul(acc, dt));
        x = add(x, mul(v, dt));
      }
      return x;
    }
  }
}
/** Interpolate a scalar (or #rrggbb color handled by caller) with easing. */
export const interpolateR = (from: RatInput, to: RatInput, easing: string | Easing, t: RatInput): RatStr =>
  add(from, mul(sub(to, from), evalEasing(easing, t)));

// ------------------------------------------------------------------ timeline
/** Exact frame index at time t (seconds) for rational fps: floor(t·fps). */
export const frameAtTime = (tSec: RatInput, fps: RatInput): bigint => {
  if (cmp(fps, 0) <= 0) throw new ExactHalt('fps must be positive (HALT)');
  if (isNegative(tSec)) throw new ExactHalt('negative time (HALT)');
  return floorR(mul(tSec, fps));
};
export const timeAtFrame = (frame: bigint | number, fps: RatInput): RatStr => {
  if (cmp(fps, 0) <= 0) throw new ExactHalt('fps must be positive (HALT)');
  return div(rstr(BigInt(frame)), fps);
};
export const frameDuration = (fps: RatInput): RatStr => div(1, fps);
/** Whole frames spanning a duration: ceil(duration·fps), exact. */
export const durationFrames = (durationSec: RatInput, fps: RatInput): bigint => {
  if (isNegative(durationSec)) throw new ExactHalt('negative duration (HALT)');
  if (cmp(fps, 0) <= 0) throw new ExactHalt('fps must be positive (HALT)');
  return ceilR(mul(durationSec, fps));
};
export const clampFrame = (frame: bigint, totalFrames: bigint): bigint =>
  frame < 0n ? 0n : frame > totalFrames ? totalFrames : frame;
export function isStrictlyMonotonic(values: RatInput[]): boolean {
  for (let i = 1; i < values.length; i++) if (cmp(values[i], values[i - 1]) <= 0) return false;
  return true;
}
export function isNonDecreasing(values: RatInput[]): boolean {
  for (let i = 1; i < values.length; i++) if (cmp(values[i], values[i - 1]) < 0) return false;
  return true;
}
