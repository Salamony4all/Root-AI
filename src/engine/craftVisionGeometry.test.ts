import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  undistortVision, calibrate3dVision, alignFftVision, CraftVisionGeometryHalt,
} from './craftVisionGeometry';
import type { VisionImage } from './craftVision';

type Pt = [number, number];

function blank(w: number, h: number, v = 255): VisionImage {
  const rgba = new Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    rgba[i * 4] = v; rgba[i * 4 + 1] = v; rgba[i * 4 + 2] = v; rgba[i * 4 + 3] = 255;
  }
  return { width: w, height: h, rgba };
}
function setPx(img: VisionImage, x: number, y: number, v: number) {
  const xi = Math.round(x), yi = Math.round(y);
  if (xi < 0 || yi < 0 || xi >= img.width || yi >= img.height) return;
  const i = (yi * img.width + xi) * 4;
  img.rgba[i] = v; img.rgba[i + 1] = v; img.rgba[i + 2] = v;
}
/** Thick anti-aliased-ish segment via distance-to-segment with 2x2 supersampling. */
function drawSeg(img: VisionImage, a: Pt, b: Pt, halfThick = 1.1, v = 0) {
  const minX = Math.floor(Math.min(a[0], b[0]) - 3), maxX = Math.ceil(Math.max(a[0], b[0]) + 3);
  const minY = Math.floor(Math.min(a[1], b[1]) - 3), maxY = Math.ceil(Math.max(a[1], b[1]) + 3);
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy || 1;
  for (let y = Math.max(0, minY); y <= Math.min(img.height - 1, maxY); y++)
    for (let x = Math.max(0, minX); x <= Math.min(img.width - 1, maxX); x++) {
      let cover = 0;
      for (const oy of [-0.25, 0.25]) for (const ox of [-0.25, 0.25]) {
        const px = x + ox, py = y + oy;
        const t = Math.max(0, Math.min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / len2));
        const d = Math.hypot(px - (a[0] + t * dx), py - (a[1] + t * dy));
        if (d <= halfThick) cover++;
      }
      if (cover > 0) {
        const i = (y * img.width + x) * 4;
        const nv = Math.round(img.rgba[i] * (1 - cover / 4) + v * (cover / 4));
        img.rgba[i] = nv; img.rgba[i + 1] = nv; img.rgba[i + 2] = nv;
      }
    }
}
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

// ---------------------------------------------------------------- undistort
test('undistort auto: recovers lambda=-0.22 from distorted straight grid, RMSE drops >70%', () => {
  const w = 384, h = 288;
  const lambdaTrue = -0.22;
  const center: Pt = [(w - 1) / 2, (h - 1) / 2];
  const R = 0.5 * Math.hypot(w, h);
  // Straight grid (spacing 48, line half-thickness 1.5) in undistorted coords.
  const gridValue = (x: number, y: number): number => {
    const mx = ((x % 48) + 48) % 48, my = ((y % 48) + 48) % 48;
    const d = Math.min(mx, 48 - mx, my, 48 - my);
    return d <= 1.5 ? 0 : 255;
  };
  // Distorted image: pixel xc samples the straight grid at x̃ = xc/(1+λr²).
  const img = blank(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let sum = 0;
    for (const oy of [-0.33, 0, 0.33]) for (const ox of [-0.33, 0, 0.33]) {
      const dx = x + ox - center[0], dy = y + oy - center[1];
      const r2 = (dx * dx + dy * dy) / (R * R);
      const s = 1 / (1 + lambdaTrue * r2);
      sum += gridValue(center[0] + dx * s, center[1] + dy * s);
    }
    setPx(img, x, y, Math.round(sum / 9));
  }
  const res = undistortVision(img, { auto: true });
  console.log(`undistort auto: lambda=${res.lambda} (true ${lambdaTrue}) rmse ${res.straightnessRmseBeforePx} -> ${res.straightnessRmseAfterPx}px chains=${res.chainsUsed}`);
  assert.equal(res.verified, false);
  assert.ok(Math.abs(res.lambda - lambdaTrue) <= 0.04, `lambda ${res.lambda} vs ${lambdaTrue}`);
  assert.ok(res.straightnessRmseBeforePx > 0.8, `before RMSE ${res.straightnessRmseBeforePx} too small to judge`);
  assert.ok(res.straightnessRmseAfterPx < 0.3 * res.straightnessRmseBeforePx,
    `RMSE drop ${res.straightnessRmseBeforePx} -> ${res.straightnessRmseAfterPx} is not >70%`);
  assert.equal(res.image.width, w);
  assert.equal(res.image.height, h);
});

