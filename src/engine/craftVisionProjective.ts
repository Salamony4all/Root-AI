/**
 * Mīzān Projective Vision Foundation (`vision.rectify/measure/align/diff`).
 *
 * Pure deterministic CPU math: Hartley-normalized DLT homography (Gaussian
 * elimination with partial pivoting), bilinear inverse warping, multi-candidate
 * border-quad detection (Sobel / Otsu / percentile / adaptive local-contrast
 * mask hulls scored by perimeter edge support), single-view metrology with
 * exact BigInt rational scale conversion, Harris + FAST corners,
 * rotation-oriented BRIEF + M-LDB-style 4x4 cell descriptors (general idea
 * only, no third-party code), seeded RANSAC homography, CIELAB ΔE
 * (CIE76 + CIEDE2000), local Gaussian-window SSIM/PSNR and
 * connected-component change boxes.
 *
 * No neural weights, no VLM/LLM, no GPU/WebGL, no Math.random (seeded
 * mulberry32 only). Heuristic vision is never formally proven: every report
 * carries verified:false plus quantitative residuals.
 */
import type { VisionImage } from './craftVision';
import { detectLines, quadFromLines } from './craftVisionLines';
import { parseRasterImageToSvg } from './svgVisualParser';
import { parseRational, rationalToString, mulRational, divRational, type Rational } from './exactAlgebraSolver';

export class CraftVisionProjectiveHalt extends Error {
  readonly halt = true;
  constructor(m: string) { super(m); this.name = 'CraftVisionProjectiveHalt'; }
}
const halt = (m: string): never => { throw new CraftVisionProjectiveHalt(m); };
const round = (v: number, p = 4) => Math.round(v * 10 ** p) / 10 ** p;
const clamp255 = (v: number) => Math.max(0, Math.min(255, Math.round(v)));

export type Pt = [number, number];
export type Homography = number[]; // row-major 3x3, h[8] normalized to 1 when possible

// ------------------------------------------------------------ linear algebra
/** Gaussian elimination with partial pivoting. HALT on singular systems. */
export function solveLinearSystem(Ain: number[][], bin: number[]): number[] {
  const n = bin.length;
  const A = Ain.map((row, i) => [...row, bin[i]]);
  for (let col = 0; col < n; col++) {
    let piv = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(A[r][col]) > Math.abs(A[piv][col])) piv = r;
    if (Math.abs(A[piv][col]) < 1e-12) halt('singular linear system (degenerate geometry)');
    [A[col], A[piv]] = [A[piv], A[col]];
    const d = A[col][col];
    for (let j = col; j <= n; j++) A[col][j] /= d;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const f = A[r][col];
      if (f === 0) continue;
      for (let j = col; j <= n; j++) A[r][j] -= f * A[col][j];
    }
  }
  const x = A.map((row) => row[n]);
  if (x.some((v) => !Number.isFinite(v))) halt('non-finite solution in linear system');
  return x;
}

export function invert3(m: Homography): Homography {
  const [a, b, c, d, e, f, g, h, i] = m;
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
  const det = a * A + b * B + c * C;
  if (!Number.isFinite(det) || Math.abs(det) < 1e-15) halt('singular homography (zero determinant)');
  const inv = [
    A / det, -(b * i - c * h) / det, (b * f - c * e) / det,
    B / det, (a * i - c * g) / det, -(a * f - c * d) / det,
    C / det, -(a * h - b * g) / det, (a * e - b * d) / det,
  ];
  if (inv.some((v) => !Number.isFinite(v))) halt('non-finite homography inverse');
  return inv;
}
const mul3 = (x: Homography, y: Homography): Homography => {
  const o = new Array(9).fill(0);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++)
    o[r * 3 + c] = x[r * 3] * y[c] + x[r * 3 + 1] * y[3 + c] + x[r * 3 + 2] * y[6 + c];
  return o;
};
export function applyHomography(H: Homography, [x, y]: Pt): Pt {
  const w = H[6] * x + H[7] * y + H[8];
  if (!Number.isFinite(w) || Math.abs(w) < 1e-12) halt('point maps to line at infinity under homography');
  return [(H[0] * x + H[1] * y + H[2]) / w, (H[3] * x + H[4] * y + H[5]) / w];
}
/** Frobenius condition number ||H||_F · ||H^-1||_F (scale-normalized). */
export function homographyCondition(H: Homography): number {
  const s = Math.abs(H[8]) > 1e-12 ? H[8] : 1;
  const Hn = H.map((v) => v / s);
  const inv = invert3(Hn);
  const fro = (m: number[]) => Math.sqrt(m.reduce((sum, v) => sum + v * v, 0));
  return fro(Hn) * fro(inv);
}

const triArea2 = (a: Pt, b: Pt, c: Pt) =>
  (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);

export function assertQuad(quad: Pt[], what = 'quad'): Pt[] {
  if (!Array.isArray(quad) || quad.length !== 4) halt(`${what} needs exactly 4 corners`);
  for (const p of quad)
    if (!p || p.length !== 2 || p.some((v) => !Number.isFinite(v))) halt(`${what} corner is non-finite: ${JSON.stringify(p)}`);
  // No three collinear, no bow-tie (opposite edges must not cross), convex-ish area.
  for (let i = 0; i < 4; i++) {
    const area2 = triArea2(quad[i], quad[(i + 1) % 4], quad[(i + 2) % 4]);
    if (Math.abs(area2) < 1e-6) halt(`${what} is degenerate: corners ${i},${(i + 1) % 4},${(i + 2) % 4} are collinear`);
  }
  const segCross = (p1: Pt, p2: Pt, p3: Pt, p4: Pt) => {
    const d1 = triArea2(p3, p4, p1), d2 = triArea2(p3, p4, p2);
    const d3 = triArea2(p1, p2, p3), d4 = triArea2(p1, p2, p4);
    return ((d1 > 0) !== (d2 > 0)) && ((d3 > 0) !== (d4 > 0));
  };
  if (segCross(quad[0], quad[1], quad[2], quad[3]) || segCross(quad[1], quad[2], quad[3], quad[0]))
    halt(`${what} is self-intersecting (bow-tie corner order)`);
  return quad;
}

function hartley(pts: Pt[]): { T: Homography; norm: Pt[] } {
  const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
  const cy = pts.reduce((s, p) => s + p[1], 0) / pts.length;
  const meanDist = pts.reduce((s, p) => s + Math.hypot(p[0] - cx, p[1] - cy), 0) / pts.length;
  if (!(meanDist > 1e-9)) halt('degenerate point set (all points coincide)');
  const s = Math.SQRT2 / meanDist;
  const T = [s, 0, -s * cx, 0, s, -s * cy, 0, 0, 1];
  return { T, norm: pts.map((p) => applyHomography(T, p)) };
}

/**
 * DLT homography src -> dst for >=4 correspondences (exact for 4,
 * least-squares normal equations for more), Hartley-normalized.
 */
export function homographyFromPoints(src: Pt[], dst: Pt[]): { H: Homography; reprojectionRmse: number; condition: number } {
  if (src.length !== dst.length || src.length < 4) halt('homography needs >=4 matched point pairs');
  if (src.length === 4) { assertQuad(src, 'source quad'); assertQuad(dst, 'destination quad'); }
  const hs = hartley(src), hd = hartley(dst);
  // Unknowns h0..h7 with h8=1 in normalized frames.
  const rows: number[][] = [], rhs: number[] = [];
  hs.norm.forEach(([x, y], i) => {
    const [u, v] = hd.norm[i];
    rows.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); rhs.push(u);
    rows.push([0, 0, 0, x, y, 1, -v * x, -v * y]); rhs.push(v);
  });
  let h: number[];
  if (rows.length === 8) h = solveLinearSystem(rows, rhs);
  else {
    const AtA = Array.from({ length: 8 }, () => new Array(8).fill(0));
    const Atb = new Array(8).fill(0);
    rows.forEach((row, r) => {
      for (let i = 0; i < 8; i++) {
        Atb[i] += row[i] * rhs[r];
        for (let j = 0; j < 8; j++) AtA[i][j] += row[i] * row[j];
      }
    });
    h = solveLinearSystem(AtA, Atb);
  }
  const Hn = [...h, 1];
  let H = mul3(invert3(hd.T), mul3(Hn, hs.T));
  if (Math.abs(H[8]) > 1e-12) H = H.map((v) => v / H[8]);
  if (H.some((v) => !Number.isFinite(v))) halt('non-finite homography');
  let se = 0;
  src.forEach((p, i) => {
    const q = applyHomography(H, p);
    se += (q[0] - dst[i][0]) ** 2 + (q[1] - dst[i][1]) ** 2;
  });
  return { H, reprojectionRmse: Math.sqrt(se / src.length), condition: homographyCondition(H) };
}

// ------------------------------------------------------------------- warping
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

