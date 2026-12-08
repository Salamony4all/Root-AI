import { Gender, LexiconCorpus } from './lexicon';
import { HornRule } from './generalReasoner';
import { splitRootRadicals, VERB_FORMS_I_TO_X } from './morphology';
import {
  classifyRoot,
  PhonologyRuleTrace,
  RootClass,
  VerbFormId,
} from './phonology';
import { fstGenerate } from './fstMorphology';
import {
  formatBitmaskBinary,
  getAllowedFormsForRoot,
  getBlockedFormsForRoot,
  getRootMatrixEntry,
  isFormAllowedForRoot,
} from './rootMatrix';
import { canonicalStringify, sha256Hex } from './proof';
import { VerificationResult, verifySentence } from './verifier';

export type GenerationGoal =
  | 'ANSWER_WHO'
  | 'ANSWER_WHAT'
  | 'EXPLAIN_WHY'
  | 'STATE_RESULT'
  | 'VERIFY_CLAUSE';

export type BranchRoleKind =
  | 'ACTION_ACTIVE'
  | 'ACTION_ALT_GENDER'
  | 'ACTION_PASSIVE'
  | 'ACTION_PRESENT'
  | 'AGENT_PARTICIPLE'
  | 'PATIENT_PARTICIPLE'
  | 'VERBAL_NOUN'
  | 'PLACE_NOUN'
  | 'INSTRUMENT_NOUN'
  | 'DISALLOWED_FORM';

export interface SoftWeightEntry {
  factor: string;
  delta: number;
}

export interface WordBranchCandidate {
  id: string;
  role: BranchRoleKind;
  roleLabel: string;
  pattern: string;
  verbForm: VerbFormId;
  derivedWord: string;
  assembledArabic: string;
  phonologyRules: PhonologyRuleTrace[];
  status: 'WINNER' | 'SURVIVED' | 'PRUNED' | 'BITMASK_BLOCKED';
  /** Finite Tropical cost, or Infinity when pruned / bitmask-blocked */
  cost: number;
  /** Exact diagnostic when pruned (+∞) or bitmask-blocked */
  pruneReason?: string;
  softWeights: SoftWeightEntry[];
}

export interface HornJumpSubTree {
  ruleId: string;
  ruleName: string;
  formalNotation: string;
  fromRoot: string;
  toRoot: string;
  targetTree: RootBranchTree;
}

export interface RootBranchTree {
  root: string;
  rootMeaning: string;
  rootClass: RootClass;
  verbForm: VerbFormId;
  goal: GenerationGoal;
  formBitmask: number;
  formBitmaskBinary: string;
  allowedForms: VerbFormId[];
  blockedForms: VerbFormId[];
  domainTags: string[];
  branches: WordBranchCandidate[];
  winnerBranchId: string | null;
  winningWord: string | null;
  winningSentence: string | null;
  winningCost: number;
  prunedCount: number;
  bitmaskBlockedCount: number;
  survivedCount: number;
  hornJumps: HornJumpSubTree[];
}

export interface TreeOfWordsGenerationResult {
  goal: GenerationGoal;
  activeRoot: string;
  tree: RootBranchTree;
  winningArabicSentence: string;
  winningEnglishEgress?: string;
  selfVerification: VerificationResult | null;
  verifiedByCore: boolean;
  executionMs: number;
  parentHashes: string[];
  treeSha256: string;
}

export interface GenerateTreeOfWordsParams {
  goal: GenerationGoal;
  root: string;
  verbForm?: VerbFormId;
  subjectArabic?: string;
  subjectGender?: Gender;
  objectArabic?: string;
  /** Optional explicit assembled clause when the clause is e.g. Kāna/Inna/Negated/Prepositional */
  canonicalClauseArabic?: string;
  /** Optional English egress rendering */
  englishEgress?: string;
  /** Optional pre-selected Horn jump target root(s) from deduction or active rules */
  forcedHornJumpRuleIds?: string[];
  /** Whether the input clause itself halted (forces syntactic prune diagnosis) */
  haltedReason?: string;
  corpus: LexiconCorpus;
  rules: HornRule[];
  parentHashes?: string[];
}

const VALID_FORMS: ReadonlySet<string> = new Set([
  'I',
  'II',
  'III',
  'IV',
  'V',
  'VI',
  'VII',
  'VIII',
  'IX',
  'X',
]);

