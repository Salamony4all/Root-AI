import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectBinaryArtifact } from './craftInspector';
import {
  createPdfDocument,
  createSvgBarChart,
  createWavAudio,
  createZipArchive,
  synthesizeRasterCanvas,
  transformRgbaImage,
} from './craftSynthesizers';
import {
  CRAFT_TOOL_REGISTRY,
  createEmptyCraftWorkspace,
  executeCraftCommand,
  executeMcpToolCall,
  hydrateCraftWorkspaceFromRpc,
  ingestFileIntoCraftWorkspace,
  parseCraftCommandIntent,
  serializeCraftWorkspaceForRpc,
} from './craftRuntime';
import {
  editSvgSceneGraph,
  parseRasterImageToSvg,
  parseSvgStringToSceneGraph,
  rasterizeSvgSceneToPng,
} from './svgVisualParser';
import {
  groundCraftArtifactToKnowledge,
  queryGroundedCraftKnowledge,
} from './craftGrounder';
import {
  crossVerifyCraftArtifacts,
  planNaturalLanguageCraftGoal,
} from './craftPlanner';
import { runTinyOcr } from './tinyOcr';
import { handleCraftJsonRpcRequest, toMcpToolName } from './craftMcpBridge';
import { bytesToBase64 } from './craftInspector';
import { runIsolatedJsSandbox } from '../server/craftSandbox';
import { createInitialDiscourseState, processDialogueTurn } from './dialogue';
import { DEFAULT_LEXICON } from './lexicon';
import { DEFAULT_HORN_RULES } from './generalReasoner';
import { ProofCache } from './proof';
import { VerifiedFactStore } from './factStore';

test('CW-01: Craft Eyes deterministically inspects PNG, PDF, WAV, SVG, ZIP, CSV, PSD, WASM & SQLite', () => {
  // 1. PNG
  const synth = synthesizeRasterCanvas(80, 60, 'emerald');
  const pngRep = inspectBinaryArtifact('sample.png', synth.png, {
    rgba: synth.rgba,
    width: synth.width,
    height: synth.height,
  });
  assert.equal(pngRep.category, 'IMAGE');
  assert.equal(pngRep.metadata.width, 80);
  assert.equal(pngRep.metadata.height, 60);
  assert.ok((pngRep.pixelStats?.dominantHex.length ?? 0) >= 1);

  // 2. PDF 1.4
  const pdf = createPdfDocument({
    title: 'Craft Spec Verification',
    sections: [{ heading: 'Overview', body: 'Deterministic PDF authoring verified.' }],
  });
  const pdfRep = inspectBinaryArtifact('report.pdf', pdf.bytes);
  assert.equal(pdfRep.category, 'PDF');
  assert.equal(pdfRep.metadata.pdfVersion, '1.4');
  assert.equal(pdfRep.metadata.pages, 1);
  assert.match(pdfRep.extractedText ?? '', /Craft Spec Verification/);

  // 3. WAV
  const wav = createWavAudio({ mode: 'chord', frequencyHz: 440, durationSec: 0.5 });
  const wavRep = inspectBinaryArtifact('chord.wav', wav.bytes);
  assert.equal(wavRep.category, 'AUDIO');
  assert.equal(wavRep.metadata.encoding, 'PCM');
  assert.equal(wavRep.metadata.sampleRateHz, 22050);

  // 4. SVG
  const svg = createSvgBarChart('Metrics', [
    { label: 'Alpha', value: 42 },
    { label: 'Beta', value: 84 },
  ]);
  const svgRep = inspectBinaryArtifact('chart.svg', svg);
  assert.equal(svgRep.category, 'VECTOR');
  assert.equal(svgRep.metadata.containsScripts, false);

  // 5. ZIP
  const zip = createZipArchive([
    { name: 'hello.txt', bytes: new TextEncoder().encode('Mizan Craft ZIP payload') },
    { name: 'report.pdf', bytes: pdf.bytes },
  ]);
  const zipRep = inspectBinaryArtifact('bundle.zip', zip);
  assert.equal(zipRep.category, 'ARCHIVE_OFFICE');
  assert.equal(zipRep.metadata.entryCount, 2);
  assert.match(zipRep.extractedText ?? '', /Mizan Craft ZIP payload/);

  // 6. CSV
  const csvBytes = new TextEncoder().encode('item,score,latency\nphoto,95,12\npdf,99,8\naudio,92,15\n');
  const csvRep = inspectBinaryArtifact('bench.csv', csvBytes);
  assert.equal(csvRep.category, 'DATA_TABLE');
  assert.equal(csvRep.tableStats?.rowCount, 3);
  assert.equal(csvRep.tableStats?.numericSummary[0]?.column, 'score');

  // 7. Synthetic Adobe PSD header (8BPS)
  const psd = new Uint8Array(26);
  psd.set([0x38, 0x42, 0x50, 0x53, 0x00, 0x01], 0); // 8BPS v1
  psd[13] = 4; // 4 channels
  psd[16] = 0x04; // height = 1024
  psd[20] = 0x08; // width = 2048
  psd[23] = 8; // 8-bit
  psd[25] = 3; // RGB
  const psdRep = inspectBinaryArtifact('artwork.psd', psd);
  assert.equal(psdRep.category, 'IMAGE');
  assert.equal(psdRep.metadata.colorMode, 'RGB');
  assert.equal(psdRep.metadata.channels, 4);

  // 8. WASM & SQLite headers
  const wasm = new Uint8Array([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]);
  assert.equal(inspectBinaryArtifact('mod.wasm', wasm).category, 'BINARY_EXEC');
  const sqlite = new TextEncoder().encode('SQLite format 3\0' + ' '.repeat(64));
  assert.equal(inspectBinaryArtifact('data.sqlite', sqlite).detectedFormat, 'SQLite 3 Relational Database');
});

