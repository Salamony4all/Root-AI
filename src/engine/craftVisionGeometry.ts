/**
 * Mīzān Clean-Room Vision Geometry (`vision.undistort` / `vision.calibrate3d`
 * / `vision.alignFft`) — written from general math, no third-party code
 * (in particular no GPL/AGPL OpenCV code), no neural weights, no GPU,
 * no Math.random (seeded mulberry32 only), pure deterministic CPU TS.
 *
 *  1. undistortVision — Fitzgibbon division-model lens undistortion.
 *     Undistorted centered coordinates  x̃c = xc / (1 + λ·r²)  with
 *     r² = |xc|²/R² and R = half the image diagonal. λ is explicit or
 *     auto-estimated by minimizing the (span-normalized) TLS straightness
 *     RMSE of long edge chains extracted ED-style from the Di Zenzo color
 *     gradient field (NMS + anchors + tangent routing with gap bridging
 *     across line crossings), via grid + golden-section search.
 *  2. calibrate3dVision — Manhattan vanishing-point calibration: seeded
 *     RANSAC clustering of detected segments into up to 3 orthogonal VPs,
 *     focal length from VP orthogonality, K/R/FOV/pitch-roll-yaw, horizon,
 *     and Criminisi-style single-view height metrology (implemented as the
 *     algebraically equivalent ray/ground-plane reconstruction ratio).
 *  3. alignFftVision — Fourier–Mellin similarity alignment: pure-TS
 *     iterative radix-2 FFT, high-pass log-magnitude spectrum, log-polar
 *     resampling, normalized phase correlation for rotation/scale, 180°
 *     disambiguation, phase-correlation translation with parabolic
 *     sub-pixel peak, then one NCC coordinate-descent refinement pass.
 *
 * Heuristic vision is never formally proven: verified:false always, with
 * quantitative residuals (straightness RMSE, rotation/orthogonality
 * residuals, peak SNR). Degenerate inputs HALT via CraftVisionGeometryHalt.
 */
import type { VisionImage } from './craftVision';
import { colorGradientField, detectLines, type LineSegment } from './craftVisionLines';

export class CraftVisionGeometryHalt extends Error {
  readonly halt = true;
  constructor(m: string) { super(m); this.name = 'CraftVisionGeometryHalt'; }
}
const halt = (m: string): never => { throw new CraftVisionGeometryHalt(m); };
const round = (v: number, p = 4) => Math.round(v * 10 ** p) / 10 ** p;
const clamp255 = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
const DEG = 180 / Math.PI;

type Pt = [number, number];
type Vec3 = [number, number, number];

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function assertImage(img: VisionImage, what: string): void {
  if (!img || !Number.isInteger(img.width) || !Number.isInteger(img.height)
    || img.width < 16 || img.height < 16 || img.width > 4096 || img.height > 4096)
    halt(`${what}: image dimensions ${img?.width}x${img?.height} invalid (16..4096)`);
  if (!Array.isArray(img.rgba) || img.rgba.length !== img.width * img.height * 4)
    halt(`${what}: rgba length ${img.rgba?.length} does not match ${img.width}x${img.height}x4`);
}

/** Bilinear sample; null outside [−0.5, w−0.5]×[−0.5, h−0.5]. */
function sampleBilinear(img: VisionImage, x: number, y: number): [number, number, number, number] | null {
  if (x < -0.5 || y < -0.5 || x > img.width - 0.5 || y > img.height - 0.5) return null;
  const x0 = Math.max(0, Math.min(img.width - 1, Math.floor(x)));
  const y0 = Math.max(0, Math.min(img.height - 1, Math.floor(y)));
  const x1 = Math.min(img.width - 1, x0 + 1), y1 = Math.min(img.height - 1, y0 + 1);
  const fx = Math.max(0, Math.min(1, x - x0)), fy = Math.max(0, Math.min(1, y - y0));
  const out = [0, 0, 0, 0];
  const corners: Array<[number, number, number]> = [
    [x0, y0, (1 - fx) * (1 - fy)], [x1, y0, fx * (1 - fy)],
    [x0, y1, (1 - fx) * fy], [x1, y1, fx * fy],
  ];
  for (const [cx, cy, wgt] of corners) {
    const o = (cy * img.width + cx) * 4;
    for (let c = 0; c < 4; c++) out[c] += img.rgba[o + c] * wgt;
  }
  return out as [number, number, number, number];
}

const luminance = (img: VisionImage): Float64Array => {
  const n = img.width * img.height;
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++)
    out[i] = 0.2126 * img.rgba[i * 4] + 0.7152 * img.rgba[i * 4 + 1] + 0.0722 * img.rgba[i * 4 + 2];
  return out;
};

interface TlsFit { cx: number; cy: number; dx: number; dy: number; rms: number; span: number }

/** Total-least-squares (PCA) line fit over points. */
function tlsFit(pts: Pt[]): TlsFit {
  const n = pts.length;
  let cx = 0, cy = 0;
  for (const p of pts) { cx += p[0]; cy += p[1]; }
  cx /= n; cy /= n;
  let sxx = 0, syy = 0, sxy = 0;
  for (const p of pts) { const dx = p[0] - cx, dy = p[1] - cy; sxx += dx * dx; syy += dy * dy; sxy += dx * dy; }
  const theta = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  let dx = Math.cos(theta), dy = Math.sin(theta);
  const varAlong = sxx * dx * dx + 2 * sxy * dx * dy + syy * dy * dy;
  const varPerp = sxx * dy * dy - 2 * sxy * dx * dy + syy * dx * dx;
  if (varPerp > varAlong) { const t = dx; dx = -dy; dy = t; }
  let sumSq = 0, tMin = Infinity, tMax = -Infinity;
  for (const p of pts) {
    const rx = p[0] - cx, ry = p[1] - cy;
    const dev = -rx * dy + ry * dx;
    const t = rx * dx + ry * dy;
    sumSq += dev * dev;
    if (t < tMin) tMin = t;
    if (t > tMax) tMax = t;
  }
  return { cx, cy, dx, dy, rms: Math.sqrt(sumSq / n), span: tMax - tMin };
}

// ============================================================ 1. undistort
export interface UndistortOptions {
  /** Division-model λ (explicit). |λ| must be ≤ 0.8. */
  lambda?: number;
  /** Alias for lambda. */
  k1?: number;
  /** Estimate λ from edge-chain straightness when no explicit λ is given. */
  auto?: boolean;
  /** Distortion center [x,y] px; default image center. */
  center?: Pt;
}

export interface UndistortResult {
  verified: false;
  image: VisionImage;
  lambda: number;
  center: Pt;
  /** Length-weighted TLS straightness RMSE of the chains, px, before/after. */
  straightnessRmseBeforePx: number;
  straightnessRmseAfterPx: number;
  chainsUsed: number;
}

/**
 * ED-style long edge chains from the Di Zenzo gradient field: NMS ridges,
 * anchor seeding on a coarse grid, tangent routing that prefers
 * direction-consistent neighbours (gradient normal ⟂ tangent), and gap
 * bridging (≤7px along the tangent) so a chain survives crossing a
 * perpendicular stroke, where its ridge is interrupted. Chains may cross
 * each other; near-duplicates are suppressed by point coverage.
 */
