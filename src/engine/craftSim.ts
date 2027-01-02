/**
 * Structural / physics simulation for Mīzān Craft (Drop 4).
 *
 * Two deterministic, closed-form simulators — no iteration to convergence,
 * no randomness, no hidden state:
 *
 *   simulateStability — rigid-body tipping stability. Either a watertight
 *     solid mesh (uniform density; CG by exact signed-tetrahedron volume
 *     integration, support polygon = convex hull of the bottom vertices)
 *     or a set of point-mass bodies with footprints (mass-weighted CG,
 *     support polygon = hull of all footprint points; base plane z = 0).
 *     Margin = signed distance from the CG ground projection to the
 *     support polygon; critical tilt = atan2(margin, CG height above
 *     base); optional lateral-force safety factor from the directional
 *     margin along the force direction.
 *
 *   simulateTruss2d — linear-elastic pin-jointed 2D truss by the direct
 *     stiffness method (units mm / N / MPa = N/mm²). Gaussian elimination
 *     with partial pivoting on the free DOFs; a singular system HALTs as
 *     a mechanism instead of returning garbage displacements. Reactions,
 *     member axial forces/stresses, yield utilization, and an exact
 *     equilibrium certificate (ΣFx, ΣFy, ΣM residuals) are reported.
 *
 * Honesty rules (same as the rest of Craft): invalid or unsolvable input
 * returns status:'HALT' with a reason — these functions never throw and
 * never fabricate a result. verified:false always; exactMathVerified is
 * the narrow claim that the arithmetic certificate held (watertight mesh
 * with positive volume for stability, equilibrium residuals < 1e-5 for
 * the truss) — Mohamed is the verifier. proofSha256 seals the canonical
 * numeric core of each result (SVG rendering excluded, it is derived).
 */
import { inspectSolid, type SolidMesh } from './craftSolid3d';
import { sha256HexSync } from './craftBrainBridge';

// ------------------------------------------------------------------ types
export interface StabilityBody {
  id: string;
  massKg: number;
  cg: [number, number, number];
  footprint?: Array<[number, number]>;
}
export interface StabilityInput {
  mesh?: SolidMesh;
  densityKgPerM3?: number;
  bodies?: StabilityBody[];
  lateralForce?: { forceN: number; heightMm: number; dirX?: number; dirY?: number };
  gravity?: number;
  supportTolMm?: number;
}
export interface StabilityResult {
  status: 'OK' | 'HALT';
  haltReason?: string;
  stable: boolean;
  cgMm: [number, number, number];
  massKg: number;
  volumeMm3?: number;
  marginMm: number;
  criticalTiltDeg: number;
  safetyFactor: number | null;
  directionalMarginMm?: number;
  supportPolygon: Array<[number, number]>;
  watertight?: boolean;
  stabilitySvg: string;
  proofSha256: string;
  exactMathVerified: boolean;
  verified: false;
}

export interface TrussNodeInput {
  id: string; x: number; y: number;
  fixX?: boolean; fixY?: boolean; fx?: number; fy?: number;
}
export interface TrussMemberInput {
  id: string; from: string; to: string;
  E: number; A: number; yieldStressMPa?: number;
}
export interface TrussInput {
  nodes: TrussNodeInput[];
  members: TrussMemberInput[];
}
export interface TrussResult {
  status: 'OK' | 'HALT';
  haltReason?: string;
  nodes: Array<{ id: string; ux: number; uy: number; rx: number; ry: number }>;
  members: Array<{
    id: string; from: string; to: string;
    forceN: number; stressMPa: number; utilization?: number; tension: boolean;
  }>;
  maxStressMPa: number;
  maxDeflectionMm: number;
  equilibrium: { sumFx: number; sumFy: number; sumM: number; maxResidual: number; ok: boolean };
  structuralSafe: boolean;
  yieldChecked: boolean;
  trussSvg: string;
  proofSha256: string;
  exactMathVerified: boolean;
  verified: false;
}

// ---------------------------------------------------------------- helpers
type Vec2 = [number, number];
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
/** Normalise -0 to 0 so results/proofs never carry a signed zero. */
const nz = (v: number): number => (v === 0 ? 0 : v);
const fmt = (v: number, digits = 2): string => {
  const s = v.toFixed(digits);
  return Number(s) === 0 ? (0).toFixed(digits) : s;
};
const trimNum = (v: number, digits = 3): string => String(Number(fmt(v, digits)));
const escapeXml = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** Canonical number for the proof seal: 9-decimal rounding, -0 removed. */
const canon = (v: number): number | string =>
  Number.isFinite(v) ? nz(Number(v.toFixed(9))) : String(v);
const proofOf = (core: unknown): string => sha256HexSync(JSON.stringify(core));

class SimHalt extends Error {}
const halt = (m: string): never => { throw new SimHalt(m); };

// ------------------------------------------------------- 2D polygon math
const cross2 = (o: Vec2, a: Vec2, b: Vec2): number =>
  (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);

/**
 * Andrew monotone-chain convex hull, CCW, no repeated closing point.
 * Collinear interior points are dropped, so an all-collinear set returns
 * its 2 endpoints and a single distinct point returns 1 point.
 */
