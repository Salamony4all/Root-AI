import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseSceneSpec, renderSceneRgba, renderScenePng, renderSceneApng, exportObj, exportGltf,
  inspectScene, executeCraftScene3dCommand, createCraftScene3dState, rayHit, applySceneEdit,
} from './craftScene3d';
import { executeCraftArtCommand, createCraftArtState } from './craftArt';
import { planNaturalLanguageCraftGoal, normalizeArabicForPlanning } from './craftPlanner';
import { crc32 } from './craftSynthesizers';

const pngChunks = (bytes: Uint8Array): string[] => {
  const out: string[] = []; let pos = 8;
  while (pos + 12 <= bytes.length) {
    const len = new DataView(bytes.buffer, bytes.byteOffset + pos).getUint32(0);
    const type = String.fromCharCode(...bytes.subarray(pos + 4, pos + 8));
    const stored = new DataView(bytes.buffer, bytes.byteOffset + pos + 8 + len).getUint32(0);
    assert.equal(crc32(bytes.subarray(pos + 4, pos + 8 + len)), stored, `CRC ${type}`);
    out.push(type); pos += 12 + len;
  }
  return out;
};
const meanLum = (rgba: Uint8ClampedArray) => {
  let s = 0; for (let i = 0; i < rgba.length; i += 4) s += rgba[i] + rgba[i + 1] + rgba[i + 2];
  return s / (rgba.length / 4);
};

test('scene3d: metallic vs dielectric reflectance differ', () => {
  const metal = parseSceneSpec('sphere id=b r=1 preset=gold; plane id=f pos=0,-1,0');
  const diel = parseSceneSpec('sphere id=b r=1 albedo=#ffcc55 roughness=0.25 metallic=0; plane id=f pos=0,-1,0');
  const a = renderSceneRgba(metal, { width: 48, height: 36, samples: 2 });
  const b = renderSceneRgba(diel, { width: 48, height: 36, samples: 2 });
  assert.notDeepEqual([...a.rgba], [...b.rgba]);
});

test('scene3d: shadow occlusion darkens floor under occluder', () => {
  const withBall = parseSceneSpec('sphere id=b r=1 pos=0,0.4,0; plane id=f pos=0,-1,0; light type=point pos=0,6,0 intensity=30');
  const noBall = parseSceneSpec('plane id=f pos=0,-1,0; light type=point pos=0,6,0 intensity=30');
  const a = meanLum(renderSceneRgba(withBall, { width: 48, height: 36, samples: 1 }).rgba);
  const b = meanLum(renderSceneRgba(noBall, { width: 48, height: 36, samples: 1 }).rgba);
  assert.ok(a < b, `${a} < ${b}`);
});

test('scene3d: glass refraction IOR changes image; ray enters sphere', () => {
  const glass = parseSceneSpec('sphere id=b r=1 preset=glass ior=1.5; plane id=f pos=0,-1,0 pattern=checker');
  const solid = parseSceneSpec('sphere id=b r=1 albedo=#f2faff roughness=0.05; plane id=f pos=0,-1,0 pattern=checker');
  assert.notDeepEqual(
    [...renderSceneRgba(glass, { width: 48, height: 36, samples: 2 }).rgba],
    [...renderSceneRgba(solid, { width: 48, height: 36, samples: 2 }).rgba]);
  const hit = rayHit(glass, [0, 0, 6], [0, 0, -1]);
  assert.equal(hit?.node.id, 'b'); assert.ok(Math.abs(hit!.t - 5) < 1e-6);
});

test('scene3d: CSG subtraction ray passes through cut, hits shell', () => {
  let scene = parseSceneSpec('box id=block size=2,2,2; sphere id=cut r=0.7 pos=0,0,1');
  scene = applySceneEdit(scene, 'csg', { op: 'subtract', children: 'block,cut' }).scene;
  assert.equal(rayHit(scene, [0, 0, 6], [0, 0, -1])?.node.id, 'cut'); // cut face inside
  const shell = rayHit(scene, [0.9, 0.9, 6], [0, 0, -1]);
  assert.equal(shell?.node.id, 'block');
  const through = parseSceneSpec('sphere id=a r=1; sphere id=b r=1 pos=0,0,0');
  const sub = applySceneEdit(through, 'csg', { op: 'subtract', children: 'a,b' }).scene;
  assert.equal(rayHit(sub, [0, 0, 6], [0, 0, -1]), null);
});

test('scene3d: deterministic pixel-identical re-render, seeded', () => {
  const scene = parseSceneSpec('كرة ذهبية على أرضية');
  const a = renderScenePng(scene, { width: 64, height: 48, samples: 4 });
  const b = renderScenePng(scene, { width: 64, height: 48, samples: 4 });
  assert.deepEqual([...a], [...b]);
  assert.deepEqual(pngChunks(a), ['IHDR', 'IDAT', 'IEND']);
});

