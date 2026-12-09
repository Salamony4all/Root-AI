/**
 * Mīzān Craft Eyes — Deterministic Universal Media, Document, Binary & Code Inspector
 *
 * Modeled directly on the storytold Crafting Apps architecture:
 * - craft-anything/crates/formats (magic bytes, ZIP, SQLite, WASM, ELF, PE, Mach-O)
 * - photocraft/crates/format (PNG, JPEG, GIF, WebP, BMP, PSD, SVG, raster color stats)
 * - pdfcraft/crates/content (PDF 1.x/2.0 version, pages, objects, encryption, AcroForm, text)
 * - wordcraft / gridcraft / soundcraft / filmcraft (DOCX/XLSX/PPTX, CSV/JSON, WAV/MP3/MP4/WebM)
 *
 * 100% pure TypeScript (runs identically in browser and Node.js with zero external dependencies).
 */

export type MediaCategory =
  | 'IMAGE'
  | 'VECTOR'
  | 'PDF'
  | 'AUDIO'
  | 'VIDEO'
  | 'ARCHIVE_OFFICE'
  | 'DATA_TABLE'
  | 'CODE'
  | 'BINARY_EXEC'
  | 'TEXT';

export interface MediaInspectionReport {
  fileName: string;
  extension: string;
  byteLength: number;
  mimeType: string;
  detectedFormat: string;
  category: MediaCategory;
  magicHex: string;
  /** Structured key-value summary rendered cleanly in UI and reasoning traces */
  metadata: Record<string, string | number | boolean>;
  /** Extracted human-readable text excerpt (from PDF, DOCX, CSV, JSON, code, etc.) */
  extractedText?: string;
  /** Archive / Office container entries when inspecting ZIP / DOCX / XLSX / PPTX */
  entries?: Array<{ name: string; compressedSize: number; uncompressedSize: number }>;
  /** Tabular preview when inspecting CSV / TSV / JSON arrays */
  tableStats?: {
    rowCount: number;
    columns: string[];
    numericSummary: Array<{ column: string; min: number; max: number; mean: number; count: number }>;
  };
  /** Visual pixel statistics when RGBA pixel buffer is available */
  pixelStats?: {
    width: number;
    height: number;
    avgLuminance: number;
    dominantHex: string[];
    hasTransparency: boolean;
  };
  /** Detected security or format notices */
  notices: string[];
}

export function sanitizeArtifactFileName(raw: string, fallback = 'artifact.bin'): string {
  const base = raw
    .replace(/\\/g, '/')
    .split('/')
    .pop()
    ?.trim() ?? '';
  const cleaned = base.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/^\.+/, '');
  if (!cleaned || cleaned.length > 120) return fallback;
  return cleaned;
}

export function bytesToHex(bytes: Uint8Array, maxBytes = 16): string {
  const n = Math.min(bytes.length, maxBytes);
  const parts: string[] = [];
  for (let i = 0; i < n; i++) {
    parts.push(bytes[i].toString(16).padStart(2, '0').toUpperCase());
  }
  return parts.join(' ');
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...slice);
  }
  if (typeof btoa === 'function') {
    return btoa(binary);
  }
  return Buffer.from(bytes).toString('base64');
}

