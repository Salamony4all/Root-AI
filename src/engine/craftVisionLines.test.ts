import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectLines, quadFromLines, CraftVisionLinesHalt } from './craftVisionLines';
import { createCraftVisionState, executeCraftVisionCommand, imageFromRgba, type VisionImage } from './craftVision';
import { detectBorderQuad } from './craftVisionProjective';
import { CRAFT_TOOL_REGISTRY } from './craftRuntime';
import { planNaturalLanguageCraftGoal } from './craftPlanner';
import { listMcpTools } from './craftMcpBridge';

type RGB = [number, number, number];
function canvas(w: number, h: number, bg: RGB): { img: VisionImage; set: (x: number, y: number, c: RGB) => void } {
  const rgba = new Array(w * h * 4).fill(255);
  for (let i = 0; i < w * h; i++) { rgba[i * 4] = bg[0]; rgba[i * 4 + 1] = bg[1]; rgba[i * 4 + 2] = bg[2]; }
  const img = imageFromRgba(w, h, rgba);
  return {
    img,
    set: (x, y, c) => {
      const xi = Math.round(x), yi = Math.round(y);
      if (xi < 0 || yi < 0 || xi >= w || yi >= h) return;
      const i = (yi * w + xi) * 4;
      img.rgba[i] = c[0]; img.rgba[i + 1] = c[1]; img.rgba[i + 2] = c[2];
    },
  };
}
function drawLine(set: (x: number, y: number, c: RGB) => void, x1: number, y1: number, x2: number, y2: number, c: RGB, thick = 1) {
  const steps = Math.ceil(Math.hypot(x2 - x1, y2 - y1) * 2);
  for (let s = 0; s <= steps; s++) {
    const x = x1 + (x2 - x1) * s / steps, y = y1 + (y2 - y1) * s / steps;
    for (let oy = 0; oy < thick; oy++) for (let ox = 0; ox < thick; ox++) set(x + ox, y + oy, c);
  }
}
function fillQuad(set: (x: number, y: number, c: RGB) => void, w: number, h: number, quad: Array<[number, number]>, c: RGB) {
  const inside = (x: number, y: number) => {
    let sign = 0;
    for (let e = 0; e < 4; e++) {
      const [ax, ay] = quad[e], [bx, by] = quad[(e + 1) % 4];
      const cross = (bx - ax) * (y - ay) - (by - ay) * (x - ax);
      if (!sign) sign = Math.sign(cross);
      else if (Math.sign(cross) !== sign && cross !== 0) return false;
    }
    return true;
  };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (inside(x, y)) set(x, y, c);
}
const angDiff = (a: number, b: number) => { const d = Math.abs(a - b); return Math.min(d, 180 - d); };

test('smoke: EDLine+Hough recovers rotated lines under noise', () => {
  const { img, set } = canvas(220, 180, [235, 235, 235]);
  // Deterministic pseudo-noise (seeded LCG, no Math.random).
  let seed = 42;
  const rand = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  for (let i = 0; i < 220 * 180; i++) {
    const v = Math.round((rand() - 0.5) * 36);
    img.rgba[i * 4] += v; img.rgba[i * 4 + 1] += v; img.rgba[i * 4 + 2] += v;
  }
  drawLine(set, 20, 160, 200, 40, [20, 20, 20], 2);   // angle atan2(-120,180) -> 146.3 deg
  drawLine(set, 30, 20, 190, 20, [20, 20, 20], 2);    // horizontal
  drawLine(set, 200, 160, 200, 60, [20, 20, 20], 2);  // vertical
  const res = detectLines(img, { minLength: 40 });
  assert.equal(res.verified, false);
  assert.ok(res.edgePixels > 100, `edgePixels ${res.edgePixels}`);
  assert.ok(res.chains > 0 && res.houghPeaks > 0, `chains ${res.chains} peaks ${res.houghPeaks}`);
  const near = (deg: number, minLen: number) =>
    res.lines.some((s) => angDiff(s.angleDeg, deg) < 2.5 && s.length >= minLen);
  assert.ok(near(146.31, 150), `diagonal missing: ${JSON.stringify(res.lines.slice(0, 6))}`);
  assert.ok(near(0, 120), 'horizontal missing');
  assert.ok(near(90, 70), 'vertical missing');
  assert.ok(res.lines.every((s) => s.support > 0.4 && s.rmsPx < 1.6), 'validation metrics sane');
  assert.match(res.svg, /<svg/);
  // Deterministic: same input -> identical output.
  const again = detectLines(img, { minLength: 40 });
  assert.deepEqual(again.lines, res.lines);
});

