/**
 * Mīzān Pure-Math Pixel Vision Engine (`vision.*`) — deterministic CPU eyes.
 *
 * No neural weights, no VLM/LLM calls, no GPU/WebGL, no Math.random.
 * Every output is computed from the actual RGBA buffer:
 *  - Decomposition: deterministic k-means soft RGBA layers (responsibility
 *    alpha), intrinsic albedo×shading (Retinex-style log/blur split),
 *    mean-field MRF foreground matte (border-seeded Gaussian color models
 *    + neighbor regularization), Otsu + connected components + Hu moments
 *    + convex hull + PCA line fit for sub-pixel geometric primitives.
 *  - Editing: layer recolor preserving shading ratio, gradient relight,
 *    PatchMatch-style content-aware inpainting, gradient-domain Poisson
 *    seamless cloning (Gauss–Seidel Laplace solve, residual reported).
 *  - Audit: WCAG contrast of Otsu fg/bg, exposure/clipping/dynamic range,
 *    framing coverage, border clipping, bbox overlap, PSNR/SSIM vs a
 *    reference image. All metrics quantitative, verified: false always —
 *    heuristic vision is never formally proven.
 * Journaled immutable state with preview invariant + auto-rollback.
 */

import { createJournal, journalCommit, journalHistory, journalPreview, journalRedo, journalUndo, type Journal } from './craftJournal';
import { parseColor, colorToHex, type Artifact, type CraftReport } from './craftArt';
import { encodeRgbaToPng, decodeStoredPngRgba } from './craftSynthesizers';
import { inflateZlib } from './craftPdfDeep';
import {
  alignVision, diffVision, measureVision, rectifyVision,
  CraftVisionProjectiveHalt, type Pt,
} from './craftVisionProjective';
import {
  autoFixVision, composite3d, matchSymbol, parametricSymbolTemplate,
  CraftVisionAdvancedHalt,
} from './craftVisionAdvanced';
import { detectLines, CraftVisionLinesHalt } from './craftVisionLines';
import {
  alignFftVision, calibrate3dVision, undistortVision, CraftVisionGeometryHalt,
} from './craftVisionGeometry';
import {
  inverseFitVision, stereoDepthVision, CraftVision3dReconHalt,
} from './craftVision3dRecon';
import type { Scene3DIR } from './craftScene3d';
import { exportStl, type SolidMesh } from './craftSolid3d';

export class CraftVisionHalt extends Error { readonly halt = true; constructor(m: string) { super(m); this.name = 'CraftVisionHalt'; } }
const halt = (m: string): never => { throw new CraftVisionHalt(m); };

export interface VisionImage { width: number; height: number; rgba: number[] }
export interface VisionDoc { image: VisionImage | null; name: string }
export interface CraftVisionState { image: VisionImage | null; name: string; journal: Journal<VisionDoc>; sourceArtifactId?: string | null }
export interface CraftVisionResult {
  state: CraftVisionState; artifacts: Artifact[]; report: CraftReport; summary: string; data?: unknown;
}
export const createCraftVisionState = (): CraftVisionState => {
  const doc: VisionDoc = { image: null, name: 'vision' };
  return { image: null, name: 'vision', journal: createJournal(doc) };
};

type Args = Record<string, unknown>;
const num = (v: unknown, d: number): number => {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN;
  return Number.isFinite(n) ? n : d;
};
const clamp255 = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
const round = (v: number, p = 4) => Math.round(v * 10 ** p) / 10 ** p;

export function validateVisionImage(img: VisionImage | null | undefined): string[] {
  const errors: string[] = [];
  if (!img) return ['no image loaded (vision.create first)'];
  if (!Number.isInteger(img.width) || !Number.isInteger(img.height) || img.width < 1 || img.height < 1)
    errors.push(`invalid dimensions ${img.width}x${img.height}`);
  if (img.width > 1024 || img.height > 1024) errors.push(`image ${img.width}x${img.height} exceeds 1024x1024 CPU cap`);
  if (!Array.isArray(img.rgba) || img.rgba.length !== img.width * img.height * 4)
    errors.push(`rgba length ${img.rgba?.length} != width*height*4 (${img.width * img.height * 4})`);
  else if (img.rgba.some((v) => !Number.isFinite(v) || v < 0 || v > 255)) errors.push('rgba contains non-finite or out-of-range values');
  return errors;
}
function assertImage(img: VisionImage | null | undefined): VisionImage {
  const errors = validateVisionImage(img);
  if (errors.length) halt(`vision invariant: ${errors.join('; ')}`);
  return img as VisionImage;
}
export function imageFromRgba(width: number, height: number, rgba: ArrayLike<number>): VisionImage {
  return assertImage({ width, height, rgba: Array.from(rgba, (v) => clamp255(v)) });
}
/** Pure-TS PNG decoder: stored + FlateDecode IDAT, filters, color types 0/2/3/4/6, bit depth 8/16. */
export function decodePngRgba(png: Uint8Array): { width: number; height: number; rgba: Uint8Array } | null {
  const stored = decodeStoredPngRgba(png);
  if (stored) return stored;
  try {
    if (png.length < 8 || png[0] !== 0x89 || png[1] !== 0x50) return null;
    let off = 8, width = 0, height = 0, bitDepth = 8, colorType = 6;
    const idat: number[] = []; let palette: number[] = []; let trns: number[] = [];
    const u32 = (o: number) => ((png[o] << 24) | (png[o+1] << 16) | (png[o+2] << 8) | png[o+3]) >>> 0;
    while (off + 8 <= png.length) {
      const len = u32(off), type = String.fromCharCode(png[off+4], png[off+5], png[off+6], png[off+7]);
      const data = png.subarray(off + 8, off + 8 + len);
      if (type === 'IHDR') { width = u32(off+8); height = u32(off+12); bitDepth = png[off+16]; colorType = png[off+17]; if (png[off+20] !== 0) return null; }
      else if (type === 'PLTE') palette = Array.from(data);
      else if (type === 'tRNS') trns = Array.from(data);
      else if (type === 'IDAT') idat.push(...data);
      else if (type === 'IEND') break;
      off += 12 + len;
    }
    if (!width || !height || width > 4096 || height > 4096 || !idat.length) return null;
    const channels = colorType === 0 ? 1 : colorType === 2 ? 3 : colorType === 3 ? 1 : colorType === 4 ? 2 : colorType === 6 ? 4 : 0;
    if (!channels || (bitDepth !== 8 && bitDepth !== 16 && !(colorType === 3 && [1,2,4].includes(bitDepth)))) return null;
    const raw = inflateZlib(new Uint8Array(idat));
    const bytesPerPixel = Math.max(1, Math.floor(channels * bitDepth / 8));
    const rowBytes = Math.ceil(width * channels * bitDepth / 8);
    if (raw.length < height * (rowBytes + 1)) return null;
    const rows: Uint8Array[] = [];
    for (let y = 0; y < height; y++) {
      const filter = raw[y * (rowBytes + 1)], src = raw.subarray(y * (rowBytes + 1) + 1, (y + 1) * (rowBytes + 1));
      const row = new Uint8Array(rowBytes), prev = rows[y - 1];
      for (let i = 0; i < rowBytes; i++) {
        const a = i >= bytesPerPixel ? row[i - bytesPerPixel] : 0, b = prev ? prev[i] : 0;
        const c = prev && i >= bytesPerPixel ? prev[i - bytesPerPixel] : 0;
        let pred = 0;
        if (filter === 1) pred = a; else if (filter === 2) pred = b;
        else if (filter === 3) pred = Math.floor((a + b) / 2);
        else if (filter === 4) { const p = a + b - c, pa = Math.abs(p-a), pb = Math.abs(p-b), pc = Math.abs(p-c); pred = pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
        else if (filter !== 0) return null;
        row[i] = (src[i] + pred) & 255;
      }
      rows.push(row);
    }
    const rgba = new Uint8Array(width * height * 4);
    const sample = (row: Uint8Array, idx: number) => bitDepth === 16 ? row[idx * 2] : row[idx];
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4, row = rows[y];
      if (colorType === 3) {
        let idx: number;
        if (bitDepth === 8) idx = row[x];
        else { const per = 8 / bitDepth, byte = row[Math.floor(x / per)], shift = 8 - bitDepth * (x % per + 1); idx = (byte >> shift) & ((1 << bitDepth) - 1); }
        rgba[o] = palette[idx*3] ?? 0; rgba[o+1] = palette[idx*3+1] ?? 0; rgba[o+2] = palette[idx*3+2] ?? 0; rgba[o+3] = trns[idx] ?? 255;
      } else {
        const base = x * channels * (bitDepth === 16 ? 2 : 1);
        if (colorType === 0) { const g = sample(row, base); rgba[o]=rgba[o+1]=rgba[o+2]=g; rgba[o+3]=255; }
        else if (colorType === 4) { const g = sample(row, base); rgba[o]=rgba[o+1]=rgba[o+2]=g; rgba[o+3]=sample(row, base + (bitDepth===16?2:1)); }
        else { rgba[o]=sample(row,base); rgba[o+1]=sample(row,base+(bitDepth===16?2:1)); rgba[o+2]=sample(row,base+(bitDepth===16?4:2)); rgba[o+3]=colorType===6?sample(row,base+(bitDepth===16?6:3)):255; }
      }
    }
    return { width, height, rgba };
  } catch { return null; }
}
const px = (img: VisionImage, i: number): [number, number, number, number] =>
  [img.rgba[i * 4], img.rgba[i * 4 + 1], img.rgba[i * 4 + 2], img.rgba[i * 4 + 3]];