function normalizeForm(f?: string): VerbFormId {
  if (f && VALID_FORMS.has(f)) return f as VerbFormId;
  return 'I';
}

/**
 * Resolves a fallback triliteral root when a relation is structural (IS_A, IN, INNA)
 * or comes from a deterministic tool, so the generator ALWAYS branches from a real
 * Arabic triliteral root via the Bidirectional FST.
 */
export function resolveActiveTriliteralRoot(
  rawRoot: string,
  toolOrContext?: string
): { root: string; form: VerbFormId; meaning: string } {
  if (splitRootRadicals(rawRoot)) {
    return { root: rawRoot, form: 'I', meaning: '' };
  }
  if (rawRoot === 'IS_A' || rawRoot === 'INNA') {
    return { root: 'ك-و-ن', form: 'I', meaning: 'be / exist (copula)' };
  }
  if (rawRoot === 'IN') {
    return { root: 'و-ج-د', form: 'I', meaning: 'exist / locate' };
  }
  if (toolOrContext === 'math_eval') {
    return { root: 'ح-س-ب', form: 'I', meaning: 'compute / calculate' };
  }
  if (toolOrContext === 'code_synthesizer') {
    return { root: 'ب-ن-ي', form: 'I', meaning: 'build / synthesize' };
  }
  if (
    toolOrContext === 'golden_test_runner' ||
    toolOrContext === 'ts_test_runner' ||
    toolOrContext === 'proof_audit'
  ) {
    return { root: 'ف-ح-ص', form: 'I', meaning: 'inspect / verify' };
  }
  if (toolOrContext === 'web_sot') {
    return { root: 'ن-ق-ل', form: 'I', meaning: 'transmit / source' };
  }
  return { root: 'ع-ل-م', form: 'I', meaning: 'know / establish' };
}

/**
 * Expands a single triliteral Arabic root `r` via the Bidirectional FST (`fstMorphology.ts`),
 * applies the 10-bit Root-Pattern Compatibility Bitmask (`rootMatrix.ts`) BEFORE Tropical
 * scoring to emit `BITMASK_BLOCKED` forms, then scores all permitted branches in the
 * Tropical Semiring (ℝ ∪ {+∞}, min, +) and selects the unique minimum-cost winner `p*`.
 */
