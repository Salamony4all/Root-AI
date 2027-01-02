/**
 * Drop 3 — Eyes ↔ Brain Unification (`craftBrainBridge.ts`).
 *
 * Mīzān's perception tools (vision.*, pdf.*, solid3d.*) compile their
 * structured outputs into canonical Arabic-root SoilAtoms (verified:
 * false, STRUCTURED provenance) + GroundedCraftClaims, so the Arabic
 * algebraic brain (Tabayyun interval/count algebra, exact BigInt BOQ
 * arithmetic, exact constraint intervals) can audit perception against
 * specs, BOQs and 3D models in one algebra.
 *
 * Epistemic honesty: heuristic vision output is NEVER promoted into
 * VerifiedFactStore. Every audit containing a heuristic input carries
 * verified:false; exact BigInt / manifold sub-checks are tagged
 * separately via exactMathVerified. Missing scale, incompatible
 * dimensions, ambiguous entities and cyclic link graphs HALT or
 * abstain (MUTASHABIH) — values are never fabricated or coerced.
 */

import {
  compileSoilClaims, normalizeSoilKey, soilRootOf,
  type SoilAtom,
} from './soilIr';
import {
  analyzeTabayyun, entityMatchKey, normalizeUnitExact, type TabayyunReport,
} from './tabayyun';
import {
  parseRational, addRational, subRational, mulRational, cmpRational,
  rationalToString, type Rational,
} from './exactAlgebraSolver';
import {
  createJournal, journalBegin, journalPreview, journalCommit,
  journalRollback, journalUndo, journalRedo, type Journal,
} from './craftJournal';
import type { GroundedCraftClaim } from './craftGrounder';

// ------------------------------------------------------------------ types

export type PerceptionTool =
  | 'vision.match_symbol' | 'vision.measure' | 'vision.lines'
  | 'vision.calibrate_3d' | 'vision.stereo_depth' | 'vision.inverse_fit'
  | 'vision.diff' | 'vision.audit'
  | 'pdf.extract_tables' | 'pdf.extract_vectors' | 'solid3d.inspect'
  | 'solve.lp' | 'solve.cpm' | 'solve.nest2d'
  | 'sim.stability' | 'sim.truss2d'
  | 'solve.finance' | 'sim.beam' | 'solve.assign';

export interface PerceptionRecord {
  tool: PerceptionTool | string;
  /** Provenance source label (file name / workspace node). */
  source?: string;
  /** Entity the measurement is about (default per tool). */
  entity?: string;
  /** Symbol label for vision.match_symbol (door/window/...). */
  label?: string;
  /** Calibration for pixel measurements (vision.lines). */
  scaleMmPerPx?: number;
  /** Structured tool result (plain JSON-shaped data). */
  result: unknown;
}

export interface CrossModalConstraint {
  entity: string; attr: string;
  op: '<=' | '>=' | '==' | '<' | '>';
  value: number | string; unit: string; source?: string;
}

export interface AuditCrossModalInput {
  visionResults?: PerceptionRecord[];
  pdfTables?: Array<PerceptionRecord | unknown>;
  pdfVectors?: Array<PerceptionRecord | unknown>;
  solidInspect?: PerceptionRecord | unknown | Array<PerceptionRecord | unknown>;
  textClaims?: Array<string | { text: string; source?: string }>;
  constraints?: CrossModalConstraint[];
  /** Pre-compiled atoms (e.g. from grounded workspace knowledge). */
  atoms?: SoilAtom[];
  /** Bind a named-but-unmeasured constraint entity (crane / البرج) to
   *  the unique measured entity for that attribute. Brain-loop only:
   *  the workspace context makes the binding unambiguous. */
  resolveUnambiguousEntity?: boolean;
}

export interface ArithmeticCheck {
  kind: 'qty-rate-amount' | 'sum-subtotal' | 'sum-total' | 'subtotal-vat-total';
  label: string; ok: boolean;
  expected: string; actual: string;
  /** Exact rational actual − expected, as a string (never float). */
  delta: string; detail: string; verified: false;
}

export interface ConstraintCheck {
  entity: string; attr: string; op: CrossModalConstraint['op'];
  limit: string; unit: string;
  verdict: 'PASS' | 'VIOLATION' | 'INDETERMINATE';
  detail: string; source: string; verified: false;
}

export type CrossModalVerdict = 'MUHKAM' | 'MUTASHABIH' | 'TAARUD' | 'HALT';

export interface CrossModalAudit {
  verdict: CrossModalVerdict;
  haltReason?: string;
  tabayyun: TabayyunReport;
  arithmeticChecks: ArithmeticCheck[];
  constraintChecks: ConstraintCheck[];
  atoms: SoilAtom[];
  claims: GroundedCraftClaim[];
  summaryEn: string; summaryAr: string;
  auditSvg: string;
  proofSha256: string;
  /** Exact BigInt arithmetic / constraint / discrete-count / topology
   *  sub-checks all passed (and at least one ran). Pixel measurements
   *  themselves stay verified:false regardless. */
  exactMathVerified: boolean;
  verified: false;
}

// ---------------------------------------------------------------- helpers

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? v
    : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v.replace(/,/g, '')))
      ? Number(v.replace(/,/g, '')) : null;
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
/** Exact rational string ("10/3") -> float for the atom value; the
 *  exact string itself stays in the claim provenance. */
const ratNum = (v: unknown): number | null => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v !== 'string' || !v.trim()) return null;
  try {
    const r = parseRational(v.trim());
    return Number(r.num) / Number(r.den);
  } catch { return null; }
};

const ROOT_OF: Record<string, string> = {
  count: 'ع-د-د', height: 'ر-ف-ع', width: 'ع-ر-ض', depth: 'ع-م-ق',
  length: 'ط-و-ل', area: 'م-س-ح', volume: 'ح-ج-م', surface_area: 'س-ط-ح',
  unit_price: 'س-ع-ر', total: 'ج-م-ع', watertight: 'ح-ك-م',
  euler_characteristic: 'ع-د-د', angle: 'ز-و-ي', distance: 'ب-ع-د',
  objective: 'ح-س-ب', makespan: 'ز-م-ن', deadline_slack: 'ز-م-ن',
  critical_task_count: 'ع-د-د', sheets: 'ع-د-د', utilization: 'ن-س-ب',
  waste_area: 'م-س-ح', tipping_margin: 'ث-ب-ت', critical_tilt: 'م-ي-ل',
  safety_factor: 'ح-ك-م', stable: 'ث-ب-ت', max_stress: 'ج-ه-د',
  max_deflection: 'ح-ن-ي', structural_safe: 'ح-ك-م', on_time: 'ز-م-ن',
  mass: 'ك-ت-ل', tax: 'ض-ر-ب', discount: 'خ-ص-م', npv: 'ق-ي-م',
  subtotal: 'ج-م-ع', discrepancy_count: 'ع-د-د', ledger_consistent: 'ح-ك-م',
  max_moment: 'ع-ز-م', reaction: 'ر-د-د', equilibrium_residual: 'ت-و-ز',
  equilibrium_ok: 'ح-ك-م', assignment_count: 'ع-د-د', satisfiable: 'ح-ك-م',
  witness_constraint_count: 'ع-د-د',
};
const rootOf = (attr: string): string => ROOT_OF[attr] ?? soilRootOf(attr);

/** Canonical count entity: door -> doors, window -> windows (already
 *  plural stays), Arabic أبواب stays أبواب. */
export function countEntity(label: string): string {
  const k = normalizeSoilKey(label);
  if (!k) return k;
  if (/[\u0621-\u064a]/.test(k)) return k;
  const parts = k.split('_');
  const last = parts[parts.length - 1];
  if (!last.endsWith('s')) parts[parts.length - 1] = `${last}s`;
  return parts.join('_');
}

let atomSeq = 0;
interface AtomSpec {
  entity: string; attr: string; value: number; unit: string;
  uncertainty?: number; exactDiscrete?: boolean;
  source: string; claim: string;
  layer: GroundedCraftClaim['sourceLayer'];
}
class AtomSink {
  atoms: SoilAtom[] = [];
  claims: GroundedCraftClaim[] = [];
  add(s: AtomSpec): void {
    const entity = normalizeSoilKey(s.entity) || 'subject';
    const attr = normalizeSoilKey(s.attr) || 'value';
    this.atoms.push({
      id: `BRAIN-${++atomSeq}`, root: rootOf(attr), wazn: 'ATTR_VALUE',
      predicate: attr, args: [entity], polarity: 'POSITIVE',
      provenance: { tier: 'STRUCTURED', source: s.source, claim: s.claim },
      verified: false,
      attr: {
        name: attr, value: s.value, unit: s.unit,
        ...(s.uncertainty !== undefined && s.uncertainty > 0
          ? { uncertainty: s.uncertainty } : {}),
        ...(s.exactDiscrete ? { exactDiscrete: true } : {}),
      },
    });
    this.claims.push({
      id: `brain-claim-${this.claims.length + 1}`,
      key: `${entity}.${attr}`,
      value: `${s.value} ${s.unit}${s.uncertainty ? ` ±${s.uncertainty}` : ''}`.trim(),
      numericValue: s.value, unit: s.unit || undefined,
      sourceFile: s.source, sourceLayer: s.layer,
      arabicRootAnchor: rootOf(attr), rawLine: s.claim,
    });
  }
  property(entity: string, predicate: string, positive: boolean,
    source: string, claim: string, layer: GroundedCraftClaim['sourceLayer']): void {
    const e = normalizeSoilKey(entity) || 'subject';
    this.atoms.push({
      id: `BRAIN-${++atomSeq}`, root: rootOf(predicate), wazn: 'PROPERTY',
      predicate, args: [e], polarity: positive ? 'POSITIVE' : 'NEGATIVE',
      provenance: { tier: 'STRUCTURED', source, claim }, verified: false,
    });
    this.claims.push({
      id: `brain-claim-${this.claims.length + 1}`,
      key: `${e}.${predicate}`, value: positive ? 'true' : 'false',
      sourceFile: source, sourceLayer: layer,
      arabicRootAnchor: rootOf(predicate), rawLine: claim,
    });
  }
  isA(entity: string, kind: string, source: string, claim: string,
    layer: GroundedCraftClaim['sourceLayer']): void {
    const e = normalizeSoilKey(entity) || 'subject';
    this.atoms.push({
      id: `BRAIN-${++atomSeq}`, root: soilRootOf(kind), wazn: 'IS_A',
      predicate: 'is_a', args: [e, normalizeSoilKey(kind)], polarity: 'POSITIVE',
      provenance: { tier: 'STRUCTURED', source, claim }, verified: false,
    });
    this.claims.push({
      id: `brain-claim-${this.claims.length + 1}`,
      key: `${e}.is_a`, value: kind, sourceFile: source, sourceLayer: layer,
      arabicRootAnchor: soilRootOf(kind), rawLine: claim,
    });
  }
}