const luminance = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const relLuminance = (r: number, g: number, b: number) => {
  const f = (c: number) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
};
export function contrastRatio(a: [number, number, number], b: [number, number, number]): number {
  const la = relLuminance(...a), lb = relLuminance(...b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

// ------------------------------------------------------------- statistics
export function otsuThreshold(img: VisionImage): number {
  const hist = new Array(256).fill(0);
  const n = img.width * img.height;
  for (let i = 0; i < n; i++) { const [r, g, b] = px(img, i); hist[Math.round(luminance(r, g, b))]++; }
  let sum = 0; for (let t = 0; t < 256; t++) sum += t * hist[t];
  let sumB = 0, wB = 0, best = 0, threshold = 127;
  for (let t = 0; t < 256; t++) {
    wB += hist[t]; if (!wB) continue;
    const wF = n - wB; if (!wF) break;
    sumB += t * hist[t];
    const between = wB * wF * (sumB / wB - (sum - sumB) / wF) ** 2;
    if (between > best) { best = between; threshold = t; }
  }
  return threshold;
}

export function psnr(a: VisionImage, b: VisionImage): number {
  if (a.width !== b.width || a.height !== b.height) halt('psnr: dimension mismatch');
  let mse = 0; const n = a.width * a.height;
  for (let i = 0; i < n * 4; i++) { const d = a.rgba[i] - b.rgba[i]; mse += d * d; }
  mse /= n * 4;
  return mse === 0 ? Infinity : 10 * Math.log10((255 * 255) / mse);
}
/** Local SSIM (Wang et al.): 11x11 Gaussian window sigma=1.5, separable
 *  convolution, mean of SSIM map. General math distilled from public
 *  references (scikit-image BSD / pytorch-msssim MIT style); no code copied. */
export function ssim(a: VisionImage, b: VisionImage): number {
  if (a.width !== b.width || a.height !== b.height) halt('ssim: dimension mismatch');
  const { width: w, height: h } = a; const n = w * h;
  if (a.rgba.length === b.rgba.length && a.rgba.every((v, i) => v === b.rgba[i])) return 1;
  const la = new Float64Array(n), lb = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    la[i] = luminance(...px(a, i).slice(0, 3) as [number, number, number]);
    lb[i] = luminance(...px(b, i).slice(0, 3) as [number, number, number]);
  }
  // Downsample large images by box factor F=max(1,round(min(w,h)/256)).
  const F = Math.max(1, Math.round(Math.min(w, h) / 256));
  const down = (src: Float64Array) => {
    if (F === 1) return { data: src, w, h };
    const dw = Math.floor(w / F), dh = Math.floor(h / F), out = new Float64Array(dw * dh);
    for (let y = 0; y < dh; y++) for (let x = 0; x < dw; x++) {
      let s = 0;
      for (let dy = 0; dy < F; dy++) for (let dx = 0; dx < F; dx++) s += src[(y * F + dy) * w + x * F + dx];
      out[y * dw + x] = s / (F * F);
    }
    return { data: out, w: dw, h: dh };
  };
  const A = down(la), B = down(lb), W = A.w, H = A.h;
  const R = 5, sigma = 1.5, kernel: number[] = [];
  let ksum = 0;
  for (let i = -R; i <= R; i++) { const v = Math.exp(-(i * i) / (2 * sigma * sigma)); kernel.push(v); ksum += v; }
  for (let i = 0; i < kernel.length; i++) kernel[i] /= ksum;
  const conv = (src: Float64Array): Float64Array => {
    const tmp = new Float64Array(W * H), out = new Float64Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      let s = 0;
      for (let k = -R; k <= R; k++) s += kernel[k + R] * src[y * W + Math.max(0, Math.min(W - 1, x + k))];
      tmp[y * W + x] = s;
    }
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      let s = 0;
      for (let k = -R; k <= R; k++) s += kernel[k + R] * tmp[Math.max(0, Math.min(H - 1, y + k)) * W + x];
      out[y * W + x] = s;
    }
    return out;
  };
  const sq = (src: Float64Array) => src.map((v) => v * v);
  const mul = (x: Float64Array, y: Float64Array) => x.map((v, i) => v * y[i]);
  const muA = conv(A.data), muB = conv(B.data);
  const varA = conv(sq(A.data)), varB = conv(sq(B.data)), cov = conv(mul(A.data, B.data));
  const c1 = (0.01 * 255) ** 2, c2 = (0.03 * 255) ** 2;
  let total = 0;
  for (let i = 0; i < W * H; i++) {
    const va = Math.max(0, varA[i] - muA[i] * muA[i]);
    const vb = Math.max(0, varB[i] - muB[i] * muB[i]);
    const cv = cov[i] - muA[i] * muB[i];
    total += ((2 * muA[i] * muB[i] + c1) * (2 * cv + c2)) /
      ((muA[i] * muA[i] + muB[i] * muB[i] + c1) * (va + vb + c2));
  }
  return total / (W * H);
}

// ---------------------------------------------------------- decomposition
export interface VisionLayer { index: number; color: string; rgb: [number, number, number]; coverage: number; meanAlpha: number }
export interface VisionPrimitive {
  kind: 'rect' | 'circle' | 'ellipse' | 'line' | 'polygon';
  x: number; y: number; w: number; h: number; area: number;
  centroid: [number, number]; fillRatio: number; hu: number[];
  hull?: Array<[number, number]>; line?: { x1: number; y1: number; x2: number; y2: number; residual: number };
  meanColor: string;
}
export interface VisionDecomposition {
  verified: false; width: number; height: number; otsu: number;
  layers: VisionLayer[]; layerReconstructionPsnr: number;
  intrinsicReconstructionRmse: number; matteForegroundFraction: number; matteEnergy: number;
  primitives: VisionPrimitive[]; edgeDensity: number; meanLuminance: number;
}

/** Deterministic k-means (quantile initialization over luminance-sorted
 *  stride sample — no randomness) with soft responsibility alpha. */
export function decomposeLayers(img: VisionImage, kIn = 4): { layers: VisionLayer[]; alpha: Float64Array[]; psnr: number } {
  const k = Math.max(1, Math.min(8, Math.floor(kIn) || 4));
  const n = img.width * img.height;
  const stride = Math.max(1, Math.floor(n / 4096));
  const sample: number[] = [];
  for (let i = 0; i < n; i += stride) sample.push(i);
  sample.sort((a, b) => luminance(...px(img, a).slice(0, 3) as [number, number, number]) - luminance(...px(img, b).slice(0, 3) as [number, number, number]));
  let centers: Array<[number, number, number]> = Array.from({ length: k }, (_, j) => {
    const idx = sample[Math.min(sample.length - 1, Math.floor(((j + 0.5) / k) * sample.length))];
    const [r, g, b] = px(img, idx); return [r, g, b];
  });
  const assign = new Int32Array(n);
  for (let iter = 0; iter < 40; iter++) {
    const sums = centers.map(() => [0, 0, 0, 0]);
    for (let i = 0; i < n; i++) {
      const [r, g, b] = px(img, i);
      let best = 0, bd = Infinity;
      centers.forEach((c, j) => { const d = (r - c[0]) ** 2 + (g - c[1]) ** 2 + (b - c[2]) ** 2; if (d < bd) { bd = d; best = j; } });
      assign[i] = best;
      sums[best][0] += r; sums[best][1] += g; sums[best][2] += b; sums[best][3]++;
    }
    const next = centers.map((c, j) => sums[j][3] ? [sums[j][0] / sums[j][3], sums[j][1] / sums[j][3], sums[j][2] / sums[j][3]] as [number, number, number] : c);
    const moved = next.some((c, j) => Math.abs(c[0] - centers[j][0]) + Math.abs(c[1] - centers[j][1]) + Math.abs(c[2] - centers[j][2]) > 0.01);
    centers = next;
    if (!moved) break;
  }
  // soft alpha: responsibility ∝ exp(-d / (2σ²)), σ from mean assignment distance
  let meanD = 0;
  for (let i = 0; i < n; i++) { const [r, g, b] = px(img, i); const c = centers[assign[i]]; meanD += (r - c[0]) ** 2 + (g - c[1]) ** 2 + (b - c[2]) ** 2; }
  const sigma2 = Math.max(25, meanD / n);
  const alpha = centers.map(() => new Float64Array(n));
  const recon = new Array(n * 4).fill(0);
  for (let i = 0; i < n; i++) {
    const [r, g, b, a] = px(img, i);
    const w = centers.map((c) => Math.exp(-((r - c[0]) ** 2 + (g - c[1]) ** 2 + (b - c[2]) ** 2) / (2 * sigma2)));
    const total = w.reduce((s, v) => s + v, 0) || 1;
    centers.forEach((c, j) => {
      const aj = w[j] / total; alpha[j][i] = aj;
      recon[i * 4] += aj * c[0]; recon[i * 4 + 1] += aj * c[1]; recon[i * 4 + 2] += aj * c[2];
    });
    recon[i * 4 + 3] = a;
  }
  const layers = centers.map((c, j) => {
    let cov = 0, meanA = 0;
    for (let i = 0; i < n; i++) { if (assign[i] === j) cov++; meanA += alpha[j][i]; }
    return {
      index: j, rgb: [Math.round(c[0]), Math.round(c[1]), Math.round(c[2])] as [number, number, number],
      color: colorToHex({ r: c[0], g: c[1], b: c[2], a: 255 }),
      coverage: round(cov / n), meanAlpha: round(meanA / n),
    };
  });
  return { layers, alpha, psnr: round(psnr(img, { width: img.width, height: img.height, rgba: recon.map(clamp255) }), 3) };
}

function boxBlur(values: Float64Array, w: number, h: number, radius: number): Float64Array {
  const tmp = new Float64Array(values.length), out = new Float64Array(values.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s = 0, c = 0;
    for (let dx = -radius; dx <= radius; dx++) { const xx = x + dx; if (xx >= 0 && xx < w) { s += values[y * w + xx]; c++; } }
    tmp[y * w + x] = s / c;
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s = 0, c = 0;
    for (let dy = -radius; dy <= radius; dy++) { const yy = y + dy; if (yy >= 0 && yy < h) { s += tmp[yy * w + x]; c++; } }
    out[y * w + x] = s / c;
  }
  return out;
}

/** Intrinsic split: shading = blurred luminance field, albedo = color/shading. */
export function intrinsicDecompose(img: VisionImage): { albedo: VisionImage; shading: VisionImage; shadingField: Float64Array; rmse: number } {
  const { width: w, height: h } = img; const n = w * h;
  const lum = new Float64Array(n);
  for (let i = 0; i < n; i++) lum[i] = luminance(...px(img, i).slice(0, 3) as [number, number, number]);
  const blurred = boxBlur(lum, w, h, 2);
  const mean = blurred.reduce((s, v) => s + v, 0) / n || 1;
  const shadingField = blurred.map((v) => Math.max(0.05, v / mean));
  const albedo = new Array(n * 4).fill(255), shading = new Array(n * 4).fill(255);
  let se = 0;
  for (let i = 0; i < n; i++) {
    const [r, g, b, a] = px(img, i); const s = shadingField[i];
    const ar = clamp255(r / s), ag = clamp255(g / s), ab = clamp255(b / s);
    albedo.splice(i * 4, 4, ar, ag, ab, a);
    const sv = clamp255(128 * s); shading.splice(i * 4, 4, sv, sv, sv, 255);
    se += (ar * s - r) ** 2 + (ag * s - g) ** 2 + (ab * s - b) ** 2;
  }
  return {
    albedo: { width: w, height: h, rgba: albedo }, shading: { width: w, height: h, rgba: shading },
    shadingField, rmse: round(Math.sqrt(se / (n * 3)), 3),
  };
}

/** Mean-field MRF matte: border pixels seed the background Gaussian,
 *  interior seeds foreground; posterior + neighbor smoothing iterations.
 *  Energy = data NLL + λ·Σ|αi−αj| reported, never hidden. */