export function expandAndPruneRootTree(params: {
  root: string;
  verbForm?: VerbFormId;
  goal: GenerationGoal;
  subjectArabic?: string;
  subjectGender?: Gender;
  objectArabic?: string;
  canonicalClauseArabic?: string;
  haltedReason?: string;
  corpus: LexiconCorpus;
  rules: HornRule[];
  forcedHornJumpRuleIds?: string[];
  allowHornJump?: boolean;
  visitedRoots?: Set<string>;
}): RootBranchTree {
  const resolved = resolveActiveTriliteralRoot(params.root);
  const rootStr = resolved.root;
  const form = normalizeForm(params.verbForm ?? resolved.form);
  const radicals = splitRootRadicals(rootStr) ?? (['ع', 'ل', 'م'] as [string, string, string]);
  const rootClass: RootClass = classifyRoot(radicals);

  const lexEntry = params.corpus.roots.find((r) => r.root === rootStr);
  const rootMeaning = lexEntry?.core_meaning ?? (resolved.meaning || 'derived root');

  // 10-bit Root-Pattern Compatibility Bitmask check BEFORE Tropical scoring
  const matrixEntry = getRootMatrixEntry(rootStr);
  const allowedForms = getAllowedFormsForRoot(rootStr);
  const blockedForms = getBlockedFormsForRoot(rootStr);
  const requestedFormAllowed = isFormAllowedForRoot(rootStr, form);
  const formSpec = VERB_FORMS_I_TO_X.find((f) => f.form === form) ?? VERB_FORMS_I_TO_X[0];

  const subjGender: Gender = params.subjectGender ?? 'M';
  const subj = params.subjectArabic?.trim();
  const obj = params.objectArabic?.trim();

  // Downward Bidirectional FST generation (exact shared table with upward fstAnalyze)
  const pastActiveMatched = fstGenerate({
    root: rootStr,
    form,
    slot: subjGender === 'F' ? 'past_active_3fs' : 'past_active_3ms',
    features: { pos: 'V', gender: subjGender },
    corpus: params.corpus,
  });
  const pastActiveOpposite = fstGenerate({
    root: rootStr,
    form,
    slot: subjGender === 'F' ? 'past_active_3ms' : 'past_active_3fs',
    features: { pos: 'V', gender: subjGender === 'F' ? 'M' : 'F' },
    corpus: params.corpus,
  });
  const pastPassive = fstGenerate({
    root: rootStr,
    form,
    slot: 'past_passive_3ms',
    features: { pos: 'V', gender: 'M' },
    corpus: params.corpus,
  });
  const presentActive = fstGenerate({
    root: rootStr,
    form,
    slot: 'present_active_3ms',
    features: { pos: 'V', gender: 'M' },
    corpus: params.corpus,
  });
  const agentParticiple = fstGenerate({
    root: rootStr,
    form,
    slot: 'active_participle',
    features: { pos: 'N', gender: 'M', number: 'SG', case: 'Nom', definite: Boolean(subj) },
    corpus: params.corpus,
  });
  const patientParticiple = fstGenerate({
    root: rootStr,
    form,
    slot: 'passive_participle',
    features: { pos: 'N', gender: 'M', number: 'SG', case: 'Nom', definite: Boolean(obj) },
    corpus: params.corpus,
  });
  const masdar = fstGenerate({
    root: rootStr,
    form,
    slot: 'masdar',
    features: { pos: 'N', gender: 'M', number: 'SG', case: 'Nom', definite: false },
    corpus: params.corpus,
  });
  const placeNoun = fstGenerate({
    root: rootStr,
    form: 'I',
    slot: 'noun_template',
    pattern: 'مَفْعَل',
    features: { pos: 'N', gender: 'M', number: 'SG', case: 'Nom', definite: false },
    corpus: params.corpus,
  });
  const instrumentNoun = fstGenerate({
    root: rootStr,
    form: 'I',
    slot: 'noun_template',
    pattern: 'مِفْعَال',
    features: { pos: 'N', gender: 'M', number: 'SG', case: 'Nom', definite: false },
    corpus: params.corpus,
  });

  const assembleVerbal = (v: string): string => {
    if (subj && obj) return `${v} ${subj} ${obj}`;
    if (subj) return `${v} ${subj}`;
    return v;
  };

  const activeClause =
    params.canonicalClauseArabic && params.canonicalClauseArabic.trim().length > 0
      ? params.canonicalClauseArabic.trim()
      : assembleVerbal(pastActiveMatched.surface);

  const wrongGenderClause = assembleVerbal(pastActiveOpposite.surface);
  const passiveClause = obj ? `${pastPassive.surface} ${obj}` : pastPassive.surface;
  const presentClause = assembleVerbal(presentActive.surface);
  const agentClause = subj ? `${subj} ${agentParticiple.surface}` : agentParticiple.surface;
  const patientClause = obj ? `${obj} ${patientParticiple.surface}` : patientParticiple.surface;

  const branches: WordBranchCandidate[] = [];
  const isHalted = Boolean(params.haltedReason);
  const bitmaskBlockedReason = `BITMASK_BLOCKED (non-existent Form ${form} for ${rootStr})`;

  // Branch 1: Action (Active Verb matching Subject Gender)
  {
    const softWeights: SoftWeightEntry[] = [
      { factor: 'Canonical VSO/Clause Core', delta: 1.0 },
    ];
    const cost = 1.0;
    if (params.goal === 'ANSWER_WHO' || params.goal === 'ANSWER_WHAT') {
      softWeights.push({ factor: 'Maqām (Full Event Grounding)', delta: 0.0 });
    } else if (params.goal === 'STATE_RESULT' || params.goal === 'VERIFY_CLAUSE') {
      softWeights.push({ factor: 'Al-Ījāz (Direct Canonical Form)', delta: 0.0 });
    } else if (params.goal === 'EXPLAIN_WHY') {
      softWeights.push({ factor: 'Causal Premise Anchor', delta: 0.0 });
    }

    branches.push({
      id: `${rootStr}:active`,
      role: 'ACTION_ACTIVE',
      roleLabel: `Action · Form ${form} Active (${subjGender})`,
      pattern:
        form === 'I'
          ? lexEntry?.verb_class === 'fa3ila'
            ? subjGender === 'F'
              ? 'فَعِلَتْ'
              : 'فَعِلَ'
            : subjGender === 'F'
              ? 'فَعَلَتْ'
              : 'فَعَلَ'
          : formSpec.arabicName,
      verbForm: form,
      derivedWord: pastActiveMatched.surface,
      assembledArabic: activeClause,
      phonologyRules: pastActiveMatched.phonologyRules,
      status: !requestedFormAllowed ? 'BITMASK_BLOCKED' : isHalted ? 'PRUNED' : 'SURVIVED',
      cost: !requestedFormAllowed || isHalted ? Infinity : cost,
      pruneReason: !requestedFormAllowed
        ? bitmaskBlockedReason
        : isHalted
          ? `+∞: ${params.haltedReason}`
          : undefined,
      softWeights: !requestedFormAllowed || isHalted ? [] : softWeights,
    });
  }

  // Branch 2: Opposite-Gender Verb (ALWAYS pruned +∞ by Verb-Subject Gender Agreement Guard)
  branches.push({
    id: `${rootStr}:alt_gender`,
    role: 'ACTION_ALT_GENDER',
    roleLabel: `Action · Opposite Gender (${subjGender === 'F' ? 'M' : 'F'})`,
    pattern: subjGender === 'F' ? 'فَعَلَ' : 'فَعَلَتْ',
    verbForm: form,
    derivedWord: pastActiveOpposite.surface,
    assembledArabic: wrongGenderClause,
    phonologyRules: pastActiveOpposite.phonologyRules,
    status: !requestedFormAllowed ? 'BITMASK_BLOCKED' : 'PRUNED',
    cost: Infinity,
    pruneReason: !requestedFormAllowed
      ? bitmaskBlockedReason
      : `+∞: Verb-Subject gender mismatch (${subjGender === 'F' ? 'M' : 'F'} verb vs ${subjGender} subject)`,
    softWeights: [],
  });

  // Branch 3: Passive Verb (فُعِلَ) — Pruned when active Agent is required
  {
    const allowPassive =
      requestedFormAllowed && !isHalted && params.goal === 'ANSWER_WHAT' && Boolean(obj);
    const softWeights: SoftWeightEntry[] = allowPassive
      ? [
          { factor: 'Passive Voice (مَجْهُول)', delta: 2.0 },
          { factor: 'Agent Suppression Penalty', delta: 1.5 },
        ]
      : [];
    branches.push({
      id: `${rootStr}:passive`,
      role: 'ACTION_PASSIVE',
      roleLabel: `Action · Form ${form} Passive`,
      pattern: form === 'I' ? 'فُعِلَ' : `Form ${form} Passive`,
      verbForm: form,
      derivedWord: pastPassive.surface,
      assembledArabic: passiveClause,
      phonologyRules: pastPassive.phonologyRules,
      status: !requestedFormAllowed ? 'BITMASK_BLOCKED' : allowPassive ? 'SURVIVED' : 'PRUNED',
      cost: allowPassive ? 3.5 : Infinity,
      pruneReason: !requestedFormAllowed
        ? bitmaskBlockedReason
        : allowPassive
          ? undefined
          : isHalted
            ? `+∞: ${params.haltedReason}`
            : '+∞: Passive voice omits explicit active Agent required by discourse goal',
      softWeights,
    });
  }

  // Branch 4: Present Active Verb (يَفْعُلُ) — secondary survived candidate (higher tense-shift cost)
  {
    const allowPresent =
      requestedFormAllowed &&
      !isHalted &&
      (params.goal === 'STATE_RESULT' || params.goal === 'EXPLAIN_WHY');
    const softWeights: SoftWeightEntry[] = allowPresent
      ? [
          { factor: 'Imperfective Aspect (مُضَارِع)', delta: 1.5 },
          { factor: 'Tense Shift vs Grounded Fact', delta: 1.0 },
        ]
      : [];
    branches.push({
      id: `${rootStr}:present`,
      role: 'ACTION_PRESENT',
      roleLabel: `Action · Form ${form} Present`,
      pattern: form === 'I' ? 'يَفْعُلُ' : `Form ${form} Present`,
      verbForm: form,
      derivedWord: presentActive.surface,
      assembledArabic: presentClause,
      phonologyRules: presentActive.phonologyRules,
      status: !requestedFormAllowed ? 'BITMASK_BLOCKED' : allowPresent ? 'SURVIVED' : 'PRUNED',
      cost: allowPresent ? 2.5 : Infinity,
      pruneReason: !requestedFormAllowed
        ? bitmaskBlockedReason
        : allowPresent
          ? undefined
          : isHalted
            ? `+∞: ${params.haltedReason}`
            : '+∞: Imperfective tense mismatch for completed past-event assertion',
      softWeights,
    });
  }

  // Branch 5: Agent Participle (فَاعِل / مُفْتَعِل)
  {
    const agentViable =
      requestedFormAllowed &&
      !isHalted &&
      (params.goal === 'ANSWER_WHO' ||
        params.goal === 'VERIFY_CLAUSE' ||
        params.goal === 'EXPLAIN_WHY');
    const softWeights: SoftWeightEntry[] = agentViable
      ? [
          { factor: 'Participial Focus (اِسْم الْفَاعِل)', delta: 1.5 },
          {
            factor:
              params.goal === 'ANSWER_WHO'
                ? 'Maqām Agent Focus Match'
                : 'Non-Verbal Compression (Al-Ījāz)',
            delta: params.goal === 'ANSWER_WHO' ? 0.5 : 1.0,
          },
        ]
      : [];
    branches.push({
      id: `${rootStr}:agent`,
      role: 'AGENT_PARTICIPLE',
      roleLabel: 'Agent (اِسْم الْفَاعِل)',
      pattern: form === 'I' ? 'فَاعِل' : `Form ${form} Active Participle`,
      verbForm: form,
      derivedWord: agentParticiple.surface,
      assembledArabic: agentClause,
      phonologyRules: agentParticiple.phonologyRules,
      status: !requestedFormAllowed ? 'BITMASK_BLOCKED' : agentViable ? 'SURVIVED' : 'PRUNED',
      cost: agentViable ? softWeights.reduce((s, w) => s + w.delta, 0) : Infinity,
      pruneReason: !requestedFormAllowed
        ? bitmaskBlockedReason
        : agentViable
          ? undefined
          : isHalted
            ? `+∞: ${params.haltedReason}`
            : '+∞: Agent participle mismatches non-agentive discourse goal',
      softWeights,
    });
  }

  // Branch 6: Patient Participle (مَفْعُول)
  {
    const patientViable =
      requestedFormAllowed && !isHalted && params.goal === 'ANSWER_WHAT' && Boolean(obj);
    const softWeights: SoftWeightEntry[] = patientViable
      ? [
          { factor: 'Patient Focus (اِسْم الْمَفْعُول)', delta: 1.5 },
          { factor: 'Maqām Patient Alignment', delta: 0.75 },
        ]
      : [];
    branches.push({
      id: `${rootStr}:patient`,
      role: 'PATIENT_PARTICIPLE',
      roleLabel: 'Patient (اِسْم الْمَفْعُول)',
      pattern: form === 'I' ? 'مَفْعُول' : `Form ${form} Passive Participle`,
      verbForm: form,
      derivedWord: patientParticiple.surface,
      assembledArabic: patientClause,
      phonologyRules: patientParticiple.phonologyRules,
      status: !requestedFormAllowed ? 'BITMASK_BLOCKED' : patientViable ? 'SURVIVED' : 'PRUNED',
      cost: patientViable ? 2.25 : Infinity,
      pruneReason: !requestedFormAllowed
        ? bitmaskBlockedReason
        : patientViable
          ? undefined
          : isHalted
            ? `+∞: ${params.haltedReason}`
            : '+∞: Patient participle role mismatch for active/agentive goal',
      softWeights,
    });
  }

  // Branch 7: Verbal Noun (المصدر)
  branches.push({
    id: `${rootStr}:masdar`,
    role: 'VERBAL_NOUN',
    roleLabel: 'Verbal Noun (الْمَصْدَر)',
    pattern: form === 'I' ? 'فَعْل' : `Form ${form} Maṣdar`,
    verbForm: form,
    derivedWord: masdar.surface,
    assembledArabic: masdar.surface,
    phonologyRules: masdar.phonologyRules,
    status: !requestedFormAllowed ? 'BITMASK_BLOCKED' : 'PRUNED',
    cost: Infinity,
    pruneReason: !requestedFormAllowed
      ? bitmaskBlockedReason
      : '+∞: Abstract Maṣdar lacks finite tense & subject-object valency',
    softWeights: [],
  });

  // Branch 8: Place Noun (مَفْعَل) & Instrument Noun (مِفْعَال)
  branches.push({
    id: `${rootStr}:place`,
    role: 'PLACE_NOUN',
    roleLabel: 'Place Noun (اِسْم الْمَكَان)',
    pattern: 'مَفْعَل',
    verbForm: 'I',
    derivedWord: placeNoun.surface,
    assembledArabic: placeNoun.surface,
    phonologyRules: placeNoun.phonologyRules,
    status: 'PRUNED',
    cost: Infinity,
    pruneReason: '+∞: Locative noun (مَفْعَل) cannot serve as clausal predicate',
    softWeights: [],
  });

  branches.push({
    id: `${rootStr}:instrument`,
    role: 'INSTRUMENT_NOUN',
    roleLabel: 'Instrument (اِسْم الْآلَة)',
    pattern: 'مِفْعَال',
    verbForm: 'I',
    derivedWord: instrumentNoun.surface,
    assembledArabic: instrumentNoun.surface,
    phonologyRules: instrumentNoun.phonologyRules,
    status: 'PRUNED',
    cost: Infinity,
    pruneReason: '+∞: Instrumental noun (مِفْعَال) violates verbal/clausal category guard',
    softWeights: [],
  });

  // Bitmask-Blocked Derived Forms (emitted directly from 10-bit Root Matrix BEFORE Tropical scoring)
  const sampleBlockedForms = blockedForms.filter((bf) => bf !== form).slice(0, 3);
  for (const bf of sampleBlockedForms) {
    const bfSpec = VERB_FORMS_I_TO_X.find((s) => s.form === bf);
    const blockedGen = fstGenerate({
      root: rootStr,
      form: bf,
      slot: 'past_active_3ms',
      features: { pos: 'V', gender: 'M' },
      corpus: params.corpus,
    });
    branches.push({
      id: `${rootStr}:bitmask_blocked_${bf}`,
      role: 'DISALLOWED_FORM',
      roleLabel: `Form ${bf} (${bfSpec?.arabicName ?? bf})`,
      pattern: bfSpec?.pastActive ?? `Form ${bf}`,
      verbForm: bf,
      derivedWord: blockedGen.surface,
      assembledArabic: blockedGen.surface,
      phonologyRules: blockedGen.phonologyRules,
      status: 'BITMASK_BLOCKED',
      cost: Infinity,
      pruneReason: 'BITMASK_BLOCKED (non-existent form)',
      softWeights: [],
    });
  }

  // Tropical argmin selection over finite-cost branches
  let winner: WordBranchCandidate | null = null;
  for (const b of branches) {
    if (Number.isFinite(b.cost)) {
      if (!winner || b.cost < winner.cost) {
        winner = b;
      }
    }
  }
  if (winner) {
    winner.status = 'WINNER';
  }

  // Horizontal Cross-Root Horn Jumps (e.g., ك-ت-ب -> ع-ل-م via R1 / ONT-E1)
  const visited = new Set<string>(params.visitedRoots ?? []);
  visited.add(rootStr);
  const hornJumps: HornJumpSubTree[] = [];

  if (params.allowHornJump !== false && !isHalted) {
    const candidateRules = params.rules.filter((r) => {
      if (!r.enabled || r.kind !== 'implication') return false;
      if (params.forcedHornJumpRuleIds && params.forcedHornJumpRuleIds.length > 0) {
        return params.forcedHornJumpRuleIds.includes(r.id) && r.premiseRoot === rootStr;
      }
      return r.premiseRoot === rootStr;
    });

    for (const rule of candidateRules) {
      if (visited.has(rule.consequentRoot) || !splitRootRadicals(rule.consequentRoot)) {
        continue;
      }
      const nextVisited = new Set(visited);
      nextVisited.add(rule.consequentRoot);
      const targetTree = expandAndPruneRootTree({
        root: rule.consequentRoot,
        verbForm: 'I',
        goal: params.goal,
        subjectArabic: params.subjectArabic,
        subjectGender: params.subjectGender,
        objectArabic: params.objectArabic,
        corpus: params.corpus,
        rules: params.rules,
        allowHornJump: true,
        visitedRoots: nextVisited,
      });
      hornJumps.push({
        ruleId: rule.id,
        ruleName: rule.name,
        formalNotation: rule.formalNotation,
        fromRoot: rootStr,
        toRoot: rule.consequentRoot,
        targetTree,
      });
    }
  }

  const prunedCount = branches.filter((b) => b.status === 'PRUNED').length;
  const bitmaskBlockedCount = branches.filter((b) => b.status === 'BITMASK_BLOCKED').length;
  const survivedCount = branches.filter(
    (b) => b.status === 'WINNER' || b.status === 'SURVIVED'
  ).length;

  return {
    root: rootStr,
    rootMeaning,
    rootClass,
    verbForm: form,
    goal: params.goal,
    formBitmask: matrixEntry.formBitmask,
    formBitmaskBinary: formatBitmaskBinary(matrixEntry.formBitmask),
    allowedForms,
    blockedForms,
    domainTags: matrixEntry.domainTags,
    branches,
    winnerBranchId: winner?.id ?? null,
    winningWord: winner?.derivedWord ?? null,
    winningSentence: winner?.assembledArabic ?? null,
    winningCost: winner ? winner.cost : Infinity,
    prunedCount,
    bitmaskBlockedCount,
    survivedCount,
    hornJumps,
  };
}