test('CW-02: Craft Hands pixel filters, rotation, and chained 4-step automation pipeline succeed', async () => {
  const synth = synthesizeRasterCanvas(64, 48, 'cobalt');
  const gray = transformRgbaImage(synth.rgba, synth.width, synth.height, 'grayscale');
  assert.equal(gray.rgba[0], gray.rgba[1]);
  assert.equal(gray.rgba[1], gray.rgba[2]);

  const rot = transformRgbaImage(synth.rgba, synth.width, synth.height, 'rotate90');
  assert.equal(rot.width, 48);
  assert.equal(rot.height, 64);

  // Execute chained pipeline: create PNG -> invert -> export PDF report -> bundle ZIP
  const intent = parseCraftCommandIntent(
    '/craft pipeline photo.create width=96 height=64 palette=emerald -> photo.filter invert -> pdf.from_workspace -> doc.package_zip'
  );
  assert.ok(intent && intent.kind === 'PIPELINE');
  const out = await executeCraftCommand(intent, createEmptyCraftWorkspace());
  assert.equal(out.status, 'VERIFIED');
  assert.ok(out.artifact);
  assert.equal(out.artifact.inspection.category, 'ARCHIVE_OFFICE');
  // Workspace should hold: original PNG, inverted PNG, PDF report, plus ZIP bundle
  assert.ok(out.workspace.artifacts.length >= 4);
  assert.ok((out.artifact.inspection.entries?.length ?? 0) >= 4);
});

test('CW-03: Craft Legs isolated VM sandbox executes pure JS and blocks escape/timeout attacks', () => {
  const okRun = runIsolatedJsSandbox(
    'const vals = [4, 8, 12]; console.log("sum=" + vals.reduce((a, b) => a + b, 0)); vals.length * 10;'
  );
  assert.equal(okRun.ok, true);
  assert.deepEqual(okRun.stdout, ['sum=24']);
  assert.equal(okRun.resultPreview, '30');
  assert.equal(okRun.sha256.length, 64);

  // Security guards
  assert.equal(runIsolatedJsSandbox('process.env').ok, false);
  assert.equal(runIsolatedJsSandbox('require("node:fs").readFileSync("/etc/passwd")').ok, false);
  assert.equal(runIsolatedJsSandbox('this.constructor.constructor("return process")()').ok, false);
  assert.equal(runIsolatedJsSandbox('Function("return 1")()').ok, false);
  assert.equal(runIsolatedJsSandbox('eval("1+1")').ok, false);
});

test('CW-04: Dialogue E2E attaches CSV file, generates SVG chart, and converts to JSON with reactive actions', async () => {
  let state = createInitialDiscourseState();
  const cache = new ProofCache();
  const csvBytes = new TextEncoder().encode('tool,score\nPhotoCraft,94\nPdfCraft,98\nSoundCraft,91\n');

  const turn1 = await processDialogueTurn({
    userInput: 'Inspect attached file: storytold.csv',
    state,
    corpus: DEFAULT_LEXICON,
    proofCache: cache,
    facts: [],
    rules: DEFAULT_HORN_RULES,
    attachedFile: { fileName: 'storytold.csv', bytes: csvBytes },
    onCommitVerifiedRun: () => ({ updatedFacts: [] }),
  });
  state = turn1.nextState;
  assert.equal(turn1.assistantMessage.status, 'VERIFIED');
  assert.equal(turn1.assistantMessage.craftArtifact?.category, 'DATA_TABLE');
  assert.ok(turn1.assistantMessage.suggestedActions?.some((a) => /SVG chart/i.test(a.label)));

  const turn2 = await processDialogueTurn({
    userInput: '/craft vector.chart',
    state,
    corpus: DEFAULT_LEXICON,
    proofCache: cache,
    facts: [],
    rules: DEFAULT_HORN_RULES,
    onCommitVerifiedRun: () => ({ updatedFacts: [] }),
  });
  state = turn2.nextState;
  assert.equal(turn2.assistantMessage.status, 'VERIFIED');
  assert.equal(turn2.assistantMessage.craftArtifact?.category, 'VECTOR');

  const turn3 = await processDialogueTurn({
    userInput: '/craft grid.convert json',
    state,
    corpus: DEFAULT_LEXICON,
    proofCache: cache,
    facts: [],
    rules: DEFAULT_HORN_RULES,
    onCommitVerifiedRun: () => ({ updatedFacts: [] }),
  });
  assert.equal(turn3.assistantMessage.status, 'VERIFIED');
  assert.equal(turn3.assistantMessage.craftArtifact?.inspection.extension, 'json');
  assert.match(turn3.assistantMessage.codePreview ?? '', /PhotoCraft/);
});

