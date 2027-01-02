/**
 * Mīzān Craft Deterministic Goal Planner & Multi-File Cross-Verification Engine
 *
 * Zero-LLM symbolic planning and cross-document reconciliation:
 *  1. `planNaturalLanguageCraftGoal`: Compiles plain English or Arabic multi-step goals
 *     (e.g. "Parse this invoice to SVG, change the total to 7850 USD, recolor to cobalt,
 *     export a 2x PNG, and build a PDF report") into an ordered, dependency-checked
 *     Craft command plan with automatic prerequisite resolution.
 *  2. `crossVerifyCraftArtifacts`: Grounds and reconciles all distinct document families
 *     in the Craft Workspace (PNG/SVG + OCR, PDF, DOCX, CSV, JSON), aligns canonical
 *     semantic slots (total, invoice, revenue, status, vendor, etc.), detects exact
 *     numeric & textual discrepancies with percentage deltas, and seals the audit
 *     report with Classical Arabic root anchors and SHA-256.
 */

import type { CraftArtifact, CraftWorkspaceState } from './craftRuntime';
import {
  CraftGroundedKnowledge,
  groundCraftArtifactToKnowledge,
  GroundedCraftClaim,
} from './craftGrounder';
import { sha256Hex } from './proof';
import {
  auditCrossModal, type CrossModalAudit, type PerceptionRecord,
} from './craftBrainBridge';
import { isIncomingCorrespondenceRequest, isLetterDraftRequest } from './correspondence';

export interface CraftGoalStep {
  id: string;
  title: string;
  pillar: 'EYES' | 'HANDS' | 'LEGS';
  command: string;
  rationale: string;
  autoInserted?: boolean;
}

export interface CraftGoalPlan {
  goalText: string;
  language: 'EN' | 'AR' | 'MIXED';
  steps: CraftGoalStep[];
  pipelinePreview: string;
}

export interface CraftGoalStepOutcome {
  id: string;
  title: string;
  pillar: 'EYES' | 'HANDS' | 'LEGS';
  command: string;
  rationale: string;
  autoInserted?: boolean;
  status: 'VERIFIED' | 'HALTED';
  outputFile?: string;
  outputBytes?: number;
  note?: string;
}

export interface CraftGoalExecutionSummary {
  goalText: string;
  steps: CraftGoalStepOutcome[];
  completedCount: number;
  totalCount: number;
  halted: boolean;
  proofHash: string;
}

export interface CrossVerificationSource {
  fileName: string;
  family: string;
  key: string;
  value: string;
  numericValue?: number;
  unit?: string;
  layer: string;
}

export interface CrossVerificationMatch {
  slot: string;
  canonicalValue: string;
  numericValue?: number;
  unit?: string;
  arabicRootAnchor: string;
  sources: CrossVerificationSource[];
}

export interface CrossVerificationDiscrepancy {
  slot: string;
  severity: 'HIGH' | 'MEDIUM';
  delta?: number;
  deltaPercent?: number;
  unit?: string;
  arabicRootAnchor: string;
  summary: string;
  sources: CrossVerificationSource[];
}

export interface CrossVerificationReport {
  verdict: 'CONSISTENT' | 'CONFLICT_DETECTED' | 'INSUFFICIENT_DATA';
  comparedFiles: Array<{
    fileName: string;
    family: string;
    category: string;
    claimCount: number;
    sha256: string;
  }>;
  matches: CrossVerificationMatch[];
  discrepancies: CrossVerificationDiscrepancy[];
  arabicHeadline: string;
  proofHash: string;
  /** Drop 3: Tabayyun cross-modal audit over grounded SoilAtoms +
   *  attached perception (verified:false). */
  crossModal?: CrossModalAudit;
}

/**
 * Derive a normalized document family stem so derivative artifacts
 * (e.g. `invoice-q4.png` -> `invoice-q4-parsed.svg` -> `invoice-q4-parsed-edited.svg` -> `invoice-q4-parsed-edited-1040x560.png`)
 * collapse to their latest semantic representative during cross-document verification,
 * rather than falsely flagging a pre-edit source against its own edited derivative.
 */
export function getDocumentFamilyStem(fileName: string): string {
  const withoutExt = fileName.replace(/\.[^.]+$/, '').toLowerCase();
  const stripped = withoutExt
    .replace(/(?:-\d{2,4}x\d{2,4})+$/g, '')
    .replace(/(?:-(?:parsed|edited|reconciled|patched|grayscale|invert|sepia|brighten|darken|contrast|threshold|pixelate|flip_h|rotate90))+$/g, '')
    .replace(/-report$/g, '');
  return stripped || withoutExt;
}

/**
 * Count distinct document families currently loaded in a workspace.
 */
export function countDistinctDocumentFamilies(workspace?: CraftWorkspaceState | null): number {
  if (!workspace || workspace.artifacts.length === 0) return 0;
  const families = new Set<string>();
  for (const a of workspace.artifacts) {
    if (a.inspection.extension === 'zip' || a.toolOrigin === 'mcp.bridge') continue;
    families.add(getDocumentFamilyStem(a.fileName));
  }
  return families.size;
}

const CANONICAL_SLOT_PATTERNS: ReadonlyArray<{ slot: string; pattern: RegExp }> = [
  { slot: 'total', pattern: /\b(total|grand\s*total|total\s*amount|amount\s*due|net\s*total|المجموع|الإجمالي)\b/i },
  { slot: 'subtotal', pattern: /\b(subtotal|sub\s*total)\b/i },
  { slot: 'tax', pattern: /\b(tax|vat|ضريبة)\b/i },
  { slot: 'revenue', pattern: /\b(revenue|sales|income|الإيرادات)\b/i },
  { slot: 'budget', pattern: /\b(budget|الميزانية)\b/i },
  { slot: 'balance', pattern: /\b(balance|الرصيد)\b/i },
  { slot: 'invoice', pattern: /\b(invoice|inv|فاتورة)\b/i },
  { slot: 'status', pattern: /\b(status|state|الحالة)\b/i },
  { slot: 'vendor', pattern: /\b(vendor|supplier|issuer|company|client|المورد)\b/i },
  { slot: 'date', pattern: /\b(date|issued|due\s*date|التاريخ)\b/i },
  { slot: 'accuracy', pattern: /\b(accuracy|score|confidence|الدقة)\b/i },
  { slot: 'latency', pattern: /\b(latency|duration|ms)\b/i },
];