test('smoke: isoluminant color border detected; quad from lines + rectify candidate', () => {
  // Red vs green with matched Rec.601 luminance (0.299*255=76.2,
  // 0.587*130=76.3): invisible to luminance Sobel/Otsu.
  const { img, set } = canvas(240, 200, [0, 130, 0]);
  const quad: Array<[number, number]> = [[45, 35], [200, 55], [185, 165], [35, 145]];
  fillQuad(set, 240, 200, quad, [255, 0, 0]);
  const res = detectLines(img, { minLength: 50 });
  assert.ok(res.count >= 4, `lines ${res.count}: ${JSON.stringify(res.lines.slice(0, 6))}`);
  const found = quadFromLines(res.lines, 240, 200);
  assert.ok(found, 'quadFromLines found quad');
  for (let i = 0; i < 4; i++) {
    const d = Math.hypot(found![i][0] - quad[i][0], found![i][1] - quad[i][1]);
    assert.ok(d < 6, `corner ${i} off by ${d.toFixed(1)}px: ${JSON.stringify(found)}`);
  }
  // Wired into auto-quad detection for vision.rectify.
  const auto = detectBorderQuad(img);
  for (let i = 0; i < 4; i++) {
    const d = Math.hypot(auto.quad[i][0] - quad[i][0], auto.quad[i][1] - quad[i][1]);
    assert.ok(d < 8, `auto quad corner ${i} off by ${d.toFixed(1)}px (${auto.method})`);
  }
});

test('smoke: vision.lines command, HALT on invalid args, registry/planner/MCP EN+AR', async () => {
  const { img, set } = canvas(160, 120, [240, 240, 240]);
  drawLine(set, 15, 100, 145, 25, [10, 10, 10], 2);
  drawLine(set, 15, 25, 145, 25, [10, 10, 10], 2);
  let state = createCraftVisionState();
  state = executeCraftVisionCommand('vision.create', { image: img }, state).state;
  const res = executeCraftVisionCommand('vision.lines', { minlength: 40 }, state);
  const data = res.data as { count: number; verified: boolean };
  assert.ok(data.count >= 2, `count ${data.count}`);
  assert.equal(data.verified, false);
  assert.ok(res.artifacts.some((a) => a.fileName.endsWith('.svg')), 'SVG overlay artifact');
  assert.ok(res.artifacts.some((a) => a.fileName.endsWith('.json')), 'JSON artifact');
  assert.throws(() => executeCraftVisionCommand('vision.lines', { minlength: 1 }, state), /minLength/);
  assert.throws(() => detectLines(img, { threshold: -5 }), CraftVisionLinesHalt);

  const names = CRAFT_TOOL_REGISTRY.map((t) => t.name);
  assert.ok(names.includes('vision.lines'), 'registry has vision.lines');
  assert.equal(names.length, 73);
  const mcp = listMcpTools(CRAFT_TOOL_REGISTRY, { compact: true }).map((t) => t.name);
  assert.ok(mcp.includes('vision_lines'), 'MCP compact has vision_lines');
  assert.ok(mcp.every((n) => /^[a-z0-9_]+$/.test(n)), 'MCP names snake_case');
  const planCmd = (goal: string) => (planNaturalLanguageCraftGoal(goal, null, true)?.steps ?? []).map((s) => s.command).join(' | ');
  assert.match(planCmd('detect lines in this image'), /vision\.lines/);
  assert.match(planCmd('اكتشف الخطوط في الصورة'), /vision\.lines/);
});

test('smoke: no near-duplicate lines across the 180/0 angle wrap', () => {
  const { img, set } = canvas(320, 240, [235, 235, 235]);
  drawLine(set, 20, 60, 300, 62, [15, 15, 15], 2);
  drawLine(set, 20, 150, 300, 148, [15, 15, 15], 2);
  drawLine(set, 60, 20, 62, 220, [15, 15, 15], 2);
  const { lines } = detectLines(img, { minLength: 60 });
  assert.ok(lines.length >= 3, `lines ${lines.length}`);
  for (let i = 0; i < lines.length; i++) for (let j = i + 1; j < lines.length; j++) {
    const a = lines[i], b = lines[j];
    let da = Math.abs(a.angleDeg - b.angleDeg) % 180;
    da = Math.min(da, 180 - da);
    const th = a.angleDeg * Math.PI / 180;
    const perp = Math.abs((((b.x1 + b.x2) / 2) - ((a.x1 + a.x2) / 2)) * -Math.sin(th)
      + (((b.y1 + b.y2) / 2) - ((a.y1 + a.y2) / 2)) * Math.cos(th));
    assert.ok(!(da < 2.5 && perp < 3), `duplicate pair ${JSON.stringify([a, b])}`);
  }
});
