/**
 * Clause-composition proof (2026-12-30).
 *
 * Long sentences fail whole-sentence verification multiplicatively
 * (15-20tok resolved 1.7%) while per-token meaning algebra holds
 * (root 88.7%, composite 63.3%). Mohamed's approved solution: split
 * into clauses, prove each piece, compose the proof.
 *
 * Honesty contract: composition NEVER mints a whole-sentence
 * VERIFIED. Boundary relations between clauses (case government
 * across the seam, pronoun reference, scope) are not checked by
 * per-clause beam verdicts, so even all-DIS composition is
 * COMPOSED_DISAMBIGUATED — material for Mohamed, the verifier.
 * Failed clauses are named with their growth, never dropped.
 */
import { LexiconCorpus, stripDiacritics } from './lexicon';
import {
  disambiguateUnvoweledSentence,
  UnvoweledBeamResult,
} from './unvoweledBeam';
import { unzipWord } from './unzipper';
import { getOrBuildLexiconIndex } from './lexiconIndex';
import { correctReadingWithPack } from './soilOnDemand';
import type { CandidateTuple } from './unzipper';

export type ClauseBoundary =
  | 'START'
  | 'COORDINATION'
  | 'RELATIVE'
  | 'COMPLEMENT'
  | 'ADJUNCT'
  | 'PP_ADJUNCT'
  | 'MASDAR_PHRASE'
  | 'CORE';

export interface ClauseSegment {
  text: string;
  tokens: string[];
  startToken: number;
  boundary: ClauseBoundary;
  marker: string | null;
}

export interface ClauseVerdict extends ClauseSegment {
  status: UnvoweledBeamResult['status'];
  haltCategory?: string;
  reading: string | null;
  growth: string | null;
  unresolved: string[];
  latencyMs: number;
  /** Pack-soil stem corrections applied post-verification to the
   * reading/growth surface. Unverified growth, verdict unchanged,
   * never VERIFIED from soil. */
  soilCorrections: string[];
  /** Number of tied readings when status is AMBIGUOUS_TIE (reading
   * holds only the first, shown braced); 0 otherwise. A tie is
   * never silently collapsed to its first reading. */
  tiedReadings: number;
  /** Winner parse candidates when DISAMBIGUATED (root×wazn algebra
   * reading); null on TIE/HALT — a tie never mints an atom. */
  winner: {
    verb: CandidateTuple; subject: CandidateTuple; object: CandidateTuple;
    clauseType: string; order: string; polarity: string;
  } | null;
}

export type ClauseCompositionStatus =
  | 'COMPOSED_DISAMBIGUATED'
  | 'COMPOSED_TIE'
  | 'PARTIAL_PROOF'
  | 'HALT_GROWTH';

export interface ClauseCompositionResult {
  status: ClauseCompositionStatus;
  /** Always false: chunks never forge a whole-sentence proof. */
  wholeSentenceVerified: false;
  originalInput: string;
  clauses: ClauseVerdict[];
  /** Reading assembled from DIS chunks; HALT chunks shown as growth
   * in brackets, TIE chunks as their first tied reading in braces. */
  composedReading: string;
  provenClauses: number;
  tiedClauses: number;
  unresolvedClauses: string[];
  tokenCoverageDis: number;
  tokenCoverageResolved: number;
  /** Clause tokens exactly partition the input tokens, in order.
   * If false, composition is downgraded (never COMPOSED_*) and
   * coverage is measured against the input, not the clauses. */
  partitionOk: boolean;
  latencyMs: number;
}

const COORDINATION = new Set(['و', 'ف', 'ثم', 'أو', 'لكن', 'بل']);
const RELATIVE = new Set(['الذي', 'التي', 'الذين', 'اللواتي', 'اللذان', 'اللتان', 'اللذين']);
const COMPLEMENT = new Set(['أن', 'إن', 'أنّ', 'إنّ', 'كأنّ', 'لكنّ', 'ليت', 'لعل', 'ان', 'انّ']);
const ADJUNCT = new Set([
  'لأن', 'لان', 'رغم', 'عندما', 'إذا', 'اذا', 'بينما', 'حيث', 'كلما',
  'لو', 'لولا', 'حين', 'منذ', 'بعدما', 'حينما', 'لكي', 'كي', 'حتى',
]);

