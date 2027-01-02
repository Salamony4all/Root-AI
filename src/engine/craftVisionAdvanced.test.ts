/**
 * Drop 2 smoke tests (authored, labelled smoke — not sealed validation).
 * Synthetic ground truth: rotated/scaled symbol copies, directional-lit
 * photo composite with contact shadow, low-contrast + overexposed healing,
 * journal undo/redo, registry/planner/MCP wiring EN+AR.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createCraftVisionState, executeCraftVisionCommand, type VisionImage,
} from './craftVision';
import {
  autoFixVision, composite3d, estimateLight, localSsim, matchSymbol,
  parametricSymbolTemplate, planLayoutFix,
} from './craftVisionAdvanced';
import { crc32 } from './craftSynthesizers';
import {
  CRAFT_TOOL_REGISTRY, executeCraftCommand, createEmptyCraftWorkspace,
  parseCraftCommandIntent,
} from './craftRuntime';
import { listMcpTools } from './craftMcpBridge';
import { planNaturalLanguageCraftGoal } from './craftPlanner';

function blank(w: number, h: number, v = 245): VisionImage {
  const rgba = new Array(w * h * 4);
  for (let i = 0; i < w * h; i++) rgba.splice(i * 4, 4, v, v, v, 255);
  return { width: w, height: h, rgba };
}
function ink(img: VisionImage, x: number, y: number, v = 15): void {
  const xi = Math.round(x), yi = Math.round(y);
  if (xi >= 0 && yi >= 0 && xi < img.width && yi < img.height)
    img.rgba.splice((yi * img.width + xi) * 4, 4, v, v, v, 255);
}
/** Elongated arrow polygon, filled, rotated/scaled about (cx,cy). */
function drawArrow(img: VisionImage, cx: number, cy: number, scale: number, deg: number): void {
  const poly: Array<[number, number]> = [
    [-24, -4], [10, -4], [10, -10], [24, 0], [10, 10], [10, 4], [-24, 4],
  ];
  const th = deg * Math.PI / 180, cos = Math.cos(th), sin = Math.sin(th);
  const pts = poly.map(([x, y]) => [
    cx + (x * cos - y * sin) * scale, cy + (x * sin + y * cos) * scale,
  ] as [number, number]);
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  for (let y = Math.floor(Math.min(...ys)); y <= Math.max(...ys); y++)
    for (let x = Math.floor(Math.min(...xs)); x <= Math.max(...xs); x++) {
      // even-odd point in polygon
      let inside = false;
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const [xi, yi] = pts[i], [xj, yj] = pts[j];
        if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
      }
      if (inside) ink(img, x, y);
    }
}
/** Filled plus/cross, arm half-length 22, bar half-thickness 5. */
function drawCross(img: VisionImage, cx: number, cy: number): void {
  for (let y = cy - 22; y <= cy + 22; y++)
    for (let x = cx - 22; x <= cx + 22; x++)
      if (Math.abs(x - cx) <= 5 || Math.abs(y - cy) <= 5) ink(img, x, y);
}
/** Filled axis-symmetric rectangle polygon rotated about (cx,cy). */
function drawRect(img: VisionImage, cx: number, cy: number, deg: number): void {
  const poly: Array<[number, number]> = [[-24, -8], [24, -8], [24, 8], [-24, 8]];
  const th = deg * Math.PI / 180, cos = Math.cos(th), sin = Math.sin(th);
  const pts = poly.map(([x, y]) => [
    cx + x * cos - y * sin, cy + x * sin + y * cos,
  ] as [number, number]);
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  for (let y = Math.floor(Math.min(...ys)); y <= Math.max(...ys); y++)
    for (let x = Math.floor(Math.min(...xs)); x <= Math.max(...xs); x++) {
      let inside = false;
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const [xi, yi] = pts[i], [xj, yj] = pts[j];
        if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
      }
      if (inside) ink(img, x, y);
    }
}
function pngChunksValid(bytes: Uint8Array): string[] {
  const types: string[] = [];
  let pos = 8;
  while (pos + 12 <= bytes.length) {
    const len = ((bytes[pos] << 24) | (bytes[pos + 1] << 16) | (bytes[pos + 2] << 8) | bytes[pos + 3]) >>> 0;
    const type = String.fromCharCode(bytes[pos + 4], bytes[pos + 5], bytes[pos + 6], bytes[pos + 7]);
    const crcStored = ((bytes[pos + 8 + len] << 24) | (bytes[pos + 9 + len] << 16)
      | (bytes[pos + 10 + len] << 8) | bytes[pos + 11 + len]) >>> 0;
    assert.equal(crc32(bytes.subarray(pos + 4, pos + 8 + len)), crcStored, `CRC32 valid for ${type}`);
    types.push(type);
    pos += 12 + len;
    if (type === 'IEND') break;
  }
  return types;
}

