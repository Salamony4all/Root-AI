/**
 * Mīzān Tiny CPU/WASM OCR & Visual Text-Band Extractor
 *
 * Dual-tier deterministic text perception ("Eyes"):
 *  1. Direct SVG/PDF structural text extraction (0 ms, 100% exact coordinates)
 *  2. Browser WebAssembly LSTM OCR via lazy-loaded `tesseract.js` (`eng` + `ara`)
 *     returning real recognized text + bounding boxes (`OcrTextBox[]`)
 *  3. Pure-CPU offline fallback: horizontal gradient/edge-density projection
 *     profile that locates high-contrast text-line regions with zero network calls.
 */

import { base64ToBytes } from './craftInspector';
import { OcrTextBox, parseSvgStringToSceneGraph } from './svgVisualParser';

export interface TinyOcrResult {
  engine: 'svg_dom' | 'tesseract_wasm' | 'cpu_text_band_fallback';
  language: string;
  fullText: string;
  boxes: OcrTextBox[];
  meanConfidence: number;
  durationMs: number;
  notice?: string;
}

/**
 * Pure-CPU offline horizontal text-band detector (edge transition density per row).
 * Detects candidate text lines inside any RGBA image without requiring external weights.
 */
export function detectRasterTextBands(
  rgba: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number
): Array<{ x: number; y: number; width: number; height: number; score: number }> {
  if (width < 16 || height < 12) return [];
  const rowEdgeDensity = new Float32Array(height);
  const rowMinX = new Int32Array(height).fill(width);
  const rowMaxX = new Int32Array(height).fill(0);

  for (let y = 1; y < height - 1; y++) {
    let transitions = 0;
    let prevLum = 0;
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      const lum = 0.2126 * rgba[idx] + 0.7152 * rgba[idx + 1] + 0.0722 * rgba[idx + 2];
      if (x > 0 && Math.abs(lum - prevLum) > 48) {
        transitions++;
        if (x < rowMinX[y]) rowMinX[y] = x;
        if (x > rowMaxX[y]) rowMaxX[y] = x;
      }
      prevLum = lum;
    }
    rowEdgeDensity[y] = transitions / Math.max(1, width);
  }

  const bands: Array<{ x: number; y: number; width: number; height: number; score: number }> = [];
  let inBand = false;
  let startY = 0;
  let minX = width;
  let maxX = 0;
  let scoreSum = 0;

  for (let y = 0; y < height; y++) {
    const active = rowEdgeDensity[y] >= 0.035;
    if (active) {
      if (!inBand) {
        inBand = true;
        startY = y;
        minX = rowMinX[y];
        maxX = rowMaxX[y];
        scoreSum = rowEdgeDensity[y];
      } else {
        if (rowMinX[y] < minX) minX = rowMinX[y];
        if (rowMaxX[y] > maxX) maxX = rowMaxX[y];
        scoreSum += rowEdgeDensity[y];
      }
    } else if (inBand) {
      const bh = y - startY;
      const bw = maxX - minX;
      if (bh >= 6 && bh <= height * 0.35 && bw >= 14) {
        bands.push({
          x: minX,
          y: startY,
          width: bw,
          height: bh,
          score: Number((scoreSum / bh).toFixed(3)),
        });
      }
      inBand = false;
    }
  }

  return bands.slice(0, 16);
}

/**
 * Extract readable text and spatial bounding boxes from an SVG or Raster Image artifact.
 */