function boundaryOf(bare: string): ClauseBoundary | null {
  if (COORDINATION.has(bare)) return 'COORDINATION';
  if (RELATIVE.has(bare)) return 'RELATIVE';
  if (COMPLEMENT.has(bare)) return 'COMPLEMENT';
  if (ADJUNCT.has(bare)) return 'ADJUNCT';
  return null;
}


const PREP_HEADS = new Set([
  'في', 'إلى', 'الى', 'من', 'على', 'عن', 'لدى', 'بين', 'خلال', 'أمام',
  'خلف', 'فوق', 'تحت', 'عند', 'مع', 'بعد', 'قبل', 'منذ', 'دون', 'نحو',
  'حول', 'ضد', 'رغم', 'لدى', 'إزاء', 'لدى', 'عبر', 'ضمن', 'لدى',
]);

function isProcliticPP(bare: string): boolean {
  return /^(وبال|ولل|بال|لل|كال)/.test(bare) && bare.length >= 6;
}

/** Orthographic masdar shapes (segmentation only, never a verdict):
 * تفعيل، استفعال، افتعال/انفعال، إفعال، مفاعلة، تفعّل-type. */
function isMasdarShape(bare: string): boolean {
  const b = bare.replace(/^ال/, '');
  return (
    /^است.{3,}$/.test(b) ||
    /^[ات]..ي.$/.test(b) || // تحقيق / تعليم (تفعيل)
    /^[اإ]..ا.$/.test(b) || // إعلان / اجتماع-type ا..ا.
    /^م..ا.ة$/.test(b) || // مفاعلة
    /^ت...ة$/.test(b) // تجربة-type (تفعلة)
  );
}

function nominalish(token: string, corpus?: LexiconCorpus): boolean {
  const bare = stripDiacritics(token);
  if (boundaryOf(bare) || PREP_HEADS.has(bare)) return false;
  if (['أمس', 'اليوم', 'غدا', 'أيضا', 'جدا', 'كثيرا', 'دائما', 'الآن'].includes(bare)) return false;
  if (['ذلك', 'هذا', 'هذه', 'تلك', 'هؤلاء'].includes(bare)) return true;
  if (/^ال/.test(bare) && bare.length > 3) return true;
  if (!corpus) return true;
  const cands = unzipWord(token, corpus).candidates;
  if (!cands.length) return true; // unknown name: keep inside phrase
  const hasN = cands.some((c) => c.pos === 'N');
  const hasV = cands.some((c) => c.pos === 'V');
  return hasN && !hasV ? true : hasN && /^ال/.test(bare);
}

const ADJUNCT_HEADS = new Set([
  'وفقا', 'طبقا', 'نظرا', 'فضلا', 'استنادا', 'إضافة', 'اضافة',
  'بالإضافة', 'بالاضافة', 'نتيجة', 'بسبب', 'رغم',
]);
const NESTED_PREPS = new Set(['من', 'إلى', 'الى', 'على', 'عن']);

/** Extent [i, j) of a PP/adjunct phrase starting at prep head i:
 * prep + nominal chain (idafa/adjective), capped at 6 tokens. One
 * nested prep is allowed inside the chain (على الرغم من الصعوبات،
 * من قبل المجلس، بالإضافة إلى ذلك) — without it the extent
 * truncated at the nested prep and manufactured a fragment core.
 * Extent never ends on a prep/adjunct/relative head token
 * (عن أي خسائر بسببٍ was a truncated PP counted DIS). */
