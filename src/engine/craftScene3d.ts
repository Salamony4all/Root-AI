/**
 * Prisma-style deterministic CPU 3D PBR renderer for Mīzān Craft.
 * Analytic primitives + interval CSG, Cook–Torrance GGX / Schlick Fresnel /
 * Lambertian diffuse, soft area shadows, recursive reflection/refraction
 * (Snell + TIR), seeded cosine AO / 1-bounce GI, ACES + sRGB, BVH over
 * top-level bounds. No GPU/WebGL/LLM, no Math.random, no audio.
 * verified:false — the engine renders; Mohamed verifies.
 */
import { createJournal, journalBegin, journalCommit, journalHistory, journalPreview, journalRedo, journalUndo, type Journal } from './craftJournal';
import { crc32, encodeRgbaToPng } from './craftSynthesizers';
import type { Artifact, CraftReport } from './craftArt';

export class CraftScene3dHalt extends Error { readonly halt = true; constructor(m: string) { super(m); this.name = 'CraftScene3dHalt'; } }
const halt: (m: string) => never = (m) => { throw new CraftScene3dHalt(`${m} (HALT)`); };
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

export type Vec3 = [number, number, number];
export type PrimitiveKind = 'sphere' | 'box' | 'cylinder' | 'cone' | 'plane' | 'torus' | 'mesh';
export interface Mesh3d { vertices: Vec3[]; faces: Array<[number, number, number]> }
export type CsgOp = 'union' | 'subtract' | 'intersect';
export type PatternKind = 'none' | 'checker' | 'brushed' | 'wood';
export interface Material3d {
  id: string; albedo: Vec3; metallic: number; roughness: number; ior: number;
  transmission: number; emissive: Vec3; pattern: PatternKind; patternScale: number;
}
export interface Transform3d { position: Vec3; rotationDeg: Vec3; scale: Vec3 }
export interface Node3d {
  id: string; kind: PrimitiveKind | 'csg'; material: string; parent?: string;
  transform: Transform3d;
  radius?: number; tubeRadius?: number; height?: number; size?: Vec3;
  csgOp?: CsgOp; children?: Node3d[]; mesh?: Mesh3d;
}
export interface Camera3d { position: Vec3; target: Vec3; fovDeg: number; aperture: number; focusDistance: number }
export interface Light3d {
  id: string; kind: 'directional' | 'point' | 'area'; position: Vec3; target: Vec3;
  color: Vec3; intensity: number; size: number;
}
export interface Scene3DIR {
  kind: 'scene3d'; materials: Record<string, Material3d>; nodes: Node3d[];
  camera: Camera3d; lights: Light3d[];
  sky: { mode: 'studio' | 'morning' | 'none'; intensity: number };
}
export interface CraftScene3dState { scene: Scene3DIR | null; journal: Journal<{ scene: Scene3DIR | null }> }
export interface CraftScene3dResult {
  state: CraftScene3dState; artifacts: Artifact[]; report: CraftReport; summary: string; data?: unknown;
}
export const createCraftScene3dState = (): CraftScene3dState => {
  const doc = { scene: null }; return { scene: null, journal: createJournal(doc) };
};

// ---------------------------------------------------------------- vec/mat
const v3 = (x = 0, y = 0, z = 0): Vec3 => [x, y, z];
const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
const mulV = (a: Vec3, b: Vec3): Vec3 => [a[0] * b[0], a[1] * b[1], a[2] * b[2]];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a: Vec3) => Math.sqrt(dot(a, a));
const norm = (a: Vec3): Vec3 => { const l = len(a) || 1; return mul(a, 1 / l); };
const reflect = (d: Vec3, n: Vec3): Vec3 => sub(d, mul(n, 2 * dot(d, n)));
type Mat4 = number[]; // row-major 16
const matIdentity = (): Mat4 => [1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1];
function matMul(a: Mat4, b: Mat4): Mat4 {
  const o = new Array(16).fill(0);
  for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++)
    o[r * 4 + c] = a[r*4]*b[c] + a[r*4+1]*b[4+c] + a[r*4+2]*b[8+c] + a[r*4+3]*b[12+c];
  return o;
}
function matFromTransform(t: Transform3d): Mat4 {
  const [rx, ry, rz] = t.rotationDeg.map((d) => d * Math.PI / 180);
  const cx = Math.cos(rx), sx = Math.sin(rx), cy = Math.cos(ry), sy = Math.sin(ry), cz = Math.cos(rz), sz = Math.sin(rz);
  const Rx: Mat4 = [1,0,0,0, 0,cx,-sx,0, 0,sx,cx,0, 0,0,0,1];
  const Ry: Mat4 = [cy,0,sy,0, 0,1,0,0, -sy,0,cy,0, 0,0,0,1];
  const Rz: Mat4 = [cz,-sz,0,0, sz,cz,0,0, 0,0,1,0, 0,0,0,1];
  const S: Mat4 = [t.scale[0],0,0,0, 0,t.scale[1],0,0, 0,0,t.scale[2],0, 0,0,0,1];
  const T: Mat4 = [1,0,0,t.position[0], 0,1,0,t.position[1], 0,0,1,t.position[2], 0,0,0,1];
  return matMul(T, matMul(Rz, matMul(Ry, matMul(Rx, S))));
}
function matInverse(m: Mat4): Mat4 {
  // Gauss–Jordan, exact enough for affine transforms; singular => HALT upstream via validation.
  const a = m.slice(); const inv = matIdentity();
  for (let c = 0; c < 4; c++) {
    let piv = c; for (let r = c + 1; r < 4; r++) if (Math.abs(a[r*4+c]) > Math.abs(a[piv*4+c])) piv = r;
    if (Math.abs(a[piv*4+c]) < 1e-14) halt('singular transform matrix');
    if (piv !== c) for (let k = 0; k < 4; k++) {
      [a[c*4+k], a[piv*4+k]] = [a[piv*4+k], a[c*4+k]];
      [inv[c*4+k], inv[piv*4+k]] = [inv[piv*4+k], inv[c*4+k]];
    }
    const d = a[c*4+c];
    for (let k = 0; k < 4; k++) { a[c*4+k] /= d; inv[c*4+k] /= d; }
    for (let r = 0; r < 4; r++) { if (r === c) continue; const f = a[r*4+c];
      for (let k = 0; k < 4; k++) { a[r*4+k] -= f * a[c*4+k]; inv[r*4+k] -= f * inv[c*4+k]; } }
  }
  return inv;
}
const xformPoint = (m: Mat4, p: Vec3): Vec3 => [
  m[0]*p[0]+m[1]*p[1]+m[2]*p[2]+m[3], m[4]*p[0]+m[5]*p[1]+m[6]*p[2]+m[7], m[8]*p[0]+m[9]*p[1]+m[10]*p[2]+m[11]];
const xformDir = (m: Mat4, p: Vec3): Vec3 => [
  m[0]*p[0]+m[1]*p[1]+m[2]*p[2], m[4]*p[0]+m[5]*p[1]+m[6]*p[2], m[8]*p[0]+m[9]*p[1]+m[10]*p[2]];
function xformNormal(world: Mat4, n: Vec3): Vec3 {
  const inv = matInverse(world); // inverse-transpose = transpose of inverse
  return norm([inv[0]*n[0]+inv[4]*n[1]+inv[8]*n[2], inv[1]*n[0]+inv[5]*n[1]+inv[9]*n[2], inv[2]*n[0]+inv[6]*n[1]+inv[10]*n[2]]);
}

// ---------------------------------------------------------------- validation
const finiteVec = (v: Vec3) => Array.isArray(v) && v.length === 3 && v.every((x) => Number.isFinite(x));
export function validateScene(scene: Scene3DIR): string[] {
  const errors: string[] = [];
  const ids = new Set<string>();
  const checkMat = (m: Material3d) => {
    if (!finiteVec(m.albedo) || !finiteVec(m.emissive)) errors.push(`material ${m.id}: non-finite color`);
    for (const k of ['metallic', 'roughness', 'transmission'] as const)
      if (!(m[k] >= 0 && m[k] <= 1)) errors.push(`material ${m.id}: ${k} outside [0,1]`);
    if (!(m.ior >= 1) || !Number.isFinite(m.ior)) errors.push(`material ${m.id}: ior < 1`);
    if (m.albedo.some((c) => c < 0 || c > 1)) errors.push(`material ${m.id}: albedo outside [0,1] (energy)`);
  };
  Object.values(scene.materials).forEach(checkMat);
  const walk = (n: Node3d) => {
    if (ids.has(n.id)) errors.push(`duplicate node id ${n.id}`); ids.add(n.id);
    if (!scene.materials[n.material]) errors.push(`node ${n.id}: unknown material ${n.material}`);
    if (n.parent && !scene.nodes.some((x) => x.id === n.parent) && !ids.has(n.parent))
      errors.push(`node ${n.id}: unknown parent ${n.parent}`);
    if (!finiteVec(n.transform.position) || !finiteVec(n.transform.rotationDeg) || !finiteVec(n.transform.scale))
      errors.push(`node ${n.id}: non-finite transform`);
    if (n.transform.scale.some((s) => s === 0)) errors.push(`node ${n.id}: zero scale`);
    if ((n.kind === 'sphere' || n.kind === 'cylinder' || n.kind === 'cone' || n.kind === 'torus') && !(Number(n.radius) > 0))
      errors.push(`node ${n.id}: radius must be > 0`);
    if (n.kind === 'torus' && !(Number(n.tubeRadius) > 0)) errors.push(`node ${n.id}: tubeRadius must be > 0`);
    if ((n.kind === 'cylinder' || n.kind === 'cone') && !(Number(n.height) > 0)) errors.push(`node ${n.id}: height must be > 0`);
    if ((n.kind === 'box' || n.kind === 'plane') && (!n.size || n.size.some((s, i) => !(s > 0) && !(n.kind === 'plane' && i === 1))))
      errors.push(`node ${n.id}: size must be positive`);
    if (n.kind === 'mesh') {
      const mesh = n.mesh;
      if (!mesh || mesh.vertices.length < 3 || !mesh.faces.length) errors.push(`node ${n.id}: mesh needs vertices + faces`);
      else {
        if (mesh.vertices.some((v) => !finiteVec(v))) errors.push(`node ${n.id}: mesh non-finite vertex`);
        if (mesh.faces.some((f) => f.some((i) => !Number.isInteger(i) || i < 0 || i >= mesh.vertices.length)))
          errors.push(`node ${n.id}: mesh face index out of range`);
      }
    }
    if (n.kind === 'csg') {
      if (!n.csgOp || !n.children?.length) errors.push(`node ${n.id}: csg needs op + children`);
      n.children?.forEach(walk);
    }
  };
  scene.nodes.forEach(walk);
  const cam = scene.camera;
  if (!finiteVec(cam.position) || !finiteVec(cam.target)) errors.push('camera non-finite');
  if (len(sub(cam.position, cam.target)) < 1e-9) errors.push('degenerate camera pos == target');
  if (!(cam.fovDeg > 0 && cam.fovDeg < 180)) errors.push('fov outside (0,180)');
  if (cam.aperture < 0 || cam.focusDistance < 0) errors.push('aperture/focusDistance negative');
  for (const l of scene.lights) {
    if (!finiteVec(l.position) || !finiteVec(l.color) || !Number.isFinite(l.intensity) || l.intensity < 0)
      errors.push(`light ${l.id}: invalid`);
    if (l.kind === 'area' && !(l.size > 0)) errors.push(`light ${l.id}: area size must be > 0`);
  }
  if (!scene.nodes.length) errors.push('scene has no geometry');
  return errors;
}
function assertScene(scene: Scene3DIR): Scene3DIR {
  const e = validateScene(scene); if (e.length) halt(`scene invariant failed: ${e.join('; ')}`); return scene;
}