function canonicalizeClaimSlot(claim: GroundedCraftClaim): string | null {
  // Ignore generic unkeyed fallback lines unless they look like "LABEL VALUE"
  if (
    claim.key === 'SVG Text' ||
    claim.key === 'OCR Line' ||
    claim.key === 'Document Claim' ||
    claim.sourceLayer === 'metadata'
  ) {
    return null;
  }
  const cleanKey = claim.key.replace(/\s*\(mean\)\s*$/i, '').trim();
  for (const entry of CANONICAL_SLOT_PATTERNS) {
    if (entry.pattern.test(cleanKey)) {
      return entry.slot;
    }
  }
  const normalized = cleanKey
    .toLowerCase()
    .replace(/[^a-z0-9\u0600-\u06FF]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return normalized.length >= 2 ? normalized : null;
}

function normalizeUnit(u?: string): string | undefined {
  if (!u) return undefined;
  const trimmed = u.trim();
  if (trimmed === '$') return 'USD';
  if (trimmed === '€') return 'EUR';
  if (trimmed === '£') return 'GBP';
  return trimmed.toUpperCase();
}

function normalizeValueForEquality(val: string, numericValue?: number, unit?: string): string {
  if (typeof numericValue === 'number' && Number.isFinite(numericValue)) {
    const u = normalizeUnit(unit);
    return u ? `${numericValue} ${u}` : String(numericValue);
  }
  return val.replace(/\s+/g, ' ').trim().toLowerCase();
}

/**
 * Pick the highest-fidelity representative artifact per document family.
 * Prefers edited SVG > parsed SVG > PDF/DOCX/CSV/JSON > raw PNG.
 */
function selectFamilyRepresentatives(artifacts: CraftArtifact[]): Array<{ family: string; artifact: CraftArtifact }> {
  const byFamily = new Map<string, CraftArtifact[]>();
  for (const a of artifacts) {
    if (a.inspection.extension === 'zip' || a.toolOrigin === 'mcp.bridge' || a.toolOrigin === 'pdf.from_workspace') {
      continue;
    }
    const fam = getDocumentFamilyStem(a.fileName);
    const list = byFamily.get(fam) ?? [];
    list.push(a);
    byFamily.set(fam, list);
  }

  const scoreArtifact = (a: CraftArtifact): number => {
    let score = 0;
    if (a.category === 'VECTOR' && (a.svgScene?.stats.textCount ?? 0) > 0) score += 100;
    else if (a.category === 'PDF' || a.category === 'ARCHIVE_OFFICE' || a.category === 'DATA_TABLE') score += 80;
    else if (a.category === 'IMAGE' && a.ocrResult?.fullText) score += 70;
    else if (a.category === 'VECTOR') score += 60;
    else score += 20;
    // Prefer newer artifacts within same fidelity tier
    return score;
  };

  const reps: Array<{ family: string; artifact: CraftArtifact }> = [];
  for (const [family, list] of byFamily.entries()) {
    let best = list[list.length - 1];
    let bestScore = scoreArtifact(best);
    for (let i = list.length - 1; i >= 0; i--) {
      const s = scoreArtifact(list[i]);
      if (s > bestScore) {
        best = list[i];
        bestScore = s;
      }
    }
    reps.push({ family, artifact: best });
  }
  return reps;
}

/**
 * Deterministically cross-verify all distinct document families in the workspace.
 */
export async function crossVerifyCraftArtifacts(
  workspace: CraftWorkspaceState
): Promise<{ report: CrossVerificationReport; updatedGrounded: CraftGroundedKnowledge[] }> {
  const reps = selectFamilyRepresentatives(workspace.artifacts);
  const existingGrounded = new Map<string, CraftGroundedKnowledge>();
  for (const g of workspace.groundedKnowledge ?? []) {
    existingGrounded.set(g.sourceFile, g);
  }

  const groundedForCompare: Array<{
    family: string;
    artifact: CraftArtifact;
    grounded: CraftGroundedKnowledge;
  }> = [];

  const updatedGrounded = [...(workspace.groundedKnowledge ?? [])];

  for (const { family, artifact } of reps) {
    let grounded = existingGrounded.get(artifact.fileName);
    if (!grounded || grounded.sourceSha256 !== artifact.sha256) {
      grounded = await groundCraftArtifactToKnowledge(artifact);
      const idx = updatedGrounded.findIndex((g) => g.sourceFile === grounded!.sourceFile);
      if (idx >= 0) updatedGrounded[idx] = grounded;
      else updatedGrounded.push(grounded);
    }
    groundedForCompare.push({ family, artifact, grounded });
  }

  const comparedFiles = groundedForCompare.map(({ family, artifact, grounded }) => ({
    fileName: artifact.fileName,
    family,
    category: artifact.category,
    claimCount: grounded.claims.length,
    sha256: artifact.sha256,
  }));

  // Drop 3: same grounded evidence through the Arabic algebraic brain.
  const crossModal = auditCrossModal({
    atoms: groundedForCompare.flatMap(({ grounded }) => grounded.soilAtoms ?? []),
    visionResults: groundedForCompare
      .map(({ artifact }) => artifact.perception as PerceptionRecord | undefined)
      .filter((p): p is PerceptionRecord => Boolean(p)),
  });

  if (groundedForCompare.length < 2) {
    const proofHash = await sha256Hex(`cross-verify:insufficient:${comparedFiles.map((f) => f.sha256).join(',')}`);
    return {
      report: {
        verdict: 'INSUFFICIENT_DATA',
        comparedFiles,
        matches: [],
        discrepancies: [],
        arabicHeadline: 'تَحَقُّقٌ مُتَقَاطِعٌ بَيْنَ المَلَفَّاتِ (قَابِلٌ لِلمُقَارَنَةِ عِنْدَ وُجُودِ مَلَفَّيْنِ)',
        proofHash,
        crossModal,
      },
      updatedGrounded: updatedGrounded.slice(-10),
    };
  }

  // Group claims by canonical slot, keeping best claim per document family
  const slotMap = new Map<
    string,
    { arabicRootAnchor: string; byFamily: Map<string, CrossVerificationSource> }
  >();

  for (const { family, grounded } of groundedForCompare) {
    for (const claim of grounded.claims) {
      const slot = canonicalizeClaimSlot(claim);
      if (!slot) continue;
      let entry = slotMap.get(slot);
      if (!entry) {
        entry = { arabicRootAnchor: claim.arabicRootAnchor, byFamily: new Map() };
        slotMap.set(slot, entry);
      }
      const existing = entry.byFamily.get(family);
      // Prefer explicit row/text claim with numericValue over generic mean summary
      const candidateIsMean = /\(mean\)$/i.test(claim.key);
      const existingIsMean = existing ? /\(mean\)$/i.test(existing.key) : true;
      if (!existing || (existingIsMean && !candidateIsMean)) {
        entry.byFamily.set(family, {
          fileName: claim.sourceFile,
          family,
          key: claim.key,
          value: claim.value,
          numericValue: claim.numericValue,
          unit: normalizeUnit(claim.unit),
          layer: claim.sourceLayer,
        });
      }
    }
  }

  const matches: CrossVerificationMatch[] = [];
  const discrepancies: CrossVerificationDiscrepancy[] = [];

  for (const [slot, entry] of slotMap.entries()) {
    const sources = Array.from(entry.byFamily.values());
    if (sources.length < 2) continue;

    // Check if all sources agree
    const numericSources = sources.filter((s) => typeof s.numericValue === 'number');
    if (numericSources.length === sources.length) {
      const nums = numericSources.map((s) => s.numericValue!);
      const minVal = Math.min(...nums);
      const maxVal = Math.max(...nums);
      const delta = Number((maxVal - minVal).toFixed(4));
      const units = Array.from(new Set(numericSources.map((s) => s.unit).filter(Boolean)));
      const unitMismatch = units.length > 1;

      if (delta <= 0.001 && !unitMismatch) {
        matches.push({
          slot,
          canonicalValue: sources[0].value,
          numericValue: minVal,
          unit: units[0],
          arabicRootAnchor: entry.arabicRootAnchor,
          sources,
        });
      } else {
        const deltaPercent = minVal !== 0 ? Number((((maxVal - minVal) / Math.abs(minVal)) * 100).toFixed(1)) : undefined;
        const unitLabel = units[0] ? ` ${units[0]}` : '';
        const pairDesc = sources.map((s) => `${s.fileName} (${s.value})`).join(' vs ');
        discrepancies.push({
          slot,
          severity: delta > 0 ? 'HIGH' : 'MEDIUM',
          delta,
          deltaPercent,
          unit: units[0],
          arabicRootAnchor: entry.arabicRootAnchor,
          summary: unitMismatch
            ? `Currency/unit mismatch on "${slot}": ${pairDesc}`
            : `Numeric discrepancy of ${delta.toLocaleString()}${unitLabel}${deltaPercent !== undefined ? ` (${deltaPercent}%)` : ''} on "${slot}": ${pairDesc}`,
          sources,
        });
      }
    } else {
      const normSet = new Set(sources.map((s) => normalizeValueForEquality(s.value, s.numericValue, s.unit)));
      if (normSet.size === 1) {
        matches.push({
          slot,
          canonicalValue: sources[0].value,
          arabicRootAnchor: entry.arabicRootAnchor,
          sources,
        });
      } else {
        const pairDesc = sources.map((s) => `${s.fileName} ("${s.value}")`).join(' vs ');
        discrepancies.push({
          slot,
          severity: 'MEDIUM',
          arabicRootAnchor: entry.arabicRootAnchor,
          summary: `Value conflict on "${slot}": ${pairDesc}`,
          sources,
        });
      }
    }
  }

  // Sort high-severity discrepancies first
  discrepancies.sort((a, b) => (a.severity === 'HIGH' ? 0 : 1) - (b.severity === 'HIGH' ? 0 : 1));

  const verdict: CrossVerificationReport['verdict'] =
    discrepancies.length > 0
      ? 'CONFLICT_DETECTED'
      : matches.length > 0
        ? 'CONSISTENT'
        : 'INSUFFICIENT_DATA';

  const canonicalDigest = JSON.stringify({
    verdict,
    files: comparedFiles.map((f) => `${f.fileName}:${f.sha256.slice(0, 12)}`),
    matches: matches.map((m) => `${m.slot}=${m.canonicalValue}`),
    discrepancies: discrepancies.map((d) => `${d.slot}:${d.delta ?? d.summary}`),
  });
  const proofHash = await sha256Hex(canonicalDigest);

  const arabicHeadline =
    verdict === 'CONFLICT_DETECTED'
      ? `كَشْفُ تَعَارُضٍ بَيْنَ المَلَفَّاتِ (${discrepancies.length} تَعَارُض · ق-و-س · ن-ق-ض)`
      : verdict === 'CONSISTENT'
        ? `تَطَابُقٌ مُوَثَّقٌ بَيْنَ المَلَفَّاتِ (${matches.length} حَقَائِق · ط-ب-ق · و-ث-ق)`
        : `تَحَقُّقٌ مُتَقَاطِعٌ بَيْنَ المَلَفَّاتِ (${comparedFiles.length} مَلَفَّات · ف-ح-ص)`;

  return {
    report: {
      verdict,
      comparedFiles,
      matches,
      discrepancies,
      arabicHeadline,
      proofHash,
      crossModal,
    },
    updatedGrounded: updatedGrounded.slice(-10),
  };
}

// ---------------------------------------------------------------------------
// DETERMINISTIC NATURAL-LANGUAGE GOAL PLANNER (EN + AR)
// ---------------------------------------------------------------------------

const PLANNER_COLOR_MAP: Readonly<Record<string, string>> = {
  cobalt: '#2563EB',
  blue: '#2563EB',
  'أزرق': '#2563EB',
  'الأزرق': '#2563EB',
  emerald: '#059669',
  green: '#059669',
  'أخضر': '#059669',
  'الأخضر': '#059669',
  amber: '#D97706',
  gold: '#D97706',
  orange: '#D97706',
  'ذهبي': '#D97706',
  crimson: '#DC2626',
  red: '#DC2626',
  rose: '#E11D48',
  'أحمر': '#DC2626',
  indigo: '#4F46E5',
  violet: '#7C3AED',
  teal: '#0D9488',
  slate: '#334155',
  black: '#0F172A',
};

function extractColorFromClause(clause: string): string | null {
  const hex = clause.match(/#([0-9a-f]{3}|[0-9a-f]{6})\b/i);
  if (hex) return hex[0].toUpperCase();
  const lower = clause.toLowerCase();
  for (const [name, hexCode] of Object.entries(PLANNER_COLOR_MAP)) {
    if (lower.includes(name)) return hexCode;
  }
  return null;
}

function escapeQuoted(s: string): string {
  return s.replace(/"/g, '').trim();
}

/**
 * Split a natural-language goal into ordered action clauses without breaking quoted strings
 * or numeric commas (e.g. "7,850 USD").
 */
function splitGoalClauses(text: string): string[] {
  // Temporarily protect quoted segments and digit-internal commas
  const protectedStr = text
    .replace(/(\d),(\d)/g, '$1__NUMCOMMA__$2')
    .replace(/\s*->\s*/g, ' |SEP| ')
    .replace(/\s*;\s*/g, ' |SEP| ')
    .replace(/\s*,\s*(?:and\s+then|then|and)?\s*/gi, ' |SEP| ')
    .replace(/\s+(?:and\s+then|then)\s+/gi, ' |SEP| ')
    .replace(/\s+ثم\s+/g, ' |SEP| ')
    .replace(/\s+و\s+(?=(?:صدّر|صدر|تصدير|صمم|انشئ|أنشئ|ارسم|ابن|ولد|حلل|افحص|دقق|عدل|غيّر|غير|أزل|ازل|استنسخ|صدق))/g, ' |SEP| ')
    .replace(
      /\s+and\s+(?=(?:parse|vectorize|trace|change|replace|update|edit|recolor|color|add|export|rasterize|convert|ground|extract|compare|reconcile|cross[- ]?(?:check|verify)|flag|build|create|generate|make|bundle|package|run|apply|chart|plot)\b)/gi,
      ' |SEP| '
    );

  return protectedStr
    .split('|SEP|')
    .map((s) => s.replace(/__NUMCOMMA__/g, ',').trim())
    .filter((s) => s.length >= 3);
}

export function normalizeArabicForPlanning(text: string): string {
  return text
    .replace(/[\u064B-\u0652\u0670\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/ى/g, 'ي');
}
function parseSingleGoalClause(clause: string): Omit<CraftGoalStep, 'id'> | null {
  const c = clause.trim();
  const cn = normalizeArabicForPlanning(c);
  const lower = c.toLowerCase();

  // 0. Explicit export clauses route to export tools, never duplicate create.
  {
    const fmt = (cn.match(/\b(dxf|pdf|png|svg|lottie|apng|obj|gltf|json|stl|csv|docx)\b/i)?.[1] ?? '').toLowerCase();
    const isExport = /\bexport\b/i.test(cn) || /(?:صدر|تصدير)/.test(cn);
    if (isExport && fmt && !(fmt === 'png' && /\d\s*x|rasterize/i.test(cn)) && !(fmt === 'pdf' && /\breport\b/i.test(cn))) {
      const sceneCtx = /\b(?:scene3d|3d|scene|model|mesh)\b/i.test(cn) || /(?:مشهد|ثلاثي|نموذج)/.test(cn);
      const cadCtx = /\b(?:cad|drawing|blueprint)\b|\bdraft\b[\s\S]*\b(?:drawing|blueprint|plan)\b/i.test(cn) || /(?:رسم هندسي|مخطط هندسي)/.test(cn);
      const motionCtx = /\b(?:motion|animation|timeline)\b/i.test(cn) || /(?:حركة|تحريك)/.test(cn);
      const visionCtx = /\b(?:vision|pixel|image analysis)\b/i.test(cn) || /(?:رؤية|بكسل|تحليل الصورة)/.test(cn);
      const solidCtx = /\b(?:solid3d|solid|stl|extrude|pipe)\b/i.test(cn) || /(?:مجسم|بثق)/.test(cn);
      const cmd = fmt === 'docx' ? 'doc.create'
        : fmt === 'stl' || (solidCtx && ['obj','gltf','svg'].includes(fmt)) ? 'solid3d.export'
        : visionCtx && (fmt === 'png' || fmt === 'svg' || fmt === 'json') ? 'vision.export'
        : fmt === 'obj' || fmt === 'gltf' || (sceneCtx && (fmt === 'png' || fmt === 'apng')) ? 'scene3d.export'
        : fmt === 'dxf' || (cadCtx && (fmt === 'pdf' || fmt === 'svg')) ? 'cad.export'
        : fmt === 'lottie' || fmt === 'apng' || (motionCtx && fmt === 'svg') ? 'motion.export'
        : 'visual.export';
      return { title: `Export ${fmt.toUpperCase()}`, pillar: 'HANDS', command: `${cmd} format=${fmt}`, rationale: 'Explicit export clause routed to the matching export tool' };
    }
  }
  // Arabic (on cn, أإآ->ا ئ->ي ى->ي): "طابق رمز باب" is symbol matching,
  // not cross-file verification — the symbol noun (رمز/باب/...) must be
  // present, so bare "طابق الملفات" still falls through to craft.verify.
  if (/\b(?:match|find|detect|count)\b[\s\S]*\b(?:symbols?|door symbols?|templates?)\b|\b(?:symbol matching|template matching)\b/i.test(cn) || /(?:طابق|مطابقة)[\s\S]*(?:رمز|باب|دايرة|مستطيل|صليب)|(?:ابحث عن رمز|اكتشف الرموز|عد الرموز)/.test(cn)) {
    const sym = /\bdoor\b|باب/.test(cn) ? 'door' : /\bcircle\b|دايرة|دائرة/.test(cn) ? 'circle'
      : /\bcross\b|صليب/.test(cn) ? 'cross' : /\brect(?:angle)?\b|مستطيل/.test(cn) ? 'rect' : '';
    return { title: 'Match symbol (Hu/Chamfer/NCC)', pillar: 'EYES',
      command: sym ? `vision.match_symbol symbol=${sym}` : 'vision.match_symbol',
      rationale: 'Scale/rotation-invariant Hu I1..I7 + Chamfer + NCC + NMS, annotated SVG, verified: false' };
  }
  // Arabic: "اركب مجسم" / "ادمج ثلاثي" name the compositing verb +
  // 3D object without mentioning the photo, so the صورة/خلفية tail is
  // optional on cn (this rule precedes the solid3d مجسم rule below).
  if (/\b(?:composite|place|put|insert)\b[\s\S]*\b(?:3d|solid|model|object)\b[\s\S]*\b(?:photo|image|background)\b|\bphoto[- ]?3d\b/i.test(cn) || /(?:اركب|ركب|ادمج|دمج|ضع)[\s\S]*(?:ثلاثي|مجسم|نموذج)/.test(cn))
    return { title: 'Composite 3D object on photo', pillar: 'HANDS', command: 'vision.composite_3d poisson=true',
      rationale: 'Inverse-lighting estimate + PBR render + geometry matte + contact shadow + Poisson harmonization' };
  // Arabic on cn: إصلاح->اصلاح, تلقائي/تلقائيا->تلقايي/تلقاييا, so
  // "اصلح الصورة تلقائيا" and "إصلاح تلقائي" both carry (اصلح|اصلاح)
  // plus تلقايي in either order.
  if (/\b(?:auto[- ]?fix|self[- ]?heal|heal|fix)\b[\s\S]*\b(?:image|photo|render|contrast|exposure)\b|\b(?:improve|fix)\b[\s\S]*\bcontrast\b/i.test(cn) || /(?:اصلح|اصلاح)[\s\S]*تلقايي|تلقايي[\s\S]*(?:اصلح|اصلاح)|(?:حسن التباين|عالج الصورة)/.test(cn))
    return { title: 'Autonomous visual self-healing', pillar: 'HANDS', command: 'vision.auto_fix maxIters=4',
      rationale: 'Audit->repair->re-audit loop, monotonic objective rollback, before/after metrics, verified: false' };
  // Drop 4 exact solvers + structural sim route BEFORE the audit /
  // solid / scene rules that share their nouns (profit, schedule,
  // sheet, stable solid, stress). Arabic on cn (أإآ->ا, ئ->ي).
  if (/\b(?:linear\s*program(?:ming)?|simplex|optimi[sz]e|maximi[sz]e|minimi[sz]e)\b[\s\S]*\b(?:profit|cost|objective|production|lp)\b|\b(?:maximi[sz]e\s+profit|minimi[sz]e\s+cost)\b/i.test(cn)
    || /(?:برمجة خطية|تعظيم الربح|تقليل التكلفة|البرمجة الخطية)/.test(cn))
    return { title: 'Solve LP exactly (two-phase simplex)', pillar: 'LEGS',
      command: `solve.lp spec="${escapeQuoted(c)}"`,
      rationale: 'Exact BigInt rational simplex + Bland anti-cycling, strong-duality certificate c^T x == b^T y, verified: false' };
  if (/\b(?:critical\s*path|cpm|gantt)\b|\b(?:project\s+schedule|scheduling)\b[\s\S]*\b(?:tasks?|deadline|float)\b/i.test(cn)
    || /(?:المسار الحرج|جدولة المشروع|مخطط جانت|جدولة المهام)/.test(cn))
    return { title: 'Critical path schedule (exact CPM)', pillar: 'LEGS',
      command: `solve.cpm spec="${escapeQuoted(c)}"`,
      rationale: 'Exact rational ES/EF/LS/LF/float + critical path + Gantt SVG, cycle HALT, verified: false' };
  if (/\b(?:nest(?:ing)?|cutting\s*plan|cut\s*sheet|sheet\s*cutting|2d\s*packing|panel\s*cutting)\b/i.test(cn)
    || /(?:تقطيع الالواح|تقطيع الألواح|تعشيش|خطة التقطيع)/.test(cn))
    return { title: 'Nest parts on sheets (MaxRects)', pillar: 'LEGS',
      command: `solve.nest2d spec="${escapeQuoted(c)}"`,
      rationale: 'Deterministic MaxRects BSSF/BLSF/BAF + exact BigInt zero-overlap/containment certificate + cut-plan SVG' };
  if (/\b(?:center\s*of\s*gravity|centre\s*of\s*gravity|tipping|tip\s*over|stability|is\s+(?:the\s+)?(?:solid|model)\s+stable)\b/i.test(cn)
    || /(?:مركز الثقل|الاستقرار|الانقلاب|هل المجسم مستقر|مستقر)/.test(cn))
    return { title: 'Stability / tipping analysis', pillar: 'EYES',
      command: 'sim.stability',
      rationale: 'Signed-tetrahedron CG + support-polygon tipping margin/tilt/safety factor, watertight HALT, verified: false' };
  if (/\b(?:truss|structural\s*analysis|member\s*forces|fea)\b/i.test(cn)
    || /(?:تحليل الجمالون|القوي الانشايية|القوى الإنشائية|اجهاد|إجهاد)/.test(cn))
    return { title: 'Truss structural analysis (FEA)', pillar: 'EYES',
      command: `sim.truss2d spec="${escapeQuoted(c)}"`,
      rationale: 'Direct stiffness K u = F, reactions/member forces/stress + equilibrium certificate, mechanism HALT' };
  // Domain letter/email/memo drafting routes to doc.create BEFORE the
  // finance/CAD rules that share its nouns (invoice, draft). Format
  // words in the clause pick docx/pdf/both; default docx.
  if ((isLetterDraftRequest(c) && /\b(?:docx|pdf|word\s+(?:file|document))\b/i.test(cn))
    || /\b(?:docx|word\s+(?:file|document))\b/i.test(cn)) {
    const wantsDocx = /\b(?:docx|word)\b/i.test(cn);
    const wantsPdf = /\bpdf\b/i.test(cn);
    const format = wantsDocx && wantsPdf ? 'both' : wantsPdf && !wantsDocx ? 'pdf' : 'docx';
    return { title: `Draft letter/document (${format.toUpperCase()})`, pillar: 'HANDS',
      command: `doc.create format=${format} spec="${escapeQuoted(c)}"`,
      rationale: 'Slot-extracted domain letter (recipient/invoice/amount/deadline verbatim) -> real DOCX/PDF artifact, verified: false' };
  }
  // Part B branches route before audit/solid/scene noun collisions.
  if ((/\b(?:invoice|ledger)\b[\s\S]*\b(?:discount|tax|vat|total|subtotal)\b/i.test(cn)
      && /[\d$%]/.test(cn))
    || /\b(?:npv|net present value|cash ?flows?)\b/i.test(cn)
    || /(?:خصم|ضريبة|القيمة الحالية|تدفقات نقدية)/.test(cn)
    || (/فاتورة/.test(cn) && /[\d٪%]/.test(cn)))
    return { title: 'Exact invoice ledger / NPV (finance)', pillar: 'LEGS',
      command: `solve.finance spec="${escapeQuoted(c)}"`,
      rationale: 'BigInt rational cent ledger + NPV; 1-cent claimed-vs-computed discrepancy -> TAARUD + Furqan, verified: false' };
  if (/\b(?:beam|cantilever)\b[\s\S]*\b(?:span|load|udl|deflection|stress|moment|shear)\b/i.test(cn)
    || /(?:كمرة|كابولي|كانتليفر)/.test(cn))
    return { title: 'Beam shear/bending analysis', pillar: 'EYES',
      command: `sim.beam spec="${escapeQuoted(c)}"`,
      rationale: 'Exact rational reactions/shear/moment/stress/deflection, equilibrium residual 0, shear+bending SVG, verified: false' };
  if (/\bassign\b|\ball ?different\b/i.test(cn)
    || /(?:تعيين|عين|كلها مختلفة)/.test(cn))
    return { title: 'Assignment / CSP solve', pillar: 'LEGS',
      command: `solve.assign spec="${escapeQuoted(c)}"`,
      rationale: 'MRV backtracking + forward checking; feasible certificate or inclusion-minimal UNSAT witness, verified: false' };
  // Drop 3 eyes<->brain: link + cross-modal audit route BEFORE the
  // pdf/solid/scene/measure rules that share their nouns (blueprint,
  // BOQ, height limit). Arabic on cn (أإآ->ا, ئ->ي).
  if (/\blink\b[\s\S]*\b(?:blueprint|plan|drawing|solid|3d|model|audit)\b|\b(?:dependency|reactive)\s+(?:graph|dag|link)\b/i.test(cn)
    || /(?:اربط|ربط)[\s\S]*(?:مخطط|نموذج|مجسم|تدقيق|ثلاثي)/.test(cn))
    return { title: 'Link workspace nodes (reactive DAG)', pillar: 'LEGS',
      command: 'craft.link op=propagate',
      rationale: 'Journaled dependency DAG: Kahn topo sort, cycle HALT, atomic propagate/rollback, undo/redo' };
  // NB: bare "audit invoice" is a writing/finance phrase ("write
  // instructions to audit invoice payments") — invoice only counts
  // with an explicit cross-modal counterpart (against/blueprint/...).
  if (/\b(?:audit|cross[- ]?modal|compare|check|verify)\b[\s\S]*\b(?:boq|blueprint|plan|door count|height|limit|3d model|solid)\b|\b(?:audit|compare|check)\b[\s\S]*\binvoice\b[\s\S]*\b(?:against|blueprint|plan|boq|model)\b|\bdoes\b[\s\S]*\b(?:exceed|match)\b[\s\S]*\b(?:limit|boq|count|height)\b/i.test(cn)
    || /(?:دقق|تدقيق|قارن)[\s\S]*(?:مخطط|فاتورة|جدول الكميات|نموذج|ابواب|أبواب)|هل[\s\S]*(?:يطابق|يتجاوز)[\s\S]*(?:جدول الكميات|الحد|ابواب|أبواب|ارتفاع)/.test(cn))
    return { title: 'Cross-modal audit (Tabayyun)', pillar: 'EYES',
      command: `audit.cross_modal spec="${escapeQuoted(c)}"`,
      rationale: 'Perception SoilAtoms + exact BOQ/constraint intervals -> MUHKAM/MUTASHABIH/TAARUD + Furqan, verified: false' };
  if (/\b(?:stereo\s*depth|depth\s*map|disparity|stereo\s*(?:matching|vision))\b/i.test(cn) || /(?:عمق ستيريو|خريطة العمق|عمق مجسم)/.test(cn))
    return { title: 'Stereo depth (Census + SGM)', pillar: 'EYES', command: 'vision.stereo_depth compare=previous',
      rationale: 'Census cost + semi-global matching disparity/depth, LR occlusion mask, watertight relief mesh, verified: false' };
  if (/\b(?:inverse\s*fit|photo\s*to\s*3d|fit\s*(?:a\s*)?(?:box|sphere|cylinder|primitive)|extract\s*(?:the\s*)?3d\s*(?:model|object))\b/i.test(cn) || /(?:استخراج ثلاثي|مطابقة عكسية|نموذج من صورة)/.test(cn))
    return { title: 'Inverse fit photo to 3D primitive', pillar: 'HANDS', command: 'vision.inverse_fit kind=auto',
      rationale: 'Analysis-by-synthesis Nelder-Mead silhouette/Chamfer fit, MDL primitive selection, editable scene3d/solid3d, verified: false' };
  // 0. ArtCraft tracks: code / motion / visual / CAD / journal (EN + AR)
  if (/^(?:undo|تراجع)$/i.test(c)) return { title: 'Undo last Craft edit', pillar: 'LEGS', command: 'craft.undo', rationale: 'Command journal undo with invariant re-check' };
  if (/^(?:redo|إعادة)$/i.test(c)) return { title: 'Redo Craft edit', pillar: 'LEGS', command: 'craft.redo', rationale: 'Command journal redo with invariant re-check' };
  if (/\b(?:code|project|spec|system|api|database)\b[\s\S]*\b(?:generate|build|create|compile)\b|\b(?:generate|build|create|compile)\b[\s\S]*\b(?:code|project|spec|system|api)\b|(?:انشي|ابني|ابن|ولد|صمم)[\s\S]*(?:كود|مشروع|نظام)/i.test(cn))
    return { title: 'Generate verified code project', pillar: 'HANDS', command: `code.generate spec="${escapeQuoted(c)}"`, rationale: 'systemCompiler + proveSafety preview before commit, ZIP tree' };
  if (/\b(?:verify|prove|audit)\b[\s\S]*\b(?:code|project|spec|system)\b|(?:تحقق|برهن)[\s\S]*(?:كود|مشروع|نظام)/i.test(c))
    return { title: 'Verify code project', pillar: 'EYES', command: 'code.verify', rationale: 'evaluateSystem + certificate verification, honest verified flag' };
  if (/\b(?:pdf)\b[\s\S]*\b(?:table|tables|boq|extract|vectors?|geometry|metadata|text)\b|\b(?:extract|parse)\b[\s\S]*\bpdf\b|(?:استخرج|حلل)[\s\S]*(?:pdf|جدول|مخطط)/i.test(cn)) {
    const tables = /\b(?:table|tables|boq)\b|جدول/.test(cn);
    const vectors = /\b(?:vectors?|geometry|floorplan|walls?)\b|مخطط/.test(cn);
    return { title: tables ? 'Extract PDF tables (exact reconciliation)' : vectors ? 'Extract PDF vector geometry' : 'Extract PDF metadata + positioned text',
      pillar: 'EYES', command: tables ? 'pdf.extract_tables' : vectors ? 'pdf.extract_vectors' : 'pdf.extract',
      rationale: 'Pure-TS PDF parser: FlateDecode/ToUnicode/Arabic shaping, exact rational table checks, vector->CadIR' };
  }
  if (/\b(?:solid3d|solid\s*(?:model|pipe)|extrude|revolve|stl)\b|(?:مجسم|بثق|اسطوانة مجسمة)/i.test(cn))
    return { title: 'Build solid 3D model (pipe/extrude)', pillar: 'HANDS',
      command: /\bextrude\b|بثق/.test(cn) ? `cad.extrude spec="${escapeQuoted(c)}"` : `solid3d.pipe spec="${escapeQuoted(c)}"`,
      rationale: 'Clean-room parametric solid: Euler/manifold invariants, STL/OBJ/glTF/blueprint, scene3d+vision bridge' };
  if (/\b(?:scene3d|3d\s*(?:scene|render|model)|render\b[\s\S]*\b3d)\b/i.test(cn) || /(?:مشهد ثلاثي|تصيير ثلاثي|نموذج ثلاثي)/.test(cn))
    return { title: 'Create 3D PBR scene', pillar: 'HANDS', command: `scene3d.create spec="${escapeQuoted(c)}"`, rationale: 'Scene3DIR CPU PBR ray/path tracing, PNG/APNG/OBJ/glTF' };
  if (/\b(?:detect|find|extract)\b[\s\S]*\blines?\b|\bline\s*(?:detection|segments?)\b|\b(?:edline|hough)\b/i.test(cn) || /(?:اكتشف الخطوط|استخرج الخطوط|كشف الخطوط)/.test(cn))
    return { title: 'Detect lines (EDLine + Hough)', pillar: 'EYES', command: 'vision.lines', rationale: 'Color-gradient edge chains + TLS validation + probabilistic Hough/RANSAC, verified: false' };
  if (/\b(?:undistort|lens\s*(?:distortion|correction)|barrel\s*distortion|plumb[- ]?line)\b/i.test(cn) || /(?:تشوه العدسة|ازالة تشوه|إزالة تشوه|تقويم العدسة)/.test(cn))
    return { title: 'Undistort lens (plumb-line division model)', pillar: 'HANDS', command: 'vision.undistort auto=true', rationale: 'Fitzgibbon division model, auto lambda by ED-chain straightness, RMSE before/after, verified: false' };
  if (/\b(?:calibrate\s*(?:the\s*)?(?:camera|3d)|camera\s*calibration|vanishing\s*points?|focal\s*length)\b/i.test(cn) || /(?:معايرة الكاميرا|نقاط التلاشي|البعد البؤري)/.test(cn))
    return { title: 'Calibrate 3D camera (vanishing points)', pillar: 'EYES', command: 'vision.calibrate_3d', rationale: 'Manhattan VP RANSAC -> IAC focal/K/R/FOV + cross-ratio height metrology, verified: false' };
  if (/\b(?:fourier[- ]?mellin|fft\s*align|align\s*(?:by\s*)?fft|phase\s*correlation)\b/i.test(cn) || /(?:محاذاة فورييه|محاذاة فورير|محاذاة بالتردد|ارتباط الطور)/.test(cn))
    return { title: 'Align images (Fourier-Mellin FFT)', pillar: 'HANDS', command: 'vision.align_fft compare=previous', rationale: 'Log-polar phase correlation rotation/scale/translation for periodic/low-corner images, peak SNR reported' };
  if (/\b(?:rectify|deskew|unwarp|perspective\s*(?:correct|rectif)|straighten)\b/i.test(cn) || /(?:تصحيح المنظور|إزالة الانحراف|تقويم الصورة)/.test(cn))
    return { title: 'Rectify perspective (DLT homography)', pillar: 'HANDS', command: 'vision.rectify', rationale: 'Explicit/auto quad DLT + bilinear warp, condition + reprojection RMSE, verified: false' };
  if (/\b(?:measure|metrology|real[- ]world (?:length|size|area)|how (?:long|wide|tall|big))\b/i.test(cn) || /(?:قياس|قِس|الطول الحقيقي|المساحة الحقيقية)/.test(cn))
    return { title: 'Measure real-world size (single-view)', pillar: 'EYES', command: 'vision.measure', rationale: 'Calibrated reference -> exact rational mm/m/m² ± uncertainty + annotated SVG (args via /craft vision.measure)' };
  if (/\b(?:align|register|overlay)\b[\s\S]*\b(?:image|photo|before|after|scan)\b|\b(?:image|photo)\b[\s\S]*\b(?:align|register)\b/i.test(cn) || /(?:محاذاة الصور|مطابقة الصور)/.test(cn))
    return { title: 'Align images (BRIEF + RANSAC)', pillar: 'HANDS', command: 'vision.align compare=previous', rationale: 'Harris/FAST + steered BRIEF + seeded RANSAC homography, inlier ratio reported' };
  if (/\b(?:diff|change detection|what changed|compare)\b[\s\S]*\b(?:image|photo|before|after|render)\b|\b(?:image|photo)\b[\s\S]*\b(?:diff|changed)\b/i.test(cn) || /(?:كشف التغيير|الفرق بين الصور|قارن الصور)/.test(cn))
    return { title: 'Detect image changes (ΔE heatmap)', pillar: 'EYES', command: 'vision.diff compare=previous', rationale: 'CIELAB ΔE00 + SSIM/PSNR + changed-region boxes + PNG heatmap' };
  if (/\b(?:blueprint)\b/i.test(cn) && /\b(?:solid|3d|model)\b/i.test(cn))
    return { title: 'Solid orthographic blueprint SVG', pillar: 'EYES', command: 'solid3d.blueprint', rationale: 'Dimensioned Top/Front/Side SVG returned directly as artifact' };
  if (/\b(?:vision|decompose|matte|inpaint|relight|recolor layer|audit (?:the )?(?:image|render|pixels?)|contrast audit|pixel (?:analysis|audit))\b/i.test(cn) || /(?:حلل الصورة|تحليل الصورة|افحص التباين|دقق الصورة|ازالة|أزل|استنسخ)/.test(cn)) {
    const audit = /\b(?:audit|contrast|inspect|check)\b/i.test(cn) || /(?:افحص|دقق|تباين)/.test(cn);
    const edit = /\b(?:inpaint|relight|recolor|remove|clone)\b/i.test(cn) || /(?:ازالة|أزل|استنسخ)/.test(cn);
    return audit
      ? { title: 'Audit pixels (contrast/exposure/framing)', pillar: 'EYES', command: 'vision.audit', rationale: 'Pure-math WCAG/exposure/framing/SSIM audit, verified: false' }
      : edit
        ? { title: 'Edit pixels mathematically', pillar: 'HANDS', command: `vision.edit op=${/inpaint|remove|ازالة|أزل/i.test(cn) ? 'inpaint' : /clone|استنسخ/i.test(cn) ? 'clone' : /recolor/i.test(cn) ? 'recolor' : 'relight'}`, rationale: 'Journaled recolor/relight/inpaint/Poisson clone (args via /craft vision.edit)' }
        : { title: 'Decompose pixels into layers/primitives', pillar: 'EYES', command: 'vision.decompose layers=4', rationale: 'Soft layers + intrinsic + matte + Hu/PCA primitives' };
  }
  if (/\b(?:motion|animation|animate|timeline|lottie|apng)\b|(?:حركة|تحريك|رسوم متحركة)/i.test(c))
    return { title: 'Create motion timeline', pillar: 'HANDS', command: `motion.create spec="${escapeQuoted(c)}"`, rationale: 'MotionIR exact rational timeline, SVG/Lottie/APNG render' };
  if (/\b(?:cad|drawing|blueprint|dxf|dimension)\b|\bdraft\b[\s\S]*\b(?:drawing|blueprint|plan|cad)\b|(?:رسم هندسي|مخطط|أبعاد)/i.test(c))
    return { title: 'Create CAD drawing', pillar: 'HANDS', command: `cad.create spec="${escapeQuoted(c)}"`, rationale: 'Parametric exact mm/cm drafting, DXF/SVG/PDF export' };
  if (/\b(?:visual|layout|diagram|poster|ui|design)\b[\s\S]*\b(?:create|make|design|draw)\b|\b(?:create|make|design|draw)\b[\s\S]*\b(?:visual|layout|diagram|poster|ui)\b|(?:انشي|صمم|ارسم|ابني|ابن|ولد)[\s\S]*(?:تصميم|مخطط|واجهة|ملصق)/i.test(cn))
    return { title: 'Create visual layout', pillar: 'HANDS', command: `visual.create spec="${escapeQuoted(c)}"`, rationale: 'VisualIR exact geometry + layout constraints, SVG/PNG/PDF' };

  // 1. Create PNG canvas
  if (/\b(?:create|generate|make|synthesize)\s+(?:a\s+)?(?:png|image|canvas)\b/i.test(c) || /انشي\s+صورة/.test(cn)) {
    const dim = c.match(/(\d{2,4})\s*[xX×]\s*(\d{2,4})/);
    const pal = c.match(/\b(emerald|slate|amber|cobalt)\b/i)?.[1]?.toLowerCase() ?? 'emerald';
    const w = dim ? Number(dim[1]) : 360;
    const h = dim ? Number(dim[2]) : 220;
    return {
      title: `Synthesize ${w}×${h} PNG (${pal})`,
      pillar: 'HANDS',
      command: `photo.create width=${w} height=${h} palette=${pal}`,
      rationale: 'Create base raster PNG artifact in the workspace',
    };
  }

  // 2. Parse / vectorize raster image to SVG + OCR
  if (
    /\b(?:parse|vectorize|trace|convert)\b[\s\S]*\b(?:svg|vector)\b/i.test(c) ||
    /\bparse\s+(?:this|the)\s+(?:invoice|image|png|receipt|chart|document|photo)\b/i.test(c) ||
    /حوّل\s+الصورة\s+إلى\s+svg/i.test(c)
  ) {
    const wantOcr = !/\bno\s+ocr\b/i.test(c);
    const lang = /\b(?:arabic|ara)\b|عربي/i.test(c) ? 'eng+ara' : 'eng';
    return {
      title: wantOcr ? 'Vectorize image to SVG + OCR' : 'Vectorize image to SVG',
      pillar: 'EYES',
      command: `svg.parse ocr=${wantOcr ? 'true' : 'false'} lang=${lang}`,
      rationale: 'Decompose pixels into editable SVG geometry and OCR text layers',
    };
  }

  // 3. Run Tiny OCR
  if (/\b(?:run\s+(?:tiny\s+)?ocr|extract\s+text|read\s+text)\b/i.test(c) || /اقرأ\s+النص/.test(c)) {
    const lang = /\b(?:arabic|ara)\b|عربي/i.test(c) ? 'eng+ara' : 'eng';
    return {
      title: `Run Tiny OCR (${lang})`,
      pillar: 'EYES',
      command: `vision.ocr lang=${lang}`,
      rationale: 'Extract text bounding boxes from visual artifact',
    };
  }

  // 4. Replace / update / change text inside SVG
  // Pattern A: quoted replace -> replace/change "A" to "B"
  const quotedReplace = c.match(/\b(?:replace|change|update|edit)\s+["']([^"']+)["']\s+(?:to|with|into)\s+["']([^"']+)["']/i);
  if (quotedReplace) {
    return {
      title: `Replace "${quotedReplace[1]}" → "${quotedReplace[2]}"`,
      pillar: 'HANDS',
      command: `svg.edit replace_text from="${escapeQuoted(quotedReplace[1])}" to="${escapeQuoted(quotedReplace[2])}"`,
      rationale: 'Symbolically replace matching SVG text layer content',
    };
  }

  // Pattern B: labeled metric update -> "change the total to 7850 USD" / "update invoice to 2027"
  const labelUpdate = c.match(
    /\b(?:change|update|set|edit)\s+(?:the\s+)?(total|subtotal|tax|revenue|invoice|status|amount|budget|balance|price|title|date|vendor)\s+(?:to|=|into)\s+["']?([^"']+?)["']?$/i
  );
  if (labelUpdate) {
    const label = labelUpdate[1].trim();
    const newVal = labelUpdate[2].replace(/[.!?]+$/, '').trim();
    return {
      title: `Update ${label} → ${newVal}`,
      pillar: 'HANDS',
      command: `svg.edit set_label label="${escapeQuoted(label)}" value="${escapeQuoted(newVal)}"`,
      rationale: `Update SVG text node matching "${label}" to "${newVal}"`,
    };
  }

  // Pattern C: unquoted replace X to Y -> "change 4250 to 7850"
  const unquotedReplace = c.match(
    /\b(?:replace|change)\s+(?:the\s+)?([A-Za-z0-9$€£.,_-]{2,24})\s+(?:to|with)\s+([A-Za-z0-9$€£.,_ -]{2,32}?)$/i
  );
  if (unquotedReplace && !/\b(?:color|colour|bar|bars|background|palette)\b/i.test(unquotedReplace[1])) {
    const fromTxt = unquotedReplace[1].trim();
    const toTxt = unquotedReplace[2].replace(/[.!?]+$/, '').trim();
    return {
      title: `Replace "${fromTxt}" → "${toTxt}"`,
      pillar: 'HANDS',
      command: `svg.edit replace_text from="${escapeQuoted(fromTxt)}" to="${escapeQuoted(toTxt)}"`,
      rationale: 'Symbolically replace text string across SVG nodes',
    };
  }

  // 5. Add text label to SVG
  const addTextMatch = c.match(/\b(?:add\s+(?:a\s+)?(?:text|label|heading|watermark)|أضف\s+نص)\s+["']?([^"']+?)["']?$/i);
  if (addTextMatch) {
    const txt = addTextMatch[1].replace(/[.!?]+$/, '').trim();
    return {
      title: `Add SVG label "${txt}"`,
      pillar: 'HANDS',
      command: `svg.edit add_text text="${escapeQuoted(txt)}"`,
      rationale: 'Insert contrast-aware editable SVG text node',
    };
  }

  // 6. Recolor SVG vector palette
  if (/\b(?:recolor|re-?colour|change\s+(?:the\s+)?colou?r|highlight|tint|paint)\b/i.test(c) || /لوّن/.test(c)) {
    const hex = extractColorFromClause(c) ?? '#2563EB';
    return {
      title: `Recolor vector accent to ${hex}`,
      pillar: 'HANDS',
      command: `svg.edit recolor=${hex}`,
      rationale: `Update foreground SVG vector layers to ${hex}`,
    };
  }

  // 7. Export / rasterize SVG to crisp PNG
  if (
    /\b(?:export|render|rasterize|convert|save)\b[\s\S]*\bpng\b/i.test(c) ||
    /\brasterize\b/i.test(c) ||
    /صدر[\s\S]*png/i.test(cn)
  ) {
    const scaleMatch = c.match(/\b([1-3])\s*[x×]\b/i);
    const scale = scaleMatch ? Number(scaleMatch[1]) : 2;
    return {
      title: `Export ${scale}× binary PNG`,
      pillar: 'HANDS',
      command: `svg.rasterize scale=${scale}`,
      rationale: `Render edited SVG back into crisp ${scale}× binary PNG`,
    };
  }

  // 8. Raster pixel filter
  const filterMatch = lower.match(/\b(grayscale|greyscale|invert|sepia|brighten|darken|contrast|threshold|pixelate|flip|rotate)\b/);
  if (filterMatch && !/\bsvg\b/i.test(c)) {
    const rawF = filterMatch[1];
    const mapped = rawF === 'greyscale' ? 'grayscale' : rawF === 'flip' ? 'flip_h' : rawF === 'rotate' ? 'rotate90' : rawF;
    return {
      title: `Apply ${mapped} image filter`,
      pillar: 'HANDS',
      command: `photo.filter ${mapped}`,
      rationale: `Run deterministic RGBA pixel transform (${mapped})`,
    };
  }

  // 9. Generate SVG chart from table
  if (/\b(?:chart|plot|bar\s+chart|visualize)\b/i.test(c)) {
    return {
      title: 'Generate SVG bar chart',
      pillar: 'HANDS',
      command: 'vector.chart',
      rationale: 'Render tabular numeric columns as editable SVG bar chart',
    };
  }

  // 10. Convert CSV <-> JSON
  if (/\bconvert\b[\s\S]*\b(json|csv)\b/i.test(c)) {
    const target = /\bcsv\b/i.test(c) ? 'csv' : 'json';
    return {
      title: `Convert table to ${target.toUpperCase()}`,
      pillar: 'HANDS',
      command: `grid.convert ${target}`,
      rationale: `Transform active dataset into ${target.toUpperCase()}`,
    };
  }

  // 10B. Auto-reconcile & patch conflicting files
  if (
    /\b(?:reconcile\s+and\s+patch|patch\s+(?:the\s+)?(?:conflict|discrepanc|mismatch|ledger|csv|file)|fix\s+(?:the\s+)?(?:conflict|discrepanc|mismatch)|sync\s+(?:the\s+)?(?:conflict|discrepanc|mismatch))\b/i.test(
      c
    ) ||
    /(?:أصلح\s+التعارض|صحّح\s+التعارض)/.test(c)
  ) {
    return {
      title: 'Reconcile & patch conflicting file',
      pillar: 'HANDS',
      command: 'craft.reconcile',
      rationale: 'Rewrite conflicting CSV/JSON/SVG fields to match the authoritative source and re-verify',
    };
  }

  // 11. Cross-file verification / reconciliation / mismatch detection
  if (
    /\b(?:compare|reconcile|cross[- ]?check|cross[- ]?verify|audit\s+across|flag\s+(?:any\s+)?(?:mismatch|discrepanc|conflict)|check\s+for\s+(?:mismatch|discrepanc|conflict))\b/i.test(
      c
    ) ||
    /(?:قارن|طابق|كشف\s+التعارض)/.test(c)
  ) {
    return {
      title: 'Cross-verify all workspace files',
      pillar: 'EYES',
      command: 'craft.verify',
      rationale: 'Reconcile grounded claims across distinct files and flag discrepancies',
    };
  }

  // 12. Ground into Knowledge Base
  if (/\b(?:ground|extract\s+(?:facts|claims)|index\s+into\s+kb)\b/i.test(c) || /وثّق\s+الحقائق/.test(c)) {
    return {
      title: 'Ground claims into Knowledge Base',
      pillar: 'EYES',
      command: 'craft.ground',
      rationale: 'Extract structured metrics and seal claims with SHA-256 for Q&A',
    };
  }

  // 13. Export PDF report / summary
  if (
    /\b(?:export|build|create|generate|compile|make)\b[\s\S]*\bpdf\b/i.test(c) ||
    /صدر[\s\S]*pdf|تقرير\s+pdf/i.test(cn)
  ) {
    return {
      title: 'Compile PDF verification report',
      pillar: 'HANDS',
      command: 'pdf.from_workspace',
      rationale: 'Author binary PDF 1.4 report from active workspace artifact & metadata',
    };
  }

  // 14. Package ZIP archive
  if (/\b(?:package|bundle|archive|export|compress)\b[\s\S]*\bzip\b/i.test(c) || /اضغط[\s\S]*zip/i.test(c)) {
    return {
      title: 'Package workspace as ZIP',
      pillar: 'HANDS',
      command: 'doc.package_zip',
      rationale: 'Bundle workspace artifacts into a CRC32-verified .zip archive',
    };
  }

  return null;
}

/**
 * Compile a natural-language (EN or AR) multi-step goal or explicit `/craft goal ...`
 * into a deterministic, dependency-resolved execution plan.
 *
 * Returns `null` when the input is not a Craft multi-step goal or cross-verify request,
 * ensuring zero interference with normal chat, Arabic grammar verification, or code commands.
 */
export function planNaturalLanguageCraftGoal(
  rawInput: string,
  workspace?: CraftWorkspaceState | null,
  explicitGoalCommand = false
): CraftGoalPlan | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;
  // Pasted documents / SKILL.md are ingest material, never a Craft goal.
  if (!explicitGoalCommand && (/^---\s*\n[\s\S]*?\n---/.test(trimmed) || trimmed.length > 1200 || /^#{1,3}\s/m.test(trimmed))) return null;
  // Incoming correspondence ("Analyze this email: From:/Subject: ...
  // invoice ... total ...") belongs to the correspondence analyzer,
  // which audits it against the KB and drafts a reply. The finance
  // branch below must not claim it on invoice+total alone and HALT
  // for missing ledger lines. Explicit /craft goal still overrides.
  if (!explicitGoalCommand && isIncomingCorrespondenceRequest(trimmed)) return null;

  const hasArabic = /[\u0600-\u06FF]/.test(trimmed);
  const hasLatin = /[A-Za-z]/.test(trimmed);
  const language: CraftGoalPlan['language'] =
    hasArabic && hasLatin ? 'MIXED' : hasArabic ? 'AR' : 'EN';

  // Part B multi-sentence problems (invoice/beam/assignment prose)
  // must reach their solver whole — clause splitting would fragment
  // quantities/domains. Single branch step unless the goal also asks
  // for a separate pipeline action (export/create/parse/...).
  {
    const cnAll = normalizeArabicForPlanning(trimmed);
    // Letter/document prompts must reach doc.create whole — clause
    // splitting would fragment recipient/invoice/amount/deadline slots
    // and the export clause would lose the letter body.
    if ((isLetterDraftRequest(trimmed) && /\b(?:docx|pdf|word\s+(?:file|document))\b/i.test(cnAll))
      || (/\b(?:docx|word\s+(?:file|document))\b/i.test(cnAll)
        && /\b(?:generate|create|make|draft|write|export)\b/i.test(cnAll))) {
      const wantsDocx = /\b(?:docx|word)\b/i.test(cnAll);
      const wantsPdf = /\bpdf\b/i.test(cnAll);
      const format = wantsDocx && wantsPdf ? 'both' : wantsPdf && !wantsDocx ? 'pdf' : 'docx';
      const step: CraftGoalStep = {
        id: 'step-01',
        title: `Draft letter/document (${format.toUpperCase()})`,
        pillar: 'HANDS',
        command: `doc.create format=${format} spec="${escapeQuoted(trimmed)}"`,
        rationale: 'Slot-extracted domain letter -> real DOCX/PDF artifact(s), verified: false',
      };
      return { goalText: trimmed, language, steps: [step],
        pipelinePreview: `/craft pipeline ${step.command}` };
    }
    const branch = parseSingleGoalClause(trimmed);
    const otherAction = /\b(?:export|create|generate|parse|render|convert|package|recolor)\b|(?:صدر|تصدير|انشي|صمم)/i.test(cnAll)
      && !/\bassign\b/i.test(cnAll);
    if (branch && /^(?:solve\.(?:finance|assign)|sim\.beam)\b/.test(branch.command)
      && !otherAction && !trimmed.includes('->')) {
      const step = { ...branch, id: 'step-01' };
      return {
        goalText: trimmed, language, steps: [step],
        pipelinePreview: `/craft pipeline ${step.command}`,
      };
    }
  }

  const clauses = splitGoalClauses(trimmed);
  const rawSteps: Array<Omit<CraftGoalStep, 'id'>> = [];

  for (const clause of clauses) {
    const parsed = parseSingleGoalClause(clause);
    if (!parsed) continue;
    // Avoid immediate duplicate identical commands (e.g. "compare files and flag any mismatch" -> 1 craft.verify)
    if (rawSteps.length > 0 && rawSteps[rawSteps.length - 1].command === parsed.command) {
      continue;
    }
    rawSteps.push(parsed);
  }

  if (rawSteps.length === 0) return null;

  const hasVerifyStep = rawSteps.some((s) => s.command === 'craft.verify' || s.command === 'craft.reconcile'
    || s.command.startsWith('audit.cross_modal') || s.command.startsWith('craft.link'));
  const distinctFamilies = countDistinctDocumentFamilies(workspace);

  // Strict anti-false-positive gate for unprefixed natural language:
  // Trigger if:
  //  - Explicit `/craft goal ...`, OR
  //  - Multi-step goal (2+ distinct Craft actions), OR
  //  - Explicit cross-file comparison/reconciliation (when workspace has artifacts or user asked to compare files)
  if (!explicitGoalCommand) {
    const isMultiStep = rawSteps.length >= 2;
    const isCrossVerifyIntent = hasVerifyStep && (distinctFamilies >= 1
      || rawSteps.some((s) => s.command.startsWith('audit.cross_modal') || s.command.startsWith('craft.link'))
      || /\b(?:files|documents|invoice|ledger|csv|pdf|conflict|mismatch)\b/i.test(trimmed));
    // Standalone Drop-4 solver/sim requests are explicit technical
    // intent (EN or AR, with or without an attachment): a single
    // solve.*/sim.* step routes cleanly instead of dying on the
    // multi-step gate (sealed audit fix).
    const isSolverSimStep = rawSteps.length === 1
      && /^(?:solve\.(?:lp|cpm|nest2d|finance|assign)|sim\.(?:stability|truss2d|beam))\b/.test(rawSteps[0].command);
    if (!isMultiStep && !isCrossVerifyIntent && !isSolverSimStep) {
      return null;
    }
  }

  // Symbolic prerequisite dependency resolver:
  // 1) If an svg.edit or svg.rasterize step appears while workspace active artifact is a raster IMAGE
  //    and no prior svg.parse is scheduled, auto-insert `svg.parse ocr=true`.
  const resolved: Array<Omit<CraftGoalStep, 'id'>> = [];
  const activeArtifact = workspace?.artifacts.find((a) => a.id === workspace.activeArtifactId)
    ?? workspace?.artifacts[workspace.artifacts.length - 1];
  let producesSvg = activeArtifact?.category === 'VECTOR';

  for (const step of rawSteps) {
    if (step.command.startsWith('svg.parse') || step.command.startsWith('vector.chart')) {
      producesSvg = true;
    }
    if (
      (step.command.startsWith('svg.edit') || step.command.startsWith('svg.rasterize')) &&
      !producesSvg &&
      (activeArtifact?.category === 'IMAGE' || resolved.some((r) => r.command.startsWith('photo.create')))
    ) {
      resolved.push({
        title: 'Auto-parse raster image to SVG + OCR',
        pillar: 'EYES',
        command: 'svg.parse ocr=true lang=eng',
        rationale: 'Prerequisite: vectorize active raster image + OCR before symbolic SVG edit',
        autoInserted: true,
      });
      producesSvg = true;
    }
    resolved.push(step);
  }

  // Cap at 8 deterministic steps
  const finalSteps: CraftGoalStep[] = resolved.slice(0, 8).map((s, idx) => ({
    ...s,
    id: `step-${String(idx + 1).padStart(2, '0')}`,
  }));

  return {
    goalText: trimmed,
    language,
    steps: finalSteps,
    pipelinePreview: `/craft pipeline ${finalSteps.map((s) => s.command).join(' -> ')}`,
  };
}
