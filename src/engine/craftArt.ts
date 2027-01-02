/**
 * ArtCraft core — parametric Visual / Motion / CAD documents.
 *
 * Real IRs, real edits, real renderers (SVG, PNG raster, PDF 1.4 vector,
 * animated SMIL SVG, Lottie JSON, APNG, ASCII DXF, dimensioned SVG), exact
 * BigInt rational geometry via craftGeom, deterministic undo/redo via
 * craftJournal. Text/visual only — no audio anywhere in this module.
 *
 * Everything is parametric from the input spec/args: no fixed demo scene, no
 * demo palette. Shapes, numbers, colors and text come from the caller; the
 * only defaults are structural (e.g. opacity 1, fill black when unspecified,
 * artboard size taken from the spec or derived from node extents).
 * All IR quantities are exact rational strings, so state is JSON-serializable.
 * Renderers are synchronous and return bytes plus a check report
 * {verified:false, checks:[...]} — proof.sha256Hex is async (WebCrypto), so
 * no synchronous sha256 is claimed here. The engine derives; Mohamed verifies.
 */
import {
  RatStr, RatInput, Point, Box, LengthUnit, PathSegment,
  add, sub, mul, div, cmp, neg, absR, minR, maxR, clampR, rstr, rnum,
  decimalString, isNegative, isZero, box as makeBox, boxRight, boxBottom,
  boxCenter, pointsBBox, pathBBox, flattenPath, convertLength, parseLengthUnit,
  boxesOverlap, overlapArea, isClippedBy, boxSeparation, parseEasing,
  easingToString, evalEasing, interpolateR, frameAtTime, durationFrames,
  isStrictlyMonotonic, ExactHalt,
} from './craftGeom';
import {
  Journal, createJournal, journalBegin, journalPreview, journalCommit,
  journalUndo, journalRedo, journalHistory, diffSummary,
} from './craftJournal';
import { crc32, encodeRgbaToPng } from './craftSynthesizers';
import { shapeArabicForPdf } from './craftPdfDeep';

export class CraftArtHalt extends Error {
  readonly halt = true;
  constructor(message: string) { super(message); this.name = 'CraftArtHalt'; }
}
const halt: (m: string) => never = (m) => { throw new CraftArtHalt(`${m} (HALT)`); };

// ------------------------------------------------------------------ IR types
export type NodeKind = 'rect' | 'circle' | 'ellipse' | 'polygon' | 'path' | 'line' | 'group' | 'text';
export interface VisualNode {
  id: string;
  kind: NodeKind;
  name?: string;
  layer?: string;
  x: RatStr; y: RatStr; w: RatStr; h: RatStr;
  rotation: RatStr; // degrees, exact rational; renderers convert at the boundary
  opacity: RatStr;  // 0..1
  fill: string;     // #rrggbb / #rrggbbaa / named / 'none'
  stroke: string;
  strokeWidth: RatStr;
  text?: string;
  fontSize?: RatStr;
  direction?: 'rtl' | 'ltr';
  points?: Point[];          // polygon / line, absolute artboard coords
  segments?: PathSegment[];  // path
  children?: VisualNode[];   // group
}
export interface LayoutConstraint {
  id: string;
  kind: 'align' | 'distribute' | 'margin' | 'grid' | 'attach';
  nodeIds: string[];
  edge?: 'left' | 'right' | 'top' | 'bottom' | 'centerX' | 'centerY';
  axis?: 'x' | 'y';
  margin?: RatStr;
  gap?: RatStr;
  columns?: number;
  targetId?: string; // attach target, or 'artboard' for align
  side?: 'left' | 'right' | 'top' | 'bottom';
}
export interface VisualIR {
  kind: 'visual';
  artboard: { w: RatStr; h: RatStr; unit: LengthUnit; background?: string };
  nodes: VisualNode[];
  constraints: LayoutConstraint[];
}
export interface KeyframeProps {
  x?: RatStr; y?: RatStr; scale?: RatStr; rotation?: RatStr; opacity?: RatStr; fill?: string;
}
export interface MotionKeyframe { time: RatStr; props: KeyframeProps; easing: string }
export interface MotionLayer {
  id: string;
  name?: string;
  node: VisualNode;
  clip: { start: RatStr; duration: RatStr };
  keyframes: MotionKeyframe[];
}
export interface MotionIR {
  kind: 'motion';
  w: RatStr; h: RatStr; unit: LengthUnit; background?: string;
  fps: RatStr; duration: RatStr; // seconds, exact
  layers: MotionLayer[];
}
export type CadEntityKind = 'rect' | 'circle' | 'ellipse' | 'line' | 'polygon' | 'point' | 'text';
export interface CadEntity {
  id: string;
  kind: CadEntityKind;
  layer: string;
  x: RatStr; y: RatStr; w: RatStr; h: RatStr;
  points?: Point[];
  label?: string;
}
export interface CadDimension {
  id: string;
  entityId: string;
  axis: 'width' | 'height' | 'radius' | 'diameter' | 'distance';
  value: RatStr;      // nominal, in drawing unit
  tolerance: RatStr;  // ± allowed deviation
  otherEntityId?: string; // for distance
}
export interface CadIR {
  kind: 'cad';
  unit: 'mm' | 'cm';
  width: RatStr; height: RatStr;
  entities: CadEntity[];
  dimensions: CadDimension[];
  clearance: RatStr;  // minimum pairwise bbox separation, drawing unit
  tolerance: RatStr;  // default dimension tolerance
}
export interface CraftDoc { visual: VisualIR | null; motion: MotionIR | null; cad: CadIR | null }
export interface CraftArtState extends CraftDoc { journal: Journal<CraftDoc> }
export interface Artifact { fileName: string; mimeType: string; bytes: Uint8Array }
export interface CheckItem { name: string; ok: boolean; detail: string }
export interface CraftReport {
  verified: false;
  ok: boolean;
  checks: CheckItem[];
  overlaps: { a: string; b: string; area: RatStr }[];
  clipped: string[];
  errors: string[];
  warnings: string[];
  [extra: string]: unknown;
}
export interface CraftArtResult {
  state: CraftArtState;
  artifacts: Artifact[];
  report: CraftReport;
  summary: string;
  data?: unknown;
}
export function createCraftArtState(): CraftArtState {
  const doc: CraftDoc = { visual: null, motion: null, cad: null };
  return { ...doc, journal: createJournal(doc) };
}
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const emptyReport = (): CraftReport => ({
  verified: false, ok: true, checks: [], overlaps: [], clipped: [], errors: [], warnings: [],
});

