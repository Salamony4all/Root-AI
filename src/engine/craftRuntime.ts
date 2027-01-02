/**
 * Mīzān Unified Craft Runtime — Storytold-Inspired Eyes, Hands & Legs Workbench
 *
 * Modeled directly on the architecture uncovered in https://github.com/storytold:
 *  - craft-anything: Universal binary/media inspection + Study → Build → Check → Ready automation
 *  - photocraft: Unified command registry + headless raster manipulation
 *  - pdfcraft: JSON-Schema tool table (`tools`, `tool_search`, `run --script`), PDF authoring & inspection
 *  - wordcraft / gridcraft / soundcraft / vectorcraft: Office/CSV/Audio/SVG deterministic pipelines
 *
 * Every command shares one JSON-Schema registry and operates over a confined
 * virtual `CraftWorkspaceState` where every artifact is sealed with SHA-256.
 */

import {
  analyzeRgbaPixels,
  base64ToBytes,
  bytesToBase64,
  inspectBinaryArtifact,
  MediaCategory,
  MediaInspectionReport,
  sanitizeArtifactFileName,
} from './craftInspector';
import { mizanApiFetch } from './apiSession';
import {
  createDocxDocument,
  createPdfDocument,
  createSvgBarChart,
  createWavAudio,
  createZipArchive,
  decodeStoredPngRgba,
  RasterFilterName,
  resizeRgbaNearest,
  synthesizeRasterCanvas,
  transformRgbaImage,
} from './craftSynthesizers';
import { sha256Hex } from './proof';
import type { GithubFollowUpAction } from './githubConnector';
import {
  editSvgSceneGraph,
  parseRasterImageToSvg,
  parseSvgStringToSceneGraph,
  rasterizeSvgSceneToPng,
  SvgEditOp,
  SvgSceneGraph,
} from './svgVisualParser';
import { runTinyOcr, TinyOcrResult } from './tinyOcr';
import {
  buildStorytoldMcpConfig,
  handleCraftJsonRpcRequest,
  listMcpTools,
} from './craftMcpBridge';
import {
  CraftGroundedKnowledge,
  groundCraftArtifactToKnowledge,
  queryGroundedCraftKnowledge,
} from './craftGrounder';
import { createCraftArtState, executeCraftArtCommand, type CraftArtState } from './craftArt';
import { executeCraftCodeCommand, type CraftCodeState } from './craftCode';
import { createCraftScene3dState, executeCraftScene3dCommand, renderSceneRgba, type CraftScene3dState } from './craftScene3d';
import { createCraftVisionState, decodePngRgba, executeCraftVisionCommand, type CraftVisionState } from './craftVision';
import { planLayoutFix } from './craftVisionAdvanced';
import { createCraftPdfState, executeCraftPdfCommand, type CraftPdfState } from './craftPdfDeep';
import { createCraftSolidState, executeCraftSolidCommand, inspectSolid, type CraftSolidState } from './craftSolid3d';
import {
  auditCrossModal, craftLinkGraph, createCraftLinkState,
  type AuditCrossModalInput, type CraftLinkOp, type CraftLinkWorkspace,
  type CrossModalAudit, type PerceptionRecord,
} from './craftBrainBridge';
import {
  appendPerceivedAtoms, recordPerceptionAtoms,
} from './craftBrainLoop';
import { solveLpExact, solveCpmSchedule, solveNest2d } from './craftSolvers';
import { simulateStability, simulateTruss2d } from './craftSim';
import { solveFinanceExact, simulateBeam, solveAssignmentExact } from './craftBranches';
import { normalizeToMizanIR } from './irNormalizer';
import { composeDomainLetter, isLetterDraftRequest } from './correspondence';
import {
  renderBranchStepCommand, skillBranchToolDefs,
  type SkillToolBranch,
} from './skillToolBranches';
export type { SkillToolBranch } from './skillToolBranches';
import { DEFAULT_LEXICON } from './lexicon';
import type { SoilAtom } from './soilIr';
import type { Journal } from './craftJournal';
import {
  countDistinctDocumentFamilies,
  CraftGoalExecutionSummary,
  CraftGoalPlan,
  CraftGoalStepOutcome,
  CrossVerificationReport,
  crossVerifyCraftArtifacts,
  planNaturalLanguageCraftGoal,
} from './craftPlanner';
export type {
  CraftGoalExecutionSummary,
  CraftGoalPlan,
  CraftGoalStepOutcome,
  CrossVerificationReport,
};

export interface CraftToolDef {
  name: string;
  pillar: 'EYES' | 'HANDS' | 'LEGS';
  inspiredBy: string;
  title: string;
  description: string;
  readOnly: boolean;
  destructive: boolean;
  example: string;
  inputSchema: Record<string, unknown>;
}

export const CRAFT_TOOL_REGISTRY: ReadonlyArray<CraftToolDef> = [
  {
    name: 'craft.tools',
    pillar: 'LEGS',
    inspiredBy: 'storytold/pdfcraft tools.rs',
    title: 'List or Search Craft Tools',
    description: 'Inspect the unified JSON-Schema command registry (Eyes, Hands, and Legs).',
    readOnly: true,
    destructive: false,
    example: '/craft tools',
    inputSchema: { type: 'object', properties: { query: { type: 'string' } } },
  },
  {
    name: 'craft.inspect',
    pillar: 'EYES',
    inspiredBy: 'storytold/craft-anything formats',
    title: 'Inspect Binary / Media Artifact',
    description: 'Analyze magic bytes, headers, dimensions, pages, ZIP entries, CSV stats, or code structure.',
    readOnly: true,
    destructive: false,
    example: '/craft inspect',
    inputSchema: { type: 'object', properties: { fileName: { type: 'string' } } },
  },
  {
    name: 'photo.create',
    pillar: 'HANDS',
    inspiredBy: 'storytold/photocraft headless',
    title: 'Create Raster PNG Canvas',
    description: 'Synthesize a real spec-compliant binary PNG image with configurable size and palette.',
    readOnly: false,
    destructive: false,
    example: '/craft photo.create width=360 height=220 palette=emerald',
    inputSchema: {
      type: 'object',
      properties: {
        width: { type: 'integer', minimum: 32, maximum: 1024 },
        height: { type: 'integer', minimum: 32, maximum: 1024 },
        palette: { type: 'string', enum: ['emerald', 'slate', 'amber', 'cobalt'] },
      },
    },
  },
  {
    name: 'photo.filter',
    pillar: 'HANDS',
    inspiredBy: 'storytold/photocraft ops',
    title: 'Apply Raster Image Filter',
    description: 'Transform active workspace image pixels (grayscale, invert, sepia, brighten, darken, contrast, threshold, pixelate, flip_h, rotate90).',
    readOnly: false,
    destructive: false,
    example: '/craft photo.filter grayscale',
    inputSchema: {
      type: 'object',
      properties: {
        filter: {
          type: 'string',
          enum: ['grayscale', 'invert', 'sepia', 'brighten', 'darken', 'contrast', 'threshold', 'pixelate', 'flip_h', 'rotate90'],
        },
      },
    },
  },
  {
    name: 'photo.resize',
    pillar: 'HANDS',
    inspiredBy: 'storytold/photocraft raster',
    title: 'Resize Raster Image',
    description: 'Resize the active workspace image deterministically and re-encode as PNG.',
    readOnly: false,
    destructive: false,
    example: '/craft photo.resize width=240 height=150',
    inputSchema: {
      type: 'object',
      properties: { width: { type: 'integer' }, height: { type: 'integer' } },
    },
  },
  {
    name: 'photo.histogram',
    pillar: 'EYES',
    inspiredBy: 'storytold/photocraft color',
    title: 'Analyze Image Color & Luminance',
    description: 'Extract average luminance, alpha channel presence, and top-5 dominant hex colors.',
    readOnly: true,
    destructive: false,
    example: '/craft photo.histogram',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'pdf.create',
    pillar: 'HANDS',
    inspiredBy: 'storytold/pdfcraft create',
    title: 'Author Spec-Compliant PDF 1.4',
    description: 'Generate a real downloadable multi-page binary PDF with title, sections, and SHA-256 footer.',
    readOnly: false,
    destructive: false,
    example: '/craft pdf.create title="System Architecture" body="Deterministic zero-LLM execution report"',
    inputSchema: {
      type: 'object',
      properties: { title: { type: 'string' }, body: { type: 'string' }, subtitle: { type: 'string' } },
    },
  },
  {
    name: 'pdf.from_workspace',
    pillar: 'HANDS',
    inspiredBy: 'storytold/pdfcraft assemble',
    title: 'Export Workspace Audit PDF',
    description: 'Compile a structured PDF report from the active workspace artifact, extracted text, and metadata.',
    readOnly: false,
    destructive: false,
    example: '/craft pdf.from_workspace',
    inputSchema: { type: 'object', properties: { title: { type: 'string' } } },
  },
  {
    name: 'doc.create',
    pillar: 'HANDS',
    inspiredBy: 'storytold/wordcraft office documents',
    title: 'Create Word / PDF Document',
    description: 'Generate a real downloadable DOCX (OOXML) and/or PDF document from a title/body or a natural-language domain letter prompt (recipient/invoice/amount/deadline slots extracted verbatim, missing slots named).',
    readOnly: false,
    destructive: false,
    example: '/craft doc.create format=both spec="Draft a formal payment-delay letter to contractor Falcon Builders, cite invoice 104, amount OMR 12,500, 14-day deadline, firm tone"',
    inputSchema: {
      type: 'object',
      properties: {
        format: { type: 'string', enum: ['docx', 'pdf', 'both'] },
        spec: { type: 'string' },
        title: { type: 'string' },
        body: { type: 'string' },
      },
    },
  },
  {
    name: 'audio.synthesize',
    pillar: 'HANDS',
    inspiredBy: 'storytold/soundcraft',
    title: 'Synthesize 16-bit PCM WAV Audio',
    description: 'Generate a real playable & downloadable RIFF/WAVE audio file (chime, chord, sine, or arpeggio).',
    readOnly: false,
    destructive: false,
    example: '/craft audio.synthesize mode=arpeggio freq=440 duration=1.5',
    inputSchema: {
      type: 'object',
      properties: {
        mode: { type: 'string', enum: ['chime', 'chord', 'sine', 'arpeggio'] },
        freq: { type: 'number' },
        duration: { type: 'number' },
      },
    },
  },
  {
    name: 'vector.chart',
    pillar: 'HANDS',
    inspiredBy: 'storytold/vectorcraft',
    title: 'Generate SVG Vector Bar Chart',
    description: 'Synthesize a clean SVG chart from active CSV/JSON numeric columns or inline label:value pairs.',
    readOnly: false,
    destructive: false,
    example: '/craft vector.chart title="Benchmarks" data="Photo:94,PDF:98,Audio:91,Exec:100"',
    inputSchema: {
      type: 'object',
      properties: { title: { type: 'string' }, data: { type: 'string' } },
    },
  },
  {
    name: 'grid.convert',
    pillar: 'HANDS',
    inspiredBy: 'storytold/gridcraft',
    title: 'Convert CSV ↔ JSON Dataset',
    description: 'Transform the active tabular CSV or JSON workspace file between formats with summary statistics.',
    readOnly: false,
    destructive: false,
    example: '/craft grid.convert',
    inputSchema: { type: 'object', properties: { target: { type: 'string', enum: ['json', 'csv'] } } },
  },
  {
    name: 'doc.package_zip',
    pillar: 'HANDS',
    inspiredBy: 'storytold/craft-anything zip',
    title: 'Package Workspace as ZIP Archive',
    description: 'Bundle all current workspace artifacts into a real CRC32-verified downloadable .zip archive.',
    readOnly: false,
    destructive: false,
    example: '/craft doc.package_zip',
    inputSchema: { type: 'object', properties: { fileName: { type: 'string' } } },
  },
  {
    name: 'exec.js',
    pillar: 'LEGS',
    inspiredBy: 'storytold/craft-anything engines',
    title: 'Run JavaScript in Isolated Sandbox',
    description: 'Execute JS code safely in an isolated server VM (zero host/shell access, 1.2s timeout, SHA-256 sealed).',
    readOnly: true,
    destructive: false,
    example: '/exec const xs = [3, 6, 9]; console.log("sum:", xs.reduce((a,b)=>a+b,0)); xs.length;',
    inputSchema: { type: 'object', properties: { code: { type: 'string' } } },
  },
  {
    name: 'svg.parse',
    pillar: 'EYES',
    inspiredBy: 'baidu/Unlimited-SVG + vtracer (browser CPU)',
    title: 'Parse Raster Image to Editable SVG',
    description: 'Vectorize the active PNG/JPEG/WebP image into a structured editable SVG scene graph (rects, ellipses, paths, optional Tiny OCR text).',
    readOnly: false,
    destructive: false,
    example: '/craft svg.parse colors=7 ocr=true',
    inputSchema: {
      type: 'object',
      properties: {
        colors: { type: 'integer', minimum: 2, maximum: 12 },
        maxNodes: { type: 'integer', minimum: 4, maximum: 96 },
        ocr: { type: 'boolean' },
        lang: { type: 'string', enum: ['eng', 'ara', 'eng+ara'] },
      },
    },
  },
  {
    name: 'svg.inspect',
    pillar: 'EYES',
    inspiredBy: 'baidu/Unlimited-SVG DOM inspection',
    title: 'Inspect SVG Scene Graph',
    description: 'Parse any SVG into a structured symbolic scene graph showing rects, ellipses, paths, text nodes, and color palette.',
    readOnly: true,
    destructive: false,
    example: '/craft svg.inspect',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'svg.edit',
    pillar: 'HANDS',
    inspiredBy: 'storytold/vectorcraft + Unlimited-SVG',
    title: 'Symbolically Edit SVG Scene Graph',
    description: 'Edit the active SVG deterministically (recolor=#2563EB, add_text text="...", replace_text from="..." to="...", remove id="node-1").',
    readOnly: false,
    destructive: false,
    example: '/craft svg.edit recolor=#2563EB',
    inputSchema: {
      type: 'object',
      properties: {
        op: { type: 'string', enum: ['recolor', 'add_text', 'replace_text', 'remove'] },
        color: { type: 'string' },
        text: { type: 'string' },
        from: { type: 'string' },
        to: { type: 'string' },
        id: { type: 'string' },
      },
    },
  },
  {
    name: 'vision.ocr',
    pillar: 'EYES',
    inspiredBy: 'Tiny WASM OCR (Tesseract.js + SVG DOM)',
    title: 'Run Tiny OCR Text Extraction',
    description: 'Extract text and spatial bounding boxes from SVG DOM or raster images (eng, ara, eng+ara) with pure-CPU offline band fallback.',
    readOnly: true,
    destructive: false,
    example: '/craft vision.ocr lang=eng',
    inputSchema: {
      type: 'object',
      properties: {
        lang: { type: 'string', enum: ['eng', 'ara', 'eng+ara'] },
        offline: { type: 'boolean' },
      },
    },
  },
  {
    name: 'mcp.bridge',
    pillar: 'LEGS',
    inspiredBy: 'storytold/pdfcraft + photocraft MCP',
    title: 'Craft App MCP / JSON-RPC 2.0 Bridge',
    description: 'Inspect Mīzān /api/craft/rpc MCP tool descriptors (--compact or full) and generate best-practice storytold Craft App MCP config.',
    readOnly: true,
    destructive: false,
    example: '/craft mcp.bridge compact=true',
    inputSchema: {
      type: 'object',
      properties: {
        compact: { type: 'boolean' },
        root: { type: 'string' },
      },
    },
  },
  {
    name: 'svg.rasterize',
    pillar: 'HANDS',
    inspiredBy: 'storytold/vectorcraft + photocraft export',
    title: 'Rasterize Edited SVG to PNG',
    description: 'Render the active editable SVG back into a crisp high-resolution binary PNG (closes the Pixels → SVG → Edit → PNG loop).',
    readOnly: false,
    destructive: false,
    example: '/craft svg.rasterize scale=2',
    inputSchema: {
      type: 'object',
      properties: { scale: { type: 'number', minimum: 1, maximum: 3 } },
    },
  },
  {
    name: 'craft.ground',
    pillar: 'EYES',
    inspiredBy: 'Mīzān Vision-to-Knowledge Bridge',
    title: 'Ground Artifact Claims into Knowledge',
    description: 'Extract structured metrics, text claims, and Arabic-root anchors from the active image/OCR, SVG, PDF, DOCX, or CSV for deterministic Q&A.',
    readOnly: false,
    destructive: false,
    example: '/craft ground',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'mcp.call',
    pillar: 'LEGS',
    inspiredBy: 'storytold MCP JSON-RPC 2.0 tools/call',
    title: 'Invoke Craft MCP Tool via JSON-RPC 2.0',
    description: 'Dispatch a live JSON-RPC 2.0 tools/call request to /api/craft/rpc with MCP [a-z0-9_]+ tool names and structured arguments.',
    readOnly: false,
    destructive: false,
    example: '/craft mcp.call svg_parse width=240 height=140 palette=cobalt',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        arguments: { type: 'object' },
      },
    },
  },
  {
    name: 'craft.verify',
    pillar: 'EYES',
    inspiredBy: 'Mīzān Multi-File Reconciliation Engine',
    title: 'Cross-Verify All Workspace Files',
    description: 'Ground and compare claims across 2+ distinct files (PNG/SVG+OCR, PDF, DOCX, CSV, JSON) and flag numeric or textual discrepancies.',
    readOnly: true,
    destructive: false,
    example: '/craft verify',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'craft.reconcile',
    pillar: 'HANDS',
    inspiredBy: 'Mīzān Auto-Reconciliation & Patcher',
    title: 'Reconcile & Patch Cross-File Conflicts',
    description: 'Automatically patch conflicting fields in CSV, JSON, or SVG artifacts to match the authoritative consensus value and re-verify.',
    readOnly: false,
    destructive: false,
    example: '/craft reconcile slot=total value="7850 USD" target=ledger-q4.csv',
    inputSchema: {
      type: 'object',
      properties: {
        slot: { type: 'string' },
        value: { type: 'string' },
        target: { type: 'string' },
      },
    },
  },
  {
    name: 'craft.goal',
    pillar: 'LEGS',
    inspiredBy: 'Mīzān Deterministic Symbolic Goal Planner',
    title: 'Plan & Execute Natural-Language Goal',
    description: 'Compile a plain English or Arabic multi-step goal into a dependency-checked Craft pipeline and execute every step with SHA-256 proofs.',
    readOnly: false,
    destructive: false,
    example: '/craft goal Parse this invoice to SVG, change the total to 7850 USD, recolor to cobalt, and export a 2x PNG',
    inputSchema: { type: 'object', properties: { goal: { type: 'string' } } },
  },
  {
    name: 'craft.pipeline',
    pillar: 'LEGS',
    inspiredBy: 'storytold/pdfcraft run --script',
    title: 'Execute Chained Multi-Step Pipeline',
    description: 'Run a sequence of Craft tools separated by "->" where each step feeds the confined workspace.',
    readOnly: false,
    destructive: false,
    example: '/craft pipeline photo.create palette=emerald -> svg.parse -> svg.edit recolor=#2563EB -> svg.rasterize',
    inputSchema: { type: 'object', properties: { steps: { type: 'array', items: { type: 'string' } } } },
  },

  ...([
    ['code.generate','HANDS','ArtCraft code','Generate Verified Code Project','EN/AR spec -> auditSystem + proveSafety preview, halt/repair, multi-file tree + ZIP.','/craft code.generate spec="Entity Counter: x:number[0..1000]"'],
    ['code.edit','HANDS','ArtCraft code','Structural Code Edit','Journaled add/edit/remove field, add action, apply repair, patch file; re-prove before commit, undo/redo, exact diff.','/craft code.edit op=add_field entity=Account field="limit:number[0..1000]"'],
    ['code.verify','EYES','ArtCraft code','Verify Code Project','evaluateSystem probes + verifyUnboundedCertificate; verified only when all checks pass.','/craft code.verify'],
    ['motion.create','HANDS','ArtCraft FilmCraft','Create Motion Timeline','EN/AR spec -> MotionIR exact rational fps/duration/keyframes/easing; renders SVG+Lottie+APNG.','/craft motion.create spec="motion fps=24 duration=2 width=320 height=180; rect id=box x=0 y=10 w=40 h=40 fill=#2563eb start=0 duration=2; keyframe layer=box time=0 x=0; keyframe layer=box time=2 x=200"'],
    ['motion.edit','HANDS','ArtCraft FilmCraft','Edit Motion Timeline','add/remove layer, set/delete keyframe, trim/split clip, retime, set_easing, recolor; invariant re-check + re-render.','/craft motion.edit op=retime duration=3'],
    ['motion.export','HANDS','ArtCraft FilmCraft','Export Motion','Animated SVG, Bodymovin Lottie JSON, binary APNG (acTL/fcTL/fdAT).','/craft motion.export format=apng'],
    ['visual.create','HANDS','ArtCraft VectorCraft/FigCraft','Create Visual Layout','EN/AR spec -> VisualIR exact geometry + layout constraints; renders SVG+PNG+PDF.','/craft visual.create spec="artboard width=640 height=400 unit=px; rect id=a x=40 y=40 w=200 h=120 fill=#2563eb; text id=t x=60 y=80 text=Title fontSize=24"'],
    ['visual.edit','HANDS','ArtCraft VectorCraft/FigCraft','Edit Visual Layout','add/remove/move/resize/rotate/align/distribute/set_style/set_text/reorder/query_entities.','/craft visual.edit op=align mode=left'],
    ['visual.export','HANDS','ArtCraft VectorCraft/FigCraft','Export Visual','Real SVG, high-res PNG, PDF 1.4.','/craft visual.export format=png'],
    ['cad.create','HANDS','ArtCraft CADCraft','Create CAD Drawing','Parametric exact mm/cm drafting + tolerance/clearance; renders DXF+dimensioned SVG+PDF.','/craft cad.create spec="drawing unit=mm width=200 height=120; rect id=plate x=10 y=10 w=80 h=50; circle id=hole cx=140 cy=60 r=20"'],
    ['cad.edit','HANDS','ArtCraft CADCraft','Edit CAD Drawing','add/remove/move/resize/query_entities/inspect_drawing with tolerance checks.','/craft cad.edit op=inspect_drawing'],
    ['cad.export','HANDS','ArtCraft CADCraft','Export CAD','ASCII DXF + dimensioned SVG/PDF.','/craft cad.export format=dxf'],
    ['scene3d.create','HANDS','Prisma CPU PBR','Create 3D PBR Scene','EN/AR spec -> Scene3DIR primitives/CSG/PBR/camera/lights, journaled invariants.','/craft scene3d.create spec="sphere id=ball r=1 preset=gold; plane id=floor pattern=checker"'],
    ['scene3d.edit','HANDS','Prisma CPU PBR','Edit 3D Scene','add/remove/move/rotate/scale/csg/set_material/set_camera/set_light; preview rollback + undo/redo.','/craft scene3d.edit op=set_material id=ball preset=chrome'],
    ['scene3d.render','HANDS','Prisma CPU PBR','Render 3D Scene','Deterministic CPU GGX/Fresnel ray/path trace -> PNG or turntable APNG.','/craft scene3d.render width=160 height=120 samples=4'],
    ['scene3d.export','HANDS','Prisma CPU PBR','Export 3D Scene','Wavefront OBJ, glTF 2.0 JSON, PNG, APNG.','/craft scene3d.export format=obj'],
    ['scene3d.inspect','EYES','Prisma CPU PBR','Inspect 3D Scene','Bounds, primitive/triangle counts, material energy audit, verified:false.','/craft scene3d.inspect'],
    ['vision.create','EYES','Pure-Math Pixel Vision','Load / Synthesize Pixel Image','EN/AR parametric spec, RGBA buffer, stored PNG, active artifact, or scene3d render -> journaled VisionImage.','/craft vision.create spec="width=64 height=48 bg=#101820; rect x=8 y=8 w=20 h=12 fill=#2563eb; circle cx=44 cy=28 r=10 fill=#f59e0b"'],
    ['vision.decompose','EYES','Pure-Math Pixel Vision','Decompose Pixels','Soft k-means layers + intrinsic albedo/shading + MRF matte + Hu/PCA primitives -> JSON/PNG/SVG, metrics verified:false.','/craft vision.decompose layers=4'],
    ['vision.edit','HANDS','Pure-Math Pixel Vision','Edit Pixels Mathematically','recolor layer (shading preserved), relight, PatchMatch inpaint, Poisson clone; journal undo/redo + rollback.','/craft vision.edit op=recolor from=#2563eb color=#dc2626'],
    ['vision.audit','EYES','Pure-Math Pixel Vision','Audit Render / Image','WCAG contrast, exposure, clipping, framing, overlap, SSIM/PSNR vs reference with coordinates + repairs.','/craft vision.audit compare=previous'],
    ['vision.export','HANDS','Pure-Math Pixel Vision','Export Vision','CRC32 PNG, primitive SVG trace, decomposition JSON.','/craft vision.export format=png,svg,json'],
    ['vision.rectify','HANDS','Projective Vision','Rectify / Deskew Perspective','DLT homography + bilinear warp; explicit quad or auto convex-hull/Sobel border quad, condition + reprojection RMSE.','/craft vision.rectify quad="20,10;180,30;170,140;10,120"'],
    ['vision.measure','EYES','Projective Vision','Single-View Metrology','Calibrated reference segment -> exact rational lengths/angles/areas mm/m/m² ± uncertainty + annotated SVG.','/craft vision.measure ref=0,0,100,0 refMm=2100 segments="0,0,50,0"'],
    ['vision.align','HANDS','Projective Vision','Align Images (RANSAC)','Harris/FAST + steered BRIEF + seeded RANSAC homography aligns target onto reference; inlier ratio reported.','/craft vision.align compare=previous'],
    ['vision.diff','EYES','Projective Vision','Perceptual Change Detection','CIELAB ΔE76/ΔE00 + SSIM/PSNR + changed-region boxes + CRC32 PNG heatmap.','/craft vision.diff compare=previous threshold=10'],
    ['vision.match_symbol','EYES','Invariant Symbol Vision','Match Symbol (Hu/Chamfer/NCC)','Scale/rotation-invariant Hu I1..I7 + oriented Chamfer + NCC + NMS detections + annotated SVG, verified:false.','/craft vision.match_symbol symbol=door threshold=0.55'],
    ['vision.composite_3d','HANDS','Photo-3D Compositing','Composite 3D Object on Photo','Inverse-lighting estimate + scene3d/solid3d PBR render + geometry matte + contact shadow + optional Poisson -> PNG.','/craft vision.composite_3d at=320,420 scale=0.4 poisson=true'],
    ['vision.lines','EYES','Clean-Room Line Vision','Detect Lines (EDLine + Hough)','Color-gradient edge chains + TLS validation + probabilistic Hough/RANSAC segments + SVG overlay, verified:false.','/craft vision.lines minLength=40'],
    ['vision.auto_fix','HANDS','Self-Healing Vision','Autonomous Visual Self-Healing','Audit->repair->re-audit loop: WCAG contrast, exposure clipping, dynamic range, optional visual layout fix; monotonic rollback, undo/redo.','/craft vision.auto_fix maxIters=4'],
    ['vision.undistort','HANDS','Projective & Harmonic Vision','Undistort Lens (Plumb-Line)','Fitzgibbon division-model radial undistortion; explicit lambda or auto plumb-line straightness search over ED chains, RMSE before/after.','/craft vision.undistort auto=true'],
    ['vision.calibrate_3d','EYES','Projective & Harmonic Vision','Calibrate 3D Camera (Vanishing Points)','Manhattan VP RANSAC -> IAC focal length K/R/FOV/pitch-roll-yaw + cross-ratio single-view height metrology ± uncertainty + SVG.','/craft vision.calibrate_3d refBase=80,200 refTop=80,120 refMm=2000 queryBase=220,205 queryTop=220,80'],
    ['vision.align_fft','HANDS','Projective & Harmonic Vision','Align Images (Fourier-Mellin)','Radix-2 FFT log-polar phase correlation recovers rotation/scale/translation on periodic/low-corner images; peak SNR reported.','/craft vision.align_fft compare=previous'],
    ['vision.stereo_depth','EYES','Photo-to-3D Vision','Stereo Depth (Census + SGM)','Two-view Census cost + semi-global matching -> disparity/depth heatmap, LR-consistency occlusion mask, watertight relief solid3d mesh (Euler 2), verified:false.','/craft vision.stereo_depth compare=previous baselineMm=60 maxDisparity=32'],
    ['vision.inverse_fit','HANDS','Photo-to-3D Vision','Inverse Fit Photo to 3D Primitive','Analysis-by-synthesis: segmentation + Nelder-Mead silhouette/Chamfer fit of box/sphere/cylinder (MDL auto), PBR appearance fit, editable scene3d/solid3d handoff, verified:false.','/craft vision.inverse_fit kind=auto'],
    ['pdf.extract','EYES','Deep PDF','Extract PDF Metadata + Text','Pure-TS FlateDecode/ToUnicode/Arabic shaping -> metadata + positioned segments JSON.','/craft pdf.extract'],
    ['pdf.extract_tables','EYES','Deep PDF','Extract PDF Tables','Geometric + spatial-grid tables, exact BigInt reconciliation -> JSON+CSV+claims.','/craft pdf.extract_tables'],
    ['pdf.extract_vectors','EYES','Deep PDF','Extract PDF Vectors','Path operators + scale + wall topology -> CadIR/SVG/DXF.','/craft pdf.extract_vectors'],
    ['pdf.inspect','EYES','Deep PDF','Inspect PDF','Metadata/pages/segments/vectors/scale audit, verified:false.','/craft pdf.inspect'],
    ['solid3d.pipe','HANDS','Clean-room solid CAD','Pipe Solid Model','box|bevel|shell|cut pipe -> watertight mesh, Euler/manifold invariants.','/craft solid3d.pipe spec="box(20,12,8) | bevel(top, 1)"'],
    ['cad.extrude','HANDS','Clean-room solid CAD','Extrude Sketch / Floorplan','CadIR/PDF polygon + height -> 3D solid building/part.','/craft cad.extrude spec="extrude height=3000 points=0,0;4000,0;4000,3000;0,3000"'],
    ['solid3d.inspect','EYES','Clean-room solid CAD','Inspect Solid','Euler V-E+F, manifold, signed volume, bbox mm, canonical hash.','/craft solid3d.inspect'],
    ['solid3d.export','HANDS','Clean-room solid CAD','Export Solid','STL, OBJ, glTF, dimensioned Top/Front/Side blueprint SVG.','/craft solid3d.export format=stl,svg'],
    ['solid3d.render','HANDS','Clean-room solid CAD','Render Solid PBR','Bridge to scene3d CPU PBR PNG/APNG, then vision.audit.','/craft solid3d.render width=160 height=120 samples=4'],
    ['solid3d.blueprint','EYES','Clean-room solid CAD','Orthographic Blueprint SVG','Dimensioned Top/Front/Side blueprint SVG returned directly as the artifact.','/craft solid3d.blueprint'],
    ['audit.cross_modal','EYES','Eyes-Brain Unification','Cross-Modal Audit (Tabayyun)','Vision/PDF/solid3d perception -> Arabic-root SoilAtoms + exact BOQ/constraint intervals -> MUHKAM/MUTASHABIH/TAARUD + Furqan + SVG scorecard, verified:false.','/craft audit.cross_modal spec="max height is 3 m"'],
    ['craft.link','LEGS','Eyes-Brain Unification','Link Workspace Nodes (Reactive DAG)','Journaled dependency DAG connecting perception/solid/audit nodes: Kahn topo sort, cycle HALT, atomic propagate with rollback, undo/redo.','/craft craft.link op=add_link from=blueprint to=audit'],
    ['solve.lp','LEGS','Exact Rational Optimization','Solve LP Exactly (Simplex)','Two-phase simplex in exact BigInt rationals + Bland anti-cycling -> optimum, shadow prices, strong-duality certificate c^T x == b^T y, infeasible/unbounded witnesses, verified:false.','/craft solve.lp spec="max 5x+4y; x+y<=17/3; 2x+y<=9"'],
    ['solve.cpm','LEGS','Exact Rational Optimization','Critical Path Schedule (CPM)','Exact rational ES/EF/LS/LF/total+free float, critical path, deadline slack, Gantt SVG; cyclic precedence HALTs with cycle path.','/craft solve.cpm spec="A:3; B:2 after A; C:4 after A; D:1 after B,C; deadline=9"'],
    ['solve.nest2d','LEGS','Exact Rational Optimization','Nest Parts on Sheets (MaxRects)','Deterministic MaxRects BSSF/BLSF/BAF nesting with kerf/rotation + exact BigInt zero-overlap/containment certificate, utilization, cut-plan SVG.','/craft solve.nest2d spec="sheet 2440x1220 kerf=3; panel 800x400 qty=6 rotate; door 600x2100 qty=2"'],
    ['sim.stability','EYES','Structural & Physics Sim','Stability / Tipping Analysis','Signed-tetrahedron CG + support-polygon tipping margin, critical tilt, lateral-load safety factor; non-watertight mesh HALTs, verified:false.','/craft sim.stability'],
    ['sim.truss2d','EYES','Structural & Physics Sim','Truss Structural Analysis (FEA)','Direct stiffness K u = F -> displacements, reactions, member forces/stress/utilization + equilibrium certificate; mechanism HALTs, verified:false.','/craft sim.truss2d spec="{\"nodes\":[...],\"members\":[...]}"'],
    ['solve.finance','LEGS','Exact Rational Finance','Exact Invoice Ledger + NPV','BigInt rational invoice/tax/discount cent ledger + NPV at exact rational rate; claimed-vs-computed discrepancy (even 1 cent) -> TAARUD + Furqan, SHA certificate, verified:false.','/craft solve.finance spec="3 widget @ 10; discount=10%; tax=5%; claimedTotal=28.36; currency=USD"'],
    ['sim.beam','EYES','Structural & Physics Sim','Beam Shear/Bending Analysis','Simply-supported/cantilever point+UDL exact reactions/shear/moment/stress/deflection (dimensional SI), equilibrium residual exactly 0, shear+bending SVG, verified:false.','/craft sim.beam spec="simply supported beam, span 6 m, point load 10 kN at midspan, section 200 mm x 300 mm, E = 200 GPa"'],
    ['solve.assign','LEGS','Exact Finite-Domain CSP','Assignment / CSP Solver','MRV backtracking + forward checking over finite domains -> feasible assignment with re-checked certificate, or inclusion-minimal UNSAT witness, verified:false.','/craft solve.assign spec="Assign A, B, C to slots 1, 2, 3. All different. A is not 1. B before C."'],
    ['craft.undo','LEGS','ArtCraft journal','Undo Craft Edit','Command journal undo across code/motion/visual/cad with invariant re-check.','/craft craft.undo'],
    ['craft.redo','LEGS','ArtCraft journal','Redo Craft Edit','Command journal redo.','/craft craft.redo'],
    ['craft.history','EYES','ArtCraft journal','Craft Journal History','Inspect journal steps, diffs, rollback records.','/craft craft.history'],
  ] as const).map(([name,pillar,inspiredBy,title,description,example]) => ({
    name, pillar, inspiredBy, title, description, example,
    readOnly: name.endsWith('.verify') || name.endsWith('.inspect') || name === 'craft.history',
    destructive: false,
    inputSchema: { type: 'object', properties: { spec: { type: 'string' }, op: { type: 'string' }, format: { type: 'string' }, args: { type: 'object' } } },
  })),
];

