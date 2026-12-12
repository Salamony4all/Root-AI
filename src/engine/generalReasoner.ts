import { VerifiedFact } from './factStore';
import { LexiconCorpus } from './lexicon';
import { canonicalStringify, sha256Hex } from './proof';
import { stripDiacritics, synthesizeWord } from './unzipper';
import { ClauseType, verifySentence } from './verifier';

export type HornRuleKind = 'implication' | 'transitive_chain';

export type HornRuleSource =
  | 'seed'
  | 'arabic_conditional'
  | 'self_taught'
  | 'domain_pack'
  | 'visual_builder'
  | 'json_import'
  | 'inductive_miner'
  | 'ontology';

export interface HornRule {
  id: string;
  name: string;
  kind: HornRuleKind;
  enabled: boolean;
  /** Premise verb root (e.g. "ك-ت-ب", "IS_A", "IN"), or "*" for any verb root in transitive chains */
  premiseRoot: string;
  /** Second premise verb root for 2-hop chain rules (defaults to premiseRoot) */
  secondPremiseRoot?: string;
  /** Consequent verb root produced when the rule fires */
  consequentRoot: string;
  /** Optional constant Arabic consequent noun for unary/obligation rules (e.g. "الْخَصْمُ" in وَجَبَ الْخَصْمُ) */
  consequentConstantSubject?: string;
  /** Optional constant Arabic consequent object (e.g. "الْخَصْمَ") */
  consequentConstantObject?: string;
  description: string;
  formalNotation: string;
  /** Cryptographic SHA-256 seal computed once the rule passes the Consistency & Cycle Gatekeeper */
  ruleHash?: string;
  /** Provenance of how the rule was ingested */
  source?: HornRuleSource;
  /** Original Arabic إِذَا conditional expression if compiled via Arabic Conditional Parser */
  arabicRule?: string;
  /** Phase 9: Non-monotonic rule version counter (incremented on update/retract/restore) */
  version?: number;
  /** Phase 9: When true, the rule is retracted and invalidated from Ω_t closure */
  retracted?: boolean;
  /** Phase 9: Optional predecessor rule ID superseded by this rule version */
  supersedesRuleId?: string;
}

export interface DerivedFact {
  id: string;
  kind: 'entailed_fact' | 'transitive_chain';
  clauseType?: ClauseType;
  ruleId: string;
  ruleName: string;
  /** Ordered chain of rule IDs applied from base facts to this derived fact */
  appliedRuleChain?: string[];
  verbRoot: string;
  verbSurface: string;
  subject: string;
  subjectRoot: string;
  subjectPattern: string;
  subjectGender: 'M' | 'F';
  subjectDefinite: boolean;
  subjectCaseType: 'explicit' | 'taqdiri' | 'unmarked';
  object: string;
  objectRoot: string;
  objectPattern: string;
  objectGender: 'M' | 'F';
  objectDefinite: boolean;
  objectCaseType: 'explicit' | 'taqdiri' | 'unmarked';
  /** Intermediate bridge entity for 2-hop transitive chains or ontology inheritance (X -> via -> Z) */
  bridgeEntity?: string;
  sentence: string;
  selfVerified: boolean;
  depth: number;
  parentFactIds: string[];
  parentFactHashes: string[];
  derivationHash: string;
  explanation: string;
}

export interface ConsistencyFinding {
  kind: 'reciprocal_cycle' | 'self_loop' | 'negation_contradiction';
  verbRoot: string;
  entities: string[];
  factIds: string[];
  detail: string;
}

export interface InferenceClosureResult {
  baseFacts: VerifiedFact[];
  derivedFacts: DerivedFact[];
  transitiveChains: DerivedFact[];
  consistencyFindings: ConsistencyFinding[];
  iterations: number;
  executionMs: number;
}