export function foregroundMatte(img: VisionImage): { alpha: Float64Array; fraction: number; energy: number } {
  const { width: w, height: h } = img; const n = w * h;
  const model = (sel: (x: number, y: number) => boolean) => {
    const mean = [0, 0, 0]; let c = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (sel(x, y)) { const p = px(img, y * w + x); mean[0] += p[0]; mean[1] += p[1]; mean[2] += p[2]; c++; }
    if (c) mean.forEach((_, j) => { mean[j] /= c; });
    let varSum = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (sel(x, y)) { const p = px(img, y * w + x); varSum += (p[0] - mean[0]) ** 2 + (p[1] - mean[1]) ** 2 + (p[2] - mean[2]) ** 2; }
    return { mean, variance: Math.max(100, c ? varSum / (c * 3) : 100) };
  };
  const border = (x: number, y: number) => x === 0 || y === 0 || x === w - 1 || y === h - 1;
  const bg = model(border);
  const fg = model((x, y) => x > w * 0.25 && x < w * 0.75 && y > h * 0.25 && y < h * 0.75);
  const nll = (p: number[], m: { mean: number[]; variance: number }) =>
    ((p[0] - m.mean[0]) ** 2 + (p[1] - m.mean[1]) ** 2 + (p[2] - m.mean[2]) ** 2) / (2 * m.variance);
  let alpha = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const p = px(img, i);
    const dFg = nll(p, fg), dBg = nll(p, bg);
    alpha[i] = 1 / (1 + Math.exp(Math.max(-30, Math.min(30, dFg - dBg))));
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (border(x, y)) alpha[y * w + x] = Math.min(alpha[y * w + x], 0.05);
  for (let iter = 0; iter < 12; iter++) {
    const next = new Float64Array(alpha);
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const neigh = (alpha[i - 1] + alpha[i + 1] + alpha[i - w] + alpha[i + w]) / 4;
      next[i] = 0.65 * alpha[i] + 0.35 * neigh;
    }
    alpha = next;
  }
  let energy = 0, fgCount = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x; const p = px(img, i);
    energy += alpha[i] * nll(p, fg) + (1 - alpha[i]) * nll(p, bg);
    if (x + 1 < w) energy += 0.5 * Math.abs(alpha[i] - alpha[i + 1]);
    if (y + 1 < h) energy += 0.5 * Math.abs(alpha[i] - alpha[i + w]);
    if (alpha[i] > 0.5) fgCount++;
  }
  return { alpha, fraction: round(fgCount / n), energy: round(energy / n, 3) };
}

function convexHull(points: Array<[number, number]>): Array<[number, number]> {
  const pts = [...new Map(points.map((p) => [`${p[0]},${p[1]}`, p])).values()].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (pts.length < 3) return pts;
  const cross = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: Array<[number, number]> = [], upper: Array<[number, number]> = [];
  for (const p of pts) { while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop(); lower.push(p); }
  for (let i = pts.length - 1; i >= 0; i--) { const p = pts[i]; while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop(); upper.push(p); }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

/** Otsu mask → connected components → sub-pixel primitives with Hu moments. */
export function extractPrimitives(img: VisionImage, minArea = 8): VisionPrimitive[] {
  const { width: w, height: h } = img; const n = w * h;
  const t = otsuThreshold(img);
  // foreground = minority side of Otsu (objects, not background field)
  let dark = 0;
  const lum = new Float64Array(n);
  for (let i = 0; i < n; i++) { lum[i] = luminance(...px(img, i).slice(0, 3) as [number, number, number]); if (lum[i] <= t) dark++; }
  const fgIsDark = dark <= n / 2;
  const mask = new Uint8Array(n);
  for (let i = 0; i < n; i++) mask[i] = (lum[i] <= t) === fgIsDark ? 1 : 0;
  const seen = new Uint8Array(n);
  const primitives: VisionPrimitive[] = [];
  for (let start = 0; start < n; start++) {
    if (!mask[start] || seen[start]) continue;
    const stack = [start]; seen[start] = 1; const pts: Array<[number, number]> = [];
    while (stack.length) {
      const i = stack.pop() as number; const x = i % w, y = Math.floor(i / w);
      pts.push([x, y]);
      for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1], [x - 1, y - 1], [x + 1, y - 1], [x - 1, y + 1], [x + 1, y + 1]] as const) {
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const j = ny * w + nx;
        if (mask[j] && !seen[j]) { seen[j] = 1; stack.push(j); }
      }
    }
    if (pts.length < minArea) continue;
    // Single-pass bbox/centroid: spread Math.min(...xs) over a huge
    // photo component (100k+ pts) overflowed the call stack in audit.
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, sx = 0, sy = 0;
    for (const [x, y] of pts) {
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
      sx += x; sy += y;
    }
    const bw = maxX - minX + 1, bh = maxY - minY + 1, area = pts.length;
    const cx = sx / area, cy = sy / area;
    // central moments + Hu invariants
    let mu20 = 0, mu02 = 0, mu11 = 0, mu30 = 0, mu03 = 0, mu21 = 0, mu12 = 0;
    let mr = 0, mg = 0, mb = 0;
    for (const [x, y] of pts) {
      const dx = x - cx, dy = y - cy;
      mu20 += dx * dx; mu02 += dy * dy; mu11 += dx * dy;
      mu30 += dx ** 3; mu03 += dy ** 3; mu21 += dx * dx * dy; mu12 += dx * dy * dy;
      const p = px(img, y * w + x); mr += p[0]; mg += p[1]; mb += p[2];
    }
    const eta = (mu: number, p: number, q: number) => mu / area ** (1 + (p + q) / 2);
    const e20 = eta(mu20, 2, 0), e02 = eta(mu02, 0, 2), e11 = eta(mu11, 1, 1);
    const hu = [
      round(e20 + e02, 6),
      round((e20 - e02) ** 2 + 4 * e11 ** 2, 6),
      round((eta(mu30, 3, 0) - 3 * eta(mu12, 1, 2)) ** 2 + (3 * eta(mu21, 2, 1) - eta(mu03, 0, 3)) ** 2, 6),
    ];
    // PCA elongation → line
    const covXX = mu20 / area, covYY = mu02 / area, covXY = mu11 / area;
    const trace = covXX + covYY, det = covXX * covYY - covXY * covXY;
    const disc = Math.sqrt(Math.max(0, trace * trace / 4 - det));
    const l1 = trace / 2 + disc, l2 = Math.max(1e-9, trace / 2 - disc);
    const fillRatio = area / (bw * bh);
    const aspect = bw / bh;
    const circleScore = area / (Math.PI * (bw / 2) * (bh / 2));
    let kind: VisionPrimitive['kind'] = 'polygon';
    let line: VisionPrimitive['line'];
    if (l1 / l2 > 36 && fillRatio < 0.6) {
      kind = 'line';
      const theta = 0.5 * Math.atan2(2 * covXY, covXX - covYY);
      const vx = Math.cos(theta), vy = Math.sin(theta);
      const half = 2 * Math.sqrt(l1);
      line = {
        x1: round(cx - vx * half, 2), y1: round(cy - vy * half, 2),
        x2: round(cx + vx * half, 2), y2: round(cy + vy * half, 2),
        residual: round(Math.sqrt(l2), 3),
      };
    } else if (fillRatio > 0.92) kind = 'rect';
    else if (circleScore > 0.85 && circleScore < 1.15) kind = aspect > 0.8 && aspect < 1.25 ? 'circle' : 'ellipse';
    primitives.push({
      kind, x: minX, y: minY, w: bw, h: bh, area,
      centroid: [round(cx, 2), round(cy, 2)], fillRatio: round(fillRatio), hu,
      hull: kind === 'polygon' ? convexHull(pts.filter((_, i) => i % Math.max(1, Math.floor(pts.length / 400)) === 0)) : undefined,
      line, meanColor: colorToHex({ r: mr / area, g: mg / area, b: mb / area, a: 255 }),
    });
  }
  return primitives.sort((a, b) => b.area - a.area).slice(0, 64);
}

export function decomposeVision(imgIn: VisionImage, layers = 4): {
  decomposition: VisionDecomposition; albedo: VisionImage; shading: VisionImage; matte: VisionImage;
} {
  const img = assertImage(imgIn);
  const { layers: layerList, psnr: layerPsnr } = decomposeLayers(img, layers);
  const intrinsic = intrinsicDecompose(img);
  const matteRes = foregroundMatte(img);
  const n = img.width * img.height;
  const matteRgba = new Array(n * 4).fill(255);
  let edgeCount = 0, lumSum = 0;
  for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) {
    const i = y * img.width + x;
    const a = clamp255(matteRes.alpha[i] * 255);
    matteRgba.splice(i * 4, 4, a, a, a, 255);
    lumSum += luminance(...px(img, i).slice(0, 3) as [number, number, number]);
    if (x > 0 && x < img.width - 1 && y > 0 && y < img.height - 1) {
      const gx = luminance(...px(img, i + 1).slice(0, 3) as [number, number, number]) - luminance(...px(img, i - 1).slice(0, 3) as [number, number, number]);
      const gy = luminance(...px(img, i + img.width).slice(0, 3) as [number, number, number]) - luminance(...px(img, i - img.width).slice(0, 3) as [number, number, number]);
      if (Math.hypot(gx, gy) > 64) edgeCount++;
    }
  }
  return {
    decomposition: {
      verified: false, width: img.width, height: img.height, otsu: otsuThreshold(img),
      layers: layerList, layerReconstructionPsnr: layerPsnr,
      intrinsicReconstructionRmse: intrinsic.rmse,
      matteForegroundFraction: matteRes.fraction, matteEnergy: matteRes.energy,
      primitives: extractPrimitives(img),
      edgeDensity: round(edgeCount / n), meanLuminance: round(lumSum / n, 2),
    },
    albedo: intrinsic.albedo, shading: intrinsic.shading,
    matte: { width: img.width, height: img.height, rgba: matteRgba },
  };
}

export function primitivesToSvg(img: VisionImage, primitives: VisionPrimitive[]): string {
  const shapes = primitives.map((p) => {
    if (p.kind === 'rect') return `<rect x="${p.x}" y="${p.y}" width="${p.w}" height="${p.h}" fill="${p.meanColor}"/>`;
    if (p.kind === 'circle' || p.kind === 'ellipse')
      return `<ellipse cx="${p.centroid[0]}" cy="${p.centroid[1]}" rx="${round(p.w / 2, 2)}" ry="${round(p.h / 2, 2)}" fill="${p.meanColor}"/>`;
    if (p.kind === 'line' && p.line)
      return `<line x1="${p.line.x1}" y1="${p.line.y1}" x2="${p.line.x2}" y2="${p.line.y2}" stroke="${p.meanColor}" stroke-width="2"/>`;
    const pts = (p.hull ?? []).map(([x, y]) => `${x},${y}`).join(' ');
    return `<polygon points="${pts}" fill="${p.meanColor}"/>`;
  }).join('\n');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${img.width}" height="${img.height}" viewBox="0 0 ${img.width} ${img.height}">\n${shapes}\n</svg>`;
}

