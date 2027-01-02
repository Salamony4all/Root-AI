/**
 * Mīzān Drop 2B Stage B — Photo-to-3D Pure-Math Vision
 * (`vision.stereo_depth` & `vision.inverse_fit`).
 *
 * Pure deterministic CPU math, clean-room from general classical methods:
 * no neural weights, no VLM/LLM, no GPU/WebGL, no Math.random (seeded
 * mulberry32 only), no GPL/AGPL code, no audio/speech.
 *
 *  1. stereoDepthVision — illumination-invariant 5x5 Census (24-bit
 *     Hamming) + Sobel gradient cost volume, Hirschmüller semi-global
 *     matching (8-path dynamic programming, P1 slant penalty, edge-
 *     modulated P2), parabolic sub-pixel disparity, left-right consistency
 *     occlusion masking, metric depth Z = f·B/d with propagated ±0.5px
 *     uncertainty, optional Hartley-normalized 8-point fundamental matrix
 *     + seeded RANSAC epipolar check (`rectified: 'auto'`), and a closed
 *     watertight relief SolidMesh (front depth surface + back plate +
 *     stitched side walls) verified by inspectSolid (Euler = 2).
 *  2. inverseFitVision — analysis-by-synthesis inverse graphics: border-
 *     model foreground segmentation, analytic back-projection seed, then
 *     deterministic Nelder–Mead geometry optimization (silhouette IoU +
 *     symmetric boundary Chamfer) over box/sphere/cylinder using fast
 *     analytic ray-primitive silhouette raycasting (the same intersection
 *     math craftScene3d's rayHit evaluates; rayHit itself rebuilds its BVH
 *     per call, so it is used once for the final reported matte, not
 *     inside the optimizer loop), MDL primitive selection for kind=auto,
 *     and a Stage-2 appearance fit (albedo scale + roughness) against the
 *     deterministic CPU PBR renderer. The fitted scene/solid is returned
 *     editable; best IoU < 0.55 HALTs rather than hallucinating a fit.
 *
 * Every heuristic output carries verified:false with quantitative
 * residuals/uncertainties. Degenerate inputs HALT via
 * CraftVision3dReconHalt (journal rollback is the caller's job).
 */
import type { VisionImage } from './craftVision';
import { estimateLight } from './craftVisionAdvanced';
import {
  describeCorners, detectCorners, matchCorners, type Pt,
} from './craftVisionProjective';
import {
  rayHit, renderSceneRgba, type Scene3DIR, type Vec3,
} from './craftScene3d';
import { inspectSolid, type SolidInspection, type SolidMesh } from './craftSolid3d';

export class CraftVision3dReconHalt extends Error {
  readonly halt = true;
  constructor(m: string) { super(m); this.name = 'CraftVision3dReconHalt'; }
}
const halt = (m: string): never => { throw new CraftVision3dReconHalt(m); };
const round = (v: number, p = 4) => Math.round(v * 10 ** p) / 10 ** p;
const clamp255 = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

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

function assertImage(img: VisionImage | null | undefined, what: string): VisionImage {
  if (!img || !Number.isInteger(img.width) || !Number.isInteger(img.height)
    || img.width < 8 || img.height < 8 || img.width > 1024 || img.height > 1024
    || !Array.isArray(img.rgba) || img.rgba.length !== img.width * img.height * 4)
    halt(`${what}: invalid image (dimensions/rgba, 1024 CPU cap)`);
  const rgba = (img as VisionImage).rgba;
  for (let i = 0; i < rgba.length; i++) {
    const v = rgba[i];
    if (!Number.isFinite(v) || v < 0 || v > 255)
      halt(`${what}: invalid image (non-finite/out-of-range rgba)`);
  }
  return img as VisionImage;
}

function luminance(img: VisionImage): Float64Array {
  const n = img.width * img.height;
  const out = new Float64Array(n);
  for (let i = 0, j = 0; i < n; i++, j += 4)
    out[i] = 0.2126 * img.rgba[j] + 0.7152 * img.rgba[j + 1] + 0.0722 * img.rgba[j + 2];
  return out;
}

/** Bilinear resize (deterministic); identity when dims already match. */
function resizeImage(img: VisionImage, w: number, h: number): VisionImage {
  if (img.width === w && img.height === h) return img;
  const rgba = new Array(w * h * 4).fill(255);
  const sx = img.width / w, sy = img.height / h;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const gx = clamp((x + 0.5) * sx - 0.5, 0, img.width - 1);
    const gy = clamp((y + 0.5) * sy - 0.5, 0, img.height - 1);
    const x0 = Math.floor(gx), y0 = Math.floor(gy);
    const x1 = Math.min(img.width - 1, x0 + 1), y1 = Math.min(img.height - 1, y0 + 1);
    const fx = gx - x0, fy = gy - y0;
    const o = (y * w + x) * 4;
    for (let c = 0; c < 4; c++) {
      const top = img.rgba[(y0 * img.width + x0) * 4 + c] * (1 - fx)
        + img.rgba[(y0 * img.width + x1) * 4 + c] * fx;
      const bot = img.rgba[(y1 * img.width + x0) * 4 + c] * (1 - fx)
        + img.rgba[(y1 * img.width + x1) * 4 + c] * fx;
      rgba[o + c] = clamp255(top * (1 - fy) + bot * fy);
    }
  }
  return { width: w, height: h, rgba };
}

function medianOf(values: number[]): number {
  if (!values.length) return NaN;
  const s = [...values].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

// =====================================================================
// 1. Stereo depth: Census + SGM
// =====================================================================

export interface StereoOptions {
  focalPx?: number;
  baselineMm?: number;
  maxDisparity?: number;
  /** true = assume horizontal epipolar pair; 'auto'/false = estimate F. */
  rectified?: boolean | 'auto';
  exportMesh?: boolean;
  seed?: number;
  meshGrid?: [number, number];
}

export interface StereoResult {
  verified: false;
  width: number; height: number;
  workingWidth: number; workingHeight: number; workingScale: number;
  focalPx: number;
  baselineMm: number | null;
  scaleUnit: 'mm' | 'relative';
  maxDisparity: number;
  validFraction: number;
  occludedFraction: number;
  meanDisparityPx: number;
  medianDisparityPx: number;
  depthStats: {
    min: number; median: number; max: number; mean: number;
    unit: 'mm' | 'relative'; uncertaintyAtMedian: number;
  };
  epipolar: {
    mode: 'assumed-rectified' | 'auto-fundamental';
    meanErrorPx: number | null;
    inliers: number; matches: number;
    fundamental: number[] | null;
  };
  /** Sub-pixel disparity in ORIGINAL image px, working-grid resolution. */
  disparity: Float32Array;
  /** Depth per working pixel (mm when baseline given, else relative). */
  depth: Float32Array;
  valid: Uint8Array;
  heatmap: VisionImage;
  mesh: SolidMesh | null;
  meshInspection: SolidInspection | null;
  meshGrid: [number, number] | null;
}

/** 5x5 Census transform: 24 bits, neighbor darker than center. Invariant
 *  to monotone brightness/exposure drift between the two views. */
function censusField(lum: Float64Array, w: number, h: number): Uint32Array {
  const out = new Uint32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const c = lum[y * w + x];
    let bits = 0, bit = 0;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      if (!dx && !dy) continue;
      const nx = clamp(x + dx, 0, w - 1), ny = clamp(y + dy, 0, h - 1);
      if (lum[ny * w + nx] < c) bits |= 1 << bit;
      bit++;
    }
    out[y * w + x] = bits >>> 0;
  }
  return out;
}

function gradientMagnitude(lum: Float64Array, w: number, h: number): Float64Array {
  const out = new Float64Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const xl = Math.max(0, x - 1), xr = Math.min(w - 1, x + 1);
    const yu = Math.max(0, y - 1), yd = Math.min(h - 1, y + 1);
    const gx = (lum[y * w + xr] - lum[y * w + xl]) / (xr - xl || 1);
    const gy = (lum[yd * w + x] - lum[yu * w + x]) / (yd - yu || 1);
    out[y * w + x] = Math.hypot(gx, gy);
  }
  return out;
}

const POPCOUNT8 = new Uint8Array(256);
for (let i = 1; i < 256; i++) POPCOUNT8[i] = POPCOUNT8[i >> 1] + (i & 1);
const popcount24 = (v: number): number =>
  POPCOUNT8[v & 255] + POPCOUNT8[(v >> 8) & 255] + POPCOUNT8[(v >> 16) & 255];

interface SgmOutcome {
  disparity: Float32Array; // working px, sub-pixel
  bestCost: Float32Array;
  margin: Float32Array; // second-best (outside +-1) minus best aggregated cost
}

/**
 * Semi-global matching for one direction. sign=+1: pixel x in A matches
 * x-d in B (left view). sign=-1: x matches x+d in B (right view, for the
 * left-right consistency check). 8-path DP aggregation.
 */
