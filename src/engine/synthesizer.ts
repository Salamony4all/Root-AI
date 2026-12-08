import { LexiconCorpus } from './lexicon';
import { VerifiedFact } from './factStore';
import {
  computeInferenceClosure,
  DEFAULT_HORN_RULES,
  HornRule,
  InferenceClosureResult,
  inflectEntityForCase,
} from './generalReasoner';
import { canonicalStringify, ProofCertificate, sealWinningParse, sha256Hex } from './proof';
import {
  HornTraceStep,
  MatchedDeduction,
  ReasoningResult,
  reasonOverQuestion,
} from './reasoner';
import { synthesizeWord } from './unzipper';
import { VerificationResult, verifySentence } from './verifier';

export interface DeductionProofCertificate {
  deductionHash: string;
  parentFactHashes: string[];
  answerVerificationHash: string;
  appliedRuleIds: string[];
  inferenceDepth: number;
  canonicalJson: string;
}

export interface SynthesizedAnswerItem {
  deduction: MatchedDeduction;
  /** Base facts in the Fact Store that served as premises for this answer (for NLG proof tree linearization) */
  parentFacts: VerifiedFact[];
  generatedSentence: string;
  displayAnswer: string;
  synthesizedVerb: string;
  synthesizedSubject: string;
  synthesizedObject: string;
  selfVerification: VerificationResult;
  answerCertificate: ProofCertificate;
  deductionCertificate: DeductionProofCertificate;
}

export interface QAPipelineResult {
  reasoning: ReasoningResult;
  answers: SynthesizedAnswerItem[];
  closure: InferenceClosureResult;
  trace: HornTraceStep[];
  executionMs: number;
}

/**
 * Conjugates the past verb dynamically from (verbRoot × gender-matched V pattern)
 * via the Root Unzipper so Verb-Subject gender agreement is guaranteed by construction.
 */
function conjugatePastVerb(fact: VerifiedFact, corpus: LexiconCorpus): string {
  const rootEntry = corpus.roots.find((r) => r.root === fact.verbRoot);
  if (!rootEntry) {
    return fact.verbSurface;
  }
  const preferredRole = rootEntry.verb_class === 'fa3ila' ? 'past_verb_fa3ila' : 'past_verb';
  const verbPattern =
    corpus.patterns.find(
      (p) => p.pos === 'V' && p.gender === fact.subjectGender && p.role === preferredRole
    ) ?? corpus.patterns.find((p) => p.pos === 'V' && p.gender === fact.subjectGender);

  if (!verbPattern) {
    return fact.verbSurface;
  }

  return synthesizeWord(rootEntry, verbPattern).word.normalize('NFC');
}

/**
 * Synthesizes a grammatically valid Arabic answer sentence from a deduced triple (verbal, IS_A, or IN;
 * direct or derived), verifies it back through verifier.ts, and seals a cryptographic Deduction Proof
 * Certificate citing parent fact hashes, applied Horn rule IDs, and the new SHA-256 digest.
 */