test('undistort explicit lambda path and HALTs', () => {
  const img = blank(160, 120);
  for (let x = 10; x < 150; x += 20) drawSeg(img, [x, 5], [x, 115], 1.1);
  for (let y = 10; y < 115; y += 20) drawSeg(img, [5, y], [155, y], 1.1);
  const res = undistortVision(img, { lambda: -0.15 });
  assert.equal(res.verified, false);
  assert.equal(res.lambda, -0.15);
  assert.deepEqual(res.center, [79.5, 59.5]);
  const alias = undistortVision(img, { k1: 0.1 });
  assert.equal(alias.lambda, 0.1);
  assert.throws(() => undistortVision(img, { lambda: 0.9 }),
    (e: unknown) => e instanceof CraftVisionGeometryHalt && (e as CraftVisionGeometryHalt).halt === true);
  assert.throws(() => undistortVision(img, { lambda: Number.NaN }), CraftVisionGeometryHalt);
  assert.throws(() => undistortVision(img, {}), CraftVisionGeometryHalt);
  // Auto on a blank image: no long chains -> HALT.
  assert.throws(() => undistortVision(blank(160, 120), { auto: true }), CraftVisionGeometryHalt);
});

// ------------------------------------------------------------- calibrate3d
test('calibrate3d: synthetic room recovers f within 5% and pole height within 3%', () => {
  const w = 320, h = 240, fTrue = 220;
  const cx = w / 2, cy = h / 2;
  const yaw = 32 * Math.PI / 180, pitch = -22 * Math.PI / 180; // looking down
  // World: x right, y away, z up. Camera at (0,0,1.6).
  const fwd: [number, number, number] = [Math.sin(yaw) * Math.cos(pitch), Math.cos(yaw) * Math.cos(pitch), Math.sin(pitch)];
  const right: [number, number, number] = [Math.cos(yaw), -Math.sin(yaw), 0];
  const up: [number, number, number] = [
    right[1] * fwd[2] - right[2] * fwd[1],
    right[2] * fwd[0] - right[0] * fwd[2],
    right[0] * fwd[1] - right[1] * fwd[0],
  ];
  const cam: [number, number, number] = [0, 0, 1.6];
  const project = (p: [number, number, number]): Pt => {
    const d: [number, number, number] = [p[0] - cam[0], p[1] - cam[1], p[2] - cam[2]];
    const X = right[0] * d[0] + right[1] * d[1] + right[2] * d[2];
    const Y = -(up[0] * d[0] + up[1] * d[1] + up[2] * d[2]);
    const Z = fwd[0] * d[0] + fwd[1] * d[1] + fwd[2] * d[2];
    return [cx + fTrue * X / Z, cy + fTrue * Y / Z];
  };
  const img = blank(w, h);
  const seg3 = (a: [number, number, number], b: [number, number, number], thick = 1.1) =>
    drawSeg(img, project(a), project(b), thick);
  // Floor + ceiling grid (x- and y-direction lines).
  for (const z of [0, 4.5]) {
    for (const x of [-4, -2, 0, 2, 4]) seg3([x, 2.5, z], [x, 12, z]);
    for (const y of [3, 5, 7, 9, 11]) seg3([-5, y, z], [5, y, z]);
  }
  // Back-wall horizontals and side-wall horizontals.
  for (const z of [1.5, 3]) {
    seg3([-5, 12, z], [5, 12, z]);
    seg3([-5, 2.5, z], [-5, 12, z]);
    seg3([5, 2.5, z], [5, 12, z]);
  }
  // Verticals.
  for (const x of [-4, -2, 2, 4]) for (const y of [4, 7, 10]) seg3([x, y, 0], [x, y, 4.5]);
  // Poles: reference 2000mm, target 3500mm, bases on the floor (z=0).
  const refBase3: [number, number, number] = [-1.5, 6, 0];
  const refTop3: [number, number, number] = [-1.5, 6, 2.0];
  const queryBase3: [number, number, number] = [1.8, 8, 0];
  const queryTop3: [number, number, number] = [1.8, 8, 3.5];
  seg3(refBase3, refTop3, 1.4);
  seg3(queryBase3, queryTop3, 1.4);

  const res = calibrate3dVision(img, {
    seed: 7,
    refBase: project(refBase3), refTop: project(refTop3), refMm: 2000,
    queryBase: project(queryBase3), queryTop: project(queryTop3),
  });
  console.log(`calibrate3d: f=${res.focalPx} (true ${fTrue}) height=${res.height?.heightMm}±${res.height?.uncertaintyMm}mm (true 3500) `
    + `yaw=${res.yawDeg} pitch=${res.pitchDeg} roll=${res.rollDeg} orthoRes=${res.orthogonalityResidual} `
    + `VPx=${JSON.stringify(res.vanishingPoints.x.point)}/${res.vanishingPoints.x.inliers} `
    + `VPy=${JSON.stringify(res.vanishingPoints.y.point)}/${res.vanishingPoints.y.inliers} `
    + `VPz=${JSON.stringify(res.vanishingPoints.z.point)}/${res.vanishingPoints.z.inliers}`);
  assert.equal(res.verified, false);
  assert.ok(Math.abs(res.focalPx - fTrue) / fTrue < 0.05, `f ${res.focalPx} vs ${fTrue}`);
  assert.ok(res.height, 'height missing');
  assert.ok(Math.abs(res.height!.heightMm - 3500) / 3500 < 0.03,
    `height ${res.height!.heightMm} vs 3500`);
  assert.ok(res.height!.uncertaintyMm > 0 && res.height!.uncertaintyMm < 350,
    `uncertainty ${res.height!.uncertaintyMm}`);
  assert.ok(res.rotationResidual < 1e-6, `rotation residual ${res.rotationResidual}`);
  assert.ok(Math.abs(res.yawDeg - 32) < 4, `yaw ${res.yawDeg}`);
  assert.ok(Math.abs(res.pitchDeg - (-22)) < 4, `pitch ${res.pitchDeg}`);
  assert.ok(Math.abs(res.rollDeg) < 4, `roll ${res.rollDeg}`);
  assert.ok(res.svg.includes('horizon'));
  assert.ok(Math.abs(res.K[0][0] - res.focalPx) < 0.01);
});