// ------------------------------------------------------- BOQ table model

export interface BoqRow {
  label: string; kind: string;
  qty?: string; rate?: string; amount?: string;
}

function parseBoqRows(result: unknown): BoqRow[] {
  const rowsRaw = isRec(result) ? arr(result.rows) : arr(result);
  const out: BoqRow[] = [];
  for (const r of rowsRaw) {
    if (!isRec(r)) continue;
    const values = isRec(r.values) ? r.values : {};
    const pick = (...keys: string[]): string | undefined => {
      for (const k of keys) {
        const v = values[k] ?? r[k];
        if (v !== undefined && v !== null && String(v).trim() !== '') return String(v).trim();
      }
      return undefined;
    };
    const label = pick('description', 'item', 'label', 'name', 'desc')
      ?? (arr(r.cells).length ? String(arr(r.cells)[0] ?? '') : '');
    out.push({
      label: label.trim(),
      kind: String(r.kind ?? 'data'),
      qty: pick('qty', 'quantity', 'count'),
      rate: pick('rate', 'unit_price', 'unitPrice', 'price'),
      amount: pick('amount', 'total', 'line_total', 'lineTotal'),
    });
  }
  return out;
}

const ratOf = (s: string | undefined): Rational | null => {
  if (s === undefined) return null;
  const clean = s.replace(/,/g, '').replace(/[^\d.\-/]/g, '');
  if (!clean || clean === '-' || clean === '.') return null;
  try { return parseRational(clean); } catch { return null; }
};

/** Exact BigInt BOQ arithmetic: qty×rate == amount per row,
 *  Σ data amounts == subtotal/total, subtotal+vat == total. */
export function auditBoqArithmetic(rows: BoqRow[]): ArithmeticCheck[] {
  const checks: ArithmeticCheck[] = [];
  const data = rows.filter((r) => r.kind === 'data' || r.kind === 'other');
  let sum: Rational | null = null;
  for (const row of data) {
    const q = ratOf(row.qty), rate = ratOf(row.rate), amount = ratOf(row.amount);
    if (amount) sum = sum ? addRational(sum, amount) : amount;
    if (q && rate && amount) {
      const expected = mulRational(q, rate);
      const delta = subRational(amount, expected);
      checks.push({
        kind: 'qty-rate-amount', label: row.label || '(row)',
        ok: delta.num === 0n,
        expected: rationalToString(expected), actual: rationalToString(amount),
        delta: rationalToString(delta),
        detail: `${row.label || 'row'}: qty ${rationalToString(q)} × rate ${rationalToString(rate)} = ${rationalToString(expected)} vs billed ${rationalToString(amount)} (exact delta ${rationalToString(delta)})`,
        verified: false,
      });
    }
  }
  const subtotal = rows.find((r) => r.kind === 'subtotal');
  const vat = rows.find((r) => r.kind === 'vat');
  const total = rows.find((r) => r.kind === 'total');
  const subAmt = ratOf(subtotal?.amount), vatAmt = ratOf(vat?.amount), totAmt = ratOf(total?.amount);
  if (sum && subAmt) {
    const delta = subRational(subAmt, sum);
    checks.push({
      kind: 'sum-subtotal', label: subtotal?.label || 'subtotal', ok: delta.num === 0n,
      expected: rationalToString(sum), actual: rationalToString(subAmt),
      delta: rationalToString(delta),
      detail: `Σ line amounts ${rationalToString(sum)} vs subtotal ${rationalToString(subAmt)} (exact delta ${rationalToString(delta)})`,
      verified: false,
    });
  }
  if (sum && totAmt && !subAmt) {
    const delta = subRational(totAmt, sum);
    checks.push({
      kind: 'sum-total', label: total?.label || 'total', ok: delta.num === 0n,
      expected: rationalToString(sum), actual: rationalToString(totAmt),
      delta: rationalToString(delta),
      detail: `Σ line amounts ${rationalToString(sum)} vs grand total ${rationalToString(totAmt)} (exact delta ${rationalToString(delta)})`,
      verified: false,
    });
  }
  if (subAmt && vatAmt && totAmt) {
    const expected = addRational(subAmt, vatAmt);
    const delta = subRational(totAmt, expected);
    checks.push({
      kind: 'subtotal-vat-total', label: total?.label || 'total', ok: delta.num === 0n,
      expected: rationalToString(expected), actual: rationalToString(totAmt),
      delta: rationalToString(delta),
      detail: `subtotal ${rationalToString(subAmt)} + VAT ${rationalToString(vatAmt)} = ${rationalToString(expected)} vs total ${rationalToString(totAmt)} (exact delta ${rationalToString(delta)})`,
      verified: false,
    });
  }
  return checks;
}

// ------------------------------------------------- perception compilers