function sgmDisparity(
  lumA: Float64Array, cenA: Uint32Array, gradA: Float64Array,
  cenB: Uint32Array, gradB: Float64Array,
  w: number, h: number, D: number, sign: 1 | -1,
): SgmOutcome {
  const n = w * h;
  const cost = new Float32Array(n * D);
  const INVALID = 96;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, base = i * D;
    for (let d = 0; d < D; d++) {
      const xb = x - sign * d;
      if (xb < 0 || xb >= w) { cost[base + d] = INVALID; continue; }
      const j = y * w + xb;
      const census = popcount24(cenA[i] ^ cenB[j]) / 24; // 0..1
      const grad = Math.min(1, Math.abs(gradA[i] - gradB[j]) / 48);
      cost[base + d] = 72 * census + 24 * grad;
    }
  }
  const agg = new Float32Array(n * D);
  const L = new Float32Array(n * D);
  const P1 = 8;
  const dirs: Array<[number, number]> = [
    [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1],
  ];
  for (const [dx, dy] of dirs) {
    const xs = dx >= 0
      ? Array.from({ length: w }, (_, i) => i)
      : Array.from({ length: w }, (_, i) => w - 1 - i);
    const ys = dy >= 0
      ? Array.from({ length: h }, (_, i) => i)
      : Array.from({ length: h }, (_, i) => h - 1 - i);
    for (const y of ys) for (const x of xs) {
      const i = y * w + x, base = i * D;
      const px = x - dx, py = y - dy;
      if (px < 0 || px >= w || py < 0 || py >= h) {
        for (let d = 0; d < D; d++) { L[base + d] = cost[base + d]; agg[base + d] += L[base + d]; }
        continue;
      }
      const pBase = (py * w + px) * D;
      let minPrev = Infinity;
      for (let d = 0; d < D; d++) if (L[pBase + d] < minPrev) minPrev = L[pBase + d];
      // Edge-modulated P2: depth jumps are cheap across strong luminance
      // edges, expensive inside smooth regions.
      const lumDiff = Math.abs(lumA[i] - lumA[py * w + px]);
      const P2 = lumDiff > 24 ? 14 : lumDiff > 10 ? 24 : 40;
      for (let d = 0; d < D; d++) {
        let best = L[pBase + d];
        if (d > 0) best = Math.min(best, L[pBase + d - 1] + P1);
        if (d < D - 1) best = Math.min(best, L[pBase + d + 1] + P1);
        best = Math.min(best, minPrev + P2);
        const v = cost[base + d] + best - minPrev;
        L[base + d] = v;
        agg[base + d] += v;
      }
    }
  }
  const disparity = new Float32Array(n);
  const bestCost = new Float32Array(n);
  const margin = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const base = i * D;
    let bd = 0, bc = Infinity;
    for (let d = 0; d < D; d++) if (agg[base + d] < bc) { bc = agg[base + d]; bd = d; }
    let second = Infinity;
    for (let d = 0; d < D; d++) {
      if (Math.abs(d - bd) <= 1) continue;
      if (agg[base + d] < second) second = agg[base + d];
    }
    // Parabolic sub-pixel refinement around the discrete minimum.
    let sub = bd;
    if (bd > 0 && bd < D - 1) {
      const cm = agg[base + bd - 1], c0 = agg[base + bd], cp = agg[base + bd + 1];
      const den = cm - 2 * c0 + cp;
      if (den > 1e-9) sub = bd + clamp((cm - cp) / (2 * den), -1, 1);
    }
    disparity[i] = sub;
    bestCost[i] = bc;
    margin[i] = (second === Infinity ? 0 : second - bc);
  }
  return { disparity, bestCost, margin };
}

// ------------------------------------------------- fundamental matrix (auto)
/** Jacobi eigenvalue decomposition of a symmetric matrix (row-major n*n).
 *  Returns eigenvalues + eigenvector columns. Deterministic sweeps. */
function jacobiEigen(aIn: number[], n: number): { values: number[]; vectors: number[] } {
  const a = aIn.slice();
  const v = new Array(n * n).fill(0);
  for (let i = 0; i < n; i++) v[i * n + i] = 1;
  for (let sweep = 0; sweep < 64; sweep++) {
    let off = 0;
    for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) off += a[p * n + q] ** 2;
    if (off < 1e-24) break;
    for (let p = 0; p < n - 1; p++) for (let q = p + 1; q < n; q++) {
      const apq = a[p * n + q];
      if (Math.abs(apq) < 1e-15) continue;
      const app = a[p * n + p], aqq = a[q * n + q];
      const phi = 0.5 * Math.atan2(2 * apq, aqq - app);
      const c = Math.cos(phi), s = Math.sin(phi);
      for (let k = 0; k < n; k++) {
        const akp = a[k * n + p], akq = a[k * n + q];
        a[k * n + p] = c * akp - s * akq;
        a[k * n + q] = s * akp + c * akq;
      }
      for (let k = 0; k < n; k++) {
        const apk = a[p * n + k], aqk = a[q * n + k];
        a[p * n + k] = c * apk - s * aqk;
        a[q * n + k] = s * apk + c * aqk;
      }
      for (let k = 0; k < n; k++) {
        const vkp = v[k * n + p], vkq = v[k * n + q];
        v[k * n + p] = c * vkp - s * vkq;
        v[k * n + q] = s * vkp + c * vkq;
      }
    }
  }
  return { values: Array.from({ length: n }, (_, i) => a[i * n + i]), vectors: v };
}

const mat3Mul = (a: number[], b: number[]): number[] => {
  const o = new Array(9).fill(0);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++)
    o[r * 3 + c] = a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c];
  return o;
};
const mat3Transpose = (a: number[]): number[] =>
  [a[0], a[3], a[6], a[1], a[4], a[7], a[2], a[5], a[8]];

function fundamentalFromMatches(matches: Array<{ reference: Pt; target: Pt }>): number[] {
  // Hartley normalization per view.
  const normalize = (pts: Pt[]): { T: number[]; pts: Pt[] } => {
    const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
    const cy = pts.reduce((s, p) => s + p[1], 0) / pts.length;
    const meanDist = pts.reduce((s, p) => s + Math.hypot(p[0] - cx, p[1] - cy), 0) / pts.length;
    const s = meanDist > 1e-9 ? Math.SQRT2 / meanDist : 1;
    return {
      T: [s, 0, -s * cx, 0, s, -s * cy, 0, 0, 1],
      pts: pts.map((p) => [s * (p[0] - cx), s * (p[1] - cy)] as Pt),
    };
  };
  const left = normalize(matches.map((m) => m.reference));
  const right = normalize(matches.map((m) => m.target));
  // A^T A (9x9), smallest eigenvector = F (normalized coords).
  const ata = new Array(81).fill(0);
  for (let i = 0; i < matches.length; i++) {
    const [x, y] = left.pts[i], [xp, yp] = right.pts[i];
    const row = [xp * x, xp * y, xp, yp * x, yp * y, yp, x, y, 1];
    for (let r = 0; r < 9; r++) for (let c = 0; c < 9; c++) ata[r * 9 + c] += row[r] * row[c];
  }
  const eig = jacobiEigen(ata, 9);
  let minIx = 0;
  for (let i = 1; i < 9; i++) if (eig.values[i] < eig.values[minIx]) minIx = i;
  let F = Array.from({ length: 9 }, (_, r) => eig.vectors[r * 9 + minIx]);
  // Rank-2 enforcement via SVD from eigendecomposition of F^T F.
  const ftf = mat3Mul(mat3Transpose(F), F);
  const e2 = jacobiEigen(ftf, 3);
  const order = [0, 1, 2].sort((a, b) => e2.values[b] - e2.values[a]);
  const sigma = order.map((i) => Math.sqrt(Math.max(0, e2.values[i])));
  const V = order.map((i) => [e2.vectors[i], e2.vectors[3 + i], e2.vectors[6 + i]]);
  const F2 = new Array(9).fill(0);
  for (let k = 0; k < 2; k++) {
    if (sigma[k] < 1e-12) continue;
    const fv = [0, 1, 2].map((r) => F[r * 3] * V[k][0] + F[r * 3 + 1] * V[k][1] + F[r * 3 + 2] * V[k][2]);
    const u = fv.map((v) => v / sigma[k]);
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++)
      F2[r * 3 + c] += sigma[k] * u[r] * V[k][c];
  }
  F = mat3Mul(mat3Transpose(right.T), mat3Mul(F2, left.T));
  const normF = Math.hypot(...F) || 1;
  return F.map((v) => v / normF);
}

function sampsonErrorPx(F: number[], a: Pt, b: Pt): number {
  const fx = [F[0] * a[0] + F[1] * a[1] + F[2], F[3] * a[0] + F[4] * a[1] + F[5], F[6] * a[0] + F[7] * a[1] + F[8]];
  const ftx = [F[0] * b[0] + F[3] * b[1] + F[6], F[1] * b[0] + F[4] * b[1] + F[7], F[2] * b[0] + F[5] * b[1] + F[8]];
  const num = b[0] * fx[0] + b[1] * fx[1] + fx[2];
  const den = fx[0] ** 2 + fx[1] ** 2 + ftx[0] ** 2 + ftx[1] ** 2;
  return den > 1e-18 ? Math.abs(num) / Math.sqrt(den) : Infinity;
}

