import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  box, cylinder, cone, sphere, extrudePolygon, revolveProfile,
  parseSolidPipe, inspectSolid, exportStl, exportSolidObj, exportSolidGltf,
  blueprintSvg, solidToScene3d, executeCraftSolidCommand, createCraftSolidState,
  canonicalSolidHash, type SolidMesh,
} from './craftSolid3d';
import { validateScene } from './craftScene3d';

const close = (a: number, b: number, tol = 1e-6) =>
  assert.ok(Math.abs(a - b) <= tol, `${a} !~= ${b} (tol ${tol})`);

test('solid3d: primitive builders are watertight, Euler 2, positive volume', () => {
  const cases: Array<[SolidMesh, number, number]> = [
    [box(20, 12, 8), 1920, 1e-9],
    [cylinder(5, 10, 64), Math.PI * 25 * 10, 2],
    [cone(6, 12, 64), Math.PI * 36 * 12 / 3, 2],
    [sphere(10, 48), 4 / 3 * Math.PI * 1000, 60],
  ];
  for (const [mesh, vol, tol] of cases) {
    const insp = inspectSolid(mesh);
    assert.equal(insp.verified, false);
    assert.equal(insp.eulerCharacteristic, 2);
    assert.equal(insp.genus, 0);
    assert.equal(insp.manifold, true);
    assert.equal(insp.watertight, true);
    assert.equal(insp.directedEdgePairingOk, true);
    assert.equal(insp.openBoundaryEdgeCount, 0);
    close(insp.volumeMm3, vol, tol);
  }
  assert.deepEqual(inspectSolid(box(20, 12, 8)).bbox.size, [20, 12, 8]);
});

test('solid3d: pipe bevel alone — chamfered box watertight, selector recorded', () => {
  const doc = parseSolidPipe('box(20,12,8) | bevel(top, 1)');
  const insp = inspectSolid(doc.mesh);
  assert.equal(insp.eulerCharacteristic, 2);
  assert.equal(insp.watertight, true);
  // Top layer cross-section (20-2t)(12-2t) integrated t=0..1 = 209.333...
  close(insp.volumeMm3, 1920 - 240 + (240 - 32 + 4 / 3), 1e-6);
  assert.deepEqual(doc.selectors, ['top']);
  assert.equal(doc.ops[0].op, 'bevel');
  assert.deepEqual(insp.bbox.size, [20, 12, 8]);
});

test('solid3d: pipe shell alone — hollow open box watertight (top and bottom)', () => {
  for (const sel of ['bottom', 'top', 'front']) {
    const doc = parseSolidPipe(`box(20,12,8) | shell(${sel}, 1.2)`);
    const insp = inspectSolid(doc.mesh);
    assert.equal(insp.eulerCharacteristic, 2, sel);
    assert.equal(insp.watertight, true, sel);
    assert.deepEqual(doc.selectors, [sel]);
  }
  const insp = inspectSolid(parseSolidPipe('box(20,12,8) | shell(bottom, 1.2)').mesh);
  close(insp.volumeMm3, 1920 - 17.6 * 9.6 * 6.8, 1e-6);
});

test('solid3d: pipe cut alone — through-hole box is genus-1 watertight', () => {
  const doc = parseSolidPipe('box(20,12,8) | cut(cylinder(3, 10) at 10,6,0)');
  const insp = inspectSolid(doc.mesh);
  assert.equal(insp.eulerCharacteristic, 0);
  assert.equal(insp.genus, 1);
  assert.equal(insp.manifold, true);
  assert.equal(insp.watertight, true);
  assert.equal(insp.openBoundaryEdgeCount, 0);
  const holeArea = 0.5 * 32 * 9 * Math.sin(2 * Math.PI / 32); // 32-gon
  close(insp.volumeMm3, 1920 - holeArea * 8, 1e-4);
  assert.equal(doc.ops[0].op, 'cut');
});

test('solid3d: extrude floorplan exact volume, either winding, L-polygon ear clipping', () => {
  const doc = parseSolidPipe('extrude height=3000 points=0,0;4000,0;4000,3000;0,3000');
  const insp = inspectSolid(doc.mesh);
  assert.equal(insp.eulerCharacteristic, 2);
  assert.equal(insp.manifold, true);
  assert.equal(insp.watertight, true);
  close(insp.volumeMm3, 4000 * 3000 * 3000, 1e-3);
  assert.deepEqual(insp.bbox.size, [4000, 3000, 3000]);

  const lShape: Array<[number, number]> = [[0, 0], [40, 0], [40, 20], [20, 20], [20, 30], [0, 30]];
  const a = extrudePolygon(lShape, 5);
  const b = extrudePolygon([...lShape].reverse(), 5); // opposite winding
  close(inspectSolid(a).volumeMm3, 1000 * 5, 1e-9);
  assert.equal(inspectSolid(b).watertight, true);
  assert.equal(canonicalSolidHash(a), canonicalSolidHash(b));
  assert.throws(() => extrudePolygon([[0, 0], [10, 10], [10, 0], [0, 10]], 5), /HALT/); // bowtie
});