// ------------------------------------------------------------------- audit
export interface VisionAuditFinding { kind: string; severity: 'high' | 'medium' | 'low'; detail: string; at?: [number, number, number, number]; repair: string }
export interface VisionAudit {
  verified: false; width: number; height: number;
  contrastRatio: number; wcagAA: boolean; meanLuminance: number;
  clippedBlackFraction: number; clippedWhiteFraction: number; dynamicRange: [number, number];
  foregroundCoverage: number; framingMargin: [number, number, number, number];
  borderTouchFraction: number; overlapPairs: number;
  psnrVsReference: number | null; ssimVsReference: number | null;
  findings: VisionAuditFinding[];
}
export function auditVision(imgIn: VisionImage, reference?: VisionImage | null): VisionAudit {
  const img = assertImage(imgIn);
  const { width: w, height: h } = img; const n = w * h;
  const t = otsuThreshold(img);
  const lums: number[] = [];
  let dark = 0, clipB = 0, clipW = 0, sum = 0;
  const fgMean = [0, 0, 0], bgMean = [0, 0, 0]; let fgC = 0, bgC = 0;
  let minX = w, minY = h, maxX = -1, maxY = -1, borderFg = 0, borderTotal = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x; const [r, g, b] = px(img, i);
    const lum = luminance(r, g, b); lums.push(lum); sum += lum;
    if (lum <= t) dark++;
    if (lum < 4) clipB++; if (lum > 251) clipW++;
    const isBorder = x === 0 || y === 0 || x === w - 1 || y === h - 1;
    if (isBorder) borderTotal++;
    if (lum <= t) { fgMean[0] += r; fgMean[1] += g; fgMean[2] += b; fgC++; } else { bgMean[0] += r; bgMean[1] += g; bgMean[2] += b; bgC++; }
  }
  const fgIsDark = dark <= n / 2;
  // foreground bbox (minority side)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if ((lums[i] <= t) === fgIsDark) {
      minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y);
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) borderFg++;
    }
  }
  const fgRgb = (fgIsDark ? fgMean : bgMean).map((v) => v / Math.max(1, fgIsDark ? fgC : bgC)) as [number, number, number];
  const bgRgb = (fgIsDark ? bgMean : fgMean).map((v) => v / Math.max(1, fgIsDark ? bgC : fgC)) as [number, number, number];
  const ratio = contrastRatio(fgRgb, bgRgb);
  const sorted = [...lums].sort((a, b) => a - b);
  const p1 = sorted[Math.floor(n * 0.01)] ?? 0, p99 = sorted[Math.min(n - 1, Math.floor(n * 0.99))] ?? 255;
  const coverage = maxX >= 0 ? ((maxX - minX + 1) * (maxY - minY + 1)) / n : 0;
  const primitives = extractPrimitives(img);
  let overlapPairs = 0;
  for (let i = 0; i < primitives.length; i++) for (let j = i + 1; j < primitives.length; j++) {
    const a = primitives[i], b = primitives[j];
    if (a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h) overlapPairs++;
  }
  const findings: VisionAuditFinding[] = [];
  if (ratio < 4.5) findings.push({
    kind: 'contrast', severity: ratio < 3 ? 'high' : 'medium',
    detail: `fg/bg contrast ${round(ratio, 2)}:1 below WCAG AA 4.5:1`,
    at: maxX >= 0 ? [minX, minY, maxX - minX + 1, maxY - minY + 1] : undefined,
    repair: 'vision.edit op=recolor target darker/lighter layer color, or relight strength',
  });
  if (clipB / n > 0.05) findings.push({ kind: 'exposure', severity: 'medium', detail: `${round(clipB / n * 100, 1)}% pixels clipped black`, repair: 'vision.edit op=relight exposure=1.3' });
  if (clipW / n > 0.05) findings.push({ kind: 'exposure', severity: 'medium', detail: `${round(clipW / n * 100, 1)}% pixels clipped white`, repair: 'vision.edit op=relight exposure=0.75' });
  if (p99 - p1 < 64) findings.push({ kind: 'dynamic_range', severity: 'low', detail: `p1..p99 range ${round(p1)}..${round(p99)} is flat`, repair: 'vision.edit op=relight strength=0.6 direction=left' });
  if (coverage > 0.98) findings.push({ kind: 'framing', severity: 'low', detail: 'foreground fills >98% of frame (no margin)', at: [minX, minY, maxX - minX + 1, maxY - minY + 1], repair: 'add margin / move subject inward in visual or scene3d' });
  if (coverage < 0.02 && maxX >= 0) findings.push({ kind: 'framing', severity: 'low', detail: `foreground coverage only ${round(coverage * 100, 1)}%`, repair: 'crop tighter or scale subject up' });
  if (borderTotal && borderFg / borderTotal > 0.25) findings.push({ kind: 'clipping', severity: 'medium', detail: `${round(borderFg / borderTotal * 100, 1)}% of border is foreground (subject clipped)`, repair: 'shift subject away from frame edge' });
  if (overlapPairs > 0) findings.push({ kind: 'overlap', severity: 'low', detail: `${overlapPairs} primitive bbox overlap pair(s)`, repair: 'inspect primitives; separate overlapping elements if unintended' });
  let psnrRef: number | null = null, ssimRef: number | null = null;
  if (reference) {
    const ref = assertImage(reference);
    if (ref.width === w && ref.height === h) { psnrRef = round(psnr(img, ref), 3); ssimRef = round(ssim(img, ref), 4); }
    else findings.push({ kind: 'diff', severity: 'medium', detail: `reference ${ref.width}x${ref.height} != image ${w}x${h}, SSIM/PSNR not computed`, repair: 'render reference at same size' });
  }
  return {
    verified: false, width: w, height: h,
    contrastRatio: round(ratio, 3), wcagAA: ratio >= 4.5, meanLuminance: round(sum / n, 2),
    clippedBlackFraction: round(clipB / n), clippedWhiteFraction: round(clipW / n),
    dynamicRange: [round(p1), round(p99)], foregroundCoverage: round(coverage),
    framingMargin: maxX >= 0 ? [minX, minY, w - 1 - maxX, h - 1 - maxY] : [0, 0, 0, 0],
    borderTouchFraction: round(borderTotal ? borderFg / borderTotal : 0), overlapPairs,
    psnrVsReference: psnrRef, ssimVsReference: ssimRef, findings,
  };
}

// ------------------------------------------------------------------- edits
export interface VisionEditOutcome { image: VisionImage; summary: string; metrics: Record<string, number | string> }

function parseHexColor(raw: unknown, what: string): [number, number, number] {
  const c = parseColor(String(raw ?? ''));
  if (!c) return halt(`${what}: invalid color "${String(raw)}" (use #rrggbb)`);
  return [c.r, c.g, c.b];
}
function rectArg(a: Args, img: VisionImage): { x: number; y: number; w: number; h: number } {
  const x = Math.floor(num(a.x, 0)), y = Math.floor(num(a.y, 0));
  const w = Math.floor(num(a.w ?? a.width, 0)), h = Math.floor(num(a.h ?? a.height, 0));
  if (w < 1 || h < 1) halt('rect needs w>=1 and h>=1');
  if (x < 0 || y < 0 || x + w > img.width || y + h > img.height)
    halt(`rect (${x},${y},${w}x${h}) outside image ${img.width}x${img.height}`);
  return { x, y, w, h };
}

