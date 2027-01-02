/**
 * CraftPdfDeep — pure-TS CPU deep PDF/document engine.
 *
 * Zero vendor code, zero GPL, zero LLM, zero Math.random: the DEFLATE
 * inflater, PDF object/content parsing, ToUnicode CMaps, Arabic shaping /
 * unshaping (presentation forms, lam-alef, simplified BiDi visual order),
 * geometric table extraction with exact BigInt-rational reconciliation
 * (exactAlgebraSolver), and vector -> CadIR/SVG/DXF conversion are all
 * implemented here from the format rules. Deterministic: same bytes in,
 * same document out, sealed by a canonical SHA-256 of the extraction.
 *
 * Honesty: every report/extraction carries verified:false. Extraction is
 * derived material for Mohamed the verifier — a parsed table that
 * reconciles exactly is evidence, not a truth claim, and a mismatch is
 * reported as an exact discrepancy, never rounded away.
 *
 * Limitations (named, not hidden): no decryption of encrypted PDFs
 * (/Encrypt is reported as a warning), FlateDecode is the only stream
 * filter decoded (others warn), no embedded-font glyph rendering, text
 * advance widths are estimated when no /Widths are consulted, BiDi is a
 * run-level simplification (no full UAX#9 embedding levels), and table
 * structure is inferred geometrically (scored candidates), not read from
 * tagged-PDF structure trees.
 */
import {
  parseRational, addRational, subRational, mulRational, cmpRational,
  rationalToString, rationalToExactDecimal, normalizeNumerals,
  type Rational,
} from './exactAlgebraSolver';
import {
  renderCadDxf,
  type Artifact, type CadEntity, type CadIR, type CraftReport,
} from './craftArt';
import {
  createJournal, journalCommit, journalUndo, journalRedo, journalHistory,
  type Journal,
} from './craftJournal';

export class CraftPdfHalt extends Error {
  readonly halt = true;
  constructor(message: string) { super(message); this.name = 'CraftPdfHalt'; }
}
const halt: (m: string) => never = (m) => { throw new CraftPdfHalt(`${m} (HALT)`); };
const round6 = (n: number): number => Math.round(n * 1e6) / 1e6;

// ------------------------------------------------------------------ inflate
/** Pure-TS DEFLATE (RFC 1951) inside a zlib wrapper (RFC 1950):
 *  stored, fixed-Huffman and dynamic-Huffman blocks. Adler-32 checked. */
export function inflateZlib(bytes: Uint8Array): Uint8Array {
  if (bytes.length < 2) halt('inflateZlib: input shorter than zlib header');
  const cmf = bytes[0], flg = bytes[1];
  if ((cmf & 0x0f) !== 8) halt(`inflateZlib: compression method ${cmf & 0x0f} is not DEFLATE`);
  if (((cmf << 8) | flg) % 31 !== 0) halt('inflateZlib: zlib header check bits invalid');
  if (flg & 0x20) halt('inflateZlib: preset dictionary not supported');
  const out = inflateRaw(bytes.subarray(2, bytes.length >= 6 ? bytes.length - 4 : bytes.length));
  if (bytes.length >= 6) {
    const n = bytes.length;
    const expected = ((bytes[n - 4] << 24) | (bytes[n - 3] << 16) | (bytes[n - 2] << 8) | bytes[n - 1]) >>> 0;
    if (adler32(out) !== expected) halt('inflateZlib: Adler-32 mismatch — stream corrupt');
  }
  return out;
}
export function adler32(bytes: Uint8Array): number {
  let a = 1, b = 0;
  for (let i = 0; i < bytes.length; i++) {
    a = (a + bytes[i]) % 65521; b = (b + a) % 65521;
  }
  return ((b << 16) | a) >>> 0;
}

class BitReader {
  pos = 0; // bit position
  constructor(private data: Uint8Array) {}
  bit(): number {
    const byte = this.data[this.pos >> 3];
    if (byte === undefined) halt('inflate: unexpected end of stream');
    const v = (byte >> (this.pos & 7)) & 1;
    this.pos++;
    return v;
  }
  bits(n: number): number {
    let v = 0;
    for (let i = 0; i < n; i++) v |= this.bit() << i;
    return v;
  }
  alignByte(): void { this.pos = (this.pos + 7) & ~7; }
  byte(): number {
    const v = this.data[this.pos >> 3];
    if (v === undefined) halt('inflate: unexpected end of stream');
    this.pos += 8;
    return v;
  }
}

interface Huffman { map: Map<number, number>; maxLen: number }
function buildHuffman(lengths: number[]): Huffman {
  const maxLen = Math.max(0, ...lengths);
  const blCount = new Array(maxLen + 1).fill(0);
  for (const l of lengths) if (l > 0) blCount[l]++;
  const nextCode = new Array(maxLen + 1).fill(0);
  let code = 0;
  for (let bits = 1; bits <= maxLen; bits++) {
    code = (code + blCount[bits - 1]) << 1;
    nextCode[bits] = code;
  }
  const map = new Map<number, number>();
  lengths.forEach((len, sym) => {
    if (len > 0) map.set((len << 16) | nextCode[len]++, sym);
  });
  return { map, maxLen };
}
function decodeSymbol(r: BitReader, h: Huffman): number {
  let code = 0;
  for (let len = 1; len <= h.maxLen; len++) {
    code = (code << 1) | r.bit();
    const sym = h.map.get((len << 16) | code);
    if (sym !== undefined) return sym;
  }
  return halt('inflate: invalid Huffman code');
}

const LEN_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LEN_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DIST_BASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const DIST_EXTRA = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
const CLEN_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

export function inflateRaw(data: Uint8Array): Uint8Array {
  const r = new BitReader(data);
  const out: number[] = [];
  for (;;) {
    const bfinal = r.bits(1);
    const btype = r.bits(2);
    if (btype === 0) {
      r.alignByte();
      const len = r.byte() | (r.byte() << 8);
      const nlen = r.byte() | (r.byte() << 8);
      if ((len ^ 0xffff) !== nlen) halt('inflate: stored block LEN/NLEN mismatch');
      for (let i = 0; i < len; i++) out.push(r.byte());
    } else if (btype === 1 || btype === 2) {
      let lit: Huffman, dist: Huffman;
      if (btype === 1) {
        const litLen = [...Array(144).fill(8), ...Array(112).fill(9), ...Array(24).fill(7), ...Array(8).fill(8)];
        lit = buildHuffman(litLen);
        dist = buildHuffman(Array(32).fill(5));
      } else {
        const hlit = r.bits(5) + 257, hdist = r.bits(5) + 1, hclen = r.bits(4) + 4;
        const clen = new Array(19).fill(0);
        for (let i = 0; i < hclen; i++) clen[CLEN_ORDER[i]] = r.bits(3);
        const ch = buildHuffman(clen);
        const lengths: number[] = [];
        while (lengths.length < hlit + hdist) {
          const sym = decodeSymbol(r, ch);
          if (sym < 16) lengths.push(sym);
          else if (sym === 16) {
            const prev = lengths[lengths.length - 1];
            if (prev === undefined) halt('inflate: repeat with no previous length');
            const rep = 3 + r.bits(2);
            for (let i = 0; i < rep; i++) lengths.push(prev);
          } else if (sym === 17) {
            const rep = 3 + r.bits(3);
            for (let i = 0; i < rep; i++) lengths.push(0);
          } else {
            const rep = 11 + r.bits(7);
            for (let i = 0; i < rep; i++) lengths.push(0);
          }
        }
        lit = buildHuffman(lengths.slice(0, hlit));
        dist = buildHuffman(lengths.slice(hlit, hlit + hdist));
      }
      for (;;) {
        const sym = decodeSymbol(r, lit);
        if (sym < 256) out.push(sym);
        else if (sym === 256) break;
        else {
          const li = sym - 257;
          if (li >= LEN_BASE.length) halt(`inflate: bad length symbol ${sym}`);
          const length = LEN_BASE[li] + r.bits(LEN_EXTRA[li]);
          const dsym = decodeSymbol(r, dist);
          if (dsym >= DIST_BASE.length) halt(`inflate: bad distance symbol ${dsym}`);
          const distance = DIST_BASE[dsym] + r.bits(DIST_EXTRA[dsym]);
          if (distance > out.length) halt('inflate: distance beyond output start');
          let from = out.length - distance;
          for (let i = 0; i < length; i++) out.push(out[from++]);
        }
      }
    } else halt('inflate: reserved block type 3');
    if (bfinal) break;
  }
  return Uint8Array.from(out);
}