export const DEFAULT_HORN_RULES: HornRule[] = [
  {
    id: 'R1',
    name: 'Writing Entails Knowledge',
    kind: 'implication',
    enabled: true,
    premiseRoot: 'ك-ت-ب',
    consequentRoot: 'ع-ل-م',
    description: 'If an agent writes an object, the agent deterministically knows that object.',
    formalNotation: 'Fact(ك-ت-ب, ?X, ?Y) ⇒ Entails(ع-ل-م, ?X, ?Y)',
  },
  {
    id: 'R2',
    name: 'Study Entails Knowledge',
    kind: 'implication',
    enabled: true,
    premiseRoot: 'د-ر-س',
    consequentRoot: 'ع-ل-م',
    description: 'If an agent studies a topic, the agent deterministically knows that topic.',
    formalNotation: 'Fact(د-ر-س, ?X, ?Y) ⇒ Entails(ع-ل-م, ?X, ?Y)',
  },
  {
    id: 'R3',
    name: 'Seeking Entails Study',
    kind: 'implication',
    enabled: true,
    premiseRoot: 'ط-ل-ب',
    consequentRoot: 'د-ر-س',
    description: 'Seeking a discipline initiates studying it (chains transitively into R2 → knowledge).',
    formalNotation: 'Fact(ط-ل-ب, ?X, ?Y) ⇒ Entails(د-ر-س, ?X, ?Y)',
  },
  {
    id: 'R4',
    name: 'Transitive Action Chain (2-Hop)',
    kind: 'transitive_chain',
    enabled: true,
    premiseRoot: '*',
    consequentRoot: '*',
    description:
      'If X acts on Y and Y performs the same root action on Z (X ≠ Z), infer the 2-hop causal chain X → Y → Z.',
    formalNotation: 'Fact(?R, ?X, ?Y) ∧ Fact(?R, ?Y, ?Z) ∧ (?X ≠ ?Z) ⇒ Chain(?R, ?X → ?Y → ?Z)',
  },
  {
    id: 'R5',
    name: 'Ontology Type Inheritance (IS-A)',
    kind: 'transitive_chain',
    enabled: true,
    premiseRoot: 'IS_A',
    secondPremiseRoot: 'IS_A',
    consequentRoot: 'IS_A',
    description:
      'Propagates nominal taxonomy and class locations down IS-A hierarchies (IS_A(X, Y) ∧ IS_A(Y, Z) ⇒ IS_A(X, Z)).',
    formalNotation: 'IS_A(?X, ?Y) ∧ IS_A(?Y, ?Z) ⇒ IS_A(?X, ?Z)',
  },
  {
    id: 'R6',
    name: 'Spatial Location Transitivity (IN)',
    kind: 'transitive_chain',
    enabled: true,
    premiseRoot: 'IN',
    secondPremiseRoot: 'IN',
    consequentRoot: 'IN',
    description:
      'Propagates spatial containment through prepositional فِي chains (IN(X, Y) ∧ IN(Y, Z) ⇒ IN(X, Z)).',
    formalNotation: 'IN(?X, ?Y) ∧ IN(?Y, ?Z) ⇒ IN(?X, ?Z)',
  },
];

const SUN_LETTERS = new Set<string>([
  'ت', 'ث', 'د', 'ذ', 'ر', 'ز', 'س', 'ش', 'ص', 'ض', 'ط', 'ظ', 'ل', 'ن',
]);

const ONTOLOGY_ROOTS = new Set(['IS_A', 'IN']);

export function normalizeEntityKey(surface: string): string {
  return stripDiacritics(surface).replace(/^ال/, '');
}

function sameEntitySurface(a: string, b: string): boolean {
  return normalizeEntityKey(a) === normalizeEntityKey(b);
}

function conjugateVerbForGender(
  verbRoot: string,
  gender: 'M' | 'F',
  corpus: LexiconCorpus
): string | null {
  const rootEntry = corpus.roots.find((r) => r.root === verbRoot);
  if (!rootEntry) {
    return null;
  }
  const preferredRole = rootEntry.verb_class === 'fa3ila' ? 'past_verb_fa3ila' : 'past_verb';
  const patternEntry =
    corpus.patterns.find(
      (p) => p.pos === 'V' && p.gender === gender && p.role === preferredRole
    ) ?? corpus.patterns.find((p) => p.pos === 'V' && p.gender === gender);
  if (!patternEntry) {
    return null;
  }
  return synthesizeWord(rootEntry, patternEntry).word.normalize('NFC');
}

