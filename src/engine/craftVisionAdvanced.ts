/**
 * Mīzān Drop 2 — Invariant Symbol Vision, Photo-3D Compositing &
 * Autonomous Self-Healing (`vision.match_symbol`, `vision.composite_3d`,
 * `vision.auto_fix`).
 *
 * Pure deterministic CPU math, no neural weights / VLM / GPU / Math.random:
 *  - Symbol matching: Otsu connected components, full Hu invariants I1..I7,
 *    PCA orientation, canonical edge-map Chamfer distance + binary NCC,
 *    non-maximum suppression. Scale/rotation invariant by construction.
 *  - Photo-3D compositing: intrinsic shading-gradient light estimation,
 *    scene3d/solid3d CPU PBR render with geometry-raycast alpha matte,
 *    soft ground contact shadow, alpha-over + optional Poisson
 *    gradient-domain edge harmonization (Gauss–Seidel, residual reported).
 *  - Self-healing: Render/Inspect -> Audit -> Repair -> Re-Audit loop with
 *    monotonic objective acceptance (a degrading step is rolled back),
 *    contrast/exposure/dynamic-range repair + layout overlap/clipping plan.
 * Every report carries verified:false with quantitative metrics — heuristic
 * vision is never formally proven.
 */
import type { VisionImage } from './craftVision';
import {
  parseSceneSpec, rayHit, renderSceneRgba,
  type Scene3DIR, type Vec3,
} from './craftScene3d';
import { parseSolidPipe, solidToScene3d, type SolidMesh } from './craftSolid3d';

export class CraftVisionAdvancedHalt extends Error {
  readonly halt = true;
  constructor(m: string) { super(m); this.name = 'CraftVisionAdvancedHalt'; }
}
const halt = (m: string): never => { throw new CraftVisionAdvancedHalt(m); };
const round = (v: number, p = 4) => Math.round(v * 10 ** p) / 10 ** p;
const clamp255 = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

function assertImg(img: VisionImage | null | undefined, what: string): VisionImage {
  if (!img || !Number.isInteger(img.width) || !Number.isInteger(img.height)
    || img.width < 1 || img.height < 1 || img.width > 1024 || img.height > 1024
    || !Array.isArray(img.rgba) || img.rgba.length !== img.width * img.height * 4
    || img.rgba.some((v) => !Number.isFinite(v) || v < 0 || v > 255))
    halt(`${what}: invalid image (dimensions/rgba/finite, 1024 CPU cap)`);
  return img as VisionImage;
}
const lumAt = (img: VisionImage, i: number) =>
  0.2126 * img.rgba[i * 4] + 0.7152 * img.rgba[i * 4 + 1] + 0.0722 * img.rgba[i * 4 + 2];
function luminanceField(img: VisionImage): Float64Array {
  const n = img.width * img.height; const out = new Float64Array(n);
  for (let i = 0; i < n; i++) out[i] = lumAt(img, i);
  return out;
}
function otsu(lum: Float64Array): number {
  const hist = new Array(256).fill(0);
  for (const v of lum) hist[Math.max(0, Math.min(255, Math.round(v)))]++;
  const n = lum.length; let sum = 0;
  for (let t = 0; t < 256; t++) sum += t * hist[t];
  let sumB = 0, wB = 0, best = -1, threshold = 127;
  for (let t = 0; t < 256; t++) {
    wB += hist[t]; if (!wB) continue;
    const wF = n - wB; if (!wF) break;
    sumB += t * hist[t];
    const between = wB * wF * (sumB / wB - (sum - sumB) / wF) ** 2;
    if (between > best) { best = between; threshold = t; }
  }
  return threshold;
}
/** Minority-side Otsu foreground mask (symbols/objects, not the field). */
function foregroundMask(img: VisionImage): { mask: Uint8Array; lum: Float64Array; threshold: number; fgIsDark: boolean } {
  const lum = luminanceField(img);
  const t = otsu(lum);
  let dark = 0; for (const v of lum) if (v <= t) dark++;
  const fgIsDark = dark <= lum.length / 2;
  const mask = new Uint8Array(lum.length);
  for (let i = 0; i < lum.length; i++) mask[i] = (lum[i] <= t) === fgIsDark ? 1 : 0;
  return { mask, lum, threshold: t, fgIsDark };
}