export async function synthesizeVerifiedAnswer(
  question: string,
  queryType: string,
  deduction: MatchedDeduction,
  corpus: LexiconCorpus,
  allBaseFacts: VerifiedFact[] = []
): Promise<SynthesizedAnswerItem> {
  const { fact, derivedFrom } = deduction;

  let synthesizedVerb: string;
  let synthesizedSubject: string;
  let synthesizedObject: string;
  let generatedSentence: string;

  if (fact.verbRoot === 'IS_A') {
    synthesizedVerb = 'IS_A';
    synthesizedSubject = inflectEntityForCase(
      fact.subject,
      fact.subjectRoot,
      fact.subjectPattern,
      fact.subjectDefinite,
      fact.subjectCaseType,
      'Nom',
      corpus
    );
    synthesizedObject = inflectEntityForCase(
      fact.object,
      fact.objectRoot,
      fact.objectPattern,
      fact.objectDefinite,
      fact.objectCaseType,
      'Nom',
      corpus
    );
    generatedSentence = `${synthesizedSubject} ${synthesizedObject}`;
  } else if (fact.verbRoot === 'IN') {
    synthesizedVerb = 'فِي';
    synthesizedSubject = inflectEntityForCase(
      fact.subject,
      fact.subjectRoot,
      fact.subjectPattern,
      fact.subjectDefinite,
      fact.subjectCaseType,
      'Nom',
      corpus
    );
    synthesizedObject = inflectEntityForCase(
      fact.object,
      fact.objectRoot,
      fact.objectPattern,
      fact.objectDefinite,
      fact.objectCaseType,
      'Gen',
      corpus
    );
    generatedSentence = `${synthesizedSubject} فِي ${synthesizedObject}`;
  } else if (
    fact.clauseType === 'KANA' ||
    fact.verbRoot === 'ك-و-ن' ||
    fact.verbRoot === 'ص-ي-ر' ||
    fact.verbRoot === 'ل-ي-س'
  ) {
    synthesizedVerb = fact.verbSurface;
    synthesizedSubject = inflectEntityForCase(
      fact.subject,
      fact.subjectRoot,
      fact.subjectPattern,
      fact.subjectDefinite,
      fact.subjectCaseType,
      'Nom',
      corpus
    );
    synthesizedObject = inflectEntityForCase(
      fact.object,
      fact.objectRoot,
      fact.objectPattern,
      fact.objectDefinite,
      fact.objectCaseType,
      'Acc',
      corpus
    );
    generatedSentence = `${synthesizedVerb} ${synthesizedSubject} ${synthesizedObject}`;
  } else if (fact.clauseType === 'INNA' || fact.verbRoot === 'INNA') {
    synthesizedVerb = fact.verbSurface;
    synthesizedSubject = inflectEntityForCase(
      fact.subject,
      fact.subjectRoot,
      fact.subjectPattern,
      fact.subjectDefinite,
      fact.subjectCaseType,
      'Acc',
      corpus
    );
    synthesizedObject = inflectEntityForCase(
      fact.object,
      fact.objectRoot,
      fact.objectPattern,
      fact.objectDefinite,
      fact.objectCaseType,
      'Nom',
      corpus
    );
    generatedSentence = `${synthesizedVerb} ${synthesizedSubject} ${synthesizedObject}`;
  } else {
    synthesizedVerb = conjugatePastVerb(fact, corpus);
    synthesizedSubject = inflectEntityForCase(
      fact.subject,
      fact.subjectRoot,
      fact.subjectPattern,
      fact.subjectDefinite,
      fact.subjectCaseType,
      'Nom',
      corpus
    );
    synthesizedObject = inflectEntityForCase(
      fact.object,
      fact.objectRoot,
      fact.objectPattern,
      fact.objectDefinite,
      fact.objectCaseType,
      'Acc',
      corpus
    );
    generatedSentence = `${synthesizedVerb} ${synthesizedSubject} ${synthesizedObject}`;
  }

  const displayAnswer =
    deduction.deducedRole === 'entailment'
      ? `نَعَمْ، ${generatedSentence}`
      : generatedSentence;

  // Self-verification gate: run the synthesized Arabic answer clause back through verifier.ts!
  const selfVerification = verifySentence(generatedSentence, corpus);
  if (selfVerification.status !== 'VERIFIED' || !selfVerification.winner) {
    throw new Error(
      `Synthesizer self-verification halt for "${generatedSentence}": ${selfVerification.haltReason ?? 'Unknown error'}`
    );
  }

  const answerCertificate = await sealWinningParse(
    selfVerification.sentence,
    selfVerification.winner
  );

  const parentFactHashes = derivedFrom
    ? [...derivedFrom.parentFactHashes]
    : [fact.proofHash];
  const appliedRuleIds = derivedFrom
    ? derivedFrom.appliedRuleChain && derivedFrom.appliedRuleChain.length > 0
      ? [...derivedFrom.appliedRuleChain]
      : [derivedFrom.ruleId]
    : [];
  const inferenceDepth = derivedFrom ? derivedFrom.depth : 0;

  const parentFacts: VerifiedFact[] = derivedFrom
    ? derivedFrom.parentFactIds
        .map((id) => allBaseFacts.find((bf) => bf.id === id))
        .filter((bf): bf is VerifiedFact => Boolean(bf))
    : [fact];

  const deductionPayload = {
    answerEntity: deduction.deducedEntity,
    answerRole: deduction.deducedRole,
    answerVerificationHash: answerCertificate.sha256,
    appliedRuleIds,
    derivedRoles: {
      agent: deduction.agentRole
        ? {
            derivedWord: deduction.agentRole.derivedWord,
            entity: deduction.agentRole.entitySurface,
            pattern: deduction.agentRole.pattern,
          }
        : null,
      patient: deduction.patientRole
        ? {
            derivedWord: deduction.patientRole.derivedWord,
            entity: deduction.patientRole.entitySurface,
            pattern: deduction.patientRole.pattern,
          }
        : null,
    },
    generatedCost: selfVerification.winner.cost,
    generatedOrder: selfVerification.winner.order,
    generatedSentence,
    inferenceDepth,
    parentFactHashes,
    queryType,
    question,
  };

  const canonicalJson = canonicalStringify(deductionPayload);
  const deductionHash = await sha256Hex(canonicalJson);

  return {
    deduction,
    parentFacts,
    generatedSentence,
    displayAnswer,
    synthesizedVerb,
    synthesizedSubject,
    synthesizedObject,
    selfVerification,
    answerCertificate,
    deductionCertificate: {
      deductionHash,
      parentFactHashes,
      answerVerificationHash: answerCertificate.sha256,
      appliedRuleIds,
      inferenceDepth,
      canonicalJson,
    },
  };
}

