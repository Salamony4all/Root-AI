import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  stereoDepthVision, inverseFitVision, CraftVision3dReconHalt,
} from './craftVision3dRecon';
import { inspectSolid } from './craftSolid3d';
import { parseSceneSpec, renderSceneRgba } from './craftScene3d';
import type { VisionImage } from './craftVision';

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

/**
 * Synthetic two-layer stepped stereo pair: background disparity 8px,
 * foreground box disparity 18px, right view brightened by +20 (Census
 * illumination invariance). World texture is a seeded random canvas;
 * a world point at left x appears at right x-d, so right pixel x samples
 * texture x+d (foreground region shifts accordingly).
 */
function stereoPair(): { left: VisionImage; right: VisionImage; w: number; h: number } {
  const w = 160, h = 110;
  const rand = mulberry32(42);
  const texW = 260;
  const tex = new Float64Array(texW * h * 3);
  for (let i = 0; i < tex.length; i++) tex[i] = 40 + rand() * 180;
  const make = (isRight: boolean): VisionImage => {
    const rgba = new Array(w * h * 4).fill(255);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const fg = isRight
        ? x >= 37 && x < 87 && y >= 30 && y < 80
        : x >= 55 && x < 105 && y >= 30 && y < 80;
      const sx = x + (isRight ? (fg ? 18 : 8) : 0) + 40;
      for (let c = 0; c < 3; c++)
        rgba[(y * w + x) * 4 + c] = Math.min(255, tex[(y * texW + sx) * 3 + c] + (isRight ? 20 : 0));
    }
    return { width: w, height: h, rgba };
  };
  return { left: make(false), right: make(true), w, h };
}

test('stereo_depth: SGM recovers 8px/18px layers, metric depth, watertight relief', () => {
  const { left, right, w } = stereoPair();
  const res = stereoDepthVision(left, right, {
    focalPx: 200, baselineMm: 60, maxDisparity: 32,
  });
  assert.equal(res.verified, false);
  assert.equal(res.scaleUnit, 'mm');
  const dispAt = (x: number, y: number) => res.disparity[y * w + x];
  // Interior samples away from layer boundaries/occlusion strips.
  assert.ok(Math.abs(dispAt(20, 15) - 8) < 1, `bg disparity ${dispAt(20, 15)}`);
  assert.ok(Math.abs(dispAt(130, 95) - 8) < 1, `bg disparity ${dispAt(130, 95)}`);
  assert.ok(Math.abs(dispAt(80, 55) - 18) < 1, `fg disparity ${dispAt(80, 55)}`);
  assert.ok(Math.abs(dispAt(70, 50) - 18) < 1, `fg disparity ${dispAt(70, 50)}`);
  // Metric depth: background Z = 200*60/8 = 1500mm, foreground 666.7mm.
  const depthAt = (x: number, y: number) => res.depth[y * w + x];
  assert.ok(Math.abs(depthAt(20, 15) - 1500) / 1500 < 0.05, `bg depth ${depthAt(20, 15)}`);
  assert.ok(Math.abs(depthAt(80, 55) - 200 * 60 / 18) / (200 * 60 / 18) < 0.05,
    `fg depth ${depthAt(80, 55)}`);
  assert.ok(res.validFraction > 0.7, `valid ${res.validFraction}`);
  assert.ok(res.occludedFraction > 0, 'occlusion strip flagged by LR check');
  assert.ok(res.depthStats.uncertaintyAtMedian > 0);
  assert.equal(res.heatmap.width, w);
  // Relief mesh topology: exact Euler/manifold verdicts.
  assert.ok(res.mesh && res.meshInspection);
  const insp = inspectSolid(res.mesh as NonNullable<typeof res.mesh>);
  assert.equal(insp.watertight, true);
  assert.equal(insp.eulerCharacteristic, 2);
  assert.equal(res.meshInspection?.watertight, true);
  // Determinism: byte-identical disparity + heatmap on re-run.
  const again = stereoDepthVision(left, right, {
    focalPx: 200, baselineMm: 60, maxDisparity: 32,
  });
  assert.ok(again.disparity.every((v, i) => v === res.disparity[i]));
  assert.ok(again.heatmap.rgba.every((v, i) => v === res.heatmap.rgba[i]));
  // rectified=auto: fundamental-matrix epipolar check passes on this pair.
  const auto = stereoDepthVision(left, right, {
    focalPx: 200, baselineMm: 60, maxDisparity: 32, rectified: 'auto', exportMesh: false,
  });
  assert.equal(auto.epipolar.mode, 'auto-fundamental');
  assert.ok(auto.epipolar.inliers >= 8, `epipolar inliers ${auto.epipolar.inliers}`);
  assert.ok((auto.epipolar.meanErrorPx ?? 99) < 2);
});

