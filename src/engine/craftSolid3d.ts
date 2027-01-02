/**
 * Parametric solid CAD for Mīzān Craft — clean-room implementation.
 *
 * Mesh IR is an indexed triangle mesh with shared vertices, units = mm.
 * Coordinate convention (documented, consistent across builders):
 *   - box(w,d,h): x∈[0,w], y∈[0,d] (depth), z∈[0,h] (up). Corner origin,
 *     so `cut(cylinder(3,10) at 10,6,0)` on box(20,12,8) is centred in the
 *     top (z=h) face.
 *   - extrudePolygon(points,height): polygon in the XY plane, z∈[0,height].
 *   - cylinder/cone(r,h,seg): axis = z, base z=0, centred on x=y=0.
 *   - sphere(r,seg): centred on the origin.
 *   - revolveProfile(points[r,y],seg): profile revolved about the Y axis,
 *     vertex = [r·cosθ, y, r·sinθ] (the profile's own y is the axis).
 * Selectors name the face an op acts on: bevel(top) chamfers the top face's
 * perimeter, shell(bottom,t) opens the bottom face leaving wall thickness t.
 *
 * Honesty rules: unsupported combinations HALT instead of faking geometry
 * (e.g. bevel+shell+cut in one pipe, a cut hole crossing the top-face edge,
 * bevel(longest_edges)). No Math.random, no audio, verified:false always —
 * topology verdicts in inspectSolid are exact counts, Mohamed verifies.
 */
import {
  createJournal, journalBegin, journalCommit, journalHistory, journalPreview,
  journalRedo, journalUndo, type Journal,
} from './craftJournal';
import { renderSceneApng, renderScenePng, type Scene3DIR, type Vec3 } from './craftScene3d';
import type { Artifact, CraftReport } from './craftArt';

export class CraftSolidHalt extends Error {
  readonly halt = true;
  constructor(m: string) { super(m); this.name = 'CraftSolidHalt'; }
}
const halt: (m: string) => never = (m) => { throw new CraftSolidHalt(`${m} (HALT)`); };

export type SolidVec3 = [number, number, number];
export type Vec2 = [number, number];
export interface SolidMesh { vertices: SolidVec3[]; faces: Array<[number, number, number]> }
export type SolidSelector =
  | 'top' | 'bottom' | 'front' | 'back' | 'left' | 'right' | 'outer' | 'longest_edges';
const SELECTORS: SolidSelector[] = ['top', 'bottom', 'front', 'back', 'left', 'right', 'outer', 'longest_edges'];
const FACE_SELECTORS: SolidSelector[] = ['top', 'bottom', 'front', 'back', 'left', 'right'];

export interface SolidOpRecord {
  op: string; selector?: SolidSelector; params: Record<string, unknown>; raw: string;
}
export interface SolidDoc {
  mesh: SolidMesh; spec: string;
  base: { kind: string; params: Record<string, unknown> };
  ops: SolidOpRecord[]; selectors: SolidSelector[];
}
export interface SolidInspection {
  verified: false; ok: boolean; errors: string[];
  vertexCount: number; triangleCount: number; faceCount: number; edgeCount: number;
  eulerCharacteristic: number; genus: number | null;
  manifold: boolean; watertight: boolean; directedEdgePairingOk: boolean;
  openBoundaryEdgeCount: number; nonManifoldEdgeCount: number;
  degenerateFaceCount: number; isolatedVertexCount: number;
  signedVolumeMm3: number; volumeMm3: number; surfaceAreaMm2: number;
  bbox: { min: SolidVec3; max: SolidVec3; size: SolidVec3 };
  hash: string; canonicalHash: string;
}
export interface CraftSolidState {
  doc: SolidDoc | null; journal: Journal<{ doc: SolidDoc | null }>;
}
export interface CraftSolidResult {
  state: CraftSolidState; artifacts: Artifact[]; report: CraftReport;
  summary: string; data?: unknown;
}
export const createCraftSolidState = (): CraftSolidState => {
  const doc = { doc: null };
  return { doc: null, journal: createJournal(doc) };
};

// ------------------------------------------------------------------ helpers
const EPS = 1e-9;
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
function positive(name: string, v: number): number {
  if (!finite(v) || v <= 0) halt(`${name} must be a positive finite number (mm), got ${v}`);
  return v;
}
function segments(name: string, v: number | undefined, dflt = 32): number {
  const n = v === undefined ? dflt : v;
  if (!Number.isInteger(n) || n < 3 || n > 720) halt(`${name} segments must be an integer in [3,720], got ${v}`);
  return n;
}
const sub3 = (a: SolidVec3, b: SolidVec3): SolidVec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross3 = (a: SolidVec3, b: SolidVec3): SolidVec3 =>
  [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot3 = (a: SolidVec3, b: SolidVec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len3 = (a: SolidVec3) => Math.sqrt(dot3(a, a));
const fmt = (v: number, digits = 6): string => {
  const s = v.toFixed(digits);
  return Number(s) === 0 ? (0).toFixed(digits) : s;
};
const trimNum = (v: number, digits = 6): string => String(Number(fmt(v, digits)));

/** Indexed mesh builder with exact-coordinate vertex sharing (1e-7 mm grid). */
class MeshBuilder {
  vertices: SolidVec3[] = [];
  faces: Array<[number, number, number]> = [];
  private index = new Map<string, number>();
  vertex(p: SolidVec3): number {
    if (!p.every(Number.isFinite)) halt(`non-finite vertex [${p}]`);
    const q = p.map((c) => {
      const r = Math.round(c * 1e7) / 1e7;
      return r === 0 ? 0 : r;
    }) as SolidVec3;
    const key = q.join(',');
    let id = this.index.get(key);
    if (id === undefined) { id = this.vertices.length; this.vertices.push(q); this.index.set(key, id); }
    return id;
  }
  tri(a: number, b: number, c: number): void {
    if (a === b || b === c || a === c) halt('internal: degenerate triangle with repeated vertex');
    this.faces.push([a, b, c]);
  }
  /** Quad a-b-c-d (CCW seen from outside). Degenerate halves (pole fans) skip. */
  quad(a: number, b: number, c: number, d: number): void {
    if (a !== b && b !== c && a !== c) this.faces.push([a, b, c]);
    if (a !== c && c !== d && a !== d) this.faces.push([a, c, d]);
  }
  triPts(a: SolidVec3, b: SolidVec3, c: SolidVec3): void {
    this.tri(this.vertex(a), this.vertex(b), this.vertex(c));
  }
  quadPts(a: SolidVec3, b: SolidVec3, c: SolidVec3, d: SolidVec3): void {
    this.quad(this.vertex(a), this.vertex(b), this.vertex(c), this.vertex(d));
  }
  build(): SolidMesh { return { vertices: this.vertices, faces: this.faces }; }
}

// ------------------------------------------------------------------ builders
export function box(w: number, d: number, h: number): SolidMesh {
  positive('box width', w); positive('box depth', d); positive('box height', h);
  const b = new MeshBuilder();
  const c: SolidVec3[] = [
    [0, 0, 0], [w, 0, 0], [w, d, 0], [0, d, 0],
    [0, 0, h], [w, 0, h], [w, d, h], [0, d, h],
  ].map((p) => p as SolidVec3);
  const id = c.map((p) => b.vertex(p));
  b.quad(id[0], id[3], id[2], id[1]); // bottom -z
  b.quad(id[4], id[5], id[6], id[7]); // top +z
  b.quad(id[0], id[1], id[5], id[4]); // front -y
  b.quad(id[1], id[2], id[6], id[5]); // right +x
  b.quad(id[2], id[3], id[7], id[6]); // back +y
  b.quad(id[3], id[0], id[4], id[7]); // left -x
  return b.build();
}

export function cylinder(r: number, h: number, seg = 32): SolidMesh {
  positive('cylinder radius', r); positive('cylinder height', h);
  const n = segments('cylinder', seg);
  const b = new MeshBuilder();
  const ring = (z: number) => Array.from({ length: n }, (_, i) => {
    const a = (i / n) * 2 * Math.PI;
    return b.vertex([r * Math.cos(a), r * Math.sin(a), z]);
  });
  const bot = ring(0), top = ring(h);
  const cb = b.vertex([0, 0, 0]), ct = b.vertex([0, 0, h]);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    b.quad(bot[i], bot[j], top[j], top[i]);
    b.tri(cb, bot[j], bot[i]);
    b.tri(ct, top[i], top[j]);
  }
  return b.build();
}

export function cone(r: number, h: number, seg = 32): SolidMesh {
  positive('cone radius', r); positive('cone height', h);
  const n = segments('cone', seg);
  const b = new MeshBuilder();
  const base = Array.from({ length: n }, (_, i) => {
    const a = (i / n) * 2 * Math.PI;
    return b.vertex([r * Math.cos(a), r * Math.sin(a), 0]);
  });
  const apex = b.vertex([0, 0, h]), cb = b.vertex([0, 0, 0]);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    b.tri(base[i], base[j], apex);
    b.tri(cb, base[j], base[i]);
  }
  return b.build();
}