function extractLongChains(img: VisionImage, center: Pt): Pt[][] {
  const { width: w, height: h } = img;
  const { mag, normal } = colorGradientField(img);
  const n = w * h;
  const sorted = Float64Array.from(mag).sort();
  const p995 = sorted[Math.min(n - 1, Math.floor(0.995 * n))];
  if (!(p995 >= 20)) return [];
  const threshold = Math.max(14, Math.min(70, 0.22 * p995));

  const edge = new Uint8Array(n);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    if (mag[i] < threshold) continue;
    const sector = Math.round(normal[i] / (Math.PI / 4)) % 4;
    const [ox, oy] = sector === 0 ? [1, 0] : sector === 1 ? [1, 1] : sector === 2 ? [0, 1] : [-1, 1];
    if (mag[i] >= mag[i + oy * w + ox] && mag[i] >= mag[i - oy * w - ox]) edge[i] = 1;
  }

  const maxSteps = 4 * Math.ceil(Math.hypot(w, h));
  const walk = (sx: number, sy: number, dirSign: number, local: Set<number>): Pt[] => {
    const pts: Pt[] = [];
    let x = sx, y = sy;
    let tx = -Math.sin(normal[sy * w + sx]) * dirSign;
    let ty = Math.cos(normal[sy * w + sx]) * dirSign;
    for (let step = 0; step < maxSteps; step++) {
      const phi = Math.atan2(ty, tx);
      let bestX = -1, bestY = -1, bestScore = 0;
      for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
        if (!ox && !oy) continue;
        const nx = x + ox, ny = y + oy;
        if (nx < 1 || ny < 1 || nx >= w - 1 || ny >= h - 1) continue;
        const ni = ny * w + nx;
        if (!edge[ni] || local.has(ni)) continue;
        const stepLen = Math.hypot(ox, oy);
        const cos = (ox * tx + oy * ty) / stepLen;
        if (cos < 0.55) continue;
        // True continuation: its gradient normal is ⟂ to our tangent.
        // A crossing stroke's ridge has normal ∥ tangent — reject it.
        const align = Math.abs(Math.sin(normal[ni] - phi));
        if (align < 0.5) continue;
        const score = mag[ni] * cos * cos * align;
        if (score > bestScore) { bestScore = score; bestX = nx; bestY = ny; }
      }
      if (bestX < 0) {
        // Gap bridging: look ahead along the tangent for the ridge resuming
        // after a crossing stroke / dropout, small lateral tolerance.
        let gapScore = 0;
        for (let dist = 2; dist <= 7; dist++) for (let lat = -2; lat <= 2; lat++) {
          const nx = Math.round(x + tx * dist - ty * lat);
          const ny = Math.round(y + ty * dist + tx * lat);
          if (nx < 1 || ny < 1 || nx >= w - 1 || ny >= h - 1) continue;
          const ni = ny * w + nx;
          if (!edge[ni] || local.has(ni)) continue;
          const align = Math.abs(Math.sin(normal[ni] - phi));
          if (align < 0.7) continue;
          const score = mag[ni] * align / (dist + Math.abs(lat));
          if (score > gapScore) { gapScore = score; bestX = nx; bestY = ny; }
        }
        if (bestX < 0) break;
        // Interpolated bridge points (deviation over ≤7px is negligible).
        const gapLen = Math.hypot(bestX - x, bestY - y);
        const inner = Math.max(0, Math.round(gapLen) - 1);
        for (let k = 1; k <= inner; k++)
          pts.push([x + (bestX - x) * k / (inner + 1), y + (bestY - y) * k / (inner + 1)]);
      }
      const stepLen = Math.hypot(bestX - x, bestY - y) || 1;
      tx = 0.65 * tx + 0.35 * (bestX - x) / stepLen;
      ty = 0.65 * ty + 0.35 * (bestY - y) / stepLen;
      const tl = Math.hypot(tx, ty) || 1; tx /= tl; ty /= tl;
      x = bestX; y = bestY;
      local.add(y * w + x);
      pts.push([x, y]);
    }
    return pts;
  };

  const candidates: Pt[][] = [];
  for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) {
    if ((x % 3 !== 0) || (y % 3 !== 0)) continue;
    const i = y * w + x;
    if (!edge[i] || mag[i] < threshold * 1.15) continue;
    const local = new Set<number>([i]);
    const back = walk(x, y, -1, local).reverse();
    const fwd = walk(x, y, 1, local);
    const chain = [...back, [x, y] as Pt, ...fwd];
    // Split at sharp turns: a walk that turns a corner (e.g. at a grid
    // intersection near the border) is two edges, not one curved edge.
    // Genuine lens curvature turns only a few degrees per 8px window.
    let pieceStart = 0;
    for (let k = 8; k + 8 < chain.length; k++) {
      const ax = chain[k][0] - chain[k - 8][0], ay = chain[k][1] - chain[k - 8][1];
      const bx = chain[k + 8][0] - chain[k][0], by = chain[k + 8][1] - chain[k][1];
      const cos = (ax * bx + ay * by) / ((Math.hypot(ax, ay) || 1) * (Math.hypot(bx, by) || 1));
      if (cos < Math.cos(35 / DEG)) {
        if (k - pieceStart >= 30) candidates.push(chain.slice(pieceStart, k));
        pieceStart = k;
        k += 8;
      }
    }
    if (chain.length - pieceStart >= 30) candidates.push(chain.slice(pieceStart));
  }

  // Keep long, informative chains: span large, and the fitted line offset
  // from the distortion center (a line through the center stays straight
  // for every λ and carries no signal). Suppress near-duplicates.
  const R = 0.5 * Math.hypot(w, h);
  const minSpan = Math.max(48, 0.22 * Math.min(w, h));
  const scored = candidates
    .map((pts) => ({ pts, fit: tlsFit(pts) }))
    // Reject non-edge-like chains (e.g. residual corner turns): even strong
    // lens curvature keeps TLS rms well under 4% of span + 4px.
    .filter(({ fit }) => fit.span >= minSpan && fit.rms <= 0.04 * fit.span + 4)
    .map(({ pts, fit }) => {
      const offset = Math.abs(-(center[0] - fit.cx) * fit.dy + (center[1] - fit.cy) * fit.dx);
      return { pts, span: fit.span, offset };
    })
    .filter(({ offset }) => offset >= 0.1 * R)
    .sort((a, b) => b.span - a.span);

  const coverage = new Uint16Array(n);
  const kept: Pt[][] = [];
  for (const { pts } of scored) {
    if (kept.length >= 48) break;
    let novel = 0;
    for (const [x, y] of pts) {
      const xi = Math.round(x), yi = Math.round(y);
      if (xi >= 0 && yi >= 0 && xi < w && yi < h && coverage[yi * w + xi] === 0) novel++;
    }
    if (novel < 0.35 * pts.length) continue;
    for (const [x, y] of pts) {
      const xi = Math.round(x), yi = Math.round(y);
      if (xi >= 0 && yi >= 0 && xi < w && yi < h) coverage[yi * w + xi]++;
    }
    kept.push(pts);
  }
  return kept;
}

/** Division-model point transform: distorted px -> undistorted px. */
function divisionTransform(p: Pt, lambda: number, center: Pt, R: number): Pt {
  const dx = p[0] - center[0], dy = p[1] - center[1];
  const r2 = (dx * dx + dy * dy) / (R * R);
  const s = 1 / (1 + lambda * r2);
  return [center[0] + dx * s, center[1] + dy * s];
}

/**
 * Weighted straightness of chains under λ. `normalized` divides each
 * chain's RMSE by its transformed span (and removes the ~0.35px pixel
 * quantization floor) so the search cannot win by merely contracting the
 * image toward the center; the reported before/after values are raw px.
 */
function chainStraightness(chains: Pt[][], lambda: number, center: Pt, R: number, normalized: boolean): number {
  let num = 0, den = 0;
  for (const pts of chains) {
    const base = tlsFit(pts);
    const offset = Math.abs(-(center[0] - base.cx) * base.dy + (center[1] - base.cy) * base.dx);
    const weight = base.span * (0.25 + offset / R);
    const moved = lambda === 0 ? pts : pts.map((p) => divisionTransform(p, lambda, center, R));
    const fit = tlsFit(moved);
    const val = normalized
      ? Math.sqrt(Math.max(0, fit.rms * fit.rms - 0.12)) / Math.max(1, fit.span)
      : fit.rms;
    num += weight * val * val;
    den += weight;
  }
  return den > 0 ? Math.sqrt(num / den) : 0;
}

export function undistortVision(img: VisionImage, opts: UndistortOptions = {}): UndistortResult {
  assertImage(img, 'vision.undistort');
  const { width: w, height: h } = img;
  const center: Pt = opts.center ?? [(w - 1) / 2, (h - 1) / 2];
  if (!Array.isArray(center) || center.length !== 2 || center.some((v) => !Number.isFinite(v)))
    halt(`vision.undistort center=${JSON.stringify(opts.center)} is non-finite`);
  const R = 0.5 * Math.hypot(w, h); // normalization radius: half diagonal

  const explicit = opts.lambda ?? opts.k1;
  let lambda: number;
  const chains = extractLongChains(img, center);
  if (explicit !== undefined) {
    if (!Number.isFinite(explicit) || Math.abs(explicit) > 0.8)
      halt(`vision.undistort lambda=${explicit} invalid (|lambda| <= 0.8)`);
    lambda = explicit;
  } else if (opts.auto) {
    if (chains.length < 2)
      halt(`vision.undistort auto: only ${chains.length} long edge chain(s) found (need >= 2); pass lambda explicitly`);
    const objective = (lam: number) => chainStraightness(chains, lam, center, R, true);
    // Deterministic grid search over [-0.6, 0.6], then golden-section refine.
    let bestLam = 0, bestVal = Infinity;
    for (let lam = -0.6; lam <= 0.6001; lam += 0.05) {
      const v = objective(lam);
      if (v < bestVal) { bestVal = v; bestLam = lam; }
    }
    let a = Math.max(-0.6, bestLam - 0.05), b = Math.min(0.6, bestLam + 0.05);
    const gr = (Math.sqrt(5) - 1) / 2;
    let c = b - gr * (b - a), d = a + gr * (b - a);
    let fc = objective(c), fd = objective(d);
    for (let iter = 0; iter < 60 && b - a > 1e-5; iter++) {
      if (fc < fd) { b = d; d = c; fd = fc; c = b - gr * (b - a); fc = objective(c); }
      else { a = c; c = d; fc = fd; d = a + gr * (b - a); fd = objective(d); }
    }
    lambda = (a + b) / 2;
    if (!Number.isFinite(lambda) || Math.abs(lambda) > 0.8)
      halt(`vision.undistort auto: estimated lambda=${lambda} outside |lambda| <= 0.8`);
  } else {
    throw new CraftVisionGeometryHalt('vision.undistort: pass lambda (or k1) explicitly, or auto=true');
  }

  const before = chains.length ? chainStraightness(chains, 0, center, R, false) : 0;
  const after = chains.length ? chainStraightness(chains, lambda, center, R, false) : 0;

  // Render by inverse mapping: output pixel is undistorted x̃; the source
  // distorted xc solves x̃ = xc/(1+λ|xc|²/R²). With u=|x̃|/R, s=|xc|/R:
  // λu·s² − s + u = 0, branch s→u as λ→0: s = (1−√(1−4λu²))/(2λu).
  const rgba = new Array(w * h * 4).fill(0);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dx = x - center[0], dy = y - center[1];
    const u = Math.hypot(dx, dy) / R;
    let scale = 1; // |xc|/|x̃|
    if (u > 1e-12 && Math.abs(lambda) > 1e-12) {
      const disc = 1 - 4 * lambda * u * u;
      if (disc < 0) continue; // no real preimage: leave transparent black
      const s = (1 - Math.sqrt(disc)) / (2 * lambda * u);
      if (!(s >= 0) || !Number.isFinite(s)) continue;
      scale = s / u;
    }
    const sampled = sampleBilinear(img, center[0] + dx * scale, center[1] + dy * scale);
    if (!sampled) continue;
    const o = (y * w + x) * 4;
    rgba[o] = clamp255(sampled[0]); rgba[o + 1] = clamp255(sampled[1]);
    rgba[o + 2] = clamp255(sampled[2]); rgba[o + 3] = clamp255(sampled[3]);
  }

  return {
    verified: false,
    image: { width: w, height: h, rgba },
    lambda: round(lambda, 5),
    center: [round(center[0], 2), round(center[1], 2)],
    straightnessRmseBeforePx: round(before, 4),
    straightnessRmseAfterPx: round(after, 4),
    chainsUsed: chains.length,
  };
}