export function base64ToBytes(b64: string): Uint8Array {
  if (typeof atob === 'function') {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  return new Uint8Array(Buffer.from(b64, 'base64'));
}

function readAscii(bytes: Uint8Array, start: number, len: number): string {
  const end = Math.min(bytes.length, start + len);
  let out = '';
  for (let i = start; i < end; i++) {
    out += String.fromCharCode(bytes[i]);
  }
  return out;
}

function readUint16BE(bytes: Uint8Array, off: number): number {
  return off + 1 < bytes.length ? ((bytes[off] << 8) | bytes[off + 1]) >>> 0 : 0;
}

function readUint32BE(bytes: Uint8Array, off: number): number {
  return off + 3 < bytes.length
    ? (((bytes[off] << 24) | (bytes[off + 1] << 16) | (bytes[off + 2] << 8) | bytes[off + 3]) >>> 0)
    : 0;
}

function readUint16LE(bytes: Uint8Array, off: number): number {
  return off + 1 < bytes.length ? (bytes[off] | (bytes[off + 1] << 8)) >>> 0 : 0;
}

function readUint32LE(bytes: Uint8Array, off: number): number {
  return off + 3 < bytes.length
    ? ((bytes[off] | (bytes[off + 1] << 8) | (bytes[off + 2] << 16) | (bytes[off + 3] << 24)) >>> 0)
    : 0;
}

function isProbablyUtf8Text(bytes: Uint8Array): boolean {
  const sampleLen = Math.min(bytes.length, 4096);
  if (sampleLen === 0) return true;
  let suspicious = 0;
  for (let i = 0; i < sampleLen; i++) {
    const b = bytes[i];
    if (b === 0) return false;
    if (b < 0x09 || (b > 0x0d && b < 0x20)) suspicious++;
  }
  return suspicious / sampleLen < 0.05;
}

/**
 * Compute deterministic visual pixel metrics (luminance, dominant hex colors, alpha)
 * directly from an RGBA pixel array (works in browser via Canvas or in pure Node tests).
 */
export function analyzeRgbaPixels(
  rgba: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number
): MediaInspectionReport['pixelStats'] {
  const totalPixels = Math.max(1, width * height);
  const stride = Math.max(1, Math.floor(totalPixels / 12000));
  let lumSum = 0;
  let sampled = 0;
  let hasTransparency = false;
  const buckets = new Map<string, number>();

  for (let p = 0; p < totalPixels; p += stride) {
    const idx = p * 4;
    if (idx + 3 >= rgba.length) break;
    const r = rgba[idx];
    const g = rgba[idx + 1];
    const b = rgba[idx + 2];
    const a = rgba[idx + 3];
    if (a < 250) hasTransparency = true;
    lumSum += 0.2126 * r + 0.7152 * g + 0.0722 * b;
    sampled++;
    // Quantize to 5-bit per channel (32-step buckets) for clean dominant palette extraction
    const qr = Math.min(255, Math.round(r / 32) * 32);
    const qg = Math.min(255, Math.round(g / 32) * 32);
    const qb = Math.min(255, Math.round(b / 32) * 32);
    const hex = `#${qr.toString(16).padStart(2, '0')}${qg.toString(16).padStart(2, '0')}${qb.toString(16).padStart(2, '0')}`.toUpperCase();
    buckets.set(hex, (buckets.get(hex) ?? 0) + 1);
  }

  const dominantHex = [...buckets.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([hex]) => hex);

  return {
    width,
    height,
    avgLuminance: Number(((lumSum / Math.max(1, sampled)) / 255).toFixed(3)),
    dominantHex,
    hasTransparency,
  };
}

function parsePngMetadata(bytes: Uint8Array): Record<string, string | number | boolean> {
  const meta: Record<string, string | number | boolean> = {};
  if (bytes.length >= 29 && readAscii(bytes, 12, 4) === 'IHDR') {
    const width = readUint32BE(bytes, 16);
    const height = readUint32BE(bytes, 20);
    const bitDepth = bytes[24];
    const colorType = bytes[25];
    const colorMap: Record<number, string> = {
      0: 'Grayscale',
      2: 'RGB',
      3: 'Indexed',
      4: 'Grayscale+Alpha',
      6: 'RGBA',
    };
    meta.width = width;
    meta.height = height;
    meta.bitDepth = bitDepth;
    meta.colorType = colorMap[colorType] ?? `Type ${colorType}`;
    meta.megapixels = Number(((width * height) / 1_000_000).toFixed(3));
  }
  // Count chunks safely
  let off = 8;
  let chunks = 0;
  while (off + 12 <= bytes.length && chunks < 256) {
    const len = readUint32BE(bytes, off);
    chunks++;
    off += 12 + len;
    if (len > bytes.length) break;
  }
  meta.chunks = chunks;
  return meta;
}

function parseJpegMetadata(bytes: Uint8Array): Record<string, string | number | boolean> {
  const meta: Record<string, string | number | boolean> = {};
  let off = 2;
  let guard = 0;
  while (off + 4 < bytes.length && guard++ < 512) {
    if (bytes[off] !== 0xff) {
      off++;
      continue;
    }
    const marker = bytes[off + 1];
    if (marker === 0xd9 || marker === 0xda) break;
    const segLen = readUint16BE(bytes, off + 2);
    if (segLen < 2) break;
    // SOF0 / SOF2 baseline or progressive JPEG frame
    if (marker === 0xc0 || marker === 0xc2) {
      meta.precisionBits = bytes[off + 4] ?? 8;
      meta.height = readUint16BE(bytes, off + 5);
      meta.width = readUint16BE(bytes, off + 7);
      meta.components = bytes[off + 9] ?? 3;
      meta.encoding = marker === 0xc2 ? 'Progressive' : 'Baseline';
      break;
    }
    off += 2 + segLen;
  }
  return meta;
}

function parseGifMetadata(bytes: Uint8Array): Record<string, string | number | boolean> {
  return {
    version: readAscii(bytes, 0, 6),
    width: readUint16LE(bytes, 6),
    height: readUint16LE(bytes, 8),
    hasGlobalColorTable: Boolean((bytes[10] ?? 0) & 0x80),
  };
}

function parseBmpMetadata(bytes: Uint8Array): Record<string, string | number | boolean> {
  return {
    width: readUint32LE(bytes, 18),
    height: Math.abs(new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getInt32(22, true)),
    bitsPerPixel: readUint16LE(bytes, 28),
  };
}

function parsePsdMetadata(bytes: Uint8Array): Record<string, string | number | boolean> {
  const version = readUint16BE(bytes, 4);
  const channels = readUint16BE(bytes, 12);
  const height = readUint32BE(bytes, 14);
  const width = readUint32BE(bytes, 18);
  const depth = readUint16BE(bytes, 22);
  const modeCode = readUint16BE(bytes, 24);
  const modes: Record<number, string> = {
    0: 'Bitmap',
    1: 'Grayscale',
    2: 'Indexed',
    3: 'RGB',
    4: 'CMYK',
    7: 'Multichannel',
    8: 'Duotone',
    9: 'Lab',
  };
  return {
    formatVariant: version === 2 ? 'PSB (Large Document)' : 'PSD (Adobe Photoshop)',
    width,
    height,
    channels,
    bitDepth: depth,
    colorMode: modes[modeCode] ?? `Mode ${modeCode}`,
  };
}

function parseWebpMetadata(bytes: Uint8Array): Record<string, string | number | boolean> {
  const chunk = readAscii(bytes, 12, 4);
  const meta: Record<string, string | number | boolean> = { codecChunk: chunk };
  if (chunk === 'VP8X' && bytes.length >= 30) {
    meta.width = 1 + (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16));
    meta.height = 1 + (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16));
    meta.hasAlpha = Boolean(bytes[20] & 0x10);
    meta.animated = Boolean(bytes[20] & 0x02);
  }
  return meta;
}