interface Component {
  pts: Array<[number, number]>; area: number;
  x: number; y: number; w: number; h: number;
  cx: number; cy: number; hu: number[]; angleDeg: number;
}
function components(mask: Uint8Array, w: number, h: number, minArea: number): Component[] {
  const seen = new Uint8Array(w * h); const out: Component[] = [];
  for (let start = 0; start < w * h; start++) {
    if (!mask[start] || seen[start]) continue;
    const stack = [start]; seen[start] = 1; const pts: Array<[number, number]> = [];
    while (stack.length) {
      const i = stack.pop() as number; const x = i % w, y = Math.floor(i / w);
      pts.push([x, y]);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const j = ny * w + nx;
        if (mask[j] && !seen[j]) { seen[j] = 1; stack.push(j); }
      }
    }
    if (pts.length < minArea) continue;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity, sx = 0, sy = 0;
    for (const [x, y] of pts) {
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minY = Math.min(minY, y); maxY = Math.max(maxY, y); sx += x; sy += y;
    }
    const area = pts.length, cx = sx / area, cy = sy / area;
    let mu20 = 0, mu02 = 0, mu11 = 0, mu30 = 0, mu03 = 0, mu21 = 0, mu12 = 0;
    for (const [x, y] of pts) {
      const dx = x - cx, dy = y - cy;
      mu20 += dx * dx; mu02 += dy * dy; mu11 += dx * dy;
      mu30 += dx ** 3; mu03 += dy ** 3; mu21 += dx * dx * dy; mu12 += dx * dy * dy;
    }
    const eta = (mu: number, p: number, q: number) => mu / area ** (1 + (p + q) / 2);
    const e20 = eta(mu20, 2, 0), e02 = eta(mu02, 0, 2), e11 = eta(mu11, 1, 1);
    const e30 = eta(mu30, 3, 0), e03 = eta(mu03, 0, 3), e21 = eta(mu21, 2, 1), e12 = eta(mu12, 1, 2);
    const hu = [
      e20 + e02,
      (e20 - e02) ** 2 + 4 * e11 ** 2,
      (e30 - 3 * e12) ** 2 + (3 * e21 - e03) ** 2,
      (e30 + e12) ** 2 + (e21 + e03) ** 2,
      (e30 - 3 * e12) * (e30 + e12) * ((e30 + e12) ** 2 - 3 * (e21 + e03) ** 2)
        + (3 * e21 - e03) * (e21 + e03) * (3 * (e30 + e12) ** 2 - (e21 + e03) ** 2),
      (e20 - e02) * ((e30 + e12) ** 2 - (e21 + e03) ** 2) + 4 * e11 * (e30 + e12) * (e21 + e03),
      (3 * e21 - e03) * (e30 + e12) * ((e30 + e12) ** 2 - 3 * (e21 + e03) ** 2)
        - (e30 - 3 * e12) * (e21 + e03) * (3 * (e30 + e12) ** 2 - (e21 + e03) ** 2),
    ];
    const angleDeg = (0.5 * Math.atan2(2 * mu11, mu20 - mu02)) * 180 / Math.PI;
    out.push({ pts, area, x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1, cx, cy, hu, angleDeg });
  }
  return out.sort((a, b) => b.area - a.area);
}
function huDistance(a: number[], b: number[]): number {
  let d = 0;
  for (let i = 0; i < 7; i++) {
    const la = Math.sign(a[i]) * Math.log10(Math.abs(a[i]) + 1e-12);
    const lb = Math.sign(b[i]) * Math.log10(Math.abs(b[i]) + 1e-12);
    d += Math.abs(la - lb);
  }
  return d;
}

/** Canonical 32x32 edge map: centroid-aligned, PCA-orientation-normalized,
 *  scale-normalized. Boundary pixels only, so filled and outline symbols
 *  of the same shape agree. */
const CANON = 32;
function canonicalEdges(comp: Component, extraDeg: number): Uint8Array {
  const inSet = new Set(comp.pts.map(([x, y]) => `${x},${y}`));
  const edges = comp.pts.filter(([x, y]) =>
    !inSet.has(`${x - 1},${y}`) || !inSet.has(`${x + 1},${y}`)
    || !inSet.has(`${x},${y - 1}`) || !inSet.has(`${x},${y + 1}`));
  const rad = Math.max(1, Math.sqrt(comp.area));
  const theta = -(comp.angleDeg + extraDeg) * Math.PI / 180;
  const cos = Math.cos(theta), sin = Math.sin(theta);
  const grid = new Uint8Array(CANON * CANON);
  for (const [x, y] of edges) {
    const dx = (x - comp.cx) / rad, dy = (y - comp.cy) / rad;
    const u = dx * cos - dy * sin, v = dx * sin + dy * cos;
    const gx = Math.round(CANON / 2 + u * (CANON / 4));
    const gy = Math.round(CANON / 2 + v * (CANON / 4));
    if (gx >= 0 && gy >= 0 && gx < CANON && gy < CANON) grid[gy * CANON + gx] = 1;
  }
  return grid;
}
function distanceTransform(grid: Uint8Array): Float64Array {
  const INF = 1e6; const d = new Float64Array(CANON * CANON);
  for (let i = 0; i < d.length; i++) d[i] = grid[i] ? 0 : INF;
  for (let y = 0; y < CANON; y++) for (let x = 0; x < CANON; x++) {
    const i = y * CANON + x;
    if (x > 0) d[i] = Math.min(d[i], d[i - 1] + 1);
    if (y > 0) d[i] = Math.min(d[i], d[i - CANON] + 1);
    if (x > 0 && y > 0) d[i] = Math.min(d[i], d[i - CANON - 1] + Math.SQRT2);
    if (x < CANON - 1 && y > 0) d[i] = Math.min(d[i], d[i - CANON + 1] + Math.SQRT2);
  }
  for (let y = CANON - 1; y >= 0; y--) for (let x = CANON - 1; x >= 0; x--) {
    const i = y * CANON + x;
    if (x < CANON - 1) d[i] = Math.min(d[i], d[i + 1] + 1);
    if (y < CANON - 1) d[i] = Math.min(d[i], d[i + CANON] + 1);
    if (x < CANON - 1 && y < CANON - 1) d[i] = Math.min(d[i], d[i + CANON + 1] + Math.SQRT2);
    if (x > 0 && y < CANON - 1) d[i] = Math.min(d[i], d[i + CANON - 1] + Math.SQRT2);
  }
  return d;
}
function chamferAndNcc(a: Uint8Array, b: Uint8Array): { chamfer: number; ncc: number } {
  const dtB = distanceTransform(b), dtA = distanceTransform(a);
  let sumA = 0, cntA = 0, sumB = 0, cntB = 0;
  for (let i = 0; i < a.length; i++) {
    if (a[i]) { sumA += dtB[i]; cntA++; }
    if (b[i]) { sumB += dtA[i]; cntB++; }
  }
  const chamfer = cntA && cntB ? (sumA / cntA + sumB / cntB) / 2 : Infinity;
  const ma = cntA / a.length, mb = cntB / b.length;
  let cov = 0, va = 0, vb = 0;
  for (let i = 0; i < a.length; i++) {
    cov += (a[i] - ma) * (b[i] - mb); va += (a[i] - ma) ** 2; vb += (b[i] - mb) ** 2;
  }
  const ncc = va > 0 && vb > 0 ? cov / Math.sqrt(va * vb) : 0;
  return { chamfer, ncc };
}