// ======================================================== 2. calibrate3d
export interface Calibrate3dOptions {
  seed?: number;
  /** Reference vertical segment endpoints (px) and its true height (mm). */
  refBase?: Pt; refTop?: Pt; refMm?: number;
  /** Query vertical segment endpoints (px), base on the same ground plane. */
  queryBase?: Pt; queryTop?: Pt;
}

export interface VanishingPointInfo {
  /** Finite VP in px, or null when at/near infinity. */
  point: Pt | null;
  /** Unit world-axis direction in camera coords (x right, y down, z fwd). */
  direction: Vec3;
  /** Total inlier segment length, px (0 when derived, not fitted). */
  support: number;
  inliers: number;
  /** True when derived from orthogonality rather than fitted to segments. */
  derived?: boolean;
}

export interface Calibrate3dResult {
  verified: false;
  focalPx: number;
  principalPoint: Pt;
  /** Intrinsic matrix rows [[f,0,cx],[0,f,cy],[0,0,1]]. */
  K: number[][];
  /** Rotation rows; columns are the world x/y/z axes in camera coords. */
  R: number[][];
  /** ||RᵀR − I||_F after orthonormalization. */
  rotationResidual: number;
  /** max |di·dj| of fitted axis directions before orthonormalization. */
  orthogonalityResidual: number;
  fovDeg: { horizontal: number; vertical: number };
  /**
   * Camera orientation in world coords (x right-ish, y away, z up):
   * yaw = atan2(fwd.x, fwd.y) (0 = looking along +y, + = toward +x),
   * pitch = asin(fwd.z) (+ = looking up),
   * roll = atan2(−right.z, up.z) (+ = rolled clockwise, right edge down).
   */
  pitchDeg: number; rollDeg: number; yawDeg: number;
  vanishingPoints: { x: VanishingPointInfo; y: VanishingPointInfo; z: VanishingPointInfo };
  /** Horizon line [a,b,c], a·x+b·y+c=0, sqrt(a²+b²)=1. */
  horizonLine: [number, number, number];
  height?: { refMm: number; heightMm: number; uncertaintyMm: number };
  svg: string;
}

const cross3 = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0],
];
const dot3 = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm3 = (a: Vec3): Vec3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

interface SegLine { seg: LineSegment; nx: number; ny: number; rho: number; mx: number; my: number; dx: number; dy: number }

function segLine(seg: LineSegment): SegLine {
  const dx0 = seg.x2 - seg.x1, dy0 = seg.y2 - seg.y1;
  const len = Math.hypot(dx0, dy0) || 1;
  const dx = dx0 / len, dy = dy0 / len;
  const nx = -dy, ny = dx;
  return { seg, nx, ny, rho: nx * seg.x1 + ny * seg.y1, mx: (seg.x1 + seg.x2) / 2, my: (seg.y1 + seg.y2) / 2, dx, dy };
}

/** sin of angle between segment direction and direction from midpoint to VP (homogeneous v). */
function vpResidualSin(sl: SegLine, v: Vec3): number {
  const num = Math.abs(sl.nx * v[0] + sl.ny * v[1] - sl.rho * v[2]);
  const den = Math.hypot(v[0] - v[2] * sl.mx, v[1] - v[2] * sl.my);
  return den > 1e-12 ? num / den : Infinity;
}

/** Least-squares VP refinement from inlier lines (angular-residual weighting). */
function refineVp(inliers: SegLine[], v0: Vec3, diag: number): Vec3 {
  let v = v0;
  for (let iter = 0; iter < 4; iter++) {
    const finite = Math.abs(v[2]) > 1e-9
      && Math.hypot(v[0] / v[2], v[1] / v[2]) < 8 * diag;
    if (finite) {
      // Minimize Σ w_i (n_i·p − rho_i)², w_i = len_i/|p−m_i|² so the
      // residual approximates the angular error. Iterate (IRLS).
      let p: Pt = [v[0] / v[2], v[1] / v[2]];
      for (let inner = 0; inner < 8; inner++) {
        let a00 = 0, a01 = 0, a11 = 0, b0 = 0, b1 = 0;
        for (const sl of inliers) {
          const d2 = Math.max(400, (p[0] - sl.mx) ** 2 + (p[1] - sl.my) ** 2);
          const wgt = sl.seg.length / d2;
          a00 += wgt * sl.nx * sl.nx; a01 += wgt * sl.nx * sl.ny; a11 += wgt * sl.ny * sl.ny;
          b0 += wgt * sl.rho * sl.nx; b1 += wgt * sl.rho * sl.ny;
        }
        const det = a00 * a11 - a01 * a01;
        if (Math.abs(det) < 1e-18) break;
        const np: Pt = [(b0 * a11 - b1 * a01) / det, (a00 * b1 - a01 * b0) / det];
        if (!np.every(Number.isFinite)) break;
        const moved = Math.hypot(np[0] - p[0], np[1] - p[1]);
        p = np;
        if (moved < 1e-6) break;
      }
      v = [p[0], p[1], 1];
    } else {
      // VP at infinity: length-weighted double-angle mean of segment dirs.
      let sx = 0, sy = 0;
      for (const sl of inliers) {
        const ang = Math.atan2(sl.dy, sl.dx);
        sx += sl.seg.length * Math.cos(2 * ang);
        sy += sl.seg.length * Math.sin(2 * ang);
      }
      const ang = 0.5 * Math.atan2(sy, sx);
      v = [Math.cos(ang), Math.sin(ang), 0];
    }
    // Re-gather inliers under the refined VP for the next round.
    const thr = Math.sin(2 / DEG);
    const next = inliers.filter((sl) => vpResidualSin(sl, v) < thr);
    if (next.length >= 3) inliers = next;
  }
  return v;
}

interface VpFamily { v: Vec3; inliers: SegLine[]; support: number }

function findVpFamilies(lines: LineSegment[], w: number, h: number, seed: number): VpFamily[] {
  const diag = Math.hypot(w, h);
  const pool = lines.map(segLine).filter((sl) => sl.seg.length >= 20);
  const rand = mulberry32(seed);
  const thr = Math.sin(2 / DEG);
  const families: VpFamily[] = [];
  let remaining = [...pool];

  const vpKey = (v: Vec3): Vec3 => norm3([v[0] / diag, v[1] / diag, v[2]]);
  const isDuplicate = (v: Vec3) => families.some((f) => {
    const a = vpKey(v), b = vpKey(f.v);
    return Math.abs(dot3(a, b)) > Math.cos(0.12); // < ~7° apart in P²
  });

  for (let attempt = 0; attempt < 8 && families.length < 3 && remaining.length >= 3; attempt++) {
    // Candidate VPs: seeded length-weighted RANSAC pairs, plus all pairs
    // among the 20 longest remaining segments (deterministic coverage).
    const candidates: Vec3[] = [];
    const cum: number[] = [];
    let totalLen = 0;
    for (const sl of remaining) { totalLen += sl.seg.length; cum.push(totalLen); }
    const sampleIdx = () => {
      const r = rand() * totalLen;
      let lo = 0, hi = cum.length - 1;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (cum[mid] < r) lo = mid + 1; else hi = mid; }
      return lo;
    };
    const pairVp = (a: SegLine, b: SegLine): Vec3 | null => {
      const cos = Math.abs(a.dx * b.dx + a.dy * b.dy);
      if (cos > Math.cos(4 / DEG)) return null; // near-parallel: VP ill-defined
      const v = cross3([a.nx, a.ny, -a.rho], [b.nx, b.ny, -b.rho]);
      if (!v.every(Number.isFinite) || Math.hypot(v[0], v[1], v[2]) < 1e-12) return null;
      return v;
    };
    for (let iter = 0; iter < 6000; iter++) {
      const i = sampleIdx(), j = sampleIdx();
      if (i === j) continue;
      const v = pairVp(remaining[i], remaining[j]);
      if (v) candidates.push(v);
    }
    const top = [...remaining].sort((a, b) => b.seg.length - a.seg.length).slice(0, 20);
    for (let i = 0; i < top.length; i++) for (let j = i + 1; j < top.length; j++) {
      const v = pairVp(top[i], top[j]);
      if (v) candidates.push(v);
    }

    let best: { v: Vec3; inliers: SegLine[]; score: number } | null = null;
    for (const v of candidates) {
      if (isDuplicate(v)) continue;
      let score = 0;
      const inliers: SegLine[] = [];
      for (const sl of remaining) {
        const r = vpResidualSin(sl, v);
        if (r < thr) { inliers.push(sl); score += sl.seg.length * (1 - (r / thr) ** 2); }
      }
      if (inliers.length >= 3 && (!best || score > best.score)) best = { v, inliers, score };
    }
    if (!best) break;
    const refined = refineVp(best.inliers, best.v, diag);
    const inliers = remaining.filter((sl) => vpResidualSin(sl, refined) < thr);
    const support = inliers.reduce((s, sl) => s + sl.seg.length, 0);
    // Remove this family's inliers whether or not it is accepted, so a
    // rejected (weak/duplicate) family cannot block the search forever.
    const inlierSet = new Set(inliers);
    remaining = remaining.filter((sl) => !inlierSet.has(sl));
    if (inliers.length < 3 || support < Math.max(60, 0.25 * Math.min(w, h))) continue;
    if (isDuplicate(refined)) continue;
    families.push({ v: refined, inliers, support });
  }
  return families.sort((a, b) => b.support - a.support);
}

