/**
 * Mīzān Craft Hands — Pure-TypeScript Deterministic Media, Document & Archive Synthesizers
 *
 * Zero external LLM, zero native binary dependencies — runs deterministically in both
 * Browser and Node.js, producing real spec-compliant binary files:
 *  - PNG raster images + pixel-level filters (PhotoCraft pattern)
 *  - PDF 1.4 multi-page binary documents with exact xref tables (PdfCraft pattern)
 *  - 16-bit PCM RIFF/WAVE synthesized audio clips (SoundCraft pattern)
 *  - SVG vector charts & architecture diagrams (VectorCraft pattern)
 *  - ZIP archives with real IEEE CRC32 checksums (Craft Workspace bundling)
 *  - CSV / JSON tabular conversions (GridCraft pattern)
 */

// ─── CRC32 & Adler-32 Checksums (for real PNG & ZIP binary encoding) ─────────

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC32_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function adler32(bytes: Uint8Array): number {
  let a = 1;
  let b = 0;
  const MOD = 65521;
  for (let i = 0; i < bytes.length; i++) {
    a = (a + bytes[i]) % MOD;
    b = (b + a) % MOD;
  }
  return ((b << 16) | a) >>> 0;
}

function writeU32BE(buf: Uint8Array, off: number, val: number): void {
  buf[off] = (val >>> 24) & 0xff;
  buf[off + 1] = (val >>> 16) & 0xff;
  buf[off + 2] = (val >>> 8) & 0xff;
  buf[off + 3] = val & 0xff;
}

function writeU16LE(buf: Uint8Array, off: number, val: number): void {
  buf[off] = val & 0xff;
  buf[off + 1] = (val >>> 8) & 0xff;
}

function writeU32LE(buf: Uint8Array, off: number, val: number): void {
  buf[off] = val & 0xff;
  buf[off + 1] = (val >>> 8) & 0xff;
  buf[off + 2] = (val >>> 16) & 0xff;
  buf[off + 3] = (val >>> 24) & 0xff;
}