test('CW-05: Browser CPU Image->SVG visual parser traces shapes, round-trips SVG DOM, and applies symbolic edits', async () => {
  const synth = synthesizeRasterCanvas(240, 150, 'emerald');
  const parsed = parseRasterImageToSvg(synth.rgba, synth.width, synth.height, {
    maxColors: 6,
    maxNodes: 32,
    ocrBoxes: [{ text: 'MIZAN TITLE', x: 18, y: 16, width: 110, height: 18, confidence: 96 }],
  });

  assert.match(parsed.svgText, /<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  assert.ok(!/<script/i.test(parsed.svgText), 'Generated SVG must never contain script tags');
  assert.ok(parsed.scene.stats.totalNodes >= 3, 'Should extract background + geometric vector nodes + text');
  assert.equal(parsed.scene.stats.textCount, 1);

  // Bidirectional round-trip parse
  const roundTripped = parseSvgStringToSceneGraph(parsed.svgText);
  assert.equal(roundTripped.width, 240);
  assert.equal(roundTripped.height, 150);
  assert.equal(roundTripped.stats.textCount, 1);

  // Symbolic edits: RECOLOR -> ADD_TEXT -> REPLACE_TEXT -> REMOVE_NODE
  const recolored = editSvgSceneGraph(roundTripped, { kind: 'RECOLOR', toHex: '#2563EB' });
  assert.ok(recolored.scene.paletteHex.includes('#2563EB'));

  const withText = editSvgSceneGraph(recolored.scene, { kind: 'ADD_TEXT', text: 'VERIFIED LAYER' });
  assert.equal(withText.scene.stats.textCount, 2);
  assert.match(withText.svgText, /VERIFIED LAYER/);

  const replaced = editSvgSceneGraph(withText.scene, {
    kind: 'REPLACE_TEXT',
    fromText: 'VERIFIED LAYER',
    toText: 'SEALED LAYER',
  });
  assert.match(replaced.svgText, /SEALED LAYER/);

  const removableId = replaced.scene.nodes.find((n) => n.tag === 'text')?.id;
  assert.ok(removableId);
  const removed = editSvgSceneGraph(replaced.scene, { kind: 'REMOVE_NODE', nodeId: removableId! });
  assert.equal(removed.scene.stats.textCount, 1);

  // Pipeline E2E: photo.create -> svg.parse -> svg.edit recolor=#2563EB -> svg.edit add_text
  const pipeIntent = parseCraftCommandIntent(
    '/craft pipeline photo.create width=200 height=120 palette=emerald -> svg.parse -> svg.edit recolor=#2563EB -> svg.edit add_text text="MIZAN SVG"'
  );
  assert.ok(pipeIntent && pipeIntent.kind === 'PIPELINE');
  const pipeOut = await executeCraftCommand(pipeIntent, createEmptyCraftWorkspace());
  assert.equal(pipeOut.status, 'VERIFIED');
  assert.equal(pipeOut.artifact?.category, 'VECTOR');
  assert.ok(pipeOut.artifact?.svgScene?.paletteHex.includes('#2563EB'));
  assert.ok(pipeOut.artifact?.svgScene?.nodes.some((n) => n.tag === 'text' && n.text === 'MIZAN SVG'));
});

test('CW-06: Tiny OCR extracts exact SVG DOM text and falls back to offline CPU raster band detection', async () => {
  const svgBytes = createSvgBarChart('Revenue Audit', [
    { label: 'Q1', value: 40 },
    { label: 'Q2', value: 85 },
  ]);
  const svgOcr = await runTinyOcr({
    mimeType: 'image/svg+xml',
    base64Data: bytesToBase64(svgBytes),
    lang: 'eng',
  });
  assert.equal(svgOcr.engine, 'svg_dom');
  assert.equal(svgOcr.meanConfidence, 100);
  assert.match(svgOcr.fullText, /Revenue Audit/);
  assert.ok(svgOcr.boxes.length >= 2);

  // Offline pure-CPU raster band fallback (no network fetch)
  const synth = synthesizeRasterCanvas(180, 110, 'slate');
  const rasterOcr = await runTinyOcr({
    mimeType: 'image/png',
    base64Data: bytesToBase64(synth.png),
    rgba: { width: synth.width, height: synth.height, rgba: synth.rgba },
    lang: 'eng',
    disableWasmNetwork: true,
  });
  assert.equal(rasterOcr.engine, 'cpu_text_band_fallback');
  assert.ok(rasterOcr.durationMs >= 0);
});

test('CW-07: Storytold-standard Craft MCP JSON-RPC 2.0 bridge enforces [a-z0-9_]+ names, --compact mode & tools/call', async () => {
  const initRes = await handleCraftJsonRpcRequest(
    { jsonrpc: '2.0', id: 1, method: 'initialize' },
    CRAFT_TOOL_REGISTRY
  );
  assert.equal(initRes.error, undefined);
  assert.equal(initRes.result?.protocolVersion, '2025-03-26');

  const compactRes = await handleCraftJsonRpcRequest(
    { jsonrpc: '2.0', id: 2, method: 'tools/list', params: { compact: true } },
    CRAFT_TOOL_REGISTRY
  );
  const fullRes = await handleCraftJsonRpcRequest(
    { jsonrpc: '2.0', id: 3, method: 'tools/list', params: { compact: false } },
    CRAFT_TOOL_REGISTRY
  );
  const compactTools = compactRes.result?.tools as Array<{ name: string; annotations: { readOnlyHint: boolean } }>;
  const fullTools = fullRes.result?.tools as Array<{ name: string }>;
  assert.ok(compactTools.length >= 7 && compactTools.length < fullTools.length);
  for (const t of fullTools) {
    assert.match(t.name, /^[a-z0-9_]+$/, `MCP tool name "${t.name}" must be [a-z0-9_]+`);
  }

  const cfgRes = await handleCraftJsonRpcRequest(
    { jsonrpc: '2.0', id: 4, method: 'mcp/config', params: { root: './workspace' } },
    CRAFT_TOOL_REGISTRY
  );
  const servers = cfgRes.result?.mcpServers as Record<string, unknown>;
  assert.ok(servers && 'mizan_craft_http' in servers);
  assert.equal('photocraft' in servers, false, 'Mock unconfigured CLI servers must not be advertised');

  // Calling tools/call WITHOUT an execution handler must return JSON-RPC error -32603 (never a fake ok)
  const unboundCallRes = await handleCraftJsonRpcRequest(
    { jsonrpc: '2.0', id: 41, method: 'tools/call', params: { name: 'photo_create', arguments: {} } },
    CRAFT_TOOL_REGISTRY
  );
  assert.ok(unboundCallRes.error && unboundCallRes.error.code === -32603);

  // Live tool dispatch via JSON-RPC tools/call
  const callRes = await handleCraftJsonRpcRequest(
    {
      jsonrpc: '2.0',
      id: 5,
      method: 'tools/call',
      params: { name: 'exec_js', arguments: { code: 'const a = 7; a * 6;' } },
    },
    CRAFT_TOOL_REGISTRY,
    async (mcpName, args) => {
      if (mcpName === 'exec_js') {
        const out = runIsolatedJsSandbox(String(args.code ?? ''));
        return { ok: out.ok, text: out.resultPreview, structured: { ...out } };
      }
      return { ok: false, text: 'unsupported' };
    }
  );
  assert.equal(callRes.error, undefined);
  assert.equal(callRes.result?.isError, false);
  const content = callRes.result?.content as Array<{ text: string }>;
  assert.equal(content[0]?.text, '42');

  // Reject invalid dotted tool name in MCP tools/call
  const badNameRes = await handleCraftJsonRpcRequest(
    { jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'exec.js', arguments: {} } },
    CRAFT_TOOL_REGISTRY
  );
  assert.ok(badNameRes.error && badNameRes.error.code === -32602);
});