export function calibrate3dVision(img: VisionImage, opts: Calibrate3dOptions = {}): Calibrate3dResult {
  assertImage(img, 'vision.calibrate3d');
  const { width: w, height: h } = img;
  const cx = w / 2, cy = h / 2;
  const diag = Math.hypot(w, h);

  const heightInputs = [opts.refBase, opts.refTop, opts.refMm, opts.queryBase, opts.queryTop];
  const anyHeight = heightInputs.some((v) => v !== undefined);
  if (anyHeight && heightInputs.some((v) => v === undefined))
    halt('vision.calibrate3d height: refBase, refTop, refMm, queryBase and queryTop must all be given together');
  if (anyHeight) {
    if (!Number.isFinite(opts.refMm!) || opts.refMm! <= 0)
      halt(`vision.calibrate3d height: refMm=${opts.refMm} invalid (> 0)`);
    for (const [name, p] of [['refBase', opts.refBase], ['refTop', opts.refTop], ['queryBase', opts.queryBase], ['queryTop', opts.queryTop]] as const)
      if (!Array.isArray(p) || p.length !== 2 || p.some((v) => !Number.isFinite(v)))
        halt(`vision.calibrate3d height: ${name}=${JSON.stringify(p)} is non-finite`);
    if (Math.hypot(opts.refTop![0] - opts.refBase![0], opts.refTop![1] - opts.refBase![1]) < 1e-6)
      halt('vision.calibrate3d height: refBase == refTop (degenerate reference)');
    if (Math.hypot(opts.queryTop![0] - opts.queryBase![0], opts.queryTop![1] - opts.queryBase![1]) < 1e-6)
      halt('vision.calibrate3d height: queryBase == queryTop (degenerate query)');
  }

  const detected = detectLines(img, {
    minLength: Math.max(24, Math.round(0.1 * Math.min(w, h))),
    maxLines: 96,
    seed: opts.seed ?? 2027,
  });
  const families = findVpFamilies(detected.lines, w, h, (opts.seed ?? 2027) ^ 0x9e3779b9);
  if (families.length < 2)
    halt(`vision.calibrate3d: only ${families.length} well-supported vanishing point(s) found from ${detected.count} segments (need >= 2 orthogonal Manhattan families)`);

  // Focal length from orthogonality. Direction di ∝ K⁻¹vi with
  // K⁻¹vi = ((vx−cx·vw)/f, (vy−cy·vw)/f, vw); di·dj=0 gives
  // f² = −[(vx_i−cx vw_i)(vx_j−cx vw_j) + (vy_i−cy vw_i)(vy_j−cy vw_j)] / (vw_i·vw_j).
  // (Finite VPs, vw=1: f² = −((vi−c)·(vj−c)).) Pairs involving a VP at
  // infinity carry no focal information and are skipped.
  interface PairEst { f2: number; weight: number }
  const pairEsts: PairEst[] = [];
  for (let i = 0; i < families.length; i++) for (let j = i + 1; j < families.length; j++) {
    const a = families[i].v, b = families[j].v;
    if (Math.abs(a[2] * b[2]) < 1e-9) continue;
    const ax = a[0] - cx * a[2], ay = a[1] - cy * a[2];
    const bx = b[0] - cx * b[2], by = b[1] - cy * b[2];
    const f2 = -(ax * bx + ay * by) / (a[2] * b[2]);
    // VP positional error grows with distance from center, so down-weight
    // pairs of far VPs; up-weight well-supported families.
    const distA2 = (ax / a[2]) ** 2 + (ay / a[2]) ** 2;
    const distB2 = (bx / b[2]) ** 2 + (by / b[2]) ** 2;
    const weight = Math.sqrt(families[i].support * families[j].support)
      / Math.sqrt((distA2 + (diag / 2) ** 2) * (distB2 + (diag / 2) ** 2));
    pairEsts.push({ f2, weight });
  }
  if (pairEsts.length === 0)
    halt('vision.calibrate3d: vanishing points at infinity carry no focal-length information (need >= 2 finite orthogonal VPs)');
  const f2 = pairEsts.reduce((s, p) => s + p.weight * p.f2, 0) / pairEsts.reduce((s, p) => s + p.weight, 0);
  if (!Number.isFinite(f2) || f2 <= 0)
    halt(`vision.calibrate3d: orthogonality gives f^2=${round(f2, 1)} <= 0 (VPs are not orthogonal Manhattan axes, or principal point assumption fails)`);
  let f = Math.sqrt(f2);

  const dirOf = (v: Vec3): Vec3 => norm3([(v[0] - cx * v[2]) / f, (v[1] - cy * v[2]) / f, v[2]]);
  const pointOf = (v: Vec3): Pt | null =>
    Math.abs(v[2]) > 1e-9 && Math.hypot(v[0] / v[2] - cx, v[1] / v[2] - cy) < 6 * diag
      ? [round(v[0] / v[2], 2), round(v[1] / v[2], 2)] : null;

  interface AxisCand { v: Vec3; d: Vec3; support: number; inliers: number; derived: boolean; segs: SegLine[] }
  const cands: AxisCand[] = families.map((fam) => ({
    v: fam.v, d: dirOf(fam.v), support: fam.support, inliers: fam.inliers.length, derived: false, segs: fam.inliers,
  }));
  if (cands.length === 2) {
    // Third axis from orthogonality: d3 = d1 × d2, projected back to a VP.
    const d3 = norm3(cross3(cands[0].d, cands[1].d));
    const v3: Vec3 = [f * d3[0] + cx * d3[2], f * d3[1] + cy * d3[2], d3[2]];
    cands.push({ v: v3, d: d3, support: 0, inliers: 0, derived: true, segs: [] });
  }

  // Vertical axis: VP direction from image center most vertical.
  const verticality = (c: AxisCand) => {
    const p = pointOf(c.v);
    const dx = p ? p[0] - cx : c.v[0];
    const dy = p ? p[1] - cy : c.v[1];
    return Math.abs(dy) / (Math.abs(dx) + Math.abs(dy) + 1e-12);
  };
  let zIdx = 0;
  for (let i = 1; i < 3; i++) if (verticality(cands[i]) > verticality(cands[zIdx])) zIdx = i;
  const zCand = cands[zIdx];
  const horizontals = cands.filter((_, i) => i !== zIdx);
  // Sign conventions: z (up) has negative camera-y; horizontals point
  // forward (positive camera-z) before labeling; x = more camera-right.
  const flip = (d: Vec3, cond: boolean): Vec3 => cond ? [-d[0], -d[1], -d[2]] : d;
  let dz = flip(zCand.d, zCand.d[1] > 0);
  const horizSigned = horizontals.map((c) => ({ cand: c, d: flip(c.d, c.d[2] < 0) }));
  horizSigned.sort((a, b) => b.d[0] - a.d[0]);
  let dxAxis = horizSigned[0].d;
  const dyFitted = horizSigned[1].d;

  const orthogonalityResidual = Math.max(
    Math.abs(dot3(norm3(dxAxis), norm3(dyFitted))),
    Math.abs(dot3(norm3(dxAxis), norm3(dz))),
    Math.abs(dot3(norm3(dyFitted), norm3(dz))),
  );
  // Gram–Schmidt (z first: height metrology leans on it), y = z × x
  // guarantees det(R)=+1 with columns [x, y, z].
  dz = norm3(dz);
  dxAxis = norm3([dxAxis[0] - dz[0] * dot3(dxAxis, dz), dxAxis[1] - dz[1] * dot3(dxAxis, dz), dxAxis[2] - dz[2] * dot3(dxAxis, dz)]);
  let dyAxis = cross3(dz, dxAxis);
  if (dot3(dyAxis, dyFitted) < 0) { dxAxis = [-dxAxis[0], -dxAxis[1], -dxAxis[2]]; dyAxis = cross3(dz, dxAxis); }

  // Joint Manhattan refinement: a single family's VP can be ill-conditioned
  // (near-parallel image lines), so refine (log f, small rotation ω applied
  // to all three axes) jointly against every family's inlier segments with
  // a robust Huber loss on the angular residual. Deterministic
  // Nelder–Mead. Orthogonality then holds exactly by construction and the
  // well-conditioned families correct the ill-conditioned one.
  {
    let segLists: SegLine[][] = [horizSigned[0].cand.segs, horizSigned[1].cand.segs, zCand.segs];
    let axisSegs: Array<{ d: Vec3; segs: SegLine[] }> = [];
    const rotate = (d: Vec3, wv: Vec3): Vec3 => {
      const ang = Math.hypot(wv[0], wv[1], wv[2]);
      if (ang < 1e-12) return d;
      const k: Vec3 = [wv[0] / ang, wv[1] / ang, wv[2] / ang];
      const c = Math.cos(ang), s = Math.sin(ang);
      const kxd = cross3(k, d);
      const kdd = dot3(k, d);
      return [
        d[0] * c + kxd[0] * s + k[0] * kdd * (1 - c),
        d[1] * c + kxd[1] * s + k[1] * kdd * (1 - c),
        d[2] * c + kxd[2] * s + k[2] * kdd * (1 - c),
      ];
    };
    const huberDelta = Math.sin(0.6 / DEG);
    const objective = (p: number[]): number => {
      const [logF, wx, wy, wz] = p;
      if (logF < Math.log(0.15 * diag) || logF > Math.log(6 * diag)) return 1e18;
      if (Math.hypot(wx, wy, wz) > 0.35) return 1e18;
      const fp = Math.exp(logF);
      let loss = 0;
      for (const { d, segs } of axisSegs) {
        if (segs.length === 0) continue;
        const rd = rotate(d, [wx, wy, wz]);
        const v: Vec3 = [fp * rd[0] + cx * rd[2], fp * rd[1] + cy * rd[2], rd[2]];
        for (const sl of segs) {
          const r = vpResidualSin(sl, v) / huberDelta;
          // Cap length weight: very long merged segments can be composites
          // with systematic offset and must not dominate the fit.
          loss += Math.min(sl.seg.length, 160) * (r <= 1 ? r * r : 2 * r - 1);
        }
      }
      return loss;
    };
    // Two rounds: after the first, reassign every detected segment to its
    // nearest axis (residual < 1.5°) and refine again, recovering segments
    // the sequential family extraction had removed or misassigned.
    for (let refineRound = 0; refineRound < 2; refineRound++) {
    axisSegs = [
      { d: dxAxis, segs: segLists[0] },
      { d: dyAxis, segs: segLists[1] },
      { d: dz, segs: segLists[2] },
    ];
    const p0 = [Math.log(f), 0, 0, 0];
    const steps = [0.03, 0.01, 0.01, 0.01];
    let simplex: number[][] = [p0, ...steps.map((s, i) => p0.map((v, j) => v + (i === j ? s : 0)))];
    let vals = simplex.map(objective);
    for (let iter = 0; iter < 600; iter++) {
      const order = vals.map((v, i) => i).sort((a, b) => vals[a] - vals[b]);
      simplex = order.map((i) => simplex[i]);
      vals = order.map((i) => vals[i]);
      const spread = Math.max(...simplex.slice(1).map((p) =>
        Math.hypot(p[0] - simplex[0][0], p[1] - simplex[0][1], p[2] - simplex[0][2], p[3] - simplex[0][3])));
      if (spread < 1e-7) break;
      const centroid = [0, 1, 2, 3].map((j) =>
        simplex.slice(0, 4).reduce((s, p) => s + p[j], 0) / 4);
      const worst = simplex[4];
      const reflect = centroid.map((c, j) => c + (c - worst[j]));
      const fReflect = objective(reflect);
      if (fReflect < vals[0]) {
        const expand = centroid.map((c, j) => c + 2 * (c - worst[j]));
        const fExpand = objective(expand);
        if (fExpand < fReflect) { simplex[4] = expand; vals[4] = fExpand; }
        else { simplex[4] = reflect; vals[4] = fReflect; }
      } else if (fReflect < vals[3]) {
        simplex[4] = reflect; vals[4] = fReflect;
      } else {
        const contract = centroid.map((c, j) => c + 0.5 * (worst[j] - c));
        const fContract = objective(contract);
        if (fContract < vals[4]) { simplex[4] = contract; vals[4] = fContract; }
        else {
          for (let i = 1; i < 5; i++) {
            simplex[i] = simplex[i].map((v, j) => simplex[0][j] + 0.5 * (v - simplex[0][j]));
            vals[i] = objective(simplex[i]);
          }
        }
      }
    }
    const bestIdx = vals.indexOf(Math.min(...vals));
    const [logF, wx, wy, wz] = simplex[bestIdx];
    if (vals[bestIdx] <= objective(p0)) {
      f = Math.exp(logF);
      dxAxis = norm3(rotate(dxAxis, [wx, wy, wz]));
      dyAxis = norm3(rotate(dyAxis, [wx, wy, wz]));
      dz = norm3(rotate(dz, [wx, wy, wz]));
      // Refresh candidate VPs/support from the refined axes.
      const refresh = (cand: AxisCand, d: Vec3) => {
        cand.v = [f * d[0] + cx * d[2], f * d[1] + cy * d[2], d[2]];
        if (!cand.derived) {
          const inl = cand.segs.filter((sl) => vpResidualSin(sl, cand.v) < Math.sin(2 / DEG));
          cand.inliers = inl.length;
          cand.support = inl.reduce((s, sl) => s + sl.seg.length, 0);
        }
      };
      refresh(horizSigned[0].cand, dxAxis);
      refresh(horizSigned[1].cand, dyAxis);
      refresh(zCand, dz);
    }
    if (refineRound === 0) {
      const axes = [dxAxis, dyAxis, dz];
      const vps = axes.map((d): Vec3 => [f * d[0] + cx * d[2], f * d[1] + cy * d[2], d[2]]);
      const next: SegLine[][] = [[], [], []];
      for (const seg of detected.lines) {
        if (seg.length < 20) continue;
        const sl = segLine(seg);
        let bestAxis = -1, bestRes = Infinity;
        for (let a = 0; a < 3; a++) {
          const r = vpResidualSin(sl, vps[a]);
          if (r < bestRes) { bestRes = r; bestAxis = a; }
        }
        if (bestAxis >= 0 && bestRes < Math.sin(1.5 / DEG)) next[bestAxis].push(sl);
      }
      // Only adopt reassignment if every fitted axis keeps support.
      const fitted = [horizSigned[0].cand, horizSigned[1].cand, zCand];
      if (next.every((list, a) => fitted[a].derived || list.length >= 3)) segLists = next;
    }
    }
  }

  const R = [
    [dxAxis[0], dyAxis[0], dz[0]],
    [dxAxis[1], dyAxis[1], dz[1]],
    [dxAxis[2], dyAxis[2], dz[2]],
  ];
  let rotResSq = 0;
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
    const v = R[0][i] * R[0][j] + R[1][i] * R[1][j] + R[2][i] * R[2][j] - (i === j ? 1 : 0);
    rotResSq += v * v;
  }
  const rotationResidual = Math.sqrt(rotResSq);

  // Camera axes in world coords are rows of Rᵀ: right=(R00,R01,R02) etc.
  const rightW: Vec3 = [R[0][0], R[0][1], R[0][2]];
  const downW: Vec3 = [R[1][0], R[1][1], R[1][2]];
  const fwdW: Vec3 = [R[2][0], R[2][1], R[2][2]];
  const upW: Vec3 = [-downW[0], -downW[1], -downW[2]];
  const yawDeg = Math.atan2(fwdW[0], fwdW[1]) * DEG;
  const pitchDeg = Math.asin(Math.max(-1, Math.min(1, fwdW[2]))) * DEG;
  const rollDeg = Math.atan2(-rightW[2], upW[2]) * DEG;

  const horizonRaw = cross3(horizSigned[0].cand.v, horizSigned[1].cand.v);
  const hNorm = Math.hypot(horizonRaw[0], horizonRaw[1]);
  if (!(hNorm > 1e-12)) halt('vision.calibrate3d: horizon line is degenerate (horizontal VPs coincide)');
  const horizonLine: [number, number, number] = [
    round(horizonRaw[0] / hNorm, 6), round(horizonRaw[1] / hNorm, 6), round(horizonRaw[2] / hNorm, 6),
  ];

  const vpInfo = (cand: AxisCand, d: Vec3): VanishingPointInfo => ({
    point: pointOf(cand.v),
    direction: [round(d[0], 6), round(d[1], 6), round(d[2], 6)],
    support: round(cand.support, 1),
    inliers: cand.inliers,
    ...(cand.derived ? { derived: true } : {}),
  });
  const vanishingPoints = {
    x: vpInfo(horizSigned[0].cand, dxAxis),
    y: vpInfo(horizSigned[1].cand, dyAxis),
    z: vpInfo(zCand, dz),
  };

  // ---- Height metrology (Criminisi cross-ratio, ray/plane form) --------
  // Ground plane: normal n = dz, offset n·X = −1 (camera above ground,
  // scale arbitrary — it cancels in the ratio to the reference height).
  // Base B = α·ray(base) on the plane; top T = B + H·n must lie on
  // ray(top): β·ray(top) − H·n = B, solved least-squares for (β, H).
  let height: Calibrate3dResult['height'];
  if (anyHeight) {
    const ray = (p: Pt): Vec3 => [(p[0] - cx) / f, (p[1] - cy) / f, 1];
    const poleHeight = (base: Pt, top: Pt): number => {
      const rb = ray(base), rt = ray(top);
      const denom = dot3(dz, rb);
      if (Math.abs(denom) < 1e-9) halt('vision.calibrate3d height: base ray is parallel to the ground plane');
      const alpha = -1 / denom;
      if (!(alpha > 0)) halt('vision.calibrate3d height: base ray meets the ground plane behind the camera');
      const B: Vec3 = [alpha * rb[0], alpha * rb[1], alpha * rb[2]];
      // Normal equations for [rt, −n]·[β, H]ᵀ = B.
      const a00 = dot3(rt, rt), a01 = -dot3(rt, dz), a11 = 1;
      const b0 = dot3(rt, B), b1 = -dot3(dz, B);
      const det = a00 * a11 - a01 * a01;
      if (Math.abs(det) < 1e-12) halt('vision.calibrate3d height: top ray is parallel to the vertical axis (degenerate)');
      const beta = (b0 * a11 - b1 * a01) / det;
      const H = (a00 * b1 - a01 * b0) / det;
      if (!(beta > 0) || !(H > 0) || !Number.isFinite(H))
        halt('vision.calibrate3d height: reconstructed pole height is non-positive (check base/top order and ground plane)');
      return H;
    };
    const measure = (rb: Pt, rt: Pt, qb: Pt, qt: Pt) =>
      poleHeight(qb, qt) / poleHeight(rb, rt) * opts.refMm!;
    const heightMm = measure(opts.refBase!, opts.refTop!, opts.queryBase!, opts.queryTop!);
    // Uncertainty: ±0.5px finite differences on the 4 input points,
    // combined in quadrature (independent coordinate perturbations).
    const pts: Pt[] = [opts.refBase!, opts.refTop!, opts.queryBase!, opts.queryTop!];
    let varSum = 0;
    for (let i = 0; i < 4; i++) for (let axis = 0; axis < 2; axis++) {
      const plus = pts.map((p) => [...p] as Pt); plus[i][axis] += 0.5;
      const minus = pts.map((p) => [...p] as Pt); minus[i][axis] -= 0.5;
      try {
        const dH = (measure(plus[0], plus[1], plus[2], plus[3])
          - measure(minus[0], minus[1], minus[2], minus[3])) / 2;
        varSum += dH * dH;
      } catch { /* perturbation crossed a degeneracy; skip that axis */ }
    }
    height = {
      refMm: opts.refMm!,
      heightMm: round(heightMm, 1),
      uncertaintyMm: round(Math.sqrt(varSum), 1),
    };
  }

  // ---- Annotated SVG -----------------------------------------------------
  const [ha, hb, hc] = horizonLine;
  const horizonPts: Pt[] = [];
  if (Math.abs(hb) > 1e-9) { horizonPts.push([0, -hc / hb], [w, -(ha * w + hc) / hb]); }
  if (Math.abs(ha) > 1e-9) { horizonPts.push([-hc / ha, 0], [-(hb * h + hc) / ha, h]); }
  const inBox = horizonPts.filter(([x, y]) => x >= -0.5 && x <= w + 0.5 && y >= -0.5 && y <= h + 0.5);
  const horizonSvg = inBox.length >= 2
    ? `<line x1="${round(inBox[0][0], 1)}" y1="${round(inBox[0][1], 1)}" x2="${round(inBox[1][0], 1)}" y2="${round(inBox[1][1], 1)}" stroke="#dc2626" stroke-width="1.5" stroke-dasharray="6 4"/><text x="6" y="14" font-size="11" fill="#dc2626">horizon</text>`
    : `<text x="6" y="14" font-size="11" fill="#dc2626">horizon outside frame</text>`;
  const vpSvg = (label: string, info: VanishingPointInfo, color: string) => {
    if (!info.point) return `<text x="6" y="${h - 6}" font-size="11" fill="${color}">VP${label} at infinity</text>`;
    const x = Math.max(8, Math.min(w - 8, info.point[0]));
    const y = Math.max(8, Math.min(h - 8, info.point[1]));
    const clamped = x !== info.point[0] || y !== info.point[1];
    return `<circle cx="${round(x, 1)}" cy="${round(y, 1)}" r="5" fill="none" stroke="${color}" stroke-width="2"/>`
      + `<text x="${round(x + 8, 1)}" y="${round(y + 4, 1)}" font-size="11" fill="${color}">VP${label}${clamped ? ' (clamped)' : ''} support=${info.support}</text>`;
  };
  const poleSvg = anyHeight ? (() => {
    const seg = (a: Pt, b: Pt, color: string, label: string) =>
      `<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="${color}" stroke-width="2.5"/>`
      + `<circle cx="${a[0]}" cy="${a[1]}" r="3" fill="${color}"/><circle cx="${b[0]}" cy="${b[1]}" r="3" fill="${color}"/>`
      + `<text x="${round(b[0] + 6, 1)}" y="${round(b[1], 1)}" font-size="11" fill="${color}">${label}</text>`;
    return seg(opts.refBase!, opts.refTop!, '#16a34a', `ref ${opts.refMm}mm`)
      + seg(opts.queryBase!, opts.queryTop!, '#7c3aed', height ? `${height.heightMm}±${height.uncertaintyMm}mm` : 'query');
  })() : '';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">`
    + `<rect width="${w}" height="${h}" fill="#ffffff"/>${horizonSvg}`
    + vpSvg('x', vanishingPoints.x, '#2563eb') + vpSvg('y', vanishingPoints.y, '#f59e0b') + vpSvg('z', vanishingPoints.z, '#0891b2')
    + poleSvg + `</svg>`;

  return {
    verified: false,
    focalPx: round(f, 2),
    principalPoint: [cx, cy],
    K: [[round(f, 4), 0, cx], [0, round(f, 4), cy], [0, 0, 1]],
    R: R.map((row) => row.map((v) => round(v, 6))),
    rotationResidual: round(rotationResidual, 8),
    orthogonalityResidual: round(orthogonalityResidual, 6),
    fovDeg: {
      horizontal: round(2 * Math.atan(w / 2 / f) * DEG, 2),
      vertical: round(2 * Math.atan(h / 2 / f) * DEG, 2),
    },
    pitchDeg: round(pitchDeg, 2),
    rollDeg: round(rollDeg, 2),
    yawDeg: round(yawDeg, 2),
    vanishingPoints,
    horizonLine,
    ...(height ? { height } : {}),
    svg,
  };
}

