import { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, Copy, Download, Minus, Plus, X } from 'lucide-react';
import { base64ToBytes } from '../engine/craftInspector';
import type { CraftArtifact } from '../engine/craftRuntime';
import type { CrossVerificationReport } from '../engine/craftPlanner';

interface ArtifactPreviewProps {
  craftArtifact?: CraftArtifact;
  codePreview?: string;
  codeTarget?: string;
  craftCrossVerification?: CrossVerificationReport;
  proofHash?: string;
}

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);

function exactMathOf(artifact?: CraftArtifact): boolean {
  if (!artifact) return false;
  const sources: Rec[] = [
    isRec(artifact.inspection.metadata) ? artifact.inspection.metadata : {},
    isRec(artifact.perception?.result) ? artifact.perception.result : {},
  ];
  for (const src of sources) {
    const cert = isRec(src.certificate) ? src.certificate : {};
    const flag = src.exactMathVerified ?? src.exact_math_verified ?? cert.exactMathVerified;
    if (flag === true || flag === 'true') return true;
    if (flag === false || flag === 'false') return false;
  }
  return (artifact.toolOrigin ?? '').startsWith('solve.');
}

function downloadBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const actionClass =
  'inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100';

export function ArtifactPreview({
  craftArtifact,
  codePreview,
  codeTarget,
  craftCrossVerification,
  proofHash,
}: ArtifactPreviewProps) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [zoom, setZoom] = useState(1);

  const codeText = codePreview?.trim() ? codePreview : undefined;
  const codeIsSvg = Boolean(
    codeText && /^(?:<\?xml[\s\S]*?\?>\s*)?<svg[\s>]/i.test(codeText.trimStart())
  );
  const codeIsJson = Boolean(codeText && /^[{[]/.test(codeText.trimStart()));

  const artifactBytes = useMemo(() => {
    if (!craftArtifact?.base64Data) return null;
    try {
      const bytes = base64ToBytes(craftArtifact.base64Data);
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      return copy;
    } catch {
      return null;
    }
  }, [craftArtifact]);

  const imageBlob = useMemo(() => {
    if (craftArtifact && artifactBytes && craftArtifact.mimeType.startsWith('image/')) {
      return new Blob([artifactBytes], { type: craftArtifact.mimeType });
    }
    if (codeIsSvg && codeText) return new Blob([codeText], { type: 'image/svg+xml' });
    return null;
  }, [craftArtifact, artifactBytes, codeIsSvg, codeText]);

  const imageUrl = useMemo(
    () => (imageBlob ? URL.createObjectURL(imageBlob) : null),
    [imageBlob]
  );
  useEffect(() => {
    return () => {
      if (imageUrl) URL.revokeObjectURL(imageUrl);
    };
  }, [imageUrl]);

  const isSvg =
    craftArtifact?.mimeType === 'image/svg+xml' ||
    /\.svg$/i.test(craftArtifact?.fileName ?? '') ||
    codeIsSvg;

  const textBody = useMemo(() => {
    if (codeText && !codeIsSvg) return codeText;
    if (
      craftArtifact &&
      artifactBytes &&
      (craftArtifact.mimeType === 'application/json' ||
        craftArtifact.mimeType.startsWith('text/') ||
        /\.(?:json|txt|md|ts|tsx|js|sql|dxf|obj|gltf|prisma)$/i.test(craftArtifact.fileName))
    ) {
      try {
        return new TextDecoder().decode(artifactBytes).slice(0, 20000);
      } catch {
        return undefined;
      }
    }
    return undefined;
  }, [codeText, codeIsSvg, craftArtifact, artifactBytes]);

  const exactMath = exactMathOf(craftArtifact);
  const epistemicLabel = exactMath ? 'Exact math' : 'Unverified';

  const proofJson = useMemo(
    () =>
      JSON.stringify(
        {
          fileName: craftArtifact?.fileName ?? null,
          mimeType: craftArtifact?.mimeType ?? (codeIsSvg ? 'image/svg+xml' : null),
          sha256: craftArtifact?.sha256 ?? null,
          toolOrigin: craftArtifact?.toolOrigin ?? null,
          exactMathVerified: exactMath,
          verified: false,
          proofHash: proofHash ?? craftCrossVerification?.proofHash ?? null,
          crossVerification: craftCrossVerification
            ? {
                verdict: craftCrossVerification.verdict,
                comparedFiles: craftCrossVerification.comparedFiles,
                matchCount: craftCrossVerification.matches.length,
                discrepancyCount: craftCrossVerification.discrepancies.length,
                proofHash: craftCrossVerification.proofHash,
              }
            : null,
        },
        null,
        2
      ),
    [craftArtifact, codeIsSvg, exactMath, proofHash, craftCrossVerification]
  );

  const copyText = useCallback((key: string, text: string) => {
    void navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1600);
  }, []);

  const handleDownload = useCallback(() => {
    if (craftArtifact && artifactBytes) {
      downloadBlob(
        new Blob([artifactBytes], {
          type: craftArtifact.mimeType || 'application/octet-stream',
        }),
        craftArtifact.fileName
      );
      return;
    }
    if (codeText) {
      const ext = codeIsSvg ? 'svg' : codeIsJson ? 'json' : (codeTarget ?? 'txt');
      downloadBlob(
        new Blob([codeText], {
          type: codeIsSvg ? 'image/svg+xml' : codeIsJson ? 'application/json' : 'text/plain',
        }),
        `mizan-artifact.${ext}`
      );
      return;
    }
    if (craftCrossVerification) {
      downloadBlob(new Blob([proofJson], { type: 'application/json' }), 'mizan-proof.json');
    }
  }, [
    craftArtifact,
    artifactBytes,
    codeText,
    codeIsSvg,
    codeIsJson,
    codeTarget,
    craftCrossVerification,
    proofJson,
  ]);

  const handleExportPng = useCallback(() => {
    if (!imageUrl) return;
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(2, 4096 / Math.max(1, img.naturalWidth, img.naturalHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round((img.naturalWidth || 800) * scale));
      canvas.height = Math.max(1, Math.round((img.naturalHeight || 600) * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      canvas.toBlob((blob) => {
        if (!blob) return;
        const base = (craftArtifact?.fileName ?? 'mizan-artifact').replace(/\.[^.]+$/, '');
        downloadBlob(blob, `${base}.png`);
      }, 'image/png');
    };
    img.src = imageUrl;
  }, [imageUrl, craftArtifact]);

  const handleCopy = useCallback(() => {
    if (codeText) {
      copyText('copy', codeText);
      return;
    }
    if (textBody) {
      copyText('copy', textBody);
      return;
    }
    if (imageBlob && imageBlob.type === 'image/png' && navigator.clipboard?.write) {
      void navigator.clipboard
        .write([new ClipboardItem({ 'image/png': imageBlob })])
        .catch(() => copyText('copy', craftArtifact?.fileName ?? ''));
      setCopiedKey('copy');
      window.setTimeout(() => setCopiedKey(null), 1600);
      return;
    }
    copyText('copy', craftArtifact?.fileName ?? proofJson);
  }, [codeText, textBody, imageBlob, craftArtifact, proofJson, copyText]);

  useEffect(() => {
    if (!lightboxOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightboxOpen]);

  if (!craftArtifact && !codeText && !craftCrossVerification) return null;

  const downloadLabel = isSvg ? 'Download SVG' : 'Download';

  return (
    <figure className="min-w-0">
      {imageUrl ? (
        <button
          type="button"
          onClick={() => {
            setZoom(1);
            setLightboxOpen(true);
          }}
          aria-label="Open image preview"
          className="block max-w-full cursor-zoom-in focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400"
        >
          <img
            src={imageUrl}
            alt={craftArtifact?.fileName ?? 'Generated artifact'}
            referrerPolicy="no-referrer"
            className="max-h-[480px] w-auto max-w-full object-contain"
          />
        </button>
      ) : textBody ? (
        <pre className="max-h-[480px] overflow-auto whitespace-pre-wrap break-words font-mono text-xs leading-relaxed text-slate-800 dark:text-slate-200">
          <code>{textBody}</code>
        </pre>
      ) : craftCrossVerification ? (
        <div className="space-y-1 text-sm text-slate-700 dark:text-slate-300">
          <p>
            Cross-verification: {craftCrossVerification.verdict.replace(/_/g, ' ')} ·{' '}
            {craftCrossVerification.matches.length} match(es) ·{' '}
            {craftCrossVerification.discrepancies.length} discrepancy(ies)
          </p>
          {craftCrossVerification.comparedFiles.length > 0 && (
            <p className="break-words text-xs text-slate-500 dark:text-slate-400">
              {craftCrossVerification.comparedFiles.map((f) => f.fileName).join(', ')}
            </p>
          )}
        </div>
      ) : craftArtifact ? (
        <p className="break-words text-sm text-slate-700 dark:text-slate-300">
          {craftArtifact.fileName}
        </p>
      ) : null}

      <figcaption className="mt-2 flex flex-wrap items-center gap-x-1 gap-y-1">
        <span
          className={`mr-1 text-xs font-medium ${
            exactMath
              ? 'text-emerald-700 dark:text-emerald-400'
              : 'text-amber-700 dark:text-amber-400'
          }`}
          title={
            exactMath
              ? 'Exact math certificate present; still unverified until you verify it'
              : 'Unverified growth material; you are the verifier'
          }
        >
          {epistemicLabel}
        </span>
        {((craftArtifact && artifactBytes) || codeText || craftCrossVerification) && (
          <button type="button" onClick={handleDownload} className={actionClass}>
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            {downloadLabel}
          </button>
        )}
        {imageUrl && (
          <button type="button" onClick={handleExportPng} className={actionClass}>
            Export PNG
          </button>
        )}
        <button type="button" onClick={handleCopy} className={actionClass}>
          {copiedKey === 'copy' ? (
            <Check className="h-3.5 w-3.5 text-emerald-500" aria-hidden="true" />
          ) : (
            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          {copiedKey === 'copy' ? 'Copied' : 'Copy'}
        </button>
        <button
          type="button"
          onClick={() => copyText('proof', proofJson)}
          className={actionClass}
        >
          {copiedKey === 'proof' ? (
            <Check className="h-3.5 w-3.5 text-emerald-500" aria-hidden="true" />
          ) : (
            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          {copiedKey === 'proof' ? 'Copied' : 'Copy JSON proof'}
        </button>
      </figcaption>

      {lightboxOpen && imageUrl && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Image preview"
          className="fixed inset-0 z-50 flex flex-col bg-slate-950/90"
          onClick={() => setLightboxOpen(false)}
        >
          <div
            className="flex items-center justify-center gap-1 p-3"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              aria-label="Zoom out"
              onClick={() => setZoom((z) => Math.max(0.25, Math.round((z - 0.25) * 100) / 100))}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-200 hover:bg-white/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400"
            >
              <Minus className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label="Reset zoom to 100 percent"
              onClick={() => setZoom(1)}
              className="h-9 min-w-16 rounded-lg px-2 font-mono text-xs tabular-nums text-slate-200 hover:bg-white/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400"
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              aria-label="Zoom in"
              onClick={() => setZoom((z) => Math.min(4, Math.round((z + 0.25) * 100) / 100))}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-200 hover:bg-white/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label="Close preview"
              onClick={() => setLightboxOpen(false)}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-200 hover:bg-white/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
          <div className="flex flex-1 items-center justify-center overflow-auto p-4">
            <img
              src={imageUrl}
              alt={craftArtifact?.fileName ?? 'Generated artifact'}
              referrerPolicy="no-referrer"
              onClick={(e) => e.stopPropagation()}
              style={{ transform: `scale(${zoom})` }}
              className="max-h-full max-w-full object-contain transition-transform"
            />
          </div>
        </div>
      )}
    </figure>
  );
}