// ---------------------------------------------------------------- spec parsing
type Args = Record<string, unknown>;
const num = (v: unknown, d: number): number => { const n = Number(v); return Number.isFinite(n) ? n : d; };
function parseVec(raw: unknown, d: Vec3): Vec3 {
  if (Array.isArray(raw) && raw.length === 3) return [num(raw[0], d[0]), num(raw[1], d[1]), num(raw[2], d[2])];
  if (typeof raw === 'string') { const p = raw.split(',').map((s) => Number(s.trim())); if (p.length === 3 && p.every(Number.isFinite)) return p as Vec3; }
  return d;
}
function parseColor(raw: unknown, d: Vec3): Vec3 {
  if (Array.isArray(raw)) return parseVec(raw, d);
  const s = String(raw ?? '').trim().toLowerCase();
  const named: Record<string, Vec3> = {
    gold: [1, .766, .336], silver: [.972, .960, .915], copper: [.955, .637, .538], chrome: [.95, .95, .95],
    white: [.95, .95, .95], black: [.02, .02, .02], red: [.8, .08, .08], green: [.1, .6, .2], blue: [.1, .25, .85],
    'ذهبي': [1, .766, .336], 'فضي': [.972, .960, .915], 'أحمر': [.8, .08, .08], 'أزرق': [.1, .25, .85], 'أبيض': [.95, .95, .95],
  };
  if (named[s]) return named[s];
  const hex = s.match(/^#?([0-9a-f]{6})$/);
  if (hex) { const n = parseInt(hex[1], 16); return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; }
  const p = s.split(',').map(Number); if (p.length === 3 && p.every(Number.isFinite)) return p as Vec3;
  return d;
}
const defaultMaterial = (id: string, over: Partial<Material3d> = {}): Material3d => ({
  id, albedo: [.8, .8, .8], metallic: 0, roughness: .45, ior: 1.5, transmission: 0,
  emissive: [0, 0, 0], pattern: 'none', patternScale: 1, ...over,
});
function materialFromArgs(id: string, a: Args, base?: Material3d): Material3d {
  const m = base ? clone(base) : defaultMaterial(id); m.id = id;
  if (a.albedo !== undefined || a.color !== undefined) m.albedo = parseColor(a.albedo ?? a.color, m.albedo);
  if (a.metallic !== undefined) m.metallic = num(a.metallic, m.metallic);
  if (a.roughness !== undefined) m.roughness = num(a.roughness, m.roughness);
  if (a.ior !== undefined) m.ior = num(a.ior, m.ior);
  if (a.transmission !== undefined) m.transmission = num(a.transmission, m.transmission);
  if (a.emissive !== undefined) m.emissive = parseColor(a.emissive, m.emissive);
  if (a.pattern !== undefined) m.pattern = String(a.pattern) as PatternKind;
  if (a.patternscale !== undefined || a.patternScale !== undefined) m.patternScale = num(a.patternscale ?? a.patternScale, 1);
  const preset = String(a.preset ?? a.finish ?? '').toLowerCase();
  if (/gold|ذهبي/.test(preset)) Object.assign(m, { albedo: parseColor('gold', m.albedo), metallic: 1, roughness: .25 });
  else if (/chrome|silver|فضي/.test(preset)) Object.assign(m, { albedo: parseColor('silver', m.albedo), metallic: 1, roughness: .12 });
  else if (/glass|زجاج/.test(preset)) Object.assign(m, { albedo: [.95, .98, 1], metallic: 0, roughness: .05, transmission: 1, ior: 1.5 });
  else if (/matte|مطفي/.test(preset)) Object.assign(m, { metallic: 0, roughness: .9 });
  else if (/metal|معدن/.test(preset)) Object.assign(m, { metallic: 1, roughness: .35 });
  return m;
}
const PRIMITIVE_WORDS: Record<string, PrimitiveKind> = {
  sphere: 'sphere', ball: 'sphere', 'كرة': 'sphere', box: 'box', cube: 'box', 'مكعب': 'box', 'صندوق': 'box',
  cylinder: 'cylinder', 'أسطوانة': 'cylinder', 'اسطوانة': 'cylinder', cone: 'cone', 'مخروط': 'cone',
  plane: 'plane', floor: 'plane', ground: 'plane', 'مستوى': 'plane', 'أرضية': 'plane', 'ارضية': 'plane',
  torus: 'torus', ring: 'torus', 'حلقة': 'torus',
};
function nodeFromArgs(kind: PrimitiveKind, a: Args, idx: number): Node3d {
  const size = parseVec(a.size, kind === 'plane' ? [12, 0, 12] : [1, 1, 1]);
  return {
    id: String(a.id ?? `${kind}${idx}`), kind, material: String(a.material ?? 'default'),
    parent: a.parent ? String(a.parent) : undefined,
    transform: {
      position: parseVec(a.pos ?? a.position, kind === 'plane' ? [0, -1, 0] : [0, 0, 0]),
      rotationDeg: parseVec(a.rot ?? a.rotation, [0, 0, 0]),
      scale: parseVec(a.scale, [1, 1, 1]),
    },
    radius: num(a.r ?? a.radius, kind === 'torus' ? 1 : .8),
    tubeRadius: num(a.tube ?? a.tuberadius ?? a.tubeRadius, .3),
    height: num(a.h ?? a.height, 1.6), size,
  };
}
function parseKv(segment: string): Args {
  const out: Args = {};
  const re = /([a-zA-Z_][\w]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|(\S+))/g; let m: RegExpExecArray | null;
  while ((m = re.exec(segment))) out[m[1].toLowerCase()] = m[2] ?? m[3] ?? m[4];
  return out;
}
export function parseSceneSpec(spec: string): Scene3DIR {
  const text = String(spec ?? '').trim();
  if (!text) halt('scene3d.create needs a spec (empty spec, no demo scene)');
  const scene: Scene3DIR = {
    kind: 'scene3d', materials: { default: defaultMaterial('default') }, nodes: [],
    camera: { position: [4, 2.4, 6], target: [0, 0, 0], fovDeg: 42, aperture: 0, focusDistance: 0 },
    lights: [{ id: 'key', kind: 'area', position: [4, 6, 3], target: [0, 0, 0], color: [1, 1, 1], intensity: 18, size: 3 }],
    sky: { mode: 'studio', intensity: .55 },
  };
  const segments = text.split(';').map((s) => s.trim()).filter(Boolean);
  let structured = false;
  segments.forEach((seg, i) => {
    const first = seg.split(/\s+/)[0].toLowerCase();
    const a = parseKv(seg);
    if (PRIMITIVE_WORDS[first]) {
      structured = true;
      const node = nodeFromArgs(PRIMITIVE_WORDS[first], a, i + 1);
      if (a.material === undefined && (a.albedo !== undefined || a.color !== undefined || a.metallic !== undefined || a.roughness !== undefined || a.transmission !== undefined || a.preset !== undefined || a.finish !== undefined)) {
        node.material = `${node.id}-mat`; scene.materials[node.material] = materialFromArgs(node.material, a);
      }
      scene.nodes.push(node);
    } else if (first === 'material' || first === 'مادة') {
      structured = true; const id = String(a.id ?? `mat${i + 1}`); scene.materials[id] = materialFromArgs(id, a);
    } else if (first === 'camera' || first === 'كاميرا') {
      structured = true;
      scene.camera = {
        position: parseVec(a.pos ?? a.position, scene.camera.position), target: parseVec(a.target, scene.camera.target),
        fovDeg: num(a.fov ?? a.fovdeg, scene.camera.fovDeg), aperture: num(a.aperture, 0),
        focusDistance: num(a.focus ?? a.focusdistance, 0),
      };
    } else if (first === 'light' || first === 'ضوء') {
      structured = true;
      if (i === 0 || a.replace === 'true') scene.lights = [];
      scene.lights.push({
        id: String(a.id ?? `light${scene.lights.length + 1}`),
        kind: (String(a.type ?? a.kind ?? 'point') as Light3d['kind']),
        position: parseVec(a.pos ?? a.position, [4, 6, 3]), target: parseVec(a.target, [0, 0, 0]),
        color: parseColor(a.color, [1, 1, 1]), intensity: num(a.intensity, 12), size: num(a.size, 2),
      });
    } else if (first === 'sky' || first === 'سماء') {
      structured = true;
      scene.sky = { mode: (String(a.mode ?? 'studio') as Scene3DIR['sky']['mode']), intensity: num(a.intensity, .55) };
    } else if (first === 'csg') {
      structured = true;
      const op = String(a.op ?? 'subtract') as CsgOp;
      const ids = String(a.children ?? a.ids ?? '').split(',').map((s) => s.trim()).filter(Boolean);
      const children = ids.map((id) => { const n = scene.nodes.find((x) => x.id === id); if (!n) halt(`csg unknown child ${id}`); return n; });
      scene.nodes = scene.nodes.filter((n) => !ids.includes(n.id));
      scene.nodes.push({
        id: String(a.id ?? `csg${i + 1}`), kind: 'csg', csgOp: op, children,
        material: children[0]?.material ?? 'default',
        transform: { position: parseVec(a.pos, [0, 0, 0]), rotationDeg: parseVec(a.rot, [0, 0, 0]), scale: parseVec(a.scale, [1, 1, 1]) },
      });
    }
  });
  if (!structured || !scene.nodes.length) {
    // Concise EN/AR natural spec: nouns + finish adjectives, parametrically placed.
    const lower = text.toLowerCase(); let idx = 0;
    for (const [word, kind] of Object.entries(PRIMITIVE_WORDS)) {
      if (!new RegExp(`(^|\\s)${word}(\\s|$)`).test(lower)) continue;
      idx++;
      const a: Args = { id: `${kind}${idx}`, pos: kind === 'plane' ? '0,-1,0' : `${(idx - 1) * 1.9 - .9},0,0` };
      if (/gold|ذهبي/.test(lower)) a.preset = 'gold';
      else if (/glass|زجاج/.test(lower)) a.preset = 'glass';
      else if (/chrome|silver|فضي/.test(lower)) a.preset = 'chrome';
      else if (/metal|معدن/.test(lower)) a.preset = 'metal';
      else if (/matte|مطفي/.test(lower)) a.preset = 'matte';
      const node = nodeFromArgs(kind, a, idx);
      if (a.preset && kind !== 'plane') { node.material = `${node.id}-mat`; scene.materials[node.material] = materialFromArgs(node.material, a); }
      if (kind === 'plane') { node.material = 'floor-mat'; scene.materials['floor-mat'] = defaultMaterial('floor-mat', { albedo: [.75, .75, .78], roughness: .85, pattern: /checker|شطرنج/.test(lower) ? 'checker' : 'none' }); }
      scene.nodes.push(node);
    }
    if (!scene.nodes.length) halt('scene3d spec named no primitive (sphere/box/cylinder/cone/plane/torus or Arabic equivalents)');
    if (/morning|صباح/.test(lower)) scene.sky.mode = 'morning';
  }
  return assertScene(scene);
}

// ---------------------------------------------------------------- geometry / CSG
interface Ray { origin: Vec3; dir: Vec3 }
interface Boundary { t: number; normal: Vec3; node: Node3d; localPoint: Vec3 }
interface Interval { t0: Boundary; t1: Boundary }
interface Hit { t: number; point: Vec3; normal: Vec3; node: Node3d; localPoint: Vec3; frontFace: boolean }

function localBounds(n: Node3d): { min: Vec3; max: Vec3 } {
  switch (n.kind) {
    case 'sphere': { const r = n.radius!; return { min: [-r, -r, -r], max: [r, r, r] }; }
    case 'box': { const s = mul(n.size!, .5); return { min: mul(s, -1), max: s }; }
    case 'plane': return { min: [-n.size![0] / 2, 0, -n.size![2] / 2], max: [n.size![0] / 2, 0, n.size![2] / 2] };
    case 'cylinder': case 'cone': { const r = n.radius!, h = n.height! / 2; return { min: [-r, -h, -r], max: [r, h, r] }; }
    case 'torus': { const R = n.radius! + n.tubeRadius!, r = n.tubeRadius!; return { min: [-R, -r, -R], max: [R, r, R] }; }
    case 'mesh': {
      const vs = n.mesh?.vertices ?? [[0,0,0]];
      return { min: [Math.min(...vs.map((v) => v[0])), Math.min(...vs.map((v) => v[1])), Math.min(...vs.map((v) => v[2]))],
               max: [Math.max(...vs.map((v) => v[0])), Math.max(...vs.map((v) => v[1])), Math.max(...vs.map((v) => v[2]))] };
    }
    case 'csg': {
      const bs = (n.children ?? []).map((c) => worldBounds(c, matIdentity()));
      return { min: [Math.min(...bs.map((b) => b.min[0])), Math.min(...bs.map((b) => b.min[1])), Math.min(...bs.map((b) => b.min[2]))],
               max: [Math.max(...bs.map((b) => b.max[0])), Math.max(...bs.map((b) => b.max[1])), Math.max(...bs.map((b) => b.max[2]))] };
    }
  }
}
function worldMatrix(scene: Scene3DIR, n: Node3d, seen = new Set<string>()): Mat4 {
  let m = matFromTransform(n.transform);
  if (n.parent && !seen.has(n.parent)) {
    seen.add(n.id);
    const p = scene.nodes.find((x) => x.id === n.parent);
    if (p) m = matMul(worldMatrix(scene, p, seen), m);
  }
  return m;
}
function worldBounds(n: Node3d, parent: Mat4): { min: Vec3; max: Vec3 } {
  const m = matMul(parent, matFromTransform(n.transform));
  if (n.kind === 'csg') {
    const bs = (n.children ?? []).map((c) => worldBounds(c, m));
    return { min: [Math.min(...bs.map((b) => b.min[0])), Math.min(...bs.map((b) => b.min[1])), Math.min(...bs.map((b) => b.min[2]))],
             max: [Math.max(...bs.map((b) => b.max[0])), Math.max(...bs.map((b) => b.max[1])), Math.max(...bs.map((b) => b.max[2]))] };
  }
  const b = localBounds(n); const pts: Vec3[] = [];
  for (const x of [b.min[0], b.max[0]]) for (const y of [b.min[1], b.max[1]]) for (const z of [b.min[2], b.max[2]])
    pts.push(xformPoint(m, [x, y, z]));
  return { min: [Math.min(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1])), Math.min(...pts.map((p) => p[2]))],
           max: [Math.max(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[1])), Math.max(...pts.map((p) => p[2]))] };
}