test('smoke: match_symbol finds rotated/scaled copies, no false negatives; flat template HALTs', () => {
  const template = blank(64, 40);
  drawArrow(template, 32, 20, 1, 0);
  const scan = blank(240, 170);
  const truth: Array<[number, number]> = [[45, 40], [150, 45], [90, 125]];
  drawArrow(scan, 45, 40, 1, 0);
  drawArrow(scan, 150, 45, 1.35, 35);
  drawArrow(scan, 90, 125, 0.8, -55);
  // Distractors: filled circle + filled rect.
  for (let y = 0; y < 170; y++) for (let x = 0; x < 240; x++) {
    if ((x - 200) ** 2 + (y - 125) ** 2 <= 18 ** 2) ink(scan, x, y);
    if (x >= 180 && x < 225 && y >= 15 && y < 40) ink(scan, x, y);
  }
  const r = matchSymbol(scan, template, { threshold: 0.55 });
  assert.equal(r.verified, false);
  assert.equal(r.count, 3, `expected 3 arrows, got ${JSON.stringify(r.detections)}`);
  const truthAngles = [0, 35, -55];
  truth.forEach(([tx, ty], i) => {
    const hit = r.detections.find((d) => Math.hypot(d.centroid[0] - tx, d.centroid[1] - ty) < 6);
    assert.ok(hit, `detection near (${tx},${ty})`);
    assert.ok(hit.score >= 0.55 && hit.huDistance >= 0 && hit.ncc > 0);
    assert.equal(hit.angleAmbiguous, false, 'arrow is axis-asymmetric');
    assert.ok(Math.abs(hit.angleDeg - truthAngles[i]) < 8,
      `angle ${hit.angleDeg} near ${truthAngles[i]}`);
  });
  assert.match(r.svg, /<rect/);
  // Determinism: identical re-run.
  assert.deepEqual(matchSymbol(scan, template, { threshold: 0.55 }).detections, r.detections);
  // Parametric template + flat template HALT + invalid threshold HALT.
  const door = parametricSymbolTemplate('door');
  assert.ok(matchSymbol(door, door).count >= 1);
  assert.throws(() => matchSymbol(scan, blank(20, 20)), /flat\/empty/);
  assert.throws(() => matchSymbol(scan, template, { threshold: 2 }), /threshold/);
});