function estimateEpipolar(
  left: VisionImage, right: VisionImage, seed: number,
): StereoResult['epipolar'] {
  let matches: Array<{ reference: Pt; target: Pt }>;
  try {
    const lc = describeCorners(left, detectCorners(left));
    const rc = describeCorners(right, detectCorners(right));
    matches = matchCorners(lc, rc);
  } catch {
    return halt('vision.stereo_depth rectified=auto: corner detection failed (degenerate pair)');
  }
  if (matches.length < 8)
    halt(`vision.stereo_depth rectified=auto: only ${matches.length} corner matches (need >=8; degenerate epipolar geometry)`);
  const rand = mulberry32(seed);
  let bestInliers: typeof matches = [];
  for (let iter = 0; iter < 300; iter++) {
    const idx = new Set<number>();
    while (idx.size < 8) idx.add(Math.floor(rand() * matches.length));
    const sample = [...idx].map((i) => matches[i]);
    let F: number[];
    try { F = fundamentalFromMatches(sample); } catch { continue; }
    if (F.some((v) => !Number.isFinite(v))) continue;
    const inliers = matches.filter((m) => sampsonErrorPx(F, m.reference, m.target) < 1.5);
    if (inliers.length > bestInliers.length) bestInliers = inliers;
  }
  if (bestInliers.length < 8)
    halt(`vision.stereo_depth rectified=auto: epipolar RANSAC found ${bestInliers.length} inliers (degenerate geometry)`);
  const F = fundamentalFromMatches(bestInliers);
  const errors = bestInliers.map((m) => sampsonErrorPx(F, m.reference, m.target));
  const meanError = errors.reduce((s, v) => s + v, 0) / errors.length;
  const meanVertical = bestInliers.reduce(
    (s, m) => s + Math.abs(m.reference[1] - m.target[1]), 0) / bestInliers.length;
  if (!(meanError < 2) || meanVertical > 3)
    halt(`vision.stereo_depth rectified=auto: pair is not horizontally rectified `
      + `(mean epipolar error ${round(meanError, 3)}px, mean vertical disparity ${round(meanVertical, 3)}px); `
      + 'SGM needs a rectified pair');
  return {
    mode: 'auto-fundamental',
    meanErrorPx: round(meanError, 4),
    inliers: bestInliers.length,
    matches: matches.length,
    fundamental: F.map((v) => round(v, 8)),
  };
}

// ------------------------------------------------------- relief mesh build
function reliefMesh(
  depth: Float32Array, valid: Uint8Array, w: number, h: number,
  focalWorkingPx: number, gridW: number, gridH: number,
): { mesh: SolidMesh; grid: [number, number] } {
  const gw = clamp(Math.floor(gridW), 2, w), gh = clamp(Math.floor(gridH), 2, h);
  // Sample depth on the grid (median of valid in each cell footprint).
  const sampled = new Float64Array(gw * gh).fill(NaN);
  for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) {
    const x0 = Math.floor(gx * w / gw), x1 = Math.max(x0 + 1, Math.floor((gx + 1) * w / gw));
    const y0 = Math.floor(gy * h / gh), y1 = Math.max(y0 + 1, Math.floor((gy + 1) * h / gh));
    const vals: number[] = [];
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const i = y * w + x;
      if (valid[i] && Number.isFinite(depth[i])) vals.push(depth[i]);
    }
    if (vals.length) sampled[gy * gw + gx] = medianOf(vals);
  }
  const finite = [...sampled].filter((v) => Number.isFinite(v));
  if (!finite.length) halt('vision.stereo_depth: no valid depth to build a relief mesh');
  const zRef = medianOf(finite);
  // Gentle hole fill: iterative neighbour-median diffusion, global median last.
  for (let pass = 0; pass < gw + gh; pass++) {
    let filled = 0;
    const next = Float64Array.from(sampled);
    for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) {
      const i = gy * gw + gx;
      if (Number.isFinite(sampled[i])) continue;
      const nb: number[] = [];
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const nx = gx + dx, ny = gy + dy;
        if (nx >= 0 && nx < gw && ny >= 0 && ny < gh && Number.isFinite(sampled[ny * gw + nx]))
          nb.push(sampled[ny * gw + nx]);
      }
      if (nb.length) { next[i] = medianOf(nb); filled++; }
    }
    sampled.set(next);
    if (!filled) break;
  }
  for (let i = 0; i < sampled.length; i++)
    if (!Number.isFinite(sampled[i])) sampled[i] = zRef;
  // Image-plane metric coordinates at the reference depth (grid stays
  // monotone even across depth jumps); relief height = -(Z - Zref), so
  // closer surfaces rise toward the viewer (+Z solid axis).
  const mmPerPx = zRef / Math.max(1, focalWorkingPx);
  const heights = [...sampled].map((z) => -(z - zRef));
  const hMin = Math.min(...heights), hMax = Math.max(...heights);
  const thickness = Math.max(1, 0.05 * (hMax - hMin) + 0.02 * zRef);
  const backZ = hMin - thickness;
  const vertices: SolidMesh['vertices'] = [];
  const px = (gx: number) => (gx * (w - 1) / Math.max(1, gw - 1) - (w - 1) / 2) * mmPerPx;
  const py = (gy: number) => ((h - 1) / 2 - gy * (h - 1) / Math.max(1, gh - 1)) * mmPerPx;
  for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++)
    vertices.push([px(gx), py(gy), heights[gy * gw + gx]]);
  for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++)
    vertices.push([px(gx), py(gy), backZ]);
  const front = (gx: number, gy: number) => gy * gw + gx;
  const back = (gx: number, gy: number) => gw * gh + gy * gw + gx;
  const faces: SolidMesh['faces'] = [];
  for (let gy = 0; gy < gh - 1; gy++) for (let gx = 0; gx < gw - 1; gx++) {
    // Front (+Z outward): a=TL b=TR c=BR d=BL in image rows, y up.
    const a = front(gx, gy), b = front(gx + 1, gy), c = front(gx + 1, gy + 1), d = front(gx, gy + 1);
    faces.push([a, c, b], [a, d, c]);
    const a2 = back(gx, gy), b2 = back(gx + 1, gy), c2 = back(gx + 1, gy + 1), d2 = back(gx, gy + 1);
    faces.push([a2, b2, c2], [a2, c2, d2]); // back (-Z outward)
  }
  // Side walls around the boundary loop (top row L->R, right col T->B,
  // bottom row R->L, left col B->T).
  const loop: Array<[number, number]> = [];
  for (let gx = 0; gx < gw; gx++) loop.push([gx, 0]);
  for (let gy = 1; gy < gh; gy++) loop.push([gw - 1, gy]);
  for (let gx = gw - 2; gx >= 0; gx--) loop.push([gx, gh - 1]);
  for (let gy = gh - 2; gy >= 1; gy--) loop.push([0, gy]);
  for (let i = 0; i < loop.length; i++) {
    const [x0, y0] = loop[i], [x1, y1] = loop[(i + 1) % loop.length];
    const f0 = front(x0, y0), f1 = front(x1, y1), b0 = back(x0, y0), b1 = back(x1, y1);
    faces.push([f0, f1, b1], [f0, b1, b0]);
  }
  const mesh: SolidMesh = { vertices, faces };
  const insp = inspectSolid(mesh);
  if (insp.signedVolumeMm3 < 0) {
    // Consistent but inward winding: flip every face (pairing preserved).
    mesh.faces = faces.map(([a, b, c]) => [a, c, b] as [number, number, number]);
  }
  return { mesh, grid: [gw, gh] };
}

const DEPTH_RAMP: Array<[number, number, number]> = [
  [16, 32, 160], [0, 160, 220], [0, 200, 140], [120, 220, 60], [250, 210, 40], [240, 80, 30],
];
function depthHeatmap(
  disparity: Float32Array, valid: Uint8Array, w: number, h: number,
): VisionImage {
  const vals: number[] = [];
  for (let i = 0; i < w * h; i++) if (valid[i]) vals.push(disparity[i]);
  vals.sort((a, b) => a - b);
  const lo = vals.length ? vals[Math.floor(vals.length * 0.05)] : 0;
  const hi = vals.length ? vals[Math.min(vals.length - 1, Math.floor(vals.length * 0.95))] : 1;
  const rgba = new Array(w * h * 4).fill(255);
  for (let i = 0; i < w * h; i++) {
    const o = i * 4;
    if (!valid[i]) { // occluded/invalid: dark magenta, never fabricated depth
      rgba[o] = 64; rgba[o + 1] = 0; rgba[o + 2] = 64; continue;
    }
    const t = clamp((disparity[i] - lo) / Math.max(1e-9, hi - lo), 0, 1);
    const seg = Math.min(DEPTH_RAMP.length - 2, Math.floor(t * (DEPTH_RAMP.length - 1)));
    const f = t * (DEPTH_RAMP.length - 1) - seg;
    for (let c = 0; c < 3; c++)
      rgba[o + c] = clamp255(DEPTH_RAMP[seg][c] * (1 - f) + DEPTH_RAMP[seg + 1][c] * f);
  }
  return { width: w, height: h, rgba };
}