// ========================================================== 3. alignFft
export interface AlignFftOptions { seed?: number }

export interface AlignFftResult {
  verified: false;
  /** Target warped into the reference frame (reference dimensions). */
  image: VisionImage;
  /**
   * Convention: a reference point p appears in the target at
   *   q = C_tgt + scale · R(angleDeg) · (p − C_ref) + (tx, ty)
   * with C the image centers and R(θ)=[[cosθ,−sinθ],[sinθ,cosθ]] in image
   * coordinates (y down, so positive angle is visually clockwise).
   * I.e. target content = reference content rotated by angleDeg, scaled by
   * scale, translated by (tx,ty) px.
   */
  angleDeg: number;
  scale: number;
  tx: number;
  ty: number;
  /** Peak-to-sidelobe ratio of the final translation phase correlation. */
  peakSnr: number;
  /** 3x3 row-major similarity mapping target pixel -> reference pixel. */
  similarityMatrix: number[][];
  /** FFT working grid size (power of two, ≤512). */
  workingSize: number;
}

/** Iterative radix-2 FFT, in place. inverse=true applies 1/N scaling. */
function fft1d(re: Float64Array, im: Float64Array, inverse: boolean): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (inverse ? 2 : -2) * Math.PI / len;
    const wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cwr = 1, cwi = 0;
      for (let k = 0; k < len / 2; k++) {
        const ur = re[i + k], ui = im[i + k];
        const vr = re[i + k + len / 2] * cwr - im[i + k + len / 2] * cwi;
        const vi = re[i + k + len / 2] * cwi + im[i + k + len / 2] * cwr;
        re[i + k] = ur + vr; im[i + k] = ui + vi;
        re[i + k + len / 2] = ur - vr; im[i + k + len / 2] = ui - vi;
        const nwr = cwr * wr - cwi * wi;
        cwi = cwr * wi + cwi * wr; cwr = nwr;
      }
    }
  }
  if (inverse) for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
}

