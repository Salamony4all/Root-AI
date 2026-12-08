import { VerifiedFact } from './factStore';
import {
  computeInferenceClosure,
  DerivedFact,
  HornRule,
  InferenceClosureResult,
  normalizeEntityKey,
} from './generalReasoner';
import { Gender, LexiconCorpus } from './lexicon';
import { canonicalStringify, sha256Hex } from './proof';
import {
  compileArabicConditionalRule,
  validateAndSealRule,
} from './ruleCompiler';
import {
  AuditableCodeArtifact,
  runSynthesizedTestSuite,
  TestRunnerResult,
} from './tools';
import {
  BILINGUAL_VERBS,
  compileEnglishToArabicIR,
  translateArabicEntityToEnglish,
} from './uxBridge';
import { verifySentence } from './verifier';
import {
  auditCodeAgainstSkills,
  InstalledMarkdownSkill,
  matchRelevantSkills,
  SkillComplianceAudit,
} from './skillMdAdapter';

export type CodeTargetLanguage = 'typescript' | 'python' | 'sql';

export interface AstTypeNode {
  name: string;
  parentType: string | null;
  arabicSurface: string;
  sourceFactId: string;
  proofHash: string;
}

export interface AstEntityNode {
  id: string;
  name: string;
  arabicSurface: string;
  gender: Gender;
  directTypes: string[];
  directLocations: string[];
}

export interface AstFactNode {
  id: string;
  kind: 'VERBAL' | 'IS_A' | 'IN' | 'NEGATED';
  predicate: string;
  verbRoot: string;
  subject: string;
  subjectArabic: string;
  object: string;
  objectArabic: string;
  polarity: 'POSITIVE' | 'NEGATIVE';
  arabicSentence: string;
  proofHash: string;
}

export interface AstHornRuleNode {
  id: string;
  name: string;
  kind: 'implication' | 'transitive_chain';
  premisePredicate: string;
  secondPremisePredicate?: string;
  consequentPredicate: string;
  premiseRoot: string;
  secondPremiseRoot?: string;
  consequentRoot: string;
  formalNotation: string;
  ruleHash: string;
}

export interface AstGuardNode {
  id: string;
  blockedPolarity: 'POSITIVE' | 'NEGATIVE';
  predicate: string;
  subject: string;
  object: string;
  sourceFactId: string;
  arabicSentence: string;
  proofHash: string;
  errorMessage: string;
}

export interface AstDerivedExpectation {
  id: string;
  kind: 'entailed_fact' | 'transitive_chain';
  predicate: string;
  verbRoot: string;
  subject: string;
  object: string;
  ruleId: string;
  arabicSentence: string;
  parentFactIds: string[];
  derivationHash: string;
}

export interface AstTestSpec {
  id: string;
  name: string;
  category: 'entailment' | 'inheritance' | 'contradiction_guard' | 'direct_fact';
  description: string;
  assertionKind: 'holds' | 'isA' | 'isIn' | 'throws_contradiction' | 'empty_runtime';
  predicate: string;
  subject: string;
  object: string;
  polarityToAttempt?: 'POSITIVE' | 'NEGATIVE';
  ruleId?: string;
}

export interface CodeAST {
  version: string;
  generatedFromFactCount: number;
  activeRuleCount: number;
  parentFactHashes: string[];
  types: AstTypeNode[];
  entities: AstEntityNode[];
  facts: AstFactNode[];
  rules: AstHornRuleNode[];
  guards: AstGuardNode[];
  derivedExpectations: AstDerivedExpectation[];
  tests: AstTestSpec[];
}

export interface SynthesizedCodeArtifact {
  id: string;
  target: CodeTargetLanguage;
  filename: string;
  testFilename: string;
  languageLabel: string;
  ast: CodeAST;
  code: string;
  testCode: string;
  runtimeJs: string;
  testHarnessJs: string;
  parentFactHashes: string[];
  canonicalPreimage: string;
  proofHash: string;
  generatedMs: number;
  appliedSkillSlugs?: string[];
  skillComplianceAudit?: SkillComplianceAudit;
}

export interface StaticCodeCheckItem {
  lineNumber: number;
  sourceLine: string;
  kind: 'IS_A_CLASS' | 'NEGATED_ASSERTION' | 'POSITIVE_FACT' | 'HORN_RULE' | 'SKILL_GUARD' | 'UNKNOWN';
  arabicIR: string;
  status: 'VERIFIED' | 'CONFLICT_HALT' | 'SYNTAX_HALT';
  detail: string;
  conflictingFactId?: string;
  conflictingSentence?: string;
  conflictingProofHash?: string;
  cyclePath?: string[];
  contradictionPair?: [string, string];
}

export interface StaticCodeVerificationResult {
  overallStatus: 'VERIFIED' | 'CONFLICT_HALT' | 'SYNTAX_HALT';
  checkedCount: number;
  verifiedCount: number;
  conflictCount: number;
  syntaxErrorCount: number;
  checks: StaticCodeCheckItem[];
  parentFactHashes: string[];
  proofHash: string;
  durationMs: number;
  skillComplianceAudit?: SkillComplianceAudit;
}

export interface CodeVerifierPreset {
  id: string;
  label: string;
  language: 'TypeScript' | 'Python';
  expected: 'VERIFIED' | 'CONFLICT_HALT';
  snippet: string;
}

export const CODE_VERIFIER_PRESETS: CodeVerifierPreset[] = [
  {
    id: 'verify-isa-class',
    label: 'IS-A Class Hierarchy (Valid)',
    language: 'TypeScript',
    expected: 'VERIFIED',
    snippet: `// TypeScript class hierarchy mapped to Arabic مبتدأ وخبر\nclass Student extends Human {}`,
  },
  {
    id: 'verify-negation-conflict',
    label: 'Negation Contradiction (Conflict vs KB)',
    language: 'TypeScript',
    expected: 'CONFLICT_HALT',
    snippet: `// Negated assertion checked against live Arabic KB\nassert(!struck(Musa, Isa));`,
  },
  {
    id: 'verify-cycle-rule',
    label: 'Cyclic Implication Rule (Gatekeeper Halt)',
    language: 'TypeScript',
    expected: 'CONFLICT_HALT',
    snippet: `// Closes cycle knows -> wrote against active rule R1 (wrote -> knows)\nif (knows(x, y)) wrote(x, y);`,
  },
  {
    id: 'verify-consistent-rule',
    label: 'Valid Horn Rule (Strike -> Harm)',
    language: 'Python',
    expected: 'VERIFIED',
    snippet: `# Python rule verified through Mizan Cycle & Contradiction Gatekeeper\nif struck(x, y): harmed(x, y)`,
  },
];

// ============================================================================
// Deterministic Identifier & Predicate Mapping (Arabic IR <-> Clean Code AST)
// ============================================================================

const ROOT_TO_PREDICATE: Record<string, string> = {
  IS_A: 'isA',
  IN: 'inLocation',
  'ض-ر-ب': 'struck',
  'ك-ت-ب': 'wrote',
  'ع-ل-م': 'knows',
  'د-ر-س': 'studied',
  'ط-ل-ب': 'sought',
  'ف-ل-ق': 'split',
  'س-ل-م': 'spared',
  'أ-ذ-ى': 'harmed',
};

const PREDICATE_TO_EN_VERB: Record<string, { root: string; past: string; base: string }> = {
  struck: { root: 'ض-ر-ب', past: 'struck', base: 'strike' },
  strike: { root: 'ض-ر-ب', past: 'struck', base: 'strike' },
  hit: { root: 'ض-ر-ب', past: 'struck', base: 'strike' },
  wrote: { root: 'ك-ت-ب', past: 'wrote', base: 'write' },
  write: { root: 'ك-ت-ب', past: 'wrote', base: 'write' },
  knows: { root: 'ع-ل-م', past: 'knows', base: 'know' },
  know: { root: 'ع-ل-م', past: 'knows', base: 'know' },
  knew: { root: 'ع-ل-م', past: 'knows', base: 'know' },
  studied: { root: 'د-ر-س', past: 'studied', base: 'study' },
  study: { root: 'د-ر-س', past: 'studied', base: 'study' },
  sought: { root: 'ط-ل-ب', past: 'sought', base: 'seek' },
  seek: { root: 'ط-ل-ب', past: 'sought', base: 'seek' },
  split: { root: 'ف-ل-ق', past: 'split', base: 'split' },
  spared: { root: 'س-ل-م', past: 'spared', base: 'spare' },
  spare: { root: 'س-ل-م', past: 'spared', base: 'spare' },
  harmed: { root: 'أ-ذ-ى', past: 'harmed', base: 'harm' },
  harm: { root: 'أ-ذ-ى', past: 'harmed', base: 'harm' },
  hurt: { root: 'أ-ذ-ى', past: 'harmed', base: 'harm' },
};

function toPascalIdentifier(raw: string): string {
  const cleaned = raw
    .replace(/^(the|a|an)\s+/i, '')
    .replace(/[^a-zA-Z0-9\s_]/g, ' ')
    .trim();
  if (!cleaned) {
    // Deterministic ASCII fallback for custom Arabic entities outside bilingual dict
    let hash = 0;
    for (let i = 0; i < raw.length; i++) {
      hash = (hash * 31 + raw.charCodeAt(i)) >>> 0;
    }
    return `Entity_${hash.toString(16).slice(0, 6)}`;
  }
  const pascal = cleaned
    .split(/[\s_]+/)
    .filter(Boolean)
    .map((part) => part[0].toUpperCase() + part.slice(1).toLowerCase())
    .join('');
  return /^[0-9]/.test(pascal) ? `E${pascal}` : pascal;
}

function toCamelIdentifier(raw: string): string {
  const pascal = toPascalIdentifier(raw);
  return pascal[0].toLowerCase() + pascal.slice(1);
}

export function arabicEntityToIdentifier(arabicSurface: string): string {
  const en = translateArabicEntityToEnglish(arabicSurface, false);
  return toPascalIdentifier(en);
}

export function rootToPredicateName(verbRoot: string, corpus: LexiconCorpus): string {
  if (verbRoot === '*') return '*';
  if (ROOT_TO_PREDICATE[verbRoot]) {
    return ROOT_TO_PREDICATE[verbRoot];
  }
  const verbEntry = BILINGUAL_VERBS.find((v) => v.root === verbRoot);
  if (verbEntry) {
    return toCamelIdentifier(verbEntry.egressPast);
  }
  const rootEntry = corpus.roots.find((r) => r.root === verbRoot);
  if (rootEntry) {
    return toCamelIdentifier(rootEntry.core_meaning.split('/')[0]);
  }
  return toCamelIdentifier(verbRoot);
}