/** Parametric symbol templates rendered as ink masks (computed, not canned
 *  detections): door swing, circle, cross, rect outline. */
export function parametricSymbolTemplate(symbol: string): VisionImage {
  const S = 48; const rgba = new Array(S * S * 4).fill(255);
  const ink = (x: number, y: number) => {
    const xi = Math.round(x), yi = Math.round(y);
    if (xi >= 0 && yi >= 0 && xi < S && yi < S) rgba.splice((yi * S + xi) * 4, 4, 0, 0, 0, 255);
  };
  const thick = (x: number, y: number) => { ink(x, y); ink(x + 1, y); ink(x, y + 1); };
  const kind = symbol.toLowerCase().trim();
  if (kind === 'circle' || kind === 'دائرة') {
    for (let a = 0; a < Math.PI * 2; a += 0.01) thick(24 + 16 * Math.cos(a), 24 + 16 * Math.sin(a));
  } else if (kind === 'cross' || kind === 'plus' || kind === 'صليب') {
    for (let i = 8; i < 40; i++) { thick(i, 22); thick(i, 24); thick(22, i); thick(24, i); }
  } else if (kind === 'rect' || kind === 'rectangle' || kind === 'مستطيل') {
    for (let i = 8; i < 40; i++) { thick(i, 10); thick(i, 36); thick(8, i - 0); thick(38, i); }
  } else if (kind === 'door' || kind === 'باب') {
    for (let i = 8; i < 42; i++) thick(8, i); // jamb + leaf
    // quarter swing arc centered on hinge (8,42), radius 32
    for (let a = 0; a <= Math.PI / 2; a += 0.008) thick(8 + 32 * Math.sin(a), 42 - 32 * Math.cos(a));
    for (let i = 0; i <= 32; i++) thick(8 + i, 42);
  } else {
    halt(`unknown parametric symbol "${symbol}" (door|circle|cross|rect)`);
  }
  return { width: S, height: S, rgba };
}