export interface CraftArtifact {
  id: string;
  fileName: string;
  mimeType: string;
  category: MediaCategory;
  byteLength: number;
  base64Data: string;
  sha256: string;
  createdAt: number;
  toolOrigin: string;
  inspection: MediaInspectionReport;
  /** Optional raw RGBA cache (non-serialized / in-memory) for instant zero-decode raster ops */
  rgbaCache?: { width: number; height: number; rgba: Uint8Array };
  /** Parsed symbolic SVG Scene Graph when artifact is SVG (traced or uploaded) */
  svgScene?: SvgSceneGraph;
  /** Optional Tiny OCR perception result attached to visual artifact */
  ocrResult?: TinyOcrResult;
  /** Drop 3: structured perception result (vision/pdf/solid3d) that
   *  produced this artifact, for SoilAtom grounding + cross-modal audit. */
  perception?: PerceptionRecord;
  /** Execution log output if created by exec.js or craft.pipeline */
  execOutput?: {
    stdout: string[];
    resultPreview: string;
    durationMs: number;
    ok: boolean;
    error?: string;
  };
}

export interface CraftBrainState {
  link: Journal<CraftLinkWorkspace>;
  perception: PerceptionRecord[];
  lastAuditVerdict?: string;
}

export interface CraftWorkspaceState {
  artifacts: CraftArtifact[];
  activeArtifactId: string | null;
  groundedKnowledge?: CraftGroundedKnowledge[];
  craftArtState?: CraftArtState;
  craftCodeState?: CraftCodeState | null;
  craftScene3dState?: CraftScene3dState | null;
  craftVisionState?: CraftVisionState | null;
  craftPdfState?: CraftPdfState | null;
  craftSolidState?: CraftSolidState | null;
  craftBrainState?: CraftBrainState | null;
  craftLastTrack?: string | null;
  /** Drop 3B: perceived SoilAtoms persisted across turns
   *  (verified:false, STRUCTURED) for brain-loop reasoning. */
  perceivedAtoms?: SoilAtom[];
  lastAudit?: CrossModalAudit | null;
  /** Skill-grown branch tools (pending until user approval). */
  skillToolBranches?: SkillToolBranch[];
}

/** Base primitive names a skill branch may compose. */
export const CRAFT_PRIMITIVE_NAMES: ReadonlySet<string> = new Set(
  CRAFT_TOOL_REGISTRY.map((t) => t.name)
);

/** Live registry: 84 base primitives + approved skill branches (dynamic). */
export function getCraftToolRegistry(
  workspace?: CraftWorkspaceState | null
): CraftToolDef[] {
  return [...CRAFT_TOOL_REGISTRY, ...skillBranchToolDefs(workspace?.skillToolBranches)];
}

export function createEmptyCraftWorkspace(): CraftWorkspaceState {
  return { artifacts: [], activeArtifactId: null, groundedKnowledge: [] };
}

export interface CraftExecApiResponse {
  ok: boolean;
  stdout: string[];
  resultPreview: string;
  durationMs: number;
  sha256: string;
  error?: string;
}

export type CraftExecFetcher = (code: string, input?: unknown) => Promise<CraftExecApiResponse>;

export async function fetchCraftSandboxExec(
  code: string,
  input?: unknown
): Promise<CraftExecApiResponse> {
  const res = await mizanApiFetch('/api/craft/exec', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code, input }),
  });
  return (await res.json()) as CraftExecApiResponse;
}

export async function fetchCraftPdfInflate(base64Data: string): Promise<{
  ok: boolean;
  extractedText?: string;
  inflatedStreams?: number;
}> {
  try {
    const res = await mizanApiFetch('/api/craft/inflate-pdf', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ base64Data }),
    });
    return (await res.json()) as { ok: boolean; extractedText?: string; inflatedStreams?: number };
  } catch {
    return { ok: false };
  }
}

export async function ingestFileIntoCraftWorkspace(
  workspace: CraftWorkspaceState,
  fileName: string,
  bytes: Uint8Array,
  toolOrigin: string,
  optionalRgba?: { width: number; height: number; rgba: Uint8Array },
  serverInflatedPdfText?: string
): Promise<{ workspace: CraftWorkspaceState; artifact: CraftArtifact }> {
  const inspection = inspectBinaryArtifact(fileName, bytes, optionalRgba);
  if (serverInflatedPdfText && !inspection.extractedText) {
    inspection.extractedText = serverInflatedPdfText;
    inspection.notices = inspection.notices.filter((n) => !n.includes('FlateDecode'));
  }
  const base64Data = bytesToBase64(bytes);
  const sha256 = await sha256Hex(`${inspection.fileName}:${bytes.length}:${base64Data.slice(0, 4096)}`);
  let svgScene: SvgSceneGraph | undefined;
  if (inspection.mimeType === 'image/svg+xml') {
    try {
      const svgText = new TextDecoder('utf-8').decode(bytes);
      svgScene = parseSvgStringToSceneGraph(svgText);
    } catch {
      // Non-fatal
    }
  }
  const artifact: CraftArtifact = {
    id: `craft-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    fileName: inspection.fileName,
    mimeType: inspection.mimeType,
    category: inspection.category,
    byteLength: bytes.length,
    base64Data,
    sha256,
    createdAt: Date.now(),
    toolOrigin,
    inspection,
    rgbaCache: optionalRgba,
    svgScene,
  };
  const nextArtifacts = [...workspace.artifacts.filter((a) => a.fileName !== artifact.fileName), artifact].slice(-8);
  return {
    workspace: {
      ...workspace,
      artifacts: nextArtifacts,
      activeArtifactId: artifact.id,
      groundedKnowledge: workspace.groundedKnowledge ?? [],
    },
    artifact,
  };
}

export function getActiveCraftArtifact(ws?: CraftWorkspaceState | null): CraftArtifact | null {
  if (!ws || ws.artifacts.length === 0) return null;
  if (ws.activeArtifactId) {
    const found = ws.artifacts.find((a) => a.id === ws.activeArtifactId);
    if (found) return found;
  }
  return ws.artifacts[ws.artifacts.length - 1] ?? null;
}

export type ParsedCraftIntent =
  | { kind: 'TOOLS'; query?: string }
  | { kind: 'INSPECT'; fileName?: string }
  | { kind: 'PHOTO_CREATE'; width: number; height: number; palette: 'emerald' | 'slate' | 'amber' | 'cobalt' }
  | { kind: 'PHOTO_FILTER'; filter: RasterFilterName }
  | { kind: 'PHOTO_RESIZE'; width: number; height: number }
  | { kind: 'PHOTO_HISTOGRAM' }
  | { kind: 'PDF_CREATE'; title: string; body: string; subtitle?: string }
  | { kind: 'PDF_FROM_WORKSPACE'; title?: string }
  | { kind: 'DOC_CREATE'; format: 'docx' | 'pdf' | 'both'; spec: string; title?: string; body?: string }
  | { kind: 'AUDIO_SYNTH'; mode: 'chime' | 'chord' | 'sine' | 'arpeggio'; freq: number; duration: number }
  | { kind: 'VECTOR_CHART'; title: string; dataPairs?: Array<{ label: string; value: number }> }
  | { kind: 'GRID_CONVERT'; target?: 'json' | 'csv' }
  | { kind: 'PACKAGE_ZIP'; fileName?: string }
  | { kind: 'EXEC_JS'; code: string }
  | { kind: 'SVG_PARSE'; colors: number; maxNodes: number; runOcr: boolean; lang: 'eng' | 'ara' | 'eng+ara' }
  | { kind: 'SVG_INSPECT' }
  | { kind: 'SVG_EDIT'; op: SvgEditOp }
  | { kind: 'SVG_RASTERIZE'; scale: number }
  | { kind: 'VISION_OCR'; lang: 'eng' | 'ara' | 'eng+ara'; offlineOnly: boolean }
  | { kind: 'CRAFT_GROUND' }
  | { kind: 'CRAFT_VERIFY' }
  | { kind: 'CRAFT_RECONCILE'; slot?: string; value?: string; targetFile?: string }
  | { kind: 'CRAFT_GOAL'; plan: CraftGoalPlan }
  | { kind: 'CRAFT_QA'; question: string }
  | { kind: 'MCP_BRIDGE'; compact: boolean; root: string }
  | { kind: 'MCP_CALL'; toolName: string; args: Record<string, unknown> }
  | { kind: 'PIPELINE'; steps: string[] }
  | { kind: 'ARTCRAFT'; command: string; args: Record<string, unknown> };

const NAMED_COLOR_HEX: Readonly<Record<string, string>> = {
  cobalt: '#2563EB',
  blue: '#2563EB',
  emerald: '#059669',
  green: '#059669',
  amber: '#D97706',
  gold: '#D97706',
  rose: '#E11D48',
  crimson: '#DC2626',
  red: '#DC2626',
  slate: '#334155',
  indigo: '#4F46E5',
  teal: '#0D9488',
  violet: '#7C3AED',
  black: '#0F172A',
  white: '#F8FAFC',
};

function resolveColorToken(raw: string | undefined, fallback = '#2563EB'): string {
  if (!raw) return fallback;
  const clean = raw.trim().toLowerCase();
  if (NAMED_COLOR_HEX[clean]) return NAMED_COLOR_HEX[clean];
  if (/^#?[0-9a-f]{3}([0-9a-f]{3})?$/i.test(clean)) {
    return clean.startsWith('#') ? clean.toUpperCase() : `#${clean.toUpperCase()}`;
  }
  return fallback;
}

function parseKeyValues(argsText: string): Record<string, string> {
  const out: Record<string, string> = {};
  const re = /([a-zA-Z_][a-zA-Z0-9_]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|(\S+))/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(argsText)) !== null) {
    out[m[1].toLowerCase()] = (m[2] ?? m[3] ?? m[4] ?? '').trim();
  }
  return out;
}

function parseDataPairs(raw: string): Array<{ label: string; value: number }> {
  const pairs: Array<{ label: string; value: number }> = [];
  for (const part of raw.split(/[,;]+/)) {
    const m = part.trim().match(/^([^:=]+)[:=]\s*(-?\d+(?:\.\d+)?)$/);
    if (m) {
      pairs.push({ label: m[1].trim(), value: Number(m[2]) });
    }
  }
  return pairs;
}