function convexHull(points: Vec2[]): Vec2[] {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const pts: Vec2[] = [];
  for (const p of sorted) {
    const last = pts[pts.length - 1];
    if (!last || last[0] !== p[0] || last[1] !== p[1]) pts.push([nz(p[0]), nz(p[1])]);
  }
  if (pts.length <= 1) return pts;
  const lower: Vec2[] = [], upper: Vec2[] = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross2(lower[lower.length - 2], lower[lower.length - 1], p) <= 0)
      lower.pop();
    lower.push(p);
  }
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i];
    while (upper.length >= 2 && cross2(upper[upper.length - 2], upper[upper.length - 1], p) <= 0)
      upper.pop();
    upper.push(p);
  }
  lower.pop(); upper.pop(); // endpoints repeat between the two chains
  return [...lower, ...upper];
}

function distToSegment(p: Vec2, a: Vec2, b: Vec2): number {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

/**
 * Signed distance from p to the support polygon: positive strictly
 * inside, 0 on the boundary, negative outside. Degenerate hulls (1 point
 * or 1 segment) have no interior, so the margin is -distance (0 exactly
 * on the point/segment).
 */
function signedMargin(p: Vec2, hull: Vec2[]): number {
  if (hull.length === 0) return -Infinity;
  if (hull.length === 1) return nz(-Math.hypot(p[0] - hull[0][0], p[1] - hull[0][1]));
  if (hull.length === 2) return nz(-distToSegment(p, hull[0], hull[1]));
  let minDist = Infinity;
  let inside = true;
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i], b = hull[(i + 1) % hull.length];
    minDist = Math.min(minDist, distToSegment(p, a, b));
    if (cross2(a, b, p) < 0) inside = false; // hull is CCW: interior is left of each edge
  }
  return nz(inside ? minDist : -minDist);
}

/**
 * Distance from p to the polygon boundary along unit direction d (the
 * tipping lever arm for a lateral force pushing that way). Only called
 * when p is strictly inside a >=3-gon, so the forward ray exits the
 * convex polygon exactly once.
 */
function directionalMargin(p: Vec2, hull: Vec2[], d: Vec2): number {
  let best = Infinity;
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i], e: Vec2 = [hull[(i + 1) % hull.length][0] - a[0], hull[(i + 1) % hull.length][1] - a[1]];
    const denom = d[0] * e[1] - d[1] * e[0]; // cross(d, e)
    if (Math.abs(denom) < 1e-15) continue; // ray parallel to this edge
    const rel: Vec2 = [a[0] - p[0], a[1] - p[1]];
    const t = (rel[0] * e[1] - rel[1] * e[0]) / denom; // cross(rel, e) / cross(d, e)
    const s = (rel[0] * d[1] - rel[1] * d[0]) / denom; // cross(rel, d) / cross(d, e)
    if (t > 1e-9 && s >= -1e-9 && s <= 1 + 1e-9) best = Math.min(best, t);
  }
  return best;
}

// ------------------------------------------------------------ SVG helpers
interface Projector { px: (p: Vec2) => Vec2; width: number; height: number }
/** Uniform-scale world(mm)->pixel projector with y flipped, centred. */
function projector(points: Vec2[], width: number, height: number, pad: number): Projector {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [x, y] of points) {
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minY = Math.min(minY, y); maxY = Math.max(maxY, y);
  }
  if (!Number.isFinite(minX)) { minX = 0; minY = 0; maxX = 100; maxY = 100; }
  const spanX = Math.max(maxX - minX, 1e-9), spanY = Math.max(maxY - minY, 1e-9);
  const scale = Math.min((width - 2 * pad) / spanX, (height - 2 * pad) / spanY);
  const ox = (width - spanX * scale) / 2, oy = (height - spanY * scale) / 2;
  return {
    width, height,
    px: ([x, y]) => [ox + (x - minX) * scale, oy + (maxY - y) * scale],
  };
}
const svgOpen = (w: number, h: number, title: string, subtitle: string): string[] => [
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">`,
  `<rect x="0" y="0" width="${w}" height="${h}" fill="#ffffff"/>`,
  `<text x="20" y="30" font-family="sans-serif" font-size="17" fill="#16324f">${escapeXml(title)}</text>`,
  `<text x="20" y="50" font-family="sans-serif" font-size="11" fill="#5a6b7a">${escapeXml(subtitle)}</text>`,
];
const haltSvg = (title: string, reason: string): string => [
  ...svgOpen(640, 200, title, 'HALT — no result fabricated · verified: false'),
  `<text x="20" y="100" font-family="sans-serif" font-size="13" fill="#b91c1c">${escapeXml(reason)}</text>`,
  '</svg>',
].join('\n') + '\n';

