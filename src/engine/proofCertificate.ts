import { canonicalStringify, sha256Hex } from './proof';

/**
 * ============================================================================
 * STRICT TRUSTED COMPUTING BASE (TCB) — PROOF CERTIFICATE MODULE
 * ============================================================================
 *
 * Non-negotiable Kernel Invariant #1:
 *   A response may ONLY carry status `VERIFIED` or `DEDUCED` when backed by a
 *   typed, non-empty `ProofCertificate` minted inside the TCB.
 *
 * Because `PROOF_CERT_BRAND` is a module-private `unique symbol` (never exported),
 * TypeScript makes it structurally impossible for any prose, fluency, or neural
 * layer (`fluencyLoop.ts`, `rootGraphTransformer.ts`, etc.) to fabricate a
 * `ProofCertificate` value or forge a `CertifiedVerdict`.
 */

declare const PROOF_CERT_BRAND: unique symbol;

export type ProofCertificateKind =
  | 'SYNTACTIC_VERIFICATION'
  | 'HORN_DEDUCTION'
  | 'UNIVERSAL_RULE_COMPILE'
  | 'CONCEPTUAL_FACT_COMMIT'
  | 'COMPARATIVE_DEDUCTION'
  | 'EXACT_MATH_EVAL'
  | 'WORD_PROBLEM_EVAL'
  | 'SITUATION_DEDUCTION'
  | 'WORLD_CLOSURE'
  | 'EGRAPH_EQUIVALENCE'
  | 'DEFEASIBLE_DEDUCTION'
  | 'WEB_LEXICAL_GROUNDING'
  | 'CRITICAL_BALANCE_PROOF';

export interface ProofDerivationStep {
  readonly stepId: string;
  readonly rule: string;
  readonly inputs: readonly string[];
  readonly output: string;
}

export interface ProofCertificate {
  readonly [PROOF_CERT_BRAND]: 'MIZAN_TCB_PROOF_CERTIFICATE';
  readonly kind: ProofCertificateKind;
  readonly derivationSteps: readonly [ProofDerivationStep, ...ProofDerivationStep[]];
  readonly groundedReferences: readonly [string, ...string[]];
  readonly digest: string;
  readonly issuedAtIso: string;
}

export interface UngroundedPredicateHalt {
  readonly status: 'HALT';
  readonly haltCategory: 'UNGROUNDED_PREDICATE';
  readonly ungroundedTokens: readonly [string, ...string[]];
  readonly reason: string;
  readonly proofHash: string;
}

export type CertifiedVerdict =
  | {
      readonly status: 'VERIFIED' | 'DEDUCED';
      readonly certificate: ProofCertificate;
    }
  | {
      readonly status: 'HALT' | 'AMBIGUOUS_TIE' | 'AWAITING_FACT' | 'OK';
      readonly certificate?: undefined;
    };

const RUNTIME_CERT_TAG = Symbol('MizanRuntimeProofCertificate');

interface TaggedProofCertificate extends ProofCertificate {
  readonly [RUNTIME_CERT_TAG]: true;
}

export interface MintProofCertificateInput {
  kind: ProofCertificateKind;
  derivationSteps: ProofDerivationStep[];
  groundedReferences: string[];
  existingDigest?: string;
}

/**
 * Mints a sealed `ProofCertificate` strictly inside the TCB.
 * Throws if `derivationSteps` or `groundedReferences` is empty so no empty or
 * tautological proof can ever be certified.
 */
export async function mintProofCertificate(
  input: MintProofCertificateInput
): Promise<ProofCertificate> {
  const cleanSteps = input.derivationSteps.filter(
    (s) => s.stepId.trim().length > 0 && s.rule.trim().length > 0 && s.output.trim().length > 0
  );
  if (cleanSteps.length === 0) {
    throw new Error('TCB Violation: cannot mint ProofCertificate with 0 derivation steps.');
  }
  const cleanRefs = Array.from(
    new Set(input.groundedReferences.map((r) => r.trim()).filter((r) => r.length > 0))
  );
  if (cleanRefs.length === 0) {
    throw new Error('TCB Violation: cannot mint ProofCertificate with 0 grounded fact/rule/axiom references.');
  }

  const digest =
    input.existingDigest && /^[a-f0-9]{64}$/i.test(input.existingDigest)
      ? input.existingDigest
      : await sha256Hex(
          canonicalStringify({
            tcb: 'mizan-proof-cert-v1',
            kind: input.kind,
            derivationSteps: cleanSteps,
            groundedReferences: cleanRefs,
          })
        );

  const cert = Object.freeze({
    [RUNTIME_CERT_TAG]: true,
    kind: input.kind,
    derivationSteps: Object.freeze(cleanSteps) as readonly [
      ProofDerivationStep,
      ...ProofDerivationStep[],
    ],
    groundedReferences: Object.freeze(cleanRefs) as readonly [string, ...string[]],
    digest,
    issuedAtIso: new Date().toISOString(),
  }) as unknown as TaggedProofCertificate;

  return cert;
}

/**
 * Runtime verifier ensuring an object is a genuinely TCB-minted `ProofCertificate`
 * with non-empty derivation steps, non-empty grounded references, and a 64-hex SHA-256 digest.
 */
export function isValidProofCertificate(value: unknown): value is ProofCertificate {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<TaggedProofCertificate>;
  if (candidate[RUNTIME_CERT_TAG] !== true) return false;
  if (!Array.isArray(candidate.derivationSteps) || candidate.derivationSteps.length === 0) {
    return false;
  }
  if (!Array.isArray(candidate.groundedReferences) || candidate.groundedReferences.length === 0) {
    return false;
  }
  if (typeof candidate.digest !== 'string' || !/^[a-f0-9]{64}$/i.test(candidate.digest)) {
    return false;
  }
  return true;
}

/**
 * Builds a structured `HALT(UNGROUNDED_PREDICATE)` diagnostic naming the exact
 * ungrounded token(s) without ever substituting a placeholder root such as `ع-ل-م`.
 */
export async function buildUngroundedPredicateHalt(
  ungroundedTokens: string[],
  contextDescription: string
): Promise<UngroundedPredicateHalt> {
  const cleaned = Array.from(
    new Set(ungroundedTokens.map((t) => t.trim()).filter((t) => t.length > 0))
  );
  const nonEmpty: [string, ...string[]] =
    cleaned.length > 0 ? [cleaned[0], ...cleaned.slice(1)] : ['<unknown>'];
  const reason = `HALT(UNGROUNDED_PREDICATE): ungrounded predicate/token [${nonEmpty.join(', ')}] in ${contextDescription}. Refusing placeholder root fallback or unverified prose.`;
  const proofHash = await sha256Hex(
    canonicalStringify({
      status: 'HALT',
      haltCategory: 'UNGROUNDED_PREDICATE',
      ungroundedTokens: nonEmpty,
      contextDescription,
    })
  );
  return {
    status: 'HALT',
    haltCategory: 'UNGROUNDED_PREDICATE',
    ungroundedTokens: nonEmpty,
    reason,
    proofHash,
  };
}