test('CW-08: Inline SVG node text editing (SET_NODE_TEXT) & high-res SVG-to-PNG rasterizer close full round-trip', async () => {
  const synth = synthesizeRasterCanvas(180, 100, 'emerald');
  const parsed = parseRasterImageToSvg(synth.rgba, synth.width, synth.height, {
    maxColors: 5,
    maxNodes: 24,
    ocrBoxes: [
      { text: 'INVOICE 2026', x: 14, y: 14, width: 100, height: 16, confidence: 97 },
      { text: 'TOTAL 4250 USD', x: 14, y: 42, width: 120, height: 16, confidence: 96 },
    ],
  });

  const totalNode = parsed.scene.nodes.find((n) => n.tag === 'text' && n.text?.includes('4250'));
  assert.ok(totalNode, 'Should locate the OCR text node by id');

  const edited = editSvgSceneGraph(parsed.scene, {
    kind: 'SET_NODE_TEXT',
    nodeId: totalNode.id,
    text: 'TOTAL 7850 USD',
  });
  assert.match(edited.svgText, /TOTAL 7850 USD/);
  assert.ok(!edited.svgText.includes('4250'));

  const raster = await rasterizeSvgSceneToPng(edited.svgText, edited.scene, 2);
  assert.equal(raster.engine, 'cpu_fallback');
  assert.equal(raster.width, 360);
  assert.equal(raster.height, 200);
  // PNG magic header: 89 50 4E 47 0D 0A 1A 0A
  assert.equal(raster.png[0], 0x89);
  assert.equal(raster.png[1], 0x50);
  assert.equal(raster.png[2], 0x4e);
  assert.equal(raster.png[3], 0x47);

  // Full command round-trip: photo.create -> svg.parse -> svg.edit add_text -> svg.rasterize scale=2
  const pipeIntent = parseCraftCommandIntent(
    '/craft pipeline photo.create width=160 height=90 palette=cobalt -> svg.parse -> svg.edit add_text text="TOTAL 9100 USD" -> svg.rasterize scale=2'
  );
  assert.ok(pipeIntent && pipeIntent.kind === 'PIPELINE');
  const pipeOut = await executeCraftCommand(pipeIntent, createEmptyCraftWorkspace());
  assert.equal(pipeOut.status, 'VERIFIED');
  assert.equal(pipeOut.artifact?.category, 'IMAGE');
  assert.equal(pipeOut.artifact?.inspection.extension, 'png');
  assert.equal(pipeOut.artifact?.inspection.metadata.width, 320);
  assert.equal(pipeOut.artifact?.inspection.metadata.height, 180);
});

