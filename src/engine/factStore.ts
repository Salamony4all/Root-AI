import { CaseMarkingType, Gender } from './lexicon';
import { PipelineRunResult } from './proof';
import { stripDiacritics } from './unzipper';
import { ClausePolarity, ClauseType, WordOrder } from './verifier';

export interface WebSotProvenance {
  sourceUrl: string;
  sourceHost: string;
  title: string;
  fetchedAt: string;
  sourceSha256: string;
}

export interface VerifiedFact {
  id: string;
  clauseType?: ClauseType;
  polarity?: ClausePolarity;
  verbRoot: string;
  verbSurface: string;
  verbPattern: string;
  subject: string;
  subjectRoot: string;
  subjectPattern: string;
  subjectGender: Gender;
  subjectDefinite: boolean;
  subjectCaseType: CaseMarkingType;
  object: string;
  objectRoot: string;
  objectPattern: string;
  objectGender: Gender;
  objectDefinite: boolean;
  objectCaseType: CaseMarkingType;
  order: WordOrder;
  sentence: string;
  proofHash: string;
  committedAt: number;
  webSotSource?: WebSotProvenance;
}

export interface CommitResult {
  committed: boolean;
  duplicate?: boolean;
  contradiction?: boolean;
  conflictingFact?: VerifiedFact;
  reason?: string;
  fact?: VerifiedFact;
}

function normalizeSlotKey(surface: string): string {
  return stripDiacritics(surface).replace(/^ال/, '');
}

/**
 * 100% deterministic in-memory Verified Fact Store.
 * Only sentences that passed verifier.ts with a valid 64-hex SHA-256 proof certificate
 * can be committed. Rejected/HALTed parses and polarity contradictions (P vs NOT(P))
 * are strictly blocked.
 */
export class VerifiedFactStore {
  private facts: VerifiedFact[] = [];
  private seq = 1;

  /**
   * Attempts to commit a verified pipeline run into the Fact Store.
   * Rejects any HALTed, unsigned, duplicate, or polarity-contradicting result.
   */
  commit(run: PipelineRunResult, webSotSource?: WebSotProvenance): CommitResult {
    const { verification, certificate } = run;

    if (verification.status !== 'VERIFIED' || !verification.winner) {
      return {
        committed: false,
        reason: 'HALTED_OR_UNVERIFIED: Rejected/HALTed sentences can never enter the Fact Store.',
      };
    }

    if (!certificate || !/^[0-9a-f]{64}$/.test(certificate.sha256)) {
      return {
        committed: false,
        reason: 'MISSING_PROOF_HASH: A valid 64-hex SHA-256 proof certificate is required.',
      };
    }

    const existing = this.facts.find((f) => f.proofHash === certificate.sha256);
    if (existing) {
      return {
        committed: false,
        duplicate: true,
        reason: 'Fact with identical SHA-256 proof hash is already committed.',
        fact: existing,
      };
    }

    const winner = verification.winner;
    const incomingPolarity: ClausePolarity = winner.polarity ?? 'POSITIVE';
    const incomingSubjKey = normalizeSlotKey(winner.subject.surface);
    const incomingObjKey = normalizeSlotKey(winner.object.surface);

    // Negation Contradiction Guard: block committing NOT(P) if P is verified, or P if NOT(P) is verified!
    const conflict = this.facts.find((f) => {
      const existingPolarity: ClausePolarity = f.polarity ?? 'POSITIVE';
      return (
        existingPolarity !== incomingPolarity &&
        f.verbRoot === winner.verb.root &&
        normalizeSlotKey(f.subject) === incomingSubjKey &&
        normalizeSlotKey(f.object) === incomingObjKey
      );
    });

    if (conflict) {
      return {
        committed: false,
        contradiction: true,
        conflictingFact: conflict,
        reason: `CONTRADICTION HALT: Verified ${
          incomingPolarity === 'NEGATIVE' ? 'negation' : 'positive fact'
        } "${verification.sentence}" directly contradicts committed ${
          (conflict.polarity ?? 'POSITIVE') === 'NEGATIVE' ? 'negation' : 'fact'
        } ${conflict.id} ("${conflict.sentence}", SHA-256 ${conflict.proofHash.slice(0, 12)}…).`,
      };
    }

    const fact: VerifiedFact = {
      id: `F${this.seq++}`,
      clauseType: winner.clauseType,
      polarity: incomingPolarity,
      verbRoot: winner.verb.root,
      verbSurface: winner.verb.surface,
      verbPattern: winner.verb.pattern,
      subject: winner.subject.surface,
      subjectRoot: winner.subject.root,
      subjectPattern: winner.subject.pattern,
      subjectGender: winner.subject.gender,
      subjectDefinite: winner.subject.definite,
      subjectCaseType: winner.subject.case_type,
      object: winner.object.surface,
      objectRoot: winner.object.root,
      objectPattern: winner.object.pattern,
      objectGender: winner.object.gender,
      objectDefinite: winner.object.definite,
      objectCaseType: winner.object.case_type,
      order: winner.order,
      sentence: verification.sentence,
      proofHash: certificate.sha256,
      committedAt: Date.now(),
      ...(webSotSource ? { webSotSource } : {}),
    };

    this.facts = [...this.facts, fact];
    return {
      committed: true,
      fact,
    };
  }

  getAll(): VerifiedFact[] {
    return [...this.facts];
  }

  hasProofHash(proofHash: string): boolean {
    return this.facts.some((f) => f.proofHash === proofHash);
  }

  get size(): number {
    return this.facts.length;
  }

  hydrate(savedFacts: VerifiedFact[]): void {
    const valid = (savedFacts ?? []).filter(
      (f) => f && typeof f.proofHash === 'string' && /^[0-9a-f]{64}$/i.test(f.proofHash)
    );
    this.facts = [...valid];
    this.seq = valid.length + 1;
  }

  clear(): void {
    this.facts = [];
    this.seq = 1;
  }
}
