/**
 * Mīzān Clean-Room Line Vision (`vision.lines`) — EDLine-style edge drawing
 * + probabilistic Hough with RANSAC refinement, written from general math.
 *
 * No third-party code (in particular no AGPL LSD/ELSDc code), no neural
 * weights, no GPU/WebGL, no Math.random (seeded mulberry32 only).
 *
 * Pipeline:
 *  1. Color gradient field: per-channel Sobel + Di Zenzo structure tensor,
 *     so isoluminant color borders (invisible to luminance Sobel) still fire.
 *  2. Edge drawing: gradient-direction non-maximum suppression, anchor
 *     pixels (local magnitude maxima), smart routing that walks the tangent
 *     direction choosing the strongest direction-consistent neighbour,
 *     producing 8-connected edge chains.
 *  3. Least-squares validation: each chain is recursively split at its
 *     maximum deviation from a total-least-squares (PCA) line fit until
 *     every piece is straight within tolerance; pieces are validated by
 *     support ratio, RMS deviation and mean gradient.
 *  4. Probabilistic Hough: seeded sampling of edge pixels votes in a
 *     (theta, rho) accumulator constrained by gradient orientation; peaks
 *     are refined by iterative RANSAC-style inlier regathering + TLS refit
 *     and split at projection gaps. This recovers lines whose chains were
 *     fragmented by noise or crossings.
 *  5. Merge: duplicate segments (same angle/rho, overlapping projection)
 *     collapse, keeping provenance (`edline` | `hough` | `both`).
 *
 * Heuristic vision is never formally proven: verified:false always, with
 * quantitative support/RMS per segment.
 */
import type { VisionImage } from './craftVision';

export class CraftVisionLinesHalt extends Error {
  readonly halt = true;
  constructor(m: string) { super(m); this.name = 'CraftVisionLinesHalt'; }
}
const halt = (m: string): never => { throw new CraftVisionLinesHalt(m); };
const round = (v: number, p = 4) => Math.round(v * 10 ** p) / 10 ** p;

export interface LineSegment {
  x1: number; y1: number; x2: number; y2: number;
  length: number; angleDeg: number;
  /** Fraction of the segment span backed by edge pixels within 1.5px. */
  support: number;
  /** RMS perpendicular deviation of supporting edge pixels, px. */
  rmsPx: number;
  meanGradient: number;
  score: number;
  method: 'edline' | 'hough' | 'both';
}

export interface DetectLinesOptions {
  minLength?: number;
  /** Absolute color-gradient magnitude threshold; 0/undefined = adaptive. */
  threshold?: number;
  maxLines?: number;
  seed?: number;
  /** Straightness tolerance for chain splitting, px. */
  tolerancePx?: number;
}

export interface DetectLinesResult {
  verified: false;
  width: number; height: number;
  lines: LineSegment[];
  count: number;
  edgePixels: number;
  chains: number;
  chainSegments: number;
  houghPeaks: number;
  houghSegments: number;
  thresholdUsed: number;
  svg: string;
}

type Pt = [number, number];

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

interface GradientField {
  mag: Float64Array;
  /** Gradient (normal) orientation, radians in [0, PI). */
  normal: Float64Array;
}