interface PreparedNode {
  node: Node3d; world: Mat4; inv: Mat4; normalMat: Mat4; children: PreparedNode[];
  bounds: { min: Vec3; max: Vec3 };
}
function prepareNode(scene: Scene3DIR, n: Node3d, parent: Mat4): PreparedNode {
  const world = matMul(parent, matFromTransform(n.transform));
  const inv = matInverse(world);
  // inverse-transpose stored as a matrix acting on directions
  const normalMat: Mat4 = [inv[0],inv[4],inv[8],0, inv[1],inv[5],inv[9],0, inv[2],inv[6],inv[10],0, 0,0,0,1];
  return {
    node: n, world, inv, normalMat,
    children: (n.children ?? []).map((c) => prepareNode(scene, c, world)),
    bounds: worldBounds(n, parent),
  };
}
function prepareScene(scene: Scene3DIR): PreparedNode[] {
  return scene.nodes.map((n) => {
    const parentNode = n.parent ? scene.nodes.find((x) => x.id === n.parent) : undefined;
    return prepareNode(scene, n, parentNode ? worldMatrix(scene, parentNode) : matIdentity());
  });
}
// BVH over top-level node bounds.
interface BvhNode { min: Vec3; max: Vec3; left?: BvhNode; right?: BvhNode; items?: PreparedNode[] }
export function buildBvh(scene: Scene3DIR): BvhNode {
  const items = prepareScene(scene).map((n) => ({ n, b: n.bounds }));
  const build = (list: typeof items): BvhNode => {
    const min: Vec3 = [Math.min(...list.map((i) => i.b.min[0])), Math.min(...list.map((i) => i.b.min[1])), Math.min(...list.map((i) => i.b.min[2]))];
    const max: Vec3 = [Math.max(...list.map((i) => i.b.max[0])), Math.max(...list.map((i) => i.b.max[1])), Math.max(...list.map((i) => i.b.max[2]))];
    if (list.length <= 2) return { min, max, items: list.map((i) => i.n) };
    const ext = sub(max, min); const axis = ext.indexOf(Math.max(...ext));
    const sorted = [...list].sort((a, b) => (a.b.min[axis] + a.b.max[axis]) - (b.b.min[axis] + b.b.max[axis]));
    const mid = Math.floor(sorted.length / 2);
    return { min, max, left: build(sorted.slice(0, mid)), right: build(sorted.slice(mid)) };
  };
  return build(items);
}
function rayBox(ray: Ray, min: Vec3, max: Vec3, tMax: number): boolean {
  let t0 = 0, t1 = tMax;
  for (let i = 0; i < 3; i++) {
    if (Math.abs(ray.dir[i]) < 1e-12) { if (ray.origin[i] < min[i] || ray.origin[i] > max[i]) return false; }
    else {
      let ta = (min[i] - ray.origin[i]) / ray.dir[i], tb = (max[i] - ray.origin[i]) / ray.dir[i];
      if (ta > tb) [ta, tb] = [tb, ta];
      t0 = Math.max(t0, ta); t1 = Math.min(t1, tb); if (t1 < t0) return false;
    }
  }
  return true;
}
function bvhCandidates(bvh: BvhNode, ray: Ray, tMax: number, out: PreparedNode[] = []): PreparedNode[] {
  if (!rayBox(ray, bvh.min, bvh.max, tMax)) return out;
  if (bvh.items) out.push(...bvh.items);
  else { if (bvh.left) bvhCandidates(bvh.left, ray, tMax, out); if (bvh.right) bvhCandidates(bvh.right, ray, tMax, out); }
  return out;
}