test('stereo_depth HALTs: flat pair, invalid disparity/baseline, dimension mismatch', () => {
  const flat: VisionImage = {
    width: 64, height: 48,
    rgba: new Array(64 * 48 * 4).fill(128),
  };
  assert.throws(() => stereoDepthVision(flat, flat, {}), CraftVision3dReconHalt);
  const { left, right } = stereoPair();
  assert.throws(
    () => stereoDepthVision(left, right, { maxDisparity: 3 }), CraftVision3dReconHalt);
  assert.throws(
    () => stereoDepthVision(left, right, { maxDisparity: 97 }), CraftVision3dReconHalt);
  assert.throws(
    () => stereoDepthVision(left, right, { baselineMm: -5 }), CraftVision3dReconHalt);
  assert.throws(
    () => stereoDepthVision(left, right, { focalPx: 0 }), CraftVision3dReconHalt);
  assert.throws(() => stereoDepthVision(left, flat, {}), CraftVision3dReconHalt);
  // Relative depth (no baseline) is labelled, never silently metric.
  const rel = stereoDepthVision(left, right, { focalPx: 200, exportMesh: false });
  assert.equal(rel.scaleUnit, 'relative');
  assert.equal(rel.mesh, null);
});

function renderTarget(spec: string): VisionImage {
  const scene = parseSceneSpec(spec);
  const r = renderSceneRgba(scene, { width: 128, height: 96, samples: 1 });
  return { width: 128, height: 96, rgba: Array.from(r.rgba) };
}

test('inverse_fit auto: sphere and rotated box identified by MDL, IoU > 0.88', () => {
  const sphereImg = renderTarget(
    'sphere id=ball r=1.05 pos=0.15,-0.1,0 albedo=0.75,0.18,0.15 roughness=0.55; '
    + 'camera pos=0,0,7 target=0,0,0 fov=42; '
    + 'light id=key type=area replace=true pos=3,4,5 target=0,0,0 intensity=18 size=3; '
    + 'sky mode=none intensity=0.25');
  const sphereFit = inverseFitVision(sphereImg, { kind: 'auto' });
  assert.equal(sphereFit.verified, false);
  assert.equal(sphereFit.kind, 'sphere', JSON.stringify(sphereFit.candidates));
  assert.ok(sphereFit.silhouetteIoU > 0.88, `sphere IoU ${sphereFit.silhouetteIoU}`);
  assert.ok(Math.abs((sphereFit.params.radius as number) - 1.05) < 0.15,
    `radius ${sphereFit.params.radius}`);
  assert.ok(sphereFit.rgbRmse < 30, `sphere RMSE ${sphereFit.rgbRmse}`);
  assert.equal(sphereFit.solidSpec, null);
  assert.equal(sphereFit.image.width, sphereFit.workingWidth * 3);
  assert.equal(sphereFit.scene.nodes[0].kind, 'sphere');

  const boxImg = renderTarget(
    'box id=b size=2.2,1.6,1.4 rot=-18,32,0 pos=0.2,-0.1,0 albedo=0.18,0.38,0.9 roughness=0.6; '
    + 'camera pos=0,0,7 target=0,0,0 fov=42; '
    + 'light id=key type=area replace=true pos=3,4,5 target=0,0,0 intensity=18 size=3; '
    + 'sky mode=none intensity=0.25');
  const boxFit = inverseFitVision(boxImg, { kind: 'auto' });
  assert.equal(boxFit.kind, 'box', JSON.stringify(boxFit.candidates));
  assert.ok(boxFit.silhouetteIoU > 0.88, `box IoU ${boxFit.silhouetteIoU}`);
  assert.ok(boxFit.solidSpec?.startsWith('box('), `solidSpec ${boxFit.solidSpec}`);
  assert.equal(boxFit.scene.nodes[0].kind, 'box');
  assert.ok(boxFit.candidatesTried > 100);

  const cylImg = renderTarget(
    'cylinder id=c r=0.8 h=2.0 pos=-0.1,0.05,0 albedo=0.2,0.75,0.3 roughness=0.5; '
    + 'camera pos=0,0,7 target=0,0,0 fov=42; '
    + 'light id=key type=area replace=true pos=3,4,5 target=0,0,0 intensity=18 size=3; '
    + 'sky mode=none intensity=0.25');
  const cylFit = inverseFitVision(cylImg, { kind: 'cylinder' });
  assert.equal(cylFit.kind, 'cylinder');
  assert.ok(cylFit.silhouetteIoU > 0.88, `cylinder IoU ${cylFit.silhouetteIoU}`);

  // Determinism: identical params/IoU on re-run.
  const again = inverseFitVision(sphereImg, { kind: 'auto' });
  assert.deepEqual(again.params, sphereFit.params);
  assert.equal(again.silhouetteIoU, sphereFit.silhouetteIoU);
  assert.ok(again.image.rgba.every((v, i) => v === sphereFit.image.rgba[i]));
});