function compileRecord(sink: AtomSink, rec: PerceptionRecord): BoqRow[] {
  const tool = rec.tool;
  const source = rec.source ?? tool;
  const r = isRec(rec.result) ? rec.result : {};
  const entity = rec.entity ?? 'subject';
  let boq: BoqRow[] = [];

  if (tool === 'vision.match_symbol') {
    const count = num(r.count) ?? arr(r.detections).length;
    const label = rec.label ?? String(r.symbol ?? r.label ?? 'symbol');
    const ent = countEntity(label);
    const boxes = arr(r.detections).slice(0, 12).map((d) => {
      const dd = isRec(d) ? d : {};
      return `[${dd.x},${dd.y},${dd.w}x${dd.h}]`;
    }).join(' ');
    sink.add({
      entity: ent, attr: 'count', value: count, unit: 'count', exactDiscrete: true,
      source, layer: 'vision_symbol',
      claim: `${tool}: ${count} ${label} detection(s)${boxes ? ` at ${boxes}` : ''} (threshold ${r.threshold ?? '?'}, verified:false)`,
    });
  } else if (tool === 'vision.measure') {
    for (const s of arr(r.segments)) {
      if (!isRec(s)) continue;
      const label = String(s.label ?? 'segment');
      if (num(s.lengthMm) !== null) {
        sink.add({
          entity: rec.entity ?? label, attr: 'length', value: num(s.lengthMm)!, unit: 'mm',
          uncertainty: num(s.uncertaintyMm) ?? undefined, source, layer: 'vision_metric',
          claim: `${tool}: ${label} length ${s.lengthMm}±${s.uncertaintyMm ?? 0} mm (scale ${r.scaleExact ?? r.scaleMmPerPx})`,
        });
      } else if (num(s.lengthPx) !== null) {
        sink.add({
          entity: rec.entity ?? label, attr: 'length', value: num(s.lengthPx)!, unit: 'px',
          source, layer: 'vision_metric',
          claim: `${tool}: ${label} length ${s.lengthPx} px (uncalibrated — no metric scale)`,
        });
      }
    }
    for (const p of arr(r.polygons)) {
      if (!isRec(p) || num(p.areaM2) === null) continue;
      sink.add({
        entity: rec.entity ?? String(p.label ?? 'polygon'), attr: 'area',
        value: num(p.areaM2)!, unit: 'm^2',
        uncertainty: num(p.uncertaintyMm2) !== null ? num(p.uncertaintyMm2)! / 1e6 : undefined,
        source, layer: 'vision_metric',
        claim: `${tool}: ${p.label ?? 'polygon'} area ${p.areaM2} m^2`,
      });
    }
    for (const a of arr(r.angles)) {
      if (!isRec(a) || num(a.degrees) === null) continue;
      sink.add({
        entity: rec.entity ?? String(a.label ?? 'angle'), attr: 'angle',
        value: num(a.degrees)!, unit: 'deg', source, layer: 'vision_metric',
        claim: `${tool}: ${a.label ?? 'angle'} ${a.degrees} deg`,
      });
    }
  } else if (tool === 'vision.lines') {
    const lines = arr(r.lines).filter(isRec);
    sink.add({
      entity: rec.entity ?? 'lines', attr: 'count',
      value: num(r.count) ?? lines.length, unit: 'count', exactDiscrete: true,
      source, layer: 'vision_metric',
      claim: `${tool}: ${num(r.count) ?? lines.length} line segment(s) detected`,
    });
    const longest = lines.reduce((m, l) => Math.max(m, num(l.length) ?? 0), 0);
    if (longest > 0) {
      if (rec.scaleMmPerPx && rec.scaleMmPerPx > 0) {
        sink.add({
          entity: rec.entity ?? 'longest_line', attr: 'length',
          value: longest * rec.scaleMmPerPx, unit: 'mm',
          uncertainty: rec.scaleMmPerPx, source, layer: 'vision_metric',
          claim: `${tool}: longest line ${longest}px × ${rec.scaleMmPerPx} mm/px`,
        });
      } else {
        sink.add({
          entity: rec.entity ?? 'longest_line', attr: 'length', value: longest, unit: 'px',
          source, layer: 'vision_metric',
          claim: `${tool}: longest line ${longest} px (uncalibrated — no metric scale)`,
        });
      }
    }
  } else if (tool === 'vision.calibrate_3d') {
    const h = isRec(r.height) ? r.height : null;
    if (h && num(h.heightMm) !== null) {
      sink.add({
        entity: rec.entity ?? 'building', attr: 'height',
        value: num(h.heightMm)!, unit: 'mm',
        uncertainty: num(h.uncertaintyMm) ?? undefined,
        source, layer: 'vision_metric',
        claim: `${tool}: cross-ratio height ${h.heightMm}±${h.uncertaintyMm ?? 0} mm (ref ${h.refMm} mm, f=${r.focalPx}px)`,
      });
    }
    if (num(r.distanceMm) !== null) {
      sink.add({
        entity: rec.entity ?? 'building', attr: 'distance',
        value: num(r.distanceMm)!, unit: 'mm',
        uncertainty: num(r.distanceUncertaintyMm) ?? undefined,
        source, layer: 'vision_metric',
        claim: `${tool}: distance ${r.distanceMm}±${r.distanceUncertaintyMm ?? 0} mm`,
      });
    }
  } else if (tool === 'vision.stereo_depth') {
    const stats = isRec(r.depthStats) ? r.depthStats : {};
    const unit = String(stats.unit ?? r.scaleUnit ?? 'relative');
    if (num(stats.median) !== null) {
      sink.add({
        entity: rec.entity ?? 'scene', attr: 'depth', value: num(stats.median)!,
        unit: unit === 'mm' ? 'mm' : '',
        uncertainty: unit === 'mm' ? num(stats.uncertaintyAtMedian) ?? undefined : undefined,
        source, layer: 'vision_3d',
        claim: `${tool}: median depth ${stats.median} ${unit}±${stats.uncertaintyAtMedian ?? 0} (valid ${r.validFraction}, occluded ${r.occludedFraction})`,
      });
    }
    const insp = isRec(r.meshInspection) ? r.meshInspection : null;
    if (insp) compileSolidInspect(sink, insp, rec.entity ?? 'relief', source);
  } else if (tool === 'vision.inverse_fit') {
    const kind = String(r.kind ?? 'object');
    sink.isA(entity, kind, source,
      `${tool}: primitive ${kind} IoU ${r.silhouetteIoU} chamfer ${r.edgeChamferPx}px MDL ${r.mdlScore}`,
      'vision_3d');
    const params = isRec(r.params) ? r.params : {};
    const size = arr(params.size).map(num);
    // Scene units are uncalibrated (depth–size ambiguity at z=0):
    // unitless atoms, never silently metres.
    if (size.length === 3 && size.every((v) => v !== null)) {
      const attrs = ['width', 'height', 'depth'];
      size.forEach((v, i) => sink.add({
        entity, attr: attrs[i], value: v!, unit: '', source, layer: 'vision_3d',
        claim: `${tool}: ${kind} ${attrs[i]} ${v} scene units (uncalibrated)`,
      }));
    }
    if (num(params.radius) !== null) {
      sink.add({
        entity, attr: 'radius', value: num(params.radius)!, unit: '',
        source, layer: 'vision_3d',
        claim: `${tool}: ${kind} radius ${params.radius} scene units (uncalibrated)`,
      });
    }
    if (num(r.silhouetteIoU) !== null) {
      sink.add({
        entity, attr: 'silhouette_iou', value: num(r.silhouetteIoU)! * 100, unit: '%',
        source, layer: 'vision_3d',
        claim: `${tool}: silhouette IoU ${r.silhouetteIoU}`,
      });
    }
  } else if (tool === 'vision.diff') {
    if (num(r.changedFraction) !== null) {
      sink.add({
        entity: rec.entity ?? 'image', attr: 'changed_fraction',
        value: num(r.changedFraction)! * 100, unit: '%', source, layer: 'vision_metric',
        claim: `${tool}: changed ${(num(r.changedFraction)! * 100).toFixed(2)}% in ${arr(r.regions).length} region(s), SSIM ${r.ssim}, PSNR ${r.psnrDb} dB`,
      });
    }
    if (num(r.ssim) !== null) {
      sink.add({
        entity: rec.entity ?? 'image', attr: 'ssim', value: num(r.ssim)!, unit: '',
        source, layer: 'vision_metric', claim: `${tool}: SSIM ${r.ssim}`,
      });
    }
  } else if (tool === 'vision.audit') {
    if (num(r.contrastRatio) !== null) {
      sink.add({
        entity: rec.entity ?? 'image', attr: 'contrast_ratio',
        value: num(r.contrastRatio)!, unit: '', source, layer: 'vision_metric',
        claim: `${tool}: WCAG contrast ${r.contrastRatio}:1 (AA ${r.wcagAA ? 'pass' : 'FAIL'}), ${arr(r.findings).length} finding(s)`,
      });
    }
    sink.property(rec.entity ?? 'image', 'status',
      arr(r.findings).length === 0, source,
      `${tool}: ${arr(r.findings).length} layout/exposure finding(s)`, 'vision_metric');
  } else if (tool === 'pdf.extract_tables') {
    boq = parseBoqRows(rec.result);
    const currency = String(r.currency ?? '');
    for (const row of boq) {
      const label = row.label || 'item';
      const ent = normalizeSoilKey(label) || 'item';
      const qty = num(row.qty), rate = num(row.rate), amount = num(row.amount);
      if (row.kind === 'data' || row.kind === 'other') {
        if (qty !== null) {
          sink.add({
            entity: countEntity(label), attr: 'count', value: qty, unit: 'count',
            exactDiscrete: Number.isInteger(qty), source, layer: 'pdf_table',
            claim: `${tool}: BOQ "${label}" qty ${row.qty}`,
          });
        }
        if (rate !== null) {
          sink.add({
            entity: ent, attr: 'unit_price', value: rate, unit: currency,
            source, layer: 'pdf_table',
            claim: `${tool}: BOQ "${label}" unit price ${row.rate}${currency ? ` ${currency}` : ''}`,
          });
        }
        if (amount !== null) {
          sink.add({
            entity: ent, attr: 'total', value: amount, unit: currency,
            source, layer: 'pdf_table',
            claim: `${tool}: BOQ "${label}" amount ${row.amount}${currency ? ` ${currency}` : ''}`,
          });
        }
      } else if (amount !== null) {
        sink.add({
          entity: 'boq', attr: row.kind === 'total' ? 'grand_total' : row.kind,
          value: amount, unit: currency, source, layer: 'pdf_table',
          claim: `${tool}: BOQ ${row.kind} ${row.amount}${currency ? ` ${currency}` : ''}`,
        });
      }
    }
  } else if (tool === 'pdf.extract_vectors') {
    const paths = arr(r.paths).filter(isRec);
    const scale = isRec(r.scale) ? r.scale : null;
    const denom = scale ? num(scale.denominator) : null;
    // PDF points -> real mm only through a detected 1:N scale.
    const toMm = denom ? (25.4 / 72) * denom : null;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity, longest = 0;
    for (const p of paths) {
      const pts = arr(p.points).filter(isRec);
      for (let i = 0; i < pts.length; i++) {
        const x = num(pts[i].x), y = num(pts[i].y);
        if (x === null || y === null) continue;
        minX = Math.min(minX, x); maxX = Math.max(maxX, x);
        minY = Math.min(minY, y); maxY = Math.max(maxY, y);
        if (i > 0) {
          const px = num(pts[i - 1].x), py = num(pts[i - 1].y);
          if (px !== null && py !== null) longest = Math.max(longest, Math.hypot(x - px, y - py));
        }
      }
    }
    const ent = rec.entity ?? 'drawing';
    const dim = (attr: string, pt: number) => {
      if (!(pt > 0) || !Number.isFinite(pt)) return;
      sink.add(toMm
        ? {
          entity: ent, attr, value: pt * toMm, unit: 'mm',
          uncertainty: toMm, source, layer: 'pdf_vector' as const,
          claim: `${tool}: ${attr} ${pt}pt at scale 1:${denom} = ${(pt * toMm).toFixed(1)} mm`,
        }
        : {
          entity: ent, attr, value: pt, unit: 'pt', source, layer: 'pdf_vector' as const,
          claim: `${tool}: ${attr} ${pt} pt (no detected scale — uncalibrated)`,
        });
    };
    if (Number.isFinite(minX)) { dim('width', maxX - minX); dim('height', maxY - minY); }
    dim('length', longest);
    // Runtime shape: CadIR paper dimensions in mm (scale applied only
    // when the extractor was asked to; claim says which).
    const cad = isRec(r.cad) ? r.cad : null;
    if (cad && !Number.isFinite(minX)) {
      for (const attr of ['width', 'height'] as const) {
        const v = num(cad[attr]);
        if (v !== null && v > 0) {
          sink.add({
            entity: ent, attr, value: v, unit: 'mm', source, layer: 'pdf_vector',
            claim: `${tool}: CadIR ${attr} ${v} mm (paper size${denom ? `, detected scale 1:${denom}` : ', no detected scale'})`,
          });
        }
      }
    }
    if (denom) {
      sink.add({
        entity: ent, attr: 'scale_denominator', value: denom, unit: 'count',
        exactDiscrete: true, source, layer: 'pdf_vector',
        claim: `${tool}: detected drawing scale 1:${denom}`,
      });
    }
  } else if (tool === 'solid3d.inspect') {
    compileSolidInspect(sink, r, rec.entity ?? 'solid', source);
  } else if (tool === 'solve.lp') {
    const ent = rec.entity ?? 'objective';
    const obj = ratNum(r.objective);
    if (r.status === 'OPTIMAL' && obj !== null) {
      sink.add({
        entity: ent, attr: 'objective', value: obj, unit: '',
        source, layer: 'solver_exact',
        claim: `${tool}: exact optimum objective = ${r.objective} (${r.sense ?? 'max'}), strong duality c^T x == b^T y verified in BigInt rationals, exactMathVerified=${r.exactMathVerified}`,
      });
    }
  } else if (tool === 'solve.cpm') {
    const ent = rec.entity ?? 'project';
    const unit = typeof r.unit === 'string' && r.unit ? r.unit : 'day';
    const makespan = ratNum(r.makespan);
    if (r.status === 'OK' && makespan !== null) {
      sink.add({
        entity: ent, attr: 'makespan', value: makespan, unit,
        source, layer: 'solver_exact',
        claim: `${tool}: exact makespan = ${r.makespan} ${unit}, critical path [${arr(r.criticalPath).join(' -> ')}]`,
      });
      sink.add({
        entity: ent, attr: 'critical_task_count',
        value: arr(r.criticalPath).length, unit: 'count', exactDiscrete: true,
        source, layer: 'solver_exact',
        claim: `${tool}: ${arr(r.criticalPath).length} critical task(s) with zero total float (exact)`,
      });
      const dc = isRec(r.deadlineCheck) ? r.deadlineCheck : null;
      const slack = dc ? ratNum(dc.slack) : null;
      if (dc && slack !== null) {
        sink.add({
          entity: ent, attr: 'deadline_slack', value: slack, unit,
          source, layer: 'solver_exact',
          claim: `${tool}: deadline ${dc.deadline} ${unit}, exact slack = ${dc.slack} ${unit} (${dc.status})`,
        });
        sink.property(ent, 'on_time', dc.status === 'ON_TIME', source,
          `${tool}: schedule ${dc.status} vs deadline ${dc.deadline} ${unit} (exact slack ${dc.slack})`,
          'solver_exact');
      }
    }
  } else if (tool === 'solve.nest2d') {
    const ent = rec.entity ?? 'nesting';
    if (r.status === 'OK' && num(r.sheets) !== null) {
      sink.add({
        entity: ent, attr: 'sheets', value: num(r.sheets)!, unit: 'count',
        exactDiscrete: true, source, layer: 'solver_exact',
        claim: `${tool}: ${r.sheets} sheet(s) via ${r.heuristic ?? 'MaxRects'}, exact zero-overlap + containment certificate`,
      });
      const util = ratNum(r.utilization);
      if (util !== null) {
        sink.add({
          entity: ent, attr: 'utilization', value: util * 100, unit: '%',
          source, layer: 'solver_exact',
          claim: `${tool}: exact utilization = ${r.utilization} (${r.utilizationPercent}%), waste area ${r.wasteArea}`,
        });
      }
    }
  } else if (tool === 'sim.stability') {
    const ent = rec.entity ?? 'solid';
    if (r.status === 'OK') {
      if (num(r.marginMm) !== null) {
        sink.add({
          entity: ent, attr: 'tipping_margin', value: num(r.marginMm)!,
          unit: 'mm', source, layer: 'sim_physics',
          claim: `${tool}: CG projection tipping margin ${r.marginMm} mm inside support polygon (signed-tetrahedron CG)`,
        });
      }
      if (num(r.criticalTiltDeg) !== null) {
        sink.add({
          entity: ent, attr: 'critical_tilt', value: num(r.criticalTiltDeg)!,
          unit: 'deg', source, layer: 'sim_physics',
          claim: `${tool}: critical tilt angle ${r.criticalTiltDeg} deg`,
        });
      }
      if (num(r.safetyFactor) !== null) {
        sink.add({
          entity: ent, attr: 'safety_factor', value: num(r.safetyFactor)!,
          unit: '', source, layer: 'sim_physics',
          claim: `${tool}: overturning safety factor ${r.safetyFactor} under lateral load`,
        });
      }
      if (num(r.massKg) !== null) {
        sink.add({
          entity: ent, attr: 'mass', value: num(r.massKg)!, unit: 'kg',
          source, layer: 'sim_physics',
          claim: `${tool}: mass ${r.massKg} kg from exact mesh volume x density`,
        });
      }
      if (typeof r.stable === 'boolean') {
        // Lateral-load overturning: safetyFactor < 1 is NEGATIVE stable
        // even if a stale record claims stable:true (sealed audit fix).
        const sf = num(r.safetyFactor);
        sink.property(ent, 'stable', r.stable && (sf === null || sf >= 1), source,
          `${tool}: stable=${r.stable}, margin ${r.marginMm} mm, CG [${arr(r.cgMm).join(', ')}] mm`,
          'sim_physics');
      }
    }
  } else if (tool === 'sim.truss2d') {
    const ent = rec.entity ?? 'truss';
    if (r.status === 'OK') {
      if (num(r.maxStressMPa) !== null) {
        sink.add({
          entity: ent, attr: 'max_stress', value: num(r.maxStressMPa)!,
          unit: 'mpa', source, layer: 'sim_physics',
          claim: `${tool}: max member stress ${r.maxStressMPa} MPa (direct stiffness FEA, equilibrium residual ${isRec(r.equilibrium) ? r.equilibrium.maxResidual : '?'})`,
        });
      }
      if (num(r.maxDeflectionMm) !== null) {
        sink.add({
          entity: ent, attr: 'max_deflection', value: num(r.maxDeflectionMm)!,
          unit: 'mm', source, layer: 'sim_physics',
          claim: `${tool}: max nodal deflection ${r.maxDeflectionMm} mm`,
        });
      }
      if (typeof r.structuralSafe === 'boolean') {
        sink.property(ent, 'structural_safe', r.structuralSafe, source,
          `${tool}: structural_safe=${r.structuralSafe} (yieldChecked=${r.yieldChecked}, equilibrium ok=${isRec(r.equilibrium) ? r.equilibrium.ok : '?'})`,
          'sim_physics');
      }
    }
  } else if (tool === 'solve.finance') {
    const ent = rec.entity ?? 'invoice';
    const unit = typeof r.currency === 'string' && r.currency !== 'UNSPECIFIED'
      ? r.currency.toLowerCase() : '';
    if (r.status === 'OK' || r.status === 'TAARUD') {
      const total = ratNum(r.totalRounded);
      if (total !== null) {
        sink.add({
          entity: ent, attr: 'total', value: total, unit,
          source, layer: 'solver_exact',
          claim: `${tool}: exact ledger total = ${r.totalRounded} ${r.currency} (totalCents=${r.totalCents}, exact unrounded ${r.totalExact}), exactMathVerified=${r.exactMathVerified}`,
        });
      }
      const taxCents = num(r.taxCents);
      if (taxCents !== null) {
        sink.add({
          entity: ent, attr: 'tax', value: taxCents / 100, unit,
          source, layer: 'solver_exact',
          claim: `${tool}: exact tax = ${r.taxCents} cents (exact ${r.taxExact})`,
        });
      }
      const discCents = num(r.totalDiscountCents);
      if (discCents !== null && discCents !== 0) {
        sink.add({
          entity: ent, attr: 'discount', value: discCents / 100, unit,
          source, layer: 'solver_exact',
          claim: `${tool}: exact total discount = ${r.totalDiscountCents} cents`,
        });
      }
      const npvRec = isRec(r.npv) ? r.npv : null;
      const npvVal = npvRec ? ratNum(npvRec.npvRounded) : null;
      if (npvRec && npvVal !== null) {
        sink.add({
          entity: ent, attr: 'npv', value: npvVal, unit,
          source, layer: 'solver_exact',
          claim: `${tool}: exact NPV = ${npvRec.npvExact} (rounded ${npvRec.npvRounded}) at rate ${npvRec.rate}`,
        });
      }
      const discCount = arr(r.discrepancies).length;
      sink.add({
        entity: ent, attr: 'discrepancy_count', value: discCount,
        unit: 'count', exactDiscrete: true, source, layer: 'solver_exact',
        claim: `${tool}: ${discCount} exact claimed-vs-computed discrepancy(ies)${discCount ? ` — TAARUD, first delta ${isRec(arr(r.discrepancies)[0]) ? (arr(r.discrepancies)[0] as Rec).delta : '?'}` : ' — ledger MUHKAM'}`,
      });
      sink.property(ent, 'ledger_consistent', r.status === 'OK', source,
        `${tool}: verdict=${r.verdict}, discrepancies=${discCount} (exact BigInt cents)`,
        'solver_exact');
    }
  } else if (tool === 'sim.beam') {
    const ent = rec.entity ?? 'beam';
    if (r.status === 'OK') {
      const moment = isRec(r.moment) ? ratNum(r.moment.maxAbsNm) : null;
      if (moment !== null) {
        sink.add({
          entity: ent, attr: 'max_moment', value: moment, unit: 'n*m',
          source, layer: 'sim_physics',
          claim: `${tool}: exact max |bending moment| = ${(r.moment as Rec).maxAbsNm} N·m at x=${(r.moment as Rec).maxAbsAtM} m (${r.support}, span ${r.lengthM} m)`,
        });
      }
      const reactions = isRec(r.reactions) ? r.reactions : {};
      const reactionVal = ratNum(reactions.leftN ?? reactions.fixedN);
      if (reactionVal !== null) {
        sink.add({
          entity: ent, attr: 'reaction', value: reactionVal, unit: 'n',
          source, layer: 'sim_physics',
          claim: `${tool}: exact ${reactions.leftN !== undefined ? 'left' : 'fixed'} reaction = ${reactions.leftN ?? reactions.fixedN} N, total load ${r.totalLoadN} N`,
        });
      }
      const stress = isRec(r.stress) ? ratNum(r.stress.maxAbsMPa) : null;
      if (stress !== null) {
        sink.add({
          entity: ent, attr: 'max_stress', value: stress, unit: 'mpa',
          source, layer: 'sim_physics',
          claim: `${tool}: exact max bending stress = ${(r.stress as Rec).maxAbsMPa} MPa (utilization ${(r.stress as Rec).utilization ?? 'n/a'})`,
        });
      }
      const defl = isRec(r.deflection) ? ratNum(r.deflection.maxAbsDownwardMm) : null;
      if (defl !== null) {
        sink.add({
          entity: ent, attr: 'max_deflection', value: defl, unit: 'mm',
          source, layer: 'sim_physics',
          claim: `${tool}: exact max downward deflection = ${(r.deflection as Rec).maxAbsDownwardMm} mm at x=${(r.deflection as Rec).maxAbsAtM} m`,
        });
      }
      const eq = isRec(r.equilibrium) ? r.equilibrium : null;
      if (eq) {
        sink.add({
          entity: ent, attr: 'equilibrium_residual',
          value: ratNum(eq.residual) ?? 0, unit: 'n', exactDiscrete: true,
          source, layer: 'sim_physics',
          claim: `${tool}: exact equilibrium residual = ${eq.residual} (sumFy=${eq.sumFyN}, sumMoment=${eq.sumMomentNm})`,
        });
        sink.property(ent, 'equilibrium_ok', eq.ok === true, source,
          `${tool}: equilibrium ok=${eq.ok}, exactMathVerified=${r.exactMathVerified}`,
          'sim_physics');
      }
      if (isRec(r.stress) && typeof r.stress.withinYield === 'boolean') {
        sink.property(ent, 'structural_safe', r.stress.withinYield, source,
          `${tool}: withinYield=${r.stress.withinYield}, utilization=${r.stress.utilization}`,
          'sim_physics');
      }
    }
  } else if (tool === 'solve.assign') {
    const ent = rec.entity ?? 'assignment';
    if (r.status === 'FEASIBLE' && isRec(r.assignment)) {
      const entries = Object.entries(r.assignment);
      sink.add({
        entity: ent, attr: 'assignment_count', value: entries.length,
        unit: 'count', exactDiscrete: true, source, layer: 'solver_exact',
        claim: `${tool}: feasible assignment ${entries.map(([k, v]) => `${k}=${JSON.stringify(v)}`).join(', ')} (certificate re-checked, exactMathVerified=${r.exactMathVerified})`,
      });
      sink.property(ent, 'satisfiable', true, source,
        `${tool}: FEASIBLE with checked certificate`, 'solver_exact');
    } else if (r.status === 'UNSAT') {
      const witness = isRec(r.witness) ? r.witness : null;
      const count = witness ? arr(witness.constraintIds).length : 0;
      sink.add({
        entity: ent, attr: 'witness_constraint_count', value: count,
        unit: 'count', exactDiscrete: true, source, layer: 'solver_exact',
        claim: `${tool}: UNSAT, inclusion-minimal witness [${witness ? arr(witness.constraintIds).join(', ') : ''}] (each removal re-solved satisfiable)`,
      });
      sink.property(ent, 'satisfiable', false, source,
        `${tool}: UNSAT with minimal witness`, 'solver_exact');
    }
  }
  return boq;
}