/** Inverse-mapped bilinear warp: H maps source coords -> output coords. */
export function warpPerspective(
  img: VisionImage, H: Homography, outWidth: number, outHeight: number,
  background: [number, number, number, number] = [0, 0, 0, 255],
): VisionImage {
  if (!Number.isInteger(outWidth) || !Number.isInteger(outHeight) || outWidth < 1 || outHeight < 1 || outWidth > 1024 || outHeight > 1024)
    halt(`warp output ${outWidth}x${outHeight} outside 1..1024`);
  const inv = invert3(H);
  const rgba = new Array(outWidth * outHeight * 4);
  for (let y = 0; y < outHeight; y++) for (let x = 0; x < outWidth; x++) {
    const o = (y * outWidth + x) * 4;
    let sampled: [number, number, number, number] | null = null;
    try {
      const [sx, sy] = applyHomography(inv, [x, y]);
      sampled = sampleBilinear(img, sx, sy);
    } catch { sampled = null; }
    const pxv = sampled ?? background;
    rgba[o] = clamp255(pxv[0]); rgba[o + 1] = clamp255(pxv[1]);
    rgba[o + 2] = clamp255(pxv[2]); rgba[o + 3] = clamp255(pxv[3]);
  }
  return { width: outWidth, height: outHeight, rgba };
}

// ------------------------------------------------------------- quad detection
const luminanceAt = (img: VisionImage, i: number) =>
  0.2126 * img.rgba[i * 4] + 0.7152 * img.rgba[i * 4 + 1] + 0.0722 * img.rgba[i * 4 + 2];

function convexHull(points: Pt[]): Pt[] {
  const pts = [...new Map(points.map((p) => [`${p[0]},${p[1]}`, p])).values()]
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (pts.length < 3) return pts;
  const lower: Pt[] = [], upper: Pt[] = [];
  for (const p of pts) {
    while (lower.length >= 2 && triArea2(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i];
    while (upper.length >= 2 && triArea2(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

function hullCorners(hull: Pt[]): Pt[] {
  if (hull.length < 4) halt('auto quad detection: border hull has fewer than 4 points (pass quad= explicitly)');
  const pick = (score: (p: Pt) => number, maximize: boolean) =>
    hull.reduce((best, p) => (maximize ? score(p) > score(best) : score(p) < score(best)) ? p : best, hull[0]);
  const quad = [
    pick((p) => p[0] + p[1], false), // TL
    pick((p) => p[0] - p[1], true),  // TR
    pick((p) => p[0] + p[1], true),  // BR
    pick((p) => p[0] - p[1], false), // BL
  ];
  return assertQuad(quad, 'auto-detected quad');
}

/**
 * Automatic border quad via multi-candidate scoring. A single Sobel/Otsu
 * hull fails on low-contrast / dark-on-dark documents: strong internal
 * text edges shrink the Sobel hull to the text block, and a global Otsu
 * split can pick the wrong polarity. So generate candidate quads from
 * several independent masks and score each by evidence along its own
 * perimeter:
 *   (a) Sobel strong-edge convex hull (original detector),
 *   (b) Otsu mask hull, both polarities,
 *   (c) percentile-threshold mask hulls (10/25/75/90th pct luminance,
 *       both polarities),
 *   (d) adaptive local-contrast mask hull (pixel vs box-blur background,
 *       |diff| > max(3, local std)) — fires on a weak border even when
 *       global contrast is tiny, as long as it differs from its surround.
 * Score = perimeter edge support (normal-projected Sobel gradient sampled
 * along the quad edges, max over a ±2px perpendicular band; mean blended
 * with the 25th percentile for border continuity, normalized against the
 * image's 90th-percentile gradient) blended with inside/outside luminance
 * contrast consistency (a real border separates inside from outside with
 * one sign all the way around; an inset text-block hull does not), times
 * an area-plausibility factor (full credit 8%..88% of frame, tapering to
 * zero at 2% and 98.5% — frame-filling hulls are penalized, not trusted)
 * and a mild preference for the larger of two otherwise-equal quads.
 * Candidates outside 2%..98.5% frame area are rejected outright; if no
 * candidate clears the minimum score the detector HALTs as before.
 */
export function detectBorderQuad(img: VisionImage): { quad: Pt[]; method: string; coverage: number; confidence: number } {
  const { width: w, height: h } = img; const n = w * h;
  const hist = new Array(256).fill(0);
  const lum = new Float64Array(n);
  for (let i = 0; i < n; i++) { lum[i] = luminanceAt(img, i); hist[Math.round(lum[i])]++; }
  let sum = 0; for (let t = 0; t < 256; t++) sum += t * hist[t];
  let sumB = 0, wB = 0, best = -1, threshold = 127;
  for (let t = 0; t < 256; t++) {
    wB += hist[t]; if (!wB) continue;
    const wF = n - wB; if (!wF) break;
    sumB += t * hist[t];
    const between = wB * wF * (sumB / wB - (sum - sumB) / wF) ** 2;
    if (between > best) { best = between; threshold = t; }
  }
  let dark = 0;
  for (let i = 0; i < n; i++) if (lum[i] <= threshold) dark++;
  const coverage = Math.min(dark, n - dark) / n; // Otsu minority coverage, as before

  // Sobel gradient magnitude once, shared by candidate (a) and scoring.
  const grad = new Float64Array(n);
  const gradX = new Float64Array(n), gradY = new Float64Array(n);
  let gMax = 0;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    gradX[i] = -lum[i - w - 1] - 2 * lum[i - 1] - lum[i + w - 1] + lum[i - w + 1] + 2 * lum[i + 1] + lum[i + w + 1];
    gradY[i] = -lum[i - w - 1] - 2 * lum[i - w] - lum[i - w + 1] + lum[i + w - 1] + 2 * lum[i + w] + lum[i + w + 1];
    grad[i] = Math.hypot(gradX[i], gradY[i]);
    if (grad[i] > gMax) gMax = grad[i];
  }
  const gradSorted = Float64Array.from(grad).sort();
  const gradRef = Math.max(1e-9, gradSorted[Math.min(n - 1, Math.floor(0.9 * n))]);

  interface Candidate { quad: Pt[]; method: string }
  const candidates: Candidate[] = [];
  const seenQuad = new Set<string>();
  const addCandidate = (quad: Pt[] | null, method: string) => {
    if (!quad) return;
    const key = quad.map((p) => `${Math.round(p[0])},${Math.round(p[1])}`).join(';');
    if (seenQuad.has(key)) return;
    seenQuad.add(key);
    candidates.push({ quad, method });
  };

  // (a) existing Sobel strong-edge hull.
  addCandidate(sobelBorderQuad(img, grad, gMax), 'sobel-edge convex hull');

  // Mask -> boundary-point convex hull -> extreme corners (null if degenerate).
  const maskHullQuad = (mask: Uint8Array): Pt[] | null => {
    let count = 0;
    for (let i = 0; i < n; i++) count += mask[i];
    if (count < 16 || count > 0.995 * n) return null;
    const boundary: Pt[] = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!mask[i]) continue;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1 ||
          !mask[i - 1] || !mask[i + 1] || !mask[i - w] || !mask[i + w])
        boundary.push([x, y]);
    }
    if (boundary.length < 4) return null;
    const stride = Math.max(1, Math.floor(boundary.length / 40000));
    try {
      return hullCorners(convexHull(boundary.filter((_, i) => i % stride === 0)));
    } catch { return null; }
  };
  const thresholdMask = (t: number, above: boolean): Uint8Array => {
    const mask = new Uint8Array(n);
    for (let i = 0; i < n; i++) mask[i] = (lum[i] > t) === above ? 1 : 0;
    return mask;
  };

  // (b) Otsu mask hull, both polarities (scoring picks the document side).
  addCandidate(maskHullQuad(thresholdMask(threshold, true)), 'otsu-mask convex hull');
  addCandidate(maskHullQuad(thresholdMask(threshold, false)), 'otsu-mask convex hull');

  // (c) Percentile thresholds, both polarities. Catches documents whose
  // luminance sits in a tail Otsu merges with the background.
  const lumSorted = Float64Array.from(lum).sort();
  for (const pct of [10, 25, 75, 90]) {
    const t = lumSorted[Math.min(n - 1, Math.floor(pct / 100 * n))];
    addCandidate(maskHullQuad(thresholdMask(t, true)), `percentile-${pct} mask convex hull`);
    addCandidate(maskHullQuad(thresholdMask(t, false)), `percentile-${pct} mask convex hull`);
  }

  // (d) Adaptive local-contrast mask: deviation from a box-blur background
  // estimate, gated by local standard deviation so textured areas do not
  // fire everywhere, with a small absolute floor for near-flat surrounds.
  {
    const radius = Math.max(4, Math.min(16, Math.round(Math.min(w, h) / 12)));
    const bg = boxBlurF(lum, w, h, radius);
    const bgSq = boxBlurF(lum.map((v) => v * v), w, h, radius);
    const mask = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const localStd = Math.sqrt(Math.max(0, bgSq[i] - bg[i] * bg[i]));
      if (Math.abs(lum[i] - bg[i]) > Math.max(3, localStd)) mask[i] = 1;
    }
    addCandidate(maskHullQuad(mask), 'adaptive local-contrast mask convex hull');
  }

  // (e) EDLine/Hough dominant-line quad: color-gradient edge chains find
  // borders luminance masks cannot (isoluminant color documents).
  try {
    const lineResult = detectLines(img, { minLength: Math.max(20, Math.round(0.18 * Math.min(w, h))) });
    addCandidate(quadFromLines(lineResult.lines, w, h), 'edline-hough line quad');
  } catch { /* line detection is one candidate among several */ }

  // (f) In-app image trace (svg.parse engine): color-quantized region
  // contours -> polygon hull corners. Reuses the existing tracer rather
  // than a second contour engine; coarse (132px grid) so it is one
  // scored candidate among several, subject to the same confidence gate.
  try {
    const rgba = new Uint8Array(img.rgba);
    const { scene } = parseRasterImageToSvg(rgba, w, h, { maxColors: 9, maxNodes: 48 });
    for (const node of scene.nodes) {
      if (node.role === 'background') continue;
      const areaFrac = node.bbox.width * node.bbox.height / (w * h);
      if (areaFrac < 0.04 || areaFrac > 0.92) continue;
      let pts: Pt[] = [];
      if (node.d) {
        const nums = node.d.match(/-?\d+(?:\.\d+)?/g)?.map(Number) ?? [];
        for (let i = 0; i + 1 < nums.length; i += 2) pts.push([nums[i], nums[i + 1]]);
      }
      if (pts.length < 4) {
        const b = node.bbox;
        pts = [[b.x, b.y], [b.x + b.width, b.y], [b.x + b.width, b.y + b.height], [b.x, b.y + b.height]];
      }
      try { addCandidate(hullCorners(convexHull(pts)), 'image-trace contour hull'); } catch { /* degenerate trace node */ }
    }
  } catch { /* trace is one candidate source among several */ }

  // Score every candidate on perimeter evidence. Prefer the best
  // candidate whose EVERY edge has continuous support
  // (minEdgeSupportFrac >= 0.45): a window-cluster hull can outscore a
  // real document on mean support while one of its edges crosses only
  // disconnected window tops, and it must not block the valid quad.
  let winner: Candidate | null = null;
  let winnerMetrics: QuadMetrics | null = null;
  let fallback: Candidate | null = null;
  let fallbackMetrics: QuadMetrics | null = null;
  for (const cand of candidates) {
    const metrics = scoreQuadCandidate(cand.quad, img, gradRef);
    if (metrics === null) continue;
    if (fallbackMetrics === null || metrics.score > fallbackMetrics.score) {
      fallback = cand; fallbackMetrics = metrics;
    }
    if (metrics.minEdgeSupportFrac >= 0.45
      && (winnerMetrics === null || metrics.score > winnerMetrics.score)) {
      winner = cand; winnerMetrics = metrics;
    }
  }
  if (!winner) { winner = fallback; winnerMetrics = fallbackMetrics; }
  // Confidence gate (real-photo curriculum: bank facade / desk / screenshot
  // have no document, yet hull candidates scored 0.31-0.70). A document
  // border must be *visible inside the frame*: corners glued to the frame
  // edge mean the hull is tracing the photo boundary / scene extent, not a
  // document. Perimeter support must also be continuous, not intermittent
  // texture crossings. Refusing (HALT) beats rectifying a building;
  // explicit quad= remains available for frame-filling documents.
  if (!winner || !winnerMetrics || winnerMetrics.score < 0.12
    || winnerMetrics.supportFrac < 0.45 || winnerMetrics.minEdgeSupportFrac < 0.45
    || winnerMetrics.frameTouchCorners >= 3
    || winnerMetrics.framePerimeterFrac > 0.35)
    return halt('auto quad detection: no confident document border '
      + `(best score ${winnerMetrics ? round(winnerMetrics.score, 3) : 0}, `
      + `support ${winnerMetrics ? round(winnerMetrics.supportFrac, 3) : 0}, `
      + `min edge support ${winnerMetrics ? round(winnerMetrics.minEdgeSupportFrac, 3) : 0}, `
      + `frame-touch corners ${winnerMetrics?.frameTouchCorners ?? 0}) — pass quad= explicitly`);
  return {
    quad: winner.quad,
    method: `${winner.method} (score ${round(winnerMetrics.score, 3)}, ${candidates.length} candidates)`,
    coverage: round(coverage),
    confidence: round(winnerMetrics.score * winnerMetrics.supportFrac),
  };
}