export function sphere(r: number, seg = 32): SolidMesh {
  positive('sphere radius', r);
  const lon = segments('sphere', seg);
  if (lon < 6) halt(`sphere segments must be >= 6, got ${seg}`);
  const lat = Math.max(3, Math.round(lon / 2));
  const b = new MeshBuilder();
  const top = b.vertex([0, 0, r]), bottom = b.vertex([0, 0, -r]);
  const rings: number[][] = [];
  for (let j = 1; j < lat; j++) {
    const phi = (j / lat) * Math.PI;
    rings.push(Array.from({ length: lon }, (_, i) => {
      const th = (i / lon) * 2 * Math.PI;
      return b.vertex([
        r * Math.sin(phi) * Math.cos(th), r * Math.sin(phi) * Math.sin(th), r * Math.cos(phi),
      ]);
    }));
  }
  for (let i = 0; i < lon; i++) {
    const j = (i + 1) % lon;
    b.tri(top, rings[0][i], rings[0][j]);
    b.tri(bottom, rings[lat - 2][j], rings[lat - 2][i]);
  }
  for (let j = 0; j + 1 < rings.length; j++) {
    for (let i = 0; i < lon; i++) {
      const k = (i + 1) % lon;
      b.quad(rings[j][i], rings[j + 1][i], rings[j + 1][k], rings[j][k]);
    }
  }
  return b.build();
}

// ------------------------------------------------------- 2D polygon utilities
const cross2 = (a: Vec2, b: Vec2, c: Vec2) =>
  (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
const signedArea2 = (pts: Vec2[]) =>
  pts.reduce((s, p, i) => {
    const q = pts[(i + 1) % pts.length];
    return s + p[0] * q[1] - q[0] * p[1];
  }, 0) / 2;

function cleanPolygon(points: Vec2[], what: string): Vec2[] {
  if (!Array.isArray(points) || points.length < 3) halt(`${what} needs at least 3 points`);
  let pts = points.map((p) => {
    if (!Array.isArray(p) || p.length !== 2 || !p.every(Number.isFinite))
      halt(`${what} point must be [x,y] finite, got ${JSON.stringify(p)}`);
    return [p[0], p[1]] as Vec2;
  });
  if (pts.length > 2000) halt(`${what} polygon too large (${pts.length} points, max 2000)`);
  const same = (a: Vec2, b: Vec2) => Math.abs(a[0] - b[0]) < EPS && Math.abs(a[1] - b[1]) < EPS;
  if (pts.length > 1 && same(pts[0], pts[pts.length - 1])) pts = pts.slice(0, -1);
  pts = pts.filter((p, i) => i === 0 || !same(p, pts[i - 1]));
  // Remove collinear points lying between neighbours; a collinear spike
  // (direction reversal) is a degenerate polygon, not a removable point.
  let changed = true;
  while (changed && pts.length >= 3) {
    changed = false;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[(i - 1 + pts.length) % pts.length], p = pts[i], c = pts[(i + 1) % pts.length];
      const scale = Math.max(1, Math.abs(a[0]), Math.abs(a[1]), Math.abs(p[0]), Math.abs(p[1]));
      if (Math.abs(cross2(a, p, c)) <= 1e-10 * scale * scale) {
        const dot = (p[0] - a[0]) * (c[0] - p[0]) + (p[1] - a[1]) * (c[1] - p[1]);
        if (dot < 0) halt(`${what} polygon has a collinear spike at [${p}]`);
        pts.splice(i, 1); changed = true; break;
      }
    }
  }
  if (pts.length < 3) halt(`${what} polygon degenerates to fewer than 3 points`);
  if (Math.abs(signedArea2(pts)) < EPS) halt(`${what} polygon has zero area`);
  // Simplicity: non-adjacent edges must not intersect or touch.
  const n = pts.length;
  const orient = (a: Vec2, b: Vec2, c: Vec2) => Math.sign(cross2(a, b, c));
  const onSeg = (a: Vec2, b: Vec2, c: Vec2) => // b on ac (collinear assumed)
    b[0] >= Math.min(a[0], c[0]) - EPS && b[0] <= Math.max(a[0], c[0]) + EPS &&
    b[1] >= Math.min(a[1], c[1]) - EPS && b[1] <= Math.max(a[1], c[1]) + EPS;
  const intersect = (p1: Vec2, p2: Vec2, p3: Vec2, p4: Vec2) => {
    const o1 = orient(p1, p2, p3), o2 = orient(p1, p2, p4);
    const o3 = orient(p3, p4, p1), o4 = orient(p3, p4, p2);
    if (o1 !== o2 && o3 !== o4) return true;
    return (o1 === 0 && onSeg(p1, p3, p2)) || (o2 === 0 && onSeg(p1, p4, p2)) ||
      (o3 === 0 && onSeg(p3, p1, p4)) || (o4 === 0 && onSeg(p3, p2, p4));
  };
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (j === i + 1 || (i === 0 && j === n - 1)) continue; // adjacent
      if (intersect(pts[i], pts[(i + 1) % n], pts[j], pts[(j + 1) % n]))
        halt(`${what} polygon is self-intersecting (edges ${i} and ${j})`);
    }
  }
  return pts;
}

/** Ear-clipping triangulation; returns CCW triangles as indices into pts. */
function triangulatePolygon(ptsIn: Vec2[]): Array<[number, number, number]> {
  const order = ptsIn.map((_, i) => i);
  if (signedArea2(ptsIn) < 0) order.reverse(); // normalise to CCW
  const tris: Array<[number, number, number]> = [];
  const idx = [...order];
  const tol = 1e-10;
  const inTri = (p: Vec2, a: Vec2, b: Vec2, c: Vec2) =>
    cross2(a, b, p) >= -tol && cross2(b, c, p) >= -tol && cross2(c, a, p) >= -tol;
  let guard = 0;
  while (idx.length > 3) {
    if (++guard > ptsIn.length * ptsIn.length + 10)
      halt('polygon triangulation failed (non-simple polygon?)');
    let clipped = false;
    for (let i = 0; i < idx.length; i++) {
      const ia = idx[(i - 1 + idx.length) % idx.length], ib = idx[i], ic = idx[(i + 1) % idx.length];
      const a = ptsIn[ia], b = ptsIn[ib], c = ptsIn[ic];
      if (cross2(a, b, c) <= tol) continue; // reflex or collinear
      let ear = true;
      for (const j of idx) {
        if (j === ia || j === ib || j === ic) continue;
        if (inTri(ptsIn[j], a, b, c)) { ear = false; break; }
      }
      if (!ear) continue;
      tris.push([ia, ib, ic]);
      idx.splice(i, 1);
      clipped = true;
      break;
    }
    if (!clipped) halt('polygon triangulation found no ear (non-simple polygon?)');
  }
  tris.push([idx[0], idx[1], idx[2]]);
  return tris;
}

export function extrudePolygon(points: Vec2[], height: number): SolidMesh {
  positive('extrude height', height);
  const pts = cleanPolygon(points, 'extrude');
  const ccw = signedArea2(pts) > 0 ? pts : [...pts].reverse();
  const capTris = triangulatePolygon(ccw);
  const b = new MeshBuilder();
  const bot = ccw.map((p) => b.vertex([p[0], p[1], 0]));
  const top = ccw.map((p) => b.vertex([p[0], p[1], height]));
  for (const [i, j, k] of capTris) {
    b.tri(top[i], top[j], top[k]); // +z
    b.tri(bot[i], bot[k], bot[j]); // -z
  }
  for (let i = 0; i < ccw.length; i++) {
    const j = (i + 1) % ccw.length;
    b.quad(bot[i], bot[j], top[j], top[i]);
  }
  return b.build();
}