function compileSolidInspect(sink: AtomSink, insp: Rec, entity: string, source: string): void {
  const bbox = isRec(insp.bbox) ? insp.bbox : {};
  const size = arr(bbox.size).map(num);
  const attrs = ['width', 'height', 'depth'];
  // bbox size order in craftSolid3d is [x, y, z]; width=x, depth=y, height=z
  const order = [0, 2, 1];
  order.forEach((axis, i) => {
    const v = size[axis];
    if (v !== null && v !== undefined) {
      sink.add({
        entity, attr: attrs[i], value: v, unit: 'mm', source, layer: 'solid3d_metric',
        claim: `solid3d.inspect: ${attrs[i]} ${v} mm (exact mesh bbox)`,
      });
    }
  });
  if (num(insp.volumeMm3) !== null) {
    sink.add({
      entity, attr: 'volume', value: num(insp.volumeMm3)!, unit: 'mm^3',
      source, layer: 'solid3d_metric',
      claim: `solid3d.inspect: volume ${insp.volumeMm3} mm^3 (exact signed-volume integral)`,
    });
  }
  if (num(insp.surfaceAreaMm2) !== null) {
    sink.add({
      entity, attr: 'surface_area', value: num(insp.surfaceAreaMm2)!, unit: 'mm^2',
      source, layer: 'solid3d_metric',
      claim: `solid3d.inspect: surface area ${insp.surfaceAreaMm2} mm^2`,
    });
  }
  if (typeof insp.watertight === 'boolean') {
    sink.property(entity, 'watertight', insp.watertight, source,
      `solid3d.inspect: watertight=${insp.watertight} manifold=${insp.manifold} open=${insp.openBoundaryEdgeCount}`,
      'solid3d_metric');
  }
  if (num(insp.eulerCharacteristic) !== null) {
    sink.add({
      entity, attr: 'euler_characteristic', value: num(insp.eulerCharacteristic)!,
      unit: 'count', exactDiscrete: true, source, layer: 'solid3d_metric',
      claim: `solid3d.inspect: Euler V−E+F = ${insp.eulerCharacteristic} (exact topology)`,
    });
  }
}

