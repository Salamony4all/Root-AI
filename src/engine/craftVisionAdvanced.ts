/**
 * Mīzān Drop 2 — Invariant Symbol Vision, Photo-3D Compositing &
 * Autonomous Self-Healing (`vision.match_symbol`, `vision.composite_3d`,
 * `vision.auto_fix`).
 *
 * Pure deterministic CPU math, no neural weights / VLM / GPU / Math.random:
 *  - Symbol matching: Otsu connected components, full Hu invariants I1..I7,
 *    PCA orientation disambiguated over the full (-180,180] range by
 *    third-order principal-axis skewness for asymmetric symbols (symmetric
 *    symbols stay modulo 180° and are flagged angleAmbiguous), canonical
 *    edge-map Chamfer distance + binary NCC, non-maximum suppression.
 *    Oversized/elongated components (touching symbols sharing ink) are
 *    additionally split by a distance-transform priority-flood watershed
 *    and the sub-components scored as extra candidates.
 *    Scale/rotation invariant by construction.
 *  - Photo-3D compositing: intrinsic shading-gradient multi-light
 *    estimation (up to 3 lights from a gradient-orientation histogram),
 *    projected-silhouette shadows (alpha matte shifted opposite each
 *    light, blurred, weight-summed),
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
import { parseRasterImageToSvg } from './svgVisualParser';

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
    || !Array.isArray(img.rgba) || img.rgba.length !== img.width * img.height * 4)
    halt(`${what}: invalid image (dimensions/rgba/finite, 1024 CPU cap)`);
  const rgba = (img as VisionImage).rgba;
  for (let i = 0; i < rgba.length; i++) {
    const v = rgba[i];
    if (!Number.isFinite(v) || v < 0 || v > 255)
      halt(`${what}: invalid image (dimensions/rgba/finite, 1024 CPU cap)`);
  }
  return img as VisionImage;
}
const lumAt = (img: VisionImage, i: number) =>
  0.2126 * img.rgba[i * 4] + 0.7152 * img.rgba[i * 4 + 1] + 0.0722 * img.rgba[i * 4 + 2];
function luminanceField(img: VisionImage): Float64Array {
  const n = img.width * img.height; const out = new Float64Array(n);
  const rgba = img.rgba;
  for (let i = 0, j = 0; i < n; i++, j += 4)
    out[i] = 0.2126 * rgba[j] + 0.7152 * rgba[j + 1] + 0.0722 * rgba[j + 2];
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
  /** Signed third-order skewness along the PCA principal axis:
   *  mean(u^3)/mean(u^2)^(3/2), u = projection on the axis direction.
   *  ~0 for axis-symmetric shapes; its sign flips under a 180° rotation,
   *  which resolves the PCA modulo-180° ambiguity for asymmetric shapes. */
  skew: number;
  /** Signed third-order skewness along the PCA minor axis (primary axis
   *  rotated +90°). Resolves the 180° flip when primary-axis skewness is
   *  ~0 but the shape is asymmetric across the minor axis (door swing:
   *  mass concentrated on the jamb side). Sign flips under 180° rotation
   *  exactly like the primary skewness. */
  skewMinor: number;
  /** PCA eigenvalue aspect sqrt(λmax/λmin) — rotation-invariant
   *  elongation, used as a cheap prefilter before canonical rasterization. */
  aspect: number;
}
function componentFromPts(pts: Array<[number, number]>): Component {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity, sx = 0, sy = 0;
  for (const [x, y] of pts) {
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minY = Math.min(minY, y); maxY = Math.max(maxY, y); sx += x; sy += y;
  }
  const area = pts.length, cx = sx / area, cy = sy / area;
  let mu20 = 0, mu02 = 0, mu11 = 0, mu30 = 0, mu03 = 0, mu21 = 0, mu12 = 0;
  for (const [x, y] of pts) {
    const dx = x - cx, dy = y - cy;
    const dx2 = dx * dx, dy2 = dy * dy;
    mu20 += dx2; mu02 += dy2; mu11 += dx * dy;
    mu30 += dx2 * dx; mu03 += dy2 * dy; mu21 += dx2 * dy; mu12 += dx * dy2;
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
  const th = angleDeg * Math.PI / 180, ax = Math.cos(th), ay = Math.sin(th);
  let u2 = 0, u3 = 0, v2 = 0, v3 = 0;
  for (const [x, y] of pts) {
    const dx = x - cx, dy = y - cy;
    const u = dx * ax + dy * ay;
    const v = -dx * ay + dy * ax; // minor-axis projection
    u2 += u * u; u3 += u ** 3; v2 += v * v; v3 += v ** 3;
  }
  u2 /= area; u3 /= area; v2 /= area; v3 /= area;
  const skew = u2 > 1e-9 ? u3 / u2 ** 1.5 : 0;
  const skewMinor = v2 > 1e-9 ? v3 / v2 ** 1.5 : 0;
  const trace = mu20 + mu02;
  const disc = Math.sqrt((mu20 - mu02) ** 2 + 4 * mu11 ** 2);
  const aspect = Math.sqrt((trace + disc) / Math.max(1e-9, trace - disc));
  return {
    pts, area, x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1,
    cx, cy, hu, angleDeg, skew, skewMinor, aspect,
  };
}
interface RawComponent {
  idx: number[]; area: number; x: number; y: number; w: number; h: number;
}
/** Connected components as flat pixel indices (no per-pixel tuple
 *  allocation — the MSER sweep floods whole masks 22x and tuple churn
 *  dominated match_symbol latency on 512x512 photos). Components larger
 *  than maxArea are still flooded (to mark seen) but their indices are
 *  dropped, so callers that would discard them anyway pay no storage. */
function componentIndices(
  mask: Uint8Array, w: number, h: number, minArea: number, maxArea = Infinity,
): RawComponent[] {
  const seen = new Uint8Array(w * h); const out: RawComponent[] = [];
  for (let start = 0; start < w * h; start++) {
    if (!mask[start] || seen[start]) continue;
    const stack = [start]; seen[start] = 1;
    let idx: number[] = []; let area = 0;
    let minX = w, minY = h, maxX = -1, maxY = -1;
    while (stack.length) {
      const i = stack.pop() as number;
      const y = (i / w) | 0, x = i - y * w;
      area++;
      if (area <= maxArea) idx.push(i); else if (idx.length) idx = [];
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
      const xLo = x > 0, xHi = x < w - 1, yLo = y > 0, yHi = y < h - 1;
      // 8-neighbourhood via flat offsets (hot loop of the MSER sweep).
      if (xLo && mask[i - 1] && !seen[i - 1]) { seen[i - 1] = 1; stack.push(i - 1); }
      if (xHi && mask[i + 1] && !seen[i + 1]) { seen[i + 1] = 1; stack.push(i + 1); }
      if (yLo) {
        const j = i - w;
        if (mask[j] && !seen[j]) { seen[j] = 1; stack.push(j); }
        if (xLo && mask[j - 1] && !seen[j - 1]) { seen[j - 1] = 1; stack.push(j - 1); }
        if (xHi && mask[j + 1] && !seen[j + 1]) { seen[j + 1] = 1; stack.push(j + 1); }
      }
      if (yHi) {
        const j = i + w;
        if (mask[j] && !seen[j]) { seen[j] = 1; stack.push(j); }
        if (xLo && mask[j - 1] && !seen[j - 1]) { seen[j - 1] = 1; stack.push(j - 1); }
        if (xHi && mask[j + 1] && !seen[j + 1]) { seen[j + 1] = 1; stack.push(j + 1); }
      }
    }
    if (area < minArea || area > maxArea) continue;
    out.push({ idx, area, x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 });
  }
  return out.sort((a, b) => b.area - a.area);
}
function components(mask: Uint8Array, w: number, h: number, minArea: number): Component[] {
  return componentIndices(mask, w, h, minArea)
    .map((r) => componentFromPts(r.idx.map((i) => [i % w, Math.floor(i / w)] as [number, number])));
}

/** Chamfer distance-to-background inside a binary mask (general math,
 *  two-pass 1/√2 weights), restricted to the mask's own pixels. */
function maskDistance(mask: Uint8Array, w: number, h: number): Float64Array {
  const INF = 1e6; const d = new Float64Array(w * h);
  for (let i = 0; i < d.length; i++) d[i] = mask[i] ? INF : 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (x > 0) d[i] = Math.min(d[i], d[i - 1] + 1);
    if (y > 0) d[i] = Math.min(d[i], d[i - w] + 1);
    if (x > 0 && y > 0) d[i] = Math.min(d[i], d[i - w - 1] + Math.SQRT2);
    if (x < w - 1 && y > 0) d[i] = Math.min(d[i], d[i - w + 1] + Math.SQRT2);
  }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) {
    const i = y * w + x;
    if (x < w - 1) d[i] = Math.min(d[i], d[i + 1] + 1);
    if (y < h - 1) d[i] = Math.min(d[i], d[i + w] + 1);
    if (x < w - 1 && y < h - 1) d[i] = Math.min(d[i], d[i + w + 1] + Math.SQRT2);
    if (x > 0 && y < h - 1) d[i] = Math.min(d[i], d[i + w - 1] + Math.SQRT2);
  }
  return d;
}
/** Watershed split of one (possibly merged/touching) component: peaks are
 *  distance-transform local maxima picked greedily by descending distance
 *  with a minimum separation, requiring >= 72% of the component's peak
 *  distance so thin shaft/arm/bridge plateaus do not seed spurious basins.
 *  A priority flood on -distance (highest distance first) restricted to
 *  the component then assigns every pixel to a peak. Deterministic:
 *  ties break by pixel index / insertion order. Returns [] when fewer
 *  than two peaks survive (nothing to split). */