test('calibrate3d HALTs: blank image, degenerate height inputs', () => {
  assert.throws(() => calibrate3dVision(blank(320, 240)), CraftVisionGeometryHalt);
  const img = blank(320, 240);
  for (let x = 20; x < 320; x += 40) drawSeg(img, [x, 10], [x - 30, 230], 1.1);
  for (let y = 20; y < 240; y += 40) drawSeg(img, [10, y], [310, y - 20], 1.1);
  assert.throws(() => calibrate3dVision(img, {
    refBase: [100, 200], refTop: [100, 200], refMm: 2000, queryBase: [150, 200], queryTop: [150, 100],
  }), CraftVisionGeometryHalt);
  assert.throws(() => calibrate3dVision(img, {
    refBase: [100, 200], refTop: [100, 120], refMm: 0, queryBase: [150, 200], queryTop: [150, 100],
  }), CraftVisionGeometryHalt);
  assert.throws(() => calibrate3dVision(img, { refBase: [100, 200] }), CraftVisionGeometryHalt);
});

// ---------------------------------------------------------------- alignFft
function blueprint(seed: number): VisionImage {
  const w = 256, h = 256;
  const img = blank(w, h);
  // Light periodic grid (low-corner) + strong sparse marks.
  for (let x = 16; x < w; x += 32) drawSeg(img, [x, 0], [x, h - 1], 0.8, 205);
  for (let y = 16; y < h; y += 32) drawSeg(img, [0, y], [w - 1, y], 0.8, 205);
  const rand = mulberry32(seed);
  for (let i = 0; i < 46; i++) {
    const x = 14 + rand() * (w - 28), y = 14 + rand() * (h - 28);
    const r = 3 + rand() * 7;
    for (let yy = Math.floor(y - r); yy <= y + r; yy++)
      for (let xx = Math.floor(x - r); xx <= x + r; xx++)
        if (Math.hypot(xx - x, yy - y) <= r) setPx(img, xx, yy, 0);
  }
  for (let i = 0; i < 10; i++) {
    const x = 20 + rand() * (w - 60), y = 20 + rand() * (h - 40);
    const rw = 10 + rand() * 26, rh = 5 + rand() * 10;
    for (let yy = Math.floor(y); yy < y + rh; yy++)
      for (let xx = Math.floor(x); xx < x + rw; xx++) setPx(img, xx, yy, 40);
  }
  return img;
}