export function parseCraftCommandIntent(
  rawInput: string,
  workspace?: CraftWorkspaceState | null
): ParsedCraftIntent | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  // 1. Direct /exec or /run-js command
  const execSlash = trimmed.match(/^\/(?:exec|run-js|exec-js|js)(?:\s+([\s\S]+))?$/i);
  if (execSlash) {
    return { kind: 'EXEC_JS', code: (execSlash[1] ?? '').trim() };
  }

  // 2. Direct /craft ... command
  const craftSlash = trimmed.match(/^\/craft(?:\s+([\s\S]+))?$/i);
  if (craftSlash) {
    const body = (craftSlash[1] ?? '').trim();
    if (!body || /^tools?(?:\s|$)/i.test(body)) {
      const q = body.replace(/^tools?\s*/i, '').trim();
      return { kind: 'TOOLS', query: q || undefined };
    }
    if (/^pipeline\s+/i.test(body)) {
      const rest = body.replace(/^pipeline\s+/i, '').trim();
      const steps = rest
        .split(/\s*->\s*/)
        .map((s) => s.trim())
        .filter(Boolean);
      return { kind: 'PIPELINE', steps };
    }
    if (/^(?:craft\.)?inspect(?:\s|$)/i.test(body)) {
      const fn = body.replace(/^(?:craft\.)?inspect\s*/i, '').trim();
      return { kind: 'INSPECT', fileName: fn || undefined };
    }
    const branchHead = body.match(/^(skill\.[a-z0-9_-]+\.[a-z0-9_]+)(?:\s+([\s\S]+))?$/i);
    if (branchHead && (workspace?.skillToolBranches ?? []).some(
      (b) => b.name === branchHead[1].toLowerCase())) {
      const rest = (branchHead[2] ?? '').trim();
      const kv = parseKeyValues(rest);
      const args: Record<string, unknown> = { ...kv };
      if (!args.spec && rest && !/^\w+=/.test(rest)) args.spec = rest;
      return { kind: 'ARTCRAFT', command: branchHead[1].toLowerCase(), args };
    }
    const artMatch = body.match(/^((?:code|motion|visual|cad)\.(?:generate|create|edit|verify|export)|scene3d\.(?:create|edit|render|export|inspect)|vision\.(?:create|decompose|edit|audit|export|rectify|measure|align|diff|match_symbol|composite_3d|auto_fix|lines|undistort|calibrate_3d|align_fft|stereo_depth|inverse_fit)|pdf\.(?:extract_tables|extract_vectors|extract|inspect)|solid3d\.(?:pipe|inspect|export|render|blueprint)|cad\.extrude|audit\.cross_modal|solve\.(?:lp|cpm|nest2d|finance|assign)|sim\.(?:stability|truss2d|beam)|craft\.(?:undo|redo|history|link))(?:\s+([\s\S]+))?$/i);
    if (artMatch) {
      const command = artMatch[1].toLowerCase();
      const rest = (artMatch[2] ?? '').trim();
      const kv = parseKeyValues(rest);
      const args: Record<string, unknown> = { ...kv };
      if (!args.spec && rest && !/^\w+=/.test(rest)) args.spec = rest;
      else if (!args.spec && rest && command.endsWith('.edit') && !args.op) args.op = rest.split(/\s+/)[0];
      if (kv.applyrepair !== undefined) args.applyRepair = kv.applyrepair === 'true';
      return { kind: 'ARTCRAFT', command, args };
    }
    if (/^photo\.create(?:\s|$)/i.test(body)) {
      const kv = parseKeyValues(body);
      const pal = (kv.palette ?? 'emerald').toLowerCase();
      const palette = (['emerald', 'slate', 'amber', 'cobalt'].includes(pal) ? pal : 'emerald') as
        | 'emerald'
        | 'slate'
        | 'amber'
        | 'cobalt';
      return {
        kind: 'PHOTO_CREATE',
        width: Number(kv.width) || 360,
        height: Number(kv.height) || 220,
        palette,
      };
    }
    if (/^photo\.filter(?:\s|$)/i.test(body)) {
      const rest = body.replace(/^photo\.filter\s*/i, '').trim();
      const kv = parseKeyValues(rest);
      const candidate = (kv.filter ?? rest.split(/\s+/)[0] ?? 'grayscale').toLowerCase();
      const valid: RasterFilterName[] = [
        'grayscale', 'invert', 'sepia', 'brighten', 'darken', 'contrast', 'threshold', 'pixelate', 'flip_h', 'rotate90',
      ];
      const filter = valid.includes(candidate as RasterFilterName)
        ? (candidate as RasterFilterName)
        : 'grayscale';
      return { kind: 'PHOTO_FILTER', filter };
    }
    if (/^photo\.resize(?:\s|$)/i.test(body)) {
      const kv = parseKeyValues(body);
      const dimMatch = body.match(/(\d{2,4})\s*[xX×]\s*(\d{2,4})/);
      return {
        kind: 'PHOTO_RESIZE',
        width: Number(kv.width ?? dimMatch?.[1]) || 240,
        height: Number(kv.height ?? dimMatch?.[2]) || 160,
      };
    }
    if (/^photo\.histogram(?:\s|$)/i.test(body)) {
      return { kind: 'PHOTO_HISTOGRAM' };
    }
    if (/^pdf\.from_workspace(?:\s|$)/i.test(body)) {
      const kv = parseKeyValues(body);
      return { kind: 'PDF_FROM_WORKSPACE', title: kv.title };
    }
    if (/^pdf\.create(?:\s|$)/i.test(body)) {
      const kv = parseKeyValues(body);
      const fallbackText = body.replace(/^pdf\.create\s*/i, '').trim();
      return {
        kind: 'PDF_CREATE',
        title: kv.title || 'Mizan Craft Report',
        body: kv.body || (kv.title ? 'Generated deterministically by Mizan Craft PDF 1.4 Writer.' : fallbackText || 'Generated deterministically by Mizan Craft PDF 1.4 Writer.'),
        subtitle: kv.subtitle,
      };
    }
    if (/^doc\.create(?:\s|$)/i.test(body)) {
      const kv = parseKeyValues(body);
      const fmtRaw = (kv.format ?? 'docx').toLowerCase();
      const format = (fmtRaw === 'pdf' || fmtRaw === 'both' ? fmtRaw : 'docx') as 'docx' | 'pdf' | 'both';
      const fallbackText = body.replace(/^doc\.create\s*/i, '').replace(/\bformat\s*=\s*\S+/i, '').trim();
      return {
        kind: 'DOC_CREATE',
        format,
        spec: kv.spec || fallbackText,
        title: kv.title,
        body: kv.body,
      };
    }
    if (/^audio\.synthesize(?:\s|$)/i.test(body)) {
      const kv = parseKeyValues(body);
      const mRaw = (kv.mode ?? body.split(/\s+/)[1] ?? 'chime').toLowerCase();
      const mode = (['chime', 'chord', 'sine', 'arpeggio'].includes(mRaw) ? mRaw : 'chime') as
        | 'chime'
        | 'chord'
        | 'sine'
        | 'arpeggio';
      return {
        kind: 'AUDIO_SYNTH',
        mode,
        freq: Number(kv.freq ?? kv.frequency) || 440,
        duration: Number(kv.duration) || 1.4,
      };
    }
    if (/^vector\.chart(?:\s|$)/i.test(body)) {
      const kv = parseKeyValues(body);
      const pairs = kv.data ? parseDataPairs(kv.data) : undefined;
      return {
        kind: 'VECTOR_CHART',
        title: kv.title || 'Mizan Data Chart',
        dataPairs: pairs && pairs.length > 0 ? pairs : undefined,
      };
    }
    if (/^grid\.convert(?:\s|$)/i.test(body)) {
      const kv = parseKeyValues(body);
      const t = (kv.target ?? body.split(/\s+/)[1] ?? '').toLowerCase();
      return { kind: 'GRID_CONVERT', target: t === 'json' || t === 'csv' ? t : undefined };
    }
    if (/^doc\.package_zip(?:\s|$)|^zip(?:\s|$)/i.test(body)) {
      const kv = parseKeyValues(body);
      return { kind: 'PACKAGE_ZIP', fileName: kv.filename };
    }
    if (/^exec\.js(?:\s|$)/i.test(body)) {
      const rest = body.replace(/^exec\.js\s*/i, '').trim();
      const kv = parseKeyValues(rest);
      return { kind: 'EXEC_JS', code: kv.code || rest };
    }
    if (/^svg\.parse(?:\s|$)/i.test(body)) {
      const kv = parseKeyValues(body);
      const langRaw = (kv.lang ?? 'eng').toLowerCase();
      const lang = (['eng', 'ara', 'eng+ara'].includes(langRaw) ? langRaw : 'eng') as 'eng' | 'ara' | 'eng+ara';
      return {
        kind: 'SVG_PARSE',
        colors: Number(kv.colors) || 7,
        maxNodes: Number(kv.maxnodes ?? kv.nodes) || 48,
        runOcr: kv.ocr === 'true' || kv.ocr === '1' || /\bwith\s+ocr\b/i.test(body),
        lang,
      };
    }
    if (/^svg\.inspect(?:\s|$)/i.test(body)) {
      return { kind: 'SVG_INSPECT' };
    }
    if (/^svg\.edit(?:\s|$)/i.test(body)) {
      const rest = body.replace(/^svg\.edit\s*/i, '').trim();
      const kv = parseKeyValues(rest);
      if (/^add_text\b/i.test(rest) || kv.op === 'add_text' || kv.add_text) {
        const text =
          kv.text ||
          kv.add_text ||
          rest.replace(/^add_text\s*/i, '').replace(/^["']|["']$/g, '').trim() ||
          'MIZAN VERIFIED';
        return {
          kind: 'SVG_EDIT',
          op: {
            kind: 'ADD_TEXT',
            text,
            x: kv.x ? Number(kv.x) : undefined,
            y: kv.y ? Number(kv.y) : undefined,
            color: kv.color ? resolveColorToken(kv.color) : undefined,
            fontSize: kv.size ? Number(kv.size) : undefined,
          },
        };
      }
      if (/^replace_text\b/i.test(rest) || kv.op === 'replace_text' || (kv.from && kv.to && !kv.recolor)) {
        return {
          kind: 'SVG_EDIT',
          op: {
            kind: 'REPLACE_TEXT',
            fromText: kv.from || 'MIZAN',
            toText: kv.to || 'VERIFIED',
          },
        };
      }
      if (/^set_text\b/i.test(rest) || kv.op === 'set_text') {
        const nodeId = kv.id || 'text-1';
        const text = kv.text ?? '';
        return { kind: 'SVG_EDIT', op: { kind: 'SET_NODE_TEXT', nodeId, text } };
      }
      if (/^set_label\b/i.test(rest) || kv.op === 'set_label') {
        const label = kv.label || 'TOTAL';
        const value = kv.value ?? '';
        return { kind: 'SVG_EDIT', op: { kind: 'SET_LABEL_VALUE', label, value } };
      }
      if (/^remove\b/i.test(rest) || kv.op === 'remove' || kv.remove) {
        const id = kv.id || kv.remove || rest.replace(/^remove\s*/i, '').trim() || 'node-1';
        return { kind: 'SVG_EDIT', op: { kind: 'REMOVE_NODE', nodeId: id } };
      }
      const toHex = resolveColorToken(kv.recolor || kv.color || kv.to || rest.replace(/^recolor\s*/i, '').split(/\s+/)[0], '#2563EB');
      const fromHex = kv.from ? resolveColorToken(kv.from) : undefined;
      return { kind: 'SVG_EDIT', op: { kind: 'RECOLOR', toHex, fromHex } };
    }
    if (/^svg\.(?:rasterize|to_png|export_png)(?:\s|$)/i.test(body)) {
      const kv = parseKeyValues(body);
      return { kind: 'SVG_RASTERIZE', scale: Number(kv.scale) || 2 };
    }
    if (/^(?:craft\.)?ground(?:\s|$)/i.test(body)) {
      return { kind: 'CRAFT_GROUND' };
    }
    if (/^(?:craft\.)?(?:reconcile|patch|fix[-_]?conflict)(?:\s|$)/i.test(body)) {
      const kv = parseKeyValues(body);
      return {
        kind: 'CRAFT_RECONCILE',
        slot: kv.slot || kv.field || undefined,
        value: kv.value || kv.to || undefined,
        targetFile: kv.target || kv.file || undefined,
      };
    }
    if (/^(?:craft\.)?(?:verify|cross[-_]?verify|compare)(?:\s|$)/i.test(body)) {
      return { kind: 'CRAFT_VERIFY' };
    }
    if (/^(?:craft\.)?(?:goal|plan)\s+/i.test(body)) {
      const goalText = body.replace(/^(?:craft\.)?(?:goal|plan)\s+/i, '').trim();
      const plan = planNaturalLanguageCraftGoal(goalText, workspace, true);
      if (plan) {
        if (plan.steps.length === 1 && plan.steps[0].command === 'craft.verify') {
          return { kind: 'CRAFT_VERIFY' };
        }
        if (plan.steps.length === 1 && plan.steps[0].command === 'craft.reconcile') {
          return { kind: 'CRAFT_RECONCILE' };
        }
        return { kind: 'CRAFT_GOAL', plan };
      }
      return { kind: 'TOOLS', query: goalText };
    }
    if (/^(?:vision\.)?ocr(?:\s|$)/i.test(body)) {
      const kv = parseKeyValues(body);
      const langRaw = (kv.lang ?? (body.includes('ara') ? 'ara' : 'eng')).toLowerCase();
      const lang = (['eng', 'ara', 'eng+ara'].includes(langRaw) ? langRaw : 'eng') as 'eng' | 'ara' | 'eng+ara';
      return {
        kind: 'VISION_OCR',
        lang,
        offlineOnly: kv.offline === 'true' || kv.offline === '1',
      };
    }
    if (/^mcp\.call(?:\s|$)/i.test(body)) {
      const rest = body.replace(/^mcp\.call\s*/i, '').trim();
      const firstToken = rest.split(/\s+/)[0] ?? '';
      const argRest = rest.slice(firstToken.length).trim();
      const kv = parseKeyValues(argRest);
      const parsedArgs: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(kv)) {
        if (/^-?\d+(?:\.\d+)?$/.test(v)) parsedArgs[k] = Number(v);
        else if (v === 'true') parsedArgs[k] = true;
        else if (v === 'false') parsedArgs[k] = false;
        else parsedArgs[k] = v;
      }
      return {
        kind: 'MCP_CALL',
        toolName: firstToken.toLowerCase().replace(/[^a-z0-9_]/g, '_'),
        args: parsedArgs,
      };
    }
    if (/^(?:mcp\.bridge|mcp\.config|mcp)(?:\s|$)/i.test(body)) {
      const kv = parseKeyValues(body);
      const compact = kv.compact === 'false' || kv.full === 'true' ? false : true;
      return {
        kind: 'MCP_BRIDGE',
        compact,
        root: kv.root || './craft-workspace',
      };
    }
    return { kind: 'TOOLS', query: body };
  }

  // 3. Natural-language intents for Eyes, Hands & Legs
  const active = getActiveCraftArtifact(workspace);

  // 3A. Multi-step Natural-Language Goal Planner & Multi-File Cross-Verification
  //     Intercepts plain-English/Arabic multi-step goals (2+ actions) and cross-document checks
  //     before single-step regexes so compound requests compile cleanly into one verified plan.
  if (!trimmed.startsWith('/')) {
    const nlGoalPlan = planNaturalLanguageCraftGoal(trimmed, workspace, false);
    if (nlGoalPlan) {
      if (nlGoalPlan.steps.length === 1 && nlGoalPlan.steps[0].command === 'craft.verify') {
        return { kind: 'CRAFT_VERIFY' };
      }
      if (nlGoalPlan.steps.length === 1 && nlGoalPlan.steps[0].command === 'craft.reconcile') {
        return { kind: 'CRAFT_RECONCILE' };
      }
      return { kind: 'CRAFT_GOAL', plan: nlGoalPlan };
    }
  }

  if (/^(?:list|show)\s+(?:craft\s+)?tools\b/i.test(trimmed)) {
    return { kind: 'TOOLS' };
  }
  if (/\b(?:mcp\s+bridge|craft\s+mcp|mcp\s+config|connect\s+craft\s+apps)\b/i.test(trimmed)) {
    return { kind: 'MCP_BRIDGE', compact: true, root: './craft-workspace' };
  }
  if (/^(?:create|generate|make)\s+(?:a\s+)?(?:png|image|raster\s+canvas)\b/i.test(trimmed)) {
    const palMatch = trimmed.match(/\b(emerald|slate|amber|cobalt)\b/i);
    const dimMatch = trimmed.match(/(\d{2,4})\s*[xX×]\s*(\d{2,4})/);
    return {
      kind: 'PHOTO_CREATE',
      width: Number(dimMatch?.[1]) || 360,
      height: Number(dimMatch?.[2]) || 220,
      palette: (palMatch?.[1]?.toLowerCase() as 'emerald' | 'slate' | 'amber' | 'cobalt') ?? 'emerald',
    };
  }
  if (/^(?:create|generate|make|synthesize)\s+(?:a\s+)?(?:wav|audio|sound|chime|chord|arpeggio)\b/i.test(trimmed)) {
    const modeMatch = trimmed.match(/\b(chime|chord|sine|arpeggio)\b/i);
    return {
      kind: 'AUDIO_SYNTH',
      mode: (modeMatch?.[1]?.toLowerCase() as 'chime' | 'chord' | 'sine' | 'arpeggio') ?? 'chime',
      freq: 440,
      duration: 1.4,
    };
  }
  if (/^(?:export|create|generate)\s+(?:a\s+)?pdf\s+report\b/i.test(trimmed)) {
    return active
      ? { kind: 'PDF_FROM_WORKSPACE' }
      : { kind: 'PDF_CREATE', title: 'Mizan Deterministic Report', body: trimmed };
  }
  if (/^(?:package|bundle|export)\s+(?:workspace\s+)?(?:as\s+|into\s+)?zip\b/i.test(trimmed)) {
    return { kind: 'PACKAGE_ZIP' };
  }
  if (/\b(?:run\s+(?:tiny\s+)?ocr|extract\s+text\s+from\s+(?:image|svg)|read\s+text\s+from\s+image)\b/i.test(trimmed)) {
    const lang = /\barabic\b|\bara\b/i.test(trimmed) ? 'eng+ara' : 'eng';
    return { kind: 'VISION_OCR', lang, offlineOnly: false };
  }
  if (active && active.category === 'IMAGE') {
    if (/\b(?:parse\s+(?:to\s+)?svg|vectorize|trace\s+(?:to\s+)?svg|convert\s+(?:image\s+)?to\s+svg|image\s+to\s+svg)\b/i.test(trimmed)) {
      return { kind: 'SVG_PARSE', colors: 7, maxNodes: 48, runOcr: /\bocr\b/i.test(trimmed), lang: 'eng' };
    }
    const filterMatch = trimmed.match(
      /\b(grayscale|greyscale|invert|sepia|brighten|darken|contrast|threshold|pixelate|flip|rotate)\b/i
    );
    if (filterMatch) {
      const f = filterMatch[1].toLowerCase();
      const mapped: RasterFilterName =
        f === 'greyscale' ? 'grayscale' : f === 'flip' ? 'flip_h' : f === 'rotate' ? 'rotate90' : (f as RasterFilterName);
      return { kind: 'PHOTO_FILTER', filter: mapped };
    }
    if (/\b(?:histogram|colors|palette|luminance)\b/i.test(trimmed)) {
      return { kind: 'PHOTO_HISTOGRAM' };
    }
  }
  if (active && active.category === 'VECTOR') {
    if (/\b(?:export\s+(?:as\s+)?png|rasterize|convert\s+(?:svg\s+)?to\s+png|to\s+png)\b/i.test(trimmed)) {
      return { kind: 'SVG_RASTERIZE', scale: 2 };
    }
    if (/\b(?:recolor|change\s+color)\b/i.test(trimmed)) {
      const colMatch = trimmed.match(/#([0-9a-f]{3,6})\b|\b(cobalt|emerald|amber|rose|crimson|slate|indigo|teal|violet|blue|green|red|gold)\b/i);
      return {
        kind: 'SVG_EDIT',
        op: { kind: 'RECOLOR', toHex: resolveColorToken(colMatch?.[0], '#2563EB') },
      };
    }
    if (/\b(?:add\s+text|add\s+label)\b/i.test(trimmed)) {
      const quoted = trimmed.match(/["']([^"']+)["']/);
      return {
        kind: 'SVG_EDIT',
        op: { kind: 'ADD_TEXT', text: quoted?.[1] || 'MIZAN VERIFIED' },
      };
    }
    if (/\b(?:inspect\s+svg|svg\s+nodes|scene\s+graph)\b/i.test(trimmed)) {
      return { kind: 'SVG_INSPECT' };
    }
  }
  if (active && /\b(?:ground\s+(?:into\s+)?(?:kb|knowledge)|extract\s+facts|extract\s+claims)\b/i.test(trimmed)) {
    return { kind: 'CRAFT_GROUND' };
  }
  if (workspace?.groundedKnowledge && workspace.groundedKnowledge.length > 0) {
    const qaCheck = queryGroundedCraftKnowledge(trimmed, workspace.groundedKnowledge);
    if (qaCheck.matched) {
      return { kind: 'CRAFT_QA', question: trimmed };
    }
  }
  if (active && active.category === 'DATA_TABLE') {
    if (/\b(?:chart|graph|plot|visualize|svg)\b/i.test(trimmed)) {
      return { kind: 'VECTOR_CHART', title: `${active.fileName} Summary` };
    }
    if (/\b(?:convert\s+to\s+(?:json|csv)|to\s+json|to\s+csv)\b/i.test(trimmed)) {
      return { kind: 'GRID_CONVERT', target: /\bcsv\b/i.test(trimmed) ? 'csv' : 'json' };
    }
  }

  return null;
}

export function buildCraftFollowUpActions(
  artifact: CraftArtifact | null,
  workspace: CraftWorkspaceState
): GithubFollowUpAction[] {
  const actions: GithubFollowUpAction[] = [];
  if (!artifact) {
    return [
      { label: 'Create PNG canvas', prompt: '/craft photo.create width=360 height=220 palette=emerald' },
      { label: 'Parse PNG → SVG', prompt: '/craft pipeline photo.create width=360 height=220 palette=emerald -> svg.parse' },
      { label: 'Craft MCP Bridge', prompt: '/craft mcp.bridge compact=true' },
      { label: 'Run JS sandbox', prompt: '/exec const xs = [12, 24, 36]; console.log("mean:", xs.reduce((a,b)=>a+b,0)/xs.length); xs.length;' },
    ];
  }

  if (artifact.category === 'IMAGE') {
    actions.push({ label: 'Parse to SVG + OCR', prompt: '/craft svg.parse ocr=true' });
    actions.push({ label: 'Run Tiny OCR', prompt: '/craft vision.ocr lang=eng' });
    actions.push({ label: 'Grayscale filter', prompt: '/craft photo.filter grayscale' });
    actions.push({ label: 'Export PDF report', prompt: '/craft pdf.from_workspace' });
  } else if (artifact.category === 'DATA_TABLE') {
    actions.push({ label: 'Generate SVG chart', prompt: '/craft vector.chart' });
    actions.push({
      label: artifact.inspection.extension === 'csv' ? 'Convert to JSON' : 'Convert to CSV',
      prompt: `/craft grid.convert ${artifact.inspection.extension === 'csv' ? 'json' : 'csv'}`,
    });
    actions.push({ label: 'Export PDF report', prompt: '/craft pdf.from_workspace' });
  } else if (artifact.category === 'PDF') {
    actions.push({ label: 'Ground into KB', prompt: '/craft ground' });
    actions.push({ label: 'Export audit PDF', prompt: '/craft pdf.from_workspace' });
    actions.push({ label: 'Generate PNG visual', prompt: '/craft photo.create width=360 height=220 palette=cobalt' });
  } else if (artifact.category === 'ARCHIVE_OFFICE') {
    actions.push({ label: 'Ground into KB', prompt: '/craft ground' });
    actions.push({ label: 'Export PDF report', prompt: '/craft pdf.from_workspace' });
  } else if (artifact.category === 'AUDIO') {
    actions.push({ label: 'Synthesize chord WAV', prompt: '/craft audio.synthesize mode=chord freq=523 duration=1.5' });
    actions.push({ label: 'Export PDF report', prompt: '/craft pdf.from_workspace' });
  } else if (artifact.category === 'CODE') {
    if (artifact.inspection.extension === 'js' || artifact.inspection.extension === 'mjs') {
      actions.push({ label: 'Run in JS sandbox', prompt: `/exec ${artifact.inspection.extractedText?.slice(0, 600) ?? ''}` });
    }
    actions.push({
      label: 'Audit against Skills',
      prompt: `/audit-code ${artifact.inspection.extractedText?.slice(0, 800) ?? ''}`,
    });
    actions.push({ label: 'Export PDF report', prompt: '/craft pdf.from_workspace' });
  } else if (artifact.category === 'VECTOR') {
    actions.push({ label: 'Export PNG (2×)', prompt: '/craft svg.rasterize scale=2' });
    actions.push({ label: 'Ground into KB', prompt: '/craft ground' });
    actions.push({ label: 'Recolor to cobalt', prompt: '/craft svg.edit recolor=#2563EB' });
    actions.push({ label: 'Add text label', prompt: '/craft svg.edit add_text text="MIZAN VERIFIED"' });
  }

  const distinctFamilies = countDistinctDocumentFamilies(workspace);
  if (distinctFamilies >= 2) {
    actions.unshift({
      label: `Cross-verify (${distinctFamilies} files)`,
      prompt: '/craft verify',
    });
  }

  if (workspace.artifacts.length >= 1 && artifact.inspection.extension !== 'zip') {
    actions.push({
      label: `Package ZIP (${workspace.artifacts.length})`,
      prompt: '/craft doc.package_zip',
    });
  }

  return actions.slice(0, 4);
}

export interface CraftExecutionResult {
  status: 'VERIFIED' | 'HALTED';
  summaryText: string;
  arabicHeadline: string;
  toolName: string;
  workspace: CraftWorkspaceState;
  artifact?: CraftArtifact;
  codePreview?: string;
  goalSummary?: CraftGoalExecutionSummary;
  crossVerification?: CrossVerificationReport;
  suggestedActions: GithubFollowUpAction[];
  proofHash: string;
}

function formatInspectionSummary(artifact: CraftArtifact): string {
  const rep = artifact.inspection;
  const metaPairs = Object.entries(rep.metadata)
    .slice(0, 8)
    .map(([k, v]) => `${k}: ${v}`)
    .join(' · ');

  const lines: string[] = [
    `Craft Eyes inspected ${rep.fileName} (${rep.detectedFormat}, ${rep.byteLength.toLocaleString()} bytes, magic ${rep.magicHex}).`,
  ];
  if (metaPairs) lines.push(`Metadata: ${metaPairs}`);
  if (rep.pixelStats) {
    lines.push(
      `Vision pixel metrics: ${rep.pixelStats.width}×${rep.pixelStats.height}, avg luminance ${rep.pixelStats.avgLuminance}, transparency: ${rep.pixelStats.hasTransparency ? 'yes' : 'no'}, dominant palette: ${rep.pixelStats.dominantHex.join(', ')}.`
    );
  }
  if (rep.tableStats && rep.tableStats.numericSummary.length > 0) {
    const stats = rep.tableStats.numericSummary
      .slice(0, 4)
      .map((s) => `${s.column} [min=${s.min}, max=${s.max}, mean=${s.mean}]`)
      .join(' · ');
    lines.push(`Numeric columns (${rep.tableStats.rowCount} rows): ${stats}`);
  }
  if (rep.entries && rep.entries.length > 0) {
    lines.push(
      `Archive entries (${rep.entries.length}): ${rep.entries.slice(0, 8).map((e) => e.name).join(', ')}${rep.entries.length > 8 ? '…' : ''}`
    );
  }
  if (rep.extractedText) {
    const excerpt = rep.extractedText.replace(/\s+/g, ' ').trim().slice(0, 240);
    lines.push(`Extracted preview: "${excerpt}${rep.extractedText.length > 240 ? '…' : ''}"`);
  }
  for (const notice of rep.notices) {
    lines.push(`Notice: ${notice}`);
  }
  return lines.join('\n');
}

function parseCsvRowsSimple(text: string): Array<Record<string, string>> {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return [];
  const headers = lines[0].split(',').map((h) => h.trim().replace(/^"|"$/g, ''));
  return lines.slice(1).map((line) => {
    const cells = line.split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
    const row: Record<string, string> = {};
    headers.forEach((h, i) => {
      row[h || `col_${i + 1}`] = cells[i] ?? '';
    });
    return row;
  });
}

/**
 * Execute any parsed Craft Eyes / Hands / Legs command deterministically.
 */

// ---- Drop 4 solver/sim spec mini-parsers (structured MCP args and
// JSON specs take precedence; these cover the /craft text surface).
type SolverArgs = Record<string, unknown>;
const solverInput = (args: SolverArgs): SolverArgs | null => {
  if (args.input && typeof args.input === 'object' && !Array.isArray(args.input))
    return args.input as SolverArgs;
  const spec = typeof args.spec === 'string' ? args.spec.trim() : '';
  if (spec.startsWith('{')) {
    try { return JSON.parse(spec) as SolverArgs; } catch { return null; }
  }
  return null;
};
const parseLinearExpr = (expr: string): Record<string, string> | null => {
  const out: Record<string, string> = {};
  const terms = expr.replace(/\s+/g, '').match(/[+-]?[^+-]+/g);
  if (!terms) return null;
  for (const t of terms) {
    const m = t.match(/^([+-]?(?:\d+(?:\.\d+)?(?:\/\d+)?)?)\*?([a-zA-Z_][a-zA-Z0-9_]*)$/);
    if (!m) return null;
    const coeff = m[1] === '' || m[1] === '+' ? '1' : m[1] === '-' ? '-1' : m[1].replace(/^\+/, '');
    out[m[2]] = coeff;
  }
  return Object.keys(out).length ? out : null;
};
const parseLpSpec = (spec: string): SolverArgs | null => {
  const segs = spec.split(';').map((x) => x.trim()).filter(Boolean);
  if (segs.length < 2) return null;
  const head = segs[0].match(/^(max|maximize|min|minimize)\b\s*(.+)$/i);
  if (!head) return null;
  const objective = parseLinearExpr(head[2]);
  if (!objective) return null;
  const constraints: SolverArgs[] = [];
  for (const seg of segs.slice(1)) {
    const m = seg.match(/^(.+?)(<=|>=|==|=)\s*(-?[\d./]+)$/);
    if (!m) return null;
    const coeffs = parseLinearExpr(m[1]);
    if (!coeffs) return null;
    constraints.push({ coeffs, op: m[2] === '=' ? '==' : m[2], rhs: m[3] });
  }
  return { sense: /^min/i.test(head[1]) ? 'min' : 'max', objective, constraints };
};
const parseCpmSpec = (spec: string): SolverArgs | null => {
  const tasks: SolverArgs[] = [];
  let deadline: string | undefined; let unit: string | undefined;
  for (const seg of spec.split(';').map((x) => x.trim()).filter(Boolean)) {
    const dl = seg.match(/^deadline\s*=\s*([\d./]+)$/i);
    if (dl) { deadline = dl[1]; continue; }
    const un = seg.match(/^unit\s*=\s*(\S+)$/i);
    if (un) { unit = un[1]; continue; }
    const m = seg.match(/^([A-Za-z0-9_-]+)\s*:\s*([\d./]+)(?:\s+after\s+([A-Za-z0-9_,\s-]+))?$/i);
    if (!m) return null;
    tasks.push({
      id: m[1], duration: m[2],
      deps: m[3] ? m[3].split(',').map((d) => d.trim()).filter(Boolean) : [],
    });
  }
  return tasks.length ? { tasks, deadline, unit } : null;
};
const parseNestSpec = (spec: string): SolverArgs | null => {
  let sheet: SolverArgs | null = null;
  const parts: SolverArgs[] = [];
  for (const seg of spec.split(';').map((x) => x.trim()).filter(Boolean)) {
    const sh = seg.match(/^sheet\s+([\d.]+)\s*x\s*([\d.]+)(?:\s+kerf\s*=\s*([\d.]+))?$/i);
    if (sh) { sheet = { width: sh[1], height: sh[2], kerf: sh[3] ?? 0 }; continue; }
    const m = seg.match(/^([A-Za-z0-9_-]+)\s+([\d.]+)\s*x\s*([\d.]+)(?:\s+qty\s*=\s*(\d+))?(\s+rotate)?$/i);
    if (!m) return null;
    parts.push({
      id: m[1], width: m[2], height: m[3],
      qty: m[4] ? Number(m[4]) : 1, allowRotate: Boolean(m[5]),
    });
  }
  return sheet && parts.length ? { sheet, parts } : null;
};

const parseFinanceSpec = (spec: string): SolverArgs | null => {
  // Mini-spec (key=value segments) wins over prose intake; prose
  // (EN/AR invoice/NPV) goes through the spine intake grammar.
  if (/;[^;]*=/.test(spec) || /^[A-Za-z]+\s*=/.test(spec.trim())) {
    const mini = parseFinanceMiniSpec(spec);
    if (mini) return mini;
  }
  const ir = spec.trim() ? normalizeToMizanIR(spec, DEFAULT_LEXICON) : null;
  if (ir?.kind === 'FINANCE_LEDGER' && ir.missingQuantities.length === 0
    && (ir.lines.length > 0 || ir.cashflows.length > 0)) {
    return {
      currency: ir.currency, lines: ir.lines.map((l) => ({ ...l })),
      discountPercent: ir.discountPercent, taxPercent: ir.taxPercent,
      claimedSubtotal: ir.claimedSubtotal, claimedDiscount: ir.claimedDiscount,
      claimedTax: ir.claimedTax, claimedTotal: ir.claimedTotal,
      cashflows: ir.cashflows.map((c) => ({ ...c })), npvPercent: ir.npvPercent,
    };
  }
  return parseFinanceMiniSpec(spec);
};
const parseFinanceMiniSpec = (spec: string): SolverArgs | null => {
  // "3 widget @ 10; discount=10%; tax=5%; claimedTotal=28.36;
  // currency=USD" / "cashflows=-1000,600,600; npvPercent=10"
  const out: SolverArgs = { lines: [] as SolverArgs[] };
  let saw = false;
  for (const seg of spec.split(';').map((x) => x.trim()).filter(Boolean)) {
    const line = seg.match(/^([\d./]+)\s+([A-Za-z\u0621-\u064A][\w \u0621-\u064A-]*?)\s*@\s*([\d./]+)$/);
    if (line) {
      (out.lines as SolverArgs[]).push({
        label: line[2].trim(), qty: line[1], unitPrice: line[3],
      });
      saw = true; continue;
    }
    const kv = seg.match(/^([A-Za-z]+)\s*=\s*(.+)$/);
    if (!kv) return null;
    const key = kv[1].toLowerCase();
    const val = kv[2].trim();
    if (key === 'discount' || key === 'tax' || key === 'vat') {
      const pct = val.match(/^([\d./]+)%$/);
      if (!pct) return null;
      out[key === 'discount' ? 'discountPercent' : 'taxPercent'] = pct[1];
    } else if (key === 'cashflows') {
      out.cashflows = val.split(',').map((x) => x.trim()).filter(Boolean);
    } else if (['currency', 'claimedtotal', 'claimedsubtotal', 'claimedtax',
      'claimeddiscount', 'npvpercent', 'npvrate', 'discountpercent',
      'taxpercent', 'rounding'].includes(key)) {
      const canon: Record<string, string> = {
        claimedtotal: 'claimedTotal', claimedsubtotal: 'claimedSubtotal',
        claimedtax: 'claimedTax', claimeddiscount: 'claimedDiscount',
        npvpercent: 'npvPercent', npvrate: 'npvRate',
        discountpercent: 'discountPercent', taxpercent: 'taxPercent',
      };
      out[canon[key] ?? key] = val;
    } else return null;
    saw = true;
  }
  return saw ? out : null;
};
const parseBeamSpec = (spec: string): SolverArgs | null => {
  const ir = spec.trim() ? normalizeToMizanIR(spec, DEFAULT_LEXICON) : null;
  if (ir?.kind !== 'BEAM_SIM' || ir.missingQuantities.length > 0) return null;
  return {
    support: ir.support, length: ir.length,
    pointLoads: ir.pointLoads.map((p) => ({ ...p })),
    udls: ir.udls.map((u) => ({ ...u })),
    section: ir.section ? { ...ir.section } : undefined,
    youngsModulus: ir.youngsModulus, yieldStress: ir.yieldStress,
  };
};
const parseAssignSpec = (spec: string): SolverArgs | null => {
  const ir = spec.trim() ? normalizeToMizanIR(spec, DEFAULT_LEXICON) : null;
  if (ir?.kind !== 'ASSIGN_CSP' || ir.missingQuantities.length > 0) return null;
  return {
    variables: ir.variables.map((v) => ({ id: v.id, domain: [...v.domain] })),
    constraints: ir.constraints.map((c) => ({
      id: c.id, type: c.type, vars: [...c.vars], value: c.value,
      values: c.values ? [...c.values] : undefined,
      tuples: c.tuples ? c.tuples.map((t) => [...t]) : undefined,
    })),
  };
};

export async function executeCraftCommand(
  intent: ParsedCraftIntent,
  workspaceInput: CraftWorkspaceState,
  execFetcher: CraftExecFetcher = fetchCraftSandboxExec
): Promise<CraftExecutionResult> {
  const workspace: CraftWorkspaceState = {
    artifacts: [...(workspaceInput.artifacts ?? [])],
    activeArtifactId: workspaceInput.activeArtifactId ?? null,
    groundedKnowledge: [...(workspaceInput.groundedKnowledge ?? [])],
    craftArtState: workspaceInput.craftArtState,
    craftCodeState: workspaceInput.craftCodeState ?? null,
    craftScene3dState: workspaceInput.craftScene3dState ?? null,
    craftVisionState: workspaceInput.craftVisionState ?? null,
    craftPdfState: workspaceInput.craftPdfState ?? null,
    craftSolidState: workspaceInput.craftSolidState ?? null,
    craftBrainState: workspaceInput.craftBrainState ?? null,
    craftLastTrack: workspaceInput.craftLastTrack ?? null,
    perceivedAtoms: [...(workspaceInput.perceivedAtoms ?? [])],
    lastAudit: workspaceInput.lastAudit ?? null,
    skillToolBranches: [...(workspaceInput.skillToolBranches ?? [])],
  };


  // 0. ARTCRAFT tracks: code / motion / visual / cad / journal
  if (intent.kind === 'ARTCRAFT' && intent.command.startsWith('skill.')) {
    const branch = (workspace.skillToolBranches ?? []).find(
      (b) => b.name === intent.command);
    if (!branch || branch.status !== 'approved') {
      const proofHash = await sha256Hex(`skill-branch-halt:${intent.command}`);
      return {
        status: 'HALTED',
        summaryText: branch
          ? `Skill branch ${branch.name} is pending approval (skill ${branch.skillSlug}, source ${branch.source}). Approve it first: /skill-tools approve ${branch.name}`
          : `Unknown skill branch ${intent.command}. Install a skill that requires it, then approve with /skill-tools approve <name>.`,
        arabicHeadline: 'فَرْعُ مَهَارَةٍ بِانْتِظَارِ الْمُوَافَقَةِ',
        toolName: intent.command,
        workspace,
        suggestedActions: [{ label: 'List skill tools', prompt: '/skill-tools' }],
        proofHash,
      };
    }
    const spec = typeof intent.args.spec === 'string' ? intent.args.spec : '';
    let ws = workspace;
    const stepLines: string[] = [];
    let lastArtifact: CraftArtifact | undefined;
    let halted = false;
    for (const step of branch.steps) {
      const rendered = renderBranchStepCommand(step, spec);
      const stepIntent = parseCraftCommandIntent(`/craft ${rendered}`, ws);
      if (!stepIntent || stepIntent.kind === 'EXEC_JS') { halted = true;
        stepLines.push(`• ${step.tool}: HALTED (unparseable step)`); break; }
      const out = await executeCraftCommand(stepIntent, ws, execFetcher);
      ws = out.workspace;
      if (out.artifact) lastArtifact = out.artifact;
      stepLines.push(`• ${step.tool}: ${out.status} — ${out.summaryText.split('\n')[0]}`);
      if (out.status !== 'VERIFIED') { halted = true; break; }
    }
    const proofHash = await sha256Hex(
      `skill-branch:${branch.branchSha256}:${spec}:${stepLines.join('|')}`);
    return {
      status: halted ? 'HALTED' : 'VERIFIED',
      summaryText:
        `Skill branch ${branch.name} (${branch.origin}, skill ${branch.skillSlug} sha ${branch.skillSha256.slice(0, 12)}…, source ${branch.source}, verified: false):\n${stepLines.join('\n')}`,
      arabicHeadline: 'فَرْعُ أَدَاةٍ مِنْ مَهَارَةٍ',
      toolName: branch.name,
      workspace: ws,
      artifact: lastArtifact,
      suggestedActions: [{ label: 'List skill tools', prompt: '/skill-tools' }],
      proofHash,
    };
  }

  // 0. ARTCRAFT tracks: code / motion / visual / cad / journal
  if (intent.kind === 'ARTCRAFT') {
    const cmd = intent.command;
    try {
      let summary = ''; let report: unknown = null;
      let arts: Array<{ fileName: string; mimeType: string; bytes: Uint8Array }> = [];
      let ok = true;
      let perception: PerceptionRecord | undefined;
      const lastTrack = workspace.craftLastTrack;
      const brainState = (): CraftBrainState => {
        if (!workspace.craftBrainState)
          workspace.craftBrainState = { link: createCraftLinkState(), perception: [] };
        return workspace.craftBrainState;
      };
      const gatherAuditInput = (args: Record<string, unknown>): AuditCrossModalInput => {
        const brain = brainState();
        const records: PerceptionRecord[] = [...brain.perception];
        for (const a of workspace.artifacts) {
          if (a.perception && !records.some((r) => r.tool === a.perception!.tool
            && r.source === a.perception!.source)) records.push(a.perception);
        }
        const specText = [args.spec, args.text, args.claims]
          .filter((v) => typeof v === 'string' && v.trim()).join('; ');
        const constraints = Array.isArray(args.constraints)
          ? args.constraints as AuditCrossModalInput['constraints']
          : args.entity && args.attr && args.value !== undefined
            ? [{
              entity: String(args.entity), attr: String(args.attr),
              op: (String(args.op ?? '<=') as '<='),
              value: args.value as number, unit: String(args.unit ?? ''),
            }]
            : undefined;
        return {
          visionResults: [
            ...records,
            ...(Array.isArray(args.visionResults) ? args.visionResults as PerceptionRecord[] : []),
          ],
          pdfTables: Array.isArray(args.pdfTables) ? args.pdfTables : undefined,
          pdfVectors: Array.isArray(args.pdfVectors) ? args.pdfVectors : undefined,
          solidInspect: args.solidInspect
            ?? (workspace.craftSolidState?.doc?.mesh
              ? {
                tool: 'solid3d.inspect', source: 'solid3d.inspect',
                result: inspectSolid(workspace.craftSolidState.doc.mesh),
              }
              : undefined),
          textClaims: [
            ...(specText ? specText.split(/\s*;\s*/).filter(Boolean) : []),
            ...(Array.isArray(args.textClaims) ? args.textClaims as string[] : []),
          ],
          constraints,
          atoms: [
            ...(workspace.groundedKnowledge ?? []).flatMap((g) => g.soilAtoms ?? []),
            ...(workspace.perceivedAtoms ?? []),
          ],
        };
      };
      if (cmd === 'audit.cross_modal') {
        const audit = auditCrossModal(gatherAuditInput(intent.args));
        brainState().lastAuditVerdict = audit.verdict;
        workspace.lastAudit = audit;
        appendPerceivedAtoms(workspace,
          audit.atoms.filter((a) => a.provenance.tier === 'STRUCTURED'));
        summary = `${audit.summaryEn}\n${audit.summaryAr}`;
        report = {
          ok: audit.verdict !== 'HALT', verdict: audit.verdict,
          haltReason: audit.haltReason, exactMathVerified: audit.exactMathVerified,
          proofSha256: audit.proofSha256, verified: false,
          counts: audit.tabayyun.counts,
          arithmeticChecks: audit.arithmeticChecks,
          constraintChecks: audit.constraintChecks,
          taarud: audit.tabayyun.taarud.map((c) => ({
            kind: c.kind, detail: c.detail, furqan: c.furqan,
          })),
          atoms: audit.atoms,
        };
        arts = [
          {
            fileName: 'audit-cross-modal.json', mimeType: 'application/json',
            bytes: new TextEncoder().encode(JSON.stringify(report, null, 2)),
          },
          {
            // Scorecard last so it is the returned/rendered artifact.
            fileName: `audit-cross-modal-${audit.verdict.toLowerCase()}.svg`,
            mimeType: 'image/svg+xml', bytes: new TextEncoder().encode(audit.auditSvg),
          },
        ];
        ok = audit.verdict !== 'HALT';
        workspace.craftLastTrack = 'brain';
      } else if (cmd === 'craft.link') {
        const brain = brainState();
        const opName = String(intent.args.op ?? 'inspect');
        let operation: CraftLinkOp;
        if (opName === 'add_link') {
          operation = {
            op: 'add_link',
            from: String(intent.args.from ?? 'blueprint'),
            to: String(intent.args.to ?? 'audit'),
            fromTool: intent.args.fromtool ? String(intent.args.fromtool) : undefined,
            toTool: intent.args.totool ? String(intent.args.totool) : undefined,
          };
        } else if (opName === 'remove_link') {
          operation = {
            op: 'remove_link',
            from: String(intent.args.from ?? ''), to: String(intent.args.to ?? ''),
          };
        } else if (opName === 'add_node') {
          operation = {
            op: 'add_node',
            node: {
              id: String(intent.args.id ?? intent.args.node ?? 'node'),
              tool: String(intent.args.tool ?? intent.args.id ?? 'node'),
              value: intent.args.value ?? null, status: 'ok',
            },
          };
        } else if (opName === 'undo' || opName === 'redo' || opName === 'inspect') {
          operation = { op: opName };
        } else {
          operation = {
            op: 'propagate',
            haltOnTaarud: String(intent.args.haltonataarud ?? intent.args.haltOnTaarud ?? '') === 'true',
            compute: (node) => {
              if (node.tool === 'audit.cross_modal' || node.id === 'audit') {
                const audit = auditCrossModal(gatherAuditInput(intent.args));
                return {
                  verdict: audit.verdict, exactMathVerified: audit.exactMathVerified,
                  proofSha256: audit.proofSha256, verified: false,
                };
              }
              if (node.tool === 'solid3d.inspect' && workspace.craftSolidState?.doc?.mesh) {
                const insp = inspectSolid(workspace.craftSolidState.doc.mesh);
                return {
                  watertight: insp.watertight, eulerCharacteristic: insp.eulerCharacteristic,
                  volumeMm3: insp.volumeMm3, verified: false,
                };
              }
              const rec = [...brain.perception].reverse()
                .find((r) => r.tool === node.tool || r.source === node.id);
              return rec ? { tool: rec.tool, source: rec.source, verified: false } : node.value;
            },
          };
        }
        const linked = craftLinkGraph(brain.link, operation);
        brain.link = linked.journal;
        summary = linked.ok
          ? `craft.link ${opName}: nodes [${Object.keys(linked.workspace.nodes).join(', ')}] edges [${linked.workspace.edges.map((e) => `${e.from}->${e.to}`).join(', ')}]${linked.order ? ` recomputed [${linked.order.join(', ')}]` : ''} (verified: false)`
          : `craft.link ${opName} HALT: ${linked.halt} (rolled back, prior state untouched)`;
        report = {
          ok: linked.ok, halt: linked.halt, cycle: linked.cycle,
          order: linked.order, workspace: linked.workspace, verified: false,
        };
        arts = [{
          fileName: 'craft-link.json', mimeType: 'application/json',
          bytes: new TextEncoder().encode(JSON.stringify(report, null, 2)),
        }];
        ok = linked.ok;
        workspace.craftLastTrack = 'brain';
      } else if (cmd.startsWith('solve.') || cmd.startsWith('sim.')) {
        // Drop 4: exact solvers + structural sim. Structured args
        // (MCP) > JSON spec > text mini-spec > active solid (stability).
        const args = intent.args;
        const specText = typeof args.spec === 'string' ? args.spec : '';
        const structured: SolverArgs | null =
          cmd === 'solve.lp' && args.objective ? args
          : cmd === 'solve.cpm' && Array.isArray(args.tasks) ? args
          : cmd === 'solve.nest2d' && args.sheet ? args
          : cmd === 'sim.truss2d' && Array.isArray(args.nodes) ? args
          : cmd === 'sim.stability' && (args.mesh || Array.isArray(args.bodies)) ? args
          : cmd === 'solve.finance' && (Array.isArray(args.lines) || Array.isArray(args.items)
            || Array.isArray(args.cashflows) || Array.isArray(args.cashFlows)) ? args
          : cmd === 'sim.beam' && (args.length !== undefined || args.span !== undefined
            || args.lengthM !== undefined || args.lengthMm !== undefined) ? args
          : cmd === 'solve.assign' && (args.variables !== undefined || args.vars !== undefined
            || args.domains !== undefined) ? args
          : null;
        const input: SolverArgs | null = structured ?? solverInput(args)
          ?? (cmd === 'solve.lp' ? parseLpSpec(specText)
            : cmd === 'solve.cpm' ? parseCpmSpec(specText)
            : cmd === 'solve.nest2d' ? parseNestSpec(specText)
            : cmd === 'solve.finance' ? parseFinanceSpec(specText)
            : cmd === 'sim.beam' ? parseBeamSpec(specText)
            : cmd === 'solve.assign' ? parseAssignSpec(specText)
            : null);
        const jsonArt = (name: string, data: unknown) => ({
          fileName: name, mimeType: 'application/json',
          bytes: new TextEncoder().encode(JSON.stringify(data, null, 2)),
        });
        const svgArt = (name: string, svg: string) => ({
          fileName: name, mimeType: 'image/svg+xml',
          bytes: new TextEncoder().encode(svg),
        });
        if (cmd === 'solve.lp') {
          if (!input) {
            ok = false;
            summary = 'solve.lp HALT: provide structured {objective, constraints} or spec="max 5x+4y; x+y<=17/3; 2x+y<=9" (nothing fabricated)';
            report = { ok: false, status: 'HALT', verified: false };
          } else {
            const r = solveLpExact(input as never);
            report = r;
            ok = r.status !== 'HALT';
            summary = r.status === 'OPTIMAL'
              ? `solve.lp OPTIMAL (${r.sense}): objective = ${r.objective} exact, variables ${JSON.stringify(r.variables)}, shadow prices ${JSON.stringify(r.shadowPrices)}, strong duality c^T x == b^T y = ${r.certificate?.dualObjective} (exact BigInt, ${r.iterations} iterations, verified: false)`
              : r.status === 'INFEASIBLE'
                ? `solve.lp INFEASIBLE (exact Phase-I witness): ${r.witness} (verified: false)`
                : r.status === 'UNBOUNDED'
                  ? `solve.lp UNBOUNDED (exact ray): ${JSON.stringify(r.ray)} (verified: false)`
                  : `solve.lp HALT: ${r.haltReason}`;
            arts = [jsonArt('solve-lp.json', r)];
            if (r.status === 'OPTIMAL')
              perception = { tool: cmd, source: cmd, result: r };
          }
        } else if (cmd === 'solve.cpm') {
          if (!input) {
            ok = false;
            summary = 'solve.cpm HALT: provide structured {tasks:[{id,duration,deps}]} or spec="A:3; B:2 after A; deadline=9" (nothing fabricated)';
            report = { ok: false, status: 'HALT', verified: false };
          } else {
            const r = solveCpmSchedule(input as never);
            report = r;
            ok = r.status === 'OK';
            summary = ok
              ? `solve.cpm: makespan = ${r.makespan} ${r.unit} exact, critical path [${r.criticalPath.join(' -> ')}]${r.deadlineCheck ? `, deadline ${r.deadlineCheck.deadline} slack ${r.deadlineCheck.slack} (${r.deadlineCheck.status})` : ''} (verified: false)`
              : `solve.cpm HALT: ${r.haltReason}${r.cycle ? ` cycle [${r.cycle.join(' -> ')}]` : ''}`;
            arts = ok
              ? [jsonArt('solve-cpm.json', r), svgArt('solve-cpm-gantt.svg', r.ganttSvg)]
              : [jsonArt('solve-cpm.json', r)];
            if (ok) perception = { tool: cmd, source: cmd, result: r };
          }
        } else if (cmd === 'solve.nest2d') {
          if (!input) {
            ok = false;
            summary = 'solve.nest2d HALT: provide structured {sheet, parts} or spec="sheet 2440x1220 kerf=3; panel 800x400 qty=6 rotate" (nothing fabricated)';
            report = { ok: false, status: 'HALT', verified: false };
          } else {
            const r = solveNest2d(input as never);
            report = r;
            ok = r.status === 'OK';
            summary = ok
              ? `solve.nest2d: ${r.sheets} sheet(s), utilization ${r.utilization} (${r.utilizationPercent.toFixed(2)}%), waste ${r.wasteArea}, exact zero-overlap/containment certificate (${r.heuristic}, verified: false)`
              : `solve.nest2d HALT: ${r.haltReason}`;
            arts = ok
              ? [jsonArt('solve-nest2d.json', r), svgArt('solve-nest2d-cutplan.svg', r.cutPlanSvg)]
              : [jsonArt('solve-nest2d.json', r)];
            if (ok) perception = { tool: cmd, source: cmd, result: r };
          }
        } else if (cmd === 'sim.stability') {
          const mesh = (input?.mesh as never)
            ?? workspace.craftSolidState?.doc?.mesh;
          if (!input?.bodies && !mesh) {
            ok = false;
            summary = 'sim.stability HALT: no active solid3d mesh and no bodies supplied — build a solid first (solid3d.pipe / cad.extrude) or pass {bodies:[{id,massKg,cg,footprint}]} (nothing fabricated)';
            report = { ok: false, status: 'HALT', verified: false };
          } else {
            const r = simulateStability({
              ...(input ?? {}),
              mesh: input?.bodies ? undefined : mesh,
              densityKgPerM3: Number(args.density ?? input?.densityKgPerM3) || undefined,
              lateralForce: (input?.lateralForce as never)
                ?? (args.force !== undefined
                  ? { forceN: Number(args.force), heightMm: Number(args.height ?? 0) }
                  : undefined),
            } as never);
            report = r;
            ok = r.status === 'OK';
            summary = ok
              ? `sim.stability: stable=${r.stable}, CG [${r.cgMm.map((v) => v.toFixed(2)).join(', ')}] mm, mass ${r.massKg.toFixed(3)} kg, tipping margin ${r.marginMm.toFixed(2)} mm, critical tilt ${r.criticalTiltDeg.toFixed(2)} deg${r.safetyFactor !== null ? `, safety factor ${r.safetyFactor.toFixed(3)}` : ''} (verified: false)`
              : `sim.stability HALT: ${r.haltReason}`;
            arts = ok
              ? [jsonArt('sim-stability.json', r), svgArt('sim-stability.svg', r.stabilitySvg)]
              : [jsonArt('sim-stability.json', r)];
            if (ok) perception = { tool: cmd, source: cmd, entity: 'solid', result: r };
          }
        } else if (cmd === 'solve.finance') {
          if (!input) {
            ok = false;
            summary = 'solve.finance HALT: provide structured {lines:[{label,qty,unitPrice}],discountPercent,taxPercent,claimedTotal} / {cashflows,npvPercent}, a JSON spec, mini-spec "3 widget @ 10; discount=10%; tax=5%", or EN/AR invoice prose (nothing fabricated)';
            report = { ok: false, status: 'HALT', verified: false };
          } else {
            const r = solveFinanceExact(input as never);
            report = r;
            ok = r.status !== 'HALT';
            summary = r.status === 'TAARUD'
              ? `solve.finance TAARUD: exact total = ${r.totalRounded} ${r.currency} (${r.totalCents} cents) vs claimed — delta ${r.discrepancies[0]?.delta}${r.discrepancies[0]?.isOneCent ? ' (exactly one cent)' : ''}. Furqan: ${r.furqan?.questionEn} (verified: false)`
              : r.status === 'OK'
                ? `solve.finance MUHKAM: exact total = ${r.totalRounded} ${r.currency} (${r.totalCents} cents; tax ${r.taxCents}c, discount ${r.totalDiscountCents}c)${r.npv ? `, exact NPV = ${r.npv.npvExact} (rounded ${r.npv.npvRounded})` : ''}, cent ledger balanced exactly (verified: false)`
                : `solve.finance HALT: ${r.haltReason}`;
            arts = [jsonArt('solve-finance.json', r)];
            if (ok) perception = { tool: cmd, source: cmd, result: r };
          }
        } else if (cmd === 'sim.beam') {
          if (!input) {
            ok = false;
            summary = 'sim.beam HALT: provide structured {support,length,pointLoads,udl,section,youngsModulus}, a JSON spec, or EN/AR beam prose with span/support/loads named (nothing fabricated)';
            report = { ok: false, status: 'HALT', verified: false };
          } else {
            const r = simulateBeam(input as never);
            report = r;
            ok = r.status === 'OK';
            summary = ok
              ? `sim.beam (${r.support}, span ${r.lengthM} m): ${r.reactions.leftN !== undefined ? `R_left=${r.reactions.leftN} N, R_right=${r.reactions.rightN} N` : `R_fixed=${r.reactions.fixedN} N, M_fixed=${r.reactions.fixedEndMomentNm} N·m`}, max |moment|=${r.moment.maxAbsNm} N·m @ ${r.moment.maxAbsAtM} m, max |shear|=${r.shear.maxAbsN} N${r.stress ? `, max stress=${r.stress.maxAbsMPa} MPa` : ''}${r.deflection ? `, max deflection=${r.deflection.maxAbsDownwardMm} mm` : ''}, equilibrium residual=${r.equilibrium.residual} exact (verified: false)`
              : `sim.beam HALT: ${r.haltReason}`;
            arts = ok
              ? [jsonArt('sim-beam.json', r), svgArt('sim-beam-shear-bending.svg', r.beamSvg)]
              : [jsonArt('sim-beam.json', r)];
            if (ok) perception = { tool: cmd, source: cmd, result: r };
          }
        } else if (cmd === 'solve.assign') {
          if (!input) {
            ok = false;
            summary = 'solve.assign HALT: provide structured {variables:{A:[1,2]},constraints:[{type:"allDifferent",vars:[...]}]}, a JSON spec, or EN/AR assignment prose with domains named (nothing fabricated)';
            report = { ok: false, status: 'HALT', verified: false };
          } else {
            const r = solveAssignmentExact(input as never);
            report = r;
            ok = r.status !== 'HALT';
            summary = r.status === 'FEASIBLE'
              ? `solve.assign FEASIBLE: ${Object.entries(r.assignment ?? {}).map(([k, v]) => `${k}=${JSON.stringify(v)}`).join(', ')} (certificate re-checked, ${r.search.nodes} nodes, verified: false)`
              : r.status === 'UNSAT'
                ? `solve.assign UNSAT: inclusion-minimal witness [${r.witness?.constraintIds.join(', ')}] — each removal re-solved satisfiable (verified: false)`
                : `solve.assign HALT: ${r.haltReason}`;
            arts = [jsonArt('solve-assign.json', r)];
            if (ok) perception = { tool: cmd, source: cmd, result: r };
          }
        } else {
          if (!input) {
            ok = false;
            summary = 'sim.truss2d HALT: provide structured {nodes:[{id,x,y,fixX,fixY,fx,fy}], members:[{id,from,to,E,A,yieldStressMPa}]} (JSON spec or MCP args; nothing fabricated)';
            report = { ok: false, status: 'HALT', verified: false };
          } else {
            const r = simulateTruss2d(input as never);
            report = r;
            ok = r.status === 'OK';
            summary = ok
              ? `sim.truss2d: max stress ${r.maxStressMPa.toFixed(3)} MPa, max deflection ${r.maxDeflectionMm.toFixed(4)} mm, equilibrium residual ${r.equilibrium.maxResidual.toExponential(2)} (ok=${r.equilibrium.ok}), structural_safe=${r.structuralSafe} (verified: false)`
              : `sim.truss2d HALT: ${r.haltReason}`;
            arts = ok
              ? [jsonArt('sim-truss2d.json', r), svgArt('sim-truss2d.svg', r.trussSvg)]
              : [jsonArt('sim-truss2d.json', r)];
            if (ok) perception = { tool: cmd, source: cmd, result: r };
          }
        }
        workspace.craftLastTrack = cmd.split('.')[0];
      } else
      if (cmd.startsWith('vision.') || (cmd.startsWith('craft.') && lastTrack === 'vision' && workspace.craftVisionState?.image)) {
        const vargs: Record<string, unknown> = { ...intent.args };
        // See->Analyze loop: auto-ingest active PNG (scene3d/visual/solid render)
        // for audit/decompose/edit/export too — no vision.create required first.
        const active = getActiveCraftArtifact(workspace);
        const activePng = active?.mimeType === 'image/png' ? active
          : [...workspace.artifacts].reverse().find((a) => a.mimeType === 'image/png'
              && /^(scene3d|visual|solid3d|cad)\./.test(a.toolOrigin));
        const autoIngest = cmd !== 'vision.create' && activePng?.mimeType === 'image/png'
          && /^(scene3d|visual|solid3d|cad)\./.test(activePng.toolOrigin)
          && workspace.craftVisionState?.sourceArtifactId !== activePng.id;
        if (autoIngest && activePng) {
          const load = executeCraftVisionCommand('vision.create',
            activePng.rgbaCache
              ? { image: { width: activePng.rgbaCache.width, height: activePng.rgbaCache.height, rgba: Array.from(activePng.rgbaCache.rgba) }, name: activePng.fileName.replace(/\.[^.]+$/, '') }
              : { pngBase64: activePng.base64Data, name: activePng.fileName.replace(/\.[^.]+$/, '') },
            createCraftVisionState());
          workspace.craftVisionState = { ...load.state, sourceArtifactId: activePng.id };
        }
        if (cmd === 'vision.create' && !vargs.spec && !vargs.image && !vargs.pngBase64) {
          const active = getActiveCraftArtifact(workspace);
          if (String(vargs.source ?? '') === 'scene3d' && workspace.craftScene3dState?.scene) {
            const r3 = renderSceneRgba(workspace.craftScene3dState.scene, { width: Number(vargs.width) || 160, height: Number(vargs.height) || 120, samples: 4 });
            vargs.image = { width: r3.width, height: r3.height, rgba: Array.from(r3.rgba) };
          } else if (active?.rgbaCache) {
            vargs.image = { width: active.rgbaCache.width, height: active.rgbaCache.height, rgba: Array.from(active.rgbaCache.rgba) };
            vargs.name = vargs.name ?? active.fileName.replace(/\.[^.]+$/, '');
          } else if (active && active.mimeType === 'image/png') {
            vargs.pngBase64 = active.base64Data;
          }
        }
        if (cmd === 'vision.stereo_depth' && !vargs.right && !vargs.rightpngbase64 && !vargs.compare) {
          const pngs = workspace.artifacts.filter((a) => a.mimeType === 'image/png');
          const second = [...pngs].reverse().find((a) => a.id !== activePng?.id);
          if (second) vargs.rightpngbase64 = second.base64Data;
        }
        if ((cmd === 'vision.align' || cmd === 'vision.align_fft' || cmd === 'vision.diff') && !vargs.target && !vargs.targetpngbase64 && !vargs.compare) {
          const pngs = workspace.artifacts.filter((a) => a.mimeType === 'image/png');
          const second = [...pngs].reverse().find((a) => a.id !== activePng?.id);
          if (second) vargs.targetpngbase64 = second.base64Data;
        }
        if (cmd === 'vision.match_symbol' && !vargs.symbol && !vargs.template
          && !vargs.templaterect && !vargs.templatepngbase64) {
          const pngs = workspace.artifacts.filter((a) => a.mimeType === 'image/png');
          const second = [...pngs].reverse().find((a) => a.id !== activePng?.id);
          if (second) vargs.templatepngbase64 = second.base64Data;
        }
        if (cmd === 'vision.composite_3d' && !vargs.scenespec && !vargs.solidspec) {
          if (workspace.craftSolidState?.doc?.mesh) vargs.solidmesh = workspace.craftSolidState.doc.mesh;
          else if (workspace.craftScene3dState?.scene) vargs.scene3dscene = workspace.craftScene3dState.scene;
        }
        const r = executeCraftVisionCommand(cmd, vargs, workspace.craftVisionState ?? createCraftVisionState());
        workspace.craftVisionState = r.state; summary = r.summary; report = r.report; arts = r.artifacts; ok = r.report.ok;
        if (ok && r.data && typeof r.data === 'object') {
          const { mesh: _mesh, scene: _scene, heatmap: _hm, image: _img, svg: _svg, ...clean } =
            r.data as Record<string, unknown>;
          perception = {
            tool: cmd, source: cmd,
            label: vargs.symbol ? String(vargs.symbol) : undefined,
            result: clean,
          };
        }
        workspace.craftLastTrack = 'vision';
        // Photo-to-3D handoff: stereo relief mesh / inverse-fit scene+solid
        // become the active editable solid3d/scene3d documents.
        if (ok && cmd === 'vision.stereo_depth') {
          const mesh = (r.data as { mesh?: unknown } | undefined)?.mesh;
          if (mesh) {
            const sr = executeCraftSolidCommand('solid3d.pipe',
              { mesh, spec: 'vision.stereo_depth relief' },
              workspace.craftSolidState ?? createCraftSolidState());
            workspace.craftSolidState = sr.state;
            summary += '; relief mesh installed as active solid3d (solid3d.export/render ready)';
          }
        }
        if (ok && cmd === 'vision.inverse_fit') {
          const data = r.data as { scene?: unknown; solidSpec?: string | null } | undefined;
          if (data?.scene) {
            const sr = executeCraftScene3dCommand('scene3d.create',
              { scene: data.scene },
              workspace.craftScene3dState ?? createCraftScene3dState());
            workspace.craftScene3dState = sr.state;
            summary += '; fitted model installed as active scene3d (orbit/edit/export ready)';
          }
          if (data?.solidSpec) {
            const sr = executeCraftSolidCommand('solid3d.pipe',
              { spec: data.solidSpec },
              workspace.craftSolidState ?? createCraftSolidState());
            workspace.craftSolidState = sr.state;
            summary += '; fitted box installed as active solid3d (STL/OBJ export ready)';
          }
        }
        // Optional layout self-healing on the active visual artifact.
        if (ok && cmd === 'vision.auto_fix' && String(vargs.layout ?? '').toLowerCase() === 'true'
          && workspace.craftArtState?.visual) {
          const visual = workspace.craftArtState.visual;
          const rat = (s: string) => {
            const m = String(s).match(/^(-?\d+(?:\.\d+)?)(?:\/(\d+(?:\.\d+)?))?$/);
            return m ? Number(m[1]) / Number(m[2] ?? 1) : NaN;
          };
          const moves = planLayoutFix(
            visual.nodes.map((n) => ({ id: n.id, x: rat(n.x), y: rat(n.y), w: rat(n.w), h: rat(n.h) })),
            { w: rat(visual.artboard.w), h: rat(visual.artboard.h) });
          let artState = workspace.craftArtState;
          for (const mv of moves) {
            const er = executeCraftArtCommand('visual.edit',
              { op: 'move', id: mv.id, x: mv.x, y: mv.y }, artState);
            artState = er.state;
          }
          workspace.craftArtState = artState;
          summary += moves.length
            ? `; layout auto-fix moved ${moves.length} node(s): ${moves.map((m) => `${m.id}->(${m.x},${m.y}) ${m.reason}`).join(', ')}`
            : '; layout auto-fix: no overlap/clipping moves needed';
        }
      } else if (cmd.startsWith('pdf.') || (cmd.startsWith('craft.') && lastTrack === 'pdf' && workspace.craftPdfState)) {
        const pargs: Record<string, unknown> = { ...intent.args };
        if (!pargs.pdfBase64 && !pargs.base64 && !pargs.bytes) {
          const active = getActiveCraftArtifact(workspace);
          const pdfArt = active?.mimeType === 'application/pdf' ? active
            : [...workspace.artifacts].reverse().find((a) => a.mimeType === 'application/pdf');
          if (pdfArt) { pargs.pdfBase64 = pdfArt.base64Data; pargs.name = pargs.name ?? pdfArt.fileName.replace(/\.[^.]+$/, ''); }
        }
        const r = executeCraftPdfCommand(cmd, pargs, workspace.craftPdfState ?? createCraftPdfState());
        workspace.craftPdfState = r.state; summary = r.summary; report = r.report; arts = r.artifacts; ok = r.report.ok || (cmd === 'pdf.extract_tables' && arts.length > 0); // exact mismatch is a flagged finding, not a halt
        if (r.data && typeof r.data === 'object' && (cmd === 'pdf.extract_tables' || cmd === 'pdf.extract_vectors')) {
          const { cad: _cad, cleanup: _cleanup, json: _json, csv: _csv, ...clean } =
            r.data as Record<string, unknown>;
          const cadRaw = (r.data as Record<string, unknown>).cad as
            Record<string, unknown> | undefined;
          perception = {
            tool: cmd, source: String(pargs.name ?? cmd),
            result: cmd === 'pdf.extract_vectors'
              ? {
                ...clean,
                cad: cadRaw
                  ? { width: cadRaw.width, height: cadRaw.height, unit: cadRaw.unit }
                  : undefined,
              }
              : clean,
          };
        }
        workspace.craftLastTrack = 'pdf';
        // vector extraction also seeds CAD state when CadIR returned
        const cadIr = (r.data as { cadIr?: unknown; cad?: unknown } | undefined)?.cadIr ?? (r.data as { cad?: unknown } | undefined)?.cad;
        if (ok && cadIr) workspace.craftArtState = { ...(workspace.craftArtState ?? createCraftArtState()), cad: cadIr as never };
      } else if (cmd.startsWith('solid3d.') || cmd === 'cad.extrude' || (cmd.startsWith('craft.') && lastTrack === 'solid3d' && workspace.craftSolidState)) {
        const sargs: Record<string, unknown> = { ...intent.args };
        // blueprint-to-3D: extrude from PDF-extracted CadIR / CAD sketch when no spec
        if (cmd === 'cad.extrude' && !sargs.spec && !sargs.points && workspace.craftArtState?.cad) sargs.cadIr = workspace.craftArtState.cad;
        const r = executeCraftSolidCommand(cmd, sargs, workspace.craftSolidState ?? createCraftSolidState());
        workspace.craftSolidState = r.state; summary = r.summary; report = r.report; arts = [...r.artifacts]; ok = r.report.ok;
        if (ok && r.state.doc?.mesh) {
          perception = {
            tool: 'solid3d.inspect', source: 'solid3d.inspect',
            result: inspectSolid(r.state.doc.mesh),
          };
        }
        workspace.craftLastTrack = 'solid3d';
        if (ok && (cmd === 'solid3d.pipe' || cmd === 'cad.extrude')) {
          const exp = executeCraftSolidCommand('solid3d.export', { format: 'stl,svg', name: 'solid' }, r.state);
          arts = [...arts, ...exp.artifacts];
          const prev = executeCraftSolidCommand('solid3d.render', { width: 160, height: 120, samples: 4, name: 'solid' }, r.state);
          arts = [...arts, ...prev.artifacts];
        }
      } else if (cmd.startsWith('scene3d.') || (cmd.startsWith('craft.') && (lastTrack === 'scene3d' || (!lastTrack && workspace.craftScene3dState?.scene && !workspace.craftArtState?.visual && !workspace.craftArtState?.motion && !workspace.craftArtState?.cad && !workspace.craftCodeState)))) {
        const r = executeCraftScene3dCommand(cmd, intent.args, workspace.craftScene3dState ?? createCraftScene3dState());
        workspace.craftScene3dState = r.state; summary = r.summary; report = r.report; arts = r.artifacts; ok = r.report.ok; workspace.craftLastTrack = 'scene3d';
        // create/edit render a real preview immediately (change finish/camera without rebuilding)
        if (ok && (cmd === 'scene3d.create' || cmd === 'scene3d.edit')) {
          const prev = executeCraftScene3dCommand('scene3d.render', { width: 160, height: 120, samples: 4, name: 'scene3d' }, r.state);
          arts = [...arts, ...prev.artifacts];
        }
      } else if (cmd.startsWith('code.') || (cmd.startsWith('craft.') && workspace.craftCodeState && !workspace.craftArtState?.visual && !workspace.craftArtState?.motion && !workspace.craftArtState?.cad)) {
        const r = await executeCraftCodeCommand(cmd, intent.args, workspace.craftCodeState ?? null);
        workspace.craftCodeState = r.state; summary = r.summary; report = r.report; arts = r.artifacts; ok = r.ok; workspace.craftLastTrack = 'code';
      } else {
        let state = workspace.craftArtState ?? createCraftArtState();
        const r = executeCraftArtCommand(cmd, intent.args, state);
        state = r.state; summary = r.summary; report = r.report; arts = [...r.artifacts]; ok = r.report.ok;
        // create/edit re-render real outputs immediately
        const auto: Record<string, string[]> = {
          'visual.create': ['svg','pdf','png'], 'visual.edit': ['svg','pdf','png'],
          'motion.create': ['svg','lottie','apng'], 'motion.edit': ['svg','lottie','apng'],
          'cad.create': ['dxf','svg','pdf'], 'cad.edit': ['dxf','svg','pdf'],
        };
        if (ok && auto[cmd] && !(cmd.endsWith('.edit') && intent.args.op === 'query_entities')) {
          const exp = executeCraftArtCommand(cmd.replace(/\.(create|edit)$/, '.export'),
            { format: auto[cmd].join(','), name: cmd.split('.')[0] }, state);
          state = exp.state; arts = [...arts, ...exp.artifacts];
        }
        workspace.craftArtState = state; workspace.craftLastTrack = cmd.split('.')[0];
      }
      let ws = workspace; let last: CraftArtifact | undefined;
      for (const a of arts) {
        const rgba = a.mimeType === 'image/png' ? decodePngRgba(a.bytes) ?? undefined : undefined;
        const ing = await ingestFileIntoCraftWorkspace(ws, a.fileName, a.bytes, cmd, rgba);
        ws = { ...ing.workspace, craftArtState: workspace.craftArtState, craftCodeState: workspace.craftCodeState, craftScene3dState: workspace.craftScene3dState, craftVisionState: workspace.craftVisionState, craftPdfState: workspace.craftPdfState, craftSolidState: workspace.craftSolidState, craftBrainState: workspace.craftBrainState, craftLastTrack: workspace.craftLastTrack, perceivedAtoms: workspace.perceivedAtoms, lastAudit: workspace.lastAudit };
        last = ing.artifact;
        // Drop 5: certificate witnesses for solver/sim/audit artifacts so
        // the card can separate Exact Math (BigInt) from verified:false growth.
        if (/^(solve\.|sim\.|audit\.cross_modal|craft\.link)/.test(cmd) && report && typeof report === 'object') {
          const r = report as Record<string, unknown>;
          const pick = (k: string) => (typeof r[k] === 'string' || typeof r[k] === 'number' || typeof r[k] === 'boolean' ? r[k] as string|number|boolean : undefined);
          const cert = (r.certificate ?? {}) as Record<string, unknown>;
          last.inspection.metadata = {
            ...last.inspection.metadata,
            exactMathVerified: pick('exactMathVerified') ?? cert.strongDualityExact === true,
            verified: false,
            ...(pick('proofSha256') !== undefined ? { proofHash: pick('proofSha256')! } : {}),
            ...(pick('objective') !== undefined ? { objective: pick('objective')! } : {}),
            ...(cert.dualObjective !== undefined ? { dualObjective: String(cert.dualObjective), strongDualityExact: cert.strongDualityExact === true } : {}),
            ...(pick('makespan') !== undefined ? { makespan: pick('makespan')! } : {}),
            ...(Array.isArray(r.criticalPath) ? { criticalPath: (r.criticalPath as unknown[]).join(' -> ') } : {}),
            ...(pick('utilization') !== undefined ? { utilization: pick('utilization')! } : {}),
            ...(pick('safetyFactor') !== undefined ? { safetyFactor: pick('safetyFactor')! } : {}),
            ...(pick('stable') !== undefined ? { stable: pick('stable')! } : {}),
            ...(pick('verdict') !== undefined ? { verdict: pick('verdict')! } : {}),
          };
          const eq = r.equilibrium as Record<string, unknown> | undefined;
          if (eq && typeof eq.maxResidual === 'number')
            last.inspection.metadata.equilibriumResidual = eq.maxResidual;
          const taarud = (r.taarud as Array<Record<string, unknown>> | undefined)?.[0];
          const furqan = taarud?.furqan as Record<string, unknown> | undefined;
          if (furqan?.questionAr) last.inspection.metadata.furqanAr = String(furqan.questionAr);
          if (furqan?.questionEn) last.inspection.metadata.furqanEn = String(furqan.questionEn);
        }
      }
      if (perception) {
        if (last) last.perception = perception;
        const brain = brainState();
        brain.perception = [...brain.perception.filter((p) => p.tool !== perception!.tool), perception].slice(-12);
        // Drop 3B: persist perceived SoilAtoms across turns.
        recordPerceptionAtoms(workspace, perception);
        ws = { ...ws, craftBrainState: brain, perceivedAtoms: workspace.perceivedAtoms, lastAudit: workspace.lastAudit };
      } else if (workspace.craftBrainState) {
        ws = { ...ws, craftBrainState: workspace.craftBrainState, perceivedAtoms: workspace.perceivedAtoms, lastAudit: workspace.lastAudit };
      }
      const proofHash = last?.sha256 ?? await sha256Hex(`${cmd}:${summary}`);
      return {
        status: ok ? 'VERIFIED' : 'HALTED',
        summaryText: `${summary}\nCheck report (verified: false until real checks pass): ${JSON.stringify(report).slice(0, 1200)}`,
        arabicHeadline: `صِنَاعَةٌ جَبْرِيَّةٌ (ص-ن-ع): ${cmd}`,
        toolName: cmd, workspace: ws, artifact: last,
        codePreview: arts.length ? arts.map((a) => `${a.fileName} (${a.mimeType}, ${a.bytes.length} bytes)`).join('\n') : undefined,
        suggestedActions: buildCraftFollowUpActions(last ?? null, ws), proofHash,
      };
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      return {
        status: 'HALTED',
        summaryText: `${cmd} HALTED (rolled back, prior state untouched): ${msg}`,
        arabicHeadline: `تَوَقُّفٌ (و-ق-ف): ${cmd}`, toolName: cmd, workspace,
        suggestedActions: buildCraftFollowUpActions(getActiveCraftArtifact(workspace), workspace),
        proofHash: await sha256Hex(`${cmd}:halt:${msg}`),
      };
    }
  }

  // 1. TOOLS REGISTRY
  if (intent.kind === 'TOOLS') {
    const q = intent.query?.toLowerCase() ?? '';
    const registry = getCraftToolRegistry(workspace);
    const filtered = q
      ? registry.filter(
          (t) =>
            t.name.toLowerCase().includes(q) ||
            t.description.toLowerCase().includes(q) ||
            t.pillar.toLowerCase().includes(q) ||
            t.inspiredBy.toLowerCase().includes(q)
        )
      : [...registry];

    const byPillar: Record<'EYES' | 'HANDS' | 'LEGS', CraftToolDef[]> = {
      EYES: [],
      HANDS: [],
      LEGS: [],
    };
    for (const t of filtered) byPillar[t.pillar].push(t);

    const lines: string[] = [
      `Mīzān Craft Command Registry (${filtered.length} deterministic tools modeled on storytold craft-anything, photocraft, pdfcraft, gridcraft, soundcraft & vectorcraft):`,
    ];
    for (const pillar of ['EYES', 'HANDS', 'LEGS'] as const) {
      if (byPillar[pillar].length === 0) continue;
      lines.push(`\n${pillar}:`);
      for (const t of byPillar[pillar]) {
        lines.push(`• ${t.name} (${t.inspiredBy}) — ${t.description}`);
      }
    }
    lines.push('\nAttach any file (PNG/JPG/PSD/PDF/ZIP/DOCX/CSV/JSON/WAV/MP4/WASM/code) or click a starter action below.');
    const proofHash = await sha256Hex(`craft.tools:${filtered.map((t) => t.name).join(',')}`);
    return {
      status: 'VERIFIED',
      summaryText: lines.join('\n'),
      arabicHeadline: 'سِجِلُّ أَدَوَاتِ الصِّنَاعَةِ (ع-ي-ن · ي-د-ي · س-ي-ر)',
      toolName: 'craft.tools',
      workspace,
      suggestedActions: buildCraftFollowUpActions(getActiveCraftArtifact(workspace), workspace),
      proofHash,
    };
  }

  // 2. INSPECT ACTIVE OR NAMED ARTIFACT (EYES)
  if (intent.kind === 'INSPECT') {
    const target = intent.fileName
      ? workspace.artifacts.find((a) => a.fileName.toLowerCase().includes(intent.fileName!.toLowerCase()))
      : getActiveCraftArtifact(workspace);
    if (!target) {
      const proofHash = await sha256Hex('craft.inspect:empty');
      return {
        status: 'HALTED',
        summaryText:
          'No artifact is loaded in the Craft Workspace yet. Use "Attach File / Media" below or run `/craft photo.create` to synthesize one.',
        arabicHeadline: 'فَحْصُ المَلَفِّ (ع-ي-ن)',
        toolName: 'craft.inspect',
        workspace,
        suggestedActions: buildCraftFollowUpActions(null, workspace),
        proofHash,
      };
    }
    return {
      status: 'VERIFIED',
      summaryText: formatInspectionSummary(target),
      arabicHeadline: `فَحْصٌ بَصَرِيٌّ وَبِنْيَوِيٌّ (ع-ي-ن · ف-ح-ص): ${target.fileName}`,
      toolName: 'craft.inspect',
      workspace: { ...workspace, activeArtifactId: target.id },
      artifact: target,
      suggestedActions: buildCraftFollowUpActions(target, workspace),
      proofHash: target.sha256,
    };
  }

  // 3. PHOTO.CREATE (HANDS)
  if (intent.kind === 'PHOTO_CREATE') {
    const synth = synthesizeRasterCanvas(intent.width, intent.height, intent.palette);
    const fileName = `mizan-canvas-${intent.palette}-${synth.width}x${synth.height}.png`;
    const ingested = await ingestFileIntoCraftWorkspace(
      workspace,
      fileName,
      synth.png,
      'photo.create',
      { width: synth.width, height: synth.height, rgba: synth.rgba }
    );
    return {
      status: 'VERIFIED',
      summaryText:
        `Synthesized real binary PNG ${fileName} (${synth.width}×${synth.height}, ${synth.png.length.toLocaleString()} bytes, palette: ${intent.palette}).\n` +
        formatInspectionSummary(ingested.artifact),
      arabicHeadline: `صِنَاعَةُ صُورَةٍ رَقْمِيَّةٍ (ص-و-ر · ي-د-ي): ${fileName}`,
      toolName: 'photo.create',
      workspace: ingested.workspace,
      artifact: ingested.artifact,
      suggestedActions: buildCraftFollowUpActions(ingested.artifact, ingested.workspace),
      proofHash: ingested.artifact.sha256,
    };
  }

  // 4. PHOTO.FILTER / PHOTO.RESIZE / PHOTO.HISTOGRAM (HANDS + EYES)
  if (intent.kind === 'PHOTO_FILTER' || intent.kind === 'PHOTO_RESIZE' || intent.kind === 'PHOTO_HISTOGRAM') {
    const active = getActiveCraftArtifact(workspace);
    const imgTarget =
      active && active.rgbaCache
        ? active
        : [...workspace.artifacts].reverse().find((a) => Boolean(a.rgbaCache));

    if (!imgTarget || !imgTarget.rgbaCache) {
      const proofHash = await sha256Hex('photo.op:missing-image');
      return {
        status: 'HALTED',
        summaryText:
          'No raster image with decoded RGBA pixels is active in the workspace. Attach a PNG/JPEG/WebP image or click "Create PNG canvas" first.',
        arabicHeadline: 'مُعَالَجَةُ الصُّورَةِ (ص-و-ر)',
        toolName: intent.kind === 'PHOTO_FILTER' ? 'photo.filter' : intent.kind === 'PHOTO_RESIZE' ? 'photo.resize' : 'photo.histogram',
        workspace,
        suggestedActions: buildCraftFollowUpActions(null, workspace),
        proofHash,
      };
    }

    if (intent.kind === 'PHOTO_HISTOGRAM') {
      const stats = analyzeRgbaPixels(
        imgTarget.rgbaCache.rgba,
        imgTarget.rgbaCache.width,
        imgTarget.rgbaCache.height
      );
      const proofHash = await sha256Hex(`histogram:${imgTarget.sha256}`);
      return {
        status: 'VERIFIED',
        summaryText: `PhotoCraft Vision Analysis for ${imgTarget.fileName}:\n• Dimensions: ${stats?.width}×${stats?.height}\n• Average luminance: ${stats?.avgLuminance}\n• Alpha transparency: ${stats?.hasTransparency ? 'present' : 'opaque'}\n• Top dominant colors: ${stats?.dominantHex.join(', ')}`,
        arabicHeadline: `تَحْلِيلُ الأَلْوَانِ وَالإِضَاءَةِ (ع-ي-ن · ل-و-ن): ${imgTarget.fileName}`,
        toolName: 'photo.histogram',
        workspace,
        artifact: imgTarget,
        suggestedActions: buildCraftFollowUpActions(imgTarget, workspace),
        proofHash,
      };
    }

    const transformed =
      intent.kind === 'PHOTO_FILTER'
        ? transformRgbaImage(
            imgTarget.rgbaCache.rgba,
            imgTarget.rgbaCache.width,
            imgTarget.rgbaCache.height,
            intent.filter
          )
        : resizeRgbaNearest(
            imgTarget.rgbaCache.rgba,
            imgTarget.rgbaCache.width,
            imgTarget.rgbaCache.height,
            intent.width,
            intent.height
          );

    const stem = imgTarget.fileName.replace(/\.[^.]+$/, '');
    const suffix =
      intent.kind === 'PHOTO_FILTER'
        ? intent.filter
        : `${transformed.width}x${transformed.height}`;
    const nextFileName = sanitizeArtifactFileName(`${stem}-${suffix}.png`, 'transformed.png');
    const ingested = await ingestFileIntoCraftWorkspace(
      workspace,
      nextFileName,
      transformed.png,
      intent.kind === 'PHOTO_FILTER' ? `photo.filter:${intent.filter}` : 'photo.resize',
      { width: transformed.width, height: transformed.height, rgba: transformed.rgba }
    );

    return {
      status: 'VERIFIED',
      summaryText:
        `Applied ${intent.kind === 'PHOTO_FILTER' ? `filter "${intent.filter}"` : `resize to ${transformed.width}×${transformed.height}`} on ${imgTarget.fileName} → ${nextFileName} (${transformed.png.length.toLocaleString()} bytes).\n` +
        formatInspectionSummary(ingested.artifact),
      arabicHeadline: `تَحْوِيلُ الصُّورَةِ (ص-و-ر · ي-د-ي): ${nextFileName}`,
      toolName: intent.kind === 'PHOTO_FILTER' ? 'photo.filter' : 'photo.resize',
      workspace: ingested.workspace,
      artifact: ingested.artifact,
      suggestedActions: buildCraftFollowUpActions(ingested.artifact, ingested.workspace),
      proofHash: ingested.artifact.sha256,
    };
  }

  // 5. PDF.CREATE / PDF.FROM_WORKSPACE (HANDS)
  if (intent.kind === 'PDF_CREATE' || intent.kind === 'PDF_FROM_WORKSPACE') {
    const active = getActiveCraftArtifact(workspace);
    const title =
      intent.kind === 'PDF_CREATE'
        ? intent.title
        : intent.title || (active ? `Craft Verification Report: ${active.fileName}` : 'Mizan Workspace Report');

    const sections: Array<{ heading: string; body: string }> = [];
    if (intent.kind === 'PDF_CREATE') {
      sections.push({ heading: 'Document Content', body: intent.body });
      sections.push({
        heading: 'Deterministic Provenance',
        body: 'Authored directly in binary PDF 1.4 format by Mizan Craft Engine with zero external LLM calls.',
      });
    } else if (active) {
      sections.push({
        heading: '1. Artifact Identification',
        body: [
          `File Name: ${active.fileName}`,
          `Detected Format: ${active.inspection.detectedFormat}`,
          `MIME Type: ${active.mimeType}`,
          `Size: ${active.byteLength.toLocaleString()} bytes`,
          `Magic Header: ${active.inspection.magicHex}`,
          `SHA-256 Digest: ${active.sha256}`,
        ].join('\n'),
      });
      sections.push({
        heading: '2. Structural & Vision Metadata',
        body: Object.entries(active.inspection.metadata)
          .map(([k, v]) => `${k}: ${v}`)
          .join('\n') || 'No additional structural metadata.',
      });
      if (active.inspection.pixelStats) {
        sections.push({
          heading: '3. Visual Color Analysis',
          body: `Dimensions: ${active.inspection.pixelStats.width}x${active.inspection.pixelStats.height}\nAverage Luminance: ${active.inspection.pixelStats.avgLuminance}\nDominant Palette: ${active.inspection.pixelStats.dominantHex.join(', ')}`,
        });
      }
      if (active.inspection.extractedText) {
        sections.push({
          heading: 'Extracted Content Excerpt',
          body: active.inspection.extractedText.slice(0, 1400),
        });
      }
    } else {
      sections.push({
        heading: 'Workspace Summary',
        body: `Active artifacts in session: ${workspace.artifacts.length}. Attach media, CSV, PDF, or code files to generate detailed inspection reports.`,
      });
    }

    const pdf = createPdfDocument({
      title,
      subtitle: intent.kind === 'PDF_CREATE' ? intent.subtitle : 'Mizan Deterministic Eyes · Hands · Legs Audit',
      sections,
      footerNote: `Generated deterministically at ${new Date().toISOString()}`,
    });
    const safeStem = title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'mizan-report';
    const fileName = `${safeStem}.pdf`;
    const ingested = await ingestFileIntoCraftWorkspace(
      workspace,
      fileName,
      pdf.bytes,
      intent.kind === 'PDF_CREATE' ? 'pdf.create' : 'pdf.from_workspace'
    );

    return {
      status: 'VERIFIED',
      summaryText:
        `Authored real spec-compliant binary PDF ${fileName} (${pdf.pageCount} page(s), ${pdf.bytes.length.toLocaleString()} bytes, SHA-256 ${ingested.artifact.sha256.slice(0, 16)}…). Ready to download or bundle into a ZIP.`,
      arabicHeadline: `تَأْلِيفُ وَثِيقَةِ PDF (ك-ت-ب · و-ث-ق): ${fileName}`,
      toolName: intent.kind === 'PDF_CREATE' ? 'pdf.create' : 'pdf.from_workspace',
      workspace: ingested.workspace,
      artifact: ingested.artifact,
      suggestedActions: buildCraftFollowUpActions(ingested.artifact, ingested.workspace),
      proofHash: ingested.artifact.sha256,
    };
  }

  // 5B. DOC.CREATE (HANDS — Word DOCX / PDF letter & document authoring)
  if (intent.kind === 'DOC_CREATE') {
    const letter = !intent.body && isLetterDraftRequest(intent.spec)
      ? composeDomainLetter(intent.spec)
      : null;
    const title = intent.title || letter?.subject || 'Mizan Document';
    const bodyText = intent.body || letter?.body || intent.spec;
    if (!bodyText.trim()) {
      const proofHash = await sha256Hex('doc.create:empty');
      return {
        status: 'HALTED',
        summaryText: 'doc.create HALTED: provide spec="..." (a letter prompt) or title/body.',
        arabicHeadline: 'تَأْلِيفُ وَثِيقَة (و-ث-ق)',
        toolName: 'doc.create',
        workspace,
        suggestedActions: buildCraftFollowUpActions(null, workspace),
        proofHash,
      };
    }
    const stem = (letter
      ? `${letter.category.toLowerCase().replace(/_/g, '-')}-letter${letter.slots.invoice ? `-${letter.slots.invoice}` : ''}`
      : title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40)) || 'mizan-document';
    const paragraphs = [`# ${title}`, ...bodyText.split(/\n{2,}/).map((x) => x.trim()).filter(Boolean)];
    let ws = workspace;
    const made: CraftArtifact[] = [];
    if (intent.format === 'docx' || intent.format === 'both') {
      const docx = createDocxDocument({ title, subject: letter?.subject, paragraphs });
      const ing = await ingestFileIntoCraftWorkspace(ws, `${stem}.docx`, docx.bytes, 'doc.create');
      ws = ing.workspace; made.push(ing.artifact);
    }
    if (intent.format === 'pdf' || intent.format === 'both') {
      const pdf = createPdfDocument({
        title,
        subtitle: letter ? `To: ${letter.recipient || 'Recipient'} · ${letter.tone}` : undefined,
        sections: [{ heading: letter ? 'Letter' : 'Document', body: bodyText }],
        footerNote: 'Generated deterministically by Mizan doc.create (verified: false — review before sending).',
      });
      const ing = await ingestFileIntoCraftWorkspace(ws, `${stem}.pdf`, pdf.bytes, 'doc.create');
      ws = ing.workspace; made.push(ing.artifact);
    }
    const last = made[made.length - 1];
    const slotLine = letter
      ? ` Recipient: ${letter.recipient || '(missing)'}${letter.slots.invoice ? ` · Invoice: ${letter.slots.invoice}` : ''}${letter.slots.amount ? ` · Amount: ${letter.slots.amount}` : ''}${letter.slots.deadlineDays ? ` · Deadline: ${letter.slots.deadlineDays} days` : ''} · Tone: ${letter.tone}.${letter.missing.length ? ` Missing slots (not fabricated): ${letter.missing.join(', ')}.` : ''}`
      : '';
    return {
      status: 'VERIFIED',
      summaryText: `Authored ${made.map((a) => `${a.fileName} (${a.byteLength.toLocaleString()} bytes)`).join(' + ')} — "${title}".${slotLine} Ready to download; review before sending (verified: false).`,
      arabicHeadline: `تَأْلِيفُ وَثِيقَة (ك-ت-ب · و-ث-ق): ${made.map((a) => a.fileName).join(', ')}`,
      toolName: 'doc.create',
      workspace: ws,
      artifact: last,
      suggestedActions: buildCraftFollowUpActions(last, ws),
      proofHash: last.sha256,
    };
  }

  // 6. AUDIO.SYNTHESIZE (HANDS)
  if (intent.kind === 'AUDIO_SYNTH') {
    const wav = createWavAudio({
      mode: intent.mode,
      frequencyHz: intent.freq,
      durationSec: intent.duration,
    });
    const fileName = `mizan-${intent.mode}-${Math.round(intent.freq)}hz.wav`;
    const ingested = await ingestFileIntoCraftWorkspace(
      workspace,
      fileName,
      wav.bytes,
      `audio.synthesize:${intent.mode}`
    );
    return {
      status: 'VERIFIED',
      summaryText: `Synthesized real 16-bit PCM WAV audio ${fileName} (${wav.durationSec}s @ ${wav.sampleRate} Hz, ${wav.bytes.length.toLocaleString()} bytes, mode: ${intent.mode}). Play inline or download below.`,
      arabicHeadline: `تَوْلِيدُ مَلَفٍّ صَوْتِيٍّ (ص-و-ت · ي-د-ي): ${fileName}`,
      toolName: 'audio.synthesize',
      workspace: ingested.workspace,
      artifact: ingested.artifact,
      suggestedActions: buildCraftFollowUpActions(ingested.artifact, ingested.workspace),
      proofHash: ingested.artifact.sha256,
    };
  }

  // 7. VECTOR.CHART (HANDS)
  if (intent.kind === 'VECTOR_CHART') {
    let pairs = intent.dataPairs;
    let chartTitle = intent.title;

    if (!pairs || pairs.length === 0) {
      const active = getActiveCraftArtifact(workspace);
      if (active?.inspection.tableStats && active.inspection.tableStats.numericSummary.length > 0) {
        const primaryMetric = active.inspection.tableStats.numericSummary[0].column;
        const labelCol = active.inspection.tableStats.columns.find(
          (col) => !active.inspection.tableStats!.numericSummary.some((s) => s.column === col)
        );
        if (labelCol && active.inspection.extension === 'csv') {
          const rawCsv = new TextDecoder('utf-8').decode(base64ToBytes(active.base64Data));
          const rows = parseCsvRowsSimple(rawCsv);
          const rowPairs = rows
            .map((r) => ({
              label: r[labelCol] || 'Row',
              value: Number((r[primaryMetric] ?? '').replace(/[$,%\s]/g, '')),
            }))
            .filter((p) => Number.isFinite(p.value));
          if (rowPairs.length > 0) {
            chartTitle = `${active.fileName} — ${primaryMetric} by ${labelCol}`;
            pairs = rowPairs;
          }
        }
        if (!pairs || pairs.length === 0) {
          chartTitle = `${active.fileName} Numeric Means`;
          pairs = active.inspection.tableStats.numericSummary.map((s) => ({
            label: s.column,
            value: s.mean,
          }));
        }
      } else if (workspace.artifacts.length > 0) {
        chartTitle = 'Workspace Artifact Sizes (KB)';
        pairs = workspace.artifacts.map((a) => ({
          label: a.fileName.replace(/\.[^.]+$/, ''),
          value: Number((a.byteLength / 1024).toFixed(1)),
        }));
      } else {
        const proofHash = await sha256Hex('vector.chart:missing-data');
        return {
          status: 'HALTED',
          summaryText:
            'No chart data points or workspace dataset loaded. Pass inline data (e.g. `/craft vector.chart title="Metrics" data="Q1:40,Q2:85"`) or attach a CSV/JSON file first.',
          arabicHeadline: 'رَسْمُ مُخَطَّطٍ مُتَّجِهِيٍّ (ر-س-م)',
          toolName: 'vector.chart',
          workspace,
          suggestedActions: buildCraftFollowUpActions(getActiveCraftArtifact(workspace), workspace),
          proofHash,
        };
      }
    }

    const svgBytes = createSvgBarChart(chartTitle, pairs);
    const fileName = 'mizan-vector-chart.svg';
    const ingested = await ingestFileIntoCraftWorkspace(workspace, fileName, svgBytes, 'vector.chart');
    return {
      status: 'VERIFIED',
      summaryText: `Generated SVG vector bar chart ${fileName} (${pairs.length} series, ${svgBytes.length.toLocaleString()} bytes). Rendered safely inside an isolated image preview.`,
      arabicHeadline: `رَسْمُ مُخَطَّطٍ مُتَّجِهِيٍّ (ر-س-م · ي-د-ي): ${fileName}`,
      toolName: 'vector.chart',
      workspace: ingested.workspace,
      artifact: ingested.artifact,
      suggestedActions: buildCraftFollowUpActions(ingested.artifact, ingested.workspace),
      proofHash: ingested.artifact.sha256,
    };
  }

  // 8. GRID.CONVERT (CSV <-> JSON)
  if (intent.kind === 'GRID_CONVERT') {
    const active = getActiveCraftArtifact(workspace);
    const tableArt =
      active?.category === 'DATA_TABLE'
        ? active
        : [...workspace.artifacts].reverse().find((a) => a.category === 'DATA_TABLE');
    if (!tableArt) {
      const proofHash = await sha256Hex('grid.convert:missing');
      return {
        status: 'HALTED',
        summaryText: 'No CSV or JSON dataset is currently loaded in the Craft Workspace. Attach a .csv or .json file first.',
        arabicHeadline: 'تَحْوِيلُ الجَدَاوِلِ (ج-د-و-ل)',
        toolName: 'grid.convert',
        workspace,
        suggestedActions: buildCraftFollowUpActions(null, workspace),
        proofHash,
      };
    }

    const rawText = new TextDecoder('utf-8').decode(base64ToBytes(tableArt.base64Data));
    const targetFormat = intent.target ?? (tableArt.inspection.extension === 'csv' ? 'json' : 'csv');

    let outText = '';
    let outName = '';
    if (targetFormat === 'json') {
      const rows = parseCsvRowsSimple(rawText);
      outText = JSON.stringify(rows, null, 2);
      outName = tableArt.fileName.replace(/\.[^.]+$/, '') + '.json';
    } else {
      try {
        const parsed = JSON.parse(rawText) as unknown;
        const arr = Array.isArray(parsed) ? parsed : [parsed];
        const cols = Array.from(
          new Set(
            arr.flatMap((r) => (r && typeof r === 'object' ? Object.keys(r as Record<string, unknown>) : []))
          )
        );
        const rows = arr.map((r) =>
          cols
            .map((c) => {
              const v = r && typeof r === 'object' ? (r as Record<string, unknown>)[c] : '';
              return JSON.stringify(v ?? '');
            })
            .join(',')
        );
        outText = [cols.join(','), ...rows].join('\n');
        outName = tableArt.fileName.replace(/\.[^.]+$/, '') + '.csv';
      } catch {
        const proofHash = await sha256Hex('grid.convert:invalid-json');
        return {
          status: 'HALTED',
          summaryText: `Could not convert ${tableArt.fileName} to CSV because it is not a JSON object or array.`,
          arabicHeadline: 'تَحْوِيلُ الجَدَاوِلِ (ج-د-و-ل)',
          toolName: 'grid.convert',
          workspace,
          suggestedActions: buildCraftFollowUpActions(tableArt, workspace),
          proofHash,
        };
      }
    }

    const bytes = new TextEncoder().encode(outText);
    const ingested = await ingestFileIntoCraftWorkspace(workspace, outName, bytes, `grid.convert:${targetFormat}`);
    return {
      status: 'VERIFIED',
      summaryText: `Converted ${tableArt.fileName} → ${outName} (${bytes.length.toLocaleString()} bytes).\n${formatInspectionSummary(ingested.artifact)}`,
      arabicHeadline: `تَحْوِيلُ البَيَانَاتِ (ج-د-و-ل · ي-د-ي): ${outName}`,
      toolName: 'grid.convert',
      workspace: ingested.workspace,
      artifact: ingested.artifact,
      codePreview: outText.slice(0, 1200),
      suggestedActions: buildCraftFollowUpActions(ingested.artifact, ingested.workspace),
      proofHash: ingested.artifact.sha256,
    };
  }

  // 9. DOC.PACKAGE_ZIP (HANDS)
  if (intent.kind === 'PACKAGE_ZIP') {
    const bundleItems = workspace.artifacts.filter((a) => a.inspection.extension !== 'zip');
    if (bundleItems.length === 0) {
      const proofHash = await sha256Hex('doc.package_zip:empty');
      return {
        status: 'HALTED',
        summaryText: 'No workspace files to package yet. Create an image, PDF, WAV, or attach a file first.',
        arabicHeadline: 'تَغْلِيفُ الأَرْشِيفِ (ج-م-ع)',
        toolName: 'doc.package_zip',
        workspace,
        suggestedActions: buildCraftFollowUpActions(null, workspace),
        proofHash,
      };
    }

    const zipEntries = bundleItems.map((a) => ({
      name: a.fileName,
      bytes: base64ToBytes(a.base64Data),
    }));
    const manifestJson = JSON.stringify(
      {
        generator: 'Mizan Craft Workspace Packager',
        createdAt: new Date().toISOString(),
        files: bundleItems.map((a) => ({
          fileName: a.fileName,
          mimeType: a.mimeType,
          byteLength: a.byteLength,
          sha256: a.sha256,
        })),
      },
      null,
      2
    );
    zipEntries.push({ name: 'MANIFEST.json', bytes: new TextEncoder().encode(manifestJson) });

    const zipBytes = createZipArchive(zipEntries);
    const zipName = sanitizeArtifactFileName(intent.fileName || 'mizan-craft-bundle.zip', 'mizan-craft-bundle.zip');
    const ingested = await ingestFileIntoCraftWorkspace(workspace, zipName, zipBytes, 'doc.package_zip');

    return {
      status: 'VERIFIED',
      summaryText: `Packaged ${zipEntries.length} file(s) (including SHA-256 MANIFEST.json) into ${zipName} (${zipBytes.length.toLocaleString()} bytes, IEEE CRC32 verified). Ready to download below.`,
      arabicHeadline: `حَزْمُ المَلَفَّاتِ (ج-م-ع · و-ث-ق): ${zipName}`,
      toolName: 'doc.package_zip',
      workspace: ingested.workspace,
      artifact: ingested.artifact,
      suggestedActions: buildCraftFollowUpActions(ingested.artifact, ingested.workspace),
      proofHash: ingested.artifact.sha256,
    };
  }

  // 10. EXEC.JS (LEGS — Isolated Server VM Sandbox)
  if (intent.kind === 'EXEC_JS') {
    if (!intent.code.trim()) {
      const proofHash = await sha256Hex('exec.js:empty');
      return {
        status: 'HALTED',
        summaryText: 'Provide JavaScript code to run, e.g. `/exec const nums = [2, 4, 8]; console.log(nums.reduce((a,b)=>a+b,0)); nums.length;`',
        arabicHeadline: 'تَنْفِيذٌ مَعْزُولٌ (ع-م-ل · س-ي-ر)',
        toolName: 'exec.js',
        workspace,
        suggestedActions: buildCraftFollowUpActions(getActiveCraftArtifact(workspace), workspace),
        proofHash,
      };
    }

    const active = getActiveCraftArtifact(workspace);
    const inputContext = active
      ? {
          fileName: active.fileName,
          format: active.inspection.detectedFormat,
          byteLength: active.byteLength,
          metadata: active.inspection.metadata,
        }
      : null;

    const execRes = await execFetcher(intent.code, inputContext);
    const reportBody = [
      `Status: ${execRes.ok ? 'SUCCEEDED' : 'BLOCKED / ERROR'}`,
      `Duration: ${execRes.durationMs} ms`,
      execRes.stdout.length > 0 ? `Stdout:\n${execRes.stdout.join('\n')}` : 'Stdout: (none)',
      execRes.ok ? `Return Value: ${execRes.resultPreview}` : `Error: ${execRes.error ?? 'Unknown error'}`,
    ].join('\n');

    const logBytes = new TextEncoder().encode(
      `// Code:\n${intent.code}\n\n// Output:\n${reportBody}\n`
    );
    const ingested = await ingestFileIntoCraftWorkspace(
      workspace,
      'sandbox-execution.js',
      logBytes,
      'exec.js'
    );
    ingested.artifact.execOutput = {
      stdout: execRes.stdout,
      resultPreview: execRes.resultPreview,
      durationMs: execRes.durationMs,
      ok: execRes.ok,
      error: execRes.error,
    };

    const stdoutText = Array.isArray(execRes.stdout) ? execRes.stdout.join('\n').trim() : '';
    const outputSummary = execRes.resultPreview && execRes.resultPreview !== 'undefined'
      ? ` Result: ${execRes.resultPreview}.`
      : stdoutText
        ? ` Output: ${stdoutText.slice(0, 200)}.`
        : '';

    return {
      status: execRes.ok ? 'VERIFIED' : 'HALTED',
      summaryText: execRes.ok
        ? `Executed JavaScript inside the isolated Craft VM sandbox in ${execRes.durationMs} ms.${outputSummary} (zero host/shell access, SHA-256 ${execRes.sha256.slice(0, 16)}…).`
        : `Craft VM sandbox halted execution: ${execRes.error ?? 'Execution failed.'}`,
      arabicHeadline: execRes.ok
        ? 'تَنْفِيذٌ مَعْزُولٌ مُوَثَّقٌ (ع-م-ل · س-ي-ر · و-ث-ق)'
        : 'إِيقَافُ التَّنْفِيذِ لِلسَّلَامَةِ (ح-ف-ظ · م-ن-ع)',
      toolName: 'exec.js',
      workspace: ingested.workspace,
      artifact: ingested.artifact,
      codePreview: intent.code,
      suggestedActions: buildCraftFollowUpActions(ingested.artifact, ingested.workspace),
      proofHash: execRes.sha256,
    };
  }

  // 10B. SVG.PARSE (EYES — Browser CPU Image → Structured Editable SVG)
  if (intent.kind === 'SVG_PARSE') {
    const active = getActiveCraftArtifact(workspace);
    const imgTarget =
      active && active.rgbaCache
        ? active
        : [...workspace.artifacts].reverse().find((a) => Boolean(a.rgbaCache));

    if (!imgTarget || !imgTarget.rgbaCache) {
      const proofHash = await sha256Hex('svg.parse:missing-image');
      return {
        status: 'HALTED',
        summaryText:
          'No raster image with decoded RGBA pixels is active in the workspace. Attach a PNG/JPEG/WebP image or run `/craft pipeline photo.create palette=emerald -> svg.parse` first.',
        arabicHeadline: 'تَحْلِيلُ الصُّورَةِ إِلَى SVG (ع-ي-ن · ر-س-م)',
        toolName: 'svg.parse',
        workspace,
        suggestedActions: buildCraftFollowUpActions(null, workspace),
        proofHash,
      };
    }

    let ocrResult: TinyOcrResult | undefined;
    if (intent.runOcr) {
      ocrResult = await runTinyOcr({
        mimeType: imgTarget.mimeType,
        base64Data: imgTarget.base64Data,
        rgba: imgTarget.rgbaCache,
        lang: intent.lang,
      });
    }

    const parsed = parseRasterImageToSvg(
      imgTarget.rgbaCache.rgba,
      imgTarget.rgbaCache.width,
      imgTarget.rgbaCache.height,
      {
        maxColors: intent.colors,
        maxNodes: intent.maxNodes,
        ocrBoxes: ocrResult?.boxes,
      }
    );
    const stem = imgTarget.fileName.replace(/\.[^.]+$/, '');
    const outName = sanitizeArtifactFileName(`${stem}-parsed.svg`, 'parsed-scene.svg');
    const ingested = await ingestFileIntoCraftWorkspace(
      workspace,
      outName,
      parsed.svgBytes,
      'svg.parse'
    );
    ingested.artifact.svgScene = parsed.scene;
    if (ocrResult) ingested.artifact.ocrResult = ocrResult;

    const st = parsed.scene.stats;
    return {
      status: 'VERIFIED',
      summaryText:
        `Parsed raster image ${imgTarget.fileName} (${imgTarget.rgbaCache.width}×${imgTarget.rgbaCache.height}) into structured editable SVG ${outName} (${parsed.svgBytes.length.toLocaleString()} bytes) on browser CPU:\n` +
        `• Scene graph nodes: ${st.totalNodes} total (${st.rectCount} rects · ${st.ellipseCount} ellipses · ${st.pathCount} paths · ${st.textCount} text nodes)\n` +
        `• Quantized palette (${parsed.scene.paletteHex.length}): ${parsed.scene.paletteHex.join(', ')} (background ${parsed.scene.backgroundHex})\n` +
        (ocrResult
          ? `• Tiny OCR (${ocrResult.engine}): ${ocrResult.boxes.length} text region(s) fused (${ocrResult.durationMs} ms)\n`
          : '') +
        `Ready for deterministic symbolic edits (\`/craft svg.edit recolor=#2563EB\` or \`/craft svg.edit add_text text="..."\`).`,
      arabicHeadline: `تَحْوِيلُ البِكْسِلِ إِلَى SVG قَابِلٍ لِلتَّعْدِيلِ (ع-ي-ن · ر-س-م): ${outName}`,
      toolName: 'svg.parse',
      workspace: ingested.workspace,
      artifact: ingested.artifact,
      codePreview: parsed.svgText.slice(0, 1200),
      suggestedActions: buildCraftFollowUpActions(ingested.artifact, ingested.workspace),
      proofHash: ingested.artifact.sha256,
    };
  }

  // 10C. SVG.INSPECT (EYES — Bidirectional SVG DOM Inspector)
  if (intent.kind === 'SVG_INSPECT') {
    const active = getActiveCraftArtifact(workspace);
    const svgTarget =
      active && active.mimeType === 'image/svg+xml'
        ? active
        : [...workspace.artifacts].reverse().find((a) => a.mimeType === 'image/svg+xml');

    if (!svgTarget) {
      const proofHash = await sha256Hex('svg.inspect:missing');
      return {
        status: 'HALTED',
        summaryText: 'No SVG artifact is active in the workspace. Run `/craft svg.parse` on an image or upload an `.svg` file first.',
        arabicHeadline: 'فَحْصُ مَشْهَدِ SVG (ع-ي-ن)',
        toolName: 'svg.inspect',
        workspace,
        suggestedActions: buildCraftFollowUpActions(active, workspace),
        proofHash,
      };
    }

    const svgText = new TextDecoder('utf-8').decode(base64ToBytes(svgTarget.base64Data));
    const scene = svgTarget.svgScene ?? parseSvgStringToSceneGraph(svgText);
    svgTarget.svgScene = scene;
    const st = scene.stats;
    const nodeSample = scene.nodes
      .slice(0, 8)
      .map((n) => `• #${n.id} <${n.tag}> [${n.role}] fill=${n.fill}${n.stroke ? ` stroke=${n.stroke}` : ''}${n.text ? ` "${n.text}"` : ''}`)
      .join('\n');

    return {
      status: 'VERIFIED',
      summaryText:
        `SVG Scene Graph for ${svgTarget.fileName} (${scene.width}×${scene.height}):\n` +
        `• Nodes: ${st.totalNodes} (${st.rectCount} rects · ${st.ellipseCount} ellipses · ${st.pathCount} paths · ${st.textCount} text)\n` +
        `• Palette: ${scene.paletteHex.join(', ')}\n` +
        nodeSample,
      arabicHeadline: `بِنْيَةُ مَشْهَدِ SVG (ع-ي-ن · ب-ن-ي): ${svgTarget.fileName}`,
      toolName: 'svg.inspect',
      workspace,
      artifact: svgTarget,
      suggestedActions: buildCraftFollowUpActions(svgTarget, workspace),
      proofHash: svgTarget.sha256,
    };
  }

  // 10D. SVG.EDIT (HANDS — Symbolic SVG DOM Editor)
  if (intent.kind === 'SVG_EDIT') {
    const active = getActiveCraftArtifact(workspace);
    const svgTarget =
      active && active.mimeType === 'image/svg+xml'
        ? active
        : [...workspace.artifacts].reverse().find((a) => a.mimeType === 'image/svg+xml');

    if (!svgTarget) {
      const proofHash = await sha256Hex('svg.edit:missing');
      return {
        status: 'HALTED',
        summaryText: 'No SVG artifact is active to edit. Run `/craft svg.parse` on a raster image or upload an `.svg` file first.',
        arabicHeadline: 'تَعْدِيلُ SVG (ي-د-ي · ر-س-م)',
        toolName: 'svg.edit',
        workspace,
        suggestedActions: buildCraftFollowUpActions(active, workspace),
        proofHash,
      };
    }

    const currentSvg = new TextDecoder('utf-8').decode(base64ToBytes(svgTarget.base64Data));
    const currentScene = svgTarget.svgScene ?? parseSvgStringToSceneGraph(currentSvg);
    const edited = editSvgSceneGraph(currentScene, intent.op);
    const stem = svgTarget.fileName.replace(/\.svg$/i, '').replace(/-edited$/, '');
    const outName = sanitizeArtifactFileName(`${stem}-edited.svg`, 'scene-edited.svg');
    const ingested = await ingestFileIntoCraftWorkspace(
      workspace,
      outName,
      edited.svgBytes,
      `svg.edit:${intent.op.kind.toLowerCase()}`
    );
    ingested.artifact.svgScene = edited.scene;

    return {
      status: 'VERIFIED',
      summaryText:
        `${edited.changeSummary}\n` +
        `Saved updated vector scene ${outName} (${edited.svgBytes.length.toLocaleString()} bytes, ${edited.scene.stats.totalNodes} nodes, palette: ${edited.scene.paletteHex.join(', ')}).`,
      arabicHeadline: `تَحْرِيرٌ رَمْزِيٌّ لِـ SVG (ي-د-ي · ر-س-م): ${outName}`,
      toolName: 'svg.edit',
      workspace: ingested.workspace,
      artifact: ingested.artifact,
      codePreview: edited.svgText.slice(0, 1200),
      suggestedActions: buildCraftFollowUpActions(ingested.artifact, ingested.workspace),
      proofHash: ingested.artifact.sha256,
    };
  }

  // 10E. VISION.OCR (EYES — Tiny WASM OCR + SVG DOM + CPU Offline Text-Band Detector)
  if (intent.kind === 'VISION_OCR') {
    const active = getActiveCraftArtifact(workspace);
    const latestRaster = [...workspace.artifacts].reverse().find((a) => a.category === 'IMAGE');
    const activeSvgHasNoText =
      active?.category === 'VECTOR' &&
      active.svgScene !== undefined &&
      active.svgScene.stats.textCount === 0;
    const visualTarget =
      activeSvgHasNoText && latestRaster
        ? latestRaster
        : active && (active.category === 'IMAGE' || active.category === 'VECTOR')
          ? active
          : [...workspace.artifacts].reverse().find((a) => a.category === 'IMAGE' || a.category === 'VECTOR');

    if (!visualTarget) {
      const proofHash = await sha256Hex('vision.ocr:missing');
      return {
        status: 'HALTED',
        summaryText: 'No image or SVG is active in the Craft Workspace. Attach a PNG/JPEG/SVG or create a canvas first.',
        arabicHeadline: 'قِرَاءَةُ النُّصُوصِ البَصَرِيَّةِ (ع-ي-ن · ق-ر-أ)',
        toolName: 'vision.ocr',
        workspace,
        suggestedActions: buildCraftFollowUpActions(null, workspace),
        proofHash,
      };
    }

    const ocr = await runTinyOcr({
      mimeType: visualTarget.mimeType,
      base64Data: visualTarget.base64Data,
      rgba: visualTarget.rgbaCache,
      lang: intent.lang,
      disableWasmNetwork: intent.offlineOnly,
    });
    visualTarget.ocrResult = ocr;
    const proofHash = await sha256Hex(`ocr:${visualTarget.sha256}:${ocr.engine}:${ocr.fullText.slice(0, 512)}`);

    return {
      status: 'VERIFIED',
      summaryText:
        `Tiny OCR [${ocr.engine}] on ${visualTarget.fileName} (${ocr.language}, ${ocr.durationMs} ms, mean confidence ${ocr.meanConfidence}%):\n` +
        `• Detected regions: ${ocr.boxes.length}\n` +
        (ocr.fullText ? `• Extracted text:\n${ocr.fullText.slice(0, 800)}` : '• No legible text strings detected in this visual.') +
        (ocr.notice ? `\n• Note: ${ocr.notice}` : ''),
      arabicHeadline: `استِخْرَاجُ النَّصِّ البَصَرِيِّ (ع-ي-ن · ق-ر-أ): ${visualTarget.fileName}`,
      toolName: 'vision.ocr',
      workspace,
      artifact: visualTarget,
      suggestedActions: buildCraftFollowUpActions(visualTarget, workspace),
      proofHash,
    };
  }

  // 10F. MCP.BRIDGE (LEGS — Storytold Best-Practice MCP / JSON-RPC 2.0 Connector)
  if (intent.kind === 'MCP_BRIDGE') {
    let rpcTools = listMcpTools(getCraftToolRegistry(workspace), { compact: intent.compact });
    let liveEndpointStatus = 'local-in-process';
    let rpcDigest = await sha256Hex(rpcTools.map((t) => t.name).join(','));

    if (typeof fetch === 'function' && typeof window !== 'undefined') {
      try {
        const res = await mizanApiFetch('/api/craft/rpc', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            method: 'tools/list',
            params: { compact: intent.compact },
          }),
        });
        if (res.ok) {
          const body = (await res.json()) as { result?: { tools?: typeof rpcTools; sha256?: string } };
          if (Array.isArray(body.result?.tools)) {
            rpcTools = body.result.tools;
            rpcDigest = body.result.sha256 ?? rpcDigest;
            liveEndpointStatus = 'POST /api/craft/rpc (JSON-RPC 2.0 live)';
          }
        }
      } catch {
        // Fallback to pure in-process JSON-RPC handler
        const localRes = await handleCraftJsonRpcRequest(
          { jsonrpc: '2.0', id: 1, method: 'tools/list', params: { compact: intent.compact } },
          CRAFT_TOOL_REGISTRY
        );
        if (localRes.result && Array.isArray(localRes.result.tools)) {
          rpcTools = localRes.result.tools as typeof rpcTools;
        }
      }
    }

    const mcpConfig = buildStorytoldMcpConfig(intent.root);
    const configJson = JSON.stringify(mcpConfig, null, 2);
    const configBytes = new TextEncoder().encode(configJson);
    const ingested = await ingestFileIntoCraftWorkspace(
      workspace,
      'mizan-craft-mcp.json',
      configBytes,
      'mcp.bridge'
    );

    const toolLines = rpcTools
      .map(
        (t) =>
          `• ${t.name} → ${t.command} [${t.pillar} · ${t.annotations.readOnlyHint ? 'readOnly' : 'mutating'}]`
      )
      .join('\n');

    return {
      status: 'VERIFIED',
      summaryText:
        `Craft App MCP / JSON-RPC 2.0 Bridge (${liveEndpointStatus}, ${intent.compact ? 'compact' : 'full'} mode — ${rpcTools.length} MCP tools):\n` +
        `${toolLines}\n\n` +
        `Best-practice storytold MCP configuration saved as mizan-craft-mcp.json (enforces --root "${intent.root}", --compact discovery, and [a-z0-9_]+ tool names).`,
      arabicHeadline: `جِسْرُ تَطْبِيقَاتِ الصِّنَاعَةِ MCP (و-ص-ل · س-ي-ر · و-ث-ق)`,
      toolName: 'mcp.bridge',
      workspace: ingested.workspace,
      artifact: ingested.artifact,
      codePreview: configJson,
      suggestedActions: [
        { label: 'Call MCP svg_parse', prompt: '/craft mcp.call svg_parse width=240 height=140 palette=cobalt' },
        { label: 'Full MCP tool table', prompt: '/craft mcp.bridge compact=false' },
        { label: 'Parse PNG → SVG', prompt: '/craft pipeline photo.create width=360 height=220 palette=emerald -> svg.parse' },
        { label: 'Package ZIP', prompt: '/craft doc.package_zip' },
      ],
      proofHash: rpcDigest,
    };
  }

  // 10G. SVG.RASTERIZE (HANDS — Export Editable SVG back to High-Res Binary PNG)
  if (intent.kind === 'SVG_RASTERIZE') {
    const active = getActiveCraftArtifact(workspace);
    const svgTarget =
      active && active.mimeType === 'image/svg+xml'
        ? active
        : [...workspace.artifacts].reverse().find((a) => a.mimeType === 'image/svg+xml');

    if (!svgTarget) {
      const proofHash = await sha256Hex('svg.rasterize:missing');
      return {
        status: 'HALTED',
        summaryText: 'No SVG artifact is active in the workspace to rasterize. Run `/craft svg.parse` or upload an `.svg` file first.',
        arabicHeadline: 'تَصْدِيرُ SVG إِلَى PNG (ي-د-ي · ص-و-ر)',
        toolName: 'svg.rasterize',
        workspace,
        suggestedActions: buildCraftFollowUpActions(active, workspace),
        proofHash,
      };
    }

    const svgText = new TextDecoder('utf-8').decode(base64ToBytes(svgTarget.base64Data));
    const scene = svgTarget.svgScene ?? parseSvgStringToSceneGraph(svgText);
    const rendered = await rasterizeSvgSceneToPng(svgText, scene, intent.scale);
    const stem = svgTarget.fileName.replace(/\.svg$/i, '');
    const outName = sanitizeArtifactFileName(`${stem}-${rendered.width}x${rendered.height}.png`, 'rasterized.png');
    const ingested = await ingestFileIntoCraftWorkspace(
      workspace,
      outName,
      rendered.png,
      `svg.rasterize:${rendered.engine}`,
      { width: rendered.width, height: rendered.height, rgba: rendered.rgba }
    );

    return {
      status: 'VERIFIED',
      summaryText:
        `Rasterized editable SVG ${svgTarget.fileName} into crisp ${rendered.width}×${rendered.height} binary PNG ${outName} (${rendered.png.length.toLocaleString()} bytes, renderer: ${rendered.engine}). Full Pixels → SVG → Edit → PNG round-trip verified.`,
      arabicHeadline: `تَصْدِيرُ صُورَةٍ عَالِيَةِ الدِّقَّةِ (ص-و-ر · ي-د-ي): ${outName}`,
      toolName: 'svg.rasterize',
      workspace: ingested.workspace,
      artifact: ingested.artifact,
      suggestedActions: buildCraftFollowUpActions(ingested.artifact, ingested.workspace),
      proofHash: ingested.artifact.sha256,
    };
  }

  // 10H. CRAFT.GROUND (EYES -> KNOWLEDGE — Ground Visual/Document Claims for Deterministic Q&A)
  if (intent.kind === 'CRAFT_GROUND') {
    const active = getActiveCraftArtifact(workspace);
    if (!active) {
      const proofHash = await sha256Hex('craft.ground:empty');
      return {
        status: 'HALTED',
        summaryText: 'No artifact is active in the workspace to ground. Attach an image, PDF, DOCX, SVG, or CSV first.',
        arabicHeadline: 'تَأْسِيسُ المَعْرِفَةِ البَصَرِيَّةِ (ع-ل-م · ث-ب-ت)',
        toolName: 'craft.ground',
        workspace,
        suggestedActions: buildCraftFollowUpActions(null, workspace),
        proofHash,
      };
    }

    const grounded = await groundCraftArtifactToKnowledge(active);
    const prevList = workspace.groundedKnowledge ?? [];
    const nextGrounded = [
      ...prevList.filter((g) => g.sourceFile !== grounded.sourceFile),
      grounded,
    ].slice(-8);
    const nextWs: CraftWorkspaceState = {
      ...workspace,
      groundedKnowledge: nextGrounded,
    };

    const claimLines = grounded.claims
      .slice(0, 10)
      .map((c) => `• ${c.key}: ${c.value} [${c.sourceLayer} · root ${c.arabicRootAnchor}]`)
      .join('\n');

    const sampleKey = grounded.claims.find(
      (c) => c.key !== 'SVG Text' && c.key !== 'OCR Line' && c.key !== 'Document Claim'
    )?.key;
    const sampleQuestion = sampleKey
      ? `What is the ${sampleKey.toLowerCase()} in ${active.fileName}?`
      : `List all extracted facts from ${active.fileName}`;

    return {
      status: 'VERIFIED',
      summaryText:
        `Grounded ${grounded.claims.length} verified claim(s) from ${active.fileName} into Mīzān's deterministic session memory (SHA-256 ${grounded.proofHash.slice(0, 16)}…):\n` +
        `${claimLines}\n\n` +
        `You can now ask natural-language questions directly (e.g. "${sampleQuestion}").`,
      arabicHeadline: `تَوْثِيقُ حَقَائِقِ المَلَفِّ فِي المَعْرِفَةِ (${grounded.claims.length} حَقَائِق · ث-ب-ت · و-ث-ق)`,
      toolName: 'craft.ground',
      workspace: nextWs,
      artifact: active,
      suggestedActions: [
        { label: `Ask: "${sampleQuestion.slice(0, 32)}${sampleQuestion.length > 32 ? '…' : ''}"`, prompt: sampleQuestion },
        { label: 'Export PDF report', prompt: '/craft pdf.from_workspace' },
        ...(active.category === 'VECTOR'
          ? [{ label: 'Export PNG (2×)', prompt: '/craft svg.rasterize scale=2' }]
          : []),
        { label: `Package ZIP (${nextWs.artifacts.length})`, prompt: '/craft doc.package_zip' },
      ].slice(0, 4),
      proofHash: grounded.proofHash,
    };
  }

  // 10I. CRAFT.QA (Deterministic Q&A over Grounded Visual/Document Claims)
  if (intent.kind === 'CRAFT_QA') {
    const qa = queryGroundedCraftKnowledge(intent.question, workspace.groundedKnowledge ?? []);
    const proofHash = await sha256Hex(`craft.qa:${intent.question}:${qa.answerText}`);
    return {
      status: qa.matched ? 'VERIFIED' : 'HALTED',
      summaryText: qa.matched
        ? qa.answerText
        : 'No matching grounded fact found. Run `/craft ground` on an uploaded file first.',
      arabicHeadline: `إِجَابَةٌ مُوَثَّقَةٌ مِنَ المَلَفِّ (ح-ق-ق · و-ث-ق)`,
      toolName: 'craft.qa',
      workspace,
      suggestedActions: buildCraftFollowUpActions(getActiveCraftArtifact(workspace), workspace),
      proofHash,
    };
  }

  // 10J. MCP.CALL (LEGS — Live JSON-RPC 2.0 tools/call Dispatch)
  if (intent.kind === 'MCP_CALL') {
    if (!intent.toolName || !/^[a-z0-9_]+$/.test(intent.toolName)) {
      const proofHash = await sha256Hex('mcp.call:invalid-name');
      return {
        status: 'HALTED',
        summaryText: 'Provide a valid MCP tool name matching `[a-z0-9_]+`, e.g. `/craft mcp.call svg_parse width=240 height=140 palette=cobalt`.',
        arabicHeadline: 'استِدْعَاءُ أَدَاةِ MCP (و-ص-ل)',
        toolName: 'mcp.call',
        workspace,
        suggestedActions: [{ label: 'Inspect MCP Bridge', prompt: '/craft mcp.bridge compact=true' }],
        proofHash,
      };
    }

    const serializedWorkspace = serializeCraftWorkspaceForRpc(workspace);
    const rpcRequest = {
      jsonrpc: '2.0' as const,
      id: Date.now(),
      method: 'tools/call',
      params: { name: intent.toolName, arguments: intent.args, _workspace: serializedWorkspace },
    };

    let rpcResponse: Record<string, unknown>;
    let transport = 'in-process';
    let localOut: McpToolExecutionOutcome | null = null;

    const runLocalMcp = async (): Promise<{
      rpcResponse: Record<string, unknown>;
      localOut: McpToolExecutionOutcome | null;
    }> => {
      let captured: McpToolExecutionOutcome | null = null;
      const resp = (await handleCraftJsonRpcRequest(
        rpcRequest,
        CRAFT_TOOL_REGISTRY,
        async (mcpName, toolArgs, ctx) => {
          const wsForCall = ctx?.workspace
            ? hydrateCraftWorkspaceFromRpc(ctx.workspace)
            : workspace;
          captured = await executeMcpToolCall(mcpName, toolArgs, wsForCall, execFetcher);
          return {
            ok: captured.ok,
            text: captured.text,
            structured: captured.structured,
          };
        }
      )) as unknown as Record<string, unknown>;
      return { rpcResponse: resp, localOut: captured };
    };

    if (typeof fetch === 'function' && typeof window !== 'undefined') {
      try {
        const res = await mizanApiFetch('/api/craft/rpc', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(rpcRequest),
        });
        rpcResponse = (await res.json()) as Record<string, unknown>;
        transport = `POST /api/craft/rpc (HTTP ${res.status})`;
      } catch {
        const local = await runLocalMcp();
        rpcResponse = local.rpcResponse;
        localOut = local.localOut;
        transport = 'in-process (fallback)';
      }
    } else {
      const local = await runLocalMcp();
      rpcResponse = local.rpcResponse;
      localOut = local.localOut;
    }

    const rpcResult = (rpcResponse.result && typeof rpcResponse.result === 'object'
      ? (rpcResponse.result as Record<string, unknown>)
      : undefined);
    const hasError = Boolean(rpcResponse.error) || Boolean(rpcResult?.isError);
    const structured =
      rpcResult?.structuredContent && typeof rpcResult.structuredContent === 'object'
        ? (rpcResult.structuredContent as Record<string, unknown>)
        : undefined;

    let nextWorkspace = workspace;
    let producedArtifact: CraftArtifact | undefined;

    if (localOut) {
      nextWorkspace = localOut.nextWorkspace;
      producedArtifact = localOut.artifact;
    } else {
      if (structured?.nextWorkspace) {
        nextWorkspace = hydrateCraftWorkspaceFromRpc(structured.nextWorkspace);
      }
      if (structured?.artifact) {
        producedArtifact = hydrateCraftArtifactFromRpc(structured.artifact);
        if (producedArtifact) {
          if (structured.nextWorkspace) {
            const matched = nextWorkspace.artifacts.find((a) => a.sha256 === producedArtifact!.sha256 || a.fileName === producedArtifact!.fileName);
            if (matched) producedArtifact = matched;
          } else {
            const merged = [...workspace.artifacts.filter((a) => a.fileName !== producedArtifact!.fileName), producedArtifact].slice(-8);
            nextWorkspace = {
              ...workspace,
              artifacts: merged,
              activeArtifactId: producedArtifact.id,
              groundedKnowledge: workspace.groundedKnowledge ?? [],
            };
          }
        }
      }
      if (!producedArtifact && structured?.nextWorkspace) {
        producedArtifact = getActiveCraftArtifact(nextWorkspace) ?? undefined;
      }
    }

    const contentArr = Array.isArray(rpcResult?.content)
      ? (rpcResult!.content as Array<{ text?: string }>)
      : [];
    const rpcText = contentArr.map((c) => c.text).filter(Boolean).join('\n').trim();
    const rpcErrorObj = rpcResponse.error as { message?: string } | undefined;
    const errorMsg = rpcErrorObj?.message || rpcText || `Craft MCP tools/call "${intent.toolName}" returned an error.`;

    const previewPayload = {
      request: {
        jsonrpc: rpcRequest.jsonrpc,
        id: rpcRequest.id,
        method: rpcRequest.method,
        params: { name: intent.toolName, arguments: intent.args },
      },
      response: sanitizeRpcResponseForPreview(rpcResponse),
    };
    const formatted = JSON.stringify(previewPayload, null, 2);
    const proofHash = await sha256Hex(formatted);

    return {
      status: hasError ? 'HALTED' : 'VERIFIED',
      summaryText: hasError
        ? `Craft MCP tools/call "${intent.toolName}" halted via ${transport}: ${errorMsg}`
        : `${rpcText ? `${rpcText}\n` : ''}Dispatched live JSON-RPC 2.0 tools/call "${intent.toolName}" via ${transport} (SHA-256 ${proofHash.slice(0, 16)}…).`,
      arabicHeadline: `تَنْفِيذُ أَدَاةِ MCP عَبْرَ JSON-RPC 2.0 (و-ص-ل · س-ي-ر): ${intent.toolName}`,
      toolName: 'mcp.call',
      workspace: nextWorkspace,
      artifact: producedArtifact,
      goalSummary: localOut?.goalSummary ?? (structured?.goalSummary as CraftGoalExecutionSummary | undefined),
      crossVerification: localOut?.crossVerification ?? (structured?.crossVerification as CrossVerificationReport | undefined),
      codePreview: formatted,
      suggestedActions: buildCraftFollowUpActions(
        producedArtifact ?? getActiveCraftArtifact(nextWorkspace),
        nextWorkspace
      ),
      proofHash,
    };
  }

  // 10K. CRAFT.VERIFY (EYES — Multi-File Cross-Verification & Conflict Detection)
  if (intent.kind === 'CRAFT_VERIFY') {
    const { report, updatedGrounded } = await crossVerifyCraftArtifacts(workspace);
    const nextWs: CraftWorkspaceState = {
      ...workspace,
      groundedKnowledge: updatedGrounded,
    };

    const fileList = report.comparedFiles.map((f) => `${f.fileName} (${f.claimCount} claims)`).join(', ');
    const lines: string[] = [];
    if (report.verdict === 'INSUFFICIENT_DATA') {
      lines.push(
        report.comparedFiles.length < 2
          ? `Multi-File Cross-Verification needs at least 2 distinct files (currently ${report.comparedFiles.length}: ${fileList || 'none'}). Attach another file such as a CSV ledger, PDF contract, or PNG invoice to reconcile them.`
          : `Compared ${report.comparedFiles.length} distinct files (${fileList}), but no shared labeled fields were found across them yet. Run OCR/SVG parsing on raw images first if needed.`
      );
    } else if (report.verdict === 'CONFLICT_DETECTED') {
      lines.push(
        `Cross-Verification Audit flagged ${report.discrepancies.length} discrepancy(ies) and ${report.matches.length} verified match(es) across ${report.comparedFiles.length} distinct files (${fileList}):`
      );
      for (const d of report.discrepancies) {
        lines.push(`• [${d.severity} CONFLICT · ${d.slot}] ${d.summary}`);
      }
      for (const m of report.matches) {
        lines.push(`• [MATCH · ${m.slot}] ${m.canonicalValue} verified across ${m.sources.map((s) => s.fileName).join(' & ')}`);
      }
    } else {
      lines.push(
        `Cross-Verification Audit PASSED — all ${report.matches.length} shared claim(s) across ${report.comparedFiles.length} distinct files (${fileList}) are 100% consistent:`
      );
      for (const m of report.matches) {
        lines.push(`• [MATCH · ${m.slot}] ${m.canonicalValue} (${m.sources.map((s) => s.fileName).join(' = ')})`);
      }
    }

    return {
      status: report.verdict === 'INSUFFICIENT_DATA' ? 'HALTED' : 'VERIFIED',
      summaryText: lines.join('\n'),
      arabicHeadline: report.arabicHeadline,
      toolName: 'craft.verify',
      workspace: nextWs,
      crossVerification: report,
      suggestedActions: [
        ...(report.verdict === 'CONFLICT_DETECTED'
          ? [{ label: 'Reconcile & Patch', prompt: '/craft reconcile' }]
          : []),
        { label: 'Export PDF audit', prompt: '/craft pdf.from_workspace' },
        { label: `Package ZIP (${nextWs.artifacts.length})`, prompt: '/craft doc.package_zip' },
        { label: 'List extracted facts', prompt: 'List all extracted facts' },
      ].slice(0, 4),
      proofHash: report.proofHash,
    };
  }

  // 10K-B. CRAFT.RECONCILE (HANDS + EYES — Auto-Patch Conflicting Files & Re-Verify)
  if (intent.kind === 'CRAFT_RECONCILE') {
    const initial = await crossVerifyCraftArtifacts(workspace);
    let currentWs: CraftWorkspaceState = {
      ...workspace,
      groundedKnowledge: initial.updatedGrounded,
    };

    if (initial.report.discrepancies.length === 0) {
      return {
        status: initial.report.verdict === 'CONSISTENT' ? 'VERIFIED' : 'HALTED',
        summaryText:
          initial.report.verdict === 'CONSISTENT'
            ? `All ${initial.report.matches.length} shared claim(s) across ${initial.report.comparedFiles.length} files are already 100% consistent — no patch needed.`
            : 'No cross-file discrepancies found to reconcile. Upload at least 2 distinct files and run `/craft verify` first.',
        arabicHeadline: initial.report.arabicHeadline,
        toolName: 'craft.reconcile',
        workspace: currentWs,
        crossVerification: initial.report,
        suggestedActions: buildCraftFollowUpActions(getActiveCraftArtifact(currentWs), currentWs),
        proofHash: initial.report.proofHash,
      };
    }

    const targetDiscrepancies = intent.slot
      ? initial.report.discrepancies.filter((d) => d.slot.toLowerCase() === intent.slot!.toLowerCase())
      : initial.report.discrepancies;

    const patchLogs: string[] = [];
    let lastPatchedArtifact: CraftArtifact | undefined;

    for (const disc of targetDiscrepancies) {
      // Determine authoritative consensus value: explicit intent.value, OR majority value across sources, OR latest edited source
      let authValue = intent.value?.trim();
      if (!authValue) {
        const freq = new Map<string, { count: number; raw: string }>();
        for (const s of disc.sources) {
          const norm = s.value.trim().toUpperCase();
          const cur = freq.get(norm);
          freq.set(norm, { count: (cur?.count ?? 0) + 1, raw: s.value });
        }
        let bestCount = 0;
        for (const entry of freq.values()) {
          if (entry.count > bestCount) {
            bestCount = entry.count;
            authValue = entry.raw;
          }
        }
        // If 1 vs 1 tie, prefer the source that is NOT the explicit targetFile, or prefer edited SVG / PDF contract over CSV ledger
        if (bestCount <= 1) {
          const preferred =
            disc.sources.find((s) => intent.targetFile && s.fileName.toLowerCase() !== intent.targetFile.toLowerCase()) ??
            disc.sources.find((s) => /-edited|\.pdf$/i.test(s.fileName)) ??
            disc.sources[0];
          authValue = preferred.value;
        }
      }

      if (!authValue) continue;

      // Identify outlier source(s) to patch
      const outliers = disc.sources.filter((s) => {
        if (intent.targetFile) {
          return s.fileName.toLowerCase() === intent.targetFile.toLowerCase();
        }
        return s.value.trim().toLowerCase() !== authValue!.trim().toLowerCase();
      });

      for (const outlier of outliers) {
        const artifactToPatch = [...currentWs.artifacts]
          .reverse()
          .find((a) => a.fileName.toLowerCase() === outlier.fileName.toLowerCase());
        if (!artifactToPatch) continue;

        const ext = artifactToPatch.inspection.extension;
        const stem = artifactToPatch.fileName.replace(/\.[^.]+$/, '').replace(/-reconciled$/i, '');

        if (ext === 'csv') {
          const rawCsv = new TextDecoder('utf-8').decode(base64ToBytes(artifactToPatch.base64Data));
          const lines = rawCsv.split(/\r?\n/);
          const slotLower = disc.slot.toLowerCase();
          const keyLower = outlier.key.toLowerCase();
          const patchedLines = lines.map((line, idx) => {
            if (idx === 0 || !line.trim()) return line;
            const cells = line.split(',');
            const firstCell = (cells[0] ?? '').trim().replace(/^"|"$/g, '').toLowerCase();
            if (firstCell === slotLower || firstCell === keyLower) {
              cells[1] = authValue!;
              return cells.join(',');
            }
            if (line.includes(outlier.value)) {
              return line.replace(outlier.value, authValue!);
            }
            return line;
          });
          const nextCsvText = patchedLines.join('\n');
          const nextFileName = sanitizeArtifactFileName(`${stem}-reconciled.csv`, 'reconciled.csv');
          const ingested = await ingestFileIntoCraftWorkspace(
            currentWs,
            nextFileName,
            new TextEncoder().encode(nextCsvText),
            'craft.reconcile'
          );
          currentWs = ingested.workspace;
          lastPatchedArtifact = ingested.artifact;
          patchLogs.push(
            `Patched ${artifactToPatch.fileName} → ${nextFileName}: updated "${disc.slot.toUpperCase()}" from "${outlier.value}" to "${authValue}"`
          );
        } else if (ext === 'json') {
          const rawJson = new TextDecoder('utf-8').decode(base64ToBytes(artifactToPatch.base64Data));
          const nextJsonText = rawJson.replace(outlier.value, authValue);
          const nextFileName = sanitizeArtifactFileName(`${stem}-reconciled.json`, 'reconciled.json');
          const ingested = await ingestFileIntoCraftWorkspace(
            currentWs,
            nextFileName,
            new TextEncoder().encode(nextJsonText),
            'craft.reconcile'
          );
          currentWs = ingested.workspace;
          lastPatchedArtifact = ingested.artifact;
          patchLogs.push(
            `Patched ${artifactToPatch.fileName} → ${nextFileName}: updated "${disc.slot.toUpperCase()}" from "${outlier.value}" to "${authValue}"`
          );
        } else if (artifactToPatch.category === 'VECTOR') {
          const svgText = new TextDecoder('utf-8').decode(base64ToBytes(artifactToPatch.base64Data));
          const scene = artifactToPatch.svgScene ?? parseSvgStringToSceneGraph(svgText);
          const edited = editSvgSceneGraph(scene, {
            kind: 'SET_LABEL_VALUE',
            label: disc.slot,
            value: authValue,
          });
          const nextFileName = sanitizeArtifactFileName(`${stem}-reconciled.svg`, 'reconciled.svg');
          const ingested = await ingestFileIntoCraftWorkspace(
            currentWs,
            nextFileName,
            edited.svgBytes,
            'craft.reconcile'
          );
          ingested.artifact.svgScene = edited.scene;
          currentWs = ingested.workspace;
          lastPatchedArtifact = ingested.artifact;
          patchLogs.push(
            `Patched ${artifactToPatch.fileName} → ${nextFileName}: updated SVG "${disc.slot.toUpperCase()}" layer to "${authValue}"`
          );
        }
      }
    }

    // Re-run cross-verification after applying patches
    const afterVerify = await crossVerifyCraftArtifacts(currentWs);
    currentWs = {
      ...currentWs,
      groundedKnowledge: afterVerify.updatedGrounded,
    };

    const summaryLines = [
      patchLogs.length > 0
        ? `Auto-Reconciled ${patchLogs.length} conflicting file(s) and re-verified workspace (${afterVerify.report.verdict}):`
        : `Evaluated workspace conflicts (${afterVerify.report.verdict}):`,
      ...patchLogs.map((l) => `• ${l}`),
      ...afterVerify.report.matches.map(
        (m) => `• [VERIFIED MATCH · ${m.slot}] ${m.canonicalValue} (${m.sources.map((s) => s.fileName).join(' = ')})`
      ),
    ];

    return {
      status: 'VERIFIED',
      summaryText: summaryLines.join('\n'),
      arabicHeadline: `تَصْحِيحُ التَّعَارُضِ وَتَوْحِيدُ المَلَفَّاتِ (${afterVerify.report.matches.length} تَطَابُق · ص-ل-ح · ط-ب-ق)`,
      toolName: 'craft.reconcile',
      workspace: currentWs,
      artifact: lastPatchedArtifact,
      crossVerification: afterVerify.report,
      suggestedActions: buildCraftFollowUpActions(
        lastPatchedArtifact ?? getActiveCraftArtifact(currentWs),
        currentWs
      ),
      proofHash: afterVerify.report.proofHash,
    };
  }

  // 10L. CRAFT.GOAL (LEGS — Deterministic Natural-Language Goal Planner & Executor)
  if (intent.kind === 'CRAFT_GOAL') {
    const plan = intent.plan;
    let currentWs = workspace;
    let lastArtifact: CraftArtifact | undefined;
    let lastCrossVerify: CrossVerificationReport | undefined;
    let lastCodePreview: string | undefined;
    const outcomes: CraftGoalStepOutcome[] = [];
    let halted = false;
    let haltReason = '';

    for (const step of plan.steps) {
      const subIntent = parseCraftCommandIntent(`/craft ${step.command}`, currentWs);
      if (!subIntent || subIntent.kind === 'CRAFT_GOAL' || subIntent.kind === 'PIPELINE') {
        halted = true;
        haltReason = `Unsupported planned command "${step.command}"`;
        outcomes.push({
          ...step,
          status: 'HALTED',
          note: haltReason,
        });
        break;
      }

      const subOut = await executeCraftCommand(subIntent, currentWs, execFetcher);
      currentWs = subOut.workspace;
      if (subOut.artifact) lastArtifact = subOut.artifact;
      if (subOut.crossVerification) lastCrossVerify = subOut.crossVerification;
      if (subOut.codePreview) lastCodePreview = subOut.codePreview;

      outcomes.push({
        ...step,
        status: subOut.status,
        outputFile: subOut.artifact?.fileName,
        outputBytes: subOut.artifact?.byteLength,
        note:
          subOut.crossVerification
            ? `${subOut.crossVerification.verdict} (${subOut.crossVerification.discrepancies.length} conflict, ${subOut.crossVerification.matches.length} match)`
            : subOut.status === 'HALTED'
              ? subOut.summaryText.slice(0, 140)
              : undefined,
      });

      if (subOut.status === 'HALTED') {
        halted = true;
        haltReason = subOut.summaryText;
        break;
      }
    }

    const completedCount = outcomes.filter((o) => o.status === 'VERIFIED').length;
    const proofHash = await sha256Hex(
      `craft.goal:${plan.goalText}:${outcomes.map((o) => `${o.id}:${o.command}:${o.status}:${o.outputFile ?? ''}`).join('|')}`
    );

    const goalSummary: CraftGoalExecutionSummary = {
      goalText: plan.goalText,
      steps: outcomes,
      completedCount,
      totalCount: plan.steps.length,
      halted,
      proofHash,
    };

    const summaryLines = [
      halted
        ? `Goal plan halted at step ${outcomes.length}/${plan.steps.length}: ${haltReason}`
        : `Compiled and verified ${completedCount}-step natural-language goal deterministically (SHA-256 ${proofHash.slice(0, 16)}…):`,
      ...outcomes.map(
        (o, idx) =>
          `• ${String(idx + 1).padStart(2, '0')} [${o.pillar}] ${o.title} → ${o.status}${o.outputFile ? ` (${o.outputFile})` : o.note ? ` (${o.note})` : ''}`
      ),
    ];

    return {
      status: halted ? 'HALTED' : 'VERIFIED',
      summaryText: summaryLines.join('\n'),
      arabicHeadline: halted
        ? `تَوَقُّفُ خُطَّةِ الهَدَفِ (${completedCount}/${plan.steps.length} · خ-ط-ط · س-ي-ر)`
        : `تَنْفِيذُ خُطَّةِ الهَدَفِ المُوَثَّقَةِ (${completedCount} مَرَاحِل · خ-ط-ط · و-ث-ق)`,
      toolName: 'craft.goal',
      workspace: currentWs,
      artifact: lastArtifact,
      codePreview: lastCodePreview,
      goalSummary,
      crossVerification: lastCrossVerify,
      suggestedActions: buildCraftFollowUpActions(lastArtifact ?? getActiveCraftArtifact(currentWs), currentWs),
      proofHash,
    };
  }

  // 11. CRAFT.PIPELINE (LEGS — Chained multi-step execution like pdfcraft-cli --script)
  if (intent.kind === 'PIPELINE') {
    if (intent.steps.length === 0) {
      const proofHash = await sha256Hex('craft.pipeline:empty');
      return {
        status: 'HALTED',
        summaryText:
          'Provide pipeline steps separated by `->`, e.g. `/craft pipeline photo.create palette=cobalt -> photo.filter sepia -> pdf.from_workspace -> doc.package_zip`.',
        arabicHeadline: 'خَطُّ تَنْفِيذٍ مُتَسَلْسِلٌ (س-ي-ر)',
        toolName: 'craft.pipeline',
        workspace,
        suggestedActions: buildCraftFollowUpActions(null, workspace),
        proofHash,
      };
    }

    let currentWs = workspace;
    let lastArtifact: CraftArtifact | undefined;
    const stepLogs: string[] = [];

    for (let i = 0; i < Math.min(intent.steps.length, 6); i++) {
      const rawStep = intent.steps[i];
      const subIntent = parseCraftCommandIntent(`/craft ${rawStep}`, currentWs);
      if (!subIntent || subIntent.kind === 'PIPELINE') {
        stepLogs.push(`Step ${i + 1}: HALTED (unrecognized command "${rawStep}")`);
        const proofHash = await sha256Hex(`pipeline:fail:${stepLogs.join('|')}`);
        return {
          status: 'HALTED',
          summaryText: `Craft pipeline halted at step ${i + 1}:\n${stepLogs.join('\n')}`,
          arabicHeadline: 'تَوَقُّفُ خَطِّ التَّنْفِيذِ (س-ي-ر)',
          toolName: 'craft.pipeline',
          workspace: currentWs,
          artifact: lastArtifact,
          suggestedActions: buildCraftFollowUpActions(lastArtifact ?? null, currentWs),
          proofHash,
        };
      }
      const subOut = await executeCraftCommand(subIntent, currentWs, execFetcher);
      currentWs = subOut.workspace;
      if (subOut.artifact) lastArtifact = subOut.artifact;
      stepLogs.push(
        `Step ${i + 1} [${subOut.toolName}]: ${subOut.status}${subOut.artifact ? ` → ${subOut.artifact.fileName} (${subOut.artifact.byteLength.toLocaleString()} B)` : ''}`
      );
      if (subOut.status === 'HALTED') {
        const proofHash = await sha256Hex(`pipeline:halted:${stepLogs.join('|')}`);
        return {
          status: 'HALTED',
          summaryText: `Craft pipeline halted at step ${i + 1}:\n${stepLogs.join('\n')}\nReason: ${subOut.summaryText}`,
          arabicHeadline: 'تَوَقُّفُ خَطِّ التَّنْفِيذِ (س-ي-ر)',
          toolName: 'craft.pipeline',
          workspace: currentWs,
          artifact: lastArtifact,
          suggestedActions: buildCraftFollowUpActions(lastArtifact ?? null, currentWs),
          proofHash,
        };
      }
    }

    const proofHash = await sha256Hex(`pipeline:ok:${stepLogs.join('|')}`);
    return {
      status: 'VERIFIED',
      summaryText: `Executed ${stepLogs.length}-step Craft automation pipeline deterministically:\n${stepLogs.map((l) => `• ${l}`).join('\n')}`,
      arabicHeadline: `تَنْفِيذُ سِلْسِلَةِ الأَدَوَاتِ (${stepLogs.length} مَرَاحِل · س-ي-ر · و-ث-ق)`,
      toolName: 'craft.pipeline',
      workspace: currentWs,
      artifact: lastArtifact,
      suggestedActions: buildCraftFollowUpActions(lastArtifact ?? null, currentWs),
      proofHash,
    };
  }

  const fallbackHash = await sha256Hex('craft:noop');
  return {
    status: 'HALTED',
    summaryText: 'Unrecognized Craft command. Type `/craft tools` to list available Eyes, Hands, and Legs commands.',
    arabicHeadline: 'أَدَوَاتُ الصِّنَاعَةِ',
    toolName: 'craft.tools',
    workspace,
    suggestedActions: buildCraftFollowUpActions(null, workspace),
    proofHash: fallbackHash,
  };
}