/**
 * Full End-to-End Zero-LLM General Symbolic Q&A Pipeline:
 * Forward-Chain Horn & Ontology Closure -> Parse General Arabic Query -> Unify Direct/Derived Facts ->
 * Derive فَاعِل/مَفْعُول Roles -> Synthesize Inflected Arabic Answer -> Self-Verify via verifier.ts ->
 * Seal Cryptographic Deduction Proof Chain.
 */
export async function runSymbolicQA(
  question: string,
  facts: VerifiedFact[],
  corpus: LexiconCorpus,
  rules: HornRule[] = DEFAULT_HORN_RULES
): Promise<QAPipelineResult> {
  const start = performance.now();
  const closure = await computeInferenceClosure(facts, rules, corpus);
  const reasoning = reasonOverQuestion(question, facts, corpus, closure.derivedFacts);
  const trace: HornTraceStep[] = [...reasoning.trace];

  if (reasoning.status !== 'DEDUCED' || !reasoning.parsedQuestion) {
    const elapsed = Math.max(0.01, Number((performance.now() - start).toFixed(2)));
    return {
      reasoning,
      answers: [],
      closure,
      trace,
      executionMs: elapsed,
    };
  }

  const answers: SynthesizedAnswerItem[] = [];
  for (const match of reasoning.matches) {
    const item = await synthesizeVerifiedAnswer(
      reasoning.parsedQuestion.normalized,
      reasoning.parsedQuestion.queryType,
      match,
      corpus,
      facts
    );
    answers.push(item);
  }

  const primary = answers[0];
  trace.push({
    step: 4,
    rule: 'H4 · Morphological Answer Synthesis',
    detail:
      primary.deduction.fact.verbRoot === 'IS_A'
        ? `Synthesized nominal IS-A clause ${primary.synthesizedSubject} (Nom) + ${primary.synthesizedObject} (Nom) → "${primary.displayAnswer}".`
        : primary.deduction.fact.verbRoot === 'IN'
          ? `Synthesized spatial IN clause ${primary.synthesizedSubject} (Nom) + فِي + ${primary.synthesizedObject} (Gen) → "${primary.displayAnswer}".`
          : `Conjugated ${primary.synthesizedVerb} (${primary.deduction.fact.subjectGender} agreement) + ${primary.synthesizedSubject} (Nom) + ${primary.synthesizedObject} (Acc) → "${primary.displayAnswer}".`,
    passed: true,
  });

  trace.push({
    step: 5,
    rule: 'H5 · Verifier Self-Check Gate',
    detail: `Re-verified "${primary.generatedSentence}" through verifier.ts → ${primary.selfVerification.status} (${primary.selfVerification.winner?.order}, cost ${primary.selfVerification.winner?.cost}).`,
    passed: primary.selfVerification.status === 'VERIFIED',
  });

  trace.push({
    step: 6,
    rule: 'H6 · Cryptographic Deduction Seal',
    detail: `Sealed Deduction SHA-256 ${primary.deductionCertificate.deductionHash.slice(0, 16)}… citing parent fact ${primary.deductionCertificate.parentFactHashes[0].slice(0, 16)}…${primary.deductionCertificate.appliedRuleIds.length > 0 ? ` via ${primary.deductionCertificate.appliedRuleIds.join(', ')}` : ''}.`,
    passed: true,
  });

  const elapsed = Math.max(0.01, Number((performance.now() - start).toFixed(2)));

  return {
    reasoning,
    answers,
    closure,
    trace,
    executionMs: elapsed,
  };
}