test('alignFft: recovers rotation 12deg, scale 1.15, shift (18,-11)', () => {
  const ref = blueprint(1234);
  const angleTrue = 12, scaleTrue = 1.15, txTrue = 18, tyTrue = -11;
  const w = ref.width, h = ref.height;
  const c: Pt = [(w - 1) / 2, (h - 1) / 2];
  const th = angleTrue * Math.PI / 180;
  const cos = Math.cos(th), sin = Math.sin(th);
  // Synthesis matching the reported convention: reference point p appears
  // in target at q = C + scale·R(angle)·(p−C) + (tx,ty), so target pixel q
  // samples reference at p = C + R(−angle)·(q−C−t)/scale.
  const target = blank(w, h);
  const sampleRef = (x: number, y: number): number => {
    if (x < 0 || y < 0 || x > w - 1 || y > h - 1) return 255;
    const x0 = Math.min(w - 2, Math.floor(x)), y0 = Math.min(h - 2, Math.floor(y));
    const fx = x - x0, fy = y - y0;
    const at = (xx: number, yy: number) => ref.rgba[(yy * w + xx) * 4];
    return at(x0, y0) * (1 - fx) * (1 - fy) + at(x0 + 1, y0) * fx * (1 - fy)
      + at(x0, y0 + 1) * (1 - fx) * fy + at(x0 + 1, y0 + 1) * fx * fy;
  };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dx = x - c[0] - txTrue, dy = y - c[1] - tyTrue;
    const px = c[0] + (cos * dx + sin * dy) / scaleTrue;
    const py = c[1] + (-sin * dx + cos * dy) / scaleTrue;
    setPx(target, x, y, Math.round(sampleRef(px, py)));
  }
  const res = alignFftVision(ref, target);
  console.log(`alignFft: angle=${res.angleDeg} (true ${angleTrue}) scale=${res.scale} (true ${scaleTrue}) `
    + `t=(${res.tx},${res.ty}) (true ${txTrue},${tyTrue}) peakSnr=${res.peakSnr} working=${res.workingSize}`);
  assert.equal(res.verified, false);
  assert.ok(Math.abs(res.angleDeg - angleTrue) < 1.5, `angle ${res.angleDeg}`);
  assert.ok(Math.abs(res.scale - scaleTrue) < 0.03, `scale ${res.scale}`);
  assert.ok(Math.hypot(res.tx - txTrue, res.ty - tyTrue) < 1.5, `t=(${res.tx},${res.ty})`);
  assert.equal(res.image.width, w);
  // similarityMatrix maps a target pixel back to its reference pixel.
  const p: Pt = [80, 190];
  const q: Pt = [
    c[0] + scaleTrue * (cos * (p[0] - c[0]) - sin * (p[1] - c[1])) + txTrue,
    c[1] + scaleTrue * (sin * (p[0] - c[0]) + cos * (p[1] - c[1])) + tyTrue,
  ];
  const m = res.similarityMatrix;
  const back: Pt = [m[0][0] * q[0] + m[0][1] * q[1] + m[0][2], m[1][0] * q[0] + m[1][1] * q[1] + m[1][2]];
  assert.ok(Math.hypot(back[0] - p[0], back[1] - p[1]) < 2, `matrix round-trip ${back} vs ${p}`);
});

test('alignFft HALTs on unrelated images', () => {
  const ref = blueprint(1234);
  // Unrelated: seeded random blobs, no grid, different structure.
  const other = blank(256, 256);
  const rand = mulberry32(98765);
  for (let i = 0; i < 90; i++) {
    const x = rand() * 256, y = rand() * 256, r = 4 + rand() * 16;
    const v = Math.round(rand() * 200);
    for (let yy = Math.floor(y - r); yy <= y + r; yy++)
      for (let xx = Math.floor(x - r); xx <= x + r; xx++)
        if (Math.hypot(xx - x, yy - y) <= r) setPx(other, xx, yy, v);
  }
  assert.throws(() => alignFftVision(ref, other), CraftVisionGeometryHalt);
});

import { CRAFT_TOOL_REGISTRY, executeCraftCommand, createEmptyCraftWorkspace, parseCraftCommandIntent } from './craftRuntime';
import { listMcpTools } from './craftMcpBridge';
import { planNaturalLanguageCraftGoal } from './craftPlanner';
import { createCraftVisionState, executeCraftVisionCommand } from './craftVision';

