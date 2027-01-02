/**
 * Mīzān Vision & Document → Knowledge Grounder (`craft.ground`)
 *
 * Closes the loop between Craft Eyes (OCR pixels, PDF streams, DOCX text,
 * SVG <text> nodes, CSV/JSON tables) and Mīzān's deterministic Reasoning Engine:
 *
 *  1. Extracts structured key-value metrics, currency/numeric facts, entities,
 *     and text claims deterministically from any CraftArtifact.
 *  2. Maps each extracted claim to a canonical Classical Arabic root anchor
 *     and seals the grounded fact set with SHA-256.
 *  3. Answers natural-language follow-up questions about uploaded visuals and
 *     documents ("what is the total in the invoice?", "what is the revenue?",
 *     "list extracted facts from the file") with exact source citation & proof.
 */

import type { CraftArtifact } from './craftRuntime';
import { sha256Hex } from './proof';
import type { SoilAtom } from './soilIr';
import {
  auditCrossModal, compilePerceptionToSoilAtoms, compileTextSpec,
  type AuditCrossModalInput, type CrossModalAudit, type PerceptionRecord,
} from './craftBrainBridge';

export interface GroundedCraftClaim {
  id: string;
  key: string;
  value: string;
  numericValue?: number;
  unit?: string;
  sourceFile: string;
  sourceLayer: 'svg_text' | 'ocr' | 'pdf_text' | 'docx_text' | 'table_stats' | 'metadata'
    | 'vision_metric' | 'vision_symbol' | 'vision_3d' | 'pdf_table' | 'pdf_vector'
    | 'solid3d_metric' | 'solver_exact' | 'sim_physics';
  arabicRootAnchor: string;
  rawLine: string;
}

export interface CraftGroundedKnowledge {
  sourceFile: string;
  sourceSha256: string;
  groundedAt: number;
  claims: GroundedCraftClaim[];
  proofHash: string;
  /** Drop 3: perception compiled to Arabic-root SoilAtoms
   *  (verified:false) for Tabayyun cross-modal audit. */
  soilAtoms?: SoilAtom[];
}

const CLAIM_ROOT_MAP: ReadonlyArray<{ pattern: RegExp; root: string }> = [
  { pattern: /\b(total|sum|amount|price|cost|revenue|salary|budget|usd|eur|sar|omr|\$)\b/i, root: 'ج-م-ع · م-و-ل' },
  { pattern: /\b(invoice|receipt|order|bill|contract|payment)\b/i, root: 'و-ث-ق · ح-س-ب' },
  { pattern: /\b(date|year|month|day|q[1-4]|20\d{2})\b/i, root: 'ز-م-ن · أ-ر-خ' },
  { pattern: /\b(status|verified|approved|passed|active|ready|halted)\b/i, root: 'ح-ق-ق · ث-ب-ت' },
  { pattern: /\b(latency|speed|ms|duration|time|fps)\b/i, root: 'س-ر-ع · ق-ي-س' },
  { pattern: /\b(accuracy|score|rate|percent|%|confidence)\b/i, root: 'د-ق-ق · ق-ي-س' },
  { pattern: /\b(width|height|size|bytes|pages|nodes|count)\b/i, root: 'ق-د-ر · ع-د-د' },
];

function resolveArabicRootAnchor(text: string): string {
  for (const entry of CLAIM_ROOT_MAP) {
    if (entry.pattern.test(text)) return entry.root;
  }
  return 'ع-ل-م · ث-ب-ت';
}

function parseNumericAndUnit(rawVal: string): { numericValue?: number; unit?: string } {
  const m = rawVal.match(/([$€£])?\s*(-?\d[\d,]*(?:\.\d+)?)\s*(USD|EUR|GBP|SAR|OMR|AED|ms|%|KB|MB|B|Hz|s)?\b/i);
  if (!m) return {};
  const num = Number(m[2].replace(/,/g, ''));
  if (!Number.isFinite(num)) return {};
  const unit = (m[3] || m[1] || '').trim() || undefined;
  return { numericValue: num, unit };
}