function fft2(re: Float64Array, im: Float64Array, w: number, h: number, inverse: boolean): void {
  const rowRe = new Float64Array(w), rowIm = new Float64Array(w);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) { rowRe[x] = re[y * w + x]; rowIm[x] = im[y * w + x]; }
    fft1d(rowRe, rowIm, inverse);
    for (let x = 0; x < w; x++) { re[y * w + x] = rowRe[x]; im[y * w + x] = rowIm[x]; }
  }
  const colRe = new Float64Array(h), colIm = new Float64Array(h);
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) { colRe[y] = re[y * w + x]; colIm[y] = im[y * w + x]; }
    fft1d(colRe, colIm, inverse);
    for (let y = 0; y < h; y++) { re[y * w + x] = colRe[y]; im[y * w + x] = colIm[y]; }
  }
}

interface PhaseCorrResult { dx: number; dy: number; peak: number; psr: number }

/**
 * Normalized phase correlation: finds shift (dx,dy) with b(x) ≈ a(x−shift).
 * Sub-pixel parabolic interpolation of the peak (x wraps, y clamps).
 * PSR = (peak − sidelobe mean) / sidelobe std, sidelobe = all but 5×5
 * around the peak.
 */
function phaseCorrelate(a: Float64Array, b: Float64Array, w: number, h: number): PhaseCorrResult {
  const n = w * h;
  const aRe = Float64Array.from(a), aIm = new Float64Array(n);
  const bRe = Float64Array.from(b), bIm = new Float64Array(n);
  fft2(aRe, aIm, w, h, false);
  fft2(bRe, bIm, w, h, false);
  const cRe = new Float64Array(n), cIm = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    // conj(A)·B / (|A|·|B|): peak at shift s where b(x)=a(x−s).
    const pr = aRe[i] * bRe[i] + aIm[i] * bIm[i];
    const pi = aRe[i] * bIm[i] - aIm[i] * bRe[i];
    const mag = Math.hypot(pr, pi);
    if (mag > 1e-12) { cRe[i] = pr / mag; cIm[i] = pi / mag; }
  }
  fft2(cRe, cIm, w, h, true);
  let peakIdx = 0, peak = -Infinity;
  for (let i = 0; i < n; i++) if (cRe[i] > peak) { peak = cRe[i]; peakIdx = i; }
  const px = peakIdx % w, py = Math.floor(peakIdx / w);
  let sum = 0, sumSq = 0, count = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const ddx = Math.min(Math.abs(x - px), w - Math.abs(x - px));
    const ddy = Math.min(Math.abs(y - py), h - Math.abs(y - py));
    if (ddx <= 2 && ddy <= 2) continue;
    const v = cRe[y * w + x];
    sum += v; sumSq += v * v; count++;
  }
  const mean = sum / count;
  const std = Math.sqrt(Math.max(1e-18, sumSq / count - mean * mean));
  const psr = (peak - mean) / std;
  const parab = (ym: number, y0: number, yp: number) => {
    const den = ym - 2 * y0 + yp;
    if (Math.abs(den) < 1e-18) return 0;
    return Math.max(-1, Math.min(1, 0.5 * (ym - yp) / den));
  };
  const subX = parab(cRe[py * w + ((px - 1 + w) % w)], peak, cRe[py * w + ((px + 1) % w)]);
  const subY = parab(
    cRe[Math.max(0, py - 1) * w + px], peak, cRe[Math.min(h - 1, py + 1) * w + px]);
  let dx = px + subX, dy = py + subY;
  if (dx > w / 2) dx -= w;
  if (dy > h / 2) dy -= h;
  return { dx, dy, peak, psr };
}

