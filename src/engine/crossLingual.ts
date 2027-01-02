import type { ArabicCoreThinkingTrace } from './thinkingTrace';
import type { UnvoweledBeamResult } from './unvoweledBeam';
import type { VerificationResult } from './verifier';

export type CrossLingualLanguage = 'ar' | 'en' | 'mixed' | 'other';

const ARABIC_LETTER_RE = /[\u0621-\u064A\u0671-\u06D3]/g;
const LATIN_LETTER_RE = /[A-Za-z]/g;
const ARABIC_ROOT_LITERAL_RE = /[\u0621-\u064A]-[\u0621-\u064A](?:-[\u0621-\u064A]){1,2}/g;
const SLASH_COMMAND_RE = /^\/[a-z0-9_-]+\b/i;
const MALFORMED_ARTICLE_RE = /[أا]ُلْ|[أا]ِلْ/;

/**
 * Deterministically classifies the user's surface language so Mīzān uses Arabic
 * as its internal mathematical specification processor while answering in the
 * user's own language.
 *
 * Explicit Arabic root literals (e.g. "conjugate root ك-ت-ب") and leading slash
 * commands ("/json ...") are stripped before counting script weight so English
 * technical prompts stay classified as English.
 */
export function detectInputLanguage(rawInput: string): CrossLingualLanguage {
  const stripped = rawInput
    .trim()
    .replace(SLASH_COMMAND_RE, ' ')
    .replace(ARABIC_ROOT_LITERAL_RE, ' ');

  const arCount = (stripped.match(ARABIC_LETTER_RE) ?? []).length;
  const enCount = (stripped.match(LATIN_LETTER_RE) ?? []).length;

  if (arCount === 0 && enCount === 0) return 'other';
  if (arCount > 0 && enCount === 0) return 'ar';
  if (enCount > 0 && arCount === 0) return 'en';

  const total = arCount + enCount;
  const arRatio = arCount / total;
  if (arRatio >= 0.72) return 'ar';
  if (arRatio <= 0.28) return 'en';
  return 'mixed';
}

/**
 * Decides whether the chat UI should render a prominent Arabic display banner
 * above the response body.
 *
 * Principle: Arabic is the internal mathematical specification processor, not a
 * forced representational UI language. Non-Arabic user turns keep the Arabic IR
 * inside the expandable Spec Core trace unless the user explicitly asked for
 * Arabic synthesis, conjugation, or vocalization.
 */
export function shouldShowArabicSurfaceHeader(params: {
  userInput?: string;
  traceLanguage?: string;
  arabicText?: string;
  bodyText: string;
}): boolean {
  const header = params.arabicText?.trim() ?? '';
  if (!header) return false;

  const userLang = params.userInput
    ? detectInputLanguage(params.userInput)
    : params.traceLanguage === 'AR'
      ? 'ar'
      : 'en';

  if (userLang === 'ar' || userLang === 'mixed') {
    return true;
  }

  // Allow prominent Arabic output on English turns only when the user explicitly
  // asked to generate/conjugate/translate into Arabic.
  if (
    params.userInput &&
    /\b(?:in arabic|arabic clause|conjugate|vocalize|tashkeel|translate\b.*\barabic)\b/i.test(
      params.userInput
    )
  ) {
    return true;
  }

  return false;
}

/**
 * Formats a verified assertion reply in the user's surface language while
 * keeping cross-lingual glosses transparent.
 */
export function formatCrossLingualAssertionReply(params: {
  userInput: string;
  factId: string;
  arabicSentence: string;
  englishGloss: string;
  restoredVocalization?: string | null;
  prunedAmbiguityCount?: number;
}): string {
  const lang = detectInputLanguage(params.userInput);
  const prunedCount = params.prunedAmbiguityCount ?? 0;

  if (lang === 'ar') {
    const beamNoteAr = params.restoredVocalization
      ? ` (ضُبط التشكيل بعد استبعاد ${prunedCount} قراءة محتملة)`
      : '';
    return `تمّ التحقق والاعتماد (${params.factId}): ${params.arabicSentence} — ${params.englishGloss}.${beamNoteAr}`;
  }

  const beamNoteEn = params.restoredVocalization
    ? ` Restored vocalization after pruning ${prunedCount} ambiguous reading(s).`
    : '';
  return `Verified & committed (${params.factId}): ${params.englishGloss}.${beamNoteEn}`;
}

export interface BeamVerifierAlignmentResult {
  aligned: boolean;
  sentenceToCommit: string;
  haltReason?: string;
}

/**
 * Pre-commit integrity alignment between the unvoweled tropical beam and the
 * syntactic verifier. Ensures Mīzān never commits a malformed article reading
 * or a beam restoration that the verifier rejects.
 */
export function alignBeamAndVerifierBeforeCommit(params: {
  beam?: (Pick<UnvoweledBeamResult, 'status' | 'restoredVocalization'> & { haltReason?: string | null }) | null;
  verification: Pick<VerificationResult, 'status' | 'sentence'> & { haltReason?: string | null };
}): BeamVerifierAlignmentResult {
  const candidateSentence =
    params.verification.sentence || params.beam?.restoredVocalization || '';

  if (MALFORMED_ARTICLE_RE.test(candidateSentence)) {
    return {
      aligned: false,
      sentenceToCommit: candidateSentence,
      haltReason: 'malformed definite-article vocalization (اُلْ/أِلْ)',
    };
  }

  if (params.beam?.status === 'HALT') {
    return {
      aligned: false,
      sentenceToCommit: candidateSentence,
      haltReason: params.beam.haltReason ?? 'Unvoweled beam HALT',
    };
  }

  if (params.verification.status !== 'VERIFIED') {
    return {
      aligned: false,
      sentenceToCommit: candidateSentence,
      haltReason:
        params.verification.haltReason ??
        'Beam/verifier disagreement: verifier refused commitment.',
    };
  }

  return {
    aligned: true,
    sentenceToCommit: candidateSentence,
  };
}