export function inflectEntityForCase(
  surface: string,
  root: string,
  pattern: string,
  definite: boolean,
  caseType: 'explicit' | 'taqdiri' | 'unmarked',
  targetCase: 'Nom' | 'Acc' | 'Gen',
  corpus: LexiconCorpus
): string {
  if (caseType === 'taqdiri' || surface.endsWith('ى')) {
    return surface;
  }

  // Check Proper/Location/Common non-derived table (handles diptotes like مَسْقَط/عُمَان and common nouns like إِنْسَان)
  const strippedNoAl = normalizeEntityKey(surface);
  const properMatch = (corpus.proper_nouns ?? []).find(
    (pn) => stripDiacritics(pn.surface) === strippedNoAl
  );

  if (properMatch) {
    if (properMatch.implicit_cases.length > 0 && !properMatch.diptote && properMatch.category !== 'common') {
      return properMatch.surface;
    }
    const baseStem = properMatch.surface.replace(/[\u064B-\u0650]$/, '');
    if (properMatch.diptote) {
      // Diptote (ممنوع من الصرف): Nom = damma (ُ), Acc/Gen = fatha (َ)
      const vowel = targetCase === 'Nom' ? '\u064F' : '\u064E';
      return `${baseStem}${vowel}`.normalize('NFC');
    }
    if (properMatch.category === 'common') {
      let form = baseStem;
      if (definite) {
        const first = form[0];
        form = first && SUN_LETTERS.has(first) ? `ال${first}\u0651${form.slice(1)}` : `ال${form}`;
        const vowel = targetCase === 'Nom' ? '\u064F' : targetCase === 'Acc' ? '\u064E' : '\u0650';
        return `${form}${vowel}`.normalize('NFC');
      }
      const tanwin = targetCase === 'Nom' ? '\u064C' : targetCase === 'Acc' ? '\u064B' : '\u064D';
      return `${form}${tanwin}`.normalize('NFC');
    }
    return surface;
  }

  if (root === 'NON-DERIVED') {
    return surface;
  }

  const rootEntry = corpus.roots.find((r) => r.root === root);
  const patternEntry = corpus.patterns.find((p) => p.pattern === pattern && p.pos === 'N');
  if (!rootEntry || !patternEntry) {
    return surface;
  }
  const synth = synthesizeWord(rootEntry, patternEntry);
  if (synth.is_maqsur) {
    return synth.word;
  }
  let form = synth.word;
  if (definite) {
    const first = form[0];
    form = first && SUN_LETTERS.has(first) ? `ال${first}\u0651${form.slice(1)}` : `ال${form}`;
    const vowel = targetCase === 'Nom' ? '\u064F' : targetCase === 'Acc' ? '\u064E' : '\u0650';
    return `${form}${vowel}`.normalize('NFC');
  }
  // Indefinite derived noun: use tanwin (ٌ / ً / ٍ)
  const tanwin = targetCase === 'Nom' ? '\u064C' : targetCase === 'Acc' ? '\u064B' : '\u064D';
  return `${form}${tanwin}`.normalize('NFC');
}

interface WorkingFact {
  id: string;
  clauseType: ClauseType;
  verbRoot: string;
  verbSurface: string;
  subject: string;
  subjectRoot: string;
  subjectPattern: string;
  subjectGender: 'M' | 'F';
  subjectDefinite: boolean;
  subjectCaseType: 'explicit' | 'taqdiri' | 'unmarked';
  object: string;
  objectRoot: string;
  objectPattern: string;
  objectGender: 'M' | 'F';
  objectDefinite: boolean;
  objectCaseType: 'explicit' | 'taqdiri' | 'unmarked';
  depth: number;
  proofHash: string;
  originFactIds: string[];
  originFactHashes: string[];
  appliedRuleChain: string[];
}

function factTripleKey(verbRoot: string, subject: string, object: string): string {
  return `${verbRoot}::${normalizeEntityKey(subject)}::${normalizeEntityKey(object)}`;
}

/**
 * Checks the verified knowledge base for logical consistency properties:
 * reciprocal cycles (X -> Y and Y -> X under the same verb root), self-loops (X -> X),
 * and polarity contradictions (P vs NOT(P)).
 */
export function detectConsistencyFindings(facts: VerifiedFact[]): ConsistencyFinding[] {
  const findings: ConsistencyFinding[] = [];
  const seenPairs = new Set<string>();

  for (let i = 0; i < facts.length; i++) {
    const a = facts[i];
    const aPol = a.polarity ?? 'POSITIVE';

    if (aPol === 'POSITIVE' && sameEntitySurface(a.subject, a.object)) {
      findings.push({
        kind: 'self_loop',
        verbRoot: a.verbRoot,
        entities: [a.subject],
        factIds: [a.id],
        detail: `Reflexive self-loop detected: "${a.subject}" is both Subject and Object of ${a.verbRoot} (${a.id}).`,
      });
    }

    for (let j = i + 1; j < facts.length; j++) {
      const b = facts[j];
      const bPol = b.polarity ?? 'POSITIVE';

      if (
        aPol !== bPol &&
        a.verbRoot === b.verbRoot &&
        sameEntitySurface(a.subject, b.subject) &&
        sameEntitySurface(a.object, b.object)
      ) {
        findings.push({
          kind: 'negation_contradiction',
          verbRoot: a.verbRoot,
          entities: [a.subject, a.object],
          factIds: [a.id, b.id],
          detail: `Polarity contradiction detected between ${a.id} ("${a.sentence}") and ${b.id} ("${b.sentence}").`,
        });
        continue;
      }

      if (
        aPol === 'POSITIVE' &&
        bPol === 'POSITIVE' &&
        a.verbRoot === b.verbRoot &&
        sameEntitySurface(a.subject, b.object) &&
        sameEntitySurface(a.object, b.subject)
      ) {
        const pairKey = [
          a.verbRoot,
          ...[normalizeEntityKey(a.subject), normalizeEntityKey(a.object)].sort(),
        ].join('|');
        if (!seenPairs.has(pairKey)) {
          seenPairs.add(pairKey);
          findings.push({
            kind: 'reciprocal_cycle',
            verbRoot: a.verbRoot,
            entities: [a.subject, a.object],
            factIds: [a.id, b.id],
            detail: `Reciprocal relation under ${a.verbRoot}: ${a.subject} ↔ ${a.object} (${a.id}, ${b.id}).`,
          });
        }
      }
    }
  }

  return findings;
}