test('scene3d: invalid geometry/camera HALT + journal rollback, undo/redo', () => {
  let state = createCraftScene3dState();
  state = executeCraftScene3dCommand('scene3d.create', { spec: 'sphere id=b r=1; plane id=f' }, state).state;
  assert.throws(() => executeCraftScene3dCommand('scene3d.edit', { op: 'set_camera', fov: 200 }, state), /HALT/);
  assert.throws(() => executeCraftScene3dCommand('scene3d.edit', { op: 'set_material', id: 'b', metallic: 2 }, state), /HALT/);
  assert.throws(() => parseSceneSpec('sphere id=b r=-1'), /HALT/);
  assert.throws(() => parseSceneSpec('camera pos=0,0,0 target=0,0,0; sphere id=b'), /HALT/);
  assert.equal(state.scene?.camera.fovDeg, 42); // rollback: untouched
  state = executeCraftScene3dCommand('scene3d.edit', { op: 'move', id: 'b', pos: '1,0,0' }, state).state;
  assert.deepEqual(state.scene?.nodes[0].transform.position, [1, 0, 0]);
  state = executeCraftScene3dCommand('craft.undo', {}, state).state;
  assert.deepEqual(state.scene?.nodes[0].transform.position, [0, 0, 0]);
  state = executeCraftScene3dCommand('craft.redo', {}, state).state;
  assert.deepEqual(state.scene?.nodes[0].transform.position, [1, 0, 0]);
});

test('scene3d: APNG chunks + OBJ + glTF valid', () => {
  const scene = parseSceneSpec('torus id=ring preset=chrome; cylinder id=post pos=2,0,0; cone id=hat pos=-2,0,0; plane id=f');
  const apng = renderSceneApng(scene, { width: 40, height: 30, samples: 1, frames: 3 });
  const chunks = pngChunks(apng);
  assert.ok(chunks.includes('acTL') && chunks.filter((c) => c === 'fcTL').length === 3 && chunks.includes('fdAT'));
  const obj = exportObj(scene);
  assert.match(obj, /^v /m); assert.match(obj, /^vn /m); assert.match(obj, /^f \d+\/\/\d+/m);
  const gltf = JSON.parse(exportGltf(scene));
  assert.equal(gltf.asset.version, '2.0');
  assert.ok(gltf.meshes.length >= 4 && gltf.buffers[0].uri.startsWith('data:application/octet-stream;base64,'));
  const info = inspectScene(scene);
  assert.equal(info.verified, false); assert.equal(info.ok, true);
  assert.ok(Number(info.triangleCount) > 100);
});

test('scene3d: all primitives intersect; hierarchy parent transform applies', () => {
  const scene = parseSceneSpec('sphere id=s pos=-3,0,0; box id=b pos=-1.5,0,0; cylinder id=c pos=0,0,0; cone id=k pos=1.5,0,0; torus id=t pos=3,0,0');
  for (const x of [-3, -1.5, 0, 1.5, 3]) assert.ok(rayHit(scene, [x, 0, 6], [0, 0, -1]), `hit at ${x}`);
  const parented = parseSceneSpec('box id=parent pos=2,0,0; sphere id=child parent=parent pos=1.2,0,0 r=0.5');
  assert.equal(rayHit(parented, [3.2, 0, 6], [0, 0, -1])?.node.id, 'child');
});

test('polish: visual.edit distribute gap=20 spaces nodes by gap', () => {
  let state = createCraftArtState();
  state = executeCraftArtCommand('visual.create', {
    spec: 'artboard width=640 height=200 unit=px; rect id=a x=0 y=10 w=50 h=50; rect id=b x=60 y=10 w=50 h=50; rect id=c x=120 y=10 w=50 h=50',
  }, state).state;
  state = executeCraftArtCommand('visual.edit', { op: 'distribute', ids: 'a,b,c', axis: 'x', gap: 20 }, state).state;
  const nodes = state.visual!.nodes;
  const xs = nodes.map((n) => Number(n.x));
  assert.equal(xs[1] - (xs[0] + 50), 20);
  assert.equal(xs[2] - (xs[1] + 50), 20);
});

test('polish: unvoweled Arabic goals + explicit export routing in planner', () => {
  assert.equal(normalizeArabicForPlanning('صمّم أنشئ ولّد ابنِ'), 'صمم انشي ولد ابن');
  const ar = planNaturalLanguageCraftGoal('صمم تصميم واجهة ثم صدر DXF', null, true);
  assert.ok(ar?.steps.some((s) => s.command.startsWith('visual.create')), JSON.stringify(ar?.steps));
  assert.ok(ar?.steps.some((s) => s.command === 'cad.export format=dxf'));
  assert.ok(!ar?.steps.some((s) => s.command.startsWith('cad.create')));
  const en = planNaturalLanguageCraftGoal('Create a CAD blueprint, then export DXF', null, true);
  assert.ok(en?.steps.some((s) => s.command === 'cad.export format=dxf'));
  const obj = planNaturalLanguageCraftGoal('Create a 3d scene with a gold sphere, then export OBJ', null, true);
  assert.ok(obj?.steps.some((s) => s.command.startsWith('scene3d.create')), JSON.stringify(obj?.steps));
  assert.ok(obj?.steps.some((s) => s.command === 'scene3d.export format=obj'));
  const pdf = planNaturalLanguageCraftGoal('export PDF', null, true);
  assert.equal(pdf?.steps[0].command, 'visual.export format=pdf');
});