export interface SymbolDetection {
  x: number; y: number; w: number; h: number;
  centroid: [number, number]; angleDeg: number; scale: number;
  score: number; huDistance: number; chamfer: number; ncc: number;
}
export interface MatchSymbolResult {
  verified: false; count: number; threshold: number;
  templateArea: number; templateHu: number[];
  candidatesConsidered: number; detections: SymbolDetection[]; svg: string;
  confidenceNote: string;
}
export function matchSymbol(
  imgIn: VisionImage, templateIn: VisionImage,
  opts: { threshold?: number; minArea?: number; maxScaleRatio?: number } = {},
): MatchSymbolResult {
  const img = assertImg(imgIn, 'match_symbol image');
  const template = assertImg(templateIn, 'match_symbol template');
  const threshold = opts.threshold ?? 0.55;
  if (!Number.isFinite(threshold) || threshold <= 0 || threshold > 1)
    halt(`match_symbol threshold ${threshold} outside (0,1]`);
  const tLum = luminanceField(template);
  const tMean = tLum.reduce((s, v) => s + v, 0) / tLum.length;
  const tVar = tLum.reduce((s, v) => s + (v - tMean) ** 2, 0) / tLum.length;
  if (tVar < 1) halt('match_symbol template is flat/empty (zero variance) — nothing to match');
  const tMask = foregroundMask(template);
  const tComps = components(tMask.mask, template.width, template.height, 4);
  if (!tComps.length) halt('match_symbol template has no foreground component');
  const tComp = tComps[0];
  if (tComp.area > template.width * template.height * 0.95)
    halt('match_symbol template foreground covers the whole template (flat)');
  const minArea = Math.max(4, Math.floor(opts.minArea ?? 8));
  const maxScaleRatio = opts.maxScaleRatio ?? 4;
  if (!Number.isFinite(maxScaleRatio) || maxScaleRatio < 1) halt('match_symbol maxScaleRatio must be >= 1');
  const { mask } = foregroundMask(img);
  const comps = components(mask, img.width, img.height, minArea);
  const tCanon = canonicalEdges(tComp, 0);
  const scored: SymbolDetection[] = [];
  let considered = 0;
  for (const comp of comps) {
    const scale = Math.sqrt(comp.area / tComp.area);
    if (scale < 1 / maxScaleRatio || scale > maxScaleRatio) continue;
    considered++;
    const huDist = huDistance(tComp.hu, comp.hu);
    // PCA orientation has 180° sign ambiguity; try both, keep the better.
    let best = { chamfer: Infinity, ncc: -1 };
    for (const extra of [0, 180]) {
      const cand = canonicalEdges(comp, extra);
      const r = chamferAndNcc(tCanon, cand);
      if (r.chamfer < best.chamfer) best = r;
    }
    const chamferScore = Math.exp(-best.chamfer / 2.5);
    const nccScore = clamp01((best.ncc + 1) / 2);
    const huScore = Math.exp(-huDist / 2);
    const score = 0.45 * chamferScore + 0.35 * nccScore + 0.2 * huScore;
    if (score < threshold) continue;
    let angle = comp.angleDeg - tComp.angleDeg;
    while (angle > 90) angle -= 180;
    while (angle <= -90) angle += 180;
    scored.push({
      x: comp.x, y: comp.y, w: comp.w, h: comp.h,
      centroid: [round(comp.cx, 2), round(comp.cy, 2)],
      angleDeg: round(angle, 2), scale: round(scale, 3),
      score: round(score), huDistance: round(huDist), chamfer: round(best.chamfer, 3), ncc: round(best.ncc),
    });
  }
  // Non-maximum suppression by bbox IoU.
  scored.sort((a, b) => b.score - a.score);
  const detections: SymbolDetection[] = [];
  for (const d of scored) {
    const suppressed = detections.some((k) => {
      const ix = Math.max(0, Math.min(d.x + d.w, k.x + k.w) - Math.max(d.x, k.x));
      const iy = Math.max(0, Math.min(d.y + d.h, k.y + k.h) - Math.max(d.y, k.y));
      const inter = ix * iy;
      return inter / (d.w * d.h + k.w * k.h - inter) > 0.5;
    });
    if (!suppressed) detections.push(d);
  }
  detections.sort((a, b) => a.y - b.y || a.x - b.x);
  const boxes = detections.map((d, i) =>
    `<rect x="${d.x}" y="${d.y}" width="${d.w}" height="${d.h}" fill="none" stroke="#dc2626" stroke-width="2"/>` +
    `<text x="${d.x}" y="${Math.max(10, d.y - 2)}" font-size="10" fill="#dc2626">#${i + 1} ${d.score} ∠${d.angleDeg}° ×${d.scale}</text>`).join('\n');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${img.width}" height="${img.height}" viewBox="0 0 ${img.width} ${img.height}">\n${boxes}\n</svg>`;
  return {
    verified: false, count: detections.length, threshold,
    templateArea: tComp.area, templateHu: tComp.hu.map((v) => round(v, 8)),
    candidatesConsidered: considered, detections, svg,
    confidenceNote: 'score = 0.45·exp(-chamfer/2.5) + 0.35·NCC + 0.2·exp(-huDist/2); '
      + 'component-based: symbols touching other ink merge into one component and may be missed; '
      + 'PCA angle is modulo 180° for symmetric symbols. verified: false.',
  };
}

