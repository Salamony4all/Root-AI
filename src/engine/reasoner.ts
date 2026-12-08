import { LexiconCorpus } from './lexicon';
import { CandidateTuple, stripDiacritics, synthesizeWord, unzipWord } from './unzipper';
import { VerifiedFact } from './factStore';
import { DerivedFact, HornRule, normalizeEntityKey } from './generalReasoner';
import { buildFormalNotation, RuleCompileResult, validateAndSealRule } from './ruleCompiler';
import { verifySentence } from './verifier';

export type QuestionType =
  | 'WHO_SUBJECT'
  | 'WHAT_OBJECT'
  | 'VERB_QUERY'
  | 'BOOLEAN_ENTAILMENT'
  | 'ROLE_AGENT'
  | 'ROLE_PATIENT'
  | 'WHERE_LOCATION';

export interface ParsedWhQuestion {
  raw: string;
  normalized: string;
  interrogative: string;
  queryType: QuestionType;
  verbSurface: string;
  verbRoot: string;
  verbCandidate: CandidateTuple | null;
  anchorSurface: string | null;
  anchorCandidates: CandidateTuple[];
  /** Present for BOOLEAN_ENTAILMENT (هَلْ <clause>؟) */
  booleanSubject?: string;
  booleanObject?: string;
  /** Present for ROLE_AGENT / ROLE_PATIENT (e.g. الضَّارِبُ / المَضْرُوبُ) */
  roleTokenSurface?: string;
  rolePattern?: string;
}

export interface DerivedMorphRole {
  roleLabel: 'Agent (فَاعِل)' | 'Patient (مَفْعُول)';
  pattern: string;
  derivedWord: string;
  entitySurface: string;
  root: string;
  meaning: string;
}

export interface HornTraceStep {
  step: number;
  rule: string;
  detail: string;
  passed: boolean;
}

export interface MatchedDeduction {
  fact: VerifiedFact;
  /** If deduced via forward-chaining Horn rules rather than direct fact lookup */
  derivedFrom?: DerivedFact;
  deducedEntity: string;
  deducedRole: 'subject' | 'object' | 'entailment' | 'location';
  agentRole: DerivedMorphRole | null;
  patientRole: DerivedMorphRole | null;
}

export interface ReasoningResult {
  status: 'DEDUCED' | 'UNKNOWN' | 'INVALID_QUERY';
  message: string;
  parsedQuestion: ParsedWhQuestion | null;
  matches: MatchedDeduction[];
  trace: HornTraceStep[];
}

export interface PresetQuestion {
  id: string;
  arabic: string;
  label: string;
}

export interface InductiveRuleExample {
  subject: string;
  object: string;
  premiseFactId: string;
  consequentFactId: string;
  premiseSentence: string;
  consequentSentence: string;
}

export interface DiscoveredRuleCandidate {
  id: string;
  premiseRoot: string;
  consequentRoot: string;
  support: number;
  totalPremiseInstances: number;
  confidence: number;
  examples: InductiveRuleExample[];
  formalNotation: string;
  arabicConditional: string;
  gatekeeper: RuleCompileResult;
}

export const PRESET_QUESTIONS: PresetQuestion[] = [
  {
    id: 'q-who-struck-musa',
    arabic: 'مَنْ ضَرَبَ مُوسَى؟',
    label: 'Who struck Musa? (Direct Subject)',
  },
  {
    id: 'q-what-student-wrote',
    arabic: 'مَاذَا كَتَبَ الطَّالِبُ؟',
    label: 'What did the student write? (Direct Object)',
  },
  {
    id: 'q-entails-knowledge',
    arabic: 'هَلْ عَلِمَ الطَّالِبُ الدَّرْسَ؟',
    label: 'Does student know lesson? (Horn R1)',
  },
  {
    id: 'q-who-knows-lesson',
    arabic: 'مَنْ عَلِمَ الدَّرْسَ؟',
    label: 'Who knows the lesson? (Multi-Hop Wh)',
  },
  {
    id: 'q-is-musa-human',
    arabic: 'هَلْ مُوسَى إِنْسَانٌ؟',
    label: 'Is Musa a human? (IS-A Inheritance)',
  },
  {
    id: 'q-where-is-musa',
    arabic: 'أَيْنَ مُوسَى؟',
    label: 'Where is Musa? (Spatial IN Closure)',
  },
  {
    id: 'q-role-striker',
    arabic: 'مَنْ الضَّارِبُ؟',
    label: 'Who is the striker? (فَاعِل Role)',
  },
  {
    id: 'q-role-struck',
    arabic: 'مَنْ المَضْرُوبُ؟',
    label: 'Who is the struck? (مَفْعُول Role)',
  },
];

const WHO_PARTICLES = new Set(['من']);
const WHAT_PARTICLES = new Set(['ماذا']);
const BOOL_PARTICLES = new Set(['هل']);
const WHERE_PARTICLES = new Set(['اين']);