function ppExtent(tokens: string[], i: number, corpus?: LexiconCorpus): number {
  let j = i + 1;
  let nested = false;
  while (j < tokens.length && j - i < 6) {
    const bare = stripDiacritics(tokens[j]);
    if (nominalish(tokens[j], corpus)) { j++; continue; }
    if (!nested && NESTED_PREPS.has(bare) && j + 1 < tokens.length &&
        nominalish(tokens[j + 1], corpus)) {
      nested = true;
      j += 2;
      continue;
    }
    break;
  }
  while (j > i + 1) {
    const last = stripDiacritics(tokens[j - 1]);
    if (PREP_HEADS.has(last) || ADJUNCT_HEADS.has(last) || RELATIVE.has(last)) j--;
    else break;
  }
  return j;
}

/** Adjunct-phrase extent starting at adjunct head i (وفقا للتقرير
 * الرسمي، نظرا للظروف الاقتصادية، بالإضافة إلى ذلك، من جانب آخر):
 * head + PP/nominal chain. Returns i when not an adjunct head. */
function adjunctExtent(tokens: string[], i: number, corpus?: LexiconCorpus): number {
  const bare = stripDiacritics(tokens[i]);
  const bare1 = stripDiacritics(tokens[i + 1] ?? '');
  const bare2 = stripDiacritics(tokens[i + 2] ?? '');
  let headLen = 0;
  if (ADJUNCT_HEADS.has(bare)) headLen = 1;
  else if (bare === 'على' && bare1 === 'الرغم' && bare2 === 'من') headLen = 3;
  else if (bare === 'من' && bare1 === 'جانب' && bare2 === 'آخر') headLen = 3;
  else if (bare === 'من' && bare1 === 'جهة' && bare2 === 'أخرى') headLen = 3;
  else if (bare === 'في' && bare1 === 'إطار') headLen = 2;
  else if (bare === 'على' && bare1 === 'صعيد') headLen = 2;
  if (!headLen) return i;
  let j = i + headLen;
  let nested = false;
  while (j < tokens.length && j - i < 6) {
    const b = stripDiacritics(tokens[j]);
    if (nominalish(tokens[j], corpus) || isProcliticPP(b) ||
        /^(لل|بال|ل|ب)/.test(b) && b.length >= 3 && nominalish(tokens[j], corpus)) { j++; continue; }
    if (!nested && NESTED_PREPS.has(b) && j + 1 < tokens.length &&
        nominalish(tokens[j + 1], corpus)) {
      nested = true;
      j += 2;
      continue;
    }
    break;
  }
  while (j > i + headLen) {
    const last = stripDiacritics(tokens[j - 1]);
    if (PREP_HEADS.has(last) || ADJUNCT_HEADS.has(last) || RELATIVE.has(last)) j--;
    else break;
  }
  return j;
}

interface FinePiece { start: number; end: number; boundary: ClauseBoundary; marker: string | null }

/**
 * Finer segmentation (2026-12-30): inside a clause of >=7 tokens,
 * split off PP/adjunct phrases (>=3 tokens; 2-token PP fragments
 * HALT standalone, so they stay attached to the core) and
 * masdar-headed phrases (>=3 tokens). Core pieces keep >=3 tokens.
 * Duplicated adjacent PP phrases are NOT split apart — the dup-PP
 * artifact must stay together so the beam HALTs it, never compose
 * two proven copies into a false whole.
 */