export function applyVisionEdit(imgIn: VisionImage, op: string, a: Args = {}): VisionEditOutcome {
  const img = assertImage(imgIn);
  const { width: w, height: h } = img; const n = w * h;
  const out = [...img.rgba];
  switch (op) {
    case 'recolor': {
      const target = parseHexColor(a.color ?? a.target ?? a.to, 'recolor');
      const layers = Math.floor(num(a.layers, 4));
      const { layers: layerList, alpha } = decomposeLayers(img, layers);
      let layerIdx = Math.floor(num(a.layer, -1));
      if (layerIdx < 0 && a.from) {
        const from = parseHexColor(a.from, 'recolor from');
        let bd = Infinity;
        layerList.forEach((l, j) => { const d = (l.rgb[0] - from[0]) ** 2 + (l.rgb[1] - from[1]) ** 2 + (l.rgb[2] - from[2]) ** 2; if (d < bd) { bd = d; layerIdx = j; } });
      }
      if (layerIdx < 0 || layerIdx >= layerList.length) halt(`recolor needs layer=0..${layerList.length - 1} or from=#rrggbb`);
      const layerLum = Math.max(1, luminance(...layerList[layerIdx].rgb));
      let changed = 0;
      for (let i = 0; i < n; i++) {
        const weight = alpha[layerIdx][i];
        if (weight < 0.02) continue;
        const [r, g, b] = px(img, i);
        const shade = luminance(r, g, b) / layerLum; // preserve shading ratio
        out[i * 4] = clamp255(r * (1 - weight) + target[0] * shade * weight);
        out[i * 4 + 1] = clamp255(g * (1 - weight) + target[1] * shade * weight);
        out[i * 4 + 2] = clamp255(b * (1 - weight) + target[2] * shade * weight);
        changed++;
      }
      return { image: { width: w, height: h, rgba: out }, summary: `recolored layer ${layerIdx} (${layerList[layerIdx].color}) -> ${colorToHex({ r: target[0], g: target[1], b: target[2], a: 255 })}, shading preserved`, metrics: { changedPixels: changed, layer: layerIdx } };
    }
    case 'relight': {
      const strength = num(a.strength, 0.5);
      const exposure = num(a.exposure, 1);
      if (Math.abs(strength) > 2) halt('relight strength outside [-2,2]');
      if (exposure <= 0 || exposure > 4) halt('relight exposure outside (0,4]');
      const dir = String(a.direction ?? 'left').toLowerCase();
      if (!['left', 'right', 'top', 'bottom', 'radial', 'none'].includes(dir)) halt(`unknown relight direction "${dir}"`);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const i = y * w + x;
        const t = dir === 'left' ? x / Math.max(1, w - 1) : dir === 'right' ? 1 - x / Math.max(1, w - 1)
          : dir === 'top' ? y / Math.max(1, h - 1) : dir === 'bottom' ? 1 - y / Math.max(1, h - 1)
          : dir === 'radial' ? 1 - Math.min(1, Math.hypot(x - w / 2, y - h / 2) / Math.max(1, Math.hypot(w, h) / 2)) : 0.5;
        const factor = exposure * (1 + strength * (t - 0.5));
        out[i * 4] = clamp255(out[i * 4] * factor);
        out[i * 4 + 1] = clamp255(out[i * 4 + 1] * factor);
        out[i * 4 + 2] = clamp255(out[i * 4 + 2] * factor);
      }
      return { image: { width: w, height: h, rgba: out }, summary: `relight direction=${dir} strength=${strength} exposure=${exposure}`, metrics: { strength, exposure } };
    }
    case 'inpaint': case 'remove': {
      const rect = rectArg(a, img);
      if (rect.w * rect.h > n * 0.6) halt('inpaint mask covers >60% of image (insufficient source texture)');
      const inMask = (x: number, y: number) => x >= rect.x && x < rect.x + rect.w && y >= rect.y && y < rect.y + rect.h;
      // PatchMatch-style: deterministic exhaustive patch search (stride-limited)
      // over unmasked source, patch radius 2, copy center pixel.
      const R = 2;
      const filledMask = new Uint8Array(n);
      const knownPx = (x: number, y: number): [number, number, number] | null => {
        const i = y * w + x;
        if (inMask(x, y) && !filledMask[i]) return null;
        return [out[i * 4], out[i * 4 + 1], out[i * 4 + 2]];
      };
      const patchDist = (x: number, y: number, sx: number, sy: number): number => {
        let d = 0, c = 0;
        for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
          const tx = x + dx, ty = y + dy, ux = sx + dx, uy = sy + dy;
          if (tx < 0 || ty < 0 || tx >= w || ty >= h || ux < 0 || uy < 0 || ux >= w || uy >= h) continue;
          if (inMask(ux, uy)) continue;
          const p = knownPx(tx, ty); if (!p) continue;
          const q = px(img, uy * w + ux);
          d += (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2; c++;
        }
        return c ? d / c : Infinity;
      };
      const stride = Math.max(1, Math.floor(Math.sqrt(n) / 48));
      let totalDist = 0, filled = 0;
      // fill border-inward so patches can use already-filled context via mask shrink
      const remaining = new Set<number>();
      for (let y = rect.y; y < rect.y + rect.h; y++) for (let x = rect.x; x < rect.x + rect.w; x++) remaining.add(y * w + x);
      while (remaining.size) {
        let progressed = false;
        for (const i of [...remaining]) {
          const x = i % w, y = Math.floor(i / w);
          const nearKnown = [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]].some(([nx, ny]) =>
            nx >= 0 && ny >= 0 && nx < w && ny < h && (!inMask(nx, ny) || filledMask[ny * w + nx]));
          if (!nearKnown && remaining.size > 1) continue;
          let best = Infinity, bx = -1, by = -1;
          for (let sy = R; sy < h - R; sy += stride) for (let sx = R; sx < w - R; sx += stride) {
            if (inMask(sx, sy)) continue;
            const d = patchDist(x, y, sx, sy);
            if (d < best) { best = d; bx = sx; by = sy; }
          }
          if (bx < 0) halt('inpaint: no source patch outside mask');
          const q = px(img, by * w + bx);
          out[i * 4] = q[0]; out[i * 4 + 1] = q[1]; out[i * 4 + 2] = q[2];
          totalDist += best === Infinity ? 0 : best; filled++;
          filledMask[i] = 1; remaining.delete(i); progressed = true;
        }
        if (!progressed) halt('inpaint: mask has no known boundary');
      }
      return {
        image: { width: w, height: h, rgba: out },
        summary: `inpainted rect (${rect.x},${rect.y},${rect.w}x${rect.h}) via deterministic patch search`,
        metrics: { filledPixels: filled, meanPatchDistance: round(totalDist / Math.max(1, filled), 2) },
      };
    }
    case 'clone': case 'poisson': {
      const src = rectArg({ x: a.sx ?? a.x, y: a.sy ?? a.y, w: a.w ?? a.width, h: a.h ?? a.height }, img);
      const dx = Math.floor(num(a.dx ?? a.destx, NaN)), dy = Math.floor(num(a.dy ?? a.desty, NaN));
      if (!Number.isFinite(dx) || !Number.isFinite(dy)) halt('clone needs dx and dy destination');
      if (dx < 0 || dy < 0 || dx + src.w > w || dy + src.h > h) halt(`clone destination (${dx},${dy})+${src.w}x${src.h} outside image`);
      if (src.w * src.h > 256 * 256) halt('clone region exceeds 256x256 Poisson cap');
      // Poisson seamless clone: Δf = Δg inside, f = destination on boundary.
      // Gauss–Seidel iterations, residual reported.
      const f = new Float64Array(src.w * src.h * 3);
      const gAt = (x: number, y: number, c: number) => img.rgba[((src.y + y) * w + src.x + x) * 4 + c];
      const dAt = (x: number, y: number, c: number) => img.rgba[((dy + y) * w + dx + x) * 4 + c];
      for (let y = 0; y < src.h; y++) for (let x = 0; x < src.w; x++)
        for (let c = 0; c < 3; c++) f[(y * src.w + x) * 3 + c] = dAt(x, y, c);
      let residual = 0;
      const iterations = Math.min(2000, Math.max(60, src.w * src.h));
      for (let iter = 0; iter < iterations; iter++) {
        residual = 0;
        for (let y = 0; y < src.h; y++) for (let x = 0; x < src.w; x++) {
          if (x === 0 || y === 0 || x === src.w - 1 || y === src.h - 1) continue; // Dirichlet boundary
          for (let c = 0; c < 3; c++) {
            const lapG = 4 * gAt(x, y, c) - gAt(x - 1, y, c) - gAt(x + 1, y, c) - gAt(x, y - 1, c) - gAt(x, y + 1, c);
            const idx = (y * src.w + x) * 3 + c;
            const next = (f[idx - 3] + f[idx + 3] + f[idx - src.w * 3] + f[idx + src.w * 3] + lapG) / 4;
            residual = Math.max(residual, Math.abs(next - f[idx]));
            f[idx] = next;
          }
        }
        if (residual < 0.01) break;
      }
      for (let y = 0; y < src.h; y++) for (let x = 0; x < src.w; x++) {
        const i = (dy + y) * w + dx + x;
        for (let c = 0; c < 3; c++) out[i * 4 + c] = clamp255(f[(y * src.w + x) * 3 + c]);
      }
      return {
        image: { width: w, height: h, rgba: out },
        summary: `Poisson clone (${src.x},${src.y},${src.w}x${src.h}) -> (${dx},${dy}), gradient-domain seamless`,
        metrics: { residual: round(residual, 4), regionPixels: src.w * src.h },
      };
    }
    default: return halt(`unknown vision edit op "${op}" (recolor|relight|inpaint|clone)`);
  }
}

// ------------------------------------------------------------- spec parser
/** Parametric EN/AR spec: `width=64 height=48 bg=#101820; rect x=8 y=8 w=20 h=12 fill=#2563eb;
 *  circle cx=40 cy=24 r=10 fill=#f59e0b; line x1=0 y1=47 x2=63 y2=0 stroke=#ffffff;
 *  gradient from=#000000 to=#ffffff` — computed per-pixel, no canned scene. */