function stabilitySvg(
  hull: Vec2[], cg: [number, number, number], marginMm: number, stable: boolean,
): string {
  const W = 640, H = 480;
  const proj = projector([...hull, [cg[0], cg[1]]], W, H, 70);
  const out = svgOpen(W, H, 'Stability — top view (mm)',
    `support polygon · CG projection · margin ${trimNum(marginMm)} mm · ${stable ? 'STABLE' : 'UNSTABLE'} · verified: false`);
  if (hull.length >= 3) {
    const pts = hull.map((p) => proj.px(p).map((c) => fmt(c)).join(',')).join(' ');
    out.push(`<polygon points="${pts}" fill="${stable ? '#dcfce7' : '#fee2e2'}" stroke="#24507a" stroke-width="2"/>`);
  } else if (hull.length === 2) {
    const [a, b] = [proj.px(hull[0]), proj.px(hull[1])];
    out.push(`<line x1="${fmt(a[0])}" y1="${fmt(a[1])}" x2="${fmt(b[0])}" y2="${fmt(b[1])}" stroke="#24507a" stroke-width="3"/>`);
  } else if (hull.length === 1) {
    const a = proj.px(hull[0]);
    out.push(`<circle cx="${fmt(a[0])}" cy="${fmt(a[1])}" r="4" fill="#24507a"/>`);
  }
  for (const p of hull) {
    const a = proj.px(p);
    out.push(`<circle cx="${fmt(a[0])}" cy="${fmt(a[1])}" r="3" fill="#24507a"/>`);
    out.push(`<text x="${fmt(a[0] + 6)}" y="${fmt(a[1] - 6)}" font-family="sans-serif" font-size="10" fill="#5a6b7a">(${trimNum(p[0])}, ${trimNum(p[1])})</text>`);
  }
  const c = proj.px([cg[0], cg[1]]);
  const col = stable ? '#15803d' : '#b91c1c';
  out.push(`<line x1="${fmt(c[0] - 12)}" y1="${fmt(c[1])}" x2="${fmt(c[0] + 12)}" y2="${fmt(c[1])}" stroke="${col}" stroke-width="2"/>`);
  out.push(`<line x1="${fmt(c[0])}" y1="${fmt(c[1] - 12)}" x2="${fmt(c[0])}" y2="${fmt(c[1] + 12)}" stroke="${col}" stroke-width="2"/>`);
  out.push(`<circle cx="${fmt(c[0])}" cy="${fmt(c[1])}" r="5" fill="none" stroke="${col}" stroke-width="2"/>`);
  out.push(`<text x="${fmt(c[0] + 16)}" y="${fmt(c[1] + 4)}" font-family="sans-serif" font-size="12" fill="${col}">CG (${trimNum(cg[0])}, ${trimNum(cg[1])}, ${trimNum(cg[2])})</text>`);
  out.push(`<text x="20" y="${H - 18}" font-family="sans-serif" font-size="12" fill="#333333">margin = ${trimNum(marginMm)} mm (${stable ? 'CG inside support polygon' : 'CG on/outside support polygon'}) · X → · Y ↑</text>`);
  out.push('</svg>');
  return out.join('\n') + '\n';
}