test('smoke: composite_3d estimates light, contact shadow darkens, CRC PNG, Poisson', () => {
  // Directional-lit photo: bright left -> dark right, warm tint.
  const bg = blank(200, 150, 0);
  for (let y = 0; y < 150; y++) for (let x = 0; x < 200; x++) {
    const t = 1 - x / 199;
    bg.rgba.splice((y * 200 + x) * 4, 4,
      Math.round(70 + 170 * t), Math.round(60 + 140 * t), Math.round(55 + 105 * t), 255);
  }
  const light = estimateLight(bg);
  assert.ok(light.estimatedLightDir[0] < -0.3, `light from left: ${light.estimatedLightDir}`);
  assert.ok(light.gradientMagnitude > 0);
  assert.equal(light.lights.length, 1, `single gradient -> 1 light: ${JSON.stringify(light.lights)}`);
  assert.ok(light.lights[0].dir[0] < -0.9 && Math.abs(light.lights[0].weight - 1) < 0.01);

  const r = composite3d(bg, { solidSpec: 'box(20,12,8)' },
    { at: [100, 128], scale: 0.45, poisson: true, samples: 2 });
  assert.equal(r.verified, false);
  assert.equal(r.source, 'solid3d');
  assert.ok(r.objectPixels > 200, `object pixels ${r.objectPixels}`);
  assert.ok(r.shadowDarkening > 1, `shadow darkening ${r.shadowDarkening}`);
  assert.ok(r.lights.length >= 1 && r.lights[0].dir[0] < -0.9,
    `composite reports lights: ${JSON.stringify(r.lights)}`);
  assert.ok(r.poissonResidual !== null && Number.isFinite(r.poissonResidual));
  assert.ok(r.bbox[2] > 10 && r.bbox[3] > 10);
  // Pixels beneath the object measurably darker than the photo there.
  const lum = (img: VisionImage, x: number, y: number) => {
    const i = (y * img.width + x) * 4;
    return 0.2126 * img.rgba[i] + 0.7152 * img.rgba[i + 1] + 0.0722 * img.rgba[i + 2];
  };
  // Projected-silhouette shadow falls opposite the light (from the
  // left), i.e. right of/below the contact point, not centered.
  assert.ok(lum(r.image, 120, 132) < lum(bg, 120, 132) - 2,
    `silhouette shadow darkens ground right of contact: ${lum(bg, 120, 132)} -> ${lum(r.image, 120, 132)}`);
  assert.ok(lum(r.image, 100, 130) < lum(bg, 100, 130) - 2, 'shadow reaches contact line');

  // Through the command layer: journal commit + CRC32-valid PNG + undo.
  let state = executeCraftVisionCommand('vision.create', { image: bg }, createCraftVisionState()).state;
  const comp = executeCraftVisionCommand('vision.composite_3d',
    { solidspec: 'box(20,12,8)', at: '100,128', scale: 0.45, samples: 2 }, state);
  state = comp.state;
  assert.match(comp.summary, /composite_3d/);
  const png = comp.artifacts.find((a) => a.mimeType === 'image/png');
  assert.ok(png);
  assert.deepEqual(pngChunksValid(png.bytes), ['IHDR', 'IDAT', 'IEND']);
  const undone = executeCraftVisionCommand('craft.undo', {}, state);
  assert.deepEqual(undone.state.image?.rgba, bg.rgba, 'undo restores photo exactly');
  const redone = executeCraftVisionCommand('craft.redo', {}, undone.state);
  assert.deepEqual(redone.state.image?.rgba, state.image?.rgba, 'redo restores composite exactly');
  assert.throws(
    () => executeCraftVisionCommand('vision.composite_3d', { scale: 9 }, state),
    /scale/);
});

test('smoke: auto_fix heals low contrast + overexposure, monotonic, undo/redo', () => {
  // Low contrast: fg 150 on bg 175.
  const low = blank(120, 90, 175);
  for (let y = 25; y < 65; y++) for (let x = 30; x < 90; x++) ink(low, x, y, 150);
  const healed = autoFixVision(low, { maxIters: 4 });
  assert.equal(healed.verified, false);
  assert.ok(healed.contrastAfter > healed.contrastBefore,
    `contrast ${healed.contrastBefore} -> ${healed.contrastAfter}`);
  assert.ok(healed.after.dynamicRange[1] - healed.after.dynamicRange[0]
    > healed.before.dynamicRange[1] - healed.before.dynamicRange[0], 'dynamic range widened');
  assert.ok(healed.iterations >= 1 && healed.ssimVsOriginal <= 1);
  // Deterministic.
  assert.deepEqual(autoFixVision(low, { maxIters: 4 }).image.rgba, healed.image.rgba);

  // Overexposed: most of frame clipped white, mid-gray subject.
  const over = blank(120, 90, 255);
  for (let y = 20; y < 70; y++) for (let x = 25; x < 95; x++) ink(over, x, y, 235);
  const fixed = autoFixVision(over, { maxIters: 4 });
  assert.ok(fixed.clippedAfter < fixed.clippedBefore,
    `clipped ${fixed.clippedBefore} -> ${fixed.clippedAfter}`);

  // Command layer + journal undo/redo exact restore.
  let state = executeCraftVisionCommand('vision.create', { image: low }, createCraftVisionState()).state;
  const r = executeCraftVisionCommand('vision.auto_fix', { maxiters: 4 }, state);
  state = r.state;
  assert.match(r.summary, /auto_fix: contrast/);
  const png = r.artifacts.find((a) => a.mimeType === 'image/png');
  assert.ok(png);
  assert.deepEqual(pngChunksValid(png.bytes), ['IHDR', 'IDAT', 'IEND']);
  const undone = executeCraftVisionCommand('craft.undo', {}, state);
  assert.deepEqual(undone.state.image?.rgba, low.rgba);
  const redone = executeCraftVisionCommand('craft.redo', {}, undone.state);
  assert.deepEqual(redone.state.image?.rgba, state.image?.rgba);

  // Layout plan: overlap + clipping resolved deterministically.
  const moves = planLayoutFix(
    [{ id: 'a', x: 0, y: 0, w: 50, h: 40 }, { id: 'b', x: 20, y: 10, w: 50, h: 40 },
     { id: 'c', x: 180, y: 90, w: 50, h: 40 }],
    { w: 200, h: 120 });
  assert.ok(moves.some((m) => m.id === 'b'), 'overlap b moved');
  assert.ok(moves.some((m) => m.id === 'c' && m.x + 50 <= 200 && m.y + 40 <= 120), 'clipped c clamped');
});