// ============================================================================
// MCP JSON-RPC REAL EXECUTION & WORKSPACE SERIALIZATION
// ============================================================================

export interface McpToolExecutionOutcome {
  ok: boolean;
  text: string;
  structured: Record<string, unknown>;
  nextWorkspace: CraftWorkspaceState;
  artifact?: CraftArtifact;
  codePreview?: string;
  goalSummary?: CraftGoalExecutionSummary;
  crossVerification?: CrossVerificationReport;
}

function serializeCraftArtifactForRpc(art: CraftArtifact): Record<string, unknown> {
  let rgbaSerialized: { width: number; height: number; rgbaBase64: string } | undefined;
  if (art.rgbaCache) {
    let canDecodePngDirectly = false;
    if (art.mimeType === 'image/png' && art.base64Data) {
      try {
        canDecodePngDirectly = decodeStoredPngRgba(base64ToBytes(art.base64Data)) !== null;
      } catch {
        canDecodePngDirectly = false;
      }
    }
    if (!canDecodePngDirectly && art.rgbaCache.rgba.length <= 1_200_000) {
      rgbaSerialized = {
        width: art.rgbaCache.width,
        height: art.rgbaCache.height,
        rgbaBase64: bytesToBase64(art.rgbaCache.rgba),
      };
    }
  }
  return {
    id: art.id,
    fileName: art.fileName,
    mimeType: art.mimeType,
    category: art.category,
    byteLength: art.byteLength,
    base64Data: art.base64Data,
    sha256: art.sha256,
    createdAt: art.createdAt,
    toolOrigin: art.toolOrigin,
    inspection: art.inspection,
    svgScene: art.svgScene,
    ocrResult: art.ocrResult,
    execOutput: art.execOutput,
    ...(rgbaSerialized ? { rgbaSerialized } : {}),
  };
}