test('CW-09: Vision-to-Knowledge grounder extracts claims and answers natural-language follow-up Q&A', async () => {
  let state = createInitialDiscourseState();
  const cache = new ProofCache();

  // Create a real PDF invoice with structured metrics
  const pdf = createPdfDocument({
    title: 'Q3 Cloud Invoice 2026',
    sections: [
      {
        heading: 'Summary',
        body: 'TOTAL: 7850 USD\nSTATUS: VERIFIED\nVENDOR: Mizan Craft Labs',
      },
    ],
  });

  // 1. Upload PDF into dialogue
  const turn1 = await processDialogueTurn({
    userInput: 'Inspect attached file: q3-invoice.pdf',
    state,
    corpus: DEFAULT_LEXICON,
    proofCache: cache,
    facts: [],
    rules: DEFAULT_HORN_RULES,
    attachedFile: { fileName: 'q3-invoice.pdf', bytes: pdf.bytes },
    onCommitVerifiedRun: () => ({ updatedFacts: [] }),
  });
  state = turn1.nextState;
  assert.equal(turn1.assistantMessage.status, 'VERIFIED');
  assert.ok(turn1.assistantMessage.craftArtifact);

  // Direct unit check on grounder helper
  const directGround = await groundCraftArtifactToKnowledge(turn1.assistantMessage.craftArtifact);
  assert.ok(directGround.claims.length >= 2);
  assert.equal(directGround.proofHash.length, 64);
  const directQa = queryGroundedCraftKnowledge('What is the total in the invoice?', [directGround]);
  assert.ok(directQa.matched && directQa.matchedClaims.length >= 1);
  assert.match(directQa.answerText, /7850 USD/);

  // 2. Ground active artifact via /craft ground command
  const turn2 = await processDialogueTurn({
    userInput: '/craft ground',
    state,
    corpus: DEFAULT_LEXICON,
    proofCache: cache,
    facts: [],
    rules: DEFAULT_HORN_RULES,
    onCommitVerifiedRun: () => ({ updatedFacts: [] }),
  });
  state = turn2.nextState;
  assert.equal(turn2.assistantMessage.status, 'VERIFIED');
  assert.equal(state.craftWorkspace?.groundedKnowledge?.length, 1);

  // 3. Ask natural-language question directly in chat
  const turn3 = await processDialogueTurn({
    userInput: 'What is the total in the invoice?',
    state,
    corpus: DEFAULT_LEXICON,
    proofCache: cache,
    facts: [],
    rules: DEFAULT_HORN_RULES,
    onCommitVerifiedRun: () => ({ updatedFacts: [] }),
  });
  assert.equal(turn3.assistantMessage.status, 'VERIFIED');
  assert.match(turn3.assistantMessage.text, /7850 USD/);
  assert.match(turn3.assistantMessage.text, /q3-invoice\.pdf/);
});

test('CW-10: Live Craft MCP tool dispatcher (/craft mcp.call) executes real artifacts and halts honestly on missing inputs', async () => {
  const intent = parseCraftCommandIntent('/craft mcp.call svg_parse width=220 height=130 palette=cobalt');
  assert.ok(intent && intent.kind === 'MCP_CALL');
  assert.equal(intent.toolName, 'svg_parse');
  assert.equal(intent.args.width, 220);

  const out = await executeCraftCommand(intent, createEmptyCraftWorkspace());
  assert.equal(out.status, 'VERIFIED');
  assert.equal(out.artifact?.category, 'VECTOR');
  assert.ok(out.workspace.artifacts.some((a) => a.category === 'VECTOR'));
  assert.match(out.codePreview ?? '', /"jsonrpc": "2\.0"/);
  assert.match(out.codePreview ?? '', /"svg_parse"/);
  assert.match(out.codePreview ?? '', /"isError": false/);

  // svg_parse on an empty workspace with NO synthesis dimensions must HALT instead of faking data
  const emptySvgIntent = parseCraftCommandIntent('/craft mcp.call svg_parse');
  assert.ok(emptySvgIntent && emptySvgIntent.kind === 'MCP_CALL');
  const emptySvgOut = await executeCraftCommand(emptySvgIntent, createEmptyCraftWorkspace());
  assert.equal(emptySvgOut.status, 'HALTED');

  // vector.chart on an empty workspace must HALT instead of returning hardcoded numbers
  const emptyChartIntent = parseCraftCommandIntent('/craft vector.chart');
  assert.ok(emptyChartIntent && emptyChartIntent.kind === 'VECTOR_CHART');
  const emptyChartOut = await executeCraftCommand(emptyChartIntent, createEmptyCraftWorkspace());
  assert.equal(emptyChartOut.status, 'HALTED');

  const badIntent = parseCraftCommandIntent('/craft mcp.call bad.dotted.name');
  assert.ok(badIntent && badIntent.kind === 'MCP_CALL');
  const badOut = await executeCraftCommand(badIntent, createEmptyCraftWorkspace());
  assert.equal(badOut.status, 'HALTED');
});