test('smoke: registry/planner/MCP wiring EN+AR; runtime solid->photo composite + auto_fix layout', async () => {
  const names = CRAFT_TOOL_REGISTRY.map((t) => t.name);
  for (const n of ['vision.match_symbol', 'vision.composite_3d', 'vision.auto_fix'])
    assert.ok(names.includes(n), `registry has ${n}`);
  assert.equal(names.length, 83);
  const mcp = listMcpTools(CRAFT_TOOL_REGISTRY, { compact: true }).map((t) => t.name);
  for (const n of ['vision_match_symbol', 'vision_composite_3d', 'vision_auto_fix'])
    assert.ok(mcp.includes(n), `compact MCP has ${n}`);
  assert.ok(listMcpTools(CRAFT_TOOL_REGISTRY).every((t) => /^[a-z0-9_]+$/.test(t.name)));

  const planCmd = (goal: string) =>
    (planNaturalLanguageCraftGoal(goal, null, true)?.steps ?? []).map((s) => s.command).join(' | ');
  assert.match(planCmd('find all door symbols in the floorplan'), /vision\.match_symbol/);
  assert.match(planCmd('place the 3d model on the photo background'), /vision\.composite_3d/);
  assert.match(planCmd('auto-fix the image contrast'), /vision\.auto_fix/);
  assert.match(planCmd('ابحث عن رمز الباب في المخطط'), /vision\.match_symbol/);
  assert.match(planCmd('إصلاح تلقائي للصورة'), /vision\.auto_fix/);

  let ws = createEmptyCraftWorkspace();
  const run = async (cmd: string) => {
    const intent = parseCraftCommandIntent(cmd, ws);
    assert.ok(intent, `intent parses: ${cmd}`);
    const r = await executeCraftCommand(intent, ws);
    ws = r.workspace;
    return r;
  };
  const pipe = await run('/craft solid3d.pipe spec="box(20,12,8)"');
  assert.notEqual(pipe.status, 'HALTED', pipe.summaryText);
  const photo = await run('/craft vision.create spec="width=160 height=120 bg=#8a94a6; gradient from=#c8d2e0 to=#5a6474"');
  assert.notEqual(photo.status, 'HALTED', photo.summaryText);
  const comp = await run('/craft vision.composite_3d at=80,102 scale=0.45 samples=2');
  assert.notEqual(comp.status, 'HALTED', comp.summaryText);
  assert.match(comp.summaryText, /composite_3d \(solid3d\)/);
  const fix = await run('/craft vision.auto_fix maxIters=4');
  assert.notEqual(fix.status, 'HALTED', fix.summaryText);
  assert.match(fix.summaryText, /auto_fix: contrast/);
});