function parseWavMetadata(bytes: Uint8Array): Record<string, string | number | boolean> {
  const channels = readUint16LE(bytes, 22);
  const sampleRate = readUint32LE(bytes, 24);
  const byteRate = readUint32LE(bytes, 28);
  const bitsPerSample = readUint16LE(bytes, 34);
  const audioFormat = readUint16LE(bytes, 20);
  // Locate data chunk size
  let dataSize = Math.max(0, bytes.length - 44);
  let off = 12;
  while (off + 8 <= bytes.length) {
    const id = readAscii(bytes, off, 4);
    const sz = readUint32LE(bytes, off + 4);
    if (id === 'data') {
      dataSize = sz;
      break;
    }
    off += 8 + sz + (sz % 2);
  }
  const durationSec = byteRate > 0 ? Number((dataSize / byteRate).toFixed(2)) : 0;
  return {
    encoding: audioFormat === 1 ? 'PCM' : audioFormat === 3 ? 'IEEE Float' : `Format ${audioFormat}`,
    channels,
    sampleRateHz: sampleRate,
    bitsPerSample,
    durationSec,
  };
}

function parseMp4Metadata(bytes: Uint8Array): Record<string, string | number | boolean> {
  const majorBrand = readAscii(bytes, 8, 4).trim();
  const atoms: string[] = [];
  let off = 0;
  let guard = 0;
  while (off + 8 <= bytes.length && guard++ < 64) {
    const size = readUint32BE(bytes, off);
    const type = readAscii(bytes, off + 4, 4);
    if (/^[a-zA-Z0-9 ]{4}$/.test(type)) atoms.push(type.trim());
    if (size < 8) break;
    off += size;
  }
  return {
    majorBrand: majorBrand || 'isom',
    topLevelAtoms: atoms.slice(0, 12).join(', '),
  };
}