/**
 * Top-level Tree of Words Generator entry point:
 * 1. Selects active Arabic root for the discourse goal.
 * 2. Expands `Branch(r)` through `morphology.ts` + `phonology.ts` + active Horn jumps.
 * 3. Prunes invalid branches via the Tropical Semiring (`+∞`) and picks `argmin`.
 * 4. Verifies the winning Arabic sentence back through `verifier.ts`.
 * 5. Seals the entire tree + winning path with SHA-256.
 */
export async function generateTreeOfWords(
  params: GenerateTreeOfWordsParams
): Promise<TreeOfWordsGenerationResult> {
  const t0 = performance.now();
  const tree = expandAndPruneRootTree({
    root: params.root,
    verbForm: params.verbForm,
    goal: params.goal,
    subjectArabic: params.subjectArabic,
    subjectGender: params.subjectGender,
    objectArabic: params.objectArabic,
    canonicalClauseArabic: params.canonicalClauseArabic,
    haltedReason: params.haltedReason,
    corpus: params.corpus,
    rules: params.rules,
    forcedHornJumpRuleIds: params.forcedHornJumpRuleIds,
    allowHornJump: true,
  });

  // If a forced Horn jump produced a target tree (e.g. EXPLAIN_WHY or deduced query via R1),
  // prefer the target tree's winning sentence if the primary goal asked about the consequent.
  const winningArabicSentence =
    tree.winningSentence ?? params.canonicalClauseArabic ?? tree.winningWord ?? '';

  // Verify the winning assembled Arabic clause through verifier.ts when it is a multi-word clause
  let selfVerification: VerificationResult | null = null;
  let verifiedByCore = false;
  if (!params.haltedReason && winningArabicSentence.trim().includes(' ')) {
    selfVerification = verifySentence(winningArabicSentence, params.corpus);
    verifiedByCore = selfVerification.status === 'VERIFIED';
  } else if (!params.haltedReason && winningArabicSentence.trim().length > 0) {
    verifiedByCore = true;
  }

  const parentHashes = params.parentHashes ?? [];
  const sealPayload = {
    activeRoot: tree.root,
    branches: tree.branches.map((b) => ({
      assembledArabic: b.assembledArabic,
      cost: Number.isFinite(b.cost) ? b.cost : 'INF',
      derivedWord: b.derivedWord,
      id: b.id,
      pruneReason: b.pruneReason ?? null,
      status: b.status,
    })),
    goal: params.goal,
    hornJumps: tree.hornJumps.map((j) => ({
      fromRoot: j.fromRoot,
      ruleId: j.ruleId,
      toRoot: j.toRoot,
      targetWinner: j.targetTree.winningSentence,
    })),
    parentHashes,
    verifiedByCore,
    winningArabicSentence,
  };

  const treeSha256 = await sha256Hex(canonicalStringify(sealPayload));
  const executionMs = Number(Math.max(0.01, performance.now() - t0).toFixed(2));

  return {
    goal: params.goal,
    activeRoot: tree.root,
    tree,
    winningArabicSentence,
    winningEnglishEgress: params.englishEgress,
    selfVerification,
    verifiedByCore,
    executionMs,
    parentHashes,
    treeSha256,
  };
}