// ------------------------------------------------------------- stability
export function simulateStability(input: StabilityInput): StabilityResult {
  // Partial core, filled as computation proceeds so a late HALT (e.g. a
  // bad lateral force) still reports the CG/mass/polygon already proven.
  const core = {
    cgMm: [0, 0, 0] as [number, number, number],
    massKg: 0,
    volumeMm3: undefined as number | undefined,
    supportPolygon: [] as Vec2[],
    watertight: undefined as boolean | undefined,
    baseZ: 0,
    exactMathVerified: false,
  };
  const finish = (
    status: 'OK' | 'HALT', haltReason: string | undefined,
    marginMm: number, safetyFactor: number | null, directionalMarginMm: number | undefined,
  ): StabilityResult => {
    const heightAboveBase = core.cgMm[2] - core.baseZ;
    const criticalTiltDeg = status === 'OK'
      ? nz((Math.atan2(marginMm, heightAboveBase) * 180) / Math.PI) : 0;
    const stable = status === 'OK' && marginMm > 0 && (safetyFactor === null || safetyFactor >= 1);
    const result: StabilityResult = {
      status,
      ...(haltReason !== undefined ? { haltReason } : {}),
      stable,
      cgMm: core.cgMm.map(nz) as [number, number, number],
      massKg: nz(core.massKg),
      ...(core.volumeMm3 !== undefined ? { volumeMm3: nz(core.volumeMm3) } : {}),
      marginMm: nz(marginMm),
      criticalTiltDeg,
      safetyFactor: safetyFactor === null ? null : nz(safetyFactor),
      ...(directionalMarginMm !== undefined ? { directionalMarginMm: nz(directionalMarginMm) } : {}),
      supportPolygon: core.supportPolygon,
      ...(core.watertight !== undefined ? { watertight: core.watertight } : {}),
      stabilitySvg: status === 'OK'
        ? stabilitySvg(core.supportPolygon, core.cgMm, marginMm, stable)
        : haltSvg('Stability — top view (mm)', haltReason ?? 'HALT'),
      proofSha256: '',
      exactMathVerified: status === 'OK' && core.exactMathVerified,
      verified: false,
    };
    result.proofSha256 = proofOf({
      kind: 'stability', status, haltReason: haltReason ?? null, stable,
      cgMm: result.cgMm.map(canon), massKg: canon(result.massKg),
      volumeMm3: result.volumeMm3 === undefined ? null : canon(result.volumeMm3),
      marginMm: canon(result.marginMm), criticalTiltDeg: canon(result.criticalTiltDeg),
      safetyFactor: result.safetyFactor === null ? null : canon(result.safetyFactor),
      directionalMarginMm: result.directionalMarginMm === undefined
        ? null : canon(result.directionalMarginMm),
      supportPolygon: result.supportPolygon.map((p) => p.map(canon)),
      watertight: result.watertight ?? null,
      exactMathVerified: result.exactMathVerified, verified: false,
    });
    return result;
  };

  try {
    if (!input || typeof input !== 'object') halt('stability input must be an object');
    const gravity = input.gravity ?? 9.80665;
    if (!finite(gravity) || gravity <= 0) halt(`gravity must be a positive finite number, got ${input.gravity}`);
    const tol = input.supportTolMm ?? 1e-6;
    if (!finite(tol) || tol < 0) halt(`supportTolMm must be a finite number >= 0, got ${input.supportTolMm}`);

    if (input.mesh !== undefined && input.mesh !== null) {
      // ---- mesh path: uniform-density solid, exact CG integration ----
      const density = input.densityKgPerM3 ?? 1000;
      if (!finite(density) || density <= 0)
        halt(`densityKgPerM3 must be a positive finite number, got ${input.densityKgPerM3}`);
      let insp;
      try {
        insp = inspectSolid(input.mesh);
      } catch (e) {
        halt(`mesh inspection failed: ${e instanceof Error ? e.message : String(e)}`);
      }
      core.watertight = insp!.watertight;
      core.volumeMm3 = insp!.volumeMm3;
      core.baseZ = insp!.bbox.min[2];
      if (!insp!.watertight)
        halt(`mesh is not watertight (${insp!.errors.join('; ') || 'open/non-manifold edges'}); CG integration would be meaningless`);
      if (!(insp!.signedVolumeMm3 > 0))
        halt(`mesh signed volume ${insp!.signedVolumeMm3} mm³ <= 0 (inverted winding or flat solid)`);
      // Signed tetrahedron integration: each face (v0,v1,v2) with the
      // origin spans a tetrahedron of signed volume det(v0,v1,v2)/6 and
      // centroid (v0+v1+v2)/4; signed sums give the exact solid CG.
      let volume = 0;
      const moment: [number, number, number] = [0, 0, 0];
      for (const f of input.mesh.faces) {
        const [a, b, c] = f.map((ix) => input.mesh!.vertices[ix]);
        const det = a[0] * (b[1] * c[2] - b[2] * c[1])
          - a[1] * (b[0] * c[2] - b[2] * c[0])
          + a[2] * (b[0] * c[1] - b[1] * c[0]);
        const vi = det / 6;
        volume += vi;
        for (let i = 0; i < 3; i++) moment[i] += (vi * (a[i] + b[i] + c[i])) / 4;
      }
      if (!(volume > 0)) halt(`integrated mesh volume ${volume} mm³ <= 0`);
      core.cgMm = [moment[0] / volume, moment[1] / volume, moment[2] / volume];
      core.volumeMm3 = volume;
      core.massKg = volume * 1e-9 * density; // mm³ -> m³
      const minZ = insp!.bbox.min[2];
      const bottom: Vec2[] = input.mesh.vertices
        .filter((v) => v[2] <= minZ + tol)
        .map((v) => [v[0], v[1]] as Vec2);
      if (bottom.length === 0) halt('mesh has no bottom vertices within supportTolMm of min z');
      core.supportPolygon = convexHull(bottom);
      core.exactMathVerified = true; // watertight + positive volume proven above
    } else if (input.bodies !== undefined) {
      // ---- bodies path: mass-weighted composite CG, base plane z = 0 --
      const bodies = input.bodies;
      if (!Array.isArray(bodies) || bodies.length === 0)
        halt('bodies must be a non-empty array (or provide a mesh)');
      const seen = new Set<string>();
      let totalMass = 0;
      const moment: [number, number, number] = [0, 0, 0];
      const footprintPts: Vec2[] = [];
      for (const body of bodies) {
        if (!body || typeof body.id !== 'string' || body.id.length === 0)
          halt('each body needs a non-empty string id');
        if (seen.has(body.id)) halt(`duplicate body id "${body.id}"`);
        seen.add(body.id);
        if (!finite(body.massKg) || body.massKg <= 0)
          halt(`body "${body.id}" massKg must be positive and finite, got ${body.massKg}`);
        if (!Array.isArray(body.cg) || body.cg.length !== 3 || !body.cg.every(finite))
          halt(`body "${body.id}" cg must be a finite [x,y,z] in mm`);
        totalMass += body.massKg;
        for (let i = 0; i < 3; i++) moment[i] += body.massKg * body.cg[i];
        if (body.footprint !== undefined && body.footprint.length > 0) {
          for (const p of body.footprint) {
            if (!Array.isArray(p) || p.length !== 2 || !p.every(finite))
              halt(`body "${body.id}" footprint points must be finite [x,y] in mm`);
            footprintPts.push([p[0], p[1]]);
          }
        } else {
          footprintPts.push([body.cg[0], body.cg[1]]); // no footprint: CG xy is the contact point
        }
      }
      core.massKg = totalMass;
      core.cgMm = [moment[0] / totalMass, moment[1] / totalMass, moment[2] / totalMass];
      core.baseZ = 0; // bodies rest on the z=0 plane; height above base = cg z
      core.supportPolygon = convexHull(footprintPts);
      // exactMathVerified stays false: only the watertight-mesh path earns it.
    } else {
      halt('provide either a watertight mesh or a non-empty bodies array');
    }

    const marginMm = signedMargin([core.cgMm[0], core.cgMm[1]], core.supportPolygon);

    let safetyFactor: number | null = null;
    let dirMargin: number | undefined;
    if (input.lateralForce !== undefined) {
      const lf = input.lateralForce;
      if (!lf || !finite(lf.forceN) || lf.forceN <= 0)
        halt(`lateralForce.forceN must be positive and finite, got ${lf?.forceN}`);
      if (!finite(lf.heightMm))
        halt(`lateralForce.heightMm must be finite, got ${lf.heightMm}`);
      const leverMm = lf.heightMm - core.baseZ;
      if (!(leverMm > 0))
        halt(`lateralForce.heightMm ${lf.heightMm} must be above the base plane z=${core.baseZ} (overturning lever arm <= 0)`);
      const dirX = lf.dirX ?? 1, dirY = lf.dirY ?? 0;
      if (!finite(dirX) || !finite(dirY) || (dirX === 0 && dirY === 0))
        halt(`lateralForce direction (dirX,dirY) must be finite and non-zero, got (${lf.dirX},${lf.dirY})`);
      const len = Math.hypot(dirX, dirY);
      const d: Vec2 = [dirX / len, dirY / len];
      if (marginMm > 0 && core.supportPolygon.length >= 3) {
        dirMargin = directionalMargin([core.cgMm[0], core.cgMm[1]], core.supportPolygon, d);
        if (!Number.isFinite(dirMargin)) dirMargin = marginMm; // ray-miss guard; unreachable for convex hull
      } else {
        // CG on/outside the polygon (or degenerate support): no restoring
        // lever arm in any direction; directional margin <= 0 by the margin.
        dirMargin = marginMm;
      }
      // Restoring moment m·g·dirMargin vs overturning F·lever; mm cancels.
      safetyFactor = (core.massKg * gravity * dirMargin) / (lf.forceN * leverMm);
    }
    return finish('OK', undefined, marginMm, safetyFactor, dirMargin);
  } catch (e) {
    const reason = e instanceof Error ? e.message : String(e);
    return finish('HALT', reason, 0, null, undefined);
  }
}