/**
 * Executes deterministic fixed-point forward chaining over the Verified Fact Store
 * using active Horn-Clause rules and Ontology Inheritance (IS_A / IN transitivity).
 * Every entailed fact is synthesized via the Root Unzipper, self-verified through
 * verifier.ts, and sealed with a SHA-256 derivation proof hash.
 */
export async function computeInferenceClosure(
  baseFacts: VerifiedFact[],
  rules: HornRule[],
  corpus: LexiconCorpus,
  maxIterations = 8
): Promise<InferenceClosureResult> {
  const start = performance.now();
  const activeRules = rules.filter((r) => r.enabled);
  const implicationRules = activeRules.filter((r) => r.kind === 'implication');
  const chainRules = activeRules.filter((r) => r.kind === 'transitive_chain');

  const isARule = chainRules.find(
    (r) => r.premiseRoot === 'IS_A' && r.consequentRoot === 'IS_A'
  );
  const inRule = chainRules.find(
    (r) => r.premiseRoot === 'IN' && r.consequentRoot === 'IN'
  );
  const verbalChainRules = chainRules.filter(
    (r) => !ONTOLOGY_ROOTS.has(r.premiseRoot) && !ONTOLOGY_ROOTS.has(r.consequentRoot)
  );

  // Only POSITIVE facts drive positive Horn forward chaining; NEGATIVE facts guard contradictions
  const positiveBaseFacts = baseFacts.filter((f) => (f.polarity ?? 'POSITIVE') === 'POSITIVE');

  const working: WorkingFact[] = positiveBaseFacts.map((f) => ({
    id: f.id,
    clauseType:
      f.clauseType ??
      (f.verbRoot === 'IS_A' ? 'IS_A' : f.verbRoot === 'IN' ? 'IN' : 'VERBAL'),
    verbRoot: f.verbRoot,
    verbSurface: f.verbSurface,
    subject: f.subject,
    subjectRoot: f.subjectRoot,
    subjectPattern: f.subjectPattern,
    subjectGender: f.subjectGender,
    subjectDefinite: f.subjectDefinite,
    subjectCaseType: f.subjectCaseType,
    object: f.object,
    objectRoot: f.objectRoot,
    objectPattern: f.objectPattern,
    objectGender: f.objectGender,
    objectDefinite: f.objectDefinite,
    objectCaseType: f.objectCaseType,
    depth: 0,
    proofHash: f.proofHash,
    originFactIds: [f.id],
    originFactHashes: [f.proofHash],
    appliedRuleChain: [],
  }));

  const seenTriples = new Set<string>(
    working.map((f) => factTripleKey(f.verbRoot, f.subject, f.object))
  );

  const derivedFacts: DerivedFact[] = [];
  let seq = 1;
  let iterations = 0;

  // Fixed-point forward chaining for:
  // (a) Verbal implication rules (e.g. R1, R2, R3, dynamic rules)
  // (b) Ontology IS_A transitivity (R5): IS_A(X, Y) ∧ IS_A(Y, Z) ⇒ IS_A(X, Z)
  // (c) Spatial IN transitivity (R6): IN(X, Y) ∧ IN(Y, Z) ⇒ IN(X, Z)
  // (d) Class location inheritance (R5): IS_A(X, Class) ∧ IN(Class, Loc) ⇒ IN(X, Loc)
  while (iterations < maxIterations) {
    iterations++;
    let addedInPass = 0;
    const snapshot = [...working];

    // (a) Direct verbal Horn implications
    for (const fact of snapshot) {
      if (ONTOLOGY_ROOTS.has(fact.verbRoot)) {
        continue;
      }
      for (const rule of implicationRules) {
        if (rule.premiseRoot !== '*' && fact.verbRoot !== rule.premiseRoot) {
          continue;
        }
        const targetRoot = rule.consequentRoot;
        if (targetRoot === '*' || targetRoot === fact.verbRoot || ONTOLOGY_ROOTS.has(targetRoot)) {
          continue;
        }

        const targetSubject = rule.consequentConstantSubject ?? fact.subject;
        const targetObject = rule.consequentConstantObject ?? fact.object;
        const key = factTripleKey(targetRoot, targetSubject, targetObject);
        if (seenTriples.has(key)) {
          continue;
        }

        const conjugatedVerb = conjugateVerbForGender(
          targetRoot,
          rule.consequentConstantSubject ? 'M' : fact.subjectGender,
          corpus
        );
        if (!conjugatedVerb) {
          continue;
        }

        const subjNom = rule.consequentConstantSubject
          ? rule.consequentConstantSubject
          : inflectEntityForCase(
              fact.subject,
              fact.subjectRoot,
              fact.subjectPattern,
              fact.subjectDefinite,
              fact.subjectCaseType,
              'Nom',
              corpus
            );
        const isIntransitiveConstant = Boolean(rule.consequentConstantSubject && !rule.consequentConstantObject);
        const objAcc = isIntransitiveConstant
          ? ''
          : rule.consequentConstantObject
            ? rule.consequentConstantObject
            : inflectEntityForCase(
                fact.object,
                fact.objectRoot,
                fact.objectPattern,
                fact.objectDefinite,
                fact.objectCaseType,
                'Acc',
                corpus
              );

        const sentence = objAcc ? `${conjugatedVerb} ${subjNom} ${objAcc}` : `${conjugatedVerb} ${subjNom}`;
        const verification = verifySentence(sentence, corpus);
        if (verification.status !== 'VERIFIED' || !verification.winner) {
          continue;
        }

        const parentFactHashes = Array.from(new Set(fact.originFactHashes)).sort();
        const parentFactIds = Array.from(new Set(fact.originFactIds));
        const depth = fact.depth + 1;
        const appliedRuleChain = [...fact.appliedRuleChain, rule.id];

        const canonicalPayload = canonicalStringify({
          depth,
          kind: 'entailed_fact',
          object: objAcc,
          parentFactHashes,
          ruleId: rule.id,
          sentence,
          subject: subjNom,
          verbRoot: targetRoot,
        });
        const derivationHash = await sha256Hex(canonicalPayload);
        const derivedId = `D${seq++}`;

        const derived: DerivedFact = {
          id: derivedId,
          kind: 'entailed_fact',
          clauseType: 'VERBAL',
          ruleId: rule.id,
          ruleName: rule.name,
          appliedRuleChain,
          verbRoot: targetRoot,
          verbSurface: conjugatedVerb,
          subject: subjNom,
          subjectRoot: fact.subjectRoot,
          subjectPattern: fact.subjectPattern,
          subjectGender: fact.subjectGender,
          subjectDefinite: fact.subjectDefinite,
          subjectCaseType: fact.subjectCaseType,
          object: objAcc,
          objectRoot: fact.objectRoot,
          objectPattern: fact.objectPattern,
          objectGender: fact.objectGender,
          objectDefinite: fact.objectDefinite,
          objectCaseType: fact.objectCaseType,
          sentence,
          selfVerified: true,
          depth,
          parentFactIds,
          parentFactHashes,
          derivationHash,
          explanation: `Derived via ${rule.id} (${rule.name}) from ${fact.id} [${fact.verbRoot} → ${targetRoot}] (hop ${depth}).`,
        };

        seenTriples.add(key);
        derivedFacts.push(derived);
        working.push({
          ...fact,
          id: derivedId,
          clauseType: 'VERBAL',
          verbRoot: targetRoot,
          verbSurface: conjugatedVerb,
          subject: subjNom,
          object: objAcc,
          depth,
          proofHash: derivationHash,
          originFactIds: parentFactIds,
          originFactHashes: parentFactHashes,
          appliedRuleChain,
        });
        addedInPass++;
      }
    }

    // (b) Ontology IS_A Type Inheritance: IS_A(X, Y) ∧ IS_A(Y, Z) ⇒ IS_A(X, Z)
    if (isARule) {
      const isAFacts = snapshot.filter((f) => f.verbRoot === 'IS_A');
      for (const f1 of isAFacts) {
        for (const f2 of isAFacts) {
          if (f1.id === f2.id) continue;
          if (!sameEntitySurface(f1.object, f2.subject)) continue;
          if (sameEntitySurface(f1.subject, f2.object)) continue;

          const key = factTripleKey('IS_A', f1.subject, f2.object);
          if (seenTriples.has(key)) continue;

          const subjNom = inflectEntityForCase(
            f1.subject,
            f1.subjectRoot,
            f1.subjectPattern,
            f1.subjectDefinite,
            f1.subjectCaseType,
            'Nom',
            corpus
          );
          const predNom = inflectEntityForCase(
            f2.object,
            f2.objectRoot,
            f2.objectPattern,
            f2.objectDefinite,
            f2.objectCaseType,
            'Nom',
            corpus
          );

          const sentence = `${subjNom} ${predNom}`;
          const verification = verifySentence(sentence, corpus);
          if (verification.status !== 'VERIFIED' || !verification.winner) {
            continue;
          }

          const parentFactHashes = Array.from(
            new Set([...f1.originFactHashes, ...f2.originFactHashes])
          ).sort();
          const parentFactIds = Array.from(new Set([...f1.originFactIds, ...f2.originFactIds]));
          const depth = Math.max(f1.depth, f2.depth) + 1;
          const appliedRuleChain = Array.from(
            new Set([...f1.appliedRuleChain, ...f2.appliedRuleChain, isARule.id])
          );

          const canonicalPayload = canonicalStringify({
            bridgeEntity: f1.object,
            depth,
            kind: 'entailed_fact',
            object: predNom,
            parentFactHashes,
            ruleId: isARule.id,
            sentence,
            subject: subjNom,
            verbRoot: 'IS_A',
          });
          const derivationHash = await sha256Hex(canonicalPayload);
          const derivedId = `D${seq++}`;

          const derived: DerivedFact = {
            id: derivedId,
            kind: 'entailed_fact',
            clauseType: 'IS_A',
            ruleId: isARule.id,
            ruleName: isARule.name,
            appliedRuleChain,
            verbRoot: 'IS_A',
            verbSurface: 'IS_A',
            subject: subjNom,
            subjectRoot: f1.subjectRoot,
            subjectPattern: f1.subjectPattern,
            subjectGender: f1.subjectGender,
            subjectDefinite: f1.subjectDefinite,
            subjectCaseType: f1.subjectCaseType,
            object: predNom,
            objectRoot: f2.objectRoot,
            objectPattern: f2.objectPattern,
            objectGender: f2.objectGender,
            objectDefinite: f2.objectDefinite,
            objectCaseType: f2.objectCaseType,
            bridgeEntity: f1.object,
            sentence,
            selfVerified: true,
            depth,
            parentFactIds,
            parentFactHashes,
            derivationHash,
            explanation: `Type inheritance via ${isARule.id}: IS_A(${subjNom}, ${f1.object}) ∧ IS_A(${f2.subject}, ${predNom}) ⇒ IS_A(${subjNom}, ${predNom}) (from ${f1.id} ∧ ${f2.id}).`,
          };

          seenTriples.add(key);
          derivedFacts.push(derived);
          working.push({
            id: derivedId,
            clauseType: 'IS_A',
            verbRoot: 'IS_A',
            verbSurface: 'IS_A',
            subject: subjNom,
            subjectRoot: f1.subjectRoot,
            subjectPattern: f1.subjectPattern,
            subjectGender: f1.subjectGender,
            subjectDefinite: f1.subjectDefinite,
            subjectCaseType: f1.subjectCaseType,
            object: predNom,
            objectRoot: f2.objectRoot,
            objectPattern: f2.objectPattern,
            objectGender: f2.objectGender,
            objectDefinite: f2.objectDefinite,
            objectCaseType: f2.objectCaseType,
            depth,
            proofHash: derivationHash,
            originFactIds: parentFactIds,
            originFactHashes: parentFactHashes,
            appliedRuleChain,
          });
          addedInPass++;
        }
      }
    }

    // (c) Spatial IN Containment Transitivity: IN(X, Y) ∧ IN(Y, Z) ⇒ IN(X, Z)
    // AND (d) Class Location Propagation: IS_A(X, Class) ∧ IN(Class, Loc) ⇒ IN(X, Loc)
    if (inRule) {
      const inFacts = snapshot.filter((f) => f.verbRoot === 'IN');
      const isAFacts = isARule ? snapshot.filter((f) => f.verbRoot === 'IS_A') : [];
      const firstPremises = [...inFacts, ...isAFacts];

      for (const f1 of firstPremises) {
        for (const f2 of inFacts) {
          if (f1.id === f2.id) continue;
          if (!sameEntitySurface(f1.object, f2.subject)) continue;
          if (sameEntitySurface(f1.subject, f2.object)) continue;

          const key = factTripleKey('IN', f1.subject, f2.object);
          if (seenTriples.has(key)) continue;

          const subjNom = inflectEntityForCase(
            f1.subject,
            f1.subjectRoot,
            f1.subjectPattern,
            f1.subjectDefinite,
            f1.subjectCaseType,
            'Nom',
            corpus
          );
          const locGen = inflectEntityForCase(
            f2.object,
            f2.objectRoot,
            f2.objectPattern,
            f2.objectDefinite,
            f2.objectCaseType,
            'Gen',
            corpus
          );

          const sentence = `${subjNom} فِي ${locGen}`;
          const verification = verifySentence(sentence, corpus);
          if (verification.status !== 'VERIFIED' || !verification.winner) {
            continue;
          }

          const parentFactHashes = Array.from(
            new Set([...f1.originFactHashes, ...f2.originFactHashes])
          ).sort();
          const parentFactIds = Array.from(new Set([...f1.originFactIds, ...f2.originFactIds]));
          const depth = Math.max(f1.depth, f2.depth) + 1;
          const activeRuleUsed = f1.verbRoot === 'IS_A' && isARule ? isARule : inRule;
          const appliedRuleChain = Array.from(
            new Set([...f1.appliedRuleChain, ...f2.appliedRuleChain, activeRuleUsed.id])
          );

          const canonicalPayload = canonicalStringify({
            bridgeEntity: f1.object,
            depth,
            kind: 'entailed_fact',
            object: locGen,
            parentFactHashes,
            ruleId: activeRuleUsed.id,
            sentence,
            subject: subjNom,
            verbRoot: 'IN',
          });
          const derivationHash = await sha256Hex(canonicalPayload);
          const derivedId = `D${seq++}`;

          const derived: DerivedFact = {
            id: derivedId,
            kind: 'entailed_fact',
            clauseType: 'IN',
            ruleId: activeRuleUsed.id,
            ruleName: activeRuleUsed.name,
            appliedRuleChain,
            verbRoot: 'IN',
            verbSurface: 'فِي',
            subject: subjNom,
            subjectRoot: f1.subjectRoot,
            subjectPattern: f1.subjectPattern,
            subjectGender: f1.subjectGender,
            subjectDefinite: f1.subjectDefinite,
            subjectCaseType: f1.subjectCaseType,
            object: locGen,
            objectRoot: f2.objectRoot,
            objectPattern: f2.objectPattern,
            objectGender: f2.objectGender,
            objectDefinite: f2.objectDefinite,
            objectCaseType: f2.objectCaseType,
            bridgeEntity: f1.object,
            sentence,
            selfVerified: true,
            depth,
            parentFactIds,
            parentFactHashes,
            derivationHash,
            explanation:
              f1.verbRoot === 'IS_A'
                ? `Class location inheritance via ${activeRuleUsed.id}: IS_A(${subjNom}, ${f1.object}) ∧ IN(${f2.subject}, ${locGen}) ⇒ IN(${subjNom}, ${locGen}) (from ${f1.id} ∧ ${f2.id}).`
                : `Spatial containment via ${activeRuleUsed.id}: IN(${subjNom}, ${f1.object}) ∧ IN(${f2.subject}, ${locGen}) ⇒ IN(${subjNom}, ${locGen}) (from ${f1.id} ∧ ${f2.id}).`,
          };

          seenTriples.add(key);
          derivedFacts.push(derived);
          working.push({
            id: derivedId,
            clauseType: 'IN',
            verbRoot: 'IN',
            verbSurface: 'فِي',
            subject: subjNom,
            subjectRoot: f1.subjectRoot,
            subjectPattern: f1.subjectPattern,
            subjectGender: f1.subjectGender,
            subjectDefinite: f1.subjectDefinite,
            subjectCaseType: f1.subjectCaseType,
            object: locGen,
            objectRoot: f2.objectRoot,
            objectPattern: f2.objectPattern,
            objectGender: f2.objectGender,
            objectDefinite: f2.objectDefinite,
            objectCaseType: f2.objectCaseType,
            depth,
            proofHash: derivationHash,
            originFactIds: parentFactIds,
            originFactHashes: parentFactHashes,
            appliedRuleChain,
          });
          addedInPass++;
        }
      }
    }

    if (addedInPass === 0) {
      break;
    }
  }

  // 2-Hop Verbal Transitive Chain Reasoning over direct + entailed verbal facts
  const transitiveChains: DerivedFact[] = [];
  const seenChains = new Set<string>();
  const verbalWorking = working.filter((f) => !ONTOLOGY_ROOTS.has(f.verbRoot));

  for (const rule of verbalChainRules) {
    for (const f1 of verbalWorking) {
      for (const f2 of verbalWorking) {
        if (f1.id === f2.id) continue;

        const r1Matches = rule.premiseRoot === '*' || f1.verbRoot === rule.premiseRoot;
        const expectedR2 =
          rule.secondPremiseRoot ?? (rule.premiseRoot === '*' ? f1.verbRoot : rule.premiseRoot);
        const r2Matches = expectedR2 === '*' ? f1.verbRoot === f2.verbRoot : f2.verbRoot === expectedR2;

        if (!r1Matches || !r2Matches) continue;
        if (!sameEntitySurface(f1.object, f2.subject)) continue;
        if (sameEntitySurface(f1.subject, f2.object)) continue;

        const targetRoot = rule.consequentRoot === '*' ? f1.verbRoot : rule.consequentRoot;
        const chainKey = `${targetRoot}::${normalizeEntityKey(f1.subject)}::${normalizeEntityKey(f1.object)}::${normalizeEntityKey(f2.object)}`;
        if (seenChains.has(chainKey)) continue;

        const conjugatedVerb = conjugateVerbForGender(targetRoot, f1.subjectGender, corpus);
        if (!conjugatedVerb) continue;

        const subjNom = inflectEntityForCase(
          f1.subject,
          f1.subjectRoot,
          f1.subjectPattern,
          f1.subjectDefinite,
          f1.subjectCaseType,
          'Nom',
          corpus
        );
        const objAcc = inflectEntityForCase(
          f2.object,
          f2.objectRoot,
          f2.objectPattern,
          f2.objectDefinite,
          f2.objectCaseType,
          'Acc',
          corpus
        );
        const sentence = `${conjugatedVerb} ${subjNom} ${objAcc}`;
        const verification = verifySentence(sentence, corpus);
        const selfVerified = verification.status === 'VERIFIED' && verification.winner !== null;

        const parentFactHashes = Array.from(
          new Set([...f1.originFactHashes, ...f2.originFactHashes])
        ).sort();
        const parentFactIds = Array.from(new Set([...f1.originFactIds, ...f2.originFactIds]));
        const depth = Math.max(f1.depth, f2.depth) + 1;
        const appliedRuleChain = Array.from(
          new Set([...f1.appliedRuleChain, ...f2.appliedRuleChain, rule.id])
        );

        const canonicalPayload = canonicalStringify({
          bridgeEntity: f1.object,
          depth,
          kind: 'transitive_chain',
          object: objAcc,
          parentFactHashes,
          ruleId: rule.id,
          sentence,
          subject: subjNom,
          verbRoot: targetRoot,
        });
        const derivationHash = await sha256Hex(canonicalPayload);

        seenChains.add(chainKey);
        transitiveChains.push({
          id: `C${transitiveChains.length + 1}`,
          kind: 'transitive_chain',
          clauseType: 'VERBAL',
          ruleId: rule.id,
          ruleName: rule.name,
          appliedRuleChain,
          verbRoot: targetRoot,
          verbSurface: conjugatedVerb,
          subject: subjNom,
          subjectRoot: f1.subjectRoot,
          subjectPattern: f1.subjectPattern,
          subjectGender: f1.subjectGender,
          subjectDefinite: f1.subjectDefinite,
          subjectCaseType: f1.subjectCaseType,
          object: objAcc,
          objectRoot: f2.objectRoot,
          objectPattern: f2.objectPattern,
          objectGender: f2.objectGender,
          objectDefinite: f2.objectDefinite,
          objectCaseType: f2.objectCaseType,
          bridgeEntity: f1.object,
          sentence,
          selfVerified,
          depth,
          parentFactIds,
          parentFactHashes,
          derivationHash,
          explanation: `2-hop chain via ${rule.id}: ${subjNom} ─(${f1.verbRoot})→ ${f1.object} ─(${f2.verbRoot})→ ${objAcc} (from ${f1.id} ∧ ${f2.id}).`,
        });
      }
    }
  }

  const consistencyFindings = detectConsistencyFindings(baseFacts);
  const executionMs = Math.max(0.01, Number((performance.now() - start).toFixed(2)));

  return {
    baseFacts,
    derivedFacts,
    transitiveChains,
    consistencyFindings,
    iterations,
    executionMs,
  };
}