// ---------------------------------------------------- text spec compiler

const ATTR_WORDS: Array<[RegExp, string]> = [
  [/\b(height|tall)\b|الارتفاع|ارتفاع/i, 'height'],
  [/\bwidth\b|العرض|عرض/i, 'width'],
  [/\bdepth\b|العمق|عمق/i, 'depth'],
  [/\blength\b|الطول|طول/i, 'length'],
  [/\barea\b|المساحة|مساحة/i, 'area'],
  [/\bvolume\b|الحجم|حجم/i, 'volume'],
];
const UNIT_WORDS: Record<string, string> = {
  m: 'm', meter: 'm', meters: 'm', metre: 'm', metres: 'm', 'متر': 'm', 'أمتار': 'm',
  mm: 'mm', cm: 'cm', km: 'km', 'مم': 'mm', 'سم': 'cm',
  'm2': 'm^2', 'm^2': 'm^2', 'متر مربع': 'm^2', 'متر_مربع': 'm^2',
  'm3': 'm^3', 'm^3': 'm^3', 'متر مكعب': 'm^3', 'متر_مكعب': 'm^3',
  l: 'l', liter: 'l', liters: 'l', litre: 'l', 'لتر': 'l',
};
// No \b: Arabic letters are non-\w in JS, so \b never fires after متر.
const NUM_UNIT_RE = /(-?\d+(?:\.\d+)?)\s*(m\^2|m2|m\^3|m3|mm|cm|km|meters?|metres?|liters?|litres?|متر\s*مربع|متر\s*مكعب|متر|أمتار|مم|سم|لتر|m|l)(?![\u0621-\u064aA-Za-z])/i;

export interface CompiledTextSpec {
  atoms: SoilAtom[]; constraints: CrossModalConstraint[];
}

/** Strip Arabic proclitic prefixes (ال، لـ، بـ، و) morphologically:
 *  للارتفاع -> ارتفاع, والبرج -> برج, بالمخطط -> مخطط. Applied only
 *  when a stem of >=2 letters remains. */
export function stripArabicPrefixes(word: string): string {
  let w = word.replace(/[\u064b-\u0652]/g, '');
  // للـ (li + al) first: للارتفاع, للبرج
  if (/^لل/.test(w) && w.length > 4) w = w.slice(2);
  else if (/^[لبو]ال/.test(w) && w.length > 4) w = w.slice(3);
  else if (/^ال/.test(w) && w.length > 3) w = w.slice(2);
  else if (/^[لب]/.test(w) && w.length > 3 && !/^(باب|برج|بناء|لبن)/.test(w)) w = w.slice(1);
  return w;
}

const AR_ATTR: Record<string, string> = {
  'ارتفاع': 'height', 'عرض': 'width', 'عمق': 'depth',
  'طول': 'length', 'مساحة': 'area', 'حجم': 'volume',
};
const EN_ATTR = 'height|width|depth|length|area|volume';
const EN_STOP_ENTITY = new Set([
  'the', 'a', 'an', 'max', 'maximum', 'min', 'minimum', 'limit', 'is', 'are',
  'was', 'were', 'of', 'at', 'most', 'least', 'more', 'than', 'no', 'exceed',
  'exceeds', 'under', 'over', 'below', 'above',
]);

/** Structural entity extraction — grammar, not a whitelist.
 *  EN: "<attr> of (the) <entity>", "(the) <entity> <attr> is",
 *  "<entity>'s <attr>", "(the) <entity> is <num> <unit> tall".
 *  AR: iḍāfa "<attr> <entity>" with proclitic stripping
 *  (ارتفاع البرج -> برج, لارتفاع الرافعة -> رافعة).
 *  Falls back to 'subject' only when no entity noun is present;
 *  auditCrossModal then binds 'subject' to the unique measured
 *  entity for that attribute when unambiguous. */
export function extractSpecEntity(claim: string, attr: string): string {
  const arAttrWord = Object.keys(AR_ATTR).find((k) => AR_ATTR[k] === attr);
  if (arAttrWord) {
    // (الحد الأقصى|الأدنى)? لـ?<attr> <entity> — entity is the noun
    // immediately after the attribute in construct state, unless the
    // next token is a number/unit (no entity stated).
    const re = new RegExp(
      `(?:^|\\s)(?:ل|ب|و)?(?:ال)?${arAttrWord}\\s+([\\u0621-\\u064a]+)`);
    const m = claim.match(re);
    if (m) {
      const ent = stripArabicPrefixes(m[1]);
      if (ent && !AR_ATTR[ent] && !/^(متر|مم|سم|لتر|هو|هي)$/.test(ent)) return ent;
    }
  }
  const clean = (phrase: string): string => {
    const words = phrase.toLowerCase().replace(/[^a-z\s-]/g, ' ').split(/\s+/)
      .filter((w) => w && !EN_STOP_ENTITY.has(w));
    return words.length ? words.join('_') : 'subject';
  };
  let m = claim.match(new RegExp(
    `\\b(?:${EN_ATTR})\\s+of\\s+(?:the\\s+)?([a-z][a-z\\s-]*?)(?:\\s+is\\b|\\s*=|\\s*:|\\s+\\d|$)`, 'i'));
  if (m) return clean(m[1]);
  m = claim.match(new RegExp(
    `(?:^|\\bthe\\s+)([a-z][a-z\\s-]*?)'s\\s+(?:${EN_ATTR})\\b`, 'i'));
  if (m) return clean(m[1]);
  m = claim.match(new RegExp(
    `(?:^|\\bthe\\s+)([a-z][a-z\\s-]*?)\\s+(?:${EN_ATTR})\\s*(?:is|=|:)`, 'i'));
  if (m) return clean(m[1]);
  if (attr === 'height') {
    m = claim.match(/(?:^|\bthe\s+)([a-z][a-z\s-]*?)\s+is\s+(?:about\s+)?-?\d/i);
    if (m && /\btall\b/i.test(claim)) return clean(m[1]);
  }
  return 'subject';
}

/** Compile EN/AR spec/contract text into atoms + constraints.
 *  "max height of crane is 12 m" / "الحد الأقصى لارتفاع البرج 15 متر"
 *  -> constraint on the structurally extracted entity;
 *  "door count is 9" / "عدد المصابيح 14" -> exact count atom for ANY
 *  noun; "the height is 4.20 m" -> subject atom (bound later to the
 *  unique measured entity); anything else goes through
 *  compileSoilClaims (USER tier). */