// ------------------------------------------------------------------ colors
const NAMED_COLORS: Record<string, [number, number, number, number]> = {
  black: [0, 0, 0, 255], white: [255, 255, 255, 255], red: [255, 0, 0, 255],
  green: [0, 128, 0, 255], blue: [0, 0, 255, 255], yellow: [255, 255, 0, 255],
  orange: [255, 165, 0, 255], purple: [128, 0, 128, 255], pink: [255, 192, 203, 255],
  gray: [128, 128, 128, 255], grey: [128, 128, 128, 255], brown: [165, 42, 42, 255],
  cyan: [0, 255, 255, 255], magenta: [255, 0, 255, 255], transparent: [0, 0, 0, 0],
  'أسود': [0, 0, 0, 255], 'أبيض': [255, 255, 255, 255], 'أحمر': [255, 0, 0, 255],
  'أخضر': [0, 128, 0, 255], 'أزرق': [0, 0, 255, 255], 'أصفر': [255, 255, 0, 255],
};
export interface Rgba { r: number; g: number; b: number; a: number }
export function parseColor(raw: string): Rgba | null {
  const s = raw.trim().toLowerCase();
  if (s === 'none') return null;
  if (NAMED_COLORS[s]) { const [r, g, b, a] = NAMED_COLORS[s]; return { r, g, b, a }; }
  const hex = s.match(/^#([0-9a-f]{3,8})$/);
  if (hex) {
    const h = hex[1];
    if (h.length === 3) return { r: parseInt(h[0] + h[0], 16), g: parseInt(h[1] + h[1], 16), b: parseInt(h[2] + h[2], 16), a: 255 };
    if (h.length === 6) return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16), a: 255 };
    if (h.length === 8) return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16), a: parseInt(h.slice(6, 8), 16) };
  }
  const rgb = s.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)$/);
  if (rgb) return { r: +rgb[1], g: +rgb[2], b: +rgb[3], a: rgb[4] === undefined ? 255 : Math.round(parseFloat(rgb[4]) * 255) };
  return halt(`unknown color "${raw}"`);
}
export const colorToHex = (c: Rgba): string =>
  '#' + [c.r, c.g, c.b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
export function interpolateColor(from: string, to: string, t: RatInput): string {
  const a = parseColor(from) ?? { r: 0, g: 0, b: 0, a: 0 };
  const b = parseColor(to) ?? { r: 0, g: 0, b: 0, a: 0 };
  const mix = (u: number, v: number) => Math.round(rnum(interpolateR(u, v, 'linear', t)));
  return colorToHex({ r: mix(a.r, b.r), g: mix(a.g, b.g), b: mix(a.b, b.b), a: 255 });
}

// ------------------------------------------------------------------ spec parsing (EN/AR declarative)
const SHAPE_WORDS: Record<string, NodeKind> = {
  rect: 'rect', rectangle: 'rect', 'مستطيل': 'rect',
  circle: 'circle', 'دائرة': 'circle',
  ellipse: 'ellipse', oval: 'ellipse', 'بيضاوي': 'ellipse', 'إهليلج': 'ellipse', 'قطع ناقص': 'ellipse',
  polygon: 'polygon', 'مضلع': 'polygon',
  path: 'path', 'مسار': 'path',
  line: 'line', 'خط': 'line',
  group: 'group', 'مجموعة': 'group',
  text: 'text', 'نص': 'text',
};
const KEY_ALIASES: Record<string, string> = {
  width: 'w', 'عرض': 'w', 'العرض': 'w', height: 'h', 'ارتفاع': 'h', 'الارتفاع': 'h',
  radius: 'r', 'نصف القطر': 'r', 'قطر': 'diameter',
  fill: 'fill', color: 'fill', 'لون': 'fill', 'اللون': 'fill', 'تعبئة': 'fill',
  stroke: 'stroke', 'حد': 'stroke', 'إطار': 'stroke',
  'stroke-width': 'strokeWidth', strokewidth: 'strokeWidth',
  opacity: 'opacity', 'شفافية': 'opacity',
  rotation: 'rotation', rotate: 'rotation', angle: 'rotation', 'دوران': 'rotation', 'زاوية': 'rotation',
  'font-size': 'fontSize', fontsize: 'fontSize', size: 'fontSize', 'حجم الخط': 'fontSize',
  name: 'name', 'اسم': 'name', layer: 'layer', 'طبقة': 'layer',
  unit: 'unit', 'وحدة': 'unit', background: 'background', bg: 'background', 'خلفية': 'background',
  direction: 'direction', dir: 'direction', 'اتجاه': 'direction',
  points: 'points', 'نقاط': 'points', d: 'd', duration: 'duration', 'مدة': 'duration',
  start: 'start', 'بداية': 'start', time: 'time', 'وقت': 'time', fps: 'fps',
  easing: 'easing', 'تسارع': 'easing', scale: 'scale', 'مقياس': 'scale',
  clearance: 'clearance', 'خلوص': 'clearance', tolerance: 'tolerance', 'سماحية': 'tolerance',
  axis: 'axis', 'محور': 'axis', value: 'value', 'قيمة': 'value', entity: 'entity',
  children: 'children', label: 'label', 'عنوان': 'label',
};
interface Segment { word: string; kv: Record<string, string>; bare: string }
function splitSegments(spec: string): Segment[] {
  const parts = spec.split(/[;\n]+/).map((s) => s.trim()).filter(Boolean);
  return parts.map((part) => {
    const kv: Record<string, string> = {};
    const rest = part.replace(/([^\s=]+)\s*=\s*("[^"]*"|'[^']*'|[^\s]+)/g, (_m, k: string, v: string) => {
      const key = KEY_ALIASES[k.toLowerCase()] ?? KEY_ALIASES[k] ?? k;
      kv[key] = v.replace(/^["']|["']$/g, '');
      return ' ';
    });
    const words = rest.trim().split(/\s+/).filter(Boolean);
    return { word: (words[0] ?? '').toLowerCase(), kv, bare: words.slice(1).join(' ') };
  });
}
const num = (kv: Record<string, string>, key: string, fallback?: string): RatStr => {
  const v = kv[key];
  if (v === undefined) {
    if (fallback !== undefined) return rstr(fallback);
    return halt(`missing required ${key}= in spec segment`);
  }
  try { return rstr(v); } catch { return halt(`bad number ${key}=${v}`); }
};
const hasArabic = (s: string): boolean => /[\u0600-\u06FF]/.test(s);
let autoIdCounter = 0;
const autoId = (prefix: string, kv: Record<string, string>): string =>
  kv.id ?? `${prefix}${++autoIdCounter}`;

export function parsePathData(d: string): PathSegment[] {
  const tokens = d.match(/[MLCQZmlcqz]|-?\d+(?:\.\d+)?(?:\/\d+)?/g) ?? [];
  const segs: PathSegment[] = [];
  let i = 0; let cmd = '';
  const take = (): RatStr => {
    if (i >= tokens.length) halt(`path data truncated: ${d}`);
    return rstr(tokens[i++]);
  };
  const pt = (): Point => ({ x: take(), y: take() });
  while (i < tokens.length) {
    if (/^[MLCQZmlcqz]$/.test(tokens[i])) cmd = tokens[i++].toUpperCase();
    if (cmd === 'Z') { segs.push({ kind: 'Z' }); cmd = ''; }
    else if (cmd === 'M' || cmd === 'L') { segs.push({ kind: cmd, to: pt() }); if (cmd === 'M') cmd = 'L'; }
    else if (cmd === 'C') segs.push({ kind: 'C', c1: pt(), c2: pt(), to: pt() });
    else if (cmd === 'Q') segs.push({ kind: 'Q', c: pt(), to: pt() });
    else halt(`bad path data: ${d}`);
  }
  if (!segs.length) halt('empty path data');
  return segs;
}
function parsePoints(raw: string): Point[] {
  const pts = raw.split(/[:|]/).map((p) => {
    const [x, y] = p.split(',');
    if (x === undefined || y === undefined) halt(`bad point "${p}" (want x,y:x,y)`);
    return { x: rstr(x), y: rstr(y) };
  });
  if (!pts.length) halt('empty points=');
  return pts;
}
function nodeFromSegment(kind: NodeKind, kv: Record<string, string>, bare: string, layer?: string): VisualNode {
  const text = kv.text ?? (kind === 'text' ? bare : undefined);
  let x = num(kv, 'x', '0'), y = num(kv, 'y', '0');
  let w = kv.w !== undefined ? num(kv, 'w') : undefined;
  let h = kv.h !== undefined ? num(kv, 'h') : undefined;
  let points: Point[] | undefined;
  let segments: PathSegment[] | undefined;
  if (kind === 'circle') {
    const r = kv.r !== undefined ? num(kv, 'r') : kv.diameter !== undefined ? div(num(kv, 'diameter'), 2)
      : w !== undefined ? div(w, 2) : halt('circle needs r= (or diameter=/w=)');
    // x,y name the center when cx/cy given, else the bbox corner.
    if (kv.cx !== undefined) x = sub(num(kv, 'cx'), r);
    if (kv.cy !== undefined) y = sub(num(kv, 'cy'), r);
    w = mul(r, 2); h = mul(r, 2);
  }
  if (kind === 'polygon' || kind === 'line') {
    if (kv.points) points = parsePoints(kv.points);
    else if (kv.x2 !== undefined) points = [{ x, y }, { x: num(kv, 'x2'), y: num(kv, 'y2', y) }];
    else halt(`${kind} needs points=x,y:x,y`);
    const bb = pointsBBox(points!);
    x = bb.x; y = bb.y; w = bb.w; h = bb.h;
  }
  if (kind === 'path') {
    if (!kv.d) halt('path needs d="M x y L x y Z"');
    segments = parsePathData(kv.d);
    const bb = pathBBox(segments);
    x = bb.x; y = bb.y; w = bb.w; h = bb.h;
  }
  if (kind === 'text') {
    if (!text) halt('text node needs text="…"');
    const fs = kv.fontSize !== undefined ? num(kv, 'fontSize') : '16';
    w = w ?? mul(fs, div(String([...text].length), 2)); // estimate; caller can set w=
    h = h ?? mul(fs, '6/5');
  }
  if (kind === 'group') { w = w ?? '0'; h = h ?? '0'; } // bbox derived from children
  if (w === undefined || h === undefined) halt(`${kind} needs w= and h=`);
  if (isNegative(w) || isNegative(h)) halt(`${kind} has negative size`);
  const fill = kv.fill ?? (kind === 'line' || kind === 'path' ? 'none' : '#000000');
  parseColor(fill);
  const stroke = kv.stroke ?? 'none';
  parseColor(stroke);
  return {
    id: autoId(kind, kv), kind, name: kv.name, layer: kv.layer ?? layer,
    x, y, w, h,
    rotation: kv.rotation !== undefined ? num(kv, 'rotation') : '0',
    opacity: kv.opacity !== undefined ? clampR(num(kv, 'opacity'), 0, 1) : '1',
    fill, stroke,
    strokeWidth: kv.strokeWidth !== undefined ? num(kv, 'strokeWidth') : '1',
    text: kind === 'text' ? text : undefined,
    fontSize: kind === 'text' ? (kv.fontSize !== undefined ? num(kv, 'fontSize') : '16') : undefined,
    direction: kind === 'text'
      ? ((kv.direction === 'rtl' || kv.direction === 'ltr') ? kv.direction : hasArabic(text ?? '') ? 'rtl' : 'ltr')
      : undefined,
    points, segments, children: kind === 'group' ? [] : undefined,
  };
}
const isArtboardWord = (w: string) => ['artboard', 'canvas', 'لوحة', 'رسم', 'drawing', 'motion', 'حركة', ''].includes(w);

/** Parse an EN/AR declarative visual spec. Empty/shapeless spec HALTs. */
export function parseVisualSpec(spec: string): VisualIR {
  if (!spec?.trim()) halt('empty visual spec');
  autoIdCounter = 0;
  let artW: RatStr | undefined, artH: RatStr | undefined;
  let unit: LengthUnit = 'px'; let background: string | undefined;
  const nodes: VisualNode[] = [];
  const groups: { node: VisualNode; childIds: string[] }[] = [];
  let currentLayer: string | undefined;
  for (const seg of splitSegments(spec)) {
    const kind = SHAPE_WORDS[seg.word];
    if (seg.word === 'layer' || seg.word === 'طبقة') {
      currentLayer = seg.kv.name ?? seg.bare ?? seg.kv.layer;
      if (!currentLayer) halt('layer segment needs name=');
      continue;
    }
    if (!kind && isArtboardWord(seg.word)) {
      if (seg.kv.w !== undefined) artW = num(seg.kv, 'w');
      if (seg.kv.h !== undefined) artH = num(seg.kv, 'h');
      if (seg.kv.unit) unit = parseLengthUnit(seg.kv.unit);
      if (seg.kv.background) { background = seg.kv.background; parseColor(background); }
      continue;
    }
    if (!kind) halt(`unknown visual spec word "${seg.word}"`);
    const node = nodeFromSegment(kind, seg.kv, seg.bare, currentLayer);
    if (kind === 'group' && seg.kv.children) groups.push({ node, childIds: seg.kv.children.split(',') });
    nodes.push(node);
  }
  if (!nodes.length) halt('visual spec contains no shapes');
  for (const g of groups) {
    g.node.children = g.childIds.map((id) => {
      const idx = nodes.findIndex((n) => n.id === id);
      if (idx < 0) halt(`group ${g.node.id} references unknown child ${id}`);
      return nodes.splice(idx, 1)[0];
    });
    if (g.node.children.length) {
      const bb = pointsBBox(g.node.children.flatMap((c) => [
        { x: c.x, y: c.y }, { x: add(c.x, c.w), y: add(c.y, c.h) }]));
      Object.assign(g.node, { x: bb.x, y: bb.y, w: bb.w, h: bb.h });
    }
  }
  // Artboard size from spec, else derived from node extents (parametric).
  const ext = pointsBBox(nodes.flatMap((n) => [{ x: n.x, y: n.y }, { x: add(n.x, n.w), y: add(n.y, n.h) }]));
  const w = artW ?? maxR(boxRight(ext), '1');
  const h = artH ?? maxR(boxBottom(ext), '1');
  if (cmp(w, 0) <= 0 || cmp(h, 0) <= 0) halt('artboard size must be positive');
  return { kind: 'visual', artboard: { w, h, unit, background }, nodes, constraints: [] };
}

/** Parse an EN/AR motion spec: global fps/duration/size, shape layers with
 *  clip start/duration, `keyframe layer=id time= x= y= … easing=` segments. */
export function parseMotionSpec(spec: string): MotionIR {
  if (!spec?.trim()) halt('empty motion spec');
  autoIdCounter = 0;
  let fps: RatStr | undefined, duration: RatStr | undefined;
  let w: RatStr | undefined, h: RatStr | undefined;
  let unit: LengthUnit = 'px'; let background: string | undefined;
  const layers: MotionLayer[] = [];
  const pendingKf: { layerId: string; kf: MotionKeyframe }[] = [];
  for (const seg of splitSegments(spec)) {
    if (seg.word === 'keyframe' || seg.word === 'إطار' || seg.word === 'مفتاح') {
      const layerId = seg.kv.layer ?? seg.kv.id ?? halt('keyframe needs layer=');
      const props: KeyframeProps = {};
      for (const k of ['x', 'y', 'scale', 'rotation', 'opacity'] as const)
        if (seg.kv[k] !== undefined) props[k] = num(seg.kv, k);
      if (seg.kv.fill) { parseColor(seg.kv.fill); props.fill = seg.kv.fill; }
      pendingKf.push({
        layerId,
        kf: {
          time: num(seg.kv, 'time'),
          props,
          easing: easingToString(parseEasing(seg.kv.easing ?? 'linear')),
        },
      });
      continue;
    }
    const kind = SHAPE_WORDS[seg.word];
    if (!kind && isArtboardWord(seg.word)) {
      if (seg.kv.fps !== undefined) fps = num(seg.kv, 'fps');
      if (seg.kv.duration !== undefined) duration = num(seg.kv, 'duration');
      if (seg.kv.w !== undefined) w = num(seg.kv, 'w');
      if (seg.kv.h !== undefined) h = num(seg.kv, 'h');
      if (seg.kv.unit) unit = parseLengthUnit(seg.kv.unit);
      if (seg.kv.background) background = seg.kv.background;
      continue;
    }
    if (!kind || kind === 'group') halt(`unknown motion spec word "${seg.word}"`);
    const node = nodeFromSegment(kind, seg.kv, seg.bare);
    layers.push({
      id: node.id, name: seg.kv.name, node,
      clip: {
        start: seg.kv.start !== undefined ? num(seg.kv, 'start') : '0',
        duration: seg.kv.duration !== undefined ? num(seg.kv, 'duration') : '0', // 0 = to end, resolved below
      },
      keyframes: [],
    });
  }
  if (!layers.length) halt('motion spec contains no layers');
  for (const { layerId, kf } of pendingKf) {
    const layer = layers.find((l) => l.id === layerId) ?? halt(`keyframe for unknown layer ${layerId}`);
    layer.keyframes.push(kf);
  }
  for (const l of layers) l.keyframes.sort((a, b) => cmp(a.time, b.time));
  const maxEnd = layers.reduce((m, l) => maxR(m, maxR(
    add(l.clip.start, l.clip.duration),
    l.keyframes.length ? l.keyframes[l.keyframes.length - 1].time : '0')), '0');
  duration = duration ?? (cmp(maxEnd, 0) > 0 ? maxEnd : halt('motion needs duration= or keyframes/clip durations'));
  if (cmp(duration, 0) <= 0) halt('motion duration must be positive');
  for (const l of layers) if (isZero(l.clip.duration)) l.clip.duration = sub(duration, l.clip.start);
  const ext = pointsBBox(layers.flatMap((l) => [
    { x: l.node.x, y: l.node.y }, { x: add(l.node.x, l.node.w), y: add(l.node.y, l.node.h) }]));
  return {
    kind: 'motion',
    w: w ?? maxR(boxRight(ext), '1'), h: h ?? maxR(boxBottom(ext), '1'),
    unit, background, fps: fps ?? '30', duration, layers,
  };
}

/** Parse an EN/AR CAD spec in mm/cm: drawing globals, entities, dimensions. */
export function parseCadSpec(spec: string): CadIR {
  if (!spec?.trim()) halt('empty cad spec');
  autoIdCounter = 0;
  let unit: 'mm' | 'cm' = 'mm';
  let width: RatStr | undefined, height: RatStr | undefined;
  let clearance: RatStr = '0', tolerance: RatStr = '0';
  const entities: CadEntity[] = [];
  const dimensions: CadDimension[] = [];
  let currentLayer = 'default';
  for (const seg of splitSegments(spec)) {
    if (seg.word === 'layer' || seg.word === 'طبقة') {
      currentLayer = seg.kv.name ?? seg.bare ?? halt('layer needs name=');
      continue;
    }
    if (seg.word === 'dimension' || seg.word === 'بعد' || seg.word === 'بُعد') {
      const axis = (seg.kv.axis ?? 'width') as CadDimension['axis'];
      if (!['width', 'height', 'radius', 'diameter', 'distance'].includes(axis)) halt(`bad dimension axis ${axis}`);
      dimensions.push({
        id: autoId('dim', seg.kv),
        entityId: seg.kv.entity ?? seg.kv.id ?? halt('dimension needs entity='),
        axis,
        value: num(seg.kv, 'value'),
        tolerance: seg.kv.tolerance !== undefined ? num(seg.kv, 'tolerance') : tolerance,
        otherEntityId: seg.kv.other,
      });
      continue;
    }
    const kind = SHAPE_WORDS[seg.word];
    if (!kind && isArtboardWord(seg.word)) {
      if (seg.kv.unit) {
        const u = parseLengthUnit(seg.kv.unit);
        if (u !== 'mm' && u !== 'cm') halt(`cad unit must be mm or cm, got ${u}`);
        unit = u as 'mm' | 'cm';
      }
      if (seg.kv.w !== undefined) width = num(seg.kv, 'w');
      if (seg.kv.h !== undefined) height = num(seg.kv, 'h');
      if (seg.kv.clearance !== undefined) clearance = num(seg.kv, 'clearance');
      if (seg.kv.tolerance !== undefined) tolerance = num(seg.kv, 'tolerance');
      continue;
    }
    if (!kind || kind === 'group' || kind === 'path') halt(`unknown cad spec word "${seg.word}"`);
    const node = nodeFromSegment(kind, seg.kv, seg.bare, currentLayer);
    entities.push({
      id: node.id, kind: kind as CadEntityKind, layer: node.layer ?? currentLayer,
      x: node.x, y: node.y, w: node.w, h: node.h, points: node.points,
      label: seg.kv.label ?? node.text,
    });
  }
  if (!entities.length) halt('cad spec contains no entities');
  for (const d of dimensions)
    if (!entities.some((e) => e.id === d.entityId)) halt(`dimension ${d.id} references unknown entity ${d.entityId}`);
  const ext = pointsBBox(entities.flatMap((e) => [{ x: e.x, y: e.y }, { x: add(e.x, e.w), y: add(e.y, e.h) }]));
  return {
    kind: 'cad', unit,
    width: width ?? maxR(boxRight(ext), '1'), height: height ?? maxR(boxBottom(ext), '1'),
    entities, dimensions, clearance, tolerance,
  };
}

// ------------------------------------------------------------------ invariants
export interface InvariantOptions { forbidOverlap?: boolean; forbidClipping?: boolean }
const nodeBox = (n: { x: RatStr; y: RatStr; w: RatStr; h: RatStr }): Box => makeBox(n.x, n.y, maxR(n.w, '0'), maxR(n.h, '0'));
export function flattenNodes(nodes: VisualNode[]): VisualNode[] {
  return nodes.flatMap((n) => [n, ...(n.children ? flattenNodes(n.children) : [])]);
}
function overlapReport(items: { id: string; box: Box }[]): { a: string; b: string; area: RatStr }[] {
  const out: { a: string; b: string; area: RatStr }[] = [];
  for (let i = 0; i < items.length; i++)
    for (let j = i + 1; j < items.length; j++)
      if (boxesOverlap(items[i].box, items[j].box))
        out.push({ a: items[i].id, b: items[j].id, area: overlapArea(items[i].box, items[j].box) });
  return out;
}
export function checkVisual(ir: VisualIR, opts: InvariantOptions = {}): CraftReport {
  const r = emptyReport();
  const viewport = makeBox(0, 0, ir.artboard.w, ir.artboard.h);
  if (cmp(ir.artboard.w, 0) <= 0 || cmp(ir.artboard.h, 0) <= 0) r.errors.push('artboard size must be positive');
  const flat = flattenNodes(ir.nodes);
  const ids = new Set<string>();
  for (const n of flat) {
    if (ids.has(n.id)) r.errors.push(`duplicate node id ${n.id}`);
    ids.add(n.id);
    if (isNegative(n.w) || isNegative(n.h)) r.errors.push(`node ${n.id} has negative size`);
    if (cmp(n.opacity, 0) < 0 || cmp(n.opacity, 1) > 0) r.errors.push(`node ${n.id} opacity outside [0,1]`);
    if (isClippedBy(nodeBox(n), viewport)) r.clipped.push(n.id);
  }
  r.overlaps = overlapReport(ir.nodes.filter((n) => n.kind !== 'group').map((n) => ({ id: n.id, box: nodeBox(n) })));
  if (opts.forbidOverlap && r.overlaps.length)
    r.errors.push(`overlap forbidden: ${r.overlaps.map((o) => `${o.a}∩${o.b} area=${o.area}`).join(', ')}`);
  else if (r.overlaps.length) r.warnings.push(`${r.overlaps.length} overlapping pair(s)`);
  if (opts.forbidClipping && r.clipped.length) r.errors.push(`clipped by artboard: ${r.clipped.join(', ')}`);
  else if (r.clipped.length) r.warnings.push(`clipped by artboard: ${r.clipped.join(', ')}`);
  r.checks = [
    { name: 'positive-artboard', ok: cmp(ir.artboard.w, 0) > 0 && cmp(ir.artboard.h, 0) > 0, detail: `${ir.artboard.w}x${ir.artboard.h}${ir.artboard.unit}` },
    { name: 'non-negative-sizes', ok: !flat.some((n) => isNegative(n.w) || isNegative(n.h)), detail: `${flat.length} node(s)` },
    { name: 'overlap', ok: !opts.forbidOverlap || r.overlaps.length === 0, detail: r.overlaps.length ? r.overlaps.map((o) => `${o.a}∩${o.b}=${o.area}`).join(', ') : 'none' },
    { name: 'clipping', ok: !opts.forbidClipping || r.clipped.length === 0, detail: r.clipped.length ? r.clipped.join(', ') : 'none' },
  ];
  r.ok = r.errors.length === 0;
  return r;
}
export function checkMotion(ir: MotionIR, opts: InvariantOptions = {}): CraftReport {
  const r = emptyReport();
  if (cmp(ir.fps, 0) <= 0) r.errors.push('fps must be positive');
  if (isNegative(ir.duration) || isZero(ir.duration)) r.errors.push('duration must be positive');
  const viewport = makeBox(0, 0, ir.w, ir.h);
  for (const l of ir.layers) {
    if (isNegative(l.clip.start) || isNegative(l.clip.duration))
      r.errors.push(`layer ${l.id} has negative clip start/duration`);
    if (cmp(add(l.clip.start, l.clip.duration), ir.duration) > 0)
      r.warnings.push(`layer ${l.id} clip ends after composition duration`);
    const times = l.keyframes.map((k) => k.time);
    if (!isStrictlyMonotonic(times)) r.errors.push(`layer ${l.id} keyframe times not strictly monotonic`);
    for (const k of l.keyframes) {
      if (isNegative(k.time)) r.errors.push(`layer ${l.id} keyframe at negative time ${k.time}`);
      try { parseEasing(k.easing); } catch (e) { r.errors.push(`layer ${l.id} bad easing: ${(e as Error).message}`); }
      if (k.props.opacity !== undefined && (cmp(k.props.opacity, 0) < 0 || cmp(k.props.opacity, 1) > 0))
        r.errors.push(`layer ${l.id} keyframe opacity outside [0,1]`);
    }
    if (isClippedBy(nodeBox(l.node), viewport)) r.clipped.push(l.id);
  }
  r.overlaps = overlapReport(ir.layers.map((l) => ({ id: l.id, box: nodeBox(l.node) })));
  if (opts.forbidOverlap && r.overlaps.length) r.errors.push('overlap forbidden in motion layers');
  if (opts.forbidClipping && r.clipped.length) r.errors.push(`clipped by viewport: ${r.clipped.join(', ')}`);
  r.checks = [
    { name: 'positive-fps-duration', ok: cmp(ir.fps, 0) > 0 && cmp(ir.duration, 0) > 0, detail: `fps=${ir.fps} duration=${ir.duration}s frames=${cmp(ir.fps, 0) > 0 && cmp(ir.duration, 0) > 0 ? durationFrames(ir.duration, ir.fps) : 'n/a'}` },
    { name: 'non-negative-clips', ok: !ir.layers.some((l) => isNegative(l.clip.start) || isNegative(l.clip.duration)), detail: `${ir.layers.length} layer(s)` },
    { name: 'monotonic-keyframes', ok: ir.layers.every((l) => isStrictlyMonotonic(l.keyframes.map((k) => k.time))), detail: `${ir.layers.reduce((s, l) => s + l.keyframes.length, 0)} keyframe(s)` },
    { name: 'clipping', ok: !opts.forbidClipping || r.clipped.length === 0, detail: r.clipped.length ? r.clipped.join(', ') : 'none' },
  ];
  r.ok = r.errors.length === 0;
  return r;
}
export function measureDimension(ir: CadIR, d: CadDimension): RatStr {
  const e = ir.entities.find((x) => x.id === d.entityId) ?? halt(`dimension ${d.id}: unknown entity ${d.entityId}`);
  switch (d.axis) {
    case 'width': return e.w;
    case 'height': return e.h;
    case 'radius': return div(e.w, 2);
    case 'diameter': return e.w;
    case 'distance': {
      const o = ir.entities.find((x) => x.id === d.otherEntityId) ?? halt(`dimension ${d.id}: distance needs other=`);
      const a = boxCenter(nodeBox(e)), b = boxCenter(nodeBox(o));
      return maxR(absR(sub(b.x, a.x)), absR(sub(b.y, a.y))); // Chebyshev; Euclidean is generally irrational
    }
  }
}
export function checkCad(ir: CadIR, opts: InvariantOptions = {}): CraftReport {
  const r = emptyReport();
  const viewport = makeBox(0, 0, ir.width, ir.height);
  const dimensionResults: { id: string; measured: RatStr; nominal: RatStr; deviation: RatStr; withinTolerance: boolean }[] = [];
  for (const e of ir.entities) {
    if (isNegative(e.w) || isNegative(e.h)) r.errors.push(`entity ${e.id} has negative size`);
    if (isClippedBy(nodeBox(e), viewport)) r.clipped.push(e.id);
  }
  r.overlaps = overlapReport(ir.entities.map((e) => ({ id: e.id, box: nodeBox(e) })));
  if (opts.forbidOverlap && r.overlaps.length) r.errors.push('overlap forbidden in drawing');
  if (opts.forbidClipping && r.clipped.length) r.errors.push(`outside drawing bounds: ${r.clipped.join(', ')}`);
  // Clearance: pairwise bbox separation (Chebyshev axes, exact) below minimum.
  const clearanceViolations: { a: string; b: string; dx: RatStr; dy: RatStr }[] = [];
  if (cmp(ir.clearance, 0) > 0) {
    for (let i = 0; i < ir.entities.length; i++)
      for (let j = i + 1; j < ir.entities.length; j++) {
        const sep = boxSeparation(nodeBox(ir.entities[i]), nodeBox(ir.entities[j]));
        if (cmp(maxR(sep.dx, sep.dy), ir.clearance) < 0)
          clearanceViolations.push({ a: ir.entities[i].id, b: ir.entities[j].id, ...sep });
      }
    if (clearanceViolations.length)
      r.errors.push(`clearance ${ir.clearance}${ir.unit} violated: ${clearanceViolations.map((v) => `${v.a}~${v.b}`).join(', ')}`);
  }
  for (const d of ir.dimensions) {
    const measured = measureDimension(ir, d);
    const deviation = absR(sub(measured, d.value));
    const within = cmp(deviation, d.tolerance) <= 0;
    dimensionResults.push({ id: d.id, measured, nominal: d.value, deviation, withinTolerance: within });
    if (!within) r.errors.push(`dimension ${d.id} measured ${measured} vs nominal ${d.value}±${d.tolerance}${ir.unit}`);
  }
  r.dimensions = dimensionResults;
  r.clearanceViolations = clearanceViolations;
  r.checks = [
    { name: 'non-negative-sizes', ok: !ir.entities.some((e) => isNegative(e.w) || isNegative(e.h)), detail: `${ir.entities.length} entit(ies)` },
    { name: 'tolerance', ok: dimensionResults.every((d) => d.withinTolerance), detail: dimensionResults.map((d) => `${d.id}:${d.measured} vs ${d.nominal}±${ir.dimensions.find((x) => x.id === d.id)?.tolerance}`).join(', ') || 'no dimensions' },
    { name: 'clearance', ok: clearanceViolations.length === 0, detail: `min=${ir.clearance}${ir.unit} violations=${clearanceViolations.length}` },
    { name: 'clipping', ok: !opts.forbidClipping || r.clipped.length === 0, detail: r.clipped.length ? r.clipped.join(', ') : 'none' },
  ];
  r.ok = r.errors.length === 0;
  return r;
}

// ------------------------------------------------------------------ visual edits + layout
type Args = Record<string, unknown>;
const argStr = (a: Args, k: string): string | undefined =>
  a[k] === undefined ? undefined : String(a[k]);
const argRat = (a: Args, k: string, fallback?: string): RatStr => {
  const v = a[k];
  if (v === undefined) return fallback !== undefined ? rstr(fallback) : halt(`missing ${k}`);
  return rstr(v as RatInput);
};
const argIds = (a: Args): string[] => {
  const v = a.nodeIds ?? a.ids ?? a.id;
  if (Array.isArray(v)) return v.map(String);
  if (typeof v === 'string') return v.split(',').map((s) => s.trim()).filter(Boolean);
  return halt('missing id/nodeIds');
};
function findNode(nodes: VisualNode[], id: string): VisualNode {
  for (const n of nodes) {
    if (n.id === id) return n;
    if (n.children) { try { return findNode(n.children, id); } catch { /* keep looking */ } }
  }
  return halt(`unknown node ${id}`);
}
function removeNode(nodes: VisualNode[], id: string): boolean {
  const i = nodes.findIndex((n) => n.id === id);
  if (i >= 0) { nodes.splice(i, 1); return true; }
  return nodes.some((n) => n.children && removeNode(n.children, id));
}
function shiftNode(n: VisualNode, dx: RatStr, dy: RatStr): void {
  n.x = add(n.x, dx); n.y = add(n.y, dy);
  if (n.points) n.points = n.points.map((p) => ({ x: add(p.x, dx), y: add(p.y, dy) }));
  if (n.segments) n.segments = n.segments.map((s) => {
    const sh = (p: Point): Point => ({ x: add(p.x, dx), y: add(p.y, dy) });
    return s.kind === 'C' ? { ...s, c1: sh(s.c1), c2: sh(s.c2), to: sh(s.to) }
      : s.kind === 'Q' ? { ...s, c: sh(s.c), to: sh(s.to) }
      : s.kind === 'Z' ? s : { ...s, to: sh(s.to) };
  });
  n.children?.forEach((c) => shiftNode(c, dx, dy));
}
function moveNodeTo(n: VisualNode, x: RatStr, y: RatStr): void { shiftNode(n, sub(x, n.x), sub(y, n.y)); }

export function solveLayout(ir: VisualIR): VisualIR {
  const out = clone(ir);
  for (const c of out.constraints) {
    const nodes = c.nodeIds.map((id) => findNode(out.nodes, id));
    if (!nodes.length) continue;
    if (c.kind === 'align') {
      const edge = c.edge ?? 'left';
      const ref = c.targetId === 'artboard'
        ? makeBox(0, 0, out.artboard.w, out.artboard.h)
        : nodeBox(c.targetId ? findNode(out.nodes, c.targetId) : nodes[0]);
      for (const n of nodes) {
        if (edge === 'left') moveNodeTo(n, ref.x, n.y);
        else if (edge === 'right') moveNodeTo(n, sub(boxRight(ref), n.w), n.y);
        else if (edge === 'top') moveNodeTo(n, n.x, ref.y);
        else if (edge === 'bottom') moveNodeTo(n, n.x, sub(boxBottom(ref), n.h));
        else if (edge === 'centerX') moveNodeTo(n, sub(boxCenter(ref).x, div(n.w, 2)), n.y);
        else moveNodeTo(n, n.x, sub(boxCenter(ref).y, div(n.h, 2)));
      }
    } else if (c.kind === 'distribute') {
      const axis = c.axis ?? 'x';
      const sorted = [...nodes].sort((a, b) => cmp(axis === 'x' ? a.x : a.y, axis === 'x' ? b.x : b.y));
      if (sorted.length < 3) continue;
      const first = sorted[0], last = sorted[sorted.length - 1];
      const span = axis === 'x' ? sub(boxRight(nodeBox(last)), first.x) : sub(boxBottom(nodeBox(last)), first.y);
      const totalSize = sorted.reduce((s, n) => add(s, axis === 'x' ? n.w : n.h), '0');
      const gap = c.gap ?? div(sub(span, totalSize), sorted.length - 1);
      let cursor = axis === 'x' ? first.x : first.y;
      for (const n of sorted) {
        if (axis === 'x') { moveNodeTo(n, cursor, n.y); cursor = add(add(cursor, n.w), gap); }
        else { moveNodeTo(n, n.x, cursor); cursor = add(add(cursor, n.h), gap); }
      }
    } else if (c.kind === 'margin') {
      const m = c.margin ?? '0';
      for (const n of nodes) {
        moveNodeTo(n, m, m);
        if (c.edge === 'right') moveNodeTo(n, sub(sub(out.artboard.w, m), n.w), n.y);
        if (c.edge === 'bottom') moveNodeTo(n, n.x, sub(sub(out.artboard.h, m), n.h));
      }
    } else if (c.kind === 'grid') {
      const cols = Math.max(1, c.columns ?? 1);
      const gap = c.gap ?? '0', origin = c.margin ?? '0';
      const cellW = nodes.reduce((m, n) => maxR(m, n.w), '0');
      const cellH = nodes.reduce((m, n) => maxR(m, n.h), '0');
      nodes.forEach((n, i) => {
        const col = i % cols, row = Math.floor(i / cols);
        moveNodeTo(n,
          add(origin, mul(col, add(cellW, gap))),
          add(origin, mul(row, add(cellH, gap))));
      });
    } else if (c.kind === 'attach') {
      const target = findNode(out.nodes, c.targetId ?? halt('attach constraint needs targetId'));
      const gap = c.gap ?? '0', side = c.side ?? 'right';
      for (const n of nodes) {
        if (side === 'right') moveNodeTo(n, add(boxRight(nodeBox(target)), gap), target.y);
        else if (side === 'left') moveNodeTo(n, sub(sub(target.x, gap), n.w), target.y);
        else if (side === 'bottom') moveNodeTo(n, target.x, add(boxBottom(nodeBox(target)), gap));
        else moveNodeTo(n, target.x, sub(sub(target.y, gap), n.h));
      }
    }
  }
  return out;
}

export interface EditOutcome<T> { ir: T; data?: unknown; summary: string }
export function applyVisualEdit(ir: VisualIR, op: string, args: Args = {}): EditOutcome<VisualIR> {
  const out = clone(ir);
  switch (op) {
    case 'add_node': {
      const node = args.node as VisualNode | undefined
        ?? (args.spec ? parseVisualSpec(String(args.spec)).nodes[0] : undefined)
        ?? nodeFromSegment((argStr(args, 'kind') as NodeKind) ?? 'rect',
          Object.fromEntries(Object.entries(args).map(([k, v]) => [k, String(v)])), argStr(args, 'text') ?? '');
      if (flattenNodes(out.nodes).some((n) => n.id === node.id)) halt(`duplicate node id ${node.id}`);
      out.nodes.push(clone(node));
      return { ir: out, data: node, summary: `added ${node.kind} ${node.id}` };
    }
    case 'remove_node': {
      const id = argIds(args)[0];
      if (!removeNode(out.nodes, id)) halt(`unknown node ${id}`);
      out.constraints = out.constraints.filter((c) => !c.nodeIds.includes(id));
      return { ir: out, summary: `removed ${id}` };
    }
    case 'move': {
      const n = findNode(out.nodes, argIds(args)[0]);
      if (args.x !== undefined || args.y !== undefined)
        moveNodeTo(n, argRat(args, 'x', n.x), argRat(args, 'y', n.y));
      else shiftNode(n, argRat(args, 'dx', '0'), argRat(args, 'dy', '0'));
      return { ir: out, summary: `moved ${n.id} to ${n.x},${n.y}` };
    }
    case 'resize': {
      const n = findNode(out.nodes, argIds(args)[0]);
      const w = argRat(args, 'w', n.w), h = argRat(args, 'h', n.h);
      if (isNegative(w) || isNegative(h)) halt('resize to negative size');
      // Scale points/segments/children about the node origin.
      const sx = isZero(n.w) ? '1' : div(w, n.w), sy = isZero(n.h) ? '1' : div(h, n.h);
      const scalePt = (p: Point): Point => ({ x: add(n.x, mul(sub(p.x, n.x), sx)), y: add(n.y, mul(sub(p.y, n.y), sy)) });
      if (n.points) n.points = n.points.map(scalePt);
      if (n.segments) n.segments = n.segments.map((s) =>
        s.kind === 'C' ? { ...s, c1: scalePt(s.c1), c2: scalePt(s.c2), to: scalePt(s.to) }
        : s.kind === 'Q' ? { ...s, c: scalePt(s.c), to: scalePt(s.to) }
        : s.kind === 'Z' ? s : { ...s, to: scalePt(s.to) });
      n.children?.forEach((c) => { const p = scalePt({ x: c.x, y: c.y }); moveNodeTo(c, p.x, p.y); c.w = mul(c.w, sx); c.h = mul(c.h, sy); });
      n.w = w; n.h = h;
      return { ir: out, summary: `resized ${n.id} to ${w}x${h}` };
    }
    case 'rotate': {
      const n = findNode(out.nodes, argIds(args)[0]);
      n.rotation = args.rotation !== undefined ? argRat(args, 'rotation') : add(n.rotation, argRat(args, 'delta', '0'));
      return { ir: out, summary: `rotated ${n.id} to ${n.rotation}deg` };
    }
    case 'align':
    case 'distribute': {
      const constraint: LayoutConstraint = {
        id: argStr(args, 'constraintId') ?? `c${out.constraints.length + 1}`,
        kind: op, nodeIds: argIds(args),
        edge: argStr(args, 'edge') as LayoutConstraint['edge'],
        axis: argStr(args, 'axis') as LayoutConstraint['axis'],
        margin: args.margin !== undefined ? argRat(args, 'margin') : undefined,
        gap: args.gap !== undefined ? argRat(args, 'gap') : undefined,
        targetId: argStr(args, 'targetId') ?? argStr(args, 'target'),
      };
      return { ir: solveLayout({ ...out, constraints: [...out.constraints, constraint] }), summary: `${op} ${constraint.nodeIds.join(',')}` };
    }
    case 'add_constraint': {
      const c = args.constraint as LayoutConstraint | undefined ?? {
        id: argStr(args, 'constraintId') ?? `c${out.constraints.length + 1}`,
        kind: (argStr(args, 'kind') ?? halt('add_constraint needs kind')) as LayoutConstraint['kind'],
        nodeIds: argIds(args),
        edge: argStr(args, 'edge') as LayoutConstraint['edge'],
        axis: argStr(args, 'axis') as LayoutConstraint['axis'],
        margin: args.margin !== undefined ? argRat(args, 'margin') : undefined,
        gap: args.gap !== undefined ? argRat(args, 'gap') : undefined,
        columns: args.columns !== undefined ? Number(args.columns) : undefined,
        targetId: argStr(args, 'targetId') ?? argStr(args, 'target'),
        side: argStr(args, 'side') as LayoutConstraint['side'],
      };
      out.constraints.push(c);
      return { ir: args.solve === false ? out : solveLayout(out), data: c, summary: `constraint ${c.kind} ${c.id} solved` };
    }
    case 'solve_layout':
      return { ir: solveLayout(out), summary: `solved ${out.constraints.length} constraint(s)` };
    case 'set_style': {
      const n = findNode(out.nodes, argIds(args)[0]);
      if (args.fill !== undefined) { parseColor(String(args.fill)); n.fill = String(args.fill); }
      if (args.stroke !== undefined) { parseColor(String(args.stroke)); n.stroke = String(args.stroke); }
      if (args.strokeWidth !== undefined) n.strokeWidth = argRat(args, 'strokeWidth');
      if (args.opacity !== undefined) n.opacity = clampR(argRat(args, 'opacity'), 0, 1);
      return { ir: out, summary: `styled ${n.id}` };
    }
    case 'set_text': {
      const n = findNode(out.nodes, argIds(args)[0]);
      if (n.kind !== 'text') halt(`set_text on non-text node ${n.id}`);
      n.text = argStr(args, 'text') ?? halt('set_text needs text');
      n.direction = (argStr(args, 'direction') as 'rtl' | 'ltr') ?? (hasArabic(n.text) ? 'rtl' : 'ltr');
      if (args.fontSize !== undefined) n.fontSize = argRat(args, 'fontSize');
      return { ir: out, summary: `text ${n.id} := "${n.text}" (${n.direction})` };
    }
    case 'reorder_layer': {
      const id = argIds(args)[0];
      const i = out.nodes.findIndex((n) => n.id === id);
      if (i < 0) halt(`unknown top-level node ${id}`);
      const [node] = out.nodes.splice(i, 1);
      const to = args.to !== undefined ? Number(args.to)
        : argStr(args, 'position') === 'front' ? out.nodes.length
        : argStr(args, 'position') === 'back' ? 0 : halt('reorder_layer needs to= or position=front|back');
      out.nodes.splice(Math.max(0, Math.min(out.nodes.length, to)), 0, node);
      return { ir: out, summary: `reordered ${id} to index ${to}` };
    }
    case 'query_entities': {
      const kind = argStr(args, 'kind');
      const layer = argStr(args, 'layer');
      const found = flattenNodes(out.nodes).filter((n) =>
        (!kind || n.kind === kind) && (!layer || n.layer === layer));
      return { ir: out, data: found, summary: `${found.length} entit(ies) matched` };
    }
    default:
      return halt(`unknown visual edit op "${op}"`);
  }
}

// ------------------------------------------------------------------ motion edits
export function applyMotionEdit(ir: MotionIR, op: string, args: Args = {}): EditOutcome<MotionIR> {
  const out = clone(ir);
  const layerOf = (): MotionLayer => {
    const id = argStr(args, 'layerId') ?? argStr(args, 'layer') ?? argIds(args)[0];
    return out.layers.find((l) => l.id === id) ?? halt(`unknown motion layer ${id}`);
  };
  switch (op) {
    case 'add_layer': {
      const spec = argStr(args, 'spec');
      const layer = args.layer as MotionLayer | undefined
        ?? (spec ? parseMotionSpec(spec).layers[0] : undefined)
        ?? halt('add_layer needs layer or spec');
      if (out.layers.some((l) => l.id === layer.id)) halt(`duplicate layer ${layer.id}`);
      out.layers.push(clone(layer));
      return { ir: out, data: layer, summary: `added layer ${layer.id}` };
    }
    case 'remove_layer': {
      const l = layerOf();
      out.layers = out.layers.filter((x) => x.id !== l.id);
      return { ir: out, summary: `removed layer ${l.id}` };
    }
    case 'set_keyframe': {
      const l = layerOf();
      const time = argRat(args, 'time');
      if (isNegative(time)) halt('keyframe at negative time');
      const props: KeyframeProps = { ...((args.props as KeyframeProps) ?? {}) };
      for (const k of ['x', 'y', 'scale', 'rotation', 'opacity'] as const)
        if (args[k] !== undefined) props[k] = argRat(args, k);
      if (args.fill !== undefined) { parseColor(String(args.fill)); props.fill = String(args.fill); }
      const easing = easingToString(parseEasing(argStr(args, 'easing') ?? 'linear'));
      const existing = l.keyframes.find((k) => cmp(k.time, time) === 0);
      if (existing) { existing.props = { ...existing.props, ...props }; existing.easing = easing; }
      else {
        l.keyframes.push({ time, props, easing });
        l.keyframes.sort((a, b) => cmp(a.time, b.time));
      }
      return { ir: out, summary: `keyframe ${l.id}@${time}s` };
    }
    case 'delete_keyframe': {
      const l = layerOf();
      const time = argRat(args, 'time');
      const before = l.keyframes.length;
      l.keyframes = l.keyframes.filter((k) => cmp(k.time, time) !== 0);
      if (l.keyframes.length === before) halt(`no keyframe at ${time}s on ${l.id}`);
      return { ir: out, summary: `deleted keyframe ${l.id}@${time}s` };
    }
    case 'trim_clip': {
      const l = layerOf();
      if (args.start !== undefined) l.clip.start = argRat(args, 'start');
      if (args.duration !== undefined) l.clip.duration = argRat(args, 'duration');
      if (args.end !== undefined) l.clip.duration = sub(argRat(args, 'end'), l.clip.start);
      if (isNegative(l.clip.start) || isNegative(l.clip.duration)) halt('trim to negative start/duration');
      return { ir: out, summary: `trimmed ${l.id} to ${l.clip.start}+${l.clip.duration}s` };
    }
    case 'split_clip': {
      const l = layerOf();
      const at = argRat(args, 'at');
      const end = add(l.clip.start, l.clip.duration);
      if (cmp(at, l.clip.start) <= 0 || cmp(at, end) >= 0) halt(`split point ${at} outside clip ${l.clip.start}..${end}`);
      const second: MotionLayer = clone(l);
      second.id = argStr(args, 'newId') ?? `${l.id}b`;
      if (out.layers.some((x) => x.id === second.id)) halt(`duplicate layer ${second.id}`);
      second.node = { ...second.node, id: second.id };
      second.clip = { start: at, duration: sub(end, at) };
      second.keyframes = l.keyframes.filter((k) => cmp(k.time, at) >= 0);
      l.clip.duration = sub(at, l.clip.start);
      l.keyframes = l.keyframes.filter((k) => cmp(k.time, at) <= 0);
      out.layers.splice(out.layers.indexOf(l) + 1, 0, second);
      return { ir: out, data: second, summary: `split ${l.id} at ${at}s into ${second.id}` };
    }
    case 'retime': {
      const factor = args.factor !== undefined ? argRat(args, 'factor')
        : args.duration !== undefined ? div(argRat(args, 'duration'), out.duration)
        : halt('retime needs factor= or duration=');
      if (cmp(factor, 0) <= 0) halt('retime factor must be positive');
      out.duration = mul(out.duration, factor);
      for (const l of out.layers) {
        l.clip.start = mul(l.clip.start, factor);
        l.clip.duration = mul(l.clip.duration, factor);
        for (const k of l.keyframes) k.time = mul(k.time, factor);
      }
      if (args.fps !== undefined) out.fps = argRat(args, 'fps');
      return { ir: out, summary: `retimed x${factor} to ${out.duration}s` };
    }
    case 'set_easing': {
      const l = layerOf();
      const easing = easingToString(parseEasing(argStr(args, 'easing') ?? halt('set_easing needs easing')));
      const time = args.time !== undefined ? argRat(args, 'time') : undefined;
      let n = 0;
      for (const k of l.keyframes) if (time === undefined || cmp(k.time, time) === 0) { k.easing = easing; n++; }
      if (!n) halt(`no keyframe to ease on ${l.id}`);
      return { ir: out, summary: `easing ${l.id} := ${easing} (${n} keyframe(s))` };
    }
    case 'recolor': {
      const l = layerOf();
      const fill = argStr(args, 'fill') ?? halt('recolor needs fill');
      parseColor(fill);
      if (args.time !== undefined) {
        const time = argRat(args, 'time');
        const kf = l.keyframes.find((k) => cmp(k.time, time) === 0) ?? halt(`no keyframe at ${time}s`);
        kf.props.fill = fill;
      } else l.node.fill = fill;
      return { ir: out, summary: `recolored ${l.id} to ${fill}` };
    }
    default:
      return halt(`unknown motion edit op "${op}"`);
  }
}

/** Evaluate a layer's animated props at exact time t (seconds). */
export function evaluateLayerAt(layer: MotionLayer, t: RatInput): Required<KeyframeProps> & { visible: boolean } {
  const time = rstr(t);
  const visible = cmp(time, layer.clip.start) >= 0 && cmp(time, add(layer.clip.start, layer.clip.duration)) <= 0;
  const base: Required<KeyframeProps> = {
    x: layer.node.x, y: layer.node.y, scale: '1', rotation: layer.node.rotation,
    opacity: layer.node.opacity, fill: layer.node.fill,
  };
  const propAt = (key: 'x' | 'y' | 'scale' | 'rotation' | 'opacity'): RatStr => {
    const kfs = layer.keyframes.filter((k) => k.props[key] !== undefined);
    if (!kfs.length) return base[key];
    if (cmp(time, kfs[0].time) <= 0) return kfs[0].props[key]!;
    const last = kfs[kfs.length - 1];
    if (cmp(time, last.time) >= 0) return last.props[key]!;
    for (let i = 0; i + 1 < kfs.length; i++) {
      if (cmp(time, kfs[i].time) >= 0 && cmp(time, kfs[i + 1].time) <= 0) {
        const local = div(sub(time, kfs[i].time), sub(kfs[i + 1].time, kfs[i].time));
        return interpolateR(kfs[i].props[key]!, kfs[i + 1].props[key]!, kfs[i].easing, local);
      }
    }
    return base[key];
  };
  const fillKfs = layer.keyframes.filter((k) => k.props.fill !== undefined);
  let fill = base.fill;
  if (fillKfs.length) {
    if (cmp(time, fillKfs[0].time) <= 0) fill = fillKfs[0].props.fill!;
    else if (cmp(time, fillKfs[fillKfs.length - 1].time) >= 0) fill = fillKfs[fillKfs.length - 1].props.fill!;
    else for (let i = 0; i + 1 < fillKfs.length; i++) {
      if (cmp(time, fillKfs[i].time) >= 0 && cmp(time, fillKfs[i + 1].time) <= 0) {
        const local = div(sub(time, fillKfs[i].time), sub(fillKfs[i + 1].time, fillKfs[i].time));
        fill = interpolateColor(fillKfs[i].props.fill!, fillKfs[i + 1].props.fill!,
          evalEasing(fillKfs[i].easing, local));
        break;
      }
    }
  }
  return {
    x: propAt('x'), y: propAt('y'), scale: propAt('scale'), rotation: propAt('rotation'),
    opacity: clampR(propAt('opacity'), 0, 1), fill, visible,
  };
}

// ------------------------------------------------------------------ cad edits
export function applyCadEdit(ir: CadIR, op: string, args: Args = {}): EditOutcome<CadIR> {
  const out = clone(ir);
  const entityOf = (): CadEntity => {
    const id = argStr(args, 'entityId') ?? argStr(args, 'entity') ?? argIds(args)[0];
    return out.entities.find((e) => e.id === id) ?? halt(`unknown cad entity ${id}`);
  };
  switch (op) {
    case 'add': {
      const spec = argStr(args, 'spec');
      const entity = args.entity as CadEntity | undefined
        ?? (spec ? parseCadSpec(spec).entities[0] : undefined)
        ?? halt('cad add needs entity or spec');
      if (out.entities.some((e) => e.id === entity.id)) halt(`duplicate entity ${entity.id}`);
      out.entities.push(clone(entity));
      return { ir: out, data: entity, summary: `added ${entity.kind} ${entity.id}` };
    }
    case 'remove': {
      const e = entityOf();
      out.entities = out.entities.filter((x) => x.id !== e.id);
      out.dimensions = out.dimensions.filter((d) => d.entityId !== e.id && d.otherEntityId !== e.id);
      return { ir: out, summary: `removed ${e.id}` };
    }
    case 'move': {
      const e = entityOf();
      const dx = args.x !== undefined ? sub(argRat(args, 'x'), e.x) : argRat(args, 'dx', '0');
      const dy = args.y !== undefined ? sub(argRat(args, 'y'), e.y) : argRat(args, 'dy', '0');
      e.x = add(e.x, dx); e.y = add(e.y, dy);
      if (e.points) e.points = e.points.map((p) => ({ x: add(p.x, dx), y: add(p.y, dy) }));
      return { ir: out, summary: `moved ${e.id} to ${e.x},${e.y}${out.unit}` };
    }
    case 'resize': {
      const e = entityOf();
      if (args.w !== undefined) e.w = argRat(args, 'w');
      if (args.h !== undefined) e.h = argRat(args, 'h');
      if (args.r !== undefined) { e.w = mul(argRat(args, 'r'), 2); e.h = e.w; }
      if (isNegative(e.w) || isNegative(e.h)) halt('resize to negative size');
      return { ir: out, summary: `resized ${e.id} to ${e.w}x${e.h}${out.unit}` };
    }
    case 'add_dimension': {
      const d: CadDimension = {
        id: argStr(args, 'dimensionId') ?? `dim${out.dimensions.length + 1}`,
        entityId: entityOf().id,
        axis: (argStr(args, 'axis') ?? 'width') as CadDimension['axis'],
        value: argRat(args, 'value'),
        tolerance: args.tolerance !== undefined ? argRat(args, 'tolerance') : out.tolerance,
        otherEntityId: argStr(args, 'other'),
      };
      out.dimensions.push(d);
      return { ir: out, data: d, summary: `dimension ${d.id} ${d.axis}=${d.value}±${d.tolerance}${out.unit}` };
    }
    case 'query_entities': {
      const kind = argStr(args, 'kind');
      const layer = argStr(args, 'layer');
      const found = out.entities.filter((e) => (!kind || e.kind === kind) && (!layer || e.layer === layer));
      return { ir: out, data: found, summary: `${found.length} entit(ies) matched` };
    }
    case 'inspect_drawing': {
      const report = checkCad(out);
      return {
        ir: out,
        data: {
          unit: out.unit, width: out.width, height: out.height,
          entityCount: out.entities.length,
          byKind: Object.fromEntries([...new Set(out.entities.map((e) => e.kind))]
            .map((k) => [k, out.entities.filter((e) => e.kind === k).length])),
          layers: [...new Set(out.entities.map((e) => e.layer))],
          dimensions: report.dimensions, overlaps: report.overlaps,
          clipped: report.clipped, clearanceViolations: report.clearanceViolations,
          errors: report.errors, warnings: report.warnings,
        },
        summary: `inspected ${out.entities.length} entit(ies), ${out.dimensions.length} dimension(s)`,
      };
    }
    default:
      return halt(`unknown cad edit op "${op}"`);
  }
}

// ------------------------------------------------------------------ renderers: SVG
const escXml = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const d = (v: RatInput): string => decimalString(v);
function pathData(segments: PathSegment[]): string {
  return segments.map((s) =>
    s.kind === 'Z' ? 'Z'
    : s.kind === 'C' ? `C ${d(s.c1.x)} ${d(s.c1.y)} ${d(s.c2.x)} ${d(s.c2.y)} ${d(s.to.x)} ${d(s.to.y)}`
    : s.kind === 'Q' ? `Q ${d(s.c.x)} ${d(s.c.y)} ${d(s.to.x)} ${d(s.to.y)}`
    : `${s.kind} ${d(s.to.x)} ${d(s.to.y)}`).join(' ');
}
function nodeSvg(n: VisualNode, local = false): string {
  const x = local ? '0' : n.x, y = local ? '0' : n.y;
  const cx = add(x, div(n.w, 2)), cy = add(y, div(n.h, 2));
  const style = `fill="${escXml(n.fill)}" stroke="${escXml(n.stroke)}" stroke-width="${d(n.strokeWidth)}" opacity="${d(n.opacity)}"`;
  const transform = cmp(n.rotation, 0) !== 0 && !local
    ? ` transform="rotate(${d(n.rotation)} ${d(cx)} ${d(cy)})"` : '';
  const idAttr = ` id="${escXml(n.id)}"${n.layer ? ` data-layer="${escXml(n.layer)}"` : ''}`;
  switch (n.kind) {
    case 'rect': return `<rect${idAttr} x="${d(x)}" y="${d(y)}" width="${d(n.w)}" height="${d(n.h)}" ${style}${transform}/>`;
    case 'circle': return `<circle${idAttr} cx="${d(cx)}" cy="${d(cy)}" r="${d(div(n.w, 2))}" ${style}${transform}/>`;
    case 'ellipse': return `<ellipse${idAttr} cx="${d(cx)}" cy="${d(cy)}" rx="${d(div(n.w, 2))}" ry="${d(div(n.h, 2))}" ${style}${transform}/>`;
    case 'polygon': return `<polygon${idAttr} points="${(n.points ?? []).map((p) => `${d(local ? sub(p.x, n.x) : p.x)},${d(local ? sub(p.y, n.y) : p.y)}`).join(' ')}" ${style}${transform}/>`;
    case 'line': {
      const [a, b] = n.points ?? [{ x: n.x, y: n.y }, { x: add(n.x, n.w), y: add(n.y, n.h) }];
      const stroke = n.stroke !== 'none' ? n.stroke : n.fill !== 'none' ? n.fill : '#000000';
      return `<line${idAttr} x1="${d(local ? sub(a.x, n.x) : a.x)}" y1="${d(local ? sub(a.y, n.y) : a.y)}" x2="${d(local ? sub(b.x, n.x) : b.x)}" y2="${d(local ? sub(b.y, n.y) : b.y)}" stroke="${escXml(stroke)}" stroke-width="${d(n.strokeWidth)}" opacity="${d(n.opacity)}"${transform}/>`;
    }
    case 'path': {
      const segs = local && n.segments ? n.segments.map((s) => {
        const sh = (p: Point): Point => ({ x: sub(p.x, n.x), y: sub(p.y, n.y) });
        return s.kind === 'C' ? { ...s, c1: sh(s.c1), c2: sh(s.c2), to: sh(s.to) }
          : s.kind === 'Q' ? { ...s, c: sh(s.c), to: sh(s.to) }
          : s.kind === 'Z' ? s : { ...s, to: sh(s.to) };
      }) : n.segments ?? [];
      return `<path${idAttr} d="${pathData(segs)}" ${style}${transform}/>`;
    }
    case 'text': {
      const anchor = n.direction === 'rtl' ? 'end' : 'start';
      const tx = n.direction === 'rtl' ? add(x, n.w) : x;
      return `<text${idAttr} x="${d(tx)}" y="${d(add(y, n.fontSize ?? '16'))}" font-size="${d(n.fontSize ?? '16')}" fill="${escXml(n.fill)}" opacity="${d(n.opacity)}" direction="${n.direction ?? 'ltr'}" text-anchor="${anchor}"${transform}>${escXml(n.text ?? '')}</text>`;
    }
    case 'group':
      return `<g${idAttr} opacity="${d(n.opacity)}"${transform}>${(n.children ?? []).map((c) => nodeSvg(c)).join('')}</g>`;
  }
}
export function renderVisualSvg(ir: VisualIR): string {
  const bg = ir.artboard.background
    ? `<rect x="0" y="0" width="${d(ir.artboard.w)}" height="${d(ir.artboard.h)}" fill="${escXml(ir.artboard.background)}"/>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${d(ir.artboard.w)}${ir.artboard.unit}" height="${d(ir.artboard.h)}${ir.artboard.unit}" viewBox="0 0 ${d(ir.artboard.w)} ${d(ir.artboard.h)}">${bg}${ir.nodes.map((n) => nodeSvg(n)).join('')}</svg>`;
}

// ------------------------------------------------------------------ renderers: raster + PNG
function pointInPolygon(px: number, py: number, pts: { x: number; y: number }[]): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i].x, yi = pts[i].y, xj = pts[j].x, yj = pts[j].y;
    if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function distToSegment(px: number, py: number, a: { x: number; y: number }, b: { x: number; y: number }): number {
  const dx = b.x - a.x, dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - a.x) * dx + (py - a.y) * dy) / len2));
  const ex = a.x + t * dx - px, ey = a.y + t * dy - py;
  return Math.sqrt(ex * ex + ey * ey);
}
/**
 * Own shape rasterizer (painter's algorithm, per-pixel point-in-shape with
 * inverse rotation). Text has no font engine here: it is rasterized as its
 * bounding box with a baseline bar — vector SVG/PDF carry the real glyphs.
 */