export function stereoDepthVision(
  leftIn: VisionImage, rightIn: VisionImage, opts: StereoOptions = {},
): StereoResult {
  const left = assertImage(leftIn, 'vision.stereo_depth left');
  const right = assertImage(rightIn, 'vision.stereo_depth right');
  if (left.width !== right.width || left.height !== right.height)
    halt(`vision.stereo_depth: dimension mismatch left ${left.width}x${left.height} `
      + `vs right ${right.width}x${right.height} (rectified pair must share dimensions)`);
  const maxDisparity = opts.maxDisparity ?? 32;
  if (!Number.isInteger(maxDisparity) || maxDisparity < 4 || maxDisparity > 96)
    halt(`vision.stereo_depth maxDisparity ${maxDisparity} outside integer 4..96`);
  const focalPx = opts.focalPx ?? 0.85 * Math.max(left.width, left.height);
  if (!(focalPx > 0) || !Number.isFinite(focalPx))
    halt(`vision.stereo_depth focalPx ${focalPx} must be positive`);
  const baselineMm = opts.baselineMm ?? null;
  if (baselineMm !== null && (!(baselineMm > 0) || !Number.isFinite(baselineMm)))
    halt(`vision.stereo_depth baselineMm ${baselineMm} must be positive`);
  const seed = Math.floor(opts.seed ?? 1337);

  const epipolar: StereoResult['epipolar'] = (opts.rectified === 'auto' || opts.rectified === false)
    ? estimateEpipolar(left, right, seed)
    : { mode: 'assumed-rectified', meanErrorPx: null, inliers: 0, matches: 0, fundamental: null };

  // Working-grid cap: SGM volume is w*h*D; keep it bounded on CPU.
  const scale = Math.min(
    1, 512 / Math.max(left.width, left.height),
    Math.sqrt(6_000_000 / (left.width * left.height * maxDisparity)),
  );
  const ww = Math.max(16, Math.round(left.width * scale));
  const wh = Math.max(16, Math.round(left.height * scale));
  const workScale = ww / left.width;
  const D = clamp(Math.ceil(maxDisparity * workScale), 4, 96);
  const L = resizeImage(left, ww, wh), R = resizeImage(right, ww, wh);
  const lumL = luminance(L), lumR = luminance(R);
  const meanLum = lumL.reduce((s, v) => s + v, 0) / lumL.length;
  const stdLum = Math.sqrt(lumL.reduce((s, v) => s + (v - meanLum) ** 2, 0) / lumL.length);
  if (stdLum < 2)
    halt(`vision.stereo_depth: flat/textureless pair (luminance std ${round(stdLum, 3)}); no matchable texture`);
  const cenL = censusField(lumL, ww, wh), cenR = censusField(lumR, ww, wh);
  const gradL = gradientMagnitude(lumL, ww, wh), gradR = gradientMagnitude(lumR, ww, wh);
  const leftMap = sgmDisparity(lumL, cenL, gradL, cenR, gradR, ww, wh, D, 1);
  const rightMap = sgmDisparity(lumR, cenR, gradR, cenL, gradL, ww, wh, D, -1);

  const n = ww * wh;
  const valid = new Uint8Array(n);
  const disparity = new Float32Array(n); // original px
  const depth = new Float32Array(n);
  const B = baselineMm ?? 1;
  let validCount = 0, occludedCount = 0;
  const validDisp: number[] = [], validDepth: number[] = [];
  for (let y = 0; y < wh; y++) for (let x = 0; x < ww; x++) {
    const i = y * ww + x;
    const dWork = leftMap.disparity[i];
    disparity[i] = dWork / workScale;
    // Uniqueness margin + minimum disparity gate (textureless => invalid).
    let ok = dWork > 0.5 && leftMap.margin[i] > 4;
    if (ok) {
      const xr = Math.round(x - dWork);
      if (xr < 0 || xr >= ww || Math.abs(dWork - rightMap.disparity[y * ww + xr]) > 1.5) {
        ok = false; occludedCount++;
      }
    }
    if (ok) {
      valid[i] = 1; validCount++;
      const z = focalPx * B / disparity[i];
      depth[i] = z;
      validDisp.push(disparity[i]); validDepth.push(z);
    } else {
      depth[i] = NaN;
    }
  }
  const validFraction = validCount / n;
  if (validFraction < 0.05)
    halt(`vision.stereo_depth: validFraction ${round(validFraction)} < 0.05 `
      + '(flat/textureless or unmatchable pair); refusing to fabricate depth');
  const medianDisp = medianOf(validDisp);
  const medianDepth = medianOf(validDepth);
  const meanDisp = validDisp.reduce((s, v) => s + v, 0) / validDisp.length;
  const meanDepth = validDepth.reduce((s, v) => s + v, 0) / validDepth.length;
  const sortedDepth = [...validDepth].sort((a, b) => a - b);
  const heatmap = depthHeatmap(leftMap.disparity, valid, ww, wh);

  let mesh: SolidMesh | null = null;
  let meshInspection: SolidInspection | null = null;
  let meshGrid: [number, number] | null = null;
  if (opts.exportMesh !== false) {
    const built = reliefMesh(depth, valid, ww, wh, focalPx * workScale,
      opts.meshGrid?.[0] ?? 40, opts.meshGrid?.[1] ?? 30);
    mesh = built.mesh; meshGrid = built.grid;
    meshInspection = inspectSolid(mesh);
    if (!meshInspection.watertight || meshInspection.eulerCharacteristic !== 2)
      halt(`vision.stereo_depth: relief mesh failed topology check `
        + `(watertight ${meshInspection.watertight}, Euler ${meshInspection.eulerCharacteristic})`);
  }
  return {
    verified: false,
    width: left.width, height: left.height,
    workingWidth: ww, workingHeight: wh, workingScale: round(workScale, 6),
    focalPx: round(focalPx, 3),
    baselineMm,
    scaleUnit: baselineMm !== null ? 'mm' : 'relative',
    maxDisparity,
    validFraction: round(validFraction),
    occludedFraction: round(occludedCount / n),
    meanDisparityPx: round(meanDisp, 3),
    medianDisparityPx: round(medianDisp, 3),
    depthStats: {
      min: round(sortedDepth[0], 3),
      median: round(medianDepth, 3),
      max: round(sortedDepth[sortedDepth.length - 1], 3),
      mean: round(meanDepth, 3),
      unit: baselineMm !== null ? 'mm' : 'relative',
      // sigma_Z = 0.5 * Z^2 / (f * B) for +-0.5px disparity uncertainty.
      uncertaintyAtMedian: round(0.5 * medianDepth ** 2 / (focalPx * B), 3),
    },
    epipolar,
    disparity, depth, valid, heatmap,
    mesh, meshInspection, meshGrid,
  };
}

// =====================================================================
// 2. Inverse fit: analysis-by-synthesis primitive recovery
// =====================================================================

export type InverseKind = 'box' | 'sphere' | 'cylinder';
export interface InverseFitOptions {
  kind?: InverseKind | 'auto';
  fovDeg?: number;
  focalPx?: number;
  seed?: number;
}
export interface InverseFitResult {
  verified: false;
  kind: InverseKind;
  params: Record<string, unknown>;
  sceneSpec: string;
  solidSpec: string | null;
  scene: Scene3DIR;
  silhouetteIoU: number;
  edgeChamferPx: number;
  rgbRmse: number;
  psnrDb: number;
  mdlScore: number;
  candidatesTried: number;
  candidates: Array<{
    kind: InverseKind; loss: number; mdlScore: number; silhouetteIoU: number;
    /** Interior shading-gradient curvature residual vs this kind's
     *  analytic profile (planar-linear vs cylindrical-cosine). */
    curvatureResidual: number;
  }>;
  /** Observed shading gradient-jump concentration (horizontal /
   *  vertical top-3 share, 0..1): planar ridge ≈0.7, cosine ≈0.25. */
  shadingCurvature: { horizontal: number; vertical: number };
  /** Side-by-side target | fitted | residual at the working grid. */
  image: VisionImage;
  fittedImage: VisionImage;
  workingWidth: number; workingHeight: number;
  foregroundFraction: number;
  bbox: [number, number, number, number];
  estimatedLightDir: [number, number, number];
  albedo: [number, number, number];
  roughness: number;
}

function otsuThreshold(values: Float64Array, cap: number): number {
  const hist = new Array(256).fill(0);
  for (const v of values) hist[clamp(Math.round(v / cap * 255), 0, 255)]++;
  const n = values.length;
  let sum = 0;
  for (let t = 0; t < 256; t++) sum += t * hist[t];
  let sumB = 0, wB = 0, best = -1, threshold = 127;
  for (let t = 0; t < 256; t++) {
    wB += hist[t]; if (!wB) continue;
    const wF = n - wB; if (!wF) break;
    sumB += t * hist[t];
    const between = wB * wF * (sumB / wB - (sum - sumB) / wF) ** 2;
    if (between > best) { best = between; threshold = t; }
  }
  return threshold / 255 * cap;
}

interface Segmentation {
  mask: Uint8Array; fraction: number;
  bbox: [number, number, number, number];
  centroid: [number, number];
  meanRgb: [number, number, number];
}