// ------------------------------------------------------------------ truss
/** Gaussian elimination with partial pivoting; null when (near-)singular. */
function solveLinear(A: number[][], b: number[], pivotTol: number): number[] | null {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    for (let r = col + 1; r < n; r++)
      if (Math.abs(M[r][col]) > Math.abs(M[pivotRow][col])) pivotRow = r;
    if (Math.abs(M[pivotRow][col]) < pivotTol) return null;
    if (pivotRow !== col) [M[col], M[pivotRow]] = [M[pivotRow], M[col]];
    const pivot = M[col][col];
    for (let r = col + 1; r < n; r++) {
      const factor = M[r][col] / pivot;
      if (factor === 0) continue;
      for (let c = col; c <= n; c++) M[r][c] -= factor * M[col][c];
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let sum = M[r][n];
    for (let c = r + 1; c < n; c++) sum -= M[r][c] * x[c];
    x[r] = sum / M[r][r];
  }
  return x;
}

interface TrussGeom {
  nodes: TrussNodeInput[];
  members: TrussMemberInput[];
  disp: Map<string, Vec2>;
  memberForce: Map<string, number>;
  utilization: Map<string, number | undefined>;
  exaggeration: number;
}

function trussSvg(g: TrussGeom): string {
  const W = 720, H = 520;
  const displaced = new Map<string, Vec2>();
  for (const n of g.nodes) {
    const [ux, uy] = g.disp.get(n.id) ?? [0, 0];
    displaced.set(n.id, [n.x + ux * g.exaggeration, n.y + uy * g.exaggeration]);
  }
  const proj = projector(
    [...g.nodes.map((n) => [n.x, n.y] as Vec2), ...displaced.values()], W, H, 80);
  const out = svgOpen(W, H, 'Truss 2D (mm, N)',
    `blue tension · red compression · magenta over yield · dashed displaced ×${trimNum(g.exaggeration, 1)} · verified: false`);
  const byId = new Map(g.nodes.map((n) => [n.id, n]));
  // Displaced shape first (under the real members).
  if (g.exaggeration > 0) {
    for (const m of g.members) {
      const a = proj.px(displaced.get(m.from)!), b = proj.px(displaced.get(m.to)!);
      out.push(`<line x1="${fmt(a[0])}" y1="${fmt(a[1])}" x2="${fmt(b[0])}" y2="${fmt(b[1])}" stroke="#9ca3af" stroke-width="1.5" stroke-dasharray="5,4"/>`);
    }
  }
  for (const m of g.members) {
    const a = proj.px([byId.get(m.from)!.x, byId.get(m.from)!.y]);
    const b = proj.px([byId.get(m.to)!.x, byId.get(m.to)!.y]);
    const force = g.memberForce.get(m.id) ?? 0;
    const util = g.utilization.get(m.id);
    const over = util !== undefined && util > 1;
    const color = over ? '#d946ef' : force > 0 ? '#2563eb' : force < 0 ? '#dc2626' : '#6b7280';
    out.push(`<line x1="${fmt(a[0])}" y1="${fmt(a[1])}" x2="${fmt(b[0])}" y2="${fmt(b[1])}" stroke="${color}" stroke-width="${over ? 6 : 3}"/>`);
    const mid: Vec2 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    out.push(`<text x="${fmt(mid[0] + 5)}" y="${fmt(mid[1] - 5)}" font-family="sans-serif" font-size="10" fill="${color}">${escapeXml(m.id)} ${trimNum(force, 1)} N</text>`);
  }
  for (const n of g.nodes) {
    const p = proj.px([n.x, n.y]);
    // Supports: pin (fixX+fixY) triangle, roller circle for a single fix.
    if (n.fixX && n.fixY) {
      out.push(`<polygon points="${fmt(p[0])},${fmt(p[1])} ${fmt(p[0] - 11)},${fmt(p[1] + 16)} ${fmt(p[0] + 11)},${fmt(p[1] + 16)}" fill="none" stroke="#16324f" stroke-width="2"/>`);
      out.push(`<line x1="${fmt(p[0] - 15)}" y1="${fmt(p[1] + 16)}" x2="${fmt(p[0] + 15)}" y2="${fmt(p[1] + 16)}" stroke="#16324f" stroke-width="2"/>`);
    } else if (n.fixY) {
      out.push(`<circle cx="${fmt(p[0])}" cy="${fmt(p[1] + 9)}" r="6" fill="none" stroke="#16324f" stroke-width="2"/>`);
      out.push(`<line x1="${fmt(p[0] - 13)}" y1="${fmt(p[1] + 15)}" x2="${fmt(p[0] + 13)}" y2="${fmt(p[1] + 15)}" stroke="#16324f" stroke-width="2"/>`);
    } else if (n.fixX) {
      out.push(`<circle cx="${fmt(p[0] - 9)}" cy="${fmt(p[1])}" r="6" fill="none" stroke="#16324f" stroke-width="2"/>`);
      out.push(`<line x1="${fmt(p[0] - 15)}" y1="${fmt(p[1] - 13)}" x2="${fmt(p[0] - 15)}" y2="${fmt(p[1] + 13)}" stroke="#16324f" stroke-width="2"/>`);
    }
    // Applied load arrow, pointing into the node along (fx, fy).
    const fx = n.fx ?? 0, fy = n.fy ?? 0;
    if (fx !== 0 || fy !== 0) {
      const len = Math.hypot(fx, fy);
      const d: Vec2 = [fx / len, -fy / len]; // pixel space: y flipped
      const tail: Vec2 = [p[0] - d[0] * 48, p[1] - d[1] * 48];
      const perp: Vec2 = [-d[1], d[0]];
      const h1: Vec2 = [p[0] - d[0] * 12 + perp[0] * 5, p[1] - d[1] * 12 + perp[1] * 5];
      const h2: Vec2 = [p[0] - d[0] * 12 - perp[0] * 5, p[1] - d[1] * 12 - perp[1] * 5];
      out.push(`<line x1="${fmt(tail[0])}" y1="${fmt(tail[1])}" x2="${fmt(p[0])}" y2="${fmt(p[1])}" stroke="#b45309" stroke-width="2.5"/>`);
      out.push(`<polygon points="${fmt(p[0])},${fmt(p[1])} ${fmt(h1[0])},${fmt(h1[1])} ${fmt(h2[0])},${fmt(h2[1])}" fill="#b45309"/>`);
      out.push(`<text x="${fmt(tail[0] - 4)}" y="${fmt(tail[1] - 6)}" font-family="sans-serif" font-size="10" fill="#b45309">(${trimNum(fx, 1)}, ${trimNum(fy, 1)}) N</text>`);
    }
    out.push(`<circle cx="${fmt(p[0])}" cy="${fmt(p[1])}" r="4" fill="#16324f"/>`);
    out.push(`<text x="${fmt(p[0] + 8)}" y="${fmt(p[1] - 8)}" font-family="sans-serif" font-size="12" fill="#16324f">${escapeXml(n.id)}</text>`);
  }
  out.push(`<text x="20" y="${H - 18}" font-family="sans-serif" font-size="11" fill="#333333">member labels: axial force N (+ tension / − compression) · supports: triangle pin, circle roller · amber arrows: applied loads</text>`);
  out.push('</svg>');
  return out.join('\n') + '\n';
}