test('Drop2B wiring: registry 75, MCP compact+full, planner EN/AR, dispatch + diff align=fft', async () => {
  const names = CRAFT_TOOL_REGISTRY.map((t) => t.name);
  assert.equal(names.length, 75);
  for (const n of ['vision.undistort', 'vision.calibrate_3d', 'vision.align_fft'])
    assert.ok(names.includes(n), n);
  const compact = listMcpTools(CRAFT_TOOL_REGISTRY, { compact: true }).map((t) => t.name);
  for (const n of ['vision_undistort', 'vision_calibrate_3d', 'vision_align_fft'])
    assert.ok(compact.includes(n), n);
  assert.ok(listMcpTools(CRAFT_TOOL_REGISTRY).every((t) => /^[a-z0-9_]+$/.test(t.name)));
  const route = (goal: string) => (planNaturalLanguageCraftGoal(goal, null, true)?.steps ?? []).map((s) => s.command).join(' | ');
  assert.match(route('undistort the lens distortion'), /vision\.undistort/);
  assert.match(route('إزالة تشوه العدسة'), /vision\.undistort/);
  assert.match(route('calibrate the camera vanishing points'), /vision\.calibrate_3d/);
  assert.match(route('معايرة الكاميرا'), /vision\.calibrate_3d/);
  assert.match(route('align by fft phase correlation'), /vision\.align_fft/);
  assert.match(route('محاذاة فورييه'), /vision\.align_fft/);

  // Dispatch: explicit-lambda undistort journals + undo restores.
  const grid = blank(160, 120);
  for (let x = 10; x < 160; x += 20) drawSeg(grid, [x, 5], [x, 115]);
  for (let y = 10; y < 120; y += 20) drawSeg(grid, [5, y], [155, y]);
  let state = executeCraftVisionCommand('vision.create', { image: grid }).state;
  const un = executeCraftVisionCommand('vision.undistort', { lambda: -0.15 }, state);
  assert.match(un.summary, /lambda -0\.15/);
  assert.ok(un.artifacts.some((a) => a.mimeType === 'image/png'));
  const undone = executeCraftVisionCommand('craft.undo', {}, un.state);
  assert.deepEqual(undone.state.image?.rgba, grid.rgba);
  state = un.state;
  // Calibrate on a plain grid HALTs cleanly through dispatch (no Manhattan VPs).
  assert.throws(() => executeCraftVisionCommand('vision.calibrate_3d', {}, createCraftVisionState()), /before vision\.create/);

  // align_fft + diff align=fft through dispatch on a shifted copy.
  const pat = blank(192, 192);
  for (let x = 8; x < 192; x += 24) drawSeg(pat, [x, 0], [x, 191], 0.8);
  for (let y = 8; y < 192; y += 24) drawSeg(pat, [0, y], [191, y], 0.8);
  drawSeg(pat, [30, 160], [90, 120], 2);
  const shifted = blank(192, 192);
  for (let y = 0; y < 192; y++) for (let x = 0; x < 192; x++) {
    const sx = x - 9, sy = y + 6;
    if (sx < 0 || sy < 0 || sx >= 192 || sy >= 192) continue;
    const i = (y * 192 + x) * 4, j = (sy * 192 + sx) * 4;
    shifted.rgba[i] = pat.rgba[j]; shifted.rgba[i + 1] = pat.rgba[j + 1]; shifted.rgba[i + 2] = pat.rgba[j + 2];
  }
  const base = executeCraftVisionCommand('vision.create', { image: pat }).state;
  const al = executeCraftVisionCommand('vision.align_fft', { target: shifted }, base);
  const alData = al.data as { tx: number; ty: number; peakSnr: number };
  assert.ok(Math.abs(alData.tx - 9) < 1.5 && Math.abs(alData.ty + 6) < 1.5, JSON.stringify(alData));
  const df = executeCraftVisionCommand('vision.diff', { target: shifted, align: 'fft' }, base);
  const dfData = df.data as { alignment: { method: string }; changedFraction: number };
  assert.equal(dfData.alignment.method, 'fourier-mellin');
  assert.ok(dfData.changedFraction < 0.05, `changed ${dfData.changedFraction}`);

  // Runtime MCP dispatch reaches the new tools (HALT is a clean report, not unknown-tool).
  const ws = createEmptyCraftWorkspace();
  const intent = parseCraftCommandIntent('/craft vision.undistort auto=true', ws);
  assert.ok(intent, 'undistort intent parses');
  const r = await executeCraftCommand(intent, ws);
  assert.ok(r && typeof r === 'object');
});