function quadAreaAbs(quad: Pt[]): number {
  return Math.abs(quad.reduce((sum, p, i) => {
    const q = quad[(i + 1) % 4];
    return sum + p[0] * q[1] - q[0] * p[1];
  }, 0)) / 2;
}

/** Perimeter-evidence score in ~[0,1]; null when area is implausible. */
interface QuadMetrics {
  score: number; supportFrac: number;
  /** Weakest single edge's continuous-support fraction. A document
   *  border supports all four edges; a hull wrapping disconnected
   *  interior rectangles (facade windows) has edges that cross only
   *  the window tops/sides with unsupported gaps between them, even
   *  when its mean perimeter support looks strong. */
  minEdgeSupportFrac: number;
  frameTouchCorners: number; framePerimeterFrac: number;
}
function scoreQuadCandidate(
  quad: Pt[], img: VisionImage, gradRef: number,
): QuadMetrics | null {
  const { width: w, height: h, rgba } = img;
  const areaFrac = quadAreaAbs(quad) / (w * h);
  if (!(areaFrac > 0.02 && areaFrac < 0.985)) return null;
  const centroid: Pt = [
    quad.reduce((s, p) => s + p[0], 0) / 4,
    quad.reduce((s, p) => s + p[1], 0) / 4,
  ];
  const pxAt = (x: number, y: number): [number, number, number] | null => {
    const xi = Math.round(x), yi = Math.round(y);
    if (xi < 0 || yi < 0 || xi >= w || yi >= h) return null;
    const i = (yi * w + xi) * 4;
    return [rgba[i], rgba[i + 1], rgba[i + 2]];
  };
  // Strongest per-channel Sobel gradient projected on the border normal:
  // an isoluminant red/green border has zero luminance gradient but a large
  // channel gradient, so luminance-only support would reject the true quad.
  const colorGradNormal = (x: number, y: number, nx: number, ny: number): number | null => {
    const xi = Math.round(x), yi = Math.round(y);
    if (xi < 1 || yi < 1 || xi >= w - 1 || yi >= h - 1) return null;
    let best = 0;
    for (let c = 0; c < 3; c++) {
      const atC = (ox: number, oy: number) => rgba[((yi + oy) * w + xi + ox) * 4 + c];
      const gx = -atC(-1, -1) - 2 * atC(-1, 0) - atC(-1, 1) + atC(1, -1) + 2 * atC(1, 0) + atC(1, 1);
      const gy = -atC(-1, -1) - 2 * atC(0, -1) - atC(1, -1) + atC(-1, 1) + 2 * atC(0, 1) + atC(1, 1);
      best = Math.max(best, Math.abs(gx * nx + gy * ny));
    }
    return best;
  };
  const support: number[] = [];
  // Per-edge continuous support, counted against the same bar used for
  // the whole-perimeter supportFrac below.
  const supportBar = Math.max(10, 0.3 * gradRef);
  const edgeSupported = [0, 0, 0, 0], edgeSamples = [0, 0, 0, 0];
  let frameSamples = 0, perimeterSamples = 0;
  const signedVec = [0, 0, 0]; let absSum = 0, contrastCount = 0;
  for (let e = 0; e < 4; e++) {
    const a = quad[e], b = quad[(e + 1) % 4];
    const ex = b[0] - a[0], ey = b[1] - a[1];
    const len = Math.hypot(ex, ey);
    if (!(len > 0)) return null;
    // Outward unit normal (away from centroid).
    let nx = -ey / len, ny = ex / len;
    const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
    if ((mx + nx - centroid[0]) ** 2 + (my + ny - centroid[1]) ** 2 <
        (mx - centroid[0]) ** 2 + (my - centroid[1]) ** 2) { nx = -nx; ny = -ny; }
    const steps = Math.max(2, Math.round(len));
    for (let s = 0; s <= steps; s++) {
      const px = a[0] + ex * s / steps, py = a[1] + ey * s / steps;
      // Edge support: strongest normal-projected gradient |grad . n|
      // within a ±2px perpendicular band (hull corners can sit 1-2px off
      // the true border). Projection matters: a text-block hull's
      // perimeter crosses strong internal edges at arbitrary angles.
      let gBest: number | null = null;
      for (let k = -2; k <= 2; k++) {
        const g = colorGradNormal(px + nx * k, py + ny * k, nx, ny);
        if (g !== null && (gBest === null || g > gBest)) gBest = g;
      }
      if (gBest !== null) {
        support.push(gBest);
        edgeSamples[e]++;
        if (gBest > supportBar) edgeSupported[e]++;
      }
      perimeterSamples++;
      const fm = Math.max(3, 0.02 * Math.min(w, h));
      if (px <= fm || py <= fm || px >= w - 1 - fm || py >= h - 1 - fm) frameSamples++;
      // Inside/outside color contrast 3px either side of the border line
      // (RGB vector, so isoluminant borders still register).
      const inside = pxAt(px - nx * 3, py - ny * 3);
      const outside = pxAt(px + nx * 3, py + ny * 3);
      if (inside && outside) {
        let distSq = 0;
        for (let c = 0; c < 3; c++) {
          signedVec[c] += inside[c] - outside[c];
          distSq += (inside[c] - outside[c]) ** 2;
        }
        absSum += Math.sqrt(distSq);
        contrastCount++;
      }
    }
  }
  if (!support.length) return null;
  const meanGrad = support.reduce((s, v) => s + v, 0) / support.length;
  // Border continuity: a real border supports its whole perimeter, while
  // an inset hull over internal texture is strong only where it happens
  // to cross an internal edge. The 25th percentile of perimeter support
  // separates the two where the mean cannot (internal edges are stronger
  // than a low-contrast border, but intermittent).
  const sortedSupport = [...support].sort((a, b) => a - b);
  const q25Grad = sortedSupport[Math.floor(0.25 * sortedSupport.length)];
  const normGrad = (g: number) => g / (g + 0.25 * gradRef);
  const edgeNorm = 0.25 * normGrad(meanGrad) + 0.75 * normGrad(q25Grad);
  let contrastNorm = 0;
  if (contrastCount) {
    const meanSigned = Math.hypot(signedVec[0], signedVec[1], signedVec[2]) / contrastCount;
    const meanAbs = absSum / contrastCount;
    const consistency = meanSigned / (meanAbs + 1e-9);
    contrastNorm = (meanSigned / (meanSigned + 6)) * consistency;
  }
  // Area plausibility: plateau 8%..88% of frame, tapering to 0 at the
  // 2% / 98.5% rejection bounds (frame-filling hulls score ~0).
  const areaScore = areaFrac < 0.08
    ? (areaFrac - 0.02) / 0.06
    : areaFrac > 0.88
      ? Math.max(0, (0.985 - areaFrac) / 0.105)
      : 1;
  const score = (0.55 * edgeNorm + 0.45 * contrastNorm) * areaScore * (0.7 + 0.3 * Math.sqrt(areaFrac));
  // Continuous-support fraction: share of perimeter samples whose normal
  // gradient clears a modest absolute+relative bar.
  const supportFrac = support.filter((g) => g > supportBar).length / Math.max(1, support.length);
  const minEdgeSupportFrac = Math.min(
    ...edgeSupported.map((s, e) => s / Math.max(1, edgeSamples[e])));
  const frameMargin = Math.max(4, 0.02 * Math.min(w, h));
  const frameTouchCorners = quad.filter(([x, y]) =>
    x <= frameMargin || y <= frameMargin
    || x >= w - 1 - frameMargin || y >= h - 1 - frameMargin).length;
  return {
    score, supportFrac, minEdgeSupportFrac, frameTouchCorners,
    framePerimeterFrac: frameSamples / Math.max(1, perimeterSamples),
  };
}