export async function runTinyOcr(params: {
  mimeType: string;
  base64Data: string;
  rgba?: { width: number; height: number; rgba: Uint8Array };
  lang?: 'eng' | 'ara' | 'eng+ara';
  disableWasmNetwork?: boolean;
}): Promise<TinyOcrResult> {
  const started = performance.now();
  const lang = params.lang ?? 'eng';

  // Fast exact path: SVG DOM <text> extraction
  if (params.mimeType === 'image/svg+xml') {
    const svgText = new TextDecoder('utf-8').decode(base64ToBytes(params.base64Data));
    const scene = parseSvgStringToSceneGraph(svgText);
    const boxes: OcrTextBox[] = scene.nodes
      .filter((n) => n.tag === 'text' && Boolean(n.text))
      .map((n) => ({
        text: n.text!,
        x: n.bbox.x,
        y: n.bbox.y,
        width: n.bbox.width,
        height: n.bbox.height,
        confidence: 100,
      }));
    return {
      engine: 'svg_dom',
      language: lang,
      fullText: boxes.map((b) => b.text).join('\n'),
      boxes,
      meanConfidence: boxes.length > 0 ? 100 : 0,
      durationMs: Number((performance.now() - started).toFixed(2)),
    };
  }

  // Browser WebAssembly LSTM OCR via tesseract.js (lazy imported, 12s timeout guard)
  const isBrowser = typeof window !== 'undefined' && typeof Blob !== 'undefined';
  if (isBrowser && !params.disableWasmNetwork && params.base64Data) {
    try {
      const bytes = base64ToBytes(params.base64Data);
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      const blob = new Blob([copy], { type: params.mimeType || 'image/png' });

      const tesseract = await import('tesseract.js');
      const runWithTimeout = async () => {
        const worker = await tesseract.createWorker(lang);
        try {
          const result = await worker.recognize(blob, {}, { blocks: true });
          return result;
        } finally {
          await worker.terminate();
        }
      };

      const timeoutPromise = new Promise<never>((_, reject) => {
        window.setTimeout(() => reject(new Error('WASM OCR timed out after 20s')), 20_000);
      });

      const res = await Promise.race([runWithTimeout(), timeoutPromise]);
      type BBox = { x0: number; y0: number; x1: number; y1: number };
      const rawData = res.data as unknown as {
        text?: string;
        confidence?: number;
        blocks?: Array<{
          paragraphs?: Array<{
            lines?: Array<{
              text?: string;
              confidence?: number;
              bbox?: BBox;
            }>;
          }>;
        }>;
        words?: Array<{
          text?: string;
          confidence?: number;
          bbox?: BBox;
        }>;
      };

      const boxes: OcrTextBox[] = [];
      // Tesseract.js v6/v7 structured blocks -> paragraphs -> lines (clean whole-line SVG <text> nodes)
      for (const block of rawData.blocks ?? []) {
        for (const para of block.paragraphs ?? []) {
          for (const line of para.lines ?? []) {
            const txt = (line.text ?? '').replace(/\s+/g, ' ').trim();
            if (!txt || !line.bbox) continue;
            boxes.push({
              text: txt,
              x: line.bbox.x0,
              y: line.bbox.y0,
              width: Math.max(8, line.bbox.x1 - line.bbox.x0),
              height: Math.max(10, line.bbox.y1 - line.bbox.y0),
              confidence: Number((line.confidence ?? rawData.confidence ?? 0).toFixed(1)),
            });
          }
        }
      }

      // Legacy fallback if words array is provided directly
      if (boxes.length === 0) {
        for (const w of rawData.words ?? []) {
          const txt = (w.text ?? '').trim();
          if (!txt || !w.bbox) continue;
          boxes.push({
            text: txt,
            x: w.bbox.x0,
            y: w.bbox.y0,
            width: Math.max(4, w.bbox.x1 - w.bbox.x0),
            height: Math.max(8, w.bbox.y1 - w.bbox.y0),
            confidence: Number((w.confidence ?? 0).toFixed(1)),
          });
        }
      }

      return {
        engine: 'tesseract_wasm',
        language: lang,
        fullText: (rawData.text ?? '').trim(),
        boxes: boxes.slice(0, 80),
        meanConfidence: Number((rawData.confidence ?? 0).toFixed(1)),
        durationMs: Number((performance.now() - started).toFixed(2)),
      };
    } catch (err) {
      const fallbackBands = params.rgba
        ? detectRasterTextBands(params.rgba.rgba, params.rgba.width, params.rgba.height)
        : [];
      return {
        engine: 'cpu_text_band_fallback',
        language: lang,
        fullText: '',
        boxes: [],
        meanConfidence: 0,
        durationMs: Number((performance.now() - started).toFixed(2)),
        notice: `WASM OCR unavailable (${err instanceof Error ? err.message : 'offline'}); offline CPU band detector found ${fallbackBands.length} candidate text region(s).`,
      };
    }
  }

  // Headless / offline deterministic CPU text-band detection
  const bands = params.rgba
    ? detectRasterTextBands(params.rgba.rgba, params.rgba.width, params.rgba.height)
    : [];
  return {
    engine: 'cpu_text_band_fallback',
    language: lang,
    fullText: '',
    boxes: [],
    meanConfidence: 0,
    durationMs: Number((performance.now() - started).toFixed(2)),
    notice: `Offline CPU gradient detector scanned image and found ${bands.length} high-contrast text-band region(s). Run inside browser with network access for full WASM LSTM text recognition.`,
  };
}