function resizeLuminance(img: VisionImage, outW: number, outH: number): Float64Array {
  const lum = luminance(img);
  if (outW === img.width && outH === img.height) return lum;
  const out = new Float64Array(outW * outH);
  for (let y = 0; y < outH; y++) for (let x = 0; x < outW; x++) {
    const sx = (x + 0.5) * img.width / outW - 0.5;
    const sy = (y + 0.5) * img.height / outH - 0.5;
    const x0 = Math.max(0, Math.min(img.width - 1, Math.floor(sx)));
    const y0 = Math.max(0, Math.min(img.height - 1, Math.floor(sy)));
    const x1 = Math.min(img.width - 1, x0 + 1), y1 = Math.min(img.height - 1, y0 + 1);
    const fx = Math.max(0, Math.min(1, sx - x0)), fy = Math.max(0, Math.min(1, sy - y0));
    out[y * outW + x] = lum[y0 * img.width + x0] * (1 - fx) * (1 - fy)
      + lum[y0 * img.width + x1] * fx * (1 - fy)
      + lum[y1 * img.width + x0] * (1 - fx) * fy
      + lum[y1 * img.width + x1] * fx * fy;
  }
  return out;
}

/** Hann-windowed, mean-subtracted luminance centered on an N×N canvas. */
function windowedCanvas(lum: Float64Array, w: number, h: number, N: number): Float64Array {
  const canvas = new Float64Array(N * N);
  const ox = Math.floor((N - w) / 2), oy = Math.floor((N - h) / 2);
  let mean = 0;
  for (let i = 0; i < w * h; i++) mean += lum[i];
  mean /= w * h;
  for (let y = 0; y < h; y++) {
    const wy = 0.5 - 0.5 * Math.cos(2 * Math.PI * y / Math.max(1, h - 1));
    for (let x = 0; x < w; x++) {
      const wx = 0.5 - 0.5 * Math.cos(2 * Math.PI * x / Math.max(1, w - 1));
      canvas[(y + oy) * N + x + ox] = (lum[y * w + x] - mean) * wx * wy;
    }
  }
  return canvas;
}

function sampleLum(lum: Float64Array, w: number, h: number, x: number, y: number): number | null {
  if (x < 0 || y < 0 || x > w - 1 || y > h - 1) return null;
  const x0 = Math.min(w - 2, Math.floor(x)), y0 = Math.min(h - 2, Math.floor(y));
  const fx = x - x0, fy = y - y0;
  return lum[y0 * w + x0] * (1 - fx) * (1 - fy) + lum[y0 * w + x0 + 1] * fx * (1 - fy)
    + lum[(y0 + 1) * w + x0] * (1 - fx) * fy + lum[(y0 + 1) * w + x0 + 1] * fx * fy;
}