function concatBytes(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((acc, p) => acc + p.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

// ─── 1. PhotoCraft Pattern: Real Pure-TS PNG Binary Encoder & Pixel Filters ──

function makePngChunk(type: string, data: Uint8Array): Uint8Array {
  const chunk = new Uint8Array(12 + data.length);
  writeU32BE(chunk, 0, data.length);
  for (let i = 0; i < 4; i++) chunk[4 + i] = type.charCodeAt(i);
  chunk.set(data, 8);
  const crc = crc32(chunk.subarray(4, 8 + data.length));
  writeU32BE(chunk, 8 + data.length, crc);
  return chunk;
}

/**
 * Encode an RGBA pixel buffer (length = width * height * 4) into a 100% valid
 * spec-compliant binary PNG using uncompressed DEFLATE stored blocks.
 */
export function encodeRgbaToPng(
  rgba: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number
): Uint8Array {
  const w = Math.max(1, Math.min(2048, Math.floor(width)));
  const h = Math.max(1, Math.min(2048, Math.floor(height)));
  const rowBytes = w * 4;
  const rawScanlines = new Uint8Array((rowBytes + 1) * h);
  for (let y = 0; y < h; y++) {
    const destOff = y * (rowBytes + 1);
    rawScanlines[destOff] = 0; // Filter type 0 (None)
    const srcOff = y * rowBytes;
    rawScanlines.set(rgba.subarray(srcOff, srcOff + rowBytes), destOff + 1);
  }

  // Wrap scanlines in valid zlib header (0x78 0x01) + DEFLATE stored blocks (max 65535 each) + Adler32
  const blocks: Uint8Array[] = [new Uint8Array([0x78, 0x01])];
  const MAX_BLOCK = 65535;
  let pos = 0;
  while (pos < rawScanlines.length) {
    const len = Math.min(MAX_BLOCK, rawScanlines.length - pos);
    const isFinal = pos + len >= rawScanlines.length ? 1 : 0;
    const hdr = new Uint8Array(5);
    hdr[0] = isFinal; // BFINAL | BTYPE=00 (stored)
    hdr[1] = len & 0xff;
    hdr[2] = (len >>> 8) & 0xff;
    const nlen = (~len) & 0xffff;
    hdr[3] = nlen & 0xff;
    hdr[4] = (nlen >>> 8) & 0xff;
    blocks.push(hdr, rawScanlines.subarray(pos, pos + len));
    pos += len;
  }
  const adler = new Uint8Array(4);
  writeU32BE(adler, 0, adler32(rawScanlines));
  blocks.push(adler);
  const zlibData = concatBytes(blocks);

  const ihdr = new Uint8Array(13);
  writeU32BE(ihdr, 0, w);
  writeU32BE(ihdr, 4, h);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const signature = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return concatBytes([
    signature,
    makePngChunk('IHDR', ihdr),
    makePngChunk('IDAT', zlibData),
    makePngChunk('IEND', new Uint8Array(0)),
  ]);
}

/**
 * Pure-TS decoder for uncompressed DEFLATE stored-block RGBA PNGs produced by `encodeRgbaToPng`.
 * Returns null safely if the PNG uses compressed DEFLATE or another color type.
 */
export function decodeStoredPngRgba(
  pngBytes: Uint8Array
): { width: number; height: number; rgba: Uint8Array } | null {
  if (pngBytes.length < 33) return null;
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  for (let i = 0; i < 8; i++) {
    if (pngBytes[i] !== sig[i]) return null;
  }

  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  const idatParts: Uint8Array[] = [];
  let pos = 8;

  while (pos + 12 <= pngBytes.length) {
    const len =
      ((pngBytes[pos] << 24) |
        (pngBytes[pos + 1] << 16) |
        (pngBytes[pos + 2] << 8) |
        pngBytes[pos + 3]) >>>
      0;
    const type = String.fromCharCode(
      pngBytes[pos + 4],
      pngBytes[pos + 5],
      pngBytes[pos + 6],
      pngBytes[pos + 7]
    );
    const dataStart = pos + 8;
    const dataEnd = dataStart + len;
    if (dataEnd + 4 > pngBytes.length) return null;

    if (type === 'IHDR' && len >= 13) {
      width =
        ((pngBytes[dataStart] << 24) |
          (pngBytes[dataStart + 1] << 16) |
          (pngBytes[dataStart + 2] << 8) |
          pngBytes[dataStart + 3]) >>>
        0;
      height =
        ((pngBytes[dataStart + 4] << 24) |
          (pngBytes[dataStart + 5] << 16) |
          (pngBytes[dataStart + 6] << 8) |
          pngBytes[dataStart + 7]) >>>
        0;
      bitDepth = pngBytes[dataStart + 8];
      colorType = pngBytes[dataStart + 9];
    } else if (type === 'IDAT') {
      idatParts.push(pngBytes.subarray(dataStart, dataEnd));
    } else if (type === 'IEND') {
      break;
    }
    pos = dataEnd + 4;
  }

  if (width <= 0 || height <= 0 || width > 2048 || height > 2048 || bitDepth !== 8 || colorType !== 6) {
    return null;
  }
  const zlibData = concatBytes(idatParts);
  if (zlibData.length < 7) return null;

  // Zlib stream starts with 2-byte header (CM=8) followed by DEFLATE blocks
  if ((zlibData[0] & 0x0f) !== 8) return null;
  let zPos = 2;
  const scanChunks: Uint8Array[] = [];
  while (zPos + 5 <= zlibData.length) {
    const header = zlibData[zPos++];
    const bfinal = header & 1;
    const btype = (header >>> 1) & 0x03;
    if (btype !== 0) return null; // Not stored uncompressed block
    const len = zlibData[zPos] | (zlibData[zPos + 1] << 8);
    const nlen = zlibData[zPos + 2] | (zlibData[zPos + 3] << 8);
    zPos += 4;
    if (((len ^ nlen) & 0xffff) !== 0xffff || zPos + len > zlibData.length) return null;
    scanChunks.push(zlibData.subarray(zPos, zPos + len));
    zPos += len;
    if (bfinal) break;
  }

  const rawScanlines = concatBytes(scanChunks);
  const rowBytes = width * 4;
  if (rawScanlines.length < (rowBytes + 1) * height) return null;
  const rgba = new Uint8Array(rowBytes * height);
  for (let y = 0; y < height; y++) {
    const srcOff = y * (rowBytes + 1);
    const filterType = rawScanlines[srcOff];
    if (filterType !== 0) return null;
    rgba.set(rawScanlines.subarray(srcOff + 1, srcOff + 1 + rowBytes), y * rowBytes);
  }
  return { width, height, rgba };
}

export type RasterFilterName =
  | 'grayscale'
  | 'invert'
  | 'sepia'
  | 'brighten'
  | 'darken'
  | 'contrast'
  | 'threshold'
  | 'pixelate'
  | 'flip_h'
  | 'rotate90';

/**
 * Synthesize a crisp geometric editorial raster PNG (useful when creating fresh visual canvases).
 */
export function synthesizeRasterCanvas(
  width = 320,
  height = 200,
  palette: 'emerald' | 'slate' | 'amber' | 'cobalt' = 'emerald'
): { rgba: Uint8Array; width: number; height: number; png: Uint8Array } {
  const w = Math.max(32, Math.min(1024, Math.floor(width)));
  const h = Math.max(32, Math.min(1024, Math.floor(height)));
  const rgba = new Uint8Array(w * h * 4);

  const schemes: Record<string, { bg1: [number, number, number]; bg2: [number, number, number]; accent: [number, number, number]; ink: [number, number, number] }> = {
    emerald: { bg1: [15, 23, 42], bg2: [16, 60, 52], accent: [16, 185, 129], ink: [241, 245, 249] },
    slate: { bg1: [248, 250, 252], bg2: [226, 232, 240], accent: [15, 23, 42], ink: [51, 65, 85] },
    amber: { bg1: [28, 25, 23], bg2: [68, 43, 18], accent: [245, 158, 11], ink: [254, 243, 199] },
    cobalt: { bg1: [15, 23, 42], bg2: [30, 58, 138], accent: [56, 189, 248], ink: [224, 242, 254] },
  };
  const sc = schemes[palette] ?? schemes.emerald;
  const cx = w * 0.5;
  const cy = h * 0.5;
  const rOuter = Math.min(w, h) * 0.34;
  const rInner = Math.min(w, h) * 0.18;

  for (let y = 0; y < h; y++) {
    const ty = y / Math.max(1, h - 1);
    for (let x = 0; x < w; x++) {
      const tx = x / Math.max(1, w - 1);
      const t = (tx * 0.45 + ty * 0.55);
      let r = Math.round(sc.bg1[0] * (1 - t) + sc.bg2[0] * t);
      let g = Math.round(sc.bg1[1] * (1 - t) + sc.bg2[1] * t);
      let b = Math.round(sc.bg1[2] * (1 - t) + sc.bg2[2] * t);

      // Subtle architectural grid lines
      if (x % 24 === 0 || y % 24 === 0) {
        r = Math.min(255, r + 10);
        g = Math.min(255, g + 12);
        b = Math.min(255, b + 14);
      }

      // Concentric geometric seal rings + balance beam
      const dx = x - cx;
      const dy = y - cy;
      const dist = Math.hypot(dx, dy);
      if (Math.abs(dist - rOuter) < 2.2 || Math.abs(dist - rInner) < 1.8) {
        r = sc.accent[0];
        g = sc.accent[1];
        b = sc.accent[2];
      } else if (Math.abs(dy) < 2 && Math.abs(dx) < rOuter * 0.85) {
        r = sc.ink[0];
        g = sc.ink[1];
        b = sc.ink[2];
      } else if (Math.abs(dx) < 2 && Math.abs(dy) < rOuter * 0.65) {
        r = sc.ink[0];
        g = sc.ink[1];
        b = sc.ink[2];
      }

      // Corner framing bars
      const border = x < 6 || x >= w - 6 || y < 6 || y >= h - 6;
      if (border) {
        r = sc.accent[0];
        g = sc.accent[1];
        b = sc.accent[2];
      }

      const idx = (y * w + x) * 4;
      rgba[idx] = r;
      rgba[idx + 1] = g;
      rgba[idx + 2] = b;
      rgba[idx + 3] = 255;
    }
  }

  return { rgba, width: w, height: h, png: encodeRgbaToPng(rgba, w, h) };
}

/**
 * Apply deterministic PhotoCraft-style pixel filters or geometric transforms to an RGBA buffer.
 */
export function transformRgbaImage(
  srcRgba: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
  filter: RasterFilterName
): { rgba: Uint8Array; width: number; height: number; png: Uint8Array } {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));

  if (filter === 'rotate90') {
    const newW = height;
    const newH = width;
    const out = new Uint8Array(newW * newH * 4);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const srcIdx = (y * width + x) * 4;
        const dstX = height - 1 - y;
        const dstY = x;
        const dstIdx = (dstY * newW + dstX) * 4;
        out[dstIdx] = srcRgba[srcIdx];
        out[dstIdx + 1] = srcRgba[srcIdx + 1];
        out[dstIdx + 2] = srcRgba[srcIdx + 2];
        out[dstIdx + 3] = srcRgba[srcIdx + 3];
      }
    }
    return { rgba: out, width: newW, height: newH, png: encodeRgbaToPng(out, newW, newH) };
  }

  if (filter === 'flip_h') {
    const out = new Uint8Array(width * height * 4);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const srcIdx = (y * width + x) * 4;
        const dstIdx = (y * width + (width - 1 - x)) * 4;
        out[dstIdx] = srcRgba[srcIdx];
        out[dstIdx + 1] = srcRgba[srcIdx + 1];
        out[dstIdx + 2] = srcRgba[srcIdx + 2];
        out[dstIdx + 3] = srcRgba[srcIdx + 3];
      }
    }
    return { rgba: out, width, height, png: encodeRgbaToPng(out, width, height) };
  }

  if (filter === 'pixelate') {
    const out = new Uint8Array(width * height * 4);
    const block = Math.max(4, Math.floor(Math.min(width, height) / 28));
    for (let y = 0; y < height; y += block) {
      for (let x = 0; x < width; x += block) {
        const sx = Math.min(width - 1, x + Math.floor(block / 2));
        const sy = Math.min(height - 1, y + Math.floor(block / 2));
        const sIdx = (sy * width + sx) * 4;
        for (let dy = 0; dy < block && y + dy < height; dy++) {
          for (let dx = 0; dx < block && x + dx < width; dx++) {
            const dIdx = ((y + dy) * width + (x + dx)) * 4;
            out[dIdx] = srcRgba[sIdx];
            out[dIdx + 1] = srcRgba[sIdx + 1];
            out[dIdx + 2] = srcRgba[sIdx + 2];
            out[dIdx + 3] = srcRgba[sIdx + 3];
          }
        }
      }
    }
    return { rgba: out, width, height, png: encodeRgbaToPng(out, width, height) };
  }

  const out = new Uint8Array(width * height * 4);
  for (let i = 0; i < out.length; i += 4) {
    const r = srcRgba[i];
    const g = srcRgba[i + 1];
    const b = srcRgba[i + 2];
    const a = srcRgba[i + 3];
    let nr = r;
    let ng = g;
    let nb = b;

    if (filter === 'grayscale') {
      const y = clamp(0.2126 * r + 0.7152 * g + 0.0722 * b);
      nr = ng = nb = y;
    } else if (filter === 'invert') {
      nr = 255 - r;
      ng = 255 - g;
      nb = 255 - b;
    } else if (filter === 'sepia') {
      nr = clamp(0.393 * r + 0.769 * g + 0.189 * b);
      ng = clamp(0.349 * r + 0.686 * g + 0.168 * b);
      nb = clamp(0.272 * r + 0.534 * g + 0.131 * b);
    } else if (filter === 'brighten') {
      nr = clamp(r + 36);
      ng = clamp(g + 36);
      nb = clamp(b + 36);
    } else if (filter === 'darken') {
      nr = clamp(r - 36);
      ng = clamp(g - 36);
      nb = clamp(b - 36);
    } else if (filter === 'contrast') {
      const factor = 1.45;
      nr = clamp(factor * (r - 128) + 128);
      ng = clamp(factor * (g - 128) + 128);
      nb = clamp(factor * (b - 128) + 128);
    } else if (filter === 'threshold') {
      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      nr = ng = nb = lum >= 128 ? 255 : 0;
    }

    out[i] = nr;
    out[i + 1] = ng;
    out[i + 2] = nb;
    out[i + 3] = a;
  }

  return { rgba: out, width, height, png: encodeRgbaToPng(out, width, height) };
}