function finerSplit(seg: ClauseSegment, corpus?: LexiconCorpus): ClauseSegment[] {
  const tokens = seg.tokens;
  if (tokens.length < 7) return [seg];
  const pieces: FinePiece[] = [];
  let coreStart = 0;
  let i = 0;
  let splitAny = false;
  while (i < tokens.length) {
    const bare = stripDiacritics(tokens[i]);
    const adjExtent = adjunctExtent(tokens, i, corpus);
    const isAdjunct = adjExtent > i;
    const isPP = PREP_HEADS.has(bare) || isProcliticPP(bare) || isAdjunct;
    const isMasdar =
      !isPP && isMasdarShape(bare) && i + 1 < tokens.length &&
      /^ال/.test(stripDiacritics(tokens[i + 1]));
    if (!isPP && !isMasdar) { i++; continue; }
    let extent = isAdjunct ? adjExtent
      : isPP ? ppExtent(tokens, i, corpus) : Math.min(i + 3, tokens.length);
    // Trailing time/adverb tail (أمس/جدا) rides with the PP chunk
    // rather than blocking the split or forming a 1-token fragment.
    if (isPP && tokens.length - extent > 0 && tokens.length - extent <= 2 &&
        tokens.slice(extent).every((t) => ['أمس','اليوم','غدا','أيضا','جدا','كثيرا','دائما','الآن'].includes(stripDiacritics(t)))) {
      extent = tokens.length;
    }
    const chunkLen = extent - i;
    const minChunk = isProcliticPP(bare) || isAdjunct ? 2 : 3;
    const coreLen = i - coreStart;
    const remainder = tokens.length - extent;
    const ok =
      chunkLen >= minChunk &&
      (i === 0 ? remainder >= 4 : coreLen >= 3) &&
      (remainder === 0 || remainder >= 3);
    if (!ok) { i++; continue; }
    // Dup guard: identical PP phrase immediately following.
    const chunkText = tokens.slice(i, extent).join(' ');
    const nextText = tokens.slice(extent, extent + chunkLen).join(' ');
    if (isPP && chunkText === nextText) return [seg];
    if (i > coreStart) {
      pieces.push({
        start: coreStart, end: i,
        boundary: pieces.length === 0 ? seg.boundary : 'CORE',
        marker: pieces.length === 0 ? seg.marker : null,
      });
    }
    pieces.push({
      start: i, end: extent,
      boundary: isPP ? 'PP_ADJUNCT' : 'MASDAR_PHRASE',
      marker: tokens[i],
    });
    splitAny = true;
    coreStart = extent;
    i = extent;
  }
  if (!splitAny) return [seg];
  if (coreStart < tokens.length) {
    pieces.push({
      start: coreStart, end: tokens.length,
      boundary: pieces.length === 0 ? seg.boundary : 'CORE',
      marker: pieces.length === 0 ? seg.marker : null,
    });
  }
  const out: ClauseSegment[] = [];
  for (const pc of pieces) {
    const sub: ClauseSegment = {
      text: tokens.slice(pc.start, pc.end).join(' '),
      tokens: tokens.slice(pc.start, pc.end),
      startToken: seg.startToken + pc.start,
      boundary: pc.boundary,
      marker: pc.marker,
    };
    // Recurse only into core pieces; PP/masdar phrases are leaves.
    if ((pc.boundary === 'CORE' || pc.boundary === seg.boundary) && sub.tokens.length >= 7) {
      out.push(...finerSplit(sub, corpus));
    } else out.push(sub);
  }
  return out;
}

/**
 * Segment into clauses. Guards: a boundary fires only when the
 * current chunk already has >=4 tokens and >=4 tokens remain
 * (marker + at least 3), so fragments are not manufactured.
 * Sentences under 9 tokens stay one clause (unchanged behaviour).
 */
export function segmentClauses(
  sentence: string,
  corpus?: LexiconCorpus,
): ClauseSegment[] {
  const tokens = sentence.trim().split(/\s+/).filter(Boolean);
  if (tokens.length < 7) {
    return tokens.length
      ? [{ text: tokens.join(' '), tokens, startToken: 0, boundary: 'START', marker: null }]
      : [];
  }
  const segments: ClauseSegment[] = [];
  let start = 0;
  let boundary: ClauseBoundary = 'START';
  let marker: string | null = null;
  for (let i = 1; i < tokens.length; i++) {
    const bare = stripDiacritics(tokens[i]);
    let b = boundaryOf(bare);
    if (!b && corpus && /^[وف]/.test(bare) && bare.length >= 4) {
      // Attached conjunction: و/ف + verb remainder starts a new
      // clause (وقال، وأعلنت); و+noun coordination does not split.
      const remainder = bare.slice(1);
      const verbRemainder = unzipWord(remainder, corpus).candidates.some(
        (c) => c.pos === 'V',
      );
      if (verbRemainder) b = 'COORDINATION';
    }
    if (!b) continue;
    const currentLen = i - start;
    const remaining = tokens.length - i;
    if (currentLen < 4 || remaining < 4) continue;
    segments.push({
      text: tokens.slice(start, i).join(' '),
      tokens: tokens.slice(start, i),
      startToken: start,
      boundary,
      marker,
    });
    start = i;
    boundary = b;
    marker = tokens[i];
  }
  segments.push({
    text: tokens.slice(start).join(' '),
    tokens: tokens.slice(start),
    startToken: start,
    boundary,
    marker,
  });
  // Merge a too-short tail (<3) into the previous clause.
  if (segments.length > 1 && segments[segments.length - 1].tokens.length < 3) {
    const tail = segments.pop()!;
    const prev = segments[segments.length - 1];
    prev.tokens = [...prev.tokens, ...tail.tokens];
    prev.text = prev.tokens.join(' ');
  }
  return segments.flatMap((seg) => finerSplit(seg, corpus));
}