function watershedSplit(comp: Component, minSeparation: number): Component[] {
  const { x: ox, y: oy, w, h } = comp;
  const mask = new Uint8Array(w * h);
  for (const [x, y] of comp.pts) mask[(y - oy) * w + (x - ox)] = 1;
  const dist = maskDistance(mask, w, h);
  let maxDist = 0;
  for (const [x, y] of comp.pts) maxDist = Math.max(maxDist, dist[(y - oy) * w + (x - ox)]);
  if (maxDist < 2) return [];
  const byDist = comp.pts
    .map(([x, y]) => ({ x, y, d: dist[(y - oy) * w + (x - ox)] }))
    .sort((a, b) => b.d - a.d || a.y - b.y || a.x - b.x);
  const peaks: Array<{ x: number; y: number }> = [];
  for (const p of byDist) {
    if (p.d < 0.72 * maxDist) break;
    if (peaks.every((q) => Math.hypot(p.x - q.x, p.y - q.y) >= minSeparation)) {
      peaks.push({ x: p.x, y: p.y });
      if (peaks.length >= 8) break;
    }
  }
  if (peaks.length < 2) return [];
  // Priority flood: binary max-heap keyed by distance, seq tie-break.
  const label = new Int32Array(w * h).fill(-1);
  const heap: Array<{ i: number; d: number; seq: number }> = [];
  let seq = 0;
  const push = (i: number) => {
    heap.push({ i, d: dist[i], seq: seq++ });
    let c = heap.length - 1;
    while (c > 0) {
      const parent = (c - 1) >> 1;
      const a = heap[c], b = heap[parent];
      if (a.d > b.d || (a.d === b.d && a.seq < b.seq)) { heap[c] = b; heap[parent] = a; c = parent; }
      else break;
    }
  };
  const pop = (): number => {
    const top = heap[0], last = heap.pop() as { i: number; d: number; seq: number };
    if (heap.length) {
      heap[0] = last;
      let c = 0;
      for (;;) {
        const l = 2 * c + 1, r = l + 1; let best = c;
        for (const k of [l, r]) {
          if (k >= heap.length) continue;
          const a = heap[k], b = heap[best];
          if (a.d > b.d || (a.d === b.d && a.seq < b.seq)) best = k;
        }
        if (best === c) break;
        const t = heap[c]; heap[c] = heap[best]; heap[best] = t; c = best;
      }
    }
    return top.i;
  };
  peaks.forEach((p, k) => {
    const i = (p.y - oy) * w + (p.x - ox);
    label[i] = k; push(i);
  });
  while (heap.length) {
    const i = pop(); const x = i % w, y = Math.floor(i / w);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const j = ny * w + nx;
      if (mask[j] && label[j] < 0) { label[j] = label[i]; push(j); }
    }
  }
  const groups: Array<Array<[number, number]>> = peaks.map(() => []);
  for (const [x, y] of comp.pts) {
    const k = label[(y - oy) * w + (x - ox)];
    if (k >= 0) groups[k].push([x, y]);
  }
  return groups.filter((g) => g.length >= 4).map(componentFromPts);
}
function huDistance(a: number[], b: number[]): number {
  // Signed-log Hu distance with per-invariant cap: near-zero invariants
  // (hu5..hu7 of symmetric/filled shapes) otherwise explode the log
  // (1e-12 floor -> -12 vs -3) and swamp chamfer/NCC — filled photo
  // rectangles scored huDistance 27-38 vs an outline template.
  let d = 0;
  for (let i = 0; i < 7; i++) {
    const la = Math.sign(a[i]) * Math.log10(Math.abs(a[i]) + 1e-9);
    const lb = Math.sign(b[i]) * Math.log10(Math.abs(b[i]) + 1e-9);
    d += Math.min(1.5, Math.abs(la - lb));
  }
  return d;
}

/** Canonical 32x32 edge map: centroid-aligned, PCA-orientation-normalized,
 *  scale-normalized. Boundary pixels only, so filled and outline symbols
 *  of the same shape agree. */
const CANON = 32;
/** Boundary pts of a component via a local occupancy grid (array
 *  indexing, not a hash set — set construction dominated scoring on
 *  photo candidates). Boundary = no neighbour at distance 1..4 in
 *  some direction; the distance range matters for sparse half-res
 *  MSER pts (spacing 2): with distance-1 only, every interior pt
 *  counted as boundary and filled windows canonicalized as solid
 *  blobs, not outlines. Strided to ~cap samples. */