test('CW-11: Natural-Language Goal Planner compiles multi-step English/Arabic goals with auto-prerequisites and zero false positives', async () => {
  // Anti-false-positive checks: normal chat, Arabic grammar, and single-word queries must return null
  assert.equal(planNaturalLanguageCraftGoal('The student wrote the lesson'), null);
  assert.equal(planNaturalLanguageCraftGoal('كَانَ الطَّالِبُ مُجْتَهِدًا'), null);
  assert.equal(planNaturalLanguageCraftGoal('Where is Musa?'), null);

  // Start with a real raster PNG in workspace
  let state = createInitialDiscourseState();
  const cache = new ProofCache();
  const synth = synthesizeRasterCanvas(200, 120, 'emerald');

  const uploadTurn = await processDialogueTurn({
    userInput: 'Inspect attached file: invoice-q4.png',
    state,
    corpus: DEFAULT_LEXICON,
    proofCache: cache,
    facts: [],
    rules: DEFAULT_HORN_RULES,
    attachedFile: {
      fileName: 'invoice-q4.png',
      bytes: synth.png,
      rgba: { width: synth.width, height: synth.height, rgba: synth.rgba },
    },
    onCommitVerifiedRun: () => ({ updatedFacts: [] }),
  });
  state = uploadTurn.nextState;

  // Test automatic prerequisite injection: user skips saying "parse to svg" and asks directly to update total + recolor + export 2x PNG + PDF report
  const plan = planNaturalLanguageCraftGoal(
    'Change the total to 7850 USD, recolor to cobalt, export a 2x PNG, and build a PDF report',
    state.craftWorkspace
  );
  assert.ok(plan, 'Should compile plain-English multi-step goal');
  assert.equal(plan.steps[0].autoInserted, true, 'Should auto-insert svg.parse prerequisite before SVG edits');
  assert.match(plan.steps[0].command, /^svg\.parse/);
  assert.ok(plan.steps.some((s) => s.command.includes('set_label') && s.command.includes('7850 USD')));
  assert.ok(plan.steps.some((s) => s.command.includes('recolor=#2563EB')));
  assert.ok(plan.steps.some((s) => s.command.includes('svg.rasterize scale=2')));
  assert.ok(plan.steps.some((s) => s.command === 'pdf.from_workspace'));

  // Execute the plain-English multi-step goal end-to-end through processDialogueTurn (no slash commands!)
  const goalTurn = await processDialogueTurn({
    userInput:
      'Parse this invoice to SVG, change the total to 7850 USD, recolor to cobalt, export a 2x PNG, and build a PDF report',
    state,
    corpus: DEFAULT_LEXICON,
    proofCache: cache,
    facts: [],
    rules: DEFAULT_HORN_RULES,
    onCommitVerifiedRun: () => ({ updatedFacts: [] }),
  });
  state = goalTurn.nextState;
  assert.equal(goalTurn.assistantMessage.status, 'VERIFIED');
  assert.ok(goalTurn.assistantMessage.craftGoalSummary);
  assert.equal(goalTurn.assistantMessage.craftGoalSummary.halted, false);
  assert.equal(goalTurn.assistantMessage.craftGoalSummary.completedCount, 5);
  assert.equal(goalTurn.assistantMessage.craftArtifact?.category, 'PDF');
});

test('CW-12: Multi-File Cross-Verification reconciles SVG invoice, CSV ledger, and PDF contract, flagging exact numeric discrepancy', async () => {
  let state = createInitialDiscourseState();
  const cache = new ProofCache();

  // File 1: Edited SVG Invoice (TOTAL 7850 USD, INVOICE 2026)
  const svgInvoice = new TextEncoder().encode(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 160"><rect width="320" height="160" fill="#F8FAFC"/><text x="20" y="40" fill="#0F172A">INVOICE 2026</text><text x="20" y="80" fill="#2563EB">TOTAL 7850 USD</text></svg>`
  );
  const t1 = await processDialogueTurn({
    userInput: 'Inspect attached file: invoice-q4-parsed-edited.svg',
    state,
    corpus: DEFAULT_LEXICON,
    proofCache: cache,
    facts: [],
    rules: DEFAULT_HORN_RULES,
    attachedFile: { fileName: 'invoice-q4-parsed-edited.svg', bytes: svgInvoice },
    onCommitVerifiedRun: () => ({ updatedFacts: [] }),
  });
  state = t1.nextState;

  // File 2: Ledger CSV with conflicting TOTAL (4250 USD) and matching INVOICE (2026)
  const ledgerCsv = new TextEncoder().encode('field,value\nINVOICE,2026\nTOTAL,4250 USD\nVENDOR,Mizan Craft Labs\n');
  const t2 = await processDialogueTurn({
    userInput: 'Inspect attached file: ledger-q4.csv',
    state,
    corpus: DEFAULT_LEXICON,
    proofCache: cache,
    facts: [],
    rules: DEFAULT_HORN_RULES,
    attachedFile: { fileName: 'ledger-q4.csv', bytes: ledgerCsv },
    onCommitVerifiedRun: () => ({ updatedFacts: [] }),
  });
  state = t2.nextState;

  // File 3: Contract PDF matching TOTAL 7850 USD, INVOICE 2026, VENDOR Mizan Craft Labs
  const contractPdf = createPdfDocument({
    title: 'Q4 Service Contract',
    sections: [{ heading: 'Terms', body: 'INVOICE: 2026\nTOTAL: 7850 USD\nVENDOR: Mizan Craft Labs' }],
  });
  const t3 = await processDialogueTurn({
    userInput: 'Inspect attached file: contract-q4.pdf',
    state,
    corpus: DEFAULT_LEXICON,
    proofCache: cache,
    facts: [],
    rules: DEFAULT_HORN_RULES,
    attachedFile: { fileName: 'contract-q4.pdf', bytes: contractPdf.bytes },
    onCommitVerifiedRun: () => ({ updatedFacts: [] }),
  });
  state = t3.nextState;

  // Proactive follow-up action should offer Cross-verify (3 files)
  assert.ok(
    t3.assistantMessage.suggestedActions?.some((a) => /Cross-verify/i.test(a.label)),
    'Should proactively suggest Cross-verify when 2+ distinct files are loaded'
  );

  // Direct pure-logic verification check
  const direct = await crossVerifyCraftArtifacts(state.craftWorkspace!);
  assert.equal(direct.report.verdict, 'CONFLICT_DETECTED');
  assert.equal(direct.report.comparedFiles.length, 3);
  const totalConflict = direct.report.discrepancies.find((d) => d.slot === 'total');
  assert.ok(totalConflict, 'Should detect numeric conflict on total');
  assert.equal(totalConflict.delta, 3600);
  assert.ok(direct.report.matches.some((m) => m.slot === 'invoice'), 'Should confirm invoice 2026 matches');

  // Natural-language cross-verification turn (zero slash commands!)
  const verifyTurn = await processDialogueTurn({
    userInput: 'Compare all uploaded files and flag any mismatch',
    state,
    corpus: DEFAULT_LEXICON,
    proofCache: cache,
    facts: [],
    rules: DEFAULT_HORN_RULES,
    onCommitVerifiedRun: () => ({ updatedFacts: [] }),
  });
  assert.equal(verifyTurn.assistantMessage.status, 'VERIFIED');
  assert.equal(verifyTurn.assistantMessage.craftCrossVerification?.verdict, 'CONFLICT_DETECTED');
  assert.match(verifyTurn.assistantMessage.text, /3,600 USD/);

  // CW-13: Auto-Reconcile & Patch rewrites the conflicting CSV ledger to 7850 USD and achieves CONSISTENT verdict
  const reconcileTurn = await processDialogueTurn({
    userInput: '/craft reconcile',
    state: verifyTurn.nextState,
    corpus: DEFAULT_LEXICON,
    proofCache: cache,
    facts: [],
    rules: DEFAULT_HORN_RULES,
    onCommitVerifiedRun: () => ({ updatedFacts: [] }),
  });
  assert.equal(reconcileTurn.assistantMessage.status, 'VERIFIED');
  assert.equal(reconcileTurn.assistantMessage.craftCrossVerification?.verdict, 'CONSISTENT');
  assert.equal(reconcileTurn.assistantMessage.craftCrossVerification?.discrepancies.length, 0);
  assert.match(reconcileTurn.assistantMessage.craftArtifact?.fileName ?? '', /ledger-q4-reconciled\.csv/);
});