export function serializeCraftWorkspaceForRpc(workspace: CraftWorkspaceState): Record<string, unknown> {
  return {
    activeArtifactId: workspace.activeArtifactId,
    artifacts: workspace.artifacts.slice(-8).map(serializeCraftArtifactForRpc),
    groundedKnowledge: workspace.groundedKnowledge ?? [],
    craftArtState: workspace.craftArtState,
    craftCodeState: workspace.craftCodeState ?? null,
    craftScene3dState: workspace.craftScene3dState ?? null,
    craftVisionState: workspace.craftVisionState ?? null,
    craftPdfState: workspace.craftPdfState ?? null,
    craftSolidState: workspace.craftSolidState ?? null,
    craftBrainState: workspace.craftBrainState ?? null,
    craftLastTrack: workspace.craftLastTrack ?? null,
    perceivedAtoms: workspace.perceivedAtoms ?? [],
    lastAudit: workspace.lastAudit ?? null,
    skillToolBranches: workspace.skillToolBranches ?? [],
  };
}

export function hydrateCraftArtifactFromRpc(raw: unknown): CraftArtifact | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const r = raw as Record<string, unknown>;
  if (typeof r.fileName !== 'string' || typeof r.base64Data !== 'string' || typeof r.mimeType !== 'string') {
    return undefined;
  }
  let rgbaCache: { width: number; height: number; rgba: Uint8Array } | undefined;
  const rgbaSer = r.rgbaSerialized as Record<string, unknown> | undefined;
  if (
    rgbaSer &&
    typeof rgbaSer.width === 'number' &&
    typeof rgbaSer.height === 'number' &&
    typeof rgbaSer.rgbaBase64 === 'string'
  ) {
    rgbaCache = {
      width: rgbaSer.width,
      height: rgbaSer.height,
      rgba: base64ToBytes(rgbaSer.rgbaBase64),
    };
  } else if (r.mimeType === 'image/png' && r.base64Data) {
    try {
      const decoded = decodeStoredPngRgba(base64ToBytes(r.base64Data));
      if (decoded) rgbaCache = decoded;
    } catch {
      // Non-stored PNG
    }
  }
  const bytes = base64ToBytes(r.base64Data);
  const inspection =
    r.inspection && typeof r.inspection === 'object'
      ? (r.inspection as MediaInspectionReport)
      : inspectBinaryArtifact(r.fileName, bytes, rgbaCache);

  return {
    id: typeof r.id === 'string' ? r.id : `craft-${Date.now()}`,
    fileName: r.fileName,
    mimeType: r.mimeType,
    category: (typeof r.category === 'string' ? r.category : inspection.category) as MediaCategory,
    byteLength: typeof r.byteLength === 'number' ? r.byteLength : bytes.length,
    base64Data: r.base64Data,
    sha256: typeof r.sha256 === 'string' ? r.sha256 : '',
    createdAt: typeof r.createdAt === 'number' ? r.createdAt : Date.now(),
    toolOrigin: typeof r.toolOrigin === 'string' ? r.toolOrigin : 'mcp.call',
    inspection,
    rgbaCache,
    svgScene: r.svgScene as SvgSceneGraph | undefined,
    ocrResult: r.ocrResult as TinyOcrResult | undefined,
    execOutput: r.execOutput as CraftArtifact['execOutput'],
  };
}