export function parseVisionSpec(spec: string): VisionImage {
  const text = String(spec ?? '').trim();
  if (!text) halt('vision.create needs spec or image/pngBase64 input');
  let width = 64, height = 48;
  const bgMatch = text.match(/\bbg(?:round)?\s*=\s*(#[0-9a-fA-F]{6})/) ?? text.match(/خلفية\s*=\s*(#[0-9a-fA-F]{6})/);
  const wMatch = text.match(/\bwidth\s*=\s*(\d+)/) ?? text.match(/عرض\s*=\s*(\d+)/);
  const hMatch = text.match(/\bheight\s*=\s*(\d+)/) ?? text.match(/ارتفاع\s*=\s*(\d+)/);
  if (wMatch) width = Number(wMatch[1]);
  if (hMatch) height = Number(hMatch[1]);
  if (width < 1 || height < 1 || width > 1024 || height > 1024) halt(`vision spec size ${width}x${height} outside 1..1024`);
  const bg = bgMatch ? parseHexColor(bgMatch[1], 'bg') : [16, 24, 32] as [number, number, number];
  const rgba = new Array(width * height * 4);
  for (let i = 0; i < width * height; i++) rgba.splice(i * 4, 4, bg[0], bg[1], bg[2], 255);
  const kv = (seg: string) => {
    const m: Record<string, string> = {};
    for (const pair of seg.matchAll(/([a-zA-Z\u0600-\u06FF][a-zA-Z0-9\u0600-\u06FF]*)\s*=\s*([^\s;]+)/g)) m[pair[1].toLowerCase()] = pair[2];
    return m;
  };
  const setPx = (x: number, y: number, c: [number, number, number]) => {
    if (x >= 0 && y >= 0 && x < width && y < height) rgba.splice((y * width + x) * 4, 4, c[0], c[1], c[2], 255);
  };
  let shapes = 0;
  for (const segRaw of text.split(/[;\n]/)) {
    const seg = segRaw.trim(); if (!seg) continue;
    const m = kv(seg);
    const fill = m.fill || m.color || m.stroke || m['لون'] ? parseHexColor(m.fill ?? m.color ?? m.stroke ?? m['لون'], 'fill') : [37, 99, 235] as [number, number, number];
    if (/^(rect|rectangle|مستطيل)(?:\s|$)/i.test(seg)) {
      const x = Math.floor(num(m.x, 0)), y = Math.floor(num(m.y, 0));
      const rw = Math.floor(num(m.w ?? m.width, 0)), rh = Math.floor(num(m.h ?? m.height, 0));
      if (rw < 1 || rh < 1) halt(`rect segment needs w/h: "${seg}"`);
      for (let yy = y; yy < y + rh; yy++) for (let xx = x; xx < x + rw; xx++) setPx(xx, yy, fill);
      shapes++;
    } else if (/^(circle|دائرة)(?:\s|$)/i.test(seg)) {
      const cx = num(m.cx ?? m.x, width / 2), cy = num(m.cy ?? m.y, height / 2), r = num(m.r ?? m.radius, 0);
      if (r <= 0) halt(`circle segment needs r>0: "${seg}"`);
      for (let yy = Math.floor(cy - r); yy <= cy + r; yy++) for (let xx = Math.floor(cx - r); xx <= cx + r; xx++)
        if ((xx - cx) ** 2 + (yy - cy) ** 2 <= r * r) setPx(xx, yy, fill);
      shapes++;
    } else if (/^(ellipse|بيضاوي)(?:\s|$)/i.test(seg)) {
      const cx = num(m.cx ?? m.x, width / 2), cy = num(m.cy ?? m.y, height / 2);
      const rx = num(m.rx, 0), ry = num(m.ry, 0);
      if (rx <= 0 || ry <= 0) halt(`ellipse segment needs rx/ry>0: "${seg}"`);
      for (let yy = Math.floor(cy - ry); yy <= cy + ry; yy++) for (let xx = Math.floor(cx - rx); xx <= cx + rx; xx++)
        if ((xx - cx) ** 2 / (rx * rx) + (yy - cy) ** 2 / (ry * ry) <= 1) setPx(xx, yy, fill);
      shapes++;
    } else if (/^(line|خط)(?:\s|$)/i.test(seg)) {
      const x1 = num(m.x1, 0), y1 = num(m.y1, 0), x2 = num(m.x2, width - 1), y2 = num(m.y2, height - 1);
      const steps = Math.max(1, Math.ceil(Math.hypot(x2 - x1, y2 - y1)));
      for (let s = 0; s <= steps; s++) setPx(Math.round(x1 + (x2 - x1) * s / steps), Math.round(y1 + (y2 - y1) * s / steps), fill);
      shapes++;
    } else if (/^(gradient|تدرج)(?:\s|$)/i.test(seg)) {
      const from = parseHexColor(m.from ?? '#000000', 'gradient from');
      const to = parseHexColor(m.to ?? '#ffffff', 'gradient to');
      const vertical = /vertical|عمودي/i.test(seg);
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        const t = vertical ? y / Math.max(1, height - 1) : x / Math.max(1, width - 1);
        setPx(x, y, [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t, from[2] + (to[2] - from[2]) * t].map(clamp255) as [number, number, number]);
      }
      shapes++;
    }
  }
  if (!shapes && !bgMatch) halt('vision spec contains no shapes (rect|circle|ellipse|line|gradient) and no bg');
  return assertImage({ width, height, rgba });
}

// ----------------------------------------------------------------- command
const artifact = (name: string, ext: string, bytes: Uint8Array | string): Artifact => ({
  fileName: `${name.replace(/[^\w-]+/g, '-').slice(0, 48) || 'vision'}.${ext}`,
  mimeType: ext === 'png' ? 'image/png' : ext === 'svg' ? 'image/svg+xml' : ext === 'stl' ? 'model/stl' : 'application/json',
  bytes: typeof bytes === 'string' ? new TextEncoder().encode(bytes) : bytes,
});
const pngOf = (img: VisionImage) => encodeRgbaToPng(new Uint8Array(img.rgba), img.width, img.height);

function reportFor(img: VisionImage | null, extra: Record<string, unknown> = {}): CraftReport {
  const errors = img ? validateVisionImage(img) : [];
  return {
    verified: false, ok: errors.length === 0,
    checks: [{ name: 'vision image invariants', ok: errors.length === 0, detail: img ? `${img.width}x${img.height} RGBA, finite, within CPU cap` : 'no image' }],
    overlaps: [], clipped: [], errors, warnings: ['heuristic pixel vision — metrics reported, verified: false'],
    ...extra,
  };
}
function commitVision(state: CraftVisionState, image: VisionImage, label: string): CraftVisionState {
  const doc: VisionDoc = { image, name: state.name };
  const preview = journalPreview(state.journal, doc, (c) => validateVisionImage(c.image), label);
  if (!preview.ok) halt(`vision preview rollback: ${preview.errors.join('; ')}`);
  const journal = journalCommit(preview.journal);
  return { image: journal.present.image, name: journal.present.name, journal, sourceArtifactId: state.sourceArtifactId ?? null };
}


// ------------------------------------------------- projective (Drop 1)
function parsePtList(raw: unknown, what: string): Pt[] {
  if (Array.isArray(raw)) {
    return raw.map((p) => {
      const a = p as number[];
      if (!Array.isArray(a) || a.length !== 2) return halt(`${what}: point must be [x,y]`);
      return [Number(a[0]), Number(a[1])] as Pt;
    });
  }
  const text = String(raw ?? '').trim();
  if (!text) return halt(`${what} is empty`);
  return text.split(';').map((seg) => {
    const nums = seg.trim().split(/[\s,]+/).filter(Boolean).map(Number);
    if (nums.length !== 2 || nums.some((v) => !Number.isFinite(v))) return halt(`${what}: bad point "${seg}" (use x,y;x,y;...)`);
    return [nums[0], nums[1]] as Pt;
  });
}
function parsePt(raw: unknown, what: string): Pt | undefined {
  if (raw === undefined || raw === null || String(raw).trim() === '') return undefined;
  if (Array.isArray(raw) && raw.length === 2) return [Number(raw[0]), Number(raw[1])] as Pt;
  const nums = String(raw).split(/[\s,;]+/).filter(Boolean).map(Number);
  if (nums.length !== 2 || nums.some((v) => !Number.isFinite(v))) return halt(`${what} must be x,y`);
  return [nums[0], nums[1]] as Pt;
}
function parseSegmentList(raw: unknown): Array<{ label?: string; from: Pt; to: Pt }> {
  if (Array.isArray(raw)) return raw as Array<{ label?: string; from: Pt; to: Pt }>;
  const text = String(raw ?? '').trim();
  if (!text) return [];
  return text.split(';').map((seg, i) => {
    const nums = seg.trim().split(/[\s,]+/).filter(Boolean).map(Number);
    if (nums.length !== 4 || nums.some((v) => !Number.isFinite(v)))
      return halt(`segments: bad segment "${seg}" (use x0,y0,x1,y1;x0,y0,x1,y1)`);
    return { label: `segment-${i + 1}`, from: [nums[0], nums[1]] as Pt, to: [nums[2], nums[3]] as Pt };
  });
}
function parsePolygonList(raw: unknown): Array<{ label?: string; points: Pt[] }> {
  if (Array.isArray(raw)) return raw as Array<{ label?: string; points: Pt[] }>;
  const text = String(raw ?? '').trim();
  if (!text) return [];
  return text.split('|').map((poly, i) => ({
    label: `polygon-${i + 1}`,
    points: poly.trim().split(/[\s;]+/).filter(Boolean).map((pair) => {
      const nums = pair.split(',').map(Number);
      if (nums.length !== 2 || nums.some((v) => !Number.isFinite(v))) return halt(`polygons: bad point "${pair}"`);
      return [nums[0], nums[1]] as Pt;
    }),
  }));
}
function imageArg(raw: unknown, b64: unknown, what: string): VisionImage | null {
  if (raw && typeof raw === 'object') {
    const r = raw as { width: number; height: number; rgba: ArrayLike<number> };
    return imageFromRgba(r.width, r.height, r.rgba);
  }
  if (typeof b64 === 'string' && b64) {
    const bytes = Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0));
    const decoded = decodePngRgba(bytes);
    if (!decoded) return halt(`${what}: PNG could not be decoded by the pure-TS decoder`);
    return imageFromRgba(decoded.width, decoded.height, decoded.rgba);
  }
  return null;
}
const KNOWN_SCALE_MM: Record<string, number> = {
  a4: 210, a4width: 210, a4height: 297, door: 2100, doorheight: 2100, tile: 600, tile600: 600,
};