export function revolveProfile(points: Vec2[], seg = 32): SolidMesh {
  const n = segments('revolve', seg);
  if (!Array.isArray(points) || points.length < 2) halt('revolve profile needs at least 2 points [r,y]');
  let pts = points.map((p) => {
    if (!Array.isArray(p) || p.length !== 2 || !p.every(Number.isFinite))
      halt(`revolve profile point must be [r,y] finite, got ${JSON.stringify(p)}`);
    if (p[0] < 0) halt(`revolve profile radius must be >= 0, got ${p[0]}`);
    return [p[0], p[1]] as Vec2;
  });
  pts = pts.filter((p, i) => i === 0 || Math.abs(p[0] - pts[i - 1][0]) > EPS || Math.abs(p[1] - pts[i - 1][1]) > EPS);
  if (pts.length < 2) halt('revolve profile degenerates to one point');
  const asc = pts.every((p, i) => i === 0 || p[1] >= pts[i - 1][1] - EPS);
  const desc = pts.every((p, i) => i === 0 || p[1] <= pts[i - 1][1] + EPS);
  if (!asc && !desc) halt('revolve profile y must be monotonic (r as a function of y); non-monotonic profile unsupported');
  if (desc && !asc) pts = [...pts].reverse();
  if (pts[pts.length - 1][1] - pts[0][1] <= EPS) halt('revolve profile has zero height in y');
  pts.forEach((p, i) => {
    if (p[0] <= EPS && i > 0 && i < pts.length - 1)
      halt('revolve profile touches the axis at an interior point (pinched solid) — unsupported');
    if (p[0] <= EPS && i > 0 && pts[i - 1][0] <= EPS)
      halt('revolve profile has an axis segment (consecutive r=0 points) — unsupported');
  });
  const b = new MeshBuilder();
  const rings = pts.map(([r, y]) => {
    if (r <= EPS) {
      const pole = b.vertex([0, y, 0]);
      return Array.from({ length: n }, () => pole);
    }
    return Array.from({ length: n }, (_, i) => {
      const a = (i / n) * 2 * Math.PI;
      return b.vertex([r * Math.cos(a), y, r * Math.sin(a)]);
    });
  });
  for (let j = 0; j + 1 < rings.length; j++) {
    for (let i = 0; i < n; i++) {
      const k = (i + 1) % n;
      b.quad(rings[j][i], rings[j + 1][i], rings[j + 1][k], rings[j][k]);
    }
  }
  // Flat disk caps where an end ring has r > 0 (r = 0 ends are already poles).
  if (pts[0][0] > EPS) {
    const c = b.vertex([0, pts[0][1], 0]);
    for (let i = 0; i < n; i++) b.tri(c, rings[0][i], rings[0][(i + 1) % n]); // -y
  }
  const last = pts.length - 1;
  if (pts[last][0] > EPS) {
    const c = b.vertex([0, pts[last][1], 0]);
    for (let i = 0; i < n; i++) b.tri(c, rings[last][(i + 1) % n], rings[last][i]); // +y
  }
  return b.build();
}
export const buildBox = box;
export const buildCylinder = cylinder;
export const buildCone = cone;
export const buildSphere = sphere;

// ------------------------------------------------------------ box operations
const SELECTOR_AXIS: Record<string, [number, number]> = {
  right: [0, 1], left: [0, -1], back: [1, 1], front: [1, -1], top: [2, 1], bottom: [2, -1],
};
function validateSelector(raw: string, op: string): SolidSelector {
  const s = raw.trim().toLowerCase() as SolidSelector;
  if (!SELECTORS.includes(s))
    halt(`${op}: unknown selector "${raw}" (top|bottom|front|back|left|right|outer|longest_edges)`);
  return s;
}
function faceSelector(raw: string, op: string): SolidSelector {
  const s = validateSelector(raw, op);
  if (!FACE_SELECTORS.includes(s))
    halt(`${op}(${s}) unsupported: only a single face selector (top|bottom|front|back|left|right) is implemented`);
  return s;
}
/** Map a canonical mesh (face of interest = +z, dims [W,D,H]) onto the
 *  selected face of a box with dims [w,d,h]. Mirroring flips winding. */
function mapCanonical(mesh: SolidMesh, dims: SolidVec3, selector: SolidSelector): SolidMesh {
  const [axis, sign] = SELECTOR_AXIS[selector];
  const [u, v] = axis === 2 ? [0, 1] : axis === 0 ? [1, 2] : [2, 0];
  const b = new MeshBuilder();
  const ids = mesh.vertices.map((p) => {
    const world: SolidVec3 = [0, 0, 0];
    world[u] = p[0]; world[v] = p[1];
    world[axis] = sign > 0 ? p[2] : dims[axis] - p[2];
    return b.vertex(world);
  });
  for (const [i, j, k] of mesh.faces) {
    if (sign > 0) b.tri(ids[i], ids[j], ids[k]);
    else b.tri(ids[i], ids[k], ids[j]);
  }
  return b.build();
}
const canonicalDims = (dims: SolidVec3, selector: SolidSelector): SolidVec3 => {
  const [axis] = SELECTOR_AXIS[selector];
  const [u, v] = axis === 2 ? [0, 1] : axis === 0 ? [1, 2] : [2, 0];
  return [dims[u], dims[v], dims[axis]];
};

/** Chamfer the perimeter edges of one box face by distance d (45° chamfer). */
export function bevelBox(w: number, d: number, h: number, selectorRaw: string, dist: number): SolidMesh {
  positive('box width', w); positive('box depth', d); positive('box height', h);
  positive('bevel distance', dist);
  const selector = faceSelector(selectorRaw, 'bevel');
  const dims: SolidVec3 = [w, d, h];
  const [W, D, H] = canonicalDims(dims, selector);
  if (2 * dist >= Math.min(W, D))
    halt(`bevel distance ${dist} too large: inset face would vanish (needs 2d < ${Math.min(W, D)})`);
  if (dist >= H) halt(`bevel distance ${dist} must be < box extent ${H} along the face normal`);
  const b = new MeshBuilder();
  const B: SolidVec3[] = [[0, 0, 0], [W, 0, 0], [W, D, 0], [0, D, 0]];
  const R: SolidVec3[] = B.map(([x, y]) => [x, y, H - dist] as SolidVec3);
  const T: SolidVec3[] = [
    [dist, dist, H], [W - dist, dist, H], [W - dist, D - dist, H], [dist, D - dist, H],
  ];
  const [bi, ri, ti] = [B, R, T].map((ring) => ring.map((p) => b.vertex(p)));
  b.quad(bi[0], bi[3], bi[2], bi[1]);
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    b.quad(bi[i], bi[j], ri[j], ri[i]); // side wall
    b.quad(ri[i], ri[j], ti[j], ti[i]); // chamfer
  }
  b.quad(ti[0], ti[1], ti[2], ti[3]);
  return mapCanonical(b.build(), dims, selector);
}

/** Hollow box: the selected face is opened, all walls keep thickness t. */
export function shellBox(w: number, d: number, h: number, selectorRaw: string, t: number): SolidMesh {
  positive('box width', w); positive('box depth', d); positive('box height', h);
  positive('shell thickness', t);
  const selector = faceSelector(selectorRaw, 'shell');
  const dims: SolidVec3 = [w, d, h];
  const [W, D, H] = canonicalDims(dims, selector);
  if (2 * t >= Math.min(W, D))
    halt(`shell thickness ${t} too large: cavity would vanish (needs 2t < ${Math.min(W, D)})`);
  if (t >= H) halt(`shell thickness ${t} must be < box extent ${H} along the face normal`);
  const b = new MeshBuilder();
  const B: SolidVec3[] = [[0, 0, 0], [W, 0, 0], [W, D, 0], [0, D, 0]];
  const O: SolidVec3[] = B.map(([x, y]) => [x, y, H] as SolidVec3);
  const I: SolidVec3[] = [[t, t, H], [W - t, t, H], [W - t, D - t, H], [t, D - t, H]];
  const F: SolidVec3[] = I.map(([x, y]) => [x, y, t] as SolidVec3);
  const [bi, oi, ii, fi] = [B, O, I, F].map((ring) => ring.map((p) => b.vertex(p)));
  b.quad(bi[0], bi[3], bi[2], bi[1]); // outer closed face
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    b.quad(bi[i], bi[j], oi[j], oi[i]); // outer wall
    b.quad(oi[i], oi[j], ii[j], ii[i]); // rim
    b.quad(ii[i], ii[j], fi[j], fi[i]); // inner wall (normal into cavity)
  }
  b.quad(fi[0], fi[1], fi[2], fi[3]); // cavity floor
  return mapCanonical(b.build(), dims, selector);
}

/**
 * Vertical cylindrical through-hole in a box (genus-1). The circle must lie
 * strictly inside the top face and the tool must span the full height;
 * anything else HALTs rather than approximating a partial intersection.
 */