export function resizeRgbaNearest(
  srcRgba: Uint8Array | Uint8ClampedArray,
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number
): { rgba: Uint8Array; width: number; height: number; png: Uint8Array } {
  const w = Math.max(8, Math.min(1024, Math.floor(dstW)));
  const h = Math.max(8, Math.min(1024, Math.floor(dstH)));
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const sy = Math.min(srcH - 1, Math.floor((y * srcH) / h));
    for (let x = 0; x < w; x++) {
      const sx = Math.min(srcW - 1, Math.floor((x * srcW) / w));
      const sIdx = (sy * srcW + sx) * 4;
      const dIdx = (y * w + x) * 4;
      out[dIdx] = srcRgba[sIdx];
      out[dIdx + 1] = srcRgba[sIdx + 1];
      out[dIdx + 2] = srcRgba[sIdx + 2];
      out[dIdx + 3] = srcRgba[sIdx + 3];
    }
  }
  return { rgba: out, width: w, height: h, png: encodeRgbaToPng(out, w, h) };
}

// ─── 2. PdfCraft Pattern: Spec-Compliant Pure-TS PDF 1.4 Binary Writer ───────

function escapePdfLiteral(text: string): string {
  // PDF standard Type1 Helvetica supports WinAnsi / printable ASCII safely
  const safe = text.replace(/[^\x20-\x7e]/g, ' ');
  return safe.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

function wrapLines(text: string, maxChars = 78): string[] {
  const out: string[] = [];
  for (const rawLine of text.split(/\r?\n/)) {
    if (!rawLine.trim()) {
      out.push('');
      continue;
    }
    const words = rawLine.split(/\s+/);
    let current = '';
    for (const word of words) {
      if (!current) {
        current = word;
      } else if (current.length + 1 + word.length <= maxChars) {
        current += ' ' + word;
      } else {
        out.push(current);
        current = word;
      }
    }
    if (current) out.push(current);
  }
  return out;
}

export interface PdfBuildOptions {
  title: string;
  subtitle?: string;
  author?: string;
  sections: Array<{ heading: string; body: string }>;
  footerNote?: string;
}

/**
 * Generates a real, spec-compliant binary `%PDF-1.4` file with multi-page layout,
 * Helvetica + Courier Type1 fonts, and an exact byte-offset cross-reference (xref) table.
 */
export function createPdfDocument(opts: PdfBuildOptions): {
  bytes: Uint8Array;
  pageCount: number;
} {
  const encoder = new TextEncoder();
  const title = opts.title.trim() || 'Mizan Deterministic Document';
  const author = opts.author?.trim() || 'Mizan Craft Engine';

  // Lay out lines into pages (US Letter 612 x 792 pt)
  interface StyledLine {
    text: string;
    font: 'F1' | 'F2';
    size: number;
    lead: number;
  }

  const lines: StyledLine[] = [];
  lines.push({ text: title, font: 'F1', size: 18, lead: 24 });
  if (opts.subtitle) {
    lines.push({ text: opts.subtitle, font: 'F2', size: 10, lead: 16 });
  }
  lines.push({ text: '--------------------------------------------------------------------------', font: 'F2', size: 9, lead: 14 });

  for (const sec of opts.sections) {
    lines.push({ text: '', font: 'F1', size: 10, lead: 8 });
    lines.push({ text: sec.heading, font: 'F1', size: 13, lead: 18 });
    for (const wrapped of wrapLines(sec.body, 78)) {
      lines.push({ text: wrapped, font: 'F2', size: 10, lead: 14 });
    }
  }
  if (opts.footerNote) {
    lines.push({ text: '', font: 'F1', size: 10, lead: 12 });
    lines.push({ text: opts.footerNote, font: 'F2', size: 8.5, lead: 12 });
  }

  // Paginate lines (usable y: 740 down to 60)
  const pages: StyledLine[][] = [];
  let curPage: StyledLine[] = [];
  let y = 740;
  for (const line of lines) {
    if (y - line.lead < 62 && curPage.length > 0) {
      pages.push(curPage);
      curPage = [];
      y = 740;
    }
    curPage.push(line);
    y -= line.lead;
  }
  if (curPage.length > 0 || pages.length === 0) pages.push(curPage);

  // Build PDF objects:
  // 1: Catalog, 2: Pages, 3: Font F1 (Helvetica), 4: Font F2 (Courier), 5: Info
  // Then for each page i: (6 + 2*i) = Page object, (7 + 2*i) = Content stream object
  const objects: string[] = [];
  const pageObjNums: number[] = [];
  const basePageObjNum = 6;
  for (let i = 0; i < pages.length; i++) {
    pageObjNums.push(basePageObjNum + i * 2);
  }

  objects.push(`1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n`);
  objects.push(
    `2 0 obj\n<< /Type /Pages /Kids [${pageObjNums.map((n) => `${n} 0 R`).join(' ')}] /Count ${pages.length} >>\nendobj\n`
  );
  objects.push(`3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n`);
  objects.push(`4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>\nendobj\n`);
  objects.push(
    `5 0 obj\n<< /Title (${escapePdfLiteral(title)}) /Author (${escapePdfLiteral(author)}) /Producer (Mizan Craft PDF 1.4 Writer) >>\nendobj\n`
  );

  for (let p = 0; p < pages.length; p++) {
    const pageNum = basePageObjNum + p * 2;
    const contentNum = pageNum + 1;
    const cmds: string[] = ['BT'];
    let cy = 740;
    for (const item of pages[p]) {
      if (item.text) {
        cmds.push(`/${item.font} ${item.size} Tf`);
        cmds.push(`1 0 0 1 52 ${cy} Tm`);
        cmds.push(`(${escapePdfLiteral(item.text)}) Tj`);
      }
      cy -= item.lead;
    }
    cmds.push(`/F2 8 Tf`);
    cmds.push(`1 0 0 1 52 34 Tm`);
    cmds.push(`(Page ${p + 1} of ${pages.length} | Generated deterministically by Mizan Craft) Tj`);
    cmds.push('ET');
    const streamStr = cmds.join('\n');
    const streamBytesLen = encoder.encode(streamStr).length;

    objects.push(
      `${pageNum} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentNum} 0 R >>\nendobj\n`
    );
    objects.push(
      `${contentNum} 0 obj\n<< /Length ${streamBytesLen} >>\nstream\n${streamStr}\nendstream\nendobj\n`
    );
  }

  // Assemble with exact byte offsets
  const chunks: Uint8Array[] = [];
  const header = encoder.encode('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  chunks.push(header);
  let offset = header.length;
  const offsets: number[] = [0]; // Object 0 free entry

  for (const obj of objects) {
    offsets.push(offset);
    const b = encoder.encode(obj);
    chunks.push(b);
    offset += b.length;
  }

  const xrefOffset = offset;
  const xrefLines: string[] = [`xref`, `0 ${objects.length + 1}`, `0000000000 65535 f `];
  for (let i = 1; i < offsets.length; i++) {
    xrefLines.push(`${String(offsets[i]).padStart(10, '0')} 00000 n `);
  }
  const trailer = `${xrefLines.join('\n')}\ntrailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  chunks.push(encoder.encode(trailer));

  return { bytes: concatBytes(chunks), pageCount: pages.length };
}

// ─── 3. SoundCraft Pattern: Real 16-bit PCM RIFF/WAVE Audio Synthesizer ──────

export function createWavAudio(options?: {
  mode?: 'chime' | 'chord' | 'sine' | 'arpeggio';
  frequencyHz?: number;
  durationSec?: number;
  sampleRate?: number;
}): { bytes: Uint8Array; durationSec: number; sampleRate: number } {
  const mode = options?.mode ?? 'chime';
  const baseFreq = Math.max(80, Math.min(4000, options?.frequencyHz ?? 440));
  const durationSec = Math.max(0.25, Math.min(6, options?.durationSec ?? 1.4));
  const sampleRate = options?.sampleRate ?? 22050;
  const numSamples = Math.floor(sampleRate * durationSec);
  const dataBytes = numSamples * 2; // 16-bit mono PCM

  const out = new Uint8Array(44 + dataBytes);
  const writeStr = (off: number, s: string) => {
    for (let i = 0; i < s.length; i++) out[off + i] = s.charCodeAt(i);
  };

  writeStr(0, 'RIFF');
  writeU32LE(out, 4, 36 + dataBytes);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  writeU32LE(out, 16, 16); // PCM fmt chunk size
  writeU16LE(out, 20, 1); // PCM format
  writeU16LE(out, 22, 1); // Mono
  writeU32LE(out, 24, sampleRate);
  writeU32LE(out, 28, sampleRate * 2); // ByteRate
  writeU16LE(out, 32, 2); // BlockAlign
  writeU16LE(out, 34, 16); // BitsPerSample
  writeStr(36, 'data');
  writeU32LE(out, 40, dataBytes);

  const chordRatios = [1, 1.25, 1.5, 2]; // Major triad + octave
  const dv = new DataView(out.buffer, out.byteOffset, out.byteLength);

  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    const norm = i / numSamples;
    const attack = Math.min(1, t / 0.03);
    const release = Math.min(1, (durationSec - t) / 0.15);
    const env = attack * release * Math.exp(-norm * 1.4);

    let sample = 0;
    if (mode === 'sine') {
      sample = Math.sin(2 * Math.PI * baseFreq * t);
    } else if (mode === 'chord') {
      for (const r of chordRatios) {
        sample += Math.sin(2 * Math.PI * baseFreq * r * t) / chordRatios.length;
      }
    } else if (mode === 'arpeggio') {
      const step = Math.min(chordRatios.length - 1, Math.floor(norm * chordRatios.length));
      const f = baseFreq * chordRatios[step];
      sample = 0.75 * Math.sin(2 * Math.PI * f * t) + 0.25 * Math.sin(4 * Math.PI * f * t);
    } else {
      // Harmonic chime
      sample =
        0.55 * Math.sin(2 * Math.PI * baseFreq * t) +
        0.28 * Math.sin(2 * Math.PI * baseFreq * 1.5 * t) +
        0.17 * Math.sin(2 * Math.PI * baseFreq * 2 * t);
    }

    const int16 = Math.max(-32767, Math.min(32767, Math.round(sample * env * 22000)));
    dv.setInt16(44 + i * 2, int16, true);
  }

  return { bytes: out, durationSec, sampleRate };
}

// ─── 4. VectorCraft Pattern: Clean Escaped SVG Bar Chart & Diagram Builder ───

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function createSvgBarChart(
  title: string,
  items: Array<{ label: string; value: number }>
): Uint8Array {
  const safeItems = items.slice(0, 12);
  const width = 640;
  const height = 340;
  const padL = 56;
  const padR = 28;
  const padT = 56;
  const padB = 54;
  const chartW = width - padL - padR;
  const chartH = height - padT - padB;
  const maxVal = Math.max(1, ...safeItems.map((i) => Math.abs(i.value)));
  const step = chartW / Math.max(1, safeItems.length);
  const barW = Math.min(84, Math.max(16, step * 0.52));

  const barsSvg = safeItems
    .map((item, idx) => {
      const h = Math.max(2, (Math.abs(item.value) / maxVal) * chartH);
      const x = padL + idx * step + (step - barW) / 2;
      const y = padT + (chartH - h);
      const lbl = item.label.length > 10 ? item.label.slice(0, 9) + '…' : item.label;
      return [
        `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${h.toFixed(1)}" rx="4" fill="#059669" />`,
        `<text x="${(x + barW / 2).toFixed(1)}" y="${(y - 6).toFixed(1)}" text-anchor="middle" font-family="monospace" font-size="11" fill="#0f172a">${escapeXml(String(item.value))}</text>`,
        `<text x="${(x + barW / 2).toFixed(1)}" y="${(padT + chartH + 20).toFixed(1)}" text-anchor="middle" font-family="sans-serif" font-size="11" fill="#475569">${escapeXml(lbl)}</text>`,
      ].join('\n');
    })
    .join('\n');

  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">
  <rect width="${width}" height="${height}" fill="#ffffff" />
  <rect x="0.5" y="0.5" width="${width - 1}" height="${height - 1}" fill="none" stroke="#e2e8f0" />
  <text x="${padL}" y="32" font-family="sans-serif" font-size="15" font-weight="600" fill="#0f172a">${escapeXml(title)}</text>
  <line x1="${padL}" y1="${padT + chartH}" x2="${width - padR}" y2="${padT + chartH}" stroke="#cbd5e1" stroke-width="1" />
  <line x1="${padL}" y1="${padT}" x2="${padL}" y2="${padT + chartH}" stroke="#cbd5e1" stroke-width="1" />
  ${barsSvg}