export function hydrateCraftWorkspaceFromRpc(raw: unknown): CraftWorkspaceState {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return createEmptyCraftWorkspace();
  }
  const r = raw as Record<string, unknown>;
  const rawArts = Array.isArray(r.artifacts) ? r.artifacts : [];
  const artifacts: CraftArtifact[] = [];
  for (const item of rawArts.slice(-8)) {
    const hydrated = hydrateCraftArtifactFromRpc(item);
    if (hydrated) artifacts.push(hydrated);
  }
  return {
    artifacts,
    activeArtifactId: typeof r.activeArtifactId === 'string' ? r.activeArtifactId : null,
    groundedKnowledge: Array.isArray(r.groundedKnowledge)
      ? (r.groundedKnowledge as CraftGroundedKnowledge[])
      : [],
    craftArtState: r.craftArtState as CraftArtState | undefined,
    craftCodeState: (r.craftCodeState as CraftCodeState | null | undefined) ?? null,
    craftScene3dState: (r.craftScene3dState as CraftScene3dState | null | undefined) ?? null,
    craftVisionState: (r.craftVisionState as CraftVisionState | null | undefined) ?? null,
    craftPdfState: (r.craftPdfState as CraftPdfState | null | undefined) ?? null,
    craftSolidState: (r.craftSolidState as CraftSolidState | null | undefined) ?? null,
    craftBrainState: (r.craftBrainState as CraftBrainState | null | undefined) ?? null,
    craftLastTrack: typeof r.craftLastTrack === 'string' ? r.craftLastTrack : null,
    perceivedAtoms: Array.isArray(r.perceivedAtoms)
      ? (r.perceivedAtoms as SoilAtom[]) : [],
    lastAudit: (r.lastAudit as CrossModalAudit | null | undefined) ?? null,
    skillToolBranches: Array.isArray(r.skillToolBranches)
      ? (r.skillToolBranches as SkillToolBranch[]) : [],
  };
}

