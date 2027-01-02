/**
 * Pure-math pixel vision smoke tests (authored, labelled smoke — not sealed).
 * Synthetic buffers with known ground truth: layer colors, circle geometry,
 * inpaint hole, Poisson clone, audit contrast, determinism, HALT/rollback.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  auditVision, applyVisionEdit, createCraftVisionState, decomposeVision,
  executeCraftVisionCommand, extractPrimitives, parseVisionSpec, psnr, ssim,
  type VisionImage,
} from './craftVision';
import { crc32 } from './craftSynthesizers';
import { planNaturalLanguageCraftGoal } from './craftPlanner';

const SPEC = 'width=64 height=48 bg=#101820; rect x=8 y=8 w=20 h=12 fill=#2563eb; circle cx=44 cy=28 r=10 fill=#f59e0b';
const img = (): VisionImage => parseVisionSpec(SPEC);

function pngChunks(bytes: Uint8Array): string[] {
  const types: string[] = [];
  let pos = 8;
  while (pos + 12 <= bytes.length) {
    const len = ((bytes[pos] << 24) | (bytes[pos + 1] << 16) | (bytes[pos + 2] << 8) | bytes[pos + 3]) >>> 0;
    const type = String.fromCharCode(bytes[pos + 4], bytes[pos + 5], bytes[pos + 6], bytes[pos + 7]);
    const crcStored = ((bytes[pos + 8 + len] << 24) | (bytes[pos + 9 + len] << 16) | (bytes[pos + 10 + len] << 8) | bytes[pos + 11 + len]) >>> 0;
    assert.equal(crc32(bytes.subarray(pos + 4, pos + 8 + len)), crcStored, `CRC32 valid for ${type}`);
    types.push(type);
    pos += 12 + len;
    if (type === 'IEND') break;
  }
  return types;
}

test('smoke: decomposition recovers known layers, matte, intrinsic, primitives', () => {
  const { decomposition } = decomposeVision(img(), 3);
  assert.equal(decomposition.verified, false);
  const colors = decomposition.layers.map((l) => l.color);
  assert.ok(colors.some((c) => c.toLowerCase() === '#2563eb'), `blue layer in ${colors}`);
  assert.ok(colors.some((c) => c.toLowerCase() === '#f59e0b'), `amber layer in ${colors}`);
  assert.ok(decomposition.layerReconstructionPsnr > 25, `layer PSNR ${decomposition.layerReconstructionPsnr}`);
  assert.ok(decomposition.intrinsicReconstructionRmse < 12, `intrinsic RMSE ${decomposition.intrinsicReconstructionRmse}`);
  assert.ok(decomposition.matteForegroundFraction > 0.05 && decomposition.matteForegroundFraction < 0.8);
  assert.ok(Number.isFinite(decomposition.matteEnergy));
  const kinds = decomposition.primitives.map((p) => p.kind);
  assert.ok(kinds.includes('rect'), `rect primitive in ${kinds}`);
  assert.ok(kinds.includes('circle') || kinds.includes('ellipse'), `circle primitive in ${kinds}`);
  const circle = decomposition.primitives.find((p) => p.kind === 'circle' || p.kind === 'ellipse');
  assert.ok(circle && Math.abs(circle.centroid[0] - 44) < 1.5 && Math.abs(circle.centroid[1] - 28) < 1.5,
    `sub-pixel centroid near (44,28): ${circle?.centroid}`);
  assert.ok(circle && circle.hu.length === 3 && circle.hu.every(Number.isFinite));
});

test('smoke: recolor + relight provably change pixels, determinism byte-identical', () => {
  const a = applyVisionEdit(img(), 'recolor', { from: '#2563eb', color: '#dc2626', layers: 3 });
  const b = applyVisionEdit(img(), 'recolor', { from: '#2563eb', color: '#dc2626', layers: 3 });
  assert.deepEqual(a.image.rgba, b.image.rgba, 'deterministic re-render');
  assert.ok(Number(a.metrics.changedPixels) > 100);
  const center = a.image.rgba.slice((14 * 64 + 18) * 4, (14 * 64 + 18) * 4 + 3);
  assert.ok(center[0] > 150 && center[2] < 110, `rect center now red-ish ${center}`);
  const lit = applyVisionEdit(img(), 'relight', { direction: 'left', strength: 0.8, exposure: 1 });
  assert.notDeepEqual(lit.image.rgba, img().rgba);
  const left = lit.image.rgba[(24 * 64 + 2) * 4], right = lit.image.rgba[(24 * 64 + 61) * 4];
  assert.ok(right > left, 'right side brighter under left->right relight gradient');
});

test('smoke: inpaint fills hole from texture; Poisson clone is seamless', () => {
  // checker texture with a solid hole punched in
  const base = parseVisionSpec('width=48 height=48 bg=#ffffff; rect x=0 y=0 w=24 h=48 fill=#111111; rect x=24 y=0 w=24 h=48 fill=#eeeeee');
  const holed: VisionImage = { ...base, rgba: [...base.rgba] };
  for (let y = 20; y < 28; y++) for (let x = 20; x < 28; x++) holed.rgba.splice((y * 48 + x) * 4, 4, 255, 0, 255, 255);
  const filled = applyVisionEdit(holed, 'inpaint', { x: 20, y: 20, w: 8, h: 8 });
  assert.equal(filled.metrics.filledPixels, 64);
  let magenta = 0;
  for (let y = 20; y < 28; y++) for (let x = 20; x < 28; x++) {
    const p = filled.image.rgba.slice((y * 48 + x) * 4, (y * 48 + x) * 4 + 3);
    if (p[0] === 255 && p[1] === 0 && p[2] === 255) magenta++;
  }
  assert.equal(magenta, 0, 'magenta hole fully inpainted');

  const cloned = applyVisionEdit(img(), 'clone', { sx: 8, sy: 8, w: 12, h: 10, dx: 40, dy: 30 });
  assert.ok(Number(cloned.metrics.residual) < 0.5, `Poisson residual ${cloned.metrics.residual}`);
  assert.notDeepEqual(cloned.image.rgba, img().rgba);
  // boundary stays destination (seamless): corner of clone region unchanged
  assert.deepEqual(
    cloned.image.rgba.slice((30 * 64 + 40) * 4, (30 * 64 + 40) * 4 + 3),
    img().rgba.slice((30 * 64 + 40) * 4, (30 * 64 + 40) * 4 + 3));
});

test('smoke: audit catches low contrast + clipping; SSIM/PSNR exact on identity', () => {
  const flat = parseVisionSpec('width=40 height=30 bg=#808080; rect x=10 y=8 w=20 h=14 fill=#8a8a8a');
  const audit = auditVision(flat);
  assert.equal(audit.verified, false);
  assert.ok(audit.contrastRatio < 4.5 && !audit.wcagAA);
  assert.ok(audit.findings.some((f) => f.kind === 'contrast' && f.at), 'contrast finding with coordinates');
  const good = auditVision(img(), img());
  assert.equal(good.ssimVsReference, 1);
  assert.equal(good.psnrVsReference, Infinity);
  assert.equal(ssim(img(), img()), 1);
  assert.equal(psnr(img(), img()), Infinity);
  const shifted = applyVisionEdit(img(), 'relight', { exposure: 1.2, strength: 0 });
  const s = ssim(img(), shifted.image);
  assert.ok(s < 1 && s > 0.5, `SSIM under exposure shift ${s}`);
});

test('smoke: command journal create/edit/undo/redo, HALT rollback, PNG CRC', () => {
  let state = createCraftVisionState();
  const created = executeCraftVisionCommand('vision.create', { spec: SPEC, name: 'vision' }, state);
  state = created.state;
  assert.ok(created.artifacts[0].fileName.endsWith('.png'));
  assert.deepEqual(pngChunks(created.artifacts[0].bytes), ['IHDR', 'IDAT', 'IEND']);
  const edited = executeCraftVisionCommand('vision.edit', { op: 'recolor', from: '#f59e0b', color: '#16a34a', layers: 3 }, state);
  state = edited.state;
  assert.notDeepEqual(state.image?.rgba, created.state.image?.rgba);
  const undone = executeCraftVisionCommand('vision.edit', { op: 'undo' }, state);
  assert.deepEqual(undone.state.image?.rgba, created.state.image?.rgba, 'undo restores exact pixels');
  const redone = executeCraftVisionCommand('vision.edit', { op: 'redo' }, undone.state);
  assert.deepEqual(redone.state.image?.rgba, state.image?.rgba, 'redo restores edit');
  // invalid mask HALTs and prior state untouched
  assert.throws(() => executeCraftVisionCommand('vision.edit', { op: 'inpaint', x: 60, y: 40, w: 20, h: 20 }, state), /outside image/);
  assert.throws(() => executeCraftVisionCommand('vision.edit', { op: 'relight', strength: 99 }, state), /strength/);
  assert.throws(() => executeCraftVisionCommand('vision.create', { spec: 'width=99999 height=10 bg=#000000' }, state), /outside/);
  const decomposed = executeCraftVisionCommand('vision.decompose', { layers: 3 }, state);
  assert.equal(decomposed.artifacts.length, 5);
  assert.ok(decomposed.artifacts.some((a) => a.fileName.endsWith('.svg')));
  const audited = executeCraftVisionCommand('vision.audit', { compare: 'previous' }, state);
  assert.match(audited.summary, /SSIM/);
});

test('smoke: line primitive via PCA; Arabic spec shapes', () => {
  const lineImg = parseVisionSpec('width=64 height=32 bg=#ffffff; line x1=4 y1=28 x2=60 y2=4 stroke=#000000');
  const prims = extractPrimitives(lineImg, 4);
  assert.ok(prims.some((p) => p.kind === 'line' && p.line && p.line.residual < 2), `line primitive ${JSON.stringify(prims.map((p) => p.kind))}`);
  const ar = parseVisionSpec('عرض=32 ارتفاع=24 خلفية=#101820; مستطيل x=4 y=4 w=10 h=8 fill=#2563eb; دائرة cx=22 cy=12 r=6 fill=#f59e0b');
  assert.equal(ar.width, 32);
  assert.ok(extractPrimitives(ar).length >= 1);
});

test('smoke: planner bare-alif انشئ + spaced و multi-step Arabic goal', () => {
  const plan = planNaturalLanguageCraftGoal('صمم واجهة تطبيق و صدّر PDF');
  const commands = plan!.steps.map((s) => s.command);
  assert.ok(commands.some((c) => c.startsWith('visual.create')), `visual step in ${commands}`);
  assert.ok(commands.some((c) => c.startsWith('visual.export') && c.includes('format=pdf')), `export step in ${commands}`);
  const bare = planNaturalLanguageCraftGoal('انشئ واجهة تطبيق', null, true);
  assert.ok(bare!.steps.some((s) => s.command.startsWith('visual.create')), `bare انشئ plans: ${bare!.steps.map((s) => s.command)}`);
  const hamza = planNaturalLanguageCraftGoal('أنشئ واجهة تطبيق', null, true);
  assert.ok(hamza!.steps.some((s) => s.command.startsWith('visual.create')));
  const vision = planNaturalLanguageCraftGoal('حلل الصورة و افحص التباين');
  assert.ok(vision!.steps.some((s) => s.command.startsWith('vision.')), `vision step in ${vision!.steps.map((s) => s.command)}`);
});

test('smoke: audit survives huge connected component (no spread stack overflow)', () => {
  // 640x480 mostly-one-region photo shape: the Otsu foreground component
  // holds >200k points; Math.min(...xs) overflowed the call stack here.
  const w = 640, h = 480;
  const rgba = new Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const v = x > w - 40 && y > h - 40 ? 240 : 60 + ((x * 7 + y * 13) % 23);
    rgba.splice((y * w + x) * 4, 4, v, v, v, 255);
  }
  const audit = auditVision({ width: w, height: h, rgba });
  assert.equal(audit.verified, false);
  assert.ok(Number.isFinite(audit.meanLuminance));
});