// ------------------------------------------------------------------ sha-256
const SHA_K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];
export function sha256Hex(bytes: Uint8Array): string {
  const rotr = (x: number, n: number) => ((x >>> n) | (x << (32 - n))) >>> 0;
  const h = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  const bitLen = bytes.length * 8;
  const padded = new Uint8Array((((bytes.length + 9 + 63) >> 6) << 6));
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const dv = new DataView(padded.buffer);
  dv.setUint32(padded.length - 4, bitLen >>> 0);
  dv.setUint32(padded.length - 8, Math.floor(bitLen / 2 ** 32));
  const w = new Array(64).fill(0);
  for (let off = 0; off < padded.length; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = dv.getUint32(off + i * 4);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (hh + S1 + ch + SHA_K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      hh = g; g = f; f = e; e = (d + t1) >>> 0;
      d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    h[0] = (h[0] + a) >>> 0; h[1] = (h[1] + b) >>> 0; h[2] = (h[2] + c) >>> 0; h[3] = (h[3] + d) >>> 0;
    h[4] = (h[4] + e) >>> 0; h[5] = (h[5] + f) >>> 0; h[6] = (h[6] + g) >>> 0; h[7] = (h[7] + hh) >>> 0;
  }
  return h.map((x) => x.toString(16).padStart(8, '0')).join('');
}
function stableStringify(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v) ?? 'null';
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(',')}]`;
  const rec = v as Record<string, unknown>;
  return `{${Object.keys(rec).sort().map((k) => `${JSON.stringify(k)}:${stableStringify(rec[k])}`).join(',')}}`;
}

// ------------------------------------------------------------------ base64
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
export function bytesToBase64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i], b = bytes[i + 1], c = bytes[i + 2];
    out += B64[a >> 2] + B64[((a & 3) << 4) | ((b ?? 0) >> 4)];
    out += b === undefined ? '=' : B64[((b & 15) << 2) | ((c ?? 0) >> 6)];
    out += c === undefined ? '=' : B64[c & 63];
  }
  return out;
}
export function base64ToBytes(s: string): Uint8Array {
  const clean = s.replace(/[\s]/g, '').replace(/^data:[^,]*,/, '');
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(clean) || clean.length % 4 === 1)
    halt('base64ToBytes: not valid base64');
  const out: number[] = [];
  let acc = 0, nbits = 0;
  for (const ch of clean) {
    if (ch === '=') break;
    acc = (acc << 6) | B64.indexOf(ch);
    nbits += 6;
    if (nbits >= 8) { nbits -= 8; out.push((acc >> nbits) & 0xff); }
  }
  return Uint8Array.from(out);
}

// ------------------------------------------------------------- Arabic shape
// Presentation Forms-B: [isolated, final, initial?, medial?]
const AR_FORMS: Record<string, string[]> = {
  'ء': ['\uFE80'], 'آ': ['\uFE81', '\uFE82'], 'أ': ['\uFE83', '\uFE84'],
  'ؤ': ['\uFE85', '\uFE86'], 'إ': ['\uFE87', '\uFE88'],
  'ئ': ['\uFE89', '\uFE8A', '\uFE8B', '\uFE8C'],
  'ا': ['\uFE8D', '\uFE8E'], 'ب': ['\uFE8F', '\uFE90', '\uFE91', '\uFE92'],
  'ة': ['\uFE93', '\uFE94'], 'ت': ['\uFE95', '\uFE96', '\uFE97', '\uFE98'],
  'ث': ['\uFE99', '\uFE9A', '\uFE9B', '\uFE9C'], 'ج': ['\uFE9D', '\uFE9E', '\uFE9F', '\uFEA0'],
  'ح': ['\uFEA1', '\uFEA2', '\uFEA3', '\uFEA4'], 'خ': ['\uFEA5', '\uFEA6', '\uFEA7', '\uFEA8'],
  'د': ['\uFEA9', '\uFEAA'], 'ذ': ['\uFEAB', '\uFEAC'], 'ر': ['\uFEAD', '\uFEAE'],
  'ز': ['\uFEAF', '\uFEB0'], 'س': ['\uFEB1', '\uFEB2', '\uFEB3', '\uFEB4'],
  'ش': ['\uFEB5', '\uFEB6', '\uFEB7', '\uFEB8'], 'ص': ['\uFEB9', '\uFEBA', '\uFEBB', '\uFEBC'],
  'ض': ['\uFEBD', '\uFEBE', '\uFEBF', '\uFEC0'], 'ط': ['\uFEC1', '\uFEC2', '\uFEC3', '\uFEC4'],
  'ظ': ['\uFEC5', '\uFEC6', '\uFEC7', '\uFEC8'], 'ع': ['\uFEC9', '\uFECA', '\uFECB', '\uFECC'],
  'غ': ['\uFECD', '\uFECE', '\uFECF', '\uFED0'], 'ف': ['\uFED1', '\uFED2', '\uFED3', '\uFED4'],
  'ق': ['\uFED5', '\uFED6', '\uFED7', '\uFED8'], 'ك': ['\uFED9', '\uFEDA', '\uFEDB', '\uFEDC'],
  'ل': ['\uFEDD', '\uFEDE', '\uFEDF', '\uFEE0'], 'م': ['\uFEE1', '\uFEE2', '\uFEE3', '\uFEE4'],
  'ن': ['\uFEE5', '\uFEE6', '\uFEE7', '\uFEE8'], 'ه': ['\uFEE9', '\uFEEA', '\uFEEB', '\uFEEC'],
  'و': ['\uFEED', '\uFEEE'], 'ى': ['\uFEEF', '\uFEF0'],
  'ي': ['\uFEF1', '\uFEF2', '\uFEF3', '\uFEF4'],
  'ٱ': ['\uFB50', '\uFB51'], 'پ': ['\uFB56', '\uFB57', '\uFB58', '\uFB59'],
  'چ': ['\uFB7A', '\uFB7B', '\uFB7C', '\uFB7D'], 'گ': ['\uFB92', '\uFB93', '\uFB94', '\uFB95'],
  'ڤ': ['\uFB6A', '\uFB6B', '\uFB6C', '\uFB6D'],
};
const LAM_ALEF: Record<string, [string, string]> = {
  'آ': ['\uFEF5', '\uFEF6'], 'أ': ['\uFEF7', '\uFEF8'],
  'إ': ['\uFEF9', '\uFEFA'], 'ا': ['\uFEFB', '\uFEFC'],
};
const DUAL_JOIN = new Set([...'ئبتثجحخسشصضطظعغفقكلمنهيپچگڤ']);
const RIGHT_JOIN = new Set([...'آأؤإاةدذرزوٱى']);
const isDiacritic = (ch: string): boolean => {
  const c = ch.codePointAt(0) ?? 0;
  return (c >= 0x064b && c <= 0x065f) || c === 0x0670 || (c >= 0x06d6 && c <= 0x06ed);
};
const isArabicLetter = (ch: string): boolean =>
  ch in AR_FORMS || ch === 'ـ' || isDiacritic(ch);
export const hasArabicPresentationForms = (s: string): boolean =>
  /[\uFB50-\uFDFF\uFE70-\uFEFF]/.test(s);

const UNSHAPE_MAP = new Map<string, string>();
for (const [logical, forms] of Object.entries(AR_FORMS))
  for (const f of forms) UNSHAPE_MAP.set(f, logical);
for (const [alef, [iso, fin]] of Object.entries(LAM_ALEF)) {
  UNSHAPE_MAP.set(iso, 'ل' + alef);
  UNSHAPE_MAP.set(fin, 'ل' + alef);
}
UNSHAPE_MAP.set('\uFE71', 'ـ'); // tatweel presentation-ish

type RunKind = 'A' | 'L' | 'N';
function classifyRuns(s: string): { kind: RunKind; text: string }[] {
  const chars = [...s];
  const kinds: RunKind[] = chars.map((ch, i) => {
    const c = ch.codePointAt(0) ?? 0;
    if (isArabicLetter(ch) || (c >= 0x0600 && c <= 0x06ff) || (c >= 0xfb50 && c <= 0xfdff) || (c >= 0xfe70 && c <= 0xfeff)) return 'A';
    if (/[A-Za-z0-9]/.test(ch)) return 'L';
    if ('.,:/-+'.includes(ch)
      && /[0-9]/.test(chars[i - 1] ?? '') && /[0-9]/.test(chars[i + 1] ?? '')) return 'L';
    return 'N';
  });
  const runs: { kind: RunKind; text: string }[] = [];
  chars.forEach((ch, i) => {
    const last = runs[runs.length - 1];
    if (last && last.kind === kinds[i]) last.text += ch;
    else runs.push({ kind: kinds[i], text: ch });
  });
  // neutrals flanked by the same kind join that run (spaces inside a phrase)
  for (let i = 1; i < runs.length - 1; i++) {
    if (runs[i].kind === 'N' && runs[i - 1].kind === runs[i + 1].kind && runs[i - 1].kind !== 'N') {
      runs[i].kind = runs[i - 1].kind;
    }
  }
  const merged: typeof runs = [];
  for (const r of runs) {
    const last = merged[merged.length - 1];
    if (last && last.kind === r.kind) last.text += r.text;
    else merged.push({ ...r });
  }
  return merged;
}
/** Reverse run order and Arabic runs (cluster-wise, diacritics stay with
 *  their base). LTR runs — Latin words and numbers — keep internal order.
 *  An involution: applying it twice restores the input. */
function bidiReorder(s: string): string {
  if (!/[؀-ۿﭐ-﷿ﹰ-﻿]/.test(s)) return s;
  const reverseClusters = (t: string): string => {
    const clusters: string[] = [];
    for (const ch of t) {
      if (isDiacritic(ch) && clusters.length) clusters[clusters.length - 1] += ch;
      else clusters.push(ch);
    }
    return clusters.reverse().join('');
  };
  return classifyRuns(s).reverse()
    .map((r) => (r.kind === 'A' ? reverseClusters(r.text) : r.text)).join('');
}

/** Logical Arabic -> presentation forms + lam-alef ligatures in visual
 *  (display) order, preserving LTR numbers/Latin runs. For PDF text
 *  showing operators that paint glyphs left-to-right with no shaping. */
export function shapeArabicForPdf(logical: string): string {
  const chars = [...logical];
  const letterAt = (from: number, dir: 1 | -1): string | null => {
    for (let i = from; i >= 0 && i < chars.length; i += dir) {
      if (isDiacritic(chars[i])) continue;
      return chars[i];
    }
    return null;
  };
  let shaped = '';
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    if (ch === 'ل' && i + 1 < chars.length && chars[i + 1] in LAM_ALEF) {
      const prev = letterAt(i - 1, -1);
      const joinsPrev = prev !== null && DUAL_JOIN.has(prev);
      shaped += LAM_ALEF[chars[i + 1]][joinsPrev ? 1 : 0];
      i++; // alef consumed; it never joins forward
      continue;
    }
    const forms = AR_FORMS[ch];
    if (!forms) { shaped += ch; continue; }
    const prev = letterAt(i - 1, -1);
    const next = letterAt(i + 1, 1);
    const joinsPrev = prev !== null && DUAL_JOIN.has(prev) && ch !== 'ء';
    const joinsNext = DUAL_JOIN.has(ch) && next !== null && isArabicLetter(next) && next !== 'ء';
    if (forms.length === 4)
      shaped += forms[joinsPrev && joinsNext ? 3 : joinsPrev ? 1 : joinsNext ? 2 : 0];
    else if (forms.length === 2) shaped += forms[joinsPrev ? 1 : 0];
    else shaped += forms[0];
  }
  return bidiReorder(shaped);
}

/** Visual-order presentation-form text (as extracted from many PDFs) ->
 *  clean logical Arabic. Inverse of shapeArabicForPdf. */
export function unshapeArabicPdfText(visual: string): string {
  // Reorder first, while lam-alef is still one glyph/cluster; expanding it
  // to ل+alef before reversal would flip the pair.
  const logicalOrder = bidiReorder(visual);
  return [...logicalOrder].map((ch) => UNSHAPE_MAP.get(ch) ?? ch).join('');
}

// ---------------------------------------------------------------- PDF types
export interface PdfTextSegment {
  page: number; text: string; rawText: string;
  x0: number; y0: number; x1: number; y1: number;
  fontSize: number; font?: string;
}
export interface PdfVectorPath {
  page: number;
  points: { x: number; y: number }[];
  closed: boolean;
  rect?: boolean;
  curves?: { kind: 'c' | 'v' | 'y'; points: { x: number; y: number }[] }[];
  stroke?: string; fill?: string; lineWidth?: number; paint?: string;
}
export interface PdfPageInfo {
  page: number; mediaBox: [number, number, number, number];
  width: number; height: number;
}
export interface PdfMetadata {
  info: Record<string, string>;
  xmp: Record<string, string>;
  title?: string; author?: string; creator?: string; producer?: string;
  subject?: string; keywords?: string;
  creationDate?: string; modDate?: string;
}
export interface PdfScale { text: string; numerator: number; denominator: number; ratio: string }
export interface PdfDeepDoc {
  verified: false;
  version: string;
  metadata: PdfMetadata;
  pages: PdfPageInfo[];
  segments: PdfTextSegment[];
  paths: PdfVectorPath[];
  text: string;
  scale: PdfScale | null;
  canonicalHash: string;
  objectCount: number;
  warnings: string[];
}

const latin1 = (bytes: Uint8Array): string => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 8192)
    s += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return s;
};
const utf8 = (bytes: Uint8Array): string => new TextDecoder('utf-8', { fatal: false }).decode(bytes);

interface PdfObject { num: number; gen: number; dict: string; stream: Uint8Array | null }

function parseObjects(bytes: Uint8Array, src: string): Map<number, PdfObject> {
  const objects = new Map<number, PdfObject>();
  const re = /(\d+)\s+(\d+)\s+obj\b/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src)) !== null) {
    const num = Number(m[1]), gen = Number(m[2]);
    const bodyStart = re.lastIndex;
    const endIdx = src.indexOf('endobj', bodyStart);
    if (endIdx < 0) continue;
    const body = src.slice(bodyStart, endIdx);
    let stream: Uint8Array | null = null;
    let dict = body;
    const sIdx = body.search(/\bstream(?=\r\n|\n|\r)/);
    if (sIdx >= 0) {
      dict = body.slice(0, sIdx);
      let dataStart = bodyStart + sIdx + 'stream'.length;
      if (src.startsWith('\r\n', dataStart)) dataStart += 2;
      else if (src[dataStart] === '\n' || src[dataStart] === '\r') dataStart += 1;
      const lenMatch = dict.match(/\/Length\s+(\d+)(?!\s+\d+\s+R)/);
      const declared = lenMatch ? Number(lenMatch[1]) : NaN;
      if (Number.isFinite(declared) && dataStart + declared <= bytes.length
        && src.slice(dataStart + declared, dataStart + declared + 24).includes('endstream')) {
        stream = bytes.slice(dataStart, dataStart + declared);
      } else {
        const eIdx = src.indexOf('endstream', dataStart);
        let dataEnd = eIdx < 0 ? endIdx : eIdx;
        while (dataEnd > dataStart && (src[dataEnd - 1] === '\n' || src[dataEnd - 1] === '\r')) dataEnd--;
        stream = bytes.slice(dataStart, dataEnd);
      }
    }
    objects.set(num, { num, gen, dict, stream });
  }
  return objects;
}

const refOf = (dict: string, key: string): number | null => {
  const m = dict.match(new RegExp(`/${key}\\s+(\\d+)\\s+\\d+\\s+R\\b`));
  return m ? Number(m[1]) : null;
};
const nameOf = (dict: string, key: string): string | null => {
  const m = dict.match(new RegExp(`/${key}\\s*/([A-Za-z0-9_.\\-+]+)`));
  return m ? m[1] : null;
};

/** Parse a literal-string / hex-string / name / number value at pos. */
function parseValueAt(src: string, pos: number): { bytes?: Uint8Array; text?: string; end: number } | null {
  let i = pos;
  while (i < src.length && /\s/.test(src[i])) i++;
  if (src[i] === '(') {
    const out: number[] = [];
    let depth = 1;
    i++;
    while (i < src.length && depth > 0) {
      const ch = src[i];
      if (ch === '\\') {
        const n = src[i + 1];
        if (n === 'n') { out.push(10); i += 2; }
        else if (n === 'r') { out.push(13); i += 2; }
        else if (n === 't') { out.push(9); i += 2; }
        else if (n === 'b') { out.push(8); i += 2; }
        else if (n === 'f') { out.push(12); i += 2; }
        else if (n === '(' || n === ')' || n === '\\') { out.push(n.charCodeAt(0)); i += 2; }
        else if (n === '\r' || n === '\n') { i += n === '\r' && src[i + 2] === '\n' ? 3 : 2; }
        else if (/[0-7]/.test(n ?? '')) {
          let oct = '';
          let j = i + 1;
          while (j < src.length && oct.length < 3 && /[0-7]/.test(src[j])) oct += src[j++];
          out.push(parseInt(oct, 8) & 0xff);
          i = j;
        } else { out.push((n ?? '').charCodeAt(0) & 0xff); i += 2; }
      } else if (ch === '(') { depth++; out.push(40); i++; }
      else if (ch === ')') { depth--; if (depth > 0) out.push(41); i++; }
      else { out.push(ch.charCodeAt(0) & 0xff); i++; }
    }
    return { bytes: Uint8Array.from(out), end: i };
  }
  if (src[i] === '<' && src[i + 1] !== '<') {
    const close = src.indexOf('>', i);
    if (close < 0) return null;
    const hex = src.slice(i + 1, close).replace(/\s/g, '');
    const padded = hex.length % 2 ? hex + '0' : hex;
    const out = new Uint8Array(padded.length / 2);
    for (let k = 0; k < out.length; k++) out[k] = parseInt(padded.slice(k * 2, k * 2 + 2), 16);
    return { bytes: out, end: close + 1 };
  }
  const word = src.slice(i).match(/^\/?[^\s<>()[\]{}/%]+/);
  if (word) return { text: word[0].replace(/^\//, ''), end: i + word[0].length };
  return null;
}

const WINANSI_HIGH: Record<number, string> = {
  0x80: '€', 0x82: '‚', 0x83: 'ƒ', 0x84: '„', 0x85: '…', 0x86: '†', 0x87: '‡',
  0x88: 'ˆ', 0x89: '‰', 0x8a: 'Š', 0x8b: '‹', 0x8c: 'Œ', 0x8e: 'Ž', 0x91: '‘',
  0x92: '’', 0x93: '“', 0x94: '”', 0x95: '•', 0x96: '–', 0x97: '—', 0x98: '˜',
  0x99: '™', 0x9a: 'š', 0x9b: '›', 0x9c: 'œ', 0x9e: 'ž', 0x9f: 'Ÿ',
};
function decodeUtf16(bytes: Uint8Array, littleEndian: boolean): string {
  let s = '';
  for (let i = 0; i + 1 < bytes.length; i += 2) {
    const code = littleEndian ? bytes[i] | (bytes[i + 1] << 8) : (bytes[i] << 8) | bytes[i + 1];
    if (code !== 0xfeff) s += String.fromCharCode(code);
  }
  return s;
}
export function decodePdfTextBytes(bytes: Uint8Array, cmap?: Map<string, string>): string {
  if (cmap && cmap.size) {
    const lens = [...new Set([...cmap.keys()].map((k) => k.length / 2))].sort((a, b) => b - a);
    let s = '';
    let i = 0;
    while (i < bytes.length) {
      let hit: string | undefined;
      let used = 0;
      for (const len of lens) {
        if (i + len > bytes.length) continue;
        const key = [...bytes.subarray(i, i + len)]
          .map((b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
        hit = cmap.get(key);
        if (hit !== undefined) { used = len; break; }
      }
      if (hit !== undefined) { s += hit; i += used; }
      else { s += String.fromCharCode(bytes[i]); i++; }
    }
    return s;
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) return decodeUtf16(bytes, false);
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) return decodeUtf16(bytes, true);
  // Bare UTF-16BE (common for Arabic presentation forms in hex strings):
  // high bytes cluster in 0x00 / 0x06 / 0xFB / 0xFD / 0xFE.
  if (bytes.length >= 4 && bytes.length % 2 === 0) {
    let hits = 0;
    for (let i = 0; i < bytes.length; i += 2)
      if ([0x00, 0x06, 0xfb, 0xfd, 0xfe].includes(bytes[i])) hits++;
    if (hits / (bytes.length / 2) >= 0.6) return decodeUtf16(bytes, false);
  }
  if (bytes.some((b) => b >= 0xc2)) {
    try {
      const s = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      if (!/[\x00-\x08\x0e-\x1f]/.test(s)) return s;
    } catch { /* fall through to WinAnsi */ }
  }
  return [...bytes].map((b) => WINANSI_HIGH[b] ?? String.fromCharCode(b)).join('');
}

function decodeStream(obj: PdfObject, warnings: string[]): Uint8Array | null {
  if (!obj.stream) return null;
  const filterMatch = obj.dict.match(/\/Filter\s*(\[[^\]]*\]|\/[A-Za-z0-9]+)/);
  const filters = filterMatch ? [...filterMatch[1].matchAll(/\/([A-Za-z0-9]+)/g)].map((x) => x[1]) : [];
  let data = obj.stream;
  for (const f of filters) {
    if (f === 'FlateDecode' || f === 'Fl') {
      try { data = inflateZlib(data); }
      catch (e) {
        warnings.push(`object ${obj.num}: FlateDecode failed (${e instanceof Error ? e.message : e})`);
        return null;
      }
      data = applyPredictor(data, obj.dict, warnings);
    } else {
      warnings.push(`object ${obj.num}: unsupported filter /${f} — stream not decoded`);
      return null;
    }
  }
  return data;
}
function applyPredictor(data: Uint8Array, dict: string, warnings: string[]): Uint8Array {
  const pred = Number(dict.match(/\/Predictor\s+(\d+)/)?.[1] ?? 1);
  if (pred === 1) return data;
  const columns = Number(dict.match(/\/Columns\s+(\d+)/)?.[1] ?? 1);
  const colors = Number(dict.match(/\/Colors\s+(\d+)/)?.[1] ?? 1);
  const bpc = Number(dict.match(/\/BitsPerComponent\s+(\d+)/)?.[1] ?? 8);
  if (pred === 2) { warnings.push('TIFF predictor 2 not applied'); return data; }
  if (pred < 10) return data;
  const rowBytes = Math.ceil((colors * columns * bpc) / 8);
  const bpp = Math.max(1, Math.ceil((colors * bpc) / 8));
  const out: number[] = [];
  let prev = new Uint8Array(rowBytes);
  for (let off = 0; off + rowBytes + 1 <= data.length; off += rowBytes + 1) {
    const type = data[off];
    const row = Uint8Array.from(data.subarray(off + 1, off + 1 + rowBytes));
    for (let i = 0; i < rowBytes; i++) {
      const left = i >= bpp ? row[i - bpp] : 0;
      const up = prev[i];
      const upLeft = i >= bpp ? prev[i - bpp] : 0;
      if (type === 1) row[i] = (row[i] + left) & 0xff;
      else if (type === 2) row[i] = (row[i] + up) & 0xff;
      else if (type === 3) row[i] = (row[i] + ((left + up) >> 1)) & 0xff;
      else if (type === 4) {
        const p = left + up - upLeft;
        const pa = Math.abs(p - left), pb = Math.abs(p - up), pc = Math.abs(p - upLeft);
        row[i] = (row[i] + (pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft)) & 0xff;
      }
    }
    out.push(...row);
    prev = row;
  }
  return Uint8Array.from(out);
}

function parseToUnicodeCMap(text: string): Map<string, string> {
  const map = new Map<string, string>();
  const dstText = (hex: string): string => {
    const bytes = new Uint8Array(hex.length / 2);
    for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
    return bytes.length >= 2 && bytes.length % 2 === 0
      ? decodeUtf16(bytes, false) : latin1(bytes);
  };
  for (const block of text.matchAll(/beginbfchar([\s\S]*?)endbfchar/g))
    for (const e of block[1].matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g))
      map.set(e[1].toUpperCase().padStart(e[1].length + (e[1].length % 2), '0'), dstText(e[2]));
  for (const block of text.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    for (const line of block[1].split('\n')) {
      const arr = line.match(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*\[([^\]]*)\]/);
      if (arr) {
        const lo = parseInt(arr[1], 16);
        const width = arr[1].length;
        [...arr[3].matchAll(/<([0-9A-Fa-f]+)>/g)].forEach((d, k) =>
          map.set((lo + k).toString(16).toUpperCase().padStart(width, '0'), dstText(d[1])));
        continue;
      }
      const rng = line.match(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/);
      if (rng) {
        const lo = parseInt(rng[1], 16), hi = parseInt(rng[2], 16);
        const width = rng[1].length;
        const dst = dstText(rng[3]);
        for (let code = lo; code <= hi && code - lo < 65536; code++) {
          const shifted = [...dst].map((ch, idx) =>
            idx === dst.length - 1
              ? String.fromCharCode(ch.charCodeAt(0) + (code - lo)) : ch).join('');
          map.set(code.toString(16).toUpperCase().padStart(width, '0'), shifted);
        }
      }
    }
  }
  return map;
}

function parseInfoDict(dict: string): Record<string, string> {
  const info: Record<string, string> = {};
  const re = /\/([A-Za-z]+)\s*/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(dict)) !== null) {
    const v = parseValueAt(dict, re.lastIndex);
    if (!v) continue;
    if (v.bytes) info[m[1]] = decodePdfTextBytes(v.bytes);
    else if (v.text !== undefined && !/^\d+$/.test(v.text)) info[m[1]] = v.text;
    re.lastIndex = Math.max(re.lastIndex, v.end);
  }
  return info;
}
const pdfDateToIso = (raw?: string): string | undefined => {
  if (!raw) return undefined;
  const m = raw.match(/D:(\d{4})(\d{2})?(\d{2})?(\d{2})?(\d{2})?(\d{2})?/);
  if (!m) return raw;
  const [, y, mo = '01', d = '01', hh = '00', mm = '00', ss = '00'] = m;
  return `${y}-${mo}-${d}T${hh}:${mm}:${ss}`;
};
function parseXmp(xml: string): Record<string, string> {
  const xmp: Record<string, string> = {};
  const unesc = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&').trim();
  for (const m of xml.matchAll(/<([a-zA-Z]+:[A-Za-z]+)>([\s\S]*?)<\/\1>/g)) {
    const lis = [...m[2].matchAll(/<rdf:li[^>]*>([\s\S]*?)<\/rdf:li>/g)].map((x) => unesc(x[1]));
    const value = lis.length ? lis.join('; ') : unesc(m[2].replace(/<[^>]+>/g, ''));
    if (value) xmp[m[1]] = value;
  }
  for (const m of xml.matchAll(/\b([a-zA-Z]+:[A-Za-z]+)="([^"]*)"/g))
    if (!(m[1] in xmp) && m[2]) xmp[m[1]] = unesc(m[2]);
  return xmp;
}

// ------------------------------------------------------- content interpreter
type Mat = [number, number, number, number, number, number];
const IDENT: Mat = [1, 0, 0, 1, 0, 0];
/** apply m first, then n */
const matMul = (m: Mat, n: Mat): Mat => [
  m[0] * n[0] + m[1] * n[2],
  m[0] * n[1] + m[1] * n[3],
  m[2] * n[0] + m[3] * n[2],
  m[2] * n[1] + m[3] * n[3],
  m[4] * n[0] + m[5] * n[2] + n[4],
  m[4] * n[1] + m[5] * n[3] + n[5],
];
const matPoint = (m: Mat, x: number, y: number) => ({
  x: m[0] * x + m[2] * y + m[4],
  y: m[1] * x + m[3] * y + m[5],
});

type Tok =
  | { t: 'num'; v: number }
  | { t: 'name'; v: string }
  | { t: 'str'; bytes: Uint8Array }
  | { t: 'arr'; items: Tok[] }
  | { t: 'op'; v: string };

function tokenizeContent(src: string): Tok[] {
  const toks: Tok[] = [];
  let i = 0;
  const parseArray = (): Tok[] => {
    const items: Tok[] = [];
    i++; // [
    while (i < src.length) {
      const tok = next(true);
      if (tok === null) break;
      if (tok.t === 'op' && tok.v === ']') break;
      items.push(tok);
    }
    return items;
  };
  const next = (inArray = false): Tok | null => {
    while (i < src.length) {
      const ch = src[i];
      if (/\s/.test(ch)) { i++; continue; }
      if (ch === '%') { while (i < src.length && src[i] !== '\n') i++; continue; }
      if (ch === '[') return { t: 'arr', items: parseArray() };
      if (ch === ']') { i++; return { t: 'op', v: ']' }; }
      if (ch === '(' || (ch === '<' && src[i + 1] !== '<')) {
        const v = parseValueAt(src, i);
        if (v?.bytes) { i = v.end; return { t: 'str', bytes: v.bytes }; }
        i++;
        continue;
      }
      if (ch === '<' && src[i + 1] === '<') { // inline dict: skip balanced
        let depth = 0;
        while (i < src.length) {
          if (src.startsWith('<<', i)) { depth++; i += 2; }
          else if (src.startsWith('>>', i)) { depth--; i += 2; if (!depth) break; }
          else i++;
        }
        return { t: 'op', v: '<<dict>>' };
      }
      if (ch === '/') {
        const m = src.slice(i).match(/^\/([^\s<>()[\]{}/%]+)/);
        i += m ? m[0].length : 1;
        const name = (m?.[1] ?? '').replace(/#([0-9A-Fa-f]{2})/g,
          (_, h) => String.fromCharCode(parseInt(h, 16)));
        return { t: 'name', v: name };
      }
      if (ch === "'" || ch === '"') { i++; return { t: 'op', v: ch }; }
      const num = src.slice(i).match(/^[+-]?(?:\d+\.?\d*|\.\d+)/);
      if (num && (inArray || /[\s[\]<>()/%]/.test(src[i + num[0].length] ?? ' '))) {
        i += num[0].length;
        return { t: 'num', v: Number(num[0]) };
      }
      const word = src.slice(i).match(/^[^\s<>()[\]{}/%]+/);
      if (word) { i += word[0].length; return { t: 'op', v: word[0] }; }
      i++;
    }
    return null;
  };
  for (;;) {
    const tok = next();
    if (tok === null) break;
    toks.push(tok);
  }
  return toks;
}

interface FontInfo { baseFont?: string; cmap?: Map<string, string> }

function interpretContent(
  content: Uint8Array, page: number, fonts: Map<string, FontInfo>,
  segments: PdfTextSegment[], paths: PdfVectorPath[],
): void {
  const toks = tokenizeContent(latin1(content));
  let ctm: Mat = [...IDENT];
  const gstack: { ctm: Mat; stroke?: string; fill?: string; lineWidth: number }[] = [];
  let stroke: string | undefined, fill: string | undefined, lineWidth = 1;
  let fontName = '', fontSize = 12, leading = 0, charSpace = 0, horizScale = 100;
  let tm: Mat = [...IDENT], tlm: Mat = [...IDENT];
  let pts: { x: number; y: number }[] = [];
  let curves: NonNullable<PdfVectorPath['curves']> = [];
  let closed = false, isRect = false;
  let cur = { x: 0, y: 0 };
  const stack: Tok[] = [];
  const nums = (): number[] => stack.filter((t): t is Extract<Tok, { t: 'num' }> => t.t === 'num').map((t) => t.v);
  const color = (ns: number[]): string =>
    ns.length >= 3 ? `rgb(${ns.slice(0, 3).map((v) => Math.round(v * 255)).join(',')})`
      : ns.length === 1 ? `gray(${Math.round(ns[0] * 255)})` : `cmyk(${ns.join(',')})`;

  const showText = (bytes: Uint8Array, kernAdjust = 0, extraText = ''): void => {
    const font = fonts.get(fontName);
    let raw = decodePdfTextBytes(bytes, font?.cmap) + extraText;
    const text = hasArabicPresentationForms(raw) ? unshapeArabicPdfText(raw) : raw;
    const combined = matMul(tm, ctm);
    const effSize = Math.abs(fontSize) * Math.hypot(combined[1], combined[3]) || fontSize;
    const glyphs = [...text].length;
    const width = glyphs * 0.5 * fontSize * (horizScale / 100)
      + glyphs * charSpace + kernAdjust;
    const origin = matPoint(combined, 0, 0);
    const end = matPoint(combined, width, 0);
    if (text.trim()) {
      segments.push({
        page, text: text.trim(), rawText: raw,
        x0: round6(Math.min(origin.x, end.x)), y0: round6(origin.y),
        x1: round6(Math.max(origin.x, end.x)), y1: round6(origin.y + effSize),
        fontSize: round6(effSize), font: font?.baseFont ?? fontName,
      });
    }
    tm = matMul([1, 0, 0, 1, width, 0], tm);
  };
  const paint = (op: string): void => {
    if (pts.length >= 2 && op !== 'n') {
      paths.push({
        page, points: pts, closed: closed || /[fFbBs]/.test(op),
        rect: isRect || undefined,
        curves: curves.length ? curves : undefined,
        stroke, fill, lineWidth, paint: op,
      });
    }
    pts = []; curves = []; closed = false; isRect = false;
  };

  for (const tok of toks) {
    if (tok.t !== 'op') { stack.push(tok); continue; }
    const op = tok.v;
    const ns = nums();
    switch (op) {
      case 'q': gstack.push({ ctm, stroke, fill, lineWidth }); break;
      case 'Q': {
        const g = gstack.pop();
        if (g) { ctm = g.ctm; stroke = g.stroke; fill = g.fill; lineWidth = g.lineWidth; }
        break;
      }
      case 'cm': if (ns.length >= 6) ctm = matMul(ns.slice(0, 6) as Mat, ctm); break;
      case 'w': lineWidth = ns[0] ?? lineWidth; break;
      case 'RG': case 'G': case 'K': stroke = color(ns); break;
      case 'rg': case 'g': case 'k': fill = color(ns); break;
      case 'BT': tm = [...IDENT]; tlm = [...IDENT]; break;
      case 'ET': break;
      case 'Tf': {
        const name = stack.find((t) => t.t === 'name');
        if (name?.t === 'name') fontName = name.v;
        fontSize = ns[ns.length - 1] ?? fontSize;
        break;
      }
      case 'Tm': if (ns.length >= 6) { tm = ns.slice(0, 6) as Mat; tlm = [...tm]; } break;
      case 'Td': case 'TD': {
        if (op === 'TD') leading = -(ns[1] ?? 0);
        tlm = matMul([1, 0, 0, 1, ns[0] ?? 0, ns[1] ?? 0], tlm);
        tm = [...tlm];
        break;
      }
      case 'TL': leading = ns[0] ?? leading; break;
      case 'Tc': charSpace = ns[0] ?? 0; break;
      case 'Tz': horizScale = ns[0] ?? 100; break;
      case 'T*': tlm = matMul([1, 0, 0, 1, 0, -leading], tlm); tm = [...tlm]; break;
      case 'Tj': {
        const s = stack.find((t) => t.t === 'str');
        if (s?.t === 'str') showText(s.bytes);
        break;
      }
      case 'TJ': {
        const arr = stack.find((t) => t.t === 'arr');
        if (arr?.t === 'arr') {
          const all: number[] = [];
          let kern = 0;
          let spaced = '';
          for (const item of arr.items) {
            if (item.t === 'str') {
              const decoded = decodePdfTextBytes(item.bytes, fonts.get(fontName)?.cmap);
              if (spaced && !spaced.endsWith(' ') && kern < -200) spaced += ' ';
              spaced += decoded;
              all.push(...item.bytes);
            } else if (item.t === 'num') kern = item.v;
          }
          // kern adjustments widen/narrow the advance; spacing already in text
          let adjust = 0;
          for (const item of arr.items)
            if (item.t === 'num') adjust += (-item.v / 1000) * fontSize;
          const raw = spaced;
          const text = hasArabicPresentationForms(raw) ? unshapeArabicPdfText(raw) : raw;
          const combined = matMul(tm, ctm);
          const effSize = Math.abs(fontSize) * Math.hypot(combined[1], combined[3]) || fontSize;
          const width = [...text].length * 0.5 * fontSize + adjust;
          const origin = matPoint(combined, 0, 0);
          const end = matPoint(combined, width, 0);
          if (text.trim()) segments.push({
            page, text: text.trim(), rawText: raw,
            x0: round6(Math.min(origin.x, end.x)), y0: round6(origin.y),
            x1: round6(Math.max(origin.x, end.x)), y1: round6(origin.y + effSize),
            fontSize: round6(effSize), font: fonts.get(fontName)?.baseFont ?? fontName,
          });
          tm = matMul([1, 0, 0, 1, width, 0], tm);
        }
        break;
      }
      case "'": case '"': {
        tlm = matMul([1, 0, 0, 1, 0, -leading || -fontSize * 1.2], tlm);
        tm = [...tlm];
        const s = [...stack].reverse().find((t) => t.t === 'str');
        if (s?.t === 'str') showText(s.bytes);
        break;
      }
      case 'm': cur = matPoint(ctm, ns[0] ?? 0, ns[1] ?? 0); pts.push({ x: round6(cur.x), y: round6(cur.y) }); break;
      case 'l': cur = matPoint(ctm, ns[0] ?? 0, ns[1] ?? 0); pts.push({ x: round6(cur.x), y: round6(cur.y) }); break;
      case 'c': case 'v': case 'y': {
        const rawPts: [number, number][] = op === 'c'
          ? [[ns[0], ns[1]], [ns[2], ns[3]], [ns[4], ns[5]]]
          : [[ns[0], ns[1]], [ns[2], ns[3]]];
        const cps = rawPts.map(([x, y]) => {
          const p = matPoint(ctm, x ?? 0, y ?? 0);
          return { x: round6(p.x), y: round6(p.y) };
        });
        curves.push({ kind: op, points: cps });
        cur = cps[cps.length - 1];
        pts.push(cur);
        break;
      }
      case 're': {
        const [x, y, w, h] = [ns[0] ?? 0, ns[1] ?? 0, ns[2] ?? 0, ns[3] ?? 0];
        const corners = [[x, y], [x + w, y], [x + w, y + h], [x, y + h]]
          .map(([cx, cy]) => { const p = matPoint(ctm, cx, cy); return { x: round6(p.x), y: round6(p.y) }; });
        pts.push(...corners);
        closed = true; isRect = true;
        cur = corners[0];
        break;
      }
      case 'h': closed = true; if (pts.length) cur = pts[0]; break;
      case 'S': case 's': case 'f': case 'F': case 'f*': case 'B': case 'B*':
      case 'b': case 'b*': case 'n':
        if (op === 's' || op === 'b' || op === 'b*') closed = true;
        paint(op);
        break;
      default: break; // Do, gs, Tr, Tw, Ts, ri, i, J, j, M, d, W, W*, BX/EX…
    }
    stack.length = 0;
  }
}

export function detectPdfScale(segments: PdfTextSegment[]): PdfScale | null {
  const joined = segments.map((s) => s.text).join('\n');
  const labelled = joined.match(/(?:scale|مقياس(?:\s*الرسم)?)\s*[:=]?\s*1\s*[:\/]\s*(\d+(?:\.\d+)?)/i);
  const bare = joined.match(/\b1\s*:\s*(\d{2,5})\b/);
  const m = labelled ?? bare;
  if (!m) return null;
  const denominator = Number(m[1]);
  return { text: m[0].trim(), numerator: 1, denominator, ratio: `1:${m[1]}` };
}

export function parsePdfDeep(bytes: Uint8Array): PdfDeepDoc {
  if (!bytes || bytes.length === 0) halt('parsePdfDeep: no PDF bytes');
  const src = latin1(bytes);
  if (!src.startsWith('%PDF-')) halt('parsePdfDeep: missing %PDF- header — not a PDF');
  const version = src.slice(5, 8);
  const warnings: string[] = [];
  if (/\/Encrypt\b/.test(src)) warnings.push('document declares /Encrypt — decryption not attempted; extraction may be incomplete');
  const objects = parseObjects(bytes, src);

  // ---- metadata: trailer /Info + XMP stream
  const infoRef = Number(src.match(/\/Info\s+(\d+)\s+\d+\s+R/)?.[1] ?? NaN);
  const info = Number.isFinite(infoRef) && objects.has(infoRef)
    ? parseInfoDict(objects.get(infoRef)!.dict) : {};
  let xmp: Record<string, string> = {};
  for (const obj of objects.values()) {
    if (!obj.stream) continue;
    const isMeta = /\/Type\s*\/Metadata/.test(obj.dict) || /\/Subtype\s*\/XML/.test(obj.dict);
    const decoded = decodeStream(obj, warnings);
    if (!decoded) continue;
    const text = utf8(decoded);
    if (isMeta || text.includes('<x:xmpmeta') || text.includes('<rdf:RDF')) {
      xmp = parseXmp(text);
      if (Object.keys(xmp).length) break;
    }
  }
  const metadata: PdfMetadata = {
    info, xmp,
    title: info.Title ?? xmp['dc:title'],
    author: info.Author ?? xmp['dc:creator'],
    creator: info.Creator ?? xmp['xmp:CreatorTool'],
    producer: info.Producer ?? xmp['pdf:Producer'],
    subject: info.Subject ?? xmp['dc:description'],
    keywords: info.Keywords ?? xmp['pdf:Keywords'],
    creationDate: pdfDateToIso(info.CreationDate) ?? xmp['xmp:CreateDate'],
    modDate: pdfDateToIso(info.ModDate) ?? xmp['xmp:ModifyDate'],
  };

  // ---- pages in document order via /Root -> /Pages -> /Kids
  interface PageNode { obj: PdfObject; mediaBox?: [number, number, number, number]; resources?: string }
  const mediaBoxOf = (dict: string): [number, number, number, number] | undefined => {
    const inline = dict.match(/\/MediaBox\s*\[\s*([-\d.\s]+)\]/);
    if (inline) {
      const ns = inline[1].trim().split(/\s+/).map(Number);
      if (ns.length === 4 && ns.every(Number.isFinite)) return ns as [number, number, number, number];
    }
    const ref = refOf(dict, 'MediaBox');
    if (ref !== null && objects.has(ref)) {
      const ns = [...objects.get(ref)!.dict.matchAll(/[+-]?(?:\d+\.?\d*|\.\d+)/g)].map((x) => Number(x[0]));
      if (ns.length >= 4) return ns.slice(0, 4) as [number, number, number, number];
    }
    return undefined;
  };
  const pageNodes: PageNode[] = [];
  const rootRef = Number(src.match(/\/Root\s+(\d+)\s+\d+\s+R/)?.[1] ?? NaN);
  const walkPages = (
    objNum: number, inheritedBox: PageNode['mediaBox'], inheritedRes: string | undefined, depth: number,
  ): void => {
    if (depth > 32 || !objects.has(objNum)) return;
    const obj = objects.get(objNum)!;
    const box = mediaBoxOf(obj.dict) ?? inheritedBox;
    const resRef = refOf(obj.dict, 'Resources');
    const resources = resRef !== null && objects.has(resRef)
      ? objects.get(resRef)!.dict
      : /\/Resources\s*<</.test(obj.dict) ? obj.dict : inheritedRes;
    if (/\/Type\s*\/Page(?![a-zA-Z])/.test(obj.dict)) {
      pageNodes.push({ obj, mediaBox: box, resources });
      return;
    }
    const kids = obj.dict.match(/\/Kids\s*\[([^\]]*)\]/);
    if (kids) for (const k of kids[1].matchAll(/(\d+)\s+\d+\s+R/g))
      walkPages(Number(k[1]), box, resources, depth + 1);
  };
  if (Number.isFinite(rootRef) && objects.has(rootRef)) {
    const pagesRef = refOf(objects.get(rootRef)!.dict, 'Pages');
    if (pagesRef !== null) walkPages(pagesRef, undefined, undefined, 0);
  }
  if (!pageNodes.length) {
    for (const obj of [...objects.values()].sort((a, b) => a.num - b.num))
      if (/\/Type\s*\/Page(?![a-zA-Z])/.test(obj.dict))
        pageNodes.push({ obj, mediaBox: mediaBoxOf(obj.dict) });
  }
  if (!pageNodes.length) warnings.push('no /Type /Page objects found');

  const fontCache = new Map<number, FontInfo>();
  const fontInfo = (objNum: number): FontInfo => {
    const cached = fontCache.get(objNum);
    if (cached) return cached;
    const obj = objects.get(objNum);
    const infoF: FontInfo = { baseFont: obj ? nameOf(obj.dict, 'BaseFont') ?? undefined : undefined };
    const tuRef = obj ? refOf(obj.dict, 'ToUnicode') : null;
    if (tuRef !== null && objects.has(tuRef)) {
      const decoded = decodeStream(objects.get(tuRef)!, warnings);
      if (decoded) infoF.cmap = parseToUnicodeCMap(latin1(decoded));
    }
    fontCache.set(objNum, infoF);
    return infoF;
  };

  const segments: PdfTextSegment[] = [];
  const paths: PdfVectorPath[] = [];
  const pages: PdfPageInfo[] = [];
  pageNodes.forEach((node, idx) => {
    const page = idx + 1;
    const mediaBox = node.mediaBox ?? [0, 0, 612, 792];
    pages.push({
      page, mediaBox,
      width: round6(mediaBox[2] - mediaBox[0]), height: round6(mediaBox[3] - mediaBox[1]),
    });
    // fonts from resources (inherited or own)
    const fonts = new Map<string, FontInfo>();
    const resText = node.resources ?? node.obj.dict;
    const fontSection = resText.match(/\/Font\s*<<([\s\S]*?)>>/);
    const searchIn = fontSection ? fontSection[1] : resText;
    for (const m of searchIn.matchAll(/\/([A-Za-z0-9_.\-]+)\s+(\d+)\s+\d+\s+R/g)) {
      const target = objects.get(Number(m[2]));
      if (target && (/\/BaseFont/.test(target.dict) || /\/Type\s*\/Font/.test(target.dict) || fontSection))
        fonts.set(m[1], fontInfo(Number(m[2])));
    }
    // content stream(s)
    const contentsMatch = node.obj.dict.match(/\/Contents\s*(\[[^\]]*\]|\d+\s+\d+\s+R)/);
    const contentRefs = contentsMatch
      ? [...contentsMatch[1].matchAll(/(\d+)\s+\d+\s+R/g)].map((x) => Number(x[1])) : [];
    const chunks: Uint8Array[] = [];
    for (const ref of contentRefs) {
      const obj = objects.get(ref);
      if (!obj) continue;
      const decoded = decodeStream(obj, warnings);
      if (decoded) chunks.push(decoded);
    }
    if (!chunks.length && contentRefs.length)
      warnings.push(`page ${page}: content stream(s) could not be decoded`);
    for (const chunk of chunks) interpretContent(chunk, page, fonts, segments, paths);
  });

  segments.sort((a, b) => a.page - b.page || b.y0 - a.y0 || a.x0 - b.x0);
  const text = pages.map(({ page }) => {
    const lines = new Map<string, PdfTextSegment[]>();
    for (const s of segments.filter((x) => x.page === page)) {
      const key = String(Math.round(s.y0 / 3));
      lines.set(key, [...(lines.get(key) ?? []), s]);
    }
    return [...lines.entries()].sort((a, b) => Number(b[0]) - Number(a[0]))
      .map(([, segs]) => segs.sort((a, b) => a.x0 - b.x0).map((s) => s.text).join(' '))
      .join('\n');
  }).join('\n\f\n');
  const scale = detectPdfScale(segments);
  const canonicalHash = sha256Hex(new TextEncoder().encode(stableStringify({
    metadata, pages, segments, paths, scale,
  })));
  return {
    verified: false, version, metadata, pages, segments, paths, text, scale,
    canonicalHash, objectCount: objects.size, warnings,
  };
}

// ------------------------------------------------------------------- tables
export type PdfColumnRole =
  | 'item' | 'description' | 'qty' | 'rate' | 'amount'
  | 'subtotal' | 'vat' | 'total' | 'other';
export interface PdfTableColumn { index: number; role: PdfColumnRole; header: string; x0: number; x1: number }
export interface PdfTableRow {
  kind: 'data' | 'subtotal' | 'vat' | 'total' | 'other';
  page: number; y: number; cells: string[];
  values: Partial<Record<PdfColumnRole, string>>;
  wrapped?: boolean;
}
export interface PdfReconciliationCheck {
  kind: 'qty-rate-amount' | 'sum-subtotal' | 'sum-total' | 'subtotal-vat-total' | 'subtotal-total';
  ok: boolean; expected: string; actual: string; difference: string; detail: string;
}
export interface PdfTableExtraction {
  verified: false;
  found: boolean;
  method: 'header-anchor' | 'gutter' | 'spatial-grid' | 'none';
  score: number;
  candidates: { method: string; score: number }[];
  page: number | null;
  columns: PdfTableColumn[];
  rows: PdfTableRow[];
  reconciliation: { ok: boolean; checks: PdfReconciliationCheck[]; discrepancies: PdfReconciliationCheck[] };
  claims: string[];
  json: string;
  csv: string;
}

const ROLE_KEYWORDS: [PdfColumnRole, string[]][] = [
  ['subtotal', ['subtotal', 'sub total', 'sub-total', 'المجموع الفرعي', 'الإجمالي الفرعي', 'اجمالي فرعي']],
  ['vat', ['vat', 'tax', 'الضريبة', 'ضريبة القيمة المضافة', 'قيمة مضافة']],
  ['total', ['grand total', 'total due', 'الإجمالي العام', 'الاجمالي العام', 'الإجمالي', 'الاجمالي', 'المجموع الكلي', 'total', 'المجموع']],
  ['qty', ['qty', 'quantity', 'الكمية', 'كمية', 'العدد', 'عدد']],
  ['rate', ['unit price', 'unit rate', 'rate', 'price', 'سعر الوحدة', 'السعر', 'سعر', 'الأجر', 'اجرة']],
  ['amount', ['amount', 'line total', 'المبلغ', 'مبلغ', 'القيمة', 'قيمة']],
  ['description', ['description', 'desc', 'details', 'الوصف', 'وصف', 'البيان', 'بيان', 'الصنف', 'صنف', 'التفاصيل']],
  ['item', ['item', 'no.', 'no', '#', 'بند', 'البند', 'رقم', 'م']],
];
export function pdfColumnRole(header: string): PdfColumnRole {
  const h = ` ${header.toLowerCase().replace(/[^\p{L}\p{N}# ]/gu, ' ').replace(/\s+/g, ' ').trim()} `;
  for (const [role, words] of ROLE_KEYWORDS)
    for (const w of words)
      if (h.includes(` ${w} `) || h.trim() === w) return role;
  // Arabic substring fallback (headers often carry prefixes/suffixes)
  for (const [role, words] of ROLE_KEYWORDS)
    for (const w of words)
      if (/[؀-ۿ]/.test(w) && header.includes(w)) return role;
  return 'other';
}
const summaryRoleOf = (label: string): 'subtotal' | 'vat' | 'total' | null => {
  const role = pdfColumnRole(label);
  return role === 'subtotal' || role === 'vat' || role === 'total' ? role : null;
};

export function parsePdfNumber(cell: string): Rational | null {
  if (!cell) return null;
  let s = normalizeNumerals(cell).replace(/٬/g, '');
  const paren = /\(\s*([\d,]+(?:\.\d+)?)\s*\)/.exec(s);
  if (paren) s = `-${paren[1]}`;
  s = s.replace(/(\d),(?=\d{3}\b)/g, '$1');
  const m = s.match(/-?\d+(?:\.\d+)?(?:\/\d+)?|-?\.\d+/);
  if (!m) return null;
  try { return parseRational(m[0]); } catch { return null; }
}
const ratText = (r: Rational): string => {
  const dec = rationalToExactDecimal(r);
  const frac = rationalToString(r);
  return dec !== null && dec !== frac ? `${frac} (${dec})` : frac;
};

interface PdfLine { page: number; y: number; segments: PdfTextSegment[] }
function groupLines(segments: PdfTextSegment[]): PdfLine[] {
  const lines: PdfLine[] = [];
  const sorted = [...segments].sort((a, b) => a.page - b.page || b.y0 - a.y0 || a.x0 - b.x0);
  for (const s of sorted) {
    const tol = Math.max(2, s.fontSize * 0.6);
    const line = lines.find((l) => l.page === s.page && Math.abs(l.y - s.y0) <= tol);
    if (line) line.segments.push(s);
    else lines.push({ page: s.page, y: s.y0, segments: [s] });
  }
  for (const l of lines) l.segments.sort((a, b) => a.x0 - b.x0);
  return lines.sort((a, b) => a.page - b.page || b.y - a.y);
}

interface TableCandidate {
  method: PdfTableExtraction['method'];
  page: number;
  columns: PdfTableColumn[];
  rows: PdfTableRow[];
  score: number;
}
function buildRows(
  lines: PdfLine[], headerLine: PdfLine, columns: PdfTableColumn[],
  assign: (s: PdfTextSegment) => number,
): PdfTableRow[] {
  const rows: PdfTableRow[] = [];
  const below = lines.filter((l) => l.page === headerLine.page && l.y < headerLine.y - 1);
  for (const line of below) {
    const cells = columns.map(() => '');
    for (const s of line.segments) {
      const c = assign(s);
      if (c >= 0 && c < cells.length) cells[c] = cells[c] ? `${cells[c]} ${s.text}` : s.text;
    }
    if (cells.every((c) => !c.trim())) continue;
    const values: PdfTableRow['values'] = {};
    columns.forEach((col, i) => { if (cells[i]) values[col.role] = cells[i]; });
    const label = cells.filter((c) => c && parsePdfNumber(c) === null).join(' ');
    const summary = summaryRoleOf(label);
    const hasQtyRate = columns.some((col, i) =>
      (col.role === 'qty' || col.role === 'rate') && parsePdfNumber(cells[i]) !== null);
    const kind = summary && !hasQtyRate ? summary : 'data';
    rows.push({ kind, page: line.page, y: round6(line.y), cells, values });
  }
  // Wrapped-row attachment: a text-only continuation line (no numbers in
  // numeric columns, no item) folds into the previous data row's description.
  const descIdx = columns.findIndex((c) => c.role === 'description');
  const merged: PdfTableRow[] = [];
  for (const row of rows) {
    const numericCells = columns.filter((col, i) =>
      ['qty', 'rate', 'amount', 'total'].includes(col.role) && parsePdfNumber(row.cells[i]) !== null);
    const textCells = row.cells.filter((c) => c.trim());
    const prev = merged[merged.length - 1];
    if (row.kind === 'data' && prev?.kind === 'data' && descIdx >= 0
      && numericCells.length === 0 && textCells.length >= 1
      && !row.cells[columns.findIndex((c) => c.role === 'item')]?.trim()) {
      const addition = textCells.join(' ');
      prev.cells[descIdx] = prev.cells[descIdx] ? `${prev.cells[descIdx]} ${addition}` : addition;
      prev.values.description = prev.cells[descIdx];
      prev.wrapped = true;
      continue;
    }
    merged.push(row);
  }
  return merged;
}
function scoreCandidate(columns: PdfTableColumn[], rows: PdfTableRow[]): number {
  const roles = new Set(columns.map((c) => c.role).filter((r) => r !== 'other'));
  const data = rows.filter((r) => r.kind === 'data');
  let score = roles.size * 10 + data.length * 2 + columns.length;
  const amtIdx = columns.findIndex((c) => c.role === 'amount' || c.role === 'total');
  const qtyIdx = columns.findIndex((c) => c.role === 'qty');
  const rateIdx = columns.findIndex((c) => c.role === 'rate');
  for (const row of rows) {
    const filled = row.cells.filter((c) => c.trim()).length;
    score += filled * 0.5 - (columns.length - filled) * 0.25;
    if (row.kind === 'data' && amtIdx >= 0 && parsePdfNumber(row.cells[amtIdx]) !== null) score += 1.5;
    if (row.kind === 'data' && qtyIdx >= 0 && rateIdx >= 0 && amtIdx >= 0) {
      const q = parsePdfNumber(row.cells[qtyIdx]);
      const r = parsePdfNumber(row.cells[rateIdx]);
      const a = parsePdfNumber(row.cells[amtIdx]);
      if (q && r && a) score += cmpRational(mulRational(q, r), a) === 0 ? 5 : 2;
    }
    if (row.kind !== 'data') score += 3;
  }
  if (columns.length < 2 || data.length === 0) score -= 50;
  return round6(score);
}

function tableCandidates(doc: PdfDeepDoc): TableCandidate[] {
  const lines = groupLines(doc.segments);
  const candidates: TableCandidate[] = [];
  const pages = [...new Set(lines.map((l) => l.page))];
  for (const page of pages) {
    const pageLines = lines.filter((l) => l.page === page);
    // header line = most distinct roles, at least one numeric role preferred
    let headerLine: PdfLine | null = null;
    let bestHeaderScore = -1;
    for (const line of pageLines) {
      const roles = line.segments.map((s) => pdfColumnRole(s.text)).filter((r) => r !== 'other');
      const distinct = new Set(roles).size;
      const numericRoles = roles.filter((r) => ['qty', 'rate', 'amount'].includes(r)).length;
      const score = distinct * 10 + numericRoles * 3 + Math.min(line.segments.length, 8);
      if (distinct >= 2 && score > bestHeaderScore) { bestHeaderScore = score; headerLine = line; }
    }
    if (!headerLine) continue;
    const headerSegs = [...headerLine.segments].sort((a, b) => a.x0 - b.x0);

    // candidate 1: header-anchor (boundaries at header centre midpoints)
    {
      const centers = headerSegs.map((s) => (s.x0 + s.x1) / 2);
      const bounds = centers.slice(1).map((c, i) => (centers[i] + c) / 2);
      const columns: PdfTableColumn[] = headerSegs.map((s, i) => ({
        index: i, role: pdfColumnRole(s.text), header: s.text,
        x0: round6(i === 0 ? s.x0 : bounds[i - 1]),
        x1: round6(i === bounds.length ? s.x1 : bounds[i]),
      }));
      const assign = (s: PdfTextSegment): number => {
        const c = (s.x0 + s.x1) / 2;
        let idx = 0;
        while (idx < bounds.length && c > bounds[idx]) idx++;
        return idx;
      };
      const rows = buildRows(pageLines, headerLine, columns, assign);
      candidates.push({ method: 'header-anchor', page, columns, rows, score: scoreCandidate(columns, rows) });
    }
    // candidate 2: geometric gutters in the x-projection of all segments
    {
      const intervals = pageLines
        .filter((l) => l.y <= headerLine!.y + 1)
        .flatMap((l) => l.segments.map((s) => [s.x0, s.x1] as [number, number]))
        .sort((a, b) => a[0] - b[0]);
      const clusters: [number, number][] = [];
      for (const [x0, x1] of intervals) {
        const last = clusters[clusters.length - 1];
        if (last && x0 - last[1] <= 12) last[1] = Math.max(last[1], x1);
        else clusters.push([x0, x1]);
      }
      if (clusters.length >= 2 && clusters.length <= 12) {
        const bounds = clusters.slice(1).map((c, i) => (clusters[i][1] + c[0]) / 2);
        const columns: PdfTableColumn[] = clusters.map(([x0, x1], i) => {
          const headerSeg = headerSegs.find((s) => {
            const c = (s.x0 + s.x1) / 2;
            return (i === 0 || c > bounds[i - 1]) && (i === bounds.length || c <= bounds[i]);
          });
          return {
            index: i, role: headerSeg ? pdfColumnRole(headerSeg.text) : 'other',
            header: headerSeg?.text ?? `col${i + 1}`, x0: round6(x0), x1: round6(x1),
          };
        });
        const assign = (s: PdfTextSegment): number => {
          const c = (s.x0 + s.x1) / 2;
          let idx = 0;
          while (idx < bounds.length && c > bounds[idx]) idx++;
          return idx;
        };
        const rows = buildRows(pageLines, headerLine, columns, assign);
        candidates.push({ method: 'gutter', page, columns, rows, score: scoreCandidate(columns, rows) });
      }
    }
    // candidate 3: spatial grid — cluster segment left edges into anchors
    {
      const anchors: number[] = [];
      const lefts = pageLines.filter((l) => l.y <= headerLine!.y + 1)
        .flatMap((l) => l.segments.map((s) => s.x0)).sort((a, b) => a - b);
      for (const x of lefts) {
        const found = anchors.findIndex((a) => Math.abs(a - x) <= 10);
        if (found < 0) anchors.push(x);
      }
      const mergedAnchors = anchors.filter((a, i) => i === 0 || a - anchors[i - 1] > 18);
      if (mergedAnchors.length >= 2 && mergedAnchors.length <= 12) {
        const columns: PdfTableColumn[] = mergedAnchors.map((x, i) => {
          const headerSeg = headerSegs.reduce<PdfTextSegment | null>((best, s) =>
            Math.abs(s.x0 - x) < Math.abs((best?.x0 ?? 1e9) - x) ? s : best, null);
          const near = headerSeg && Math.abs(headerSeg.x0 - x) <= 24 ? headerSeg : null;
          return {
            index: i, role: near ? pdfColumnRole(near.text) : 'other',
            header: near?.text ?? `col${i + 1}`,
            x0: round6(x), x1: round6(mergedAnchors[i + 1] ?? x + 60),
          };
        });
        const assign = (s: PdfTextSegment): number => {
          let best = 0, bestDist = Infinity;
          mergedAnchors.forEach((a, i) => {
            const d = Math.abs(s.x0 - a);
            if (d < bestDist) { bestDist = d; best = i; }
          });
          return best;
        };
        const rows = buildRows(pageLines, headerLine, columns, assign);
        candidates.push({ method: 'spatial-grid', page, columns, rows, score: scoreCandidate(columns, rows) });
      }
    }
  }
  return candidates;
}

function reconcile(columns: PdfTableColumn[], rows: PdfTableRow[]): {
  checks: PdfReconciliationCheck[]; claims: string[];
} {
  const checks: PdfReconciliationCheck[] = [];
  const claims: string[] = [];
  const idx = (role: PdfColumnRole) => columns.findIndex((c) => c.role === role);
  const amtIdx = idx('amount') >= 0 ? idx('amount') : idx('total');
  const qtyIdx = idx('qty'), rateIdx = idx('rate');
  const amountOf = (row: PdfTableRow): Rational | null =>
    amtIdx >= 0 ? parsePdfNumber(row.cells[amtIdx]) : null;
  const push = (
    kind: PdfReconciliationCheck['kind'], expected: Rational, actual: Rational, detail: string,
  ): void => {
    const diff = subRational(actual, expected);
    const ok = cmpRational(diff, parseRational(0)) === 0;
    checks.push({
      kind, ok, expected: ratText(expected), actual: ratText(actual),
      difference: ratText(diff), detail,
    });
    claims.push(ok
      ? `${detail}: exact (${ratText(actual)})`
      : `${detail}: MISMATCH expected ${ratText(expected)}, actual ${ratText(actual)}, difference ${ratText(diff)}`);
  };
  let sum: Rational | null = null;
  rows.forEach((row, i) => {
    if (row.kind !== 'data') return;
    const amount = amountOf(row);
    if (amount) sum = sum ? addRational(sum, amount) : amount;
    if (qtyIdx >= 0 && rateIdx >= 0 && amount) {
      const q = parsePdfNumber(row.cells[qtyIdx]);
      const r = parsePdfNumber(row.cells[rateIdx]);
      if (q && r) push('qty-rate-amount', mulRational(q, r), amount,
        `row ${i + 1} (page ${row.page}, y=${row.y}): qty ${ratText(q)} × rate ${ratText(r)} vs amount`);
    }
  });
  const summaryAmount = (kind: PdfTableRow['kind']): Rational | null => {
    const row = rows.find((r) => r.kind === kind);
    if (!row) return null;
    // summary amount may sit in any numeric cell; prefer amount column
    return amountOf(row) ?? row.cells.map(parsePdfNumber).filter(Boolean).pop() ?? null;
  };
  const subtotal = summaryAmount('subtotal');
  const vat = summaryAmount('vat');
  const total = summaryAmount('total');
  if (sum && subtotal) push('sum-subtotal', sum, subtotal, 'sum of data amounts vs subtotal');
  if (subtotal && vat && total) push('subtotal-vat-total', addRational(subtotal, vat), total, 'subtotal + VAT vs total');
  else if (subtotal && total) push('subtotal-total', subtotal, total, 'subtotal vs total');
  else if (sum && total && !subtotal) push('sum-total', sum, total, 'sum of data amounts vs total');
  return { checks, claims };
}

export function tableToCsv(
  input: PdfTableExtraction | PdfTableRow[] | string[][],
): string {
  const esc = (cell: string) => /[",\n]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell;
  let lines: string[] = [];
  if (Array.isArray(input)) {
    lines = input.map((row) => (Array.isArray(row) ? row : row.cells).map(esc).join(','));
  } else {
    lines = [
      input.columns.map((c) => esc(c.header)).join(','),
      ...input.rows.map((r) => r.cells.map(esc).join(',')),
    ];
  }
  return lines.join('\n') + (lines.length ? '\n' : '');
}

export function extractPdfTables(input: PdfDeepDoc | Uint8Array): PdfTableExtraction {
  const doc = input instanceof Uint8Array ? parsePdfDeep(input) : input;
  const candidates = tableCandidates(doc).sort((a, b) => b.score - a.score);
  const best = candidates[0];
  const candidateList = candidates.map((c) => ({ method: c.method, score: c.score }));
  if (!best || best.rows.length === 0) {
    const empty: PdfTableExtraction = {
      verified: false, found: false, method: 'none', score: best?.score ?? 0,
      candidates: candidateList, page: null, columns: [], rows: [],
      reconciliation: { ok: false, checks: [], discrepancies: [] },
      claims: ['no table with a recognisable header row found (unverified extraction)'],
      json: '', csv: '',
    };
    empty.json = JSON.stringify({ ...empty, json: undefined, csv: undefined }, null, 2);
    empty.csv = tableToCsv(empty);
    return empty;
  }
  const { checks, claims } = reconcile(best.columns, best.rows);
  const discrepancies = checks.filter((c) => !c.ok);
  const extraction: PdfTableExtraction = {
    verified: false, found: true, method: best.method, score: best.score,
    candidates: candidateList, page: best.page,
    columns: best.columns, rows: best.rows,
    reconciliation: { ok: discrepancies.length === 0 && checks.length > 0, checks, discrepancies },
    claims: [
      `table on page ${best.page} via ${best.method} candidate (score ${best.score}; alternatives: ${
        candidateList.map((c) => `${c.method}=${c.score}`).join(', ')}) — geometric inference, unverified`,
      ...claims,
    ],
    json: '', csv: '',
  };
  extraction.csv = tableToCsv(extraction);
  extraction.json = JSON.stringify({ ...extraction, json: undefined, csv: undefined }, null, 2);
  return extraction;
}

// ------------------------------------------------------------------ vectors
export interface WallPair {
  a: { x: number; y: number }[]; b: { x: number; y: number }[];
  gap: number; overlapLength: number;
}
export interface VectorCleanup {
  paths: PdfVectorPath[];
  removedPaths: number;
  removedPoints: number;
  wallPairs: WallPair[];
  /** deduped straight edges (collinear duplicates removed) */
  segments: { page: number; x0: number; y0: number; x1: number; y1: number }[];
}
/** Topology cleanup: drop duplicate/reversed paths, strip collinear
 *  intermediate points, dedupe collinear overlapping edges, and report
 *  parallel wall pairs (two long parallel edges a wall-thickness apart). */
export function cleanupVectorTopology(
  paths: PdfVectorPath[], opts: { tolerance?: number; maxWallGap?: number } = {},
): VectorCleanup {
  const tol = opts.tolerance ?? 0.5;
  const maxWallGap = opts.maxWallGap ?? 40;
  let removedPaths = 0, removedPoints = 0;
  const keyOf = (p: PdfVectorPath): string => {
    const pts = p.points.map((pt) => `${Math.round(pt.x / tol)},${Math.round(pt.y / tol)}`);
    const fwd = pts.join(';');
    const rev = [...pts].reverse().join(';');
    return `${p.page}|${p.closed ? 'c' : 'o'}|${fwd < rev ? fwd : rev}`;
  };
  const seen = new Set<string>();
  const cleaned: PdfVectorPath[] = [];
  for (const path of paths) {
    const key = keyOf(path);
    if (seen.has(key)) { removedPaths++; continue; }
    seen.add(key);
    // strip collinear intermediate points (straight runs only)
    const pts = path.points.filter((pt, i, arr) => {
      if (i === 0 || i === arr.length - 1) return true;
      const a = arr[i - 1], b = pt, c = arr[i + 1];
      const cross = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
      const scale = Math.hypot(b.x - a.x, b.y - a.y) * Math.hypot(c.x - a.x, c.y - a.y);
      if (scale > 0 && Math.abs(cross) / scale < 1e-6) { removedPoints++; return false; }
      return true;
    });
    cleaned.push({ ...path, points: pts });
  }
  // edges + collinear dedupe
  interface Edge { page: number; x0: number; y0: number; x1: number; y1: number }
  const edges: Edge[] = [];
  for (const path of cleaned) {
    const n = path.points.length;
    const count = path.closed ? n : n - 1;
    for (let i = 0; i < count; i++) {
      const a = path.points[i], b = path.points[(i + 1) % n];
      if (Math.hypot(b.x - a.x, b.y - a.y) < tol) continue;
      edges.push({ page: path.page, x0: a.x, y0: a.y, x1: b.x, y1: b.y });
    }
  }
  const segKey = (e: Edge): string => {
    const a = `${Math.round(e.x0 / tol)},${Math.round(e.y0 / tol)}`;
    const b = `${Math.round(e.x1 / tol)},${Math.round(e.y1 / tol)}`;
    return `${e.page}|${a < b ? `${a};${b}` : `${b};${a}`}`;
  };
  const segSeen = new Set<string>();
  const segments = edges.filter((e) => {
    const k = segKey(e);
    if (segSeen.has(k)) return false;
    segSeen.add(k);
    return true;
  });
  // parallel wall pairs
  const wallPairs: WallPair[] = [];
  const pairSeen = new Set<string>();
  for (let i = 0; i < segments.length; i++) {
    for (let j = i + 1; j < segments.length; j++) {
      const e = segments[i], f = segments[j];
      if (e.page !== f.page) continue;
      const ex = e.x1 - e.x0, ey = e.y1 - e.y0;
      const fx = f.x1 - f.x0, fy = f.y1 - f.y0;
      const eLen = Math.hypot(ex, ey), fLen = Math.hypot(fx, fy);
      if (eLen < 20 || fLen < 20) continue;
      const cross = Math.abs(ex * fy - ey * fx) / (eLen * fLen);
      if (cross > 0.01) continue; // not parallel
      const gap = Math.abs((f.x0 - e.x0) * ey - (f.y0 - e.y0) * ex) / eLen;
      if (gap <= tol || gap > maxWallGap) continue;
      const ux = ex / eLen, uy = ey / eLen;
      const proj = (x: number, y: number) => (x - e.x0) * ux + (y - e.y0) * uy;
      const overlap = Math.min(eLen, Math.max(proj(f.x0, f.y0), proj(f.x1, f.y1)))
        - Math.max(0, Math.min(proj(f.x0, f.y0), proj(f.x1, f.y1)));
      if (overlap < 0.5 * Math.min(eLen, fLen)) continue;
      const key = [segKey(e), segKey(f)].sort().join('|');
      if (pairSeen.has(key)) continue;
      pairSeen.add(key);
      wallPairs.push({
        a: [{ x: e.x0, y: e.y0 }, { x: e.x1, y: e.y1 }],
        b: [{ x: f.x0, y: f.y0 }, { x: f.x1, y: f.y1 }],
        gap: round6(gap), overlapLength: round6(overlap),
      });
    }
  }
  return { paths: cleaned, removedPaths, removedPoints, wallPairs, segments };
}
export const dedupeWallPairs = cleanupVectorTopology;

const ratStr = (n: number): string => rationalToString(parseRational(round6(n).toFixed(6)));
export interface VectorsToCadOptions {
  page?: number;
  /** drawing scale multiplier; default 1 (paper size). */
  scale?: number;
  /** apply the detected 1:N scale from document text. */
  applyScale?: boolean;
  cleanup?: boolean;
}
/** PDF vector paths -> CadIR in millimetres (pt × 25.4/72, y flipped to
 *  CadIR's y-down). Closed axis-aligned 4-point paths become rects. */
export function vectorsToCadIR(doc: PdfDeepDoc, opts: VectorsToCadOptions = {}): CadIR {
  const factor = (25.4 / 72) * (opts.scale ?? (opts.applyScale && doc.scale ? doc.scale.denominator : 1));
  const source = opts.page ? doc.paths.filter((p) => p.page === opts.page) : doc.paths;
  const paths = opts.cleanup === false ? source : cleanupVectorTopology(source).paths;
  const pageHeight = (page: number): number =>
    doc.pages.find((p) => p.page === page)?.height ?? 792;
  const entities: CadEntity[] = paths.map((path, i) => {
    const flipped = path.points.map((pt) => ({
      x: pt.x * factor, y: (pageHeight(path.page) - pt.y) * factor,
    }));
    const xs = flipped.map((p) => p.x), ys = flipped.map((p) => p.y);
    const x = Math.min(...xs), y = Math.min(...ys);
    const w = Math.max(...xs) - x, h = Math.max(...ys) - y;
    const base = {
      id: `pdf-p${path.page}-${i + 1}`, layer: `page-${path.page}`,
      x: ratStr(x), y: ratStr(y), w: ratStr(w), h: ratStr(h),
    };
    const axisAlignedRect = path.closed && flipped.length === 4
      && new Set(xs.map((v) => round6(v))).size === 2
      && new Set(ys.map((v) => round6(v))).size === 2;
    if (axisAlignedRect) return { ...base, kind: 'rect' as const };
    const points = flipped.map((p) => ({ x: ratStr(p.x), y: ratStr(p.y) }));
    return path.closed
      ? { ...base, kind: 'polygon' as const, points }
      : { ...base, kind: 'line' as const, points };
  });
  const widthPt = Math.max(1, ...doc.pages.map((p) => p.width));
  const heightPt = Math.max(1, ...doc.pages.map((p) => p.height));
  return {
    kind: 'cad', unit: 'mm',
    width: ratStr(widthPt * factor), height: ratStr(heightPt * factor),
    entities, dimensions: [], clearance: '0', tolerance: '1/10',
  };
}

const escXml = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export function vectorsToSvg(doc: PdfDeepDoc, opts: { page?: number } = {}): string {
  const pageInfo = doc.pages.find((p) => p.page === (opts.page ?? 1)) ?? doc.pages[0];
  const w = pageInfo?.width ?? 612, h = pageInfo?.height ?? 792;
  const paths = opts.page ? doc.paths.filter((p) => p.page === opts.page) : doc.paths;
  const body = paths.map((path) => {
    if (!path.points.length) return '';
    let d = `M ${path.points[0].x} ${path.points[0].y}`;
    const curveByEnd = new Map<string, NonNullable<PdfVectorPath['curves']>[number]>();
    for (const c of path.curves ?? []) {
      const end = c.points[c.points.length - 1];
      curveByEnd.set(`${end.x},${end.y}`, c);
    }
    for (const pt of path.points.slice(1)) {
      const curve = curveByEnd.get(`${pt.x},${pt.y}`);
      if (curve && curve.points.length === 3)
        d += ` C ${curve.points.map((p) => `${p.x} ${p.y}`).join(' ')}`;
      else if (curve && curve.points.length === 2)
        d += ` Q ${curve.points.map((p) => `${p.x} ${p.y}`).join(' ')}`;
      else d += ` L ${pt.x} ${pt.y}`;
    }
    if (path.closed) d += ' Z';
    const fill = path.fill && path.paint && /[fFbB]/.test(path.paint) ? path.fill : 'none';
    return `<path d="${d}" fill="${escXml(fill)}" stroke="${escXml(path.stroke ?? '#000')}" stroke-width="${path.lineWidth ?? 1}"/>`;
  }).join('\n');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">\n`
    + `<g transform="translate(0 ${h}) scale(1 -1)">\n${body}\n</g>\n</svg>\n`;
}

// ----------------------------------------------------------------- commands
export interface PdfLoadedDoc { name: string; pdfBase64: string }
export interface CraftPdfState {
  doc: PdfLoadedDoc | null;
  journal: Journal<PdfLoadedDoc | null>;
}
export interface CraftPdfResult {
  state: CraftPdfState;
  artifacts: Artifact[];
  report: CraftReport;
  summary: string;
  data?: unknown;
}
export function createCraftPdfState(): CraftPdfState {
  return { doc: null, journal: createJournal<PdfLoadedDoc | null>(null) };
}
export type CraftPdfArgs = Record<string, unknown>;

const artifact = (fileName: string, mimeType: string, content: string): Artifact => ({
  fileName, mimeType, bytes: new TextEncoder().encode(content),
});
function makeReport(checks: CraftReport['checks'], warnings: string[]): CraftReport {
  return {
    verified: false,
    ok: checks.every((c) => c.ok),
    checks, overlaps: [], clipped: [],
    errors: checks.filter((c) => !c.ok).map((c) => `${c.name}: ${c.detail}`),
    warnings,
  };
}

export function executeCraftPdfCommand(
  command: string,
  args: CraftPdfArgs = {},
  state: CraftPdfState = createCraftPdfState(),
): CraftPdfResult {
  if (command === 'pdf.undo' || command === 'pdf.redo' || command === 'pdf.history') {
    if (command === 'pdf.history') {
      const history = journalHistory(state.journal);
      return {
        state, artifacts: [], data: history,
        summary: `${history.items.length} journal entr(ies); loaded: ${state.doc?.name ?? 'none'}`,
        report: makeReport([{ name: 'history', ok: true, detail: 'journal read' }], []),
      };
    }
    const journal = command === 'pdf.undo' ? journalUndo(state.journal) : journalRedo(state.journal);
    const next: CraftPdfState = { doc: journal.present, journal };
    return {
      state: next, artifacts: [],
      summary: journal === state.journal
        ? `nothing to ${command === 'pdf.undo' ? 'undo' : 'redo'}`
        : `${command === 'pdf.undo' ? 'undone' : 'redone'}; loaded: ${next.doc?.name ?? 'none'}`,
      report: makeReport([{ name: command, ok: true, detail: 'journal walked' }], []),
    };
  }
  const known = ['pdf.extract', 'pdf.extract_tables', 'pdf.extract_vectors', 'pdf.inspect'];
  if (!known.includes(command)) halt(`unknown craft pdf command "${command}"`);

  // resolve bytes: pdfBase64 | bytes array/Uint8Array | spec (base64) | loaded doc
  let bytes: Uint8Array | null = null;
  let supplied = false;
  if (typeof args.pdfBase64 === 'string' && args.pdfBase64) {
    bytes = base64ToBytes(args.pdfBase64); supplied = true;
  } else if (args.bytes instanceof Uint8Array) {
    bytes = args.bytes; supplied = true;
  } else if (Array.isArray(args.bytes)) {
    bytes = Uint8Array.from(args.bytes as number[]); supplied = true;
  } else if (typeof args.spec === 'string' && args.spec) {
    try { bytes = base64ToBytes(args.spec); supplied = true; }
    catch { halt('pdf command: spec is not base64 PDF bytes — pass pdfBase64 or bytes'); }
    if (!latin1(bytes!).startsWith('%PDF-'))
      halt('pdf command: spec decoded but is not a PDF — pass pdfBase64 or bytes');
  } else if (state.doc) {
    bytes = base64ToBytes(state.doc.pdfBase64);
  }
  if (!bytes || bytes.length === 0)
    halt(`${command}: no PDF bytes supplied (pdfBase64/bytes) and no document loaded`);

  const name = (typeof args.name === 'string' && args.name) || state.doc?.name || 'document';
  let nextState = state;
  if (supplied) {
    const loaded: PdfLoadedDoc = { name, pdfBase64: bytesToBase64(bytes) };
    if (state.doc?.pdfBase64 !== loaded.pdfBase64 || state.doc?.name !== loaded.name) {
      const journal = journalCommit(state.journal, loaded, undefined, command);
      nextState = { doc: journal.present, journal };
    }
  }
  const doc = parsePdfDeep(bytes);
  const base = name.replace(/\.pdf$/i, '');
  const checks: CraftReport['checks'] = [
    { name: 'parsed', ok: true, detail: `PDF ${doc.version}, ${doc.pages.length} page(s), ${doc.objectCount} object(s)` },
    { name: 'verified-honesty', ok: true, detail: 'verified:false — extraction is derived material, Mohamed verifies' },
    ...doc.warnings.map((w) => ({ name: 'warning', ok: true, detail: w })),
  ];

  switch (command) {
    case 'pdf.inspect': {
      const tables = extractPdfTables(doc);
      const data = {
        verified: false as const, version: doc.version, metadata: doc.metadata,
        pages: doc.pages, segmentCount: doc.segments.length, pathCount: doc.paths.length,
        scale: doc.scale, canonicalHash: doc.canonicalHash, warnings: doc.warnings,
        tableFound: tables.found, tableMethod: tables.method,
      };
      return {
        state: nextState, artifacts: [], data,
        summary: `${name}: PDF ${doc.version}, ${doc.pages.length} page(s), ${doc.segments.length} text segment(s), ${doc.paths.length} vector path(s)${doc.scale ? `, scale ${doc.scale.ratio}` : ''}, hash ${doc.canonicalHash.slice(0, 12)}… (verified:false)`,
        report: makeReport(checks, doc.warnings),
      };
    }
    case 'pdf.extract': {
      const payload = {
        verified: false as const, metadata: doc.metadata, pages: doc.pages,
        text: doc.text, segments: doc.segments, scale: doc.scale,
        canonicalHash: doc.canonicalHash, warnings: doc.warnings,
      };
      return {
        state: nextState, data: payload,
        artifacts: [artifact(`${base}.extract.json`, 'application/json', JSON.stringify(payload, null, 2))],
        summary: `extracted metadata + ${doc.segments.length} positioned text segment(s) from ${name} (verified:false)`,
        report: makeReport(checks, doc.warnings),
      };
    }
    case 'pdf.extract_tables': {
      const tables = extractPdfTables(doc);
      checks.push({
        name: 'table-reconciliation',
        ok: tables.found && tables.reconciliation.ok,
        detail: tables.found
          ? tables.reconciliation.discrepancies.length
            ? `${tables.reconciliation.discrepancies.length} exact discrepancy(ies): ${
              tables.reconciliation.discrepancies.map((d) => `${d.kind} diff ${d.difference}`).join('; ')}`
            : `${tables.reconciliation.checks.length} exact check(s) reconcile`
          : 'no table found',
      });
      return {
        state: nextState, data: tables,
        artifacts: [
          artifact(`${base}.tables.json`, 'application/json', tables.json),
          artifact(`${base}.tables.csv`, 'text/csv', tables.csv),
        ],
        summary: tables.found
          ? `table via ${tables.method}: ${tables.rows.length} row(s), ${tables.columns.length} column(s), reconciliation ${tables.reconciliation.ok ? 'exact' : 'MISMATCH (see discrepancies)'} (verified:false)`
          : `no table found in ${name} (verified:false)`,
        report: makeReport(checks, doc.warnings),
      };
    }
    case 'pdf.extract_vectors': {
      const cleanup = cleanupVectorTopology(doc.paths);
      const cad = vectorsToCadIR(doc, { applyScale: args.applyScale === true });
      const svg = vectorsToSvg(doc);
      const dxf = renderCadDxf(cad);
      checks.push({
        name: 'vectors', ok: true,
        detail: `${doc.paths.length} path(s) -> ${cad.entities.length} CadIR entit(ies), ${cleanup.wallPairs.length} wall pair(s), ${cleanup.removedPaths} duplicate path(s) removed`,
      });
      return {
        state: nextState,
        data: { verified: false as const, cad, cleanup: { ...cleanup, paths: undefined }, scale: doc.scale },
        artifacts: [
          artifact(`${base}.vectors.svg`, 'image/svg+xml', svg),
          artifact(`${base}.vectors.dxf`, 'application/dxf', dxf),
          artifact(`${base}.cad.json`, 'application/json', JSON.stringify(cad, null, 2)),
        ],
        summary: `extracted ${cad.entities.length} CAD entit(ies) (mm) + SVG/DXF from ${name}${doc.scale ? `, detected scale ${doc.scale.ratio}${args.applyScale === true ? ' applied' : ' not applied'}` : ''} (verified:false)`,
        report: makeReport(checks, doc.warnings),
      };
    }
    default:
      return halt(`unknown craft pdf command "${command}"`);
  }
}