export function cutCylinderThroughBox(
  w: number, d: number, h: number, r: number, toolH: number, at: SolidVec3, seg = 32,
): SolidMesh {
  positive('box width', w); positive('box depth', d); positive('box height', h);
  positive('cut cylinder radius', r); positive('cut cylinder height', toolH);
  if (!Array.isArray(at) || at.length !== 3 || !at.every(Number.isFinite))
    halt(`cut position must be "at x,y,z" finite, got ${JSON.stringify(at)}`);
  const [cx, cy, cz] = at;
  if (cx - r <= EPS || cx + r >= w - EPS || cy - r <= EPS || cy + r >= d - EPS)
    halt(`cut hole (centre ${cx},${cy} r=${r}) is not strictly inside the top face ${w}x${d}`);
  if (cz > EPS || cz + toolH < h - EPS)
    halt(`cut cylinder at z=${cz} height ${toolH} does not span the box height ${h} (blind/partial cuts unsupported)`);
  let n = segments('cut cylinder', seg);
  n = Math.max(8, Math.ceil(n / 4) * 4); // cardinal tangent points must exist
  const b = new MeshBuilder();
  const xs = [0, cx - r, cx, cx + r, w];
  const ys = [0, cy - r, cy, cy + r, d];
  const gridTop = (x: number, y: number) => b.vertex([x, y, h]);
  const gridBot = (x: number, y: number) => b.vertex([x, y, 0]);
  // Top/bottom faces: 4x4 grid minus the central 2x2 block (the hole square).
  for (let ix = 0; ix < 4; ix++) {
    for (let iy = 0; iy < 4; iy++) {
      if ((ix === 1 || ix === 2) && (iy === 1 || iy === 2)) continue;
      const [x0, x1, y0, y1] = [xs[ix], xs[ix + 1], ys[iy], ys[iy + 1]];
      b.quad(gridTop(x0, y0), gridTop(x1, y0), gridTop(x1, y1), gridTop(x0, y1));
      b.quad(gridBot(x0, y0), gridBot(x0, y1), gridBot(x1, y1), gridBot(x1, y0));
    }
  }
  const circTop: number[] = [], circBot: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * 2 * Math.PI;
    circTop.push(b.vertex([cx + r * Math.cos(a), cy + r * Math.sin(a), h]));
    circBot.push(b.vertex([cx + r * Math.cos(a), cy + r * Math.sin(a), 0]));
  }
  // Corner fans fill square-minus-circle; arc index ranges per corner
  // (CCW boundary order, fan from the corner vertex).
  const q = n / 4;
  const corners: Array<{ corner: Vec2; from: number; to: number }> = [
    { corner: [cx - r, cy - r], from: 3 * q, to: 2 * q }, // BL: bottom tangent -> left tangent
    { corner: [cx + r, cy - r], from: 0, to: -q },        // BR: right tangent -> bottom tangent
    { corner: [cx + r, cy + r], from: q, to: 0 },         // TR: top tangent -> right tangent
    { corner: [cx - r, cy + r], from: 2 * q, to: q },     // TL: left tangent -> top tangent
  ];
  const atIdx = (arr: number[], i: number) => arr[((i % n) + n) % n];
  for (const { corner, from, to } of corners) {
    const cTop = gridTop(corner[0], corner[1]);
    const cBot = gridBot(corner[0], corner[1]);
    for (let i = from; i > to; i--) {
      b.tri(cTop, atIdx(circTop, i), atIdx(circTop, i - 1));
      b.tri(cBot, atIdx(circBot, i - 1), atIdx(circBot, i));
    }
  }
  // Inner hole wall (normal toward the axis).
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    b.quad(circTop[i], circTop[j], circBot[j], circBot[i]);
  }
  // Outer walls, subdivided at grid lines so every edge pairs exactly.
  for (let i = 0; i < 4; i++) {
    b.quadPts([xs[i], 0, 0], [xs[i + 1], 0, 0], [xs[i + 1], 0, h], [xs[i], 0, h]); // front
    b.quadPts([xs[i + 1], d, 0], [xs[i], d, 0], [xs[i], d, h], [xs[i + 1], d, h]); // back
    b.quadPts([0, ys[i + 1], 0], [0, ys[i], 0], [0, ys[i], h], [0, ys[i + 1], h]); // left
    b.quadPts([w, ys[i], 0], [w, ys[i + 1], 0], [w, ys[i + 1], h], [w, ys[i], h]); // right
  }
  return b.build();
}

// ------------------------------------------------------------------ inspect
function assertMeshStructure(mesh: SolidMesh): SolidMesh {
  if (!mesh || !Array.isArray(mesh.vertices) || !Array.isArray(mesh.faces) ||
      mesh.vertices.length < 4 || mesh.faces.length < 4)
    halt('solid mesh needs vertices[] and faces[] (at least a tetrahedron)');
  mesh.vertices.forEach((v, i) => {
    if (!Array.isArray(v) || v.length !== 3 || !v.every(Number.isFinite))
      halt(`solid mesh vertex ${i} is not a finite [x,y,z]`);
  });
  mesh.faces.forEach((f, i) => {
    if (!Array.isArray(f) || f.length !== 3 ||
        f.some((ix) => !Number.isInteger(ix) || ix < 0 || ix >= mesh.vertices.length))
      halt(`solid mesh face ${i} has an out-of-range index`);
  });
  return mesh;
}

/** Deterministic canonical hash: invariant under vertex/face reordering.
 *  FNV-1a 64-bit over the canonical serialization (not cryptographic). */
export function canonicalSolidHash(mesh: SolidMesh): string {
  assertMeshStructure(mesh);
  const order = mesh.vertices.map((_, i) => i).sort((a, b) => {
    const va = mesh.vertices[a], vb = mesh.vertices[b];
    return va[0] - vb[0] || va[1] - vb[1] || va[2] - vb[2];
  });
  const remap = new Map(order.map((old, i) => [old, i]));
  const verts = order.map((old) => mesh.vertices[old].map((c) => fmt(c)).join(',')).join(';');
  const faces = mesh.faces.map((f) => {
    const g = f.map((ix) => remap.get(ix)!) as [number, number, number];
    const m = g.indexOf(Math.min(...g));
    return [g[m], g[(m + 1) % 3], g[(m + 2) % 3]];
  }).sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2])
    .map((f) => f.join(',')).join(';');
  const text = `v:${verts}|f:${faces}`;
  let hash = 14695981039346656037n;
  const prime = 1099511628211n, mask = (1n << 64n) - 1n;
  for (let i = 0; i < text.length; i++) {
    hash ^= BigInt(text.charCodeAt(i));
    hash = (hash * prime) & mask;
  }
  return `fnv1a64:${hash.toString(16).padStart(16, '0')}`;
}

export function inspectSolid(mesh: SolidMesh): SolidInspection {
  assertMeshStructure(mesh);
  const V = mesh.vertices.length, F = mesh.faces.length;
  const undirected = new Map<string, number>();
  const directed = new Map<string, number>();
  const used = new Array<boolean>(V).fill(false);
  let degenerate = 0, volume6 = 0, area = 0;
  const min: SolidVec3 = [Infinity, Infinity, Infinity];
  const max: SolidVec3 = [-Infinity, -Infinity, -Infinity];
  for (const v of mesh.vertices) {
    for (let i = 0; i < 3; i++) { min[i] = Math.min(min[i], v[i]); max[i] = Math.max(max[i], v[i]); }
  }
  for (const f of mesh.faces) {
    const [a, b, c] = f.map((ix) => mesh.vertices[ix]);
    f.forEach((ix) => { used[ix] = true; });
    const nrm = cross3(sub3(b, a), sub3(c, a));
    const twiceArea = len3(nrm);
    if (f[0] === f[1] || f[1] === f[2] || f[0] === f[2] || twiceArea <= 1e-12) degenerate++;
    area += twiceArea / 2;
    volume6 += dot3(a, cross3(b, c));
    for (let i = 0; i < 3; i++) {
      const u = f[i], v = f[(i + 1) % 3];
      if (u === v) continue;
      const dk = `${u}>${v}`, uk = u < v ? `${u}-${v}` : `${v}-${u}`;
      directed.set(dk, (directed.get(dk) ?? 0) + 1);
      undirected.set(uk, (undirected.get(uk) ?? 0) + 1);
    }
  }
  let open = 0, nonManifold = 0;
  for (const count of undirected.values()) {
    if (count === 1) open++;
    else if (count > 2) nonManifold++;
  }
  let directedDup = 0;
  for (const count of directed.values()) if (count > 1) directedDup++;
  nonManifold += directedDup;
  const pairingOk = open === 0 && nonManifold === 0 &&
    [...directed.keys()].every((k) => {
      const [u, v] = k.split('>');
      return directed.get(`${v}>${u}`) === 1;
    });
  const isolated = used.filter((u) => !u).length;
  const euler = V - undirected.size + F;
  const signedVolume = volume6 / 6;
  const manifold = nonManifold === 0 && degenerate === 0;
  const watertight = manifold && open === 0 && isolated === 0;
  const errors: string[] = [];
  if (open) errors.push(`${open} open boundary edge(s)`);
  if (nonManifold) errors.push(`${nonManifold} non-manifold edge(s)`);
  if (degenerate) errors.push(`${degenerate} degenerate face(s)`);
  if (isolated) errors.push(`${isolated} isolated vertex/vertices`);
  if (signedVolume <= 0) errors.push(`signed volume ${signedVolume} <= 0 (inverted or flat mesh)`);
  const genus = watertight && Number.isInteger((2 - euler) / 2) && (2 - euler) / 2 >= 0
    ? (2 - euler) / 2 : null;
  const hash = canonicalSolidHash(mesh);
  return {
    verified: false,
    ok: watertight && signedVolume > 0,
    errors,
    vertexCount: V, triangleCount: F, faceCount: F, edgeCount: undirected.size,
    eulerCharacteristic: euler, genus,
    manifold, watertight, directedEdgePairingOk: pairingOk,
    openBoundaryEdgeCount: open, nonManifoldEdgeCount: nonManifold,
    degenerateFaceCount: degenerate, isolatedVertexCount: isolated,
    signedVolumeMm3: signedVolume, volumeMm3: Math.abs(signedVolume),
    surfaceAreaMm2: area,
    bbox: { min, max, size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]] },
    hash, canonicalHash: hash,
  };
}
function assertSolid(mesh: SolidMesh, what: string): SolidInspection {
  const insp = inspectSolid(mesh);
  if (!insp.ok) halt(`${what} produced a non-manifold/non-watertight candidate: ${insp.errors.join('; ')}`);
  return insp;
}