function segmentForeground(img: VisionImage): Segmentation {
  const { width: w, height: h } = img;
  // Border color model: mean + diagonal covariance (Mahalanobis distance).
  const border: number[] = [];
  for (let x = 0; x < w; x++) { border.push(x, (h - 1) * w + x); }
  for (let y = 0; y < h; y++) { border.push(y * w, y * w + w - 1); }
  const mean = [0, 0, 0], varr = [0, 0, 0];
  for (const i of border) for (let c = 0; c < 3; c++) mean[c] += img.rgba[i * 4 + c];
  for (let c = 0; c < 3; c++) mean[c] /= border.length;
  for (const i of border) for (let c = 0; c < 3; c++)
    varr[c] += (img.rgba[i * 4 + c] - mean[c]) ** 2;
  for (let c = 0; c < 3; c++) varr[c] = varr[c] / border.length + 64;
  const dist = new Float64Array(w * h);
  let maxDist = 0;
  for (let i = 0; i < w * h; i++) {
    let d2 = 0;
    for (let c = 0; c < 3; c++) d2 += (img.rgba[i * 4 + c] - mean[c]) ** 2 / varr[c];
    dist[i] = Math.sqrt(d2);
    if (dist[i] > maxDist) maxDist = dist[i];
  }
  if (maxDist < 2.5)
    halt('vision.inverse_fit: flat/empty image (no foreground object stands out from the border)');
  const t = Math.max(otsuThreshold(dist, Math.min(maxDist, 16)), 2.2);
  let mask = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    let euclid = 0;
    for (let c = 0; c < 3; c++) euclid += (img.rgba[i * 4 + c] - mean[c]) ** 2;
    mask[i] = dist[i] > t && Math.sqrt(euclid) > 18 ? 1 : 0;
  }
  // Keep the largest connected component when it dominates (object vs
  // shadow/texture specks); otherwise keep the whole mask (fit will judge).
  const label = new Int32Array(w * h).fill(-1);
  const comps: number[][] = [];
  for (let s = 0; s < w * h; s++) {
    if (!mask[s] || label[s] >= 0) continue;
    const id = comps.length, stack = [s], pts: number[] = [];
    label[s] = id;
    while (stack.length) {
      const i = stack.pop() as number; pts.push(i);
      const x = i % w, y = Math.floor(i / w);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const j = ny * w + nx;
        if (mask[j] && label[j] < 0) { label[j] = id; stack.push(j); }
      }
    }
    comps.push(pts);
  }
  const fgTotal = comps.reduce((s, c) => s + c.length, 0);
  if (!fgTotal) halt('vision.inverse_fit: no foreground object segmented');
  comps.sort((a, b) => b.length - a.length);
  if (comps[0].length >= 0.5 * fgTotal) {
    mask = new Uint8Array(w * h);
    for (const i of comps[0]) mask[i] = 1;
  }
  // Fill interior holes (background flood from the border).
  const reached = new Uint8Array(w * h);
  const stack: number[] = [];
  for (const i of border) if (!mask[i] && !reached[i]) { reached[i] = 1; stack.push(i); }
  while (stack.length) {
    const i = stack.pop() as number;
    const x = i % w, y = Math.floor(i / w);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const j = ny * w + nx;
      if (!mask[j] && !reached[j]) { reached[j] = 1; stack.push(j); }
    }
  }
  for (let i = 0; i < w * h; i++) if (!mask[i] && !reached[i]) mask[i] = 1;

  let count = 0, minX = w, minY = h, maxX = -1, maxY = -1, sx = 0, sy = 0;
  const rgb = [0, 0, 0];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (!mask[i]) continue;
    count++; sx += x; sy += y;
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    for (let c = 0; c < 3; c++) rgb[c] += img.rgba[i * 4 + c];
  }
  const fraction = count / (w * h);
  if (fraction < 0.01 || fraction > 0.9)
    halt(`vision.inverse_fit: foreground fraction ${round(fraction)} outside [0.01,0.9] (no single object)`);
  return {
    mask, fraction,
    bbox: [minX, minY, maxX - minX + 1, maxY - minY + 1],
    centroid: [sx / count, sy / count],
    meanRgb: rgb.map((v) => v / count) as [number, number, number],
  };
}

/** Two-pass chamfer distance transform to the nearest boundary pixel. */
function boundaryDistance(mask: Uint8Array, w: number, h: number): Float64Array {
  const INF = 1e9;
  const dt = new Float64Array(w * h).fill(INF);
  const isBoundary = (x: number, y: number): boolean => {
    if (!mask[y * w + x]) return false;
    return x === 0 || y === 0 || x === w - 1 || y === h - 1
      || !mask[y * w + x - 1] || !mask[y * w + x + 1]
      || !mask[(y - 1) * w + x] || !mask[(y + 1) * w + x];
  };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++)
    if (isBoundary(x, y)) dt[y * w + x] = 0;
  const D1 = 1, D2 = Math.SQRT2;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (x > 0) dt[i] = Math.min(dt[i], dt[i - 1] + D1);
    if (y > 0) dt[i] = Math.min(dt[i], dt[i - w] + D1);
    if (x > 0 && y > 0) dt[i] = Math.min(dt[i], dt[i - w - 1] + D2);
    if (x < w - 1 && y > 0) dt[i] = Math.min(dt[i], dt[i - w + 1] + D2);
  }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) {
    const i = y * w + x;
    if (x < w - 1) dt[i] = Math.min(dt[i], dt[i + 1] + D1);
    if (y < h - 1) dt[i] = Math.min(dt[i], dt[i + w] + D1);
    if (x < w - 1 && y < h - 1) dt[i] = Math.min(dt[i], dt[i + w + 1] + D2);
    if (x > 0 && y < h - 1) dt[i] = Math.min(dt[i], dt[i + w - 1] + D2);
  }
  return dt;
}

function maskBoundaryPoints(mask: Uint8Array, w: number, h: number): number[] {
  const pts: number[] = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (!mask[i]) continue;
    if (x === 0 || y === 0 || x === w - 1 || y === h - 1
      || !mask[i - 1] || !mask[i + 1] || !mask[i - w] || !mask[i + w]) pts.push(i);
  }
  return pts;
}

interface FitCamera { w: number; h: number; focal: number; dist: number }
const CAM_DIST = 7;

/**
 * Analytic ray-primitive silhouette. Camera at (0,0,CAM_DIST) looking at
 * the origin plane; object centre (cx,cy,0), rotation Ry(yaw)·Rx(pitch)
 * matching craftScene3d's rotationDeg=[pitch,yaw,0] convention.
 * Parameter vectors:
 *   sphere:   [cx, cy, r]
 *   box:      [cx, cy, sx, sy, sz, yawDeg, pitchDeg]
 *   cylinder: [cx, cy, r, height, pitchDeg]  (axis = local Y)
 */
function silhouetteMask(kind: InverseKind, p: number[], cam: FitCamera): Uint8Array {
  const { w, h, focal } = cam;
  const mask = new Uint8Array(w * h);
  const cx = p[0], cy = p[1];
  const yaw = (kind === 'box' ? p[5] : 0) * Math.PI / 180;
  const pitch = (kind === 'box' ? p[6] : kind === 'cylinder' ? p[4] : 0) * Math.PI / 180;
  const cyaw = Math.cos(yaw), syaw = Math.sin(yaw);
  const cpit = Math.cos(pitch), spit = Math.sin(pitch);
  // Local ray = Rx(-pitch) · Ry(-yaw) · (world - centre).
  const toLocal = (v: Vec3): Vec3 => {
    const x1 = cyaw * v[0] - syaw * v[2];
    const z1 = syaw * v[0] + cyaw * v[2];
    return [x1, cpit * v[1] + spit * z1, -spit * v[1] + cpit * z1];
  };
  const origin = toLocal([-cx, -cy, CAM_DIST]);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dirW: Vec3 = [(x + 0.5 - w / 2) / focal, -(y + 0.5 - h / 2) / focal, -1];
    const d = toLocal(dirW);
    const o = origin;
    let hit = false;
    if (kind === 'sphere') {
      const r = p[2];
      const a = d[0] ** 2 + d[1] ** 2 + d[2] ** 2;
      const b = 2 * (o[0] * d[0] + o[1] * d[1] + o[2] * d[2]);
      const c = o[0] ** 2 + o[1] ** 2 + o[2] ** 2 - r * r;
      hit = b * b - 4 * a * c >= 0 && -b > 0;
    } else if (kind === 'box') {
      const half = [p[2] / 2, p[3] / 2, p[4] / 2];
      let t0 = -Infinity, t1 = Infinity;
      hit = true;
      for (let axis = 0; axis < 3; axis++) {
        if (Math.abs(d[axis]) < 1e-12) {
          if (o[axis] < -half[axis] || o[axis] > half[axis]) { hit = false; break; }
          continue;
        }
        let ta = (-half[axis] - o[axis]) / d[axis];
        let tb = (half[axis] - o[axis]) / d[axis];
        if (ta > tb) [ta, tb] = [tb, ta];
        t0 = Math.max(t0, ta); t1 = Math.min(t1, tb);
        if (t1 < t0) { hit = false; break; }
      }
      hit = hit && t1 > 0;
    } else {
      const r = p[2], hh = p[3] / 2;
      const a = d[0] ** 2 + d[2] ** 2;
      if (a > 1e-12) {
        const b = 2 * (o[0] * d[0] + o[2] * d[2]);
        const c = o[0] ** 2 + o[2] ** 2 - r * r;
        const disc = b * b - 4 * a * c;
        if (disc >= 0) {
          const sq = Math.sqrt(disc);
          for (const t of [(-b - sq) / (2 * a), (-b + sq) / (2 * a)]) {
            if (t > 0 && Math.abs(o[1] + t * d[1]) <= hh) { hit = true; break; }
          }
        }
      }
      if (!hit && Math.abs(d[1]) > 1e-12) {
        for (const capY of [-hh, hh]) {
          const t = (capY - o[1]) / d[1];
          if (t > 0 && (o[0] + t * d[0]) ** 2 + (o[2] + t * d[2]) ** 2 <= r * r) { hit = true; break; }
        }
      }
    }
    mask[y * w + x] = hit ? 1 : 0;
  }
  return mask;
}