test('smoke: watershed splits touching arrows and touching crosses sharing an ink bridge', () => {
  const template = blank(64, 40);
  drawArrow(template, 32, 20, 1, 0);
  const scan = blank(200, 130);
  drawArrow(scan, 60, 60, 1, 0);
  drawArrow(scan, 112, 60, 1, 0);
  // Ink bridge joining tip of the first arrow to tail of the second:
  // one merged connected component before the watershed split.
  for (let y = 58; y <= 62; y++) for (let x = 82; x <= 91; x++) ink(scan, x, y);
  const r = matchSymbol(scan, template, { threshold: 0.55 });
  assert.equal(r.verified, false);
  assert.ok((r.watershedCandidates ?? 0) >= 2,
    `watershed sub-candidates generated: ${r.watershedCandidates}`);
  assert.equal(r.count, 2, `both touching arrows found: ${JSON.stringify(r.detections)}`);
  for (const tx of [60, 112]) {
    const hit = r.detections.find((d) => Math.hypot(d.centroid[0] - tx, d.centroid[1] - 60) < 8);
    assert.ok(hit, `touching arrow near x=${tx}: ${JSON.stringify(r.detections)}`);
    assert.equal(hit.watershedSplit, true);
    assert.ok(Math.abs(hit.angleDeg) < 10, `angle ${hit.angleDeg} near 0`);
  }
  // Determinism.
  assert.deepEqual(matchSymbol(scan, template, { threshold: 0.55 }).detections, r.detections);

  // Touching crosses (symmetric: angle stays ambiguous).
  const crossTemplate = blank(56, 56);
  drawCross(crossTemplate, 28, 28);
  const crossScan = blank(200, 130);
  drawCross(crossScan, 60, 60);
  drawCross(crossScan, 112, 60);
  for (let y = 58; y <= 62; y++) for (let x = 80; x <= 93; x++) ink(crossScan, x, y);
  const rc = matchSymbol(crossScan, crossTemplate, { threshold: 0.55 });
  assert.equal(rc.count, 2, `both touching crosses found: ${JSON.stringify(rc.detections)}`);
  for (const tx of [60, 112]) {
    const hit = rc.detections.find((d) => Math.hypot(d.centroid[0] - tx, d.centroid[1] - 60) < 8);
    assert.ok(hit, `touching cross near x=${tx}`);
    assert.equal(hit.angleAmbiguous, true, 'cross is axis-symmetric');
  }
});

test('smoke: skewness resolves angle modulo 180 (arrow at 200deg -> -160, not 20)', () => {
  const template = blank(64, 40);
  drawArrow(template, 32, 20, 1, 0);
  const scan = blank(220, 160);
  drawArrow(scan, 60, 55, 1, 200);
  drawArrow(scan, 155, 105, 1, 170);
  const r = matchSymbol(scan, template, { threshold: 0.55 });
  assert.equal(r.count, 2, JSON.stringify(r.detections));
  const a200 = r.detections.find((d) => Math.hypot(d.centroid[0] - 60, d.centroid[1] - 55) < 8);
  const a170 = r.detections.find((d) => Math.hypot(d.centroid[0] - 155, d.centroid[1] - 105) < 8);
  assert.ok(a200 && a170, JSON.stringify(r.detections));
  assert.equal(a200.angleAmbiguous, false);
  assert.ok(Math.abs(a200.angleDeg - (-160)) < 8,
    `200deg arrow reported ${a200.angleDeg}, expected near -160 (not 20)`);
  assert.ok(Math.abs(a170.angleDeg - 170) < 8,
    `170deg arrow reported ${a170.angleDeg}, expected near 170 (not -10)`);

  // Axis-symmetric rectangle at 200deg: direction unknowable, flagged.
  const rectTemplate = blank(64, 40);
  drawRect(rectTemplate, 32, 20, 0);
  const rectScan = blank(160, 130);
  drawRect(rectScan, 80, 65, 200);
  const rr = matchSymbol(rectScan, rectTemplate, { threshold: 0.55 });
  assert.equal(rr.count, 1, JSON.stringify(rr.detections));
  assert.equal(rr.detections[0].angleAmbiguous, true);
  assert.ok(Math.abs(rr.detections[0].angleDeg - 20) < 8,
    `symmetric rect angle modulo 180: ${rr.detections[0].angleDeg} near 20`);
});