export function simulateTruss2d(input: TrussInput): TrussResult {
  const haltResult = (reason: string): TrussResult => {
    const result: TrussResult = {
      status: 'HALT', haltReason: reason,
      nodes: [], members: [],
      maxStressMPa: 0, maxDeflectionMm: 0,
      equilibrium: { sumFx: 0, sumFy: 0, sumM: 0, maxResidual: 0, ok: false },
      structuralSafe: false, yieldChecked: false,
      trussSvg: haltSvg('Truss 2D (mm, N)', reason),
      proofSha256: '', exactMathVerified: false, verified: false,
    };
    result.proofSha256 = proofOf({
      kind: 'truss2d', status: 'HALT', haltReason: reason, verified: false,
    });
    return result;
  };

  try {
    if (!input || typeof input !== 'object') halt('truss input must be an object');
    const { nodes, members } = input;
    if (!Array.isArray(nodes) || nodes.length === 0) halt('truss needs a non-empty nodes array');
    if (!Array.isArray(members) || members.length === 0) halt('truss needs a non-empty members array');

    const nodeIndex = new Map<string, number>();
    nodes.forEach((n, i) => {
      if (!n || typeof n.id !== 'string' || n.id.length === 0)
        halt(`node ${i} needs a non-empty string id`);
      if (nodeIndex.has(n.id)) halt(`duplicate node id "${n.id}"`);
      nodeIndex.set(n.id, i);
      if (!finite(n.x) || !finite(n.y)) halt(`node "${n.id}" x/y must be finite (mm)`);
      if (n.fx !== undefined && !finite(n.fx)) halt(`node "${n.id}" fx must be finite (N)`);
      if (n.fy !== undefined && !finite(n.fy)) halt(`node "${n.id}" fy must be finite (N)`);
    });
    const memberIds = new Set<string>();
    interface MemberGeom { input: TrussMemberInput; from: number; to: number; L: number; c: number; s: number }
    const geom: MemberGeom[] = members.map((m) => {
      if (!m || typeof m.id !== 'string' || m.id.length === 0)
        halt('each member needs a non-empty string id');
      if (memberIds.has(m.id)) halt(`duplicate member id "${m.id}"`);
      memberIds.add(m.id);
      const from = nodeIndex.get(m.from), to = nodeIndex.get(m.to);
      if (from === undefined) halt(`member "${m.id}" references missing node "${m.from}"`);
      if (to === undefined) halt(`member "${m.id}" references missing node "${m.to}"`);
      if (from === to) halt(`member "${m.id}" connects node "${m.from}" to itself (zero length)`);
      if (!finite(m.E) || m.E <= 0) halt(`member "${m.id}" E must be positive and finite (MPa), got ${m.E}`);
      if (!finite(m.A) || m.A <= 0) halt(`member "${m.id}" A must be positive and finite (mm²), got ${m.A}`);
      if (m.yieldStressMPa !== undefined && (!finite(m.yieldStressMPa) || m.yieldStressMPa <= 0))
        halt(`member "${m.id}" yieldStressMPa must be positive and finite, got ${m.yieldStressMPa}`);
      const dx = nodes[to!].x - nodes[from!].x, dy = nodes[to!].y - nodes[from!].y;
      const L = Math.hypot(dx, dy);
      if (!(L > 0)) halt(`member "${m.id}" has zero length (nodes "${m.from}" and "${m.to}" coincide)`);
      return { input: m, from: from!, to: to!, L, c: dx / L, s: dy / L };
    });

    const N = nodes.length, dofs = 2 * N;
    const fixed = new Array<boolean>(dofs).fill(false);
    nodes.forEach((n, i) => { fixed[2 * i] = !!n.fixX; fixed[2 * i + 1] = !!n.fixY; });
    const fixedCount = fixed.filter(Boolean).length;
    if (fixedCount < 3)
      halt(`truss has only ${fixedCount} fixed DOF(s); at least 3 are required to restrain rigid-body motion`);

    // Assemble global stiffness K (2N x 2N) and applied load vector F.
    const K: number[][] = Array.from({ length: dofs }, () => new Array<number>(dofs).fill(0));
    const F = new Array<number>(dofs).fill(0);
    nodes.forEach((n, i) => { F[2 * i] = n.fx ?? 0; F[2 * i + 1] = n.fy ?? 0; });
    for (const g of geom) {
      const k = (g.input.E * g.input.A) / g.L; // axial stiffness, N/mm
      const idx = [2 * g.from, 2 * g.from + 1, 2 * g.to, 2 * g.to + 1];
      const dir = [g.c, g.s, -g.c, -g.s];
      for (let i = 0; i < 4; i++)
        for (let j = 0; j < 4; j++) K[idx[i]][idx[j]] += k * dir[i] * dir[j];
    }

    // Solve the free-DOF subsystem K_ff u_f = F_f.
    const free: number[] = [];
    for (let i = 0; i < dofs; i++) if (!fixed[i]) free.push(i);
    const u = new Array<number>(dofs).fill(0);
    if (free.length > 0) {
      const maxDiag = Math.max(...free.map((i) => Math.abs(K[i][i])));
      const A = free.map((i) => free.map((j) => K[i][j]));
      const b = free.map((i) => F[i]);
      const sol = maxDiag > 0 ? solveLinear(A, b, 1e-10 * maxDiag) : null;
      if (sol === null) {
        halt('stiffness matrix is singular (mechanism): the truss can move without stretching members — add members or supports');
      } else {
        free.forEach((dof, i) => { u[dof] = sol[i]; });
      }
    }

    // Reactions at fixed DOFs: r = K u - F (zero at free DOFs by construction).
    const reaction = new Array<number>(dofs).fill(0);
    for (let i = 0; i < dofs; i++) {
      if (!fixed[i]) continue;
      let sum = -F[i];
      for (let j = 0; j < dofs; j++) sum += K[i][j] * u[j];
      reaction[i] = sum;
    }

    // Equilibrium certificate: applied loads + reactions, force and moment.
    let sumFx = 0, sumFy = 0, sumM = 0;
    nodes.forEach((n, i) => {
      const fx = (n.fx ?? 0) + reaction[2 * i];
      const fy = (n.fy ?? 0) + reaction[2 * i + 1];
      sumFx += fx; sumFy += fy;
      sumM += n.x * fy - n.y * fx;
    });
    const maxResidual = Math.max(Math.abs(sumFx), Math.abs(sumFy), Math.abs(sumM));
    const equilibriumOk = maxResidual < 1e-5;

    let maxStressMPa = 0, maxDeflectionMm = 0;
    const memberResults = geom.map((g) => {
      const elong = (u[2 * g.to] - u[2 * g.from]) * g.c + (u[2 * g.to + 1] - u[2 * g.from + 1]) * g.s;
      const forceN = ((g.input.E * g.input.A) / g.L) * elong; // + tension
      const stressMPa = forceN / g.input.A;
      maxStressMPa = Math.max(maxStressMPa, Math.abs(stressMPa));
      return {
        id: g.input.id, from: g.input.from, to: g.input.to,
        forceN: nz(forceN), stressMPa: nz(stressMPa),
        ...(g.input.yieldStressMPa !== undefined
          ? { utilization: nz(Math.abs(stressMPa) / g.input.yieldStressMPa) } : {}),
        tension: forceN > 0,
      };
    });
    const nodeResults = nodes.map((n, i) => {
      maxDeflectionMm = Math.max(maxDeflectionMm, Math.hypot(u[2 * i], u[2 * i + 1]));
      return {
        id: n.id, ux: nz(u[2 * i]), uy: nz(u[2 * i + 1]),
        rx: nz(reaction[2 * i]), ry: nz(reaction[2 * i + 1]),
      };
    });
    const yieldChecked = members.some((m) => m.yieldStressMPa !== undefined);
    const overYield = memberResults.some((m) => m.utilization !== undefined && m.utilization > 1);
    const structuralSafe = equilibriumOk && !overYield;

    // Deterministic displaced-shape exaggeration: largest offset drawn at
    // 10% of the structure span (0 when nothing moves).
    const span = Math.max(
      Math.max(...nodes.map((n) => n.x)) - Math.min(...nodes.map((n) => n.x)),
      Math.max(...nodes.map((n) => n.y)) - Math.min(...nodes.map((n) => n.y)),
      1e-9,
    );
    const exaggeration = maxDeflectionMm > 0 ? (0.1 * span) / maxDeflectionMm : 0;

    const result: TrussResult = {
      status: 'OK',
      nodes: nodeResults,
      members: memberResults,
      maxStressMPa: nz(maxStressMPa),
      maxDeflectionMm: nz(maxDeflectionMm),
      equilibrium: {
        sumFx: nz(sumFx), sumFy: nz(sumFy), sumM: nz(sumM),
        maxResidual: nz(maxResidual), ok: equilibriumOk,
      },
      structuralSafe,
      yieldChecked,
      trussSvg: trussSvg({
        nodes, members,
        disp: new Map(nodeResults.map((n) => [n.id, [n.ux, n.uy] as Vec2])),
        memberForce: new Map(memberResults.map((m) => [m.id, m.forceN])),
        utilization: new Map(memberResults.map((m) => [m.id, m.utilization])),
        exaggeration,
      }),
      proofSha256: '',
      exactMathVerified: equilibriumOk,
      verified: false,
    };
    result.proofSha256 = proofOf({
      kind: 'truss2d', status: 'OK',
      nodes: nodeResults.map((n) => ({
        id: n.id, ux: canon(n.ux), uy: canon(n.uy), rx: canon(n.rx), ry: canon(n.ry),
      })),
      members: memberResults.map((m) => ({
        id: m.id, from: m.from, to: m.to, forceN: canon(m.forceN),
        stressMPa: canon(m.stressMPa),
        utilization: m.utilization === undefined ? null : canon(m.utilization),
        tension: m.tension,
      })),
      maxStressMPa: canon(result.maxStressMPa),
      maxDeflectionMm: canon(result.maxDeflectionMm),
      equilibrium: {
        sumFx: canon(sumFx), sumFy: canon(sumFy), sumM: canon(sumM),
        maxResidual: canon(maxResidual), ok: equilibriumOk,
      },
      structuralSafe, yieldChecked,
      exactMathVerified: equilibriumOk, verified: false,
    });
    return result;
  } catch (e) {
    return haltResult(e instanceof Error ? e.message : String(e));
  }
}

// Part B beam branch lives in craftBranches.ts.
export { simulateBeam, simulateBeamExact } from './craftBranches';
export type { BeamInput, BeamResult, BeamSupport } from './craftBranches';