function primitiveIntervals(n: Node3d, ray: Ray): Interval[] {
  // ray in local space; dir not normalized under scale — t stays world-consistent.
  const o = ray.origin, d = ray.dir;
  const mk = (t: number, normal: Vec3): Boundary => ({ t, normal: norm(normal), node: n, localPoint: add(o, mul(d, t)) });
  const quad = (a: number, b: number, c: number): [number, number] | null => {
    const disc = b * b - 4 * a * c; if (disc < 0 || Math.abs(a) < 1e-14) return null;
    const s = Math.sqrt(disc); return [(-b - s) / (2 * a), (-b + s) / (2 * a)];
  };
  switch (n.kind) {
    case 'sphere': {
      const r = n.radius!; const ts = quad(dot(d, d), 2 * dot(o, d), dot(o, o) - r * r); if (!ts) return [];
      return [{ t0: mk(ts[0], add(o, mul(d, ts[0]))), t1: mk(ts[1], add(o, mul(d, ts[1]))) }];
    }
    case 'box': {
      const h = mul(n.size!, .5); let t0 = -Infinity, t1 = Infinity; let n0: Vec3 = [1, 0, 0], n1: Vec3 = [-1, 0, 0];
      for (let i = 0; i < 3; i++) {
        if (Math.abs(d[i]) < 1e-14) { if (o[i] < -h[i] || o[i] > h[i]) return []; continue; }
        let ta = (-h[i] - o[i]) / d[i], tb = (h[i] - o[i]) / d[i];
        const na: Vec3 = [0, 0, 0]; na[i] = -1; const nb: Vec3 = [0, 0, 0]; nb[i] = 1;
        if (ta > tb) { [ta, tb] = [tb, ta]; }
        const enterN = d[i] > 0 ? na : nb, exitN = d[i] > 0 ? nb : na;
        if (ta > t0) { t0 = ta; n0 = enterN; } if (tb < t1) { t1 = tb; n1 = exitN; }
      }
      return t1 >= t0 ? [{ t0: mk(t0, n0), t1: mk(t1, n1) }] : [];
    }
    case 'plane': {
      if (Math.abs(d[1]) < 1e-14) return [];
      const t = -o[1] / d[1]; const p = add(o, mul(d, t));
      if (Math.abs(p[0]) > n.size![0] / 2 || Math.abs(p[2]) > n.size![2] / 2) return [];
      const b = mk(t, [0, 1, 0]); return [{ t0: b, t1: b }];
    }
    case 'cylinder': case 'cone': {
      const r = n.radius!, hh = n.height! / 2;
      const ts = n.kind === 'cylinder'
        ? quad(d[0]*d[0] + d[2]*d[2], 2 * (o[0]*d[0] + o[2]*d[2]), o[0]*o[0] + o[2]*o[2] - r*r)
        : (() => { const k = (r / n.height!) ** 2;
            return quad(d[0]*d[0]+d[2]*d[2]-k*d[1]*d[1],
              2*(o[0]*d[0]+o[2]*d[2]-k*(hh-o[1])*-d[1]),
              o[0]*o[0]+o[2]*o[2]-k*(hh-o[1])**2); })();
      const spans: Array<[number, Vec3, number, Vec3]> = [];
      if (ts) {
        const [ta, tb] = ts;
        const pa = add(o, mul(d, ta)), pb = add(o, mul(d, tb));
        const sideN = (p: Vec3): Vec3 => n.kind === 'cylinder' ? [p[0], 0, p[2]] : [p[0], (r / n.height!) * Math.hypot(p[0], p[2]), p[2]];
        const yOk = (p: Vec3) => p[1] >= -hh - 1e-9 && p[1] <= hh + 1e-9;
        if (yOk(pa) && yOk(pb)) spans.push([ta, sideN(pa), tb, sideN(pb)]);
        else if (yOk(pa) || yOk(pb)) {
          // clip against caps
          const capT = (y: number) => Math.abs(d[1]) < 1e-14 ? Infinity : (y - o[1]) / d[1];
          const cand: Array<[number, Vec3]> = [];
          if (yOk(pa)) cand.push([ta, sideN(pa)]); if (yOk(pb)) cand.push([tb, sideN(pb)]);
          for (const y of [-hh, hh]) { const t = capT(y); const p = add(o, mul(d, t));
            const rr = n.kind === 'cylinder' ? r : r * (hh - y) / n.height!;
            if (Math.hypot(p[0], p[2]) <= rr + 1e-9) cand.push([t, [0, Math.sign(y) || 1, 0]]); }
          cand.sort((a, b) => a[0] - b[0]);
          if (cand.length >= 2) spans.push([cand[0][0], cand[0][1], cand[cand.length-1][0], cand[cand.length-1][1]]);
        }
      } else {
        // caps only (ray parallel to axis through interior handled by cap pair)
        if (Math.abs(d[1]) > 1e-14) {
          const cand: Array<[number, Vec3]> = [];
          for (const y of [-hh, hh]) { const t = (y - o[1]) / d[1]; const p = add(o, mul(d, t));
            const rr = n.kind === 'cylinder' ? r : r * (hh - y) / n.height!;
            if (Math.hypot(p[0], p[2]) <= rr + 1e-9) cand.push([t, [0, Math.sign(y) || 1, 0]]); }
          cand.sort((a, b) => a[0] - b[0]);
          if (cand.length >= 2) spans.push([cand[0][0], cand[0][1], cand[1][0], cand[1][1]]);
        }
      }
      return spans.map(([ta, na, tb, nb]) => ({ t0: mk(ta, na), t1: mk(tb, nb) }));
    }
    case 'torus': {
      // Marching-free approach: sample SDF sign changes + bisection (deterministic).
      const R = n.radius!, r = n.tubeRadius!;
      const sdf = (p: Vec3) => Math.hypot(Math.hypot(p[0], p[2]) - R, p[1]) - r;
      const grad = (p: Vec3): Vec3 => {
        const q = Math.hypot(p[0], p[2]) || 1e-9;
        return norm([p[0] * (1 - R / q), p[1], p[2] * (1 - R / q)]);
      };
      const bound = R + r; const ts = quad(dot(d, d), 2 * dot(o, d), dot(o, o) - bound * bound);
      if (!ts) return [];
      const [ta, tb] = ts; const steps = 96; const roots: number[] = [];
      let prevT = ta, prevS = sdf(add(o, mul(d, ta)));
      for (let i = 1; i <= steps; i++) {
        const t = ta + (tb - ta) * i / steps; const s = sdf(add(o, mul(d, t)));
        if ((prevS <= 0) !== (s <= 0)) {
          let lo = prevT, hi = t;
          for (let k = 0; k < 40; k++) { const mid = (lo + hi) / 2;
            if ((sdf(add(o, mul(d, mid))) <= 0) === (prevS <= 0)) lo = mid; else hi = mid; }
          roots.push((lo + hi) / 2);
        }
        prevT = t; prevS = s;
      }
      const out: Interval[] = [];
      for (let i = 0; i + 1 < roots.length; i += 2)
        out.push({ t0: mk(roots[i], grad(add(o, mul(d, roots[i])))), t1: mk(roots[i+1], grad(add(o, mul(d, roots[i+1])))) });
      return out;
    }
    case 'mesh': {
      // Möller–Trumbore over indexed triangles; closed-mesh hits pair into intervals.
      const hits: Boundary[] = [];
      for (const f of n.mesh?.faces ?? []) {
        const a = n.mesh!.vertices[f[0]], b = n.mesh!.vertices[f[1]], c = n.mesh!.vertices[f[2]];
        const e1 = sub(b, a), e2 = sub(c, a), pv = cross(d, e2), det = dot(e1, pv);
        if (Math.abs(det) < 1e-14) continue;
        const invDet = 1 / det, tv = sub(o, a), u = dot(tv, pv) * invDet;
        if (u < -1e-9 || u > 1 + 1e-9) continue;
        const qv = cross(tv, e1), v = dot(d, qv) * invDet;
        if (v < -1e-9 || u + v > 1 + 1e-9) continue;
        const t = dot(e2, qv) * invDet;
        hits.push(mk(t, norm(cross(e1, e2))));
      }
      hits.sort((x, y) => x.t - y.t);
      const dedup = hits.filter((h, i) => i === 0 || Math.abs(h.t - hits[i - 1].t) > 1e-9);
      const out: Interval[] = [];
      for (let i = 0; i + 1 < dedup.length; i += 2) out.push({ t0: dedup[i], t1: dedup[i + 1] });
      if (dedup.length % 2 === 1) { const last = dedup[dedup.length - 1]; out.push({ t0: last, t1: last }); }
      return out;
    }
    default: return [];
  }
}
function nodeIntervals(prep: PreparedNode, ray: Ray): Interval[] {
  const n = prep.node;
  if (n.kind === 'csg') {
    const childIvs = prep.children.map((c) => nodeIntervals(c, ray));
    if (!childIvs.length) return [];
    let acc = childIvs[0];
    for (let i = 1; i < childIvs.length; i++) {
      const other = childIvs[i]; const next: Interval[] = [];
      if (n.csgOp === 'union') {
        const all = [...acc, ...other].sort((a, b) => a.t0.t - b.t0.t);
        for (const iv of all) {
          const last = next[next.length - 1];
          if (last && iv.t0.t <= last.t1.t) { if (iv.t1.t > last.t1.t) last.t1 = iv.t1; }
          else next.push({ ...iv });
        }
      } else if (n.csgOp === 'intersect') {
        for (const a of acc) for (const b of other) {
          const t0 = a.t0.t >= b.t0.t ? a.t0 : b.t0; const t1 = a.t1.t <= b.t1.t ? a.t1 : b.t1;
          if (t1.t >= t0.t) next.push({ t0, t1 });
        }
      } else { // subtract: acc minus other; cut faces flip the cutter normal
        let pieces = acc;
        for (const b of other) {
          const kept: Interval[] = [];
          for (const a of pieces) {
            if (b.t1.t <= a.t0.t || b.t0.t >= a.t1.t) { kept.push(a); continue; }
            if (b.t0.t > a.t0.t) kept.push({ t0: a.t0, t1: { ...b.t0, normal: mul(b.t0.normal, -1) } });
            if (b.t1.t < a.t1.t) kept.push({ t0: { ...b.t1, normal: mul(b.t1.normal, -1) }, t1: a.t1 });
          }
          pieces = kept;
        }
        next.push(...pieces);
      }
      acc = next;
    }
    return acc;
  }
  const localRay: Ray = { origin: xformPoint(prep.inv, ray.origin), dir: xformDir(prep.inv, ray.dir) };
  return primitiveIntervals(n, localRay).map((iv) => ({
    t0: { ...iv.t0, normal: norm(xformDir(prep.normalMat, iv.t0.normal)) },
    t1: { ...iv.t1, normal: norm(xformDir(prep.normalMat, iv.t1.normal)) },
  }));
}

function directHit(prep: PreparedNode, ray: Ray, tMin: number, tMax: number): Hit | null {
  const n = prep.node;
  if (n.kind === 'csg' || n.kind === 'cylinder' || n.kind === 'cone' || n.kind === 'torus' || n.kind === 'mesh') {
    let best: Hit | null = null;
    for (const iv of nodeIntervals(prep, ray)) for (const b of [iv.t0, iv.t1]) {
      if (b.t > tMin && b.t < tMax && (!best || b.t < best.t))
        best = { t: b.t, point: add(ray.origin, mul(ray.dir, b.t)), normal: b.normal, node: b.node, localPoint: b.localPoint, frontFace: dot(ray.dir, b.normal) < 0 };
    }
    return best;
  }
  const o = xformPoint(prep.inv, ray.origin), d = xformDir(prep.inv, ray.dir);
  let t = Infinity; let localNormal: Vec3 = [0, 1, 0];
  if (n.kind === 'sphere') {
    const r = n.radius!; const a = dot(d, d), b = 2 * dot(o, d), c = dot(o, o) - r * r;
    const disc = b * b - 4 * a * c; if (disc < 0) return null;
    const sq = Math.sqrt(disc); const t0 = (-b - sq) / (2 * a), t1 = (-b + sq) / (2 * a);
    t = t0 > tMin ? t0 : t1; if (!(t > tMin && t < tMax)) return null;
    localNormal = add(o, mul(d, t));
  } else if (n.kind === 'plane') {
    if (Math.abs(d[1]) < 1e-14) return null;
    t = -o[1] / d[1]; if (!(t > tMin && t < tMax)) return null;
    const px = o[0] + d[0] * t, pz = o[2] + d[2] * t;
    if (Math.abs(px) > n.size![0] / 2 || Math.abs(pz) > n.size![2] / 2) return null;
    localNormal = [0, 1, 0];
  } else { // box slab
    const h = mul(n.size!, .5); let t0 = -Infinity, t1 = Infinity;
    let n0: Vec3 = [1, 0, 0], n1: Vec3 = [-1, 0, 0];
    for (let i = 0; i < 3; i++) {
      if (Math.abs(d[i]) < 1e-14) { if (o[i] < -h[i] || o[i] > h[i]) return null; continue; }
      let ta = (-h[i] - o[i]) / d[i], tb = (h[i] - o[i]) / d[i];
      const na: Vec3 = [0, 0, 0]; na[i] = -1; const nb: Vec3 = [0, 0, 0]; nb[i] = 1;
      if (ta > tb) [ta, tb] = [tb, ta];
      if (ta > t0) { t0 = ta; n0 = d[i] > 0 ? na : nb; }
      if (tb < t1) { t1 = tb; n1 = d[i] > 0 ? nb : na; }
    }
    if (t1 < t0) return null;
    t = t0 > tMin ? t0 : t1; localNormal = t0 > tMin ? n0 : n1;
    if (!(t > tMin && t < tMax)) return null;
  }
  const normal = norm(xformDir(prep.normalMat, localNormal));
  return { t, point: add(ray.origin, mul(ray.dir, t)), normal, node: n,
    localPoint: add(o, mul(d, t)), frontFace: dot(ray.dir, normal) < 0 };
}
function intersectScene(scene: Scene3DIR, bvh: BvhNode, ray: Ray, tMin: number, tMax: number): Hit | null {
  let best: Hit | null = null;
  void scene;
  const walk = (node: BvhNode): void => {
    if (!rayBox(ray, node.min, node.max, best ? best.t : tMax)) return;
    if (node.items) {
      for (const prep of node.items) {
        const hit = directHit(prep, ray, tMin, best ? best.t : tMax);
        if (hit) best = hit;
      }
    } else { if (node.left) walk(node.left); if (node.right) walk(node.right); }
  };
  walk(bvh);
  return best;
}