function cleanQuestionPunctuation(input: string): string {
  return input
    .trim()
    .replace(/[؟?!.,،؛]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeAlif(input: string): string {
  return stripDiacritics(input).replace(/[إأآٱ]/g, 'ا');
}

/**
 * Checks whether a question anchor token refers to a fact's subject or object entity.
 */
function entityMatchesFactSlot(
  anchorSurface: string,
  anchorCandidates: CandidateTuple[],
  factSurface: string,
  factRoot: string,
  factPattern: string,
  factDefinite: boolean
): boolean {
  if (normalizeEntityKey(anchorSurface) === normalizeEntityKey(factSurface)) {
    return true;
  }

  if (factRoot !== 'NON-DERIVED') {
    for (const c of anchorCandidates) {
      if (
        c.pos === 'N' &&
        c.root === factRoot &&
        c.pattern === factPattern &&
        c.definite === factDefinite
      ) {
        return true;
      }
    }
  }

  return false;
}

/**
 * Adapts a forward-chained DerivedFact into a VerifiedFact-compatible record
 * so role deduction and Arabic answer synthesis work uniformly over direct & inferred facts.
 */
function derivedToFactRecord(d: DerivedFact): VerifiedFact {
  const clauseType =
    d.clauseType ?? (d.verbRoot === 'IS_A' ? 'IS_A' : d.verbRoot === 'IN' ? 'IN' : 'VERBAL');
  const order =
    clauseType === 'IS_A'
      ? 'NOMINAL_IS_A'
      : clauseType === 'IN'
        ? 'PREP_IN'
        : 'VSO';

  return {
    id: d.id,
    clauseType,
    polarity: 'POSITIVE',
    verbRoot: d.verbRoot,
    verbSurface: d.verbSurface,
    verbPattern:
      clauseType === 'IS_A'
        ? 'COPULA'
        : clauseType === 'IN'
          ? 'PREP'
          : d.subjectGender === 'F'
            ? 'فَعَلَتْ'
            : 'فَعَلَ',
    subject: d.subject,
    subjectRoot: d.subjectRoot,
    subjectPattern: d.subjectPattern,
    subjectGender: d.subjectGender,
    subjectDefinite: d.subjectDefinite,
    subjectCaseType: d.subjectCaseType,
    object: d.object,
    objectRoot: d.objectRoot,
    objectPattern: d.objectPattern,
    objectGender: d.objectGender,
    objectDefinite: d.objectDefinite,
    objectCaseType: d.objectCaseType,
    order,
    sentence: d.sentence,
    proofHash: d.derivationHash,
    committedAt: 0,
  };
}

/**
 * Deterministically derives Agent (فَاعِل) and Patient (مَفْعُول) morphological forms
 * from any verified or derived verbal fact triple using the active lexicon's Root Unzipper.
 */
export function deriveMorphologicalRoles(
  fact: VerifiedFact,
  corpus: LexiconCorpus
): { agentRole: DerivedMorphRole | null; patientRole: DerivedMorphRole | null } {
  if (fact.verbRoot === 'IS_A' || fact.verbRoot === 'IN') {
    return { agentRole: null, patientRole: null };
  }

  const rootEntry = corpus.roots.find((r) => r.root === fact.verbRoot);
  if (!rootEntry) {
    return { agentRole: null, patientRole: null };
  }

  const doerPattern = corpus.patterns.find(
    (p) => p.role === 'doer' || p.pattern === 'فَاعِل'
  );
  const patientPattern = corpus.patterns.find(
    (p) => p.role === 'patient' || p.pattern === 'مَفْعُول'
  );

  const agentRole: DerivedMorphRole | null = doerPattern
    ? (() => {
        const synth = synthesizeWord(rootEntry, doerPattern);
        return {
          roleLabel: 'Agent (فَاعِل)',
          pattern: doerPattern.pattern,
          derivedWord: synth.word,
          entitySurface: fact.subject,
          root: rootEntry.root,
          meaning: synth.structural_meaning,
        };
      })()
    : null;

  const patientRole: DerivedMorphRole | null = patientPattern
    ? (() => {
        const synth = synthesizeWord(rootEntry, patientPattern);
        return {
          roleLabel: 'Patient (مَفْعُول)',
          pattern: patientPattern.pattern,
          derivedWord: synth.word,
          entitySurface: fact.object,
          root: rootEntry.root,
          meaning: synth.structural_meaning,
        };
      })()
    : null;

  return { agentRole, patientRole };
}

interface SearchCandidate {
  fact: VerifiedFact;
  derivedFrom?: DerivedFact;
}

/**
 * Parses an Arabic logical question (Wh-query, Boolean هَلْ entailment for verbal/IS-A/IN,
 * Spatial أَيْنَ query, or فَاعِل/مَفْعُول role query) and executes deterministic Horn-Clause
 * unification over both direct verified facts and forward-chained derived facts.
 */
export function reasonOverQuestion(
  rawQuestion: string,
  facts: VerifiedFact[],
  corpus: LexiconCorpus,
  derivedFacts: DerivedFact[] = []
): ReasoningResult {
  const trace: HornTraceStep[] = [];
  const normalized = cleanQuestionPunctuation(rawQuestion);

  if (!normalized) {
    return {
      status: 'INVALID_QUERY',
      message:
        'Enter an Arabic query (e.g. مَنْ ضَرَبَ مُوسَى؟, هَلْ مُوسَى إِنْسَانٌ؟, or أَيْنَ مُوسَى؟).',
      parsedQuestion: null,
      matches: [],
      trace: [
        {
          step: 1,
          rule: 'H1 · Query Tokenizer',
          detail: 'Empty question string.',
          passed: false,
        },
      ],
    };
  }

  const tokens = normalized.split(' ').filter((t) => t.length > 0);
  const whToken = tokens[0];
  const strippedWh = normalizeAlif(whToken);
  const isWho = WHO_PARTICLES.has(strippedWh);
  const isWhat = WHAT_PARTICLES.has(strippedWh);
  const isBool = BOOL_PARTICLES.has(strippedWh);
  const isWhere = WHERE_PARTICLES.has(strippedWh);

  if (!isWho && !isWhat && !isBool && !isWhere) {
    trace.push({
      step: 1,
      rule: 'H1 · Interrogative Guard',
      detail: `Token "${whToken}" is not a supported Arabic interrogative (expected مَنْ, مَاذَا, هَلْ, or أَيْنَ).`,
      passed: false,
    });
    return {
      status: 'INVALID_QUERY',
      message: `Unsupported interrogative "${whToken}". Begin questions with مَنْ (Who), مَاذَا (What), أَيْنَ (Where), or هَلْ (Boolean entailment).`,
      parsedQuestion: null,
      matches: [],
      trace,
    };
  }

  const positiveFacts = facts.filter((f) => (f.polarity ?? 'POSITIVE') === 'POSITIVE');
  const negativeFacts = facts.filter((f) => f.polarity === 'NEGATIVE');

  // Helper to search direct verified positive facts first, then forward-chained derived facts
  const unifyAcrossMemory = (
    predicate: (f: VerifiedFact) => boolean,
    includeBoth = false
  ): { hits: SearchCandidate[]; usedInference: boolean } => {
    const directHits: SearchCandidate[] = positiveFacts
      .filter(predicate)
      .map((fact) => ({ fact }));
    const derivedHits: SearchCandidate[] = derivedFacts
      .map((d) => ({ fact: derivedToFactRecord(d), derivedFrom: d }))
      .filter((entry) => predicate(entry.fact));

    if (includeBoth) {
      const combined = [...directHits, ...derivedHits];
      return {
        hits: combined,
        usedInference: derivedHits.length > 0,
      };
    }

    if (directHits.length > 0) {
      return { hits: directHits, usedInference: false };
    }
    return { hits: derivedHits, usedInference: derivedHits.length > 0 };
  };

  // CASE 0: Spatial Location Query (أَيْنَ <Entity>؟)
  if (isWhere) {
    if (tokens.length !== 2) {
      trace.push({
        step: 1,
        rule: 'H1 · Spatial Query Arity',
        detail: `Spatial query "أَيْنَ <entity>؟" requires 2 tokens, received ${tokens.length}.`,
        passed: false,
      });
      return {
        status: 'INVALID_QUERY',
        message: `Spatial location query requires "أَيْنَ <entity>؟" (2 tokens), got ${tokens.length}.`,
        parsedQuestion: null,
        matches: [],
        trace,
      };
    }

    const entityToken = tokens[1];
    const entityCands = unzipWord(entityToken, corpus).candidates.filter((c) => c.pos === 'N');
    if (entityCands.length === 0) {
      trace.push({
        step: 1,
        rule: 'H1 · Entity Unzipping',
        detail: `Entity token "${entityToken}" yielded 0 nominal (POS=N) candidates in active lexicon.`,
        passed: false,
      });
      return {
        status: 'INVALID_QUERY',
        message: `Could not unzip nominal entity "${entityToken}" in the active lexicon.`,
        parsedQuestion: null,
        matches: [],
        trace,
      };
    }

    const parsedQuestion: ParsedWhQuestion = {
      raw: rawQuestion.trim(),
      normalized,
      interrogative: whToken,
      queryType: 'WHERE_LOCATION',
      verbSurface: 'فِي',
      verbRoot: 'IN',
      verbCandidate: null,
      anchorSurface: entityToken,
      anchorCandidates: entityCands,
    };

    trace.push({
      step: 1,
      rule: 'H1 · Spatial Location Decomposition',
      detail: `Interrogative "${whToken}" (Where → IN) + Subject "${entityToken}" → query IN(subject="${entityToken}", location=?Loc).`,
      passed: true,
    });

    const { hits, usedInference } = unifyAcrossMemory(
      (f) =>
        f.verbRoot === 'IN' &&
        entityMatchesFactSlot(
          entityToken,
          entityCands,
          f.subject,
          f.subjectRoot,
          f.subjectPattern,
          f.subjectDefinite
        ),
      true
    );

    if (hits.length === 0) {
      trace.push({
        step: 2,
        rule: 'H2 · Spatial Closure Unification',
        detail: `Scanned ${positiveFacts.length} direct + ${derivedFacts.length} derived facts for IN("${entityToken}", ?Loc) → 0 matches. Closed-world halt.`,
        passed: false,
      });
      return {
        status: 'UNKNOWN',
        message: 'UNKNOWN (No verified fact in memory)',
        parsedQuestion,
        matches: [],
        trace,
      };
    }

    const matchedSummary = hits
      .map((h) =>
        h.derivedFrom
          ? `${h.fact.object} (${h.fact.id} via ${h.derivedFrom.ruleId})`
          : `${h.fact.object} (${h.fact.id} direct)`
      )
      .join(', ');

    trace.push({
      step: 2,
      rule: usedInference ? 'H2 · Spatial Transitive Closure' : 'H2 · Direct Spatial Lookup',
      detail: `Unified IN("${entityToken}", ?Loc) → ${hits.length} verified ${hits.length === 1 ? 'location' : 'locations'}: ${matchedSummary}.`,
      passed: true,
    });

    const matches: MatchedDeduction[] = hits.map((h) => ({
      fact: h.fact,
      derivedFrom: h.derivedFrom,
      deducedEntity: h.fact.object,
      deducedRole: 'location',
      agentRole: null,
      patientRole: null,
    }));

    trace.push({
      step: 3,
      rule: 'H3 · Spatial Containment Attribution',
      detail: `Resolved spatial containment chain for ${entityToken}: ${matches.map((m) => m.fact.sentence).join(' · ')}.`,
      passed: true,
    });

    return {
      status: 'DEDUCED',
      message: usedInference
        ? `Deduced ${hits.length} verified ${hits.length === 1 ? 'location' : 'locations'} including transitive spatial closure.`
        : `Deduced ${hits.length} verified ${hits.length === 1 ? 'location' : 'locations'} directly from the Fact Store.`,
      parsedQuestion,
      matches,
      trace,
    };
  }

  // CASE A: Boolean Entailment Query (هَلْ <IS_A 2-word>؟ | هَلْ <IN 3-word>؟ | هَلْ <V S O>؟)
  if (isBool) {
    if (tokens.length < 3 || tokens.length > 4) {
      trace.push({
        step: 1,
        rule: 'H1 · Boolean Entailment Arity',
        detail: `Boolean query "هَلْ <clause>؟" requires 3 tokens (IS-A) or 4 tokens (VSO/IN), received ${tokens.length}.`,
        passed: false,
      });
      return {
        status: 'INVALID_QUERY',
        message: `Boolean entailment requires "هَلْ <S> <Pred>؟" (3 tokens) or "هَلْ <V/IN clause>؟" (4 tokens), got ${tokens.length}.`,
        parsedQuestion: null,
        matches: [],
        trace,
      };
    }

    const embeddedClause = tokens.slice(1).join(' ');
    const clauseVerification = verifySentence(embeddedClause, corpus);

    if (clauseVerification.status !== 'VERIFIED' || !clauseVerification.winner) {
      trace.push({
        step: 1,
        rule: 'H1 · Embedded Clause Verification',
        detail: `Embedded clause "${embeddedClause}" failed verifier.ts: ${clauseVerification.haltReason ?? 'HALT'}.`,
        passed: false,
      });
      return {
        status: 'INVALID_QUERY',
        message: `Embedded clause "${embeddedClause}" is ungrammatical or out-of-vocabulary: ${clauseVerification.haltReason ?? 'HALT'}.`,
        parsedQuestion: null,
        matches: [],
        trace,
      };
    }

    const w = clauseVerification.winner;
    const parsedQuestion: ParsedWhQuestion = {
      raw: rawQuestion.trim(),
      normalized,
      interrogative: whToken,
      queryType: 'BOOLEAN_ENTAILMENT',
      verbSurface: w.verb.surface,
      verbRoot: w.verb.root,
      verbCandidate: w.verb,
      anchorSurface: w.object.surface,
      anchorCandidates: [w.object],
      booleanSubject: w.subject.surface,
      booleanObject: w.object.surface,
    };

    trace.push({
      step: 1,
      rule: 'H1 · Boolean Clause Parsing',
      detail: `Verified embedded clause "${embeddedClause}" (${w.order}) → Query Entails(${w.verb.root}, subject="${w.subject.surface}", object="${w.object.surface}").`,
      passed: true,
    });

    const { hits, usedInference } = unifyAcrossMemory(
      (f) =>
        f.verbRoot === w.verb.root &&
        normalizeEntityKey(f.subject) === normalizeEntityKey(w.subject.surface) &&
        normalizeEntityKey(f.object) === normalizeEntityKey(w.object.surface)
    );

    if (hits.length === 0) {
      // Check whether an explicit verified negation refutes this clause
      const refutingNeg = negativeFacts.find(
        (f) =>
          f.verbRoot === w.verb.root &&
          normalizeEntityKey(f.subject) === normalizeEntityKey(w.subject.surface) &&
          normalizeEntityKey(f.object) === normalizeEntityKey(w.object.surface)
      );

      trace.push({
        step: 2,
        rule: refutingNeg ? 'H2 · Verified Negation Refutation' : 'H2 · Closure Entailment Check',
        detail: refutingNeg
          ? `Explicitly refuted by verified negation ${refutingNeg.id} ("${refutingNeg.sentence}", SHA-256 ${refutingNeg.proofHash.slice(0, 10)}…).`
          : `Checked ${positiveFacts.length} direct facts + ${derivedFacts.length} derived facts for (${w.verb.root}, ${w.subject.surface}, ${w.object.surface}) → 0 matches. Closed-world halt.`,
        passed: false,
      });
      return {
        status: 'UNKNOWN',
        message: refutingNeg
          ? `REFUTED (لَا — verified negation ${refutingNeg.id}: "${refutingNeg.sentence}")`
          : 'UNKNOWN (No verified fact in memory)',
        parsedQuestion,
        matches: [],
        trace,
      };
    }

    const hit = hits[0];
    trace.push({
      step: 2,
      rule: usedInference ? 'H2 · Multi-Hop Horn Entailment' : 'H2 · Direct Fact Verification',
      detail: hit.derivedFrom
        ? `Entailed via ${hit.derivedFrom.ruleId} (${hit.derivedFrom.ruleName}) from parent facts ${hit.derivedFrom.parentFactIds.join(', ')} (hop ${hit.derivedFrom.depth}).`
        : `Directly verified in Fact Store as ${hit.fact.id} [${hit.fact.proofHash.slice(0, 10)}…].`,
      passed: true,
    });

    const { agentRole, patientRole } = deriveMorphologicalRoles(hit.fact, corpus);
    trace.push({
      step: 3,
      rule: 'H3 · Morphological / Ontology Role Check',
      detail:
        agentRole && patientRole
          ? `Root ${hit.fact.verbRoot} × (فَاعِل, مَفْعُول) → Agent "${agentRole.derivedWord}" = ${hit.fact.subject}, Patient "${patientRole.derivedWord}" = ${hit.fact.object}.`
          : `Confirmed ${hit.fact.verbRoot} relation: "${hit.fact.sentence}".`,
      passed: true,
    });

    return {
      status: 'DEDUCED',
      message: usedInference
        ? `ENTAILED (نَعَمْ) via multi-hop inference (${hit.derivedFrom?.ruleId}).`
        : `ENTAILED (نَعَمْ) directly from verified fact ${hit.fact.id}.`,
      parsedQuestion,
      matches: [
        {
          fact: hit.fact,
          derivedFrom: hit.derivedFrom,
          deducedEntity: 'نَعَمْ',
          deducedRole: 'entailment',
          agentRole,
          patientRole,
        },
      ],
      trace,
    };
  }

  // CASE B: 2- or 3-token Wh-Questions (مَنْ / مَاذَا)
  if (tokens.length < 2 || tokens.length > 3) {
    trace.push({
      step: 1,
      rule: 'H1 · Wh-Question Arity',
      detail: `Expected 2 or 3 tokens (مَنْ <verb> <object>؟, مَاذَا <verb> <subject>؟, مَنْ <فَاعِل/مَفْعُول>؟, or مَنْ <verb>؟), got ${tokens.length}.`,
      passed: false,
    });
    return {
      status: 'INVALID_QUERY',
      message: `Unsupported question arity (${tokens.length} tokens). Supported forms: "مَنْ <verb> <object>؟", "مَاذَا <verb> <subject>؟", "مَنْ <فَاعِل/مَفْعُول>؟", "أَيْنَ <entity>؟", or "هَلْ <clause>؟".`,
      parsedQuestion: null,
      matches: [],
      trace,
    };
  }

  const [, secondToken, anchorToken] = tokens;

  // Check if 2-token query is a Morphological Role Query (e.g. مَنْ الضَّارِبُ؟ / مَنْ المَضْرُوبُ؟)
  if (tokens.length === 2) {
    const unzippedSecond = unzipWord(secondToken, corpus);
    const roleCandidate = unzippedSecond.candidates.find(
      (c) =>
        c.pos === 'N' &&
        (c.role === 'doer' || c.pattern === 'فَاعِل' || c.role === 'patient' || c.pattern === 'مَفْعُول')
    );

    if (roleCandidate) {
      const isAgentRole = roleCandidate.role === 'doer' || roleCandidate.pattern === 'فَاعِل';
      const queryType: QuestionType = isAgentRole ? 'ROLE_AGENT' : 'ROLE_PATIENT';

      const parsedQuestion: ParsedWhQuestion = {
        raw: rawQuestion.trim(),
        normalized,
        interrogative: whToken,
        queryType,
        verbSurface: secondToken,
        verbRoot: roleCandidate.root,
        verbCandidate: null,
        anchorSurface: null,
        anchorCandidates: [],
        roleTokenSurface: secondToken,
        rolePattern: roleCandidate.pattern,
      };

      trace.push({
        step: 1,
        rule: 'H1 · Morphological Role Unzipping',
        detail: `Unzipped "${secondToken}" → root ${roleCandidate.root} × pattern ${roleCandidate.pattern} (${isAgentRole ? 'Agent / فَاعِل → query Subject' : 'Patient / مَفْعُول → query Object'}).`,
        passed: true,
      });

      const { hits, usedInference } = unifyAcrossMemory((f) => f.verbRoot === roleCandidate.root);

      if (hits.length === 0) {
        trace.push({
          step: 2,
          rule: 'H2 · Role Unification',
          detail: `Scanned ${positiveFacts.length} direct + ${derivedFacts.length} derived facts for verbRoot="${roleCandidate.root}" → 0 matches. Closed-world halt.`,
          passed: false,
        });
        return {
          status: 'UNKNOWN',
          message: 'UNKNOWN (No verified fact in memory)',
          parsedQuestion,
          matches: [],
          trace,
        };
      }

      const matchedIds = hits
        .map((h) => `${h.fact.id}${h.derivedFrom ? ` via ${h.derivedFrom.ruleId}` : ''}`)
        .join(', ');
      trace.push({
        step: 2,
        rule: usedInference ? 'H2 · Multi-Hop Role Unification' : 'H2 · Fact Store Role Unification',
        detail: `Unified ${roleCandidate.pattern}(${roleCandidate.root}) against ${hits.length} ${hits.length === 1 ? 'fact' : 'facts'}: ${matchedIds}.`,
        passed: true,
      });

      const matches: MatchedDeduction[] = hits.map((h) => {
        const { agentRole, patientRole } = deriveMorphologicalRoles(h.fact, corpus);
        const deducedRole = isAgentRole ? 'subject' : 'object';
        return {
          fact: h.fact,
          derivedFrom: h.derivedFrom,
          deducedEntity: isAgentRole ? h.fact.subject : h.fact.object,
          deducedRole,
          agentRole,
          patientRole,
        };
      });

      const primary = matches[0];
      trace.push({
        step: 3,
        rule: 'H3 · Morphological Role Attribution',
        detail: `Bound ${roleCandidate.pattern} "${secondToken}" → "${primary.deducedEntity}" (${primary.deducedRole}).`,
        passed: true,
      });

      return {
        status: 'DEDUCED',
        message: `Deduced ${isAgentRole ? 'Agent (فَاعِل)' : 'Patient (مَفْعُول)'} deterministically from ${hits.length} verified ${hits.length === 1 ? 'fact' : 'facts'}.`,
        parsedQuestion,
        matches,
        trace,
      };
    }
  }

  // Standard Verb-Anchored Wh-Question (مَنْ <verb> <object>؟, مَاذَا <verb> <subject>؟, مَنْ <verb>؟)
  const verbToken = secondToken;
  const unzippedVerb = unzipWord(verbToken, corpus);
  const verbCandidate = unzippedVerb.candidates.find((c) => c.pos === 'V');

  if (!verbCandidate) {
    trace.push({
      step: 1,
      rule: 'H1 · Verb Unzipping',
      detail: `Token "${verbToken}" yielded 0 verbal (POS=V) or فَاعِل/مَفْعُول role candidates in active lexicon.`,
      passed: false,
    });
    return {
      status: 'INVALID_QUERY',
      message: `Could not unzip verb or role noun "${verbToken}" in the active lexicon.`,
      parsedQuestion: null,
      matches: [],
      trace,
    };
  }

  let queryType: QuestionType;
  let anchorCandidates: CandidateTuple[] = [];

  if (tokens.length === 2) {
    queryType = 'VERB_QUERY';
    trace.push({
      step: 1,
      rule: 'H1 · Wh-Question Decomposition',
      detail: `Interrogative "${whToken}" + Verb "${verbToken}" (root ${verbCandidate.root}) → query VERB_QUERY(verbRoot="${verbCandidate.root}").`,
      passed: true,
    });
  } else {
    const unzippedAnchor = unzipWord(anchorToken, corpus);
    anchorCandidates = unzippedAnchor.candidates.filter((c) => c.pos === 'N');

    if (anchorCandidates.length === 0) {
      trace.push({
        step: 1,
        rule: 'H1 · Anchor Entity Unzipping',
        detail: `Anchor token "${anchorToken}" yielded 0 nominal (POS=N) candidates in active lexicon.`,
        passed: false,
      });
      return {
        status: 'INVALID_QUERY',
        message: `Could not unzip nominal entity "${anchorToken}" in the active lexicon.`,
        parsedQuestion: null,
        matches: [],
        trace,
      };
    }

    if (isWhat) {
      queryType = 'WHAT_OBJECT';
      trace.push({
        step: 1,
        rule: 'H1 · Wh-Question Decomposition',
        detail: `Interrogative "${whToken}" (What → Object) + Verb "${verbToken}" (root ${verbCandidate.root}) + Subject anchor "${anchorToken}".`,
        passed: true,
      });
    } else {
      const isExplicitNomOnly = anchorCandidates.every(
        (c) => c.case === 'Nom' && c.case_type === 'explicit'
      );
      queryType = isExplicitNomOnly ? 'WHAT_OBJECT' : 'WHO_SUBJECT';
      trace.push({
        step: 1,
        rule: 'H1 · Wh-Question Decomposition',
        detail:
          queryType === 'WHO_SUBJECT'
            ? `Interrogative "${whToken}" (Who → Subject) + Verb "${verbToken}" (root ${verbCandidate.root}) + Object anchor "${anchorToken}".`
            : `Interrogative "${whToken}" + Verb "${verbToken}" (root ${verbCandidate.root}) + Explicit Nominative Subject "${anchorToken}" → querying Object.`,
        passed: true,
      });
    }
  }

  const parsedQuestion: ParsedWhQuestion = {
    raw: rawQuestion.trim(),
    normalized,
    interrogative: whToken,
    queryType,
    verbSurface: verbToken,
    verbRoot: verbCandidate.root,
    verbCandidate,
    anchorSurface: anchorToken ?? null,
    anchorCandidates,
  };

  // Step 2: Horn-Clause Unification across Direct Facts & Derived Closure
  const { hits, usedInference } = unifyAcrossMemory((fact) => {
    if (fact.verbRoot !== verbCandidate.root) {
      return false;
    }
    if (queryType === 'VERB_QUERY') {
      return true;
    }
    if (queryType === 'WHO_SUBJECT' && anchorToken) {
      return entityMatchesFactSlot(
        anchorToken,
        anchorCandidates,
        fact.object,
        fact.objectRoot,
        fact.objectPattern,
        fact.objectDefinite
      );
    }
    if (queryType === 'WHAT_OBJECT' && anchorToken) {
      return entityMatchesFactSlot(
        anchorToken,
        anchorCandidates,
        fact.subject,
        fact.subjectRoot,
        fact.subjectPattern,
        fact.subjectDefinite
      );
    }
    return false;
  });

  if (hits.length === 0) {
    const queryDesc =
      queryType === 'WHO_SUBJECT'
        ? `Fact(verbRoot="${verbCandidate.root}", subject=?X, object="${anchorToken}")`
        : queryType === 'WHAT_OBJECT'
          ? `Fact(verbRoot="${verbCandidate.root}", subject="${anchorToken}", object=?Y)`
          : `Fact(verbRoot="${verbCandidate.root}", subject=?X, object=?Y)`;

    trace.push({
      step: 2,
      rule: 'H2 · Fact Store & Closure Unification',
      detail: `Scanned ${positiveFacts.length} direct + ${derivedFacts.length} derived facts for ${queryDesc} → 0 matches. Closed-world halt (no guessing).`,
      passed: false,
    });

    return {
      status: 'UNKNOWN',
      message: 'UNKNOWN (No verified fact in memory)',
      parsedQuestion,
      matches: [],
      trace,
    };
  }

  const matchedIds = hits
    .map((h) =>
      h.derivedFrom
        ? `${h.fact.id} via ${h.derivedFrom.ruleId} (from ${h.derivedFrom.parentFactIds.join(', ')})`
        : `${h.fact.id} [${h.fact.proofHash.slice(0, 10)}…]`
    )
    .join(', ');

  trace.push({
    step: 2,
    rule: usedInference ? 'H2 · Multi-Hop Horn-Clause Unification' : 'H2 · Fact Store Unification',
    detail: `Unified against ${hits.length} ${usedInference ? 'inferred' : 'verified'} ${hits.length === 1 ? 'fact' : 'facts'}: ${matchedIds}.`,
    passed: true,
  });

  // Step 3: Morphological Role Deduction (فَاعِل / مَفْعُول)
  const matches: MatchedDeduction[] = hits.map((h) => {
    const { agentRole, patientRole } = deriveMorphologicalRoles(h.fact, corpus);
    const deducedRole: 'subject' | 'object' = queryType === 'WHO_SUBJECT' ? 'subject' : 'object';
    const deducedEntity = deducedRole === 'subject' ? h.fact.subject : h.fact.object;

    return {
      fact: h.fact,
      derivedFrom: h.derivedFrom,
      deducedEntity,
      deducedRole,
      agentRole,
      patientRole,
    };
  });

  const primary = matches[0];
  trace.push({
    step: 3,
    rule: 'H3 · Morphological Role Deduction',
    detail:
      primary.agentRole && primary.patientRole
        ? `Root ${primary.fact.verbRoot} × (فَاعِل, مَفْعُول) → Agent "${primary.agentRole.derivedWord}" = ${primary.fact.subject}, Patient "${primary.patientRole.derivedWord}" = ${primary.fact.object}.`
        : `Deduced ${primary.deducedRole} = "${primary.deducedEntity}" from root ${primary.fact.verbRoot}.`,
    passed: true,
  });

  return {
    status: 'DEDUCED',
    message: usedInference
      ? `Deduced via multi-hop Horn-clause inference (${primary.derivedFrom?.ruleId}).`
      : `Deduced deterministically from ${hits.length} verified ${hits.length === 1 ? 'fact' : 'facts'}.`,
    parsedQuestion,
    matches,
    trace,
  };
}

function synthesizeMasculinePastVerb(root: string, corpus: LexiconCorpus): string {
  const rootEntry = corpus.roots.find((r) => r.root === root);
  if (!rootEntry) return root;
  const preferredRole = rootEntry.verb_class === 'fa3ila' ? 'past_verb_fa3ila' : 'past_verb';
  const pattern =
    corpus.patterns.find((p) => p.pos === 'V' && p.gender === 'M' && p.role === preferredRole) ??
    corpus.patterns.find((p) => p.pos === 'V' && p.gender === 'M');
  if (!pattern) return root;
  return synthesizeWord(rootEntry, pattern).word.normalize('NFC');
}

/**
 * Zero-LLM Inductive Rule Generalizer (Deterministic Anti-Unification Pattern Miner).
 * Scans the Verified Knowledge Base for co-occurring ground verbal triples sharing identical
 * normalized (Subject, Object) pairs across distinct verb roots, generalizes them into
 * candidate Horn rules `IF rootA(X, Y) THEN rootB(X, Y)`, and validates every candidate
 * through the Cycle & Contradiction Gatekeeper before proposing it for 1-click acceptance.
 */
export async function discoverInductiveRules(
  facts: VerifiedFact[],
  existingRules: HornRule[],
  corpus: LexiconCorpus,
  minSupport = 2
): Promise<DiscoveredRuleCandidate[]> {
  const positiveVerbal = facts.filter(
    (f) =>
      (f.polarity ?? 'POSITIVE') === 'POSITIVE' &&
      f.verbRoot !== 'IS_A' &&
      f.verbRoot !== 'IN'
  );

  // Group facts by normalized (Subject, Object) entity pair
  const pairGroups = new Map<string, Map<string, VerifiedFact>>();
  const premiseTotals = new Map<string, number>();

  for (const fact of positiveVerbal) {
    const pairKey = `${normalizeEntityKey(fact.subject)}::${normalizeEntityKey(fact.object)}`;
    let rootMap = pairGroups.get(pairKey);
    if (!rootMap) {
      rootMap = new Map<string, VerifiedFact>();
      pairGroups.set(pairKey, rootMap);
    }
    if (!rootMap.has(fact.verbRoot)) {
      rootMap.set(fact.verbRoot, fact);
      premiseTotals.set(fact.verbRoot, (premiseTotals.get(fact.verbRoot) ?? 0) + 1);
    }
  }

  // Anti-unify co-occurring (rootA, rootB) across identical (X, Y) pairs
  const pairExamples = new Map<string, InductiveRuleExample[]>();
  const pairRoots = new Map<string, [string, string]>();

  for (const rootMap of pairGroups.values()) {
    const entries = Array.from(rootMap.entries());
    if (entries.length < 2) continue;

    for (let i = 0; i < entries.length; i++) {
      for (let j = 0; j < entries.length; j++) {
        if (i === j) continue;
        const [rootA, factA] = entries[i];
        const [rootB, factB] = entries[j];
        const ruleKey = `${rootA}=>${rootB}`;

        const list = pairExamples.get(ruleKey) ?? [];
        list.push({
          subject: factA.subject,
          object: factA.object,
          premiseFactId: factA.id,
          consequentFactId: factB.id,
          premiseSentence: factA.sentence,
          consequentSentence: factB.sentence,
        });
        pairExamples.set(ruleKey, list);
        pairRoots.set(ruleKey, [rootA, rootB]);
      }
    }
  }

  const candidates: DiscoveredRuleCandidate[] = [];
  let idx = 1;

  for (const [ruleKey, examples] of pairExamples.entries()) {
    if (examples.length < minSupport) continue;
    const [premiseRoot, consequentRoot] = pairRoots.get(ruleKey)!;
    const totalPremiseInstances = premiseTotals.get(premiseRoot) ?? examples.length;
    const confidence = Number((examples.length / Math.max(1, totalPremiseInstances)).toFixed(2));

    const premVerb = synthesizeMasculinePastVerb(premiseRoot, corpus);
    const consVerb = synthesizeMasculinePastVerb(consequentRoot, corpus);
    const arabicConditional = `إِذَا ${premVerb} X Y فَإِنَّهُ ${consVerb} X Y`;
    const formalNotation = buildFormalNotation('implication', premiseRoot, consequentRoot);

    const premMeaning =
      corpus.roots.find((r) => r.root === premiseRoot)?.core_meaning ?? premiseRoot;
    const consMeaning =
      corpus.roots.find((r) => r.root === consequentRoot)?.core_meaning ?? consequentRoot;

    const gatekeeper = await validateAndSealRule(
      {
        name: `Mined: ${premVerb} (${premMeaning}) ⇒ ${consVerb} (${consMeaning})`,
        kind: 'implication',
        enabled: true,
        premiseRoot,
        consequentRoot,
        description: `Inductively anti-unified from ${examples.length} verified ground ${examples.length === 1 ? 'pair' : 'pairs'} (confidence ${Math.round(confidence * 100)}%).`,
        source: 'inductive_miner',
        arabicRule: arabicConditional,
      },
      existingRules,
      corpus
    );

    candidates.push({
      id: `MINED-${idx++}`,
      premiseRoot,
      consequentRoot,
      support: examples.length,
      totalPremiseInstances,
      confidence,
      examples,
      formalNotation,
      arabicConditional,
      gatekeeper,
    });
  }

  // Deterministic ranking: ACCEPTED first, then support desc, confidence desc, lexical key
  candidates.sort((a, b) => {
    const aAcc = a.gatekeeper.status === 'ACCEPTED' ? 0 : 1;
    const bAcc = b.gatekeeper.status === 'ACCEPTED' ? 0 : 1;
    if (aAcc !== bAcc) return aAcc - bAcc;
    if (b.support !== a.support) return b.support - a.support;
    if (b.confidence !== a.confidence) return b.confidence - a.confidence;
    return `${a.premiseRoot}=>${a.consequentRoot}`.localeCompare(
      `${b.premiseRoot}=>${b.consequentRoot}`
    );
  });

  return candidates;
}
