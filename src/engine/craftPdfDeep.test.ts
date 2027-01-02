import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deflateSync } from 'node:zlib';
import {
  inflateZlib, parsePdfDeep, extractPdfTables, tableToCsv,
  shapeArabicForPdf, unshapeArabicPdfText, hasArabicPresentationForms,
  vectorsToCadIR, vectorsToSvg, cleanupVectorTopology, pdfColumnRole,
  executeCraftPdfCommand, createCraftPdfState, CraftPdfHalt,
} from './craftPdfDeep';

// Authored smoke tests (labelled smoke, NOT blind/sealed validation).
// The PDF bytes are constructed here with node:zlib deflateSync; the
// engine under test inflates/parses with pure TS only.

const utf16beHex = (s: string): string =>
  [...s].map((ch) => ch.charCodeAt(0).toString(16).padStart(4, '0')).join('');
const esc = (s: string): string => s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
const textAt = (x: number, y: number, s: string, size = 11): string =>
  `BT /F1 ${size} Tf 1 0 0 1 ${x} ${y} Tm (${esc(s)}) Tj ET`;

function buildPdf(): Uint8Array {
  const arabicVisual = shapeArabicForPdf('المبلغ الإجمالي');
  const content = [
    '0 0 0 rg 1 w',
    textAt(50, 750, 'Invoice - Scale 1:50', 14),
    // reshaped Arabic (presentation forms, visual order) as UTF-16BE hex
    `BT /F1 12 Tf 1 0 0 1 50 724 Tm <${utf16beHex(arabicVisual)}> Tj ET`,
    // TJ with kerning + ToUnicode-mapped font segments
    'BT /F1 11 Tf 1 0 0 1 50 706 Tm [(Hel) 120 (lo) -300 (World)] TJ ET',
    'BT /F2 11 Tf 1 0 0 1 200 706 Tm <0102> Tj ET',
    'BT /F2 11 Tf 1 0 0 1 240 706 Tm <101112> Tj ET',
    "BT /F1 11 Tf 50 762 Td (TdText) Tj (NextLine) ' ET",
    'BT /F1 11 Tf 300 762 Td 0 -14 TD (TDText) Tj 1 2 (QuoteText) " ET',
    // table header + rows (qty x rate = amount per row; sum intentionally off)
    textAt(50, 680, 'Item'), textAt(110, 680, 'Description'), textAt(300, 680, 'Qty'),
    textAt(360, 680, 'Rate'), textAt(430, 680, 'Amount'),
    textAt(50, 660, '1'), textAt(110, 660, 'Concrete works'), textAt(300, 660, '2'),
    textAt(360, 660, '50.00'), textAt(430, 660, '100.00'),
    textAt(110, 648, 'continued detail'), // wrapped description line
    textAt(50, 632, '2'), textAt(110, 632, 'Steel fixing'), textAt(300, 632, '3'),
    textAt(360, 632, '20.00'), textAt(430, 632, '60.00'),
    textAt(50, 612, '3'), textAt(110, 612, 'Painting'), textAt(300, 612, '1'),
    textAt(360, 612, '30.00'), textAt(430, 612, '30.00'),
    textAt(110, 588, 'Subtotal'), textAt(430, 588, '200.00'), // sum is 190: mismatch +10
    textAt(110, 568, 'Total'), textAt(430, 568, '200.00'),
    // vector wall rectangles + parallel wall pair + curve, under a cm shift
    '0 0 1 RG 2 w',
    '50 100 200 120 re S',
    '60 110 180 100 re S',
    '50 300 m 350 300 l S',
    '50 312 m 350 312 l S',
    'q 1 0 0 1 10 20 cm 400 100 80 60 re S Q',
    '400 300 m 450 360 500 360 550 300 c S',
  ].join('\n');
  const cmap = [
    '/CIDInit /ProcSet findresource begin', '12 dict begin', 'begincmap',
    '1 begincodespacerange', '<00> <FF>', 'endcodespacerange',
    '2 beginbfchar', '<01> <0048>', '<02> <0069>', 'endbfchar',
    '1 beginbfrange', '<10> <12> <0041>', 'endbfrange',
    'endcmap', 'CMapName currentdict /CMap defineresource pop', 'end', 'end',
  ].join('\n');
  const xmp = `<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
<rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:pdf="http://ns.adobe.com/pdf/1.3/">
<dc:title><rdf:Alt><rdf:li xml:lang="x-default">XMP Title</rdf:li></rdf:Alt></dc:title>
<dc:creator><rdf:Seq><rdf:li>XMP Author</rdf:li></rdf:Seq></dc:creator>
<pdf:Producer>DeepPdfTest Producer</pdf:Producer>
</rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end="w"?>`;
  const streamObj = (dict: string, data: Uint8Array): Uint8Array => {
    const head = new TextEncoder().encode(`<< ${dict} /Length ${data.length} >>\nstream\n`);
    const tail = new TextEncoder().encode('\nendstream');
    const out = new Uint8Array(head.length + data.length + tail.length);
    out.set(head); out.set(data, head.length); out.set(tail, head.length + data.length);
    return out;
  };
  const enc = (s: string) => new TextEncoder().encode(s);
  const objects: Uint8Array[] = [
    enc('<< /Type /Catalog /Pages 2 0 R >>'),
    enc('<< /Type /Pages /Kids [3 0 R] /Count 1 /MediaBox [0 0 612 792] >>'),
    enc('<< /Type /Page /Parent 2 0 R /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >>'),
    streamObj('/Filter /FlateDecode', deflateSync(enc(content))),
    enc('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'),
    enc('<< /Type /Font /Subtype /Type1 /BaseFont /Custom /ToUnicode 7 0 R >>'),
    streamObj('/Filter /FlateDecode', deflateSync(enc(cmap))),
    enc(`<< /Title <FEFF${utf16beHex('Deep Invoice')}> /Author (Mohamed \\(Builder\\) \\101) `
      + '/Creator (CraftPdfDeep Test) /CreationDate (D:20270102093000+04\'00\') >>'),
    streamObj('/Type /Metadata /Subtype /XML /Filter /FlateDecode', deflateSync(enc(xmp))),
  ];
  const parts: Uint8Array[] = [enc('%PDF-1.7\n')];
  const offsets: number[] = [];
  let length = parts[0].length;
  objects.forEach((body, i) => {
    offsets.push(length);
    const head = enc(`${i + 1} 0 obj\n`);
    const tail = enc('\nendobj\n');
    parts.push(head, body, tail);
    length += head.length + body.length + tail.length;
  });
  const xrefAt = length;
  const xref = ['xref', `0 ${objects.length + 1}`, '0000000000 65535 f ',
    ...offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n `),
    'trailer', `<< /Size ${objects.length + 1} /Root 1 0 R /Info 8 0 R >>`,
    'startxref', String(xrefAt), '%%EOF'].join('\n');
  parts.push(enc(xref));
  const total = parts.reduce((n, p) => n + p.length, 0);
  const pdf = new Uint8Array(total);
  let off = 0;
  for (const p of parts) { pdf.set(p, off); off += p.length; }
  return pdf;
}

test('smoke: pure-TS inflateZlib (dynamic, fixed, stored) matches node zlib', () => {
  const big = new TextEncoder().encode('Mīzān deep pdf '.repeat(400) + '0123456789'.repeat(200));
  assert.deepEqual(inflateZlib(deflateSync(big)), big);
  assert.deepEqual(inflateZlib(deflateSync(big, { level: 1 })), big);
  assert.deepEqual(inflateZlib(deflateSync(big, { level: 0 })), big); // stored blocks
  assert.deepEqual(inflateZlib(deflateSync(new Uint8Array(0))), new Uint8Array(0));
  assert.throws(() => inflateZlib(new Uint8Array([1, 2, 3])), CraftPdfHalt);
});

test('smoke: Arabic shape/unshape roundtrip with lam-alef and LTR numbers', () => {
  for (const logical of [
    'المبلغ الإجمالي',
    'المبلغ 150.50 ريال',
    'لا إله إلا الله',
    'فاتورة رقم 42 بتاريخ 2027-01-02',
    'الكمية والسعر',
  ]) {
    const visual = shapeArabicForPdf(logical);
    assert.ok(hasArabicPresentationForms(visual), `presentation forms for ${logical}`);
    assert.equal(unshapeArabicPdfText(visual), logical);
  }
  // numbers keep LTR order inside visual text
  assert.ok(shapeArabicForPdf('المبلغ 150 ريال').includes('150'));
  assert.equal(pdfColumnRole('الكمية'), 'qty');
  assert.equal(pdfColumnRole('سعر الوحدة'), 'rate');
  assert.equal(pdfColumnRole('المبلغ'), 'amount');
  assert.equal(pdfColumnRole('ضريبة القيمة المضافة'), 'vat');
});

test('smoke: parsePdfDeep metadata, Arabic, ToUnicode, scale, hash', () => {
  const pdf = buildPdf();
  const doc = parsePdfDeep(pdf);
  assert.equal(doc.verified, false);
  assert.equal(doc.version, '1.7');
  assert.equal(doc.metadata.title, 'Deep Invoice'); // UTF-16BE /Info
  assert.equal(doc.metadata.author, 'Mohamed (Builder) A'); // escapes + octal
  assert.equal(doc.metadata.creator, 'CraftPdfDeep Test');
  assert.equal(doc.metadata.producer, 'DeepPdfTest Producer'); // from XMP
  assert.equal(doc.metadata.xmp['dc:title'], 'XMP Title');
  assert.equal(doc.metadata.xmp['dc:creator'], 'XMP Author');
  assert.equal(doc.metadata.creationDate, '2027-01-02T09:30:00');
  assert.equal(doc.pages.length, 1);
  assert.deepEqual(doc.pages[0].mediaBox, [0, 0, 612, 792]);
  // reshaped Arabic segment recovered as clean logical text
  const arabic = doc.segments.find((s) => s.text.includes('المبلغ'));
  assert.ok(arabic, 'arabic segment present');
  assert.equal(arabic!.text, 'المبلغ الإجمالي');
  assert.ok(hasArabicPresentationForms(arabic!.rawText));
  assert.equal(arabic!.y0, 724);
  // TJ kerning + ToUnicode bfchar/bfrange
  assert.ok(doc.segments.some((s) => s.text === 'Hello World'));
  assert.ok(doc.segments.some((s) => s.text === 'Hi'));
  assert.ok(doc.segments.some((s) => s.text === 'ABC'));
  // Td / TD / ' / " positioning operators
  assert.equal(doc.segments.find((s) => s.text === 'TdText')?.y0, 762);
  assert.ok(doc.segments.some((s) => s.text === 'NextLine' && s.y0 < 762));
  assert.equal(doc.segments.find((s) => s.text === 'TDText')?.y0, 748);
  assert.ok(doc.segments.some((s) => s.text === 'QuoteText' && s.y0 < 748));
  assert.equal(doc.scale?.ratio, '1:50');
  assert.equal(doc.scale?.denominator, 50);
  assert.ok(doc.paths.length >= 6);
  assert.ok(doc.paths.some((p) => p.rect && p.closed));
  assert.ok(doc.paths.some((p) => p.curves?.length));
  // cm-shifted rect lands at x=410
  assert.ok(doc.paths.some((p) => p.points.some((pt) => pt.x === 410 && pt.y === 120)));
  // canonical hash is deterministic
  assert.equal(parsePdfDeep(pdf).canonicalHash, doc.canonicalHash);
  assert.match(doc.canonicalHash, /^[0-9a-f]{64}$/);
  assert.throws(() => parsePdfDeep(new Uint8Array(0)), CraftPdfHalt);
});

test('smoke: table extraction with exact rational discrepancy', () => {
  const doc = parsePdfDeep(buildPdf());
  const tables = extractPdfTables(doc);
  assert.equal(tables.verified, false);
  assert.equal(tables.found, true);
  assert.ok(['header-anchor', 'gutter', 'spatial-grid'].includes(tables.method));
  assert.equal(tables.candidates.length, 3);
  assert.deepEqual(tables.columns.map((c) => c.role),
    ['item', 'description', 'qty', 'rate', 'amount']);
  const data = tables.rows.filter((r) => r.kind === 'data');
  assert.equal(data.length, 3);
  assert.equal(data[0].values.description, 'Concrete works continued detail'); // wrapped
  assert.equal(data[0].wrapped, true);
  assert.equal(data[1].values.qty, '3');
  assert.equal(tables.rows.find((r) => r.kind === 'subtotal')?.values.amount, '200.00');
  assert.equal(tables.rows.find((r) => r.kind === 'total')?.values.amount, '200.00');
  // per-row qty*rate exact; sum 190 vs subtotal 200 -> exact difference 10
  const rowChecks = tables.reconciliation.checks.filter((c) => c.kind === 'qty-rate-amount');
  assert.equal(rowChecks.length, 3);
  assert.ok(rowChecks.every((c) => c.ok));
  assert.equal(tables.reconciliation.ok, false);
  assert.equal(tables.reconciliation.discrepancies.length, 1);
  const disc = tables.reconciliation.discrepancies[0];
  assert.equal(disc.kind, 'sum-subtotal');
  assert.equal(disc.expected, '190');
  assert.equal(disc.actual, '200');
  assert.equal(disc.difference, '10');
  assert.ok(tables.claims.some((c) => c.includes('MISMATCH') && c.includes('difference 10')));
  assert.ok(tables.csv.startsWith('Item,Description,Qty,Rate,Amount'));
  assert.ok(tables.csv.includes('Concrete works continued detail'));
  assert.equal(tableToCsv(tables), tables.csv);
  assert.equal(JSON.parse(tables.json).verified, false);
  // bytes input works too
  assert.equal(extractPdfTables(buildPdf()).rows.length, tables.rows.length);
});

test('smoke: vectors -> CadIR (mm) / SVG, wall-pair cleanup', () => {
  const doc = parsePdfDeep(buildPdf());
  const cad = vectorsToCadIR(doc);
  assert.equal(cad.kind, 'cad');
  assert.equal(cad.unit, 'mm');
  const rects = cad.entities.filter((e) => e.kind === 'rect');
  assert.ok(rects.length >= 3);
  const rat = (s: string): number => {
    const [a, b] = s.split('/');
    return Number(a) / Number(b ?? 1);
  };
  // outer wall 200pt wide -> 200*25.4/72 mm
  assert.ok(rects.some((e) => Math.abs(rat(e.w) - (200 * 25.4) / 72) < 0.01));
  // scale applied only on request: 1:50 -> 50x
  const scaled = vectorsToCadIR(doc, { applyScale: true });
  assert.ok(scaled.entities.some((e) => Math.abs(rat(e.w) - (200 * 25.4 * 50) / 72) < 0.5));
  const svg = vectorsToSvg(doc);
  assert.ok(svg.startsWith('<svg'));
  assert.ok(svg.includes('<path'));
  const cleanup = cleanupVectorTopology([...doc.paths, doc.paths[0]]);
  assert.equal(cleanup.removedPaths, 1); // exact duplicate dropped
  assert.ok(cleanup.wallPairs.length >= 1);
  assert.ok(cleanup.wallPairs.some((p) => Math.abs(p.gap - 12) < 0.01));
});

test('smoke: commands, artifacts, journal undo/redo/history, HALT no bytes', () => {
  const pdf = buildPdf();
  const pdfBase64 = Buffer.from(pdf).toString('base64');
  let state = createCraftPdfState();
  // HALT cleanly with no bytes and nothing loaded
  assert.throws(() => executeCraftPdfCommand('pdf.extract', {}, state), CraftPdfHalt);
  assert.throws(() => executeCraftPdfCommand('pdf.nope', { pdfBase64 }, state), CraftPdfHalt);

  const tables = executeCraftPdfCommand('pdf.extract_tables', { pdfBase64, name: 'invoice.pdf' }, state);
  state = tables.state;
  assert.equal(tables.report.verified, false);
  assert.equal(tables.report.ok, false); // reconciliation mismatch surfaced
  assert.deepEqual(tables.artifacts.map((a) => a.fileName),
    ['invoice.tables.json', 'invoice.tables.csv']);
  assert.ok(new TextDecoder().decode(tables.artifacts[1].bytes).includes('Amount'));
  assert.equal(state.doc?.name, 'invoice.pdf');
  assert.ok(state.doc?.pdfBase64);

  // loaded doc is reused without resupplying bytes
  const inspect = executeCraftPdfCommand('pdf.inspect', {}, state);
  assert.match(inspect.summary, /scale 1:50/);
  const extract = executeCraftPdfCommand('pdf.extract', { bytes: [...pdf] }, state);
  assert.equal(extract.artifacts[0].mimeType, 'application/json');
  const vectors = executeCraftPdfCommand('pdf.extract_vectors', {}, state);
  assert.deepEqual(vectors.artifacts.map((a) => a.fileName.split('.').pop()),
    ['svg', 'dxf', 'json']);
  assert.ok(new TextDecoder().decode(vectors.artifacts[1].bytes).includes('ENTITIES'));

  const history = executeCraftPdfCommand('pdf.history', {}, state);
  assert.ok((history.data as { items: unknown[] }).items.length >= 1);
  const undone = executeCraftPdfCommand('pdf.undo', {}, state);
  assert.equal(undone.state.doc, null);
  assert.throws(() => executeCraftPdfCommand('pdf.inspect', {}, undone.state), CraftPdfHalt);
  const redone = executeCraftPdfCommand('pdf.redo', {}, undone.state);
  assert.equal(redone.state.doc?.name, 'invoice.pdf');
});