function directHitT(prep: PreparedNode, ray: Ray, tMin: number, tMax: number): number {
  const n = prep.node;
  if (n.kind === 'csg' || n.kind === 'cylinder' || n.kind === 'cone' || n.kind === 'torus' || n.kind === 'mesh') {
    const hit = directHit(prep, ray, tMin, tMax); return hit ? hit.t : Infinity;
  }
  const m = prep.inv, o = ray.origin, d = ray.dir;
  const ox = m[0]*o[0]+m[1]*o[1]+m[2]*o[2]+m[3], oy = m[4]*o[0]+m[5]*o[1]+m[6]*o[2]+m[7], oz = m[8]*o[0]+m[9]*o[1]+m[10]*o[2]+m[11];
  const dx = m[0]*d[0]+m[1]*d[1]+m[2]*d[2], dy = m[4]*d[0]+m[5]*d[1]+m[6]*d[2], dz = m[8]*d[0]+m[9]*d[1]+m[10]*d[2];
  if (n.kind === 'sphere') {
    const r = n.radius!; const a = dx*dx+dy*dy+dz*dz, b = 2*(ox*dx+oy*dy+oz*dz), c = ox*ox+oy*oy+oz*oz-r*r;
    const disc = b*b-4*a*c; if (disc < 0) return Infinity;
    const sq = Math.sqrt(disc); const t0 = (-b-sq)/(2*a), t1 = (-b+sq)/(2*a);
    const t = t0 > tMin ? t0 : t1; return t > tMin && t < tMax ? t : Infinity;
  }
  if (n.kind === 'plane') {
    if (Math.abs(dy) < 1e-14) return Infinity;
    const t = -oy/dy; if (!(t > tMin && t < tMax)) return Infinity;
    return Math.abs(ox+dx*t) <= n.size![0]/2 && Math.abs(oz+dz*t) <= n.size![2]/2 ? t : Infinity;
  }
  const hx = n.size![0]/2, hy = n.size![1]/2, hz = n.size![2]/2;
  let t0 = -Infinity, t1 = Infinity;
  const oo = [ox,oy,oz], dd = [dx,dy,dz], hh = [hx,hy,hz];
  for (let i = 0; i < 3; i++) {
    if (Math.abs(dd[i]) < 1e-14) { if (oo[i] < -hh[i] || oo[i] > hh[i]) return Infinity; continue; }
    let ta = (-hh[i]-oo[i])/dd[i], tb = (hh[i]-oo[i])/dd[i];
    if (ta > tb) [ta,tb] = [tb,ta];
    if (ta > t0) t0 = ta; if (tb < t1) t1 = tb;
  }
  if (t1 < t0) return Infinity;
  const t = t0 > tMin ? t0 : t1; return t > tMin && t < tMax ? t : Infinity;
}
function intersectAny(scene: Scene3DIR, bvh: BvhNode, ray: Ray, tMin: number, tMax: number, blockTransmissive = false): boolean {
  let found = false;
  const walk = (node: BvhNode): void => {
    if (found || !rayBox(ray, node.min, node.max, tMax)) return;
    if (node.items) {
      for (const prep of node.items) {
        if (directHitT(prep, ray, tMin, tMax) !== Infinity) {
          if (blockTransmissive && (scene.materials[prep.node.material]?.transmission ?? 0) >= .5) continue;
          found = true; return;
        }
      }
    } else { if (node.left) walk(node.left); if (node.right) walk(node.right); }
  };
  walk(bvh); return found;
}
export function rayHit(scene: Scene3DIR, origin: Vec3, dir: Vec3): Hit | null {
  return intersectScene(scene, buildBvh(scene), { origin, dir: norm(dir) }, 1e-6, Infinity);
}

// ---------------------------------------------------------------- shading
function seededRng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function patternAlbedo(m: Material3d, p: Vec3): Vec3 {
  const s = Math.max(.01, m.patternScale);
  if (m.pattern === 'checker') {
    const c = (Math.floor(p[0] * s) + Math.floor(p[1] * s) + Math.floor(p[2] * s)) % 2 === 0;
    return c ? m.albedo : mul(m.albedo, .18);
  }
  if (m.pattern === 'brushed') return mul(m.albedo, .82 + .18 * Math.sin(p[1] * 140 * s + Math.sin(p[0] * 7)));
  if (m.pattern === 'wood') {
    const ring = .5 + .5 * Math.sin(Math.hypot(p[0], p[2]) * 14 * s + Math.sin(p[1] * 3) * 1.5);
    return mulV(m.albedo, [.55 + .45 * ring, .42 + .4 * ring, .3 + .3 * ring]);
  }
  return m.albedo;
}
const fresnelSchlick = (cosTheta: number, f0: Vec3): Vec3 => {
  const m = Math.pow(1 - Math.max(0, cosTheta), 5);
  return [f0[0] + (1 - f0[0]) * m, f0[1] + (1 - f0[1]) * m, f0[2] + (1 - f0[2]) * m];
};
function ggxD(nDotH: number, rough: number): number {
  const a = rough * rough, a2 = a * a;
  const den = nDotH * nDotH * (a2 - 1) + 1;
  return a2 / (Math.PI * den * den);
}
function ggxG(nDotV: number, nDotL: number, rough: number): number {
  const k = (rough + 1) ** 2 / 8;
  const g1 = (x: number) => x / (x * (1 - k) + k);
  return g1(Math.max(nDotV, 0)) * g1(Math.max(nDotL, 0));
}
function skyColor(scene: Scene3DIR, dir: Vec3): Vec3 {
  if (scene.sky.mode === 'none') return [0.02, 0.02, 0.03];
  const t = Math.max(0, Math.min(1, dir[1] * .5 + .5));
  const top: Vec3 = scene.sky.mode === 'morning' ? [.35, .55, .95] : [.55, .62, .72];
  const horizon: Vec3 = scene.sky.mode === 'morning' ? [1.1, .72, .45] : [.92, .93, .95];
  const ground: Vec3 = [.22, .2, .18];
  const base = dir[1] >= 0
    ? add(mul(horizon, 1 - t), mul(top, t)) : add(mul(horizon, 1 + dir[1]), mul(ground, -dir[1]));
  // procedural softbox / sun glow toward key light direction
  let glow: Vec3 = [0, 0, 0];
  for (const l of scene.lights) {
    const ld = norm(sub(l.position, [0, 0, 0]));
    const g = Math.pow(Math.max(0, dot(dir, ld)), l.kind === 'area' ? 24 : 180);
    glow = add(glow, mul(l.color, g * (l.kind === 'area' ? .8 : 2.2)));
  }
  return mul(add(base, glow), scene.sky.intensity);
}
interface TraceOpts { maxDepth: number; seed: number; ambient: Vec3 }
function trace(scene: Scene3DIR, bvh: BvhNode, ray: Ray, depth: number, rng: () => number, opts: TraceOpts): Vec3 {
  const hit = intersectScene(scene, bvh, ray, 1e-4, Infinity);
  if (!hit) return skyColor(scene, ray.dir);
  const mat = scene.materials[hit.node.material] ?? defaultMaterial('default');
  const albedo = patternAlbedo(mat, hit.localPoint);
  const n = hit.frontFace ? hit.normal : mul(hit.normal, -1);
  const view = mul(ray.dir, -1);
  const nDotV = Math.max(0, dot(n, view));
  const f0: Vec3 = mat.metallic > 0
    ? add(mul([.04, .04, .04], 1 - mat.metallic), mul(albedo, mat.metallic)) : [.04, .04, .04];
  let color: Vec3 = [...mat.emissive] as Vec3;
  const rough = Math.max(.03, mat.roughness);
  // direct lights with soft shadows
  for (const light of scene.lights) {
    const samples = light.kind === 'area' ? 2 : 1;
    for (let s = 0; s < samples; s++) {
      let lp = light.position; let atten = 1;
      if (light.kind === 'directional') { lp = add(hit.point, mul(norm(sub(light.position, light.target)), 50)); }
      else {
        if (light.kind === 'area') {
          const u = norm(cross(sub(light.target, light.position), [0, 1, 0]));
          const v = norm(cross(sub(light.target, light.position), u));
          lp = add(light.position, add(mul(u, (rng() - .5) * light.size), mul(v, (rng() - .5) * light.size)));
        }
        const dist2 = Math.max(.05, dot(sub(lp, hit.point), sub(lp, hit.point)));
        atten = 1 / dist2;
      }
      const toL = sub(lp, hit.point); const dist = len(toL); const ldir = mul(toL, 1 / dist);
      const nDotL = dot(n, ldir); if (nDotL <= 0) continue;
      if (intersectAny(scene, bvh, { origin: add(hit.point, mul(n, 1e-4)), dir: ldir }, 1e-4, dist - 1e-3, true)) continue;
      const h = norm(add(view, ldir)); const nDotH = Math.max(0, dot(n, h));
      const F = fresnelSchlick(Math.max(0, dot(h, view)), f0);
      const spec = mul(F, ggxD(nDotH, rough) * ggxG(nDotV, nDotL, rough) / Math.max(1e-6, 4 * nDotV * nDotL));
      const kdScale = (1 - mat.metallic) * (1 - mat.transmission); const kd: Vec3 = [(1 - F[0]) * kdScale, (1 - F[1]) * kdScale, (1 - F[2]) * kdScale];
      const diffuse = mulV(mul(albedo, 1 / Math.PI), kd);
      const radiance = mul(light.color, light.intensity * atten * nDotL / samples);
      color = add(color, mulV(add(diffuse, spec), radiance));
    }
  }
  // ambient sky + cosine AO / 1-bounce GI (seeded)
  {
    const tangent = norm(cross(Math.abs(n[1]) < .9 ? [0, 1, 0] : [1, 0, 0], n));
    const bitangent = cross(n, tangent);
    const u1 = rng(), u2 = rng(); const r = Math.sqrt(u1), phi = 2 * Math.PI * u2;
    const dir = norm(add(add(mul(tangent, r * Math.cos(phi)), mul(bitangent, r * Math.sin(phi))), mul(n, Math.sqrt(Math.max(0, 1 - u1)))));
    const occl = intersectAny(scene, bvh, { origin: add(hit.point, mul(n, 1e-4)), dir }, 1e-4, 6);
    const ao = occl ? .25 : 1;
    const gi = depth === 0 && occl
      ? mul(trace(scene, bvh, { origin: add(hit.point, mul(n, 1e-4)), dir }, depth + 1, rng, opts), .18)
      : [0, 0, 0] as Vec3;
    const ambient = mulV(albedo, opts.ambient);
    color = add(color, add(mul(ambient, .32 * ao * (1 - mat.metallic) * (1 - mat.transmission)), mulV(albedo, gi)));
  }
  if (depth < opts.maxDepth) {
    const F = fresnelSchlick(nDotV, f0);
    if (mat.transmission > 0) {
      const eta = hit.frontFace ? 1 / mat.ior : mat.ior;
      const cosI = Math.min(1, dot(view, n));
      const sin2T = eta * eta * (1 - cosI * cosI);
      let dir: Vec3;
      if (sin2T > 1) dir = reflect(ray.dir, n); // total internal reflection
      else dir = norm(add(mul(ray.dir, eta), mul(n, eta * cosI - Math.sqrt(1 - sin2T))));
      const refr = trace(scene, bvh, { origin: add(hit.point, mul(dir, 1e-4)), dir }, depth + 1, rng, opts);
      const refl = trace(scene, bvh, { origin: add(hit.point, mul(n, 1e-4)), dir: reflect(ray.dir, n) }, depth + 1, rng, opts);
      color = add(color, add(mulV(refr, mul(albedo, mat.transmission)), mulV(refl, F)));
    } else if ((mat.metallic > .35 || rough < .4) && depth < 2) {
      // glossy reflection, roughness-jittered deterministically
      const jitter = mul([rng() - .5, rng() - .5, rng() - .5], rough * .35);
      const dir = norm(add(reflect(ray.dir, n), jitter));
      if (dot(dir, n) > 0) {
        const refl = trace(scene, bvh, { origin: add(hit.point, mul(n, 1e-4)), dir }, depth + 1, rng, opts);
        color = add(color, mulV(refl, mul(F, .92)));
      }
    }
  }
  return color;
}
const aces = (x: number) => Math.max(0, Math.min(1, x * (2.51 * x + .03) / (x * (2.43 * x + .59) + .14)));
const toSrgb = (x: number) => x <= .0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - .055;

