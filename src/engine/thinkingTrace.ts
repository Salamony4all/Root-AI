import { OntologyJumpTraceItem } from './arabicOntology';
import { TreeOfWordsGenerationResult } from './branchGenerator';
import { DialectNormalizationResult } from './dialectNormalizer';
import { FluencyLoopTrace } from './fluencyLoop';
import { LexiconCorpus } from './lexicon';
import { synthesizeFormParadigm } from './morphology';
import { VerbFormId } from './phonology';
import { PhraseNode } from './phraseParser';
import { RootGraphNeuralTrace } from './rootGraphTransformer';
import { SeedSynthesisTrace } from './seedGenerator';
import { SelfDevelopLoopTrace } from './selfDevelopLoop';
import { CandidateTuple, unzipSentence } from './unzipper';
import { VerificationResult } from './verifier';

export interface TokenUnzipTraceItem {
  surface: string;
  proclitics: string[];
  enclitic: string | null;
  root: string;
  pattern: string;
  verbForm?: string;
  pos: string;
  number?: string;
  case: string;
  phonologyRules: string[];
}

export interface UnvoweledBeamTrace {
  originalInput: string;
  restoredVocalization: string | null;
  status: 'DISAMBIGUATED' | 'AMBIGUOUS_TIE' | 'HALT';
  totalLatticeSize: number;
  evaluatedReadings: number;
  prunedAmbiguityCount: number;
  tiedReadings?: string[];
  latencyMs: number;
}

export interface ArabicCoreThinkingTrace {
  durationMs: number;
  halted: boolean;
  step1IngressIR: {
    rawInput: string;
    resolvedInput?: string;
    arabicIR: string;
    language: 'AR' | 'EN' | 'CMD';
  };
  step2CliticsAndUnzip: TokenUnzipTraceItem[];
  step3SyntacticGuard: {
    status: 'VERIFIED' | 'HALT' | 'DEDUCED' | 'TOOL';
    order?: string;
    tropicalCost?: number;
    phraseTree?: PhraseNode;
    summary: string;
    violations: string[];
  };
  step4RootExpansionAndDeduction: {
    morphologicalRoles: string[];
    datalogSteps: string[];
  };
  step5ActionAndSeal: {
    action: string;
    parentHashes: string[];
    outputHash: string;
  };
  /** Root-Branching & Tropical Pruning Tree of Words generation trace */
  treeOfWords?: TreeOfWordsGenerationResult;
  /** Set-theoretic Arabic Ontology horizontal jumps (IS_A ⊑, ENTAILS →, OPPOSES ⊥) */
  ontologyJumps?: OntologyJumpTraceItem[];
  /** Tropical Ambiguity Beam trace when unvoweled or partially voweled Arabic was restored */
  unvoweledBeam?: UnvoweledBeamTrace;
  /** Regional Arabic Dialect / Franco-Arab normalization trace when colloquial input was mapped to Classical Arabic */
  dialectNormalization?: DialectNormalizationResult;
  /** Compositional Seed-to-Speech derivation trace (Zero Hardcoded Sentences) */
  seedSynthesis?: SeedSynthesisTrace;
  /** Iterative Rule-Based Fluency Self-Critique & Refinement Loop trace */
  fluencyLoop?: FluencyLoopTrace;
  /** Rule-Based Root-Graph Neural Transformer training & attention Gatekeeper trace */
  neuralTransformer?: RootGraphNeuralTrace;
  /** Autonomous Closed-Loop Self-Development telemetry across cycles */
  selfDevelopLoop?: SelfDevelopLoopTrace;
}

function candidateToTraceItem(surface: string, c: CandidateTuple): TokenUnzipTraceItem {
  const proclitics = (c.clitics?.proclitics ?? []).map((p) => `${p.surface} (${p.kind})`);
  const enclitic = c.clitics?.enclitic
    ? `${c.clitics.enclitic.surface} (${c.clitics.enclitic.label})`
    : null;
  const phonologyRules = (c.phonologyTrace ?? []).map(
    (r) => `${r.ruleId}: ${r.before} → ${r.after}`
  );
  return {
    surface,
    proclitics,
    enclitic,
    root: c.root,
    pattern: c.pattern,
    verbForm: c.verbForm,
    pos: c.pos,
    number: c.number,
    case: c.case,
    phonologyRules,
  };
}

/**
 * Extracts real Step 2 token traces from a VerificationResult, preferring the
 * winning parse candidate for each surface token when available.
 */