function boundaryPts(comp: Component, cap: number): Array<[number, number]> {
  const grid = new Uint8Array(comp.w * comp.h);
  for (const [x, y] of comp.pts) grid[(y - comp.y) * comp.w + (x - comp.x)] = 1;
  const ptStride = Math.max(1, Math.floor(comp.pts.length / cap));
  const edges: Array<[number, number]> = [];
  for (let k = 0; k < comp.pts.length; k += ptStride) {
    const [x, y] = comp.pts[k];
    const lx = x - comp.x, ly = y - comp.y;
    let interior = true;
    for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]] as const) {
      let found = false;
      for (let d = 1; d <= 4 && !found; d++) {
        const nx = lx + dx * d, ny = ly + dy * d;
        if (nx >= 0 && ny >= 0 && nx < comp.w && ny < comp.h && grid[ny * comp.w + nx])
          found = true;
      }
      if (!found) { interior = false; break; }
    }
    if (!interior) edges.push(comp.pts[k]);
  }
  return edges;
}
function canonicalEdges(comp: Component, extraDeg: number): Uint8Array {
  const edges = boundaryPts(comp, 2000);
  const theta = -(comp.angleDeg + extraDeg) * Math.PI / 180;
  const cos = Math.cos(theta), sin = Math.sin(theta);
  // Extent (not sqrt(area)) normalization, anisotropic per PCA axis: a
  // filled photo rectangle and an outline template rectangle have very
  // different ink areas but the same boundary extent, so area scaling
  // shrank filled shapes inside the canonical grid and they never
  // matched. Per-axis extent makes shape class (rect/circle/cross)
  // aspect-tolerant while boundary geometry still discriminates.
  const proj = edges.map(([x, y]) => {
    const dx = x - comp.cx, dy = y - comp.cy;
    return [dx * cos - dy * sin, dx * sin + dy * cos] as [number, number];
  });
  let maxU = 1, maxV = 1;
  for (const [u, v] of proj) { maxU = Math.max(maxU, Math.abs(u)); maxV = Math.max(maxV, Math.abs(v)); }
  const grid = new Uint8Array(CANON * CANON);
  for (const [u, v] of proj) {
    const gx = Math.round(CANON / 2 + (u / maxU) * (CANON / 2 - 2));
    const gy = Math.round(CANON / 2 + (v / maxV) * (CANON / 2 - 2));
    if (gx >= 0 && gy >= 0 && gx < CANON && gy < CANON) grid[gy * CANON + gx] = 1;
  }
  // 5x5 dilation: outline templates have thick ink rings, filled photo
  // regions have 1px boundaries (sparser still from half-res MSER pts);
  // without tolerance binary NCC punishes thickness, not shape.
  const dilated = new Uint8Array(CANON * CANON);
  for (let y = 0; y < CANON; y++) for (let x = 0; x < CANON; x++) {
    if (!grid[y * CANON + x]) continue;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const nx = x + dx, ny = y + dy;
      if (nx >= 0 && ny >= 0 && nx < CANON && ny < CANON) dilated[ny * CANON + nx] = 1;
    }
  }
  return dilated;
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
/** Symmetric chamfer + binary NCC of a candidate canonical edge map
 *  against the template. The template distance transform and edge count
 *  are precomputed ONCE by the caller (recomputing them per candidate
 *  was pure waste); only the candidate DT is built here. NCC of binary
 *  maps reduces to counts: (inter·N − cntA·cntB) /
 *  sqrt(cntA(N−cntA)·cntB(N−cntB)). */