function sobelBorderQuad(img: VisionImage, grad: Float64Array, gMax: number): Pt[] | null {
  const { width: w, height: h } = img; const n = w * h;
  if (!(gMax > 0)) return null;
  const edgePts: Pt[] = [];
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++)
    if (grad[y * w + x] > 0.35 * gMax) edgePts.push([x, y]);
  if (edgePts.length < 16) return null;
  const stride = Math.max(1, Math.floor(edgePts.length / 20000));
  try {
    const quad = hullCorners(convexHull(edgePts.filter((_, i) => i % stride === 0)));
    // Reject frame-filling hulls (textured full-frame image, no document border).
    const area = quadAreaAbs(quad);
    return area < 0.985 * n && area > 0.02 * n ? quad : null;
  } catch { return null; }
}

export interface RectifyResult {
  verified: false; image: VisionImage; quad: Pt[]; method: string;
  homography: number[]; conditionNumber: number; reprojectionRmsePx: number;
  outputWidth: number; outputHeight: number;
}
export function rectifyVision(
  img: VisionImage, quadIn?: Pt[] | null, opts: { width?: number; height?: number } = {},
): RectifyResult {
  let quad: Pt[], method: string;
  if (quadIn) { quad = assertQuad(quadIn.map((p) => [Number(p[0]), Number(p[1])] as Pt)); method = 'explicit quad'; }
  else { const det = detectBorderQuad(img); quad = det.quad; method = `auto (${det.method}, coverage ${det.coverage})`; }
  const edge = (a: Pt, b: Pt) => Math.hypot(b[0] - a[0], b[1] - a[1]);
  const outW = Math.round(opts.width ?? Math.max(edge(quad[0], quad[1]), edge(quad[3], quad[2])));
  const outH = Math.round(opts.height ?? Math.max(edge(quad[0], quad[3]), edge(quad[1], quad[2])));
  if (outW < 2 || outH < 2 || outW > 1024 || outH > 1024) halt(`rectified size ${outW}x${outH} outside 2..1024`);
  const dst: Pt[] = [[0, 0], [outW - 1, 0], [outW - 1, outH - 1], [0, outH - 1]];
  const { H, reprojectionRmse, condition } = homographyFromPoints(quad, dst);
  if (!Number.isFinite(condition) || condition > 1e8)
    halt(`homography condition number ${condition} too large (near-degenerate quad)`);
  const image = warpPerspective(img, H, outW, outH);
  return {
    verified: false, image, quad, method,
    homography: H.map((v) => round(v, 8)),
    conditionNumber: round(condition, 3),
    reprojectionRmsePx: round(reprojectionRmse, 6),
    outputWidth: outW, outputHeight: outH,
  };
}

// ------------------------------------------------------------------ metrology
export interface MeasureSegment { label: string; from: Pt; to: Pt; lengthPx: number; lengthMm: number; lengthM: number; uncertaintyMm: number; exactMm: string | null }
export interface MeasurePolygon { label: string; points: Pt[]; areaPx2: number; areaMm2: number; areaM2: number; uncertaintyMm2: number; perimeterMm: number }
export interface MeasureAngle { label: string; at: Pt; degrees: number }
export interface MeasureResult {
  verified: false; scaleMmPerPx: number; scaleExact: string;
  reference: { from: Pt; to: Pt; lengthPx: number; lengthMm: number } | null;
  segments: MeasureSegment[]; polygons: MeasurePolygon[]; angles: MeasureAngle[];
  svg: string; uncertaintyNote: string;
}

const ratFromDecimal = (v: number): Rational => parseRational(String(v));
function exactSqrtRational(r: Rational): Rational | null {
  const isqrt = (n: bigint): bigint | null => {
    if (n < 0n) return null;
    let x = BigInt(Math.floor(Math.sqrt(Number(n))));
    while ((x + 1n) * (x + 1n) <= n) x++;
    while (x * x > n) x--;
    return x * x === n ? x : null;
  };
  const sn = isqrt(r.num), sd = isqrt(r.den);
  return sn !== null && sd !== null ? { num: sn, den: sd } : null;
}