export function compileTextSpec(text: string, source = 'user-spec'): CompiledTextSpec {
  const atoms: SoilAtom[] = [];
  const constraints: CrossModalConstraint[] = [];
  const sink = new AtomSink();
  const claim = text.trim();
  const isMax = /\b(max|maximum|at most|no more than|limit|ceiling)\b|الحد الأقصى|حد أقصى|لا يتجاوز|الأقصى/i.test(claim);
  const isMin = /\b(min|minimum|at least|no less than)\b|الحد الأدنى|حد أدنى|لا يقل/i.test(claim);
  const pushCount = (entity: string, value: number): CompiledTextSpec => {
    sink.add({
      entity, attr: 'count', value, unit: 'count',
      exactDiscrete: true, source, layer: 'metadata', claim,
    });
    sink.atoms[sink.atoms.length - 1].provenance.tier = 'USER';
    return { atoms: sink.atoms, constraints };
  };

  // Count, any noun: "lamp count is 14", "count of lamps is 14",
  // "the contract specifies 9 doors", "عدد <أي اسم> <رقم>".
  let m = claim.match(/\b([a-z][a-z-]*?)s?\s+count\s*(?:is|=|:)?\s*(\d+)\b/i)
    ?? claim.match(/\bcount\s+of\s+(?:the\s+)?([a-z][a-z-]*?)\s*(?:is|=|:)?\s*(\d+)\b/i);
  if (m && !EN_STOP_ENTITY.has(m[1].toLowerCase()))
    return pushCount(countEntity(m[1]), Number(m[2]));
  m = claim.match(/عدد\s+([\u0621-\u064a]+)\s*(?:هو|=|:)?\s*(\d+)/);
  if (m) {
    const noun = stripArabicPrefixes(m[1]);
    // Mapped count concepts bridge to the English perception label
    // (الأبواب -> doors); unmapped nouns stay Arabic (المصابيح).
    const bridged = entityMatchKey(noun);
    return pushCount(bridged === noun ? noun : bridged, Number(m[2]));
  }
  m = claim.match(/\b(?:specifies|specify|states|requires|lists|bills?|has|have|contains?)\s+(\d+)\s+([a-z][a-z-]*?)\b/i);
  if (m) return pushCount(countEntity(m[2]), Number(m[1]));

  const attrEntry = ATTR_WORDS.find(([re]) => re.test(claim));
  const numUnit = claim.match(NUM_UNIT_RE);
  if (attrEntry && numUnit) {
    const attr = attrEntry[1];
    const value = Number(numUnit[1]);
    const unit = UNIT_WORDS[numUnit[2].toLowerCase().replace(/\s+/g, ' ')]
      ?? UNIT_WORDS[numUnit[2]] ?? numUnit[2];
    const entity = extractSpecEntity(claim, attr);
    if (isMax || isMin) {
      constraints.push({ entity, attr, op: isMax ? '<=' : '>=', value, unit, source });
    } else {
      sink.add({ entity, attr, value, unit, source, layer: 'metadata', claim });
      sink.atoms[sink.atoms.length - 1].provenance.tier = 'USER';
    }
    return { atoms: sink.atoms, constraints };
  }

  atoms.push(...compileSoilClaims([claim], source, 'USER'));
  return { atoms, constraints };
}

// ------------------------------------------------------------ compilers

export interface CompiledPerception {
  atoms: SoilAtom[]; claims: GroundedCraftClaim[]; boqRows: BoqRow[];
}

function asRecord(v: unknown, tool: string): PerceptionRecord {
  if (isRec(v) && typeof v.tool === 'string' && 'result' in v) return v as unknown as PerceptionRecord;
  return { tool, result: v };
}

export function compilePerceptionToSoilAtoms(input: AuditCrossModalInput): CompiledPerception {
  const sink = new AtomSink();
  let boqRows: BoqRow[] = [];
  for (const rec of input.visionResults ?? []) boqRows.push(...compileRecord(sink, rec));
  for (const t of input.pdfTables ?? []) boqRows.push(...compileRecord(sink, asRecord(t, 'pdf.extract_tables')));
  for (const t of input.pdfVectors ?? []) compileRecord(sink, asRecord(t, 'pdf.extract_vectors'));
  const solids = input.solidInspect === undefined ? []
    : Array.isArray(input.solidInspect) ? input.solidInspect : [input.solidInspect];
  for (const s of solids) compileRecord(sink, asRecord(s, 'solid3d.inspect'));
  return { atoms: sink.atoms, claims: sink.claims, boqRows };
}

// ------------------------------------------------------------- SHA-256
// Pure-TS SHA-256 (FIPS 180-4) so audit sealing is synchronous and
// identical to WebCrypto sha256Hex; verified against it in tests.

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

export function sha256HexSync(text: string): string {
  const bytes = new TextEncoder().encode(text);
  const bitLen = bytes.length * 8;
  const padded = new Uint8Array(Math.ceil((bytes.length + 9) / 64) * 64);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 4, bitLen >>> 0);
  view.setUint32(padded.length - 8, Math.floor(bitLen / 2 ** 32));
  let h = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  const w = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));
  for (let block = 0; block < padded.length; block += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(block + i * 4);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i++) {
      const s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (hh + s1 + ch + SHA_K[i] + w[i]) >>> 0;
      const s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (s0 + maj) >>> 0;
      hh = g; g = f; f = e; e = (d + t1) >>> 0;
      d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    h = h.map((v, i) => (v + [a, b, c, d, e, f, g, hh][i]) >>> 0);
  }
  return h.map((v) => v.toString(16).padStart(8, '0')).join('');
}

// --------------------------------------------------------- audit engine