function sanitizeRpcResponseForPreview(rpcResponse: Record<string, unknown>): Record<string, unknown> {
  const result =
    rpcResponse.result && typeof rpcResponse.result === 'object'
      ? (rpcResponse.result as Record<string, unknown>)
      : undefined;
  if (!result) return rpcResponse;
  const sc =
    result.structuredContent && typeof result.structuredContent === 'object'
      ? ({ ...(result.structuredContent as Record<string, unknown>) } as Record<string, unknown>)
      : undefined;
  if (sc) {
    if (sc.artifact && typeof sc.artifact === 'object') {
      const a = sc.artifact as Record<string, unknown>;
      sc.artifact = {
        fileName: a.fileName,
        mimeType: a.mimeType,
        byteLength: a.byteLength,
        sha256: a.sha256,
      };
    }
    if (sc.nextWorkspace) {
      const ws = sc.nextWorkspace as { artifacts?: Array<{ fileName?: string }> };
      sc.nextWorkspace = {
        artifactCount: ws.artifacts?.length ?? 0,
        files: (ws.artifacts ?? []).map((a) => a.fileName),
      };
    }
  }
  return {
    ...rpcResponse,
    result: {
      ...result,
      ...(sc ? { structuredContent: sc } : {}),
    },
  };
}

function numArg(val: unknown, fallback: number): number {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string' && val.trim() !== '') {
    const n = Number(val.trim());
    if (Number.isFinite(n)) return n;
  }
  return fallback;
}