</svg>`;

  return new TextEncoder().encode(svg);
}


// ─── 4B. WordCraft Pattern: Spec-Compliant Pure-TS DOCX (OOXML) Writer ──────

function escapeXmlText(text: string): string {
  return text
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&apos;')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
}

export interface DocxBuildOptions {
  title: string;
  subject?: string;
  author?: string;
  /** Paragraphs; a leading "# " marks a heading, "## " a subheading. */
  paragraphs: string[];
}

/**
 * Generates a real Office Open XML (.docx) package: [Content_Types].xml,
 * _rels, word/document.xml, word/styles.xml and docProps/core.xml inside a
 * STORE ZIP (createZipArchive). UTF-8 throughout, so Arabic text survives
 * byte-exact (unlike the WinAnsi PDF writer); Arabic paragraphs carry
 * w:bidi + w:rtl run properties.
 */
export function createDocxDocument(opts: DocxBuildOptions): { bytes: Uint8Array; paragraphCount: number } {
  const enc = new TextEncoder();
  const title = opts.title.trim() || 'Mizan Document';
  const author = opts.author?.trim() || 'Mizan Craft Engine';
  const paras = opts.paragraphs.map((raw) => {
    const line = raw.replace(/\r/g, '');
    const heading = line.startsWith('# ') ? 1 : line.startsWith('## ') ? 2 : 0;
    const text = heading ? line.slice(heading + 1).trim() : line;
    const rtl = /[\u0600-\u06FF]/.test(text);
    const pPr = [
      heading ? `<w:pStyle w:val="Heading${heading}"/>` : '',
      rtl ? '<w:bidi/>' : '',
      '<w:spacing w:after="160" w:line="300" w:lineRule="auto"/>',
    ].join('');
    const runs = text.split('\n').map((part, i) =>
      `${i > 0 ? '<w:r><w:br/></w:r>' : ''}<w:r>${rtl ? '<w:rPr><w:rtl/></w:rPr>' : ''}<w:t xml:space="preserve">${escapeXmlText(part)}</w:t></w:r>`
    ).join('');
    return `<w:p><w:pPr>${pPr}</w:pPr>${runs}</w:p>`;
  }).join('\n');
  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
${paras}
<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr>
</w:body></w:document>`;
  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr></w:rPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>