export function measureVision(
  img: VisionImage,
  opts: {
    ref?: [Pt, Pt] | null; refMm?: number | string;
    scaleMmPerPx?: number | string;
    segments?: Array<{ label?: string; from: Pt; to: Pt }>;
    polygons?: Array<{ label?: string; points: Pt[] }>;
    angles?: Array<{ label?: string; a: Pt; at: Pt; b: Pt }>;
  },
): MeasureResult {
  let scale: number; let scaleExact: string;
  let reference: MeasureResult['reference'] = null;
  if (opts.ref) {
    const [a, b] = opts.ref;
    const refPx = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (!(refPx > 0) || !Number.isFinite(refPx)) halt('measure reference segment has zero length');
    if (opts.refMm === undefined) halt('measure with ref= needs refMm=<known mm> (or known=a4|door|tile)');
    const refMmRat = parseRational(String(opts.refMm));
    if (refMmRat.num <= 0n) halt('measure refMm must be positive');
    const refMm = Number(refMmRat.num) / Number(refMmRat.den);
    scale = refMm / refPx;
    // Exact scale when refPx^2 is a perfect-square rational.
    const dx = ratFromDecimal(b[0] - a[0]), dy = ratFromDecimal(b[1] - a[1]);
    const sq = { num: dx.num * dx.num * dy.den * dy.den + dy.num * dy.num * dx.den * dx.den, den: dx.den * dx.den * dy.den * dy.den };
    const root = exactSqrtRational({ num: sq.num, den: sq.den });
    scaleExact = root
      ? `${rationalToString(divRational(refMmRat, root))} mm/px`
      : `${rationalToString(refMmRat)}/sqrt(${rationalToString({ num: sq.num, den: sq.den })}) mm/px`;
    reference = { from: a, to: b, lengthPx: round(refPx, 3), lengthMm: refMm };
  } else if (opts.scaleMmPerPx !== undefined) {
    const r = parseRational(String(opts.scaleMmPerPx));
    if (r.num <= 0n) halt('measure scaleMmPerPx must be positive');
    scale = Number(r.num) / Number(r.den);
    scaleExact = `${rationalToString(r)} mm/px`;
  } else {
    return halt('vision.measure needs a calibrated reference (ref=x0,y0,x1,y1 refMm=2100) or scaleMmPerPx=');
  }
  if (!Number.isFinite(scale) || scale <= 0) halt('measure scale is non-finite');

  const segments: MeasureSegment[] = (opts.segments ?? []).map((s, i) => {
    const lengthPx = Math.hypot(s.to[0] - s.from[0], s.to[1] - s.from[1]);
    const lengthMm = lengthPx * scale;
    // Exact mm when both squared lengths are perfect-square rationals.
    let exactMm: string | null = null;
    if (reference) {
      const dx = ratFromDecimal(s.to[0] - s.from[0]), dy = ratFromDecimal(s.to[1] - s.from[1]);
      const sq = { num: dx.num ** 2n * dy.den ** 2n + dy.num ** 2n * dx.den ** 2n, den: dx.den ** 2n * dy.den ** 2n };
      const root = exactSqrtRational(sq);
      if (root) {
        const scaleRat = parseRational(String(opts.refMm));
        const refRoot = exactSqrtRational({
          num: ratFromDecimal(reference.to[0] - reference.from[0]).num ** 2n, den: 1n,
        });
        void refRoot;
        // scale = refMm/refPx; exact only if refPx also rational-rooted:
        const rdx = ratFromDecimal(reference.to[0] - reference.from[0]);
        const rdy = ratFromDecimal(reference.to[1] - reference.from[1]);
        const rsq = { num: rdx.num ** 2n * rdy.den ** 2n + rdy.num ** 2n * rdx.den ** 2n, den: rdx.den ** 2n * rdy.den ** 2n };
        const rroot = exactSqrtRational(rsq);
        if (rroot) exactMm = rationalToString(mulRational(divRational(scaleRat, rroot), root));
      }
    }
    const uncertaintyMm = scale * 1.0 + (reference ? lengthMm / Math.max(1, reference.lengthPx) : 0);
    return {
      label: s.label ?? `segment-${i + 1}`, from: s.from, to: s.to,
      lengthPx: round(lengthPx, 3), lengthMm: round(lengthMm, 3), lengthM: round(lengthMm / 1000, 6),
      uncertaintyMm: round(uncertaintyMm, 3), exactMm,
    };
  });
  const polygons: MeasurePolygon[] = (opts.polygons ?? []).map((p, i) => {
    if (!p.points || p.points.length < 3) halt(`measure polygon ${i + 1} needs >=3 points`);
    let area2 = 0, perimeterPx = 0;
    p.points.forEach((pt, j) => {
      const q = p.points[(j + 1) % p.points.length];
      area2 += pt[0] * q[1] - q[0] * pt[1];
      perimeterPx += Math.hypot(q[0] - pt[0], q[1] - pt[1]);
    });
    const areaPx2 = Math.abs(area2) / 2;
    const areaMm2 = areaPx2 * scale * scale;
    return {
      label: p.label ?? `polygon-${i + 1}`, points: p.points,
      areaPx2: round(areaPx2, 3), areaMm2: round(areaMm2, 3), areaM2: round(areaMm2 / 1e6, 6),
      uncertaintyMm2: round(perimeterPx * scale * scale * 0.5 + (reference ? areaMm2 * 2 / Math.max(1, reference.lengthPx) : 0), 3),
      perimeterMm: round(perimeterPx * scale, 3),
    };
  });
  const angles: MeasureAngle[] = (opts.angles ?? []).map((a, i) => {
    const v1: Pt = [a.a[0] - a.at[0], a.a[1] - a.at[1]];
    const v2: Pt = [a.b[0] - a.at[0], a.b[1] - a.at[1]];
    const n1 = Math.hypot(...v1), n2 = Math.hypot(...v2);
    if (!(n1 > 0) || !(n2 > 0)) halt(`measure angle ${i + 1} has a zero-length arm`);
    const cos = Math.max(-1, Math.min(1, (v1[0] * v2[0] + v1[1] * v2[1]) / (n1 * n2)));
    return { label: a.label ?? `angle-${i + 1}`, at: a.at, degrees: round(Math.acos(cos) * 180 / Math.PI, 3) };
  });
  if (!segments.length && !polygons.length && !angles.length)
    halt('vision.measure needs segments=, polygons=, or angles= targets');

  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${img.width}" height="${img.height}" viewBox="0 0 ${img.width} ${img.height}">`,
    `<rect x="0" y="0" width="${img.width}" height="${img.height}" fill="none" stroke="#64748b"/>`,
  ];
  if (reference) parts.push(
    `<line x1="${reference.from[0]}" y1="${reference.from[1]}" x2="${reference.to[0]}" y2="${reference.to[1]}" stroke="#16a34a" stroke-width="2"/>`,
    `<text x="${reference.from[0]}" y="${Math.max(10, reference.from[1] - 4)}" font-size="11" fill="#16a34a">ref ${reference.lengthMm} mm</text>`);
  for (const s of segments) parts.push(
    `<line x1="${s.from[0]}" y1="${s.from[1]}" x2="${s.to[0]}" y2="${s.to[1]}" stroke="#dc2626" stroke-width="2"/>`,
    `<circle cx="${s.from[0]}" cy="${s.from[1]}" r="3" fill="#dc2626"/><circle cx="${s.to[0]}" cy="${s.to[1]}" r="3" fill="#dc2626"/>`,
    `<text x="${(s.from[0] + s.to[0]) / 2}" y="${Math.max(10, (s.from[1] + s.to[1]) / 2 - 4)}" font-size="11" fill="#dc2626">${esc(s.label)} ${s.lengthMm}±${s.uncertaintyMm} mm</text>`);
  for (const p of polygons) parts.push(
    `<polygon points="${p.points.map((pt) => pt.join(',')).join(' ')}" fill="rgba(37,99,235,0.18)" stroke="#2563eb" stroke-width="2"/>`,
    `<text x="${p.points[0][0]}" y="${Math.max(10, p.points[0][1] - 4)}" font-size="11" fill="#2563eb">${esc(p.label)} ${p.areaM2} m²</text>`);
  for (const a of angles) parts.push(
    `<text x="${a.at[0] + 4}" y="${a.at[1] - 4}" font-size="11" fill="#7c3aed">${esc(a.label)} ${a.degrees}°</text>`);
  parts.push('</svg>');

  return {
    verified: false, scaleMmPerPx: round(scale, 6), scaleExact, reference,
    segments, polygons, angles, svg: parts.join('\n'),
    uncertaintyNote: '± bounds assume ±0.5px endpoint localization plus reference-length propagation; planar/single-view only, verified: false',
  };
}

// ------------------------------------------------------- corners + descriptors
export interface Corner {
  x: number; y: number; response: number; orientation: number; descriptor: Uint32Array;
  /**
   * M-LDB-style cell descriptor (general idea distilled from the AKAZE
   * literature, no third-party code): oriented 4x4 grid over the 48x48
   * patch, per cell [mean luminance (patch-centered, contrast-normalized),
   * mean gx, mean gy in the rotated patch frame] — 48 floats. Optional so
   * hand-built Corner objects stay valid; matchCorners falls back to
   * BRIEF Hamming alone when either side lacks it.
   */
  cellDescriptor?: Float32Array;
}