function chamferAndNcc(
  tCanon: Uint8Array, tDt: Float64Array, tCount: number, cand: Uint8Array,
): { chamfer: number; ncc: number } {
  const dtCand = distanceTransform(cand);
  let sumT = 0, sumC = 0, cntC = 0, inter = 0;
  for (let i = 0; i < cand.length; i++) {
    if (tCanon[i]) sumT += dtCand[i];
    if (cand[i]) { sumC += tDt[i]; cntC++; if (tCanon[i]) inter++; }
  }
  const chamfer = tCount && cntC ? (sumT / tCount + sumC / cntC) / 2 : Infinity;
  const n = cand.length;
  const denom = Math.sqrt(tCount * (n - tCount) * cntC * (n - cntC));
  const ncc = denom > 0 ? (inter * n - tCount * cntC) / denom : 0;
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
  centroid: [number, number];
  /** Rotation vs the template. Full (-180,180] when principal-axis
   *  skewness of both template and candidate is significant; otherwise
   *  modulo 180° in (-90,90] with angleAmbiguous true. */
  angleDeg: number; angleAmbiguous: boolean; scale: number;
  score: number; huDistance: number; chamfer: number; ncc: number;
  /** True when this detection came from a watershed sub-component of a
   *  larger merged/touching component rather than a whole component. */
  watershedSplit?: boolean;
}
export interface MatchSymbolResult {
  verified: false; count: number; threshold: number;
  templateArea: number; templateHu: number[];
  candidatesConsidered: number; watershedCandidates?: number; mserCandidates?: number; traceCandidates?: number;
  detections: SymbolDetection[]; svg: string;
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
  const { mask, lum: imgLum } = foregroundMask(img);
  const comps = components(mask, img.width, img.height, minArea);
  // Touching symbols merge into one component: for components much larger
  // than the template (or elongated and oversized), watershed sub-
  // components become extra candidates; the original is kept too and NMS
  // arbitrates. Peak separation ~ sqrt(templateArea)/2.
  // Candidate provenance matters for the border-contrast salience gate:
  // Otsu/watershed candidates come from the minority foreground mask
  // (flat scans, ink symbols) and are exempt; MSER/trace candidates are
  // level-set/color regions of a photo, where low-contrast texture tiles
  // (brick/mortar) otherwise flood the detector as false rectangles.
  type CandSource = 'otsu' | 'watershed' | 'mser' | 'trace';
  const candidates: Array<{
    comp: Component; split: boolean; source: CandSource; radiusRatio?: number;
  }> =
    comps.map((comp) => ({ comp, split: false, source: 'otsu' as const }));
  let watershedCandidates = 0;
  const compMaxDist = (c: Component): number => {
    const m = new Uint8Array(c.w * c.h);
    for (const [x, y] of c.pts) m[(y - c.y) * c.w + (x - c.x)] = 1;
    const d = maskDistance(m, c.w, c.h);
    let mx = 0;
    for (const [x, y] of c.pts) mx = Math.max(mx, d[(y - c.y) * c.w + (x - c.x)]);
    return mx;
  };
  const tMaxDist = compMaxDist(tComp);
  for (const comp of comps) {
    const elongated = Math.max(comp.w, comp.h) / Math.max(1, Math.min(comp.w, comp.h)) > 2.2;
    if (comp.area <= 1.5 * tComp.area && !(elongated && comp.area > 1.25 * tComp.area)) continue;
    const subs = watershedSplit(comp, Math.max(4, Math.sqrt(tComp.area) / 2));
    for (const sub of subs) {
      if (sub.area < Math.max(minArea, 0.35 * tComp.area)) continue;
      // A genuine symbol's inscribed radius scales with the symbol; a
      // watershed fragment sliced from a fat distractor blob is far
      // thicker than the template at its area-implied scale.
      const radiusRatio = compMaxDist(sub)
        / Math.max(0.5, tMaxDist * Math.sqrt(sub.area / tComp.area));
      if (radiusRatio < 0.35 || radiusRatio > 2) continue;
      candidates.push({ comp: sub, split: true, source: 'watershed', radiusRatio });
      watershedCandidates++;
    }
  }
  // MSER-like multi-threshold candidates (clean-room from the general
  // extremal-region idea: components of level sets {I<=t} / {I>=t} that
  // persist across thresholds are stable regions). A single Otsu mask
  // merges photo windows into facade shading; sweeping luminance
  // quantiles separates them at some level. Half-resolution sweep on
  // large photos keeps this bounded; coordinates map back x2.
  let mserCandidates = 0;
  {
    const lum = imgLum; // already computed for the Otsu mask
    // Half-resolution sweep at >=512px: full-res level-set flooding was
    // the dominant cost on 512x512 photos; candidate coordinates map
    // back x2 and canonical scoring is scale-normalized anyway.
    const step = Math.max(img.width, img.height) >= 512 ? 2 : 1;
    const sw = Math.ceil(img.width / step), sh = Math.ceil(img.height / step);
    const small = new Float64Array(sw * sh);
    for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++)
      small[y * sw + x] = lum[Math.min(img.height - 1, y * step) * img.width + Math.min(img.width - 1, x * step)];
    const hist = new Array(256).fill(0);
    for (const v of small) hist[Math.max(0, Math.min(255, Math.round(v)))]++;
    const quantile = (q: number) => {
      let acc = 0;
      for (let t = 0; t < 256; t++) { acc += hist[t]; if (acc >= small.length * q) return t; }
      return 255;
    };
    // Raw indices until dedupe: identical boxes recur at many thresholds
    // and building full Components (Hu moments over every pixel) for
    // each recurrence was the other dominant cost.
    const seenBox = new Map<string, { raw: RawComponent; stable: number }>();
    const existing = candidates.map((c) => c.comp);
    const overlapsExisting = (c: Component) => existing.some((e) => {
      const ix = Math.max(0, Math.min(c.x + c.w, e.x + e.w) - Math.max(c.x, e.x));
      const iy = Math.max(0, Math.min(c.y + c.h, e.y + e.h) - Math.max(c.y, e.y));
      const inter = ix * iy;
      return inter / Math.max(1, c.w * c.h + e.w * e.h - inter) > 0.85;
    });
    // Distinct thresholds only: quantized/synthetic photos repeat the
    // same quantile level many times, and re-flooding identical masks
    // only inflates stability counts uniformly.
    const thresholds = [...new Set(
      [0.08, 0.16, 0.24, 0.32, 0.4, 0.5, 0.6, 0.68, 0.76, 0.84, 0.92].map(quantile))];
    for (const t of thresholds) {
      for (const dark of [true, false]) {
        const mask = new Uint8Array(sw * sh);
        for (let i = 0; i < small.length; i++) mask[i] = (small[i] <= t) === dark ? 1 : 0;
        const raws = componentIndices(
          mask, sw, sh,
          Math.max(4, Math.floor(minArea / (step * step))),
          Math.floor(0.2 * sw * sh));
        for (const c of raws) {
          if (c.w < 3 || c.h < 3) continue;
          const key = `${c.x},${c.y},${c.w},${c.h}`;
          const prev = seenBox.get(key);
          if (prev) { prev.stable++; continue; }
          seenBox.set(key, { raw: c, stable: 1 });
        }
      }
    }
    const mser = [...seenBox.values()]
      .sort((a, b) => b.stable - a.stable || b.raw.area - a.raw.area)
      .slice(0, 300);
    for (const { raw } of mser) {
      // Scale + overlap prefilter on the bbox before building the full
      // Component (Hu moments over every pt of large merged regions).
      const bbox = {
        x: raw.x * step, y: raw.y * step,
        w: (raw.w - 1) * step + 1, h: (raw.h - 1) * step + 1,
      };
      const scale = Math.sqrt((bbox.w / Math.max(1, tComp.w)) * (bbox.h / Math.max(1, tComp.h)));
      if (scale < 1 / maxScaleRatio || scale > maxScaleRatio) continue;
      if (overlapsExisting(bbox as Component)) continue;
      const pts = raw.idx.map((i) =>
        [(i % sw) * step, Math.floor(i / sw) * step] as [number, number]);
      const comp = componentFromPts(pts);
      candidates.push({ comp, split: false, source: 'mser' });
      existing.push(comp);
      mserCandidates++;
    }
  }
  // In-app image-trace candidates (svg.parse engine, reused not
  // duplicated): color-quantized traced regions (rect/ellipse/path
  // nodes) rasterized back to components. Color layers separate photo
  // objects that luminance level sets merge. Coarse 132px grid, so
  // these complement rather than replace MSER/Otsu candidates.
  let traceCandidates = 0;
  try {
    // Trace at half resolution on large photos (the tracer's own grid
    // is coarse anyway); node geometry is scaled back to image coords.
    const tStep = Math.max(img.width, img.height) > 256 ? 2 : 1;
    const tw = Math.ceil(img.width / tStep), th = Math.ceil(img.height / tStep);
    let traceRgba: Uint8Array;
    if (tStep === 1) {
      traceRgba = new Uint8Array(img.rgba);
    } else {
      traceRgba = new Uint8Array(tw * th * 4);
      for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) {
        const si = (Math.min(img.height - 1, y * tStep) * img.width
          + Math.min(img.width - 1, x * tStep)) * 4;
        const di = (y * tw + x) * 4;
        traceRgba[di] = img.rgba[si]; traceRgba[di + 1] = img.rgba[si + 1];
        traceRgba[di + 2] = img.rgba[si + 2]; traceRgba[di + 3] = img.rgba[si + 3];
      }
    }
    const { scene } = parseRasterImageToSvg(
      traceRgba, tw, th, { maxColors: 9, maxNodes: 64 });
    const sx = img.width / tw, sy = img.height / th;
    const existingBoxes = candidates.map((c) => c.comp);
    for (const node of scene.nodes) {
      if (node.role === 'background') continue;
      const b = {
        x: node.bbox.x * sx, y: node.bbox.y * sy,
        width: node.bbox.width * sx, height: node.bbox.height * sy,
      };
      if (b.width < 4 || b.height < 4 || b.width * b.height > 0.25 * img.width * img.height) continue;
      const bScale = Math.sqrt((b.width / Math.max(1, tComp.w)) * (b.height / Math.max(1, tComp.h)));
      if (bScale < 1 / maxScaleRatio || bScale > maxScaleRatio) continue;
      const step = Math.max(1, Math.floor(Math.max(b.width, b.height) / 72));
      const pts: Array<[number, number]> = [];
      let poly: Array<[number, number]> | null = null;
      if (node.d) {
        const nums = node.d.match(/-?\d+(?:\.\d+)?/g)?.map(Number) ?? [];
        poly = [];
        for (let i = 0; i + 1 < nums.length; i += 2) poly.push([nums[i] * sx, nums[i + 1] * sy]);
        if (poly.length < 3) poly = null;
      }
      const inPoly = (x: number, y: number) => {
        if (!poly) return true;
        let inside = false;
        for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
          const [xi, yi] = poly[i], [xj, yj] = poly[j];
          if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
        }
        return inside;
      };
      for (let y = b.y; y < b.y + b.height; y += step)
        for (let x = b.x; x < b.x + b.width; x += step) {
          if (node.tag === 'ellipse' || node.tag === 'circle') {
            const dx = (x - (b.x + b.width / 2)) / (b.width / 2);
            const dy = (y - (b.y + b.height / 2)) / (b.height / 2);
            if (dx * dx + dy * dy > 1) continue;
          } else if (!inPoly(x, y)) continue;
          pts.push([Math.round(x), Math.round(y)]);
        }
      if (pts.length < 8) continue;
      const comp = componentFromPts(pts);
      const dup = existingBoxes.some((e) => {
        const ix = Math.max(0, Math.min(comp.x + comp.w, e.x + e.w) - Math.max(comp.x, e.x));
        const iy = Math.max(0, Math.min(comp.y + comp.h, e.y + e.h) - Math.max(comp.y, e.y));
        const inter = ix * iy;
        return inter / Math.max(1, comp.w * comp.h + e.w * e.h - inter) > 0.85;
      });
      if (dup) continue;
      candidates.push({ comp, split: false, source: 'trace' });
      existingBoxes.push(comp);
      traceCandidates++;
    }
  } catch { /* trace candidates are additive */ }
  const tCanon = canonicalEdges(tComp, 0);
  // Corner occupancy of the canonical ring: rectangles occupy grid
  // corners, circles/ellipses do not. Anisotropic extent normalization
  // alone lets rect candidates pass as circles (and vice versa).
  const cornerScore = (grid: Uint8Array) => {
    let hit = 0;
    for (const [cx, cy] of [[2, 2], [CANON - 3, 2], [2, CANON - 3], [CANON - 3, CANON - 3]] as const) {
      let found = 0;
      for (let dy = -2; dy <= 2 && !found; dy++) for (let dx = -2; dx <= 2; dx++)
        if (grid[(cy + dy) * CANON + cx + dx]) { found = 1; break; }
      hit += found;
    }
    return hit / 4;
  };
  const tCorner = cornerScore(tCanon);
  // Template distance transform + edge count, computed once for all
  // candidates (was recomputed inside chamferAndNcc per candidate).
  const tDt = distanceTransform(tCanon);
  let tEdgeCount = 0;
  for (const v of tCanon) tEdgeCount += v;
  // Strong-edge contrast reference for the MSER/trace salience gate:
  // 99.95th percentile of neighbour RGB contrast (RMS per channel).
  // A real photo symbol/window boundary carries a meaningful fraction
  // of the image's strongest edges; brick/mortar texture tiles sit far
  // below it. Computed lazily, only when photo candidates exist.
  let contrastBar = 0;
  if (candidates.some((c) => c.source === 'mser' || c.source === 'trace')) {
    // Histogram of squared RMS contrast in 256-wide bins (no per-sample
    // sqrt over ~0.5M neighbour pairs); bin b ~ contrast sqrt(b*256).
    const hist = new Array(256).fill(0);
    let samples = 0;
    const rgba = img.rgba;
    const binOf = (i: number, j: number) => {
      const dr = rgba[i * 4] - rgba[j * 4];
      const dg = rgba[i * 4 + 1] - rgba[j * 4 + 1];
      const db = rgba[i * 4 + 2] - rgba[j * 4 + 2];
      return Math.min(255, ((dr * dr + dg * dg + db * db) / 768) | 0);
    };
    // Half sampling, but never skip a neighbour pair boundary:
    // right-diffs on every other row (all x), down-diffs on every
    // other column (all y). Sampling (even,odd) pairs only would
    // miss every strong edge sitting on an even coordinate.
    for (let y = 0; y < img.height; y += 2) for (let x = 0; x + 1 < img.width; x++) {
      const i = y * img.width + x;
      hist[binOf(i, i + 1)]++; samples++;
    }
    for (let x = 0; x < img.width; x += 2) for (let y = 0; y + 1 < img.height; y++) {
      const i = y * img.width + x;
      hist[binOf(i, i + img.width)]++; samples++;
    }
    let acc = 0, strongRef = 0;
    for (let t = 0; t < 256; t++) {
      acc += hist[t];
      if (acc >= samples * 0.9995) { strongRef = Math.sqrt(t * 256); break; }
    }
    contrastBar = Math.max(3, 0.28 * strongRef);
  }
  // Mean RGB contrast across a ±2px radial halo around the candidate
  // perimeter (inside sample toward the centroid, outside sample away
  // from it). Boundary points are pts with no neighbour at distance
  // 1..4 in some direction (sparse MSER/trace grids included).
  const haloContrast = (comp: Component): number => {
    const boundary = boundaryPts(comp, 1500);
    const stride = Math.max(1, Math.floor(boundary.length / 400));
    let sum = 0, count = 0;
    for (let k = 0; k < boundary.length; k += stride) {
      const [x, y] = boundary[k];
      const dx = x - comp.cx, dy = y - comp.cy;
      const len = Math.hypot(dx, dy);
      if (len < 1) continue;
      const ux = dx / len, uy = dy / len;
      const ix = Math.round(x - ux * 2), iy = Math.round(y - uy * 2);
      const ox = Math.round(x + ux * 2), oy = Math.round(y + uy * 2);
      if (ix < 0 || iy < 0 || ix >= img.width || iy >= img.height
        || ox < 0 || oy < 0 || ox >= img.width || oy >= img.height) continue;
      const a = (iy * img.width + ix) * 4, b = (oy * img.width + ox) * 4;
      sum += Math.sqrt(((img.rgba[a] - img.rgba[b]) ** 2
        + (img.rgba[a + 1] - img.rgba[b + 1]) ** 2
        + (img.rgba[a + 2] - img.rgba[b + 2]) ** 2) / 3);
      count++;
    }
    return count ? sum / count : 0;
  };
  // Cheap bbox-perimeter contrast for rect-like candidates (pts reach
  // >=3 bbox corners): their bbox perimeter is their shape perimeter,
  // so a low bbox halo already proves low salience without building
  // the boundary set — this is what rejects brick tiles fast. Shapes
  // that do not reach the corners (circles, door swing) skip the
  // quick check and get the full perimeter halo.
  const bboxHaloContrast = (comp: Component): number | null => {
    const corners: Array<[number, number]> = [
      [comp.x, comp.y], [comp.x + comp.w - 1, comp.y],
      [comp.x, comp.y + comp.h - 1], [comp.x + comp.w - 1, comp.y + comp.h - 1],
    ];
    const reached = [false, false, false, false];
    const cornerStride = Math.max(1, Math.floor(comp.pts.length / 128));
    for (let k = 0; k < comp.pts.length; k += cornerStride) {
      const [x, y] = comp.pts[k];
      for (let c = 0; c < 4; c++)
        if (!reached[c] && Math.abs(x - corners[c][0]) <= 4 && Math.abs(y - corners[c][1]) <= 4)
          reached[c] = true;
      if (reached.every(Boolean)) break;
    }
    if (reached.filter(Boolean).length < 3) return null;
    let sum = 0, count = 0;
    const sample = (x: number, y: number, nx: number, ny: number) => {
      const ix = Math.round(x - nx * 2), iy = Math.round(y - ny * 2);
      const ox = Math.round(x + nx * 2), oy = Math.round(y + ny * 2);
      if (ix < 0 || iy < 0 || ix >= img.width || iy >= img.height
        || ox < 0 || oy < 0 || ox >= img.width || oy >= img.height) return;
      const a = (iy * img.width + ix) * 4, b = (oy * img.width + ox) * 4;
      sum += Math.sqrt(((img.rgba[a] - img.rgba[b]) ** 2
        + (img.rgba[a + 1] - img.rgba[b + 1]) ** 2
        + (img.rgba[a + 2] - img.rgba[b + 2]) ** 2) / 3);
      count++;
    };
    const strideX = Math.max(1, Math.floor(comp.w / 24));
    const strideY = Math.max(1, Math.floor(comp.h / 24));
    for (let x = comp.x; x < comp.x + comp.w; x += strideX) {
      sample(x, comp.y, 0, -1);
      sample(x, comp.y + comp.h - 1, 0, 1);
    }
    for (let y = comp.y; y < comp.y + comp.h; y += strideY) {
      sample(comp.x, y, -1, 0);
      sample(comp.x + comp.w - 1, y, 1, 0);
    }
    return count ? sum / count : null;
  };
  const scored: SymbolDetection[] = [];
  let considered = 0;
  for (const { comp, split, source, radiusRatio } of candidates) {
    const scale = Math.sqrt((comp.w / Math.max(1, tComp.w)) * (comp.h / Math.max(1, tComp.h)));
    if (scale < 1 / maxScaleRatio || scale > maxScaleRatio) continue;
    considered++;
    // Cheap prefilters before canonical rasterization. Aspect cap is
    // generous (2.6x): anisotropic canonical normalization deliberately
    // tolerates filled-window vs outline-template aspect differences,
    // so this only kills extreme texture strips. Hu cap is likewise
    // near the capped-log maximum (10.5; a true filled cross scores
    // ~9) — it rejects only shapes unrelated on every invariant.
    const aspectFactor = Math.max(comp.aspect / tComp.aspect, tComp.aspect / comp.aspect);
    if (aspectFactor > 2.6) continue;
    const huDist = huDistance(tComp.hu, comp.hu);
    if (huDist > 10.25) continue;
    // Border-contrast salience for photo candidates (Otsu/watershed
    // exempt: flat scans / ink symbols).
    if (source === 'mser' || source === 'trace') {
      const quick = bboxHaloContrast(comp);
      if (quick !== null && quick < contrastBar) continue;
      if (haloContrast(comp) < contrastBar) continue;
    }
    // PCA orientation has 180° sign ambiguity; try both, keep the better.
    let best = { chamfer: Infinity, ncc: -1, corner: 0, extra: 0 };
    const chamferByExtra = [Infinity, Infinity];
    for (const extra of [0, 180]) {
      const cand = canonicalEdges(comp, extra);
      const r = chamferAndNcc(tCanon, tDt, tEdgeCount, cand);
      chamferByExtra[extra === 0 ? 0 : 1] = r.chamfer;
      if (r.chamfer < best.chamfer) best = { ...r, corner: cornerScore(cand), extra };
    }
    const chamferScore = Math.exp(-best.chamfer / 2.5);
    const nccScore = clamp01((best.ncc + 1) / 2);
    const huScore = Math.exp(-huDist / 5); // capped-log Hu scale
    const score = (0.45 * chamferScore + 0.35 * nccScore + 0.2 * huScore)
      * (1 - 0.35 * Math.abs(best.corner - tCorner));
    if (score < threshold) continue;
    // Watershed fragments can score on chamfer alone; a real split
    // symbol must also correlate with the template edge map. Fat
    // filled crosses vs a thinner cross template correlate only ~0.47
    // (thickness mismatch) yet chamfer tightly, so a tight chamfer
    // with moderate NCC also keeps the split candidate — but only
    // when its inscribed radius is template-like (radiusRatio<=1.35):
    // a fragment sliced from a fat distractor blob (rect/circle) is
    // far thicker than the template at its area-implied scale
    // (measured 1.48 vs 1.25 for the true split crosses).
    if (split && best.ncc < 0.5
      && !(best.chamfer <= 2.2 && best.ncc >= 0.35 && (radiusRatio ?? 1) <= 1.35)) continue;
    // PCA axis is modulo 180°. Resolve the flip, strongest evidence
    // first: (1) canonical chamfer at extra 0 vs 180 — extra=180
    // winning by a clear margin means the represented axis points
    // against the shape; (2) primary-axis skewness sign comparison;
    // (3) minor-axis skewness sign comparison (door swing: primary
    // skew ~0, minor skew significant). Same sign -> axis direction
    // agrees with the template's, opposite -> flipped by 180°.
    // Raw axis-direction difference in (-180,180]: the flip evidence
    // above is relative to the represented axis directions, so it must
    // be applied to the raw difference, NOT to the modulo-180 value —
    // normalizing first double-counts the flip when the raw difference
    // crosses ±90° (door at ±90° reported ∓94° before this fix).
    let rawDiff = comp.angleDeg - tComp.angleDeg;
    while (rawDiff > 180) rawDiff -= 360;
    while (rawDiff <= -180) rawDiff += 360;
    const SKEW_MIN = 0.08;
    let flip: boolean | null = null;
    if (Math.abs(chamferByExtra[0] - chamferByExtra[1]) > 0.35) {
      flip = best.extra === 180;
    } else if (Math.abs(tComp.skew) >= SKEW_MIN && Math.abs(comp.skew) >= SKEW_MIN) {
      flip = Math.sign(comp.skew) !== Math.sign(tComp.skew);
    } else if (Math.abs(tComp.skewMinor) >= SKEW_MIN && Math.abs(comp.skewMinor) >= SKEW_MIN) {
      flip = Math.sign(comp.skewMinor) !== Math.sign(tComp.skewMinor);
    }
    const angleAmbiguous = flip === null;
    let angle = flip === null ? rawDiff : rawDiff + (flip ? 180 : 0);
    if (angleAmbiguous) { // modulo 180 into (-90,90]
      while (angle > 90) angle -= 180;
      while (angle <= -90) angle += 180;
    }
    while (angle > 180) angle -= 360;
    while (angle <= -180) angle += 360;
    scored.push({
      x: comp.x, y: comp.y, w: comp.w, h: comp.h,
      centroid: [round(comp.cx, 2), round(comp.cy, 2)],
      angleDeg: round(angle, 2), angleAmbiguous, scale: round(scale, 3),
      score: round(score), huDistance: round(huDist), chamfer: round(best.chamfer, 3), ncc: round(best.ncc),
      ...(split ? { watershedSplit: true } : {}),
    });
  }
  // Non-maximum suppression by bbox IoU, plus containment: a watershed
  // sub-detection inside a higher-scoring whole-component detection (or
  // vice versa) is the same symbol, not a second one.
  scored.sort((a, b) => b.score - a.score);
  const detections: SymbolDetection[] = [];
  for (const d of scored) {
    const suppressed = detections.some((k) => {
      const ix = Math.max(0, Math.min(d.x + d.w, k.x + k.w) - Math.max(d.x, k.x));
      const iy = Math.max(0, Math.min(d.y + d.h, k.y + k.h) - Math.max(d.y, k.y));
      const inter = ix * iy;
      return inter / (d.w * d.h + k.w * k.h - inter) > 0.3
        || inter / Math.min(d.w * d.h, k.w * k.h) > 0.6;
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
    candidatesConsidered: considered, watershedCandidates, mserCandidates, traceCandidates, detections, svg,
    confidenceNote: 'score = 0.45·exp(-chamfer/2.5) + 0.35·NCC + 0.2·exp(-huDist/5); '
      + 'touching symbols are watershed-split from distance-transform peaks when the merged '
      + 'component is oversized vs the template (unequal-scale touching symbols whose peak '
      + 'distance is <72% of the largest may still merge); angle is full (-180,180] via '
      + 'canonical-chamfer 0/180 comparison and principal/minor-axis skewness for asymmetric '
      + 'symbols, modulo 180° (angleAmbiguous) otherwise; MSER/trace photo candidates must '
      + 'clear a border-contrast salience bar (28% of strong-edge contrast). '
      + 'verified: false.',
  };
}

// ------------------------------------------------------- photo-3D composite
function boxBlurField(values: Float64Array, w: number, h: number, radius: number): Float64Array {
  // Sliding-window box blur O(n) independent of radius (was O(n*radius),
  // which made large-radius shading blur dominate light estimation).
  const tmp = new Float64Array(values.length), out = new Float64Array(values.length);
  for (let y = 0; y < h; y++) {
    let s = 0;
    for (let x = 0; x < w; x++) {
      const add = x + radius, sub = x - radius - 1;
      if (add < w) s += values[y * w + add];
      if (sub >= 0) s -= values[y * w + sub];
      if (x === 0) { s = 0; for (let k = 0; k <= Math.min(w - 1, radius); k++) s += values[y * w + k]; }
      const c = Math.min(w - 1, x + radius) - Math.max(0, x - radius) + 1;
      tmp[y * w + x] = s / c;
    }
  }
  for (let x = 0; x < w; x++) {
    let s = 0;
    for (let y = 0; y < h; y++) {
      const add = y + radius, sub = y - radius - 1;
      if (add < h) s += tmp[add * w + x];
      if (sub >= 0) s -= tmp[sub * w + x];
      if (y === 0) { s = 0; for (let k = 0; k <= Math.min(h - 1, radius); k++) s += tmp[k * w + x]; }
      const c = Math.min(h - 1, y + radius) - Math.max(0, y - radius) + 1;
      out[y * w + x] = s / c;
    }
  }
  return out;
}
export interface LightEstimate {
  /** Image-space direction toward the light: x right, y down, z out of photo. */
  estimatedLightDir: [number, number, number];
  /** Up to 3 lights from the shading gradient-orientation histogram:
   *  dir is the unit image-space direction toward the light (x right,
   *  y down), weights normalized to sum 1, strongest first. */
  lights: Array<{ dir: [number, number]; weight: number }>;
  gradientMagnitude: number;
  ambientTint: string; ambientTintRgb: [number, number, number];
  meanLuminance: number;
}
/** Inverse lighting from intrinsic shading: blurred luminance gradient
 *  points toward the brighter side = toward the dominant light. A
 *  magnitude-weighted circular histogram of gradient orientations
 *  (36 bins, circular [1,2,1] smoothing, peaks >=40° apart and >=15% of
 *  the top bin) yields up to 3 distinct lights. */
export function estimateLight(bgIn: VisionImage): LightEstimate {
  const bg = assertImg(bgIn, 'composite_3d background');
  const { width: w, height: h } = bg;
  const shading = boxBlurField(luminanceField(bg), w, h, Math.max(1, Math.floor(Math.min(w, h) / 16)));
  let gx = 0, gy = 0, mag = 0, count = 0;
  const BINS = 36;
  const hist = new Float64Array(BINS);
  // Gradient fields + local coherence: texture edges (window grids) point
  // in opposing directions within a small neighbourhood, so their local
  // mean gradient cancels (|mean| << mean magnitude); a true shading ramp
  // is directionally coherent. Weighting histogram votes by coherence^2
  // rejects texture-as-light (bank facade read as 3 near-equal lights).
  const gxf = new Float64Array(w * h), gyf = new Float64Array(w * h), magf = new Float64Array(w * h);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    gxf[i] = shading[i + 1] - shading[i - 1];
    gyf[i] = shading[i + w] - shading[i - w];
    magf[i] = Math.hypot(gxf[i], gyf[i]);
  }
  const cohR = Math.max(2, Math.floor(Math.min(w, h) / 24));
  const meanGx = boxBlurField(gxf, w, h, cohR);
  const meanGy = boxBlurField(gyf, w, h, cohR);
  const meanMag = boxBlurField(magf, w, h, cohR);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    const dx = gxf[i], dy = gyf[i], m = magf[i];
    gx += dx; gy += dy; mag += m; count++;
    if (m > 1e-9) {
      const coherence = Math.hypot(meanGx[i], meanGy[i]) / (meanMag[i] + 1e-9);
      const bin = ((Math.round(Math.atan2(dy, dx) / (2 * Math.PI) * BINS) % BINS) + BINS) % BINS;
      hist[bin] += m * coherence * coherence;
    }
  }
  const smooth = new Float64Array(BINS);
  for (let b = 0; b < BINS; b++)
    smooth[b] = (hist[(b + BINS - 1) % BINS] + 2 * hist[b] + hist[(b + 1) % BINS]) / 4;
  const order = [...smooth.keys()].sort((a, b) => smooth[b] - smooth[a] || a - b);
  const picked: number[] = [];
  for (const b of order) {
    if (picked.length >= 3 || smooth[b] <= 0) break;
    if (picked.length && smooth[b] < 0.15 * smooth[picked[0]]) break;
    // Min separation 40° = 4 bins of 10°.
    if (picked.every((p) => {
      const d = Math.abs(b - p); return Math.min(d, BINS - d) >= 4;
    })) picked.push(b);
  }
  let lights: Array<{ dir: [number, number]; weight: number }>;
  if (!picked.length) {
    lights = [{ dir: [0, -1], weight: 1 }];
  } else {
    // Refine each peak direction by the magnitude-weighted circular mean
    // of its bin and immediate neighbours; weight = that local mass.
    const raw = picked.map((b) => {
      let sx = 0, sy = 0, mass = 0;
      for (const k of [-1, 0, 1]) {
        const bin = (b + k + BINS) % BINS;
        const a = bin / BINS * 2 * Math.PI;
        sx += smooth[bin] * Math.cos(a); sy += smooth[bin] * Math.sin(a);
        mass += smooth[bin];
      }
      const l = Math.hypot(sx, sy) || 1;
      return { dir: [sx / l, sy / l] as [number, number], mass };
    });
    const total = raw.reduce((s, r) => s + r.mass, 0) || 1;
    lights = raw.map((r) => ({
      dir: [round(r.dir[0]), round(r.dir[1])] as [number, number],
      weight: r.mass / total,
    }));
    // Opposite-peak cancellation: a pair of near-opposite peaks of similar
    // weight is an edge pair (both sides of texture bars), not two lights
    // facing each other. Subtract the shared mass from both, drop the
    // residue, renormalize. Genuine multi-light scenes (peaks <155° apart
    // or very unequal) are untouched.
    for (let i = 0; i < lights.length; i++) for (let j = i + 1; j < lights.length; j++) {
      const dot = lights[i].dir[0] * lights[j].dir[0] + lights[i].dir[1] * lights[j].dir[1];
      if (dot < -0.9) {
        const shared = Math.min(lights[i].weight, lights[j].weight);
        lights[i].weight -= shared; lights[j].weight -= shared;
      }
    }
    lights = lights.filter((l) => l.weight > 0.08);
    if (!lights.length) lights = [{ dir: [0, -1], weight: 1 }];
    const wTotal = lights.reduce((s, l) => s + l.weight, 0) || 1;
    lights = lights
      .map((l) => ({ dir: l.dir, weight: round(l.weight / wTotal) }))
      .sort((a, b) => b.weight - a.weight);
    // Symmetric periodic texture (grid/triangular pattern) leaves
    // several near-uniform peaks whose gradients cancel globally:
    // net directional coherence |mean(gx,gy)| / mean(|g|) ~ 0. That is
    // texture, not 2-3 real lights — collapse to the default overhead
    // light. Genuine multi-light scenes have unequal weights (the
    // two-light case is ~0.64/0.36) and/or coherent net gradient.
    if (lights.length >= 2 && mag > 0) {
      const coherence = Math.hypot(gx, gy) / mag; // counts cancel
      const wMax = Math.max(...lights.map((l) => l.weight));
      const wMin = Math.min(...lights.map((l) => l.weight));
      if (wMax <= 1.35 * wMin && coherence < 0.08)
        lights = [{ dir: [0, -1], weight: 1 }];
    }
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
  const lumHist = new Array(256).fill(0);
  for (const v of lum) lumHist[Math.max(0, Math.min(255, Math.round(v)))]++;
  let cut = 255, acc = 0;
  for (let t = 0; t < 256; t++) { acc += lumHist[t]; if (acc >= lum.length * 0.75) { cut = t; break; } }
  const tint = [0, 0, 0]; const meanRgb = [0, 0, 0];
  let tc = 0, lumSum = 0;
  for (let i = 0; i < lum.length; i++) {
    lumSum += lum[i];
    meanRgb[0] += bg.rgba[i * 4]; meanRgb[1] += bg.rgba[i * 4 + 1]; meanRgb[2] += bg.rgba[i * 4 + 2];
    // cut-0.5: a flat image's luminance (e.g. 159.9999 for RGB 160)
    // can sit just below its own rounded histogram cut, which used to
    // select zero pixels and report a black ambient tint.
    if (lum[i] >= cut - 0.5) { tint[0] += bg.rgba[i * 4]; tint[1] += bg.rgba[i * 4 + 1]; tint[2] += bg.rgba[i * 4 + 2]; tc++; }
  }
  const tintRgb = (tc > 0
    ? tint.map((v) => clamp255(v / tc))
    : meanRgb.map((v) => clamp255(v / Math.max(1, lum.length)))) as [number, number, number];
  const hex = `#${tintRgb.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
  return {
    estimatedLightDir, lights, gradientMagnitude: round(mag / Math.max(1, count), 3),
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
  estimatedLightDir: [number, number, number];
  lights: Array<{ dir: [number, number]; weight: number }>;
  ambientTint: string;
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
  // Projected-silhouette shadow: the object alpha matte projected onto
  // the ground plane (vertically squashed toward the contact line
  // at[1]), shifted opposite each estimated light direction (offset
  // proportional to the light's weight, plus a small ground drop),
  // box-blurred (radius 3), summed weighted across lights, darkening
  // the photo before alpha-over. Darkening is measured in the shadow
  // region against the original.
  const shadowField = new Float64Array(bg.width * bg.height);
  const baseShift = Math.max(8, (maxX - minX) * 0.25);
  const groundDrop = Math.max(2, Math.round(objH * 0.04));
  const SQUASH = 0.35;
  const shadowLights = light.lights.length
    ? light.lights
    : [{ dir: [lx, ly] as [number, number], weight: 1 }];
  for (const l of shadowLights) {
    const dl = Math.hypot(l.dir[0], l.dir[1]) || 1;
    const offX = Math.round(-l.dir[0] / dl * baseShift * l.weight);
    const offY = Math.round(-l.dir[1] / dl * baseShift * l.weight * SQUASH) + groundDrop;
    const perLight = new Float64Array(bg.width * bg.height);
    for (let y = 0; y < objH; y++) for (let x = 0; x < objW; x++) {
      const a = alpha[y * objW + x];
      if (a <= 0) continue;
      const bx = originX + x + offX;
      const by = Math.round(at[1] - (at[1] - (originY + y)) * SQUASH) + offY;
      if (bx < 0 || by < 0 || bx >= bg.width || by >= bg.height) continue;
      const i = by * bg.width + bx;
      perLight[i] = Math.max(perLight[i], a);
    }
    for (let i = 0; i < shadowField.length; i++)
      if (perLight[i]) shadowField[i] += l.weight * perLight[i];
  }
  const blurredShadow = boxBlurField(shadowField, bg.width, bg.height, 3);
  let shadowBefore = 0, shadowAfter = 0, shadowCount = 0;
  for (let i = 0; i < blurredShadow.length; i++) {
    const s = clamp01(blurredShadow[i]);
    if (s <= 0.05) continue;
    const a = 0.5 * s;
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
    estimatedLightDir: light.estimatedLightDir, lights: light.lights,
    ambientTint: light.ambientTint,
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
/** Local SSIM on luminance: 11x11 Gaussian window (sigma 1.5, separable,
 *  edge-replicated), mean of the per-pixel SSIM map. Local, not the
 *  single global window — a small damaged region is not averaged away.
 *  (Kept here rather than imported from craftVision: that module imports
 *  this one, so importing back would be a cycle.) */
export function localSsim(a: VisionImage, b: VisionImage): number {
  if (a.width !== b.width || a.height !== b.height)
    halt('localSsim: dimension mismatch');
  const { width: w, height: h } = a;
  const la = luminanceField(a), lb = luminanceField(b);
  const R = 5, sigma = 1.5;
  const kernel = new Float64Array(2 * R + 1);
  let kSum = 0;
  for (let k = -R; k <= R; k++) { kernel[k + R] = Math.exp(-(k * k) / (2 * sigma * sigma)); kSum += kernel[k + R]; }
  for (let k = 0; k < kernel.length; k++) kernel[k] /= kSum;
  const blur = (src: Float64Array): Float64Array => {
    const tmp = new Float64Array(src.length), out = new Float64Array(src.length);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let s = 0;
      for (let k = -R; k <= R; k++)
        s += kernel[k + R] * src[y * w + Math.max(0, Math.min(w - 1, x + k))];
      tmp[y * w + x] = s;
    }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let s = 0;
      for (let k = -R; k <= R; k++)
        s += kernel[k + R] * tmp[Math.max(0, Math.min(h - 1, y + k)) * w + x];
      out[y * w + x] = s;
    }
    return out;
  };
  const sq = (f: Float64Array) => f.map((v) => v * v);
  const muA = blur(la), muB = blur(lb);
  const muA2 = blur(sq(la)), muB2 = blur(sq(lb));
  const muAB = blur(la.map((v, i) => v * lb[i]));
  const c1 = (0.01 * 255) ** 2, c2 = (0.03 * 255) ** 2;
  let sum = 0;
  for (let i = 0; i < la.length; i++) {
    const va = Math.max(0, muA2[i] - muA[i] ** 2);
    const vb = Math.max(0, muB2[i] - muB[i] ** 2);
    const cov = muAB[i] - muA[i] * muB[i];
    sum += ((2 * muA[i] * muB[i] + c1) * (2 * cov + c2))
      / ((muA[i] ** 2 + muB[i] ** 2 + c1) * (va + vb + c2));
  }
  return round(sum / la.length);
}
const ssimOf = localSsim;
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