/**
 * Compacts an `ArabicCoreThinkingTrace` for durable snapshot persistence so
 * reloaded chat sessions preserve full SHA-256 auditability and Arabic
 * mathematical spec derivations without bloating localStorage or disk checkpoints.
 */
export function compactThinkingTraceForStorage(
  trace?: ArabicCoreThinkingTrace
): ArabicCoreThinkingTrace | undefined {
  if (!trace) return undefined;

  return {
    durationMs: trace.durationMs,
    halted: trace.halted,
    step1IngressIR: { ...trace.step1IngressIR },
    step2CliticsAndUnzip: (trace.step2CliticsAndUnzip ?? []).slice(0, 8),
    step3SyntacticGuard: {
      status: trace.step3SyntacticGuard.status,
      summary: trace.step3SyntacticGuard.summary.slice(0, 480),
      tropicalCost: trace.step3SyntacticGuard.tropicalCost,
      violations: (trace.step3SyntacticGuard.violations ?? []).slice(0, 6),
    },
    step4RootExpansionAndDeduction: {
      morphologicalRoles: (trace.step4RootExpansionAndDeduction.morphologicalRoles ?? []).slice(0, 8),
      datalogSteps: (trace.step4RootExpansionAndDeduction.datalogSteps ?? []).slice(0, 8),
    },
    step5ActionAndSeal: {
      action: trace.step5ActionAndSeal.action,
      parentHashes: (trace.step5ActionAndSeal.parentHashes ?? []).slice(0, 6),
      outputHash: trace.step5ActionAndSeal.outputHash,
    },
    ontologyJumps: trace.ontologyJumps?.slice(0, 6),
    unvoweledBeam: trace.unvoweledBeam
      ? {
          originalInput: trace.unvoweledBeam.originalInput,
          status: trace.unvoweledBeam.status,
          restoredVocalization: trace.unvoweledBeam.restoredVocalization,
          totalLatticeSize: trace.unvoweledBeam.totalLatticeSize,
          evaluatedReadings: trace.unvoweledBeam.evaluatedReadings,
          prunedAmbiguityCount: trace.unvoweledBeam.prunedAmbiguityCount,
          latencyMs: trace.unvoweledBeam.latencyMs,
          tiedReadings: trace.unvoweledBeam.tiedReadings?.slice(0, 4),
        }
      : undefined,
    dialectNormalization: trace.dialectNormalization
      ? {
          ...trace.dialectNormalization,
          rewrites: trace.dialectNormalization.rewrites.slice(0, 6),
        }
      : undefined,
  };
}

// Bidi direction and mixed-script rendering guards (moved from pragmatics.ts;
// pragmatics re-exports these so existing imports keep working).

/**
 * Wraps embedded Latin tokens in Unicode LTR isolates so RTL lines never
 * reverse clause order or flip trailing punctuation.
 */
export function isolateLatinInRtl(text: string): string {
  return text.replace(/[A-Za-z][A-Za-z0-9_./:-]*/g, (match) => {
    const trail = match.match(/[.,;:!?]+$/)?.[0] ?? '';
    const core = trail ? match.slice(0, -trail.length) : match;
    return core ? `\u2066${core}\u2069${trail}` : match;
  });
}

/**
 * True when a diagnostic banner is framed in English even if it quotes
 * Arabic tokens, so it must not render inside an RTL container.
 */
export function isEnglishDiagnosticText(text: string): boolean {
  const trimmed = text.trim();
  const stripped = trimmed.replace(/^(?:\d+\.\s*)?(?:\[(?:VERIFIED|HALTED|DEDUCED)\]\s*)?/, '');
  return /^(?:(?:STRICT\s+)?UNKNOWN\b|REFUTED\b|Arabic Core HALT:|Unvoweled OOV halt:|Lexical OOV halt:|CONTRADICTION(?:_|\s+)HALT:|AMBIGUOUS_TIE HALT:|Self-Teaching Rule HALT:|Paragraph Execution\b|Insufficient evidence\b|No matching\b|I cannot\b|Cannot\b|Error:|Warning:)/i.test(
    stripped
  );
}

/**
 * True when a text block is predominantly Arabic (and not an English
 * diagnostic banner) so it belongs in a dir="rtl" lang="ar" container.
 */
export function isPrimarilyArabic(text: string): boolean {
  if (isEnglishDiagnosticText(text)) return false;
  const arMatches = text.match(/[\u0600-\u06FF]/g);
  if (!arMatches || arMatches.length === 0) return false;
  const latinMatches = text.match(/[A-Za-z]/g);
  const latinCount = latinMatches ? latinMatches.length : 0;
  return arMatches.length >= latinCount;
}

export function resolveTextDirection(text: string): 'rtl' | 'ltr' {
  return isPrimarilyArabic(text) ? 'rtl' : 'ltr';
}