function grayscale(img: VisionImage): Float64Array {
  const g = new Float64Array(img.width * img.height);
  for (let i = 0; i < g.length; i++) g[i] = luminanceAt(img, i);
  return g;
}
function boxBlurF(values: Float64Array, w: number, h: number, radius: number): Float64Array {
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

const mulberry32 = (seed: number) => () => {
  seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/** Harris response (structure tensor, k=0.04) + FAST-9 segment test, NMS. */
export function detectCorners(img: VisionImage, maxCorners = 400): Array<{ x: number; y: number; response: number }> {
  const { width: w, height: h } = img;
  if (w < 16 || h < 16) halt(`align/diff image ${w}x${h} too small for corner detection (min 16x16)`);
  const g = grayscale(img);
  const ix = new Float64Array(w * h), iy = new Float64Array(w * h);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    ix[i] = (g[i + 1] - g[i - 1]) / 2;
    iy[i] = (g[i + w] - g[i - w]) / 2;
  }
  const sxx = boxBlurF(ix.map((v) => v * v), w, h, 1);
  const syy = boxBlurF(iy.map((v) => v * v), w, h, 1);
  const sxy = boxBlurF(ix.map((v, i) => v * iy[i]), w, h, 1);
  const response = new Float64Array(w * h);
  let rMax = 0;
  for (let i = 0; i < w * h; i++) {
    const det = sxx[i] * syy[i] - sxy[i] * sxy[i];
    const trace = sxx[i] + syy[i];
    response[i] = det - 0.04 * trace * trace;
    if (response[i] > rMax) rMax = response[i];
  }
  // FAST-9: 16-pixel circle, contiguous arc >=9 brighter/darker than center±t.
  const circle: Array<[number, number]> = [
    [0, -3], [1, -3], [2, -2], [3, -1], [3, 0], [3, 1], [2, 2], [1, 3],
    [0, 3], [-1, 3], [-2, 2], [-3, 1], [-3, 0], [-3, -1], [-2, -2], [-1, -3],
  ];
  const isFast = (x: number, y: number): boolean => {
    const c = g[y * w + x], t = 18;
    const vals = circle.map(([dx, dy]) => g[(y + dy) * w + x + dx]);
    for (const sign of [1, -1]) {
      let run = 0;
      for (let k = 0; k < 32; k++) {
        if (sign * (vals[k % 16] - c) > t) { run++; if (run >= 9) return true; } else run = 0;
      }
    }
    return false;
  };
  const candidates: Array<{ x: number; y: number; response: number }> = [];
  const margin = 16;
  for (let y = margin; y < h - margin; y++) for (let x = margin; x < w - margin; x++) {
    const i = y * w + x;
    if (response[i] < 0.01 * rMax) continue;
    // 5x5 non-maximum suppression on Harris response
    let isMax = true;
    for (let dy = -2; dy <= 2 && isMax; dy++) for (let dx = -2; dx <= 2; dx++) {
      if (!dx && !dy) continue;
      if (response[i + dy * w + dx] > response[i]) { isMax = false; break; }
    }
    if (!isMax) continue;
    if (!isFast(x, y) && response[i] < 0.08 * rMax) continue; // FAST confirms weaker Harris peaks
    candidates.push({ x, y, response: response[i] });
  }
  candidates.sort((a, b) => b.response - a.response);
  const kept: typeof candidates = [];
  for (const c of candidates) {
    if (kept.some((k) => Math.abs(k.x - c.x) <= 4 && Math.abs(k.y - c.y) <= 4)) continue;
    kept.push(c);
    if (kept.length >= maxCorners) break;
  }
  return kept;
}

/**
 * Orientation (intensity centroid) + steered BRIEF-256 (seeded pair table)
 * + M-LDB-style 4x4 cell descriptor. BRIEF point comparisons are brittle
 * on repetitive L-junctions (every identical corner ties); cell means of
 * luminance and of the gradient field average over 12x12 blocks, so the true
 * correspondence — same cell layout up to resampling — separates from
 * same-shape corners whose surrounding cell layout differs.
 */
export function describeCorners(img: VisionImage, corners: Array<{ x: number; y: number; response: number }>): Corner[] {
  const g = grayscale(img);
  const smooth = boxBlurF(g, img.width, img.height, 1);
  // Gradient field of the smoothed image, for cell mean gx/gy.
  const gradX = new Float64Array(img.width * img.height);
  const gradY = new Float64Array(img.width * img.height);
  for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) {
    const i = y * img.width + x;
    const xl = Math.max(0, x - 1), xr = Math.min(img.width - 1, x + 1);
    const yu = Math.max(0, y - 1), yd = Math.min(img.height - 1, y + 1);
    gradX[i] = (smooth[y * img.width + xr] - smooth[y * img.width + xl]) / (xr - xl || 1);
    gradY[i] = (smooth[yd * img.width + x] - smooth[yu * img.width + x]) / (yd - yu || 1);
  }
  // Opponent-color channels: same-shape corners of different colors must
  // not share a descriptor (luminance BRIEF alone cannot tell them apart).
  const rgRaw = new Float64Array(img.width * img.height);
  const byRaw = new Float64Array(img.width * img.height);
  for (let i = 0; i < rgRaw.length; i++) {
    rgRaw[i] = img.rgba[i * 4] - img.rgba[i * 4 + 1];
    byRaw[i] = img.rgba[i * 4 + 2] - (img.rgba[i * 4] + img.rgba[i * 4 + 1]) / 2;
  }
  const rgChan = boxBlurF(rgRaw, img.width, img.height, 1);
  const byChan = boxBlurF(byRaw, img.width, img.height, 1);
  const rand = mulberry32(0xB21EF);
  const pairs: Array<[number, number, number, number]> = [];
  const gauss = () => Math.round((rand() + rand() + rand() - 1.5) * 10); // ~N(0, 5.8) in [-15,15], ORB-scale patch
  for (let i = 0; i < 256; i++) pairs.push([gauss(), gauss(), gauss(), gauss()]);
  const sample = (channel: Float64Array, x: number, y: number) => {
    const xi = Math.max(0, Math.min(img.width - 1, Math.round(x)));
    const yi = Math.max(0, Math.min(img.height - 1, Math.round(y)));
    return channel[yi * img.width + xi];
  };
  return corners.map((c) => {
    let m10 = 0, m01 = 0;
    for (let dy = -15; dy <= 15; dy++) for (let dx = -15; dx <= 15; dx++) {
      if (dx * dx + dy * dy > 225) continue;
      const v = g[(c.y + dy) * img.width + c.x + dx];
      m10 += dx * v; m01 += dy * v;
    }
    const orientation = Math.atan2(m01, m10);
    const cos = Math.cos(orientation), sin = Math.sin(orientation);
    const descriptor = new Uint32Array(8);
    pairs.forEach(([x1, y1, x2, y2], bit) => {
      const ax = c.x + x1 * cos - y1 * sin, ay = c.y + x1 * sin + y1 * cos;
      const bx = c.x + x2 * cos - y2 * sin, by = c.y + x2 * sin + y2 * cos;
      const channel = bit < 128 ? smooth : bit < 192 ? rgChan : byChan;
      if (sample(channel, ax, ay) < sample(channel, bx, by)) descriptor[bit >> 5] |= 1 << (bit & 31);
    });
    // M-LDB-style cells: 4x4 grid over the oriented 48x48 patch (12px cells;
    // wider than the BRIEF patch so surrounding layout disambiguates
    // repetitive corners — samples clamp at the frame border).
    // Patch axes u=(cos,sin), v=(-sin,cos); gradient rotated into that frame
    // so the descriptor is orientation-normalized like the steered BRIEF.
    const cellLum = new Float64Array(16), cellGx = new Float64Array(16), cellGy = new Float64Array(16);
    const cellCount = new Float64Array(16);
    for (let dy = -24; dy < 24; dy++) for (let dx = -24; dx < 24; dx++) {
      const px = c.x + dx * cos - dy * sin, py = c.y + dx * sin + dy * cos;
      const cell = Math.min(3, Math.floor((dy + 24) / 12)) * 4 + Math.min(3, Math.floor((dx + 24) / 12));
      const gx = sample(gradX, px, py), gy = sample(gradY, px, py);
      cellLum[cell] += sample(smooth, px, py);
      cellGx[cell] += gx * cos + gy * sin;   // gradient along u
      cellGy[cell] += -gx * sin + gy * cos;  // gradient along v
      cellCount[cell]++;
    }
    for (let cell = 0; cell < 16; cell++) {
      cellLum[cell] /= cellCount[cell];
      cellGx[cell] /= cellCount[cell];
      cellGy[cell] /= cellCount[cell];
    }
    const lumMean = cellLum.reduce((s, v) => s + v, 0) / 16;
    const lumStd = Math.sqrt(cellLum.reduce((s, v) => s + (v - lumMean) ** 2, 0) / 16);
    // Contrast normalization: same layout at different contrast should match;
    // the +8 floor stops near-flat patches amplifying noise to full scale.
    const norm = lumStd + 8;
    const cellDescriptor = new Float32Array(48);
    for (let cell = 0; cell < 16; cell++) {
      cellDescriptor[cell * 3] = (cellLum[cell] - lumMean) / norm;
      cellDescriptor[cell * 3 + 1] = cellGx[cell] / norm * 2;
      cellDescriptor[cell * 3 + 2] = cellGy[cell] / norm * 2;
    }
    return { ...c, orientation, descriptor, cellDescriptor };
  });
}

/**
 * RMS distance between two cell descriptors (~0.1-0.2 for a true
 * correspondence up to resampling, ~1+ for a different cell layout).
 * Returns 0 when either side has no cell descriptor (legacy Corners).
 */
export function cellDescriptorDistance(a: Corner, b: Corner): number {
  const ca = a.cellDescriptor, cb = b.cellDescriptor;
  if (!ca || !cb || ca.length !== cb.length) return 0;
  let se = 0;
  for (let i = 0; i < ca.length; i++) se += (ca[i] - cb[i]) ** 2;
  return Math.sqrt(se / ca.length);
}

const hamming = (a: Uint32Array, b: Uint32Array): number => {
  let d = 0;
  for (let i = 0; i < 8; i++) {
    let v = (a[i] ^ b[i]) >>> 0;
    while (v) { v &= v - 1; d++; }
  }
  return d;
};

export interface CornerMatch { reference: Pt; target: Pt; distance: number }
export function matchCorners(ref: Corner[], tgt: Corner[]): CornerMatch[] {
  // Top-3 candidate hypotheses per reference corner. Repetitive corners
  // (identical L-junctions) are descriptor-ambiguous; seeded RANSAC
  // homography is the geometric verifier that selects the consensus set.
  // Distance = BRIEF Hamming + 64 * cell-descriptor RMS distance: the cell
  // term adds ~5-10 for a true correspondence and ~50+ for a same-shape
  // corner with a different surrounding layout, breaking BRIEF ties in
  // favour of the geometrically consistent candidate before RANSAC.
  // Gates are scaled up from the Hamming-only values accordingly.
  const matches: CornerMatch[] = [];
  for (const r of ref) {
    const scored = tgt
      .map((t) => ({ t, d: hamming(r.descriptor, t.descriptor) + 64 * cellDescriptorDistance(r, t) }))
      .sort((a, b) => a.d - b.d);
    const best = scored[0]?.d ?? Infinity;
    const second = scored[1]?.d ?? Infinity;
    if (best > 96 || (best > 32 && best > 0.85 * second && scored.length > 1 && second - best > 16)) continue;
    for (const { t, d } of scored.slice(0, 3)) {
      if (d > 72) break;
      matches.push({ reference: [r.x, r.y], target: [t.x, t.y], distance: round(d, 3) });
    }
  }
  return matches.sort((a, b) => a.distance - b.distance);
}