export function executeCraftVisionCommand(
  command: string, args: Args = {}, state: CraftVisionState = createCraftVisionState(),
): CraftVisionResult {
  const name = String(args.name ?? state.name ?? 'vision');
  const done = (next: CraftVisionState, summary: string, artifacts: Artifact[] = [], data?: unknown): CraftVisionResult =>
    ({ state: next, artifacts, summary, data, report: reportFor(next.image, data && typeof data === 'object' ? { vision: data } : {}) });
  const needImage = (): VisionImage => state.image ?? halt(`${command} before vision.create`);
  switch (command) {
    case 'vision.create': {
      let image: VisionImage;
      if (args.image && typeof args.image === 'object') {
        const raw = args.image as { width: number; height: number; rgba: ArrayLike<number> };
        image = imageFromRgba(raw.width, raw.height, raw.rgba);
      } else if (typeof args.pngBase64 === 'string' || typeof args.base64 === 'string') {
        const b64 = String(args.pngBase64 ?? args.base64);
        const bytes = Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0));
        const decoded = decodePngRgba(bytes);
        if (!decoded) return halt('vision.create: PNG could not be decoded by the pure-TS decoder (interlaced/unsupported); pass image {width,height,rgba} or a workspace artifact');
        image = imageFromRgba(decoded.width, decoded.height, decoded.rgba);
      } else {
        image = parseVisionSpec(String(args.spec ?? ''));
      }
      const next = commitVision({ ...state, name }, image, 'vision.create');
      return done(next, `vision image loaded ${image.width}x${image.height} (pure-math RGBA, verified: false)`,
        [artifact(name, 'png', pngOf(image))], { width: image.width, height: image.height, verified: false });
    }
    case 'vision.decompose': {
      const img = needImage();
      const { decomposition, albedo, shading, matte } = decomposeVision(img, Math.floor(num(args.layers, 4)));
      const svg = primitivesToSvg(img, decomposition.primitives);
      return done(state,
        `vision decompose: ${decomposition.layers.length} soft layers (recon PSNR ${decomposition.layerReconstructionPsnr} dB), ` +
        `intrinsic RMSE ${decomposition.intrinsicReconstructionRmse}, matte fg ${decomposition.matteForegroundFraction} (energy ${decomposition.matteEnergy}), ` +
        `${decomposition.primitives.length} primitive(s), verified: false`,
        [artifact(`${name}-decompose`, 'json', JSON.stringify(decomposition, null, 2)),
         artifact(`${name}-matte`, 'png', pngOf(matte)),
         artifact(`${name}-albedo`, 'png', pngOf(albedo)),
         artifact(`${name}-shading`, 'png', pngOf(shading)),
         artifact(`${name}-primitives`, 'svg', svg)],
        decomposition);
    }
    case 'vision.edit': {
      const op = String(args.op ?? halt('vision.edit needs op'));
      if (op === 'undo' || op === 'redo') {
        const journal = op === 'undo' ? journalUndo(state.journal) : journalRedo(state.journal);
        const next: CraftVisionState = { image: journal.present.image, name: journal.present.name, journal, sourceArtifactId: state.sourceArtifactId ?? null };
        return done(next, journal === state.journal ? `nothing to ${op}` : `${op} vision`,
          next.image ? [artifact(name, 'png', pngOf(next.image))] : []);
      }
      const outcome = applyVisionEdit(needImage(), op, args);
      const next = commitVision(state, outcome.image, `vision.${op}`);
      return done(next, `${outcome.summary} (verified: false)`, [artifact(name, 'png', pngOf(outcome.image))],
        { op, metrics: outcome.metrics, verified: false });
    }
    case 'vision.audit': {
      const img = needImage();
      let reference: VisionImage | null = null;
      if (args.reference && typeof args.reference === 'object') {
        const raw = args.reference as { width: number; height: number; rgba: ArrayLike<number> };
        reference = imageFromRgba(raw.width, raw.height, raw.rgba);
      } else if (String(args.compare ?? '') === 'previous') {
        reference = state.journal.past[state.journal.past.length - 1]?.before.image ?? null;
        if (!reference) halt('vision.audit compare=previous: no previous journal image');
      }
      const audit = auditVision(img, reference);
      return done(state,
        `vision audit: contrast ${audit.contrastRatio}:1 (WCAG AA ${audit.wcagAA ? 'pass' : 'FAIL'}), ` +
        `coverage ${audit.foregroundCoverage}, ${audit.findings.length} finding(s)` +
        (audit.ssimVsReference !== null ? `, SSIM ${audit.ssimVsReference}, PSNR ${audit.psnrVsReference} dB` : '') +
        ', verified: false',
        [artifact(`${name}-audit`, 'json', JSON.stringify(audit, null, 2))], audit);
    }
    case 'vision.rectify': {
      const img = needImage();
      const quad = args.quad !== undefined && String(args.quad).trim() ? parsePtList(args.quad, 'quad') : null;
      let result;
      try {
        result = rectifyVision(img, quad, {
          width: args.width !== undefined ? Math.round(num(args.width, 0)) : undefined,
          height: args.height !== undefined ? Math.round(num(args.height, 0)) : undefined,
        });
      } catch (e) {
        if (e instanceof CraftVisionProjectiveHalt) return halt(e.message);
        throw e;
      }
      const next = commitVision(state, result.image, 'vision.rectify');
      const { image: _img, ...data } = result;
      return done(next,
        `vision rectify (${result.method}): quad ${JSON.stringify(result.quad)} -> ${result.outputWidth}x${result.outputHeight}, ` +
        `condition ${result.conditionNumber}, reprojection RMSE ${result.reprojectionRmsePx}px, verified: false`,
        [artifact(`${name}-rectified`, 'png', pngOf(result.image)),
         artifact(`${name}-rectify`, 'json', JSON.stringify(data, null, 2))],
        data);
    }
    case 'vision.measure': {
      const img = needImage();
      let ref: [Pt, Pt] | null = null;
      if (args.ref !== undefined && String(args.ref).trim()) {
        const nums = String(args.ref).split(/[\s,;]+/).filter(Boolean).map(Number);
        if (nums.length !== 4 || nums.some((v) => !Number.isFinite(v))) halt('vision.measure ref must be x0,y0,x1,y1');
        ref = [[nums[0], nums[1]], [nums[2], nums[3]]];
      }
      const known = String(args.known ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
      const refMm = args.refmm ?? args.refMm ?? (known ? KNOWN_SCALE_MM[known] : undefined);
      if (known && refMm === undefined) halt(`vision.measure known="${known}" unknown (a4|a4height|door|tile)`);
      if (!ref && refMm !== undefined) ref = [[0, 0], [img.width - 1, 0]]; // rectified frame width = known scale
      let result;
      try {
        result = measureVision(img, {
          ref, refMm: refMm as number | string | undefined,
          scaleMmPerPx: (args.scalemmperpx ?? args.scaleMmPerPx) as number | string | undefined,
          segments: parseSegmentList(args.segments ?? args.segment),
          polygons: parsePolygonList(args.polygons ?? args.polygon),
          angles: Array.isArray(args.angles) ? args.angles as Array<{ label?: string; a: Pt; at: Pt; b: Pt }> : [],
        });
      } catch (e) {
        if (e instanceof CraftVisionProjectiveHalt) return halt(e.message);
        throw e;
      }
      const { svg, ...data } = result;
      const segText = result.segments.map((s) => `${s.label} ${s.lengthMm}±${s.uncertaintyMm}mm`).join(', ');
      const polyText = result.polygons.map((p) => `${p.label} ${p.areaM2}m²`).join(', ');
      return done(state,
        `vision measure: scale ${result.scaleMmPerPx} mm/px (${result.scaleExact})` +
        (segText ? `; ${segText}` : '') + (polyText ? `; ${polyText}` : '') + ', verified: false',
        [artifact(`${name}-measure`, 'svg', svg),
         artifact(`${name}-measure`, 'json', JSON.stringify(data, null, 2))],
        data);
    }
    case 'vision.align': case 'vision.align_fft': case 'vision.diff': {
      const img = needImage();
      let target = imageArg(args.target ?? args.reference, args.targetpngbase64 ?? args.targetBase64 ?? args.referencepngbase64, command);
      if (!target && String(args.compare ?? '') === 'previous') {
        target = state.journal.past[state.journal.past.length - 1]?.before.image ?? null;
        if (!target) halt(`${command} compare=previous: no previous journal image`);
      }
      if (!target) return halt(`${command} needs a target image (target={width,height,rgba}, targetPngBase64=, compare=previous, or a second workspace PNG)`);
      try {
        if (command === 'vision.align_fft') {
          const result = alignFftVision(img, target, { seed: Math.round(num(args.seed, 1337)) });
          const next = commitVision(state, result.image, 'vision.align_fft');
          const { image: _img, ...data } = result;
          return done(next,
            `vision align_fft (Fourier-Mellin): rotation ${result.angleDeg}deg, scale ${result.scale}, ` +
            `translation (${result.tx},${result.ty})px, peak SNR ${result.peakSnr}, verified: false`,
            [artifact(`${name}-aligned-fft`, 'png', pngOf(result.image)),
             artifact(`${name}-align-fft`, 'json', JSON.stringify(data, null, 2))],
            data);
        }
        if (command === 'vision.align') {
          const result = alignVision(img, target, { seed: Math.round(num(args.seed, 1337)) });
          const next = commitVision(state, result.image, 'vision.align');
          const { image: _img, ...data } = result;
          return done(next,
            `vision align: ${result.matches} BRIEF matches, ${result.inliers} RANSAC inliers ` +
            `(ratio ${result.inlierRatio}), reprojection RMSE ${result.reprojectionRmsePx}px, verified: false`,
            [artifact(`${name}-aligned`, 'png', pngOf(result.image)),
             artifact(`${name}-align`, 'json', JSON.stringify(data, null, 2))],
            data);
        }
        const alignMode = String(args.align ?? '').toLowerCase();
        const diffOpts = {
          thresholdDeltaE: num(args.threshold ?? args.thresholddeltae, 10),
          seed: Math.round(num(args.seed, 1337)),
        };
        let result;
        let fftAlignment: Record<string, unknown> | null = null;
        if (alignMode === 'fft') {
          const aligned = alignFftVision(img, target, { seed: diffOpts.seed });
          const { image: _ai, ...fftData } = aligned;
          fftAlignment = { method: 'fourier-mellin', ...fftData };
          result = diffVision(img, aligned.image, diffOpts);
        } else if (alignMode === 'auto') {
          try {
            result = diffVision(img, target, { ...diffOpts, align: true });
          } catch (e) {
            if (!(e instanceof CraftVisionProjectiveHalt)) throw e;
            // Feature alignment HALTed (repetitive/low-corner): Fourier-Mellin fallback.
            const aligned = alignFftVision(img, target, { seed: diffOpts.seed });
            const { image: _ai, ...fftData } = aligned;
            fftAlignment = { method: 'fourier-mellin-fallback', featureAlignHalt: e.message, ...fftData };
            result = diffVision(img, aligned.image, diffOpts);
          }
        } else {
          result = diffVision(img, target, {
            ...diffOpts,
            align: alignMode === 'true' || args.align === true,
          });
        }
        const { heatmap, ...rest } = result;
        const data = fftAlignment ? { ...rest, alignment: fftAlignment } : rest;
        return done(state,
          `vision diff: mean ΔE00 ${result.meanDeltaE2000}, changed ${(result.changedFraction * 100).toFixed(2)}%, ` +
          `${result.regions.length} region(s), SSIM ${result.ssim}, PSNR ${result.psnrDb} dB, verified: false`,
          [artifact(`${name}-diff-heatmap`, 'png', pngOf(heatmap)),
           artifact(`${name}-diff`, 'json', JSON.stringify(data, null, 2))],
          data);
      } catch (e) {
        if (e instanceof CraftVisionProjectiveHalt || e instanceof CraftVisionGeometryHalt) return halt(e.message);
        throw e;
      }
    }
    case 'vision.match_symbol': {
      const img = needImage();
      let template: VisionImage;
      const symbol = String(args.symbol ?? args.template ?? '').trim();
      if (args.templaterect !== undefined || args.templateRect !== undefined) {
        const raw = String(args.templaterect ?? args.templateRect);
        const nums = raw.split(/[\s,;]+/).filter(Boolean).map(Number);
        if (nums.length !== 4 || nums.some((v) => !Number.isFinite(v)))
          halt('vision.match_symbol templateRect must be x,y,w,h');
        const [tx, ty, tw, th] = nums.map(Math.floor);
        if (tw < 2 || th < 2 || tx < 0 || ty < 0 || tx + tw > img.width || ty + th > img.height)
          halt(`vision.match_symbol templateRect (${tx},${ty},${tw}x${th}) outside image ${img.width}x${img.height}`);
        const rgba: number[] = [];
        for (let y = ty; y < ty + th; y++) for (let x = tx; x < tx + tw; x++) {
          const i = (y * img.width + x) * 4;
          rgba.push(img.rgba[i], img.rgba[i + 1], img.rgba[i + 2], img.rgba[i + 3]);
        }
        template = imageFromRgba(tw, th, rgba);
      } else if (symbol && !args.templateimage && !args.templatepngbase64) {
        try { template = parametricSymbolTemplate(symbol); }
        catch (e) { if (e instanceof CraftVisionAdvancedHalt) return halt(e.message); throw e; }
      } else {
        const t = imageArg(args.templateimage ?? args.templateImage,
          args.templatepngbase64 ?? args.templatePngBase64, command);
        if (!t) return halt('vision.match_symbol needs symbol=door|circle|cross|rect, templateRect=x,y,w,h, or a template image (second workspace PNG)');
        template = t;
      }
      try {
        const result = matchSymbol(img, template, {
          threshold: args.threshold !== undefined ? num(args.threshold, NaN) : undefined,
          minArea: args.minarea !== undefined ? num(args.minarea, 8) : undefined,
        });
        const { svg, ...data } = result;
        return done(state,
          `vision match_symbol: ${result.count} detection(s) at threshold ${result.threshold} ` +
          `(${result.candidatesConsidered} candidate(s) considered), verified: false`,
          [artifact(`${name}-symbols`, 'svg', svg),
           artifact(`${name}-symbols`, 'json', JSON.stringify(data, null, 2))],
          data);
      } catch (e) {
        if (e instanceof CraftVisionAdvancedHalt) return halt(e.message);
        throw e;
      }
    }
    case 'vision.composite_3d': {
      const img = needImage();
      const atRaw = String(args.at ?? '').trim();
      let at: [number, number] | undefined;
      if (atRaw) {
        const nums = atRaw.split(/[\s,;]+/).filter(Boolean).map(Number);
        if (nums.length !== 2 || nums.some((v) => !Number.isFinite(v)))
          halt('vision.composite_3d at must be x,y');
        at = [nums[0], nums[1]];
      }
      try {
        const result = composite3d(img, {
          scene: args.scene3dscene as Scene3DIR | undefined,
          solidMesh: args.solidmesh as SolidMesh | undefined,
          sceneSpec: args.scenespec ? String(args.scenespec) : undefined,
          solidSpec: args.solidspec ? String(args.solidspec) : undefined,
        }, {
          at,
          scale: args.scale !== undefined ? num(args.scale, NaN) : undefined,
          yawDeg: num(args.yawdeg ?? args.yaw, 0),
          fovDeg: args.fov !== undefined ? num(args.fov, NaN) : undefined,
          poisson: String(args.poisson ?? '').toLowerCase() === 'true' || args.poisson === true,
          samples: Math.floor(num(args.samples, 4)),
        });
        const next = commitVision(state, result.image, 'vision.composite_3d');
        const { image: _img, ...data } = result;
        return done(next,
          `vision composite_3d (${result.source}): light dir ${JSON.stringify(result.estimatedLightDir)}, ` +
          `ambient tint ${result.ambientTint}, bbox ${JSON.stringify(result.bbox)}, ` +
          `shadow darkening ${result.shadowDarkening}` +
          (result.poisson ? `, Poisson residual ${result.poissonResidual}` : '') +
          ', verified: false',
          [artifact(`${name}-composite`, 'png', pngOf(result.image)),
           artifact(`${name}-composite`, 'json', JSON.stringify(data, null, 2))],
          data);
      } catch (e) {
        if (e instanceof CraftVisionAdvancedHalt) return halt(e.message);
        throw e;
      }
    }
    case 'vision.auto_fix': {
      const img = needImage();
      try {
        const result = autoFixVision(img, {
          maxIters: Math.floor(num(args.maxiters ?? args.maxIters, 4)),
        });
        const next = commitVision(state, result.image, 'vision.auto_fix');
        const { image: _img, ...data } = result;
        return done(next,
          `vision auto_fix: contrast ${result.contrastBefore} -> ${result.contrastAfter}:1, ` +
          `clipped ${result.clippedBefore} -> ${result.clippedAfter}, ` +
          `${result.iterations} repair iteration(s), SSIM vs original ${result.ssimVsOriginal}, verified: false`,
          [artifact(`${name}-autofix`, 'png', pngOf(result.image)),
           artifact(`${name}-autofix`, 'json', JSON.stringify(data, null, 2))],
          data);
      } catch (e) {
        if (e instanceof CraftVisionAdvancedHalt) return halt(e.message);
        throw e;
      }
    }
    case 'vision.lines': {
      const img = needImage();
      try {
        const result = detectLines(img, {
          minLength: args.minlength !== undefined || args.minLength !== undefined
            ? num(args.minlength ?? args.minLength, NaN) : undefined,
          threshold: args.threshold !== undefined ? num(args.threshold, NaN) : undefined,
          maxLines: args.maxlines !== undefined || args.maxLines !== undefined
            ? Math.floor(num(args.maxlines ?? args.maxLines, NaN)) : undefined,
          seed: Math.round(num(args.seed, 1337)),
        });
        const { svg, ...data } = result;
        const top = result.lines.slice(0, 3)
          .map((s) => `${s.length}px@${s.angleDeg}deg(${s.method})`).join(', ');
        return done(state,
          `vision lines: ${result.count} segment(s) from ${result.chains} edge chain(s) + ` +
          `${result.houghPeaks} Hough peak(s), ${result.edgePixels} edge px` +
          (top ? `; longest ${top}` : '') + ', verified: false',
          [artifact(`${name}-lines`, 'svg', svg),
           artifact(`${name}-lines`, 'json', JSON.stringify(data, null, 2))],
          data);
      } catch (e) {
        if (e instanceof CraftVisionLinesHalt) return halt(e.message);
        throw e;
      }
    }
    case 'vision.undistort': {
      const img = needImage();
      try {
        const lambdaRaw = args.lambda ?? args.k1;
        const result = undistortVision(img, {
          lambda: lambdaRaw !== undefined ? num(lambdaRaw, NaN) : undefined,
          auto: String(args.auto ?? '').toLowerCase() === 'true' || args.auto === true
            || lambdaRaw === undefined,
          center: parsePt(args.center, 'vision.undistort center'),
        });
        const next = commitVision(state, result.image, 'vision.undistort');
        const { image: _img, ...data } = result;
        return done(next,
          `vision undistort (division model): lambda ${result.lambda}, center ${JSON.stringify(result.center)}, ` +
          `straightness RMSE ${result.straightnessRmseBeforePx} -> ${result.straightnessRmseAfterPx}px ` +
          `over ${result.chainsUsed} chain(s), verified: false`,
          [artifact(`${name}-undistorted`, 'png', pngOf(result.image)),
           artifact(`${name}-undistort`, 'json', JSON.stringify(data, null, 2))],
          data);
      } catch (e) {
        if (e instanceof CraftVisionGeometryHalt) return halt(e.message);
        throw e;
      }
    }
    case 'vision.calibrate_3d': {
      const img = needImage();
      try {
        const result = calibrate3dVision(img, {
          seed: Math.round(num(args.seed, 1337)),
          refBase: parsePt(args.refbase ?? args.refBase, 'vision.calibrate_3d refBase'),
          refTop: parsePt(args.reftop ?? args.refTop, 'vision.calibrate_3d refTop'),
          refMm: (args.refmm ?? args.refMm) !== undefined ? num(args.refmm ?? args.refMm, NaN) : undefined,
          queryBase: parsePt(args.querybase ?? args.queryBase, 'vision.calibrate_3d queryBase'),
          queryTop: parsePt(args.querytop ?? args.queryTop, 'vision.calibrate_3d queryTop'),
        });
        const { svg, ...data } = result;
        return done(state,
          `vision calibrate_3d: focal ${result.focalPx}px, FOV ${result.fovDeg.horizontal}x${result.fovDeg.vertical}deg, ` +
          `yaw ${result.yawDeg} pitch ${result.pitchDeg} roll ${result.rollDeg}deg, ` +
          `rotation residual ${result.rotationResidual}` +
          (result.height ? `, height ${result.height.heightMm}±${result.height.uncertaintyMm}mm (ref ${result.height.refMm}mm)` : '') +
          ', verified: false',
          [artifact(`${name}-calibrate3d`, 'svg', svg),
           artifact(`${name}-calibrate3d`, 'json', JSON.stringify(data, null, 2))],
          data);
      } catch (e) {
        if (e instanceof CraftVisionGeometryHalt) return halt(e.message);
        throw e;
      }
    }
    case 'vision.stereo_depth': {
      const img = needImage();
      let right = imageArg(args.right ?? args.rightimage ?? args.rightImage ?? args.target,
        args.rightpngbase64 ?? args.rightPngBase64 ?? args.targetpngbase64, command);
      if (!right && String(args.compare ?? '') === 'previous') {
        right = state.journal.past[state.journal.past.length - 1]?.before.image ?? null;
        if (!right) halt('vision.stereo_depth compare=previous: no previous journal image');
      }
      if (!right) return halt('vision.stereo_depth needs a right image (right={width,height,rgba}, rightPngBase64=, compare=previous, or a second workspace PNG)');
      try {
        const rectifiedRaw = String(args.rectified ?? 'true').toLowerCase();
        const result = stereoDepthVision(img, right, {
          focalPx: (args.focalpx ?? args.focalPx) !== undefined ? num(args.focalpx ?? args.focalPx, NaN) : undefined,
          baselineMm: (args.baselinemm ?? args.baselineMm) !== undefined ? num(args.baselinemm ?? args.baselineMm, NaN) : undefined,
          maxDisparity: Math.floor(num(args.maxdisparity ?? args.maxDisparity, 32)),
          rectified: rectifiedRaw === 'auto' ? 'auto' : rectifiedRaw !== 'false',
          exportMesh: !(String(args.exportmesh ?? args.exportMesh ?? 'true').toLowerCase() === 'false' || args.exportMesh === false),
          seed: Math.round(num(args.seed, 1337)),
        });
        const next = commitVision(state, result.heatmap, 'vision.stereo_depth');
        const { disparity: _d, depth: _z, valid: _v, heatmap: _hm, mesh, ...rest } = result;
        const data = { ...rest, mesh };
        return done(next,
          `vision stereo_depth (Census+SGM): valid ${(result.validFraction * 100).toFixed(1)}%, ` +
          `occluded ${(result.occludedFraction * 100).toFixed(1)}%, median disparity ${result.medianDisparityPx}px, ` +
          `median depth ${result.depthStats.median}±${result.depthStats.uncertaintyAtMedian}${result.scaleUnit === 'mm' ? 'mm' : ' (relative)'}` +
          (result.epipolar.mode === 'auto-fundamental'
            ? `, epipolar mean error ${result.epipolar.meanErrorPx}px (${result.epipolar.inliers} inliers)` : '') +
          (result.meshInspection
            ? `, relief mesh watertight ${result.meshInspection.watertight} Euler ${result.meshInspection.eulerCharacteristic}` : '') +
          ', verified: false',
          [artifact(`${name}-depth`, 'png', pngOf(result.heatmap)),
           artifact(`${name}-stereo-depth`, 'json', JSON.stringify(rest, null, 2)),
           ...(mesh ? [artifact(`${name}-relief`, 'stl', exportStl(mesh, `${name}-relief`))] : [])],
          data);
      } catch (e) {
        if (e instanceof CraftVision3dReconHalt) return halt(e.message);
        throw e;
      }
    }
    case 'vision.inverse_fit': {
      const img = needImage();
      try {
        const result = inverseFitVision(img, {
          kind: String(args.kind ?? 'auto').toLowerCase() as 'auto' | 'box' | 'sphere' | 'cylinder',
          fovDeg: (args.fovdeg ?? args.fovDeg ?? args.fov) !== undefined
            ? num(args.fovdeg ?? args.fovDeg ?? args.fov, NaN) : undefined,
          focalPx: (args.focalpx ?? args.focalPx) !== undefined ? num(args.focalpx ?? args.focalPx, NaN) : undefined,
          seed: Math.round(num(args.seed, 1337)),
        });
        const next = commitVision(state, result.image, 'vision.inverse_fit');
        const { image: _side, fittedImage: _fit, scene, ...rest } = result;
        const data = { ...rest, scene };
        return done(next,
          `vision inverse_fit: ${result.kind} silhouette IoU ${result.silhouetteIoU}, ` +
          `edge Chamfer ${result.edgeChamferPx}px, RGB RMSE ${result.rgbRmse} (PSNR ${result.psnrDb} dB), ` +
          `MDL ${result.mdlScore}, ${result.candidatesTried} candidate(s) tried, verified: false`,
          [artifact(`${name}-inverse-fit`, 'png', pngOf(result.image)),
           artifact(`${name}-inverse-fit`, 'json', JSON.stringify(rest, null, 2))],
          data);
      } catch (e) {
        if (e instanceof CraftVision3dReconHalt) return halt(e.message);
        throw e;
      }
    }
    case 'vision.export': {
      const img = needImage();
      const formats = String(args.format ?? args.formats ?? 'png').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
      const artifacts = formats.map((f) => {
        if (f === 'png') return artifact(name, f, pngOf(img));
        if (f === 'svg') return artifact(`${name}-primitives`, f, primitivesToSvg(img, extractPrimitives(img)));
        if (f === 'json') return artifact(`${name}-decompose`, f, JSON.stringify(decomposeVision(img, Math.floor(num(args.layers, 4))).decomposition, null, 2));
        return halt(`unknown vision export format "${f}" (png|svg|json)`);
      });
      return done(state, `vision exported: ${artifacts.map((a) => a.fileName).join(', ')}`, artifacts);
    }
    case 'craft.undo': case 'craft.redo': {
      const journal = command === 'craft.undo' ? journalUndo(state.journal) : journalRedo(state.journal);
      const next: CraftVisionState = { image: journal.present.image, name: journal.present.name, journal, sourceArtifactId: state.sourceArtifactId ?? null };
      return done(next, journal === state.journal ? 'nothing to undo/redo' : `${command} vision`,
        next.image ? [artifact(name, 'png', pngOf(next.image))] : []);
    }
    case 'craft.history': {
      const history = journalHistory(state.journal);
      return done(state, `${history.items.length} vision journal entr(ies)`, [], history);
    }
    default: return halt(`unknown vision command "${command}"`);
  }
}
