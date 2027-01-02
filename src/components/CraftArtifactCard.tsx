import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Download,
  FileArchive,
  FileCode2,
  FileText,
  Image as ImageIcon,
  Music,
  Terminal,
} from 'lucide-react';
import { base64ToBytes } from '../engine/craftInspector';
import type { CraftArtifact } from '../engine/craftRuntime';

interface CraftArtifactCardProps {
  artifact: CraftArtifact;
  onRunCommand?: (command: string) => void;
}

const QUICK_RECOLOR_SWATCHES: ReadonlyArray<{ label: string; hex: string }> = [
  { label: 'Cobalt', hex: '#2563EB' },
  { label: 'Emerald', hex: '#10B981' },
  { label: 'Amber', hex: '#D97706' },
  { label: 'Crimson', hex: '#DC2626' },
  { label: 'Indigo', hex: '#4F46E5' },
  { label: 'Slate', hex: '#334155' },
];

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

function escapeQuotedArg(value: string): string {
  return value.replace(/"/g, "'").replace(/\r?\n/g, ' ').trim();
}

// ---------------------------------------------------------------------------
// Drop 5: compact Epistemic & Solver Certificate strip.
// Driven by toolOrigin + inspection.metadata (flat witness keys win when
// present); falls back to the structured perception result / JSON artifact
// body, which is where solver certificates actually live today. Rendering is
// plain React text only — previews stay on the safe Blob <img> path above.
// ---------------------------------------------------------------------------

type CertRec = Record<string, unknown>;

const isCertRec = (v: unknown): v is CertRec =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const certRec = (v: unknown): CertRec => (isCertRec(v) ? v : {});

function certPick(rec: CertRec, keys: readonly string[]): unknown {
  for (const k of keys) if (rec[k] !== undefined && rec[k] !== null && rec[k] !== '') return rec[k];
  return undefined;
}

function certBool(v: unknown): boolean | undefined {
  if (typeof v === 'boolean') return v;
  if (v === 'true') return true;
  if (v === 'false') return false;
  return undefined;
}

function certStr(v: unknown): string | undefined {
  if (typeof v === 'string') return v.trim() ? v : undefined;
  if (typeof v === 'boolean') return String(v);
  if (typeof v === 'number' && Number.isFinite(v)) {
    if (v !== 0 && Math.abs(v) < 1e-4) return v.toExponential(2);
    return String(Math.round(v * 1e6) / 1e6);
  }
  if (Array.isArray(v) && v.length > 0) return v.map((x) => String(x)).join(' → ');
  return undefined;
}

export interface SolverCertificate {
  /** Epistemic class label: exact BigInt math vs perceived/growth material. */
  epistemic: string;
  exactMathVerified?: boolean;
  status?: string;
  witnesses: Array<{ label: string; value: string; arabic?: boolean }>;
  proofSha256?: string;
}

const CERTIFICATE_TOOLS = /^(solve\.|sim\.|audit\.cross_modal$|craft\.link$)/;

export function solverCertificateOf(artifact: CraftArtifact): SolverCertificate | null {
  const tool = artifact.toolOrigin ?? '';
  if (!CERTIFICATE_TOOLS.test(tool)) return null;

  // JSON artifact body (solve-*.json / audit-cross-modal.json / craft-link.json)
  let jsonBody: CertRec = {};
  if (
    artifact.base64Data &&
    artifact.byteLength < 512 * 1024 &&
    (artifact.mimeType === 'application/json' || /\.json$/i.test(artifact.fileName))
  ) {
    try {
      jsonBody = certRec(JSON.parse(new TextDecoder().decode(base64ToBytes(artifact.base64Data))));
    } catch {
      jsonBody = {};
    }
  }
  // inspection.metadata is authoritative for flat keys; nested certificate
  // objects survive from the perception result / JSON body underneath it.
  const src: CertRec = {
    ...jsonBody,
    ...certRec(artifact.perception?.result),
    ...(artifact.inspection.metadata as CertRec),
  };
  const cert = certRec(src.certificate);
  const exactMathVerified = certBool(certPick(src, ['exactMathVerified', 'exact_math_verified']));
  const status = certStr(certPick(src, ['status', 'verdict']));
  const witnesses: SolverCertificate['witnesses'] = [];
  const add = (label: string, value: unknown, arabic = false) => {
    const s = certStr(value);
    if (s !== undefined) witnesses.push({ label, value: s, arabic });
  };

  let epistemic: string;
  if (tool.startsWith('solve.')) {
    epistemic = 'Exact Math (BigInt rationals)';
    if (tool === 'solve.lp') {
      add('objective', src.objective);
      const primal = certStr(certPick(cert, ['primalObjective']) ?? src.primalObjective);
      const dual = certStr(certPick(cert, ['dualObjective']) ?? src.dualObjective);
      const duality = certBool(certPick(cert, ['strongDualityExact']) ?? src.strongDualityExact);
      if (primal || dual || duality !== undefined) {
        witnesses.push({
          label: 'strong duality cᵀx = bᵀy',
          value: `${primal ?? '?'} = ${dual ?? '?'}${duality !== undefined ? ` (${duality ? 'exact ✓' : 'FAILED'})` : ''}`,
        });
      }
      add('witness / ray', src.witness ?? (isCertRec(src.ray) ? JSON.stringify(src.ray) : src.ray));
      add('iterations', src.iterations);
    } else if (tool === 'solve.cpm') {
      const unit = certStr(src.unit);
      add('makespan', src.makespan !== undefined ? `${certStr(src.makespan)}${unit ? ` ${unit}` : ''}` : undefined);
      add('critical path', certPick(src, ['criticalPath', 'critical_path']));
      const dl = certRec(src.deadlineCheck);
      if (dl.slack !== undefined) add('deadline slack', `${certStr(dl.slack)} (${certStr(dl.status) ?? ''})`);
      add('cycle', src.cycle);
    } else if (tool === 'solve.nest2d') {
      const pct = certStr(src.utilizationPercent);
      add('utilization', src.utilization !== undefined ? `${certStr(src.utilization)}${pct ? ` (${pct}%)` : ''}` : undefined);
      add('sheets', src.sheets);
      add('waste area', src.wasteArea);
      const parts = (['noOverlap', 'contained', 'countOk'] as const)
        .map((k) => (certBool(cert[k]) !== undefined ? `${k}=${certBool(cert[k]) ? '✓' : '✗'}` : null))
        .filter(Boolean);
      if (parts.length) witnesses.push({ label: 'zero-overlap cert', value: parts.join(' · ') });
    }
  } else if (tool.startsWith('sim.')) {
    // Float simulation over a perceived/built solid — not BigInt proof.
    epistemic = 'Numeric simulation · Growth/Perceived';
    if (tool === 'sim.stability') {
      add('stable', src.stable);
      add('safety factor (SF)', certPick(src, ['safetyFactor', 'safety_factor', 'sf']));
      add('tipping margin', src.marginMm !== undefined ? `${certStr(src.marginMm)} mm` : undefined);
      add('critical tilt', src.criticalTiltDeg !== undefined ? `${certStr(src.criticalTiltDeg)}°` : undefined);
    } else if (tool === 'sim.truss2d') {
      const eq = certRec(src.equilibrium);
      add('equilibrium residual', certPick(eq, ['maxResidual']) ?? certPick(src, ['maxResidual', 'residual']));
      if (certBool(eq.ok) !== undefined) add('equilibrium ok', certBool(eq.ok));
      add('max stress', src.maxStressMPa !== undefined ? `${certStr(src.maxStressMPa)} MPa` : undefined);
      add('structural safe', src.structuralSafe);
    }
  } else if (tool === 'audit.cross_modal') {
    epistemic = 'Exact BigInt deltas over Perceived atoms';
    const verdict =
      certStr(src.verdict) ??
      artifact.fileName.match(/audit-cross-modal-(muhkam|mutashabih|taarud|halt)/i)?.[1]?.toUpperCase();
    const badge: Record<string, string> = {
      MUHKAM: 'مُحْكَم MUHKAM', MUTASHABIH: 'مُتَشَابِه MUTASHABIH',
      TAARUD: 'تَعَارُض TAARUD', HALT: 'تَوَقُّف HALT',
    };
    if (verdict) witnesses.push({ label: 'Tabayyun verdict', value: badge[verdict] ?? verdict, arabic: true });
    const counts = certRec(certRec(src.tabayyun).counts ?? src.counts);
    if (counts.muhkam !== undefined) {
      witnesses.push({
        label: 'counts',
        value: `muhkam ${certStr(counts.muhkam)} · mutashabih ${certStr(counts.mutashabih)} · taarud ${certStr(counts.taarud)}`,
      });
    }
    const taarud = (Array.isArray(src.taarud) ? src.taarud : certRec(src.tabayyun).taarud) as unknown;
    const furqan = certRec(certRec(Array.isArray(taarud) ? taarud[0] : undefined).furqan);
    add('الْفُرْقَان', furqan.questionAr, true);
    add('Furqan', furqan.questionEn);
    if (!furqan.questionAr && artifact.base64Data && artifact.byteLength < 512 * 1024
      && artifact.mimeType === 'image/svg+xml') {
      // Scorecard SVG carries no structured result; lift its <text> lines
      // as plain text (rendered via React text, never injected as markup).
      try {
        const svg = new TextDecoder().decode(base64ToBytes(artifact.base64Data));
        const lines = [...svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((m) =>
          m[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&'));
        const ar = lines.find((l) => l.includes('الْفُرْقَان'));
        const en = lines.find((l) => l.startsWith('Furqan:'));
        if (counts.muhkam === undefined) add('counts', lines.find((l) => l.startsWith('atoms ')));
        add('الْفُرْقَان', ar?.replace(/^الْفُرْقَان:\s*/, ''), true);
        add('Furqan', en?.replace(/^Furqan:\s*/, ''));
      } catch { /* strip still shows verdict */ }
    }
  } else {
    // craft.link — deterministic reactive DAG, still growth until verified.
    epistemic = 'Deterministic link DAG · Growth/Perceived';
    add('ok', src.ok);
    add('recomputed order', src.order);
    const ws = certRec(src.workspace);
    if (isCertRec(ws.nodes)) add('nodes', Object.keys(ws.nodes).join(', '));
    if (Array.isArray(ws.edges)) {
      add('edges', ws.edges.map((e) => `${certStr(certRec(e).from)}→${certStr(certRec(e).to)}`).join(', '));
    }
    add('cycle', src.cycle);
  }
  add('HALT', src.haltReason ?? src.halt);

  return {
    epistemic,
    exactMathVerified,
    status,
    witnesses: witnesses.slice(0, 6),
    proofSha256: certStr(certPick(src, ['proofSha256', 'proofHash'])),
  };
}

export function CraftArtifactCard({ artifact, onRunCommand }: CraftArtifactCardProps) {
  const { inspection } = artifact;
  const [selectedFromHex, setSelectedFromHex] = useState<string | null>(null);
  const [textDrafts, setTextDrafts] = useState<Record<string, string>>({});

  // Sync inline SVG text drafts when artifact changes
  useEffect(() => {
    if (!artifact.svgScene) {
      setTextDrafts({});
      setSelectedFromHex(null);
      return;
    }
    const nextDrafts: Record<string, string> = {};
    for (const node of artifact.svgScene.nodes) {
      if (node.tag === 'text' && node.text !== undefined) {
        nextDrafts[node.id] = node.text;
      }
    }
    setTextDrafts(nextDrafts);
    setSelectedFromHex(null);
  }, [artifact.id, artifact.svgScene]);

  // Create safe Blob URL for media preview and downloads (never injects raw SVG/HTML into DOM)
  const blobUrl = useMemo(() => {
    if (!artifact.base64Data) return null;
    try {
      const bytes = base64ToBytes(artifact.base64Data);
      const safeBytes = new Uint8Array(bytes.byteLength);
      safeBytes.set(bytes);
      const blob = new Blob([safeBytes], { type: artifact.mimeType || 'application/octet-stream' });
      return URL.createObjectURL(blob);
    } catch {
      return null;
    }
  }, [artifact.base64Data, artifact.mimeType]);

  useEffect(() => {
    return () => {
      if (blobUrl) URL.revokeObjectURL(blobUrl);
    };
  }, [blobUrl]);

  const handleDownload = () => {
    if (!blobUrl) return;
    const link = document.createElement('a');
    link.href = blobUrl;
    link.download = artifact.fileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const showImgPreview =
    Boolean(blobUrl) &&
    (artifact.mimeType === 'image/png' ||
      artifact.mimeType === 'image/jpeg' ||
      artifact.mimeType === 'image/gif' ||
      artifact.mimeType === 'image/webp' ||
      artifact.mimeType === 'image/bmp' ||
      artifact.mimeType === 'image/svg+xml' ||
      artifact.mimeType === 'image/apng');

  const showAudioPreview =
    Boolean(blobUrl) &&
    (artifact.mimeType === 'audio/wav' ||
      artifact.mimeType === 'audio/mpeg' ||
      artifact.mimeType === 'audio/mp4');

  const textPreview = useMemo(() => {
    if (!/\.(dxf|json|ts|sql|prisma|md|obj|gltf)$/i.test(artifact.fileName) || !artifact.base64Data) return null;
    try { return new TextDecoder().decode(base64ToBytes(artifact.base64Data)).slice(0, 4000); } catch { return null; }
  }, [artifact.fileName, artifact.base64Data]);

  const showVideoPreview =
    Boolean(blobUrl) &&
    (artifact.mimeType === 'video/mp4' || artifact.mimeType === 'video/webm');

  const Icon =
    artifact.execOutput
      ? Terminal
      : artifact.category === 'IMAGE' || artifact.category === 'VECTOR'
        ? ImageIcon
        : artifact.category === 'AUDIO'
          ? Music
          : artifact.category === 'ARCHIVE_OFFICE'
            ? FileArchive
            : artifact.category === 'CODE'
              ? FileCode2
              : FileText;

  const certificate = useMemo(() => solverCertificateOf(artifact), [artifact]);
  const metaEntries = Object.entries(inspection.metadata).slice(0, 6);
  const svgTextNodes = useMemo(
    () => (artifact.svgScene ? artifact.svgScene.nodes.filter((n) => n.tag === 'text' && n.text !== undefined) : []),
    [artifact.svgScene]
  );

  const handleApplyTextEdit = (nodeId: string, originalText: string) => {
    if (!onRunCommand) return;
    const nextVal = escapeQuotedArg(textDrafts[nodeId] ?? originalText);
    if (!nextVal || nextVal === originalText) return;
    onRunCommand(`/craft svg.edit set_text id=${nodeId} text="${nextVal}"`);
  };

  const handleRecolorHex = (fromHex: string, toHex: string) => {
    if (!onRunCommand) return;
    setSelectedFromHex(null);
    onRunCommand(`/craft svg.edit recolor=${toHex} from=${fromHex}`);
  };

  return (
    <div
      data-testid="craft-artifact-card"
      className="overflow-hidden rounded-xl border border-slate-200 bg-white text-slate-900 dark:border-slate-800 dark:bg-slate-900/70 dark:text-slate-100"
    >
      {/* Header strip — unboxed tabular metadata + primary Export / Download controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 px-3.5 py-2.5 dark:border-slate-800">
        <div className="flex min-w-0 items-center gap-2">
          <Icon className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
          <div className="min-w-0">
            <div className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
              {artifact.fileName}
            </div>
            <div className="truncate font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
              {inspection.detectedFormat} · {formatBytes(artifact.byteLength)} · {artifact.toolOrigin}
            </div>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {artifact.svgScene && onRunCommand && (
            <button
              type="button"
              onClick={() => onRunCommand('/craft svg.rasterize scale=2')}
              className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-emerald-700 dark:hover:bg-emerald-950/50 dark:hover:text-emerald-300"
            >
              Export PNG
            </button>
          )}
          {blobUrl && (
            <button
              type="button"
              onClick={handleDownload}
              className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-100 hover:text-slate-950 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Download
            </button>
          )}
        </div>
      </div>

      {/* Drop 5: compact Epistemic & Solver Certificate strip */}
      {certificate && (
        <div
          data-testid="epistemic-certificate-strip"
          className="border-b border-slate-200/80 bg-slate-50/70 px-3.5 py-2 font-mono text-[11px] tabular-nums dark:border-slate-800 dark:bg-slate-950/40"
        >
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-semibold text-slate-700 dark:text-slate-200">
              Epistemic &amp; Solver Certificate
            </span>
            <span className="rounded border border-emerald-300 bg-emerald-50 px-1.5 py-0.5 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300">
              {certificate.epistemic}
            </span>
            <span
              className={`rounded border px-1.5 py-0.5 ${
                certificate.exactMathVerified
                  ? 'border-emerald-300 text-emerald-800 dark:border-emerald-800 dark:text-emerald-300'
                  : 'border-amber-300 text-amber-800 dark:border-amber-800 dark:text-amber-300'
              }`}
            >
              exactMathVerified: {certificate.exactMathVerified === undefined ? 'not in metadata' : String(certificate.exactMathVerified)}
            </span>
            {/* Growth/perceived material is never VERIFIED — Mohamed verifies. */}
            <span className="rounded border border-slate-300 px-1.5 py-0.5 text-slate-600 dark:border-slate-700 dark:text-slate-300">
              verified: false
            </span>
            {certificate.status && <span className="text-slate-500 dark:text-slate-400">{certificate.status}</span>}
            {certificate.proofSha256 && (
              <span className="text-slate-400 dark:text-slate-500">proof {certificate.proofSha256.slice(0, 12)}…</span>
            )}
          </div>
          {certificate.witnesses.length > 0 && (
            <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-slate-600 dark:text-slate-300">
              {certificate.witnesses.map((w) => (
                <span key={w.label} className="min-w-0">
                  <span className="text-slate-400 dark:text-slate-500">{w.label}: </span>
                  {w.arabic ? (
                    <span dir="rtl" lang="ar" className="font-arabic text-[13px]">{w.value}</span>
                  ) : (
                    <span className="break-words">{w.value}</span>
                  )}
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Visual / Audio / Video preview surface (safe Blob <img> only) */}
      {showImgPreview && blobUrl && (
        <div className="flex flex-col items-center justify-center border-b border-slate-200/80 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/60">
          <img
            src={blobUrl}
            alt={`Preview of ${artifact.fileName}`}
            referrerPolicy="no-referrer"
            className="max-h-72 max-w-full rounded-lg border border-slate-200 object-contain shadow-xs dark:border-slate-800"
          />
          {inspection.pixelStats && inspection.pixelStats.dominantHex.length > 0 && (
            <div className="mt-3 flex flex-wrap items-center gap-2 font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
              <span>Dominant palette:</span>
              {inspection.pixelStats.dominantHex.map((hex) => (
                <span key={hex} className="inline-flex items-center gap-1">
                  <span
                    className="inline-block h-2.5 w-2.5 rounded-xs border border-slate-300 dark:border-slate-700"
                    style={{ backgroundColor: hex }}
                    aria-hidden="true"
                  />
                  {hex}
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {showAudioPreview && blobUrl && (
        <div className="border-b border-slate-200/80 bg-slate-50/70 px-4 py-3 dark:border-slate-800 dark:bg-slate-950/60">
          <audio controls src={blobUrl} className="w-full" aria-label={`Audio preview of ${artifact.fileName}`} />
        </div>
      )}

      {showVideoPreview && blobUrl && (
        <div className="border-b border-slate-200/80 bg-slate-950 p-3 dark:border-slate-800">
          <video controls src={blobUrl} className="mx-auto max-h-72 max-w-full rounded-lg" />
        </div>
      )}

      {textPreview && (
        <pre className="max-h-64 overflow-auto border-b border-slate-200/80 bg-slate-50/70 px-4 py-3 font-mono text-[11px] dark:border-slate-800 dark:bg-slate-950/60">{textPreview}</pre>
      )}

      {/* Isolated VM Execution Output */}
      {artifact.execOutput && (
        <div className="border-b border-slate-200/80 bg-slate-950 px-3.5 py-3 font-mono text-xs text-slate-200 dark:border-slate-800">
          <div className="flex items-center justify-between text-[11px] tabular-nums text-slate-400">
            <span>Isolated VM Sandbox Output</span>
            <span>
              {artifact.execOutput.ok ? 'EXIT 0' : 'HALTED'} · {artifact.execOutput.durationMs} ms
            </span>
          </div>
          {artifact.execOutput.stdout.length > 0 && (
            <pre className="mt-2 overflow-x-auto whitespace-pre-wrap text-emerald-300">
              {artifact.execOutput.stdout.join('\n')}
            </pre>
          )}
          {artifact.execOutput.ok ? (
            <div className="mt-2 border-t border-slate-800 pt-2 text-slate-100">
              <span className="text-slate-400">return </span>
              {artifact.execOutput.resultPreview}
            </div>
          ) : (
            <div className="mt-2 border-t border-slate-800 pt-2 text-rose-400">
              {artifact.execOutput.error}
            </div>
          )}
        </div>
      )}

      {/* Structured Inspection Metadata Grid */}
      {metaEntries.length > 0 && (
        <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 px-3.5 py-2.5 text-xs sm:grid-cols-3">
          {metaEntries.map(([key, val]) => (
            <div key={key} className="min-w-0">
              <div className="truncate font-mono text-[10px] text-slate-400 dark:text-slate-500">
                {key}
              </div>
              <div className="truncate font-mono text-xs tabular-nums text-slate-800 dark:text-slate-200">
                {String(val)}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Interactive SVG Scene Graph Studio (Browser Image -> Editable SVG Parser + Direct Controls) */}
      {artifact.svgScene && (
        <div
          data-testid="svg-scene-summary"
          className="border-t border-slate-100 bg-slate-50/40 px-3.5 py-3 text-xs dark:border-slate-800 dark:bg-slate-950/30"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
              Editable SVG Scene Graph
            </span>
            <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
              {artifact.svgScene.stats.totalNodes} nodes · {artifact.svgScene.stats.rectCount} rects ·{' '}
              {artifact.svgScene.stats.ellipseCount} ellipses · {artifact.svgScene.stats.pathCount} paths ·{' '}
              {artifact.svgScene.stats.textCount} text
            </span>
          </div>

          {/* Clickable vector palette swatches for exact per-layer recoloring */}
          {artifact.svgScene.paletteHex.length > 0 && (
            <div className="mt-2.5 flex flex-wrap items-center gap-2 font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
              <span>Vector palette:</span>
              {artifact.svgScene.paletteHex.slice(0, 8).map((hex) => {
                const isBg = hex.toUpperCase() === artifact.svgScene!.backgroundHex.toUpperCase();
                const isSelected = selectedFromHex === hex;
                if (!onRunCommand || isBg) {
                  return (
                    <span key={hex} className="inline-flex items-center gap-1">
                      <span
                        className="inline-block h-2.5 w-2.5 rounded-xs border border-slate-300 dark:border-slate-700"
                        style={{ backgroundColor: hex }}
                        aria-hidden="true"
                      />
                      {hex}
                    </span>
                  );
                }
                return (
                  <button
                    key={hex}
                    type="button"
                    aria-label={`Recolor layer ${hex}`}
                    onClick={() => setSelectedFromHex(isSelected ? null : hex)}
                    className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md px-1.5 py-0.5 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                      isSelected
                        ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                        : 'hover:bg-slate-200/70 hover:text-slate-900 dark:hover:bg-slate-800 dark:hover:text-slate-100'
                    }`}
                  >
                    <span
                      className="inline-block h-2.5 w-2.5 rounded-xs border border-slate-300 dark:border-slate-600"
                      style={{ backgroundColor: hex }}
                      aria-hidden="true"
                    />
                    {hex}
                  </button>
                );
              })}
            </div>
          )}

          {/* Inline per-layer color replacement bar when a swatch is selected */}
          {selectedFromHex && onRunCommand && (
            <div
              data-testid="svg-recolor-bar"
              className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-slate-200/70 pt-2 dark:border-slate-800"
            >
              <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                Replace {selectedFromHex} with:
              </span>
              {QUICK_RECOLOR_SWATCHES.map((sw) => (
                <button
                  key={sw.hex}
                  type="button"
                  aria-label={`Set ${selectedFromHex} to ${sw.label}`}
                  onClick={() => handleRecolorHex(selectedFromHex, sw.hex)}
                  className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 transition-colors hover:border-slate-400 hover:text-slate-950 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-slate-500"
                >
                  <span
                    className="inline-block h-2.5 w-2.5 rounded-xs"
                    style={{ backgroundColor: sw.hex }}
                    aria-hidden="true"
                  />
                  {sw.label}
                </button>
              ))}
            </div>
          )}

          {/* Inline editable SVG <text> nodes */}
          {svgTextNodes.length > 0 && (
            <div className="mt-2.5 space-y-1.5 border-t border-slate-200/70 pt-2.5 dark:border-slate-800">
              <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                Editable SVG text layers ({svgTextNodes.length})
              </div>
              {svgTextNodes.slice(0, 6).map((node) => {
                const draft = textDrafts[node.id] ?? node.text ?? '';
                const isDirty = draft.trim() !== (node.text ?? '').trim() && draft.trim().length > 0;
                return (
                  <div key={node.id} className="flex items-center gap-2">
                    <span className="w-14 shrink-0 truncate font-mono text-[11px] text-slate-400 dark:text-slate-500">
                      {node.id}
                    </span>
                    {onRunCommand ? (
                      <>
                        <input
                          type="text"
                          aria-label={`Edit SVG text node ${node.id}`}
                          value={draft}
                          onChange={(e) =>
                            setTextDrafts((prev) => ({ ...prev, [node.id]: e.target.value }))
                          }
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleApplyTextEdit(node.id, node.text ?? '');
                            }
                          }}
                          className="min-w-0 flex-1 rounded-md border border-slate-200 bg-white px-2 py-1 font-mono text-xs text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                        />
                        <button
                          type="button"
                          disabled={!isDirty}
                          aria-label={`Apply edit to ${node.id}`}
                          onClick={() => handleApplyTextEdit(node.id, node.text ?? '')}
                          className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                            isDirty
                              ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                              : 'border border-slate-200 bg-slate-100 text-slate-400 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-600'
                          }`}
                        >
                          <Check className="h-3 w-3" aria-hidden="true" />
                          Apply
                        </button>
                      </>
                    ) : (
                      <span className="truncate font-mono text-xs text-slate-700 dark:text-slate-300">
                        &ldquo;{node.text}&rdquo;
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Tiny OCR Perception Output */}
      {artifact.ocrResult && (
        <div
          data-testid="ocr-result-summary"
          className="border-t border-slate-100 px-3.5 py-2.5 text-xs dark:border-slate-800"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
            <span className="font-semibold text-slate-700 dark:text-slate-300">
              Tiny OCR ({artifact.ocrResult.engine})
            </span>
            <span>
              {artifact.ocrResult.language} · {artifact.ocrResult.boxes.length} region(s) ·{' '}
              {artifact.ocrResult.meanConfidence}% · {artifact.ocrResult.durationMs} ms
            </span>
          </div>
          {artifact.ocrResult.fullText && (
            <p className="mt-1.5 whitespace-pre-wrap font-mono text-[11px] text-slate-700 dark:text-slate-200">
              {artifact.ocrResult.fullText.slice(0, 420)}
            </p>
          )}
        </div>
      )}

      {/* Archive entries preview (ZIP / DOCX / XLSX / PPTX) */}
      {inspection.entries && inspection.entries.length > 0 && (
        <div className="border-t border-slate-100 px-3.5 py-2 font-mono text-[11px] tabular-nums text-slate-600 dark:border-slate-800 dark:text-slate-400">
          Entries ({inspection.entries.length}):{' '}
          {inspection.entries
            .slice(0, 6)
            .map((e) => `${e.name} (${formatBytes(e.uncompressedSize)})`)
            .join(' · ')}
        </div>
      )}

      {/* Pure-math pixel vision actions */}
      {onRunCommand && (artifact.toolOrigin.startsWith('vision.') || artifact.fileName.startsWith('vision') || artifact.mimeType === 'image/png') && (
        <div data-testid="vision-actions" className="flex flex-wrap items-center gap-1.5 border-t border-slate-100 px-3.5 py-2 font-mono text-[11px] dark:border-slate-800">
          <span className="text-slate-500 dark:text-slate-400">Pixel vision (verified: false):</span>
          <button type="button" onClick={() => onRunCommand('/craft vision.decompose layers=4')} className="rounded border border-slate-200 px-1.5 py-0.5 dark:border-slate-700">Decompose</button>
          <button type="button" onClick={() => onRunCommand('/craft vision.audit')} className="rounded border border-slate-200 px-1.5 py-0.5 dark:border-slate-700">Audit</button>
          <button type="button" onClick={() => onRunCommand('/craft vision.export format=svg')} className="rounded border border-slate-200 px-1.5 py-0.5 dark:border-slate-700">Primitive SVG</button>
          <button type="button" onClick={() => onRunCommand('/craft vision.edit op=relight strength=0.5')} className="rounded border border-slate-200 px-1.5 py-0.5 dark:border-slate-700">Relight</button>
          <button type="button" onClick={() => onRunCommand('/craft vision.rectify')} className="rounded border border-slate-200 px-1.5 py-0.5 dark:border-slate-700">Rectify</button>
          <button type="button" onClick={() => onRunCommand('/craft vision.measure')} className="rounded border border-slate-200 px-1.5 py-0.5 dark:border-slate-700">Measure</button>
          <button type="button" onClick={() => onRunCommand('/craft vision.align compare=previous')} className="rounded border border-slate-200 px-1.5 py-0.5 dark:border-slate-700">Align</button>
          <button type="button" onClick={() => onRunCommand('/craft vision.diff compare=previous')} className="rounded border border-slate-200 px-1.5 py-0.5 dark:border-slate-700">Diff ΔE</button>
          <button type="button" onClick={() => onRunCommand('/craft vision.match_symbol symbol=door')} className="rounded border border-slate-200 px-1.5 py-0.5 dark:border-slate-700">Match Symbol</button>
          <button type="button" onClick={() => onRunCommand('/craft vision.composite_3d poisson=true')} className="rounded border border-slate-200 px-1.5 py-0.5 dark:border-slate-700">Composite 3D</button>
          <button type="button" onClick={() => onRunCommand('/craft vision.auto_fix maxIters=4')} className="rounded border border-slate-200 px-1.5 py-0.5 dark:border-slate-700">Auto-Fix</button>
          <button type="button" onClick={() => onRunCommand('/craft vision.lines')} className="rounded border border-slate-200 px-1.5 py-0.5 dark:border-slate-700">Lines</button>
          <button type="button" onClick={() => onRunCommand('/craft vision.undistort auto=true')} className="rounded border border-slate-200 px-1.5 py-0.5 dark:border-slate-700">Undistort</button>
          <button type="button" onClick={() => onRunCommand('/craft vision.calibrate_3d')} className="rounded border border-slate-200 px-1.5 py-0.5 dark:border-slate-700">Calibrate 3D</button>
          <button type="button" onClick={() => onRunCommand('/craft vision.align_fft compare=previous')} className="rounded border border-slate-200 px-1.5 py-0.5 dark:border-slate-700">Align FFT</button>
          <button type="button" onClick={() => onRunCommand('/craft vision.stereo_depth compare=previous')} className="rounded border border-slate-200 px-1.5 py-0.5 dark:border-slate-700">Stereo Depth</button>
          <button type="button" onClick={() => onRunCommand('/craft vision.inverse_fit kind=auto')} className="rounded border border-slate-200 px-1.5 py-0.5 dark:border-slate-700">Inverse Fit 3D</button>
        </div>
      )}

      {/* Deep PDF + solid3d actions */}
      {onRunCommand && (artifact.mimeType === 'application/pdf' || artifact.fileName.toLowerCase().endsWith('.pdf')) && (
        <div data-testid="pdf-actions" className="flex flex-wrap items-center gap-1.5 border-t border-slate-100 px-3.5 py-2 font-mono text-[11px] dark:border-slate-800">
          <span className="text-slate-500 dark:text-slate-400">Deep PDF (verified: false):</span>
          <button type="button" onClick={() => onRunCommand('/craft pdf.extract')} className="rounded border border-slate-200 px-1.5 py-0.5 dark:border-slate-700">Text+Metadata</button>
          <button type="button" onClick={() => onRunCommand('/craft pdf.extract_tables')} className="rounded border border-slate-200 px-1.5 py-0.5 dark:border-slate-700">Tables</button>
          <button type="button" onClick={() => onRunCommand('/craft pdf.extract_vectors')} className="rounded border border-slate-200 px-1.5 py-0.5 dark:border-slate-700">Vectors→CAD</button>
        </div>
      )}
      {onRunCommand && (artifact.toolOrigin.startsWith('solid3d.') || artifact.toolOrigin.startsWith('cad.extrude') || /\.(stl|obj|gltf)$/i.test(artifact.fileName)) && (
        <div data-testid="solid-actions" className="flex flex-wrap items-center gap-1.5 border-t border-slate-100 px-3.5 py-2 font-mono text-[11px] dark:border-slate-800">
          <span className="text-slate-500 dark:text-slate-400">Solid3D (verified: false):</span>
          <button type="button" onClick={() => onRunCommand('/craft solid3d.inspect')} className="rounded border border-slate-200 px-1.5 py-0.5 dark:border-slate-700">Euler/Manifold</button>
          <button type="button" onClick={() => onRunCommand('/craft solid3d.export format=stl,svg')} className="rounded border border-slate-200 px-1.5 py-0.5 dark:border-slate-700">STL+Blueprint</button>
          <button type="button" onClick={() => onRunCommand('/craft solid3d.blueprint')} className="rounded border border-slate-200 px-1.5 py-0.5 dark:border-slate-700">Blueprint SVG</button>
          <button type="button" onClick={() => onRunCommand('/craft solid3d.render')} className="rounded border border-slate-200 px-1.5 py-0.5 dark:border-slate-700">PBR Render</button>
          <button type="button" onClick={() => onRunCommand('/craft vision.audit')} className="rounded border border-slate-200 px-1.5 py-0.5 dark:border-slate-700">Vision Audit</button>
          <button type="button" onClick={() => onRunCommand('/craft sim.stability')} className="rounded border border-slate-200 px-1.5 py-0.5 dark:border-slate-700">Stability</button>
        </div>
      )}

      {/* Drop 4 exact solvers + structural sim actions */}
      {onRunCommand && (artifact.toolOrigin.startsWith('solve.') || artifact.toolOrigin.startsWith('sim.')) && (
        <div data-testid="solver-sim-actions" className="flex flex-wrap items-center gap-1.5 border-t border-slate-100 px-3.5 py-2 font-mono text-[11px] dark:border-slate-800">
          <span className="text-slate-500 dark:text-slate-400">Exact solvers / sim (certificates, verified: false):</span>
          <button type="button" onClick={() => onRunCommand('/craft solve.lp')} className="rounded border border-slate-200 px-1.5 py-0.5 dark:border-slate-700">LP</button>
          <button type="button" onClick={() => onRunCommand('/craft solve.cpm')} className="rounded border border-slate-200 px-1.5 py-0.5 dark:border-slate-700">CPM Gantt</button>
          <button type="button" onClick={() => onRunCommand('/craft solve.nest2d')} className="rounded border border-slate-200 px-1.5 py-0.5 dark:border-slate-700">Nest Cut-Plan</button>
          <button type="button" onClick={() => onRunCommand('/craft sim.stability')} className="rounded border border-slate-200 px-1.5 py-0.5 dark:border-slate-700">Stability</button>
          <button type="button" onClick={() => onRunCommand('/craft sim.truss2d')} className="rounded border border-slate-200 px-1.5 py-0.5 dark:border-slate-700">Truss FEA</button>
          <button type="button" onClick={() => onRunCommand('/craft audit.cross_modal')} className="rounded border border-slate-200 px-1.5 py-0.5 dark:border-slate-700">Cross-Modal Audit</button>
        </div>
      )}

      {/* Drop 3 eyes<->brain link actions (verdict now in certificate strip) */}
      {onRunCommand && (
        <div data-testid="brain-actions" className="flex flex-wrap items-center gap-1.5 border-t border-slate-100 px-3.5 py-2 font-mono text-[11px] dark:border-slate-800">
          <span className="text-slate-500 dark:text-slate-400">Eyes↔Brain (verified: false):</span>
          <button type="button" onClick={() => onRunCommand('/craft audit.cross_modal')} className="rounded border border-slate-200 px-1.5 py-0.5 dark:border-slate-700">Cross-Modal Audit</button>
          <button type="button" onClick={() => onRunCommand('/craft craft.link op=propagate')} className="rounded border border-slate-200 px-1.5 py-0.5 dark:border-slate-700">Link Propagate</button>
          <button type="button" onClick={() => onRunCommand('/craft craft.link op=inspect')} className="rounded border border-slate-200 px-1.5 py-0.5 dark:border-slate-700">Link Inspect</button>
        </div>
      )}

      {/* Provenance footer */}
      <div className="border-t border-slate-100 bg-slate-50/50 px-3.5 py-1.5 font-mono text-[10px] tabular-nums text-slate-400 dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-500">
        SHA-256 {artifact.sha256.slice(0, 24)}… · magic {inspection.magicHex} · verified: false until checks pass
        {onRunCommand && (
          <span className="ml-2 inline-flex gap-1">
            <button type="button" onClick={() => onRunCommand('/craft craft.undo')} className="rounded border border-slate-200 px-1.5 py-0.5 dark:border-slate-700">Undo</button>
            <button type="button" onClick={() => onRunCommand('/craft craft.redo')} className="rounded border border-slate-200 px-1.5 py-0.5 dark:border-slate-700">Redo</button>
            <button type="button" onClick={() => onRunCommand('/craft craft.history')} className="rounded border border-slate-200 px-1.5 py-0.5 dark:border-slate-700">History</button>
          </span>
        )}
      </div>
    </div>
  );
}