test('smoke: two-light estimate from two shading gradient directions; local SSIM', () => {
  // Continuous max of two planes: one region brightens toward the left
  // (gradient dir [-1,0]), the other toward the bottom ([0,1]).
  const bg = blank(200, 150, 0);
  for (let y = 0; y < 150; y++) for (let x = 0; x < 200; x++) {
    const v = Math.round(Math.max(200 - 0.8 * x, 40 + 0.8 * y));
    bg.rgba.splice((y * 200 + x) * 4, 4, v, v, v, 255);
  }
  const light = estimateLight(bg);
  assert.equal(light.lights.length, 2,
    `two gradient directions -> 2 lights: ${JSON.stringify(light.lights)}`);
  const near = (dir: [number, number]) =>
    light.lights.find((l) => l.dir[0] * dir[0] + l.dir[1] * dir[1] > 0.9);
  assert.ok(near([-1, 0]), `light toward left: ${JSON.stringify(light.lights)}`);
  assert.ok(near([0, 1]), `light toward bottom: ${JSON.stringify(light.lights)}`);
  const wSum = light.lights.reduce((s, l) => s + l.weight, 0);
  assert.ok(Math.abs(wSum - 1) < 0.02, `weights normalized: ${wSum}`);
  assert.ok(light.lights.every((l) => l.weight > 0.2),
    `both lights carry real weight: ${JSON.stringify(light.lights)}`);

  // Composite on the two-light photo: lights reported, silhouette
  // shadow (summed over both lights) still darkens.
  const r = composite3d(bg, { solidSpec: 'box(20,12,8)' },
    { at: [100, 128], scale: 0.45, samples: 2 });
  assert.equal(r.lights.length, 2, JSON.stringify(r.lights));
  assert.ok(r.shadowDarkening > 0, `two-light shadow darkening ${r.shadowDarkening}`);

  // Local Gaussian SSIM: identity = 1, a local patch change drops it
  // below 1 but stays high (damage is local, not global).
  const a = blank(80, 60, 200);
  for (let y = 10; y < 50; y++) for (let x = 10; x < 70; x++) ink(a, x, y, 90);
  assert.ok(Math.abs(localSsim(a, a) - 1) < 1e-6, `identity SSIM ${localSsim(a, a)}`);
  const b: VisionImage = { width: a.width, height: a.height, rgba: [...a.rgba] };
  for (let y = 25; y < 35; y++) for (let x = 35; x < 45; x++) ink(b, x, y, 240);
  const s = localSsim(a, b);
  assert.ok(s < 0.99 && s > 0.5, `local patch SSIM ${s}`);
  assert.throws(() => localSsim(a, blank(10, 10)), /dimension mismatch/);
});

test('smoke: filled photo rectangles match rect template via MSER+trace candidates; texture grid is not multi-light', () => {
  // Photo-like facade: shaded wall, three filled dark window rectangles
  // (filled, not outline ink — the real-photo failure shape).
  const img = blank(320, 240, 180);
  for (let y = 0; y < 240; y++) for (let x = 0; x < 320; x++) {
    const v = 150 + Math.round(60 * x / 320) + ((x + y) % 7 === 0 ? 6 : 0);
    img.rgba.splice((y * 320 + x) * 4, 4, v, v - 8, v - 18, 255);
  }
  for (const wx of [40, 140, 240])
    for (let y = 60; y < 180; y++) for (let x = wx; x < wx + 44; x++)
      img.rgba.splice((y * 320 + x) * 4, 4, 28, 36, 48, 255);
  const m = matchSymbol(img, parametricSymbolTemplate('rect'));
  assert.ok((m.mserCandidates ?? 0) + (m.traceCandidates ?? 0) > 0,
    `MSER/trace candidates wired: mser=${m.mserCandidates} trace=${m.traceCandidates}`);
  assert.ok(m.count >= 2, `filled windows found: ${m.count} ${JSON.stringify(m.detections)}`);
  // Window-grid texture alone must not read as opposing lights.
  const light = estimateLight(img);
  for (let i = 0; i < light.lights.length; i++)
    for (let j = i + 1; j < light.lights.length; j++) {
      const dot = light.lights[i].dir[0] * light.lights[j].dir[0]
        + light.lights[i].dir[1] * light.lights[j].dir[1];
      assert.ok(dot > -0.9, `no opposite light pair: ${JSON.stringify(light.lights)}`);
    }
});