/** Area-weighted smooth vertex normals (export/scene shading). */
function vertexNormals(mesh: SolidMesh): SolidVec3[] {
  const normals: SolidVec3[] = mesh.vertices.map(() => [0, 0, 0]);
  for (const f of mesh.faces) {
    const [a, b, c] = f.map((ix) => mesh.vertices[ix]);
    const n = cross3(sub3(b, a), sub3(c, a));
    for (const ix of f) {
      normals[ix][0] += n[0]; normals[ix][1] += n[1]; normals[ix][2] += n[2];
    }
  }
  return normals.map((n) => {
    const l = len3(n);
    return l > EPS ? [n[0] / l, n[1] / l, n[2] / l] as SolidVec3 : [0, 0, 1];
  });
}

// ------------------------------------------------------------------ exports
const safeName = (name: string) =>
  name.replace(/[^\w\u0600-\u06FF-]+/g, '-').replace(/^-+|-+$/g, '') || 'solid';

export function exportStl(mesh: SolidMesh, name = 'solid'): string {
  assertMeshStructure(mesh);
  const lines = [`solid ${safeName(name)}`];
  for (const f of mesh.faces) {
    const [a, b, c] = f.map((ix) => mesh.vertices[ix]);
    const n = cross3(sub3(b, a), sub3(c, a));
    const l = len3(n) || 1;
    lines.push(`  facet normal ${fmt(n[0] / l)} ${fmt(n[1] / l)} ${fmt(n[2] / l)}`);
    lines.push('    outer loop');
    for (const p of [a, b, c]) lines.push(`      vertex ${fmt(p[0])} ${fmt(p[1])} ${fmt(p[2])}`);
    lines.push('    endloop', '  endfacet');
  }
  lines.push(`endsolid ${safeName(name)}`);
  return lines.join('\n') + '\n';
}

export function exportSolidObj(mesh: SolidMesh, name = 'solid'): string {
  assertMeshStructure(mesh);
  const normals = vertexNormals(mesh);
  const lines = [
    '# Mizan Craft solid3d OBJ — units: mm (verified: false)',
    `o ${safeName(name)}`,
  ];
  for (const v of mesh.vertices) lines.push(`v ${fmt(v[0])} ${fmt(v[1])} ${fmt(v[2])}`);
  for (const n of normals) lines.push(`vn ${fmt(n[0])} ${fmt(n[1])} ${fmt(n[2])}`);
  for (const f of mesh.faces)
    lines.push(`f ${f.map((ix) => `${ix + 1}//${ix + 1}`).join(' ')}`);
  return lines.join('\n') + '\n';
}

function base64(bytes: Uint8Array): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let s = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i], b = bytes[i + 1] ?? 0, c = bytes[i + 2] ?? 0;
    s += chars[a >> 2] + chars[((a & 3) << 4) | (b >> 4)] +
      (i + 1 < bytes.length ? chars[((b & 15) << 2) | (c >> 6)] : '=') +
      (i + 2 < bytes.length ? chars[c & 63] : '=');
  }
  return s;
}

/** glTF 2.0 JSON. Positions are converted mm -> m (glTF unit convention);
 *  the source unit is recorded in extras. */
export function exportSolidGltf(mesh: SolidMesh, name = 'solid'): string {
  assertMeshStructure(mesh);
  const insp = inspectSolid(mesh);
  const normals = vertexNormals(mesh);
  const pos = new Float32Array(mesh.vertices.flatMap((v) => v.map((c) => c / 1000)));
  const nor = new Float32Array(normals.flat());
  const idx = new Uint32Array(mesh.faces.flat());
  const parts = [pos, nor, idx].map(
    (a) => new Uint8Array(a.buffer, a.byteOffset, a.byteLength));
  const total = parts.reduce((s, p) => s + p.length, 0);
  const buffer = new Uint8Array(total);
  const views: unknown[] = [];
  let offset = 0;
  parts.forEach((p, i) => {
    buffer.set(p, offset);
    views.push({ buffer: 0, byteOffset: offset, byteLength: p.length, target: i < 2 ? 34962 : 34963 });
    offset += p.length;
  });
  return JSON.stringify({
    asset: { version: '2.0', generator: 'Mizan Craft solid3d (verified: false)' },
    extras: { units: 'm', sourceUnits: 'mm', verified: false, hash: insp.hash },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ name: safeName(name), mesh: 0 }],
    meshes: [{
      name: safeName(name),
      primitives: [{
        attributes: { POSITION: 0, NORMAL: 1 }, indices: 2, material: 0, mode: 4,
      }],
    }],
    materials: [{
      name: 'solid',
      pbrMetallicRoughness: {
        baseColorFactor: [0.72, 0.76, 0.82, 1], metallicFactor: 0.15, roughnessFactor: 0.45,
      },
      doubleSided: false,
    }],
    buffers: [{
      uri: `data:application/octet-stream;base64,${base64(buffer)}`, byteLength: buffer.length,
    }],
    bufferViews: views,
    accessors: [
      {
        bufferView: 0, componentType: 5126, count: mesh.vertices.length, type: 'VEC3',
        min: insp.bbox.min.map((c) => c / 1000), max: insp.bbox.max.map((c) => c / 1000),
      },
      { bufferView: 1, componentType: 5126, count: normals.length, type: 'VEC3' },
      { bufferView: 2, componentType: 5125, count: idx.length, type: 'SCALAR' },
    ],
  }, null, 2);
}

const escapeXml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Orthographic blueprint: Top (X×Y), Front (X×Z), Side (Y×Z) projected
 *  triangle edges with overall dimension labels in mm. */