interface FitEval { loss: number; iou: number; chamfer: number }

function evaluateFit(
  kind: InverseKind, p: number[], cam: FitCamera,
  targetMask: Uint8Array, targetDt: Float64Array, targetBoundary: number[],
): FitEval {
  const mask = silhouetteMask(kind, p, cam);
  let inter = 0, union = 0;
  for (let i = 0; i < mask.length; i++) {
    if (mask[i] && targetMask[i]) inter++;
    if (mask[i] || targetMask[i]) union++;
  }
  const iou = union ? inter / union : 0;
  const candBoundary = maskBoundaryPoints(mask, cam.w, cam.h);
  let chamfer = 12; // empty candidate: heavy but finite
  if (candBoundary.length && targetBoundary.length) {
    const candDt = boundaryDistance(mask, cam.w, cam.h);
    const forward = candBoundary.reduce((s, i) => s + targetDt[i], 0) / candBoundary.length;
    const backward = targetBoundary.reduce((s, i) => s + candDt[i], 0) / targetBoundary.length;
    chamfer = (forward + backward) / 2;
  }
  return { loss: (1 - iou) + 0.03 * chamfer, iou, chamfer };
}

/** Deterministic Nelder–Mead with bound clamping + quadratic penalty. */
function nelderMead(
  start: number[], steps: number[], bounds: Array<[number, number]>,
  objective: (p: number[]) => number, maxIter: number,
): { p: number[]; value: number; evaluations: number } {
  const n = start.length;
  let evaluations = 0;
  const evalAt = (p: number[]): number => {
    evaluations++;
    let penalty = 0;
    const clamped = p.map((v, i) => {
      const [lo, hi] = bounds[i];
      if (v < lo) penalty += (lo - v) ** 2;
      if (v > hi) penalty += (v - hi) ** 2;
      return clamp(v, lo, hi);
    });
    return objective(clamped) + 10 * penalty;
  };
  let simplex: Array<{ p: number[]; v: number }> = [{ p: start.slice(), v: evalAt(start) }];
  for (let i = 0; i < n; i++) {
    const p = start.slice(); p[i] += steps[i];
    simplex.push({ p, v: evalAt(p) });
  }
  for (let iter = 0; iter < maxIter; iter++) {
    simplex.sort((a, b) => a.v - b.v);
    const centroid = new Array(n).fill(0);
    for (let i = 0; i < n; i++) for (let k = 0; k < n; k++) centroid[k] += simplex[i].p[k] / n;
    const worst = simplex[n];
    const reflected = centroid.map((c, k) => c + (c - worst.p[k]));
    const vReflected = evalAt(reflected);
    if (vReflected < simplex[0].v) {
      const expanded = centroid.map((c, k) => c + 2 * (c - worst.p[k]));
      const vExpanded = evalAt(expanded);
      simplex[n] = vExpanded < vReflected
        ? { p: expanded, v: vExpanded } : { p: reflected, v: vReflected };
    } else if (vReflected < simplex[n - 1].v) {
      simplex[n] = { p: reflected, v: vReflected };
    } else {
      const contracted = centroid.map((c, k) => c + 0.5 * (worst.p[k] - c));
      const vContracted = evalAt(contracted);
      if (vContracted < worst.v) {
        simplex[n] = { p: contracted, v: vContracted };
      } else {
        for (let i = 1; i <= n; i++) {
          simplex[i].p = simplex[i].p.map((v, k) => simplex[0].p[k] + 0.5 * (v - simplex[0].p[k]));
          simplex[i].v = evalAt(simplex[i].p);
        }
      }
    }
    const spread = Math.max(...simplex.map((s) => Math.abs(s.v - simplex[0].v)));
    if (spread < 1e-7) break;
  }
  simplex.sort((a, b) => a.v - b.v);
  const p = simplex[0].p.map((v, i) => clamp(v, bounds[i][0], bounds[i][1]));
  return { p, value: objective(p), evaluations };
}

const PARAM_COUNT: Record<InverseKind, number> = { sphere: 3, cylinder: 5, box: 7 };

/**
 * Interior shading-gradient curvature concentration of the target
 * silhouette. A planar face is luminance-linear, so a box profile is
 * piecewise-linear: its gradient jumps are concentrated at the ridge
 * between faces (top-3 |Δgradient| share ≈ 0.7). A cylinder's cosine
 * falloff spreads gradient change smoothly across the profile
 * (share ≈ 0.25 horizontally, flat/planar vertically); a sphere
 * spreads it in both directions. A flat profile (range < 8) is
 * planar evidence (concentration 1). Deterministic, O(w·h) once per
 * fit — discriminates box vs cylinder when silhouettes are
 * near-identical rectangles. (A plain quadratic-coefficient κ
 * misreads a two-face rotated box as curved; concentration does not.)
 */
export function shadingCurvature(
  img: VisionImage, mask: Uint8Array,
): { horizontal: number; vertical: number } {
  const { width: w, height: h } = img;
  const lum = luminance(img);
  const profileKappa = (samples: Array<[number, number]>): number | null => {
    if (samples.length < 5) return null;
    let lo = Infinity, hi = -Infinity;
    for (const [, l] of samples) { lo = Math.min(lo, l); hi = Math.max(hi, l); }
    if (hi - lo < 8) return 1; // flat profile: planar
    // Smooth 1spp shading noise / specular spikes before gradients:
    // a true planar ridge survives [1,2,1] blur, pixel noise does not.
    let prof = samples.map(([, l]) => l);
    for (let pass = 0; pass < 2; pass++) {
      prof = prof.map((v, i) =>
        ((prof[Math.max(0, i - 1)] + 2 * v + prof[Math.min(prof.length - 1, i + 1)]) / 4));
    }
    const smoothed: Array<[number, number]> = samples.map(([u], i) => [u, prof[i]]);
    const grads: number[] = [];
    for (let i = 1; i < smoothed.length; i++)
      grads.push(smoothed[i][1] - smoothed[i - 1][1]);
    const jumps: number[] = [];
    for (let i = 1; i < grads.length; i++)
      jumps.push(Math.abs(grads[i] - grads[i - 1]));
    const total = jumps.reduce((s, v) => s + v, 0);
    if (total < 1e-9) return 1;
    jumps.sort((a, b) => b - a);
    const top3 = jumps.slice(0, 3).reduce((s, v) => s + v, 0);
    return Math.min(1, top3 / total);
  };
  const median = (xs: number[]): number =>
    xs.length ? xs.sort((a, b) => a - b)[Math.floor(xs.length / 2)] : 0;
  const hKappas: number[] = [], vKappas: number[] = [];
  for (let y = 0; y < h; y++) {
    const xs: number[] = [];
    for (let x = 0; x < w; x++) if (mask[y * w + x]) xs.push(x);
    if (xs.length < 6) continue;
    // Small silhouettes (a standard box is ~10px wide on the working
    // grid) need a 1px inset or every profile is skipped and the
    // curvature reads 0 — no evidence, misread as curved.
    const inset = xs.length >= 14 ? 2 : 1;
    const x0 = xs[0] + inset, x1 = xs[xs.length - 1] - inset;
    if (x1 - x0 < 4) continue;
    const samples: Array<[number, number]> = [];
    for (let x = x0; x <= x1; x++)
      samples.push([(2 * (x - x0)) / (x1 - x0) - 1, lum[y * w + x]]);
    const k = profileKappa(samples);
    if (k !== null) hKappas.push(k);
  }
  for (let x = 0; x < w; x++) {
    const ys: number[] = [];
    for (let y = 0; y < h; y++) if (mask[y * w + x]) ys.push(y);
    if (ys.length < 6) continue;
    const inset = ys.length >= 14 ? 2 : 1;
    const y0 = ys[0] + inset, y1 = ys[ys.length - 1] - inset;
    if (y1 - y0 < 4) continue;
    const samples: Array<[number, number]> = [];
    for (let y = y0; y <= y1; y++)
      samples.push([(2 * (y - y0)) / (y1 - y0) - 1, lum[y * w + x]]);
    const k = profileKappa(samples);
    if (k !== null) vKappas.push(k);
  }
  return { horizontal: round(median(hKappas)), vertical: round(median(vKappas)) };
}

/** Analytic expected gradient-jump concentration per primitive:
 *  planar ridge-concentrated vs cosine-spread. */
const EXPECTED_CURVATURE: Record<InverseKind, { horizontal: number; vertical: number }> = {
  box: { horizontal: 0.7, vertical: 0.7 },
  cylinder: { horizontal: 0.25, vertical: 0.85 },
  sphere: { horizontal: 0.25, vertical: 0.25 },
};

/** Analytic silhouette rectangularity (mask area / bbox area):
 *  sphere = pi/4, cylinder = rectangle + elliptical cap, box =
 *  near-rectangle (rotation lowers it). Sharp-corner evidence that
 *  separates a box from a sphere when IoU alone ties. */