export function rasterizeNodes(
  nodes: VisualNode[], widthPx: number, heightPx: number,
  scaleX: number, scaleY: number, background?: string,
): Uint8ClampedArray {
  const w = Math.max(1, Math.min(2048, Math.floor(widthPx)));
  const h = Math.max(1, Math.min(2048, Math.floor(heightPx)));
  const rgba = new Uint8ClampedArray(w * h * 4);
  const bg = background ? parseColor(background) : null;
  if (bg) for (let i = 0; i < w * h; i++) { rgba[i * 4] = bg.r; rgba[i * 4 + 1] = bg.g; rgba[i * 4 + 2] = bg.b; rgba[i * 4 + 3] = bg.a; }
  const blend = (idx: number, c: Rgba, opacity: number) => {
    const a = (c.a / 255) * opacity;
    if (a <= 0) return;
    const dstA = rgba[idx + 3] / 255;
    const outA = a + dstA * (1 - a);
    for (let ch = 0; ch < 3; ch++) {
      const src = [c.r, c.g, c.b][ch];
      rgba[idx + ch] = outA === 0 ? 0 : Math.round((src * a + rgba[idx + ch] * dstA * (1 - a)) / outA);
    }
    rgba[idx + 3] = Math.round(outA * 255);
  };
  const drawNode = (n: VisualNode) => {
    if (n.kind === 'group') { n.children?.forEach(drawNode); return; }
    const fill = parseColor(n.fill);
    const stroke = parseColor(n.stroke);
    const opacity = rnum(n.opacity);
    const nx = rnum(n.x), ny = rnum(n.y), nw = rnum(n.w), nh = rnum(n.h);
    const cx = nx + nw / 2, cy = ny + nh / 2;
    const rot = (rnum(n.rotation) * Math.PI) / 180;
    const cos = Math.cos(-rot), sin = Math.sin(-rot);
    const pad = Math.max(nw, nh) + rnum(n.strokeWidth) + 2;
    const x0 = Math.max(0, Math.floor((cx - pad) * scaleX)), x1 = Math.min(w - 1, Math.ceil((cx + pad) * scaleX));
    const y0 = Math.max(0, Math.floor((cy - pad) * scaleY)), y1 = Math.min(h - 1, Math.ceil((cy + pad) * scaleY));
    const polyPts = n.kind === 'polygon' ? (n.points ?? []).map((p) => ({ x: rnum(p.x), y: rnum(p.y) }))
      : n.kind === 'path' && n.segments ? flattenPath(n.segments, 24).map((p) => ({ x: rnum(p.x), y: rnum(p.y) }))
      : null;
    const closed = n.kind === 'polygon' || (n.kind === 'path' && (n.segments ?? []).some((s) => s.kind === 'Z'));
    const linePts = n.kind === 'line'
      ? (n.points ?? [{ x: n.x, y: n.y }, { x: add(n.x, n.w), y: add(n.y, n.h) }]).map((p) => ({ x: rnum(p.x), y: rnum(p.y) }))
      : polyPts;
    const halfStroke = Math.max(0.5, rnum(n.strokeWidth) / 2);
    for (let py = y0; py <= y1; py++) {
      for (let px = x0; px <= x1; px++) {
        // pixel center in artboard coords, inverse-rotated about node center
        let ax = (px + 0.5) / scaleX, ay = (py + 0.5) / scaleY;
        if (rot !== 0) {
          const dx = ax - cx, dy = ay - cy;
          ax = cx + dx * cos - dy * sin; ay = cy + dx * sin + dy * cos;
        }
        let inside = false, onStroke = false;
        if (n.kind === 'rect' || n.kind === 'text') {
          inside = ax >= nx && ax <= nx + nw && ay >= ny && ay <= ny + nh;
          if (n.kind === 'text') {
            // bbox outline + baseline bar (no font rasterizer; see docstring)
            const fs = rnum(n.fontSize ?? '16');
            inside = inside && (ax - nx < 1 || nx + nw - ax < 1 || ay - ny < 1 || ny + nh - ay < 1
              || Math.abs(ay - (ny + fs)) < Math.max(1, fs / 12));
          } else if (inside) {
            onStroke = ax - nx < halfStroke * 2 || nx + nw - ax < halfStroke * 2
              || ay - ny < halfStroke * 2 || ny + nh - ay < halfStroke * 2;
          }
        } else if (n.kind === 'circle' || n.kind === 'ellipse') {
          const rx = nw / 2, ry = nh / 2;
          if (rx > 0 && ry > 0) {
            const v = ((ax - cx) / rx) ** 2 + ((ay - cy) / ry) ** 2;
            inside = v <= 1;
            onStroke = inside && v > (1 - halfStroke / Math.min(rx, ry)) ** 2;
          }
        } else if (polyPts && closed) {
          inside = pointInPolygon(ax, ay, polyPts);
          if (linePts) onStroke = linePts.some((p, i) => i > 0 && distToSegment(ax, ay, linePts[i - 1], p) <= halfStroke);
        } else if (linePts) {
          onStroke = linePts.some((p, i) => i > 0 && distToSegment(ax, ay, linePts[i - 1], p) <= halfStroke);
          inside = onStroke;
        }
        if (!inside) continue;
        const idx = (py * w + px) * 4;
        if (onStroke && stroke) blend(idx, stroke, opacity);
        else if (fill) blend(idx, fill, opacity);
        else if (stroke && onStroke) blend(idx, stroke, opacity);
      }
    }
  };
  nodes.forEach(drawNode);
  return rgba;
}
const pxSize = (value: RatStr, unit: LengthUnit): number =>
  Math.max(1, Math.min(2048, Math.round(rnum(convertLength(value, unit, 'px')))));