<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:before="240" w:after="160"/></w:pPr><w:rPr><w:b/><w:sz w:val="32"/><w:szCs w:val="32"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:before="200" w:after="120"/></w:pPr><w:rPr><w:b/><w:sz w:val="26"/><w:szCs w:val="26"/></w:rPr></w:style>
</w:styles>`;
  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`;
  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`;
  const docRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`;
  const core = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${escapeXmlText(title)}</dc:title>${opts.subject ? `<dc:subject>${escapeXmlText(opts.subject)}</dc:subject>` : ''}<dc:creator>${escapeXmlText(author)}</dc:creator></cp:coreProperties>`;
  const bytes = createZipArchive([
    { name: '[Content_Types].xml', bytes: enc.encode(contentTypes) },
    { name: '_rels/.rels', bytes: enc.encode(rels) },
    { name: 'word/document.xml', bytes: enc.encode(documentXml) },
    { name: 'word/_rels/document.xml.rels', bytes: enc.encode(docRels) },
    { name: 'word/styles.xml', bytes: enc.encode(stylesXml) },
    { name: 'docProps/core.xml', bytes: enc.encode(core) },
  ]);
  return { bytes, paragraphCount: opts.paragraphs.length };
}

// ─── 5. Pure-TS Spec-Compliant ZIP Archive Writer (STORE with CRC32) ─────────

export function createZipArchive(
  files: Array<{ name: string; bytes: Uint8Array }>
): Uint8Array {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const file of files) {
    const safeName = file.name.replace(/^\/+/, '').replace(/\.\./g, '_');
    const nameBytes = encoder.encode(safeName);
    const data = file.bytes;
    const checksum = crc32(data);

    // Local File Header (30 bytes + name)
    const lfh = new Uint8Array(30 + nameBytes.length);
    writeU32LE(lfh, 0, 0x04034b50);
    writeU16LE(lfh, 4, 20); // version needed
    writeU16LE(lfh, 6, 0x0800); // UTF-8 filename flag
    writeU16LE(lfh, 8, 0); // STORE (uncompressed)
    writeU16LE(lfh, 10, 0); // mod time
    writeU16LE(lfh, 12, 0); // mod date
    writeU32LE(lfh, 14, checksum);
    writeU32LE(lfh, 18, data.length);
    writeU32LE(lfh, 22, data.length);
    writeU16LE(lfh, 26, nameBytes.length);
    writeU16LE(lfh, 28, 0);
    lfh.set(nameBytes, 30);

    // Central Directory Header (46 bytes + name)
    const cdh = new Uint8Array(46 + nameBytes.length);
    writeU32LE(cdh, 0, 0x02014b50);
    writeU16LE(cdh, 4, 20);
    writeU16LE(cdh, 6, 20);
    writeU16LE(cdh, 8, 0x0800);
    writeU16LE(cdh, 10, 0);
    writeU16LE(cdh, 12, 0);
    writeU16LE(cdh, 14, 0);
    writeU32LE(cdh, 16, checksum);
    writeU32LE(cdh, 20, data.length);
    writeU32LE(cdh, 24, data.length);
    writeU16LE(cdh, 28, nameBytes.length);
    writeU16LE(cdh, 30, 0);
    writeU16LE(cdh, 32, 0);
    writeU16LE(cdh, 34, 0);
    writeU16LE(cdh, 36, 0);
    writeU32LE(cdh, 38, 0);
    writeU32LE(cdh, 42, offset);
    cdh.set(nameBytes, 46);

    localParts.push(lfh, data);
    centralParts.push(cdh);
    offset += lfh.length + data.length;
  }

  const centralDir = concatBytes(centralParts);
  const eocd = new Uint8Array(22);
  writeU32LE(eocd, 0, 0x06054b50);
  writeU16LE(eocd, 4, 0);
  writeU16LE(eocd, 6, 0);
  writeU16LE(eocd, 8, files.length);
  writeU16LE(eocd, 10, files.length);
  writeU32LE(eocd, 12, centralDir.length);
  writeU32LE(eocd, 16, offset);
  writeU16LE(eocd, 20, 0);

  return concatBytes([...localParts, centralDir, eocd]);
}