export interface RenderOptions { width?: number; height?: number; samples?: number; seed?: number; maxDepth?: number; orbitDeg?: number }
export function renderSceneRgba(sceneIn: Scene3DIR, opts: RenderOptions = {}): { rgba: Uint8ClampedArray; width: number; height: number } {
  const scene = assertScene(clone(sceneIn));
  const width = Math.max(8, Math.min(1024, Math.floor(opts.width ?? 160)));
  const height = Math.max(8, Math.min(1024, Math.floor(opts.height ?? 120)));
  const samples = Math.max(1, Math.min(256, Math.floor(opts.samples ?? 4)));
  const bvh = buildBvh(scene);
  let camPos = scene.camera.position;
  if (opts.orbitDeg) {
    const a = opts.orbitDeg * Math.PI / 180; const rel = sub(camPos, scene.camera.target);
    camPos = add(scene.camera.target, [rel[0] * Math.cos(a) + rel[2] * Math.sin(a), rel[1], -rel[0] * Math.sin(a) + rel[2] * Math.cos(a)]);
  }
  const forward = norm(sub(scene.camera.target, camPos));
  const right = norm(cross(forward, [0, 1, 0]));
  const up = cross(right, forward);
  const tanHalf = Math.tan(scene.camera.fovDeg * Math.PI / 360);
  const aspect = width / height;
  const focus = scene.camera.focusDistance > 0 ? scene.camera.focusDistance : len(sub(scene.camera.target, camPos));
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    let acc: Vec3 = [0, 0, 0];
    for (let s = 0; s < samples; s++) {
      const rng = seededRng(((opts.seed ?? 1337) ^ (x * 374761393) ^ (y * 668265263) ^ (s * 2246822519)) >>> 0);
      const jx = samples > 1 ? rng() : .5, jy = samples > 1 ? rng() : .5;
      const u = (2 * ((x + jx) / width) - 1) * aspect * tanHalf;
      const v = (1 - 2 * ((y + jy) / height)) * tanHalf;
      let dir = norm(add(add(forward, mul(right, u)), mul(up, v)));
      let origin = camPos;
      if (scene.camera.aperture > 0) {
        const focalPoint = add(camPos, mul(dir, focus));
        const r = scene.camera.aperture * Math.sqrt(rng()), th = 2 * Math.PI * rng();
        origin = add(camPos, add(mul(right, r * Math.cos(th)), mul(up, r * Math.sin(th))));
        dir = norm(sub(focalPoint, origin));
      }
      acc = add(acc, trace(scene, bvh, { origin, dir }, 0, rng, { maxDepth: opts.maxDepth ?? 4, seed: opts.seed ?? 1337, ambient: skyColor(scene, [0, 1, 0]) }));
    }
    const idx = (y * width + x) * 4;
    for (let c = 0; c < 3; c++) rgba[idx + c] = Math.round(255 * toSrgb(aces(acc[c] / samples)));
    rgba[idx + 3] = 255;
  }
  return { rgba, width, height };
}
export const renderScenePng = (scene: Scene3DIR, opts: RenderOptions = {}): Uint8Array => {
  const r = renderSceneRgba(scene, opts); return encodeRgbaToPng(r.rgba, r.width, r.height);
};
function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length); const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8); view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}
function extractIdat(png: Uint8Array): Uint8Array {
  let pos = 8;
  while (pos + 12 <= png.length) {
    const len = new DataView(png.buffer, png.byteOffset + pos).getUint32(0);
    const type = String.fromCharCode(...png.subarray(pos + 4, pos + 8));
    if (type === 'IDAT') return png.subarray(pos + 8, pos + 8 + len);
    pos += 12 + len;
  }
  return halt('internal: PNG without IDAT');
}
export function renderSceneApng(scene: Scene3DIR, opts: RenderOptions & { frames?: number; fps?: number } = {}): Uint8Array {
  const frames = Math.max(2, Math.min(120, Math.floor(opts.frames ?? 12)));
  const fps = Math.max(1, Math.min(60, opts.fps ?? 12));
  const first = renderSceneRgba(scene, { ...opts, orbitDeg: 0 });
  const parts: Uint8Array[] = [new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])];
  const ihdr = new Uint8Array(13); const iv = new DataView(ihdr.buffer);
  iv.setUint32(0, first.width); iv.setUint32(4, first.height); ihdr[8] = 8; ihdr[9] = 6;
  parts.push(pngChunk('IHDR', ihdr));
  const actl = new Uint8Array(8); new DataView(actl.buffer).setUint32(0, frames);
  parts.push(pngChunk('acTL', actl));
  let seq = 0;
  for (let f = 0; f < frames; f++) {
    const frame = f === 0 ? first : renderSceneRgba(scene, { ...opts, orbitDeg: (opts.orbitDeg ?? 360) * f / frames });
    const idat = extractIdat(encodeRgbaToPng(frame.rgba, frame.width, frame.height));
    const fctl = new Uint8Array(26); const fv = new DataView(fctl.buffer);
    fv.setUint32(0, seq++); fv.setUint32(4, frame.width); fv.setUint32(8, frame.height);
    fv.setUint16(20, 1); fv.setUint16(22, fps);
    parts.push(pngChunk('fcTL', fctl));
    if (f === 0) parts.push(pngChunk('IDAT', idat));
    else {
      const fdat = new Uint8Array(4 + idat.length);
      new DataView(fdat.buffer).setUint32(0, seq++); fdat.set(idat, 4);
      parts.push(pngChunk('fdAT', fdat));
    }
  }
  parts.push(pngChunk('IEND', new Uint8Array(0)));
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let off = 0; for (const p of parts) { out.set(p, off); off += p.length; }
  return out;
}