export function renderVisualPng(ir: VisualIR): Uint8Array {
  const wPx = pxSize(ir.artboard.w, ir.artboard.unit);
  const hPx = pxSize(ir.artboard.h, ir.artboard.unit);
  const rgba = rasterizeNodes(ir.nodes, wPx, hPx,
    wPx / rnum(ir.artboard.w), hPx / rnum(ir.artboard.h), ir.artboard.background);
  return encodeRgbaToPng(rgba, wPx, hPx);
}

// ------------------------------------------------------------------ renderers: PDF 1.4 vector
function pdfColor(c: Rgba): string {
  return `${(c.r / 255).toFixed(4)} ${(c.g / 255).toFixed(4)} ${(c.b / 255).toFixed(4)}`;
}
function pdfNode(n: VisualNode, pageHpt: number, k: number): string {
  // k: artboard unit -> pt. PDF origin bottom-left, y up.
  const X = (v: RatStr) => (rnum(v) * k).toFixed(3);
  const Y = (v: RatStr) => (pageHpt - rnum(v) * k).toFixed(3);
  const fill = parseColor(n.fill), stroke = parseColor(n.stroke);
  const paint = fill && stroke ? 'B' : fill ? 'f' : stroke ? 'S' : 'n';
  let ops = '';
  if (fill) ops += `${pdfColor(fill)} rg\n`;
  if (stroke) ops += `${pdfColor(stroke)} RG ${(rnum(n.strokeWidth) * k).toFixed(3)} w\n`;
  const cx = add(n.x, div(n.w, 2)), cy = add(n.y, div(n.h, 2));
  switch (n.kind) {
    case 'rect':
      ops += `${X(n.x)} ${Y(add(n.y, n.h))} ${(rnum(n.w) * k).toFixed(3)} ${(rnum(n.h) * k).toFixed(3)} re ${paint}\n`;
      break;
    case 'circle':
    case 'ellipse': {
      const rx = rnum(div(n.w, 2)) * k, ry = rnum(div(n.h, 2)) * k;
      const ccx = rnum(cx) * k, ccy = pageHpt - rnum(cy) * k, c = 0.5522847498;
      ops += `${(ccx + rx).toFixed(3)} ${ccy.toFixed(3)} m `
        + `${(ccx + rx).toFixed(3)} ${(ccy + c * ry).toFixed(3)} ${(ccx + c * rx).toFixed(3)} ${(ccy + ry).toFixed(3)} ${ccx.toFixed(3)} ${(ccy + ry).toFixed(3)} c `
        + `${(ccx - c * rx).toFixed(3)} ${(ccy + ry).toFixed(3)} ${(ccx - rx).toFixed(3)} ${(ccy + c * ry).toFixed(3)} ${(ccx - rx).toFixed(3)} ${ccy.toFixed(3)} c `
        + `${(ccx - rx).toFixed(3)} ${(ccy - c * ry).toFixed(3)} ${(ccx - c * rx).toFixed(3)} ${(ccy - ry).toFixed(3)} ${ccx.toFixed(3)} ${(ccy - ry).toFixed(3)} c `
        + `${(ccx + c * rx).toFixed(3)} ${(ccy - ry).toFixed(3)} ${(ccx + rx).toFixed(3)} ${(ccy - c * ry).toFixed(3)} ${(ccx + rx).toFixed(3)} ${ccy.toFixed(3)} c h ${paint}\n`;
      break;
    }
    case 'polygon':
    case 'line': {
      const pts = n.points ?? [{ x: n.x, y: n.y }, { x: add(n.x, n.w), y: add(n.y, n.h) }];
      if (pts.length) {
        ops += `${X(pts[0].x)} ${Y(pts[0].y)} m ` + pts.slice(1).map((p) => `${X(p.x)} ${Y(p.y)} l`).join(' ')
          + ` ${n.kind === 'polygon' ? 'h ' : ''}${n.kind === 'line' ? 'S' : paint}\n`;
      }
      break;
    }
    case 'path': {
      for (const s of n.segments ?? []) {
        if (s.kind === 'M') ops += `${X(s.to.x)} ${Y(s.to.y)} m `;
        else if (s.kind === 'L') ops += `${X(s.to.x)} ${Y(s.to.y)} l `;
        else if (s.kind === 'C') ops += `${X(s.c1.x)} ${Y(s.c1.y)} ${X(s.c2.x)} ${Y(s.c2.y)} ${X(s.to.x)} ${Y(s.to.y)} c `;
        else if (s.kind === 'Q') ops += `${X(s.c.x)} ${Y(s.c.y)} ${X(s.c.x)} ${Y(s.c.y)} ${X(s.to.x)} ${Y(s.to.y)} c `;
        else ops += 'h ';
      }
      ops += `${paint}\n`;
      break;
    }
    case 'text': {
      // UTF-16BE hex string; Arabic is contextually shaped + BiDi visual-ordered
      // (presentation forms, lam-alef) so extraction/renderers see clean glyphs.
      // Base-14 Helvetica renders Latin; Arabic glyphs need an embedded font
      // (documented limitation, shaped text bytes preserved exactly).
      const shaped = /[\u0600-\u06FF]/.test(n.text ?? '') ? shapeArabicForPdf(n.text ?? '') : (n.text ?? '');
      const hex = [...shaped].map((ch) => ch.charCodeAt(0).toString(16).padStart(4, '0')).join('');
      const fs = rnum(n.fontSize ?? '16') * k;
      ops += `BT /F1 ${fs.toFixed(3)} Tf ${X(n.x)} ${Y(add(n.y, n.fontSize ?? '16'))} Td <${hex}> Tj ET\n`;
      break;
    }
    case 'group':
      ops += (n.children ?? []).map((c) => pdfNode(c, pageHpt, k)).join('');
      break;
  }
  if (cmp(n.rotation, 0) !== 0 && n.kind !== 'group') {
    const rad = (rnum(n.rotation) * Math.PI) / 180;
    const ccx = rnum(cx) * k, ccy = pageHpt - rnum(cy) * k;
    const cos = Math.cos(-rad), sin = Math.sin(-rad); // y-flip negates angle
    const e = ccx - (cos * ccx - sin * ccy), f = ccy - (sin * ccx + cos * ccy);
    ops = `q ${cos.toFixed(6)} ${sin.toFixed(6)} ${(-sin).toFixed(6)} ${cos.toFixed(6)} ${e.toFixed(3)} ${f.toFixed(3)} cm\n${ops}Q\n`;
  }
  return ops;
}
export function renderVisualPdf(ir: VisualIR): Uint8Array {
  const k = rnum(convertLength('1', ir.artboard.unit, 'pt'));
  const pageW = rnum(ir.artboard.w) * k, pageH = rnum(ir.artboard.h) * k;
  let content = '';
  const bg = ir.artboard.background ? parseColor(ir.artboard.background) : null;
  if (bg) content += `${pdfColor(bg)} rg 0 0 ${pageW.toFixed(3)} ${pageH.toFixed(3)} re f\n`;
  content += ir.nodes.map((n) => pdfNode(n, pageH, k)).join('');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW.toFixed(3)} ${pageH.toFixed(3)}] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>`,
    `<< /Length ${content.length} >>\nstream\n${content}endstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
  ];
  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xrefAt = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
    + offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')
    + `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefAt}\n%%EOF\n`;
  return new TextEncoder().encode(pdf); // content is ASCII-only by construction
}