// --------------------------------------------------------------------- align
export interface AlignResult {
  verified: false; image: VisionImage; homography: number[];
  referenceCorners: number; targetCorners: number; matches: number; candidates: number;
  inliers: number; inlierRatio: number; reprojectionRmsePx: number;
  conditionNumber: number; seed: number;
}
export function alignVision(
  reference: VisionImage, target: VisionImage,
  opts: { seed?: number; thresholdPx?: number; maxIterations?: number } = {},
): AlignResult {
  const seed = Math.floor(opts.seed ?? 1337);
  const threshold = opts.thresholdPx ?? 4;
  if (!(threshold > 0)) halt('align thresholdPx must be positive');
  const refCorners = describeCorners(reference, detectCorners(reference));
  const tgtCorners = describeCorners(target, detectCorners(target));
  const matches = matchCorners(refCorners, tgtCorners);
  if (matches.length < 8)
    halt(`vision.align: only ${matches.length} BRIEF candidate matches (need >=8; images may not overlap)`);
  const rand = mulberry32(seed);
  const maxIter = Math.min(8000, Math.max(100, Math.floor(opts.maxIterations ?? 4000)));
  let bestInliers: CornerMatch[] = [];
  let bestH: Homography | null = null;
  for (let iter = 0; iter < maxIter; iter++) {
    // PROSAC-style guided sampling: candidates are distance-sorted, so
    // early iterations sample the most plausible pool, growing over time.
    const pool = Math.min(matches.length, 24 + Math.floor(iter / 8));
    const idx = new Set<number>();
    while (idx.size < 4) idx.add(Math.floor(rand() * pool));
    const sample = [...idx].map((i) => matches[i]);
    if (new Set(sample.map((m) => m.reference.join(','))).size < 4) continue;
    if (new Set(sample.map((m) => m.target.join(','))).size < 4) continue;
    let H: Homography;
    try {
      H = homographyFromPoints(sample.map((m) => m.target), sample.map((m) => m.reference)).H;
    } catch { continue; }
    const inlierByRef = new Map<string, CornerMatch>();
    for (const m of matches) {
      try {
        const q = applyHomography(H, m.target);
        if (Math.hypot(q[0] - m.reference[0], q[1] - m.reference[1]) <= threshold) {
          const key = m.reference.join(',');
          const prev = inlierByRef.get(key);
          if (!prev || m.distance < prev.distance) inlierByRef.set(key, m);
        }
      } catch { /* point at infinity: not an inlier */ }
    }
    const inliers = [...inlierByRef.values()];
    if (inliers.length > bestInliers.length) { bestInliers = inliers; bestH = H; }
    if (bestInliers.length >= 0.95 * new Set(matches.map((m) => m.reference.join(','))).size) break;
  }
  if (!bestH || bestInliers.length < 8)
    halt(`vision.align: RANSAC found only ${bestInliers.length} inliers (need >=8)`);
  // Refit on all inliers (least-squares DLT), iterating inlier selection.
  let refit = homographyFromPoints(bestInliers.map((m) => m.target), bestInliers.map((m) => m.reference));
  for (let roundI = 0; roundI < 3; roundI++) {
    const byRef = new Map<string, CornerMatch>();
    for (const m of matches) {
      try {
        const q = applyHomography(refit.H, m.target);
        if (Math.hypot(q[0] - m.reference[0], q[1] - m.reference[1]) <= threshold) {
          const key = m.reference.join(',');
          const prev = byRef.get(key);
          if (!prev || m.distance < prev.distance) byRef.set(key, m);
        }
      } catch { /* not an inlier */ }
    }
    const inl = [...byRef.values()];
    if (inl.length < 8) break;
    const next = homographyFromPoints(inl.map((m) => m.target), inl.map((m) => m.reference));
    const moved = next.H.some((v, i) => Math.abs(v - refit.H[i]) > 1e-9);
    refit = next;
    if (!moved) break;
  }
  const H = refit.H;
  const finalByRef = new Map<string, CornerMatch>();
  for (const m of matches) {
    try {
      const q = applyHomography(H, m.target);
      if (Math.hypot(q[0] - m.reference[0], q[1] - m.reference[1]) <= threshold) {
        const key = m.reference.join(',');
        const prev = finalByRef.get(key);
        if (!prev || m.distance < prev.distance) finalByRef.set(key, m);
      }
    } catch { /* not an inlier */ }
  }
  const finalInliers = [...finalByRef.values()];
  const matchedReferences = new Set(matches.map((m) => m.reference.join(','))).size;
  const image = warpPerspective(target, H, reference.width, reference.height, [0, 0, 0, 0]); // transparent = no data
  return {
    verified: false, image, homography: H.map((v) => round(v, 8)),
    referenceCorners: refCorners.length, targetCorners: tgtCorners.length,
    matches: matchedReferences, candidates: matches.length, inliers: finalInliers.length,
    inlierRatio: round(finalInliers.length / Math.max(1, matchedReferences)),
    reprojectionRmsePx: round(refit.reprojectionRmse, 4),
    conditionNumber: round(refit.condition, 3), seed,
  };
}

// ---------------------------------------------------------------------- diff
export function rgbToLab(r: number, g: number, b: number): [number, number, number] {
  const lin = (c: number) => { const s = c / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
  const R = lin(r), G = lin(g), B = lin(b);
  const X = (R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047;
  const Y = R * 0.2126 + G * 0.7152 + B * 0.0722;
  const Z = (R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883;
  const f = (t: number) => t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116;
  const fx = f(X), fy = f(Y), fz = f(Z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}
export function deltaE76(a: [number, number, number], b: [number, number, number]): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}
export function deltaE2000(lab1: [number, number, number], lab2: [number, number, number]): number {
  const [L1, a1, b1] = lab1, [L2, a2, b2] = lab2;
  const C1 = Math.hypot(a1, b1), C2 = Math.hypot(a2, b2);
  const Cbar = (C1 + C2) / 2;
  const G = 0.5 * (1 - Math.sqrt(Cbar ** 7 / (Cbar ** 7 + 25 ** 7)));
  const ap1 = a1 * (1 + G), ap2 = a2 * (1 + G);
  const Cp1 = Math.hypot(ap1, b1), Cp2 = Math.hypot(ap2, b2);
  const hp = (ap: number, b: number) => {
    if (ap === 0 && b === 0) return 0;
    const h = Math.atan2(b, ap) * 180 / Math.PI;
    return h >= 0 ? h : h + 360;
  };
  const hp1 = hp(ap1, b1), hp2 = hp(ap2, b2);
  const dLp = L2 - L1, dCp = Cp2 - Cp1;
  let dhp = 0;
  if (Cp1 * Cp2 !== 0) {
    dhp = hp2 - hp1;
    if (dhp > 180) dhp -= 360; else if (dhp < -180) dhp += 360;
  }
  const dHp = 2 * Math.sqrt(Cp1 * Cp2) * Math.sin(dhp * Math.PI / 360);
  const Lbar = (L1 + L2) / 2, CpBar = (Cp1 + Cp2) / 2;
  let hpBar: number;
  if (Cp1 * Cp2 === 0) hpBar = hp1 + hp2;
  else if (Math.abs(hp1 - hp2) <= 180) hpBar = (hp1 + hp2) / 2;
  else hpBar = (hp1 + hp2 + (hp1 + hp2 < 360 ? 360 : -360)) / 2;
  const T = 1 - 0.17 * Math.cos((hpBar - 30) * Math.PI / 180)
    + 0.24 * Math.cos(2 * hpBar * Math.PI / 180)
    + 0.32 * Math.cos((3 * hpBar + 6) * Math.PI / 180)
    - 0.20 * Math.cos((4 * hpBar - 63) * Math.PI / 180);
  const dTheta = 30 * Math.exp(-(((hpBar - 275) / 25) ** 2));
  const Rc = 2 * Math.sqrt(CpBar ** 7 / (CpBar ** 7 + 25 ** 7));
  const Sl = 1 + 0.015 * (Lbar - 50) ** 2 / Math.sqrt(20 + (Lbar - 50) ** 2);
  const Sc = 1 + 0.045 * CpBar;
  const Sh = 1 + 0.015 * CpBar * T;
  const Rt = -Math.sin(2 * dTheta * Math.PI / 180) * Rc;
  return Math.sqrt(
    (dLp / Sl) ** 2 + (dCp / Sc) ** 2 + (dHp / Sh) ** 2
    + Rt * (dCp / Sc) * (dHp / Sh),
  );
}

function psnrLocal(a: VisionImage, b: VisionImage): number {
  let mse = 0, count = 0; const n = a.width * a.height;
  for (let i = 0; i < n; i++) {
    if (b.rgba[i * 4 + 3] < 128) continue;
    count++;
    for (let c = 0; c < 4; c++) { const d = a.rgba[i * 4 + c] - b.rgba[i * 4 + c]; mse += d * d; }
  }
  mse /= Math.max(1, count * 4);
  return mse === 0 ? Infinity : 10 * Math.log10((255 * 255) / mse);
}
/**
 * Local SSIM: mean of the per-pixel SSIM map under an 11x11 Gaussian
 * window (sigma 1.5, separable convolution), the standard formulation —
 * a small local defect drops only its neighbourhood's windows instead of
 * being averaged away (or, conversely, one global mean/variance shift
 * dominating the whole score). Valid mask alpha>=128 (warp no-data is
 * excluded via weight-renormalized convolutions, so windows overlapping
 * the no-data border use their valid part only). Images whose smaller
 * side exceeds 256px are box-downsampled first by
 * round(min(w,h)/256), keeping the window scale roughly constant.
 * Identity is exactly 1.
 */
function ssimLocal(a: VisionImage, b: VisionImage): number {
  const { width: w0, height: h0 } = a;
  const factor = Math.min(w0, h0) > 256 ? Math.max(1, Math.round(Math.min(w0, h0) / 256)) : 1;
  const w = Math.floor(w0 / factor), h = Math.floor(h0 / factor);
  if (w < 1 || h < 1) return 1;
  const n = w * h;
  const la = new Float64Array(n), lb = new Float64Array(n), valid = new Float64Array(n);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let sa = 0, sb = 0, sv = 0, count = 0;
    for (let dy = 0; dy < factor; dy++) for (let dx = 0; dx < factor; dx++) {
      const i = (y * factor + dy) * w0 + x * factor + dx;
      count++;
      if (b.rgba[i * 4 + 3] < 128) continue;
      sa += luminanceAt(a, i); sb += luminanceAt(b, i); sv++;
    }
    const o = y * w + x;
    // Valid when at least half the source block has data.
    valid[o] = sv * 2 >= count && sv > 0 ? 1 : 0;
    la[o] = sv ? sa / sv : 0;
    lb[o] = sv ? sb / sv : 0;
  }
  if (!valid.some((v) => v > 0)) return 1; // no overlapping data; as before
  // 11-tap Gaussian kernel, sigma 1.5.
  const kernel = new Float64Array(11);
  let kSum = 0;
  for (let i = 0; i < 11; i++) { kernel[i] = Math.exp(-((i - 5) ** 2) / (2 * 1.5 ** 2)); kSum += kernel[i]; }
  for (let i = 0; i < 11; i++) kernel[i] /= kSum;
  const convolve = (src: Float64Array): Float64Array => {
    const tmp = new Float64Array(n), out = new Float64Array(n);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let s = 0;
      for (let k = -5; k <= 5; k++) {
        const xx = Math.max(0, Math.min(w - 1, x + k)); // replicate border
        s += kernel[k + 5] * src[y * w + xx];
      }
      tmp[y * w + x] = s;
    }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let s = 0;
      for (let k = -5; k <= 5; k++) {
        const yy = Math.max(0, Math.min(h - 1, y + k));
        s += kernel[k + 5] * tmp[yy * w + x];
      }
      out[y * w + x] = s;
    }
    return out;
  };
  const masked = (f: (i: number) => number): Float64Array => {
    const src = new Float64Array(n);
    for (let i = 0; i < n; i++) src[i] = valid[i] ? f(i) : 0;
    return convolve(src);
  };
  const weight = convolve(valid);
  const muA = masked((i) => la[i]), muB = masked((i) => lb[i]);
  const muA2 = masked((i) => la[i] * la[i]), muB2 = masked((i) => lb[i] * lb[i]);
  const muAB = masked((i) => la[i] * lb[i]);
  const c1 = (0.01 * 255) ** 2, c2 = (0.03 * 255) ** 2;
  let total = 0, count = 0;
  for (let i = 0; i < n; i++) {
    if (!valid[i] || weight[i] < 1e-9) continue;
    const ma = muA[i] / weight[i], mb = muB[i] / weight[i];
    const va = Math.max(0, muA2[i] / weight[i] - ma * ma);
    const vb = Math.max(0, muB2[i] / weight[i] - mb * mb);
    const cov = muAB[i] / weight[i] - ma * mb;
    total += ((2 * ma * mb + c1) * (2 * cov + c2)) / ((ma * ma + mb * mb + c1) * (va + vb + c2));
    count++;
  }
  return count ? total / count : 1;
}