const EXPECTED_RECTANGULARITY: Record<InverseKind, number> = {
  box: 0.88, cylinder: 0.9, sphere: Math.PI / 4,
};

/**
 * Light direction from foreground shading only: magnitude-weighted mean
 * luminance gradient inside the segmented silhouette (gradient points
 * toward the brighter side = toward the light). estimateLight over the
 * whole frame is background-gradient dominated on studio renders, so it
 * is the fallback when foreground shading is too weak to read.
 */
function estimateForegroundLight(
  img: VisionImage, mask: Uint8Array,
): [number, number, number] | null {
  const { width: w, height: h } = img;
  const lum = luminance(img);
  // 3x3 blur x2 (deterministic) to suppress per-pixel shading noise.
  let field = lum;
  for (let pass = 0; pass < 2; pass++) {
    const next = new Float64Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let sum = 0, count = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        sum += field[ny * w + nx]; count++;
      }
      next[y * w + x] = sum / count;
    }
    field = next;
  }
  let gx = 0, gy = 0, mag = 0;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    if (!mask[i] || !mask[i - 1] || !mask[i + 1] || !mask[i - w] || !mask[i + w]) continue;
    const dx = (field[i + 1] - field[i - 1]) / 2;
    const dy = (field[i + w] - field[i - w]) / 2;
    const m = Math.hypot(dx, dy);
    gx += dx * m; gy += dy * m; mag += m;
  }
  const gl = Math.hypot(gx, gy);
  if (mag < 1e-6 || gl / mag < 0.05) return null;
  const dir: [number, number, number] = [gx / gl * 0.75, gy / gl * 0.75, 0.65];
  const dl = Math.hypot(...dir);
  return dir.map((v) => round(v / dl)) as [number, number, number];
}

