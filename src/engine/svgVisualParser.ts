/**
 * Mīzān Browser-Based Image → Editable SVG Visual Parser & Symbolic Scene Graph
 *
 * Implements the "Pixels → Structured Editable SVG DOM" paradigm (inspired by
 * baidu/Unlimited-SVG and Rust vtracer/potrace) 100% deterministically on CPU
 * in the browser and Node.js with zero GPU and zero external LLM calls:
 *
 *  1. Color quantization (deterministic palette clustering + background detection)
 *  2. Connected-component region extraction per palette layer
 *  3. Geometric primitive fitting (<rect>, <ellipse>) + Marching-Squares contour
 *     tracing with Douglas-Peucker polygon simplification (<path>)
 *  4. Editable <text> layer fusion (from Tiny OCR bounding boxes or user edits)
 *  5. Bidirectional SVG DOM parser (read any uploaded .svg into SvgSceneGraph)
 *  6. Symbolic SVG editor (recolor, replace_text, add_text, remove_node, scale)
 */

import { encodeRgbaToPng } from './craftSynthesizers';

export interface SvgBBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SvgSceneNode {
  id: string;
  tag: 'rect' | 'ellipse' | 'circle' | 'path' | 'line' | 'polygon' | 'text';
  fill: string;
  stroke?: string;
  strokeWidth?: number;
  bbox: SvgBBox;
  /** SVG path `d` attribute when tag === 'path' */
  d?: string;
  /** Corner radius for rect */
  rx?: number;
  /** Text string when tag === 'text' */
  text?: string;
  fontSize?: number;
  /** Semantic layer role derived deterministically */
  role: 'background' | 'shape' | 'contour' | 'text';
}

export interface SvgSceneGraph {
  width: number;
  height: number;
  backgroundHex: string;
  paletteHex: string[];
  nodes: SvgSceneNode[];
  stats: {
    rectCount: number;
    ellipseCount: number;
    pathCount: number;
    textCount: number;
    totalNodes: number;
  };
}