export function extractTokenTraceFromVerification(
  verification: VerificationResult
): TokenUnzipTraceItem[] {
  const winner = verification.winner;
  const winnerBySurface = new Map<string, CandidateTuple>();
  if (winner) {
    winnerBySurface.set(winner.verb.surface, winner.verb);
    winnerBySurface.set(winner.subject.surface, winner.subject);
    winnerBySurface.set(winner.object.surface, winner.object);
  }

  return verification.tokens.map((tok) => {
    const matched = winnerBySurface.get(tok.surface) ?? tok.candidates[0];
    if (!matched) {
      return {
        surface: tok.surface,
        proclitics: [],
        enclitic: null,
        root: 'OOV',
        pattern: 'UNKNOWN',
        pos: 'UNKNOWN',
        case: 'Unmarked',
        phonologyRules: [],
      };
    }
    return candidateToTraceItem(tok.surface, matched);
  });
}

/**
 * Extracts Step 2 clitic & root-unzip traces for arbitrary vocalized Arabic IR
 * (such as Q&A queries like "هَلْ عَلِمَ الطَّالِبُ الدَّرْسَ؟" or "أَيْنَ مُوسَى؟").
 */
export function extractTokenTraceFromArabicText(
  arabicText: string,
  corpus: LexiconCorpus
): TokenUnzipTraceItem[] {
  const primary = arabicText.split('|')[0] ?? arabicText;
  const cleaned = primary.replace(/[؟?!.,،·]+/g, ' ').trim();
  if (!cleaned) return [];
  const unzipped = unzipSentence(cleaned, corpus);
  return unzipped.map((tok) => {
    const top = tok.candidates[0];
    if (!top) {
      return {
        surface: tok.surface,
        proclitics: [],
        enclitic: null,
        root: 'PARTICLE',
        pattern: tok.surface,
        pos: 'Particle',
        case: 'Unmarked',
        phonologyRules: [],
      };
    }
    return candidateToTraceItem(tok.surface, top);
  });
}