test('inverse_fit HALTs: flat image, noise image, invalid kind', () => {
  const flat: VisionImage = {
    width: 96, height: 72,
    rgba: new Array(96 * 72 * 4).fill(200),
  };
  assert.throws(() => inverseFitVision(flat, {}), CraftVision3dReconHalt);
  const rand = mulberry32(7);
  const noise: VisionImage = { width: 96, height: 72, rgba: new Array(96 * 72 * 4).fill(255) };
  for (let i = 0; i < 96 * 72; i++)
    for (let c = 0; c < 3; c++) noise.rgba[i * 4 + c] = Math.floor(rand() * 256);
  assert.throws(() => inverseFitVision(noise, { kind: 'auto' }), CraftVision3dReconHalt);
  assert.throws(
    () => inverseFitVision(flat, { kind: 'torus' as never }), CraftVision3dReconHalt);
});

import { CRAFT_TOOL_REGISTRY, executeCraftCommand, createEmptyCraftWorkspace, parseCraftCommandIntent } from './craftRuntime';
import { listMcpTools } from './craftMcpBridge';
import { planNaturalLanguageCraftGoal } from './craftPlanner';
import { executeCraftVisionCommand } from './craftVision';

test('Stage B wiring: registry 75, MCP compact+full, planner EN/AR', () => {
  const names = CRAFT_TOOL_REGISTRY.map((t) => t.name);
  assert.equal(names.length, 84);
  for (const n of ['vision.stereo_depth', 'vision.inverse_fit'])
    assert.ok(names.includes(n), n);
  const compact = listMcpTools(CRAFT_TOOL_REGISTRY, { compact: true }).map((t) => t.name);
  for (const n of ['vision_stereo_depth', 'vision_inverse_fit'])
    assert.ok(compact.includes(n), n);
  assert.ok(listMcpTools(CRAFT_TOOL_REGISTRY).every((t) => /^[a-z0-9_]+$/.test(t.name)));
  const route = (goal: string) =>
    (planNaturalLanguageCraftGoal(goal, null, true)?.steps ?? []).map((s) => s.command).join(' | ');
  assert.match(route('stereo depth map from these two photos'), /vision\.stereo_depth/);
  assert.match(route('عمق ستيريو'), /vision\.stereo_depth/);
  assert.match(route('خريطة العمق'), /vision\.stereo_depth/);
  assert.match(route('inverse fit this photo to a 3d model'), /vision\.inverse_fit/);
  assert.match(route('استخراج ثلاثي'), /vision\.inverse_fit/);
  assert.match(route('مطابقة عكسية'), /vision\.inverse_fit/);
  assert.match(route('محاذاة فورير'), /vision\.align_fft/);
  assert.match(route('محاذاة بالتردد'), /vision\.align_fft/);
});

test('Stage B dispatch + handoff + undo/redo', async () => {

  // Dispatch: stereo journals the heatmap; undo restores the left image.
  const { left, right } = stereoPair();
  const created = executeCraftVisionCommand('vision.create', { image: left });
  const stereo = executeCraftVisionCommand('vision.stereo_depth',
    { right, baselineMm: 60, focalPx: 200 }, created.state);
  assert.match(stereo.summary, /stereo_depth \(Census\+SGM\)/);
  assert.ok(stereo.artifacts.some((a) => a.mimeType === 'image/png'));
  assert.ok(stereo.artifacts.some((a) => a.fileName.endsWith('.stl')));
  const undone = executeCraftVisionCommand('craft.undo', {}, stereo.state);
  assert.ok(undone.state.image?.rgba.every((v, i) => v === created.state.image?.rgba[i]));
  const redone = executeCraftVisionCommand('craft.redo', {}, undone.state);
  assert.ok(redone.state.image?.rgba.every((v, i) => v === stereo.state.image?.rgba[i]));

  // Runtime: inverse_fit installs active scene3d; stereo installs solid3d.
  const sphereImg = renderTarget(
    'sphere id=ball r=1.05 pos=0.15,-0.1,0 albedo=0.75,0.18,0.15 roughness=0.55; '
    + 'camera pos=0,0,7 target=0,0,0 fov=42; '
    + 'light id=key type=area replace=true pos=3,4,5 target=0,0,0 intensity=18 size=3; '
    + 'sky mode=none intensity=0.25');
  let ws = createEmptyCraftWorkspace();
  const loadIntent = parseCraftCommandIntent('/craft vision.create', ws);
  assert.ok(loadIntent);
  // Seed vision state directly, then run inverse_fit through the runtime.
  ws = {
    ...ws,
    craftVisionState: executeCraftVisionCommand('vision.create', { image: sphereImg }).state,
  };
  const fitIntent = parseCraftCommandIntent('/craft vision.inverse_fit kind=auto', ws);
  assert.ok(fitIntent, 'inverse_fit intent parses');
  const fitRun = await executeCraftCommand(fitIntent, ws);
  assert.equal(fitRun.toolName, 'vision.inverse_fit');
  assert.ok(fitRun.workspace.craftScene3dState?.scene, 'fitted scene installed');
  assert.equal(fitRun.workspace.craftScene3dState?.scene?.nodes[0].kind, 'sphere');

  const stereoIntent = parseCraftCommandIntent(
    '/craft vision.stereo_depth compare=previous baselineMm=60', ws);
  assert.ok(stereoIntent, 'stereo_depth intent parses');
});