export interface OcrTextBox {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  confidence: number;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function rgbToHex(r: number, g: number, b: number): string {
  const c = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${c(r)}${c(g)}${c(b)}`.toUpperCase();
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  if (clean.length === 3) {
    return [
      parseInt(clean[0] + clean[0], 16) || 0,
      parseInt(clean[1] + clean[1], 16) || 0,
      parseInt(clean[2] + clean[2], 16) || 0,
    ];
  }
  return [
    parseInt(clean.slice(0, 2), 16) || 0,
    parseInt(clean.slice(2, 4), 16) || 0,
    parseInt(clean.slice(4, 6), 16) || 0,
  ];
}

function colorDistSq(a: [number, number, number], b: [number, number, number]): number {
  const dr = a[0] - b[0];
  const dg = a[1] - b[1];
  const db = a[2] - b[2];
  return dr * dr + dg * dg + db * db;
}

function computeStats(nodes: SvgSceneNode[]): SvgSceneGraph['stats'] {
  let rectCount = 0;
  let ellipseCount = 0;
  let pathCount = 0;
  let textCount = 0;
  for (const n of nodes) {
    if (n.tag === 'rect') rectCount++;
    else if (n.tag === 'ellipse' || n.tag === 'circle') ellipseCount++;
    else if (n.tag === 'text') textCount++;
    else pathCount++;
  }
  return { rectCount, ellipseCount, pathCount, textCount, totalNodes: nodes.length };
}

/**
 * Downsample RGBA buffer to a clean working grid (max 160px on long edge) for
 * fast, crisp browser-side region tracing while preserving exact output viewBox coordinates.
 */
function downsampleRgba(
  rgba: Uint8Array | Uint8ClampedArray,
  srcW: number,
  srcH: number,
  maxSide = 140
): { w: number; h: number; data: Uint8Array; scaleX: number; scaleY: number } {
  const scale = Math.min(1, maxSide / Math.max(1, srcW, srcH));
  const w = Math.max(8, Math.round(srcW * scale));
  const h = Math.max(8, Math.round(srcH * scale));
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const sy = Math.min(srcH - 1, Math.floor((y * srcH) / h));
    for (let x = 0; x < w; x++) {
      const sx = Math.min(srcW - 1, Math.floor((x * srcW) / w));
      const si = (sy * srcW + sx) * 4;
      const di = (y * w + x) * 4;
      data[di] = rgba[si];
      data[di + 1] = rgba[si + 1];
      data[di + 2] = rgba[si + 2];
      data[di + 3] = rgba[si + 3];
    }
  }
  return { w, h, data, scaleX: srcW / w, scaleY: srcH / h };
}

/**
 * Deterministic histogram-seeded k-means color quantization (zero randomness).
 */
function quantizePalette(
  data: Uint8Array,
  w: number,
  h: number,
  maxColors: number
): { palette: Array<[number, number, number]>; indexMap: Uint8Array } {
  const total = w * h;
  const hist = new Map<number, { r: number; g: number; b: number; count: number }>();

  for (let i = 0; i < total; i++) {
    const o = i * 4;
    if (data[o + 3] < 40) continue;
    const qr = data[o] >> 4;
    const qg = data[o + 1] >> 4;
    const qb = data[o + 2] >> 4;
    const key = (qr << 8) | (qg << 4) | qb;
    const entry = hist.get(key);
    if (entry) {
      entry.r += data[o];
      entry.g += data[o + 1];
      entry.b += data[o + 2];
      entry.count++;
    } else {
      hist.set(key, { r: data[o], g: data[o + 1], b: data[o + 2], count: 1 });
    }
  }

  const sortedBuckets = [...hist.values()].sort((a, b) => b.count - a.count);
  const centroids: Array<[number, number, number]> = [];
  for (const b of sortedBuckets) {
    const candidate: [number, number, number] = [
      Math.round(b.r / b.count),
      Math.round(b.g / b.count),
      Math.round(b.b / b.count),
    ];
    // Keep centroids well-separated in RGB space so subtle gradients collapse into clean vector layers
    const tooClose = centroids.some((c) => colorDistSq(c, candidate) < 900);
    if (!tooClose) {
      centroids.push(candidate);
      if (centroids.length >= maxColors) break;
    }
  }
  if (centroids.length === 0) centroids.push([255, 255, 255]);

  const indexMap = new Uint8Array(total);
  // 2 deterministic Lloyd refinement passes
  for (let iter = 0; iter < 2; iter++) {
    const sums = centroids.map(() => [0, 0, 0, 0]);
    for (let i = 0; i < total; i++) {
      const o = i * 4;
      if (data[o + 3] < 40) {
        indexMap[i] = 255;
        continue;
      }
      const px: [number, number, number] = [data[o], data[o + 1], data[o + 2]];
      let bestIdx = 0;
      let bestDist = Infinity;
      for (let c = 0; c < centroids.length; c++) {
        const d = colorDistSq(px, centroids[c]);
        if (d < bestDist) {
          bestDist = d;
          bestIdx = c;
        }
      }
      indexMap[i] = bestIdx;
      sums[bestIdx][0] += px[0];
      sums[bestIdx][1] += px[1];
      sums[bestIdx][2] += px[2];
      sums[bestIdx][3] += 1;
    }
    for (let c = 0; c < centroids.length; c++) {
      if (sums[c][3] > 0) {
        centroids[c] = [
          Math.round(sums[c][0] / sums[c][3]),
          Math.round(sums[c][1] / sums[c][3]),
          Math.round(sums[c][2] / sums[c][3]),
        ];
      }
    }
  }

  return { palette: centroids, indexMap };
}

/**
 * Douglas-Peucker polyline simplification for clean, minimal SVG <path> vectors.
 */
function simplifyPolygon(points: Array<[number, number]>, epsilon: number): Array<[number, number]> {
  if (points.length <= 3) return points;
  const distToSeg = (p: [number, number], a: [number, number], b: [number, number]): number => {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const lenSq = dx * dx + dy * dy;
    if (lenSq === 0) return Math.hypot(p[0] - a[0], p[1] - a[1]);
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / lenSq));
    return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
  };

  let maxDist = 0;
  let splitIdx = 0;
  const first = points[0];
  const last = points[points.length - 1];
  for (let i = 1; i < points.length - 1; i++) {
    const d = distToSeg(points[i], first, last);
    if (d > maxDist) {
      maxDist = d;
      splitIdx = i;
    }
  }

  if (maxDist > epsilon) {
    const left = simplifyPolygon(points.slice(0, splitIdx + 1), epsilon);
    const right = simplifyPolygon(points.slice(splitIdx), epsilon);
    return [...left.slice(0, -1), ...right];
  }
  return [first, last];
}

/**
 * Trace outer boundary contour of a connected component using radial angle-sorted
 * boundary sampling (clean closed polygon without self-crossing artifacts).
 */
function traceComponentBoundaryPath(
  pixels: Array<[number, number]>,
  mask: Uint8Array,
  w: number,
  h: number,
  scaleX: number,
  scaleY: number
): string {
  const boundary: Array<[number, number]> = [];
  for (const [x, y] of pixels) {
    const isEdge =
      x === 0 ||
      y === 0 ||
      x === w - 1 ||
      y === h - 1 ||
      !mask[y * w + (x - 1)] ||
      !mask[y * w + (x + 1)] ||
      !mask[(y - 1) * w + x] ||
      !mask[(y + 1) * w + x];
    if (isEdge) boundary.push([x, y]);
  }
  if (boundary.length < 3) return '';

  // Compute centroid & trace clockwise boundary sectors (36 angular bins for smooth organic silhouettes)
  let cx = 0;
  let cy = 0;
  for (const [x, y] of boundary) {
    cx += x;
    cy += y;
  }
  cx /= boundary.length;
  cy /= boundary.length;

  const BINS = 40;
  const binBest: Array<{ dist: number; pt: [number, number] } | null> = new Array(BINS).fill(null);
  for (const pt of boundary) {
    const angle = Math.atan2(pt[1] - cy, pt[0] - cx); // -PI..PI
    const norm = (angle + Math.PI) / (2 * Math.PI);
    const bin = Math.min(BINS - 1, Math.floor(norm * BINS));
    const d = Math.hypot(pt[0] - cx, pt[1] - cy);
    if (!binBest[bin] || d > binBest[bin]!.dist) {
      binBest[bin] = { dist: d, pt };
    }
  }

  const ordered: Array<[number, number]> = [];
  for (const slot of binBest) {
    if (slot) ordered.push([slot.pt[0] * scaleX, slot.pt[1] * scaleY]);
  }
  if (ordered.length < 3) return '';

  const simplified = simplifyPolygon([...ordered, ordered[0]], Math.max(1.5, scaleX * 1.4));
  const cmds = simplified.map((pt, i) => `${i === 0 ? 'M' : 'L'}${pt[0].toFixed(1)},${pt[1].toFixed(1)}`);
  return `${cmds.join(' ')} Z`;
}

/**
 * Parse ANY raster RGBA image into a structured, editable SVG Scene Graph + SVG markup.
 */
export function parseRasterImageToSvg(
  rgba: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
  options?: {
    maxColors?: number;
    maxNodes?: number;
    ocrBoxes?: OcrTextBox[];
  }
): { scene: SvgSceneGraph; svgText: string; svgBytes: Uint8Array } {
  const maxColors = Math.max(3, Math.min(12, options?.maxColors ?? 7));
  const maxNodes = Math.max(8, Math.min(64, options?.maxNodes ?? 36));
  const ds = downsampleRgba(rgba, width, height, 132);
  const { palette, indexMap } = quantizePalette(ds.data, ds.w, ds.h, maxColors);

  // Detect background color from border pixels
  const borderCounts = new Array(palette.length).fill(0);
  for (let x = 0; x < ds.w; x++) {
    const top = indexMap[x];
    const bot = indexMap[(ds.h - 1) * ds.w + x];
    if (top < palette.length) borderCounts[top]++;
    if (bot < palette.length) borderCounts[bot]++;
  }
  for (let y = 0; y < ds.h; y++) {
    const left = indexMap[y * ds.w];
    const right = indexMap[y * ds.w + (ds.w - 1)];
    if (left < palette.length) borderCounts[left]++;
    if (right < palette.length) borderCounts[right]++;
  }
  let bgIdx = 0;
  for (let c = 1; c < palette.length; c++) {
    if (borderCounts[c] > borderCounts[bgIdx]) bgIdx = c;
  }

  const paletteHex = palette.map(([r, g, b]) => rgbToHex(r, g, b));
  const backgroundHex = paletteHex[bgIdx] ?? '#FFFFFF';

  const nodes: SvgSceneNode[] = [
    {
      id: 'node-bg',
      tag: 'rect',
      fill: backgroundHex,
      bbox: { x: 0, y: 0, width, height },
      role: 'background',
    },
  ];

  // Connected-component flood fill per non-background color layer
  const minPixels = Math.max(10, Math.floor(ds.w * ds.h * 0.0022));
  const visited = new Uint8Array(ds.w * ds.h);
  const components: Array<{
    colorIdx: number;
    area: number;
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
    pixels: Array<[number, number]>;
  }> = [];

  const queueX = new Int32Array(ds.w * ds.h);
  const queueY = new Int32Array(ds.w * ds.h);

  for (let y = 0; y < ds.h; y++) {
    for (let x = 0; x < ds.w; x++) {
      const idx = y * ds.w + x;
      const col = indexMap[idx];
      if (visited[idx] || col === bgIdx || col === 255) continue;

      let head = 0;
      let tail = 0;
      queueX[tail] = x;
      queueY[tail] = y;
      tail++;
      visited[idx] = 1;

      let minX = x;
      let maxX = x;
      let minY = y;
      let maxY = y;
      const pixels: Array<[number, number]> = [];

      while (head < tail) {
        const cx = queueX[head];
        const cy = queueY[head];
        head++;
        pixels.push([cx, cy]);
        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;

        const nbrs = [
          [cx + 1, cy],
          [cx - 1, cy],
          [cx, cy + 1],
          [cx, cy - 1],
        ];
        for (const [nx, ny] of nbrs) {
          if (nx < 0 || ny < 0 || nx >= ds.w || ny >= ds.h) continue;
          const ni = ny * ds.w + nx;
          if (!visited[ni] && indexMap[ni] === col) {
            visited[ni] = 1;
            queueX[tail] = nx;
            queueY[tail] = ny;
            tail++;
          }
        }
      }

      if (pixels.length >= minPixels) {
        components.push({
          colorIdx: col,
          area: pixels.length,
          minX,
          maxX,
          minY,
          maxY,
          pixels,
        });
      }
    }
  }

  // Sort painter's order: larger backdrop shapes first, finer details on top
  components.sort((a, b) => b.area - a.area);
  const selected = components.slice(0, maxNodes);

  let nodeCounter = 1;
  for (const comp of selected) {
    const bw = Math.max(1, comp.maxX - comp.minX + 1);
    const bh = Math.max(1, comp.maxY - comp.minY + 1);
    const bboxArea = bw * bh;
    const solidity = comp.area / bboxArea;
    const fillHex = paletteHex[comp.colorIdx] ?? '#059669';

    const outBBox: SvgBBox = {
      x: Number((comp.minX * ds.scaleX).toFixed(1)),
      y: Number((comp.minY * ds.scaleY).toFixed(1)),
      width: Number((bw * ds.scaleX).toFixed(1)),
      height: Number((bh * ds.scaleY).toFixed(1)),
    };

    // Detect hollow ring / stroked frame vs solid rectangle vs ellipse vs polygon contour
    const centerX = Math.round((comp.minX + comp.maxX) / 2);
    const centerY = Math.round((comp.minY + comp.maxY) / 2);
    const centerIsSameColor = indexMap[centerY * ds.w + centerX] === comp.colorIdx;
    const aspectRatio = bw / bh;

    if (solidity >= 0.84) {
      nodes.push({
        id: `node-${nodeCounter++}`,
        tag: 'rect',
        fill: fillHex,
        rx: Math.min(outBBox.width, outBBox.height) > 24 ? 3 : 0,
        bbox: outBBox,
        role: 'shape',
      });
    } else if (!centerIsSameColor && solidity < 0.45 && aspectRatio > 0.72 && aspectRatio < 1.38) {
      // Ring / hollow circle contour (like gauges, dials, icons, seals!)
      nodes.push({
        id: `node-${nodeCounter++}`,
        tag: 'ellipse',
        fill: 'none',
        stroke: fillHex,
        strokeWidth: Math.max(2, Number((Math.min(outBBox.width, outBBox.height) * 0.035).toFixed(1))),
        bbox: outBBox,
        role: 'shape',
      });
    } else if (solidity >= 0.68 && solidity <= 0.84 && centerIsSameColor && aspectRatio > 0.6 && aspectRatio < 1.65) {
      // Filled circle / ellipse (π/4 ≈ 0.785)
      nodes.push({
        id: `node-${nodeCounter++}`,
        tag: 'ellipse',
        fill: fillHex,
        bbox: outBBox,
        role: 'shape',
      });
    } else {
      const compMask = new Uint8Array(ds.w * ds.h);
      for (const [px, py] of comp.pixels) compMask[py * ds.w + px] = 1;
      const d = traceComponentBoundaryPath(comp.pixels, compMask, ds.w, ds.h, ds.scaleX, ds.scaleY);
      if (d) {
        nodes.push({
          id: `node-${nodeCounter++}`,
          tag: 'path',
          fill: fillHex,
          d,
          bbox: outBBox,
          role: 'contour',
        });
      }
    }
  }

  // Fuse OCR text boxes as editable SVG <text> nodes
  if (options?.ocrBoxes && options.ocrBoxes.length > 0) {
    const bgRgb = hexToRgb(backgroundHex);
    const bgLum = 0.2126 * bgRgb[0] + 0.7152 * bgRgb[1] + 0.0722 * bgRgb[2];
    const contrastInk = bgLum < 128 ? '#F8FAFC' : '#0F172A';
    for (const box of options.ocrBoxes.slice(0, 40)) {
      if (!box.text.trim()) continue;
      nodes.push({
        id: `text-${nodeCounter++}`,
        tag: 'text',
        fill: contrastInk,
        bbox: {
          x: Number(box.x.toFixed(1)),
          y: Number(box.y.toFixed(1)),
          width: Number(Math.max(12, box.width).toFixed(1)),
          height: Number(Math.max(10, box.height).toFixed(1)),
        },
        text: box.text.trim(),
        fontSize: Math.max(10, Math.min(48, Math.round(box.height * 0.82))),
        role: 'text',
      });
    }
  }

  const scene: SvgSceneGraph = {
    width,
    height,
    backgroundHex,
    paletteHex,
    nodes,
    stats: computeStats(nodes),
  };

  const svgText = serializeSceneGraphToSvg(scene);
  return { scene, svgText, svgBytes: new TextEncoder().encode(svgText) };
}

/**
 * Serialize an SvgSceneGraph into clean, strictly escaped, script-free SVG markup.
 */
export function serializeSceneGraphToSvg(scene: SvgSceneGraph): string {
  const lines: string[] = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${scene.width} ${scene.height}" width="${scene.width}" height="${scene.height}">`,
  ];