test('regression: 512x512 brick facade rect match — window recall, no brick FP, <400ms', () => {
  // Low-contrast brick/mortar tiles (contrast ~14) + five high-contrast
  // filled windows. Before the border-contrast salience gate this
  // returned ~147 detections (every brick tile) in >1100ms.
  const S = 512;
  const rgba = new Array(S * S * 4);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const row = Math.floor(y / 24), off = (row % 2) * 24;
    const mortar = y % 24 < 3 || (x + off) % 48 < 3;
    const v = mortar ? 172 : 158 + ((row * 7 + Math.floor((x + off) / 48) * 13) % 7);
    const i = (y * S + x) * 4;
    rgba[i] = v + 18; rgba[i + 1] = v - 6; rgba[i + 2] = v - 28; rgba[i + 3] = 255;
  }
  const wins: Array<[number, number, number, number]> = [
    [60, 60, 64, 96], [220, 50, 64, 96], [380, 70, 64, 96],
    [130, 300, 64, 96], [330, 310, 64, 96],
  ];
  for (const [wx, wy, ww, wh] of wins)
    for (let y = wy; y < wy + wh; y++) for (let x = wx; x < wx + ww; x++) {
      const i = (y * S + x) * 4;
      rgba[i] = 24; rgba[i + 1] = 34; rgba[i + 2] = 52; rgba[i + 3] = 255;
    }
  const img: VisionImage = { width: S, height: S, rgba };
  const template = parametricSymbolTemplate('rect');
  matchSymbol(img, template); // warmup (JIT), untimed
  let bestMs = Infinity;
  let r = matchSymbol(img, template);
  for (let k = 0; k < 3; k++) {
    const t0 = performance.now();
    r = matchSymbol(img, template);
    bestMs = Math.min(bestMs, performance.now() - t0);
  }
  const nearWindow = (d: { centroid: [number, number] }) =>
    wins.some(([x, y, w, h]) =>
      Math.hypot(d.centroid[0] - (x + w / 2), d.centroid[1] - (y + h / 2)) < 24);
  const hits = wins.filter(([x, y, w, h]) =>
    r.detections.some((d) =>
      Math.hypot(d.centroid[0] - (x + w / 2), d.centroid[1] - (y + h / 2)) < 24)).length;
  const fp = r.detections.filter((d) => !nearWindow(d)).length;
  assert.equal(hits, 5, `window recall ${hits}/5: ${JSON.stringify(r.detections)}`);
  assert.ok(fp <= 1, `brick false positives ${fp} (count ${r.count})`);
  assert.ok(bestMs < 400, `512x512 match_symbol ${bestMs.toFixed(1)}ms < 400ms`);
});

test('regression: door symbol full (-180,180] angle at 200deg and 170deg (not modulo-180)', () => {
  // Door primary-axis skewness is ~0; minor-axis skewness + canonical
  // chamfer 0-vs-180 comparison resolve the flip.
  const template = parametricSymbolTemplate('door');
  const stampDoor = (img: VisionImage, cx: number, cy: number, deg: number) => {
    const th = deg * Math.PI / 180, cos = Math.cos(th), sin = Math.sin(th);
    for (let y = 0; y < template.height; y++) for (let x = 0; x < template.width; x++) {
      if (template.rgba[(y * template.width + x) * 4] > 128) continue;
      const dx = (x - 24) * 1.6, dy = (y - 24) * 1.6;
      const rx = Math.round(cx + dx * cos - dy * sin);
      const ry = Math.round(cy + dx * sin + dy * cos);
      for (let oy = 0; oy < 2; oy++) for (let ox = 0; ox < 2; ox++) ink(img, rx + ox, ry + oy);
    }
  };
  const scan = blank(340, 220);
  stampDoor(scan, 85, 110, 200);
  stampDoor(scan, 255, 110, 170);
  const r = matchSymbol(scan, template);
  assert.equal(r.count, 2, JSON.stringify(r.detections));
  const d200 = r.detections.find((d) => Math.hypot(d.centroid[0] - 85, d.centroid[1] - 110) < 16);
  const d170 = r.detections.find((d) => Math.hypot(d.centroid[0] - 255, d.centroid[1] - 110) < 16);
  assert.ok(d200 && d170, JSON.stringify(r.detections));
  assert.equal(d200.angleAmbiguous, false, 'door flip resolved');
  assert.ok(Math.abs(d200.angleDeg - (-160)) < 10,
    `200deg door reported ${d200.angleDeg}, expected near -160 (not 20)`);
  assert.equal(d170.angleAmbiguous, false);
  assert.ok(Math.abs(d170.angleDeg - 170) < 10,
    `170deg door reported ${d170.angleDeg}, expected near 170 (not -10)`);
});

