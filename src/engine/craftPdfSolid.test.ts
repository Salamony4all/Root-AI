/**
 * Authored smoke (not sealed): cross-domain vision auto-ingest, deep PDF,
 * and solid3d blueprint bridge through the real Craft runtime.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deflateSync } from 'node:zlib';
import {
  CRAFT_TOOL_REGISTRY, createEmptyCraftWorkspace, executeCraftCommand,
  ingestFileIntoCraftWorkspace, parseCraftCommandIntent,
} from './craftRuntime';
import { planNaturalLanguageCraftGoal } from './craftPlanner';
import { listMcpTools } from './craftMcpBridge';
import { shapeArabicForPdf } from './craftPdfDeep';

async function run(ws: ReturnType<typeof createEmptyCraftWorkspace>, cmd: string) {
  const intent = parseCraftCommandIntent(cmd, ws);
  assert.ok(intent, `intent parses: ${cmd}`);
  return executeCraftCommand(intent, ws);
}

function makePdf(): Uint8Array {
  const arabic = shapeArabicForPdf('السلام');
  const arabicHex = [...arabic].map((c) => c.charCodeAt(0).toString(16).padStart(4, '0')).join('');
  const content = [
    'BT /F1 14 Tf 40 760 Td (Scale 1:50) Tj ET',
    `BT /F1 14 Tf 40 730 Td <${arabicHex}> Tj ET`,
    'BT /F1 12 Tf 40 700 Td (Item) Tj 200 0 Td (Qty) Tj 80 0 Td (Rate) Tj 80 0 Td (Amount) Tj ET',
    'BT /F1 12 Tf 40 675 Td (Concrete) Tj 200 0 Td (2) Tj 80 0 Td (150) Tj 80 0 Td (300) Tj ET',
    'BT /F1 12 Tf 40 650 Td (Steel) Tj 200 0 Td (3) Tj 80 0 Td (100) Tj 80 0 Td (250) Tj ET',
    'BT /F1 12 Tf 40 625 Td (Subtotal) Tj 360 0 Td (600) Tj ET',
    '40 40 400 300 re S',
    '60 60 360 260 re S',
  ].join('\n');
  const stream = deflateSync(Buffer.from(content, 'latin1'));
  const objects: Array<string | Buffer> = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    Buffer.concat([Buffer.from(`<< /Length ${stream.length} /Filter /FlateDecode >>\nstream\n`, 'latin1'), stream, Buffer.from('\nendstream', 'latin1')]),
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Title (Floorplan BOQ) /Author (Mizan Test) >>',
  ];
  const chunks: Buffer[] = [Buffer.from('%PDF-1.4\n', 'latin1')];
  const offsets: number[] = [];
  let len = chunks[0].length;
  objects.forEach((body, i) => {
    offsets.push(len);
    const head = Buffer.from(`${i + 1} 0 obj\n`, 'latin1');
    const tail = Buffer.from('\nendobj\n', 'latin1');
    const b = typeof body === 'string' ? Buffer.from(body, 'latin1') : body;
    chunks.push(head, b, tail);
    len += head.length + b.length + tail.length;
  });
  const xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
    + offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')
    + `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 6 0 R >>\nstartxref\n${len}\n%%EOF\n`;
  chunks.push(Buffer.from(xref, 'latin1'));
  return new Uint8Array(Buffer.concat(chunks));
}

test('smoke: scene3d.create -> vision.audit auto-ingest, no vision.create, rgbaCache attached', async () => {
  let ws = createEmptyCraftWorkspace();
  let r = await run(ws, '/craft scene3d.create spec="sphere id=ball r=1 preset=gold; plane id=floor pattern=checker"');
  assert.equal(r.status, 'VERIFIED', r.summaryText);
  ws = r.workspace;
  const png = [...ws.artifacts].reverse().find((a) => a.mimeType === 'image/png');
  assert.ok(png?.rgbaCache, 'scene3d PNG carries rgbaCache');
  assert.equal(ws.craftVisionState?.image ?? null, null, 'vision not loaded yet');
  r = await run(ws, '/craft vision.audit');
  assert.equal(r.status, 'VERIFIED', r.summaryText);
  assert.match(r.summaryText, /vision audit/);
  ws = r.workspace;
  assert.ok(ws.craftVisionState?.image, 'vision auto-ingested active PNG');
  r = await run(ws, '/craft vision.edit op=relight strength=0.5');
  assert.equal(r.status, 'VERIFIED', r.summaryText);
  r = await run(r.workspace, '/craft vision.export format=png');
  assert.equal(r.status, 'VERIFIED', r.summaryText);
});

test('smoke: visual.create PNG also auto-ingests into vision.decompose', async () => {
  let ws = createEmptyCraftWorkspace();
  let r = await run(ws, '/craft visual.create spec="artboard width=160 height=120 unit=px; rect id=a x=10 y=10 w=80 h=60 fill=#2563eb; circle id=c cx=120 cy=60 r=24 fill=#f59e0b"');
  assert.equal(r.status, 'VERIFIED', r.summaryText);
  ws = r.workspace;
  assert.ok([...ws.artifacts].reverse().find((a) => a.mimeType === 'image/png')?.rgbaCache);
  r = await run(ws, '/craft vision.decompose layers=3');
  assert.equal(r.status, 'VERIFIED', r.summaryText);
});

test('smoke: PDF tables/vectors -> extrude solid -> STL/blueprint -> PBR render -> vision.audit', async () => {
  let ws = createEmptyCraftWorkspace();
  const ing = await ingestFileIntoCraftWorkspace(ws, 'floorplan.pdf', makePdf(), 'upload');
  ws = ing.workspace;
  let r = await run(ws, '/craft pdf.extract');
  assert.equal(r.status, 'VERIFIED', r.summaryText);
  ws = r.workspace;
  r = await run(ws, '/craft pdf.extract_tables');
  assert.equal(r.status, 'VERIFIED', r.summaryText);
  assert.match(r.summaryText + JSON.stringify(r.workspace.artifacts.map((a) => a.fileName)), /csv|table/i);
  ws = r.workspace;
  r = await run(ws, '/craft pdf.extract_vectors');
  assert.equal(r.status, 'VERIFIED', r.summaryText);
  ws = r.workspace;
  assert.ok(ws.craftArtState?.cad, 'PDF vectors seeded CadIR');
  r = await run(ws, '/craft cad.extrude height=3000');
  assert.equal(r.status, 'VERIFIED', r.summaryText);
  ws = r.workspace;
  assert.ok(ws.artifacts.some((a) => a.fileName.endsWith('.stl')), 'STL auto-exported');
  assert.ok(ws.artifacts.some((a) => a.fileName.endsWith('.svg')), 'blueprint SVG auto-exported');
  const png = [...ws.artifacts].reverse().find((a) => a.mimeType === 'image/png');
  assert.ok(png?.rgbaCache, 'solid PBR PNG carries rgbaCache');
  r = await run(ws, '/craft vision.audit');
  assert.equal(r.status, 'VERIFIED', r.summaryText);
  r = await run(r.workspace, '/craft solid3d.inspect');
  assert.equal(r.status, 'VERIFIED', r.summaryText);
  assert.match(r.summaryText, /Euler|manifold|watertight/i);
});

test('smoke: registry/planner/MCP cover pdf + solid3d', () => {
  const names = CRAFT_TOOL_REGISTRY.map((t) => t.name);
  for (const n of ['pdf.extract', 'pdf.extract_tables', 'pdf.extract_vectors', 'solid3d.pipe', 'cad.extrude', 'solid3d.export', 'solid3d.render'])
    assert.ok(names.includes(n), n);
  const mcp = listMcpTools(CRAFT_TOOL_REGISTRY, { compact: true }).map((t) => t.name);
  for (const n of ['pdf_extract_tables', 'solid3d_pipe', 'cad_extrude']) assert.ok(mcp.includes(n), n);
  const plan = planNaturalLanguageCraftGoal('extract tables from the pdf and export STL');
  assert.ok(plan);
  assert.ok(plan.steps.some((s) => s.command.startsWith('pdf.extract_tables')), JSON.stringify(plan.steps));
  assert.ok(plan.steps.some((s) => s.command.startsWith('solid3d.export')), JSON.stringify(plan.steps));
});