// ------------------------------------------------------------------ renderers: motion
function smilValues<T>(items: { time: RatStr; value: T }[], duration: RatStr): { keyTimes: string; values: T[] } {
  return {
    keyTimes: items.map((i) => decimalString(clampR(div(i.time, duration), 0, 1))).join(';'),
    values: items.map((i) => i.value),
  };
}
function splineAttrs(easings: string[]): string {
  // SMIL calcMode=spline needs one keySpline per interval; linear => 0 0 1 1.
  const splines = easings.map((e) => {
    const p = parseEasing(e);
    return p.kind === 'cubic-bezier'
      ? `${decimalString(p.x1)} ${decimalString(p.y1)} ${decimalString(p.x2)} ${decimalString(p.y2)}`
      : '0 0 1 1';
  });
  return splines.length ? ` calcMode="spline" keySplines="${splines.join(';')}"` : '';
}
export function renderMotionSvg(ir: MotionIR): string {
  const dur = `${decimalString(ir.duration)}s`;
  const layers = ir.layers.map((layer) => {
    const shape = nodeSvg({ ...layer.node, x: '0', y: '0', rotation: '0', opacity: '1' }, true);
    const anims: string[] = [];
    const propKfs = (key: 'x' | 'y' | 'scale' | 'rotation' | 'opacity') =>
      layer.keyframes.filter((k) => k.props[key] !== undefined)
        .map((k) => ({ time: k.time, value: k.props[key]!, easing: k.easing }));
    const xK = propKfs('x'), yK = propKfs('y');
    if (xK.length || yK.length) {
      const times = [...new Set([...xK, ...yK].map((k) => k.time))].sort((a, b) => cmp(a, b));
      const items = times.map((t) => {
        const ev = evaluateLayerAt(layer, t);
        return { time: t, value: `${decimalString(ev.x)} ${decimalString(ev.y)}` };
      });
      const { keyTimes, values } = smilValues(items, ir.duration);
      anims.push(`<animateTransform attributeName="transform" type="translate" values="${values.join(';')}" keyTimes="${keyTimes}" dur="${dur}" repeatCount="indefinite"${splineAttrs(times.slice(0, -1).map((t) => layer.keyframes.find((k) => cmp(k.time, t) === 0)?.easing ?? 'linear'))}/>`);
    }
    const sK = propKfs('scale');
    if (sK.length) {
      const { keyTimes, values } = smilValues(sK.map((k) => ({ time: k.time, value: decimalString(k.value) })), ir.duration);
      anims.push(`<animateTransform attributeName="transform" type="scale" additive="sum" values="${values.join(';')}" keyTimes="${keyTimes}" dur="${dur}" repeatCount="indefinite"${splineAttrs(sK.slice(0, -1).map((k) => k.easing))}/>`);
    }
    const rK = propKfs('rotation');
    if (rK.length) {
      const cx = div(layer.node.w, 2), cy = div(layer.node.h, 2);
      const { keyTimes, values } = smilValues(
        rK.map((k) => ({ time: k.time, value: `${decimalString(k.value)} ${decimalString(cx)} ${decimalString(cy)}` })), ir.duration);
      anims.push(`<animateTransform attributeName="transform" type="rotate" additive="sum" values="${values.join(';')}" keyTimes="${keyTimes}" dur="${dur}" repeatCount="indefinite"${splineAttrs(rK.slice(0, -1).map((k) => k.easing))}/>`);
    }
    const oK = propKfs('opacity');
    if (oK.length) {
      const { keyTimes, values } = smilValues(oK.map((k) => ({ time: k.time, value: decimalString(k.value) })), ir.duration);
      anims.push(`<animate attributeName="opacity" values="${values.join(';')}" keyTimes="${keyTimes}" dur="${dur}" repeatCount="indefinite"${splineAttrs(oK.slice(0, -1).map((k) => k.easing))}/>`);
    }
    const fK = layer.keyframes.filter((k) => k.props.fill !== undefined);
    if (fK.length) {
      const { keyTimes, values } = smilValues(fK.map((k) => ({ time: k.time, value: k.props.fill! })), ir.duration);
      anims.push(`<animate attributeName="fill" values="${values.join(';')}" keyTimes="${keyTimes}" dur="${dur}" repeatCount="indefinite"/>`);
    }
    const base = evaluateLayerAt(layer, layer.clip.start);
    return `<g id="${escXml(layer.id)}" transform="translate(${decimalString(base.x)} ${decimalString(base.y)})" opacity="${decimalString(layer.node.opacity)}">${anims.join('')}${shape}</g>`;
  });
  const bg = ir.background
    ? `<rect x="0" y="0" width="${d(ir.w)}" height="${d(ir.h)}" fill="${escXml(ir.background)}"/>` : '';
  // CSS keyframes mirror for players without SMIL: clip visibility windows.
  const css = ir.layers.map((l) => {
    const from = decimalString(mul(div(l.clip.start, ir.duration), 100));
    const to = decimalString(mul(div(add(l.clip.start, l.clip.duration), ir.duration), 100));
    return `@keyframes clip-${l.id.replace(/[^\w-]/g, '_')}{0%{visibility:hidden}${from}%{visibility:visible}${to}%{visibility:hidden}100%{visibility:hidden}}`
      + `#${l.id.replace(/[^\w-]/g, '_')}{animation:clip-${l.id.replace(/[^\w-]/g, '_')} ${dur} linear infinite}`;
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${d(ir.w)}${ir.unit}" height="${d(ir.h)}${ir.unit}" viewBox="0 0 ${d(ir.w)} ${d(ir.h)}"><style>${css}</style>${bg}${layers.join('')}</svg>`;
}

export interface LottieDocument {
  v: string; fr: number; ip: number; op: number; w: number; h: number; nm: string;
  layers: Record<string, unknown>[];
}
export function renderLottie(ir: MotionIR): LottieDocument {
  const fps = rnum(ir.fps);
  const totalFrames = Number(durationFrames(ir.duration, ir.fps));
  const frameOf = (t: RatStr) => Number(frameAtTime(t, ir.fps));
  const animated = (
    layer: MotionLayer, key: 'x' | 'y' | 'scale' | 'rotation' | 'opacity',
    fallback: RatStr, map: (v: RatStr) => number[],
  ): Record<string, unknown> => {
    const kfs = layer.keyframes.filter((k) => k.props[key] !== undefined);
    if (!kfs.length) return { a: 0, k: map(fallback) };
    return {
      a: 1,
      k: kfs.map((k, i) => {
        const e = parseEasing(k.easing);
        const handles = e.kind === 'cubic-bezier'
          ? { o: { x: [rnum(e.x1)], y: [rnum(e.y1)] }, i: { x: [rnum(e.x2)], y: [rnum(e.y2)] } }
          : { o: { x: [0], y: [0] }, i: { x: [1], y: [1] } };
        return {
          t: frameOf(k.time), s: map(k.props[key]!),
          ...(i + 1 < kfs.length ? { e: map(kfs[i + 1].props[key]!), ...handles } : {}),
        };
      }),
    };
  };
  const shapeOf = (layer: MotionLayer): Record<string, unknown>[] => {
    const n = layer.node;
    const fill = parseColor(n.fill) ?? { r: 0, g: 0, b: 0, a: 0 };
    const fillKfs = layer.keyframes.filter((k) => k.props.fill !== undefined);
    const fillProp = fillKfs.length
      ? {
          a: 1,
          k: fillKfs.map((k, i) => {
            const c = parseColor(k.props.fill!) ?? fill;
            const next = fillKfs[i + 1] ? parseColor(fillKfs[i + 1].props.fill!) ?? fill : null;
            return {
              t: frameOf(k.time), s: [c.r / 255, c.g / 255, c.b / 255, c.a / 255],
              ...(next ? { e: [next.r / 255, next.g / 255, next.b / 255, next.a / 255], o: { x: [0], y: [0] }, i: { x: [1], y: [1] } } : {}),
            };
          }),
        }
      : { a: 0, k: [fill.r / 255, fill.g / 255, fill.b / 255, fill.a / 255] };
    const geom: Record<string, unknown> =
      n.kind === 'circle' || n.kind === 'ellipse'
        ? { ty: 'el', p: { a: 0, k: [rnum(div(n.w, 2)), rnum(div(n.h, 2))] }, s: { a: 0, k: [rnum(n.w), rnum(n.h)] } }
        : n.kind === 'polygon' || n.kind === 'path' || n.kind === 'line'
          ? {
              ty: 'sh',
              ks: {
                a: 0,
                k: {
                  c: n.kind === 'polygon' || (n.segments ?? []).some((s) => s.kind === 'Z'),
                  v: (n.kind === 'path' && n.segments ? flattenPath(n.segments, 16) : n.points ?? [])
                    .map((p) => [rnum(sub(p.x, n.x)), rnum(sub(p.y, n.y))]),
                  i: [], o: [],
                },
              },
            }
          : { ty: 'rc', p: { a: 0, k: [rnum(div(n.w, 2)), rnum(div(n.h, 2))] }, s: { a: 0, k: [rnum(n.w), rnum(n.h)] }, r: { a: 0, k: 0 } };
    return [{ ty: 'gr', nm: layer.id, it: [geom, { ty: 'fl', c: fillProp, o: { a: 0, k: 100 } },
      { ty: 'tr', p: { a: 0, k: [0, 0] }, a: { a: 0, k: [0, 0] }, s: { a: 0, k: [100, 100] }, r: { a: 0, k: 0 }, o: { a: 0, k: 100 } }] }];
  };
  return {
    v: '5.7.4', fr: fps, ip: 0, op: totalFrames,
    w: pxSize(ir.w, ir.unit), h: pxSize(ir.h, ir.unit), nm: 'artcraft-motion',
    layers: ir.layers.map((layer, idx) => ({
      ddd: 0, ind: idx + 1, ty: 4, nm: layer.name ?? layer.id, sr: 1,
      ks: {
        o: animated(layer, 'opacity', layer.node.opacity, (v) => [rnum(v) * 100]),
        r: animated(layer, 'rotation', layer.node.rotation, (v) => [rnum(v)]),
        p: (() => {
          const xK = layer.keyframes.filter((k) => k.props.x !== undefined);
          const yK = layer.keyframes.filter((k) => k.props.y !== undefined);
          if (!xK.length && !yK.length) return { a: 0, k: [rnum(layer.node.x), rnum(layer.node.y), 0] };
          const times = [...new Set([...xK, ...yK].map((k) => k.time))].sort((a, b) => cmp(a, b));
          return {
            a: 1,
            k: times.map((t, i) => {
              const ev = evaluateLayerAt(layer, t);
              const nextEv = times[i + 1] ? evaluateLayerAt(layer, times[i + 1]) : null;
              return {
                t: frameOf(t), s: [rnum(ev.x), rnum(ev.y), 0],
                ...(nextEv ? { e: [rnum(nextEv.x), rnum(nextEv.y), 0], o: { x: [0], y: [0] }, i: { x: [1], y: [1] } } : {}),
              };
            }),
          };
        })(),
        a: { a: 0, k: [0, 0, 0] },
        s: animated(layer, 'scale', '1', (v) => [rnum(v) * 100, rnum(v) * 100, 100]),
      },
      ao: 0, shapes: shapeOf(layer),
      ip: frameOf(layer.clip.start),
      op: Math.min(totalFrames, frameOf(add(layer.clip.start, layer.clip.duration))),
      st: frameOf(layer.clip.start), bm: 0,
    })),
  };
}

// APNG: PNG signature + IHDR + acTL + per-frame fcTL (+IDAT first, fdAT rest).
function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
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
export function renderApng(ir: MotionIR, maxFrames = 240): Uint8Array {
  const total = Number(durationFrames(ir.duration, ir.fps));
  const frames = Math.max(1, Math.min(total, maxFrames));
  const wPx = pxSize(ir.w, ir.unit), hPx = pxSize(ir.h, ir.unit);
  const scaleX = wPx / rnum(ir.w), scaleY = hPx / rnum(ir.h);
  // Frame delay = 1/fps exactly as delay_num/delay_den (fps rational inverted).
  const fpsRat = ir.fps.includes('/') ? ir.fps.split('/').map(BigInt) : [BigInt(ir.fps), 1n];
  let delayNum = Number(fpsRat[1]), delayDen = Number(fpsRat[0]);
  if (delayDen > 65535 || delayNum > 65535) { // APNG fields are u16; rescale
    const g = Math.max(delayNum, delayDen) / 65535;
    delayNum = Math.max(1, Math.round(delayNum / g)); delayDen = Math.max(1, Math.round(delayDen / g));
  }
  const parts: Uint8Array[] = [new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])];
  const ihdr = new Uint8Array(13);
  const ihdrView = new DataView(ihdr.buffer);
  ihdrView.setUint32(0, wPx); ihdrView.setUint32(4, hPx);
  ihdr[8] = 8; ihdr[9] = 6;
  parts.push(pngChunk('IHDR', ihdr));
  const actl = new Uint8Array(8);
  new DataView(actl.buffer).setUint32(0, frames);
  new DataView(actl.buffer).setUint32(4, 0); // loop forever
  parts.push(pngChunk('acTL', actl));
  let seq = 0;
  for (let f = 0; f < frames; f++) {
    const t = div(String(f), ir.fps);
    const nodes: VisualNode[] = [];
    for (const layer of ir.layers) {
      const ev = evaluateLayerAt(layer, t);
      if (!ev.visible) continue;
      const node = clone(layer.node);
      const dx = sub(ev.x, node.x), dy = sub(ev.y, node.y);
      shiftNode(node, dx, dy);
      if (cmp(ev.scale, 1) !== 0) {
        const c = boxCenter(nodeBox(node));
        node.w = mul(node.w, ev.scale); node.h = mul(node.h, ev.scale);
        moveNodeTo(node, sub(c.x, div(node.w, 2)), sub(c.y, div(node.h, 2)));
      }
      node.rotation = ev.rotation;
      node.opacity = ev.opacity;
      node.fill = ev.fill;
      nodes.push(node);
    }
    const rgba = rasterizeNodes(nodes, wPx, hPx, scaleX, scaleY, ir.background);
    const idat = extractIdat(encodeRgbaToPng(rgba, wPx, hPx));
    const fctl = new Uint8Array(26);
    const fv = new DataView(fctl.buffer);
    fv.setUint32(0, seq++);
    fv.setUint32(4, wPx); fv.setUint32(8, hPx);
    fv.setUint32(12, 0); fv.setUint32(16, 0);
    fv.setUint16(20, delayNum); fv.setUint16(22, delayDen);
    fctl[24] = 0; // dispose: none
    fctl[25] = 0; // blend: source
    parts.push(pngChunk('fcTL', fctl));
    if (f === 0) {
      parts.push(pngChunk('IDAT', idat));
    } else {
      const fdat = new Uint8Array(4 + idat.length);
      new DataView(fdat.buffer).setUint32(0, seq++);
      fdat.set(idat, 4);
      parts.push(pngChunk('fdAT', fdat));
    }
  }
  parts.push(pngChunk('IEND', new Uint8Array(0)));
  const totalLen = parts.reduce((s, p) => s + p.length, 0);
  const out = new Uint8Array(totalLen);
  let off = 0;
  for (const p of parts) { out.set(p, off); off += p.length; }
  return out;
}