// ---------------------------------------------------------------- mesh export
interface Mesh { positions: Vec3[]; normals: Vec3[]; indices: number[]; node: Node3d }
function tessellate(n: Node3d, world: Mat4): Mesh[] {
  if (n.kind === 'csg') return (n.children ?? []).flatMap((c) => tessellate(c, matMul(world, matFromTransform(n.transform))));
  const m = matMul(world, matFromTransform(n.transform));
  const positions: Vec3[] = [], normals: Vec3[] = [], indices: number[] = [];
  const push = (p: Vec3, normal: Vec3) => { positions.push(xformPoint(m, p)); normals.push(xformNormal(m, normal)); return positions.length - 1; };
  const tri = (a: number, b: number, c: number) => indices.push(a, b, c);
  const quad = (a: number, b: number, c: number, d: number) => { tri(a, b, c); tri(a, c, d); };
  if (n.kind === 'mesh') {
    for (const f of n.mesh?.faces ?? []) {
      const [a, b, c] = f.map((i) => n.mesh!.vertices[i]);
      const normal = norm(cross(sub(b, a), sub(c, a)));
      const ids = [a, b, c].map((p) => push(p, normal));
      tri(ids[0], ids[1], ids[2]);
    }
  } else if (n.kind === 'sphere' || n.kind === 'torus') {
    const nu = 24, nv = 16;
    const pt = (u: number, v: number): [Vec3, Vec3] => {
      if (n.kind === 'sphere') {
        const th = u * 2 * Math.PI, ph = v * Math.PI, r = n.radius!;
        const p: Vec3 = [r * Math.sin(ph) * Math.cos(th), r * Math.cos(ph), r * Math.sin(ph) * Math.sin(th)];
        return [p, norm(p)];
      }
      const th = u * 2 * Math.PI, ph = v * 2 * Math.PI, R = n.radius!, r = n.tubeRadius!;
      const center: Vec3 = [R * Math.cos(th), 0, R * Math.sin(th)];
      const p: Vec3 = [(R + r * Math.cos(ph)) * Math.cos(th), r * Math.sin(ph), (R + r * Math.cos(ph)) * Math.sin(th)];
      return [p, norm(sub(p, center))];
    };
    const grid: number[][] = [];
    for (let j = 0; j <= nv; j++) { grid.push([]); for (let i = 0; i <= nu; i++) { const [p, nn] = pt(i / nu, j / nv); grid[j].push(push(p, nn)); } }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) quad(grid[j][i], grid[j][i+1], grid[j+1][i+1], grid[j+1][i]);
  } else if (n.kind === 'box' || n.kind === 'plane') {
    const s = n.size!; const hx = s[0] / 2, hy = n.kind === 'plane' ? 0 : s[1] / 2, hz = s[2] / 2;
    const faces: Array<[Vec3, Vec3[]]> = n.kind === 'plane'
      ? [[[0, 1, 0], [[-hx, 0, -hz], [hx, 0, -hz], [hx, 0, hz], [-hx, 0, hz]]]]
      : [
        [[0, 0, 1], [[-hx, -hy, hz], [hx, -hy, hz], [hx, hy, hz], [-hx, hy, hz]]],
        [[0, 0, -1], [[hx, -hy, -hz], [-hx, -hy, -hz], [-hx, hy, -hz], [hx, hy, -hz]]],
        [[1, 0, 0], [[hx, -hy, hz], [hx, -hy, -hz], [hx, hy, -hz], [hx, hy, hz]]],
        [[-1, 0, 0], [[-hx, -hy, -hz], [-hx, -hy, hz], [-hx, hy, hz], [-hx, hy, -hz]]],
        [[0, 1, 0], [[-hx, hy, hz], [hx, hy, hz], [hx, hy, -hz], [-hx, hy, -hz]]],
        [[0, -1, 0], [[-hx, -hy, -hz], [hx, -hy, -hz], [hx, -hy, hz], [-hx, -hy, hz]]],
      ];
    for (const [normal, pts] of faces) { const ids = pts.map((p) => push(p, normal)); quad(ids[0], ids[1], ids[2], ids[3]); }
  } else { // cylinder / cone with caps
    const seg = 24, r = n.radius!, hh = n.height! / 2;
    const topR = n.kind === 'cone' ? 0 : r;
    for (let i = 0; i < seg; i++) {
      const a0 = i / seg * 2 * Math.PI, a1 = (i + 1) / seg * 2 * Math.PI;
      const p = (a: number, y: number, rr: number): Vec3 => [rr * Math.cos(a), y, rr * Math.sin(a)];
      const sn = (a: number): Vec3 => norm([Math.cos(a), n.kind === 'cone' ? r / n.height! : 0, Math.sin(a)]);
      const ids = [push(p(a0, -hh, r), sn(a0)), push(p(a1, -hh, r), sn(a1)), push(p(a1, hh, topR), sn(a1)), push(p(a0, hh, topR), sn(a0))];
      quad(ids[0], ids[1], ids[2], ids[3]);
      const cb = push([0, -hh, 0], [0, -1, 0]); tri(cb, push(p(a1, -hh, r), [0, -1, 0]), push(p(a0, -hh, r), [0, -1, 0]));
      if (n.kind === 'cylinder') { const ct = push([0, hh, 0], [0, 1, 0]); tri(ct, push(p(a0, hh, r), [0, 1, 0]), push(p(a1, hh, r), [0, 1, 0])); }
    }
  }
  return [{ positions, normals, indices, node: n }];
}
const sceneMeshes = (scene: Scene3DIR): Mesh[] => scene.nodes.flatMap((n) => tessellate(n, matIdentity()));
export function exportObj(sceneIn: Scene3DIR): string {
  const scene = assertScene(clone(sceneIn)); const lines = ['# Mizan Craft scene3d OBJ (verified: false)'];
  let offset = 1;
  for (const mesh of sceneMeshes(scene)) {
    lines.push(`o ${mesh.node.id}`, `usemtl ${mesh.node.material}`);
    for (const p of mesh.positions) lines.push(`v ${p.map((x) => x.toFixed(6)).join(' ')}`);
    for (const p of mesh.normals) lines.push(`vn ${p.map((x) => x.toFixed(6)).join(' ')}`);
    for (let i = 0; i < mesh.indices.length; i += 3)
      lines.push(`f ${mesh.indices.slice(i, i + 3).map((ix) => `${ix + offset}//${ix + offset}`).join(' ')}`);
    offset += mesh.positions.length;
  }
  return lines.join('\n') + '\n';
}
function b64(bytes: Uint8Array): string {
  let s = ''; const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i], b = bytes[i + 1] ?? 0, c = bytes[i + 2] ?? 0;
    s += chars[a >> 2] + chars[((a & 3) << 4) | (b >> 4)] + (i + 1 < bytes.length ? chars[((b & 15) << 2) | (c >> 6)] : '=')
      + (i + 2 < bytes.length ? chars[c & 63] : '=');
  }
  return s;
}
export function exportGltf(sceneIn: Scene3DIR): string {
  const scene = assertScene(clone(sceneIn));
  const buffers: Uint8Array[] = []; const bufferViews: unknown[] = []; const accessors: unknown[] = [];
  const addBuffer = (data: Float32Array | Uint32Array, target: number) => {
    const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    const view = bufferViews.length;
    bufferViews.push({ buffer: buffers.length, byteOffset: 0, byteLength: bytes.length, target });
    buffers.push(bytes); return view;
  };
  const meshes: unknown[] = []; const nodes: unknown[] = [];
  const matIndex = new Map(Object.keys(scene.materials).map((id, i) => [id, i]));
  for (const mesh of sceneMeshes(scene)) {
    const pos = new Float32Array(mesh.positions.flat()); const nor = new Float32Array(mesh.normals.flat());
    const idx = new Uint32Array(mesh.indices);
    const posView = addBuffer(pos, 34962), norView = addBuffer(nor, 34962), idxView = addBuffer(idx, 34963);
    const min = [0, 1, 2].map((i) => Math.min(...mesh.positions.map((p) => p[i])));
    const max = [0, 1, 2].map((i) => Math.max(...mesh.positions.map((p) => p[i])));
    const posAcc = accessors.length;
    accessors.push({ bufferView: posView, componentType: 5126, count: mesh.positions.length, type: 'VEC3', min, max });
    accessors.push({ bufferView: norView, componentType: 5126, count: mesh.normals.length, type: 'VEC3' });
    accessors.push({ bufferView: idxView, componentType: 5125, count: mesh.indices.length, type: 'SCALAR' });
    meshes.push({ name: mesh.node.id, primitives: [{ attributes: { POSITION: posAcc, NORMAL: posAcc + 1 }, indices: posAcc + 2, material: matIndex.get(mesh.node.material) ?? 0 }] });
    nodes.push({ name: mesh.node.id, mesh: meshes.length - 1 });
  }
  return JSON.stringify({
    asset: { version: '2.0', generator: 'Mizan Craft scene3d (verified: false)' },
    scene: 0, scenes: [{ nodes: nodes.map((_, i) => i) }], nodes, meshes,
    materials: Object.values(scene.materials).map((m) => ({
      name: m.id,
      pbrMetallicRoughness: { baseColorFactor: [...m.albedo, 1], metallicFactor: m.metallic, roughnessFactor: m.roughness },
      emissiveFactor: m.emissive,
      extensions: { KHR_materials_transmission: { transmissionFactor: m.transmission }, KHR_materials_ior: { ior: m.ior } },
    })),
    buffers: buffers.map((b) => ({ uri: `data:application/octet-stream;base64,${b64(b)}`, byteLength: b.length })),
    bufferViews, accessors,
  }, null, 2);
}