export function inverseFitVision(imgIn: VisionImage, opts: InverseFitOptions = {}): InverseFitResult {
  const img = assertImage(imgIn, 'vision.inverse_fit');
  const kindOpt = opts.kind ?? 'auto';
  if (!['auto', 'box', 'sphere', 'cylinder'].includes(kindOpt))
    halt(`vision.inverse_fit kind "${kindOpt}" invalid (auto|box|sphere|cylinder)`);
  if (opts.fovDeg !== undefined && !(opts.fovDeg > 0 && opts.fovDeg < 180))
    halt(`vision.inverse_fit fovDeg ${opts.fovDeg} outside (0,180)`);
  if (opts.focalPx !== undefined && !(opts.focalPx > 0))
    halt(`vision.inverse_fit focalPx ${opts.focalPx} must be positive`);

  // 64x48 working grid (aspect preserved).
  const workScale = Math.min(1, 64 / img.width, 48 / img.height);
  const ww = Math.max(16, Math.round(img.width * workScale));
  const wh = Math.max(16, Math.round(img.height * workScale));
  const work = resizeImage(img, ww, wh);
  const focal = opts.focalPx !== undefined
    ? opts.focalPx * (wh / img.height)
    : (wh / 2) / Math.tan(((opts.fovDeg ?? 42) * Math.PI / 180) / 2);
  const cam: FitCamera = { w: ww, h: wh, focal, dist: CAM_DIST };

  const seg = segmentForeground(work);
  const targetDt = boundaryDistance(seg.mask, ww, wh);
  const targetBoundary = maskBoundaryPoints(seg.mask, ww, wh);
  const frameLight = estimateLight(work);
  const fgLightDir = estimateForegroundLight(work, seg.mask);
  const light = fgLightDir
    ? { ...frameLight, estimatedLightDir: fgLightDir }
    : frameLight;

  // Analytic seed: back-project bbox/centroid onto the z=0 plane.
  const worldPerPx = CAM_DIST / focal;
  const seedCx = (seg.centroid[0] + 0.5 - ww / 2) * worldPerPx;
  const seedCy = -(seg.centroid[1] + 0.5 - wh / 2) * worldPerPx;
  const bboxW = seg.bbox[2] * worldPerPx, bboxH = seg.bbox[3] * worldPerPx;

  const seedsFor = (kind: InverseKind): Array<{ p: number[]; steps: number[]; bounds: Array<[number, number]> }> => {
    if (kind === 'sphere') {
      const r = Math.max(0.08, (bboxW + bboxH) / 4);
      return [{
        p: [seedCx, seedCy, r], steps: [0.12, 0.12, 0.15],
        bounds: [[-3.5, 3.5], [-3.5, 3.5], [0.05, 4]],
      }];
    }
    if (kind === 'cylinder') {
      return [-15, 0, 15].map((pitch) => ({
        p: [seedCx, seedCy, Math.max(0.08, bboxW / 2), Math.max(0.12, bboxH), pitch],
        steps: [0.12, 0.12, 0.12, 0.18, 7],
        bounds: [[-3.5, 3.5], [-3.5, 3.5], [0.05, 3], [0.08, 5], [-60, 60]] as Array<[number, number]>,
      }));
    }
    const out: Array<{ p: number[]; steps: number[]; bounds: Array<[number, number]> }> = [];
    for (const yaw of [-45, -25, 0, 25, 45]) for (const pitch of [-20, 0]) {
      out.push({
        p: [seedCx, seedCy, Math.max(0.15, bboxW * 0.85), Math.max(0.15, bboxH * 0.9),
          Math.max(0.15, Math.min(bboxW, bboxH) * 0.7), yaw, pitch],
        steps: [0.12, 0.12, 0.18, 0.18, 0.18, 8, 7],
        bounds: [[-3.5, 3.5], [-3.5, 3.5], [0.08, 5], [0.08, 5], [0.08, 5], [-80, 80], [-60, 60]],
      });
    }
    return out;
  };

  const kinds: InverseKind[] = kindOpt === 'auto' ? ['sphere', 'cylinder', 'box'] : [kindOpt];
  const curvature = shadingCurvature(work, seg.mask);
  const rectangularity = (() => {
    let area = 0;
    for (const v of seg.mask) if (v) area++;
    const [bx, by, bw, bh] = seg.bbox;
    void bx; void by;
    return bw > 0 && bh > 0 ? area / (bw * bh) : 0;
  })();
  const curvatureResidualOf = (kind: InverseKind): number => {
    const exp = EXPECTED_CURVATURE[kind];
    return (Math.abs(curvature.horizontal - exp.horizontal)
      + Math.abs(curvature.vertical - exp.vertical)) / 2;
  };
  let candidatesTried = 0;
  const fitted: Array<{
    kind: InverseKind; p: number[]; eval: FitEval; mdlScore: number;
    curvatureResidual: number;
  }> = [];
  for (const kind of kinds) {
    const seeds = seedsFor(kind)
      .map((s) => ({ ...s, seedEval: evaluateFit(kind, s.p, cam, seg.mask, targetDt, targetBoundary) }))
      .sort((a, b) => a.seedEval.loss - b.seedEval.loss)
      .slice(0, kind === 'box' ? 2 : 1);
    candidatesTried += seedsFor(kind).length;
    let best: { p: number[]; eval: FitEval } | null = null;
    for (const seed of seeds) {
      const result = nelderMead(seed.p, seed.steps, seed.bounds,
        (p) => evaluateFit(kind, p, cam, seg.mask, targetDt, targetBoundary).loss,
        kind === 'box' ? 260 : 200);
      candidatesTried += result.evaluations;
      const ev = evaluateFit(kind, result.p, cam, seg.mask, targetDt, targetBoundary);
      if (!best || ev.loss < best.eval.loss) best = { p: result.p, eval: ev };
    }
    const b = best as { p: number[]; eval: FitEval };
    const curvatureResidual = curvatureResidualOf(kind);
    fitted.push({
      kind, p: b.p, eval: b.eval, curvatureResidual,
      // MDL: fit loss + per-parameter complexity + shading-curvature
      // and silhouette-rectangularity residuals (small weights: tip
      // near-identical silhouettes, never override a clear win).
      mdlScore: b.eval.loss + 0.004 * PARAM_COUNT[kind] + 0.01 * curvatureResidual
        + 0.15 * Math.abs(rectangularity - EXPECTED_RECTANGULARITY[kind]),
    });
  }
  fitted.sort((a, b) => a.mdlScore - b.mdlScore);
  const winner = fitted[0];
  if (winner.eval.iou < 0.55)
    halt(`vision.inverse_fit: best silhouette IoU ${round(winner.eval.iou, 3)} < 0.55 `
      + `(${winner.kind}); refusing to hallucinate a 3D fit on an unsupported scene`);

  const p = winner.p;
  const fmt = (v: number) => round(v, 5);
  // Stage 2 appearance: albedo from mean foreground RGB (linearized),
  // refine albedo scale + roughness against the CPU PBR renderer.
  const baseAlbedo = seg.meanRgb.map(
    (v) => clamp((v / 255) ** 2.2, 0.01, 1)) as [number, number, number];
  const lightPos: Vec3 = [
    light.estimatedLightDir[0] * 6,
    -light.estimatedLightDir[1] * 6 + 1,
    Math.max(2.5, light.estimatedLightDir[2] * 6),
  ];
  const buildScene = (albedo: [number, number, number], roughness: number, intensityScale = 1): Scene3DIR => {
    const node: Scene3DIR['nodes'][number] = {
      id: 'fitted', kind: winner.kind, material: 'fitted-mat',
      transform: {
        position: [p[0], p[1], 0],
        rotationDeg: winner.kind === 'box' ? [p[6], p[5], 0]
          : winner.kind === 'cylinder' ? [p[4], 0, 0] : [0, 0, 0],
        scale: [1, 1, 1],
      },
      ...(winner.kind === 'sphere' ? { radius: p[2] } : {}),
      ...(winner.kind === 'cylinder' ? { radius: p[2], height: p[3] } : {}),
      ...(winner.kind === 'box' ? { size: [p[2], p[3], p[4]] as Vec3 } : {}),
    };
    return {
      kind: 'scene3d',
      materials: {
        'fitted-mat': {
          id: 'fitted-mat', albedo, metallic: 0, roughness, ior: 1.5,
          transmission: 0, emissive: [0, 0, 0], pattern: 'none', patternScale: 1,
        },
      },
      nodes: [node],
      camera: {
        position: [0, 0, CAM_DIST], target: [0, 0, 0],
        fovDeg: 2 * Math.atan((wh / 2) / focal) * 180 / Math.PI,
        aperture: 0, focusDistance: CAM_DIST,
      },
      lights: [{
        id: 'key', kind: 'area', position: lightPos, target: [p[0], p[1], 0],
        color: [1, 1, 1], intensity: 18 * intensityScale, size: 3,
      }],
      sky: { mode: 'studio', intensity: 0.35 },
    };
  };
  interface AppearanceFit {
    albedo: [number, number, number]; roughness: number; intensityScale: number;
    rgba: Uint8ClampedArray; rmse: number;
  }
  let bestAppearance: AppearanceFit | null = null;
  const currentAppearance = (): AppearanceFit =>
    bestAppearance ?? halt('vision.inverse_fit: appearance fit produced no candidate');
  const tryAppearance = (
    albedo: [number, number, number], roughness: number, intensityScale: number,
  ): void => {
    const rendered = renderSceneRgba(buildScene(albedo, roughness, intensityScale),
      { width: ww, height: wh, samples: 1, seed: 1337 });
    let se = 0, count = 0;
    for (let i = 0; i < ww * wh; i++) {
      if (!seg.mask[i]) continue;
      for (let c = 0; c < 3; c++) {
        se += (rendered.rgba[i * 4 + c] - work.rgba[i * 4 + c]) ** 2;
        count++;
      }
    }
    const rmse = Math.sqrt(se / Math.max(1, count));
    candidatesTried++;
    if (!bestAppearance || rmse < bestAppearance.rmse)
      bestAppearance = { albedo, roughness, intensityScale, rgba: rendered.rgba, rmse };
  };
  for (const roughness of [0.25, 0.5, 0.75]) {
    for (const scaleA of [0.8, 1.6, 3, 5.5, 9, 13]) {
      tryAppearance(
        baseAlbedo.map((v) => clamp(v * scaleA, 0.01, 1)) as [number, number, number],
        roughness, 1);
    }
  }
  // Coordinate refinement: light intensity, then albedo scale again.
  {
    const cur = currentAppearance();
    for (const intensityScale of [0.4, 0.7, 1.5, 2.5])
      tryAppearance(cur.albedo, cur.roughness, intensityScale);
    const cur2 = currentAppearance();
    for (const rel of [0.7, 1.4])
      tryAppearance(
        cur2.albedo.map((v) => clamp(v * rel, 0.01, 1)) as [number, number, number],
        cur2.roughness, cur2.intensityScale);
  }
  const appearance = currentAppearance();
  const scene = buildScene(appearance.albedo, appearance.roughness, appearance.intensityScale);

  // Final reported matte via craftScene3d rayHit (exact renderer geometry).
  const rayMask = new Uint8Array(ww * wh);
  for (let y = 0; y < wh; y++) for (let x = 0; x < ww; x++) {
    const dir: Vec3 = [(x + 0.5 - ww / 2) / focal, -(y + 0.5 - wh / 2) / focal, -1];
    rayMask[y * ww + x] = rayHit(scene, [0, 0, CAM_DIST], dir) ? 1 : 0;
  }
  let inter = 0, union = 0;
  for (let i = 0; i < ww * wh; i++) {
    if (rayMask[i] && seg.mask[i]) inter++;
    if (rayMask[i] || seg.mask[i]) union++;
  }
  const rayIou = union ? inter / union : 0;
  if (rayIou < 0.55)
    halt(`vision.inverse_fit: renderer matte IoU ${round(rayIou, 3)} < 0.55; refusing the fit`);
  const rayBoundary = maskBoundaryPoints(rayMask, ww, wh);
  const rayDt = boundaryDistance(rayMask, ww, wh);
  const chamfer = rayBoundary.length && targetBoundary.length
    ? (rayBoundary.reduce((s, i) => s + targetDt[i], 0) / rayBoundary.length
      + targetBoundary.reduce((s, i) => s + rayDt[i], 0) / targetBoundary.length) / 2
    : winner.eval.chamfer;

  const fittedImage: VisionImage = {
    width: ww, height: wh, rgba: Array.from(appearance.rgba),
  };
  // Side-by-side target | fitted | residual (amplified absolute difference).
  const side: VisionImage = { width: ww * 3, height: wh, rgba: new Array(ww * 3 * wh * 4).fill(255) };
  for (let y = 0; y < wh; y++) for (let x = 0; x < ww; x++) {
    const src = (y * ww + x) * 4;
    for (let panel = 0; panel < 3; panel++) {
      const dst = (y * ww * 3 + panel * ww + x) * 4;
      for (let c = 0; c < 3; c++) {
        side.rgba[dst + c] = panel === 0 ? work.rgba[src + c]
          : panel === 1 ? fittedImage.rgba[src + c]
            : clamp255(Math.abs(work.rgba[src + c] - fittedImage.rgba[src + c]) * 2);
      }
      side.rgba[dst + 3] = 255;
    }
  }

  const albedoStr = appearance.albedo.map((v) => fmt(v)).join(',');
  const primSpec = winner.kind === 'sphere'
    ? `sphere id=fitted r=${fmt(p[2])} pos=${fmt(p[0])},${fmt(p[1])},0 albedo=${albedoStr} roughness=${appearance.roughness}`
    : winner.kind === 'cylinder'
      ? `cylinder id=fitted r=${fmt(p[2])} h=${fmt(p[3])} pos=${fmt(p[0])},${fmt(p[1])},0 rot=${fmt(p[4])},0,0 albedo=${albedoStr} roughness=${appearance.roughness}`
      : `box id=fitted size=${fmt(p[2])},${fmt(p[3])},${fmt(p[4])} pos=${fmt(p[0])},${fmt(p[1])},0 rot=${fmt(p[6])},${fmt(p[5])},0 albedo=${albedoStr} roughness=${appearance.roughness}`;
  const sceneSpec = `${primSpec}; camera pos=0,0,${CAM_DIST} target=0,0,0 `
    + `fov=${fmt(scene.camera.fovDeg)}; light id=key type=area replace=true `
    + `pos=${lightPos.map(fmt).join(',')} target=${fmt(p[0])},${fmt(p[1])},0 intensity=${fmt(18 * appearance.intensityScale)} size=3; `
    + 'sky mode=studio intensity=0.35';
  const solidSpec = winner.kind === 'box'
    ? `box(${fmt(p[2] * 1000)},${fmt(p[4] * 1000)},${fmt(p[3] * 1000)})`
    : null;
  const params: Record<string, unknown> = {
    position: [fmt(p[0]), fmt(p[1]), 0],
    ...(winner.kind === 'sphere' ? { radius: fmt(p[2]) } : {}),
    ...(winner.kind === 'cylinder'
      ? { radius: fmt(p[2]), height: fmt(p[3]), pitchDeg: fmt(p[4]) } : {}),
    ...(winner.kind === 'box'
      ? {
        size: [fmt(p[2]), fmt(p[3]), fmt(p[4])],
        yawDeg: fmt(p[5]), pitchDeg: fmt(p[6]),
      } : {}),
    albedo: appearance.albedo.map(fmt),
    roughness: appearance.roughness,
    cameraDistance: CAM_DIST,
    fovDeg: fmt(scene.camera.fovDeg),
  };
  return {
    verified: false,
    kind: winner.kind,
    params,
    sceneSpec,
    solidSpec,
    scene,
    silhouetteIoU: round(rayIou),
    edgeChamferPx: round(chamfer, 3),
    rgbRmse: round(appearance.rmse, 3),
    psnrDb: appearance.rmse > 0 ? round(20 * Math.log10(255 / appearance.rmse), 3) : 99,
    mdlScore: round(winner.mdlScore),
    candidatesTried,
    candidates: fitted.map((f) => ({
      kind: f.kind, loss: round(f.eval.loss), mdlScore: round(f.mdlScore),
      silhouetteIoU: round(f.eval.iou),
      curvatureResidual: round(f.curvatureResidual),
    })),
    shadingCurvature: curvature,
    image: side,
    fittedImage,
    workingWidth: ww, workingHeight: wh,
    foregroundFraction: round(seg.fraction),
    bbox: seg.bbox,
    estimatedLightDir: light.estimatedLightDir,
    albedo: appearance.albedo.map(fmt) as [number, number, number],
    roughness: appearance.roughness,
  };
}