export function blueprintSvg(mesh: SolidMesh, opts: { title?: string } = {}): string {
  assertMeshStructure(mesh);
  const insp = inspectSolid(mesh);
  const { min, size } = insp.bbox;
  const edgeKeys = new Set<string>();
  const edges: Array<[number, number]> = [];
  for (const f of mesh.faces) {
    for (let i = 0; i < 3; i++) {
      const u = f[i], v = f[(i + 1) % 3];
      const key = u < v ? `${u}-${v}` : `${v}-${u}`;
      if (!edgeKeys.has(key)) { edgeKeys.add(key); edges.push([u, v]); }
    }
  }
  const views = [
    { title: 'Top', axes: 'X × Y', h: 0, v: 1 },
    { title: 'Front', axes: 'X × Z', h: 0, v: 2 },
    { title: 'Side', axes: 'Y × Z', h: 1, v: 2 },
  ];
  const W = 960, H = 460, panelW = 300, panelTop = 70, panelH = 300;
  const out: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`,
    `<rect x="0" y="0" width="${W}" height="${H}" fill="#ffffff"/>`,
    `<text x="20" y="32" font-family="sans-serif" font-size="18" fill="#16324f">${escapeXml(opts.title ?? 'Solid blueprint')}</text>`,
    `<text x="20" y="52" font-family="sans-serif" font-size="11" fill="#5a6b7a">units: mm · ${insp.triangleCount} triangles · Euler ${insp.eulerCharacteristic} · watertight: ${insp.watertight} · verified: false</text>`,
  ];
  views.forEach((view, vi) => {
    const x0 = 20 + vi * (panelW + 10);
    const extentH = Math.max(size[view.h], EPS), extentV = Math.max(size[view.v], EPS);
    const scale = Math.min((panelW - 70) / extentH, (panelH - 70) / extentV);
    const drawnW = extentH * scale, drawnH = extentV * scale;
    const ox = x0 + (panelW - drawnW) / 2, oy = panelTop + (panelH - drawnH) / 2;
    const px = (p: SolidVec3): Vec2 => [
      ox + (p[view.h] - min[view.h]) * scale,
      oy + drawnH - (p[view.v] - min[view.v]) * scale,
    ];
    out.push(`<text x="${x0 + panelW / 2}" y="${panelTop - 8}" text-anchor="middle" font-family="sans-serif" font-size="14" fill="#16324f">${view.title} (${view.axes})</text>`);
    out.push(`<rect x="${fmt(ox, 2)}" y="${fmt(oy, 2)}" width="${fmt(drawnW, 2)}" height="${fmt(drawnH, 2)}" fill="none" stroke="#b9c9d6" stroke-width="1"/>`);
    const seen = new Set<string>();
    const lines: string[] = [];
    for (const [u, v] of edges) {
      const a = px(mesh.vertices[u]), b = px(mesh.vertices[v]);
      if (Math.abs(a[0] - b[0]) < 0.01 && Math.abs(a[1] - b[1]) < 0.01) continue;
      const ka = `${fmt(a[0], 2)},${fmt(a[1], 2)}`, kb = `${fmt(b[0], 2)},${fmt(b[1], 2)}`;
      const key = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
      if (seen.has(key)) continue;
      seen.add(key);
      lines.push(`<line x1="${fmt(a[0], 2)}" y1="${fmt(a[1], 2)}" x2="${fmt(b[0], 2)}" y2="${fmt(b[1], 2)}" stroke="#24507a" stroke-width="1"/>`);
    }
    out.push(...lines.sort());
    const dimH = `${trimNum(size[view.h], 3)} mm`;
    const dimV = `${trimNum(size[view.v], 3)} mm`;
    out.push(`<text x="${fmt(ox + drawnW / 2, 2)}" y="${fmt(oy + drawnH + 22, 2)}" text-anchor="middle" font-family="sans-serif" font-size="12" fill="#333333">${dimH}</text>`);
    out.push(`<text x="${fmt(ox - 10, 2)}" y="${fmt(oy + drawnH / 2, 2)}" text-anchor="middle" font-family="sans-serif" font-size="12" fill="#333333" transform="rotate(-90 ${fmt(ox - 10, 2)} ${fmt(oy + drawnH / 2, 2)})">${dimV}</text>`);
  });
  out.push('</svg>');
  return out.join('\n') + '\n';
}
export const exportBlueprintSvg = blueprintSvg;

// ------------------------------------------------------------ scene bridge
export interface SolidToSceneOptions {
  albedo?: Vec3; metallic?: number; roughness?: number;
}
/**
 * Bridge to craftScene3d: ONE mesh node {id:'solid', kind:'mesh', mesh,
 * material:'solid'}. Coordinates stay in mm in the mesh; the transform is
 * identity except a uniform scale s = 2 / max(bbox size), so the largest
 * bbox extent is ~2 scene units, and the camera targets the scaled bbox
 * centre from a diagonal offset so the solid is framed at any mm scale.
 * (Z-up solid axes are kept as-is; the camera framing accounts for it.)
 */
export function solidToScene3d(mesh: SolidMesh, opts: SolidToSceneOptions = {}): Scene3DIR {
  assertMeshStructure(mesh);
  const insp = inspectSolid(mesh);
  const albedo = opts.albedo ?? [0.72, 0.76, 0.82];
  if (!Array.isArray(albedo) || albedo.length !== 3 || albedo.some((c) => !(c >= 0 && c <= 1)))
    halt('solidToScene3d albedo must be [r,g,b] in [0,1]');
  const metallic = opts.metallic ?? 0.15, roughness = opts.roughness ?? 0.45;
  if (!(metallic >= 0 && metallic <= 1) || !(roughness >= 0 && roughness <= 1))
    halt('solidToScene3d metallic/roughness must be in [0,1]');
  const maxDim = Math.max(...insp.bbox.size);
  if (!(maxDim > 0)) halt('solidToScene3d: degenerate bbox');
  const s = 2 / maxDim;
  const centre = insp.bbox.min.map((c, i) => (c + insp.bbox.size[i] / 2) * s) as Vec3;
  const diag = len3(insp.bbox.size) * s;
  const dist = Math.max(3.6, diag * 1.45);
  const dirRaw: Vec3 = [1, 0.65, 1.25];
  const dirLen = len3(dirRaw);
  const cameraPos = centre.map((c, i) => c + (dirRaw[i] / dirLen) * dist) as Vec3;
  const lightPos = centre.map((c, i) => c + [3, 5, 2.5][i]) as Vec3;
  return {
    kind: 'scene3d',
    materials: {
      solid: {
        id: 'solid', albedo, metallic, roughness, ior: 1.5, transmission: 0,
        emissive: [0, 0, 0], pattern: 'none', patternScale: 1,
      },
    },
    nodes: [{
      id: 'solid', kind: 'mesh', material: 'solid',
      mesh: {
        vertices: mesh.vertices.map((v) => [...v] as Vec3),
        faces: mesh.faces.map((f) => [...f] as [number, number, number]),
      },
      transform: { position: [0, 0, 0], rotationDeg: [0, 0, 0], scale: [s, s, s] },
    }],
    camera: {
      position: cameraPos, target: centre, fovDeg: 42, aperture: 0,
      focusDistance: dist,
    },
    lights: [
      {
        id: 'key', kind: 'area', position: lightPos, target: centre,
        color: [1, 1, 1], intensity: 18, size: 3,
      },
      {
        id: 'fill', kind: 'point',
        position: centre.map((c, i) => c + [-3.5, 1.5, 3][i]) as Vec3,
        target: centre, color: [0.9, 0.95, 1], intensity: 6, size: 1,
      },
    ],
    sky: { mode: 'studio', intensity: 0.55 },
  };
}

// ------------------------------------------------------------------ parser
const NUM_RE = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;
function parseNumbers(raw: string, what: string): number[] {
  const parts = raw.split(',').map((s) => s.trim()).filter((s) => s.length > 0);
  if (!parts.length || parts.some((p) => !NUM_RE.test(p)))
    halt(`${what}: expected comma-separated numbers, got "${raw}"`);
  return parts.map(Number);
}
function parsePoints(raw: string, what: string): Vec2[] {
  return raw.split(';').map((chunk) => {
    const nums = parseNumbers(chunk, what);
    if (nums.length !== 2) halt(`${what}: each point must be "x,y", got "${chunk.trim()}"`);
    return nums as Vec2;
  });
}
function splitPipe(spec: string): string[] {
  const parts: string[] = [];
  let depth = 0, cur = '';
  for (const ch of spec) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === '|' && depth === 0) { parts.push(cur); cur = ''; }
    else cur += ch;
  }
  if (depth !== 0) halt('solid pipe spec has unbalanced parentheses');
  parts.push(cur);
  return parts.map((p) => p.trim()).filter(Boolean);
}
interface BaseResult { mesh: SolidMesh; kind: string; params: Record<string, unknown> }

function extrudeFromKv(text: string): BaseResult {
  const heightM = text.match(/height\s*=\s*([+-]?[\d.]+(?:[eE][+-]?\d+)?)/i);
  const pointsM = text.match(/points\s*=\s*([+-]?[\d.,;\s eE+-]+?)(?=\s+[a-z_]+\s*=|$)/i);
  if (!heightM || !pointsM)
    halt('cad.extrude spec needs height=<mm> and points=x,y;x,y;... ');
  const height = Number(heightM[1]);
  const points = parsePoints(pointsM[1].trim(), 'extrude points');
  return { mesh: extrudePolygon(points, height), kind: 'extrude', params: { height, points } };
}
function revolveFromKv(text: string): BaseResult {
  const segM = text.match(/(?:seg|segments)\s*=\s*(\d+)/i);
  const pointsM = text.match(/points\s*=\s*([+-]?[\d.,;\s eE+-]+?)(?=\s+[a-z_]+\s*=|$)/i);
  if (!pointsM) halt('revolve spec needs points=r,y;r,y;... (optional seg=<n>)');
  const seg = segM ? Number(segM[1]) : 32;
  const points = parsePoints(pointsM[1].trim(), 'revolve points');
  return { mesh: revolveProfile(points, seg), kind: 'revolve', params: { segments: seg, points } };
}

function parseBase(segment: string): BaseResult {
  const text = segment.trim();
  const kv = text.match(/^(?:cad\.)?(extrude|revolve)\b(?!\s*\()/i);
  if (kv) return kv[1].toLowerCase() === 'extrude' ? extrudeFromKv(text) : revolveFromKv(text);
  const m = text.match(/^([a-zA-Z]+)\(([\s\S]*)\)$/);
  if (!m) halt(`solid pipe: cannot parse base "${segment}" (box|cylinder|cone|sphere|extrude|revolve)`);
  const name = m[1].toLowerCase(), inner = m[2].trim();
  switch (name) {
    case 'box': {
      const a = parseNumbers(inner, 'box(w,d,h)');
      if (a.length !== 3) halt(`box(w,d,h) needs 3 numbers, got ${a.length}`);
      return { mesh: box(a[0], a[1], a[2]), kind: 'box', params: { w: a[0], d: a[1], h: a[2] } };
    }
    case 'cylinder': case 'cone': {
      const a = parseNumbers(inner, `${name}(r,h,seg?)`);
      if (a.length < 2 || a.length > 3) halt(`${name}(r,h,seg?) needs 2-3 numbers, got ${a.length}`);
      const seg = a[2] ?? 32;
      const mesh = name === 'cylinder' ? cylinder(a[0], a[1], seg) : cone(a[0], a[1], seg);
      return { mesh, kind: name, params: { r: a[0], h: a[1], segments: seg } };
    }
    case 'sphere': {
      const a = parseNumbers(inner, 'sphere(r,seg?)');
      if (a.length < 1 || a.length > 2) halt(`sphere(r,seg?) needs 1-2 numbers, got ${a.length}`);
      const seg = a[1] ?? 32;
      return { mesh: sphere(a[0], seg), kind: 'sphere', params: { r: a[0], segments: seg } };
    }
    case 'extrude': {
      if (/points\s*=/i.test(inner) || /height\s*=/i.test(inner)) return extrudeFromKv(inner);
      // extrude(height, x,y;x,y;...) — first chunk carries height + first point.
      const chunks = inner.split(';');
      const first = parseNumbers(chunks[0], 'extrude(height, points...)');
      if (first.length !== 3 || chunks.length < 3)
        halt('extrude needs extrude(height=<mm>, points=x,y;...) or extrude(height, x,y;x,y;...)');
      const points = parsePoints([first.slice(1).join(','), ...chunks.slice(1)].join(';'), 'extrude points');
      return {
        mesh: extrudePolygon(points, first[0]), kind: 'extrude',
        params: { height: first[0], points },
      };
    }
    case 'revolve': {
      if (/points\s*=/i.test(inner) || /seg/i.test(inner)) return revolveFromKv(inner);
      const chunks = inner.split(';');
      const first = parseNumbers(chunks[0], 'revolve(seg?, points...)');
      if (first.length === 3) { // revolve(seg, r,y;r,y;...)
        const points = parsePoints([first.slice(1).join(','), ...chunks.slice(1)].join(';'), 'revolve points');
        return {
          mesh: revolveProfile(points, first[0]), kind: 'revolve',
          params: { segments: first[0], points },
        };
      }
      const points = parsePoints(inner, 'revolve points');
      return { mesh: revolveProfile(points, 32), kind: 'revolve', params: { segments: 32, points } };
    }
    default:
      return halt(`solid pipe: unknown base "${name}" (box|cylinder|cone|sphere|extrude|revolve)`);
  }
}

/**
 * Parse a solid pipe spec, e.g.
 *   box(20,12,8) | bevel(top, 1)
 *   box(20,12,8) | shell(bottom, 1.2)
 *   box(20,12,8) | cut(cylinder(3, 10) at 10,6,0)
 *   extrude height=3000 points=0,0;4000,0;4000,3000;0,3000
 *   revolve seg=32 points=0,0;10,0;10,20;0,20
 * At most ONE geometry-transforming op (bevel|shell|cut) per pipe and only
 * on a box base; combinations HALT instead of approximating. select(sel)
 * only records/validates a selector.
 */
export function parseSolidPipe(spec: string): SolidDoc {
  const text = String(spec ?? '').trim();
  if (!text) halt('solid3d.pipe needs a spec (empty spec, no demo solid)');
  const segmentsList = splitPipe(text);
  const base = parseBase(segmentsList[0]);
  const ops: SolidOpRecord[] = [];
  const selectors: SolidSelector[] = [];
  let mesh = base.mesh;
  let transforms = 0;
  const boxDims = (): SolidVec3 => {
    if (base.kind !== 'box')
      halt(`solid pipe op needs a box base, got ${base.kind} (unsupported combination)`);
    const p = base.params;
    return [Number(p.w), Number(p.d), Number(p.h)];
  };
  for (const segment of segmentsList.slice(1)) {
    const cutM = segment.match(/^cut\s*\(\s*cylinder\s*\(([^)]*)\)\s+at\s+([^)]+)\)$/i);
    if (cutM) {
      const tool = parseNumbers(cutM[1], 'cut(cylinder(r,h,seg?))');
      if (tool.length < 2 || tool.length > 3) halt('cut(cylinder(r,h,seg?) at x,y,z) needs r,h[,seg]');
      const at = parseNumbers(cutM[2], 'cut at x,y,z');
      if (at.length !== 3) halt('cut position must be "at x,y,z"');
      if (++transforms > 1)
        halt('solid pipe: combining bevel/shell/cut in one pipe is unsupported (one transforming op per pipe)');
      const [w, d, h] = boxDims();
      const segUsed = Math.max(8, Math.ceil((tool[2] ?? 32) / 4) * 4);
      mesh = cutCylinderThroughBox(w, d, h, tool[0], tool[1], at as SolidVec3, tool[2] ?? 32);
      ops.push({
        op: 'cut',
        params: { r: tool[0], h: tool[1], at, segments: segUsed },
        raw: segment,
      });
      continue;
    }
    const m = segment.match(/^([a-zA-Z]+)\s*\(([\s\S]*)\)$/);
    if (!m) halt(`solid pipe: cannot parse op "${segment}" (bevel|shell|cut|select)`);
    const name = m[1].toLowerCase(), inner = m[2].trim();
    if (name === 'select') {
      const selector = validateSelector(inner, 'select');
      selectors.push(selector);
      ops.push({ op: 'select', selector, params: {}, raw: segment });
      continue;
    }
    if (name === 'bevel' || name === 'shell') {
      const parts = inner.split(',').map((s) => s.trim());
      if (parts.length !== 2 || !NUM_RE.test(parts[1]))
        halt(`${name}(selector, ${name === 'bevel' ? 'distance' : 'thickness'}) needs a selector and a number`);
      const selector = faceSelector(parts[0], name);
      const value = Number(parts[1]);
      if (++transforms > 1)
        halt('solid pipe: combining bevel/shell/cut in one pipe is unsupported (one transforming op per pipe)');
      const [w, d, h] = boxDims();
      mesh = name === 'bevel' ? bevelBox(w, d, h, selector, value) : shellBox(w, d, h, selector, value);
      selectors.push(selector);
      ops.push({
        op: name, selector,
        params: name === 'bevel' ? { distance: value } : { thickness: value },
        raw: segment,
      });
      continue;
    }
    halt(`solid pipe: unknown op "${name}" (bevel|shell|cut|select)`);
  }
  assertSolid(mesh, 'solid pipe');
  return { mesh, spec: text, base: { kind: base.kind, params: base.params }, ops, selectors };
}
export const parseSolidSpec = parseSolidPipe;

// ------------------------------------------------------------------ command
type Args = Record<string, unknown>;
const argNum = (v: unknown, dflt: number): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : dflt;
};
function pointsFromArgs(raw: unknown, what: string): Vec2[] {
  if (typeof raw === 'string') return parsePoints(raw, what);
  if (Array.isArray(raw)) {
    return raw.map((p) => {
      if (Array.isArray(p) && p.length === 2 && p.every((c) => Number.isFinite(Number(c))))
        return [Number(p[0]), Number(p[1])] as Vec2;
      if (p && typeof p === 'object') {
        const o = p as Record<string, unknown>;
        const x = Number(o.x ?? o.r), y = Number(o.y);
        if (Number.isFinite(x) && Number.isFinite(y)) return [x, y] as Vec2;
      }
      return halt(`${what}: point must be [x,y], got ${JSON.stringify(p)}`);
    });
  }
  return halt(`${what}: points must be [[x,y],...] or "x,y;x,y;..."`);
}
function reportFor(doc: SolidDoc | null): CraftReport {
  if (!doc) {
    return {
      verified: false, ok: false,
      checks: [{ name: 'solid3d topology', ok: false, detail: 'no solid' }],
      overlaps: [], clipped: [], errors: ['no solid'], warnings: [],
    };
  }
  const insp = inspectSolid(doc.mesh);
  return {
    verified: false, ok: insp.ok,
    checks: [
      {
        name: 'solid3d manifold/watertight', ok: insp.watertight,
        detail: `Euler V-E+F=${insp.eulerCharacteristic}, genus=${insp.genus}, open=${insp.openBoundaryEdgeCount}, non-manifold=${insp.nonManifoldEdgeCount}`,
      },
      {
        name: 'solid3d volume', ok: insp.signedVolumeMm3 > 0,
        detail: `${trimNum(insp.volumeMm3, 3)} mm^3, bbox ${insp.bbox.size.map((c) => trimNum(c, 3)).join('x')} mm`,
      },
    ],
    overlaps: [], clipped: [], errors: insp.errors, warnings: [],
    hash: insp.hash, inspection: insp,
  };
}
function commitDoc(state: CraftSolidState, doc: SolidDoc, label: string): CraftSolidState {
  const begun = journalBegin(state.journal, label);
  const preview = journalPreview(begun, { doc }, (candidate) => {
    if (!candidate.doc) return { ok: false, errors: ['no solid candidate'] };
    const insp = inspectSolid(candidate.doc.mesh);
    return insp.ok ? { ok: true } : { ok: false, errors: insp.errors };
  });
  if (!preview.ok) halt(`invariant failed, rolled back: ${preview.errors.join('; ')}`);
  const journal = journalCommit(preview.journal);
  return { doc: journal.present.doc, journal };
}
const MIME_SOLID: Record<string, string> = {
  stl: 'model/stl', obj: 'model/obj', gltf: 'model/gltf+json',
  svg: 'image/svg+xml', png: 'image/png', apng: 'image/apng',
};
const artifactSolid = (fileName: string, format: string, content: string | Uint8Array): Artifact => ({
  fileName,
  mimeType: MIME_SOLID[format] ?? 'application/octet-stream',
  bytes: typeof content === 'string' ? new TextEncoder().encode(content) : content,
});

export function executeCraftSolidCommand(
  command: string, args: Args = {}, state: CraftSolidState = createCraftSolidState(),
): CraftSolidResult {
  const name = safeName(String(args.name ?? 'solid'));
  const done = (
    next: CraftSolidState, summary: string, artifacts: Artifact[] = [], data?: unknown,
  ): CraftSolidResult => ({ state: next, artifacts, summary, data, report: reportFor(next.doc) });
  const needDoc = (): SolidDoc => state.doc ?? halt(`${command} before solid3d.pipe/cad.extrude`);
  const created = (doc: SolidDoc, label: string): CraftSolidResult => {
    const next = commitDoc(state, doc, label);
    const insp = inspectSolid(doc.mesh);
    return done(
      next,
      `solid3d ${label}: ${doc.base.kind}${doc.ops.length ? ` | ${doc.ops.map((o) => o.op).join(' | ')}` : ''}, ` +
      `${insp.triangleCount} triangles, Euler ${insp.eulerCharacteristic}, volume ${trimNum(insp.volumeMm3, 3)} mm^3, ` +
      `watertight ${insp.watertight}, verified: false`,
      [],
      { inspection: insp, base: doc.base, ops: doc.ops, selectors: doc.selectors, spec: doc.spec },
    );
  };
  switch (command) {
    case 'solid3d.pipe': case 'solid3d.create': {
      // Mesh handoff (vision.stereo_depth relief): install a validated
      // watertight mesh directly as the active solid document.
      if (args.mesh && typeof args.mesh === 'object') {
        const mesh = args.mesh as SolidMesh;
        assertSolid(mesh, 'solid3d.pipe mesh import');
        return created({
          mesh, spec: String(args.spec ?? 'imported mesh'),
          base: { kind: 'imported_mesh', params: {} }, ops: [], selectors: [],
        }, 'solid3d.pipe');
      }
      const spec = String(args.spec ?? args.pipe ?? '');
      if (!spec.trim()) halt('solid3d.pipe needs args.spec');
      return created(parseSolidPipe(spec), 'solid3d.pipe');
    }
    case 'cad.extrude': case 'solid3d.extrude': {
      if (typeof args.spec === 'string' && args.spec.trim())
        return created(parseSolidPipe(args.spec), 'cad.extrude');
      // Blueprint bridge: extrude largest polygon/rect from a CadIR sketch
      // (e.g. PDF-extracted floorplan) when points are not given directly.
      if (!args.points && args.cadIr && typeof args.cadIr === 'object') {
        const cad = args.cadIr as { entities?: Array<{ kind: string; x: string; y: string; w: string; h: string; points?: Array<{ x: string; y: string }> }> };
        const polys = (cad.entities ?? []).filter((e) => (e.kind === 'polygon' && (e.points?.length ?? 0) >= 3) || e.kind === 'rect');
        if (!polys.length) halt('cad.extrude: CadIR has no polygon/rect sketch to extrude');
        const rat = (v: string) => { const [a, b] = String(v).split('/'); return b ? Number(a) / Number(b) : Number(a); };
        const area = (e: typeof polys[number]) => e.kind === 'rect' ? Math.abs(rat(e.w) * rat(e.h)) : 0;
        const best = [...polys].sort((a, b) => area(b) - area(a))[0];
        args = { ...args, points: best.kind === 'rect'
          ? [[rat(best.x), rat(best.y)], [rat(best.x) + rat(best.w), rat(best.y)],
             [rat(best.x) + rat(best.w), rat(best.y) + rat(best.h)], [rat(best.x), rat(best.y) + rat(best.h)]]
          : best.points!.map((pt) => [rat(pt.x), rat(pt.y)]) };
      }
      const points = pointsFromArgs(args.points, 'cad.extrude points');
      const height = argNum(args.height ?? args.h, 3000);
      if (!Number.isFinite(height)) halt('cad.extrude needs args.height (mm) or a spec');
      const mesh = extrudePolygon(points, height);
      assertSolid(mesh, 'cad.extrude');
      return created({
        mesh, spec: `extrude height=${height} points=${points.map((p) => p.join(',')).join(';')}`,
        base: { kind: 'extrude', params: { height, points } }, ops: [], selectors: [],
      }, 'cad.extrude');
    }
    case 'cad.revolve': case 'solid3d.revolve': {
      if (typeof args.spec === 'string' && args.spec.trim())
        return created(parseSolidPipe(args.spec), 'cad.revolve');
      const points = pointsFromArgs(args.points, 'cad.revolve points');
      const seg = Math.round(argNum(args.seg ?? args.segments, 32));
      const mesh = revolveProfile(points, seg);
      assertSolid(mesh, 'cad.revolve');
      return created({
        mesh, spec: `revolve seg=${seg} points=${points.map((p) => p.join(',')).join(';')}`,
        base: { kind: 'revolve', params: { segments: seg, points } }, ops: [], selectors: [],
      }, 'cad.revolve');
    }
    case 'solid3d.inspect': {
      const doc = needDoc();
      const insp = inspectSolid(doc.mesh);
      return done(
        state,
        `solid3d inspect: ${insp.vertexCount} vertices, ${insp.triangleCount} triangles, ` +
        `Euler ${insp.eulerCharacteristic}, genus ${insp.genus}, manifold ${insp.manifold}, ` +
        `watertight ${insp.watertight}, volume ${trimNum(insp.volumeMm3, 3)} mm^3, ` +
        `bbox ${insp.bbox.size.map((c) => trimNum(c, 3)).join('x')} mm, hash ${insp.hash}, verified: false`,
        [], insp,
      );
    }
    case 'solid3d.export': {
      const doc = needDoc();
      const formats = String(args.format ?? args.formats ?? 'stl')
        .split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
      if (!formats.length) halt('solid3d.export needs format=stl,obj,gltf,svg,blueprint');
      const artifacts = formats.map((f) => {
        switch (f) {
          case 'stl': return artifactSolid(`${name}.stl`, 'stl', exportStl(doc.mesh, name));
          case 'obj': return artifactSolid(`${name}.obj`, 'obj', exportSolidObj(doc.mesh, name));
          case 'gltf': case 'glb':
            return artifactSolid(`${name}.gltf`, 'gltf', exportSolidGltf(doc.mesh, name));
          case 'svg':
            return artifactSolid(`${name}.svg`, 'svg', blueprintSvg(doc.mesh, { title: `${name} blueprint` }));
          case 'blueprint':
            return artifactSolid(`${name}-blueprint.svg`, 'svg', blueprintSvg(doc.mesh, { title: `${name} blueprint` }));
          default:
            return halt(`unknown solid3d export format "${f}" (stl|obj|gltf|svg|blueprint)`);
        }
      });
      return done(
        state,
        `solid3d exported: ${artifacts.map((a) => a.fileName).join(', ')} (verified: false)`,
        artifacts, inspectSolid(doc.mesh),
      );
    }
    case 'solid3d.blueprint': {
      const doc = needDoc();
      return done(
        state,
        `solid3d blueprint: dimensioned Top/Front/Side orthographic SVG (verified: false)`,
        [artifactSolid(`${name}-blueprint.svg`, 'svg', blueprintSvg(doc.mesh, { title: `${name} blueprint` }))],
        inspectSolid(doc.mesh),
      );
    }
    case 'solid3d.render': {
      const doc = needDoc();
      const scene = solidToScene3d(doc.mesh);
      const width = Math.round(argNum(args.width, 320));
      const height = Math.round(argNum(args.height, 240));
      const renderOpts = {
        width, height,
        samples: Math.round(argNum(args.samples ?? args.spp, 4)),
        seed: Math.round(argNum(args.seed, 1337)),
        maxDepth: Math.round(argNum(args.maxDepth ?? args.maxdepth, 4)),
      };
      const frames = Math.round(argNum(args.frames, 0));
      const wantApng = String(args.format ?? '').toLowerCase() === 'apng' || frames > 1;
      const bytes = wantApng
        ? renderSceneApng(scene, { ...renderOpts, frames: Math.max(2, frames || 12), fps: argNum(args.fps, 12) })
        : renderScenePng(scene, renderOpts);
      return done(
        state,
        `solid3d rendered ${wantApng ? 'APNG turntable' : 'PNG'} ${width}x${height} via scene3d mesh node (verified: false)`,
        [artifactSolid(`${name}.${wantApng ? 'apng' : 'png'}`, wantApng ? 'apng' : 'png', bytes)],
        { inspection: inspectSolid(doc.mesh), sceneNode: scene.nodes[0].id, scale: scene.nodes[0].transform.scale },
      );
    }
    case 'craft.undo': case 'craft.redo': {
      const journal = command === 'craft.undo' ? journalUndo(state.journal) : journalRedo(state.journal);
      return done(
        { doc: journal.present.doc, journal },
        journal === state.journal ? `nothing to ${command.slice(6)}` : `${command} solid3d`,
      );
    }
    case 'craft.history': {
      const history = journalHistory(state.journal);
      return done(state, `${history.items.length} solid3d journal entr(ies)`, [], history);
    }
    default:
      return halt(`unknown solid3d command "${command}" (solid3d.pipe|cad.extrude|cad.revolve|solid3d.inspect|solid3d.export|solid3d.render|solid3d.blueprint|craft.undo|craft.redo|craft.history)`);
  }
}