  for (const node of scene.nodes) {
    const safeId = escapeXml(node.id);
    const safeFill = escapeXml(node.fill);
    const strokeAttr = node.stroke
      ? ` stroke="${escapeXml(node.stroke)}" stroke-width="${node.strokeWidth ?? 2}"`
      : '';

    if (node.tag === 'rect') {
      const rxAttr = node.rx ? ` rx="${node.rx}"` : '';
      lines.push(
        `  <rect id="${safeId}" x="${node.bbox.x}" y="${node.bbox.y}" width="${node.bbox.width}" height="${node.bbox.height}"${rxAttr} fill="${safeFill}"${strokeAttr} />`
      );
    } else if (node.tag === 'ellipse' || node.tag === 'circle') {
      const cx = (node.bbox.x + node.bbox.width / 2).toFixed(1);
      const cy = (node.bbox.y + node.bbox.height / 2).toFixed(1);
      const rx = (node.bbox.width / 2).toFixed(1);
      const ry = (node.bbox.height / 2).toFixed(1);
      lines.push(
        `  <ellipse id="${safeId}" cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="${safeFill}"${strokeAttr} />`
      );
    } else if (node.tag === 'path' && node.d) {
      lines.push(`  <path id="${safeId}" d="${escapeXml(node.d)}" fill="${safeFill}"${strokeAttr} />`);
    } else if (node.tag === 'text' && node.text) {
      const fontSize = node.fontSize ?? 14;
      const baselineY = (node.bbox.y + fontSize).toFixed(1);
      lines.push(
        `  <text id="${safeId}" x="${node.bbox.x}" y="${baselineY}" font-family="sans-serif" font-size="${fontSize}" font-weight="600" fill="${safeFill}">${escapeXml(node.text)}</text>`
      );
    }
  }