test('solid3d: revolve profile (pole ends and capped open profile)', () => {
  const doc = parseSolidPipe('revolve seg=64 points=0,0;10,0;10,20;0,20');
  const insp = inspectSolid(doc.mesh);
  assert.equal(insp.eulerCharacteristic, 2);
  assert.equal(insp.watertight, true);
  close(insp.volumeMm3, 0.5 * 64 * 100 * Math.sin(2 * Math.PI / 64) * 20, 1e-4); // 64-gon prism
  assert.deepEqual(insp.bbox.size.map((c) => Math.round(c)), [20, 20, 20]);

  const capped = inspectSolid(revolveProfile([[5, 0], [5, 10], [3, 14]], 48));
  assert.equal(capped.watertight, true);
  assert.equal(capped.eulerCharacteristic, 2);
  assert.throws(() => revolveProfile([[5, 0], [-1, 5]], 16), /HALT/);
  assert.throws(() => revolveProfile([[5, 0], [5, 10], [5, 4]], 16), /HALT/); // non-monotonic y
});

test('solid3d: STL/OBJ/glTF/blueprint exports are structurally valid', () => {
  const mesh = parseSolidPipe('box(20,12,8) | cut(cylinder(3, 10) at 10,6,0)').mesh;
  const insp = inspectSolid(mesh);

  const stl = exportStl(mesh, 'plate');
  assert.ok(stl.startsWith('solid plate\n'));
  assert.ok(stl.trimEnd().endsWith('endsolid plate'));
  assert.equal((stl.match(/facet normal/g) ?? []).length, insp.triangleCount);
  assert.equal((stl.match(/vertex /g) ?? []).length, insp.triangleCount * 3);

  const obj = exportSolidObj(mesh, 'plate');
  assert.equal((obj.match(/^v /gm) ?? []).length, insp.vertexCount);
  assert.equal((obj.match(/^vn /gm) ?? []).length, insp.vertexCount);
  assert.equal((obj.match(/^f /gm) ?? []).length, insp.triangleCount);
  assert.match(obj, /units: mm/);

  const gltf = JSON.parse(exportSolidGltf(mesh, 'plate'));
  assert.equal(gltf.asset.version, '2.0');
  assert.equal(gltf.extras.sourceUnits, 'mm');
  assert.equal(gltf.accessors[0].count, insp.vertexCount);
  assert.equal(gltf.accessors[2].count, insp.triangleCount * 3);
  close(gltf.accessors[0].max[0], 0.02, 1e-9); // 20 mm -> 0.02 m
  const uri: string = gltf.buffers[0].uri;
  assert.ok(uri.startsWith('data:application/octet-stream;base64,'));
  assert.equal(Buffer.from(uri.split(',')[1], 'base64').length, gltf.buffers[0].byteLength);

  const svg = blueprintSvg(mesh, { title: 'plate' });
  assert.ok(svg.startsWith('<svg'));
  for (const label of ['Top (X × Y)', 'Front (X × Z)', 'Side (Y × Z)', '20 mm', '12 mm', '8 mm'])
    assert.ok(svg.includes(label), label);
  assert.match(svg, /verified: false/);
});

test('solid3d: scene bridge validates, one mesh node, bbox scaled to ~2 units', () => {
  const mesh = box(4000, 3000, 3000);
  const scene = solidToScene3d(mesh);
  assert.deepEqual(validateScene(scene), []);
  assert.equal(scene.nodes.length, 1);
  const node = scene.nodes[0];
  assert.equal(node.id, 'solid');
  assert.equal(node.kind, 'mesh');
  assert.equal(node.material, 'solid');
  assert.deepEqual(node.transform.position, [0, 0, 0]);
  assert.deepEqual(node.transform.rotationDeg, [0, 0, 0]);
  close(4000 * node.transform.scale[0], 2, 1e-12);
  assert.ok(scene.materials.solid);
  assert.ok(scene.lights.length >= 1);
  // Camera targets the scaled bbox centre.
  close(scene.camera.target[0], 2000 * node.transform.scale[0], 1e-12);
});

test('solid3d: command flow — pipe, inspect, export formats, render PNG', () => {
  let state = createCraftSolidState();
  let r = executeCraftSolidCommand(
    'solid3d.pipe', { spec: 'box(20,12,8) | bevel(top, 1)', name: 'plate' }, state);
  state = r.state;
  assert.equal(r.report.verified, false);
  assert.equal(r.report.ok, true);

  r = executeCraftSolidCommand('solid3d.inspect', {}, state);
  assert.equal((r.data as { watertight: boolean }).watertight, true);

  r = executeCraftSolidCommand(
    'solid3d.export', { format: 'stl,obj,gltf,svg,blueprint', name: 'plate' }, state);
  assert.deepEqual(
    r.artifacts.map((a) => a.fileName),
    ['plate.stl', 'plate.obj', 'plate.gltf', 'plate.svg', 'plate-blueprint.svg']);
  assert.deepEqual(
    r.artifacts.map((a) => a.mimeType),
    ['model/stl', 'model/obj', 'model/gltf+json', 'image/svg+xml', 'image/svg+xml']);
  assert.ok(r.artifacts.every((a) => a.bytes.length > 0));

  r = executeCraftSolidCommand(
    'solid3d.render', { name: 'plate', width: 96, height: 72, samples: 2 }, state);
  assert.equal(r.artifacts[0].fileName, 'plate.png');
  assert.equal(r.artifacts[0].mimeType, 'image/png');
  assert.deepEqual([...r.artifacts[0].bytes.slice(0, 4)], [137, 80, 78, 71]); // PNG magic
});