/** Di Zenzo color gradient: structure tensor over RGB Sobel derivatives. */
export function colorGradientField(img: VisionImage): GradientField {
  const { width: w, height: h, rgba } = img;
  const mag = new Float64Array(w * h);
  const normal = new Float64Array(w * h);
  const at = (x: number, y: number, c: number) => rgba[(y * w + x) * 4 + c];
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    let gxx = 0, gyy = 0, gxy = 0;
    for (let c = 0; c < 3; c++) {
      const gx = (-at(x - 1, y - 1, c) - 2 * at(x - 1, y, c) - at(x - 1, y + 1, c)
        + at(x + 1, y - 1, c) + 2 * at(x + 1, y, c) + at(x + 1, y + 1, c)) / 4;
      const gy = (-at(x - 1, y - 1, c) - 2 * at(x, y - 1, c) - at(x + 1, y - 1, c)
        + at(x - 1, y + 1, c) + 2 * at(x, y + 1, c) + at(x + 1, y + 1, c)) / 4;
      gxx += gx * gx; gyy += gy * gy; gxy += gx * gy;
    }
    const trace = gxx + gyy;
    const disc = Math.sqrt(Math.max(0, (gxx - gyy) ** 2 + 4 * gxy * gxy));
    const i = y * w + x;
    mag[i] = Math.sqrt(Math.max(0, (trace + disc) / 2));
    let theta = 0.5 * Math.atan2(2 * gxy, gxx - gyy);
    if (theta < 0) theta += Math.PI;
    normal[i] = theta;
  }
  return { mag, normal };
}

interface TlsFit { cx: number; cy: number; dx: number; dy: number; rms: number; maxDev: number; maxIdx: number; tMin: number; tMax: number }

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
  // Principal axis is the larger-eigenvalue direction; atan2 form can give
  // the minor axis when sxx<syy, so verify variance along (dx,dy).
  const varAlong = sxx * dx * dx + 2 * sxy * dx * dy + syy * dy * dy;
  const varPerp = sxx * dy * dy - 2 * sxy * dx * dy + syy * dx * dx;
  if (varPerp > varAlong) { const t = dx; dx = -dy; dy = t; }
  let sumSq = 0, maxDev = 0, maxIdx = 0, tMin = Infinity, tMax = -Infinity;
  pts.forEach((p, i) => {
    const rx = p[0] - cx, ry = p[1] - cy;
    const dev = Math.abs(-rx * dy + ry * dx);
    const t = rx * dx + ry * dy;
    sumSq += dev * dev;
    if (dev > maxDev) { maxDev = dev; maxIdx = i; }
    if (t < tMin) tMin = t;
    if (t > tMax) tMax = t;
  });
  return { cx, cy, dx, dy, rms: Math.sqrt(sumSq / n), maxDev, maxIdx, tMin, tMax };
}

function segmentFromFit(fit: TlsFit, pts: Pt[], mag: Float64Array, w: number, method: LineSegment['method']): LineSegment {
  const x1 = fit.cx + fit.dx * fit.tMin, y1 = fit.cy + fit.dy * fit.tMin;
  const x2 = fit.cx + fit.dx * fit.tMax, y2 = fit.cy + fit.dy * fit.tMax;
  const length = fit.tMax - fit.tMin;
  let magSum = 0;
  for (const p of pts) magSum += mag[Math.round(p[1]) * w + Math.round(p[0])] ?? 0;
  const meanGradient = pts.length ? magSum / pts.length : 0;
  const support = length > 0 ? Math.min(1, pts.length / (length + 1)) : 0;
  let angleDeg = Math.atan2(y2 - y1, x2 - x1) * 180 / Math.PI;
  if (angleDeg < 0) angleDeg += 180;
  if (angleDeg >= 179.995) angleDeg -= 180; // canonical [0,180): 180.00 == 0
  const score = length * support * (meanGradient / (meanGradient + 40)) / (1 + fit.rms);
  return {
    x1: round(x1, 2), y1: round(y1, 2), x2: round(x2, 2), y2: round(y2, 2),
    length: round(length, 2), angleDeg: round(angleDeg, 2),
    support: round(support, 3), rmsPx: round(fit.rms, 3),
    meanGradient: round(meanGradient, 2), score: round(score, 3), method,
  };
}

/** Recursive chain splitting at max TLS deviation (EDLine validation). */
function splitChain(pts: Pt[], tol: number, minLength: number, out: Pt[][]): void {
  if (pts.length < 4) return;
  const fit = tlsFit(pts);
  const span = fit.tMax - fit.tMin;
  if (fit.maxDev <= tol || pts.length < 8) {
    if (span >= minLength) out.push(pts);
    return;
  }
  const k = Math.max(2, Math.min(pts.length - 3, fit.maxIdx));
  splitChain(pts.slice(0, k + 1), tol, minLength, out);
  splitChain(pts.slice(k), tol, minLength, out);
}