test('CW-14: Grounding a PDF or SVG compiles propositional sentences into the live Arabic Datalog KB for multi-hop Horn-clause deduction', async () => {
  let state = createInitialDiscourseState();
  const cache = new ProofCache();
  const store = new VerifiedFactStore();

  // Create a real PDF document containing a propositional English sentence
  const pdf = createPdfDocument({
    title: 'Classroom Observation Log',
    sections: [
      {
        heading: 'Observation 1',
        body: 'The student wrote the lesson.\nTOTAL: 100 USD',
      },
    ],
  });

  // 1. Attach PDF
  const t1 = await processDialogueTurn({
    userInput: 'Inspect attached file: observation.pdf',
    state,
    corpus: DEFAULT_LEXICON,
    proofCache: cache,
    facts: store.getAll(),
    rules: DEFAULT_HORN_RULES,
    attachedFile: { fileName: 'observation.pdf', bytes: pdf.bytes },
    onCommitVerifiedRun: (run, prov) => {
      const c = store.commit(run, prov);
      return { committedFact: c.fact, duplicate: c.duplicate, updatedFacts: store.getAll() };
    },
  });
  state = t1.nextState;

  // 2. Ground PDF -> should extract both "TOTAL = 100 USD" claim AND commit "كَتَبَ الطَّالِبُ الدَّرْسَ" into VerifiedFactStore
  const t2 = await processDialogueTurn({
    userInput: '/craft ground',
    state,
    corpus: DEFAULT_LEXICON,
    proofCache: cache,
    facts: store.getAll(),
    rules: DEFAULT_HORN_RULES,
    onCommitVerifiedRun: (run, prov) => {
      const c = store.commit(run, prov);
      return { committedFact: c.fact, duplicate: c.duplicate, updatedFacts: store.getAll() };
    },
  });
  state = t2.nextState;
  assert.equal(t2.assistantMessage.status, 'VERIFIED');
  assert.ok(store.getAll().length >= 1, 'Should commit verified Arabic fact from PDF text into VerifiedFactStore');
  assert.match(t2.assistantMessage.text, /Arabic Datalog Knowledge Base Grounding/);

  // 3. Ask a deductive Horn-clause question ("Does the student know the lesson?" entailed by wrote -> knows)
  const t3 = await processDialogueTurn({
    userInput: 'Does the student know the lesson?',
    state,
    corpus: DEFAULT_LEXICON,
    proofCache: cache,
    facts: store.getAll(),
    rules: DEFAULT_HORN_RULES,
    onCommitVerifiedRun: (run, prov) => {
      const c = store.commit(run, prov);
      return { committedFact: c.fact, duplicate: c.duplicate, updatedFacts: store.getAll() };
    },
  });
  assert.equal(t3.assistantMessage.status, 'DEDUCED');
  assert.match(t3.assistantMessage.text, /Yes/i);
});