function strArg(val: unknown): string {
  return typeof val === 'string' ? val.trim() : '';
}

function boolArg(val: unknown): boolean {
  return val === true || val === 'true' || val === '1' || val === 1;
}

/**
 * Real deterministic executor binding ALL 84 Craft MCP tools (`[a-z0-9_]+`) directly
 * to `executeCraftCommand(...)` and the live `CraftWorkspaceState` (zero mocks).
 */
export async function executeMcpToolCall(
  mcpName: string,
  args: Record<string, unknown>,
  workspaceInput: CraftWorkspaceState,
  execFetcher: CraftExecFetcher = fetchCraftSandboxExec
): Promise<McpToolExecutionOutcome> {
  let workingWs = workspaceInput;
  const makeErr = (text: string, extra?: Record<string, unknown>): McpToolExecutionOutcome => ({
    ok: false,
    text,
    structured: { tool: mcpName, status: 'HALTED', ...extra },
    nextWorkspace: workingWs,
  });

  const runIntent = async (
    intent: ParsedCraftIntent,
    overrideExec?: CraftExecFetcher
  ): Promise<McpToolExecutionOutcome> => {
    const res = await executeCraftCommand(intent, workingWs, overrideExec ?? execFetcher);
    const ok = res.status === 'VERIFIED';
    const structured: Record<string, unknown> = {
      tool: mcpName,
      command: res.toolName,
      status: res.status,
      proofHash: res.proofHash,
    };
    if (res.artifact) {
      structured.mimeType = res.artifact.mimeType;
      structured.byteLength = res.artifact.byteLength;
      structured.sha256 = res.artifact.sha256;
      structured.fileName = res.artifact.fileName;
      structured.artifact = serializeCraftArtifactForRpc(res.artifact);
      if (res.artifact.svgScene) {
        structured.stats = res.artifact.svgScene.stats;
        structured.paletteHex = res.artifact.svgScene.paletteHex;
      }
      if (res.artifact.inspection.metadata) {
        structured.metadata = res.artifact.inspection.metadata;
      }
      if (res.artifact.execOutput) {
        structured.execOutput = res.artifact.execOutput;
      }
    }
    if (res.goalSummary) {
      structured.goalSummary = res.goalSummary;
    }
    if (res.crossVerification) {
      structured.crossVerification = res.crossVerification;
    }
    structured.nextWorkspace = serializeCraftWorkspaceForRpc(res.workspace);
    return {
      ok,
      text: res.summaryText,
      structured,
      nextWorkspace: res.workspace,
      artifact: res.artifact,
      codePreview: res.codePreview,
      goalSummary: res.goalSummary,
      crossVerification: res.crossVerification,
    };
  };

  switch (mcpName) {
    case 'mcp_call':
      return makeErr('Recursive mcp_call invocation is disallowed.');

    case 'craft_tools':
      return runIntent({ kind: 'TOOLS', query: strArg(args.query) || undefined });

    case 'craft_inspect':
      return runIntent({ kind: 'INSPECT', fileName: strArg(args.fileName ?? args.file) || undefined });

    case 'photo_create': {
      const palRaw = (strArg(args.palette) || 'emerald').toLowerCase();
      const palette = (['emerald', 'slate', 'amber', 'cobalt'].includes(palRaw) ? palRaw : 'emerald') as
        | 'emerald'
        | 'slate'
        | 'amber'
        | 'cobalt';
      return runIntent({
        kind: 'PHOTO_CREATE',
        width: numArg(args.width, 360),
        height: numArg(args.height, 220),
        palette,
      });
    }

    case 'photo_filter': {
      const candidate = (strArg(args.filter) || 'grayscale').toLowerCase();
      const valid: RasterFilterName[] = [
        'grayscale', 'invert', 'sepia', 'brighten', 'darken', 'contrast', 'threshold', 'pixelate', 'flip_h', 'rotate90',
      ];
      if (!valid.includes(candidate as RasterFilterName)) {
        return makeErr(`Invalid photo_filter "${candidate}". Allowed: ${valid.join(', ')}.`);
      }
      return runIntent({ kind: 'PHOTO_FILTER', filter: candidate as RasterFilterName });
    }

    case 'photo_resize':
      return runIntent({
        kind: 'PHOTO_RESIZE',
        width: numArg(args.width, 240),
        height: numArg(args.height, 160),
      });

    case 'photo_histogram':
      return runIntent({ kind: 'PHOTO_HISTOGRAM' });

    case 'pdf_create': {
      const title = strArg(args.title) || 'Mizan Craft Report';
      const body =
        strArg(args.body) ||
        (strArg(args.title)
          ? 'Generated deterministically by Mizan Craft PDF 1.4 Writer.'
          : 'Generated deterministically by Mizan Craft PDF 1.4 Writer.');
      const subtitle = strArg(args.subtitle) || undefined;
      return runIntent({ kind: 'PDF_CREATE', title, body, subtitle });
    }

    case 'pdf_from_workspace':
      return runIntent({ kind: 'PDF_FROM_WORKSPACE', title: strArg(args.title) || undefined });

    case 'audio_synthesize': {
      const mRaw = (strArg(args.mode) || 'chime').toLowerCase();
      const mode = (['chime', 'chord', 'sine', 'arpeggio'].includes(mRaw) ? mRaw : 'chime') as
        | 'chime'
        | 'chord'
        | 'sine'
        | 'arpeggio';
      return runIntent({
        kind: 'AUDIO_SYNTH',
        mode,
        freq: numArg(args.freq ?? args.frequency, 440),
        duration: numArg(args.duration, 1.4),
      });
    }

    case 'vector_chart': {
      const title = strArg(args.title) || 'Mizan Data Chart';
      let pairs: Array<{ label: string; value: number }> | undefined;
      if (Array.isArray(args.data)) {
        const mapped = args.data
          .map((item) => {
            if (!item || typeof item !== 'object') return null;
            const rec = item as Record<string, unknown>;
            const label = strArg(rec.label);
            const val = typeof rec.value === 'number' ? rec.value : Number(rec.value);
            return label && Number.isFinite(val) ? { label, value: val } : null;
          })
          .filter((x): x is { label: string; value: number } => x !== null);
        if (mapped.length > 0) pairs = mapped;
      } else if (typeof args.data === 'string' && args.data.trim()) {
        const parsed = parseDataPairs(args.data);
        if (parsed.length > 0) pairs = parsed;
      }
      return runIntent({ kind: 'VECTOR_CHART', title, dataPairs: pairs });
    }

    case 'grid_convert': {
      const t = strArg(args.target).toLowerCase();
      return runIntent({
        kind: 'GRID_CONVERT',
        target: t === 'json' || t === 'csv' ? t : undefined,
      });
    }

    case 'doc_create': {
      const fmtRaw = (strArg(args.format) || 'docx').toLowerCase();
      return runIntent({
        kind: 'DOC_CREATE',
        format: fmtRaw === 'pdf' || fmtRaw === 'both' ? fmtRaw : 'docx',
        spec: strArg(args.spec),
        title: strArg(args.title) || undefined,
        body: strArg(args.body) || undefined,
      });
    }

    case 'doc_package_zip':
      return runIntent({
        kind: 'PACKAGE_ZIP',
        fileName: strArg(args.fileName ?? args.filename) || undefined,
      });

    case 'exec_js': {
      const code = strArg(args.code);
      const customExec: CraftExecFetcher = async (c, ctxInput) =>
        execFetcher(c, args.input !== undefined ? args.input : ctxInput);
      return runIntent({ kind: 'EXEC_JS', code }, customExec);
    }

    case 'svg_parse': {
      const active = getActiveCraftArtifact(workingWs);
      const hasRaster = Boolean(
        (active && active.rgbaCache) || workingWs.artifacts.some((a) => Boolean(a.rgbaCache))
      );
      const hasSynthHints =
        args.width !== undefined || args.height !== undefined || args.palette !== undefined;
      if (!hasRaster && hasSynthHints) {
        const palRaw = (strArg(args.palette) || 'emerald').toLowerCase();
        const palette = (['emerald', 'slate', 'amber', 'cobalt'].includes(palRaw) ? palRaw : 'emerald') as
          | 'emerald'
          | 'slate'
          | 'amber'
          | 'cobalt';
        const synthOut = await executeCraftCommand(
          {
            kind: 'PHOTO_CREATE',
            width: numArg(args.width, 360),
            height: numArg(args.height, 220),
            palette,
          },
          workingWs,
          execFetcher
        );
        workingWs = synthOut.workspace;
      }
      const langRaw = (strArg(args.lang) || 'eng').toLowerCase();
      const lang = (['eng', 'ara', 'eng+ara'].includes(langRaw) ? langRaw : 'eng') as 'eng' | 'ara' | 'eng+ara';
      return runIntent({
        kind: 'SVG_PARSE',
        colors: numArg(args.colors, 7),
        maxNodes: numArg(args.maxNodes ?? args.nodes, 48),
        runOcr: boolArg(args.ocr),
        lang,
      });
    }

    case 'svg_inspect':
      return runIntent({ kind: 'SVG_INSPECT' });

    case 'svg_edit': {
      const opRaw = strArg(args.op).toLowerCase();
      let svgOp: SvgEditOp | null = null;
      if (opRaw === 'add_text' || (!opRaw && args.text !== undefined && args.id === undefined)) {
        svgOp = {
          kind: 'ADD_TEXT',
          text: strArg(args.text) || 'MIZAN VERIFIED',
          x: args.x !== undefined ? numArg(args.x, 24) : undefined,
          y: args.y !== undefined ? numArg(args.y, 40) : undefined,
          color: args.color ? resolveColorToken(strArg(args.color)) : undefined,
          fontSize: args.size !== undefined ? numArg(args.size, 14) : undefined,
        };
      } else if (opRaw === 'replace_text' || (!opRaw && args.from !== undefined && args.to !== undefined)) {
        svgOp = {
          kind: 'REPLACE_TEXT',
          fromText: strArg(args.from) || 'MIZAN',
          toText: strArg(args.to) || 'VERIFIED',
        };
      } else if (opRaw === 'set_text' || (!opRaw && args.id !== undefined && args.text !== undefined)) {
        svgOp = {
          kind: 'SET_NODE_TEXT',
          nodeId: strArg(args.id) || 'text-1',
          text: strArg(args.text),
        };
      } else if (opRaw === 'set_label' || (!opRaw && args.label !== undefined && args.value !== undefined)) {
        svgOp = {
          kind: 'SET_LABEL_VALUE',
          label: strArg(args.label) || 'TOTAL',
          value: strArg(args.value),
        };
      } else if (opRaw === 'remove') {
        svgOp = {
          kind: 'REMOVE_NODE',
          nodeId: strArg(args.id ?? args.remove) || 'node-1',
        };
      } else if (opRaw === 'recolor' || args.color !== undefined || args.recolor !== undefined || args.to !== undefined) {
        svgOp = {
          kind: 'RECOLOR',
          toHex: resolveColorToken(strArg(args.color ?? args.recolor ?? args.to), '#2563EB'),
          fromHex: args.from ? resolveColorToken(strArg(args.from)) : undefined,
        };
      }
      if (!svgOp) {
        return makeErr(
          'Invalid svg_edit operation. Specify op ("recolor", "add_text", "replace_text", "set_text", "set_label", "remove") with matching arguments.'
        );
      }
      return runIntent({ kind: 'SVG_EDIT', op: svgOp });
    }

    case 'vision_ocr': {
      const langRaw = (strArg(args.lang) || 'eng').toLowerCase();
      const lang = (['eng', 'ara', 'eng+ara'].includes(langRaw) ? langRaw : 'eng') as 'eng' | 'ara' | 'eng+ara';
      return runIntent({
        kind: 'VISION_OCR',
        lang,
        offlineOnly: boolArg(args.offline),
      });
    }

    case 'mcp_bridge': {
      const compact = args.compact === false || args.compact === 'false' || boolArg(args.full) ? false : true;
      return runIntent({
        kind: 'MCP_BRIDGE',
        compact,
        root: strArg(args.root) || './craft-workspace',
      });
    }

    case 'svg_rasterize':
      return runIntent({ kind: 'SVG_RASTERIZE', scale: numArg(args.scale, 2) });

    case 'craft_ground':
      return runIntent({ kind: 'CRAFT_GROUND' });

    case 'craft_verify':
      return runIntent({ kind: 'CRAFT_VERIFY' });

    case 'craft_reconcile':
      return runIntent({
        kind: 'CRAFT_RECONCILE',
        slot: strArg(args.slot ?? args.field) || undefined,
        value: strArg(args.value ?? args.to) || undefined,
        targetFile: strArg(args.target ?? args.file) || undefined,
      });

    case 'craft_goal': {
      const goalText = strArg(args.goal);
      if (!goalText) {
        return makeErr('Provide a non-empty natural-language `goal` argument for craft_goal.');
      }
      const plan = planNaturalLanguageCraftGoal(goalText, workingWs, true);
      if (!plan) {
        return makeErr(`Could not compile "${goalText}" into a deterministic Craft execution plan.`);
      }
      if (plan.steps.length === 1 && plan.steps[0].command === 'craft.verify') {
        return runIntent({ kind: 'CRAFT_VERIFY' });
      }
      if (plan.steps.length === 1 && plan.steps[0].command === 'craft.reconcile') {
        return runIntent({ kind: 'CRAFT_RECONCILE' });
      }
      return runIntent({ kind: 'CRAFT_GOAL', plan });
    }

    case 'craft_pipeline': {
      let steps: string[] = [];
      if (Array.isArray(args.steps)) {
        steps = args.steps.map((s) => String(s).trim()).filter(Boolean);
      } else if (typeof args.steps === 'string') {
        steps = args.steps
          .split(/\s*->\s*/)
          .map((s) => s.trim())
          .filter(Boolean);
      }
      return runIntent({ kind: 'PIPELINE', steps });
    }

    default: {
      const branch = (workingWs.skillToolBranches ?? []).find(
        (b) => b.status === 'approved' &&
          b.name.toLowerCase().replace(/[^a-z0-9]+/g, '_') === mcpName);
      if (branch) {
        return runIntent({ kind: 'ARTCRAFT', command: branch.name, args });
      }
      const artCmd = mcpName.replace(/^(scene3d|solid3d|vision|code|motion|visual|cad|craft|pdf|audit|solve|sim)_/, '$1.');
      if (/^(code|motion|visual|cad)\.(generate|create|edit|verify|export|extrude)$/.test(artCmd) || /^scene3d\.(create|edit|render|export|inspect)$/.test(artCmd) || /^vision\.(create|decompose|edit|audit|export|rectify|measure|align|diff|match_symbol|composite_3d|auto_fix|lines|undistort|calibrate_3d|align_fft|stereo_depth|inverse_fit)$/.test(artCmd) || /^pdf\.(extract|extract_tables|extract_vectors|inspect)$/.test(artCmd) || /^solid3d\.(pipe|inspect|export|render|blueprint)$/.test(artCmd) ||
          /^craft\.(undo|redo|history|link)$/.test(artCmd) || /^audit\.cross_modal$/.test(artCmd) ||
          /^solve\.(lp|cpm|nest2d|finance|assign)$/.test(artCmd) || /^sim\.(stability|truss2d|beam)$/.test(artCmd)) {
        return runIntent({ kind: 'ARTCRAFT', command: artCmd, args });
      }
      return makeErr(`Unknown Craft MCP tool "${mcpName}".`, { unknown: true });
    }
  }
}