// ------------------------------------------------------------------ renderers: CAD
export function renderCadDxf(ir: CadIR): string {
  // DXF is y-up; IR is y-down, so flip about drawing height.
  const Y = (y: RatStr) => decimalString(sub(ir.height, y));
  const lines: string[] = [
    '0', 'SECTION', '2', 'HEADER',
    '9', '$INSUNITS', '70', ir.unit === 'mm' ? '4' : '5',
    '9', '$MEASUREMENT', '70', '1',
    '0', 'ENDSEC',
    '0', 'SECTION', '2', 'ENTITIES',
  ];
  const ent = (type: string, layer: string, body: string[]) =>
    lines.push('0', type, '8', layer, ...body);
  for (const e of ir.entities) {
    const c = boxCenter(nodeBox(e));
    if (e.kind === 'rect') {
      const corners = [
        { x: e.x, y: e.y }, { x: add(e.x, e.w), y: e.y },
        { x: add(e.x, e.w), y: add(e.y, e.h) }, { x: e.x, y: add(e.y, e.h) },
      ];
      ent('LWPOLYLINE', e.layer, [
        '90', '4', '70', '1',
        ...corners.flatMap((p) => ['10', d(p.x), '20', Y(p.y)]),
      ]);
    } else if (e.kind === 'circle') {
      ent('CIRCLE', e.layer, ['10', d(c.x), '20', Y(c.y), '30', '0', '40', d(div(e.w, 2))]);
    } else if (e.kind === 'ellipse') {
      ent('ELLIPSE', e.layer, [
        '10', d(c.x), '20', Y(c.y), '30', '0',
        '11', d(div(e.w, 2)), '21', '0', '31', '0',
        '40', decimalString(div(e.h, e.w)), '41', '0', '42', '6.283185307179586',
      ]);
    } else if (e.kind === 'line' || e.kind === 'polygon') {
      const pts = e.points ?? [{ x: e.x, y: e.y }, { x: add(e.x, e.w), y: add(e.y, e.h) }];
      if (e.kind === 'line' && pts.length === 2) {
        ent('LINE', e.layer, ['10', d(pts[0].x), '20', Y(pts[0].y), '30', '0',
          '11', d(pts[1].x), '21', Y(pts[1].y), '31', '0']);
      } else {
        ent('LWPOLYLINE', e.layer, [
          '90', String(pts.length), '70', e.kind === 'polygon' ? '1' : '0',
          ...pts.flatMap((p) => ['10', d(p.x), '20', Y(p.y)]),
        ]);
      }
    } else if (e.kind === 'point') {
      ent('POINT', e.layer, ['10', d(e.x), '20', Y(e.y), '30', '0']);
    } else if (e.kind === 'text') {
      ent('TEXT', e.layer, ['10', d(e.x), '20', Y(add(e.y, e.h)), '30', '0',
        '40', d(maxR(e.h, '1')), '1', e.label ?? e.id]);
    }
    if (e.label && e.kind !== 'text')
      ent('TEXT', e.layer, ['10', d(e.x), '20', Y(e.y), '30', '0', '40', '2.5', '1', e.label]);
  }
  for (const dim of ir.dimensions) {
    const e = ir.entities.find((x) => x.id === dim.entityId)!;
    const measured = measureDimension(ir, dim);
    const horizontal = dim.axis === 'width' || dim.axis === 'diameter' || dim.axis === 'distance';
    ent('DIMENSION', 'dimensions', [
      '2', dim.id, '70', horizontal ? '0' : '1',
      '10', d(e.x), '20', Y(add(e.y, e.h)), '30', '0',
      '13', d(e.x), '23', Y(e.y), '33', '0',
      '14', d(horizontal ? add(e.x, e.w) : e.x), '24', Y(horizontal ? e.y : add(e.y, e.h)), '34', '0',
      '1', `${decimalString(dim.value)} +/- ${decimalString(dim.tolerance)} ${ir.unit} (measured ${decimalString(measured)})`,
    ]);
  }
  lines.push('0', 'ENDSEC', '0', 'EOF');
  return lines.join('\n') + '\n';
}
export function renderCadSvg(ir: CadIR): string {
  // Dimensioned SVG: drawing scaled to px, dimension lines + tolerance labels.
  const scale = rnum(convertLength('1', ir.unit, 'px'));
  const margin = 40;
  const wPx = rnum(ir.width) * scale + margin * 2;
  const hPx = rnum(ir.height) * scale + margin * 2;
  const X = (v: RatStr) => (margin + rnum(v) * scale).toFixed(3);
  const Y = (v: RatStr) => (margin + rnum(v) * scale).toFixed(3);
  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${wPx.toFixed(1)}" height="${hPx.toFixed(1)}" viewBox="0 0 ${wPx.toFixed(1)} ${hPx.toFixed(1)}">`,
    `<rect x="${margin}" y="${margin}" width="${(rnum(ir.width) * scale).toFixed(3)}" height="${(rnum(ir.height) * scale).toFixed(3)}" fill="none" stroke="#888" stroke-dasharray="4 3"/>`,
  ];
  for (const e of ir.entities) {
    const c = boxCenter(nodeBox(e));
    if (e.kind === 'rect')
      parts.push(`<rect id="${escXml(e.id)}" data-layer="${escXml(e.layer)}" x="${X(e.x)}" y="${Y(e.y)}" width="${(rnum(e.w) * scale).toFixed(3)}" height="${(rnum(e.h) * scale).toFixed(3)}" fill="none" stroke="#000"/>`);
    else if (e.kind === 'circle')
      parts.push(`<circle id="${escXml(e.id)}" data-layer="${escXml(e.layer)}" cx="${X(c.x)}" cy="${Y(c.y)}" r="${(rnum(div(e.w, 2)) * scale).toFixed(3)}" fill="none" stroke="#000"/>`);
    else if (e.kind === 'ellipse')
      parts.push(`<ellipse id="${escXml(e.id)}" cx="${X(c.x)}" cy="${Y(c.y)}" rx="${(rnum(div(e.w, 2)) * scale).toFixed(3)}" ry="${(rnum(div(e.h, 2)) * scale).toFixed(3)}" fill="none" stroke="#000"/>`);
    else if (e.kind === 'line' || e.kind === 'polygon') {
      const pts = e.points ?? [{ x: e.x, y: e.y }, { x: add(e.x, e.w), y: add(e.y, e.h) }];
      const attr = pts.map((p) => `${X(p.x)},${Y(p.y)}`).join(' ');
      parts.push(e.kind === 'polygon'
        ? `<polygon id="${escXml(e.id)}" points="${attr}" fill="none" stroke="#000"/>`
        : `<polyline id="${escXml(e.id)}" points="${attr}" fill="none" stroke="#000"/>`);
    } else if (e.kind === 'point')
      parts.push(`<circle id="${escXml(e.id)}" cx="${X(e.x)}" cy="${Y(e.y)}" r="2" fill="#000"/>`);
    if (e.label)
      parts.push(`<text x="${X(e.x)}" y="${Y(e.y)}" font-size="11" fill="#000">${escXml(e.label)}</text>`);
  }
  ir.dimensions.forEach((dim, i) => {
    const e = ir.entities.find((x) => x.id === dim.entityId)!;
    const measured = measureDimension(ir, dim);
    const label = `${decimalString(dim.value)} ±${decimalString(dim.tolerance)} ${ir.unit} (measured ${decimalString(measured)})`;
    const off = 14 + i * 16;
    if (dim.axis === 'width' || dim.axis === 'diameter') {
      const y = margin + rnum(add(e.y, e.h)) * scale + off;
      parts.push(`<g stroke="#06c" fill="#06c"><line x1="${X(e.x)}" y1="${y.toFixed(3)}" x2="${X(add(e.x, e.w))}" y2="${y.toFixed(3)}"/>`
        + `<line x1="${X(e.x)}" y1="${Y(add(e.y, e.h))}" x2="${X(e.x)}" y2="${y.toFixed(3)}" stroke-dasharray="2 2"/>`
        + `<line x1="${X(add(e.x, e.w))}" y1="${Y(add(e.y, e.h))}" x2="${X(add(e.x, e.w))}" y2="${y.toFixed(3)}" stroke-dasharray="2 2"/>`
        + `<text x="${X(boxCenter(nodeBox(e)).x)}" y="${(y - 3).toFixed(3)}" font-size="11" text-anchor="middle" stroke="none">${escXml(label)}</text></g>`);
    } else if (dim.axis === 'height' || dim.axis === 'radius') {
      const x = margin + rnum(add(e.x, e.w)) * scale + off;
      parts.push(`<g stroke="#06c" fill="#06c"><line x1="${x.toFixed(3)}" y1="${Y(e.y)}" x2="${x.toFixed(3)}" y2="${Y(add(e.y, e.h))}"/>`
        + `<text x="${(x + 3).toFixed(3)}" y="${Y(boxCenter(nodeBox(e)).y)}" font-size="11" stroke="none">${escXml(label)}</text></g>`);
    } else {
      parts.push(`<text x="${margin}" y="${(hPx - 8 - i * 14).toFixed(3)}" font-size="11" fill="#06c">${escXml(dim.id)}: ${escXml(label)}</text>`);
    }
  });
  parts.push('</svg>');
  return parts.join('');
}