export function alignFftVision(reference: VisionImage, target: VisionImage, _opts: AlignFftOptions = {}): AlignFftResult {
  assertImage(reference, 'vision.alignFft reference');
  assertImage(target, 'vision.alignFft target');

  // Working grid: cap at 512 via uniform downsample, zero-pad to pow2.
  const maxDim = Math.max(reference.width, reference.height, target.width, target.height);
  const factor = maxDim > 512 ? maxDim / 512 : 1;
  const refW = Math.max(16, Math.round(reference.width / factor));
  const refH = Math.max(16, Math.round(reference.height / factor));
  const tgtW = Math.max(16, Math.round(target.width / factor));
  const tgtH = Math.max(16, Math.round(target.height / factor));
  let N = 64;
  while (N < Math.max(refW, refH, tgtW, tgtH)) N <<= 1;
  N = Math.min(512, N);

  const refLum = resizeLuminance(reference, refW, refH);
  const tgtLum = resizeLuminance(target, tgtW, tgtH);
  const cRef: Pt = [(refW - 1) / 2, (refH - 1) / 2];
  const cTgt: Pt = [(tgtW - 1) / 2, (tgtH - 1) / 2];

  // ---- Stage 1: Fourier–Mellin rotation/scale ---------------------------
  const logPolar = (lum: Float64Array, w: number, h: number): Float64Array => {
    const canvas = windowedCanvas(lum, w, h, N);
    const re = Float64Array.from(canvas), im = new Float64Array(N * N);
    fft2(re, im, N, N, false);
    // Shifted high-pass log-magnitude spectrum.
    const spec = new Float64Array(N * N);
    const r0 = 0.04 * N;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const sx = (x + N / 2) % N, sy = (y + N / 2) % N;
      const mag = Math.hypot(re[sy * N + sx], im[sy * N + sx]);
      const r = Math.hypot(x - N / 2, y - N / 2);
      const hp = (r * r) / (r * r + r0 * r0);
      spec[y * N + x] = Math.log(1 + mag * hp);
    }
    const Nt = 512, Nr = 256;
    const rMin = 6, rMax = N / 2 * 0.96;
    const logMin = Math.log(rMin), logStep = (Math.log(rMax) - logMin) / (Nr - 1);
    const lp = new Float64Array(Nt * Nr);
    for (let j = 0; j < Nr; j++) {
      const r = Math.exp(logMin + j * logStep);
      const wRho = 0.5 - 0.5 * Math.cos(2 * Math.PI * j / (Nr - 1)); // Hann over log-radius
      for (let i = 0; i < Nt; i++) {
        const theta = i / Nt * Math.PI; // [0,π): magnitude spectrum is symmetric
        const x = N / 2 + r * Math.cos(theta);
        const y = N / 2 + r * Math.sin(theta);
        const v = sampleLum(spec, N, N, Math.max(0, Math.min(N - 1.001, x)), Math.max(0, Math.min(N - 1.001, y))) ?? 0;
        lp[j * Nt + i] = v * wRho;
      }
    }
    let mean = 0;
    for (let i = 0; i < lp.length; i++) mean += lp[i];
    mean /= lp.length;
    for (let i = 0; i < lp.length; i++) lp[i] -= mean;
    return lp;
  };

  const lpRef = logPolar(refLum, refW, refH);
  const lpTgt = logPolar(tgtLum, tgtW, tgtH);
  const fm = phaseCorrelate(lpRef, lpTgt, 512, 256);
  const dLogR = (Math.log(N / 2 * 0.96) - Math.log(6)) / 255;
  // Target content rotated by θ, scaled by s: g(x)=f(R⁻¹x/s) ⇒ spectrum
  // G(k) ∝ F(s·R⁻¹k), i.e. magnitude rotated by θ with radial argument
  // multiplied by s: M_tgt(θ', ρ) = M_ref(θ'−θ, ρ+log s), so the
  // log-polar shift is (+θ mod π, −log s).
  let angle0 = fm.dx * 180 / 512;
  angle0 = ((angle0 % 180) + 180) % 180;
  const scale0 = Math.exp(-fm.dy * dLogR);
  if (!Number.isFinite(scale0) || scale0 < 0.5 || scale0 > 2.0)
    halt(`vision.alignFft: Fourier-Mellin scale=${round(scale0, 3)} outside [0.5, 2.0] (images likely unrelated or scale change too large)`);

  // ---- Stage 2: 180° disambiguation + translation -----------------------
  const refCanvas = windowedCanvas(refLum, refW, refH, N);
  const warpTargetLum = (angleDeg: number, scale: number, t: Pt): Float64Array => {
    // Reference-frame image of target content under candidate similarity.
    const th = angleDeg / DEG;
    const cos = Math.cos(th), sin = Math.sin(th);
    const out = new Float64Array(refW * refH);
    for (let y = 0; y < refH; y++) for (let x = 0; x < refW; x++) {
      const dx = x - cRef[0], dy = y - cRef[1];
      const qx = cTgt[0] + scale * (cos * dx - sin * dy) + t[0];
      const qy = cTgt[1] + scale * (sin * dx + cos * dy) + t[1];
      out[y * refW + x] = sampleLum(tgtLum, tgtW, tgtH, qx, qy) ?? 0;
    }
    return out;
  };

  interface Candidate { angleDeg: number; scale: number; t: Pt; psr: number }
  const tryCandidate = (angleDeg: number, scale: number): Candidate => {
    // Warp by inverse (scale, rotation) only; measured shift d of the
    // warped content vs reference satisfies d = R(θ)⁻¹·t/scale.
    const warped = warpTargetLum(angleDeg, scale, [0, 0]);
    const warpedCanvas = windowedCanvas(warped, refW, refH, N);
    const pc = phaseCorrelate(refCanvas, warpedCanvas, N, N);
    const th = angleDeg / DEG;
    const cos = Math.cos(th), sin = Math.sin(th);
    const t: Pt = [
      scale * (cos * pc.dx - sin * pc.dy),
      scale * (sin * pc.dx + cos * pc.dy),
    ];
    return { angleDeg, scale, t, psr: pc.psr };
  };

  const candA = tryCandidate(angle0, scale0);
  const candB = tryCandidate(angle0 + 180, scale0);
  let best = candA.psr >= candB.psr ? candA : candB;

  // Calibrated on synthetic pairs: a true match gives translation PSR in
  // the hundreds (exact phase alignment), unrelated structured patterns
  // reach ~10 from partial periodic alignment. Floor sits between.
  const SNR_FLOOR = 15.0;
  if (!(best.psr >= SNR_FLOOR) || !(fm.psr >= 4.0))
    halt(`vision.alignFft: alignment confidence too low (translation peak SNR=${round(best.psr, 2)}, Fourier-Mellin SNR=${round(fm.psr, 2)}; floor ${SNR_FLOOR}) — images appear unrelated`);

  // ---- Refinement: NCC coordinate descent over (angle, scale, tx, ty) ---
  const ncc = (angleDeg: number, scale: number, t: Pt): number => {
    const th = angleDeg / DEG;
    const cos = Math.cos(th), sin = Math.sin(th);
    const stride = N > 128 ? 2 : 1;
    let n = 0, sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0;
    for (let y = 0; y < refH; y += stride) for (let x = 0; x < refW; x += stride) {
      const dx = x - cRef[0], dy = y - cRef[1];
      const qx = cTgt[0] + scale * (cos * dx - sin * dy) + t[0];
      const qy = cTgt[1] + scale * (sin * dx + cos * dy) + t[1];
      if (qx < 2 || qy < 2 || qx > tgtW - 3 || qy > tgtH - 3) continue;
      const a = refLum[y * refW + x];
      const b = sampleLum(tgtLum, tgtW, tgtH, qx, qy);
      if (b === null) continue;
      n++; sa += a; sb += b; saa += a * a; sbb += b * b; sab += a * b;
    }
    if (n < 256) return -Infinity;
    const cov = sab - sa * sb / n;
    const va = saa - sa * sa / n, vb = sbb - sb * sb / n;
    if (va <= 0 || vb <= 0) return -Infinity;
    return cov / Math.sqrt(va * vb);
  };

  let { angleDeg, scale, t } = best;
  let bestNcc = ncc(angleDeg, scale, t);
  const steps: Array<[number, number, number]> = [
    // [angleStepDeg, scaleStep, transStepPx]
    [0.5, 0.012, 1.0], [0.25, 0.006, 0.5], [0.12, 0.003, 0.25], [0.06, 0.0015, 0.12],
  ];
  for (const [aStep, sStep, tStep] of steps) {
    for (let repeat = 0; repeat < 4; repeat++) {
      let improved = false;
      const moves: Array<[number, number, Pt]> = [
        [angleDeg + aStep, scale, t], [angleDeg - aStep, scale, t],
        [angleDeg, scale * (1 + sStep), t], [angleDeg, scale * (1 - sStep), t],
        [angleDeg, scale, [t[0] + tStep, t[1]]], [angleDeg, scale, [t[0] - tStep, t[1]]],
        [angleDeg, scale, [t[0], t[1] + tStep]], [angleDeg, scale, [t[0], t[1] - tStep]],
      ];
      for (const [a2, s2, t2] of moves) {
        if (s2 < 0.5 || s2 > 2.0) continue;
        const v = ncc(a2, s2, t2);
        if (v > bestNcc + 1e-7) {
          bestNcc = v; angleDeg = a2; scale = s2; t = t2; improved = true;
        }
      }
      if (!improved) break;
    }
  }
  angleDeg = ((angleDeg + 180) % 360 + 360) % 360 - 180;
  if (angleDeg === -180) angleDeg = 180;

  // Final translation PSR at the refined rotation/scale (reported SNR).
  const finalCand = tryCandidate(angleDeg, scale);
  const peakSnr = Math.max(best.psr, finalCand.psr);

  // ---- Compose outputs in original pixel coordinates --------------------
  const tx = t[0] * factor, ty = t[1] * factor;
  const cRefOrig: Pt = [(reference.width - 1) / 2, (reference.height - 1) / 2];
  const cTgtOrig: Pt = [(target.width - 1) / 2, (target.height - 1) / 2];
  const th = angleDeg / DEG;
  const cos = Math.cos(th), sin = Math.sin(th);
  // p = C_ref + (1/scale)·R(θ)⁻¹·(q − C_tgt − t)
  const m00 = cos / scale, m01 = sin / scale;
  const m10 = -sin / scale, m11 = cos / scale;
  const ex = cTgtOrig[0] + tx, ey = cTgtOrig[1] + ty;
  const similarityMatrix = [
    [round(m00, 6), round(m01, 6), round(cRefOrig[0] - (m00 * ex + m01 * ey), 4)],
    [round(m10, 6), round(m11, 6), round(cRefOrig[1] - (m10 * ex + m11 * ey), 4)],
    [0, 0, 1],
  ];

  const rgba = new Array(reference.width * reference.height * 4).fill(0);
  for (let y = 0; y < reference.height; y++) for (let x = 0; x < reference.width; x++) {
    const dx = x - cRefOrig[0], dy = y - cRefOrig[1];
    const qx = cTgtOrig[0] + scale * (cos * dx - sin * dy) + tx;
    const qy = cTgtOrig[1] + scale * (sin * dx + cos * dy) + ty;
    const sampled = sampleBilinear(target, qx, qy);
    if (!sampled) continue;
    const o = (y * reference.width + x) * 4;
    rgba[o] = clamp255(sampled[0]); rgba[o + 1] = clamp255(sampled[1]);
    rgba[o + 2] = clamp255(sampled[2]); rgba[o + 3] = clamp255(sampled[3]);
  }

  return {
    verified: false,
    image: { width: reference.width, height: reference.height, rgba },
    angleDeg: round(angleDeg, 4),
    scale: round(scale, 5),
    tx: round(tx, 3),
    ty: round(ty, 3),
    peakSnr: round(peakSnr, 3),
    similarityMatrix,
    workingSize: N,
  };
}

