import { computeCorpusSignature, LexiconCorpus } from './lexicon';
import { CandidateTuple } from './unzipper';
import { EvaluatedParse, VerificationResult, verifySentence, WordOrder } from './verifier';

export interface CanonicalNode {
  case: string;
  case_type: string;
  definite: boolean;
  gender: string;
  pattern: string;
  pos: string;
  root: string;
  surface: string;
}

export interface CanonicalProofPayload {
  cost: number;
  object: CanonicalNode;
  order: WordOrder;
  polarity?: 'NEGATIVE';
  semiring: 'tropical(min,+)';
  sentence: string;
  subject: CanonicalNode;
  verb: CanonicalNode;
}

export interface ProofCertificate {
  canonicalJson: string;
  sha256: string;
  payload: CanonicalProofPayload;
}

export interface PipelineRunResult {
  verification: VerificationResult;
  certificate: ProofCertificate | null;
  cacheHit: boolean;
  executionMs: number;
  cacheSignature: string;
}

/**
 * Recursively serializes any JSON-compatible value into canonical sorted-key UTF-8 JSON
 * with zero extra whitespace and ensure_ascii=false (preserving literal Arabic Unicode).
 */
export function canonicalStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalStringify(item)).join(',')}]`;
  }
  const record = value as Record<string, unknown>;
  const sortedKeys = Object.keys(record).sort();
  const entries = sortedKeys
    .filter((k) => record[k] !== undefined)
    .map((k) => `${JSON.stringify(k)}:${canonicalStringify(record[k])}`);
  return `{${entries.join(',')}}`;
}

function toCanonicalNode(c: CandidateTuple): CanonicalNode {
  return {
    case: c.case,
    case_type: c.case_type,
    definite: c.definite,
    gender: c.gender,
    pattern: c.pattern,
    pos: c.pos,
    root: c.root,
    surface: c.surface,
  };
}

export function buildCanonicalPayload(
  sentence: string,
  winner: EvaluatedParse
): CanonicalProofPayload {
  return {
    cost: winner.cost,
    object: toCanonicalNode(winner.object),
    order: winner.order,
    ...(winner.polarity === 'NEGATIVE' ? { polarity: 'NEGATIVE' as const } : {}),
    semiring: 'tropical(min,+)',
    sentence,
    subject: toCanonicalNode(winner.subject),
    verb: toCanonicalNode(winner.verb),
  };
}

/**
 * Computes a lowercase hex SHA-256 digest using the native Web Crypto API.
 */
export async function sha256Hex(utf8Text: string): Promise<string> {
  const bytes = new TextEncoder().encode(utf8Text);
  const digestBuffer = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  const hashBytes = new Uint8Array(digestBuffer);
  return Array.from(hashBytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Seals a winning parse into a deterministic canonical JSON + SHA-256 proof certificate.
 */
export async function sealWinningParse(
  sentence: string,
  winner: EvaluatedParse
): Promise<ProofCertificate> {
  const payload = buildCanonicalPayload(sentence, winner);
  const canonicalJson = canonicalStringify(payload);
  const sha256 = await sha256Hex(canonicalJson);
  return {
    canonicalJson,
    sha256,
    payload,
  };
}

/**
 * In-memory deterministic cache keyed by (corpusSignature :: normalizedSentence).
 * Repeated verification runs return in 0ms with cacheHit = true.
 */
export class ProofCache {
  private readonly store = new Map<
    string,
    { verification: VerificationResult; certificate: ProofCertificate | null }
  >();

  makeKey(sentence: string, corpus: LexiconCorpus): string {
    const normalized = sentence.trim().replace(/\s+/g, ' ');
    return `${computeCorpusSignature(corpus)}::${normalized}`;
  }

  get(key: string) {
    return this.store.get(key);
  }

  set(
    key: string,
    value: { verification: VerificationResult; certificate: ProofCertificate | null }
  ) {
    this.store.set(key, value);
  }

  clear() {
    this.store.clear();
  }

  get size(): number {
    return this.store.size;
  }
}

export const defaultProofCache = new ProofCache();

/**
 * Executes the full deterministic pipeline with in-memory memoization:
 * Unzipper -> Guarded Verifier -> Tropical Scorer -> Canonical SHA-256 Sealer.
 */
export async function runVerificationPipeline(
  sentence: string,
  corpus: LexiconCorpus,
  cache: ProofCache = defaultProofCache
): Promise<PipelineRunResult> {
  const cacheSignature = cache.makeKey(sentence, corpus);
  const cached = cache.get(cacheSignature);

  if (cached) {
    return {
      verification: cached.verification,
      certificate: cached.certificate,
      cacheHit: true,
      executionMs: 0,
      cacheSignature,
    };
  }

  const start = performance.now();
  const verification = verifySentence(sentence, corpus);
  // Integrity guard: never commit a vocalization with a malformed definite article
  // (اُلْ/أِلْ instead of الْ), whatever path produced it.
  if (/[أا]ُلْ|[أا]ِلْ/.test(verification.sentence ?? '')) {
    verification.status = 'HALT';
    verification.haltReason = 'malformed definite-article vocalization (اُلْ/أِلْ)';
  }
  let certificate: ProofCertificate | null = null;

  if (verification.status === 'VERIFIED' && verification.winner) {
    certificate = await sealWinningParse(verification.sentence, verification.winner);
    // Cache solved canonical parses in memory so repeated runs hit the cache in 0ms
    cache.set(cacheSignature, { verification, certificate });
  }

  const elapsed = Math.max(0.01, Number((performance.now() - start).toFixed(2)));

  return {
    verification,
    certificate,
    cacheHit: false,
    executionMs: elapsed,
    cacheSignature,
  };
}