// ------------------------------------------------------------------ unified dispatch
const MIME: Record<string, string> = {
  svg: 'image/svg+xml', png: 'image/png', pdf: 'application/pdf',
  json: 'application/json', lottie: 'application/json',
  apng: 'image/apng', dxf: 'application/dxf',
};
const safeName = (raw: string): string => raw.replace(/[^\w\u0600-\u06FF-]+/g, '-').replace(/^-+|-+$/g, '') || 'artcraft';
function artifact(name: string, format: string, bytes: Uint8Array | string): Artifact {
  const ext = format === 'lottie' ? 'json' : format;
  return {
    fileName: `${safeName(name)}.${ext}`,
    mimeType: MIME[format] ?? 'application/octet-stream',
    bytes: typeof bytes === 'string' ? new TextEncoder().encode(bytes) : bytes,
  };
}
function invariantOptions(args: Args): InvariantOptions {
  const inv = (args.invariants as Args) ?? {};
  return {
    forbidOverlap: Boolean(args.forbidOverlap ?? args.strict ?? inv.forbidOverlap),
    forbidClipping: Boolean(args.forbidClipping ?? args.strict ?? inv.forbidClipping),
  };
}
function checkDoc(doc: CraftDoc, opts: InvariantOptions): CraftReport {
  const reports = [
    doc.visual ? checkVisual(doc.visual, opts) : null,
    doc.motion ? checkMotion(doc.motion, opts) : null,
    doc.cad ? checkCad(doc.cad, opts) : null,
  ].filter(Boolean) as CraftReport[];
  const merged = emptyReport();
  for (const r of reports) {
    merged.checks.push(...r.checks);
    merged.overlaps.push(...r.overlaps);
    merged.clipped.push(...r.clipped);
    merged.errors.push(...r.errors);
    merged.warnings.push(...r.warnings);
    if (r.dimensions) merged.dimensions = r.dimensions;
    if (r.clearanceViolations) merged.clearanceViolations = r.clearanceViolations;
  }
  merged.ok = merged.errors.length === 0;
  return merged;
}
/** Commit a new doc through the journal with invariant preview; on failure
 *  the journal auto-rolls-back and this HALTs, leaving `state` untouched. */