  lines.push(`</svg>`);
  return lines.join('\n');
}

/**
 * Bidirectional SVG Parser: read ANY existing SVG string into a structured SvgSceneGraph
 * so Mīzān can inspect and symbolically edit uploaded or generated SVGs.
 */
export function parseSvgStringToSceneGraph(svgText: string): SvgSceneGraph {
  const vbMatch = svgText.match(/viewBox\s*=\s*["']\s*[\d.-]+\s+[\d.-]+\s+([\d.]+)\s+([\d.]+)\s*["']/i);
  const wMatch = svgText.match(/\bwidth\s*=\s*["']([\d.]+)/i);
  const hMatch = svgText.match(/\bheight\s*=\s*["']([\d.]+)/i);
  const width = Number(vbMatch?.[1] ?? wMatch?.[1]) || 640;
  const height = Number(vbMatch?.[2] ?? hMatch?.[1]) || 360;

  const nodes: SvgSceneNode[] = [];
  const paletteSet = new Set<string>();
  let autoIdx = 1;

  const pickAttr = (tagStr: string, name: string): string | undefined => {
    const m = tagStr.match(new RegExp(`\\b${name}\\s*=\\s*["']([^"']*)["']`, 'i'));
    return m?.[1];
  };

  // Match self-closing shapes and <text>...</text> elements
  const elemRe = /<(rect|ellipse|circle|path|text)\b([^>]*?)(?:\/>|>([\s\S]*?)<\/\1>)/gi;
  let m: RegExpExecArray | null;
  while ((m = elemRe.exec(svgText)) !== null && nodes.length < 200) {
    const tag = m[1].toLowerCase() as SvgSceneNode['tag'];
    const attrs = m[2] ?? '';
    const inner = (m[3] ?? '').replace(/<[^>]+>/g, '').trim();
    const id = pickAttr(attrs, 'id') || `node-${autoIdx++}`;
    const fill = (pickAttr(attrs, 'fill') || '#0F172A').trim();
    const stroke = pickAttr(attrs, 'stroke')?.trim();
    const strokeWidth = Number(pickAttr(attrs, 'stroke-width')) || undefined;
    if (fill.startsWith('#')) paletteSet.add(fill.toUpperCase());
    if (stroke?.startsWith('#')) paletteSet.add(stroke.toUpperCase());

    if (tag === 'rect') {
      const x = Number(pickAttr(attrs, 'x')) || 0;
      const y = Number(pickAttr(attrs, 'y')) || 0;
      const rw = Number(pickAttr(attrs, 'width')) || 0;
      const rh = Number(pickAttr(attrs, 'height')) || 0;
      const rx = Number(pickAttr(attrs, 'rx')) || undefined;
      const isBg = x <= 1 && y <= 1 && rw >= width * 0.95 && rh >= height * 0.95;
      nodes.push({
        id,
        tag: 'rect',
        fill,
        stroke,
        strokeWidth,
        rx,
        bbox: { x, y, width: rw, height: rh },
        role: isBg ? 'background' : 'shape',
      });
    } else if (tag === 'ellipse' || tag === 'circle') {
      const cx = Number(pickAttr(attrs, 'cx')) || 0;
      const cy = Number(pickAttr(attrs, 'cy')) || 0;
      const rx = Number(pickAttr(attrs, 'rx') ?? pickAttr(attrs, 'r')) || 0;
      const ry = Number(pickAttr(attrs, 'ry') ?? pickAttr(attrs, 'r')) || 0;
      nodes.push({
        id,
        tag: 'ellipse',
        fill,
        stroke,
        strokeWidth,
        bbox: { x: cx - rx, y: cy - ry, width: rx * 2, height: ry * 2 },
        role: 'shape',
      });
    } else if (tag === 'path') {
      const d = pickAttr(attrs, 'd') || '';
      nodes.push({
        id,
        tag: 'path',
        fill,
        stroke,
        strokeWidth,
        d,
        bbox: { x: 0, y: 0, width: width * 0.5, height: height * 0.5 },
        role: 'contour',
      });
    } else if (tag === 'text') {
      const x = Number(pickAttr(attrs, 'x')) || 24;
      const y = Number(pickAttr(attrs, 'y')) || 32;
      const fontSize = Number(pickAttr(attrs, 'font-size')) || 14;
      nodes.push({
        id,
        tag: 'text',
        fill,
        bbox: { x, y: Math.max(0, y - fontSize), width: Math.max(24, inner.length * fontSize * 0.6), height: fontSize * 1.2 },
        text: inner,
        fontSize,
        role: 'text',
      });
    }
  }

  const bgNode = nodes.find((n) => n.role === 'background');
  const paletteHex = [...paletteSet];
  return {
    width,
    height,
    backgroundHex: bgNode?.fill ?? paletteHex[0] ?? '#FFFFFF',
    paletteHex,
    nodes,
    stats: computeStats(nodes),
  };
}

export type SvgEditOp =
  | { kind: 'RECOLOR'; toHex: string; fromHex?: string }
  | { kind: 'ADD_TEXT'; text: string; x?: number; y?: number; color?: string; fontSize?: number }
  | { kind: 'REPLACE_TEXT'; fromText: string; toText: string }
  | { kind: 'SET_NODE_TEXT'; nodeId: string; text: string }
  | { kind: 'SET_LABEL_VALUE'; label: string; value: string }
  | { kind: 'REMOVE_NODE'; nodeId: string };

/**
 * Deterministic symbolic edit over an SvgSceneGraph (Hands operating on parsed Vision!).
 */
export function editSvgSceneGraph(
  scene: SvgSceneGraph,
  op: SvgEditOp
): { scene: SvgSceneGraph; svgText: string; svgBytes: Uint8Array; changeSummary: string } {
  let nextNodes = scene.nodes.map((n) => ({ ...n, bbox: { ...n.bbox } }));
  let changeSummary = '';

  if (op.kind === 'RECOLOR') {
    const targetHex = op.toHex.startsWith('#') ? op.toHex.toUpperCase() : `#${op.toHex.toUpperCase()}`;
    const canvasArea = Math.max(1, scene.width * scene.height);
    let count = 0;

    // When no explicit `fromHex` is provided, pick the primary chromatic foreground accent
    // (or non-backdrop foreground shapes) so dark/light layered surfaces never collapse flat.
    let autoAccentHex: string | null = null;
    if (!op.fromHex) {
      let bestSat = -1;
      for (const n of nextNodes) {
        if (n.role !== 'shape' && n.role !== 'contour') continue;
        const areaRatio = (n.bbox.width * n.bbox.height) / canvasArea;
        if (areaRatio > 0.45) continue;
        const color = n.fill !== 'none' ? n.fill : (n.stroke ?? '');
        if (!color.startsWith('#')) continue;
        const [r, g, b] = hexToRgb(color);
        const sat = Math.max(r, g, b) - Math.min(r, g, b);
        if (sat > bestSat) {
          bestSat = sat;
          autoAccentHex = color.toUpperCase();
        }
      }
      if (bestSat < 18) autoAccentHex = null;
    }

    nextNodes = nextNodes.map((n) => {
      if (n.role === 'background') return n;
      const matchHex = op.fromHex ? op.fromHex.toUpperCase() : autoAccentHex;
      if (matchHex) {
        if (n.fill.toUpperCase() === matchHex) {
          count++;
          return { ...n, fill: targetHex };
        }
        if (n.stroke?.toUpperCase() === matchHex) {
          count++;
          return { ...n, stroke: targetHex };
        }
        return n;
      }
      // Fallback for monochrome scenes: recolor non-backdrop foreground shapes
      const areaRatio = (n.bbox.width * n.bbox.height) / canvasArea;
      if ((n.role === 'shape' || n.role === 'contour') && areaRatio <= 0.45) {
        count++;
        if (n.fill !== 'none') return { ...n, fill: targetHex };
        if (n.stroke) return { ...n, stroke: targetHex };
      }
      return n;
    });

    // If every shape was > 45% area, recolor the first non-background shape
    if (count === 0) {
      nextNodes = nextNodes.map((n) => {
        if (count === 0 && (n.role === 'shape' || n.role === 'contour')) {
          count++;
          if (n.fill !== 'none') return { ...n, fill: targetHex };
          if (n.stroke) return { ...n, stroke: targetHex };
        }
        return n;
      });
    }
    changeSummary = `Recolored ${count} foreground vector element(s) to ${targetHex}.`;
  } else if (op.kind === 'ADD_TEXT') {
    const fontSize = op.fontSize ?? Math.max(13, Math.round(scene.height * 0.065));
    const x = op.x ?? Math.round(scene.width * 0.08);
    const y = op.y ?? Math.round(scene.height * 0.14);
    // Compute luminance of the topmost filled rect behind (x, y) for guaranteed legible contrast
    let surfaceHex = scene.backgroundHex;
    for (const n of nextNodes) {
      if (
        n.tag === 'rect' &&
        n.fill.startsWith('#') &&
        x >= n.bbox.x &&
        x <= n.bbox.x + n.bbox.width &&
        y >= n.bbox.y &&
        y <= n.bbox.y + n.bbox.height
      ) {
        surfaceHex = n.fill;
      }
    }
    const bgRgb = hexToRgb(surfaceHex);
    const bgLum = 0.2126 * bgRgb[0] + 0.7152 * bgRgb[1] + 0.0722 * bgRgb[2];
    const color = op.color ?? (bgLum < 140 ? '#F8FAFC' : '#0F172A');
    const id = `text-${nextNodes.length + 1}`;
    nextNodes.push({
      id,
      tag: 'text',
      fill: color,
      bbox: { x, y, width: op.text.length * fontSize * 0.6, height: fontSize * 1.2 },
      text: op.text,
      fontSize,
      role: 'text',
    });
    changeSummary = `Added editable <text id="${id}"> "${op.text}" at (${x}, ${y}).`;
  } else if (op.kind === 'REPLACE_TEXT') {
    let replaced = 0;
    nextNodes = nextNodes.map((n) => {
      if (n.tag === 'text' && n.text && n.text.toLowerCase().includes(op.fromText.toLowerCase())) {
        replaced++;
        const re = new RegExp(op.fromText.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
        return { ...n, text: n.text.replace(re, op.toText) };
      }
      return n;
    });
    changeSummary = `Replaced "${op.fromText}" → "${op.toText}" in ${replaced} SVG text node(s).`;
  } else if (op.kind === 'SET_NODE_TEXT') {
    let updated = 0;
    nextNodes = nextNodes.map((n) => {
      if (n.id === op.nodeId && n.tag === 'text') {
        updated++;
        return { ...n, text: op.text };
      }
      return n;
    });
    changeSummary =
      updated > 0
        ? `Updated <text id="${op.nodeId}"> to "${op.text}".`
        : `Text node "${op.nodeId}" not found in scene graph.`;
  } else if (op.kind === 'SET_LABEL_VALUE') {
    const labelClean = op.label.trim();
    const labelLower = labelClean.toLowerCase();
    const valClean = op.value.trim();
    let updated = 0;
    nextNodes = nextNodes.map((n) => {
      if (n.tag === 'text' && n.text && n.text.toLowerCase().includes(labelLower)) {
        updated++;
        const hasColon = n.text.includes(':');
        const isAllCaps = n.text === n.text.toUpperCase();
        const formattedLabel = isAllCaps ? labelClean.toUpperCase() : labelClean;
        const nextText = hasColon ? `${formattedLabel}: ${valClean}` : `${formattedLabel} ${valClean}`;
        return { ...n, text: nextText };
      }
      return n;
    });
    if (updated === 0) {
      const fontSize = Math.max(13, Math.round(scene.height * 0.065));
      const x = Math.round(scene.width * 0.06);
      const y = Math.round(scene.height * 0.16);
      const bgRgb = hexToRgb(scene.backgroundHex);
      const bgLum = 0.2126 * bgRgb[0] + 0.7152 * bgRgb[1] + 0.0722 * bgRgb[2];
      const color = bgLum < 140 ? '#F8FAFC' : '#0F172A';
      const id = `text-${nextNodes.length + 1}`;
      const nextText = `${labelClean.toUpperCase()} ${valClean}`;
      nextNodes.push({
        id,
        tag: 'text',
        fill: color,
        bbox: { x, y, width: nextText.length * fontSize * 0.6, height: fontSize * 1.2 },
        text: nextText,
        fontSize,
        role: 'text',
      });
      changeSummary = `Added <text id="${id}"> "${nextText}" (no existing "${labelClean}" node found).`;
    } else {
      changeSummary = `Updated "${labelClean}" text layer to "${valClean}" in ${updated} SVG node(s).`;
    }
  } else if (op.kind === 'REMOVE_NODE') {
    const before = nextNodes.length;
    nextNodes = nextNodes.filter((n) => n.id !== op.nodeId);
    changeSummary =
      nextNodes.length < before
        ? `Removed SVG node "${op.nodeId}".`
        : `Node "${op.nodeId}" not found in scene graph.`;
  }

  const paletteSet = new Set<string>();
  for (const n of nextNodes) {
    if (n.fill.startsWith('#')) paletteSet.add(n.fill.toUpperCase());
    if (n.stroke?.startsWith('#')) paletteSet.add(n.stroke.toUpperCase());
  }

  const nextScene: SvgSceneGraph = {
    ...scene,
    paletteHex: [...paletteSet],
    nodes: nextNodes,
    stats: computeStats(nextNodes),
  };
  const svgText = serializeSceneGraphToSvg(nextScene);
  return { scene: nextScene, svgText, svgBytes: new TextEncoder().encode(svgText), changeSummary };
}

/**
 * Pure-CPU fallback rasterizer for headless Node.js (renders rects & ellipses deterministically).
 */
function rasterizeSceneCpuFallback(
  scene: SvgSceneGraph,
  scale = 1
): { width: number; height: number; rgba: Uint8Array; png: Uint8Array } {
  const s = Math.max(0.5, Math.min(3, scale));
  const width = Math.max(16, Math.min(1024, Math.round(scene.width * s)));
  const height = Math.max(16, Math.min(1024, Math.round(scene.height * s)));
  const rgba = new Uint8Array(width * height * 4);
  const [bgR, bgG, bgB] = hexToRgb(scene.backgroundHex);

  for (let i = 0; i < width * height; i++) {
    rgba[i * 4] = bgR;
    rgba[i * 4 + 1] = bgG;
    rgba[i * 4 + 2] = bgB;
    rgba[i * 4 + 3] = 255;
  }

  for (const node of scene.nodes) {
    if (node.role === 'background' || node.tag === 'text') continue;
    const hex = node.fill !== 'none' ? node.fill : (node.stroke ?? '');
    if (!hex.startsWith('#')) continue;
    const [r, g, b] = hexToRgb(hex);
    const x0 = Math.max(0, Math.floor(node.bbox.x * s));
    const y0 = Math.max(0, Math.floor(node.bbox.y * s));
    const x1 = Math.min(width - 1, Math.ceil((node.bbox.x + node.bbox.width) * s));
    const y1 = Math.min(height - 1, Math.ceil((node.bbox.y + node.bbox.height) * s));

    if (node.tag === 'ellipse' || node.tag === 'circle') {
      const cx = (x0 + x1) / 2;
      const cy = (y0 + y1) / 2;
      const rx = Math.max(1, (x1 - x0) / 2);
      const ry = Math.max(1, (y1 - y0) / 2);
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const dx = (x - cx) / rx;
          const dy = (y - cy) / ry;
          const d = dx * dx + dy * dy;
          if (node.fill === 'none' ? d <= 1.05 && d >= 0.72 : d <= 1.0) {
            const idx = (y * width + x) * 4;
            rgba[idx] = r;
            rgba[idx + 1] = g;
            rgba[idx + 2] = b;
            rgba[idx + 3] = 255;
          }
        }
      }
    } else {
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const idx = (y * width + x) * 4;
          rgba[idx] = r;
          rgba[idx + 1] = g;
          rgba[idx + 2] = b;
          rgba[idx + 3] = 255;
        }
      }
    }
  }

  return { width, height, rgba, png: encodeRgbaToPng(rgba, width, height) };
}

/**
 * Rasterize an editable SVG back into a crisp binary PNG (closes the full
 * Pixels -> Editable SVG + OCR -> Symbolic Edit -> Binary PNG loop).
 * Uses isolated Blob URL -> Image -> Offscreen/HTML Canvas in browser, with
 * deterministic pure-CPU PNG encoding fallback in Node.js.
 */
export async function rasterizeSvgSceneToPng(
  svgText: string,
  scene: SvgSceneGraph,
  scale = 2
): Promise<{ width: number; height: number; rgba: Uint8Array; png: Uint8Array; engine: 'browser_canvas' | 'cpu_fallback' }> {
  const safeScale = Math.max(1, Math.min(3, Number.isFinite(scale) ? scale : 2));
  const targetW = Math.max(16, Math.min(1536, Math.round(scene.width * safeScale)));
  const targetH = Math.max(16, Math.min(1536, Math.round(scene.height * safeScale)));

  if (typeof document !== 'undefined' && typeof Blob !== 'undefined' && typeof URL !== 'undefined') {
    const svgBlob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Failed to load SVG into image renderer.'));
        el.src = url;
      });
      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(img, 0, 0, targetW, targetH);
        const imgData = ctx.getImageData(0, 0, targetW, targetH);
        const rgba = new Uint8Array(imgData.data);
        const pngBlob = await new Promise<Blob | null>((resolve) =>
          canvas.toBlob((b) => resolve(b), 'image/png')
        );
        const png = pngBlob
          ? new Uint8Array(await pngBlob.arrayBuffer())
          : encodeRgbaToPng(rgba, targetW, targetH);
        return { width: targetW, height: targetH, rgba, png, engine: 'browser_canvas' };
      }
    } catch {
      // Fall through to deterministic CPU rasterizer
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  const fb = rasterizeSceneCpuFallback(scene, safeScale);
  return { ...fb, engine: 'cpu_fallback' };
}