const escXml = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function auditSvgOf(
  verdict: CrossModalVerdict, tab: TabayyunReport,
  arithmetic: ArithmeticCheck[], constraints: ConstraintCheck[],
): string {
  const badge: Record<CrossModalVerdict, [string, string]> = {
    MUHKAM: ['مُحْكَم MUHKAM', '#047857'],
    MUTASHABIH: ['مُتَشَابِه MUTASHABIH', '#b45309'],
    TAARUD: ['تَعَارُض TAARUD', '#b91c1c'],
    HALT: ['تَوَقُّف HALT', '#475569'],
  };
  const [label, color] = badge[verdict];
  const lines: string[] = [
    `atoms ${tab.counts.atoms} · sources ${tab.counts.sources} · muhkam ${tab.counts.muhkam} · mutashabih ${tab.counts.mutashabih} · taarud ${tab.counts.taarud}`,
    ...arithmetic.map((c) => `${c.ok ? '✓' : '✗'} BOQ ${c.kind} ${c.label}: delta ${c.delta} (exact)`),
    ...constraints.map((c) => `${c.verdict === 'PASS' ? '✓' : c.verdict === 'VIOLATION' ? '✗' : '?'} ${c.entity}.${c.attr} ${c.op} ${c.limit} ${c.unit}: ${c.verdict}`),
    ...tab.taarud.map((c) => `✗ TAARUD ${c.kind}: ${c.detail}`),
    ...(tab.taarud[0] ? [`الْفُرْقَان: ${tab.taarud[0].furqan.questionAr}`, `Furqan: ${tab.taarud[0].furqan.questionEn}`] : []),
    'verified: false — Mohamed verifies',
  ].slice(0, 18);
  const height = 92 + lines.length * 20;
  const body = lines.map((l, i) =>
    `<text x="24" y="${108 + i * 20}" font-family="monospace" font-size="12" fill="#1e293b">${escXml(l.slice(0, 110))}</text>`).join('\n');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="760" height="${height}" viewBox="0 0 760 ${height}">\n`
    + `<rect width="760" height="${height}" fill="#f8fafc"/>\n`
    + `<rect x="16" y="16" width="728" height="52" rx="8" fill="${color}"/>\n`
    + `<text x="32" y="50" font-family="sans-serif" font-size="24" font-weight="bold" fill="#ffffff">${escXml(label)}</text>\n`
    + `<text x="560" y="50" font-family="sans-serif" font-size="13" fill="#ffffff">audit.cross_modal</text>\n`
    + `${body}\n</svg>`;
}

function checkConstraint(
  c: CrossModalConstraint, atoms: SoilAtom[],
): ConstraintCheck | { halt: string } {
  const source = c.source ?? 'user-spec';
  const base = {
    entity: normalizeSoilKey(c.entity), attr: normalizeSoilKey(c.attr),
    op: c.op, limit: String(c.value), unit: c.unit, source, verified: false as const,
  };
  if (!['<=', '>=', '==', '<', '>'].includes(c.op))
    return { halt: `constraint op "${c.op}" invalid (<=|>=|==|<|>)` };
  const limitNorm = c.unit ? normalizeUnitExact(num(c.value) ?? NaN, c.unit) : null;
  if (c.unit && !limitNorm)
    return { halt: `constraint unit "${c.unit}" unrecognised — refusing to coerce` };
  if (num(c.value) === null)
    return { halt: `constraint value "${c.value}" is not numeric` };
  const limit = limitNorm?.rational ?? parseRational(String(c.value));
  const matches = atoms.filter((a) => a.attr
    && entityMatchKey(a.args[0] ?? '') === entityMatchKey(base.entity)
    && normalizeSoilKey(a.attr.name) === base.attr);
  if (!matches.length) {
    return {
      ...base, verdict: 'INDETERMINATE',
      detail: `no measured ${base.entity}.${base.attr} atom — abstaining, not fabricating`,
    };
  }
  let worst: ConstraintCheck | null = null;
  const rank = { PASS: 0, INDETERMINATE: 1, VIOLATION: 2 } as const;
  for (const a of matches) {
    const attr = a.attr!;
    const vNorm = attr.unit ? normalizeUnitExact(attr.value, attr.unit) : null;
    if (attr.unit && !vNorm)
      return { halt: `measured unit "${attr.unit}" unrecognised — refusing to coerce` };
    if ((vNorm?.base ?? '') !== (limitNorm?.base ?? ''))
      return {
        halt: `incompatible dimensions for ${base.entity}.${base.attr}: measured ${attr.unit || '(unitless)'} (${vNorm?.base ?? 'unitless'}) vs limit ${c.unit || '(unitless)'} (${limitNorm?.base ?? 'unitless'}) — missing scale, HALT`,
      };
    const v = vNorm?.rational ?? parseRational(String(attr.value));
    const sig = Math.abs(attr.uncertainty ?? 0);
    const s = sig > 0
      ? (attr.unit ? normalizeUnitExact(sig, attr.unit)?.rational ?? parseRational(String(sig))
        : parseRational(String(sig)))
      : { num: 0n, den: 1n };
    const lo = subRational(v, s), hi = addRational(v, s);
    const unitLabel = limitNorm?.base ?? c.unit;
    const interval = `[${rationalToString(lo)}, ${rationalToString(hi)}] ${unitLabel}`;
    let verdict: ConstraintCheck['verdict'];
    let detail: string;
    if (c.op === '<=') {
      verdict = cmpRational(hi, limit) <= 0 ? 'PASS'
        : cmpRational(lo, limit) > 0 ? 'VIOLATION' : 'INDETERMINATE';
      detail = verdict === 'PASS' ? `${interval} entirely <= ${rationalToString(limit)}`
        : verdict === 'VIOLATION' ? `${interval} entirely > ${rationalToString(limit)} (strict violation)`
          : `limit ${rationalToString(limit)} falls inside ${interval} — indeterminate within ±σ`;
    } else if (c.op === '<') {
      verdict = cmpRational(hi, limit) < 0 ? 'PASS'
        : cmpRational(lo, limit) >= 0 ? 'VIOLATION' : 'INDETERMINATE';
      detail = `${interval} vs < ${rationalToString(limit)}`;
    } else if (c.op === '>=') {
      verdict = cmpRational(lo, limit) >= 0 ? 'PASS'
        : cmpRational(hi, limit) < 0 ? 'VIOLATION' : 'INDETERMINATE';
      detail = verdict === 'PASS' ? `${interval} entirely >= ${rationalToString(limit)}`
        : verdict === 'VIOLATION' ? `${interval} entirely < ${rationalToString(limit)} (strict violation)`
          : `limit ${rationalToString(limit)} falls inside ${interval} — indeterminate within ±σ`;
    } else if (c.op === '>') {
      verdict = cmpRational(lo, limit) > 0 ? 'PASS'
        : cmpRational(hi, limit) <= 0 ? 'VIOLATION' : 'INDETERMINATE';
      detail = `${interval} vs > ${rationalToString(limit)}`;
    } else {
      verdict = sig === 0 && cmpRational(v, limit) === 0 ? 'PASS'
        : cmpRational(lo, limit) <= 0 && cmpRational(hi, limit) >= 0 ? 'INDETERMINATE'
          : 'VIOLATION';
      detail = `${interval} vs == ${rationalToString(limit)}`;
    }
    const check: ConstraintCheck = { ...base, verdict, detail: `${a.provenance.source}: ${detail}` };
    if (!worst || rank[verdict] > rank[worst.verdict]) worst = check;
  }
  return worst!;
}

/**
 * audit.cross_modal — compile every perception/spec source into
 * SoilAtoms, run Tabayyun + exact BOQ arithmetic + exact constraint
 * intervals, and return a sealed forensic verdict. verified:false
 * whenever any input is heuristic (in practice: always, since atoms
 * themselves are unverified growth — Mohamed verifies).
 */
export function auditCrossModal(input: AuditCrossModalInput): CrossModalAudit {
  const compiled = compilePerceptionToSoilAtoms(input);
  const atoms: SoilAtom[] = [...compiled.atoms, ...(input.atoms ?? [])];
  const constraints: CrossModalConstraint[] = [...(input.constraints ?? [])];
  for (const claim of input.textClaims ?? []) {
    const text = typeof claim === 'string' ? claim : claim.text;
    const source = typeof claim === 'string' ? 'user-spec' : claim.source ?? 'user-spec';
    if (!text?.trim()) continue;
    const spec = compileTextSpec(text, source);
    atoms.push(...spec.atoms);
    constraints.push(...spec.constraints);
  }

  // Dedupe identical atoms (perceivedAtoms persisted across turns +
  // the same perception record re-compiled must not double-count as
  // two independent sources).
  const seenAtoms = new Set<string>();
  const dedupedAtoms = atoms.filter((a) => {
    const key = `${a.provenance.source}|${a.predicate}|${a.args.join(',')}|${a.polarity}`
      + `|${a.attr ? `${a.attr.value}${a.attr.unit}±${a.attr.uncertainty ?? 0}` : ''}`;
    if (seenAtoms.has(key)) return false;
    seenAtoms.add(key);
    return true;
  });
  atoms.length = 0;
  atoms.push(...dedupedAtoms);

  // Bind 'subject' spec atoms/constraints (no entity noun stated) to
  // the unique measured entity for that attribute; with the brain
  // loop's unambiguous-workspace flag, also bind a named entity that
  // has no measurement of its own. Ambiguous -> stays unbound and
  // the constraint honestly reports INDETERMINATE.
  const bindEntity = (entity: string, attr: string): string => {
    const measured = [...new Set(atoms
      .filter((a) => a.attr && normalizeSoilKey(a.attr.name) === normalizeSoilKey(attr)
        && entityMatchKey(a.args[0] ?? '') !== 'subject')
      .map((a) => a.args[0]))];
    if (measured.length !== 1) return entity;
    if (entity === 'subject') return measured[0];
    if (input.resolveUnambiguousEntity
      && !atoms.some((a) => a.attr && normalizeSoilKey(a.attr.name) === normalizeSoilKey(attr)
        && entityMatchKey(a.args[0] ?? '') === entityMatchKey(entity)))
      return measured[0];
    return entity;
  };
  for (const a of atoms) {
    if (a.attr && entityMatchKey(a.args[0] ?? '') === 'subject')
      a.args[0] = bindEntity('subject', a.attr.name);
  }
  for (const c of constraints) c.entity = bindEntity(c.entity, c.attr);

  const arithmeticChecks = auditBoqArithmetic(compiled.boqRows);
  const constraintChecks: ConstraintCheck[] = [];
  let haltReason: string | undefined;
  for (const c of constraints) {
    const checked = checkConstraint(c, atoms);
    if ('halt' in checked) { haltReason = checked.halt; break; }
    constraintChecks.push(checked);
  }

  const tabayyun = analyzeTabayyun(atoms);
  const sources = new Set(atoms.map((a) => a.provenance.source).filter(Boolean));
  for (const c of constraintChecks) sources.add(c.source);
  if (!haltReason && atoms.length === 0 && arithmeticChecks.length === 0)
    haltReason = 'no usable cross-modal source (no perception atoms, spec claims, or BOQ rows) — HALT, nothing fabricated';

  const arithmeticFail = arithmeticChecks.some((c) => !c.ok);
  const constraintViolation = constraintChecks.some((c) => c.verdict === 'VIOLATION');
  const constraintIndeterminate = constraintChecks.some((c) => c.verdict === 'INDETERMINATE');
  const discreteTaarud = tabayyun.taarud.some((c) => c.detail.includes('exact discrete count'));

  let verdict: CrossModalVerdict;
  if (haltReason) verdict = 'HALT';
  else if (tabayyun.taarud.length || arithmeticFail || constraintViolation) verdict = 'TAARUD';
  else if (constraintIndeterminate || tabayyun.mutashabih.length || sources.size < 2
    || (tabayyun.muhkam.length === 0 && constraintChecks.length === 0)) verdict = 'MUTASHABIH';
  else verdict = 'MUHKAM';

  const exactChecksRan = arithmeticChecks.length + constraintChecks.length
    + atoms.filter((a) => a.attr?.exactDiscrete).length;
  const exactMathVerified = exactChecksRan > 0 && !arithmeticFail
    && !constraintViolation && !discreteTaarud;

  const badgeAr = { MUHKAM: 'مُحْكَم', MUTASHABIH: 'مُتَشَابِه', TAARUD: 'تَعَارُض', HALT: 'تَوَقُّف' }[verdict];
  const summaryEn = verdict === 'HALT'
    ? `audit.cross_modal HALT: ${haltReason} (verified: false)`
    : `audit.cross_modal ${verdict}: ${tabayyun.counts.muhkam} muhkam, ${tabayyun.counts.mutashabih} mutashabih, `
      + `${tabayyun.counts.taarud} taarud across ${sources.size} source(s); `
      + `BOQ arithmetic ${arithmeticChecks.filter((c) => c.ok).length}/${arithmeticChecks.length} exact; `
      + `constraints ${constraintChecks.map((c) => c.verdict).join(', ') || 'none'}; `
      + `exactMathVerified=${exactMathVerified}, verified: false`
      + (tabayyun.taarud[0] ? `\nFurqan: ${tabayyun.taarud[0].furqan.questionEn}` : '');
  const summaryAr = verdict === 'HALT'
    ? `تَدْقِيقٌ مُتَقَاطِعٌ: تَوَقُّفٌ — ${haltReason} (غَيْرُ مُتَحَقَّقٍ)`
    : `تَدْقِيقٌ مُتَقَاطِعٌ: ${badgeAr} — مُحْكَمٌ ${tabayyun.counts.muhkam}، مُتَشَابِهٌ ${tabayyun.counts.mutashabih}، تَعَارُضٌ ${tabayyun.counts.taarud}، مِنْ ${sources.size} مَصْدَرٍ (غَيْرُ مُتَحَقَّقٍ — مُحَمَّدٌ هُوَ الْمُتَحَقِّقُ)`
      + (tabayyun.taarud[0] ? `\nالْفُرْقَانُ: ${tabayyun.taarud[0].furqan.questionAr}` : '');

  const proofSha256 = sha256HexSync(JSON.stringify({
    verdict,
    atoms: atoms.map((a) => `${a.predicate}(${a.args.join(',')})=${a.attr ? `${a.attr.value}${a.attr.unit}±${a.attr.uncertainty ?? 0}` : a.polarity}@${a.provenance.source}`),
    arithmetic: arithmeticChecks.map((c) => `${c.kind}:${c.label}:${c.delta}`),
    constraints: constraintChecks.map((c) => `${c.entity}.${c.attr}${c.op}${c.limit}${c.unit}:${c.verdict}`),
  }));

  return {
    verdict, ...(haltReason ? { haltReason } : {}),
    tabayyun, arithmeticChecks, constraintChecks,
    atoms, claims: compiled.claims,
    summaryEn, summaryAr,
    auditSvg: auditSvgOf(verdict, tabayyun, arithmeticChecks, constraintChecks),
    proofSha256, exactMathVerified, verified: false,
  };
}

// ------------------------------------------------------------ craft.link

export interface CraftLinkNode {
  id: string; tool: string; value: unknown;
  status: 'ok' | 'stale' | 'halted';
}
export interface CraftLinkWorkspace {
  nodes: Record<string, CraftLinkNode>;
  edges: Array<{ from: string; to: string }>;
}
export type CraftLinkCompute = (
  node: CraftLinkNode, inputs: Record<string, unknown>,
) => unknown;

export interface CraftLinkResult {
  journal: Journal<CraftLinkWorkspace>;
  ok: boolean;
  halt?: string;
  cycle?: string[];
  /** Topological recomputation order (propagate). */
  order?: string[];
  workspace: CraftLinkWorkspace;
  verified: false;
}

export const createCraftLinkState = (): Journal<CraftLinkWorkspace> =>
  createJournal<CraftLinkWorkspace>({ nodes: {}, edges: [] });

function findPath(ws: CraftLinkWorkspace, from: string, to: string): string[] | null {
  const adj = new Map<string, string[]>();
  for (const e of ws.edges) adj.set(e.from, [...(adj.get(e.from) ?? []), e.to]);
  const queue: string[][] = [[from]];
  const seen = new Set([from]);
  while (queue.length) {
    const path = queue.shift()!;
    const node = path[path.length - 1];
    if (node === to) return path;
    for (const next of adj.get(node) ?? []) {
      if (!seen.has(next)) { seen.add(next); queue.push([...path, next]); }
    }
  }
  return null;
}

/** Kahn topological sort; returns null + cycle nodes when cyclic. */
export function topoSortLinks(ws: CraftLinkWorkspace):
  { order: string[]; cycle: string[] | null } {
  const indeg = new Map<string, number>();
  for (const id of Object.keys(ws.nodes)) indeg.set(id, 0);
  for (const e of ws.edges) {
    if (!indeg.has(e.from)) indeg.set(e.from, 0);
    indeg.set(e.to, (indeg.get(e.to) ?? 0) + 1);
  }
  const queue = [...indeg.entries()].filter(([, d]) => d === 0).map(([id]) => id).sort();
  const order: string[] = [];
  const adj = new Map<string, string[]>();
  for (const e of ws.edges) adj.set(e.from, [...(adj.get(e.from) ?? []), e.to]);
  while (queue.length) {
    const id = queue.shift()!;
    order.push(id);
    for (const next of (adj.get(id) ?? []).sort()) {
      indeg.set(next, (indeg.get(next) ?? 0) - 1);
      if (indeg.get(next) === 0) queue.push(next);
    }
    queue.sort();
  }
  if (order.length !== indeg.size) {
    const cycle = [...indeg.entries()].filter(([, d]) => d > 0).map(([id]) => id);
    return { order, cycle };
  }
  return { order, cycle: null };
}

function linkInvariant(ws: CraftLinkWorkspace, haltOnTaarud: boolean): string[] {
  const errors: string[] = [];
  const { cycle } = topoSortLinks(ws);
  if (cycle) errors.push(`cyclic link graph: ${cycle.join(' -> ')}`);
  for (const node of Object.values(ws.nodes)) {
    const v = isRec(node.value) ? node.value : {};
    if (v.watertight === false)
      errors.push(`node ${node.id}: non-watertight solid invariant failed`);
    if (haltOnTaarud && v.verdict === 'TAARUD')
      errors.push(`node ${node.id}: audit TAARUD with haltOnTaarud=true`);
    if (node.status === 'halted')
      errors.push(`node ${node.id}: halted downstream step`);
  }
  return errors;
}

export type CraftLinkOp =
  | { op: 'add_node'; node: CraftLinkNode }
  | { op: 'add_link'; from: string; to: string; fromTool?: string; toTool?: string }
  | { op: 'remove_link'; from: string; to: string }
  | {
      op: 'propagate';
      compute: Record<string, CraftLinkCompute> | CraftLinkCompute;
      changed?: string[]; haltOnTaarud?: boolean;
    }
  | { op: 'inspect' } | { op: 'undo' } | { op: 'redo' };

/**
 * craft.link — journaled reactive dependency DAG. add_link that would
 * close a cycle HALTs with the exact cycle path and zero mutation.
 * propagate recomputes downstream nodes in topological order inside
 * one journal transaction: any throw / HALT / invariant failure rolls
 * every node back to the exact pre-transaction snapshot.
 */
export function craftLinkGraph(
  journal: Journal<CraftLinkWorkspace>, operation: CraftLinkOp,
): CraftLinkResult {
  const done = (j: Journal<CraftLinkWorkspace>, ok: boolean,
    extra: Partial<CraftLinkResult> = {}): CraftLinkResult => ({
    journal: j, ok, workspace: j.present, verified: false, ...extra,
  });
  const ws = journal.present;

  if (operation.op === 'inspect') return done(journal, true);
  if (operation.op === 'undo') return done(journalUndo(journal), true);
  if (operation.op === 'redo') return done(journalRedo(journal), true);

  if (operation.op === 'add_node') {
    const next: CraftLinkWorkspace = {
      nodes: { ...ws.nodes, [operation.node.id]: operation.node },
      edges: ws.edges,
    };
    const preview = journalPreview(journalBegin(journal, `link add_node ${operation.node.id}`),
      next, (c) => linkInvariant(c, false));
    if (!preview.ok) return done(preview.journal, false, { halt: preview.errors.join('; ') });
    return done(journalCommit(preview.journal), true);
  }

  if (operation.op === 'add_link') {
    const { from, to } = operation;
    if (from === to)
      return done(journal, false, { halt: `cyclic link ${from} -> ${to}`, cycle: [from, to] });
    const back = findPath(ws, to, from);
    if (back) {
      const cycle = [from, ...back];
      return done(journal, false, {
        halt: `cyclic link graph: adding ${from} -> ${to} closes cycle ${cycle.join(' -> ')} (HALT, zero state mutation)`,
        cycle,
      });
    }
    const nodes = { ...ws.nodes };
    if (!nodes[from]) nodes[from] = { id: from, tool: operation.fromTool ?? from, value: null, status: 'stale' };
    if (!nodes[to]) nodes[to] = { id: to, tool: operation.toTool ?? to, value: null, status: 'stale' };
    const edges = ws.edges.some((e) => e.from === from && e.to === to)
      ? ws.edges : [...ws.edges, { from, to }];
    const preview = journalPreview(journalBegin(journal, `link ${from} -> ${to}`),
      { nodes, edges }, (c) => linkInvariant(c, false));
    if (!preview.ok) return done(preview.journal, false, { halt: preview.errors.join('; ') });
    return done(journalCommit(preview.journal), true);
  }

  if (operation.op === 'remove_link') {
    const next: CraftLinkWorkspace = {
      nodes: ws.nodes,
      edges: ws.edges.filter((e) => !(e.from === operation.from && e.to === operation.to)),
    };
    const preview = journalPreview(journalBegin(journal, `unlink ${operation.from} -> ${operation.to}`), next);
    if (!preview.ok) return done(preview.journal, false, { halt: preview.errors.join('; ') });
    return done(journalCommit(preview.journal), true);
  }

  // propagate: atomic all-or-nothing transaction
  const { order, cycle } = topoSortLinks(ws);
  if (cycle)
    return done(journal, false, {
      halt: `cyclic link graph: ${cycle.join(' -> ')} (HALT, zero state mutation)`, cycle,
    });
  const computeFor = (node: CraftLinkNode): CraftLinkCompute | null =>
    typeof operation.compute === 'function'
      ? operation.compute
      : operation.compute[node.id] ?? operation.compute[node.tool] ?? null;
  // Downstream closure of changed nodes (default: every computable node).
  const downstream = new Set<string>();
  if (operation.changed?.length) {
    const adj = new Map<string, string[]>();
    for (const e of ws.edges) adj.set(e.from, [...(adj.get(e.from) ?? []), e.to]);
    const queue = [...operation.changed];
    while (queue.length) {
      const id = queue.shift()!;
      for (const next of adj.get(id) ?? []) {
        if (!downstream.has(next)) { downstream.add(next); queue.push(next); }
      }
    }
    for (const id of operation.changed) downstream.add(id);
  }
  const nodes: Record<string, CraftLinkNode> = { ...ws.nodes };
  const recomputed: string[] = [];
  let begun = journalBegin(journal, 'link propagate');
  try {
    for (const id of order) {
      const node = nodes[id];
      if (!node) continue;
      if (downstream.size && !downstream.has(id)) continue;
      const compute = computeFor(node);
      if (!compute) continue;
      const inputs: Record<string, unknown> = {};
      for (const e of ws.edges) if (e.to === id) inputs[e.from] = nodes[e.from]?.value;
      const value = compute(node, inputs);
      nodes[id] = { ...node, value, status: 'ok' };
      recomputed.push(id);
    }
  } catch (e) {
    begun = journalRollback(begun);
    return done(begun, false, {
      halt: `propagate HALT: ${e instanceof Error ? e.message : String(e)} — rolled back, every node at pre-transaction snapshot`,
      order: recomputed,
    });
  }
  const candidate: CraftLinkWorkspace = { nodes, edges: ws.edges };
  const preview = journalPreview(begun, candidate,
    (c) => linkInvariant(c, operation.haltOnTaarud ?? false));
  if (!preview.ok) {
    return done(preview.journal, false, {
      halt: `propagate invariant failed, rolled back: ${preview.errors.join('; ')}`,
      order: recomputed,
    });
  }
  return done(journalCommit(preview.journal), true, { order: recomputed });
}