/** Adjacent identical PP phrases (في المدرسة الكبيرة في المدرسة
 * الكبيرة): corpus artifact, deliberately unlicensed. The beam's
 * PP-sequence fragment can DIS these, so composition guards it. */
function hasDuplicatedPP(tokens: string[], corpus?: LexiconCorpus): boolean {
  for (let i = 0; i < tokens.length; i++) {
    const bare = stripDiacritics(tokens[i]);
    if (!PREP_HEADS.has(bare) && !isProcliticPP(bare)) continue;
    const extent = ppExtent(tokens, i, corpus);
    const len = extent - i;
    if (len < 2) continue;
    if (tokens.slice(i, extent).join(' ') === tokens.slice(extent, extent + len).join(' ')) return true;
  }
  return false;
}

export function composeClauseProof(
  sentence: string,
  corpus: LexiconCorpus,
): ClauseCompositionResult {
  const t0 = performance.now();
  const inputTokens = sentence.trim().split(/\s+/).filter(Boolean);
  const segments = segmentClauses(sentence, corpus);
  // Latency (exact equivalence): attestation map is corpus-level and
  // built lazily — only when a clause surface actually needs pack
  // correction (empty/dup-only inputs never pay the index build).
  // Same map, same corrections, verdicts untouched.
  let attestation: ReturnType<typeof getOrBuildLexiconIndex>['attestationByBare'] | null = null;
  const getAttestation = () =>
    (attestation ??= getOrBuildLexiconIndex(corpus).attestationByBare);
  // Latency (exact equivalence): the beam is a pure function of
  // (clause text, corpus), so a repeated clause text reuses its
  // verdict verbatim instead of re-running the beam. Adjacent
  // identical chunks are still HALT-guarded below before any reuse.
  const beamCache = new Map<string, UnvoweledBeamResult>();
  const clauses: ClauseVerdict[] = segments.map((seg, idx) => {
    // Duplicated adjacent chunk: never compose two proven copies.
    if ((idx > 0 && seg.text === segments[idx - 1].text) || hasDuplicatedPP(seg.tokens, corpus)) {
      return {
        ...seg, status: 'HALT' as const, haltCategory: 'DUPLICATED_PP',
        reading: null, growth: seg.text, unresolved: [seg.text], latencyMs: 0,
        soilCorrections: [], tiedReadings: 0, winner: null,
      };
    }
    const cached = beamCache.get(seg.text);
    const r = cached ?? disambiguateUnvoweledSentence(seg.text, corpus);
    if (!cached) beamCache.set(seg.text, r);
    // Stem correctness, weakest placement: pack-soil correction of
    // the reading/growth surface only, after the verdict. Status,
    // tie, and halt category are untouched; corrections are named
    // unverified growth for Mohamed, the verifier.
    const soilCorrections: string[] = [];
    const correct = (surface: string | null, growth: boolean): string | null => {
      if (!surface) return surface;
      const att = getAttestation();
      if (att.size === 0) return surface;
      const c = correctReadingWithPack(
        {
          status: r.status, originalInput: seg.text,
          restoredVocalization: growth ? null : surface,
          growthVocalization: growth ? surface : null,
        },
        att,
        { applyToGrowth: growth },
      );
      for (const x of c.corrections) soilCorrections.push(`${x.before} -> ${x.after} (attestation pack, unverified)`);
      return c.correctedVocalization ?? surface;
    };
    const reading =
      r.status === 'DISAMBIGUATED'
        ? correct(r.restoredVocalization, false)
        : r.status === 'AMBIGUOUS_TIE'
          ? (r.tiedReadings[0]?.vocalizedSentence ?? null)
          : null;
    return {
      ...seg,
      status: r.status,
      haltCategory: r.haltCategory,
      reading,
      growth: correct(r.growthVocalization ?? null, true),
      unresolved: r.growthUnresolved ?? [],
      // Cache hit: no beam ran for this clause; report 0, not the
      // original clause's latency copied over.
      latencyMs: cached ? 0 : r.latencyMs,
      soilCorrections,
      tiedReadings: r.status === 'AMBIGUOUS_TIE' ? r.tiedReadings.length : 0,
      winner: r.status === 'DISAMBIGUATED' && r.winnerVerification?.winner
        ? { verb: r.winnerVerification.winner.verb, subject: r.winnerVerification.winner.subject,
            object: r.winnerVerification.winner.object, clauseType: r.winnerVerification.winner.clauseType,
            order: r.winnerVerification.winner.order, polarity: r.winnerVerification.winner.polarity }
        : null,
    };
  });

  // Honesty guards. (a) Partition: clause tokens must be exactly the
  // input tokens in order — coverage over a subset must never read
  // as coverage of the sentence. (b) A DIS/TIE clause with no reading
  // surface proves nothing composable: it counts as unresolved here
  // (its beam status is preserved on the clause) instead of being
  // silently dropped from the composed reading at full coverage.
  // (c) Empty input composes nothing: HALT_GROWTH, never a vacuous
  // COMPOSED_DISAMBIGUATED.
  const flat = clauses.flatMap((c) => c.tokens);
  const partitionOk =
    flat.length === inputTokens.length &&
    flat.every((t, i) => t === inputTokens[i]) &&
    clauses.every((c, i) =>
      c.startToken === clauses.slice(0, i).reduce((a, x) => a + x.tokens.length, 0));
  const proven = clauses.filter((c) => c.status === 'DISAMBIGUATED' && c.reading);
  const tied = clauses.filter((c) => c.status === 'AMBIGUOUS_TIE' && c.reading);
  const unresolved = clauses.filter(
    (c) => c.status === 'HALT' || !c.reading,
  );
  const totalTokens = inputTokens.length || 1;
  const disTokens = proven.reduce((a, c) => a + c.tokens.length, 0);
  const resolvedTokens = disTokens + tied.reduce((a, c) => a + c.tokens.length, 0);

  const status: ClauseCompositionStatus =
    clauses.length === 0
      ? 'HALT_GROWTH'
      : !partitionOk || unresolved.length > 0
        ? proven.length + tied.length > 0
          ? 'PARTIAL_PROOF'
          : 'HALT_GROWTH'
        : tied.length === 0
          ? 'COMPOSED_DISAMBIGUATED'
          : 'COMPOSED_TIE';

  const composedReading = clauses
    .map((c) =>
      c.status === 'DISAMBIGUATED' && c.reading
        ? c.reading
        : c.status === 'AMBIGUOUS_TIE' && c.reading
          ? `{${c.reading}}`
          : `[${c.growth ?? c.text}]`,
    )
    .join(' ');

  return {
    status,
    wholeSentenceVerified: false,
    originalInput: sentence,
    clauses,
    composedReading,
    provenClauses: proven.length,
    tiedClauses: tied.length,
    unresolvedClauses: unresolved.map((c) => c.text),
    tokenCoverageDis: Math.min(1, disTokens / totalTokens),
    tokenCoverageResolved: Math.min(1, resolvedTokens / totalTokens),
    partitionOk,
    latencyMs: performance.now() - t0,
  };
}