test('solid3d: cad.extrude from args.points + height; select() records selector', () => {
  let state = createCraftSolidState();
  const r = executeCraftSolidCommand('cad.extrude', {
    points: [[0, 0], [4000, 0], [4000, 3000], [0, 3000]], height: 3000,
  }, state);
  state = r.state;
  const insp = (r.data as { inspection: { volumeMm3: number; eulerCharacteristic: number } }).inspection;
  close(insp.volumeMm3, 3.6e10, 1e-3);
  assert.equal(insp.eulerCharacteristic, 2);

  const sel = parseSolidPipe('box(10,10,10) | select(longest_edges)');
  assert.deepEqual(sel.selectors, ['longest_edges']);
  close(inspectSolid(sel.mesh).volumeMm3, 1000, 1e-9);
});

test('solid3d: invalid specs HALT with rollback; undo/redo/history', () => {
  let state = createCraftSolidState();
  state = executeCraftSolidCommand('solid3d.pipe', { spec: 'box(20,12,8)' }, state).state;
  const before = canonicalSolidHash(state.doc!.mesh);

  const bad = [
    'box(-20,12,8)',
    'box(20,12,8) | bevel(middle, 1)',          // unknown selector
    'box(20,12,8) | bevel(longest_edges, 1)',   // known selector, unsupported op
    'box(20,12,8) | bevel(top, 1) | shell(bottom, 1.2) | cut(cylinder(3, 10) at 10,6,0)', // combo
    'box(20,12,8) | cut(cylinder(3, 10) at 19,6,0)',  // hole crosses top-face edge
    'box(20,12,8) | cut(cylinder(3, 4) at 10,6,2)',   // blind cut
    'box(20,12,8) | shell(top, 7)',             // cavity vanishes
    'sphere(5) | bevel(top, 1)',                // op on non-box base
    'box(20,12,8) | fillet(top, 1)',            // unknown op
  ];
  for (const spec of bad) {
    assert.throws(
      () => executeCraftSolidCommand('solid3d.pipe', { spec }, state), /HALT/, spec);
    assert.equal(canonicalSolidHash(state.doc!.mesh), before, `rollback after ${spec}`);
  }

  state = executeCraftSolidCommand(
    'cad.extrude', { spec: 'extrude height=5 points=0,0;10,0;10,10;0,10' }, state).state;
  const extruded = canonicalSolidHash(state.doc!.mesh);
  assert.notEqual(extruded, before);

  state = executeCraftSolidCommand('craft.undo', {}, state).state;
  assert.equal(canonicalSolidHash(state.doc!.mesh), before);
  state = executeCraftSolidCommand('craft.redo', {}, state).state;
  assert.equal(canonicalSolidHash(state.doc!.mesh), extruded);
  const hist = executeCraftSolidCommand('craft.history', {}, state);
  assert.equal((hist.data as { items: unknown[] }).items.length, 2);
});

test('solid3d: deterministic canonical hash; open mesh verdicts', () => {
  const a = parseSolidPipe('box(20,12,8) | cut(cylinder(3, 10) at 10,6,0)').mesh;
  const b = parseSolidPipe('box(20,12,8) | cut(cylinder(3, 10) at 10,6,0)').mesh;
  assert.equal(canonicalSolidHash(a), canonicalSolidHash(b));
  assert.match(canonicalSolidHash(a), /^fnv1a64:[0-9a-f]{16}$/);
  // Reordering vertices/faces does not change the canonical hash.
  const perm = a.vertices.map((_, i) => a.vertices.length - 1 - i);
  const reordered: SolidMesh = {
    vertices: perm.map((i) => a.vertices[i]),
    faces: [...a.faces].reverse().map(
      (f) => f.map((ix) => perm.indexOf(ix)) as [number, number, number]),
  };
  assert.equal(canonicalSolidHash(reordered), canonicalSolidHash(a));

  const openMesh: SolidMesh = { vertices: box(10, 10, 10).vertices, faces: box(10, 10, 10).faces.slice(1) };
  const insp = inspectSolid(openMesh);
  assert.equal(insp.watertight, false);
  assert.equal(insp.openBoundaryEdgeCount, 3);
  assert.equal(insp.ok, false);
  assert.ok(insp.errors.length > 0);
});