function commitDoc(state: CraftArtState, doc: CraftDoc, label: string, opts: InvariantOptions): CraftArtState {
  const begun = journalBegin(state.journal, label);
  const preview = journalPreview(begun, doc, (candidate) => {
    const report = checkDoc(candidate, opts);
    return report.ok ? { ok: true } : { ok: false, errors: report.errors };
  });
  if (!preview.ok) halt(`invariant failed, rolled back: ${preview.errors.join('; ')}`);
  const journal = journalCommit(preview.journal);
  return { ...journal.present, journal };
}
function structuredVisual(args: Args): VisualIR {
  const nodes = args.nodes as VisualNode[] | undefined;
  if (!nodes?.length) halt('visual.create needs spec= or nodes[]');
  const unit = args.unit ? parseLengthUnit(String(args.unit)) : 'px';
  const ext = pointsBBox(nodes.flatMap((n) => [{ x: n.x, y: n.y }, { x: add(n.x, n.w), y: add(n.y, n.h) }]));
  return {
    kind: 'visual',
    artboard: {
      w: args.w !== undefined ? argRat(args, 'w') : maxR(boxRight(ext), '1'),
      h: args.h !== undefined ? argRat(args, 'h') : maxR(boxBottom(ext), '1'),
      unit, background: argStr(args, 'background'),
    },
    nodes: clone(nodes),
    constraints: (args.constraints as LayoutConstraint[]) ?? [],
  };
}

export function executeCraftArtCommand(
  command: string,
  args: Args = {},
  state: CraftArtState = createCraftArtState(),
): CraftArtResult {
  const name = argStr(args, 'name') ?? 'artcraft';
  const opts = invariantOptions(args);
  const formats = (): string[] => {
    const f = args.formats ?? args.format;
    if (Array.isArray(f)) return f.map((x) => String(x).toLowerCase());
    if (typeof f === 'string') return f.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
    return [];
  };
  const done = (
    nextState: CraftArtState, summary: string,
    artifacts: Artifact[] = [], data?: unknown,
  ): CraftArtResult => ({
    state: nextState, artifacts, data, summary,
    report: checkDoc(nextState, opts),
  });

  switch (command) {
    case 'visual.create': {
      const ir = args.spec ? parseVisualSpec(String(args.spec)) : structuredVisual(args);
      const next = commitDoc(state, { ...state, visual: ir }, 'visual.create', opts);
      return done(next, `visual created: ${ir.nodes.length} node(s), artboard ${ir.artboard.w}x${ir.artboard.h}${ir.artboard.unit}`, [], ir);
    }
    case 'visual.edit': {
      if (!state.visual) halt('visual.edit before visual.create');
      const op = argStr(args, 'op') ?? halt('visual.edit needs op');
      const outcome = applyVisualEdit(state.visual, op, args);
      if (op === 'query_entities') return done(state, outcome.summary, [], outcome.data);
      const next = commitDoc(state, { ...state, visual: outcome.ir }, `visual.${op}`, opts);
      return done(next, outcome.summary, [], outcome.data);
    }
    case 'visual.export': {
      if (!state.visual) halt('visual.export before visual.create');
      const fmts = formats().length ? formats() : ['svg'];
      const artifacts = fmts.map((f) => {
        if (f === 'svg') return artifact(name, f, renderVisualSvg(state.visual!));
        if (f === 'png') return artifact(name, f, renderVisualPng(state.visual!));
        if (f === 'pdf') return artifact(name, f, renderVisualPdf(state.visual!));
        return halt(`unknown visual export format "${f}" (svg|png|pdf)`);
      });
      return done(state, `visual exported: ${artifacts.map((a) => a.fileName).join(', ')}`, artifacts);
    }
    case 'motion.create': {
      const ir = args.spec ? parseMotionSpec(String(args.spec))
        : (args.motion as MotionIR | undefined) ?? halt('motion.create needs spec= or motion IR');
      const next = commitDoc(state, { ...state, motion: clone(ir) }, 'motion.create', opts);
      return done(next, `motion created: ${ir.layers.length} layer(s), ${ir.duration}s @ ${ir.fps}fps`, [], ir);
    }
    case 'motion.edit': {
      if (!state.motion) halt('motion.edit before motion.create');
      const op = argStr(args, 'op') ?? halt('motion.edit needs op');
      const outcome = applyMotionEdit(state.motion, op, args);
      const next = commitDoc(state, { ...state, motion: outcome.ir }, `motion.${op}`, opts);
      return done(next, outcome.summary, [], outcome.data);
    }
    case 'motion.export': {
      if (!state.motion) halt('motion.export before motion.create');
      const fmts = formats().length ? formats() : ['svg'];
      const artifacts = fmts.map((f) => {
        if (f === 'svg') return artifact(name, f, renderMotionSvg(state.motion!));
        if (f === 'lottie' || f === 'json') return artifact(name, 'lottie', JSON.stringify(renderLottie(state.motion!)));
        if (f === 'apng' || f === 'png') return artifact(name, 'apng', renderApng(state.motion!, Number(args.maxFrames ?? 240)));
        return halt(`unknown motion export format "${f}" (svg|lottie|apng)`);
      });
      return done(state, `motion exported: ${artifacts.map((a) => a.fileName).join(', ')}`, artifacts);
    }
    case 'cad.create': {
      const ir = args.spec ? parseCadSpec(String(args.spec))
        : (args.cad as CadIR | undefined) ?? halt('cad.create needs spec= or cad IR');
      const next = commitDoc(state, { ...state, cad: clone(ir) }, 'cad.create', opts);
      return done(next, `cad created: ${ir.entities.length} entit(ies), ${ir.width}x${ir.height}${ir.unit}`, [], ir);
    }
    case 'cad.edit': {
      if (!state.cad) halt('cad.edit before cad.create');
      const op = argStr(args, 'op') ?? halt('cad.edit needs op');
      const outcome = applyCadEdit(state.cad, op, args);
      if (op === 'query_entities' || op === 'inspect_drawing')
        return done(state, outcome.summary, [], outcome.data);
      const next = commitDoc(state, { ...state, cad: outcome.ir }, `cad.${op}`, opts);
      return done(next, outcome.summary, [], outcome.data);
    }
    case 'cad.export': {
      if (!state.cad) halt('cad.export before cad.create');
      const fmts = formats().length ? formats() : ['dxf'];
      const artifacts = fmts.map((f) => {
        if (f === 'dxf') return artifact(name, f, renderCadDxf(state.cad!));
        if (f === 'svg') return artifact(name, f, renderCadSvg(state.cad!));
        if (f === 'pdf') {
          const cad = state.cad!;
          const visual: VisualIR = {
            kind: 'visual',
            artboard: { w: cad.width, h: cad.height, unit: cad.unit },
            constraints: [],
            nodes: cad.entities.map((e) => ({
              id: e.id, kind: (e.kind === 'point' ? 'circle' : e.kind) as NodeKind,
              x: e.x, y: e.y, w: maxR(e.w, '1/2'), h: maxR(e.h, '1/2'),
              rotation: '0', opacity: '1', fill: 'none', stroke: '#000000', strokeWidth: '1/4',
              points: e.points, text: e.label,
              fontSize: e.kind === 'text' ? maxR(e.h, '1') : undefined,
              direction: e.label && hasArabic(e.label) ? 'rtl' : 'ltr',
            })),
          };
          return artifact(name, f, renderVisualPdf(visual));
        }
        return halt(`unknown cad export format "${f}" (dxf|svg|pdf)`);
      });
      return done(state, `cad exported: ${artifacts.map((a) => a.fileName).join(', ')}`, artifacts);
    }
    case 'craft.undo': {
      const journal = journalUndo(state.journal);
      const next: CraftArtState = { ...journal.present, journal };
      return done(next, journal === state.journal ? 'nothing to undo' : 'undone');
    }
    case 'craft.redo': {
      const journal = journalRedo(state.journal);
      const next: CraftArtState = { ...journal.present, journal };
      return done(next, journal === state.journal ? 'nothing to redo' : 'redone');
    }
    case 'craft.history': {
      const history = journalHistory(state.journal);
      return done(state, `${history.items.length} journal entr(ies)`, [], history);
    }
    default:
      return halt(`unknown craft command "${command}"`);
  }
}

export { diffSummary };
export type { Journal };