const VALID_FORMS: Set<string> = new Set([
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

/**
 * Deterministically expands triliteral Arabic roots found in the token stream into
 * their derived morphological paradigms (فَاعِل / مَفْعُول / مَصْدَر) via morphology.ts.
 */
export function deriveMorphologicalRolesFromTokens(
  items: TokenUnzipTraceItem[],
  corpus: LexiconCorpus
): string[] {
  const seen = new Set<string>();
  const roles: string[] = [];

  for (const item of items) {
    if (!item.root || !item.root.includes('-')) continue;
    const form: VerbFormId =
      item.verbForm && VALID_FORMS.has(item.verbForm) ? (item.verbForm as VerbFormId) : 'I';
    const key = `${item.root}|${form}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const paradigm = synthesizeFormParadigm(item.root, form);
    if (!paradigm) continue;
    const gloss = corpus.roots.find((r) => r.root === item.root)?.core_meaning;
    const glossTag = gloss ? ` [${gloss.split('/')[0].trim()}]` : '';
    roles.push(
      `${item.root} (Form ${form} · ${paradigm.rootClass}${glossTag}) → فَاعِل: ${paradigm.activeParticiple.surface} · مَفْعُول: ${paradigm.passiveParticiple.surface} · مَصْدَر: ${paradigm.masdar.surface}`
    );
    if (roles.length >= 3) break;
  }

  return roles;
}

export function buildVerificationThinkingTrace(params: {
  durationMs: number;
  rawInput: string;
  resolvedInput?: string;
  language: 'AR' | 'EN';
  verification: VerificationResult;
  corpus: LexiconCorpus;
  datalogSteps: string[];
  extraRoles?: string[];
  action?: string;
  parentHashes: string[];
  outputHash: string;
  overrideHalted?: boolean;
  overrideViolation?: string;
}): ArabicCoreThinkingTrace {
  const { verification } = params;
  const halted = params.overrideHalted ?? verification.status !== 'VERIFIED';
  const tokenTrace = extractTokenTraceFromVerification(verification);
  const morphRoles = [
    ...(params.extraRoles ?? []),
    ...deriveMorphologicalRolesFromTokens(tokenTrace, params.corpus),
  ];

  const violations: string[] = [];
  if (params.overrideViolation) {
    violations.push(params.overrideViolation);
  }
  if (verification.haltReason && halted) {
    violations.push(verification.haltReason);
  }
  if (halted && verification.parses.length > 0) {
    for (const h of verification.parses.slice(0, 2)) {
      for (const v of h.violations.slice(0, 2)) {
        if (!violations.includes(v)) violations.push(v);
      }
    }
  }

  const summary = halted
    ? params.overrideViolation ?? verification.haltReason ?? '0 valid syntactic parses (HALT).'
    : verification.winner
      ? `${verification.winner.order} (${verification.winner.clauseType}) · Tropical minCost = ${verification.minCost}`
      : 'Verified via Arabic Core';

  return {
    durationMs: Number(Math.max(0.01, params.durationMs).toFixed(2)),
    halted,
    step1IngressIR: {
      rawInput: params.rawInput,
      resolvedInput: params.resolvedInput,
      arabicIR: verification.sentence,
      language: params.language,
    },
    step2CliticsAndUnzip: tokenTrace,
    step3SyntacticGuard: {
      status: halted ? 'HALT' : 'VERIFIED',
      order: verification.winner?.order,
      tropicalCost: halted ? undefined : verification.minCost,
      phraseTree: verification.phraseTree,
      summary,
      violations,
    },
    step4RootExpansionAndDeduction: {
      morphologicalRoles: morphRoles,
      datalogSteps: params.datalogSteps,
    },
    step5ActionAndSeal: {
      action: params.action ?? (halted ? 'HALT_AND_REPORT' : 'EMIT_TEXT'),
      parentHashes: params.parentHashes,
      outputHash: params.outputHash,
    },
  };
}

export function buildQueryThinkingTrace(params: {
  durationMs: number;
  rawInput: string;
  resolvedInput?: string;
  arabicIR: string;
  language: 'AR' | 'EN';
  halted: boolean;
  corpus: LexiconCorpus;
  guardSummary: string;
  violations?: string[];
  extraRoles?: string[];
  datalogSteps: string[];
  action: string;
  parentHashes: string[];
  outputHash: string;
}): ArabicCoreThinkingTrace {
  const tokenTrace = extractTokenTraceFromArabicText(params.arabicIR, params.corpus);
  const morphRoles = [
    ...(params.extraRoles ?? []),
    ...deriveMorphologicalRolesFromTokens(tokenTrace, params.corpus),
  ];

  return {
    durationMs: Number(Math.max(0.01, params.durationMs).toFixed(2)),
    halted: params.halted,
    step1IngressIR: {
      rawInput: params.rawInput,
      resolvedInput: params.resolvedInput,
      arabicIR: params.arabicIR,
      language: params.language,
    },
    step2CliticsAndUnzip: tokenTrace,
    step3SyntacticGuard: {
      status: params.halted ? 'HALT' : 'DEDUCED',
      summary: params.guardSummary,
      violations: params.violations ?? [],
    },
    step4RootExpansionAndDeduction: {
      morphologicalRoles: morphRoles,
      datalogSteps: params.datalogSteps,
    },
    step5ActionAndSeal: {
      action: params.action,
      parentHashes: params.parentHashes,
      outputHash: params.outputHash,
    },
  };
}

export function buildToolThinkingTrace(params: {
  durationMs: number;
  rawInput: string;
  arabicIR?: string;
  halted: boolean;
  toolName: string;
  guardSummary: string;
  violations?: string[];
  datalogSteps?: string[];
  morphologicalRoles?: string[];
  tokenTrace?: TokenUnzipTraceItem[];
  parentHashes: string[];
  outputHash: string;
}): ArabicCoreThinkingTrace {
  return {
    durationMs: Number(Math.max(0.01, params.durationMs).toFixed(2)),
    halted: params.halted,
    step1IngressIR: {
      rawInput: params.rawInput,
      arabicIR: params.arabicIR ?? `CMD(${params.toolName})`,
      language: 'CMD',
    },
    step2CliticsAndUnzip: params.tokenTrace ?? [],
    step3SyntacticGuard: {
      status: params.halted ? 'HALT' : 'TOOL',
      summary: params.guardSummary,
      violations: params.violations ?? [],
    },
    step4RootExpansionAndDeduction: {
      morphologicalRoles: params.morphologicalRoles ?? [],
      datalogSteps: params.datalogSteps ?? [],
    },
    step5ActionAndSeal: {
      action: `CALL_TOOL(${params.toolName})`,
      parentHashes: params.parentHashes,
      outputHash: params.outputHash,
    },
  };
}