function escapeSql(str: string): string {
  return str.replace(/'/g, "''");
}

function escapeJs(str: string): string {
  return JSON.stringify(str);
}

// ============================================================================
// 1. Intermediate Code AST Builder (Arabic Verified KB -> CodeAST)
// ============================================================================

export async function buildCodeAST(
  facts: VerifiedFact[],
  rules: HornRule[],
  corpus: LexiconCorpus,
  precomputedClosure?: InferenceClosureResult | null
): Promise<CodeAST> {
  const closure = precomputedClosure ?? (await computeInferenceClosure(facts, rules, corpus));
  const activeRules = rules.filter((r) => r.enabled);
  const parentFactHashes = Array.from(new Set(facts.map((f) => f.proofHash))).sort();

  const entityMap = new Map<string, AstEntityNode>();
  const ensureEntity = (arabicSurface: string, gender: Gender): AstEntityNode => {
    const id = arabicEntityToIdentifier(arabicSurface);
    let existing = entityMap.get(id);
    if (!existing) {
      existing = {
        id,
        name: id,
        arabicSurface,
        gender,
        directTypes: [],
        directLocations: [],
      };
      entityMap.set(id, existing);
    }
    return existing;
  };

  // Extract AST facts and collect entities + IS-A class graph
  const astFacts: AstFactNode[] = [];
  const typeEdges = new Map<string, { parent: string | null; arabicSurface: string; sourceFactId: string; proofHash: string }>();

  for (const f of facts) {
    const polarity = f.polarity ?? 'POSITIVE';
    const subjNode = ensureEntity(f.subject, f.subjectGender);
    const objNode = ensureEntity(f.object, f.objectGender);
    const predicate = rootToPredicateName(f.verbRoot, corpus);
    const kind: AstFactNode['kind'] =
      polarity === 'NEGATIVE' || f.clauseType === 'NEGATED'
        ? 'NEGATED'
        : f.verbRoot === 'IS_A' || f.clauseType === 'IS_A'
          ? 'IS_A'
          : f.verbRoot === 'IN' || f.clauseType === 'IN'
            ? 'IN'
            : 'VERBAL';

    astFacts.push({
      id: f.id,
      kind,
      predicate,
      verbRoot: f.verbRoot,
      subject: subjNode.name,
      subjectArabic: f.subject,
      object: objNode.name,
      objectArabic: f.object,
      polarity,
      arabicSentence: f.sentence,
      proofHash: f.proofHash,
    });

    if (kind === 'IS_A') {
      if (!subjNode.directTypes.includes(objNode.name)) {
        subjNode.directTypes.push(objNode.name);
      }
      // Track parent class and child class for nominal ontology
      if (!typeEdges.has(objNode.name)) {
        typeEdges.set(objNode.name, {
          parent: null,
          arabicSurface: f.object,
          sourceFactId: f.id,
          proofHash: f.proofHash,
        });
      }
      // Only treat the subject as a subtype class if it is NOT a proper individual OR if something inherits from it
      const existingSubj = typeEdges.get(subjNode.name);
      if (!existingSubj || existingSubj.parent === null) {
        typeEdges.set(subjNode.name, {
          parent: objNode.name,
          arabicSurface: f.subject,
          sourceFactId: f.id,
          proofHash: f.proofHash,
        });
      }
    } else if (kind === 'IN') {
      if (!subjNode.directLocations.includes(objNode.name)) {
        subjNode.directLocations.push(objNode.name);
      }
    }
  }

  // Topologically sort AstTypeNode[] so parent interfaces/classes are emitted before subtypes
  const types: AstTypeNode[] = [];
  const emittedTypes = new Set<string>();
  const allTypeNames = Array.from(typeEdges.keys());

  const visitType = (name: string, stack: Set<string>) => {
    if (emittedTypes.has(name) || stack.has(name)) return;
    const info = typeEdges.get(name);
    if (!info) return;
    stack.add(name);
    if (info.parent && typeEdges.has(info.parent)) {
      visitType(info.parent, stack);
    }
    stack.delete(name);
    emittedTypes.add(name);
    types.push({
      name,
      parentType: info.parent,
      arabicSurface: info.arabicSurface,
      sourceFactId: info.sourceFactId,
      proofHash: info.proofHash,
    });
  };
  for (const tName of allTypeNames) {
    visitType(tName, new Set());
  }

  // Extract active Horn rules
  const astRules: AstHornRuleNode[] = activeRules.map((r) => ({
    id: r.id,
    name: r.name,
    kind: r.kind,
    premisePredicate: rootToPredicateName(r.premiseRoot, corpus),
    ...(r.secondPremiseRoot
      ? { secondPremisePredicate: rootToPredicateName(r.secondPremiseRoot, corpus) }
      : {}),
    consequentPredicate: rootToPredicateName(r.consequentRoot, corpus),
    premiseRoot: r.premiseRoot,
    ...(r.secondPremiseRoot ? { secondPremiseRoot: r.secondPremiseRoot } : {}),
    consequentRoot: r.consequentRoot,
    formalNotation: r.formalNotation,
    ruleHash: r.ruleHash ?? 'UNSEALED',
  }));

  // Build explicit runtime contradiction guards for all verified facts (opposite polarity is forbidden)
  const guards: AstGuardNode[] = astFacts.map((f, idx) => ({
    id: `G${idx + 1}`,
    blockedPolarity: f.polarity === 'POSITIVE' ? 'NEGATIVE' : 'POSITIVE',
    predicate: f.predicate,
    subject: f.subject,
    object: f.object,
    sourceFactId: f.id,
    arabicSentence: f.arabicSentence,
    proofHash: f.proofHash,
    errorMessage: `CONTRADICTION_HALT: ${
      f.polarity === 'POSITIVE' ? 'NOT(' : ''
    }${f.predicate}(${f.subject}, ${f.object})${
      f.polarity === 'POSITIVE' ? ')' : ''
    } conflicts with verified fact ${f.id} (${f.arabicSentence}, SHA-256 ${f.proofHash.slice(0, 12)}).`,
  }));

  // Derived expectations from live closure
  const allDerived: DerivedFact[] = [...closure.derivedFacts, ...closure.transitiveChains];
  const derivedExpectations: AstDerivedExpectation[] = allDerived.map((d) => ({
    id: d.id,
    kind: d.kind,
    predicate: rootToPredicateName(d.verbRoot, corpus),
    verbRoot: d.verbRoot,
    subject: arabicEntityToIdentifier(d.subject),
    object: arabicEntityToIdentifier(d.object),
    ruleId: d.ruleId,
    arabicSentence: d.sentence,
    parentFactIds: d.parentFactIds,
    derivationHash: d.derivationHash,
  }));

  // Deterministically synthesize unit test specifications from the AST
  const tests: AstTestSpec[] = [];
  let testSeq = 1;

  // (a) Direct verified fact tests (up to 4)
  for (const fact of astFacts.filter((f) => f.polarity === 'POSITIVE').slice(0, 4)) {
    tests.push({
      id: `T${testSeq++}`,
      name: `Direct Fact ${fact.id}: ${fact.predicate}(${fact.subject}, ${fact.object})`,
      category: 'direct_fact',
      description: `Verifies committed Arabic fact "${fact.arabicSentence}" holds in generated runtime.`,
      assertionKind: fact.kind === 'IS_A' ? 'isA' : fact.kind === 'IN' ? 'isIn' : 'holds',
      predicate: fact.predicate,
      subject: fact.subject,
      object: fact.object,
    });
  }

  // (b) Transitive IS-A / IN inheritance tests
  for (const exp of derivedExpectations.filter(
    (d) => d.verbRoot === 'IS_A' || d.verbRoot === 'IN'
  )) {
    tests.push({
      id: `T${testSeq++}`,
      name: `Transitive ${exp.verbRoot} (${exp.ruleId}): ${exp.subject} -> ${exp.object}`,
      category: 'inheritance',
      description: `Proves forward-chaining derives "${exp.arabicSentence}" via ${exp.ruleId}.`,
      assertionKind: exp.verbRoot === 'IS_A' ? 'isA' : 'isIn',
      predicate: exp.predicate,
      subject: exp.subject,
      object: exp.object,
      ruleId: exp.ruleId,
    });
  }

  // (c) Verbal Horn-clause entailment tests
  for (const exp of derivedExpectations.filter(
    (d) => d.verbRoot !== 'IS_A' && d.verbRoot !== 'IN'
  )) {
    tests.push({
      id: `T${testSeq++}`,
      name: `Horn Entailment (${exp.ruleId}): ${exp.predicate}(${exp.subject}, ${exp.object})`,
      category: 'entailment',
      description: `Proves rule ${exp.ruleId} entails "${exp.arabicSentence}" from parent facts ${exp.parentFactIds.join(', ')}.`,
      assertionKind: 'holds',
      predicate: exp.predicate,
      subject: exp.subject,
      object: exp.object,
      ruleId: exp.ruleId,
    });
  }

  // (d) Contradiction / Negation Guard tests (proving invalid states throw CONTRADICTION_HALT)
  for (const guard of guards.slice(0, 3)) {
    tests.push({
      id: `T${testSeq++}`,
      name: `Contradiction Guard ${guard.id}: blocks ${
        guard.blockedPolarity === 'NEGATIVE' ? 'NOT ' : ''
      }${guard.predicate}(${guard.subject}, ${guard.object})`,
      category: 'contradiction_guard',
      description: `Asserts runtime throws CONTRADICTION_HALT when opposing polarity conflicts with ${guard.sourceFactId}.`,
      assertionKind: 'throws_contradiction',
      predicate: guard.predicate,
      subject: guard.subject,
      object: guard.object,
      polarityToAttempt: guard.blockedPolarity,
    });
  }

  // (e) Empty-KB baseline invariant test
  if (tests.length === 0) {
    tests.push({
      id: `T${testSeq++}`,
      name: 'Empty KB Runtime Contradiction Invariant',
      category: 'contradiction_guard',
      description: 'Verifies freshly initialized runtime enforces polarity guards on dynamic facts.',
      assertionKind: 'empty_runtime',
      predicate: 'struck',
      subject: 'Musa',
      object: 'Isa',
    });
  }

  return {
    version: 'mizan-ast/1.0',
    generatedFromFactCount: facts.length,
    activeRuleCount: activeRules.length,
    parentFactHashes,
    types,
    entities: Array.from(entityMap.values()),
    facts: astFacts,
    rules: astRules,
    guards,
    derivedExpectations,
    tests,
  };
}

// ============================================================================
// 2. Multi-Target Code Emitters (Pure AST Traversal)
// ============================================================================

export function emitTypeScriptFromAST(ast: CodeAST): string {
  const lines: string[] = [];
  lines.push(`/**`);
  lines.push(` * Mīzān Deterministic TypeScript Synthesis (ZERO-LLM AST Emitter)`);
  lines.push(` * Source KB: ${ast.generatedFromFactCount} verified Arabic facts, ${ast.activeRuleCount} active Horn rules`);
  lines.push(` * Parent SHA-256 Seals: ${ast.parentFactHashes.length > 0 ? ast.parentFactHashes.map((h) => h.slice(0, 12)).join(', ') : 'NONE'}`);
  lines.push(` */`);
  lines.push(``);
  lines.push(`export type Polarity = 'POSITIVE' | 'NEGATIVE';`);

  const predicateSet = new Set<string>(['isA', 'inLocation']);
  ast.facts.forEach((f) => predicateSet.add(f.predicate));
  ast.rules.forEach((r) => {
    if (r.premisePredicate !== '*') predicateSet.add(r.premisePredicate);
    if (r.consequentPredicate !== '*') predicateSet.add(r.consequentPredicate);
  });
  const predicateUnion = Array.from(predicateSet)
    .sort()
    .map((p) => `'${p}'`)
    .join(' | ');
  lines.push(`export type PredicateName = ${predicateUnion};`);
  lines.push(``);

  // Ontology interfaces synthesized from IS_A AST nodes
  lines.push(`export interface Entity {`);
  lines.push(`  readonly id: string;`);
  lines.push(`  readonly arabicSurface: string;`);
  lines.push(`  readonly gender: 'M' | 'F';`);
  lines.push(`}`);
  lines.push(``);

  if (ast.types.length > 0) {
    lines.push(`// Ontology Type Hierarchy synthesized from Arabic IS-A (مبتدأ وخبر) facts`);
    for (const t of ast.types) {
      const parent = t.parentType ?? 'Entity';
      lines.push(`/** Arabic IR: ${t.arabicSurface} | Source: ${t.sourceFactId} (${t.proofHash.slice(0, 12)}) */`);
      lines.push(`export interface ${t.name} extends ${parent} {`);
      lines.push(`  readonly __type_${t.name}: true;`);
      lines.push(`}`);
    }
    lines.push(``);
  }

  lines.push(`export interface FactRecord {`);
  lines.push(`  readonly predicate: PredicateName;`);
  lines.push(`  readonly subject: string;`);
  lines.push(`  readonly object: string;`);
  lines.push(`  readonly polarity: Polarity;`);
  lines.push(`  readonly arabicIR?: string;`);
  lines.push(`  readonly proofHash?: string;`);
  lines.push(`}`);
  lines.push(``);

  lines.push(`export class ContradictionHaltError extends Error {`);
  lines.push(`  constructor(message: string) {`);
  lines.push(`    super(message);`);
  lines.push(`    this.name = 'ContradictionHaltError';`);
  lines.push(`  }`);
  lines.push(`}`);
  lines.push(``);

  lines.push(`export class MizanKnowledgeRuntime {`);
  lines.push(`  private readonly facts: FactRecord[] = [];`);
  lines.push(`  private readonly seen = new Set<string>();`);
  lines.push(``);
  lines.push(`  private keyOf(predicate: string, subject: string, object: string, polarity: Polarity): string {`);
  lines.push(`    return \`\${polarity}::\${predicate}::\${subject}::\${object}\`;`);
  lines.push(`  }`);
  lines.push(``);
  lines.push(`  public assertFact(fact: FactRecord): boolean {`);
  lines.push(`    const opposite: Polarity = fact.polarity === 'POSITIVE' ? 'NEGATIVE' : 'POSITIVE';`);
  lines.push(`    const conflictKey = this.keyOf(fact.predicate, fact.subject, fact.object, opposite);`);
  lines.push(`    if (this.seen.has(conflictKey)) {`);
  lines.push(`      throw new ContradictionHaltError(`);
  lines.push(`        \`CONTRADICTION_HALT: \${fact.polarity} \${fact.predicate}(\${fact.subject}, \${fact.object}) conflicts with verified \${opposite} fact.\``);
  lines.push(`      );`);
  lines.push(`    }`);
  lines.push(`    const key = this.keyOf(fact.predicate, fact.subject, fact.object, fact.polarity);`);
  lines.push(`    if (this.seen.has(key)) return false;`);
  lines.push(`    this.seen.add(key);`);
  lines.push(`    this.facts.push(fact);`);
  lines.push(`    return true;`);
  lines.push(`  }`);
  lines.push(``);
  lines.push(`  /** Fixed-point forward-chaining compiled from ${ast.rules.length} active Arabic Horn rules */`);
  lines.push(`  public reason(maxIterations = 8): number {`);
  lines.push(`    let derivedCount = 0;`);
  lines.push(`    for (let iter = 0; iter < maxIterations; iter++) {`);
  lines.push(`      let added = 0;`);
  lines.push(`      const snapshot = this.facts.filter((f) => f.polarity === 'POSITIVE');`);

  for (const r of ast.rules) {
    if (r.kind === 'implication') {
      lines.push(`      // Rule ${r.id}: ${r.formalNotation}`);
      lines.push(`      for (const f of snapshot) {`);
      lines.push(`        if (f.predicate === '${r.premisePredicate}') {`);
      lines.push(`          if (this.assertFact({ predicate: '${r.consequentPredicate}', subject: f.subject, object: f.object, polarity: 'POSITIVE' })) added++;`);
      lines.push(`        }`);
      lines.push(`      }`);
    } else if (r.premiseRoot === 'IS_A' && r.consequentRoot === 'IS_A') {
      lines.push(`      // Rule ${r.id}: ${r.formalNotation}`);
      lines.push(`      for (const a of snapshot) {`);
      lines.push(`        if (a.predicate !== 'isA') continue;`);
      lines.push(`        for (const b of snapshot) {`);
      lines.push(`          if (b.predicate === 'isA' && a.object === b.subject && a.subject !== b.object) {`);
      lines.push(`            if (this.assertFact({ predicate: 'isA', subject: a.subject, object: b.object, polarity: 'POSITIVE' })) added++;`);
      lines.push(`          }`);
      lines.push(`          if (b.predicate === 'inLocation' && a.object === b.subject && a.subject !== b.object) {`);
      lines.push(`            if (this.assertFact({ predicate: 'inLocation', subject: a.subject, object: b.object, polarity: 'POSITIVE' })) added++;`);
      lines.push(`          }`);
      lines.push(`        }`);
      lines.push(`      }`);
    } else if (r.premiseRoot === 'IN' && r.consequentRoot === 'IN') {
      lines.push(`      // Rule ${r.id}: ${r.formalNotation}`);
      lines.push(`      for (const a of snapshot) {`);
      lines.push(`        if (a.predicate !== 'inLocation') continue;`);
      lines.push(`        for (const b of snapshot) {`);
      lines.push(`          if (b.predicate === 'inLocation' && a.object === b.subject && a.subject !== b.object) {`);
      lines.push(`            if (this.assertFact({ predicate: 'inLocation', subject: a.subject, object: b.object, polarity: 'POSITIVE' })) added++;`);
      lines.push(`          }`);
      lines.push(`        }`);
      lines.push(`      }`);
    } else {
      lines.push(`      // Rule ${r.id}: ${r.formalNotation}`);
      lines.push(`      for (const a of snapshot) {`);
      lines.push(`        if (a.predicate === 'isA' || a.predicate === 'inLocation') continue;`);
      lines.push(`        const match1 = ${r.premisePredicate === '*' ? 'true' : `a.predicate === '${r.premisePredicate}'`};`);
      lines.push(`        if (!match1) continue;`);
      lines.push(`        for (const b of snapshot) {`);
      const p2 = r.secondPremisePredicate ?? r.premisePredicate;
      lines.push(`          const match2 = ${p2 === '*' ? 'b.predicate === a.predicate' : `b.predicate === '${p2}'`};`);
      lines.push(`          if (match2 && a.object === b.subject && a.subject !== b.object) {`);
      const consPred = r.consequentPredicate === '*' ? 'a.predicate' : `'${r.consequentPredicate}'`;
      lines.push(`            if (this.assertFact({ predicate: ${consPred}, subject: a.subject, object: b.object, polarity: 'POSITIVE' })) added++;`);
      lines.push(`          }`);
      lines.push(`        }`);
      lines.push(`      }`);
    }
  }

  lines.push(`      derivedCount += added;`);
  lines.push(`      if (added === 0) break;`);
  lines.push(`    }`);
  lines.push(`    return derivedCount;`);
  lines.push(`  }`);
  lines.push(``);
  lines.push(`  public holds(predicate: PredicateName, subject: string, object: string): boolean {`);
  lines.push(`    return this.seen.has(this.keyOf(predicate, subject, object, 'POSITIVE'));`);
  lines.push(`  }`);
  lines.push(``);
  lines.push(`  public isA(subject: string, typeName: string): boolean {`);
  lines.push(`    return this.holds('isA', subject, typeName);`);
  lines.push(`  }`);
  lines.push(``);
  lines.push(`  public isIn(subject: string, location: string): boolean {`);
  lines.push(`    return this.holds('inLocation', subject, location);`);
  lines.push(`  }`);
  lines.push(`}`);
  lines.push(``);
  lines.push(`export function createVerifiedRuntime(): MizanKnowledgeRuntime {`);
  lines.push(`  const rt = new MizanKnowledgeRuntime();`);
  for (const f of ast.facts) {
    lines.push(`  // ${f.id}: ${f.arabicSentence} (SHA-256 ${f.proofHash.slice(0, 12)})`);
    lines.push(
      `  rt.assertFact({ predicate: '${f.predicate}', subject: ${escapeJs(f.subject)}, object: ${escapeJs(f.object)}, polarity: '${f.polarity}', arabicIR: ${escapeJs(f.arabicSentence)}, proofHash: ${escapeJs(f.proofHash)} });`
    );
  }
  lines.push(`  rt.reason();`);
  lines.push(`  return rt;`);
  lines.push(`}`);

  return lines.join('\n');
}

export function emitPythonFromAST(ast: CodeAST): string {
  const lines: string[] = [];
  lines.push(`"""`);
  lines.push(`Mīzān Deterministic Python 3 Synthesis (ZERO-LLM AST Emitter)`);
  lines.push(`Source KB: ${ast.generatedFromFactCount} verified Arabic facts, ${ast.activeRuleCount} active Horn rules`);
  lines.push(`Parent SHA-256 Seals: ${ast.parentFactHashes.length > 0 ? ast.parentFactHashes.map((h) => h.slice(0, 12)).join(', ') : 'NONE'}`);
  lines.push(`"""`);
  lines.push(`from __future__ import annotations`);
  lines.push(`from dataclasses import dataclass, field`);
  lines.push(`from typing import Literal, List, Set, Tuple`);
  lines.push(``);

  const predicateSet = new Set<string>(['isA', 'inLocation']);
  ast.facts.forEach((f) => predicateSet.add(f.predicate));
  ast.rules.forEach((r) => {
    if (r.premisePredicate !== '*') predicateSet.add(r.premisePredicate);
    if (r.consequentPredicate !== '*') predicateSet.add(r.consequentPredicate);
  });
  const pyPreds = Array.from(predicateSet)
    .sort()
    .map((p) => `"${p}"`)
    .join(', ');

  lines.push(`Polarity = Literal["POSITIVE", "NEGATIVE"]`);
  lines.push(`PredicateName = Literal[${pyPreds}]`);
  lines.push(``);
  lines.push(``);
  lines.push(`class ContradictionHaltError(AssertionError):`);
  lines.push(`    """Raised when an assertion contradicts a cryptographically verified Arabic fact."""`);
  lines.push(``);
  lines.push(``);
  lines.push(`@dataclass(frozen=True)`);
  lines.push(`class Entity:`);
  lines.push(`    id: str`);
  lines.push(`    arabic_surface: str`);
  lines.push(`    gender: Literal["M", "F"]`);
  lines.push(``);

  for (const t of ast.types) {
    const parent = t.parentType ?? 'Entity';
    lines.push(``);
    lines.push(`@dataclass(frozen=True)`);
    lines.push(`class ${t.name}(${parent}):`);
    lines.push(`    """Arabic IR: ${t.arabicSurface} | Source: ${t.sourceFactId} (${t.proofHash.slice(0, 12)})"""`);
    lines.push(`    pass`);
  }

  lines.push(``);
  lines.push(``);
  lines.push(`@dataclass(frozen=True)`);
  lines.push(`class FactRecord:`);
  lines.push(`    predicate: PredicateName`);
  lines.push(`    subject: str`);
  lines.push(`    obj: str`);
  lines.push(`    polarity: Polarity = "POSITIVE"`);
  lines.push(`    arabic_ir: str = ""`);
  lines.push(`    proof_hash: str = ""`);
  lines.push(``);
  lines.push(``);
  lines.push(`@dataclass`);
  lines.push(`class MizanKnowledgeRuntime:`);
  lines.push(`    facts: List[FactRecord] = field(default_factory=list)`);
  lines.push(`    _index: Set[Tuple[str, str, str, str]] = field(default_factory=set)`);
  lines.push(``);
  lines.push(`    def assert_fact(self, fact: FactRecord) -> bool:`);
  lines.push(`        opposite: Polarity = "NEGATIVE" if fact.polarity == "POSITIVE" else "POSITIVE"`);
  lines.push(`        if (opposite, fact.predicate, fact.subject, fact.obj) in self._index:`);
  lines.push(`            raise ContradictionHaltError(`);
  lines.push(`                f"CONTRADICTION_HALT: {fact.polarity} {fact.predicate}({fact.subject}, {fact.obj}) conflicts with {opposite} fact."`);
  lines.push(`            )`);
  lines.push(`        key = (fact.polarity, fact.predicate, fact.subject, fact.obj)`);
  lines.push(`        if key in self._index:`);
  lines.push(`            return False`);
  lines.push(`        self._index.add(key)`);
  lines.push(`        self.facts.append(fact)`);
  lines.push(`        return True`);
  lines.push(``);
  lines.push(`    def reason(self, max_iterations: int = 8) -> int:`);
  lines.push(`        derived = 0`);
  lines.push(`        for _ in range(max_iterations):`);
  lines.push(`            added = 0`);
  lines.push(`            pos = [f for f in self.facts if f.polarity == "POSITIVE"]`);

  for (const r of ast.rules) {
    if (r.kind === 'implication') {
      lines.push(`            # Rule ${r.id}: ${r.formalNotation}`);
      lines.push(`            for f in pos:`);
      lines.push(`                if f.predicate == "${r.premisePredicate}":`);
      lines.push(`                    if self.assert_fact(FactRecord("${r.consequentPredicate}", f.subject, f.obj)):`);
      lines.push(`                        added += 1`);
    } else if (r.premiseRoot === 'IS_A' && r.consequentRoot === 'IS_A') {
      lines.push(`            # Rule ${r.id}: ${r.formalNotation}`);
      lines.push(`            for a in pos:`);
      lines.push(`                if a.predicate != "isA":`);
      lines.push(`                    continue`);
      lines.push(`                for b in pos:`);
      lines.push(`                    if b.predicate == "isA" and a.obj == b.subject and a.subject != b.obj:`);
      lines.push(`                        if self.assert_fact(FactRecord("isA", a.subject, b.obj)):`);
      lines.push(`                            added += 1`);
      lines.push(`                    if b.predicate == "inLocation" and a.obj == b.subject and a.subject != b.obj:`);
      lines.push(`                        if self.assert_fact(FactRecord("inLocation", a.subject, b.obj)):`);
      lines.push(`                            added += 1`);
    } else if (r.premiseRoot === 'IN' && r.consequentRoot === 'IN') {
      lines.push(`            # Rule ${r.id}: ${r.formalNotation}`);
      lines.push(`            for a in pos:`);
      lines.push(`                if a.predicate != "inLocation":`);
      lines.push(`                    continue`);
      lines.push(`                for b in pos:`);
      lines.push(`                    if b.predicate == "inLocation" and a.obj == b.subject and a.subject != b.obj:`);
      lines.push(`                        if self.assert_fact(FactRecord("inLocation", a.subject, b.obj)):`);
      lines.push(`                            added += 1`);
    } else {
      lines.push(`            # Rule ${r.id}: ${r.formalNotation}`);
      lines.push(`            for a in pos:`);
      lines.push(`                if a.predicate in ("isA", "inLocation"):`);
      lines.push(`                    continue`);
      const p2 = r.secondPremisePredicate ?? r.premisePredicate;
      const cond1 = r.premisePredicate === '*' ? 'True' : `a.predicate == "${r.premisePredicate}"`;
      const cond2 = p2 === '*' ? 'b.predicate == a.predicate' : `b.predicate == "${p2}"`;
      const cons = r.consequentPredicate === '*' ? 'a.predicate' : `"${r.consequentPredicate}"`;
      lines.push(`                if ${cond1}:`);
      lines.push(`                    for b in pos:`);
      lines.push(`                        if ${cond2} and a.obj == b.subject and a.subject != b.obj:`);
      lines.push(`                            if self.assert_fact(FactRecord(${cons}, a.subject, b.obj)):`);
      lines.push(`                                added += 1`);
    }
  }

  lines.push(`            derived += added`);
  lines.push(`            if added == 0:`);
  lines.push(`                break`);
  lines.push(`        return derived`);
  lines.push(``);
  lines.push(`    def holds(self, predicate: PredicateName, subject: str, obj: str) -> bool:`);
  lines.push(`        return ("POSITIVE", predicate, subject, obj) in self._index`);
  lines.push(``);
  lines.push(`    def is_a(self, subject: str, type_name: str) -> bool:`);
  lines.push(`        return self.holds("isA", subject, type_name)`);
  lines.push(``);
  lines.push(`    def is_in(self, subject: str, location: str) -> bool:`);
  lines.push(`        return self.holds("inLocation", subject, location)`);
  lines.push(``);
  lines.push(``);
  lines.push(`def create_verified_runtime() -> MizanKnowledgeRuntime:`);
  lines.push(`    rt = MizanKnowledgeRuntime()`);
  for (const f of ast.facts) {
    lines.push(`    # ${f.id}: ${f.arabicSentence} (SHA-256 ${f.proofHash.slice(0, 12)})`);
    lines.push(
      `    rt.assert_fact(FactRecord("${f.predicate}", ${escapeJs(f.subject)}, ${escapeJs(f.object)}, "${f.polarity}", ${escapeJs(f.arabicSentence)}, ${escapeJs(f.proofHash)}))`
    );
  }
  lines.push(`    rt.reason()`);
  lines.push(`    # Contradiction guard self-assertions`);
  for (const g of ast.guards.slice(0, 4)) {
    lines.push(
      `    assert ("${g.blockedPolarity}", "${g.predicate}", ${escapeJs(g.subject)}, ${escapeJs(g.object)}) not in rt._index`
    );
  }
  lines.push(`    return rt`);

  return lines.join('\n');
}

export function emitSqlFromAST(ast: CodeAST): string {
  const lines: string[] = [];
  lines.push(`-- Mīzān Deterministic SQL Schema & Recursive Inference Views (ZERO-LLM AST Emitter)`);
  lines.push(`-- Source KB: ${ast.generatedFromFactCount} verified Arabic facts, ${ast.activeRuleCount} active Horn rules`);
  lines.push(`-- Parent SHA-256 Seals: ${ast.parentFactHashes.length > 0 ? ast.parentFactHashes.map((h) => h.slice(0, 12)).join(', ') : 'NONE'}`);
  lines.push(``);
  lines.push(`CREATE TABLE IF NOT EXISTS entities (`);
  lines.push(`  entity_id      TEXT PRIMARY KEY,`);
  lines.push(`  arabic_surface TEXT NOT NULL,`);
  lines.push(`  gender         TEXT NOT NULL CHECK (gender IN ('M', 'F'))`);
  lines.push(`);`);
  lines.push(``);
  lines.push(`CREATE TABLE IF NOT EXISTS verified_facts (`);
  lines.push(`  fact_id         TEXT PRIMARY KEY,`);
  lines.push(`  clause_kind     TEXT NOT NULL CHECK (clause_kind IN ('VERBAL', 'IS_A', 'IN')),`);
  lines.push(`  predicate       TEXT NOT NULL,`);
  lines.push(`  verb_root       TEXT NOT NULL,`);
  lines.push(`  subject_id      TEXT NOT NULL REFERENCES entities(entity_id),`);
  lines.push(`  object_id       TEXT NOT NULL REFERENCES entities(entity_id),`);
  lines.push(`  arabic_sentence TEXT NOT NULL,`);
  lines.push(`  proof_hash      TEXT NOT NULL CHECK (length(proof_hash) = 64),`);
  lines.push(`  UNIQUE (predicate, subject_id, object_id)`);
  lines.push(`);`);
  lines.push(``);
  lines.push(`CREATE TABLE IF NOT EXISTS verified_negations (`);
  lines.push(`  negation_id     TEXT PRIMARY KEY,`);
  lines.push(`  predicate       TEXT NOT NULL,`);
  lines.push(`  verb_root       TEXT NOT NULL,`);
  lines.push(`  subject_id      TEXT NOT NULL REFERENCES entities(entity_id),`);
  lines.push(`  object_id       TEXT NOT NULL REFERENCES entities(entity_id),`);
  lines.push(`  arabic_sentence TEXT NOT NULL,`);
  lines.push(`  proof_hash      TEXT NOT NULL CHECK (length(proof_hash) = 64),`);
  lines.push(`  UNIQUE (predicate, subject_id, object_id)`);
  lines.push(`);`);
  lines.push(``);
  lines.push(`CREATE TABLE IF NOT EXISTS horn_rules (`);
  lines.push(`  rule_id              TEXT PRIMARY KEY,`);
  lines.push(`  rule_kind            TEXT NOT NULL CHECK (rule_kind IN ('implication', 'transitive_chain')),`);
  lines.push(`  premise_predicate    TEXT NOT NULL,`);
  lines.push(`  consequent_predicate TEXT NOT NULL,`);
  lines.push(`  formal_notation      TEXT NOT NULL,`);
  lines.push(`  rule_hash            TEXT NOT NULL`);
  lines.push(`);`);
  lines.push(``);
  lines.push(`-- Contradiction Guards: block polarity conflicts (P ∧ NOT(P)) at the database layer`);
  lines.push(`CREATE TRIGGER IF NOT EXISTS trg_block_positive_contradiction`);
  lines.push(`BEFORE INSERT ON verified_facts`);
  lines.push(`BEGIN`);
  lines.push(`  SELECT RAISE(ABORT, 'CONTRADICTION_HALT: Positive fact conflicts with verified negation')`);
  lines.push(`  WHERE EXISTS (`);
  lines.push(`    SELECT 1 FROM verified_negations n`);
  lines.push(`    WHERE n.predicate = NEW.predicate AND n.subject_id = NEW.subject_id AND n.object_id = NEW.object_id`);
  lines.push(`  );`);
  lines.push(`END;`);
  lines.push(``);
  lines.push(`CREATE TRIGGER IF NOT EXISTS trg_block_negative_contradiction`);
  lines.push(`BEFORE INSERT ON verified_negations`);
  lines.push(`BEGIN`);
  lines.push(`  SELECT RAISE(ABORT, 'CONTRADICTION_HALT: Negation conflicts with verified positive fact')`);
  lines.push(`  WHERE EXISTS (`);
  lines.push(`    SELECT 1 FROM verified_facts f`);
  lines.push(`    WHERE f.predicate = NEW.predicate AND f.subject_id = NEW.subject_id AND f.object_id = NEW.object_id`);
  lines.push(`  );`);
  lines.push(`END;`);
  lines.push(``);

  if (ast.entities.length > 0) {
    lines.push(`-- Verified Entities`);
    for (const e of ast.entities) {
      lines.push(
        `INSERT INTO entities (entity_id, arabic_surface, gender) VALUES ('${escapeSql(e.id)}', '${escapeSql(e.arabicSurface)}', '${e.gender}');`
      );
    }
    lines.push(``);
  }

  const posFacts = ast.facts.filter((f) => f.polarity === 'POSITIVE');
  if (posFacts.length > 0) {
    lines.push(`-- Verified Positive Facts`);
    for (const f of posFacts) {
      lines.push(
        `INSERT INTO verified_facts (fact_id, clause_kind, predicate, verb_root, subject_id, object_id, arabic_sentence, proof_hash) VALUES ('${escapeSql(f.id)}', '${f.kind}', '${escapeSql(f.predicate)}', '${escapeSql(f.verbRoot)}', '${escapeSql(f.subject)}', '${escapeSql(f.object)}', '${escapeSql(f.arabicSentence)}', '${escapeSql(f.proofHash)}');`
      );
    }
    lines.push(``);
  }

  const negFacts = ast.facts.filter((f) => f.polarity === 'NEGATIVE');
  if (negFacts.length > 0) {
    lines.push(`-- Verified Negation Guards`);
    for (const f of negFacts) {
      lines.push(
        `INSERT INTO verified_negations (negation_id, predicate, verb_root, subject_id, object_id, arabic_sentence, proof_hash) VALUES ('${escapeSql(f.id)}', '${escapeSql(f.predicate)}', '${escapeSql(f.verbRoot)}', '${escapeSql(f.subject)}', '${escapeSql(f.object)}', '${escapeSql(f.arabicSentence)}', '${escapeSql(f.proofHash)}');`
      );
    }
    lines.push(``);
  }

  if (ast.rules.length > 0) {
    lines.push(`-- Active Sealed Horn Rules`);
    for (const r of ast.rules) {
      lines.push(
        `INSERT INTO horn_rules (rule_id, rule_kind, premise_predicate, consequent_predicate, formal_notation, rule_hash) VALUES ('${escapeSql(r.id)}', '${r.kind}', '${escapeSql(r.premisePredicate)}', '${escapeSql(r.consequentPredicate)}', '${escapeSql(r.formalNotation)}', '${escapeSql(r.ruleHash)}');`
      );
    }
    lines.push(``);
  }

  lines.push(`-- Transitive IS-A Ontology Closure View (WITH RECURSIVE CTE)`);
  lines.push(`CREATE VIEW IF NOT EXISTS v_is_a_closure AS`);
  lines.push(`WITH RECURSIVE isa_chain(entity_id, ancestor_type, depth) AS (`);
  lines.push(`  SELECT subject_id, object_id, 1`);
  lines.push(`  FROM verified_facts`);
  lines.push(`  WHERE predicate = 'isA'`);
  lines.push(`  UNION`);
  lines.push(`  SELECT c.entity_id, f.object_id, c.depth + 1`);
  lines.push(`  FROM isa_chain c`);
  lines.push(`  JOIN verified_facts f ON f.predicate = 'isA' AND c.ancestor_type = f.subject_id`);
  lines.push(`  WHERE c.depth < 8 AND c.entity_id <> f.object_id`);
  lines.push(`)`);
  lines.push(`SELECT DISTINCT entity_id, ancestor_type, MIN(depth) AS min_depth`);
  lines.push(`FROM isa_chain`);
  lines.push(`GROUP BY entity_id, ancestor_type;`);
  lines.push(``);
  lines.push(`-- Transitive Spatial IN Containment Closure View (WITH RECURSIVE CTE)`);
  lines.push(`CREATE VIEW IF NOT EXISTS v_in_closure AS`);
  lines.push(`WITH RECURSIVE in_chain(entity_id, container_id, depth) AS (`);
  lines.push(`  SELECT subject_id, object_id, 1`);
  lines.push(`  FROM verified_facts`);
  lines.push(`  WHERE predicate = 'inLocation'`);
  lines.push(`  UNION`);
  lines.push(`  SELECT i.entity_id, f.object_id, i.depth + 1`);
  lines.push(`  FROM v_is_a_closure i`);
  lines.push(`  JOIN verified_facts f ON f.predicate = 'inLocation' AND i.ancestor_type = f.subject_id`);
  lines.push(`  WHERE i.min_depth < 8`);
  lines.push(`  UNION`);
  lines.push(`  SELECT c.entity_id, f.object_id, c.depth + 1`);
  lines.push(`  FROM in_chain c`);
  lines.push(`  JOIN verified_facts f ON f.predicate = 'inLocation' AND c.container_id = f.subject_id`);
  lines.push(`  WHERE c.depth < 8 AND c.entity_id <> f.object_id`);
  lines.push(`)`);
  lines.push(`SELECT DISTINCT entity_id, container_id, MIN(depth) AS min_depth`);
  lines.push(`FROM in_chain`);
  lines.push(`GROUP BY entity_id, container_id;`);

  return lines.join('\n');
}

// ============================================================================
// 3. Isomorphic Runnable JS + Human-Readable TS Test Synthesizer
// ============================================================================

export function emitRunnableJsAndTestsFromAST(ast: CodeAST): {
  runtimeJs: string;
  testHarnessJs: string;
  testCode: string;
} {
  // Pure JS runtime emitted directly from the same AST nodes for hermetic ts_test_runner execution
  const rtLines: string[] = [];
  rtLines.push(`class ContradictionHaltError extends Error {`);
  rtLines.push(`  constructor(msg) { super(msg); this.name = 'ContradictionHaltError'; }`);
  rtLines.push(`}`);
  rtLines.push(`class MizanKnowledgeRuntime {`);
  rtLines.push(`  constructor() { this.facts = []; this.seen = new Set(); }`);
  rtLines.push(`  keyOf(p, s, o, pol) { return pol + '::' + p + '::' + s + '::' + o; }`);
  rtLines.push(`  assertFact(fact) {`);
  rtLines.push(`    const opp = fact.polarity === 'POSITIVE' ? 'NEGATIVE' : 'POSITIVE';`);
  rtLines.push(`    if (this.seen.has(this.keyOf(fact.predicate, fact.subject, fact.object, opp))) {`);
  rtLines.push(`      throw new ContradictionHaltError('CONTRADICTION_HALT: ' + fact.polarity + ' ' + fact.predicate + '(' + fact.subject + ', ' + fact.object + ')');`);
  rtLines.push(`    }`);
  rtLines.push(`    const key = this.keyOf(fact.predicate, fact.subject, fact.object, fact.polarity);`);
  rtLines.push(`    if (this.seen.has(key)) return false;`);
  rtLines.push(`    this.seen.add(key);`);
  rtLines.push(`    this.facts.push(fact);`);
  rtLines.push(`    return true;`);
  rtLines.push(`  }`);
  rtLines.push(`  reason(maxIter = 8) {`);
  rtLines.push(`    let total = 0;`);
  rtLines.push(`    for (let i = 0; i < maxIter; i++) {`);
  rtLines.push(`      let added = 0;`);
  rtLines.push(`      const pos = this.facts.filter((f) => f.polarity === 'POSITIVE');`);

  for (const r of ast.rules) {
    if (r.kind === 'implication') {
      rtLines.push(`      for (const f of pos) { if (f.predicate === ${escapeJs(r.premisePredicate)}) { if (this.assertFact({ predicate: ${escapeJs(r.consequentPredicate)}, subject: f.subject, object: f.object, polarity: 'POSITIVE' })) added++; } }`);
    } else if (r.premiseRoot === 'IS_A' && r.consequentRoot === 'IS_A') {
      rtLines.push(`      for (const a of pos) { if (a.predicate !== 'isA') continue; for (const b of pos) { if (b.predicate === 'isA' && a.object === b.subject && a.subject !== b.object) { if (this.assertFact({ predicate: 'isA', subject: a.subject, object: b.object, polarity: 'POSITIVE' })) added++; } if (b.predicate === 'inLocation' && a.object === b.subject && a.subject !== b.object) { if (this.assertFact({ predicate: 'inLocation', subject: a.subject, object: b.object, polarity: 'POSITIVE' })) added++; } } }`);
    } else if (r.premiseRoot === 'IN' && r.consequentRoot === 'IN') {
      rtLines.push(`      for (const a of pos) { if (a.predicate !== 'inLocation') continue; for (const b of pos) { if (b.predicate === 'inLocation' && a.object === b.subject && a.subject !== b.object) { if (this.assertFact({ predicate: 'inLocation', subject: a.subject, object: b.object, polarity: 'POSITIVE' })) added++; } } }`);
    } else {
      const p2 = r.secondPremisePredicate ?? r.premisePredicate;
      const cond1 = r.premisePredicate === '*' ? 'true' : `a.predicate === ${escapeJs(r.premisePredicate)}`;
      const cond2 = p2 === '*' ? 'b.predicate === a.predicate' : `b.predicate === ${escapeJs(p2)}`;
      const cons = r.consequentPredicate === '*' ? 'a.predicate' : escapeJs(r.consequentPredicate);
      rtLines.push(`      for (const a of pos) { if (a.predicate === 'isA' || a.predicate === 'inLocation') continue; if (${cond1}) { for (const b of pos) { if (${cond2} && a.object === b.subject && a.subject !== b.object) { if (this.assertFact({ predicate: ${cons}, subject: a.subject, object: b.object, polarity: 'POSITIVE' })) added++; } } } }`);
    }
  }

  rtLines.push(`      total += added; if (added === 0) break;`);
  rtLines.push(`    }`);
  rtLines.push(`    return total;`);
  rtLines.push(`  }`);
  rtLines.push(`  holds(p, s, o) { return this.seen.has(this.keyOf(p, s, o, 'POSITIVE')); }`);
  rtLines.push(`  isA(s, t) { return this.holds('isA', s, t); }`);
  rtLines.push(`  isIn(s, l) { return this.holds('inLocation', s, l); }`);
  rtLines.push(`}`);
  rtLines.push(`function createVerifiedRuntime() {`);
  rtLines.push(`  const rt = new MizanKnowledgeRuntime();`);
  for (const f of ast.facts) {
    rtLines.push(
      `  rt.assertFact({ predicate: ${escapeJs(f.predicate)}, subject: ${escapeJs(f.subject)}, object: ${escapeJs(f.object)}, polarity: ${escapeJs(f.polarity)} });`
    );
  }
  rtLines.push(`  rt.reason();`);
  rtLines.push(`  return rt;`);
  rtLines.push(`}`);

  // Synthesize executable test harness + readable TypeScript test file from ast.tests
  const harnessLines: string[] = [];
  const readableTestLines: string[] = [];

  readableTestLines.push(`// Mīzān Deterministically Synthesized Unit Test Suite (${ast.tests.length} tests)`);
  readableTestLines.push(`// Executed live via tools.ts -> ts_test_runner sandbox`);
  readableTestLines.push(`import { createVerifiedRuntime } from './mizan_kb.generated';`);
  readableTestLines.push(``);

  for (const t of ast.tests) {
    if (t.assertionKind === 'isA') {
      harnessLines.push(
        `__test(${escapeJs(t.name)}, ${escapeJs(t.category)}, () => { const rt = createVerifiedRuntime(); __assert.isTrue(rt.isA(${escapeJs(t.subject)}, ${escapeJs(t.object)}), ${escapeJs(t.description)}); });`
      );
      readableTestLines.push(`test(${escapeJs(t.name)}, () => {`);
      readableTestLines.push(`  const rt = createVerifiedRuntime();`);
      readableTestLines.push(`  assert.isTrue(rt.isA(${escapeJs(t.subject)}, ${escapeJs(t.object)}));`);
      readableTestLines.push(`});`);
      readableTestLines.push(``);
    } else if (t.assertionKind === 'isIn') {
      harnessLines.push(
        `__test(${escapeJs(t.name)}, ${escapeJs(t.category)}, () => { const rt = createVerifiedRuntime(); __assert.isTrue(rt.isIn(${escapeJs(t.subject)}, ${escapeJs(t.object)}), ${escapeJs(t.description)}); });`
      );
      readableTestLines.push(`test(${escapeJs(t.name)}, () => {`);
      readableTestLines.push(`  const rt = createVerifiedRuntime();`);
      readableTestLines.push(`  assert.isTrue(rt.isIn(${escapeJs(t.subject)}, ${escapeJs(t.object)}));`);
      readableTestLines.push(`});`);
      readableTestLines.push(``);
    } else if (t.assertionKind === 'holds') {
      harnessLines.push(
        `__test(${escapeJs(t.name)}, ${escapeJs(t.category)}, () => { const rt = createVerifiedRuntime(); __assert.isTrue(rt.holds(${escapeJs(t.predicate)}, ${escapeJs(t.subject)}, ${escapeJs(t.object)}), ${escapeJs(t.description)}); });`
      );
      readableTestLines.push(`test(${escapeJs(t.name)}, () => {`);
      readableTestLines.push(`  const rt = createVerifiedRuntime();`);
      readableTestLines.push(`  assert.isTrue(rt.holds(${escapeJs(t.predicate)}, ${escapeJs(t.subject)}, ${escapeJs(t.object)}));`);
      readableTestLines.push(`});`);
      readableTestLines.push(``);
    } else if (t.assertionKind === 'throws_contradiction') {
      const pol = t.polarityToAttempt ?? 'NEGATIVE';
      harnessLines.push(
        `__test(${escapeJs(t.name)}, ${escapeJs(t.category)}, () => { const rt = createVerifiedRuntime(); __assert.throws(() => rt.assertFact({ predicate: ${escapeJs(t.predicate)}, subject: ${escapeJs(t.subject)}, object: ${escapeJs(t.object)}, polarity: ${escapeJs(pol)} }), /CONTRADICTION_HALT/, ${escapeJs(t.description)}); });`
      );
      readableTestLines.push(`test(${escapeJs(t.name)}, () => {`);
      readableTestLines.push(`  const rt = createVerifiedRuntime();`);
      readableTestLines.push(
        `  assert.throws(() => rt.assertFact({ predicate: ${escapeJs(t.predicate)}, subject: ${escapeJs(t.subject)}, object: ${escapeJs(t.object)}, polarity: ${escapeJs(pol)} }), /CONTRADICTION_HALT/);`
      );
      readableTestLines.push(`});`);
      readableTestLines.push(``);
    } else {
      harnessLines.push(
        `__test(${escapeJs(t.name)}, ${escapeJs(t.category)}, () => { const rt = createVerifiedRuntime(); rt.assertFact({ predicate: 'struck', subject: 'Musa', object: 'Isa', polarity: 'POSITIVE' }); __assert.throws(() => rt.assertFact({ predicate: 'struck', subject: 'Musa', object: 'Isa', polarity: 'NEGATIVE' }), /CONTRADICTION_HALT/); });`
      );
      readableTestLines.push(`test(${escapeJs(t.name)}, () => {`);
      readableTestLines.push(`  const rt = createVerifiedRuntime();`);
      readableTestLines.push(`  rt.assertFact({ predicate: 'struck', subject: 'Musa', object: 'Isa', polarity: 'POSITIVE' });`);
      readableTestLines.push(`  assert.throws(() => rt.assertFact({ predicate: 'struck', subject: 'Musa', object: 'Isa', polarity: 'NEGATIVE' }), /CONTRADICTION_HALT/);`);
      readableTestLines.push(`});`);
      readableTestLines.push(``);
    }
  }

  return {
    runtimeJs: rtLines.join('\n'),
    testHarnessJs: harnessLines.join('\n'),
    testCode: readableTestLines.join('\n'),
  };
}

export async function synthesizeCodeArtifact(
  target: CodeTargetLanguage,
  facts: VerifiedFact[],
  rules: HornRule[],
  corpus: LexiconCorpus,
  precomputedClosure?: InferenceClosureResult | null,
  installedSkills?: InstalledMarkdownSkill[]
): Promise<SynthesizedCodeArtifact> {
  const start = performance.now();
  const ast = await buildCodeAST(facts, rules, corpus, precomputedClosure);

  let code = '';
  let filename = '';
  let languageLabel = '';
  if (target === 'typescript') {
    code = emitTypeScriptFromAST(ast);
    filename = 'mizan_kb.generated.ts';
    languageLabel = 'TypeScript';
  } else if (target === 'python') {
    code = emitPythonFromAST(ast);
    filename = 'mizan_kb_generated.py';
    languageLabel = 'Python 3';
  } else {
    code = emitSqlFromAST(ast);
    filename = 'mizan_kb_schema.sql';
    languageLabel = 'SQL (DDL + Recursive CTE)';
  }

  const matchedSkills =
    installedSkills && installedSkills.length > 0
      ? matchRelevantSkills(`${target} ${filename} schema logic validation`, installedSkills, filename).map(
          (m) => m.skill
        )
      : [];
  const appliedSkillSlugs = matchedSkills.map((s) => s.slug);
  if (matchedSkills.length > 0) {
    const commentPrefix = target === 'typescript' ? '//' : target === 'python' ? '#' : '--';
    const headerLines = [
      `${commentPrefix} Applied Markdown Skills: ${appliedSkillSlugs.join(', ')}`,
      ...matchedSkills
        .flatMap((s) => s.directives.slice(0, 2).map((d) => `${commentPrefix}   [${d.polarity}] ${d.text}`))
        .slice(0, 4),
    ];
    code = `${headerLines.join('\n')}\n${code}`;
  }

  const skillComplianceAudit =
    matchedSkills.length > 0 ? await auditCodeAgainstSkills(code, matchedSkills, filename) : undefined;

  const { runtimeJs, testHarnessJs, testCode } = emitRunnableJsAndTestsFromAST(ast);

  const canonicalPreimage = canonicalStringify({
    astVersion: ast.version,
    code,
    filename,
    parentFactHashes: ast.parentFactHashes,
    appliedSkillSlugs,
    target,
    testCode,
  });
  const proofHash = await sha256Hex(canonicalPreimage);
  const generatedMs = Math.max(0.01, Number((performance.now() - start).toFixed(2)));

  return {
    id: `CODE-${target.toUpperCase()}-${proofHash.slice(0, 8)}`,
    target,
    filename,
    testFilename: 'mizan_kb.generated.test.ts',
    languageLabel,
    ast,
    code,
    testCode,
    runtimeJs,
    testHarnessJs,
    parentFactHashes: ast.parentFactHashes,
    canonicalPreimage,
    proofHash,
    generatedMs,
    ...(appliedSkillSlugs.length > 0 ? { appliedSkillSlugs } : {}),
    ...(skillComplianceAudit ? { skillComplianceAudit } : {}),
  };
}

export function toAuditableArtifact(artifact: SynthesizedCodeArtifact): AuditableCodeArtifact {
  return {
    id: artifact.id,
    label: `${artifact.filename} (${artifact.languageLabel})`,
    canonicalPreimage: artifact.canonicalPreimage,
    proofHash: artifact.proofHash,
  };
}

export async function executeSynthesizedTests(
  artifact: SynthesizedCodeArtifact
): Promise<TestRunnerResult> {
  return runSynthesizedTestSuite({
    runtimeJs: artifact.runtimeJs,
    testHarnessJs: artifact.testHarnessJs,
    parentFactHashes: artifact.parentFactHashes,
  });
}

// ============================================================================
// 4. Reverse Static Code Verifier (Code Snippet -> Arabic IR -> Core Guard)
// ============================================================================

function identifierToEnglishPhrase(ident: string, asPredicateNoun = false): string {
  const cleaned = ident.replace(/^["'`]|["'`]$/g, '').trim();
  const lower = cleaned.toLowerCase();
  if (lower === 'student') return asPredicateNoun ? 'a student' : 'the student';
  if (lower === 'human') return asPredicateNoun ? 'a human' : 'the human';
  if (lower === 'lesson') return 'the lesson';
  if (lower === 'dawn') return 'the dawn';
  if (lower === 'writer') return asPredicateNoun ? 'a writer' : 'the writer';
  if (lower === 'scholar') return asPredicateNoun ? 'a scholar' : 'the scholar';
  return cleaned;
}

function findFactPolarityConflict(
  facts: VerifiedFact[],
  verbRoot: string,
  subjectArabic: string,
  objectArabic: string,
  incomingPolarity: 'POSITIVE' | 'NEGATIVE'
): VerifiedFact | undefined {
  const subjKey = normalizeEntityKey(subjectArabic);
  const objKey = normalizeEntityKey(objectArabic);
  return facts.find(
    (f) =>
      (f.polarity ?? 'POSITIVE') !== incomingPolarity &&
      f.verbRoot === verbRoot &&
      normalizeEntityKey(f.subject) === subjKey &&
      normalizeEntityKey(f.object) === objKey
  );
}

/**
 * Parses user-pasted TypeScript, Python, or declarative code snippets deterministically
 * into Mīzān's Classical Arabic IR and checks them against:
 *   1. Mīzān's Arabic Clause Verifier (verifier.ts)
 *   2. Live Verified Fact Store Negation/Polarity Contradiction Guard
 *   3. Cycle & Semantic Contradiction Gatekeeper (ruleCompiler.ts)
 * Never calls any LLM. Seals the full audit with SHA-256.
 */
export async function verifyCodeSnippet(
  snippet: string,
  facts: VerifiedFact[],
  rules: HornRule[],
  corpus: LexiconCorpus,
  installedSkills?: InstalledMarkdownSkill[]
): Promise<StaticCodeVerificationResult> {
  const start = performance.now();
  const rawLines = snippet.split(/\r?\n/);
  const checks: StaticCodeCheckItem[] = [];

  for (let i = 0; i < rawLines.length; i++) {
    const lineNumber = i + 1;
    const stripped = rawLines[i]
      .replace(/\/\/.*$/, '')
      .replace(/#.*$/, '')
      .replace(/--.*$/, '')
      .trim();

    if (!stripped || stripped === '{' || stripped === '}' || stripped === 'pass') {
      continue;
    }

    // Pattern 1: TypeScript / Python class inheritance
    // e.g. `class Student extends Human {}` | `interface Student extends Human` | `class Student(Human):`
    const tsClassMatch = stripped.match(
      /^(?:export\s+)?(?:class|interface)\s+([A-Za-z_][A-Za-z0-9_]*)\s+extends\s+([A-Za-z_][A-Za-z0-9_]*)/i
    );
    const pyClassMatch = stripped.match(
      /^class\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(\s*([A-Za-z_][A-Za-z0-9_]*)\s*\)\s*:?$/i
    );
    const classMatch = tsClassMatch ?? pyClassMatch;

    if (classMatch) {
      const childIdent = classMatch[1];
      const parentIdent = classMatch[2];
      const englishClause = `${identifierToEnglishPhrase(childIdent, false)} is ${identifierToEnglishPhrase(parentIdent, true)}`;
      const compiled = compileEnglishToArabicIR(englishClause, corpus);

      if (!compiled.ok) {
        checks.push({
          lineNumber,
          sourceLine: stripped,
          kind: 'IS_A_CLASS',
          arabicIR: '',
          status: 'SYNTAX_HALT',
          detail: `Could not map class hierarchy "${childIdent} extends ${parentIdent}" into active Arabic lexicon: ${compiled.error}`,
        });
        continue;
      }

      const ver = verifySentence(compiled.arabicIR, corpus);
      if (ver.status !== 'VERIFIED' || !ver.winner) {
        checks.push({
          lineNumber,
          sourceLine: stripped,
          kind: 'IS_A_CLASS',
          arabicIR: compiled.arabicIR,
          status: 'CONFLICT_HALT',
          detail: ver.haltReason ?? `Arabic IS-A verifier rejected "${compiled.arabicIR}".`,
        });
        continue;
      }

      // Check circular subtype inheritance against existing IS_A facts (Parent IS_A Child)
      const reverseIsA = facts.find(
        (f) =>
          (f.polarity ?? 'POSITIVE') === 'POSITIVE' &&
          f.verbRoot === 'IS_A' &&
          normalizeEntityKey(f.subject) === normalizeEntityKey(ver.winner!.object.surface) &&
          normalizeEntityKey(f.object) === normalizeEntityKey(ver.winner!.subject.surface)
      );
      if (reverseIsA) {
        checks.push({
          lineNumber,
          sourceLine: stripped,
          kind: 'IS_A_CLASS',
          arabicIR: compiled.arabicIR,
          status: 'CONFLICT_HALT',
          detail: `Circular IS-A class hierarchy conflicts with committed fact ${reverseIsA.id} ("${reverseIsA.sentence}").`,
          conflictingFactId: reverseIsA.id,
          conflictingSentence: reverseIsA.sentence,
          conflictingProofHash: reverseIsA.proofHash,
        });
        continue;
      }

      const conflict = findFactPolarityConflict(
        facts,
        ver.winner.verb.root,
        ver.winner.subject.surface,
        ver.winner.object.surface,
        'POSITIVE'
      );
      if (conflict) {
        checks.push({
          lineNumber,
          sourceLine: stripped,
          kind: 'IS_A_CLASS',
          arabicIR: compiled.arabicIR,
          status: 'CONFLICT_HALT',
          detail: `Class hierarchy conflicts with committed negation ${conflict.id} ("${conflict.sentence}").`,
          conflictingFactId: conflict.id,
          conflictingSentence: conflict.sentence,
          conflictingProofHash: conflict.proofHash,
        });
        continue;
      }

      checks.push({
        lineNumber,
        sourceLine: stripped,
        kind: 'IS_A_CLASS',
        arabicIR: compiled.arabicIR,
        status: 'VERIFIED',
        detail: `VERIFIED (Consistent): Nominal IS-A clause "${compiled.arabicIR}" passed Arabic Nominative + Gender guards with 0 conflicts.`,
      });
      continue;
    }

    // Pattern 2: Horn Rule implication in TS or Python
    // e.g. `if (wrote(x, y)) knows(x, y);` | `if wrote(x, y): knows(x, y)` | `if (knows(x, y)) { wrote(x, y); }`
    const hornMatch = stripped.match(
      /^if\s*\(?\s*([A-Za-z_][A-Za-z0-9_]*)\s*\(\s*([A-Za-z_])\s*,\s*([A-Za-z_])\s*\)\s*\)?\s*[:{]?\s*([A-Za-z_][A-Za-z0-9_]*)\s*\(\s*([A-Za-z_])\s*,\s*([A-Za-z_])\s*\)\s*;?\s*\}?$/i
    );
    if (hornMatch) {
      const [, premPredRaw, p1, p2, consPredRaw, c1, c2] = hornMatch;
      const premInfo = PREDICATE_TO_EN_VERB[premPredRaw.toLowerCase()];
      const consInfo = PREDICATE_TO_EN_VERB[consPredRaw.toLowerCase()];

      if (!premInfo || !consInfo) {
        checks.push({
          lineNumber,
          sourceLine: stripped,
          kind: 'HORN_RULE',
          arabicIR: '',
          status: 'SYNTAX_HALT',
          detail: `Unknown predicate "${!premInfo ? premPredRaw : consPredRaw}" in Horn rule.`,
        });
        continue;
      }
      if (p1.toLowerCase() !== c1.toLowerCase() || p2.toLowerCase() !== c2.toLowerCase()) {
        checks.push({
          lineNumber,
          sourceLine: stripped,
          kind: 'HORN_RULE',
          arabicIR: '',
          status: 'SYNTAX_HALT',
          detail: `Variable binding mismatch (${p1}, ${p2}) -> (${c1}, ${c2}). Expected identical variable order.`,
        });
        continue;
      }

      const arabicIR = `إِذَا ${premInfo.root} X Y فَإِنَّهُ ${consInfo.root} X Y`;
      const gate = await validateAndSealRule(
        {
          name: `${premPredRaw} ⇒ ${consPredRaw}`,
          kind: 'implication',
          enabled: true,
          premiseRoot: premInfo.root,
          consequentRoot: consInfo.root,
          description: `Static code verification for "${stripped}"`,
          source: 'visual_builder',
        },
        rules,
        corpus,
        { skipDuplicateCheck: true }
      );

      if (gate.status === 'ACCEPTED') {
        checks.push({
          lineNumber,
          sourceLine: stripped,
          kind: 'HORN_RULE',
          arabicIR,
          status: 'VERIFIED',
          detail: `VERIFIED (Consistent): ${premInfo.root} ⇒ ${consInfo.root} passed Cycle & Contradiction Gatekeeper (0 cycles, 0 contradictions).`,
        });
      } else {
        checks.push({
          lineNumber,
          sourceLine: stripped,
          kind: 'HORN_RULE',
          arabicIR,
          status: 'CONFLICT_HALT',
          detail: gate.diagnostics[0] ?? 'Gatekeeper rejected rule.',
          cyclePath: gate.cyclePath,
          contradictionPair: gate.contradictionPair,
        });
      }
      continue;
    }

    // Pattern 3: Negated assertion — `assert(!struck(Musa, Isa))` | `assert not struck(Musa, Isa)` | `!struck(Musa, Isa)`
    const negAssertMatch = stripped.match(
      /^(?:(?:assert|expect)\s*\(\s*!|assert\s+not\s+|!)\s*([A-Za-z_][A-Za-z0-9_]*)\s*\(\s*["']?([A-Za-z0-9_\s]+?)["']?\s*,\s*["']?([A-Za-z0-9_\s]+?)["']?\s*\)\s*\)?\s*;?$/i
    );
    if (negAssertMatch) {
      const [, predRaw, arg1Raw, arg2Raw] = negAssertMatch;
      const predLower = predRaw.toLowerCase();
      const verbInfo = PREDICATE_TO_EN_VERB[predLower];
      if (!verbInfo) {
        checks.push({
          lineNumber,
          sourceLine: stripped,
          kind: 'NEGATED_ASSERTION',
          arabicIR: '',
          status: 'SYNTAX_HALT',
          detail: `Unsupported predicate "${predRaw}" in negated assertion.`,
        });
        continue;
      }

      const englishNeg = `${identifierToEnglishPhrase(arg1Raw)} did not ${verbInfo.base} ${identifierToEnglishPhrase(arg2Raw)}`;
      const compiled = compileEnglishToArabicIR(englishNeg, corpus);
      if (!compiled.ok) {
        checks.push({
          lineNumber,
          sourceLine: stripped,
          kind: 'NEGATED_ASSERTION',
          arabicIR: '',
          status: 'SYNTAX_HALT',
          detail: compiled.error ?? `Could not compile "${englishNeg}" into Arabic IR.`,
        });
        continue;
      }

      const ver = verifySentence(compiled.arabicIR, corpus);
      if (ver.status !== 'VERIFIED' || !ver.winner) {
        checks.push({
          lineNumber,
          sourceLine: stripped,
          kind: 'NEGATED_ASSERTION',
          arabicIR: compiled.arabicIR,
          status: 'CONFLICT_HALT',
          detail: ver.haltReason ?? `Arabic negation verifier rejected "${compiled.arabicIR}".`,
        });
        continue;
      }

      const conflict = findFactPolarityConflict(
        facts,
        ver.winner.verb.root,
        ver.winner.subject.surface,
        ver.winner.object.surface,
        'NEGATIVE'
      );
      if (conflict) {
        checks.push({
          lineNumber,
          sourceLine: stripped,
          kind: 'NEGATED_ASSERTION',
          arabicIR: compiled.arabicIR,
          status: 'CONFLICT_HALT',
          detail: `CONFLICT HALT: Negated assertion "${compiled.arabicIR}" directly contradicts verified fact ${conflict.id} ("${conflict.sentence}", SHA-256 ${conflict.proofHash.slice(0, 12)}…).`,
          conflictingFactId: conflict.id,
          conflictingSentence: conflict.sentence,
          conflictingProofHash: conflict.proofHash,
        });
        continue;
      }

      checks.push({
        lineNumber,
        sourceLine: stripped,
        kind: 'NEGATED_ASSERTION',
        arabicIR: compiled.arabicIR,
        status: 'VERIFIED',
        detail: `VERIFIED (Consistent): Negated Arabic IR "${compiled.arabicIR}" passed jussive guard and does not contradict live KB.`,
      });
      continue;
    }

    // Pattern 4: Positive assertion or predicate call — `assert(struck(Musa, Isa))` | `isA(Musa, Student)` | `inLocation(Musa, Muscat)`
    const posAssertMatch = stripped.match(
      /^(?:(?:assert|expect)\s*\(\s*)?([A-Za-z_][A-Za-z0-9_]*)\s*\(\s*["']?([A-Za-z0-9_\s]+?)["']?\s*,\s*["']?([A-Za-z0-9_\s]+?)["']?\s*\)\s*\)?\s*;?$/i
    );
    if (posAssertMatch) {
      const [, predRaw, arg1Raw, arg2Raw] = posAssertMatch;
      const predLower = predRaw.toLowerCase();
      let englishStmt = '';

      if (predLower === 'isa' || predLower === 'is_a') {
        englishStmt = `${identifierToEnglishPhrase(arg1Raw, false)} is ${identifierToEnglishPhrase(arg2Raw, true)}`;
      } else if (predLower === 'inlocation' || predLower === 'isin' || predLower === 'is_in' || predLower === 'in') {
        englishStmt = `${identifierToEnglishPhrase(arg1Raw, false)} is in ${identifierToEnglishPhrase(arg2Raw, false)}`;
      } else {
        const verbInfo = PREDICATE_TO_EN_VERB[predLower];
        if (!verbInfo) {
          checks.push({
            lineNumber,
            sourceLine: stripped,
            kind: 'POSITIVE_FACT',
            arabicIR: '',
            status: 'SYNTAX_HALT',
            detail: `Unsupported predicate "${predRaw}". Use isA, inLocation, or known verbs (struck, wrote, knows, studied, sought, split, spared, harmed).`,
          });
          continue;
        }
        englishStmt = `${identifierToEnglishPhrase(arg1Raw, false)} ${verbInfo.past} ${identifierToEnglishPhrase(arg2Raw, false)}`;
      }

      const compiled = compileEnglishToArabicIR(englishStmt, corpus);
      if (!compiled.ok) {
        checks.push({
          lineNumber,
          sourceLine: stripped,
          kind: 'POSITIVE_FACT',
          arabicIR: '',
          status: 'SYNTAX_HALT',
          detail: compiled.error ?? `Could not compile "${englishStmt}" to Arabic IR.`,
        });
        continue;
      }

      const ver = verifySentence(compiled.arabicIR, corpus);
      if (ver.status !== 'VERIFIED' || !ver.winner) {
        checks.push({
          lineNumber,
          sourceLine: stripped,
          kind: 'POSITIVE_FACT',
          arabicIR: compiled.arabicIR,
          status: 'CONFLICT_HALT',
          detail: ver.haltReason ?? `Arabic core rejected "${compiled.arabicIR}".`,
        });
        continue;
      }

      const conflict = findFactPolarityConflict(
        facts,
        ver.winner.verb.root,
        ver.winner.subject.surface,
        ver.winner.object.surface,
        'POSITIVE'
      );
      if (conflict) {
        checks.push({
          lineNumber,
          sourceLine: stripped,
          kind: 'POSITIVE_FACT',
          arabicIR: compiled.arabicIR,
          status: 'CONFLICT_HALT',
          detail: `CONFLICT HALT: Positive assertion "${compiled.arabicIR}" contradicts committed negation ${conflict.id} ("${conflict.sentence}", SHA-256 ${conflict.proofHash.slice(0, 12)}…).`,
          conflictingFactId: conflict.id,
          conflictingSentence: conflict.sentence,
          conflictingProofHash: conflict.proofHash,
        });
        continue;
      }

      checks.push({
        lineNumber,
        sourceLine: stripped,
        kind: 'POSITIVE_FACT',
        arabicIR: compiled.arabicIR,
        status: 'VERIFIED',
        detail: `VERIFIED (Consistent): Compiled to Arabic IR "${compiled.arabicIR}" and verified with 0 KB contradictions.`,
      });
      continue;
    }

    // Pattern 5: Direct Arabic conditional rule
    if (/[\u0600-\u06FF]/.test(stripped) && stripped.includes('إِذَا')) {
      const gate = await compileArabicConditionalRule(stripped, rules, corpus);
      checks.push({
        lineNumber,
        sourceLine: stripped,
        kind: 'HORN_RULE',
        arabicIR: stripped,
        status: gate.status === 'ACCEPTED' ? 'VERIFIED' : 'CONFLICT_HALT',
        detail: gate.diagnostics[0] ?? gate.status,
        cyclePath: gate.cyclePath,
        contradictionPair: gate.contradictionPair,
      });
      continue;
    }

    // Unsupported line
    checks.push({
      lineNumber,
      sourceLine: stripped,
      kind: 'UNKNOWN',
      arabicIR: '',
      status: 'SYNTAX_HALT',
      detail:
        'Unrecognized code construct. Supported forms: `class A extends B {}`, `class A(B):`, `assert(!pred(X, Y))`, `pred(X, Y)`, `if (predA(x, y)) predB(x, y)`.',
    });
  }

  if (checks.length === 0) {
    checks.push({
      lineNumber: 1,
      sourceLine: '',
      kind: 'UNKNOWN',
      arabicIR: '',
      status: 'SYNTAX_HALT',
      detail: 'No verifiable statements found in snippet.',
    });
  }

  let skillComplianceAudit: SkillComplianceAudit | undefined;
  const enabledSkills = (installedSkills ?? []).filter((s) => s.enabled);
  if (enabledSkills.length > 0) {
    skillComplianceAudit = await auditCodeAgainstSkills(snippet, enabledSkills);
    for (const v of skillComplianceAudit.violations) {
      const ln = v.lineNumber ?? 1;
      checks.push({
        lineNumber: ln,
        sourceLine: (rawLines[ln - 1] ?? '').trim() || snippet.slice(0, 96),
        kind: 'SKILL_GUARD',
        arabicIR: '',
        status: 'CONFLICT_HALT',
        detail: `[${v.skillSlug}/${v.ruleId}] ${v.detail}`,
      });
    }
  }

  const verifiedCount = checks.filter((c) => c.status === 'VERIFIED').length;
  const conflictCount = checks.filter((c) => c.status === 'CONFLICT_HALT').length;
  const syntaxErrorCount = checks.filter((c) => c.status === 'SYNTAX_HALT').length;

  const overallStatus: StaticCodeVerificationResult['overallStatus'] =
    conflictCount > 0 ? 'CONFLICT_HALT' : syntaxErrorCount > 0 ? 'SYNTAX_HALT' : 'VERIFIED';

  const parentFactHashes = Array.from(new Set(facts.map((f) => f.proofHash))).sort();
  const payload = canonicalStringify({
    checks: checks.map((c) => ({
      arabicIR: c.arabicIR,
      conflictingFactId: c.conflictingFactId ?? null,
      kind: c.kind,
      lineNumber: c.lineNumber,
      status: c.status,
    })),
    overallStatus,
    parentFactHashes,
    skillAuditHash: skillComplianceAudit?.auditSha256 ?? null,
  });
  const proofHash = await sha256Hex(payload);
  const durationMs = Math.max(0.01, Number((performance.now() - start).toFixed(2)));

  return {
    overallStatus,
    checkedCount: checks.length,
    verifiedCount,
    conflictCount,
    syntaxErrorCount,
    checks,
    parentFactHashes,
    proofHash,
    durationMs,
    ...(skillComplianceAudit ? { skillComplianceAudit } : {}),
  };
}