export function detectLines(img: VisionImage, opts: DetectLinesOptions = {}): DetectLinesResult {
  const { width: w, height: h } = img;
  if (!(w >= 8 && h >= 8)) halt(`vision.lines: image ${w}x${h} too small (min 8x8)`);
  const minLength = opts.minLength ?? Math.max(16, Math.round(0.12 * Math.min(w, h)));
  if (!Number.isFinite(minLength) || minLength < 4 || minLength > Math.hypot(w, h))
    halt(`vision.lines minLength=${opts.minLength} invalid (4..${Math.round(Math.hypot(w, h))})`);
  const maxLines = opts.maxLines ?? 64;
  if (!Number.isFinite(maxLines) || maxLines < 1 || maxLines > 512)
    halt(`vision.lines maxLines=${opts.maxLines} invalid (1..512)`);
  const tol = opts.tolerancePx ?? 1.6;
  if (!Number.isFinite(tol) || tol <= 0 || tol > 8) halt(`vision.lines tolerancePx=${opts.tolerancePx} invalid (0..8]`);
  if (opts.threshold !== undefined && (!Number.isFinite(opts.threshold) || opts.threshold < 0))
    halt(`vision.lines threshold=${opts.threshold} invalid (>= 0, 0 = adaptive)`);

  const { mag, normal } = colorGradientField(img);
  const n = w * h;

  // Adaptive threshold: a fraction of the strong-edge magnitude, floored so
  // sensor-like noise (gradient ~10-15) does not flood the edge map.
  let threshold = opts.threshold && opts.threshold > 0 ? opts.threshold : 0;
  if (!threshold) {
    const sorted = Float64Array.from(mag).sort();
    const p995 = sorted[Math.min(n - 1, Math.floor(0.995 * n))];
    threshold = Math.max(14, Math.min(70, 0.22 * p995));
  }

  // Non-maximum suppression along the gradient (normal) direction,
  // quantized to 4 axes — thins step edges to ~1px ridges.
  const edge = new Uint8Array(n);
  const edgePts: Pt[] = [];
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    if (mag[i] < threshold) continue;
    const sector = Math.round(normal[i] / (Math.PI / 4)) % 4;
    const [ox, oy] = sector === 0 ? [1, 0] : sector === 1 ? [1, 1] : sector === 2 ? [0, 1] : [-1, 1];
    if (mag[i] >= mag[i + oy * w + ox] && mag[i] >= mag[i - oy * w - ox]) {
      edge[i] = 1;
      edgePts.push([x, y]);
    }
  }

  // --- Edge drawing: anchors + smart routing into chains -----------------
  const visited = new Uint8Array(n);
  const chains: Pt[][] = [];
  const walk = (sx: number, sy: number, dirSign: number): Pt[] => {
    const pts: Pt[] = [];
    let x = sx, y = sy;
    // Tangent = normal rotated 90 degrees.
    let tx = -Math.sin(normal[sy * w + sx]) * dirSign;
    let ty = Math.cos(normal[sy * w + sx]) * dirSign;
    for (;;) {
      let bestX = -1, bestY = -1, bestScore = 0;
      for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
        if (!ox && !oy) continue;
        const nx = x + ox, ny = y + oy;
        if (nx < 1 || ny < 1 || nx >= w - 1 || ny >= h - 1) continue;
        const ni = ny * w + nx;
        if (!edge[ni] || visited[ni]) continue;
        const stepLen = Math.hypot(ox, oy);
        const cos = (ox * tx + oy * ty) / stepLen;
        if (cos < 0.5) continue; // direction continuity (< 60 deg turn)
        const score = mag[ni] * cos * cos;
        if (score > bestScore) { bestScore = score; bestX = nx; bestY = ny; }
      }
      if (bestX < 0) break;
      const stepLen = Math.hypot(bestX - x, bestY - y);
      tx = 0.65 * tx + 0.35 * (bestX - x) / stepLen;
      ty = 0.65 * ty + 0.35 * (bestY - y) / stepLen;
      const tl = Math.hypot(tx, ty) || 1; tx /= tl; ty /= tl;
      x = bestX; y = bestY;
      visited[y * w + x] = 1;
      pts.push([x, y]);
    }
    return pts;
  };
  // Anchors first: strong local maxima on a coarse scan grid (ED anchors).
  const anchorThr = threshold * 1.4;
  const tryChain = (x: number, y: number) => {
    const i = y * w + x;
    if (!edge[i] || visited[i]) return;
    visited[i] = 1;
    const back = walk(x, y, -1).reverse();
    const fwd = walk(x, y, 1);
    const chain = [...back, [x, y] as Pt, ...fwd];
    if (chain.length >= 4) chains.push(chain);
  };
  for (let y = 2; y < h - 2; y += 2) for (let x = 2; x < w - 2; x += 2) {
    const i = y * w + x;
    if (mag[i] < anchorThr || !edge[i] || visited[i]) continue;
    let isMax = true;
    for (let oy = -1; oy <= 1 && isMax; oy++) for (let ox = -1; ox <= 1; ox++)
      if (mag[i + oy * w + ox] > mag[i]) { isMax = false; break; }
    if (isMax) tryChain(x, y);
  }
  // Remaining edge pixels (weak/broken ridges the anchors missed).
  for (const [x, y] of edgePts) tryChain(x, y);

  const chainPieces: Pt[][] = [];
  for (const chain of chains) splitChain(chain, tol, minLength, chainPieces);
  const edSegments = chainPieces
    .map((pts) => segmentFromFit(tlsFit(pts), pts, mag, w, 'edline'))
    .filter((s) => s.support >= 0.45 && s.rmsPx <= Math.max(1.2, tol));

  // --- Probabilistic Hough + RANSAC refinement -----------------------------
  const rand = mulberry32(opts.seed ?? 1337);
  const thetaBins = 180;
  const diag = Math.ceil(Math.hypot(w, h));
  const rhoBins = 2 * diag + 1;
  const acc = new Float64Array(thetaBins * rhoBins);
  const sampleCount = Math.min(edgePts.length, 6000);
  const order = edgePts.map((_, i) => i);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  for (let s = 0; s < sampleCount; s++) {
    const [x, y] = edgePts[order[s]];
    const normalDeg = normal[y * w + x] * 180 / Math.PI;
    // Vote only near the measured gradient normal (orientation-constrained).
    for (let d = -2; d <= 2; d++) {
      const tb = ((Math.round(normalDeg) + d) % thetaBins + thetaBins) % thetaBins;
      const theta = tb * Math.PI / 180;
      const rho = x * Math.cos(theta) + y * Math.sin(theta);
      const rb = Math.round(rho) + diag;
      if (rb >= 0 && rb < rhoBins) acc[tb * rhoBins + rb] += 1 - Math.abs(d) * 0.18;
    }
  }
  const minVotes = Math.max(10, minLength * 0.55) * (sampleCount / Math.max(1, edgePts.length));
  interface Peak { tb: number; rb: number; votes: number }
  const peaks: Peak[] = [];
  const bins: Peak[] = [];
  for (let tb = 0; tb < thetaBins; tb++) for (let rb = 0; rb < rhoBins; rb++) {
    const v = acc[tb * rhoBins + rb];
    if (v >= minVotes) bins.push({ tb, rb, votes: v });
  }
  bins.sort((a, b) => b.votes - a.votes);
  for (const bin of bins) {
    if (peaks.length >= 28) break;
    const suppressed = peaks.some((p) => {
      const dt = Math.min(Math.abs(p.tb - bin.tb), thetaBins - Math.abs(p.tb - bin.tb));
      return dt <= 3 && Math.abs(p.rb - bin.rb) <= 3;
    });
    if (!suppressed) peaks.push(bin);
  }

  const houghSegments: LineSegment[] = [];
  for (const peak of peaks) {
    const theta = peak.tb * Math.PI / 180;
    let nx = Math.cos(theta), ny = Math.sin(theta);
    let rho = peak.rb - diag;
    let inliers: Pt[] = [];
    // RANSAC refinement: regather inliers, TLS refit, repeat.
    for (let iter = 0; iter < 4; iter++) {
      inliers = edgePts.filter(([x, y]) => {
        if (Math.abs(x * nx + y * ny - rho) > 1.6) return false;
        let dAng = Math.abs(normal[y * w + x] - Math.atan2(ny, nx));
        dAng = Math.min(dAng, Math.PI - dAng);
        return dAng < 0.14; // gradient normal agrees within ~8 deg
      });
      if (inliers.length < 6) break;
      const fit = tlsFit(inliers);
      nx = -fit.dy; ny = fit.dx;
      rho = fit.cx * nx + fit.cy * ny;
      if (iter === 3) {
        // Split inliers into runs along the line at projection gaps.
        const dx = fit.dx, dy = fit.dy;
        const projected = inliers
          .map((p) => ({ p, t: (p[0] - fit.cx) * dx + (p[1] - fit.cy) * dy }))
          .sort((a, b) => a.t - b.t);
        let run: Pt[] = [projected[0].p];
        let prevT = projected[0].t;
        const flush = () => {
          if (run.length >= 6) {
            const runFit = tlsFit(run);
            if (runFit.tMax - runFit.tMin >= minLength && runFit.rms <= 1.4)
              houghSegments.push(segmentFromFit(runFit, run, mag, w, 'hough'));
          }
          run = [];
        };
        for (let i = 1; i < projected.length; i++) {
          if (projected[i].t - prevT > 9) flush();
          run.push(projected[i].p);
          prevT = projected[i].t;
        }
        flush();
      }
    }
  }

  // --- Merge duplicates across methods ------------------------------------
  // Perpendicular distance from seg's midpoint to kept's infinite line.
  // (rho comparison breaks at the 180°/0° angle wrap: 179.9° vs 0.03°
  // are the same line but their rhos have opposite signs, so identical
  // EDLine/Hough segments never merged on real photos.)
  const perpDist = (kept: LineSegment, seg: LineSegment) => {
    const theta = kept.angleDeg * Math.PI / 180;
    const nx = -Math.sin(theta), ny = Math.cos(theta);
    const mx = (seg.x1 + seg.x2) / 2 - (kept.x1 + kept.x2) / 2;
    const my = (seg.y1 + seg.y2) / 2 - (kept.y1 + kept.y2) / 2;
    return Math.abs(mx * nx + my * ny);
  };
  const projRange = (s: LineSegment, dx: number, dy: number): [number, number] => {
    const a = s.x1 * dx + s.y1 * dy, b = s.x2 * dx + s.y2 * dy;
    return a < b ? [a, b] : [b, a];
  };
  const all = [...edSegments, ...houghSegments].sort((a, b) => b.score - a.score);
  const merged: LineSegment[] = [];
  for (const seg of all) {
    let duplicate: LineSegment | null = null;
    for (const kept of merged) {
      let dAng = Math.abs(kept.angleDeg - seg.angleDeg);
      dAng = Math.min(dAng, 180 - dAng);
      if (dAng > 2.5 || perpDist(kept, seg) > 3) continue;
      const theta = kept.angleDeg * Math.PI / 180;
      const [a0, a1] = projRange(kept, Math.cos(theta), Math.sin(theta));
      const [b0, b1] = projRange(seg, Math.cos(theta), Math.sin(theta));
      const overlap = Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));
      if (overlap > 0.55 * Math.min(kept.length, seg.length)) { duplicate = kept; break; }
    }
    if (duplicate) {
      if (duplicate.method !== seg.method) duplicate.method = 'both';
      // Extend endpoints to the union span along the kept direction.
      const theta = duplicate.angleDeg * Math.PI / 180;
      const dx = Math.cos(theta), dy = Math.sin(theta);
      const [a0, a1] = projRange(duplicate, dx, dy);
      const [b0, b1] = projRange(seg, dx, dy);
      const midX = (duplicate.x1 + duplicate.x2) / 2, midY = (duplicate.y1 + duplicate.y2) / 2;
      const midT = midX * dx + midY * dy;
      const lo = Math.min(a0, b0), hi = Math.max(a1, b1);
      duplicate.x1 = round(midX + dx * (lo - midT), 2);
      duplicate.y1 = round(midY + dy * (lo - midT), 2);
      duplicate.x2 = round(midX + dx * (hi - midT), 2);
      duplicate.y2 = round(midY + dy * (hi - midT), 2);
      duplicate.length = round(hi - lo, 2);
    } else {
      merged.push({ ...seg });
    }
    if (merged.length >= maxLines * 2) break;
  }
  const lines = merged.sort((a, b) => b.score - a.score).slice(0, maxLines);

  const svg = linesToSvg(img, lines);
  return {
    verified: false, width: w, height: h, lines, count: lines.length,
    edgePixels: edgePts.length, chains: chains.length,
    chainSegments: edSegments.length, houghPeaks: peaks.length,
    houghSegments: houghSegments.length,
    thresholdUsed: round(threshold, 2), svg,
  };
}