function parsePdfMetadataAndText(bytes: Uint8Array): {
  metadata: Record<string, string | number | boolean>;
  extractedText: string;
  notices: string[];
} {
  const raw = new TextDecoder('latin1').decode(bytes);
  const versionMatch = raw.match(/%PDF-(\d\.\d)/);
  const pageMatches = raw.match(/\/Type\s*\/Page\b(?!s)/g) ?? [];
  const objMatches = raw.match(/\b\d+\s+\d+\s+obj\b/g) ?? [];
  const streamMatches = raw.match(/\bstream\r?\n/g) ?? [];
  const encrypted = /\/Encrypt\b/.test(raw);
  const hasForms = /\/AcroForm\b/.test(raw);
  const hasFlate = /\/FlateDecode\b/.test(raw);

  const pickInfo = (field: string): string | undefined => {
    const m = raw.match(new RegExp(`\\/${field}\\s*\\(([^)]{1,180})\\)`));
    return m?.[1]?.replace(/\\([()\\])/g, '$1').trim();
  };

  const metadata: Record<string, string | number | boolean> = {
    pdfVersion: versionMatch?.[1] ?? '1.4',
    pages: Math.max(1, pageMatches.length),
    objects: objMatches.length,
    streams: streamMatches.length,
    encrypted,
    hasAcroForm: hasForms,
    hasCompressedStreams: hasFlate,
  };
  const title = pickInfo('Title');
  const author = pickInfo('Author');
  const producer = pickInfo('Producer');
  if (title) metadata.title = title;
  if (author) metadata.author = author;
  if (producer) metadata.producer = producer;

  // Deterministic uncompressed text extraction from PDF BT ... ET blocks: (text) Tj and [(a) -10 (b)] TJ
  const textFragments: string[] = [];
  const btRegex = /BT([\s\S]{1,20000}?)ET/g;
  let btMatch: RegExpExecArray | null;
  while ((btMatch = btRegex.exec(raw)) !== null && textFragments.length < 300) {
    const block = btMatch[1];
    const litRegex = /\(([^()\\]*(?:\\.[^()\\]*)*)\)\s*(?:Tj|'|")/g;
    let litMatch: RegExpExecArray | null;
    while ((litMatch = litRegex.exec(block)) !== null) {
      const cleaned = litMatch[1]
        .replace(/\\n/g, '\n')
        .replace(/\\r/g, '')
        .replace(/\\t/g, ' ')
        .replace(/\\([()\\])/g, '$1')
        .trim();
      if (cleaned) textFragments.push(cleaned);
    }
    const tjArrRegex = /\[([\s\S]*?)\]\s*TJ/g;
    let arrMatch: RegExpExecArray | null;
    while ((arrMatch = tjArrRegex.exec(block)) !== null) {
      const innerPieces: string[] = [];
      const itemRe = /\(([^()\\]*(?:\\.[^()\\]*)*)\)/g;
      let im: RegExpExecArray | null;
      while ((im = itemRe.exec(arrMatch[1])) !== null) {
        innerPieces.push(im[1].replace(/\\([()\\])/g, '$1'));
      }
      const joined = innerPieces.join('').trim();
      if (joined) textFragments.push(joined);
    }
  }

  const notices: string[] = [];
  if (encrypted) notices.push('PDF is encrypted (/Encrypt dictionary detected).');
  if (hasFlate && textFragments.length === 0) {
    notices.push('Text streams are FlateDecode compressed; run server inflation or pdf.extract_text to decode.');
  }

  return {
    metadata,
    extractedText: textFragments.join('\n').slice(0, 3000),
    notices,
  };
}

function parseZipEntries(bytes: Uint8Array): {
  entries: Array<{ name: string; compressedSize: number; uncompressedSize: number }>;
  storedTextPreview?: string;
} {
  // Scan backwards for End of Central Directory (PK\x05\x06)
  const minPos = Math.max(0, bytes.length - 65557);
  let eocdPos = -1;
  for (let i = bytes.length - 22; i >= minPos; i--) {
    if (bytes[i] === 0x50 && bytes[i + 1] === 0x4b && bytes[i + 2] === 0x05 && bytes[i + 3] === 0x06) {
      eocdPos = i;
      break;
    }
  }
  if (eocdPos < 0) return { entries: [] };

  const totalEntries = Math.min(500, readUint16LE(bytes, eocdPos + 10));
  const cdOffset = readUint32LE(bytes, eocdPos + 16);
  const entries: Array<{ name: string; compressedSize: number; uncompressedSize: number }> = [];
  let storedTextPreview: string | undefined;

  let off = cdOffset;
  const decoder = new TextDecoder('utf-8');
  for (let i = 0; i < totalEntries && off + 46 <= bytes.length; i++) {
    if (bytes[off] !== 0x50 || bytes[off + 1] !== 0x4b || bytes[off + 2] !== 0x01 || bytes[off + 3] !== 0x02) {
      break;
    }
    const method = readUint16LE(bytes, off + 10);
    const compressedSize = readUint32LE(bytes, off + 20);
    const uncompressedSize = readUint32LE(bytes, off + 24);
    const nameLen = readUint16LE(bytes, off + 28);
    const extraLen = readUint16LE(bytes, off + 30);
    const commentLen = readUint16LE(bytes, off + 32);
    const localOff = readUint32LE(bytes, off + 42);
    const name = decoder.decode(bytes.subarray(off + 46, off + 46 + nameLen));
    entries.push({ name, compressedSize, uncompressedSize });

    // Extract uncompressed (STORE method 0) text/xml entry previews directly without external deps
    if (
      !storedTextPreview &&
      method === 0 &&
      uncompressedSize > 0 &&
      uncompressedSize <= 65536 &&
      /\.(txt|md|json|csv|xml|ts|js|py|rs|sql)$/i.test(name) &&
      localOff + 30 <= bytes.length
    ) {
      const lNameLen = readUint16LE(bytes, localOff + 26);
      const lExtraLen = readUint16LE(bytes, localOff + 28);
      const dataStart = localOff + 30 + lNameLen + lExtraLen;
      if (dataStart + uncompressedSize <= bytes.length) {
        const rawText = decoder.decode(bytes.subarray(dataStart, dataStart + uncompressedSize));
        storedTextPreview = name.endsWith('.xml')
          ? rawText.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 1200)
          : rawText.slice(0, 1200);
      }
    }

    off += 46 + nameLen + extraLen + commentLen;
  }

  return { entries, storedTextPreview };
}