test('regression: watershed split crosses kept on tight chamfer + moderate NCC', () => {
  // Fatter filled crosses (bar half-thickness 8) vs a half-5 template,
  // linked by a short ink bridge: split candidates score ~0.68 with
  // chamfer ~0.35 but NCC ~0.47, so the old ncc>=0.5 split gate
  // rejected both; chamfer<=2.2 && ncc>=0.35 keeps them.
  const drawFatCross = (img: VisionImage, cx: number, cy: number, half: number) => {
    for (let y = cy - 22; y <= cy + 22; y++)
      for (let x = cx - 22; x <= cx + 22; x++)
        if (Math.abs(x - cx) <= half || Math.abs(y - cy) <= half) ink(img, x, y);
  };
  const template = blank(56, 56);
  drawFatCross(template, 28, 28, 5);
  const scan = blank(240, 150);
  drawFatCross(scan, 60, 70, 8);
  drawFatCross(scan, 112, 70, 8);
  for (let y = 68; y <= 72; y++) for (let x = 80; x <= 93; x++) ink(scan, x, y);
  const r = matchSymbol(scan, template, { threshold: 0.55 });
  assert.equal(r.count, 2, `both touching crosses: ${JSON.stringify(r.detections)}`);
  for (const tx of [60, 112]) {
    const hit = r.detections.find((d) => Math.hypot(d.centroid[0] - tx, d.centroid[1] - 70) < 8);
    assert.ok(hit, `cross near x=${tx}: ${JSON.stringify(r.detections)}`);
    assert.equal(hit.watershedSplit, true);
    assert.ok(hit.chamfer <= 2.2 && hit.ncc >= 0.35,
      `split kept by chamfer/NCC gate: chamfer ${hit.chamfer} ncc ${hit.ncc}`);
  }
});

test('regression: estimateLight flat tint is not black; symmetric grid collapses to one overhead light', () => {
  const flat = blank(64, 64, 160);
  const flatLight = estimateLight(flat);
  assert.equal(flatLight.ambientTint, '#a0a0a0',
    `flat RGB(160,160,160) tint ${flatLight.ambientTint}, never #000000`);
  assert.deepEqual(flatLight.ambientTintRgb, [160, 160, 160]);

  // Triangular symmetric periodic texture: three near-equal gradient
  // peaks with ~zero net directional coherence — texture, not lights.
  const grid = blank(288, 288, 0);
  for (let y = 0; y < 288; y++) for (let x = 0; x < 288; x++) {
    const v = Math.max(0, Math.min(255, Math.round(140 + 45 * (Math.sin(x / 7)
      + Math.sin((0.5 * x + 0.866 * y) / 7)
      + Math.sin((-0.5 * x + 0.866 * y) / 7)))));
    grid.rgba.splice((y * 288 + x) * 4, 4, v, v, v, 255);
  }
  const gridLight = estimateLight(grid);
  assert.deepEqual(gridLight.lights, [{ dir: [0, -1], weight: 1 }],
    `symmetric grid collapses: ${JSON.stringify(gridLight.lights)}`);
});

test('regression: Arabic planner routes match_symbol / auto_fix / composite_3d', () => {
  const planCmd = (goal: string) =>
    (planNaturalLanguageCraftGoal(goal, null, true)?.steps ?? []).map((s) => s.command).join(' | ');
  const door = planCmd('طابق رمز باب');
  assert.match(door, /vision\.match_symbol symbol=door/);
  assert.doesNotMatch(door, /craft\.verify/);
  assert.match(planCmd('اصلح الصورة تلقائيا'), /vision\.auto_fix/);
  assert.match(planCmd('إصلاح تلقائي'), /vision\.auto_fix/);
  assert.match(planCmd('اركب مجسم'), /vision\.composite_3d/);
  assert.match(planCmd('ادمج ثلاثي'), /vision\.composite_3d/);
});