// ---------------------------------------------------------------- inspect / edit / dispatch
export function inspectScene(sceneIn: Scene3DIR): Record<string, unknown> {
  const scene = clone(sceneIn); const errors = validateScene(scene);
  const bounds = scene.nodes.length ? worldBounds({ id: 'root', kind: 'csg', csgOp: 'union', children: scene.nodes, material: 'default',
    transform: { position: [0, 0, 0], rotationDeg: [0, 0, 0], scale: [1, 1, 1] } }, matIdentity()) : null;
  let primitives = 0; const count = (n: Node3d) => { if (n.kind === 'csg') n.children?.forEach(count); else primitives++; };
  scene.nodes.forEach(count);
  const meshes = errors.length ? [] : sceneMeshes(scene);
  const triangles = meshes.reduce((s, m) => s + m.indices.length / 3, 0);
  const energy = Object.values(scene.materials).map((m) => ({
    material: m.id, albedoMax: Math.max(...m.albedo),
    f0: m.metallic > 0 ? m.albedo : [.04, .04, .04],
    conservesEnergy: Math.max(...m.albedo) <= 1 && m.metallic >= 0 && m.metallic <= 1 && m.roughness >= 0 && m.roughness <= 1,
  }));
  return {
    verified: false, ok: errors.length === 0, errors, bounds, primitiveCount: primitives,
    nodeCount: scene.nodes.length, triangleCount: triangles, materials: Object.keys(scene.materials),
    lights: scene.lights.map((l) => l.id), camera: scene.camera, sky: scene.sky, energy,
    bvh: errors.length ? null : 'built over top-level bounds',
  };
}
function findNode(nodes: Node3d[], id: string): Node3d | null {
  for (const n of nodes) { if (n.id === id) return n; const f = n.children ? findNode(n.children, id) : null; if (f) return f; }
  return null;
}
export function applySceneEdit(sceneIn: Scene3DIR, op: string, a: Args = {}): { scene: Scene3DIR; summary: string; data?: unknown } {
  const scene = clone(sceneIn);
  const id = String(a.id ?? a.node ?? '');
  switch (op) {
    case 'add': {
      const kindRaw = String(a.kind ?? a.primitive ?? 'sphere').toLowerCase();
      const kind = PRIMITIVE_WORDS[kindRaw] ?? halt(`unknown primitive ${kindRaw}`);
      const node = nodeFromArgs(kind, a, scene.nodes.length + 1);
      if (a.material === undefined && (a.preset !== undefined || a.albedo !== undefined || a.color !== undefined || a.metallic !== undefined)) {
        node.material = `${node.id}-mat`; scene.materials[node.material] = materialFromArgs(node.material, a);
      }
      scene.nodes.push(node); return { scene: assertScene(scene), summary: `added ${kind} ${node.id}` };
    }
    case 'remove': {
      const before = scene.nodes.length;
      scene.nodes = scene.nodes.filter((n) => n.id !== id);
      if (scene.nodes.length === before) halt(`remove unknown node ${id}`);
      return { scene: assertScene(scene), summary: `removed ${id}` };
    }
    case 'move': case 'rotate': case 'scale': {
      const n = findNode(scene.nodes, id) ?? halt(`unknown node ${id}`);
      if (op === 'move') n.transform.position = a.pos !== undefined || a.position !== undefined
        ? parseVec(a.pos ?? a.position, n.transform.position)
        : add(n.transform.position, parseVec(a.delta, [num(a.dx, 0), num(a.dy, 0), num(a.dz, 0)]));
      if (op === 'rotate') n.transform.rotationDeg = a.rot !== undefined || a.rotation !== undefined
        ? parseVec(a.rot ?? a.rotation, n.transform.rotationDeg)
        : add(n.transform.rotationDeg, parseVec(a.delta, [num(a.dx, 0), num(a.dy, 0), num(a.dz, 0)]));
      if (op === 'scale') n.transform.scale = a.factor !== undefined
        ? mul(n.transform.scale, num(a.factor, 1)) : parseVec(a.scale, n.transform.scale);
      return { scene: assertScene(scene), summary: `${op} ${id}` };
    }
    case 'csg': {
      const csgOp = String(a.csgop ?? a.csgOp ?? a.operation ?? 'subtract') as CsgOp;
      if (!['union', 'subtract', 'intersect'].includes(csgOp)) halt(`unknown csg op ${csgOp}`);
      const ids = String(a.children ?? a.ids ?? '').split(',').map((s) => s.trim()).filter(Boolean);
      if (ids.length < 2) halt('csg edit needs children=id1,id2');
      const children = ids.map((cid) => scene.nodes.find((n) => n.id === cid) ?? halt(`csg unknown child ${cid}`));
      scene.nodes = scene.nodes.filter((n) => !ids.includes(n.id));
      const node: Node3d = { id: String(a.newid ?? a.newId ?? `csg-${ids.join('-')}`), kind: 'csg', csgOp, children,
        material: children[0].material, transform: { position: [0, 0, 0], rotationDeg: [0, 0, 0], scale: [1, 1, 1] } };
      scene.nodes.push(node);
      return { scene: assertScene(scene), summary: `csg ${csgOp} ${ids.join(',')} -> ${node.id}` };
    }
    case 'set_material': {
      const n = id ? findNode(scene.nodes, id) : null;
      const matId = String(a.material ?? n?.material ?? halt('set_material needs id or material'));
      const base = scene.materials[matId];
      scene.materials[matId] = materialFromArgs(matId, a, base);
      if (n) n.material = matId;
      return { scene: assertScene(scene), summary: `material ${matId} updated` };
    }
    case 'set_camera': {
      scene.camera = {
        position: parseVec(a.pos ?? a.position, scene.camera.position), target: parseVec(a.target, scene.camera.target),
        fovDeg: num(a.fov ?? a.fovdeg, scene.camera.fovDeg), aperture: num(a.aperture, scene.camera.aperture),
        focusDistance: num(a.focus ?? a.focusdistance, scene.camera.focusDistance),
      };
      return { scene: assertScene(scene), summary: 'camera updated' };
    }
    case 'set_light': {
      const lightId = String(a.light ?? a.id ?? 'key');
      const existing = scene.lights.find((l) => l.id === lightId);
      const light: Light3d = {
        id: lightId, kind: (String(a.type ?? a.kind ?? existing?.kind ?? 'point') as Light3d['kind']),
        position: parseVec(a.pos ?? a.position, existing?.position ?? [4, 6, 3]),
        target: parseVec(a.target, existing?.target ?? [0, 0, 0]),
        color: a.color !== undefined ? parseColor(a.color, [1, 1, 1]) : existing?.color ?? [1, 1, 1],
        intensity: num(a.intensity, existing?.intensity ?? 12), size: num(a.size, existing?.size ?? 2),
      };
      scene.lights = existing ? scene.lights.map((l) => l.id === lightId ? light : l) : [...scene.lights, light];
      return { scene: assertScene(scene), summary: `light ${lightId} updated` };
    }
    case 'set_sky': {
      scene.sky = { mode: (String(a.mode ?? scene.sky.mode) as Scene3DIR['sky']['mode']), intensity: num(a.intensity, scene.sky.intensity) };
      return { scene: assertScene(scene), summary: 'sky updated' };
    }
    default: return halt(`unknown scene3d edit op "${op}" (add|remove|move|rotate|scale|csg|set_material|set_camera|set_light|set_sky)`);
  }
}
function reportFor(scene: Scene3DIR | null): CraftReport {
  const errors = scene ? validateScene(scene) : ['no scene'];
  return {
    verified: false, ok: errors.length === 0,
    checks: [{ name: 'scene3d invariants', ok: errors.length === 0, detail: errors.join('; ') || 'geometry/camera/material/light invariants hold' }],
    overlaps: [], clipped: [], errors, warnings: [],
  };
}
function commitScene(state: CraftScene3dState, scene: Scene3DIR, label: string): CraftScene3dState {
  const begun = journalBegin(state.journal, label);
  const preview = journalPreview(begun, { scene }, (candidate) => {
    const errors = candidate.scene ? validateScene(candidate.scene) : ['no scene'];
    return errors.length ? { ok: false, errors } : { ok: true };
  });
  if (!preview.ok) halt(`invariant failed, rolled back: ${preview.errors.join('; ')}`);
  const journal = journalCommit(preview.journal);
  return { scene: journal.present.scene, journal };
}
const MIME3D: Record<string, string> = { png: 'image/png', apng: 'image/apng', obj: 'model/obj', gltf: 'model/gltf+json' };
const artifact3d = (name: string, format: string, bytes: Uint8Array | string): Artifact => ({
  fileName: `${name.replace(/[^\w\u0600-\u06FF-]+/g, '-') || 'scene3d'}.${format}`,
  mimeType: MIME3D[format] ?? 'application/octet-stream',
  bytes: typeof bytes === 'string' ? new TextEncoder().encode(bytes) : bytes,
});
export function executeCraftScene3dCommand(
  command: string, args: Args = {}, state: CraftScene3dState = createCraftScene3dState(),
): CraftScene3dResult {
  const name = String(args.name ?? 'scene3d');
  const done = (next: CraftScene3dState, summary: string, artifacts: Artifact[] = [], data?: unknown): CraftScene3dResult =>
    ({ state: next, artifacts, summary, data, report: reportFor(next.scene) });
  const needScene = (): Scene3DIR => state.scene ?? halt(`${command} before scene3d.create`);
  switch (command) {
    case 'scene3d.create': {
      const scene = args.scene ? assertScene(clone(args.scene as Scene3DIR)) : parseSceneSpec(String(args.spec ?? ''));
      const next = commitScene(state, scene, 'scene3d.create');
      return done(next, `scene3d created: ${scene.nodes.length} node(s), ${Object.keys(scene.materials).length} material(s), ${scene.lights.length} light(s)`, [], inspectScene(scene));
    }
    case 'scene3d.edit': {
      const op = String(args.op ?? halt('scene3d.edit needs op'));
      if (op === 'undo' || op === 'redo') {
        const journal = op === 'undo' ? journalUndo(state.journal) : journalRedo(state.journal);
        return done({ scene: journal.present.scene, journal }, journal === state.journal ? `nothing to ${op}` : `${op} scene3d`);
      }
      const outcome = applySceneEdit(needScene(), op, args);
      return done(commitScene(state, outcome.scene, `scene3d.${op}`), outcome.summary, [], outcome.data);
    }
    case 'scene3d.render': {
      const scene = needScene();
      const frames = num(args.frames, 0);
      const format = String(args.format ?? (frames > 1 ? 'apng' : 'png')).toLowerCase();
      const opts: RenderOptions = {
        width: num(args.width, 160), height: num(args.height, 120), samples: num(args.samples ?? args.spp, 4),
        seed: num(args.seed, 1337), maxDepth: num(args.maxdepth ?? args.maxDepth, 4), orbitDeg: num(args.orbitdeg ?? args.orbitDeg, frames > 1 ? 360 : 0),
      };
      if (format === 'apng' || frames > 1) {
        const bytes = renderSceneApng(scene, { ...opts, frames: frames > 1 ? frames : 12, fps: num(args.fps, 12) });
        return done(state, `scene3d rendered APNG ${opts.width}x${opts.height} @ ${opts.samples}spp, ${frames > 1 ? frames : 12} frames`, [artifact3d(name, 'apng', bytes)]);
      }
      if (format !== 'png') halt(`unknown scene3d render format "${format}" (png|apng)`);
      const bytes = renderScenePng(scene, opts);
      return done(state, `scene3d rendered PNG ${opts.width}x${opts.height} @ ${opts.samples}spp (CPU PBR, verified: false)`, [artifact3d(name, 'png', bytes)]);
    }
    case 'scene3d.export': {
      const scene = needScene();
      const formats = String(args.format ?? args.formats ?? 'obj').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
      const artifacts = formats.map((f) => {
        if (f === 'obj') return artifact3d(name, f, exportObj(scene));
        if (f === 'gltf' || f === 'glb') return artifact3d(name, 'gltf', exportGltf(scene));
        if (f === 'png') return artifact3d(name, f, renderScenePng(scene, { width: num(args.width, 320), height: num(args.height, 240), samples: num(args.samples, 8) }));
        if (f === 'apng') return artifact3d(name, f, renderSceneApng(scene, { width: num(args.width, 160), height: num(args.height, 120), samples: num(args.samples, 4), frames: num(args.frames, 12) }));
        return halt(`unknown scene3d export format "${f}" (obj|gltf|png|apng)`);
      });
      return done(state, `scene3d exported: ${artifacts.map((a) => a.fileName).join(', ')}`, artifacts);
    }
    case 'scene3d.inspect': {
      const scene = needScene(); const data = inspectScene(scene);
      return done(state, `scene3d inspect: ${data.primitiveCount} primitive(s), ${data.triangleCount} triangle(s), verified: false`, [], data);
    }
    case 'craft.undo': case 'craft.redo': {
      const journal = command === 'craft.undo' ? journalUndo(state.journal) : journalRedo(state.journal);
      return done({ scene: journal.present.scene, journal }, journal === state.journal ? 'nothing to undo/redo' : `${command} scene3d`);
    }
    case 'craft.history': {
      const history = journalHistory(state.journal);
      return done(state, `${history.items.length} scene3d journal entr(ies)`, [], history);
    }
    default: return halt(`unknown scene3d command "${command}"`);
  }
}