export function linesToSvg(img: VisionImage, lines: LineSegment[]): string {
  const body = lines.map((s, i) =>
    `<line x1="${s.x1}" y1="${s.y1}" x2="${s.x2}" y2="${s.y2}" stroke="${i % 2 ? '#f59e0b' : '#2563eb'}" stroke-width="1.5"/>` +
    `<circle cx="${s.x1}" cy="${s.y1}" r="2" fill="#dc2626"/><circle cx="${s.x2}" cy="${s.y2}" r="2" fill="#dc2626"/>`,
  ).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${img.width}" height="${img.height}" viewBox="0 0 ${img.width} ${img.height}">` +
    `<rect width="${img.width}" height="${img.height}" fill="#ffffff"/>${body}</svg>`;
}

/**
 * Four dominant lines -> document quad: two roughly-parallel pairs, pairs
 * roughly perpendicular, convex intersections, plausible frame coverage.
 * Returns corners ordered TL,TR,BR,BL or null.
 */
export function quadFromLines(lines: LineSegment[], w: number, h: number): Pt[] | null {
  const pool = lines.filter((s) => s.length >= 0.3 * Math.min(w, h)).slice(0, 14);
  if (pool.length < 4) return null;
  const lineEq = (s: LineSegment) => {
    const theta = s.angleDeg * Math.PI / 180;
    const dx = Math.cos(theta), dy = Math.sin(theta);
    return { dx, dy, nx: -dy, ny: dx, rho: -dy * s.x1 + dx * s.y1, seg: s };
  };
  type Eq = ReturnType<typeof lineEq>;
  const intersect = (a: Eq, b: Eq): Pt | null => {
    const det = a.nx * b.ny - b.nx * a.ny;
    if (Math.abs(det) < 0.2) return null;
    return [(a.rho * b.ny - b.rho * a.ny) / det, (a.nx * b.rho - b.nx * a.rho) / det];
  };
  const angDiff = (a: LineSegment, b: LineSegment) => {
    const d = Math.abs(a.angleDeg - b.angleDeg);
    return Math.min(d, 180 - d);
  };
  let best: { quad: Pt[]; score: number } | null = null;
  for (let i = 0; i < pool.length; i++) for (let j = i + 1; j < pool.length; j++)
    for (let k = j + 1; k < pool.length; k++) for (let l = k + 1; l < pool.length; l++) {
      const quad4 = [pool[i], pool[j], pool[k], pool[l]];
      const pairings: Array<[[number, number], [number, number]]> = [
        [[0, 1], [2, 3]], [[0, 2], [1, 3]], [[0, 3], [1, 2]],
      ];
      for (const [[a, b], [c, d]] of pairings) {
        if (angDiff(quad4[a], quad4[b]) > 18 || angDiff(quad4[c], quad4[d]) > 18) continue;
        const cross = angDiff(quad4[a], quad4[c]);
        if (cross < 55 || cross > 125) continue;
        const eqs = quad4.map(lineEq);
        const corners = [
          intersect(eqs[a], eqs[c]), intersect(eqs[a], eqs[d]),
          intersect(eqs[b], eqs[d]), intersect(eqs[b], eqs[c]),
        ];
        if (corners.some((p) => !p)) continue;
        const pts = corners as Pt[];
        if (pts.some(([x, y]) => x < -0.05 * w || x > 1.05 * w || y < -0.05 * h || y > 1.05 * h)) continue;
        // Order around centroid, then rotate to top-left start.
        const cx = pts.reduce((s, p) => s + p[0], 0) / 4;
        const cy = pts.reduce((s, p) => s + p[1], 0) / 4;
        const ordered = [...pts].sort((p, q) => Math.atan2(p[1] - cy, p[0] - cx) - Math.atan2(q[1] - cy, q[0] - cx));
        let area2 = 0;
        for (let e = 0; e < 4; e++) {
          const p = ordered[e], q = ordered[(e + 1) % 4];
          area2 += p[0] * q[1] - q[0] * p[1];
        }
        const areaFrac = Math.abs(area2) / 2 / (w * h);
        if (areaFrac < 0.05 || areaFrac > 0.98) continue;
        // Convexity: consistent cross-product sign.
        let sign = 0, convex = true;
        for (let e = 0; e < 4; e++) {
          const p = ordered[e], q = ordered[(e + 1) % 4], r = ordered[(e + 2) % 4];
          const crossZ = (q[0] - p[0]) * (r[1] - q[1]) - (q[1] - p[1]) * (r[0] - q[0]);
          if (Math.abs(crossZ) < 1e-6) { convex = false; break; }
          if (!sign) sign = Math.sign(crossZ);
          else if (Math.sign(crossZ) !== sign) { convex = false; break; }
        }
        if (!convex) continue;
        const score = quad4.reduce((s, seg) => s + seg.length * seg.support, 0) * Math.sqrt(areaFrac);
        if (!best || score > best.score) {
          let start = 0;
          for (let e = 1; e < 4; e++)
            if (ordered[e][0] + ordered[e][1] < ordered[start][0] + ordered[start][1]) start = e;
          const rotated = [...ordered.slice(start), ...ordered.slice(0, start)];
          // Ensure TL,TR,BR,BL winding (positive shoelace in image coords).
          let shoe = 0;
          for (let e = 0; e < 4; e++) {
            const p = rotated[e], q = rotated[(e + 1) % 4];
            shoe += p[0] * q[1] - q[0] * p[1];
          }
          const quad = shoe > 0 ? rotated : [rotated[0], rotated[3], rotated[2], rotated[1]];
          // Edge ridges sit on the outer pixel of a step border; pull each
          // corner 0.8px toward the centroid so the quad tracks the true
          // document boundary rather than the gradient ridge outside it.
          const shrunk = quad.map(([x, y]) => {
            const vx = cx - x, vy = cy - y;
            const vl = Math.hypot(vx, vy) || 1;
            return [round(x + 0.8 * vx / vl, 2), round(y + 0.8 * vy / vl, 2)] as Pt;
          });
          best = { quad: shrunk, score };
        }
      }
    }
  return best?.quad ?? null;
}