test('CW-15: Every MCP tool in CRAFT_TOOL_REGISTRY executes real engine logic with zero mocks and preserves RPC workspace state', async () => {
  const sandboxFetcher = async (code: string, input?: unknown) => runIsolatedJsSandbox(code, input);

  // 1. Verify zero unknown/unwired tools across the entire 25-tool registry
  for (const def of CRAFT_TOOL_REGISTRY) {
    const mcpName = toMcpToolName(def.name);
    const out = await executeMcpToolCall(mcpName, {}, createEmptyCraftWorkspace(), sandboxFetcher);
    assert.equal(out.structured.unknown, undefined, `MCP tool "${mcpName}" must be wired in executeMcpToolCall`);
    assert.ok(!/registered in the workspace session runtime/i.test(out.text), `Tool "${mcpName}" returned mock registration text`);
    assert.ok(!/registered and ready/i.test(out.text), `Tool "${mcpName}" returned mock ready text`);
  }

  // 2. Stateful round-trip across RPC serialization/hydration
  let ws = createEmptyCraftWorkspace();
  const rPhoto = await executeMcpToolCall('photo_create', { width: 140, height: 90, palette: 'cobalt' }, ws, sandboxFetcher);
  assert.equal(rPhoto.ok, true);
  assert.equal(rPhoto.artifact?.category, 'IMAGE');
  ws = hydrateCraftWorkspaceFromRpc(serializeCraftWorkspaceForRpc(rPhoto.nextWorkspace));
  assert.ok(ws.artifacts[0]?.rgbaCache, 'Stored PNG RGBA should hydrate cleanly after RPC round-trip');

  const rFilter = await executeMcpToolCall('photo_filter', { filter: 'invert' }, ws, sandboxFetcher);
  assert.equal(rFilter.ok, true);
  ws = rFilter.nextWorkspace;

  const rHist = await executeMcpToolCall('photo_histogram', {}, ws, sandboxFetcher);
  assert.equal(rHist.ok, true);
  assert.match(rHist.text, /Average luminance/i);

  const rSvg = await executeMcpToolCall('svg_parse', { colors: 5, maxNodes: 20, ocr: false }, ws, sandboxFetcher);
  assert.equal(rSvg.ok, true);
  assert.equal(rSvg.artifact?.category, 'VECTOR');
  ws = rSvg.nextWorkspace;

  const rEdit = await executeMcpToolCall('svg_edit', { op: 'recolor', color: '#D97706' }, ws, sandboxFetcher);
  assert.equal(rEdit.ok, true);
  assert.ok(rEdit.artifact?.svgScene?.paletteHex.includes('#D97706'));
  ws = rEdit.nextWorkspace;

  const rRaster = await executeMcpToolCall('svg_rasterize', { scale: 2 }, ws, sandboxFetcher);
  assert.equal(rRaster.ok, true);
  assert.equal(rRaster.artifact?.inspection.metadata.width, 280);
  ws = rRaster.nextWorkspace;

  const rChart = await executeMcpToolCall('vector_chart', { title: 'Audit', data: 'Alpha:15,Beta:45' }, ws, sandboxFetcher);
  assert.equal(rChart.ok, true);
  assert.equal(rChart.artifact?.category, 'VECTOR');
  ws = rChart.nextWorkspace;

  const rExec = await executeMcpToolCall('exec_js', { code: 'const xs = [2, 4, 6]; xs.reduce((a,b)=>a+b, 0);' }, ws, sandboxFetcher);
  assert.equal(rExec.ok, true);
  assert.equal(rExec.artifact?.execOutput?.resultPreview, '12');
  ws = rExec.nextWorkspace;

  const rPdf = await executeMcpToolCall('pdf_create', { title: 'MCP Real PDF', body: 'TOTAL: 900 USD' }, ws, sandboxFetcher);
  assert.equal(rPdf.ok, true);
  assert.equal(rPdf.artifact?.category, 'PDF');
  ws = rPdf.nextWorkspace;

  const rAudio = await executeMcpToolCall('audio_synthesize', { mode: 'sine', freq: 523, duration: 0.4 }, ws, sandboxFetcher);
  assert.equal(rAudio.ok, true);
  assert.equal(rAudio.artifact?.category, 'AUDIO');
  ws = rAudio.nextWorkspace;

  // CSV -> JSON grid_convert via MCP
  const csvAdded = await ingestFileIntoCraftWorkspace(
    ws,
    'metrics.csv',
    new TextEncoder().encode('item,amount\nCPU,100\nGPU,250\n'),
    'test'
  );
  ws = csvAdded.workspace;
  const rGrid = await executeMcpToolCall('grid_convert', { target: 'json' }, ws, sandboxFetcher);
  assert.equal(rGrid.ok, true);
  assert.equal(rGrid.artifact?.inspection.extension, 'json');
  ws = rGrid.nextWorkspace;

  // Ground + Zip packaging via MCP
  const rGround = await executeMcpToolCall('craft_ground', {}, ws, sandboxFetcher);
  assert.equal(rGround.ok, true);
  ws = rGround.nextWorkspace;

  const rZip = await executeMcpToolCall('doc_package_zip', {}, ws, sandboxFetcher);
  assert.equal(rZip.ok, true);
  assert.equal(rZip.artifact?.inspection.extension, 'zip');

  // Honest error handling when required inputs are absent
  const emptyChartMcp = await executeMcpToolCall('vector_chart', {}, createEmptyCraftWorkspace(), sandboxFetcher);
  assert.equal(emptyChartMcp.ok, false);
  const emptyFilterMcp = await executeMcpToolCall('photo_filter', { filter: 'sepia' }, createEmptyCraftWorkspace(), sandboxFetcher);
  assert.equal(emptyFilterMcp.ok, false);
  const recursiveMcp = await executeMcpToolCall('mcp_call', { name: 'photo_create' }, ws, sandboxFetcher);
  assert.equal(recursiveMcp.ok, false);
});