export interface ChangedRegion {
  x: number; y: number; w: number; h: number; areaPx: number;
  centroid: [number, number]; meanDeltaE2000: number; maxDeltaE2000: number;
}
export interface DiffResult {
  verified: false; width: number; height: number; thresholdDeltaE: number;
  meanDeltaE76: number; meanDeltaE2000: number; maxDeltaE2000: number;
  changedFraction: number; noDataFraction: number; regions: ChangedRegion[];
  psnrDb: number; ssim: number; heatmap: VisionImage;
  alignment: Omit<AlignResult, 'image'> | null;
}
export function diffVision(
  reference: VisionImage, targetIn: VisionImage,
  opts: { thresholdDeltaE?: number; align?: boolean; seed?: number; minRegionPx?: number } = {},
): DiffResult {
  const threshold = opts.thresholdDeltaE ?? 10;
  if (!(threshold > 0)) halt('diff thresholdDeltaE must be positive');
  let target = targetIn;
  let alignment: DiffResult['alignment'] = null;
  if (opts.align || target.width !== reference.width || target.height !== reference.height) {
    const aligned = alignVision(reference, target, { seed: opts.seed });
    target = aligned.image;
    const { image: _image, ...rest } = aligned;
    alignment = rest;
  }
  const { width: w, height: h } = reference; const n = w * h;
  // No-data mask: alpha<128 warp borders, plus border-connected pure-black
  // fill (rotation/warp padding baked in with alpha 255) where the
  // reference is not itself near-black. Real-photo diff reported frame
  // strips as changed regions; padding is absence of data, not change.
  const noData = new Uint8Array(n);
  {
    const isFill = (i: number) =>
      target.rgba[i * 4] <= 3 && target.rgba[i * 4 + 1] <= 3 && target.rgba[i * 4 + 2] <= 3
      && (reference.rgba[i * 4] > 12 || reference.rgba[i * 4 + 1] > 12 || reference.rgba[i * 4 + 2] > 12);
    const stack: number[] = [];
    const seed = (i: number) => { if (!noData[i] && isFill(i)) { noData[i] = 1; stack.push(i); } };
    for (let x = 0; x < w; x++) { seed(x); seed((h - 1) * w + x); }
    for (let y = 0; y < h; y++) { seed(y * w); seed(y * w + w - 1); }
    while (stack.length) {
      const i = stack.pop() as number;
      const x = i % w, y = Math.floor(i / w);
      if (x > 0) seed(i - 1);
      if (x < w - 1) seed(i + 1);
      if (y > 0) seed(i - w);
      if (y < h - 1) seed(i + w);
    }
  }
  let noDataCount = 0;
  for (let i = 0; i < n; i++) if (noData[i] || target.rgba[i * 4 + 3] < 128) noDataCount++;
  const dE = new Float64Array(n);
  let sum76 = 0, sum00 = 0, max00 = 0, changed = 0;
  const mask = new Uint8Array(n);
  let valid = 0;
  for (let i = 0; i < n; i++) {
    if (noData[i] || target.rgba[i * 4 + 3] < 128) continue; // no-data border, not a change
    valid++;
    const labA = rgbToLab(reference.rgba[i * 4], reference.rgba[i * 4 + 1], reference.rgba[i * 4 + 2]);
    const labB = rgbToLab(target.rgba[i * 4], target.rgba[i * 4 + 1], target.rgba[i * 4 + 2]);
    const e76 = deltaE76(labA, labB), e00 = deltaE2000(labA, labB);
    dE[i] = e00; sum76 += e76; sum00 += e00; if (e00 > max00) max00 = e00;
    if (e00 > threshold) { mask[i] = 1; changed++; }
  }
  // Connected components (8-connectivity) over changed mask.
  const minRegion = Math.max(1, Math.floor(opts.minRegionPx ?? 8));
  const seen = new Uint8Array(n);
  const regions: ChangedRegion[] = [];
  for (let start = 0; start < n; start++) {
    if (!mask[start] || seen[start]) continue;
    const stack = [start]; seen[start] = 1;
    let minX = w, minY = h, maxX = 0, maxY = 0, area = 0, cx = 0, cy = 0, sumE = 0, maxE = 0;
    while (stack.length) {
      const i = stack.pop() as number;
      const x = i % w, y = Math.floor(i / w);
      area++; cx += x; cy += y; sumE += dE[i]; if (dE[i] > maxE) maxE = dE[i];
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minY = Math.min(minY, y); maxY = Math.max(maxY, y);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const j = ny * w + nx;
        if (mask[j] && !seen[j]) { seen[j] = 1; stack.push(j); }
      }
    }
    if (area >= minRegion) regions.push({
      x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1, areaPx: area,
      centroid: [round(cx / area, 2), round(cy / area, 2)],
      meanDeltaE2000: round(sumE / area, 3), maxDeltaE2000: round(maxE, 3),
    });
  }
  regions.sort((a, b) => b.areaPx - a.areaPx);
  // Heatmap: dim grayscale reference + hot overlay scaled by ΔE00.
  const heat = new Array(n * 4);
  for (let i = 0; i < n; i++) {
    const gray = Math.round(luminanceAt(reference, i) * 0.45);
    const t = Math.min(1, dE[i] / 50);
    heat[i * 4] = clamp255(gray + t * (255 - gray));
    heat[i * 4 + 1] = clamp255(gray * (1 - t) + Math.max(0, t - 0.5) * 2 * 200 * (mask[i] ? 1 : 0.4));
    heat[i * 4 + 2] = clamp255(gray * (1 - t));
    heat[i * 4 + 3] = 255;
  }
  return {
    verified: false, width: w, height: h, thresholdDeltaE: threshold,
    meanDeltaE76: round(sum76 / Math.max(1, valid), 4), meanDeltaE2000: round(sum00 / Math.max(1, valid), 4),
    maxDeltaE2000: round(max00, 3), changedFraction: round(changed / Math.max(1, valid)),
    noDataFraction: round(noDataCount / Math.max(1, n)),
    regions: regions.slice(0, 64),
    psnrDb: round(psnrLocal(reference, target), 3), ssim: round(ssimLocal(reference, target), 4),
    heatmap: { width: w, height: h, rgba: heat }, alignment,
  };
}