function extractClaimsFromLines(
  lines: string[],
  sourceFile: string,
  sourceLayer: GroundedCraftClaim['sourceLayer'],
  startIndex: number
): GroundedCraftClaim[] {
  const out: GroundedCraftClaim[] = [];
  const seen = new Set<string>();
  let idx = startIndex;

  for (const raw of lines) {
    const line = raw.replace(/\s+/g, ' ').trim();
    if (!line || line.length < 2) continue;

    // Pattern 1: Explicit key: value or key = value (also splits multi-segment "A: 1 · B: 2")
    const colonMatch = line.match(/^([A-Za-z\u0600-\u06FF][A-Za-z0-9\u0600-\u06FF _/#-]{1,36}?)\s*[:=]\s*(.+)$/);
    if (colonMatch) {
      const key = colonMatch[1].trim();
      const val = colonMatch[2].trim();
      const sig = `${key.toLowerCase()}=${val.toLowerCase()}`;
      if (!seen.has(sig)) {
        seen.add(sig);
        const { numericValue, unit } = parseNumericAndUnit(val);
        out.push({
          id: `claim-${idx++}`,
          key,
          value: val,
          numericValue,
          unit,
          sourceFile,
          sourceLayer,
          arabicRootAnchor: resolveArabicRootAnchor(`${key} ${val}`),
          rawLine: line,
        });
      }
      continue;
    }

    // Pattern 2: Label + numeric value + optional currency/unit (e.g. "TOTAL 4250 USD", "INVOICE 2026", "Q4 Revenue 980000 USD")
    const labelNumMatch = line.match(
      /^([A-Za-z\u0600-\u06FF][A-Za-z0-9\u0600-\u06FF #_-]{1,34}?)\s+([$€£]?\d[\d,]*(?:\.\d+)?(?:\s*(?:USD|EUR|GBP|SAR|OMR|AED|%|ms|KB|MB|Hz))?)$/i
    );
    if (labelNumMatch) {
      const key = labelNumMatch[1].trim();
      const val = labelNumMatch[2].trim();
      const sig = `${key.toLowerCase()}=${val.toLowerCase()}`;
      if (!seen.has(sig)) {
        seen.add(sig);
        const { numericValue, unit } = parseNumericAndUnit(val);
        out.push({
          id: `claim-${idx++}`,
          key,
          value: val,
          numericValue,
          unit,
          sourceFile,
          sourceLayer,
          arabicRootAnchor: resolveArabicRootAnchor(`${key} ${val}`),
          rawLine: line,
        });
      }
      continue;
    }

    // Pattern 3: Embedded labeled numeric metric inside prose (e.g. "FlateDecode stream verified: Q4 Revenue 980000 USD")
    const embeddedMetric = line.match(
      /\b(total|revenue|amount|price|cost|invoice|balance|tax|subtotal|score|accuracy|latency|count|budget)\s*[:#-]?\s*([$€£]?\d[\d,]*(?:\.\d+)?(?:\s*(?:USD|EUR|GBP|SAR|OMR|AED|%|ms))?)/i
    );
    if (embeddedMetric) {
      const key = embeddedMetric[1].trim();
      const val = embeddedMetric[2].trim();
      const sig = `${key.toLowerCase()}=${val.toLowerCase()}`;
      if (!seen.has(sig)) {
        seen.add(sig);
        const { numericValue, unit } = parseNumericAndUnit(val);
        out.push({
          id: `claim-${idx++}`,
          key,
          value: val,
          numericValue,
          unit,
          sourceFile,
          sourceLayer,
          arabicRootAnchor: resolveArabicRootAnchor(`${key} ${val}`),
          rawLine: line,
        });
      }
    }

    // Pattern 4: Clean standalone statement / title claim
    if (line.length >= 4 && line.length <= 140) {
      const sig = `text=${line.toLowerCase()}`;
      if (!seen.has(sig)) {
        seen.add(sig);
        const { numericValue, unit } = parseNumericAndUnit(line);
        out.push({
          id: `claim-${idx++}`,
          key: sourceLayer === 'svg_text' ? 'SVG Text' : sourceLayer === 'ocr' ? 'OCR Line' : 'Document Claim',
          value: line,
          numericValue,
          unit,
          sourceFile,
          sourceLayer,
          arabicRootAnchor: resolveArabicRootAnchor(line),
          rawLine: line,
        });
      }
    }
  }

  return out;
}

/**
 * Deterministically ground any CraftArtifact (PNG+OCR, SVG, PDF, DOCX, CSV, JSON)
 * into structured, SHA-256-sealed knowledge claims.
 */
export async function groundCraftArtifactToKnowledge(
  artifact: CraftArtifact
): Promise<CraftGroundedKnowledge> {
  const claims: GroundedCraftClaim[] = [];

  // 1. SVG <text> nodes (highest fidelity — directly reflects user symbolic edits!)
  if (artifact.svgScene) {
    const svgTextLines = artifact.svgScene.nodes
      .filter((n) => n.tag === 'text' && Boolean(n.text))
      .map((n) => n.text!.trim());
    claims.push(...extractClaimsFromLines(svgTextLines, artifact.fileName, 'svg_text', claims.length + 1));
  }

  // 2. Tiny OCR recognized lines (only if no SVG text already superseded them)
  if (artifact.ocrResult?.fullText && (!artifact.svgScene || artifact.svgScene.stats.textCount === 0)) {
    const ocrLines = artifact.ocrResult.fullText.split(/\r?\n/);
    claims.push(...extractClaimsFromLines(ocrLines, artifact.fileName, 'ocr', claims.length + 1));
  }

  // 3. PDF / DOCX / Archive extracted text
  if (artifact.inspection.extractedText && artifact.category !== 'VECTOR') {
    const textLayer: GroundedCraftClaim['sourceLayer'] =
      artifact.category === 'PDF'
        ? 'pdf_text'
        : artifact.category === 'ARCHIVE_OFFICE'
          ? 'docx_text'
          : 'metadata';
    const docLines = artifact.inspection.extractedText
      .split(/\r?\n|(?<=[.!?])\s+/)
      .slice(0, 24);
    claims.push(...extractClaimsFromLines(docLines, artifact.fileName, textLayer, claims.length + 1));
  }

  // 4. Tabular rows & numeric summary stats (CSV / JSON)
  if (artifact.inspection.tableStats) {
    // Also extract row-level labeled pairs (e.g. "item,amount\nTOTAL,4250 USD" or JSON objects)
    try {
      const rawText = new TextDecoder('utf-8').decode(
        Uint8Array.from(atob(artifact.base64Data), (c) => c.charCodeAt(0))
      );
      if (artifact.inspection.extension === 'csv') {
        const csvLines = rawText
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean);
        if (csvLines.length >= 2) {
          const headers = csvLines[0].split(',').map((h) => h.trim().replace(/^"|"$/g, ''));
          const rowClaimLines: string[] = [];
          for (const rowLine of csvLines.slice(1, 25)) {
            const cells = rowLine.split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
            if (cells.length >= 2 && cells[0] && cells[1]) {
              // Key-Value two-column or multi-column row (e.g. "TOTAL,4250 USD" or "Invoice,2026,USD")
              const unitSuffix =
                cells[2] && /^(?:USD|EUR|GBP|SAR|OMR|AED|%|ms)$/i.test(cells[2]) ? ` ${cells[2]}` : '';
              rowClaimLines.push(`${cells[0]}: ${cells[1]}${unitSuffix}`);
            }
            // Also map explicit financial/metric column headers when present on single-row summaries
            if (csvLines.length <= 5) {
              headers.forEach((h, i) => {
                if (
                  h &&
                  cells[i] &&
                  /\b(total|revenue|amount|invoice|status|vendor|subtotal|tax|budget|date|balance)\b/i.test(h)
                ) {
                  rowClaimLines.push(`${h}: ${cells[i]}`);
                }
              });
            }
          }
          claims.push(
            ...extractClaimsFromLines(rowClaimLines, artifact.fileName, 'table_stats', claims.length + 1)
          );
        }
      } else if (artifact.inspection.extension === 'json') {
        const parsed = JSON.parse(rawText) as unknown;
        const jsonClaimLines: string[] = [];
        const walkObj = (obj: Record<string, unknown>) => {
          for (const [k, v] of Object.entries(obj)) {
            if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
              jsonClaimLines.push(`${k}: ${String(v)}`);
            }
          }
        };
        if (Array.isArray(parsed)) {
          for (const row of parsed.slice(0, 12)) {
            if (row && typeof row === 'object' && !Array.isArray(row)) {
              const rec = row as Record<string, unknown>;
              const vals = Object.values(rec);
              if (vals.length >= 2 && typeof vals[0] === 'string' && (typeof vals[1] === 'string' || typeof vals[1] === 'number')) {
                jsonClaimLines.push(`${vals[0]}: ${String(vals[1])}`);
              } else {
                walkObj(rec);
              }
            }
          }
        } else if (parsed && typeof parsed === 'object') {
          walkObj(parsed as Record<string, unknown>);
        }
        if (jsonClaimLines.length > 0) {
          claims.push(
            ...extractClaimsFromLines(jsonClaimLines, artifact.fileName, 'table_stats', claims.length + 1)
          );
        }
      }
    } catch {
      // Non-fatal: fall through to column numeric summary stats
    }

    for (const s of artifact.inspection.tableStats.numericSummary.slice(0, 8)) {
      claims.push({
        id: `claim-${claims.length + 1}`,
        key: `${s.column} (mean)`,
        value: `${s.mean} [min=${s.min}, max=${s.max}]`,
        numericValue: s.mean,
        sourceFile: artifact.fileName,
        sourceLayer: 'table_stats',
        arabicRootAnchor: resolveArabicRootAnchor(s.column),
        rawLine: `${s.column}: mean=${s.mean}, min=${s.min}, max=${s.max}`,
      });
    }
  }

  // 5. Fallback structural metadata when file has no text/table layer (e.g. pure photo or WAV)
  if (claims.length === 0) {
    for (const [k, v] of Object.entries(artifact.inspection.metadata).slice(0, 6)) {
      const valStr = String(v);
      const { numericValue, unit } = parseNumericAndUnit(valStr);
      claims.push({
        id: `claim-${claims.length + 1}`,
        key: k,
        value: valStr,
        numericValue,
        unit,
        sourceFile: artifact.fileName,
        sourceLayer: 'metadata',
        arabicRootAnchor: resolveArabicRootAnchor(`${k} ${valStr}`),
        rawLine: `${k}: ${valStr}`,
      });
    }
  }

  // 6. Drop 3 eyes->brain: structured perception attached to the
  // artifact (vision/pdf/solid3d result) compiles to SoilAtoms +
  // grounded claims with explicit uncertainty / exact counts.
  let soilAtoms: SoilAtom[] | undefined;
  if (artifact.perception) {
    const compiled = compilePerceptionToSoilAtoms({
      visionResults: [artifact.perception as PerceptionRecord],
    });
    soilAtoms = compiled.atoms;
    claims.push(...compiled.claims);
  }

  const trimmed = claims.slice(0, 24);
  const canonical = JSON.stringify({
    file: artifact.fileName,
    sha256: artifact.sha256,
    claims: trimmed.map((c) => `${c.key}=${c.value}`),
  });
  const proofHash = await sha256Hex(canonical);

  return {
    sourceFile: artifact.fileName,
    sourceSha256: artifact.sha256,
    groundedAt: Date.now(),
    claims: trimmed,
    proofHash,
    ...(soilAtoms ? { soilAtoms } : {}),
  };
}

/**
 * Extract clean propositional English or Arabic sentences from an artifact
 * (SVG <text>, Tiny OCR lines, PDF text streams, or DOCX text) so that
 * grounding a visual or document also compiles verifiable statements
 * (e.g. "The student wrote the lesson", "Musa is in Muscat", "كَتَبَ الطَّالِبُ الدَّرْسَ")
 * directly into Mīzān's Classical Arabic Datalog Knowledge Base (`VerifiedFact[]`).
 */
export function extractCandidateDatalogSentences(artifact: CraftArtifact): string[] {
  const rawChunks: string[] = [];
  if (artifact.svgScene) {
    for (const n of artifact.svgScene.nodes) {
      if (n.tag === 'text' && n.text) rawChunks.push(n.text);
    }
  }
  if (artifact.ocrResult?.fullText) {
    rawChunks.push(...artifact.ocrResult.fullText.split(/\r?\n/));
  }
  if (artifact.inspection.extractedText && artifact.category !== 'CODE') {
    rawChunks.push(...artifact.inspection.extractedText.split(/\r?\n|(?<=[.!?؟])\s+/));
  }

  const out: string[] = [];
  const seen = new Set<string>();
  for (const chunk of rawChunks) {
    const clean = chunk
      .replace(/^[•\-*#\d.)\s]+/, '')
      .replace(/[.!?؟]+$/, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!clean || clean.length < 6 || clean.length > 120) continue;
    // Skip pure key:value metric headers like "TOTAL: 7850 USD" or "INVOICE 2026"
    if (/^[A-Za-z_#-]+\s*[:=]\s*[$€£]?\d/i.test(clean)) continue;
    if (/^(?:total|invoice|subtotal|tax|revenue|amount|status|vendor)\s+[$€£]?\d/i.test(clean)) continue;
    const words = clean.split(/\s+/);
    if (words.length < 2 || words.length > 14) continue;
    const key = clean.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(clean);
    }
    if (out.length >= 12) break;
  }
  return out;
}

/**
 * Deterministic natural-language query matcher over grounded Craft artifacts.
 * Answers questions like "what is the total in the invoice?" or "what is the revenue in the pdf?"
 * strictly from verified grounded claims with zero hallucination.
 */
export function queryGroundedCraftKnowledge(
  question: string,
  groundedList: ReadonlyArray<CraftGroundedKnowledge>
): { matched: boolean; answerText: string; matchedClaims: GroundedCraftClaim[]; sourceFile?: string } {
  if (!groundedList || groundedList.length === 0) {
    return { matched: false, answerText: '', matchedClaims: [] };
  }

  const qLower = question.toLowerCase();
  // Require explicit question intent referencing grounded file/document/visual/metric concepts
  const looksLikeDocQuestion =
    /\b(?:what|which|how\s+much|show|tell|find|list|extract|check)\b/i.test(qLower) &&
    /\b(?:invoice|total|revenue|amount|price|cost|pdf|image|png|svg|docx|memo|file|document|chart|table|csv|artifact|ocr|claims|facts|extracted|grounded|metrics|mean|latency|accuracy|number|value)\b/i.test(
      qLower
    );

  if (!looksLikeDocQuestion) {
    return { matched: false, answerText: '', matchedClaims: [] };
  }

  const stopWords = new Set([
    'what', 'which', 'is', 'are', 'was', 'were', 'the', 'a', 'an', 'in', 'of', 'on', 'for',
    'from', 'to', 'by', 'with', 'about', 'file', 'document', 'image', 'pdf', 'svg', 'png',
    'show', 'tell', 'me', 'find', 'get', 'list', 'how', 'much', 'uploaded', 'attached',
  ]);
  const queryTokens = qLower
    .replace(/[^a-z0-9\u0600-\u06FF\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2 && !stopWords.has(t));

  // Search newest grounded artifact first
  const allClaims = [...groundedList].reverse().flatMap((g) => g.claims);
  if (allClaims.length === 0) {
    return { matched: false, answerText: '', matchedClaims: [] };
  }

  // If user asks generally for all extracted facts/claims/metrics, return the latest grounded file's claims
  if (/\b(?:all\s+(?:facts|claims|metrics)|extracted\s+(?:facts|claims|metrics)|grounded\s+(?:facts|claims))\b/i.test(qLower)) {
    const latest = groundedList[groundedList.length - 1];
    const lines = latest.claims
      .slice(0, 8)
      .map((c) => `• ${c.key}: ${c.value} [${c.sourceLayer} · root ${c.arabicRootAnchor}]`)
      .join('\n');
    return {
      matched: true,
      sourceFile: latest.sourceFile,
      matchedClaims: latest.claims.slice(0, 8),
      answerText: `Grounded deterministic facts from ${latest.sourceFile} (SHA-256 ${latest.proofHash.slice(0, 16)}…):\n${lines}`,
    };
  }

  const scored: Array<{ claim: GroundedCraftClaim; score: number }> = [];
  for (const c of allClaims) {
    const haystack = `${c.key} ${c.value} ${c.rawLine} ${c.sourceFile}`.toLowerCase();
    let score = 0;
    for (const tok of queryTokens) {
      if (c.key.toLowerCase().includes(tok)) score += 3;
      else if (haystack.includes(tok)) score += 1.5;
    }
    if (score > 0) {
      // Bonus for explicit numeric/structured claims over generic raw-line duplicates
      if (c.key !== 'SVG Text' && c.key !== 'OCR Line' && c.key !== 'Document Claim') score += 1;
      scored.push({ claim: c, score });
    }
  }

  if (scored.length === 0) {
    return { matched: false, answerText: '', matchedClaims: [] };
  }

  scored.sort((a, b) => b.score - a.score);
  const top = scored.slice(0, 4).map((s) => s.claim);
  const primary = top[0];
  const detailLines = top
    .map((c) => `• ${c.key}: ${c.value} (${c.sourceFile} · ${c.sourceLayer} · root ${c.arabicRootAnchor})`)
    .join('\n');

  return {
    matched: true,
    sourceFile: primary.sourceFile,
    matchedClaims: top,
    answerText:
      `Verified from grounded artifact ${primary.sourceFile}: ${primary.key} = ${primary.value}.\n` +
      detailLines,
  };
}

/**
 * Drop 3 brain-driven Q&A: EN/AR cross-modal questions over workspace
 * perception ("Compare the door count in the plan against the BOQ",
 * "هل عدد الأبواب في المخطط يطابق جدول الكميات؟", "Does the calibrated
 * height exceed the 3 m limit?", "هل الارتفاع المقاس يتجاوز الحد
 * المسموح 3 متر؟", "Audit the blueprint against the invoice and 3D
 * model") route to auditCrossModal and answer with MUHKAM /
 * MUTASHABIH / TAARUD + الفُرْقَان — or abstain honestly (matched:
 * false) when the workspace carries no usable perception atoms.
 */
export function answerGroundedCraftQuestion(
  question: string,
  input: AuditCrossModalInput,
): {
  matched: boolean; verdict?: CrossModalAudit['verdict'];
  answerText: string; answerAr?: string; audit?: CrossModalAudit;
} {
  const q = question.trim();
  const crossModalIntent =
    /\b(?:compare|audit|cross[- ]?(?:check|modal|verify)|match|against|exceed|within|limit|boq|invoice|blueprint|plan)\b/i.test(q)
    || /(?:قارن|دقق|تدقيق|يطابق|تطابق|يتجاوز|الحد المسموح|جدول الكميات|المخطط|الفاتورة)/.test(q);
  if (!crossModalIntent) return { matched: false, answerText: '' };

  // A limit stated inside the question becomes an exact constraint.
  const spec = compileTextSpec(
    /\b(?:exceed|limit|maximum|max)\b|يتجاوز|الحد المسموح/i.test(q)
      && !/\b(?:max|maximum|limit)\b|الحد الأقصى/i.test(q)
      ? `max ${q}` : q,
    'user-question',
  );
  const audit = auditCrossModal({
    ...input,
    // Only numeric spec atoms from the question itself; question prose
    // compiled as generic soil claims would be noise, not evidence.
    atoms: [...(input.atoms ?? []), ...spec.atoms.filter((a) => a.attr)],
    constraints: [...(input.constraints ?? []), ...spec.constraints],
  });
  if (audit.verdict === 'HALT' || audit.atoms.length === 0) {
    return {
      matched: false, verdict: audit.verdict, audit,
      answerText: `Abstaining: ${audit.haltReason ?? 'no usable perception atoms in the workspace yet'} (verified: false). Run vision/pdf/solid3d tools first, then ask again.`,
      answerAr: 'أمتنع عن الإجابة: لا توجد ذرات إدراك قابلة للاستخدام في مساحة العمل بعد (غير متحقق).',
    };
  }
  return {
    matched: true, verdict: audit.verdict, audit,
    answerText: audit.summaryEn, answerAr: audit.summaryAr,
  };
}