function parseCsvTable(text: string, delimiter = ','): MediaInspectionReport['tableStats'] {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return undefined;

  const splitRow = (line: string): string[] => {
    const cells: string[] = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        inQuotes = !inQuotes;
      } else if (ch === delimiter && !inQuotes) {
        cells.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    cells.push(cur.trim());
    return cells;
  };

  const columns = splitRow(lines[0]);
  const rows = lines.slice(1).map(splitRow);
  const numericSummary: Array<{ column: string; min: number; max: number; mean: number; count: number }> = [];

  for (let c = 0; c < columns.length; c++) {
    const nums: number[] = [];
    for (const row of rows) {
      const rawVal = row[c]?.replace(/[$,%\s]/g, '');
      if (rawVal && /^-?\d+(?:\.\d+)?$/.test(rawVal)) {
        const n = Number(rawVal);
        if (Number.isFinite(n)) nums.push(n);
      }
    }
    if (nums.length > 0 && nums.length >= rows.length * 0.5) {
      const min = Math.min(...nums);
      const max = Math.max(...nums);
      const mean = Number((nums.reduce((a, b) => a + b, 0) / nums.length).toFixed(3));
      numericSummary.push({ column: columns[c] || `col_${c + 1}`, min, max, mean, count: nums.length });
    }
  }

  return {
    rowCount: rows.length,
    columns,
    numericSummary,
  };
}

/**
 * Inspect ANY file buffer deterministically by magic bytes + structure (Eyes).
 */
