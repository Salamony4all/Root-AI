/**
 * Projective Vision Drop 1 smoke tests (authored, labelled smoke — not sealed).
 * Synthetic ground truth: perspective-warped checkerboard rectified back,
 * known rectangle metrology, shifted image + added object align/diff,
 * degenerate quad HALT + rollback, blueprint artifact, planner/MCP wiring.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createCraftVisionState, executeCraftVisionCommand, ssim, type VisionImage,
} from './craftVision';
import {
  alignVision, cellDescriptorDistance, deltaE2000, describeCorners, detectBorderQuad,
  detectCorners, diffVision, homographyFromPoints, measureVision,
  rectifyVision, rgbToLab, warpPerspective, type Pt,
} from './craftVisionProjective';
import { crc32 } from './craftSynthesizers';
import { CRAFT_TOOL_REGISTRY, executeCraftCommand, createEmptyCraftWorkspace, parseCraftCommandIntent } from './craftRuntime';
import { listMcpTools } from './craftMcpBridge';
import { planNaturalLanguageCraftGoal } from './craftPlanner';

function checker(w: number, h: number, cell: number): VisionImage {
  const rgba = new Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const on = (Math.floor(x / cell) + Math.floor(y / cell)) % 2 === 0;
    const v = on ? 240 : 20;
    rgba.splice((y * w + x) * 4, 4, v, v, v, 255);
  }
  return { width: w, height: h, rgba };
}
function pngChunksValid(bytes: Uint8Array): string[] {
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

test('smoke: perspective-warped checkerboard rectifies back SSIM>0.90; auto quad; degenerate HALT+rollback', () => {
  const gt = checker(120, 90, 15);
  const quad: Pt[] = [[25, 15], [150, 30], [140, 115], [15, 105]];
  const { H } = homographyFromPoints([[0, 0], [119, 0], [119, 89], [0, 89]], quad);
  const photo = warpPerspective(gt, H, 170, 135, [90, 90, 90, 255]);
  const rect = rectifyVision(photo, quad, { width: 120, height: 90 });
  assert.equal(rect.verified, false);
  assert.ok(rect.reprojectionRmsePx < 1e-6, `reprojection ${rect.reprojectionRmsePx}`);
  assert.ok(Number.isFinite(rect.conditionNumber) && rect.conditionNumber > 1);
  const score = ssim(gt, rect.image);
  assert.ok(score > 0.90, `rectified SSIM ${score} > 0.90`);

  // Auto quad: white document on dark background, skewed.
  const doc = checker(100, 70, 25);
  // White document border (visible against dark background) with checker interior.
  for (let y = 0; y < 70; y++) for (let x = 0; x < 100; x++)
    if (x < 6 || y < 6 || x >= 94 || y >= 64) doc.rgba.splice((y * 100 + x) * 4, 4, 245, 245, 245, 255);
  const docQuad: Pt[] = [[30, 20], [140, 35], [130, 110], [20, 95]];
  const { H: H2 } = homographyFromPoints([[0, 0], [99, 0], [99, 69], [0, 69]], docQuad);
  const scene = warpPerspective(doc, H2, 170, 135, [10, 10, 10, 255]);
  const auto = rectifyVision(scene, null, { width: 100, height: 70 });
  assert.match(auto.method, /auto/);
  assert.ok(ssim(doc, auto.image) > 0.75, `auto rectified SSIM ${ssim(doc, auto.image)}`);

  // Degenerate collinear quad HALTs and journal state is untouched.
  let state = createCraftVisionState();
  state = executeCraftVisionCommand('vision.create', { image: photo }, state).state;
  const before = state.image;
  assert.throws(
    () => executeCraftVisionCommand('vision.rectify', { quad: '0,0;50,0;100,0;0,80' }, state),
    /collinear|degenerate/,
  );
  assert.equal(state.image, before, 'rollback: prior image untouched');
  // Undo after a real rectify restores the photo exactly.
  const done = executeCraftVisionCommand('vision.rectify', { quad: '25,15;150,30;140,115;15,105', width: 120, height: 90 }, state);
  assert.deepEqual(pngChunksValid(done.artifacts[0].bytes), ['IHDR', 'IDAT', 'IEND']);
  const undone = executeCraftVisionCommand('vision.edit', { op: 'undo' }, done.state);
  assert.deepEqual(undone.state.image?.rgba, photo.rgba);
});

test('smoke: vision.measure recovers known length/area <2% with exact scale + SVG', () => {
  const img = checker(200, 120, 20);
  const m = measureVision(img, {
    ref: [[0, 0], [100, 0]], refMm: 2100,
    segments: [{ label: 'wall', from: [10, 10], to: [60, 10] }],
    polygons: [{ label: 'room', points: [[0, 0], [100, 0], [100, 50], [0, 50]] }],
    angles: [{ label: 'corner', a: [100, 0], at: [0, 0], b: [0, 50] }],
  });
  assert.equal(m.verified, false);
  assert.equal(m.scaleMmPerPx, 21);
  assert.match(m.scaleExact, /21 mm\/px/);
  assert.ok(Math.abs(m.segments[0].lengthMm - 1050) / 1050 < 0.02, `length ${m.segments[0].lengthMm}`);
  assert.equal(m.segments[0].exactMm, '1050');
  assert.ok(m.segments[0].uncertaintyMm > 0);
  // 100x50 px at 21mm/px = 2.1m x 1.05m = 2.205 m²
  assert.ok(Math.abs(m.polygons[0].areaM2 - 2.205) / 2.205 < 0.02, `area ${m.polygons[0].areaM2}`);
  assert.equal(m.angles[0].degrees, 90);
  assert.match(m.svg, /<svg/);
  assert.match(m.svg, /wall 1050/);
  assert.throws(() => measureVision(img, { segments: [{ from: [0, 0], to: [1, 1] }] }), /calibrated reference/);
});

function textured(w: number, h: number): VisionImage {
  // Deterministic multi-shape texture with many corners.
  const rgba = new Array(w * h * 4);
  for (let i = 0; i < w * h; i++) rgba.splice(i * 4, 4, 235, 235, 235, 255);
  const rect = (x: number, y: number, rw: number, rh: number, c: [number, number, number]) => {
    for (let yy = y; yy < y + rh; yy++) for (let xx = x; xx < x + rw; xx++)
      if (xx >= 0 && yy >= 0 && xx < w && yy < h) rgba.splice((yy * w + xx) * 4, 4, c[0], c[1], c[2], 255);
  };
  const colors: Array<[number, number, number]> = [
    [220, 38, 38], [37, 99, 235], [22, 163, 74], [245, 158, 11], [124, 58, 237], [8, 145, 178],
  ];
  let k = 0;
  for (let gy = 0; gy < 4; gy++) for (let gx = 0; gx < 5; gx++) {
    const x0 = 12 + gx * 34 + (k * 7) % 9, y0 = 12 + gy * 32 + (k * 5) % 7;
    const rw = 13 + (k * 3) % 11, rh = 10 + (k * 4) % 9;
    rect(x0, y0, rw, rh, colors[k % colors.length]);
    // Unique inner detail per shape (notch / stripe) so corners are
    // descriptor-distinguishable like real photo texture.
    rect(x0 + 2 + (k % 5), y0 + 2 + (k % 4), 4 + (k % 4), 3 + (k % 3),
      colors[(k + 3) % colors.length]);
    k++;
  }
  return { width: w, height: h, rgba };
}

test('smoke: align shifted/rotated after-image, diff locates added object, heatmap CRC + ΔE inside>outside', () => {
  const reference = textured(200, 150);
  // Target = reference shifted by (+7,-5) and rotated ~3° about center, then
  // a new saturated red block added in target coordinates.
  const cx = 100, cy = 75, th = 3 * Math.PI / 180;
  const cos = Math.cos(th), sin = Math.sin(th);
  const H = [
    cos, -sin, cx - cos * cx + sin * cy + 7,
    sin, cos, cy - sin * cx - cos * cy - 5,
    0, 0, 1,
  ];
  const target = warpPerspective(reference, H, 200, 150, [235, 235, 235, 255]);
  const added = { x: 150, y: 105, w: 30, h: 24 };
  for (let y = added.y; y < added.y + added.h; y++) for (let x = added.x; x < added.x + added.w; x++)
    target.rgba.splice((y * 200 + x) * 4, 4, 255, 0, 0, 255);

  const aligned = alignVision(reference, target, { seed: 42 });
  assert.equal(aligned.verified, false);
  assert.ok(aligned.matches >= 12, `matches ${aligned.matches}`);
  assert.ok(aligned.inlierRatio > 0.5, `inlier ratio ${aligned.inlierRatio}`);
  assert.ok(aligned.reprojectionRmsePx < 3, `rmse ${aligned.reprojectionRmsePx}`);
  // Deterministic: same seed -> identical homography.
  const again = alignVision(reference, target, { seed: 42 });
  assert.deepEqual(again.homography, aligned.homography);

  const diff = diffVision(reference, target, { align: true, seed: 42, thresholdDeltaE: 12 });
  assert.equal(diff.verified, false);
  assert.ok((diff.alignment?.inlierRatio ?? 0) > 0.5);
  assert.ok(diff.regions.length >= 1, 'changed region found');
  const biggest = diff.regions[0];
  // Added block maps back near (150-7, 105+5) in reference coordinates.
  assert.ok(Math.abs(biggest.x - 143) <= 14 && Math.abs(biggest.y - 110) <= 14,
    `changed bbox at ${biggest.x},${biggest.y} ${biggest.w}x${biggest.h}`);
  assert.ok(biggest.meanDeltaE2000 > 12);
  assert.ok(diff.ssim > 0.7 && diff.ssim < 1, `ssim ${diff.ssim}`);
  assert.ok(Number.isFinite(diff.psnrDb));

  // ΔE strictly elevated inside the changed region vs a far corner.
  const inside = deltaE2000(rgbToLab(235, 235, 235), rgbToLab(255, 0, 0));
  const outside = deltaE2000(rgbToLab(235, 235, 235), rgbToLab(236, 236, 236));
  assert.ok(inside > outside + 20, `ΔE inside ${inside} vs outside ${outside}`);

  // Heatmap PNG through the command layer is CRC-valid.
  let state = createCraftVisionState();
  state = executeCraftVisionCommand('vision.create', { image: reference }, state).state;
  const diffCmd = executeCraftVisionCommand('vision.diff', { target, align: true, seed: 42, threshold: 12 }, state);
  assert.equal(diffCmd.artifacts[0].mimeType, 'image/png');
  assert.deepEqual(pngChunksValid(diffCmd.artifacts[0].bytes), ['IHDR', 'IDAT', 'IEND']);
  const alignCmd = executeCraftVisionCommand('vision.align', { target, seed: 42 }, state);
  assert.match(alignCmd.summary, /RANSAC inliers/);
});

test('smoke: solid3d.blueprint artifact inline; registry/planner/MCP wiring EN+AR', async () => {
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
  const bp = await run('/craft solid3d.blueprint');
  assert.notEqual(bp.status, 'HALTED', bp.summaryText);
  assert.ok(bp.artifact, 'blueprint returns res.artifact');
  assert.equal(bp.artifact?.mimeType, 'image/svg+xml');
  assert.match(bp.artifact?.fileName ?? '', /blueprint\.svg$/);

  const names = CRAFT_TOOL_REGISTRY.map((t) => t.name);
  for (const n of ['vision.rectify', 'vision.measure', 'vision.align', 'vision.diff', 'solid3d.blueprint'])
    assert.ok(names.includes(n), `registry has ${n}`);
  assert.equal(names.length, 71);
  const mcp = listMcpTools(CRAFT_TOOL_REGISTRY, { compact: true }).map((t) => t.name);
  for (const n of ['vision_rectify', 'vision_measure', 'vision_align', 'vision_diff', 'solid3d_blueprint'])
    assert.ok(mcp.includes(n), `compact MCP has ${n}`);
  assert.ok(listMcpTools(CRAFT_TOOL_REGISTRY).every((t) => /^[a-z0-9_]+$/.test(t.name)));

  const planCmd = (goal: string) => (planNaturalLanguageCraftGoal(goal, null, true)?.steps ?? []).map((s) => s.command).join(' | ');
  assert.match(planCmd('rectify the crooked invoice photo'), /vision\.rectify/);
  assert.match(planCmd('measure the real-world length of the wall'), /vision\.measure/);
  assert.match(planCmd('align the after image with the before image'), /vision\.align/);
  assert.match(planCmd('what changed in the after image'), /vision\.diff/);
  assert.match(planCmd('تصحيح المنظور للصورة'), /vision\.rectify/);
  assert.match(planCmd('قياس الطول الحقيقي للجدار'), /vision\.measure/);
});

test('smoke: low-contrast dark-on-dark document auto-rectifies (multi-candidate quad scoring)', () => {
  // Background 40, document 55, border band 48, strong dark text 20: the
  // weak border (step 8) is drowned by internal text edges (step 35), so a
  // Sobel-only hull shrinks to the text block. Multi-candidate scoring
  // (Otsu/percentile/adaptive mask hulls vs Sobel hull, perimeter edge
  // support + contrast consistency) must recover the true quad.
  const w = 100, h = 70;
  const rgba = new Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let v = 55;
    if (x < 4 || y < 4 || x >= w - 4 || y >= h - 4) v = 48;
    if (y % 12 >= 6 && y % 12 < 9 && x > 12 && x < 88 && Math.floor(x / 8) % 2 === 0) v = 20;
    rgba.splice((y * w + x) * 4, 4, v, v, v, 255);
  }
  const doc: VisionImage = { width: w, height: h, rgba };
  const gtQuad: Pt[] = [[30, 20], [140, 35], [130, 110], [20, 95]];
  const { H } = homographyFromPoints([[0, 0], [99, 0], [99, 69], [0, 69]], gtQuad);
  const scene = warpPerspective(doc, H, 170, 135, [40, 40, 40, 255]);
  const auto = rectifyVision(scene, null, { width: 100, height: 70 });
  assert.equal(auto.verified, false);
  assert.match(auto.method, /auto \(.+ convex hull \(score /);
  auto.quad.forEach((p, i) => {
    assert.ok(Math.hypot(p[0] - gtQuad[i][0], p[1] - gtQuad[i][1]) <= 6,
      `corner ${i} recovered ${p} vs ground truth ${gtQuad[i]}`);
  });
  assert.ok(ssim(doc, auto.image) > 0.85, `low-contrast rectified SSIM ${ssim(doc, auto.image)}`);
});

test('smoke: local Gaussian-window SSIM identity=1, local defect penalized but bounded', () => {
  const reference = textured(200, 150);
  const identity = diffVision(reference, reference);
  assert.equal(identity.ssim, 1, 'SSIM of identical images is exactly 1');
  // A solid black block over ~5% of the frame: local SSIM drops in that
  // neighbourhood only — below 0.99 (defect is seen) but well above 0
  // (the untouched majority still scores ~1 window by window).
  const defect: VisionImage = { width: 200, height: 150, rgba: [...reference.rgba] };
  for (let y = 60; y < 90; y++) for (let x = 80; x < 120; x++)
    defect.rgba.splice((y * 200 + x) * 4, 4, 0, 0, 0, 255);
  const diff = diffVision(reference, defect);
  assert.ok(diff.ssim < 0.99 && diff.ssim > 0, `defect SSIM ${diff.ssim}`);
  assert.ok(diff.ssim > 0.8, `local defect stays local: SSIM ${diff.ssim}`);
});

test('smoke: M-LDB-style cell descriptor present, self-distance 0, distinct corners separate', () => {
  const reference = textured(200, 150);
  const corners = describeCorners(reference, detectCorners(reference));
  assert.ok(corners.length >= 12, `corners ${corners.length}`);
  for (const c of corners) {
    assert.equal(c.cellDescriptor?.length, 48, '4x4 cells x [lum, gx, gy]');
    assert.equal(cellDescriptorDistance(c, c), 0);
  }
  // Some pair of distinct corners must be far apart in cell space (the
  // descriptor is not degenerate/constant).
  let maxDist = 0;
  for (const a of corners) for (const b of corners)
    maxDist = Math.max(maxDist, cellDescriptorDistance(a, b));
  assert.ok(maxDist > 0.5, `max pairwise cell distance ${maxDist}`);
});

test('smoke: rectify HALTs on full-frame scene (no document); diff black border is no-data', () => {
  // Full-frame facade: sky band + window grid reaching every frame edge;
  // hull traces the photo boundary, not a document.
  const scene = checker(240, 180, 30);
  for (let y = 0; y < 180; y++) for (let x = 0; x < 240; x++) {
    const v = y < 36 ? 200 : (Math.floor(x / 40) % 2 === 0 && y % 60 > 18 ? 35 : 165);
    scene.rgba.splice((y * 240 + x) * 4, 4, v, v, v, 255);
  }
  assert.throws(() => rectifyVision(scene, null), /no confident document border/);
  // Diff: black L-border padding + one red box change.
  const reference = checker(200, 150, 25);
  const target: VisionImage = { width: 200, height: 150, rgba: [...reference.rgba] };
  for (let y = 0; y < 150; y++) for (let x = 0; x < 200; x++) {
    const i = (y * 200 + x) * 4;
    if (x < 18 || y < 12) target.rgba.splice(i, 4, 0, 0, 0, 255);
    if (x >= 120 && x < 150 && y >= 80 && y < 110) target.rgba.splice(i, 4, 255, 0, 0, 255);
  }
  const diff = diffVision(reference, target);
  assert.ok(diff.noDataFraction > 0.1, `noData ${diff.noDataFraction}`);
  assert.ok(diff.regions.length >= 1, 'red box region found');
  assert.ok(diff.regions.every((r) => r.x >= 18 && r.y >= 12),
    `no border-strip regions: ${JSON.stringify(diff.regions)}`);
  assert.ok(Math.abs(diff.regions[0].centroid[0] - 135) < 8
    && Math.abs(diff.regions[0].centroid[1] - 95) < 8, 'box located');
});

test('regression: facade window-cluster hull HALTs on min edge support; inset document passes', () => {
  // Disconnected interior windows: their convex hull scores well on
  // mean perimeter support (0.51) but its top/bottom edges cross only
  // the window tops with unsupported gaps between them
  // (min edge support ~0.43 < 0.45) — not a document border.
  const w = 320, h = 240;
  const rgba = new Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++)
    rgba.splice((y * w + x) * 4, 4, 175, 165, 150, 255);
  for (const wy of [40, 140]) for (const wx of [40, 140, 240])
    for (let y = wy; y < wy + 44; y++) for (let x = wx; x < wx + 32; x++)
      rgba.splice((y * w + x) * 4, 4, 35, 43, 55, 255);
  const facade: VisionImage = { width: w, height: h, rgba };
  assert.throws(() => detectBorderQuad(facade),
    /no confident document border.*min edge support 0\.4/);

  // Inset document with a continuous border still detects.
  const dw = 240, dh = 180;
  const docRgba = new Array(dw * dh * 4);
  for (let y = 0; y < dh; y++) for (let x = 0; x < dw; x++) {
    let v = 30;
    if (x >= 50 && x < 190 && y >= 35 && y < 150) v = 240;
    if (x >= 65 && x < 175 && y % 14 >= 6 && y % 14 < 9 && y > 45 && y < 140) v = 60;
    docRgba.splice((y * dw + x) * 4, 4, v, v, v, 255);
  }
  const det = detectBorderQuad({ width: dw, height: dh, rgba: docRgba });
  const gt: Pt[] = [[50, 35], [190, 35], [190, 150], [50, 150]];
  det.quad.forEach((p, i) => {
    assert.ok(Math.hypot(p[0] - gt[i][0], p[1] - gt[i][1]) <= 3,
      `corner ${i} ${p} vs ${gt[i]}`);
  });
});