// ------------------------------------------------------- photo-3D composite
function boxBlurField(values: Float64Array, w: number, h: number, radius: number): Float64Array {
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
export interface LightEstimate {
  /** Image-space direction toward the light: x right, y down, z out of photo. */
  estimatedLightDir: [number, number, number];
  gradientMagnitude: number;
  ambientTint: string; ambientTintRgb: [number, number, number];
  meanLuminance: number;
}
/** Inverse lighting from intrinsic shading: blurred luminance gradient
 *  points toward the brighter side = toward the dominant light. */
export function estimateLight(bgIn: VisionImage): LightEstimate {
  const bg = assertImg(bgIn, 'composite_3d background');
  const { width: w, height: h } = bg;
  const shading = boxBlurField(luminanceField(bg), w, h, Math.max(1, Math.floor(Math.min(w, h) / 32)));
  let gx = 0, gy = 0, mag = 0, count = 0;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    const dx = shading[i + 1] - shading[i - 1];
    const dy = shading[i + w] - shading[i - w];
    const m = Math.hypot(dx, dy);
    gx += dx; gy += dy; mag += m; count++;
  }
  gx /= Math.max(1, count); gy /= Math.max(1, count);
  const gl = Math.hypot(gx, gy);
  // No measurable gradient -> overhead light, named by magnitude ~0.
  const dir: [number, number, number] = gl < 1e-6
    ? [0, -1, 0.35]
    : [gx / gl * 0.8, gy / gl * 0.8 - 0.35, 0.55];
  const dl = Math.hypot(...dir);
  const estimatedLightDir = dir.map((v) => round(v / dl)) as [number, number, number];
  // Ambient tint from the brightest quartile (lit surfaces carry the tint).
  const lum = luminanceField(bg);
  const sorted = [...lum].sort((a, b) => a - b);
  const cut = sorted[Math.floor(sorted.length * 0.75)] ?? 255;
  const tint = [0, 0, 0]; let tc = 0, lumSum = 0;
  for (let i = 0; i < lum.length; i++) {
    lumSum += lum[i];
    if (lum[i] >= cut) { tint[0] += bg.rgba[i * 4]; tint[1] += bg.rgba[i * 4 + 1]; tint[2] += bg.rgba[i * 4 + 2]; tc++; }
  }
  const tintRgb = tint.map((v) => clamp255(v / Math.max(1, tc))) as [number, number, number];
  const hex = `#${tintRgb.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
  return {
    estimatedLightDir, gradientMagnitude: round(mag / Math.max(1, count), 3),
    ambientTint: hex, ambientTintRgb: tintRgb,
    meanLuminance: round(lumSum / lum.length, 2),
  };
}

export interface Composite3dOptions {
  at?: [number, number]; scale?: number; yawDeg?: number; fovDeg?: number;
  poisson?: boolean; samples?: number;
}
export interface Composite3dResult {
  verified: false; image: VisionImage;
  estimatedLightDir: [number, number, number]; ambientTint: string;
  gradientMagnitude: number;
  bbox: [number, number, number, number];
  objectPixels: number; shadowDarkening: number;
  poisson: boolean; poissonResidual: number | null;
  source: 'scene3d' | 'solid3d';
}
/** Geometry alpha matte by casting the same camera rays renderSceneRgba
 *  uses (2x2 supersampled) against rayHit — exact silhouette, no keying. */
function objectMatte(scene: Scene3DIR, width: number, height: number, orbitDeg: number): Float64Array {
  let camPos = scene.camera.position;
  if (orbitDeg) {
    const a = orbitDeg * Math.PI / 180;
    const rel: Vec3 = [camPos[0] - scene.camera.target[0], camPos[1] - scene.camera.target[1], camPos[2] - scene.camera.target[2]];
    camPos = [
      scene.camera.target[0] + rel[0] * Math.cos(a) + rel[2] * Math.sin(a),
      scene.camera.target[1] + rel[1],
      scene.camera.target[2] - rel[0] * Math.sin(a) + rel[2] * Math.cos(a),
    ];
  }
  const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const norm = (a: Vec3): Vec3 => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  const forward = norm(sub(scene.camera.target, camPos));
  const right = norm(cross(forward, [0, 1, 0]));
  const up = cross(right, forward);
  const tanHalf = Math.tan(scene.camera.fovDeg * Math.PI / 360);
  const aspect = width / height;
  const alpha = new Float64Array(width * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    let hits = 0;
    for (const [ox, oy] of [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]] as const) {
      const u = (2 * ((x + ox) / width) - 1) * aspect * tanHalf;
      const v = (1 - 2 * ((y + oy) / height)) * tanHalf;
      const dir = norm([
        forward[0] + right[0] * u + up[0] * v,
        forward[1] + right[1] * u + up[1] * v,
        forward[2] + right[2] * u + up[2] * v,
      ]);
      if (rayHit(scene, camPos, dir)) hits++;
    }
    alpha[y * width + x] = hits / 4;
  }
  return alpha;
}

export function composite3d(
  bgIn: VisionImage,
  object: { scene?: Scene3DIR; solidMesh?: SolidMesh; sceneSpec?: string; solidSpec?: string },
  opts: Composite3dOptions = {},
): Composite3dResult {
  const bg = assertImg(bgIn, 'composite_3d background');
  const scale = opts.scale ?? 0.4;
  if (!Number.isFinite(scale) || scale <= 0 || scale > 2) halt(`composite_3d scale ${scale} outside (0,2]`);
  const yawDeg = opts.yawDeg ?? 0;
  if (!Number.isFinite(yawDeg)) halt('composite_3d yawDeg must be finite');
  if (opts.fovDeg !== undefined && !(opts.fovDeg > 0 && opts.fovDeg < 180))
    halt(`composite_3d fov ${opts.fovDeg} outside (0,180)`);
  const light = estimateLight(bg);
  let scene: Scene3DIR; let source: 'scene3d' | 'solid3d';
  if (object.solidMesh || object.solidSpec) {
    const mesh = object.solidMesh ?? parseSolidPipe(object.solidSpec as string).mesh;
    scene = solidToScene3d(mesh); source = 'solid3d';
  } else if (object.scene || object.sceneSpec) {
    scene = structuredClone(object.scene ?? parseSceneSpec(object.sceneSpec as string));
    source = 'scene3d';
  } else {
    return halt('composite_3d needs an active solid3d/scene3d object (or sceneSpec=/solidSpec=)');
  }
  // Object isolation: drop ground planes so the matte is the object only.
  scene.nodes = scene.nodes.filter((n) => n.kind !== 'plane');
  if (!scene.nodes.length) halt('composite_3d scene has no object nodes (only ground plane)');
  if (opts.fovDeg !== undefined) scene.camera = { ...scene.camera, fovDeg: opts.fovDeg };
  // Inverse lighting: place the key light along the estimated direction,
  // tinted by the photo ambient; sky intensity follows photo brightness.
  const [lx, ly, lz] = light.estimatedLightDir;
  const target = scene.camera.target;
  const dist = Math.max(4, Math.hypot(
    scene.camera.position[0] - target[0],
    scene.camera.position[1] - target[1],
    scene.camera.position[2] - target[2]));
  const tint = light.ambientTintRgb.map((v) => Math.max(0.15, v / 255)) as Vec3;
  scene.lights = [{
    id: 'photo-key', kind: 'area',
    position: [target[0] + lx * dist, target[1] - ly * dist, target[2] + lz * dist],
    target: [...target] as Vec3, color: tint, intensity: 20, size: 3,
  }];
  scene.sky = { mode: 'studio', intensity: clamp01(light.meanLuminance / 255) * 0.9 };
  const objW = Math.max(16, Math.min(512, Math.round(bg.width * scale)));
  const objH = Math.max(12, Math.min(512, Math.round(objW * 0.75)));
  const rendered = renderSceneRgba(scene, {
    width: objW, height: objH,
    samples: Math.max(1, Math.min(16, Math.floor(opts.samples ?? 4))),
    orbitDeg: yawDeg,
  });
  const alpha = objectMatte(scene, objW, objH, yawDeg);
  let minX = objW, minY = objH, maxX = -1, maxY = -1, objectPixels = 0;
  for (let y = 0; y < objH; y++) for (let x = 0; x < objW; x++) {
    if (alpha[y * objW + x] > 0.05) {
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minY = Math.min(minY, y); maxY = Math.max(maxY, y); objectPixels++;
    }
  }
  if (!objectPixels || maxX < 0) halt('composite_3d object rendered empty (outside camera frame)');
  const at = opts.at ?? [Math.round(bg.width / 2), Math.round(bg.height * 0.85)];
  if (!Number.isFinite(at[0]) || !Number.isFinite(at[1])) halt('composite_3d at must be finite x,y');
  // Ground contact: object bbox bottom-center lands on `at`.
  const originX = Math.round(at[0] - (minX + maxX) / 2);
  const originY = Math.round(at[1] - maxY);
  const out = [...bg.rgba];
  // Soft contact shadow: blurred ellipse under the bbox, offset away from
  // the light, darkening measured against the original photo.
  const shadowCx = at[0] - lx * (maxX - minX) * 0.18;
  const shadowCy = at[1] + 2;
  const shadowRx = Math.max(6, (maxX - minX) * 0.55);
  const shadowRy = Math.max(3, shadowRx * 0.22);
  let shadowBefore = 0, shadowAfter = 0, shadowCount = 0;
  for (let y = Math.max(0, Math.floor(shadowCy - shadowRy * 2)); y < Math.min(bg.height, shadowCy + shadowRy * 2); y++)
    for (let x = Math.max(0, Math.floor(shadowCx - shadowRx * 2)); x < Math.min(bg.width, shadowCx + shadowRx * 2); x++) {
      const d = ((x - shadowCx) / shadowRx) ** 2 + ((y - shadowCy) / shadowRy) ** 2;
      if (d >= 4) continue;
      const a = 0.45 * Math.exp(-d * 1.4);
      const i = y * bg.width + x;
      shadowBefore += lumAt(bg, i);
      for (let c = 0; c < 3; c++) out[i * 4 + c] = clamp255(out[i * 4 + c] * (1 - a));
      shadowAfter += luminanceOf(out, i);
      shadowCount++;
    }
  // Alpha-over the object.
  for (let y = 0; y < objH; y++) for (let x = 0; x < objW; x++) {
    const a = alpha[y * objW + x];
    if (a <= 0) continue;
    const bx = originX + x, by = originY + y;
    if (bx < 0 || by < 0 || bx >= bg.width || by >= bg.height) continue;
    const oi = (y * objW + x) * 4, bi = (by * bg.width + bx) * 4;
    for (let c = 0; c < 3; c++)
      out[bi + c] = clamp255(rendered.rgba[oi + c] * a + out[bi + c] * (1 - a));
  }
  let poissonResidual: number | null = null;
  if (opts.poisson) {
    poissonResidual = poissonHarmonize(bg, out, alpha, objW, objH, originX, originY);
  }
  const bbox: [number, number, number, number] = [
    Math.max(0, originX + minX), Math.max(0, originY + minY),
    Math.min(bg.width, originX + maxX + 1) - Math.max(0, originX + minX),
    Math.min(bg.height, originY + maxY + 1) - Math.max(0, originY + minY),
  ];
  return {
    verified: false,
    image: { width: bg.width, height: bg.height, rgba: out },
    estimatedLightDir: light.estimatedLightDir, ambientTint: light.ambientTint,
    gradientMagnitude: light.gradientMagnitude, bbox, objectPixels,
    shadowDarkening: shadowCount ? round((shadowBefore - shadowAfter) / shadowCount, 2) : 0,
    poisson: Boolean(opts.poisson),
    poissonResidual: poissonResidual === null ? null : round(poissonResidual, 4),
    source,
  };
}
function luminanceOf(rgba: number[], i: number): number {
  return 0.2126 * rgba[i * 4] + 0.7152 * rgba[i * 4 + 1] + 0.0722 * rgba[i * 4 + 2];
}
/** Poisson edge harmonization: solve Δf = Δg (g = alpha composite) on the
 *  matte boundary band with Dirichlet values outside the band. */
function poissonHarmonize(
  bg: VisionImage, out: number[], alpha: Float64Array,
  objW: number, objH: number, originX: number, originY: number,
): number {
  const guide = [...out];
  const band = new Uint8Array(bg.width * bg.height);
  const dilate = 3;
  for (let y = 0; y < objH; y++) for (let x = 0; x < objW; x++) {
    const a = alpha[y * objW + x];
    if (a <= 0.02 || a >= 0.98) continue;
    for (let dy = -dilate; dy <= dilate; dy++) for (let dx = -dilate; dx <= dilate; dx++) {
      const bx = originX + x + dx, by = originY + y + dy;
      if (bx > 0 && by > 0 && bx < bg.width - 1 && by < bg.height - 1)
        band[by * bg.width + bx] = 1;
    }
  }
  const f = new Float64Array(bg.width * bg.height * 3);
  for (let i = 0; i < bg.width * bg.height; i++)
    for (let c = 0; c < 3; c++) f[i * 3 + c] = guide[i * 4 + c];
  let residual = 0;
  for (let iter = 0; iter < 300; iter++) {
    residual = 0;
    for (let y = 1; y < bg.height - 1; y++) for (let x = 1; x < bg.width - 1; x++) {
      const i = y * bg.width + x;
      if (!band[i]) continue;
      for (let c = 0; c < 3; c++) {
        const g = (j: number) => guide[j * 4 + c];
        const lapG = 4 * g(i) - g(i - 1) - g(i + 1) - g(i - bg.width) - g(i + bg.width);
        const idx = i * 3 + c;
        const next = (f[idx - 3] + f[idx + 3] + f[idx - bg.width * 3] + f[idx + bg.width * 3] + lapG) / 4;
        residual = Math.max(residual, Math.abs(next - f[idx]));
        f[idx] = next;
      }
    }
    if (residual < 0.01) break;
  }
  for (let i = 0; i < bg.width * bg.height; i++) if (band[i])
    for (let c = 0; c < 3; c++) out[i * 4 + c] = clamp255(f[i * 3 + c]);
  return residual;
}

// ------------------------------------------------------------ self-healing
export interface HealMetrics {
  contrastRatio: number; wcagAA: boolean;
  clippedBlackFraction: number; clippedWhiteFraction: number;
  dynamicRange: [number, number]; meanLuminance: number; objective: number;
}
function relLum(r: number, g: number, b: number): number {
  const f = (c: number) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}
export function healMetrics(imgIn: VisionImage): HealMetrics {
  const img = assertImg(imgIn, 'auto_fix image');
  const { mask, lum, fgIsDark } = foregroundMask(img);
  const fg = [0, 0, 0], bgc = [0, 0, 0]; let fc = 0, bc = 0;
  let clipB = 0, clipW = 0, sum = 0;
  for (let i = 0; i < lum.length; i++) {
    sum += lum[i];
    if (lum[i] < 4) clipB++;
    if (lum[i] > 251) clipW++;
    const t = mask[i] ? fg : bgc;
    t[0] += img.rgba[i * 4]; t[1] += img.rgba[i * 4 + 1]; t[2] += img.rgba[i * 4 + 2];
    if (mask[i]) fc++; else bc++;
  }
  void fgIsDark;
  const fgRgb = fg.map((v) => v / Math.max(1, fc));
  const bgRgb = bgc.map((v) => v / Math.max(1, bc));
  const la = relLum(fgRgb[0], fgRgb[1], fgRgb[2]);
  const lb = relLum(bgRgb[0], bgRgb[1], bgRgb[2]);
  const ratio = (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
  const sorted = [...lum].sort((a, b) => a - b);
  const p1 = sorted[Math.floor(lum.length * 0.01)] ?? 0;
  const p99 = sorted[Math.min(lum.length - 1, Math.floor(lum.length * 0.99))] ?? 255;
  const clippedB = clipB / lum.length, clippedW = clipW / lum.length;
  // Objective to minimize: contrast deficit + clipping + flat range.
  const objective = Math.max(0, 4.5 - ratio)
    + 8 * Math.max(0, clippedB - 0.02) + 8 * Math.max(0, clippedW - 0.02)
    + Math.max(0, 96 - (p99 - p1)) / 96;
  return {
    contrastRatio: round(ratio, 3), wcagAA: ratio >= 4.5,
    clippedBlackFraction: round(clippedB), clippedWhiteFraction: round(clippedW),
    dynamicRange: [round(p1), round(p99)], meanLuminance: round(sum / lum.length, 2),
    objective: round(objective),
  };
}
function ssimOf(a: VisionImage, b: VisionImage): number {
  const la = luminanceField(a), lb = luminanceField(b), n = la.length;
  let ma = 0, mb = 0;
  for (let i = 0; i < n; i++) { ma += la[i]; mb += lb[i]; }
  ma /= n; mb /= n;
  let va = 0, vb = 0, cov = 0;
  for (let i = 0; i < n; i++) { va += (la[i] - ma) ** 2; vb += (lb[i] - mb) ** 2; cov += (la[i] - ma) * (lb[i] - mb); }
  va /= n; vb /= n; cov /= n;
  const c1 = (0.01 * 255) ** 2, c2 = (0.03 * 255) ** 2;
  return round(((2 * ma * mb + c1) * (2 * cov + c2)) / ((ma * ma + mb * mb + c1) * (va + vb + c2)));
}
function repairStep(img: VisionImage, m: HealMetrics): { image: VisionImage; action: string } {
  const lum = luminanceField(img);
  const sorted = [...lum].sort((a, b) => a - b);
  const p2 = sorted[Math.floor(lum.length * 0.02)] ?? 0;
  const p98 = sorted[Math.min(lum.length - 1, Math.floor(lum.length * 0.98))] ?? 255;
  const out = [...img.rgba];
  let action: string;
  if (m.clippedWhiteFraction > 0.05 && m.clippedWhiteFraction >= m.clippedBlackFraction) {
    // Overexposure: affine exposure scale (gamma cannot un-clip pure 255).
    const factor = 0.82;
    for (let i = 0; i < lum.length; i++)
      for (let c = 0; c < 3; c++) out[i * 4 + c] = clamp255(out[i * 4 + c] * factor);
    action = `exposure scale ${factor} (white clipping ${m.clippedWhiteFraction})`;
  } else if (m.clippedBlackFraction > 0.05) {
    // Underexposure: affine lift (gamma cannot un-clip pure 0).
    for (let i = 0; i < lum.length; i++)
      for (let c = 0; c < 3; c++) out[i * 4 + c] = clamp255(out[i * 4 + c] * 0.85 + 38);
    action = `exposure lift +38 (black clipping ${m.clippedBlackFraction})`;
  } else {
    // Contrast/dynamic-range: percentile stretch on luminance, hue preserved
    // by scaling each channel by the same luminance factor.
    const lo = Math.max(0, p2 - 8), hi = Math.min(255, p98 + 8);
    const span = Math.max(16, hi - lo);
    for (let i = 0; i < lum.length; i++) {
      const target = clamp255((lum[i] - lo) / span * 255);
      const factor = lum[i] > 1 ? target / lum[i] : 1;
      for (let c = 0; c < 3; c++) out[i * 4 + c] = clamp255(out[i * 4 + c] * factor);
    }
    action = `contrast stretch p2=${round(p2)} p98=${round(p98)} -> 0..255`;
  }
  return { image: { width: img.width, height: img.height, rgba: out }, action };
}
export interface AutoFixResult {
  verified: false; image: VisionImage;
  before: HealMetrics; after: HealMetrics;
  contrastBefore: number; contrastAfter: number;
  clippedBefore: number; clippedAfter: number;
  ssimVsOriginal: number; iterations: number; steps: string[];
  converged: boolean;
}
export function autoFixVision(imgIn: VisionImage, opts: { maxIters?: number } = {}): AutoFixResult {
  const original = assertImg(imgIn, 'auto_fix image');
  const maxIters = Math.max(1, Math.min(8, Math.floor(opts.maxIters ?? 4)));
  if (!Number.isFinite(maxIters)) halt('auto_fix maxIters must be finite');
  let current = original;
  let metrics = healMetrics(current);
  const before = metrics;
  const steps: string[] = [];
  let iterations = 0;
  for (let iter = 0; iter < maxIters; iter++) {
    if (metrics.objective <= 0.001) break;
    const { image: candidate, action } = repairStep(current, metrics);
    const candMetrics = healMetrics(candidate);
    // Monotonic acceptance: a degrading step is rolled back, loop stops.
    if (candMetrics.objective >= metrics.objective - 1e-6) {
      steps.push(`rollback: "${action}" did not improve objective ${metrics.objective} -> ${candMetrics.objective}`);
      break;
    }
    steps.push(`${action}: objective ${metrics.objective} -> ${candMetrics.objective}, contrast ${metrics.contrastRatio} -> ${candMetrics.contrastRatio}`);
    current = candidate; metrics = candMetrics; iterations++;
  }
  return {
    verified: false, image: current, before, after: metrics,
    contrastBefore: before.contrastRatio, contrastAfter: metrics.contrastRatio,
    clippedBefore: round(before.clippedBlackFraction + before.clippedWhiteFraction),
    clippedAfter: round(metrics.clippedBlackFraction + metrics.clippedWhiteFraction),
    ssimVsOriginal: ssimOf(original, current),
    iterations, steps, converged: metrics.objective <= 0.001,
  };
}

/** Layout auto-fix plan: shift overlapping / border-clipped nodes apart
 *  deterministically (row sweep), returned as moves for visual.edit. */
export function planLayoutFix(
  nodes: Array<{ id: string; x: number; y: number; w: number; h: number }>,
  artboard: { w: number; h: number },
): Array<{ id: string; x: number; y: number; reason: string }> {
  if (!Number.isFinite(artboard.w) || !Number.isFinite(artboard.h) || artboard.w <= 0 || artboard.h <= 0)
    halt('layout auto-fix: invalid artboard');
  const placed: Array<{ id: string; x: number; y: number; w: number; h: number }> = [];
  const moves: Array<{ id: string; x: number; y: number; reason: string }> = [];
  for (const node of nodes) {
    if (![node.x, node.y, node.w, node.h].every(Number.isFinite) || node.w <= 0 || node.h <= 0)
      halt(`layout auto-fix: node ${node.id} has invalid geometry`);
    let { x, y } = node; const reasons: string[] = [];
    if (x < 0 || y < 0 || x + node.w > artboard.w || y + node.h > artboard.h) {
      x = Math.max(0, Math.min(x, artboard.w - node.w));
      y = Math.max(0, Math.min(y, artboard.h - node.h));
      reasons.push('border-clipping clamped into artboard');
    }
    for (let guard = 0; guard < 64; guard++) {
      const hit = placed.find((p) =>
        x < p.x + p.w && p.x < x + node.w && y < p.y + p.h && p.y < y + node.h);
      if (!hit) break;
      // Shift below the collider; wrap to a new column at the right edge.
      y = hit.y + hit.h + 4; reasons.push(`overlap with ${hit.id} shifted`);
      if (y + node.h > artboard.h) { y = 0; x = hit.x + hit.w + 4; }
      if (x + node.w > artboard.w) { x = Math.max(0, artboard.w - node.w); break; }
    }
    if (x !== node.x || y !== node.y)
      moves.push({ id: node.id, x: round(x, 2), y: round(y, 2), reason: [...new Set(reasons)].join('; ') });
    placed.push({ id: node.id, x, y, w: node.w, h: node.h });
  }
  return moves;
}