export function inspectBinaryArtifact(
  fileName: string,
  bytes: Uint8Array,
  optionalRgba?: { rgba: Uint8Array | Uint8ClampedArray; width: number; height: number }
): MediaInspectionReport {
  const safeName = sanitizeArtifactFileName(fileName, 'artifact.bin');
  const extMatch = safeName.match(/\.([a-zA-Z0-9]+)$/);
  const ext = (extMatch?.[1] ?? '').toLowerCase();
  const magicHex = bytesToHex(bytes, 12);
  const notices: string[] = [];

  // 1. PNG (\x89PNG\r\n\x1a\n)
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    const metadata = parsePngMetadata(bytes);
    const pixelStats = optionalRgba
      ? analyzeRgbaPixels(optionalRgba.rgba, optionalRgba.width, optionalRgba.height)
      : undefined;
    return {
      fileName: safeName,
      extension: ext || 'png',
      byteLength: bytes.length,
      mimeType: 'image/png',
      detectedFormat: 'PNG Raster Image',
      category: 'IMAGE',
      magicHex,
      metadata,
      pixelStats,
      notices,
    };
  }

  // 2. JPEG (FF D8 FF)
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    const metadata = parseJpegMetadata(bytes);
    const pixelStats = optionalRgba
      ? analyzeRgbaPixels(optionalRgba.rgba, optionalRgba.width, optionalRgba.height)
      : undefined;
    return {
      fileName: safeName,
      extension: ext || 'jpg',
      byteLength: bytes.length,
      mimeType: 'image/jpeg',
      detectedFormat: 'JPEG Image',
      category: 'IMAGE',
      magicHex,
      metadata,
      pixelStats,
      notices,
    };
  }

  // 3. GIF (GIF87a / GIF89a)
  if (bytes.length >= 6 && (readAscii(bytes, 0, 6) === 'GIF87a' || readAscii(bytes, 0, 6) === 'GIF89a')) {
    return {
      fileName: safeName,
      extension: ext || 'gif',
      byteLength: bytes.length,
      mimeType: 'image/gif',
      detectedFormat: 'GIF Animated/Indexed Image',
      category: 'IMAGE',
      magicHex,
      metadata: parseGifMetadata(bytes),
      pixelStats: optionalRgba
        ? analyzeRgbaPixels(optionalRgba.rgba, optionalRgba.width, optionalRgba.height)
        : undefined,
      notices,
    };
  }

  // 4. Adobe Photoshop PSD / PSB (8BPS)
  if (bytes.length >= 26 && readAscii(bytes, 0, 4) === '8BPS') {
    return {
      fileName: safeName,
      extension: ext || 'psd',
      byteLength: bytes.length,
      mimeType: 'image/vnd.adobe.photoshop',
      detectedFormat: 'Adobe Photoshop Document (PSD/PSB)',
      category: 'IMAGE',
      magicHex,
      metadata: parsePsdMetadata(bytes),
      notices,
    };
  }

  // 5. BMP (BM)
  if (bytes.length >= 30 && bytes[0] === 0x42 && bytes[1] === 0x4d) {
    return {
      fileName: safeName,
      extension: ext || 'bmp',
      byteLength: bytes.length,
      mimeType: 'image/bmp',
      detectedFormat: 'BMP Bitmap Image',
      category: 'IMAGE',
      magicHex,
      metadata: parseBmpMetadata(bytes),
      notices,
    };
  }

  // 6. RIFF containers (WebP image or WAV audio)
  if (bytes.length >= 12 && readAscii(bytes, 0, 4) === 'RIFF') {
    const form = readAscii(bytes, 8, 4);
    if (form === 'WEBP') {
      return {
        fileName: safeName,
        extension: ext || 'webp',
        byteLength: bytes.length,
        mimeType: 'image/webp',
        detectedFormat: 'WebP Image',
        category: 'IMAGE',
        magicHex,
        metadata: parseWebpMetadata(bytes),
        pixelStats: optionalRgba
          ? analyzeRgbaPixels(optionalRgba.rgba, optionalRgba.width, optionalRgba.height)
          : undefined,
        notices,
      };
    }
    if (form === 'WAVE') {
      return {
        fileName: safeName,
        extension: ext || 'wav',
        byteLength: bytes.length,
        mimeType: 'audio/wav',
        detectedFormat: 'WAV Uncompressed Audio (RIFF/WAVE)',
        category: 'AUDIO',
        magicHex,
        metadata: parseWavMetadata(bytes),
        notices,
      };
    }
  }

  // 7. PDF (%PDF-)
  if (bytes.length >= 5 && readAscii(bytes, 0, 5) === '%PDF-') {
    const pdf = parsePdfMetadataAndText(bytes);
    return {
      fileName: safeName,
      extension: ext || 'pdf',
      byteLength: bytes.length,
      mimeType: 'application/pdf',
      detectedFormat: `PDF Document v${pdf.metadata.pdfVersion}`,
      category: 'PDF',
      magicHex,
      metadata: pdf.metadata,
      extractedText: pdf.extractedText || undefined,
      notices: pdf.notices,
    };
  }

  // 8. ZIP / Office Open XML (DOCX / XLSX / PPTX / ODT / APK / JAR)
  if (bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && (bytes[2] === 0x03 || bytes[2] === 0x05)) {
    const zip = parseZipEntries(bytes);
    const names = zip.entries.map((e) => e.name);
    let detectedFormat = 'ZIP Archive';
    let mimeType = 'application/zip';
    if (names.some((n) => n === 'word/document.xml')) {
      detectedFormat = 'Word Document (OOXML .docx)';
      mimeType = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    } else if (names.some((n) => n === 'xl/workbook.xml')) {
      detectedFormat = 'Excel Spreadsheet (OOXML .xlsx)';
      mimeType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    } else if (names.some((n) => n === 'ppt/presentation.xml')) {
      detectedFormat = 'PowerPoint Deck (OOXML .pptx)';
      mimeType = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
    } else if (names.some((n) => n === 'AndroidManifest.xml')) {
      detectedFormat = 'Android Package (APK)';
      mimeType = 'application/vnd.android.package-archive';
    }
    const totalUncompressed = zip.entries.reduce((acc, e) => acc + e.uncompressedSize, 0);
    return {
      fileName: safeName,
      extension: ext || 'zip',
      byteLength: bytes.length,
      mimeType,
      detectedFormat,
      category: 'ARCHIVE_OFFICE',
      magicHex,
      metadata: {
        entryCount: zip.entries.length,
        totalUncompressedBytes: totalUncompressed,
        compressionRatio:
          totalUncompressed > 0 ? Number((bytes.length / totalUncompressed).toFixed(2)) : 1,
      },
      entries: zip.entries.slice(0, 40),
      extractedText: zip.storedTextPreview,
      notices,
    };
  }

  // 9. MP3 (ID3 or MPEG frame sync)
  if (
    (bytes.length >= 3 && readAscii(bytes, 0, 3) === 'ID3') ||
    (bytes.length >= 2 && bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0)
  ) {
    return {
      fileName: safeName,
      extension: ext || 'mp3',
      byteLength: bytes.length,
      mimeType: 'audio/mpeg',
      detectedFormat: 'MP3 MPEG Audio',
      category: 'AUDIO',
      magicHex,
      metadata: {
        hasId3Tag: readAscii(bytes, 0, 3) === 'ID3',
        id3Version: readAscii(bytes, 0, 3) === 'ID3' ? `2.${bytes[3]}` : 'None',
      },
      notices,
    };
  }

  // 10. MP4 / MOV ISO Base Media (ftyp at offset 4)
  if (bytes.length >= 12 && readAscii(bytes, 4, 4) === 'ftyp') {
    const isAudio = ext === 'm4a' || readAscii(bytes, 8, 4) === 'M4A ';
    return {
      fileName: safeName,
      extension: ext || (isAudio ? 'm4a' : 'mp4'),
      byteLength: bytes.length,
      mimeType: isAudio ? 'audio/mp4' : 'video/mp4',
      detectedFormat: isAudio ? 'M4A Audio Container' : 'MP4 / ISO Base Media Video',
      category: isAudio ? 'AUDIO' : 'VIDEO',
      magicHex,
      metadata: parseMp4Metadata(bytes),
      notices,
    };
  }

  // 11. WebM / Matroska (EBML 1A 45 DF A3)
  if (bytes.length >= 4 && bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) {
    return {
      fileName: safeName,
      extension: ext || 'webm',
      byteLength: bytes.length,
      mimeType: 'video/webm',
      detectedFormat: 'WebM / Matroska Video Container',
      category: 'VIDEO',
      magicHex,
      metadata: { container: 'EBML/Matroska' },
      notices,
    };
  }

  // 12. SQLite 3 database
  if (bytes.length >= 16 && readAscii(bytes, 0, 15) === 'SQLite format 3') {
    const pageSize = readUint16BE(bytes, 16) || 65536;
    const pageCount = readUint32BE(bytes, 28);
    return {
      fileName: safeName,
      extension: ext || 'sqlite',
      byteLength: bytes.length,
      mimeType: 'application/vnd.sqlite3',
      detectedFormat: 'SQLite 3 Relational Database',
      category: 'DATA_TABLE',
      magicHex,
      metadata: {
        pageSizeBytes: pageSize,
        pageCount,
        encodingCode: readUint32BE(bytes, 56),
      },
      notices,
    };
  }

  // 13. WebAssembly binary (\0asm)
  if (bytes.length >= 8 && bytes[0] === 0x00 && bytes[1] === 0x61 && bytes[2] === 0x73 && bytes[3] === 0x6d) {
    return {
      fileName: safeName,
      extension: ext || 'wasm',
      byteLength: bytes.length,
      mimeType: 'application/wasm',
      detectedFormat: 'WebAssembly Binary Module (.wasm)',
      category: 'BINARY_EXEC',
      magicHex,
      metadata: {
        wasmVersion: readUint32LE(bytes, 4),
      },
      notices,
    };
  }

  // 14. ELF / PE / Mach-O Executables (craft-anything formats)
  if (bytes.length >= 4 && bytes[0] === 0x7f && bytes[1] === 0x45 && bytes[2] === 0x4c && bytes[3] === 0x46) {
    return {
      fileName: safeName,
      extension: ext || 'elf',
      byteLength: bytes.length,
      mimeType: 'application/x-elf',
      detectedFormat: 'ELF Executable / Shared Library',
      category: 'BINARY_EXEC',
      magicHex,
      metadata: {
        architectureBits: bytes[4] === 2 ? 64 : 32,
        endianness: bytes[5] === 1 ? 'Little-Endian' : 'Big-Endian',
      },
      notices,
    };
  }
  if (bytes.length >= 2 && bytes[0] === 0x4d && bytes[1] === 0x5a) {
    return {
      fileName: safeName,
      extension: ext || 'exe',
      byteLength: bytes.length,
      mimeType: 'application/vnd.microsoft.portable-executable',
      detectedFormat: 'PE/MZ Windows Executable / DLL',
      category: 'BINARY_EXEC',
      magicHex,
      metadata: { headerMagic: 'MZ' },
      notices,
    };
  }

  // 15. Text, Vector SVG, Tabular CSV/JSON, and Source Code
  if (isProbablyUtf8Text(bytes)) {
    const text = new TextDecoder('utf-8').decode(bytes);
    const trimmed = text.trim();
    const lineCount = text.split(/\r?\n/).length;

    // SVG Vector Graphics
    if (ext === 'svg' || /^<(?:svg|\?xml[\s\S]{0,120}<svg)/i.test(trimmed)) {
      const vbMatch = text.match(/viewBox\s*=\s*["']([^"']+)["']/i);
      const shapeCount = (text.match(/<(?:path|rect|circle|ellipse|polygon|line|text)\b/gi) ?? []).length;
      const hasScript = /<script\b|on[a-z]+\s*=/i.test(text);
      if (hasScript) {
        notices.push('SVG contains active script/event attributes; previewed strictly inside sandboxed <img> context.');
      }
      return {
        fileName: safeName,
        extension: 'svg',
        byteLength: bytes.length,
        mimeType: 'image/svg+xml',
        detectedFormat: 'SVG Vector Graphic',
        category: 'VECTOR',
        magicHex,
        metadata: {
          viewBox: vbMatch?.[1] ?? 'unspecified',
          vectorElements: shapeCount,
          lines: lineCount,
          containsScripts: hasScript,
        },
        extractedText: text.slice(0, 1500),
        notices,
      };
    }

    // JSON
    if (ext === 'json' || ((trimmed.startsWith('{') && trimmed.endsWith('}')) || (trimmed.startsWith('[') && trimmed.endsWith(']')))) {
      try {
        const parsed = JSON.parse(trimmed) as unknown;
        const isArr = Array.isArray(parsed);
        const topKeys =
          !isArr && parsed && typeof parsed === 'object' ? Object.keys(parsed as Record<string, unknown>) : [];
        let tableStats: MediaInspectionReport['tableStats'];
        if (isArr && parsed.length > 0 && typeof parsed[0] === 'object' && parsed[0] !== null) {
          const cols = Object.keys(parsed[0] as Record<string, unknown>);
          const numericSummary: Array<{ column: string; min: number; max: number; mean: number; count: number }> = [];
          for (const col of cols) {
            const nums = parsed
              .map((r) => (r && typeof r === 'object' ? Number((r as Record<string, unknown>)[col]) : NaN))
              .filter((n) => Number.isFinite(n));
            if (nums.length > 0 && nums.length >= parsed.length * 0.5) {
              numericSummary.push({
                column: col,
                min: Math.min(...nums),
                max: Math.max(...nums),
                mean: Number((nums.reduce((a, b) => a + b, 0) / nums.length).toFixed(3)),
                count: nums.length,
              });
            }
          }
          tableStats = { rowCount: parsed.length, columns: cols, numericSummary };
        }
        return {
          fileName: safeName,
          extension: ext || 'json',
          byteLength: bytes.length,
          mimeType: 'application/json',
          detectedFormat: isArr ? 'JSON Array Dataset' : 'JSON Object Document',
          category: 'DATA_TABLE',
          magicHex,
          metadata: {
            structure: isArr ? `Array (${parsed.length} items)` : `Object (${topKeys.length} keys)`,
            keys: topKeys.slice(0, 10).join(', ') || (tableStats?.columns.slice(0, 10).join(', ') ?? 'none'),
            lines: lineCount,
          },
          tableStats,
          extractedText: text.slice(0, 2000),
          notices,
        };
      } catch {
        // Fall through to code/text
      }
    }

    // CSV / TSV
    if (ext === 'csv' || ext === 'tsv') {
      const delim = ext === 'tsv' ? '\t' : ',';
      const tableStats = parseCsvTable(text, delim);
      return {
        fileName: safeName,
        extension: ext,
        byteLength: bytes.length,
        mimeType: ext === 'tsv' ? 'text/tab-separated-values' : 'text/csv',
        detectedFormat: ext === 'tsv' ? 'TSV Tabular Dataset' : 'CSV Spreadsheet Dataset',
        category: 'DATA_TABLE',
        magicHex,
        metadata: {
          rows: tableStats?.rowCount ?? 0,
          columns: tableStats?.columns.length ?? 0,
          columnNames: tableStats?.columns.slice(0, 10).join(', ') ?? '',
        },
        tableStats,
        extractedText: text.slice(0, 2000),
        notices,
      };
    }

    // Source Code Extensions
    const codeLangs: Record<string, string> = {
      ts: 'TypeScript',
      tsx: 'TypeScript React (TSX)',
      js: 'JavaScript',
      jsx: 'JavaScript React (JSX)',
      mjs: 'JavaScript ESM',
      py: 'Python',
      rs: 'Rust',
      go: 'Go',
      sql: 'SQL',
      html: 'HTML',
      css: 'CSS',
      toml: 'TOML Config',
      yaml: 'YAML Config',
      yml: 'YAML Config',
      c: 'C',
      cpp: 'C++',
      java: 'Java',
      sh: 'Shell Script',
    };
    if (ext && codeLangs[ext]) {
      const fnMatches = text.match(/\b(?:function|def|fn|class|interface|struct|enum)\s+([A-Za-z_][A-Za-z0-9_]*)/g) ?? [];
      const importMatches = text.match(/^(?:import|from|use|require\(|#include)\b.*$/gm) ?? [];
      return {
        fileName: safeName,
        extension: ext,
        byteLength: bytes.length,
        mimeType: 'text/plain',
        detectedFormat: `${codeLangs[ext]} Source File`,
        category: 'CODE',
        magicHex,
        metadata: {
          language: codeLangs[ext],
          lines: lineCount,
          symbols: fnMatches.length,
          imports: importMatches.length,
        },
        extractedText: text.slice(0, 3000),
        notices,
      };
    }

    return {
      fileName: safeName,
      extension: ext || 'txt',
      byteLength: bytes.length,
      mimeType: 'text/plain',
      detectedFormat: ext === 'md' || ext === 'mdc' ? 'Markdown Document' : 'Plain Text Document',
      category: 'TEXT',
      magicHex,
      metadata: {
        lines: lineCount,
        characters: text.length,
        words: text.trim() ? text.trim().split(/\s+/).length : 0,
      },
      extractedText: text.slice(0, 3000),
      notices,
    };
  }

  // Fallback opaque binary
  return {
    fileName: safeName,
    extension: ext || 'bin',
    byteLength: bytes.length,
    mimeType: 'application/octet-stream',
    detectedFormat: 'Binary Artifact',
    category: 'BINARY_EXEC',
    magicHex,
    metadata: {
      byteLength: bytes.length,
      magicHex,
    },
    notices: ['Unknown binary signature; inspected raw magic header safely without execution.'],
  };
}
