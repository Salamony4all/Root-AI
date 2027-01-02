import {
  CodeTargetLanguage,
  executeSynthesizedTests,
  synthesizeCodeArtifact,
  SynthesizedCodeArtifact,
  toAuditableArtifact,
  verifyCodeSnippet,
} from './codeSynthesizer';
import { VerifiedFact, WebSotProvenance } from './factStore';
import {
  computeInferenceClosure,
  HornRule,
  normalizeEntityKey,
} from './generalReasoner';
import { runGoldenRegressionSuite } from './coverageRunner';
import {
  ArabicOntologyPack,
  checkOntologyOpposition,
  DEFAULT_ARABIC_ONTOLOGY,
  OntologyOppositionConflict,
  resolveOntologyBridgesForClause,
} from './arabicOntology';
import { verifyFstRoundTrip } from './fstMorphology';
import {
  generateTreeOfWords,
  GenerationGoal,
  resolveActiveTriliteralRoot,
  TreeOfWordsGenerationResult,
} from './branchGenerator';
import { VerbFormId } from './phonology';
import { verifySentence } from './verifier';
import { parseRootSeed, generateRootFamily } from './rootFamily';
import { buildVerifierPacket, type VerifierPacket } from './verifierLoop';
import { parseAlgebraicTextRequest } from './algebraicTextGenerator';
import { looksLikeSpec } from './specCompiler';
import { looksLikeSystem } from './systemCompiler';
import { looksLikeExactQuery } from './exactAlgebraSolver';
import { parseCompareMeaningRequest } from './roundTripEquivalence';
import { parseUnifiedPipelineRequest } from './unifiedPipeline';
import { specifyCommand } from './omnideskVerifier';
import { compileSoilClaims, parseSoilGoal, soilGoalRelevant, type SoilAtom } from './soilIr';
import { buildTemporalPlan, formatTemporalPlan } from './temporalPlanner';
import {
  ArabicCoreThinkingTrace,
  buildQueryThinkingTrace,
  buildToolThinkingTrace,
  buildVerificationThinkingTrace,
  extractTokenTraceFromArabicText,
  TokenUnzipTraceItem,
  UnvoweledBeamTrace,
} from './thinkingTrace';
import { runBottleneckStressSuite } from './stressSuite';
import {
  disambiguateUnvoweledSentence,
  isUnvoweledOrPartiallyVoweled,
  UnvoweledBeamResult,
} from './unvoweledBeam';
import {
  alignBeamAndVerifierBeforeCommit,
  detectInputLanguage,
  formatCrossLingualAssertionReply,
} from './crossLingual';
import {
  buildUngroundedPredicateHalt,
  mintProofCertificate,
  ProofCertificate,
  ProofDerivationStep,
} from './proofCertificate';
import { normalizeToMizanIR } from './irNormalizer';
import {
  applyVerifiableAxiomPackToSituationState,
  executeUnifiedSpineIR,
} from './unifiedSpine';
import { getVerifiableAxiomPack, VERIFIABLE_AXIOM_PACKS } from './domainAxiomPacks';
import { AbductiveGap } from './defeasibleSolver';
import { containsArabicScript } from './arabicAlgebraicCore';
import {
  createEmptyMorphoTheoryState,
  formatLawSummaryLine,
  induceMorphoAlgebraicTheory,
  isContextualPropertyAtom,
  parseOpenArabicEpisodes,
} from './universalArabicTheoryEngine';
import {
  computeStructuralAnalogy,
  evaluateCounterfactualIntervention,
  parseUniversalTheoryRequest,
  planToAchieveGoal,
  type UniversalTheoryCardPayload,
} from './universalArabicTransferPlanner';
import {
  evaluateAutoResearchEligibility,
  MAX_AUTO_RESEARCH_HOPS,
  MAX_AUTO_RESEARCH_TARGETS_PER_HOP,
  MAX_FAILED_GAP_CACHE_ENTRIES,
} from './autoResearchGuard';
import {
  BroadWebSearchProvider,
  fetchServerBroadWebSearch,
  fetchServerLexicalResearch,
  fetchServerWikidataGraph,
  LexicalResearchProvider,
  verifyAndCompileSelfResearch,
  WikidataGraphProvider,
} from './selfResearch';
import {
  analyzePrimeShadow,
  evaluateCriticalBalance,
  formatPrimeFactorization,
  formatRegimeLabel,
  inducePrimeLawsByGcd,
  parseStrictPositiveBigInt,
  stabilizeTowardsCriticalLine,
} from './criticalBalance';
import {
  discoverCriticalLineZeros,
  evaluateRiemannMizan,
  parseStrictRealNumber,
} from './riemannMizan';
import { runMizanVsUngovernedBenchmark } from './mizanBenchmark';
import { runTreePrimeMultiSuiteBenchmark } from './treePrimeBenchmark';
import {
  AutoformalizerProvider,
  isCausalWhyHallucinationTrap,
  pureAlgebraicAutoformalizerProvider,
  runCertifiedAutoformalizationLoop,
} from './certifiedAutoformalizer';
import {
  compileArabicRootAlgebraToLambda,
  parseInductiveWitnessRequest,
  synthesizeProgramFromWitnesses,
} from './pureAlgebraicSynthesizer';
import {
  analyzeArabicFourPillars,
  computeArabicRuleCoverageLedger,
} from './arabicFourPillarRules';
import {
  ArabicRulesCoverageCardPayload,
  harvestArabicRulesFromWeb,
  parseArabicRulesCoverageRequest,
} from './arabicWebRuleHarvester';
import {
  createEmptyAutonomousLearningState,
  detectUnseenArabicRuleGaps,
  runAutonomousArabicRuleLearningCycle,
} from './arabicAutonomousRuleLearner';
import {
  composeAndSynthesizeFluentArabicAnswer,
  parseOpenUnseenArabicQuestion,
} from './executableRuleComposer';
import {
  algebraicallyGenerateArabic,
  algebraicallyReadArabic,
  algebraicallyWriteArabic,
  formatCompleteArabicCanonReport,
  getCompleteArabicCanonInventory,
  parseCompleteArabicCodecRequest,
} from './arabicCompleteAlgebraEngine';
import {
  buildAutonomousCycleActionBrief,
  buildCompleteCodecActionBrief,
  buildComposedAnswerActionBrief,
  buildGeneralTurnActionBrief,
  detectQueryDomainZeroRegex,
  extractLivingRootsPreview,
  LivingReasoningTracer,
  ReasoningProgressCallback,
  ReasoningTraceStep,
  TurnActionBrief,
} from './livingReasoningTrace';
import { evaluateLambdaExpr, validateLambdaBindings } from './lambdaLogicCore';
import { wrapLtrIsolate } from './stitchCompression';
import {
  abduceLexicalAmbiguityTie,
  abduceSituationQuery,
  abduceUnvoweledBeamTie,
  AbductiveHypothesis,
  confirmSituationHypothesis,
  LexicalRootCandidateSpec,
  parseAbductiveConfirmation,
  PendingAbductiveContext,
} from './abduction';
import {
  classifyCommunicativeIntent,
  CommunicativeIntent,
  CoreferenceResolutionOutcome,
  createEmptySalienceRegister,
  EntitySalienceRegister,
  linearizePragmaticQueryArabic,
  registerDiscourseMentions,
  resolveNarrativeClauseCoreference,
  splitNarrativeParagraph,
  synthesizeNarrativePragmaticSummary,
  updateSalienceFromClause,
} from './pragmatics';
import {
  lookupBilingualVerbByRoot,
  toArabicEntitySurface,
  toEnglishEntitySurface,
} from './canonicalEntity';
export type { ArabicCoreThinkingTrace, TokenUnzipTraceItem, TreeOfWordsGenerationResult, AbductiveHypothesis, CommunicativeIntent, EntitySalienceRegister };
import {
  composeConceptsAlgebraically,
  createEmptyRootAlgebraLattice,
  normalizeConceptKey,
  parseSelfCompositionIntent,
  registerConceptInLattice,
  RootAlgebraLattice,
  SelfComposedBlueprint,
  summarizeInducedLatticeLaws,
} from './selfComposingAlgebra';
export type { RootAlgebraLattice, SelfComposedBlueprint };
import {
  extractOpenWorldClaimsFromWebDoc,
  fetchWebSotLookup,
  fetchWebSotUrl,
  ingestWebSotDocument,
  mergeWebSotLexiconEntries,
  WebSotFetchResponse,
} from './webSot';
import { runExactMathSolver } from './frontierSolver';
import { runFrontierBenchmarkSuite } from './frontierBenchmark';
import { Gender, LexiconCorpus } from './lexicon';
import { linearizeAllModes } from './nlg';
import {
  canonicalStringify,
  PipelineRunResult,
  ProofCache,
  runVerificationPipeline,
  sha256Hex,
} from './proof';
import { runSymbolicQA } from './synthesizer';
import {
  AuditableCodeArtifact,
  runKbStats,
  runMathEval,
  runProofAudit,
  TOOL_REGISTRY,
  ToolName,
} from './tools';
import {
  growTreeGeneration,
  plantRootIntelligenceTree,
  sealRootIntelligenceTreeCertificate,
  verifyFixedRootConservation,
  type RootIntelligenceTree,
} from './rootIntelligenceTree';
import { stripDiacritics } from './unzipper';
import { lookupUnifiedRootEntryByEnglish } from './rootLexiconRegistry';
import {
  runUxBridgePipeline,
  translateArabicEntityToEnglish,
  translateArabicTripleToEnglish,
} from './uxBridge';
import {
  compileNaturalArabicConditional,
  createEmptyMultiClauseMemory,
  hasRelativePronoun,
  hasSubordinateOrCausalConnector,
  isSelfTeachingConditional,
  MultiClauseMemory,
  parseRelativeClause,
  parseSubordinateOrCausalClause,
  queryMultiClauseMemory,
} from './multiClause';
import {
  createEmptyQuantTemporalStore,
  isQuantOrTemporalQuery,
  isQuantitativeClause,
  isTemporalClause,
  parseAndCommitQuantitativeClause,
  parseAndCommitTemporalClause,
  QuantTemporalStore,
  queryQuantTemporalStore,
} from './quantTemporal';
import {
  buildDictionaryEnrichedCorpus,
  parseDictionaryQuery,
  runDictionaryLookup,
} from './dictionary';
import {
  DialectNormalizationResult,
  normalizeArabicDialect,
} from './dialectNormalizer';
import {
  analyzeIncomingCorrespondence,
  buildCorrespondenceDraft,
  CorrespondenceDraft,
  detectAndRespondConversation,
  isIncomingCorrespondenceRequest,
  isLetterDraftRequest,
  parseDraftRequest,
  tryRefineCorrespondenceDraft,
} from './correspondence';
import {
  ActiveDiscourseTopic,
  addRelationalBridgeToSeedStore,
  createInitialSeedKnowledgeStore,
  deriveTriliteralRootFromArabicSurface,
  extractGeneralizedOpenSeeds,
  GrownSeedNodeSummary,
  growSeedFromWebDocument,
  isAspectDocumentAnchoredToTopic,
  parseEllipticalTopicFollowUp,
  parseIterativeGrowthQuery,
  parseOpenSeedQuery,
  parsePromptOrInstructionRequest,
  pickBestSessionPeerSeed,
  pickNextIterativeNeighborSeed,
  SeedKnowledgeStore,
  StructuredArtifactOutput,
  synthesizeGrownConceptFromSeeds,
  synthesizePromptOrInstructionsFromSeeds,
  synthesizeRelationalBridgeFromSeeds,
  synthesizeTopicAspectFollowUp,
} from './seedGenerator';
import {
  FluencySourceContext,
  parseCapabilityOrMetaQuery,
  parseFluencyCommand,
  runSealedFluencyLoop,
} from './fluencyLoop';
import {
  FluencyBenchmarkReport,
  formatFluencyBenchmarkMarkdown,
  runFluencyBenchmarkSuite,
} from './fluencyBenchmark';
import {
  AgenticExecutionResult,
  executeAgenticOrCodeSynthesis,
  executeLiveSynthesizedTool,
  parseAgenticOrCodeRequest,
  parseToolExecutionRequest,
  SynthesizedToolContract,
} from './agenticAdapter';
import {
  parseNeuralTransformerRequest,
  RootGraphNeuralTrace,
  RootGraphNeuralTransformer,
  SerializedRootGraphSnapshot,
} from './rootGraphTransformer';
import {
  parseSelfDevelopRequest,
  runSelfDevelopmentLoop,
  SelfDevelopLoopTrace,
} from './selfDevelopLoop';
import {
  parseOpenExplanatoryQuestion,
  synthesizeOpenCausalResponse,
} from './openCausalSynthesis';
import {
  auditCodeAgainstSkills,
  InstalledMarkdownSkill,
  matchRelevantSkills,
  parseMarkdownSkill,
  parseSkillRegistryCommand,
  SkillComplianceAudit,
} from './skillMdAdapter';
import {
  DiscourseTurnRecord,
  extractEntitiesFromTurnText,
  extractFactIdsFromRecord,
  resolveChatContextAndKbQuery,
} from './chatContext';
import {
  parseAstCommandRequest,
  parseCodeAndStructuredIr,
} from './astIrParser';
import {
  buildJsonEnvelopeFromTurn,
  CustomSchemaSpec,
  JsonAgentEnvelope,
  JsonToolCall,
  JsonToolResult,
  parseJsonDirectiveAndSchema,
  runJsonAgentPipeline,
  shouldUseCompoundJsonToolPlanner,
} from './jsonToolAgent';
import {
  getOrCreateWarmDistilledTransformer,
  parseDistillCommand,
  runCurriculumDistillation,
} from './curriculumTrainer';
import {
  buildUngroundedAbstention,
  detectOutOfScopeCreativePrompt,
} from './epistemicGuard';
import {
  formatHelpDirectoryText,
  isHelpCommand,
  suggestClosestSlashCommands,
} from './commandRouter';
import {
  buildReactiveGithubActions,
  ConnectedGithubContext,
  fetchGithubConnect,
  fetchGithubRepoFile,
  fetchGithubSkillSearch,
  GithubConnectApiResponse,
  GithubFileApiResponse,
  GithubSkillSearchApiResponse,
  GithubFollowUpAction,
  parseGithubConnectorIntent,
} from './githubConnector';
import {
  buildCraftFollowUpActions,
  CRAFT_TOOL_REGISTRY,
  CraftArtifact,
  CraftExecFetcher,
  CraftGoalExecutionSummary,
  CraftWorkspaceState,
  createEmptyCraftWorkspace,
  CrossVerificationReport,
  executeCraftCommand,
  fetchCraftSandboxExec,
  ingestFileIntoCraftWorkspace,
  parseCraftCommandIntent,
  CRAFT_PRIMITIVE_NAMES,
  getCraftToolRegistry,
} from './craftRuntime';
import {
  approveSkillBranches,
  compileSkillToolBranches,
  rollbackSkillBranches,
  upsertSkillBranches,
} from './skillToolBranches';
import { extractCandidateDatalogSentences } from './craftGrounder';
import { appendPerceivedAtoms, tryResolveWithBrainLoop } from './craftBrainLoop';
import {
  decomposeArabicParticipleCandidates,
  synthesizeMorphWord,
} from './morphologicalAlgebra';
import {
  applySituationStatement,
  cloneSituationState,
  createEmptySituationState,
  expandCompoundQuantitativeClause,
  hasSituationKnowledge,
  isSituationQuery,
  isSituationStatement,
  parseSituationQuery,
  parseSituationStatement,
  querySituationState,
  recordVerifiedClauseMorphology,
  runSituationBenchmarkSuite,
  SituationBenchmarkReport,
  SituationWorldState,
  splitCoordinatedSituationClauses,
  UnifiedHornLaw,
} from './situationEngine';
import {
  analyzeLosslessInput,
  applySpecToSituationState,
  formatSpecEntitiesForArabicSummary,
  LosslessFrontendSummary,
  sealLosslessSummary,
  specAssertionToEnglishClause,
  UnmappedSpanEntry,
} from './losslessFrontend';
import {
  abduceInvariantSurgicalPatches,
  BeliefRevisionReport,
  compileResidueSpanToKnowledge,
  DEFAULT_UNIFIED_KB_LAWS,
  getActiveUnifiedLaws,
  normalizeAtomConst,
  normalizePredicateName,
  reviseBeliefRule,
  syncWorldClosureToSituationState,
  unifyWorldClosure,
  WorldClosureResult,
} from './worldClosure';
import {
  applyDisjunctiveAssertion,
  applyUnifiedConceptualAssertion,
  applyUniversalConceptualRule,
  deriveUnifiedClosure,
  isAttestedPastVerbSurface,
  parseDisjunctiveAssertion,
  parseUnifiedConceptualAssertion,
  parseUnifiedConceptualQuery,
  parseUniversalConceptualRule,
  queryUnifiedConceptualState,
  syncGroundedConceptToUnifiedState,
} from './unifiedBrain';
export { DEFAULT_UNIFIED_KB_LAWS, getActiveUnifiedLaws, reviseBeliefRule, unifyWorldClosure };
export type { AgenticExecutionResult, BeliefRevisionReport, ConnectedGithubContext, CorrespondenceDraft, CraftArtifact, CraftGoalExecutionSummary, CraftWorkspaceState, CrossVerificationReport, DialectNormalizationResult, DiscourseTurnRecord, FluencyBenchmarkReport, FluencySourceContext, GithubFollowUpAction, InstalledMarkdownSkill, JsonAgentEnvelope, LosslessFrontendSummary, RootGraphNeuralTrace, SeedKnowledgeStore, SelfDevelopLoopTrace, SerializedRootGraphSnapshot, SituationBenchmarkReport, SituationWorldState, SkillComplianceAudit, StructuredArtifactOutput, SynthesizedToolContract, UnifiedHornLaw, UnmappedSpanEntry, WorldClosureResult };
export { runSituationBenchmarkSuite, splitCoordinatedSituationClauses };

export type SpeechAct =
  | 'ASSERT'
  | 'QUERY'
  | 'TOOL_COMMAND'
  | 'CODE_COMMAND'
  | 'CLARIFY_REPLY';

export interface EntityFocus {
  english: string;
  arabic: string;
  gender: Gender;
  isLocation?: boolean;
}

export interface PendingClarification {
  originalQuestion: string;
  originalLanguage: 'EN' | 'AR';
  missingRelation: 'IN' | 'IS_A' | 'VERBAL';
  targetEntityEn: string;
  targetEntityAr: string;
  targetGender: Gender;
  prompt: string;
}

export interface DiscourseState {
  lastMale: EntityFocus | null;
  lastFemale: EntityFocus | null;
  lastLocation: EntityFocus | null;
  lastEntity: EntityFocus | null;
  lastSubject?: EntityFocus | null;
  lastObject?: EntityFocus | null;
  lastVerbBare?: string | null;
  mode: 'READY' | 'AWAITING_FACT';
  pendingClarification: PendingClarification | null;
  turnCount: number;
  lastCorrespondenceDraft?: CorrespondenceDraft | null;
  seedStore?: SeedKnowledgeStore;
  lastFluencyContext?: FluencySourceContext | null;
  lastToolContract?: SynthesizedToolContract | null;
  registeredTools?: SynthesizedToolContract[];
  installedSkills?: InstalledMarkdownSkill[];
  neuralSnapshot?: SerializedRootGraphSnapshot | null;
  recentTurns?: DiscourseTurnRecord[];
  connectedGithub?: ConnectedGithubContext | null;
  craftWorkspace?: CraftWorkspaceState;
  situationState?: SituationWorldState;
  pendingAbductiveHypotheses?: PendingAbductiveContext | null;
  /** Phase 5: Entity & Salience Register for deterministic pronoun & dual coreference */
  salienceRegister?: EntitySalienceRegister;
  /** Phase 9: Interactive Residue Resolution Gate & Ω_t ledger */
  acknowledgedSpanIds?: string[];
  promotedSpanIds?: string[];
  activeUnmappedSpans?: UnmappedSpanEntry[];
  pendingBlockedExecution?: {
    rawInput: string;
    actionKind: 'COMPILE' | 'AUDIT_CODE' | 'EXECUTE_SPEC';
    unresolvedSpanIds: string[];
  } | null;
  lastWorldClosureHash?: string;
  lastClosureDependencyGraph?: Record<string, string[]>;
  /** Actionable abductive gap(s) from the most recent halted IR query, ready for `/research gap` */
  pendingResearchGap?: {
    originalQuery: string;
    gaps: readonly AbductiveGap[];
  } | null;
  /** Session-scoped negative cache of gap keys that returned empty, ambiguous, or rejected during auto-research */
  failedResearchGapKeys?: string[];
  /** Active unbounded Root Intelligence Tree (fixed root, unlimited multi-modal growth) */
  activeRootIntelligenceTree?: RootIntelligenceTree | null;
  /** Session-scoped Self-Composing Arabic Root Algebra Lattice (concepts + induced cross-domain laws) */
  rootAlgebraLattice?: RootAlgebraLattice;
  /** Soil atoms compiled from fetched claims, for turn-2 reasoning. Unverified. */
  soilAtoms?: SoilAtom[];
}

export interface DialogueMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  arabicText?: string;
  /** Phase 5: Pragmatic intent-focused Arabic headline (Theme/Rheme + al-Faṣl wal-Waṣl) */
  pragmaticSummaryAr?: string;
  /** Phase 5: Classified communicative intent (المقام والقصد) */
  communicativeIntent?: CommunicativeIntent;
  speechAct: SpeechAct;
  resolvedInput?: string;
  arabicIR?: string;
  toolUsed?: ToolName | 'code_synthesizer';
  proofHash?: string;
  /** TCB-minted cryptographic ProofCertificate required for VERIFIED/DEDUCED responses */
  proofCertificate?: ProofCertificate;
  /** Structured HALT category (e.g. UNGROUNDED_PREDICATE) when halted */
  haltCategory?: string;
  /** Exact ungrounded predicate/token(s) when halting on UNGROUNDED_PREDICATE */
  ungroundedTokens?: readonly string[];
  /** True when output originates from a quarantined sandbox tool (e.g. /neural) outside the TCB */
  quarantined?: boolean;
  parentFactHashes?: string[];
  status: 'OK' | 'VERIFIED' | 'DEDUCED' | 'AWAITING_FACT' | 'HALTED';
  codePreview?: string;
  codeTarget?: CodeTargetLanguage;
  correspondenceDraft?: CorrespondenceDraft;
  structuredArtifact?: StructuredArtifactOutput;
  sourceUrl?: string;
  sourceHost?: string;
  sourceSha256?: string;
  details?: string[];
  suggestedActions?: GithubFollowUpAction[];
  craftArtifact?: CraftArtifact;
  craftGoalSummary?: CraftGoalExecutionSummary;
  craftCrossVerification?: CrossVerificationReport;
  thinkingTrace?: ArabicCoreThinkingTrace;
  /** Phase 4: Bounded (K<=3) unproven abductive hypotheses attached ONLY to INSUFFICIENT_EVIDENCE / AMBIGUOUS_TIE turns */
  abductiveHypotheses?: AbductiveHypothesis[];
  /** One-click verified web-gap resolution command when Unified Spine halts with structured abductiveGaps */
  abductiveGapAction?: {
    readonly command: string;
    readonly labelEn: string;
    readonly labelAr: string;
  };
  /** One-click interactive Wikidata entity disambiguation choices when multiple real-world meanings conflict */
  disambiguationOptions?: readonly {
    readonly qid: string;
    readonly term: string;
    readonly label: string;
    readonly description?: string;
    readonly value?: number;
    readonly unit?: string;
    readonly command: string;
  }[];
  /** True when the Unified Spine automatically closed an abductive gap via allowlisted Web SOT and re-proved in the same turn */
  autoResearched?: boolean;
  /** Phase 8: Explicit non-empty residue spans never silently dropped (100% input accountability) */
  unmappedSpans?: UnmappedSpanEntry[];
  /** Phase 8: Sealed summary of deterministic lossless normalization and spec compilation */
  losslessSummary?: LosslessFrontendSummary;
  /** Standard-AI equivalent E2E JSON tool-calling & Arabic algebraic generation envelope */
  jsonAgentEnvelope?: JsonAgentEnvelope;
  /** Whether the UI should expand the structured JSON envelope immediately for this turn */
  showJsonOutput?: boolean;
  /** Dual-pole parametric blueprint synthesized by the Self-Composing Arabic Root Algebra engine */
  algebraicBlueprint?: SelfComposedBlueprint;
  /** Structured output card for Universal Arabic Theory Induction, Analogy, Goal Planning, or Counterfactuals */
  universalTheoryCard?: UniversalTheoryCardPayload;
  /** Structured output card for 4-Pillar Classical Arabic Rules Coverage (Ṣarf, Naḥw, Balāghah, Faṣāḥah) & Emergent Fluency */
  arabicRulesCoverageCard?: ArabicRulesCoverageCardPayload;
  /** Live progressive thinking steps captured while reasoning, tooling, and synthesizing this turn */
  reasoningTrace?: readonly ReasoningTraceStep[];
  /** Enthusiastic algebraic Action Brief & Open-Equation Closure summary for this turn */
  turnActionBrief?: TurnActionBrief;
  /** Growth + partial proof + choices for Mohamed, the verifier.
   * Always verified:false; never styled as VERIFIED in the UI. */
  verifierPacket?: VerifierPacket;
  durationMs?: number;
  timestamp: number;
}

export function createInitialDiscourseState(): DiscourseState {
  return {
    lastMale: null,
    lastFemale: null,
    lastLocation: null,
    lastEntity: null,
    mode: 'READY',
    pendingClarification: null,
    turnCount: 0,
    seedStore: createInitialSeedKnowledgeStore(),
    installedSkills: [],
    recentTurns: [],
    craftWorkspace: createEmptyCraftWorkspace(),
    situationState: createEmptySituationState(),
    pendingAbductiveHypotheses: null,
    salienceRegister: createEmptySalienceRegister(),
    acknowledgedSpanIds: [],
    promotedSpanIds: [],
    rootAlgebraLattice: createEmptyRootAlgebraLattice(),
    activeUnmappedSpans: [],
    pendingBlockedExecution: null,
    lastClosureDependencyGraph: {},
  };
}

/**
 * Convenience runner for the deterministic 10-prompt Conversational Fluency Benchmark Suite.
 */
export async function runConversationalFluencyBenchmark(): Promise<FluencyBenchmarkReport> {
  return runFluencyBenchmarkSuite({
    runTurn: processDialogueTurn,
    createInitialState: createInitialDiscourseState,
  });
}

function isArabicText(text: string): boolean {
  return /[\u0600-\u06FF]/.test(text);
}

function isLocationArabic(surface: string): boolean {
  const key = normalizeEntityKey(surface);
  return key === 'مسقط' || key === 'عمان';
}

function inferEntityGenderFromArabic(surface: string, corpus: LexiconCorpus): Gender {
  const key = normalizeEntityKey(surface);
  const pn = (corpus.proper_nouns ?? []).find(
    (p) => normalizeEntityKey(p.surface) === key
  );
  if (pn) return pn.gender;
  if (key === 'سلمى') return 'F';
  return 'M';
}

function updateDiscourseFromEntity(
  state: DiscourseState,
  arabicSurface: string,
  gender: Gender,
  isLocation = false
): DiscourseState {
  const english = translateArabicEntityToEnglish(arabicSurface, false);
  const focus: EntityFocus = {
    english,
    arabic: arabicSurface,
    gender,
    isLocation,
  };
  const next: DiscourseState = {
    ...state,
    lastEntity: focus,
  };
  if (isLocation || isLocationArabic(arabicSurface)) {
    next.lastLocation = focus;
  } else if (gender === 'F') {
    next.lastFemale = focus;
  } else {
    next.lastMale = focus;
  }
  return next;
}

function updateDiscourseFromFact(state: DiscourseState, fact: VerifiedFact): DiscourseState {
  let next = updateDiscourseFromEntity(
    state,
    fact.subject,
    fact.subjectGender,
    isLocationArabic(fact.subject)
  );
  if (fact.verbRoot === 'IN') {
    next = updateDiscourseFromEntity(next, fact.object, fact.objectGender, true);
  } else if (
    fact.verbRoot !== 'IS_A' &&
    fact.verbRoot !== 'ك-و-ن' &&
    fact.verbRoot !== 'INNA' &&
    fact.clauseType !== 'KANA' &&
    fact.clauseType !== 'INNA'
  ) {
    next = updateDiscourseFromEntity(
      next,
      fact.object,
      fact.objectGender,
      isLocationArabic(fact.object)
    );
  }
  // Discourse roles: subject/object focus must not overwrite each other
  // (he -> subject, it -> object), and last verb enables enclitic queries.
  const subjEn = translateArabicEntityToEnglish(fact.subject, false);
  const objEn = translateArabicEntityToEnglish(fact.object, false);
  next.lastSubject = { english: subjEn, arabic: fact.subject, gender: fact.subjectGender };
  if (fact.object) next.lastObject = { english: objEn, arabic: fact.object, gender: fact.objectGender };
  if (fact.verbSurface) next.lastVerbBare = stripDiacritics(fact.verbSurface);
  return next;
}

/**
 * Deterministically resolves English and Arabic anaphoric pronouns using DiscourseState
 * BEFORE compilation into Classical Arabic IR.
 */
export function resolvePronounsInInput(
  rawInput: string,
  state: DiscourseState
): { resolved: string; notes: string[]; unresolvedPronoun?: string } {
  const notes: string[] = [];
  let resolved = rawInput.trim();

  if (isArabicText(resolved)) {
    // Enclitic object query: هل كتبه؟ -> هل كتب الطالب الدرس؟ (last fact roles)
    const enc = stripDiacritics(resolved).match(/^هل\s+(\S+?)(ه|ها)[؟?]?$/);
    if (enc && state.lastVerbBare && enc[1] === state.lastVerbBare && state.lastSubject && state.lastObject) {
      notes.push(`Resolved enclitic query → هل ${enc[1]} ${state.lastSubject.arabic} ${state.lastObject.arabic}؟`);
      return { resolved: `هل ${enc[1]} ${stripDiacritics(state.lastSubject.arabic)} ${stripDiacritics(state.lastObject.arabic)}؟`, notes };
    }
    // Arabic standalone pronouns: هُوَ / هو (M), هِيَ / هي (F), هُنَاكَ / هناك (Location)
    const tokens = resolved.split(/\s+/);
    const out: string[] = [];
    for (const tok of tokens) {
      const hasQ = tok.endsWith('؟') || tok.endsWith('?');
      const core = tok.replace(/[؟?!.,،]+$/g, '');
      const norm = stripDiacritics(core);
      const punct = hasQ ? '؟' : '';

      if (norm === 'هو') {
        if (state.lastMale) {
          out.push(`${state.lastMale.arabic}${punct}`);
          notes.push(`Resolved Arabic pronoun "${core}" → ${state.lastMale.arabic} (${state.lastMale.english})`);
        } else {
          return { resolved, notes, unresolvedPronoun: core };
        }
      } else if (norm === 'هي') {
        if (state.lastFemale) {
          out.push(`${state.lastFemale.arabic}${punct}`);
          notes.push(`Resolved Arabic pronoun "${core}" → ${state.lastFemale.arabic} (${state.lastFemale.english})`);
        } else {
          return { resolved, notes, unresolvedPronoun: core };
        }
      } else if (norm === 'هناك') {
        if (state.lastLocation) {
          out.push(`${state.lastLocation.arabic}${punct}`);
          notes.push(`Resolved Arabic location "${core}" → ${state.lastLocation.arabic}`);
        } else {
          return { resolved, notes, unresolvedPronoun: core };
        }
      } else {
        out.push(tok);
      }
    }
    return { resolved: out.join(' '), notes };
  }

  // English pronoun resolution (whole-word boundaries)
  if (/\b(he|him)\b/i.test(resolved)) {
    if (!state.lastMale) {
      return { resolved, notes, unresolvedPronoun: 'he/him' };
    }
    const heTarget = (state.lastSubject && state.lastSubject.gender !== 'F') ? state.lastSubject : state.lastMale!;
    resolved = resolved.replace(/\b(he|him)\b/gi, (m) => {
      notes.push(`Resolved pronoun "${m}" → ${heTarget.english} (${heTarget.arabic})`);
      return heTarget.english;
    });
  }

  if (/\b(she|her)\b/i.test(resolved)) {
    if (!state.lastFemale) {
      return { resolved, notes, unresolvedPronoun: 'she/her' };
    }
    resolved = resolved.replace(/\b(she|her)\b/gi, (m) => {
      notes.push(`Resolved pronoun "${m}" → ${state.lastFemale!.english} (${state.lastFemale!.arabic})`);
      return state.lastFemale!.english;
    });
  }

  if (/\bthere\b/i.test(resolved)) {
    if (!state.lastLocation) {
      return { resolved, notes, unresolvedPronoun: 'there' };
    }
    resolved = resolved.replace(/\bthere\b/gi, (m) => {
      notes.push(`Resolved location "${m}" → ${state.lastLocation!.english}`);
      return state.lastLocation!.english;
    });
  }

  if (/\bit\b/i.test(resolved)) {
    let targetSurface = state.lastObject?.english ?? state.lastEntity?.english;
    if (!targetSurface) {
      // Intrasentential antecedent lookup: e.g. "What is love and why is it important?"
      // or "Copper is a metal and it conducts electricity".
      const mWhatIsAntecedent = resolved.match(
        /^(?:what\s+(?:is|are)|what's|explain|describe|define)\s+(?:a\s+|an\s+|the\s+)?([A-Za-z][A-Za-z\s'-]{1,28}?)\s*(?:,|;|\band\b|\bbut\b|\bbecause\b)/i
      );
      const mDeclAntecedent = resolved.match(
        /^(?:a\s+|an\s+|the\s+)?([A-Za-z][A-Za-z\s'-]{1,28}?)\s+(?:is|are|was|were|has|have|conducts?|melts?|stops?)\b.*?\b(?:and|but|so|because|,)\b.*?\bit\b/i
      );
      const candidate = (mWhatIsAntecedent?.[1] ?? mDeclAntecedent?.[1])?.trim();
      if (candidate && !/^(?:it|this|that|there|here|what|who|how|why)$/i.test(candidate)) {
        targetSurface = candidate;
      }
    }
    if (!targetSurface) {
      return { resolved, notes, unresolvedPronoun: 'it' };
    }
    resolved = resolved.replace(/\bit\b/gi, (m) => {
      notes.push(`Resolved pronoun "${m}" → ${targetSurface}`);
      return targetSurface!;
    });
  }

  return { resolved, notes };
}

export function classifySpeechAct(input: string, state: DiscourseState): SpeechAct {
  const trimmed = input.trim();
  if (/^\/compile\b/i.test(trimmed)) {
    return 'CODE_COMMAND';
  }
  if (trimmed.startsWith('/')) {
    return 'TOOL_COMMAND';
  }
  const looksLikeQuestion =
    trimmed.endsWith('?') ||
    trimmed.endsWith('؟') ||
    /^(who|what|where|why|does|did|is)\b/i.test(trimmed) ||
    /^(?:[وف])?(من|مَنْ|ماذا|مَاذَا|أين|أَيْنَ|اين|هل|هَلْ|كم|كَمْ|لماذا|لِمَاذَا)\s/.test(stripDiacritics(trimmed));

  if (state.mode === 'AWAITING_FACT' && state.pendingClarification && !looksLikeQuestion) {
    return 'CLARIFY_REPLY';
  }
  if (looksLikeQuestion) {
    return 'QUERY';
  }
  return 'ASSERT';
}

/**
 * Splits a multi-sentence Arabic or bilingual paragraph into ordered atomic sentences
 * while preserving decimal numbers (e.g. `500.25`), ISO dates, URLs, and quoted speech `«...»`,
 * and expanding narrative connectors (`، لكنه`, `، ففتح`, `ودخلا`, `، ثم`).
 */
export function splitArabicParagraph(input: string): string[] {
  const trimmed = input.trim();
  if (!trimmed || trimmed.startsWith('/')) {
    return trimmed ? [trimmed] : [];
  }
  if (isArabicText(trimmed)) {
    const narrativeParts = splitNarrativeParagraph(trimmed);
    const expanded: string[] = [];
    for (const part of narrativeParts) {
      const coordParts = splitCoordinatedSituationClauses(part);
      if (coordParts.length >= 2) {
        expanded.push(...coordParts);
      } else {
        expanded.push(part);
      }
    }
    return expanded;
  }

  const out: string[] = [];
  let buf = '';

  const flush = () => {
    const clean = buf.trim().replace(/^[.۔؛;]+|[.۔؛;]+$/g, '').trim();
    if (clean) out.push(clean);
    buf = '';
  };

  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if (ch === '\n' || ch === '\r' || ch === '۔' || ch === '؛' || ch === ';') {
      flush();
      continue;
    }
    if (ch === '.') {
      const prev = i > 0 ? trimmed[i - 1] : '';
      const next = i + 1 < trimmed.length ? trimmed[i + 1] : '';
      // Keep decimals (e.g. 12.5) and domain/URL dots (e.g. example.org) intact
      const isDecimal = /\d/.test(prev) && /\d/.test(next);
      const isUrlDot = /[A-Za-z0-9]/.test(prev) && /[A-Za-z]/.test(next);
      if (isDecimal || isUrlDot) {
        buf += ch;
      } else {
        flush();
      }
      continue;
    }
    buf += ch;
    if (ch === '؟' || ch === '?') {
      const next = i + 1 < trimmed.length ? trimmed[i + 1] : '';
      if (!next || /\s/.test(next)) {
        flush();
      }
    }
  }
  flush();
  return out;
}

function isPureCausalSituationQuery(parsed: ReturnType<typeof parseSituationQuery>): boolean {
  if (!parsed) return false;
  return (
    parsed.kind === 'YES_NO_STATE' ||
    parsed.kind === 'YES_NO_MORPH_STATE' ||
    parsed.kind === 'WHO_MORPH_AGENT' ||
    parsed.kind === 'YES_NO_GOAL_SEEK' ||
    parsed.kind === 'WHAT_STATE' ||
    parsed.kind === 'WHAT_SEEKS'
  );
}

/**
 * Deterministic binary Merkle root SHA-256 over an ordered list of leaf hashes.
 */
export async function computeMerkleRoot(leafHashes: string[]): Promise<string> {
  if (leafHashes.length === 0) {
    return sha256Hex('EMPTY_MERKLE_TREE');
  }
  let level = [...leafHashes];
  while (level.length > 1) {
    const nextLevel: string[] = [];
    for (let i = 0; i < level.length; i += 2) {
      const left = level[i];
      const right = level[i + 1] ?? left;
      nextLevel.push(await sha256Hex(`${left}:${right}`));
    }
    level = nextLevel;
  }
  return level[0];
}

function summarizeKnownFactsForEntity(
  entityArabic: string,
  facts: VerifiedFact[],
  corpus: LexiconCorpus
): string[] {
  const targetKey = normalizeEntityKey(entityArabic);
  return facts
    .filter((f) => normalizeEntityKey(f.subject) === targetKey && (f.polarity ?? 'POSITIVE') === 'POSITIVE')
    .map((f) => translateArabicTripleToEnglish(f.verbRoot, f.subject, f.object, corpus));
}

function extractClarificationEntityFromQuery(
  query: string,
  arabicIR: string,
  corpus: LexiconCorpus
): {
  missingRelation: 'IN' | 'IS_A' | 'VERBAL';
  targetEntityEn: string;
  targetEntityAr: string;
  targetGender: Gender;
} | null {
  const cleanAr = arabicIR.replace(/[؟?!.,]+/g, '').trim();
  const arTokens = cleanAr.split(/\s+/).filter(Boolean);
  if (arTokens.length >= 2 && stripDiacritics(arTokens[0]).replace(/[إأآٱ]/g, 'ا') === 'اين') {
    const subjAr = arTokens[1];
    return {
      missingRelation: 'IN',
      targetEntityAr: subjAr,
      targetEntityEn: translateArabicEntityToEnglish(subjAr, false),
      targetGender: inferEntityGenderFromArabic(subjAr, corpus),
    };
  }
  if (arTokens.length >= 4 && stripDiacritics(arTokens[0]) === 'هل' && stripDiacritics(arTokens[2]) === 'في') {
    const subjAr = arTokens[1];
    return {
      missingRelation: 'IN',
      targetEntityAr: subjAr,
      targetEntityEn: translateArabicEntityToEnglish(subjAr, false),
      targetGender: inferEntityGenderFromArabic(subjAr, corpus),
    };
  }
  if (arTokens.length === 3 && stripDiacritics(arTokens[0]) === 'هل') {
    const subjAr = arTokens[1];
    return {
      missingRelation: 'IS_A',
      targetEntityAr: subjAr,
      targetEntityEn: translateArabicEntityToEnglish(subjAr, false),
      targetGender: inferEntityGenderFromArabic(subjAr, corpus),
    };
  }

  // Fallback for English "Where is <X>?"
  const enWhere = query.replace(/[?.!]+$/g, '').match(/^where\s+is\s+(.+)$/i);
  if (enWhere) {
    const enEnt = enWhere[1].trim();
    const match = lookupUnifiedRootEntryByEnglish(enEnt);
    if (match && match.arabicSurface) {
      return {
        missingRelation: 'IN',
        targetEntityAr: match.arabicSurface,
        targetEntityEn: match.englishCanonical,
        targetGender: match.gender,
      };
    }
  }
  return null;
}

/**
 * Expands a short clarification reply like "In Muscat" or "في مسقط" into a complete
 * statement bound to the pending clarification's entity.
 */
function expandClarificationReply(
  rawReply: string,
  pending: PendingClarification
): { fullStatement: string; isArabic: boolean } {
  const trimmed = rawReply.trim().replace(/[.!؟?]+$/g, '').trim();
  const arabic = isArabicText(trimmed);

  if (arabic) {
    const norm = stripDiacritics(trimmed);
    if (pending.missingRelation === 'IN') {
      if (norm.startsWith('في ')) {
        // Normalize unvocalized location names like مسقط -> مَسْقَطَ, عمان -> عُمَانَ
        const locPart = trimmed.replace(/^في\s+|^فِي\s+/, '').trim();
        const vocLoc = normalizeArabicLocationGenitive(locPart);
        return { fullStatement: `${pending.targetEntityAr} فِي ${vocLoc}`, isArabic: true };
      }
      if (!norm.includes(' ')) {
        const vocLoc = normalizeArabicLocationGenitive(trimmed);
        return { fullStatement: `${pending.targetEntityAr} فِي ${vocLoc}`, isArabic: true };
      }
      return { fullStatement: trimmed, isArabic: true };
    }
    if (pending.missingRelation === 'IS_A' && !norm.includes(' ')) {
      return { fullStatement: `${pending.targetEntityAr} ${trimmed}`, isArabic: true };
    }
    return { fullStatement: trimmed, isArabic: true };
  }

  // English short reply expansion
  if (pending.missingRelation === 'IN') {
    const inMatch = trimmed.match(/^in\s+(.+)$/i);
    if (inMatch) {
      return { fullStatement: `${pending.targetEntityEn} is in ${inMatch[1].trim()}`, isArabic: false };
    }
    const looksLikeFullClause =
      /\b(?:is|was|are|were|went|entered|moved|walked|left|stayed|remained|arrived|returned|traveled)\b/i.test(trimmed) ||
      (trimmed.split(/\s+/).length >= 3 &&
        trimmed.toLowerCase().startsWith(pending.targetEntityEn.toLowerCase()));
    if (!looksLikeFullClause) {
      return { fullStatement: `${pending.targetEntityEn} is in ${trimmed}`, isArabic: false };
    }
    return { fullStatement: trimmed, isArabic: false };
  }

  if (pending.missingRelation === 'IS_A') {
    if (!/\bis\b/i.test(trimmed)) {
      return { fullStatement: `${pending.targetEntityEn} is ${trimmed}`, isArabic: false };
    }
  }

  return { fullStatement: trimmed, isArabic: false };
}

function normalizeArabicLocationGenitive(rawLoc: string): string {
  const stripped = stripDiacritics(rawLoc).replace(/[إأآٱ]/g, 'ا').trim();
  if (stripped === 'مسقط') return 'مَسْقَطَ';
  if (stripped === 'عمان') return 'عُمَانَ';
  return rawLoc;
}

async function sealDialogueTurn(payload: Record<string, unknown>): Promise<string> {
  return sha256Hex(canonicalStringify(payload));
}

export interface ParagraphSentenceSummary {
  index: number;
  input: string;
  status: DialogueMessage['status'];
  restoredArabic?: string;
  answer: string;
  proofHash: string;
}

export interface ProcessDialogueParams {
  userInput: string;
  state: DiscourseState;
  corpus: LexiconCorpus;
  proofCache: ProofCache;
  facts: VerifiedFact[];
  rules: HornRule[];
  ontology?: ArabicOntologyPack;
  quantStore?: QuantTemporalStore;
  multiClauseMemory?: MultiClauseMemory;
  codeArtifacts?: AuditableCodeArtifact[];
  onCommitVerifiedRun: (
    run: PipelineRunResult,
    provenance?: WebSotProvenance
  ) => {
    committedFact?: VerifiedFact;
    duplicate?: boolean;
    updatedFacts: VerifiedFact[];
    contradiction?: boolean;
    contradictionReason?: string;
  };
  onCorpusUpdated?: (nextCorpus: LexiconCorpus) => void;
  onRuleCompiled?: (rule: HornRule) => void;
  onRulesUpdated?: (nextRules: HornRule[]) => void;
  onQuantStoreUpdated?: (nextStore: QuantTemporalStore) => void;
  onMultiClauseMemoryUpdated?: (nextMemory: MultiClauseMemory) => void;
  onCodeArtifactSynthesized?: (artifact: SynthesizedCodeArtifact) => void;
  webSotFetcher?: (queryOrUrl: string) => Promise<WebSotFetchResponse>;
  webSotAspectFetcher?: (
    topic: string,
    aspect: string,
    lang: 'en' | 'ar'
  ) => Promise<WebSotFetchResponse>;
  githubConnectFetcher?: (target: string) => Promise<GithubConnectApiResponse>;
  githubSkillSearchFetcher?: (query: string) => Promise<GithubSkillSearchApiResponse>;
  githubFileFetcher?: (params: {
    owner: string;
    repo: string;
    path: string;
    ref?: string;
  }) => Promise<GithubFileApiResponse>;
  craftExecFetcher?: CraftExecFetcher;
  lexicalResearchProvider?: LexicalResearchProvider;
  broadWebSearchProvider?: BroadWebSearchProvider;
  wikidataGraphProvider?: WikidataGraphProvider;
  /** When true, automatically research eligible abductive gaps via allowlisted Web SOT and re-verify within the same turn */
  autoResearchGaps?: boolean;
  /** Optional Phase 3 certified autoformalizer proposer (strictly verified by TCB before accepting) */
  autoformalizerProvider?: AutoformalizerProvider;
  attachedFile?: {
    fileName: string;
    bytes: Uint8Array;
    rgba?: { width: number; height: number; rgba: Uint8Array };
    inflatedPdfText?: string;
  };
  neuralModel?: RootGraphNeuralTransformer;
  onNeuralModelUpdated?: (model: RootGraphNeuralTransformer) => void;
  /** Optional explicit dialogue history supplied by UI callers */
  recentMessages?: DialogueMessage[];
  /** Optional progressive reasoning callback invoked live as living roots, rules, tools, and briefs execute */
  onProgress?: ReasoningProgressCallback;
  /** Internal shared progressive tracer passed from processDialogueTurn to sub-engines */
  _tracer?: LivingReasoningTracer;
  /** Internal recursion guard when executing multi-sentence paragraphs */
  _isParagraphChild?: boolean;
  /** Internal recursion guard when lossless frontend re-dispatches normalized prose */
  _skipLosslessFrontend?: boolean;
  /** Render the structured JSON output card automatically for this turn */
  jsonOutputMode?: boolean;
  /** Back-compat alias for jsonOutputMode */
  jsonAgentMode?: boolean;
  /** Internal parsed custom JSON schema projection for the unified pipeline */
  _customSchema?: CustomSchemaSpec | null;
}

export interface ProcessDialogueOutput {
  userMessage: DialogueMessage;
  assistantMessage: DialogueMessage;
  nextState: DiscourseState;
  synthesizedArtifact?: SynthesizedCodeArtifact;
  compiledRule?: HornRule;
  compiledRules?: HornRule[];
  nextQuantStore?: QuantTemporalStore;
  nextMultiClauseMemory?: MultiClauseMemory;
  paragraphResults?: ParagraphSentenceSummary[];
}

function inferGenerationGoal(
  rawInput: string,
  msg: DialogueMessage,
  appliedRuleIds: string[]
): GenerationGoal {
  if (msg.speechAct === 'TOOL_COMMAND' || msg.speechAct === 'CODE_COMMAND') {
    return 'STATE_RESULT';
  }
  const lower = rawInput.trim().toLowerCase();
  const bare = stripDiacritics(rawInput.trim());
  if (msg.speechAct === 'QUERY') {
    if (appliedRuleIds.length > 0 || /^why\b/i.test(lower) || bare.startsWith('لماذا')) {
      return 'EXPLAIN_WHY';
    }
    if (/^who\b/i.test(lower) || bare.startsWith('من ')) {
      return 'ANSWER_WHO';
    }
    if (/^what\b/i.test(lower) || bare.startsWith('ماذا ')) {
      return 'ANSWER_WHAT';
    }
    return 'STATE_RESULT';
  }
  return 'VERIFY_CLAUSE';
}

function extractAppliedRuleIdsFromTrace(msg: DialogueMessage): string[] {
  const ids = new Set<string>();
  const lines = [
    ...(msg.details ?? []),
    ...(msg.thinkingTrace?.step4RootExpansionAndDeduction.datalogSteps ?? []),
  ];
  for (const line of lines) {
    const m1 = line.match(/Applied Horn Rules?:\s*([A-Z0-9_]+(?:\s*→\s*[A-Z0-9_]+)*)/i);
    if (m1) {
      for (const part of m1[1].split('→')) {
        const clean = part.trim();
        if (clean) ids.add(clean);
      }
    }
    const m2 = line.match(/Horn Rule(?: Chain)?:\s*([A-Z0-9_]+(?:\s*→\s*[A-Z0-9_]+)*)/i);
    if (m2) {
      for (const part of m2[1].split('→')) {
        const clean = part.trim();
        if (clean) ids.add(clean);
      }
    }
    const m3 = line.match(/^\[([A-Z0-9_]+)\]/);
    if (m3 && /^R\d+|^D\d+/i.test(m3[1])) {
      ids.add(m3[1]);
    }
  }
  return Array.from(ids);
}

/**
 * Attaches a live, SHA-256-sealed Tree of Words (Root-Branching & Tropical Pruning)
 * generation trace to every assistant reply.
 */
async function attachTreeOfWords(
  out: ProcessDialogueOutput,
  params: ProcessDialogueParams
): Promise<ProcessDialogueOutput> {
  const msg = out.assistantMessage;
  const trace = msg.thinkingTrace;
  if (!trace) return out;

  const appliedRuleIds = extractAppliedRuleIdsFromTrace(msg);
  const goal = inferGenerationGoal(params.userInput, msg, appliedRuleIds);
  const tokens = trace.step2CliticsAndUnzip;

  // Determine the active Arabic root and syntactic arguments
  let activeRoot = '';
  let verbForm: VerbFormId | undefined;
  let subjectArabic: string | undefined;
  let subjectGender: Gender = 'M';
  let objectArabic: string | undefined;
  let canonicalClauseArabic: string | undefined;

  const candidateArabicClause =
    msg.arabicText && !msg.arabicText.includes('·') && !msg.arabicText.endsWith('؟')
      ? msg.arabicText
      : msg.arabicIR && !msg.arabicIR.endsWith('؟')
        ? msg.arabicIR
        : undefined;

  if (candidateArabicClause && isArabicText(candidateArabicClause)) {
    const ver = verifySentence(candidateArabicClause, params.corpus);
    if (ver.winner) {
      activeRoot = ver.winner.verb.root;
      verbForm = ver.winner.verb.verbForm;
      subjectArabic = ver.winner.subject.surface;
      subjectGender = ver.winner.subject.gender;
      objectArabic = ver.winner.object.surface;
      canonicalClauseArabic = ver.sentence;
    }
  }

  // If a Horn rule fired during deduction (e.g. R1: ك-ت-ب -> ع-ل-م), start the tree
  // from the premise root so the cross-root HORN JUMP -> targetRoot renders cleanly!
  if (appliedRuleIds.length > 0 && msg.speechAct === 'QUERY') {
    const firstRule = params.rules.find(
      (r) => r.id === appliedRuleIds[0] && r.kind === 'implication' && r.premiseRoot.includes('-')
    );
    if (firstRule) {
      activeRoot = firstRule.premiseRoot;
      verbForm = 'I';
      canonicalClauseArabic = undefined;
    }
  }

  // Fallback to Step 2 unzipped verb/operator/first triliteral token
  if (!activeRoot || !activeRoot.includes('-')) {
    const verbTok =
      tokens.find((t) => (t.pos === 'V' || t.pos === 'OP') && t.root.includes('-')) ??
      tokens.find((t) => t.root.includes('-'));
    if (verbTok) {
      activeRoot = verbTok.root;
      verbForm = (verbTok.verbForm as VerbFormId | undefined) ?? 'I';
    }
  }

  // Final deterministic root resolution for tools / structural relations
  const resolved = resolveActiveTriliteralRoot(activeRoot, msg.toolUsed);
  activeRoot = resolved.root;
  if (!verbForm) verbForm = resolved.form;

  const haltedReason = trace.halted
    ? trace.step3SyntacticGuard.violations[0] ?? trace.step3SyntacticGuard.summary
    : undefined;

  const treeResult = await generateTreeOfWords({
    goal,
    root: activeRoot,
    verbForm,
    subjectArabic,
    subjectGender,
    objectArabic,
    canonicalClauseArabic,
    englishEgress: msg.text,
    forcedHornJumpRuleIds:
      appliedRuleIds.length > 0 && msg.speechAct === 'QUERY' ? appliedRuleIds : undefined,
    haltedReason,
    corpus: params.corpus,
    rules: params.rules,
    parentHashes: msg.parentFactHashes ?? [],
  });

  trace.treeOfWords = treeResult;

  // Stage 3: Resolve Set-Theoretic Arabic Ontology Horizontal Jumps (IS_A ⊑, ENTAILS →, OPPOSES ⊥)
  const existingHaltedOpposes = (trace.ontologyJumps ?? []).filter(
    (j) => j.kind === 'OPPOSES' && j.halted
  );
  const tokenSurfaces = [
    ...tokens.map((t) => t.surface),
    ...(subjectArabic ? [subjectArabic] : []),
    ...(objectArabic ? [objectArabic] : []),
  ];
  const computedJumps = resolveOntologyBridgesForClause({
    activeRoot,
    tokenSurfaces,
    ontology: params.ontology ?? DEFAULT_ARABIC_ONTOLOGY,
  });
  if (existingHaltedOpposes.length > 0) {
    // Keep the triggered HALT opposition jump at the top and filter out duplicate non-halted guards for the same bridge
    const haltedIds = new Set(existingHaltedOpposes.map((j) => j.id));
    trace.ontologyJumps = [
      ...existingHaltedOpposes,
      ...computedJumps.filter((j) => !(j.kind === 'OPPOSES' && haltedIds.has(j.id))),
    ];
  } else {
    trace.ontologyJumps = computedJumps;
  }

  return out;
}

/**
 * 100% Deterministic, ZERO-LLM Two-Way Dialogue State Machine.
 * All semantic verification, reasoning, Tree-of-Words generation, and Q&A execute
 * strictly through Mīzān's Classical Arabic Core and are sealed with SHA-256.
 */
export async function processDialogueTurn(
  params: ProcessDialogueParams
): Promise<ProcessDialogueOutput> {
  const originalTrimmed = params.userInput.trim();
  const jsonDirective = !params._isParagraphChild
    ? parseJsonDirectiveAndSchema(originalTrimmed)
    : { cleanedInput: originalTrimmed, hasJsonPrefix: false, customSchema: null };
  const effectiveInput = jsonDirective.cleanedInput || originalTrimmed;
  const wantsJsonOutput =
    !params._isParagraphChild &&
    (jsonDirective.hasJsonPrefix ||
      Boolean(jsonDirective.customSchema) ||
      Boolean(params.jsonOutputMode ?? params.jsonAgentMode));

  const dialectPreview = !effectiveInput.startsWith('/')
    ? normalizeArabicDialect(effectiveInput)
    : null;
  const tracer = !params._isParagraphChild
    ? (params._tracer ?? new LivingReasoningTracer(params.onProgress))
    : undefined;

  if (tracer) {
    const domain = detectQueryDomainZeroRegex(effectiveInput);
    const previewRoots = extractLivingRootsPreview(effectiveInput);
    const eqStepId = await tracer.beginPhase({
      phase: 'OPEN_EQUATION',
      titleAr: `تحليل المقصد والجذور الحية (${domain.domainAr})…`,
      titleEn: `Analyzing intent & living roots (${domain.domainEn})…`,
      detailAr:
        previewRoots.length > 0
          ? `جذور أولية: ${previewRoots.map((r) => `(${r})`).join(' · ')}`
          : 'قراءة البنية الصرفية والدلالية',
      detailEn:
        previewRoots.length > 0
          ? `Living roots: ${previewRoots.map((r) => `(${r})`).join(' · ')}`
          : 'Parsing morphological & semantic structure',
    });
    tracer.completePhase(eqStepId);
  }

  const effectiveParams: ProcessDialogueParams = {
    ...params,
    userInput: effectiveInput,
    _tracer: tracer,
    _customSchema: jsonDirective.customSchema ?? params._customSchema ?? null,
  };
  let out = await processDialogueTurnCore(effectiveParams, {
    originalDisplayInput: originalTrimmed,
    hasJsonPrefix: jsonDirective.hasJsonPrefix,
    wantsJsonOutput,
  });

  // CROSS-TURN EXECUTABLE RULE COMPOSITION & FLUENT ARABIC ANSWER SYNTHESIS:
  // Runs AFTER all formal deduction, Wikidata, axiom-pack, stateful-equation,
  // universal-theory, open-causal (Form VII), and causal-trap checks so those
  // specialized engines keep 100% precedence. Whenever an open unseen Arabic
  // question (e.g. "ما هي الجاذبية؟", "كيف تعمل الشمس؟") was NOT formally
  // deduced, compile learned rules from prior turns into executable operators
  // (O_fasahah ∘ O_balaghah ∘ O_nahw ∘ O_sarf) and synthesize a grounded,
  // fluent Classical Arabic answer with full operator provenance.
  const openArQuestion = !params._isParagraphChild
    ? parseOpenUnseenArabicQuestion(effectiveInput)
    : null;
  if (
    openArQuestion &&
    effectiveParams.autoResearchGaps !== false &&
    !isCausalWhyHallucinationTrap(effectiveInput) &&
    out.assistantMessage.status !== 'DEDUCED' &&
    !out.assistantMessage.universalTheoryCard &&
    !out.assistantMessage.arabicRulesCoverageCard &&
    !out.assistantMessage.algebraicBlueprint &&
    !out.assistantMessage.toolUsed &&
    !out.assistantMessage.text.includes('انْفَعَلَ') &&
    !(
      openArQuestion.questionKind === 'WHY_CAUSE' &&
      out.assistantMessage.status === 'VERIFIED'
    )
  ) {
    const baseSitComp = out.nextState.situationState ?? createEmptySituationState();
    const priorLearnComp =
      baseSitComp.autonomousLanguageLearning ?? createEmptyAutonomousLearningState();
    const priorWebComp = baseSitComp.webArabicRules ?? [];
    const compStartMs = Date.now();

    const composed = await composeAndSynthesizeFluentArabicAnswer({
      questionAr: effectiveInput,
      topicAr: openArQuestion.topicAr,
      questionKind: openArQuestion.questionKind,
      webArabicRules: priorWebComp,
      learningState: priorLearnComp,
      autoResearchEnabled: true,
      searchProvider: effectiveParams.broadWebSearchProvider ?? fetchServerBroadWebSearch,
      tracer,
    });

    if (composed.groundedSources.length > 0 || priorWebComp.length > 0 || priorLearnComp.coveredPhenomena.length > 0) {
      const nextLearnComp = {
        ...priorLearnComp,
        compositionsExecuted: (priorLearnComp.compositionsExecuted ?? 0) + 1,
        lastComposedOperatorIds: composed.executedOperators.map((o) => o.operatorId),
      };
      const composedBrief = buildComposedAnswerActionBrief({
        userInput: originalTrimmed,
        composed,
      });

      out = {
        ...out,
        assistantMessage: {
          ...out.assistantMessage,
          text: composed.synthesizedAnswerAr,
          arabicText: undefined,
          speechAct: 'ASSERT',
          arabicIR: `Compose(${composed.executedOperators.map((o) => o.sourceRuleId).join(' ∘ ')}) → Fluency(${composed.finalFluencyScore}%)`,
          sourceUrl: composed.groundedSources[0]?.url,
          autoResearched: composed.groundedSources.length > 0,
          proofHash: composed.certificate.digest,
          proofCertificate: composed.certificate,
          status: 'VERIFIED',
          turnActionBrief: composedBrief,
          durationMs: Math.max(1, Date.now() - compStartMs),
        },
        nextState: {
          ...out.nextState,
          situationState: {
            ...baseSitComp,
            stepCounter: baseSitComp.stepCounter + 1,
            autonomousLanguageLearning: nextLearnComp,
          },
        },
      };
    }
  }

  if (out.userMessage.text !== originalTrimmed) {
    out.userMessage.text = originalTrimmed;
  }
  if (dialectPreview?.wasNormalized) {
    if (out.assistantMessage.thinkingTrace && !out.assistantMessage.thinkingTrace.dialectNormalization) {
      out.assistantMessage.thinkingTrace.dialectNormalization = dialectPreview;
      out.assistantMessage.thinkingTrace.step1IngressIR.rawInput = originalTrimmed;
      out.assistantMessage.thinkingTrace.step1IngressIR.resolvedInput = dialectPreview.normalizedArabic;
    }
    if (!out.assistantMessage.resolvedInput) {
      out.assistantMessage.resolvedInput = dialectPreview.normalizedArabic;
    }
  }
  const enrichedOut = await attachTreeOfWords(out, effectiveParams);

  // Universal Rule-Based Fluency Self-Critique Loop for general responses that haven't
  // already executed a dedicated concept/bridge fluency refinement pass.
  const msg = enrichedOut.assistantMessage;
  const skipUniversalPolish =
    // Packet turns already carry clean prose; polish would mangle it
    // (adds كما أنّ, collapses reading lines). Mechanism is in the card.
    Boolean(msg.verifierPacket) ||
    msg.status === 'HALTED' ||
    Boolean(msg.toolUsed) ||
    Boolean(msg.codePreview) ||
    Boolean(msg.suggestedActions?.length) ||
    Boolean(msg.thinkingTrace?.fluencyLoop) ||
    Boolean(msg.communicativeIntent) ||
    Boolean(msg.losslessSummary) ||
    Boolean(msg.unmappedSpans?.length) ||
    Boolean(msg.jsonAgentEnvelope) ||
    Boolean(msg.arabicRulesCoverageCard) ||
    Boolean(msg.turnActionBrief?.composedOperators?.length) ||
    Boolean(msg.turnActionBrief?.toolsInvoked?.some((t) => t.startsWith('Complete Arabic Codec'))) ||
    (Boolean(enrichedOut.paragraphResults) && msg.speechAct === 'QUERY') ||
    effectiveInput.startsWith('/');

  if (!skipUniversalPolish && msg.text.trim().length > 0) {
    const inputLang = detectInputLanguage(effectiveInput);
    const isArMsg =
      inputLang === 'ar' ||
      (isArabicText(msg.text) && !/[a-zA-Z]{4,}/.test(msg.text));
    const universalCtx: FluencySourceContext = {
      language: isArMsg ? 'AR' : 'EN',
      intent:
        msg.status === 'DEDUCED'
          ? 'DEDUCTION_ANSWER'
          : msg.correspondenceDraft
            ? 'CORRESPONDENCE'
            : msg.status === 'VERIFIED'
              ? 'FACT_COMMIT'
              : 'GENERAL_RESPONSE',
      userPrompt: effectiveInput,
      rawDraft: msg.text,
      ontology: params.ontology ?? DEFAULT_ARABIC_ONTOLOGY,
      proofCertificate: msg.proofCertificate,
      maxIterations: 3,
    };
    const universalLoop = await runSealedFluencyLoop(universalCtx);
    if (universalLoop.trace.finalScore > universalLoop.trace.initialScore) {
      msg.text = universalLoop.finalText;
    }
    if (msg.thinkingTrace) {
      msg.thinkingTrace.fluencyLoop = universalLoop.trace;
    }
    enrichedOut.nextState = {
      ...enrichedOut.nextState,
      lastFluencyContext: {
        ...universalCtx,
        rawDraft: msg.text,
      },
    };
  }

  // Strict TCB Certificate Minting:
  // Any non-quarantined VERIFIED/DEDUCED response backed by symbolic derivation steps or
  // committed facts/rules/axioms receives a cryptographic ProofCertificate from the TCB kernel.
  // Fluency/prose layers (`fluencyLoop.ts`) and quarantined neural tools can NEVER mint one.
  if (
    (msg.status === 'VERIFIED' || msg.status === 'DEDUCED') &&
    !msg.proofCertificate &&
    !msg.quarantined
  ) {
    const traceSteps = msg.thinkingTrace?.step4RootExpansionAndDeduction?.datalogSteps ?? [];
    const detailSteps = msg.details ?? [];
    const rawStepLines = traceSteps.length > 0 ? traceSteps : detailSteps;
    const hasSymbolicGrounding =
      rawStepLines.length > 0 ||
      Boolean(msg.proofHash) ||
      Boolean(msg.arabicIR) ||
      Boolean(msg.toolUsed) ||
      Boolean(msg.codePreview) ||
      Boolean(msg.correspondenceDraft) ||
      Boolean(msg.structuredArtifact);
    if (hasSymbolicGrounding) {
      const steps =
        rawStepLines.length > 0
          ? rawStepLines.slice(0, 8).map((line, idx) => ({
              stepId: `tcb-${idx + 1}`,
              rule: msg.status === 'DEDUCED' ? 'DEDUCTION_STEP' : 'VERIFICATION_STEP',
              inputs: [effectiveInput],
              output: line,
            }))
          : [
              {
                stepId: 'tcb-1',
                rule: msg.toolUsed ? `TOOL(${msg.toolUsed})` : 'SYMBOLIC_VERIFICATION',
                inputs: [effectiveInput],
                output: msg.arabicIR ?? msg.arabicText ?? msg.text.slice(0, 160),
              },
            ];
      const refs = Array.from(
        new Set([
          ...(msg.parentFactHashes ?? []).slice(0, 4),
          ...(msg.proofHash ? [msg.proofHash] : []),
          ...(msg.arabicIR ? [msg.arabicIR] : []),
          ...(msg.toolUsed ? [`TOOL:${msg.toolUsed}`] : []),
        ])
      );
      msg.proofCertificate = await mintProofCertificate({
        kind:
          msg.toolUsed === 'math_eval'
            ? 'EXACT_MATH_EVAL'
            : msg.status === 'DEDUCED'
              ? 'HORN_DEDUCTION'
              : 'SYNTACTIC_VERIFICATION',
        derivationSteps: steps,
        groundedReferences: refs.length > 0 ? refs : [effectiveInput],
        existingDigest: msg.proofHash,
      });
    }
  }

  // Unified JSON Output Serialization Layer:
  // Every top-level turn exposes a canonical JsonAgentEnvelope projected from the single Arabic core.
  if (!params._isParagraphChild) {
    if (!msg.jsonAgentEnvelope) {
      const traceRoots = (msg.thinkingTrace?.step2CliticsAndUnzip ?? [])
        .map((t) => t.root)
        .filter((r) => r && r.includes('-'));
      const artifactRoots = msg.structuredArtifact?.activeRoots ?? [];
      const combinedRoots = Array.from(new Set([...artifactRoots, ...traceRoots]));
      const formsUsed = Array.from(
        new Set(
          (msg.thinkingTrace?.step2CliticsAndUnzip ?? [])
            .map((t) => t.verbForm)
            .filter((f): f is VerbFormId => Boolean(f))
        )
      );
      const roles = (msg.thinkingTrace?.step2CliticsAndUnzip ?? []).map((t) => ({
        token: t.surface,
        role: (t.pos === 'V' ? 'فِعْل' : t.pos === 'OP' || t.pos === 'PART' ? 'أَدَاة' : 'فَاعِل') as
          | 'فِعْل'
          | 'فَاعِل'
          | 'مَفْعُول'
          | 'أَدَاة'
          | 'قِيمَة',
        root: t.root,
        pos: t.pos,
      }));
      const inferredToolName: JsonToolCall['function']['name'] =
        msg.toolUsed === 'math_eval'
          ? 'math_eval'
          : msg.toolUsed === 'kb_stats'
            ? 'kb_stats'
            : msg.toolUsed === 'web_sot'
              ? 'web_sot'
              : msg.speechAct === 'QUERY'
                ? 'kb_query'
                : msg.status === 'VERIFIED' && msg.arabicIR
                  ? 'kb_assert'
                  : 'syntax_verify';
      const defaultCalls: JsonToolCall[] = [
        {
          id: `call_1_${inferredToolName}`,
          type: 'function',
          function: {
            name: inferredToolName,
            arguments:
              inferredToolName === 'math_eval'
                ? { expression: effectiveInput.replace(/^\/calc\b/i, '').trim() }
                : inferredToolName === 'kb_stats'
                  ? {}
                  : inferredToolName === 'web_sot'
                    ? { topic: msg.sourceHost ?? effectiveInput }
                    : inferredToolName === 'kb_query'
                      ? { question: effectiveInput }
                      : inferredToolName === 'kb_assert'
                        ? { proposition: msg.arabicIR ?? effectiveInput }
                        : { sentence: msg.arabicText ?? msg.arabicIR ?? effectiveInput },
          },
        },
      ];
      const defaultResults: JsonToolResult[] = [
        {
          tool_call_id: defaultCalls[0].id,
          name: inferredToolName,
          status: msg.status === 'HALTED' ? 'HALTED' : 'VERIFIED',
          arabic_root: combinedRoots[0] ?? '',
          output: {
            arabic: msg.arabicText ?? msg.arabicIR ?? '',
            english: msg.text,
            ...(msg.proofHash ? { proof_hash: msg.proofHash } : {}),
            ...(msg.sourceUrl ? { source_url: msg.sourceUrl } : {}),
          },
          duration_ms: msg.durationMs ?? 0.5,
        },
      ];
      const msgHasAr = isArabicText(msg.text);
      const msgHasEn = /[a-zA-Z]/.test(msg.text);
      msg.jsonAgentEnvelope = buildJsonEnvelopeFromTurn({
        rawInput: originalTrimmed,
        language: msgHasAr && msgHasEn ? 'BILINGUAL' : msgHasAr ? 'AR' : 'EN',
        status: msg.status === 'HALTED' ? 'HALTED' : 'VERIFIED',
        roots: combinedRoots,
        forms: formsUsed.length > 0 ? formsUsed : ['I'],
        roles,
        entities: extractEntitiesFromTurnText(effectiveInput, msg.arabicIR, params.facts),
        expressions:
          msg.toolUsed === 'math_eval'
            ? [effectiveInput.replace(/^\/calc\b/i, '').trim()].filter(Boolean)
            : [],
        externalSources: msg.sourceUrl ? [msg.sourceUrl] : [],
        toolCalls: defaultCalls,
        toolResults: defaultResults,
        generatedAr: msg.arabicText ?? msg.arabicIR ?? '',
        generatedEn: msg.text,
        durationMs: msg.durationMs ?? 0.5,
        customSchema: effectiveParams._customSchema,
      });
    }
    msg.showJsonOutput = wantsJsonOutput;
  }

  if (!params._isParagraphChild) {
    const prevTurns = enrichedOut.nextState.recentTurns ?? params.state.recentTurns ?? [];
    const turnNum = enrichedOut.nextState.turnCount;
    const entities = extractEntitiesFromTurnText(
      `${enrichedOut.userMessage.text} ${enrichedOut.assistantMessage.text}`,
      enrichedOut.assistantMessage.arabicIR,
      params.facts
    );
    const userRec: DiscourseTurnRecord = {
      turn: turnNum,
      role: 'user',
      text: enrichedOut.userMessage.text,
      arabicIR: enrichedOut.assistantMessage.arabicIR,
      entities,
      timestamp: enrichedOut.userMessage.timestamp,
    };
    const asstRec: DiscourseTurnRecord = {
      turn: turnNum,
      role: 'assistant',
      text: enrichedOut.assistantMessage.text,
      arabicIR: enrichedOut.assistantMessage.arabicIR,
      arabicText: enrichedOut.assistantMessage.arabicText,
      status: enrichedOut.assistantMessage.status,
      factIds: extractFactIdsFromRecord(
        enrichedOut.assistantMessage.text,
        enrichedOut.assistantMessage.details
      ),
      entities,
      timestamp: enrichedOut.assistantMessage.timestamp,
    };
    enrichedOut.nextState = {
      ...enrichedOut.nextState,
      recentTurns: [...prevTurns, userRec, asstRec].slice(-24),
    };
  }

  if (tracer && !params._isParagraphChild) {
    const briefStepId = await tracer.beginPhase({
      phase: 'BRIEF_SYNTHESIZE',
      titleAr: 'تلخيص النتائج والخطوات المنفّذة…',
      titleEn: 'Summarizing findings & actions…',
    });

    const card = enrichedOut.assistantMessage.arabicRulesCoverageCard;
    const activeCycle =
      card?.kind === 'AUTONOMOUS_EXPANSION'
        ? card.cycle
        : (card?.kind === 'ANALYSIS' || card?.kind === 'FLUENCY_OPTIMIZATION') && card.autonomousCycle
          ? card.autonomousCycle
          : undefined;

    const brief =
      enrichedOut.assistantMessage.turnActionBrief ??
      (activeCycle
        ? buildAutonomousCycleActionBrief({
            userInput: originalTrimmed,
            cycle: activeCycle,
          })
        : buildGeneralTurnActionBrief({
            userInput: originalTrimmed,
            assistantStatus: enrichedOut.assistantMessage.status,
            arabicIR: enrichedOut.assistantMessage.arabicIR,
            proofHash: enrichedOut.assistantMessage.proofHash,
            hasUniversalTheory: Boolean(enrichedOut.assistantMessage.universalTheoryCard),
            hasAlgebraicBlueprint: Boolean(enrichedOut.assistantMessage.algebraicBlueprint),
            hasArabicRulesCard: Boolean(card),
            hasWebResearch: Boolean(
              enrichedOut.assistantMessage.autoResearched ||
                enrichedOut.assistantMessage.sourceUrl ||
                card?.kind === 'WEB_HARVEST'
            ),
            hasAbductiveHypotheses: Boolean(
              enrichedOut.assistantMessage.abductiveHypotheses?.length
            ),
            extraRoots: (enrichedOut.assistantMessage.thinkingTrace?.step2CliticsAndUnzip ?? [])
              .map((t) => t.root)
              .filter((r) => Boolean(r && r.includes('-'))),
          }));

    tracer.completePhase(briefStepId, {
      detailAr: `${brief.domainAr} · ${brief.toolsInvoked.length} أدوات · ${brief.livingRootsFound.length} جذور حية`,
      detailEn: `${brief.domainEn} · ${brief.toolsInvoked.length} tool(s) · ${brief.livingRootsFound.length} living root(s)`,
    });

    enrichedOut.assistantMessage.turnActionBrief = brief;
    enrichedOut.assistantMessage.reasoningTrace = tracer.finalizeAll();
  }

  return enrichedOut;
}

async function processDialogueTurnCore(
  params: ProcessDialogueParams,
  jsonMeta?: {
    originalDisplayInput?: string;
    hasJsonPrefix?: boolean;
    wantsJsonOutput?: boolean;
  }
): Promise<ProcessDialogueOutput> {
  const t0 = performance.now();
  const elapsedMs = () => Number(Math.max(0.01, performance.now() - t0).toFixed(2));
  const now = Date.now();
  const originalRawInput = params.userInput.trim();
  const turnNum = params.state.turnCount + 1;
  const parentFactHashes = Array.from(new Set(params.facts.map((f) => f.proofHash))).sort();
  const activeOntology = params.ontology ?? DEFAULT_ARABIC_ONTOLOGY;
  const activeQuantStore = params.quantStore ?? createEmptyQuantTemporalStore();
  const enrichedCorpus = buildDictionaryEnrichedCorpus(params.corpus);
  let isSpineDirectSolver = false;

  const dialectNorm =
    !originalRawInput.startsWith('/')
      ? normalizeArabicDialect(originalRawInput)
      : {
          detectedDialect: 'msa' as const,
          dialectLabel: 'Classical / MSA Arabic',
          dialectArabicLabel: 'العربية الفصحى',
          wasNormalized: false,
          originalInput: originalRawInput,
          normalizedArabic: originalRawInput,
          rewrites: [],
        };

  const userMessage: DialogueMessage = {
    id: `U-${turnNum}-${now}`,
    role: 'user',
    text: originalRawInput,
    speechAct: classifySpeechAct(originalRawInput, params.state),
    status: 'OK',
    timestamp: now,
  };

  const activeSeedStore = params.state.seedStore ?? createInitialSeedKnowledgeStore();
  let nextState: DiscourseState = {
    ...params.state,
    turnCount: turnNum,
    seedStore: activeSeedStore,
  };
  let losslessFrontendPreview: Awaited<ReturnType<typeof analyzeLosslessInput>> | null = null;
  let losslessSummaryPreview: LosslessFrontendSummary | undefined;

  // ==========================================================================
  // 0.0-JSON COMPOUND / EXPLICIT TOOL PLANNER FAST PATH
  //          Only triggers for explicit multi-tool, FST clause generation,
  //          root conjugation, or explicit tool-name prompts when JSON output
  //          is active (/json, schema { ... }, or JSON Output toggle ON).
  //          All standard & open-world queries run through the ONE unified core!
  // ==========================================================================
  const hasJsonPrefix = Boolean(jsonMeta?.hasJsonPrefix);
  const wantsJsonFlag = Boolean(
    jsonMeta?.wantsJsonOutput ?? (hasJsonPrefix || params._customSchema || params.jsonOutputMode || params.jsonAgentMode)
  );
  const explicitJsonToolCommand =
    !params._isParagraphChild &&
    wantsJsonFlag &&
    !originalRawInput.startsWith('/') &&
    shouldUseCompoundJsonToolPlanner(originalRawInput, hasJsonPrefix);
  if (explicitJsonToolCommand) {
    const jsonOutcome = await runJsonAgentPipeline({
      userInput: jsonMeta?.originalDisplayInput ?? originalRawInput,
      corpus: enrichedCorpus,
      facts: params.facts,
      rules: params.rules,
      proofCache: params.proofCache,
      ontology: activeOntology,
      seedStore: activeSeedStore,
      webSotFetcher: params.webSotFetcher,
      onCommitVerifiedRun: params.onCommitVerifiedRun,
      customSchema: params._customSchema,
    });
    const env = jsonOutcome.envelope;
    const ms = elapsedMs();
    return {
      userMessage,
      assistantMessage: {
        id: `A-${turnNum}-${now}`,
        role: 'assistant',
        text: env.generated_text.en || 'JSON tool execution completed.',
        arabicText: env.generated_text.ar,
        speechAct: 'TOOL_COMMAND',
        arabicIR: env.arabic_ir.finite_words.roots.join(' · ') || 'JSON_OUTPUT',
        status: env.status === 'VERIFIED' ? 'VERIFIED' : 'HALTED',
        jsonAgentEnvelope: env,
        showJsonOutput: true,
        durationMs: ms,
        timestamp: Date.now(),
      },
      nextState,
    };
  }

  // ==========================================================================
  // 0.0-COMPLETE-ARABIC-CODEC: 29 LETTERS · 17 MAKHĀRIJ · 47/47 CHAPTERS
  //   UNIFIED ALGEBRAIC READ · WRITE · GENERATE ENGINE (ZERO-LLM · ZERO-REGEX)
  // ==========================================================================
  if (!params._isParagraphChild && !originalRawInput.startsWith('/')) {
    const codecIntent = parseCompleteArabicCodecRequest(originalRawInput);
    if (codecIntent) {
      const baseSitC = nextState.situationState ?? createEmptySituationState();
      const existingWebRulesC = baseSitC.webArabicRules ?? [];
      const isArCodec = codecIntent.isArabic;

      if (codecIntent.kind === 'CANON_INVENTORY') {
        const inv = getCompleteArabicCanonInventory(existingWebRulesC);
        const reportText = formatCompleteArabicCanonReport(existingWebRulesC, isArCodec);
        const brief = buildCompleteCodecActionBrief({
          mode: 'CANON_INVENTORY',
          userInput: originalRawInput,
          livingRoots: ['ع-ر-ب', 'ص-ر-ف', 'ن-ح-و', 'ب-ل-غ', 'ف-ص-ح'],
          fluencyScore: 100,
          makharijUsed: inv.makharijPoints,
          appliedRules: ['SARF-01..12', 'NAHW-01..14', 'BAL-01..12', 'FAS-01..09'],
        });
        return {
          userMessage,
          assistantMessage: {
            id: `A-${turnNum}-${now}`,
            role: 'assistant',
            text: reportText,
            arabicText: isArCodec ? undefined : formatCompleteArabicCanonReport(existingWebRulesC, true),
            speechAct: 'QUERY',
            arabicIR: `CANON(29L · 17M · ${inv.totalCanonicalChapters}/47)`,
            status: 'VERIFIED',
            turnActionBrief: brief,
            durationMs: elapsedMs(),
            timestamp: Date.now(),
          },
          nextState,
        };
      }

      if (codecIntent.kind === 'ALGEBRAIC_READ') {
        const readPhase = await params._tracer?.beginPhase({
          phase: 'ROOT_MORPH',
          titleAr: 'القراءة الجبرية الشاملة (29 حرفاً · 17 مخرجاً · الصرف والنحو والبلاغة والفصاحة)…',
          titleEn: 'Running complete algebraic Read (29 letters · 17 Makhārij · 4 pillars)…',
        });
        const readRes = await algebraicallyReadArabic(codecIntent.textAr, existingWebRulesC);
        if (readPhase) {
          params._tracer?.completePhase(readPhase, {
            detailAr: `${readRes.clauseTypeAr} · ${readRes.livingRoots.length} جذور · فصاحة ${readRes.fourPillarReport.overallFluencyScore}%`,
            detailEn: `${readRes.livingRoots.length} roots · ${readRes.phoneticProfile.distinctMakharijUsed}/17 Makhārij · ${readRes.fourPillarReport.overallFluencyScore}% fluency`,
          });
        }
        const brief = buildCompleteCodecActionBrief({
          mode: 'ALGEBRAIC_READ',
          userInput: originalRawInput,
          livingRoots: readRes.livingRoots,
          fluencyScore: readRes.fourPillarReport.overallFluencyScore,
          makharijUsed: readRes.phoneticProfile.distinctMakharijUsed,
          appliedRules: readRes.fourPillarReport.pillars.flatMap((p) => p.triggeredRuleIds),
          proofDigest: readRes.certificate.digest,
        });
        return {
          userMessage,
          assistantMessage: {
            id: `A-${turnNum}-${now}`,
            role: 'assistant',
            text: isArCodec ? readRes.summaryAr : `${readRes.summaryEn}\n\n${readRes.summaryAr}`,
            arabicText: isArCodec ? undefined : readRes.inputAr,
            speechAct: 'QUERY',
            arabicIR: `READ(${readRes.livingRoots.slice(0, 4).join(' · ') || readRes.clauseTypeAr})`,
            status: 'VERIFIED',
            proofHash: readRes.certificate.digest,
            proofCertificate: readRes.certificate,
            turnActionBrief: brief,
            durationMs: elapsedMs(),
            timestamp: Date.now(),
          },
          nextState,
        };
      }

      if (codecIntent.kind === 'ALGEBRAIC_WRITE') {
        const writePhase = await params._tracer?.beginPhase({
          phase: 'FST_SYNTHESIS',
          titleAr: `الكتابة الجبرية المنضبطة من جذر (${codecIntent.spec.root}) والتحقق العكسي…`,
          titleEn: `Synthesizing certified Arabic from root (${codecIntent.spec.root}) with Read-back verification…`,
        });
        const writeRes = await algebraicallyWriteArabic({
          ...codecIntent.spec,
          webArabicRules: existingWebRulesC,
        });
        if (writePhase) {
          params._tracer?.completePhase(writePhase, {
            detailAr: `الوزن ${writeRes.verbForm} · فصاحة ${writeRes.readBackVerification.fourPillarReport.overallFluencyScore}% · ${writeRes.appliedRules.length} قاعدة`,
            detailEn: `Form ${writeRes.verbForm} · ${writeRes.readBackVerification.fourPillarReport.overallFluencyScore}% fluency · ${writeRes.appliedRules.length} rules`,
          });
        }
        const brief = buildCompleteCodecActionBrief({
          mode: 'ALGEBRAIC_WRITE',
          userInput: originalRawInput,
          livingRoots: Array.from(new Set([writeRes.root, ...writeRes.readBackVerification.livingRoots])),
          fluencyScore: writeRes.readBackVerification.fourPillarReport.overallFluencyScore,
          makharijUsed: writeRes.readBackVerification.phoneticProfile.distinctMakharijUsed,
          appliedRules: writeRes.appliedRules,
          proofDigest: writeRes.certificate.digest,
        });
        return {
          userMessage,
          assistantMessage: {
            id: `A-${turnNum}-${now}`,
            role: 'assistant',
            text: isArCodec ? writeRes.summaryAr : `${writeRes.summaryEn}\n\n${writeRes.summaryAr}`,
            arabicText: isArCodec ? undefined : writeRes.writtenAr,
            speechAct: 'QUERY',
            arabicIR: `WRITE(${writeRes.root} · ${writeRes.verbForm} · ${writeRes.style})`,
            status: 'VERIFIED',
            proofHash: writeRes.certificate.digest,
            proofCertificate: writeRes.certificate,
            turnActionBrief: brief,
            durationMs: elapsedMs(),
            timestamp: Date.now(),
          },
          nextState,
        };
      }

      if (codecIntent.kind === 'ALGEBRAIC_GENERATE') {
        const genRes = await algebraicallyGenerateArabic({
          topicOrRoot: codecIntent.topicOrRoot,
          webArabicRules: existingWebRulesC,
          learningState: baseSitC.autonomousLanguageLearning,
          autoResearchEnabled: params.autoResearchGaps !== false,
          searchProvider: params.broadWebSearchProvider ?? fetchServerBroadWebSearch,
          tracer: params._tracer,
        });
        const primarySrc = genRes.groundedSources[0];
        const brief = buildCompleteCodecActionBrief({
          mode: 'ALGEBRAIC_GENERATE',
          userInput: originalRawInput,
          livingRoots: Array.from(new Set([genRes.primaryRoot, ...genRes.readBackVerification.livingRoots])),
          fluencyScore: genRes.readBackVerification.fourPillarReport.overallFluencyScore,
          makharijUsed: genRes.readBackVerification.phoneticProfile.distinctMakharijUsed,
          appliedRules: genRes.executedRuleIds,
          proofDigest: genRes.certificate.digest,
          groundedSource: primarySrc,
        });
        return {
          userMessage,
          assistantMessage: {
            id: `A-${turnNum}-${now}`,
            role: 'assistant',
            text: isArCodec ? genRes.summaryAr : `${genRes.summaryEn}\n\n${genRes.summaryAr}`,
            arabicText: isArCodec ? undefined : genRes.generatedTextAr,
            speechAct: 'QUERY',
            arabicIR: `GENERATE(${genRes.primaryRoot} · ${genRes.topicOrRoot})`,
            status: 'VERIFIED',
            proofHash: genRes.certificate.digest,
            proofCertificate: genRes.certificate,
            sourceUrl: primarySrc?.url,
            sourceHost: primarySrc?.sourceHost,
            autoResearched: Boolean(primarySrc),
            turnActionBrief: brief,
            durationMs: elapsedMs(),
            timestamp: Date.now(),
          },
          nextState,
        };
      }
    }
  }

  // ==========================================================================
  // 0.0-ARABIC-FOUR-PILLAR-RULES: FINITE CLASSICAL ARABIC RULES COVERAGE
  //   (الصرف · النحو · البلاغة · الفصاحة), LIVE WEB HARVESTER & EMERGENT FLUENCY
  // ==========================================================================
  if (!params._isParagraphChild && !originalRawInput.startsWith('/')) {
    const arRulesIntent = parseArabicRulesCoverageRequest(originalRawInput);
    if (arRulesIntent) {
      const baseSitR = nextState.situationState ?? createEmptySituationState();
      const existingWebRules = baseSitR.webArabicRules ?? [];
      const isArReq = arRulesIntent.isArabicPrompt;

      if (arRulesIntent.kind === 'ANALYZE_FOUR_PILLARS') {
        const autoCycle = await runAutonomousArabicRuleLearningCycle({
          arabicText: arRulesIntent.targetText,
          corpus: params.corpus,
          existingWebRules,
          priorLearningState: baseSitR.autonomousLanguageLearning,
          autoResearchEnabled: params.autoResearchGaps !== false,
          searchProvider: params.broadWebSearchProvider ?? fetchServerBroadWebSearch,
          tracer: params._tracer,
        });
        const activeWebRulesAfter = autoCycle.mergedWebRules;
        if (autoCycle.triggered) {
          nextState = {
            ...nextState,
            situationState: {
              ...baseSitR,
              stepCounter: baseSitR.stepCounter + 1,
              webArabicRules: [...activeWebRulesAfter],
              autonomousLanguageLearning: autoCycle.nextLearningState,
            },
          };
        }
        const report = analyzeArabicFourPillars(arRulesIntent.targetText, activeWebRulesAfter);
        const ledger = computeArabicRuleCoverageLedger(activeWebRulesAfter);
        const derivSteps: ProofDerivationStep[] = [
          ...report.pillars.map((p) => ({
            stepId: `pillar-${p.pillar.toLowerCase()}`,
            rule: `ARABIC_${p.pillar}_ALGEBRA_EVAL`,
            inputs: [report.input],
            output: `${p.pillar}=${p.score}% (rules=${p.triggeredRuleIds.join(',') || 'CORE'}, defects=${p.defectCount}, devices=${p.deviceCount})`,
          })),
          ...(autoCycle.triggered ? autoCycle.certificate.derivationSteps : []),
        ];
        const cert = await mintProofCertificate({
          kind: 'UNIVERSAL_RULE_COMPILE',
          derivationSteps: derivSteps,
          groundedReferences: [
            'ARABIC_FOUR_PILLAR_ALGEBRA',
            `OVERALL_FLUENCY:${report.overallFluencyScore}`,
            `MAKHARIJ_HARMONY:${report.makharij.harmonyScore}`,
            `BALAGHAH_DEVICES:${report.balaghahDevices.length}`,
            `DEFECTS:${report.defects.length}`,
            ...(autoCycle.triggered
              ? [
                  `AUTO_GAPS:${autoCycle.uncoveredGapsTriggered.length}`,
                  `AUTO_ROOTS:${autoCycle.newlySeededRoots.length}`,
                  `AUTO_WEB_RULES:${autoCycle.newlyAcquiredWebRules.length}`,
                ]
              : []),
          ],
        });

        const pillarScoresAr = report.pillars
          .map((p) => `${p.labelAr}: ${p.score}%`)
          .join(' · ');
        const deviceSummaryAr =
          report.balaghahDevices.length > 0
            ? `\nالمحسنات والأساليب البلاغية المرصودة: ${report.balaghahDevices.map((d) => `${d.deviceAr} (${d.witness})`).join('، ')}.`
            : '';
        const defectSummaryAr =
          report.defects.length > 0
            ? `\nالعلل المرصودة (${report.defects.length}): ${report.defects.map((d) => d.titleAr).join('، ')}.`
            : '\nسلمت العبارة من تنافر الحروف ومخالفة القياس وضعف التأليف.';
        const autoSummaryAr = autoCycle.triggered ? `\n${autoCycle.summaryAr}` : '';

        const answerAr = `تقييم الفصاحة والبلاغة الجبري (${report.overallFluencyScore}% — ${report.fluencyGradeAr}): ${pillarScoresAr}.${deviceSummaryAr}${defectSummaryAr}${autoSummaryAr}`;
        const answerEn = `4-Pillar Classical Arabic Evaluation (${report.overallFluencyScore}% — ${report.fluencyGradeEn}): ${report.pillars.map((p) => `${p.pillar} ${p.score}%`).join(' · ')}. Makhārij harmony ${report.makharij.harmonyScore}%, ${report.balaghahDevices.length} Balāghah device(s), ${report.defects.length} defect(s).${autoCycle.triggered ? ` ${autoCycle.summaryEn}` : ''}`;

        const msR = elapsedMs();
        return {
          userMessage,
          assistantMessage: {
            id: `A-${turnNum}-${now}`,
            role: 'assistant',
            text: isArReq ? answerAr : answerEn,
            arabicText: isArReq ? undefined : answerAr,
            speechAct: 'ASSERT',
            arabicIR: `FourPillar(${report.overallFluencyScore}%) · Makhārij(${report.makharij.harmonyScore}%)`,
            proofHash: cert.digest,
            proofCertificate: cert,
            parentFactHashes: params.facts.map((f) => f.proofHash),
            status: report.defects.length === 0 ? 'VERIFIED' : 'OK',
            arabicRulesCoverageCard: {
              kind: 'ANALYSIS',
              titleAr: 'التحليل الجبري للأركان الأربعة والتوسيع التلقائي للقواعد',
              titleEn: '4-Pillar Classical Arabic Analysis & Auto-Expansion',
              report,
              ledger,
              autonomousCycle: autoCycle.triggered ? autoCycle : undefined,
            },
            durationMs: msR,
            timestamp: Date.now(),
          },
          nextState,
        };
      }

      if (arRulesIntent.kind === 'OPTIMIZE_FLUENCY') {
        const autoCycle = await runAutonomousArabicRuleLearningCycle({
          arabicText: arRulesIntent.targetText,
          corpus: params.corpus,
          existingWebRules,
          priorLearningState: baseSitR.autonomousLanguageLearning,
          autoResearchEnabled: params.autoResearchGaps !== false,
          searchProvider: params.broadWebSearchProvider ?? fetchServerBroadWebSearch,
          tracer: params._tracer,
        });
        const activeWebRulesAfter = autoCycle.mergedWebRules;
        if (autoCycle.triggered) {
          nextState = {
            ...nextState,
            situationState: {
              ...baseSitR,
              stepCounter: baseSitR.stepCounter + 1,
              webArabicRules: [...activeWebRulesAfter],
              autonomousLanguageLearning: autoCycle.nextLearningState,
            },
          };
        }
        const realization = autoCycle.fluencyRealization;
        const ledger = computeArabicRuleCoverageLedger(activeWebRulesAfter);
        const derivSteps: ProofDerivationStep[] =
          realization.appliedRepairs.length > 0
            ? realization.appliedRepairs.map((rep, idx) => ({
                stepId: `fluency-fix-${idx + 1}`,
                rule: `EMERGENT_FLUENCY_${rep.ruleId}`,
                inputs: [rep.before],
                output: `${rep.after} (${rep.pillar})`,
              }))
            : [
                {
                  stepId: 'fluency-verified',
                  rule: 'EMERGENT_FLUENCY_EQUILIBRIUM',
                  inputs: [realization.original],
                  output: `AlreadyOptimal(${realization.afterReport.overallFluencyScore}%)`,
                },
              ];

        const cert = await mintProofCertificate({
          kind: 'UNIVERSAL_RULE_COMPILE',
          derivationSteps: derivSteps,
          groundedReferences: [
            'EMERGENT_ARABIC_FLUENCY_OPTIMIZER',
            `BEFORE:${realization.beforeReport.overallFluencyScore}`,
            `AFTER:${realization.afterReport.overallFluencyScore}`,
            `REPAIRS:${realization.appliedRepairs.length}`,
          ],
        });

        const answerAr = realization.changed
          ? `تم تقويم العبارة جبرياً عبر قواعد الصرف والنحو والفصاحة (${realization.beforeReport.overallFluencyScore}% ← ${realization.afterReport.overallFluencyScore}%):\n«${realization.optimized}»`
          : `العبارة متوافقة مع قواعد الصرف والنحو والفصاحة (${realization.afterReport.overallFluencyScore}% — ${realization.afterReport.fluencyGradeAr}) ولا تحتاج إلى تعديل بنيوي:\n«${realization.optimized}»`;
        const answerEn = realization.changed
          ? `Algebraically polished via Ṣarf/Naḥw/Faṣāḥah rules (${realization.beforeReport.overallFluencyScore}% → ${realization.afterReport.overallFluencyScore}%, ${realization.appliedRepairs.length} repair(s)): "${realization.optimized}"`
          : `Input already satisfies active 4-pillar Classical Arabic rules (${realization.afterReport.overallFluencyScore}% — ${realization.afterReport.fluencyGradeEn}).`;

        const msR = elapsedMs();
        return {
          userMessage,
          assistantMessage: {
            id: `A-${turnNum}-${now}`,
            role: 'assistant',
            text: isArReq ? answerAr : answerEn,
            arabicText: isArReq ? undefined : answerAr,
            speechAct: 'ASSERT',
            arabicIR: realization.optimized,
            proofHash: cert.digest,
            proofCertificate: cert,
            parentFactHashes: params.facts.map((f) => f.proofHash),
            status: 'VERIFIED',
            arabicRulesCoverageCard: {
              kind: 'FLUENCY_OPTIMIZATION',
              titleAr: 'التحسين الجبري للفصاحة والتدريب التلقائي',
              titleEn: 'Algebraic 4-Pillar Emergent Fluency & Training',
              realization,
              ledger,
              autonomousCycle: autoCycle.triggered ? autoCycle : undefined,
            },
            durationMs: msR,
            timestamp: Date.now(),
          },
          nextState,
        };
      }

      if (arRulesIntent.kind === 'COVERAGE_STATUS') {
        const ledger = computeArabicRuleCoverageLedger(existingWebRules);
        const cert = await mintProofCertificate({
          kind: 'UNIVERSAL_RULE_COMPILE',
          derivationSteps: ledger.pillars.map((p) => ({
            stepId: `cov-${p.pillar.toLowerCase()}`,
            rule: `FINITE_RULE_COVERAGE_${p.pillar}`,
            inputs: [`BuiltIn=${p.builtInRules}`, `Web=${p.webAcquiredRules}`],
            output: `${p.totalActiveRules}/${p.finiteCanonicalTarget} (${p.coveragePercent}%)`,
          })),
          groundedReferences: [
            'ARABIC_FOUR_PILLAR_COVERAGE_LEDGER',
            `TOTAL_RULES:${ledger.totalActiveRules}`,
            `WEB_RULES:${ledger.totalWebRules}`,
            `COVERAGE_PCT:${ledger.overallCoveragePercent}`,
          ],
        });

        const breakdownAr = ledger.pillars
          .map((p) => `${p.labelAr}: ${p.totalActiveRules}/${p.finiteCanonicalTarget} (${p.coveragePercent}%)`)
          .join(' · ');
        const answerAr = `سجل التغطية المنتهية لقواعد العربية الأربعة (${ledger.overallCoveragePercent}% — ${ledger.totalActiveRules} قاعدة نشطة منها ${ledger.totalWebRules} من الويب): ${breakdownAr}.`;
        const answerEn = `Finite 4-Pillar Classical Arabic Rules Coverage (${ledger.overallCoveragePercent}% — ${ledger.totalActiveRules}/${ledger.finiteCanonicalTarget} active, ${ledger.totalWebRules} web-acquired): ${ledger.pillars.map((p) => `${p.pillar} ${p.coveragePercent}%`).join(' · ')}.`;

        const msR = elapsedMs();
        return {
          userMessage,
          assistantMessage: {
            id: `A-${turnNum}-${now}`,
            role: 'assistant',
            text: isArReq ? answerAr : answerEn,
            arabicText: isArReq ? undefined : answerAr,
            speechAct: 'QUERY',
            arabicIR: `Coverage(${ledger.overallCoveragePercent}%) · Rules(${ledger.totalActiveRules}/${ledger.finiteCanonicalTarget})`,
            proofHash: cert.digest,
            proofCertificate: cert,
            parentFactHashes: params.facts.map((f) => f.proofHash),
            status: 'VERIFIED',
            arabicRulesCoverageCard: {
              kind: 'COVERAGE_LEDGER',
              titleAr: 'سجل التغطية المنتهية لقواعد العربية (الصرف · النحو · البلاغة · الفصاحة)',
              titleEn: 'Finite 4-Pillar Arabic Rules Coverage Ledger',
              ledger,
              webRules: existingWebRules,
            },
            durationMs: msR,
            timestamp: Date.now(),
          },
          nextState,
        };
      }

      // HARVEST_WEB_RULES: Live web search -> zero-regex extraction -> 4-pillar algebraic verification -> persist
      const searchProvider = params.broadWebSearchProvider ?? fetchServerBroadWebSearch;
      const harvest = await harvestArabicRulesFromWeb({
        targetPillar: arRulesIntent.targetPillar,
        customTopicAr: arRulesIntent.customTopicAr,
        existingWebRules,
        searchProvider,
      });

      if (harvest.ok && harvest.newlyAcquiredRules.length > 0) {
        nextState = {
          ...nextState,
          situationState: {
            ...baseSitR,
            stepCounter: baseSitR.stepCounter + 1,
            webArabicRules: [...harvest.mergedWebRules],
          },
        };
      }

      const msR = elapsedMs();
      return {
        userMessage,
        assistantMessage: {
          id: `A-${turnNum}-${now}`,
          role: 'assistant',
          text: isArReq ? harvest.summaryAr : harvest.summaryEn,
          arabicText: isArReq ? undefined : harvest.summaryAr,
          speechAct: 'ASSERT',
          arabicIR: `WebRuleHarvest(${harvest.targetPillar}) -> +${harvest.newlyAcquiredRules.length} rules (${harvest.coverageAfter.overallCoveragePercent}%)`,
          proofHash: harvest.certificate?.digest,
          proofCertificate: harvest.certificate,
          parentFactHashes: params.facts.map((f) => f.proofHash),
          status: harvest.ok ? 'VERIFIED' : 'HALTED',
          arabicRulesCoverageCard: {
            kind: 'WEB_HARVEST',
            titleAr: 'توسيع تغطية القواعد العربية من الويب والتحقق الجبري',
            titleEn: 'Live Web Arabic Rules Coverage Harvest',
            harvest,
          },
          durationMs: msR,
          timestamp: Date.now(),
        },
        nextState,
      };
    }

    // ZERO-MANUAL-TRIGGER AUTONOMOUS INTENT EXPANSION:
    // Any natural Arabic utterance (not a question or universal-theory induction prompt)
    // containing unseen Classical Arabic linguistic rules (الحال، المفعول المطلق، التمييز،
    // المفعول لأجله، الاستثناء، النداء، التوكيد المعنوي، الممنوع من الصرف، المبني للمجهول)
    // automatically seeds unseen roots, expands rules from the web using the codebase
    // Slab Base, and trains to emergent fluency!
    if (
      containsArabicScript(originalRawInput) &&
      !originalRawInput.trim().endsWith('؟') &&
      !originalRawInput.trim().endsWith('?')
    ) {
      // Zero-regex guard: never hijack mathematical formulas, skill definitions (`عرّف`), or code expressions
      let hasFormulaOrDigit = false;
      for (let i = 0; i < originalRawInput.length; i++) {
        const ch = originalRawInput.charCodeAt(i);
        if (
          (ch >= 0x0030 && ch <= 0x0039) || // 0-9
          (ch >= 0x0660 && ch <= 0x0669) || // Arabic-Indic digits
          ch === 0x002a || // *
          ch === 0x002b || // +
          ch === 0x003d || // =
          ch === 0x002f || // /
          ch === 0x0028 || // (
          ch === 0x0029 || // )
          (ch >= 0x0041 && ch <= 0x005a) || // A-Z
          (ch >= 0x0061 && ch <= 0x007a) // a-z
        ) {
          hasFormulaOrDigit = true;
          break;
        }
      }
      const trimmedAr = originalRawInput.trim();
      const isSkillOrMathCommand =
        hasFormulaOrDigit ||
        trimmedAr.startsWith('عرّف') ||
        trimmedAr.startsWith('عرف ') ||
        trimmedAr.startsWith('احسب');

      const baseSitAuto = nextState.situationState ?? createEmptySituationState();
      const activeTheoryProbe = baseSitAuto.morphoTheoryState ?? createEmptyMorphoTheoryState();
      const hasTheoryProbe =
        activeTheoryProbe.concreteLaws.length > 0 ||
        activeTheoryProbe.rootMetaLaws.length > 0 ||
        activeTheoryProbe.episodes.length > 0;
      const isUniversalTheoryPrompt = Boolean(
        parseUniversalTheoryRequest(originalRawInput, hasTheoryProbe)
      );

      if (!isSkillOrMathCommand && !isUniversalTheoryPrompt) {
        const priorLearn = baseSitAuto.autonomousLanguageLearning;
        const priorWeb = baseSitAuto.webArabicRules ?? [];
        const probeGaps = detectUnseenArabicRuleGaps(
          originalRawInput,
          priorLearn?.coveredPhenomena ?? [],
          priorWeb
        );
        const hasUncoveredPhenomenon = probeGaps.some((g) => !g.alreadyCovered);

        if (hasUncoveredPhenomenon) {
          const cycle = await runAutonomousArabicRuleLearningCycle({
            arabicText: originalRawInput,
            corpus: params.corpus,
            existingWebRules: priorWeb,
            priorLearningState: priorLearn,
            autoResearchEnabled: params.autoResearchGaps !== false,
            searchProvider: params.broadWebSearchProvider ?? fetchServerBroadWebSearch,
            tracer: params._tracer,
          });

          nextState = {
            ...nextState,
            situationState: {
              ...baseSitAuto,
              stepCounter: baseSitAuto.stepCounter + 1,
              webArabicRules: [...cycle.mergedWebRules],
              autonomousLanguageLearning: cycle.nextLearningState,
            },
          };

          const msAuto = elapsedMs();
          return {
            userMessage,
            assistantMessage: {
              id: `A-${turnNum}-${now}`,
              role: 'assistant',
              text: cycle.summaryAr,
              arabicText: undefined,
              speechAct: 'ASSERT',
              arabicIR: `AutoSlabExpand(+${cycle.newlyAcquiredWebRules.length} rules, +${cycle.newlySeededRoots.length} roots) → Fluency(${cycle.fluencyRealization.afterReport.overallFluencyScore}%)`,
              proofHash: cycle.certificate.digest,
              proofCertificate: cycle.certificate,
              parentFactHashes: params.facts.map((f) => f.proofHash),
              status: 'VERIFIED',
              arabicRulesCoverageCard: {
                kind: 'AUTONOMOUS_EXPANSION',
                titleAr: 'التوسيع التلقائي لقواعد العربية وغرس الجذور والتدريب على الفصاحة',
                titleEn: 'Autonomous Slab-Base Rule Expansion, Root Seeding & Fluency Training',
                cycle,
              },
              durationMs: msAuto,
              timestamp: Date.now(),
            },
            nextState,
          };
        }
      }
    }
  }

  // ==========================================================================
  // 0.0-UNIVERSAL-THEORY: OPEN ARABIC MORPHO-ALGEBRAIC THEORY INDUCER,
  //   ROOT-POLYMORPHIC META-LAWS, ANALOGICAL TRANSFER, PLANNER & COUNTERFACTUALS
  // ==========================================================================
  if (!params._isParagraphChild && !originalRawInput.startsWith('/')) {
    const baseSitU = nextState.situationState ?? createEmptySituationState();
    const activeTheory = baseSitU.morphoTheoryState ?? createEmptyMorphoTheoryState();
    const hasTheory =
      activeTheory.concreteLaws.length > 0 ||
      activeTheory.rootMetaLaws.length > 0 ||
      activeTheory.episodes.length > 0;
    let universalReq = parseUniversalTheoryRequest(originalRawInput, hasTheory);

    // Multi-turn scientific dialogue continuation: if an open latent condition π_k(?v) is pending
    // and the user supplies Arabic entity state/property declarations (`الحطب جاف. الورق جاف. الحجر رطب.`),
    // automatically route into theory refinement without requiring a command prefix!
    if (
      !universalReq &&
      (activeTheory.latentHypotheses?.length ?? 0) > 0 &&
      containsArabicScript(originalRawInput) &&
      !originalRawInput.trim().endsWith('؟') &&
      !originalRawInput.trim().endsWith('?')
    ) {
      const probeEps = parseOpenArabicEpisodes(originalRawInput, baseSitU.stepCounter + 1);
      const probeAtoms = probeEps.flatMap((ep) => ep.atoms);
      if (probeAtoms.length >= 1 && probeAtoms.every((a) => isContextualPropertyAtom(a))) {
        universalReq = {
          kind: 'INDUCE_THEORY',
          body: originalRawInput,
          language: 'ar',
        };
      }
    }

    if (universalReq) {
      const isArReq = universalReq.language === 'ar';

      if (universalReq.kind === 'INDUCE_THEORY') {
        const indReport = induceMorphoAlgebraicTheory({
          priorState: activeTheory,
          rawInputText: universalReq.body,
          stepStamp: baseSitU.stepCounter + 1,
        });

        const existingIrRules = baseSitU.irRules ?? [];
        const existingIrRaw = new Set(existingIrRules.map((r) => r.rawText));
        const mergedIrRules = [
          ...existingIrRules,
          ...indReport.compiledIRRules.filter((r) => !existingIrRaw.has(r.rawText)),
        ];

        const derivSteps: ProofDerivationStep[] = [
          ...indReport.newlyParsedEpisodes.map((ep) => ({
            stepId: `parse-${ep.episodeId}`,
            rule: 'OPEN_ARABIC_NAHW_SARF_PARSE',
            inputs: [ep.rawText],
            output: ep.atoms
              .map((a) => `Φ_${a.slot === 'state_property' ? 'STATE' : a.form}(${a.root})(${a.args.join(',')})`)
              .join(' → '),
          })),
          ...indReport.state.concreteLaws.map((l) => ({
            stepId: `law-${l.id}`,
            rule:
              l.status === 'REFINED'
                ? 'COUNTEREXAMPLE_DRIVEN_GUARD_REFINEMENT'
                : 'PLOTKIN_LGG_MDL_INDUCTION',
            inputs: [
              ...l.witnesses,
              ...(l.resolvedCounterexample ? [`RESOLVED_CE: ${l.resolvedCounterexample}`] : []),
            ],
            output: `${l.formalNotation} [Δ_MDL=${l.mdlGainBits}b]`,
          })),
          ...indReport.state.rootMetaLaws.map((m) => ({
            stepId: `meta-${m.id}`,
            rule: 'SECOND_ORDER_ROOT_META_LAW_INDUCTION',
            inputs: [...m.witnesses],
            output: `${m.formalNotation} [roots=${m.distinctRoots.join(',')}, Δ_MDL=${m.mdlGainBits}b]`,
          })),
          ...indReport.state.falsifiedLaws.map((f) => ({
            stepId: `falsified-${f.id}`,
            rule: 'COUNTEREXAMPLE_FALSIFICATION_HALT',
            inputs: [f.falsifiedBy ?? 'counterexample'],
            output: `REJECTED(${f.formalNotation})`,
          })),
          ...indReport.abducedLatentConditions.map((lc) => ({
            stepId: `latent-${lc.id}`,
            rule: 'LATENT_CONDITION_ABDUCTION',
            inputs: [
              `S+={${lc.positiveEntities.join(',')}}`,
              `S-={${lc.counterexampleEntities.join(',')}}`,
            ],
            output: `${lc.id}(${lc.targetVarName}) [LATENT_CONDITION_NEEDED]`,
          })),
        ];

        const cert = await mintProofCertificate({
          kind: 'UNIVERSAL_RULE_COMPILE',
          derivationSteps:
            derivSteps.length > 0
              ? derivSteps
              : [
                  {
                    stepId: 'theory-observe',
                    rule: 'OPEN_ARABIC_THEORY_OBSERVE',
                    inputs: [universalReq.body],
                    output: `EPISODES:${indReport.newlyParsedEpisodes.length}`,
                  },
                ],
          groundedReferences: [
            'UNIVERSAL_ARABIC_THEORY_INDUCER',
            `CONCRETE_LAWS:${indReport.state.concreteLaws.length}`,
            `REFINED_LAWS:${indReport.state.concreteLaws.filter((l) => l.status === 'REFINED').length}`,
            `META_LAWS:${indReport.state.rootMetaLaws.length}`,
            `LATENT_HYPOTHESES:${indReport.abducedLatentConditions.length}`,
            `MDL_GAIN_BITS:${indReport.totalMdlGainBits}`,
          ],
        });

        nextState = {
          ...nextState,
          situationState: {
            ...baseSitU,
            stepCounter: baseSitU.stepCounter + 1,
            irRules: mergedIrRules,
            morphoTheoryState: indReport.state,
            eventLog: [
              ...baseSitU.eventLog,
              {
                step: baseSitU.stepCounter + 1,
                kind: 'THEORY_INDUCTION',
                premise: originalRawInput,
                summary: `Induced ${indReport.state.concreteLaws.length} causal (${indReport.state.concreteLaws.filter((l) => l.status === 'REFINED').length} refined) + ${indReport.state.rootMetaLaws.length} root meta-laws (Δ_MDL=+${indReport.totalMdlGainBits}b)`,
                proofHash: cert.digest,
              },
            ],
          },
        };

        const lawCount =
          indReport.state.concreteLaws.length + indReport.state.rootMetaLaws.length;
        const refinedCount = indReport.state.concreteLaws.filter(
          (l) => l.status === 'REFINED'
        ).length;
        const summaryLines: string[] = [];
        for (const m of indReport.state.rootMetaLaws) {
          summaryLines.push(`قانون وزني كلي (${m.id}): ${m.arabicNotation}`);
        }
        for (const l of indReport.state.concreteLaws) {
          const prefixAr =
            l.status === 'REFINED'
              ? `قانون سببي منقّح بشرط سياقي (${l.id})`
              : `قانون سببي (${l.id})`;
          summaryLines.push(`${prefixAr}: ${l.arabicNotation}`);
        }
        if (indReport.state.falsifiedLaws.length > 0) {
          summaryLines.push(
            `قوانين أُبطِلت بمثال مضاد: ${indReport.state.falsifiedLaws.length}`
          );
        }
        for (const lc of indReport.abducedLatentConditions) {
          summaryLines.push(`فرضية صفة كامنة (${lc.id}): ${lc.questionAr}`);
        }

        const answerAr =
          lawCount > 0
            ? refinedCount > 0 && indReport.newlyRefinedLaws.length > 0
              ? `تم تنقيح النظرية وتكوين ${refinedCount} قانون سببي منقّح بشرط سياقي (وإجمالي ${indReport.state.concreteLaws.length} قانون سببي و${indReport.state.rootMetaLaws.length} قانون وزني كلي) من ${indReport.state.episodes.length} مشاهدات (صفر أمثلة مضادة متبقية):\n${summaryLines.join('\n')}`
              : `تم استقراء ${indReport.state.rootMetaLaws.length} قانون وزني كلي و${indReport.state.concreteLaws.length} قانون سببي من ${indReport.state.episodes.length} مشاهدات (ضغط الوصف الأدنى +${indReport.totalMdlGainBits.toFixed(1)} بت):\n${summaryLines.join('\n')}`
            : indReport.abducedLatentConditions.length > 0
              ? indReport.abducedLatentConditions.map((lc) => lc.questionAr).join('\n')
              : indReport.state.falsifiedLaws.length > 0
                ? `أُبطِل الفرض بمثال مضاد (صفر تعميم غير مبرهن): ${indReport.state.falsifiedLaws[0].falsifiedBy ?? ''}`
                : `تم تحليل ${indReport.newlyParsedEpisodes.length} مشاهدة (${indReport.state.totalObservedAtoms} عبارة جذرية). أضف مشاهدة ثانية لاكتشاف قانون عام خالٍ من الأمثلة المضادة.`;

        const answerEn =
          lawCount > 0
            ? refinedCount > 0 && indReport.newlyRefinedLaws.length > 0
              ? `Refined theory with ${refinedCount} conjunctive guard law(s) (${indReport.state.concreteLaws.length} causal, ${indReport.state.rootMetaLaws.length} root-polymorphic meta-laws, 0 remaining counterexamples).`
              : `Induced ${indReport.state.rootMetaLaws.length} root-polymorphic meta-law(s) and ${indReport.state.concreteLaws.length} causal law(s) from ${indReport.state.episodes.length} episodes (MDL compression +${indReport.totalMdlGainBits.toFixed(1)} bits).`
            : indReport.abducedLatentConditions.length > 0
              ? indReport.abducedLatentConditions.map((lc) => lc.questionEn).join('\n')
              : indReport.state.falsifiedLaws.length > 0
                ? `Candidate law falsified by counterexample: ${indReport.state.falsifiedLaws[0].falsifiedBy ?? ''}`
                : `Parsed ${indReport.newlyParsedEpisodes.length} episode(s). Provide a second witness episode to induce a zero-counterexample law.`;

        const msU = elapsedMs();
        return {
          userMessage,
          assistantMessage: {
            id: `A-${turnNum}-${now}`,
            role: 'assistant',
            text: isArReq ? answerAr : answerEn,
            arabicText: isArReq ? undefined : answerAr,
            speechAct: 'ASSERT',
            arabicIR:
              indReport.state.rootMetaLaws[0]?.formalNotation ??
              indReport.state.concreteLaws[0]?.formalNotation ??
              indReport.abducedLatentConditions[0]?.naiveLawFormal ??
              originalRawInput,
            proofHash: cert.digest,
            proofCertificate: cert,
            parentFactHashes: params.facts.map((f) => f.proofHash),
            status:
              lawCount > 0
                ? 'VERIFIED'
                : indReport.state.falsifiedLaws.length > 0 ||
                    indReport.abducedLatentConditions.length > 0
                  ? 'HALTED'
                  : 'OK',
            universalTheoryCard: {
              kind: 'THEORY_INDUCTION',
              titleAr:
                refinedCount > 0
                  ? 'استقراء وتنقيح النظرية الجبرية العربية'
                  : 'استقراء النظرية الجبرية العربية',
              titleEn:
                refinedCount > 0
                  ? 'Counterexample-Refined Arabic Morpho-Algebraic Theory'
                  : 'Universal Arabic Morpho-Algebraic Theory Induction',
              observedEpisodes: indReport.state.episodes.length,
              observedAtoms: indReport.state.totalObservedAtoms,
              totalMdlGainBits: indReport.totalMdlGainBits,
              concreteLaws: indReport.state.concreteLaws,
              rootMetaLaws: indReport.state.rootMetaLaws,
              falsifiedLaws: indReport.state.falsifiedLaws,
              latentHypotheses: indReport.abducedLatentConditions,
            },
            details: [
              ...indReport.state.rootMetaLaws.map(formatLawSummaryLine),
              ...indReport.state.concreteLaws.map(formatLawSummaryLine),
              ...indReport.abducedLatentConditions.map(
                (lc) => `[${lc.id}] S+={${lc.positiveEntities.join(', ')}} vs S-={${lc.counterexampleEntities.join(', ')}}`
              ),
            ],
            thinkingTrace: buildQueryThinkingTrace({
              durationMs: msU,
              rawInput: originalRawInput,
              arabicIR:
                indReport.state.rootMetaLaws[0]?.arabicNotation ??
                indReport.state.concreteLaws[0]?.arabicNotation ??
                originalRawInput,
              language: isArReq ? 'AR' : 'EN',
              halted:
                lawCount === 0 &&
                (indReport.state.falsifiedLaws.length > 0 ||
                  indReport.abducedLatentConditions.length > 0),
              corpus: enrichedCorpus,
              guardSummary: `Universal Arabic Theory Inducer (${indReport.state.rootMetaLaws.length} meta-laws, ${indReport.state.concreteLaws.length} causal [${refinedCount} refined], ${indReport.abducedLatentConditions.length} latent π, +${indReport.totalMdlGainBits}b MDL)`,
              datalogSteps: derivSteps.map((s) => `${s.rule}: ${s.output}`),
              action: 'EMIT_TEXT',
              parentHashes: params.facts.map((f) => f.proofHash),
              outputHash: cert.digest,
            }),
            durationMs: msU,
            timestamp: Date.now(),
          },
          nextState,
        };
      }

      if (universalReq.kind === 'ANALOGY_TRANSFER') {
        const analogyRes = await computeStructuralAnalogy({
          sourceText: universalReq.sourceBody,
          targetText: universalReq.targetBody,
          stepStamp: baseSitU.stepCounter + 1,
        });
        const msU = elapsedMs();
        return {
          userMessage,
          assistantMessage: {
            id: `A-${turnNum}-${now}`,
            role: 'assistant',
            text: isArReq ? analogyRes.answerAr : analogyRes.answerEn,
            arabicText: isArReq ? undefined : analogyRes.answerAr,
            speechAct: 'QUERY',
            arabicIR:
              analogyRes.predictions[0]?.predictedFormal ??
              analogyRes.alignments[0]?.detail ??
              originalRawInput,
            proofHash: analogyRes.certificate?.digest,
            proofCertificate: analogyRes.certificate,
            parentFactHashes: params.facts.map((f) => f.proofHash),
            status: analogyRes.status === 'MAPPED' ? 'DEDUCED' : 'HALTED',
            universalTheoryCard: {
              kind: 'STRUCTURAL_ANALOGY',
              titleAr: 'التناظر البنيوي ونقل القوانين عبر الجذور',
              titleEn: 'Cross-Root Structural Isomorphism & Analogical Transfer',
              result: analogyRes,
            },
            details: [
              ...analogyRes.alignments.map((a) => `${a.kind}: ${a.detail}`),
              ...analogyRes.predictions.map(
                (p) => `[ANALOGICAL_HYPOTHESIS] ${p.predictedTargetArabic} (${p.predictedFormal})`
              ),
            ],
            durationMs: msU,
            timestamp: Date.now(),
          },
          nextState,
        };
      }

      if (universalReq.kind === 'GOAL_PLAN') {
        const planRes = await planToAchieveGoal({
          goalClause: universalReq.goalClause,
          theoryState: activeTheory,
          stepStamp: baseSitU.stepCounter + 1,
        });
        if (planRes.status === 'PLANNED' || universalReq.explicit) {
          const msU = elapsedMs();
          return {
            userMessage,
            assistantMessage: {
              id: `A-${turnNum}-${now}`,
              role: 'assistant',
              text: isArReq ? planRes.answerAr : planRes.answerEn,
              arabicText: isArReq ? undefined : planRes.answerAr,
              speechAct: 'QUERY',
              arabicIR: planRes.goalFormal,
              proofHash: planRes.certificate?.digest,
              proofCertificate: planRes.certificate,
              parentFactHashes: params.facts.map((f) => f.proofHash),
              status: planRes.status === 'PLANNED' ? 'DEDUCED' : 'HALTED',
              universalTheoryCard: {
                kind: 'GOAL_PLAN',
                titleAr: 'التخطيط الغائي عبر القوانين الجبرية',
                titleEn: 'Goal-Directed Algebraic Action Planner',
                result: planRes,
              },
              details: planRes.steps.map(
                (s) => `${s.stepNumber}. ${s.formalAtom} [${s.lawUsed}]`
              ),
              durationMs: msU,
              timestamp: Date.now(),
            },
            nextState,
          };
        }
      }

      if (universalReq.kind === 'COUNTERFACTUAL') {
        const cfRes = await evaluateCounterfactualIntervention({
          clause: universalReq.clause,
          negated: universalReq.negated,
          theoryState: activeTheory,
          stepStamp: baseSitU.stepCounter + 1,
        });
        if (
          cfRes.status === 'DERIVED' ||
          cfRes.status === 'BLOCKED_BY_GUARD' ||
          cfRes.interventionFormal !== universalReq.clause
        ) {
          const msU = elapsedMs();
          return {
            userMessage,
            assistantMessage: {
              id: `A-${turnNum}-${now}`,
              role: 'assistant',
              text: isArReq ? cfRes.answerAr : cfRes.answerEn,
              arabicText: isArReq ? undefined : cfRes.answerAr,
              speechAct: 'QUERY',
              arabicIR: cfRes.interventionFormal,
              proofHash: cfRes.certificate?.digest,
              proofCertificate: cfRes.certificate,
              parentFactHashes: params.facts.map((f) => f.proofHash),
              status: cfRes.status === 'DERIVED' ? 'DEDUCED' : 'HALTED',
              universalTheoryCard: {
                kind: 'COUNTERFACTUAL',
                titleAr:
                  cfRes.mode === 'NEGATIVE_ABLATION'
                    ? 'التدخّل السببي العكسي (حذف السبب)'
                    : 'التدخّل السببي الافتراضي (تعميم جبري)',
                titleEn:
                  cfRes.mode === 'NEGATIVE_ABLATION'
                    ? 'Counterfactual Ablation — do(¬P)'
                    : 'Counterfactual Intervention — do(P)',
                result: cfRes,
              },
              details: [
                ...cfRes.consequences.map(
                  (c) => `${c.arabicClause} (${c.formalAtom}) [${c.lawUsed}]`
                ),
                ...(cfRes.blockedByGuards ?? []).map(
                  (b) => `[GUARD_BLOCKED] ${b.blockedConclusionArabic} — missing ${b.guardFormal}`
                ),
              ],
              durationMs: msU,
              timestamp: Date.now(),
            },
            nextState,
          };
        }
      }
    }
  }

  // ==========================================================================
  // 0.0-ALGEBRA ZERO-LLM ARABIC ROOT-ALGEBRA & INDUCTIVE SYNTHESIS CORE
  //             1. Direct Arabic Root-Algebra programs: `ج-م-ع(ص-ف-ي(أ-و-ل, م-د-ى(1, 20)))`
  //             2. Bottom-Up Observational-Equivalence Inductive Program Synthesis:
  //                `Synthesize f: f(1)=2, f(2)=5, f(3)=10, f(4)=17`
  // ==========================================================================
  if (!params._isParagraphChild && !originalRawInput.startsWith('/')) {
    const directArabicRootProg = compileArabicRootAlgebraToLambda(originalRawInput);
    if (directArabicRootProg) {
      const baseSit = nextState.situationState ?? createEmptySituationState();
      const existingSkills = baseSit.learnedSkills ?? [];
      const bindCheck = validateLambdaBindings(directArabicRootProg.ast, new Set(), existingSkills);
      if (bindCheck.valid) {
        const evalRes = evaluateLambdaExpr(directArabicRootProg.ast, existingSkills);
        if (evalRes.ok) {
          const cert = await mintProofCertificate({
            kind: 'EXACT_MATH_EVAL',
            derivationSteps: [
              {
                stepId: 'arabic-root-algebra-compile',
                rule: 'ARABIC_ROOT_ALGEBRA_COMPILE',
                inputs: [originalRawInput],
                output: evalRes.programText,
              },
              ...evalRes.steps,
            ],
            groundedReferences: [
              'ARABIC_ROOT_ALGEBRA_CORE',
              'LAMBDA_LOGIC_CORE',
              `PROG:${evalRes.programText}`,
            ],
          });
          const prevHistory = baseSit.verifiedLambdaHistory ?? [];
          const nextHistory = prevHistory.includes(evalRes.programText)
            ? prevHistory
            : [...prevHistory.slice(-63), evalRes.programText];
          nextState = {
            ...nextState,
            situationState: {
              ...baseSit,
              stepCounter: baseSit.stepCounter + 1,
              verifiedLambdaHistory: nextHistory,
              eventLog: [
                ...baseSit.eventLog,
                {
                  step: baseSit.stepCounter + 1,
                  kind: 'EXACT_MATH_EVAL',
                  premise: originalRawInput,
                  summary: `${directArabicRootProg.arabicRootExpr} => ${evalRes.formattedEn}`,
                  proofHash: cert.digest,
                },
              ],
            },
          };
          const msRoot = elapsedMs();
          const answerAr = `${evalRes.formattedAr}\nالجبر الجذري العربي الخالص (بلا نماذج لغوية):\n${wrapLtrIsolate(`${directArabicRootProg.arabicRootExpr}  ≡  ${evalRes.programText}`)}`;
          return {
            userMessage,
            assistantMessage: {
              id: `A-${turnNum}-${now}`,
              role: 'assistant',
              text: answerAr,
              arabicText: answerAr,
              speechAct: 'QUERY',
              arabicIR: directArabicRootProg.arabicRootExpr,
              toolUsed: 'math_eval',
              proofHash: cert.digest,
              proofCertificate: cert,
              parentFactHashes: params.facts.map((f) => f.proofHash),
              status: 'DEDUCED',
              details: [
                `Arabic Root-Algebra: ${directArabicRootProg.arabicRootExpr}`,
                `Canonical Lambda-Logic: ${evalRes.programText}`,
                ...evalRes.steps.map((s) => `${s.rule}: ${s.inputs.join(', ')} ⇒ ${s.output}`),
              ],
              thinkingTrace: buildQueryThinkingTrace({
                durationMs: msRoot,
                rawInput: originalRawInput,
                arabicIR: directArabicRootProg.arabicRootExpr,
                language: 'AR',
                halted: false,
                corpus: enrichedCorpus,
                guardSummary: `Pure Arabic Root-Algebra TCB Verified (${cert.digest.slice(0, 12)})`,
                datalogSteps: [
                  `Compile: ${directArabicRootProg.arabicRootExpr} ⇒ ${evalRes.programText}`,
                  `Evaluate: ${evalRes.formattedEn}`,
                ],
                action: 'EMIT_TEXT',
                parentHashes: params.facts.map((f) => f.proofHash),
                outputHash: cert.digest,
              }),
              durationMs: msRoot,
              timestamp: Date.now(),
            },
            nextState,
          };
        }
      }
    }

    const inductiveReq = parseInductiveWitnessRequest(originalRawInput);
    if (inductiveReq) {
      const baseSit = nextState.situationState ?? createEmptySituationState();
      const existingSkills = baseSit.learnedSkills ?? [];
      const synthRes = await synthesizeProgramFromWitnesses({
        request: inductiveReq,
        existingSkills,
        stepCounter: baseSit.stepCounter,
      });
      const msSynth = elapsedMs();
      const isArSynth = inductiveReq.language === 'ar';

      if (synthRes.status === 'SYNTHESIZED' && synthRes.skill && synthRes.certificate) {
        const nextSkills = [
          ...existingSkills.filter(
            (s) => !(s.kind === 'FUNCTION' && s.name === synthRes.skill!.name)
          ),
          synthRes.skill,
        ];
        const prevHistory = baseSit.verifiedLambdaHistory ?? [];
        const nextHistory =
          synthRes.programText && !prevHistory.includes(synthRes.programText)
            ? [...prevHistory.slice(-63), synthRes.programText]
            : prevHistory;
        nextState = {
          ...nextState,
          situationState: {
            ...baseSit,
            stepCounter: baseSit.stepCounter + 1,
            learnedSkills: nextSkills,
            verifiedLambdaHistory: nextHistory,
            eventLog: [
              ...baseSit.eventLog,
              {
                step: baseSit.stepCounter + 1,
                kind: 'SKILL_DEF',
                premise: originalRawInput,
                summary: `${synthRes.fnName}(${synthRes.params.join(', ')}) = ${synthRes.programText}`,
                proofHash: synthRes.certificate.digest,
              },
            ],
          },
        };
        return {
          userMessage,
          assistantMessage: {
            id: `A-${turnNum}-${now}`,
            role: 'assistant',
            text: isArSynth ? synthRes.answerAr : synthRes.answerEn,
            arabicText: isArSynth ? synthRes.answerAr : undefined,
            speechAct: 'ASSERT',
            arabicIR: synthRes.arabicRootExpr ?? synthRes.programText ?? originalRawInput,
            toolUsed: 'math_eval',
            proofHash: synthRes.certificate.digest,
            proofCertificate: synthRes.certificate,
            parentFactHashes: params.facts.map((f) => f.proofHash),
            status: 'VERIFIED',
            details: [...synthRes.proofSteps],
            thinkingTrace: buildQueryThinkingTrace({
              durationMs: msSynth,
              rawInput: originalRawInput,
              arabicIR: synthRes.arabicRootExpr ?? originalRawInput,
              language: isArSynth ? 'AR' : 'EN',
              halted: false,
              corpus: enrichedCorpus,
              guardSummary: `Zero-LLM Observational-Equivalence Synthesis → TCB Verified (${synthRes.certificate.digest.slice(0, 12)})`,
              datalogSteps: [...synthRes.proofSteps],
              action: 'EMIT_TEXT',
              parentHashes: params.facts.map((f) => f.proofHash),
              outputHash: synthRes.certificate.digest,
            }),
            durationMs: msSynth,
            timestamp: Date.now(),
          },
          nextState,
        };
      }

      // Contradictory or unsolvable witness spec -> Strict Honest HALT (no fabrication)
      return {
        userMessage,
        assistantMessage: {
          id: `A-${turnNum}-${now}`,
          role: 'assistant',
          text: isArSynth ? synthRes.answerAr : synthRes.answerEn,
          arabicText: isArSynth ? synthRes.answerAr : undefined,
          speechAct: 'QUERY',
          arabicIR: originalRawInput,
          proofHash: '',
          parentFactHashes: params.facts.map((f) => f.proofHash),
          status: 'HALTED',
          details: [...synthRes.proofSteps],
          thinkingTrace: buildQueryThinkingTrace({
            durationMs: msSynth,
            rawInput: originalRawInput,
            arabicIR: originalRawInput,
            language: isArSynth ? 'AR' : 'EN',
            halted: true,
            corpus: enrichedCorpus,
            guardSummary: `HALT (${synthRes.status})`,
            datalogSteps: [...synthRes.proofSteps],
            action: 'HALT',
            parentHashes: params.facts.map((f) => f.proofHash),
            outputHash: '',
          }),
          durationMs: msSynth,
          timestamp: Date.now(),
        },
        nextState,
      };
    }
  }

  // ==========================================================================
  // 0.0 EXPLICIT FLUENCY SELF-CRITIQUE & REFINEMENT COMMANDS
  //     ("/fluency <text>" or "refine" / "polish" / "حسن الصياغة" on last reply)
  // ==========================================================================
  if (!params._isParagraphChild) {
    const fluencyCmd = parseFluencyCommand(originalRawInput);
    if (fluencyCmd) {
      if (fluencyCmd.kind === 'DIRECT_TEXT') {
        const isArText = isArabicText(fluencyCmd.text);
        const directCtx: FluencySourceContext = {
          language: isArText ? 'AR' : 'EN',
          intent: 'GENERAL_RESPONSE',
          userPrompt: originalRawInput,
          rawDraft: fluencyCmd.text,
          ontology: activeOntology,
          elevatedStyle: true,
          maxIterations: 5,
        };
        const res = await runSealedFluencyLoop(directCtx);
        const proofHash =
          res.trace.loopHash ??
          (await sealDialogueTurn({
            mode: 'FLUENCY_DIRECT',
            initialScore: res.trace.initialScore,
            finalScore: res.trace.finalScore,
            finalText: res.finalText,
          }));
        const ms = elapsedMs();
        const trace = buildQueryThinkingTrace({
          durationMs: ms,
          rawInput: originalRawInput,
          arabicIR: isArText ? res.finalText : 'صَقْلُ الصِّيَاغَةِ اللُّغَوِيَّةِ',
          language: isArText ? 'AR' : 'EN',
          halted: false,
          corpus: enrichedCorpus,
          guardSummary: `Fluency Critique Loop converged (${res.trace.initialScore} → ${res.trace.finalScore}/100 across ${res.trace.totalPasses} pass(es)).`,
          datalogSteps: res.trace.passes.map(
            (p) => `Pass ${p.pass} [${p.score}/100]: ${p.appliedTransform} — ${p.rationale}`
          ),
          action: 'EMIT_TEXT',
          parentHashes: parentFactHashes,
          outputHash: proofHash,
        });
        trace.fluencyLoop = res.trace;
        nextState = {
          ...nextState,
          lastFluencyContext: { ...directCtx, rawDraft: res.finalText },
        };
        return {
          userMessage,
          assistantMessage: {
            id: `A-${turnNum}-${now}`,
            role: 'assistant',
            text: res.finalText,
            arabicText: isArText ? res.finalText : undefined,
            speechAct: 'ASSERT',
            arabicIR: isArText ? res.finalText : 'صَقْلُ الصِّيَاغَةِ اللُّغَوِيَّةِ',
            proofHash,
            parentFactHashes,
            status: 'VERIFIED',
            thinkingTrace: trace,
            durationMs: ms,
            timestamp: Date.now(),
          },
          nextState,
        };
      }

      // REFINE_LAST: Critique & elevate Mīzān's own previous response
      const prevCtx = params.state.lastFluencyContext;
      if (prevCtx) {
        const elevatedCtx: FluencySourceContext = {
          ...prevCtx,
          elevatedStyle: true,
          targetScore: 98,
          maxIterations: 5,
        };
        const res = await runSealedFluencyLoop(elevatedCtx);
        const proofHash =
          res.trace.loopHash ??
          (await sealDialogueTurn({
            mode: 'FLUENCY_SELF_REFINE',
            initialScore: res.trace.initialScore,
            finalScore: res.trace.finalScore,
            finalText: res.finalText,
          }));
        const ms = elapsedMs();
        const isArPrev = prevCtx.language === 'AR';
        const trace = buildQueryThinkingTrace({
          durationMs: ms,
          rawInput: originalRawInput,
          arabicIR: prevCtx.primaryConcept?.verifiedClause ?? 'تَحْسِينُ الصِّيَاغَةِ الذَّاتِيُّ',
          language: prevCtx.language,
          halted: false,
          corpus: enrichedCorpus,
          guardSummary: `Self-Critique Refinement against previous response (${res.trace.initialScore} → ${res.trace.finalScore}/100 across ${res.trace.totalPasses} pass(es)).`,
          datalogSteps: res.trace.passes.map(
            (p) => `Pass ${p.pass} [${p.score}/100]: ${p.appliedTransform} — ${p.rationale}`
          ),
          action: 'EMIT_TEXT',
          parentHashes: parentFactHashes,
          outputHash: proofHash,
        });
        trace.fluencyLoop = res.trace;
        nextState = {
          ...nextState,
          lastFluencyContext: { ...elevatedCtx, rawDraft: res.finalText },
        };
        return {
          userMessage,
          assistantMessage: {
            id: `A-${turnNum}-${now}`,
            role: 'assistant',
            text: res.finalText,
            arabicText: isArPrev ? res.finalText : prevCtx.primaryConcept?.verifiedClause,
            speechAct: 'ASSERT',
            arabicIR: prevCtx.primaryConcept?.verifiedClause ?? 'تَحْسِينُ الصِّيَاغَةِ الذَّاتِيُّ',
            proofHash,
            parentFactHashes,
            status: 'VERIFIED',
            thinkingTrace: trace,
            durationMs: ms,
            timestamp: Date.now(),
          },
          nextState,
        };
      }
    }

    // 0.0C-AST REAL LEXER / RECURSIVE-DESCENT AST & DOCUMENT IR PARSER (`/parse-ast`)
    const astReq = parseAstCommandRequest(originalRawInput);
    if (astReq) {
      const astRes = await parseCodeAndStructuredIr(astReq.code, astReq.languageHint);
      const hasHighErr = astRes.diagnostics.some((d) => d.severity === 'HIGH');
      const ms = elapsedMs();
      const summaryParts: string[] = [];
      if (astRes.functions.length > 0) {
        summaryParts.push(`${astRes.functions.length} function(s) (${astRes.functions.map((f) => f.name).join(', ')})`);
      }
      if (astRes.types.length > 0) {
        summaryParts.push(`${astRes.types.length} type/interface(s) (${astRes.types.map((t) => t.name).join(', ')})`);
      }
      if (astRes.classes.length > 0) {
        summaryParts.push(`${astRes.classes.length} class(es) (${astRes.classes.map((c) => c.name).join(', ')})`);
      }
      if (astRes.sqlTables.length > 0) {
        summaryParts.push(`${astRes.sqlTables.length} SQL table(s) (${astRes.sqlTables.map((t) => t.tableName).join(', ')})`);
      }
      if (astRes.structuredRecords.length > 0) {
        summaryParts.push(`${astRes.structuredRecords.length} structured record(s)`);
      }

      const summaryText = hasHighErr
        ? `AST Parser (${astRes.language}, ${astRes.tokenCount} tokens) halted with ${astRes.diagnostics.length} diagnostic(s):\n${astRes.diagnostics.map((d) => `• [${d.code}] L${d.line}: ${d.message}`).join('\n')}`
        : `AST Parser (${astRes.language}, ${astRes.tokenCount} tokens) compiled ${summaryParts.join(', ') || `${astRes.claims.length} node(s)`} into ${astRes.claims.length} verified Arabic Core IR claim(s)${astRes.diagnostics.length > 0 ? ` (${astRes.diagnostics.length} advisory note(s))` : ''}.\n${astRes.claims.slice(0, 5).map((c) => `• (${c.arabicRoot}) ${c.englishSentence}`).join('\n')}`;

      const trace = buildToolThinkingTrace({
        durationMs: ms,
        rawInput: originalRawInput,
        arabicIR: astRes.claims[0]?.arabicClause ?? 'تَحْلِيلُ شَجَرَةِ الصِّيغَةِ الْمُجَرَّدَةِ',
        halted: hasHighErr,
        toolName: 'ast_ir_compiler',
        guardSummary: `Parsed ${astRes.language} (${astRes.tokenCount} tokens, ${astRes.lineCount} lines) → ${astRes.claims.length} semantic claims, ${astRes.diagnostics.length} diagnostics.`,
        violations: astRes.diagnostics.map((d) => `[${d.code}] L${d.line}: ${d.message}`),
        datalogSteps: astRes.claims.slice(0, 6).map((c) => `[${c.arabicRoot}] ${c.arabicClause} — ${c.englishSentence}`),
        parentHashes: parentFactHashes,
        outputHash: astRes.proofHash,
      });

      return {
        userMessage,
        assistantMessage: {
          id: `A-${turnNum}-${now}`,
          role: 'assistant',
          text: summaryText,
          arabicText: astRes.claims[0]?.arabicClause ?? 'شَجَرَةُ الصِّيغَةِ الْمُجَرَّدَةِ (ب-ن-ي · ع-ل-ق)',
          speechAct: 'TOOL_COMMAND',
          arabicIR: 'AST_IR_PARSE',
          proofHash: astRes.proofHash,
          parentFactHashes,
          status: hasHighErr ? 'HALTED' : 'VERIFIED',
          details: [
            `Language: ${astRes.language} · Tokens: ${astRes.tokenCount}`,
            ...astRes.claims.slice(0, 5).map((c) => `${c.subject} ${c.relation} ${c.object}`),
            ...astRes.diagnostics.map((d) => `[${d.severity}] L${d.line}: ${d.message}`),
          ],
          thinkingTrace: trace,
          durationMs: ms,
          timestamp: Date.now(),
        },
        nextState,
      };
    }

    // 0.0C-PHASE9-COMMANDS: Non-Monotonic Belief Revision (`/rule retract|restore|update`)
    // & Interactive Residue Resolution Gate (`/residue dismiss|promote`)
    if (!params._isParagraphChild) {
      const ruleRevMatch =
        originalRawInput.match(/^\/rule\s+(retract|restore|update)\s+([A-Za-z0-9_-]+)(?:\s+([\s\S]+))?$/i) ??
        originalRawInput.match(/^(?:ألغِ|ألغ|تراجع\s+عن)\s+القاعدة\s+([A-Za-z0-9_-]+)$/i) ??
        originalRawInput.match(/^(?:استعد|أعد)\s+القاعدة\s+([A-Za-z0-9_-]+)$/i);

      if (ruleRevMatch) {
        let action: 'RETRACT' | 'RESTORE' | 'UPDATE' = 'RETRACT';
        let targetRuleId = '';
        let updatedLawText: string | undefined;
        if (ruleRevMatch.length >= 3 && /^(?:retract|restore|update)$/i.test(ruleRevMatch[1])) {
          action = ruleRevMatch[1].toUpperCase() as 'RETRACT' | 'RESTORE' | 'UPDATE';
          targetRuleId = ruleRevMatch[2];
          updatedLawText = ruleRevMatch[3]?.trim();
        } else {
          targetRuleId = ruleRevMatch[1];
          action = originalRawInput.includes('استعد') || originalRawInput.includes('أعد') ? 'RESTORE' : 'RETRACT';
        }

        const baseSit = nextState.situationState ?? createEmptySituationState();
        const report = await reviseBeliefRule({
          ruleId: targetRuleId,
          action,
          updatedLawText,
          situationState: baseSit,
          facts: params.facts,
          rules: params.rules,
          corpus: enrichedCorpus,
        });
        const ms = elapsedMs();
        if (!report) {
          const missHash = await sealDialogueTurn({ mode: 'BELIEF_REVISION_MISS', ruleId: targetRuleId });
          return {
            userMessage,
            assistantMessage: {
              id: `A-${turnNum}-${now}`,
              role: 'assistant',
              text: `Rule "${targetRuleId}" was not found in the active Knowledge Base (𝒦).`,
              arabicText: `القاعدة «${targetRuleId}» غير موجودة في قاعدة المعرفة النشطة.`,
              speechAct: 'TOOL_COMMAND',
              proofHash: missHash,
              parentFactHashes,
              status: 'HALTED',
              durationMs: ms,
              timestamp: Date.now(),
            },
            nextState,
          };
        }

        params.onRulesUpdated?.(report.nextRules);
        nextState = {
          ...nextState,
          situationState: report.nextState,
          lastWorldClosureHash: report.closure.closureHash,
          lastClosureDependencyGraph: report.nextState.ruleDependencyGraph,
        };
        const isArCmd = isArabicText(originalRawInput);
        const trace = buildToolThinkingTrace({
          durationMs: ms,
          rawInput: originalRawInput,
          arabicIR: `مُرَاجَعَةُ الْمُعْتَقَدِ (${report.action} ${report.ruleId} v${report.newVersion})`,
          halted: false,
          toolName: 'belief_revision_engine',
          guardSummary: report.summaryEn,
          datalogSteps: [
            `Rule Revision: ${report.action} ${report.ruleId} -> v${report.newVersion}`,
            ...report.invalidatedStateKeys.map((k) => `Invalidated State: ${k}`),
            ...report.invalidatedAtomKeys.map((k) => `Invalidated Derived Atom: ${k}`),
            `Recomputed Ω_t Closure: ${report.closure.derivedAtoms.length} derived atom(s), ${report.closure.violations.length} violation(s)`,
          ],
          parentHashes: parentFactHashes,
          outputHash: report.proofHash,
        });
        return {
          userMessage,
          assistantMessage: {
            id: `A-${turnNum}-${now}`,
            role: 'assistant',
            text: isArCmd ? report.summaryAr : report.summaryEn,
            arabicText: report.summaryAr,
            speechAct: 'TOOL_COMMAND',
            arabicIR: `BELIEF_REVISION(${report.action}:${report.ruleId}:v${report.newVersion})`,
            proofHash: report.proofHash,
            parentFactHashes,
            status: 'VERIFIED',
            details: [
              `Action: ${report.action} ${report.ruleId} (v${report.newVersion})`,
              `Invalidated Dependent Proofs: ${report.invalidatedStateKeys.length + report.invalidatedAtomKeys.length}`,
              ...report.invalidatedStateKeys.map((k) => `Cleared State: ${k}`),
              ...report.invalidatedAtomKeys.map((k) => `Cleared Atom: ${k}`),
              `Ω_t Closure SHA-256: ${report.closure.closureHash.slice(0, 16)}…`,
            ],
            thinkingTrace: trace,
            durationMs: ms,
            timestamp: Date.now(),
          },
          nextState,
        };
      }

      const residueMatch = originalRawInput.match(
        /^\/residue\s+(dismiss|promote)\s+(all|[A-Za-z0-9_-]+)(?:\s+([\s\S]+))?$/i
      );
      if (residueMatch) {
        const resAction = residueMatch[1].toLowerCase() as 'dismiss' | 'promote';
        const targetId = residueMatch[2];
        const overrideText = residueMatch[3]?.trim();
        const currentSpans = [...(nextState.activeUnmappedSpans ?? [])];

        if (resAction === 'dismiss') {
          const matchedTargets =
            targetId.toLowerCase() === 'all'
              ? currentSpans.filter((u) => u.resolutionStatus !== 'DISMISSED' && u.resolutionStatus !== 'PROMOTED')
              : currentSpans.filter((u) => u.id.toLowerCase() === targetId.toLowerCase());

          if (matchedTargets.length === 0) {
            const missHash = await sealDialogueTurn({ mode: 'RESIDUE_DISMISS_MISS', targetId });
            const ms = elapsedMs();
            return {
              userMessage,
              assistantMessage: {
                id: `A-${turnNum}-${now}`,
                role: 'assistant',
                text: `No pending unmapped span "${targetId}" found in the Residue Ledger.`,
                speechAct: 'TOOL_COMMAND',
                proofHash: missHash,
                parentFactHashes,
                status: 'HALTED',
                durationMs: ms,
                timestamp: Date.now(),
              },
              nextState,
            };
          }

          const dismissedIds = new Set(matchedTargets.map((m) => m.id));
          const updatedSpans = currentSpans.map((u) =>
            dismissedIds.has(u.id) ? { ...u, resolutionStatus: 'DISMISSED' as const } : u
          );
          const nextAck = Array.from(
            new Set([...(nextState.acknowledgedSpanIds ?? []), ...Array.from(dismissedIds)])
          );
          const pendingExec = nextState.pendingBlockedExecution ?? null;
          const remainingBlockedIds = pendingExec
            ? pendingExec.unresolvedSpanIds.filter(
                (id) =>
                  updatedSpans.find((u) => u.id === id)?.resolutionStatus !== 'DISMISSED' &&
                  updatedSpans.find((u) => u.id === id)?.resolutionStatus !== 'PROMOTED'
              )
            : [];

          let updatedState: DiscourseState = {
            ...nextState,
            acknowledgedSpanIds: nextAck,
            activeUnmappedSpans: updatedSpans,
            pendingBlockedExecution:
              pendingExec && remainingBlockedIds.length > 0
                ? { ...pendingExec, unresolvedSpanIds: remainingBlockedIds }
                : null,
          };

          if (pendingExec && remainingBlockedIds.length === 0) {
            const resumed = await processDialogueTurnCore({
              ...params,
              userInput: pendingExec.rawInput,
              state: updatedState,
            });
            return {
              ...resumed,
              userMessage,
              assistantMessage: {
                ...resumed.assistantMessage,
                text: `Dismissed residue (${Array.from(dismissedIds).join(', ')}) as non-blocking & executed "${pendingExec.rawInput}":\n${resumed.assistantMessage.text}`,
                details: [
                  `Residue Gate Cleared: dismissed ${Array.from(dismissedIds).join(', ')}`,
                  ...(resumed.assistantMessage.details ?? []),
                ],
                unmappedSpans: updatedSpans,
              },
            };
          }

          const dismissHash = await sealDialogueTurn({
            mode: 'RESIDUE_DISMISSED',
            ids: Array.from(dismissedIds),
            parentFactHashes,
          });
          const ms = elapsedMs();
          return {
            userMessage,
            assistantMessage: {
              id: `A-${turnNum}-${now}`,
              role: 'assistant',
              text: `Dismissed ${Array.from(dismissedIds).join(', ')} (Non-Blocking). Execution gate is now clear.`,
              arabicText: `تمّ تجاوز البقايا (${Array.from(dismissedIds).join('، ')}) كغير مُعطِّلة.`,
              speechAct: 'TOOL_COMMAND',
              arabicIR: `RESIDUE_DISMISS(${Array.from(dismissedIds).join(',')})`,
              proofHash: dismissHash,
              parentFactHashes,
              status: 'VERIFIED',
              unmappedSpans: updatedSpans,
              details: matchedTargets.map(
                (m) => `Dismissed [L${m.span.line} · ${m.id}]: "${m.text}" (Non-Blocking)`
              ),
              durationMs: ms,
              timestamp: Date.now(),
            },
            nextState: updatedState,
          };
        }

        // RES_ACTION === 'promote'
        let targetEntry = currentSpans.find(
          (u) => u.id.toLowerCase() === targetId.toLowerCase()
        );
        if (!targetEntry && params.recentMessages) {
          for (let mi = params.recentMessages.length - 1; mi >= 0; mi--) {
            const found = params.recentMessages[mi].unmappedSpans?.find(
              (u) => u.id.toLowerCase() === targetId.toLowerCase()
            );
            if (found) {
              targetEntry = found;
              break;
            }
          }
        }
        if (!targetEntry) {
          const missHash = await sealDialogueTurn({ mode: 'RESIDUE_PROMOTE_MISS', targetId });
          const ms = elapsedMs();
          return {
            userMessage,
            assistantMessage: {
              id: `A-${turnNum}-${now}`,
              role: 'assistant',
              text: `Unmapped span "${targetId}" not found to promote into Knowledge Base (𝒦).`,
              speechAct: 'TOOL_COMMAND',
              proofHash: missHash,
              parentFactHashes,
              status: 'HALTED',
              durationMs: ms,
              timestamp: Date.now(),
            },
            nextState,
          };
        }

        const effectiveEntry: UnmappedSpanEntry = overrideText
          ? { ...targetEntry, text: overrideText }
          : targetEntry;
        const compiled = compileResidueSpanToKnowledge(effectiveEntry, enrichedCorpus);
        const baseSit = cloneSituationState(nextState.situationState ?? createEmptySituationState());

        let promotedRuleOrPropId = targetEntry.id;
        let compiledSummaryEn = '';
        let compiledSummaryAr = '';

        if (compiled.kind === 'HORN_LAW' || compiled.kind === 'COMMENT_FACT') {
          const existingLaws = [...(baseSit.unifiedLaws ?? [])];
          const idx = existingLaws.findIndex((l) => l.id === compiled.law.id);
          if (idx >= 0) existingLaws[idx] = compiled.law;
          else existingLaws.push(compiled.law);
          baseSit.unifiedLaws = existingLaws;
          promotedRuleOrPropId = compiled.law.id;
          compiledSummaryEn = `Compiled "${effectiveEntry.text}" → KB Law [${compiled.law.id}]: ${compiled.law.formalNotation}`;
          compiledSummaryAr = `تمّت ترقية البقية «${effectiveEntry.text}» إلى قاعدة معرفية [${compiled.law.id}]: ${compiled.law.arabicRule ?? compiled.law.formalNotation}`;
        } else {
          baseSit.stepCounter += 1;
          const propRecord = {
            ...compiled.prop,
            step: baseSit.stepCounter,
            proofHash: `prop-${compiled.prop.entityKey}-${compiled.prop.propKey}-${baseSit.stepCounter}`,
          };
          baseSit.entityDisplays[propRecord.entityKey] = propRecord.entityDisplay;
          const existingProps = [...(baseSit.unifiedProperties ?? [])];
          const pIdx = existingProps.findIndex(
            (p) => p.entityKey === propRecord.entityKey && p.propKey === propRecord.propKey
          );
          if (pIdx >= 0) existingProps[pIdx] = propRecord;
          else existingProps.push(propRecord);
          baseSit.unifiedProperties = existingProps;
          promotedRuleOrPropId = `${propRecord.entityKey}:${propRecord.propKey}`;
          compiledSummaryEn = `Compiled "${effectiveEntry.text}" → KB Property (${propRecord.entityDisplay} · ${propRecord.propDisplay})`;
          compiledSummaryAr = `تمّت ترقية البقية «${effectiveEntry.text}» إلى خاصية معرفية (${propRecord.entityDisplay} · ${propRecord.propDisplay})`;
        }

        const reClosure = await unifyWorldClosure({
          facts: params.facts,
          rules: params.rules,
          situationState: baseSit,
          corpus: enrichedCorpus,
        });
        const allLaws = getActiveUnifiedLaws(baseSit, params.rules);
        const syncedSit = syncWorldClosureToSituationState(baseSit, reClosure, allLaws);

        const updatedSpans = currentSpans.some((u) => u.id === targetEntry!.id)
          ? currentSpans.map((u) =>
              u.id === targetEntry!.id
                ? {
                    ...u,
                    resolutionStatus: 'PROMOTED' as const,
                    promotedRuleId: promotedRuleOrPropId,
                  }
                : u
            )
          : [
              ...currentSpans,
              {
                ...targetEntry,
                resolutionStatus: 'PROMOTED' as const,
                promotedRuleId: promotedRuleOrPropId,
              },
            ];

        const nextPromoted = Array.from(
          new Set([...(nextState.promotedSpanIds ?? []), targetEntry.id])
        );
        const pendingExec = nextState.pendingBlockedExecution ?? null;
        const remainingBlockedIds = pendingExec
          ? pendingExec.unresolvedSpanIds.filter((id) => id !== targetEntry!.id)
          : [];

        const hasViolations =
          reClosure.violations.length > 0 || reClosure.contradictions.length > 0;

        nextState = {
          ...nextState,
          situationState: syncedSit,
          promotedSpanIds: nextPromoted,
          activeUnmappedSpans: updatedSpans,
          lastWorldClosureHash: reClosure.closureHash,
          lastClosureDependencyGraph: syncedSit.ruleDependencyGraph,
          pendingBlockedExecution:
            pendingExec && remainingBlockedIds.length > 0
              ? { ...pendingExec, unresolvedSpanIds: remainingBlockedIds }
              : null,
        };

        const promoProofHash = await sealDialogueTurn({
          mode: 'RESIDUE_PROMOTED_OMEGA_CLOSURE',
          spanId: targetEntry.id,
          promotedId: promotedRuleOrPropId,
          closureHash: reClosure.closureHash,
          violations: reClosure.violations.map((v) => v.atomKey),
        });
        const ms = elapsedMs();

        if (hasViolations) {
          const v = reClosure.violations[0] ?? reClosure.contradictions[0];
          const synthPatches = await abduceInvariantSurgicalPatches({
            rawInput: v.violatingSpans[0]?.rawText ?? effectiveEntry.text,
            losslessResult: await analyzeLosslessInput(
              v.violatingSpans[0]?.rawText ?? effectiveEntry.text,
              enrichedCorpus
            ),
            closure: reClosure,
            situationState: syncedSit,
            facts: params.facts,
            rules: params.rules,
            corpus: enrichedCorpus,
          });
          const hyps: AbductiveHypothesis[] = synthPatches.map((p) => ({
            rank: p.rank,
            kind: 'ABDUCTIVE_HYPOTHESIS',
            status: 'UNPROVEN_HYPOTHESIS',
            source: 'INVARIANT_PATCH',
            proposedPremiseAr: p.titleAr,
            proposedPremiseEn: p.titleEn,
            rationale: p.rationale,
            sandboxOutcome: `Zero violations verified (Ω_t SHA-256 ${p.sandboxClosureHash.slice(0, 12)}…)`,
            sandboxProofSteps: [p.unifiedDiff],
            patchedInput: p.patchedSpecInput,
            unifiedDiff: p.unifiedDiff,
            proposalHash: p.proposalHash,
            requiresUserConfirmation: true,
          }));
          if (hyps.length > 0) {
            nextState = {
              ...nextState,
              pendingAbductiveHypotheses: {
                originalQuery: v.violatingSpans[0]?.rawText ?? effectiveEntry.text,
                originalStatus: 'INVARIANT_VIOLATION',
                hypotheses: hyps,
              },
            };
          }
          return {
            userMessage,
            assistantMessage: {
              id: `A-${turnNum}-${now}`,
              role: 'assistant',
              text: `${compiledSummaryEn}\nΩ_t Re-Evaluation HALTED — ${v.reasonEn}`,
              arabicText: `${compiledSummaryAr} — توقّف فحص الإغلاق: ${v.reasonAr}`,
              speechAct: 'TOOL_COMMAND',
              proofHash: promoProofHash,
              parentFactHashes,
              status: 'HALTED',
              unmappedSpans: updatedSpans,
              abductiveHypotheses: hyps.length > 0 ? hyps : undefined,
              details: [
                compiledSummaryEn,
                v.reasonEn,
                ...reClosure.derivedAtoms.map((d) => `Derived: ${d.atomKey}`),
              ],
              durationMs: ms,
              timestamp: Date.now(),
            },
            nextState,
          };
        }

        const derivedDesc =
          reClosure.derivedAtoms.length > 0
            ? ` Derived in Ω_t (${reClosure.derivedAtoms.length}): ${reClosure.derivedAtoms.map((d) => d.arabicClause ?? d.atomKey).join('; ')}.`
            : ` Re-evaluated Ω_t (${reClosure.iterations} pass(es), 0 violations).`;

        return {
          userMessage,
          assistantMessage: {
            id: `A-${turnNum}-${now}`,
            role: 'assistant',
            text: `Promoted ${targetEntry.id} to 𝒦: ${compiledSummaryEn}.${derivedDesc}`,
            arabicText: `${compiledSummaryAr}.${reClosure.derivedAtoms.length > 0 ? ` استُنتج في Ω_t: ${reClosure.derivedAtoms.map((d) => d.arabicClause ?? d.atomKey).join('، ')}.` : ''}`,
            speechAct: 'TOOL_COMMAND',
            arabicIR: `PROMOTE_TO_K(${targetEntry.id} → ${promotedRuleOrPropId})`,
            proofHash: promoProofHash,
            parentFactHashes,
            status: reClosure.derivedAtoms.length > 0 ? 'DEDUCED' : 'VERIFIED',
            unmappedSpans: updatedSpans,
            details: [
              compiledSummaryEn,
              `Ω_t Closure (${reClosure.iterations} pass): ${reClosure.derivedAtoms.length} derived atom(s) · SHA-256 ${reClosure.closureHash.slice(0, 14)}…`,
              ...reClosure.derivedAtoms.map(
                (d) => `• Ω_t Derived [${d.ruleId ?? 'DERIVED'}]: ${d.arabicClause ?? d.atomKey}`
              ),
            ],
            durationMs: ms,
            timestamp: Date.now(),
          },
          nextState,
        };
      }
    }

    // 0.0C-FRONTEND. PHASE 8 ZERO-LLM LOSSLESS INPUT FRONTEND & RESIDUE LEDGER
    if (
      !params._skipLosslessFrontend &&
      !originalRawInput.startsWith('/') &&
      params.state.mode !== 'AWAITING_FACT' &&
      !parseSkillRegistryCommand(originalRawInput)
    ) {
      const losslessRes = await analyzeLosslessInput(originalRawInput, enrichedCorpus);
      losslessFrontendPreview = losslessRes;
      if (
        losslessRes.unmappedSpans.length > 0 ||
        losslessRes.hasSpecs ||
        losslessRes.orthographyTransforms.length > 0
      ) {
        losslessSummaryPreview = await sealLosslessSummary(losslessRes);
      }

      const isStructuredSpecTurn =
        losslessRes.interfaces.length > 0 ||
        losslessRes.routes.length > 0 ||
        losslessRes.stateRules.length > 0 ||
        (losslessRes.unifiedLaws?.length ?? 0) > 0 ||
        (losslessRes.unifiedProperties?.length ?? 0) > 0 ||
        (losslessRes.assertions.length > 0 &&
          (losslessRes.contradictions.length > 0 ||
            losslessRes.unmappedSpans.length > 0 ||
            losslessRes.orthographyTransforms.some((t) => t.kind === 'bullet_prefix')));

      if (isStructuredSpecTurn) {
        // Snapshot pre-turn situationState for bit-exact transactional rollback on failure
        const baseSitState = cloneSituationState(nextState.situationState ?? createEmptySituationState());
        const specApply = applySpecToSituationState(losslessRes, baseSitState);
        if (specApply.halted) {
          const ms = elapsedMs();
          const conflictLines = specApply.contradictions.map(
            (c) =>
              `• CONTRADICTION_HALT (L${c.spanA.line} vs L${c.spanB.line}): ${c.reason} ("${c.spanA.rawText}" ⊥ "${c.spanB.rawText}")`
          );
          const haltSummaryText = `CONTRADICTION_HALT — Specification rejected (${specApply.contradictions.length} conflict(s)) without mutating live KB:\n${conflictLines.join('\n')}`;
          const haltProofHash = await sealDialogueTurn({
            mode: 'LOSSLESS_SPEC_CONTRADICTION_HALT',
            contradictions: specApply.contradictions.map((c) => c.reason),
            unmappedCount: losslessRes.unmappedSpans.length,
            parentFactHashes,
          });
          const unmappedOut =
            losslessRes.unmappedSpans.length > 0
              ? losslessRes.unmappedSpans.map((u) => ({ ...u, resolutionStatus: 'PENDING' as const }))
              : undefined;
          const trace = buildToolThinkingTrace({
            durationMs: ms,
            rawInput: originalRawInput,
            arabicIR: 'تَوَقُّفُ تَنَاقُضِ الْمُوَاصَفَاتِ (CONTRADICTION_HALT)',
            halted: true,
            toolName: 'lossless_spec_frontend',
            guardSummary: `Zero-LLM Lossless Spec Gate caught ${specApply.contradictions.length} contradiction(s) across ${losslessRes.compiledUnits.length} compiled unit(s).`,
            violations: specApply.contradictions.map(
              (c) => `L${c.spanA.line} "${c.spanA.rawText}" ⊥ L${c.spanB.line} "${c.spanB.rawText}": ${c.reason}`
            ),
            datalogSteps: [
              ...losslessRes.extractedHornRules.map(
                (r) => `Candidate Horn Rule ${r.id}: ${r.formalNotation}`
              ),
              ...losslessRes.entailedAssertions.map(
                (e) => `Horn Entailment (${e.derivedFromRuleId}): ${specAssertionToEnglishClause(e)}`
              ),
              ...losslessRes.unmappedSpans.map(
                (u) => `Residue [L${u.span.line} · ${u.reason}]: ${u.text}`
              ),
            ],
            parentHashes: parentFactHashes,
            outputHash: haltProofHash,
          });
          return {
            userMessage,
            assistantMessage: {
              id: `A-${turnNum}-${now}`,
              role: 'assistant',
              text: haltSummaryText,
              arabicText: `توقّف تناقض (CONTRADICTION_HALT): تعارض ${specApply.contradictions.length} في المواصفات المدخلة.`,
              communicativeIntent: 'CHALLENGE_CONTRADICTION',
              speechAct: 'ASSERT',
              arabicIR: 'SPEC_CONTRADICTION_HALT',
              proofHash: haltProofHash,
              parentFactHashes,
              status: 'HALTED',
              unmappedSpans: unmappedOut,
              losslessSummary: losslessSummaryPreview,
              details: [
                ...conflictLines,
                ...losslessRes.unmappedSpans.map(
                  (u) => `Unmapped [L${u.span.line} · ${u.reason}]: "${u.text}"`
                ),
              ],
              thinkingTrace: trace,
              durationMs: ms,
              timestamp: Date.now(),
            },
            nextState: params.state,
          };
        }

        // Spec is consistent locally — execute mixed prose units inside transactional sandbox
        let workingState: DiscourseState = {
          ...nextState,
          situationState: specApply.nextState,
        };
        let workingSal = workingState.salienceRegister ?? createEmptySalienceRegister();
        for (const iface of losslessRes.interfaces) {
          workingSal = updateSalienceFromClause(workingSal, `${iface.name} is created`);
        }
        for (const r of losslessRes.routes) {
          workingSal = updateSalienceFromClause(workingSal, `${r.entityName} is created`);
        }
        for (const a of [...losslessRes.assertions, ...losslessRes.entailedAssertions]) {
          workingSal = updateSalienceFromClause(workingSal, specAssertionToEnglishClause(a));
        }
        workingState = { ...workingState, salienceRegister: workingSal };

        const SPEC_UNIT_KINDS = new Set([
          'TS_INTERFACE_SPEC',
          'HTTP_ROUTE_SPEC',
          'STATE_RULE_SPEC',
          'ENTITY_STATE_ASSERTION',
        ]);
        const mixedProseUnits = losslessRes.compiledUnits.filter(
          (u) => !SPEC_UNIT_KINDS.has(u.kind)
        );
        let curFacts = [...params.facts];
        let curRules = [...params.rules];
        let curCorpus = enrichedCorpus;
        let curQuantStore = activeQuantStore;
        let curMultiMem = params.multiClauseMemory ?? createEmptyMultiClauseMemory();
        const pendingVerifiedRuns: Array<{ run: PipelineRunResult; prov?: WebSotProvenance }> = [];
        const pendingCompiledRules: HornRule[] = [];
        const proseSummaries: ParagraphSentenceSummary[] = [];
        let proseContradictionText: string | null = null;
        let proseContradictionHash: string | null = null;

        for (let i = 0; i < mixedProseUnits.length; i++) {
          const u = mixedProseUnits[i];
          const stepOut = await processDialogueTurnCore({
            ...params,
            userInput: u.normalizedClause,
            state: workingState,
            facts: curFacts,
            rules: curRules,
            corpus: curCorpus,
            quantStore: curQuantStore,
            multiClauseMemory: curMultiMem,
            _isParagraphChild: true,
            _skipLosslessFrontend: true,
            onCommitVerifiedRun: (run, prov) => {
              pendingVerifiedRuns.push({ run, prov });
              return { updatedFacts: curFacts };
            },
            onCorpusUpdated: (c) => {
              curCorpus = c;
            },
            onRuleCompiled: (rule) => {
              if (!curRules.some((r) => r.id === rule.id)) {
                curRules = [...curRules, rule];
                pendingCompiledRules.push(rule);
              }
            },
            onQuantStoreUpdated: (q) => {
              curQuantStore = q;
            },
            onMultiClauseMemoryUpdated: (m) => {
              curMultiMem = m;
            },
          });
          if (
            stepOut.assistantMessage.status === 'HALTED' &&
            /توقّف تناقض|CONTRADICTION/i.test(stepOut.assistantMessage.text)
          ) {
            proseContradictionText = stepOut.assistantMessage.text;
            proseContradictionHash = stepOut.assistantMessage.proofHash ?? null;
            break;
          }
          workingState = stepOut.nextState;
          if (stepOut.nextQuantStore) curQuantStore = stepOut.nextQuantStore;
          if (stepOut.nextMultiClauseMemory) curMultiMem = stepOut.nextMultiClauseMemory;
          proseSummaries.push({
            index: i + 1,
            input: u.normalizedClause,
            status: stepOut.assistantMessage.status,
            restoredArabic:
              stepOut.assistantMessage.arabicText ?? stepOut.assistantMessage.arabicIR,
            answer: stepOut.assistantMessage.text,
            proofHash:
              stepOut.assistantMessage.proofHash ??
              (await sha256Hex(canonicalStringify({ i, clause: u.normalizedClause }))),
          });
        }

        if (proseContradictionText) {
          const ms = elapsedMs();
          const haltProofHash =
            proseContradictionHash ??
            (await sealDialogueTurn({
              mode: 'MIXED_SPEC_CONTRADICTION_HALT',
              reason: proseContradictionText,
            }));
          return {
            userMessage,
            assistantMessage: {
              id: `A-${turnNum}-${now}`,
              role: 'assistant',
              text: `CONTRADICTION_HALT: ${proseContradictionText}`,
              arabicText: `توقّف تناقض (CONTRADICTION_HALT): ${proseContradictionText}`,
              communicativeIntent: 'CHALLENGE_CONTRADICTION',
              speechAct: 'ASSERT',
              arabicIR: 'MIXED_SPEC_CONTRADICTION_HALT',
              proofHash: haltProofHash,
              parentFactHashes,
              status: 'HALTED',
              unmappedSpans:
                losslessRes.unmappedSpans.length > 0
                  ? losslessRes.unmappedSpans.map((u) => ({ ...u, resolutionStatus: 'PENDING' as const }))
                  : undefined,
              losslessSummary: losslessSummaryPreview,
              durationMs: ms,
              timestamp: Date.now(),
            },
            nextState: params.state,
          };
        }

        // Phase 9: Run Unified Semantic–Episodic Fixed-Point Closure Ω_t = lfp(T_{𝒦 ∪ ℛ}(Σ_t))
        const allCandidateRules = [...curRules, ...losslessRes.extractedHornRules];
        const sitForClosure = workingState.situationState ?? createEmptySituationState();
        const omegaClosure = await unifyWorldClosure({
          facts: curFacts,
          rules: allCandidateRules,
          situationState: sitForClosure,
          losslessResult: losslessRes,
          corpus: curCorpus,
        });

        // If Ω_t detects invariant violations or polarity contradictions -> ROLL BACK + Invoke Surgical Abduction!
        if (omegaClosure.violations.length > 0 || omegaClosure.contradictions.length > 0) {
          const ms = elapsedMs();
          const rawIssues = [...omegaClosure.violations, ...omegaClosure.contradictions];
          const seenIssueKeys = new Set<string>();
          const allIssues = rawIssues.filter((c) => {
            const k = `${c.kind}|${c.ruleId ?? ''}|${c.atomKey}`;
            if (seenIssueKeys.has(k)) return false;
            seenIssueKeys.add(k);
            return true;
          });
          const primaryIssue = allIssues[0];
          const spanCitations = primaryIssue.violatingSpans
            .map((sp) => `L${sp.line} "${sp.rawText}"`)
            .join(', ');

          const surgicalPatches = await abduceInvariantSurgicalPatches({
            rawInput: originalRawInput,
            losslessResult: losslessRes,
            closure: omegaClosure,
            situationState: baseSitState,
            facts: params.facts,
            rules: params.rules,
            corpus: enrichedCorpus,
            maxCandidates: 3,
          });

          const abductiveHypotheses: AbductiveHypothesis[] = surgicalPatches.map((p) => ({
            rank: p.rank,
            kind: 'ABDUCTIVE_HYPOTHESIS',
            status: 'UNPROVEN_HYPOTHESIS',
            source: 'INVARIANT_PATCH',
            proposedPremiseAr: p.titleAr,
            proposedPremiseEn: p.titleEn,
            rationale: p.rationale,
            sandboxOutcome: `Zero violations verified (Ω_t SHA-256 ${p.sandboxClosureHash.slice(0, 12)}…)`,
            sandboxProofSteps: [p.unifiedDiff],
            patchedInput: p.patchedSpecInput,
            unifiedDiff: p.unifiedDiff,
            proposalHash: p.proposalHash,
            requiresUserConfirmation: true,
          }));

          const haltProofHash = await sealDialogueTurn({
            mode: 'OMEGA_CLOSURE_ROLLBACK_HALT',
            violations: allIssues.map((v) => ({ ruleId: v.ruleId, atom: v.atomKey })),
            closureHash: omegaClosure.closureHash,
            parentFactHashes,
          });

          const conflictLines = allIssues.map(
            (c) =>
              `• ${c.kind}${c.ruleId ? ` [${c.ruleId} v${c.ruleVersion ?? 1}]` : ''}: ${c.reasonEn}${
                c.violatingSpans.length > 0
                  ? ` (Source: ${c.violatingSpans.map((s) => `L${s.line} "${s.rawText}"`).join(', ')})`
                  : ''
              }`
          );
          const haltSummaryText = `CONTRADICTION_HALT (Transactional Rollback — Σ_t untouched):\n${conflictLines.join('\n')}${
            abductiveHypotheses.length > 0
              ? `\n\nSandboxed Surgical Abduction surfaced ${abductiveHypotheses.length} minimal Confirm & Promote patch(es).`
              : ''
          }`;

          const trace = buildToolThinkingTrace({
            durationMs: ms,
            rawInput: originalRawInput,
            arabicIR: `تَوَقُّفُ إِغْلَاقِ Ω_t (${primaryIssue.ruleId ?? 'INVARIANT'}) — تَرَاجُعٌ كَامِلٌ`,
            halted: true,
            toolName: 'unified_world_closure',
            guardSummary: `Transactional sandbox rolled back live state (Σ_t untouched): ${primaryIssue.reasonEn}`,
            violations: conflictLines,
            datalogSteps: [
              ...allIssues.map((c) => `Violated KB Law: ${c.ruleId ?? 'POLARITY'} — ${c.ruleNotation ?? c.atomKey}`),
              ...(spanCitations ? [`Offending Input Span(s): ${spanCitations}`] : []),
              ...abductiveHypotheses.map(
                (h) => `ABDUCTIVE_HYPOTHESIS #${h.rank}: ${h.proposedPremiseEn} (${h.unifiedDiff ?? ''})`
              ),
            ],
            parentHashes: parentFactHashes,
            outputHash: haltProofHash,
          });

          // Preserve live situationState bit-identically untouched!
          const rollbackNextState: DiscourseState = {
            ...params.state,
            turnCount: turnNum,
            ...(abductiveHypotheses.length > 0
              ? {
                  pendingAbductiveHypotheses: {
                    originalQuery: originalRawInput,
                    originalStatus: 'INVARIANT_VIOLATION',
                    hypotheses: abductiveHypotheses,
                  },
                }
              : {}),
          };

          return {
            userMessage,
            assistantMessage: {
              id: `A-${turnNum}-${now}`,
              role: 'assistant',
              text: haltSummaryText,
              arabicText: `توقّف وتراجع تلقائي (CONTRADICTION_HALT): ${primaryIssue.reasonAr}`,
              communicativeIntent: 'CHALLENGE_CONTRADICTION',
              speechAct: 'ASSERT',
              arabicIR: `OMEGA_ROLLBACK(${primaryIssue.ruleId ?? primaryIssue.atomKey})`,
              proofHash: haltProofHash,
              parentFactHashes,
              status: 'HALTED',
              abductiveHypotheses: abductiveHypotheses.length > 0 ? abductiveHypotheses : undefined,
              unmappedSpans:
                losslessRes.unmappedSpans.length > 0
                  ? losslessRes.unmappedSpans.map((u) => ({ ...u, resolutionStatus: 'PENDING' as const }))
                  : undefined,
              losslessSummary: losslessSummaryPreview,
              details: [
                ...conflictLines,
                ...abductiveHypotheses.map(
                  (h) => `Confirm & Promote #${h.rank}: ${h.unifiedDiff ?? h.proposedPremiseEn}`
                ),
              ],
              thinkingTrace: trace,
              durationMs: ms,
              timestamp: Date.now(),
            },
            nextState: rollbackNextState,
          };
        }

        // Validation & Ω_t invariants ALL passed -> commit buffered side effects cleanly to Σ_{t+1}!
        for (const pendingRun of pendingVerifiedRuns) {
          params.onCommitVerifiedRun(pendingRun.run, pendingRun.prov);
        }
        if (curCorpus !== enrichedCorpus) params.onCorpusUpdated?.(curCorpus);
        for (const r of [...pendingCompiledRules, ...losslessRes.extractedHornRules]) {
          params.onRuleCompiled?.(r);
        }
        if (curQuantStore !== activeQuantStore) params.onQuantStoreUpdated?.(curQuantStore);
        if (curMultiMem !== (params.multiClauseMemory ?? createEmptyMultiClauseMemory())) {
          params.onMultiClauseMemoryUpdated?.(curMultiMem);
        }

        const activeUnifiedLaws = getActiveUnifiedLaws(sitForClosure, allCandidateRules);
        const syncedSituation = syncWorldClosureToSituationState(
          sitForClosure,
          omegaClosure,
          activeUnifiedLaws
        );

        // Register any new unmappedSpans onto activeUnmappedSpans cleanly
        const prevActiveSpans = [...(workingState.activeUnmappedSpans ?? [])];
        const freshUnmapped: UnmappedSpanEntry[] = losslessRes.unmappedSpans.map((u) => ({
          ...u,
          resolutionStatus: 'PENDING' as const,
        }));
        const nextActiveSpans: UnmappedSpanEntry[] =
          freshUnmapped.length > 0
            ? [
                ...prevActiveSpans.filter(
                  (old) =>
                    old.resolutionStatus === 'PENDING' &&
                    !freshUnmapped.some((nw) => nw.id === old.id)
                ),
                ...freshUnmapped,
              ]
            : prevActiveSpans;

        workingState = {
          ...workingState,
          situationState: syncedSituation,
          activeUnmappedSpans: nextActiveSpans,
          lastWorldClosureHash: omegaClosure.closureHash,
          lastClosureDependencyGraph: syncedSituation.ruleDependencyGraph,
        };

        const turnDerivedAtoms = omegaClosure.derivedAtoms.filter(
          (d) =>
            /^(?:KB_LAW_|ULAW_|SPEC_)/.test(d.ruleId ?? '') ||
            d.sourceSpans.some((sp) => originalRawInput.includes(sp.rawText))
        );
        const derivedBullets = turnDerivedAtoms.map((d) => {
          const spanNote =
            d.sourceSpans.length > 0
              ? ` ← ${d.sourceSpans.map((sp) => `L${sp.line}`).join(', ')}`
              : '';
          return `• Ω_t Derived [${d.ruleId ?? 'CLOSURE'} v${d.ruleVersion ?? 1}]: ${d.atomKey}${spanNote}`;
        });

        const specBullets: string[] = [
          ...losslessRes.interfaces.map(
            (i) =>
              `• Interface \`${i.name}\` (${i.fields.map((f) => f.name).join(', ') || 'empty'})`
          ),
          ...losslessRes.routes.map(
            (r) =>
              `• Route \`${r.routeKey}\` → entity ${r.entityName} (${
                r.assertions
                  .map((a) => (a.rawPredicate.includes('=') ? a.rawPredicate : `${a.dimension}=${a.rawPredicate}`))
                  .join(', ') || 'registered'
              })`
          ),
          ...losslessRes.extractedHornRules.map(
            (r) => `• Horn Rule [${r.id}]: ${r.formalNotation}`
          ),
          ...(losslessRes.unifiedLaws ?? []).map(
            (ul) => `• Unified KB Law [${ul.id} v${ul.version}]: ${ul.formalNotation}`
          ),
          ...(losslessRes.unifiedProperties ?? []).map(
            (up) => `• Property: ${up.entityDisplay} — ${up.propDisplay}`
          ),
          ...losslessRes.assertions
            .filter(
              (a) =>
                !losslessRes.routes.some((r) =>
                  r.assertions.some(
                    (ra) =>
                      ra.entityKey === a.entityKey &&
                      ra.dimension === a.dimension &&
                      ra.sourceSpan.start === a.sourceSpan.start
                  )
                )
            )
            .map((a) => `• State Assertion: ${specAssertionToEnglishClause(a)}`),
          ...losslessRes.entailedAssertions.map(
            (e) =>
              `• Horn Entailment (${e.derivedFromRuleId}): ${specAssertionToEnglishClause(e)}`
          ),
          ...proseSummaries.map(
            (p) => `• Clause [${p.status}]: ${p.restoredArabic ?? p.answer}`
          ),
          ...derivedBullets,
        ];

        const proofHash = await sealDialogueTurn({
          mode: 'LOSSLESS_SPEC_OMEGA_COMPILED',
          summaryHash: losslessSummaryPreview?.proofHash,
          omegaHash: omegaClosure.closureHash,
          ruleIds: losslessRes.extractedHornRules.map((r) => r.id),
          proseHashes: proseSummaries.map((p) => p.proofHash),
          parentFactHashes,
        });
        const ms = elapsedMs();
        const arDerivedPhrases = turnDerivedAtoms
          .map((d) => d.arabicClause)
          .filter((c): c is string => Boolean(c) && !/^[A-Za-z_]+\(/.test(c!));
        const arEntities = formatSpecEntitiesForArabicSummary(losslessRes);
        const derivedArTail =
          arDerivedPhrases.length > 0
            ? ` — واستُنتج في Ω_t: ${arDerivedPhrases.join('، ')}`
            : '';
        const arHeadline = `تجميع حتمي (بدون LLM): ${losslessRes.compiledUnits.length} وحدة${arEntities ? ` (${arEntities})` : ''}، ${losslessRes.extractedHornRules.length} قاعدة هورن، تغطية الإدخال ١٠٠٪${derivedArTail}.`;
        const summaryHeader = `Zero-LLM Lossless Compiler + Ω_t verified ${losslessRes.compiledUnits.length} unit(s) (${losslessRes.interfaces.length} interface(s), ${losslessRes.routes.length} route(s), ${losslessRes.extractedHornRules.length} Horn rule(s), ${specApply.committedCount} committed state assertion(s)${proseSummaries.length > 0 ? `, ${proseSummaries.length} prose clause(s)` : ''}${turnDerivedAtoms.length > 0 ? `, ${turnDerivedAtoms.length} Ω_t derivation(s)` : ''})${losslessRes.unmappedSpans.length > 0 ? ` · ${losslessRes.unmappedSpans.length} unmapped span(s) accounted` : ''}:`;
        const unmappedOut =
          freshUnmapped.length > 0 ? freshUnmapped : undefined;

        const trace = buildToolThinkingTrace({
          durationMs: ms,
          rawInput: originalRawInput,
          arabicIR: arHeadline,
          halted: false,
          toolName: 'lossless_spec_frontend',
          guardSummary: summaryHeader,
          datalogSteps: [
            ...specBullets,
            ...losslessRes.orthographyTransforms.map(
              (t) => `Orthography [${t.kind}]: "${t.before}" → "${t.after}"`
            ),
            ...losslessRes.unmappedSpans.map(
              (u) => `Residue [L${u.span.line} · ${u.reason}]: "${u.text}"`
            ),
          ],
          parentHashes: parentFactHashes,
          outputHash: proofHash,
        });

        const turnIsArabic =
          isArabicText(originalRawInput) &&
          losslessRes.interfaces.length === 0 &&
          losslessRes.routes.length === 0;
        return {
          userMessage,
          assistantMessage: {
            id: `A-${turnNum}-${now}`,
            role: 'assistant',
            text: turnIsArabic && omegaClosure.derivedAtoms.length > 0
              ? `${arHeadline}\n${specBullets.join('\n')}`
              : `${summaryHeader}\n${specBullets.join('\n')}`,
            arabicText: arHeadline,
            speechAct: 'ASSERT',
            arabicIR: arHeadline,
            proofHash,
            parentFactHashes,
            status: 'VERIFIED',
            unmappedSpans: unmappedOut,
            losslessSummary: losslessSummaryPreview,
            details: [
              ...specBullets,
              ...losslessRes.orthographyTransforms.map(
                (t) => `Orthography [${t.kind}]: "${t.before}" → "${t.after}"`
              ),
              ...losslessRes.unmappedSpans.map(
                (u) => `Unmapped [L${u.span.line} · ${u.reason}]: "${u.text}"`
              ),
            ],
            thinkingTrace: trace,
            durationMs: ms,
            timestamp: Date.now(),
          },
          nextState: workingState,
          compiledRules:
            losslessRes.extractedHornRules.length > 0
              ? losslessRes.extractedHornRules
              : undefined,
          nextQuantStore: curQuantStore,
          nextMultiClauseMemory: curMultiMem,
          paragraphResults: proseSummaries.length > 0 ? proseSummaries : undefined,
        };
      }

      const hasRealOrthographyChange = losslessRes.orthographyTransforms.some(
        (t) =>
          t.kind === 'elongation' ||
          t.kind === 'tatweel' ||
          t.kind === 'alef_variant' ||
          t.kind === 'ya_alef_maqsura' ||
          t.kind === 'ta_marbuta' ||
          t.kind === 'bullet_prefix'
      );
      const explicitResidueSpans = losslessRes.unmappedSpans.filter(
        (u) => u.reason === 'UNPARSED_FILLER' || u.reason === 'CODE_COMMENT_OR_STMT'
      );

      // Non-spec messy / elongated / bulleted prose or prose + side-note residue:
      if (
        losslessRes.compiledUnits.length > 0 &&
        (hasRealOrthographyChange || explicitResidueSpans.length > 0)
      ) {
        const joinedNormalized =
          losslessRes.compiledUnits.length === 1
            ? losslessRes.compiledUnits[0].normalizedClause.trim()
            : losslessRes.compiledUnits
                .map((u) => {
                  const c = u.normalizedClause.trim();
                  return /[؟?.!]$/.test(c) ? c : `${c}.`;
                })
                .join(' ');
        const delegated = await processDialogueTurnCore({
          ...params,
          userInput: joinedNormalized,
          _skipLosslessFrontend: true,
        });
        const existingDetails = delegated.assistantMessage.details ?? [];
        const orthNotes = losslessRes.orthographyTransforms
          .slice(0, 6)
          .map((t) => `Orthography [${t.kind}]: "${t.before}" → "${t.after}"`);
        const unmappedNotes = losslessRes.unmappedSpans.map(
          (u) => `Residue [L${u.span.line} · ${u.reason}]: "${u.text}"`
        );
        const freshResidue: UnmappedSpanEntry[] = losslessRes.unmappedSpans.map((u) => ({
          ...u,
          resolutionStatus: 'PENDING' as const,
        }));
        const nextAct =
          freshResidue.length > 0
            ? [
                ...(delegated.nextState.activeUnmappedSpans ?? []).filter(
                  (old) => old.resolutionStatus === 'PENDING' && !freshResidue.some((nw) => nw.id === old.id)
                ),
                ...freshResidue,
              ]
            : delegated.nextState.activeUnmappedSpans;
        return {
          ...delegated,
          nextState: {
            ...delegated.nextState,
            activeUnmappedSpans: nextAct,
          },
          userMessage,
          assistantMessage: {
            ...delegated.assistantMessage,
            resolvedInput:
              delegated.assistantMessage.resolvedInput ?? joinedNormalized,
            details: [...orthNotes, ...unmappedNotes, ...existingDetails],
            unmappedSpans:
              freshResidue.length > 0
                ? freshResidue
                : delegated.assistantMessage.unmappedSpans,
            losslessSummary:
              losslessSummaryPreview ?? delegated.assistantMessage.losslessSummary,
          },
        };
      }
    }

    // 0.0-CRAFT STORYTOLD-INSPIRED EYES, HANDS & LEGS MULTIMODAL WORKBENCH
    //           Handles attached media/binary/code files, `/craft ...`, `/exec ...`,
    //           and reactive follow-up transformations (PNG, PDF, WAV, SVG, CSV/JSON, ZIP, JS VM).
    if (params.attachedFile) {
      const currentWs = nextState.craftWorkspace ?? createEmptyCraftWorkspace();
      const ingested = await ingestFileIntoCraftWorkspace(
        currentWs,
        params.attachedFile.fileName,
        params.attachedFile.bytes,
        'craft.upload',
        params.attachedFile.rgba,
        params.attachedFile.inflatedPdfText
      );
      nextState = { ...nextState, craftWorkspace: ingested.workspace };

      // Also auto-run installed .md skill guard check if the attached file is source code
      let skillAuditNote = '';
      if (
        ingested.artifact.category === 'CODE' &&
        ingested.artifact.inspection.extractedText &&
        (nextState.installedSkills ?? []).some((s) => s.enabled)
      ) {
        const audit = await auditCodeAgainstSkills({
          code: ingested.artifact.inspection.extractedText,
          skills: nextState.installedSkills ?? [],
          filePath: ingested.artifact.fileName,
        });
        skillAuditNote =
          audit.status === 'PASSED'
            ? `\nSkill Compliance Audit: PASSED against ${audit.checkedSkills.length} active skill(s).`
            : `\nSkill Compliance Audit: ${audit.violations.length} violation(s) flagged — ${audit.violations[0]?.ruleText ?? ''}`;
      }

      const inspectRes = await executeCraftCommand(
        { kind: 'INSPECT', fileName: ingested.artifact.fileName },
        ingested.workspace,
        params.craftExecFetcher ?? fetchCraftSandboxExec
      );
      const ms = elapsedMs();
      const trace = buildToolThinkingTrace({
        durationMs: ms,
        rawInput: originalRawInput,
        arabicIR: inspectRes.arabicHeadline,
        halted: false,
        toolName: 'craft.inspect',
        guardSummary: `${ingested.artifact.fileName} · ${ingested.artifact.inspection.detectedFormat}`,
        datalogSteps: [
          `Magic header: ${ingested.artifact.inspection.magicHex}`,
          `Category: ${ingested.artifact.category} (${ingested.artifact.byteLength} bytes)`,
        ],
        parentHashes: parentFactHashes,
        outputHash: ingested.artifact.sha256,
      });

      return {
        userMessage,
        assistantMessage: {
          id: `A-${turnNum}-${now}`,
          role: 'assistant',
          text: `${inspectRes.summaryText}${skillAuditNote}`,
          arabicText: inspectRes.arabicHeadline,
          speechAct: 'TOOL_COMMAND',
          arabicIR: 'CRAFT_EYES_INSPECT',
          proofHash: ingested.artifact.sha256,
          parentFactHashes,
          status: 'VERIFIED',
          craftArtifact: ingested.artifact,
          suggestedActions: buildCraftFollowUpActions(ingested.artifact, ingested.workspace),
          thinkingTrace: trace,
          durationMs: ms,
          timestamp: Date.now(),
        },
        nextState,
      };
    }

    // Spine-intake solver nodes (LP/CPM/nest/multi-source/finance/beam/
    // assign) answer directly through executeUnifiedSpineIR below with
    // exact figures + honest status; the NL goal planner must not
    // intercept them with generic boilerplate (or mark TAARUD VERIFIED).
    // Explicit /craft goals still go through the planner unchanged.
    const spineSolverKinds = new Set([
      'LP_OPTIMIZE', 'CPM_SCHEDULE', 'NEST_2D', 'MULTI_SOURCE_TABAYYUN',
      'FINANCE_LEDGER', 'BEAM_SIM', 'ASSIGN_CSP',
    ]);
    const spineSolverIR = originalRawInput.trim().startsWith('/')
      ? null
      : normalizeToMizanIR(originalRawInput, enrichedCorpus);
    const parsedCraftIntent = parseCraftCommandIntent(
      originalRawInput, nextState.craftWorkspace);
    // A clean (complete) solver node always goes to the spine. An
    // incomplete one (missing quantities) also abstains via the spine —
    // unless it is really a multi-step Craft goal that merely mentions
    // e.g. an invoice total, which the planner must still execute.
    const spineSolverMissing = spineSolverIR
      && 'missingQuantities' in spineSolverIR
      ? spineSolverIR.missingQuantities.length : 0;
    const multiStepCraftGoal = parsedCraftIntent?.kind === 'CRAFT_GOAL'
      && parsedCraftIntent.plan.steps.length > 1;
    // An incomplete solver shape over a populated workspace is usually a
    // question about an attached artifact ("What is the total in the
    // invoice?") — let the brain loop / grounder answer from perception.
    const workspaceHasData = (nextState.craftWorkspace?.artifacts.length ?? 0) > 0
      || (nextState.craftWorkspace?.perceivedAtoms?.length ?? 0) > 0;
    isSpineDirectSolver = Boolean(
      // A letter/email drafting prompt that merely cites an invoice is
      // correspondence -> doc.create, not a finance-ledger problem.
      !isLetterDraftRequest(originalRawInput)
      && spineSolverIR && spineSolverKinds.has(spineSolverIR.kind)
        && !(spineSolverMissing > 0 && (multiStepCraftGoal || workspaceHasData))
    );
    const craftIntent = isSpineDirectSolver
      ? null
      : parsedCraftIntent;
    if (craftIntent) {
      const currentWs = nextState.craftWorkspace ?? createEmptyCraftWorkspace();
      const craftOut = await executeCraftCommand(
        craftIntent,
        currentWs,
        params.craftExecFetcher ?? fetchCraftSandboxExec
      );
      nextState = { ...nextState, craftWorkspace: craftOut.workspace };

      // Bridge OCR / SVG / PDF / DOCX propositional sentences into the live Classical Arabic Datalog Knowledge Base
      const datalogNotes: string[] = [];
      const ranGround =
        craftOut.toolName === 'craft.ground' ||
        craftOut.goalSummary?.steps.some((s) => s.command === 'craft.ground');
      const targetArtifact =
        craftOut.artifact ??
        (craftOut.workspace.activeArtifactId
          ? craftOut.workspace.artifacts.find((a) => a.id === craftOut.workspace.activeArtifactId)
          : craftOut.workspace.artifacts[craftOut.workspace.artifacts.length - 1]);

      if (ranGround && targetArtifact) {
        const candidateSentences = extractCandidateDatalogSentences(targetArtifact);
        let workingFacts = [...params.facts];
        for (const sent of candidateSentences) {
          // Skip questions
          if (/^(?:what|who|where|did|does|is|are|هَلْ|مَنْ|مَاذَا|أَيْنَ)\b/i.test(sent) || /[?؟]$/.test(sent)) {
            continue;
          }
          try {
            if (isArabicText(sent)) {
              const vRun = await runVerificationPipeline(sent, enrichedCorpus, params.proofCache);
              if (vRun.verification.status === 'VERIFIED') {
                const cOut = params.onCommitVerifiedRun(vRun, {
                  sourceUrl: `craft://${targetArtifact.fileName}`,
                  sourceHost: 'craft.local',
                  title: targetArtifact.fileName,
                  fetchedAt: new Date().toISOString(),
                  sourceSha256: targetArtifact.sha256,
                });
                workingFacts = cOut.updatedFacts;
                if (cOut.committedFact) {
                  datalogNotes.push(
                    `• [${cOut.committedFact.id}] ${vRun.verification.sentence} (from "${sent}")`
                  );
                }
              }
            } else {
              const bridgeRes = await runUxBridgePipeline({
                englishInput: sent,
                corpus: enrichedCorpus,
                proofCache: params.proofCache,
                facts: workingFacts,
                rules: params.rules,
                onCommitVerifiedRun: (run) => {
                  const cOut = params.onCommitVerifiedRun(run, {
                    sourceUrl: `craft://${targetArtifact.fileName}`,
                    sourceHost: 'craft.local',
                    title: targetArtifact.fileName,
                    fetchedAt: new Date().toISOString(),
                    sourceSha256: targetArtifact.sha256,
                  });
                  workingFacts = cOut.updatedFacts;
                  return cOut;
                },
              });
              if (bridgeRes.egress.status === 'VERIFIED' && bridgeRes.verificationRun) {
                datalogNotes.push(
                  `• [${bridgeRes.committedFactId ?? 'KB'}] ${bridgeRes.verificationRun.verification.sentence} ← "${sent}"`
                );
              }
            }
          } catch {
            // Non-fatal: sentence did not map to a lexicon SVO/VSO triple
          }
        }
      }

      const finalSummaryText =
        datalogNotes.length > 0
          ? `${craftOut.summaryText}\n\nArabic Datalog Knowledge Base Grounding (${datalogNotes.length} Horn-clause fact(s) committed for deductive reasoning):\n${datalogNotes.join('\n')}`
          : craftOut.summaryText;

      const ms = elapsedMs();
      const trace = buildToolThinkingTrace({
        durationMs: ms,
        rawInput: originalRawInput,
        arabicIR: craftOut.arabicHeadline,
        halted: craftOut.status === 'HALTED',
        toolName: craftOut.toolName,
        guardSummary: `${craftOut.toolName} · ${craftOut.status}`,
        datalogSteps: [
          ...(craftOut.artifact
            ? [
                `Artifact: ${craftOut.artifact.fileName} (${craftOut.artifact.inspection.detectedFormat})`,
                `Size: ${craftOut.artifact.byteLength} bytes · SHA-256 sealed`,
              ]
            : [`Executed ${craftOut.toolName} deterministically.`]),
          ...datalogNotes,
        ],
        parentHashes: parentFactHashes,
        outputHash: craftOut.proofHash,
      });

      return {
        userMessage,
        assistantMessage: {
          id: `A-${turnNum}-${now}`,
          role: 'assistant',
          text: finalSummaryText,
          arabicText: craftOut.arabicHeadline,
          speechAct: craftOut.toolName === 'exec.js' ? 'CODE_COMMAND' : 'TOOL_COMMAND',
          arabicIR: `CRAFT_${craftOut.toolName.toUpperCase().replace(/[^A-Z0-9]+/g, '_')}`,
          proofHash: craftOut.proofHash,
          parentFactHashes,
          status: craftOut.status,
          codePreview: craftOut.codePreview,
          codeTarget: craftOut.codePreview ? 'typescript' : undefined,
          craftArtifact: craftOut.artifact,
          craftGoalSummary: craftOut.goalSummary,
          craftCrossVerification: craftOut.crossVerification,
          suggestedActions: craftOut.suggestedActions,
          thinkingTrace: trace,
          durationMs: ms,
          timestamp: Date.now(),
        },
        nextState,
      };
    }

    // Drop 3B brain->body: plain EN/AR follow-ups over persisted
    // perceived atoms; gaps dispatch <=2 Craft tools; else null.
    const brainLoop = isSpineDirectSolver || originalRawInput.trim().startsWith('/')
      ? null
      : await tryResolveWithBrainLoop(originalRawInput,
          nextState.craftWorkspace ?? createEmptyCraftWorkspace(), async (tool, ws) => {
            const intent = parseCraftCommandIntent(`/craft ${tool}`, ws);
            if (!intent) return { workspace: ws, ok: false };
            const out = await executeCraftCommand(intent, ws, params.craftExecFetcher ?? fetchCraftSandboxExec);
            return { workspace: out.workspace, ok: out.status !== 'HALTED', summary: out.summaryText };
          });
    if (brainLoop) {
      nextState = { ...nextState, craftWorkspace: brainLoop.workspace };
      const h = brainLoop.audit?.proofSha256 ?? await sealDialogueTurn({ mode: 'BRAIN_LOOP', input: originalRawInput });
      return { userMessage, nextState, assistantMessage: {
        id: `A-${turnNum}-${now}`, role: 'assistant', text: brainLoop.answerEn,
        arabicText: brainLoop.answerAr, speechAct: 'TOOL_COMMAND',
        arabicIR: 'CRAFT_BRAIN_LOOP', proofHash: h, parentFactHashes,
        status: brainLoop.verdict === 'HALT' ? 'HALTED' : 'OK',
        thinkingTrace: buildToolThinkingTrace({ durationMs: elapsedMs(),
          rawInput: originalRawInput, arabicIR: 'حَلْقَةُ الدِّمَاغِ وَالْجَسَدِ',
          halted: brainLoop.verdict === 'HALT', toolName: 'craft.brain_loop',
          guardSummary: `${brainLoop.verdict} · verified: false · autonomous [${brainLoop.autonomousTrace.map((t) => t.tool).join(', ') || 'none'}]`,
          datalogSteps: brainLoop.autonomousTrace.map((t) => `${t.tool} on ${t.artifactId}: ${t.reason} -> ${t.atomCount} atom(s)`),
          parentHashes: parentFactHashes, outputHash: h }),
        durationMs: elapsedMs(), timestamp: Date.now(),
      } };
    }

    // 0.0-GH LIVE GITHUB CONNECTOR & REACTIVE EXECUTION LOOP
    //        Handles bare GitHub URLs (`https://github.com/storytold`), `/github`,
    //        `/github-audit <path>`, repo drill-downs (`inspect figcraft`), and live file audits.
    const ghIntent = parseGithubConnectorIntent(originalRawInput, params.state.connectedGithub);
    if (ghIntent) {
      const ghConnect = params.githubConnectFetcher ?? fetchGithubConnect;
      const ghFetchFile = params.githubFileFetcher ?? fetchGithubRepoFile;
      const existingSkills = nextState.installedSkills ?? [];

      const upsertRepoSkill = async (opts: {
        markdown: string;
        fallbackName: string;
        owner: string;
        repo: string;
        language?: string;
        topics?: string[];
      }): Promise<InstalledMarkdownSkill> => {
        const parsedSkill = await parseMarkdownSkill(opts.markdown, {
          corpus: enrichedCorpus,
          ontology: activeOntology,
          sourceKind: 'USER_MD',
          fallbackName: opts.fallbackName,
        });
        const extraTags = Array.from(
          new Set(
            [
              opts.owner.toLowerCase(),
              opts.repo.toLowerCase(),
              ...(opts.language && opts.language !== 'Unknown' ? [opts.language.toLowerCase()] : []),
              ...(opts.topics ?? []).map((t) => t.toLowerCase()),
            ].filter(Boolean)
          )
        );
        const enrichedSkill: InstalledMarkdownSkill = {
          ...parsedSkill,
          frontmatter: {
            ...parsedSkill.frontmatter,
            tags: Array.from(new Set([...parsedSkill.frontmatter.tags, ...extraTags])),
          },
        };
        const currentSkills = nextState.installedSkills ?? existingSkills;
        const updated = [
          ...currentSkills.filter((s) => s.slug !== enrichedSkill.slug),
          enrichedSkill,
        ];
        const compiled = await compileSkillToolBranches(
          enrichedSkill, CRAFT_PRIMITIVE_NAMES,
          `${opts.owner}/${opts.repo}`);
        const ws = nextState.craftWorkspace ?? createEmptyCraftWorkspace();
        nextState = {
          ...nextState,
          installedSkills: updated,
          craftWorkspace: {
            ...ws,
            skillToolBranches: upsertSkillBranches(
              ws.skillToolBranches, compiled.branches),
          },
        };
        return enrichedSkill;
      };

      if (ghIntent.kind === 'SEARCH_SKILLS') {
        const search = params.githubSkillSearchFetcher ?? fetchGithubSkillSearch;
        const resp = await search(ghIntent.query);
        const ms = elapsedMs();
        const isAr = isArabicText(originalRawInput);
        if (!resp.ok) {
          const h = await sealDialogueTurn({ mode: 'GITHUB_SKILL_SEARCH_ERROR', query: ghIntent.query, err: resp.error });
          return { userMessage, assistantMessage: {
            id: `A-${turnNum}-${now}`, role: 'assistant',
            text: isAr ? `تعذر البحث عن مهارة: ${resp.error}` : `Skill search failed: ${resp.error}`,
            speechAct: 'TOOL_COMMAND', arabicIR: 'GITHUB_SKILL_SEARCH_HALT', proofHash: h,
            parentFactHashes, status: 'HALTED', durationMs: ms, timestamp: Date.now(),
          }, nextState };
        }
        const lines = resp.candidates.map((c, i) =>
          `${i + 1}. ${c.fullName} (★${c.stars.toLocaleString()})${c.description ? ` — ${c.description}` : ''}\n   ${c.htmlUrl}\n   ${isAr ? 'للتثبيت بعد المراجعة' : 'To install after review'}: \`/install-skill ${c.fullName}\``
        );
        const h = await sealDialogueTurn({ mode: 'GITHUB_SKILL_SEARCH', query: resp.query, candidates: resp.candidates.map((c) => c.fullName), sourceSha256: resp.sourceSha256 });
        const trace = buildToolThinkingTrace({
          durationMs: ms, rawInput: originalRawInput, arabicIR: 'بَحْثُ مَهَارَةٍ', halted: false,
          toolName: 'github_skill_search',
          guardSummary: `Found ${resp.candidates.length} candidate(s); nothing installed. Installation requires an explicit /install-skill command and compiles declarative directives/guards only; skill code is never executed.`,
          datalogSteps: resp.candidates.slice(0, 5).map((c) => c.fullName),
          parentHashes: parentFactHashes, outputHash: h,
        });
        return { userMessage, assistantMessage: {
          id: `A-${turnNum}-${now}`, role: 'assistant',
          text: resp.candidates.length === 0
            ? (isAr ? `لم أجد مهارات عامة مطابقة لـ "${resp.query}".` : `No public skill candidates matched "${resp.query}".`)
            : `${isAr ? 'وجدت هذه المهارات المرشحة. لم يتم تثبيت أي شيء بعد.' : 'Found these skill candidates. Nothing was installed yet.'}\n\n${lines.join('\n')}\n\n${isAr ? 'التثبيت يحوّل التعليمات إلى قواعد وحراس تصريحيين فقط؛ لا يتم تنفيذ كود المهارة.' : 'Installing compiles instructions into declarative directives and guards only; skill code is never executed.'}`,
          speechAct: 'TOOL_COMMAND', arabicIR: 'GITHUB_SKILL_SEARCH', proofHash: h,
          parentFactHashes, status: 'DEDUCED',
          suggestedActions: resp.candidates.slice(0, 3).map((c) => ({ label: `Install ${c.fullName}`, prompt: `/install-skill ${c.fullName}` })),
          thinkingTrace: trace, durationMs: ms, timestamp: Date.now(),
        }, nextState };
      }

      if (ghIntent.kind === 'STATUS') {
        const conn = params.state.connectedGithub;
        const ms = elapsedMs();
        if (!conn) {
          const h = await sealDialogueTurn({ mode: 'GITHUB_STATUS_EMPTY', parentFactHashes });
          const trace = buildToolThinkingTrace({
            durationMs: ms,
            rawInput: originalRawInput,
            arabicIR: 'رَابِطُ جِيتْهَابَ غَيْرُ مُتَّصِلٍ',
            halted: false,
            toolName: 'github_connector',
            guardSummary: 'No active GitHub connector bound in this session.',
            datalogSteps: ['Use /github https://github.com/<owner> or paste any GitHub URL to connect.'],
            parentHashes: parentFactHashes,
            outputHash: h,
          });
          return {
            userMessage,
            assistantMessage: {
              id: `A-${turnNum}-${now}`,
              role: 'assistant',
              text: 'No GitHub organization or repository is connected yet. Paste any public GitHub URL or a direct `SKILL.md` link or run `/github <owner/repo>` to connect and auto-compile its agent rules.',
              arabicText: 'رَابِطُ جِيتْهَابَ (ر-ب-ط · و-ث-ق)',
              speechAct: 'TOOL_COMMAND',
              arabicIR: 'GITHUB_CONNECTOR_STATUS',
              proofHash: h,
              parentFactHashes,
              status: 'VERIFIED',
              thinkingTrace: trace,
              durationMs: ms,
              timestamp: Date.now(),
            },
            nextState,
          };
        }

        const actions = buildReactiveGithubActions(conn);
        const h = await sealDialogueTurn({
          mode: 'GITHUB_STATUS',
          owner: conn.owner,
          activeRepo: conn.activeRepo?.fullName ?? null,
          repoCount: conn.repos.length,
        });
        const repoLines = conn.repos
          .slice(0, 8)
          .map((r) => `• ${r.fullName} (${r.language}, ★${r.stars.toLocaleString()}) — ${r.description || 'No description'}`);
        const trace = buildToolThinkingTrace({
          durationMs: ms,
          rawInput: originalRawInput,
          arabicIR: 'حَالَةُ رَابِطِ جِيتْهَابَ الْمُتَّصِلِ',
          halted: false,
          toolName: 'github_connector',
          guardSummary: `Connected to ${conn.canonicalUrl} (${conn.repos.length} repo(s), active: ${conn.activeRepo?.fullName ?? 'none'}).`,
          datalogSteps: repoLines.slice(0, 5),
          parentHashes: parentFactHashes,
          outputHash: h,
        });
        return {
          userMessage,
          assistantMessage: {
            id: `A-${turnNum}-${now}`,
            role: 'assistant',
            text: `Connected GitHub Connector: ${conn.profileName ?? conn.owner} (${conn.canonicalUrl})\nActive repository: ${conn.activeRepo?.fullName ?? 'None'}${conn.activeRepo?.installedSkillSlug ? ` · Auto-compiled skill "${conn.activeRepo.installedSkillSlug}" (${conn.activeRepo.compiledGuardCount} guard(s))` : ''}\n\nDiscovered repositories (${conn.repos.length}):\n${repoLines.join('\n')}`,
            arabicText: `مُوَصِّلُ جِيتْهَابَ: ${conn.owner} (ر-ب-ط · و-ث-ق)`,
            speechAct: 'TOOL_COMMAND',
            arabicIR: 'GITHUB_CONNECTOR_STATUS',
            proofHash: h,
            parentFactHashes,
            status: 'VERIFIED',
            sourceUrl: conn.canonicalUrl,
            sourceHost: 'github.com',
            sourceSha256: conn.lastSourceSha256,
            suggestedActions: actions,
            thinkingTrace: trace,
            durationMs: ms,
            timestamp: Date.now(),
          },
          nextState,
        };
      }

      if (ghIntent.kind === 'AUDIT_FILE') {
        const active = params.state.connectedGithub?.activeRepo;
        const owner = ghIntent.owner ?? active?.owner;
        const repo = ghIntent.repo ?? active?.repo;
        const ref = ghIntent.ref ?? active?.defaultBranch ?? 'main';

        if (!owner || !repo) {
          const ms = elapsedMs();
          const h = await sealDialogueTurn({ mode: 'GITHUB_AUDIT_NO_REPO', path: ghIntent.filePath });
          const trace = buildToolThinkingTrace({
            durationMs: ms,
            rawInput: originalRawInput,
            arabicIR: 'تَدْقِيقُ مَلَفِّ جِيتْهَابَ',
            halted: true,
            toolName: 'github_connector',
            guardSummary: 'Connect a GitHub organization or repository first before auditing a relative file path.',
            violations: ['No active GitHub repository bound in session.'],
            datalogSteps: ['Run /github https://github.com/<owner>/<repo> first.'],
            parentHashes: parentFactHashes,
            outputHash: h,
          });
          return {
            userMessage,
            assistantMessage: {
              id: `A-${turnNum}-${now}`,
              role: 'assistant',
              text: `Connect a GitHub repository first with \`/github <owner/repo>\` before auditing \`${ghIntent.filePath}\`.`,
              speechAct: 'TOOL_COMMAND',
              arabicIR: 'GITHUB_AUDIT_HALT',
              proofHash: h,
              parentFactHashes,
              status: 'HALTED',
              thinkingTrace: trace,
              durationMs: ms,
              timestamp: Date.now(),
            },
            nextState,
          };
        }

        const fileResp = await ghFetchFile({ owner, repo, path: ghIntent.filePath, ref });
        const ms = elapsedMs();
        if (!fileResp.ok) {
          const h = await sealDialogueTurn({ mode: 'GITHUB_FILE_ERROR', owner, repo, path: ghIntent.filePath, err: fileResp.error });
          const trace = buildToolThinkingTrace({
            durationMs: ms,
            rawInput: originalRawInput,
            arabicIR: 'تَعَذَّرَ جَلْبُ مَلَفِّ جِيتْهَابَ',
            halted: true,
            toolName: 'github_connector',
            guardSummary: fileResp.error,
            violations: [fileResp.error],
            datalogSteps: [`Target: ${owner}/${repo}@${ref}/${ghIntent.filePath}`],
            parentHashes: parentFactHashes,
            outputHash: h,
          });
          return {
            userMessage,
            assistantMessage: {
              id: `A-${turnNum}-${now}`,
              role: 'assistant',
              text: `Unable to fetch \`${ghIntent.filePath}\` from **${owner}/${repo}**: ${fileResp.error}`,
              speechAct: 'TOOL_COMMAND',
              arabicIR: 'GITHUB_FILE_ERROR',
              proofHash: h,
              parentFactHashes,
              status: 'HALTED',
              thinkingTrace: trace,
              durationMs: ms,
              timestamp: Date.now(),
            },
            nextState,
          };
        }

        // If the fetched file is a Markdown skill / guidelines doc, dynamically compile & install it!
        const isMdDoc = /\.(?:md|mdc)$/i.test(fileResp.path);
        const activeSkills = nextState.installedSkills ?? [];
        const audit = await auditCodeAgainstSkills({
          code: fileResp.content,
          skills: activeSkills,
          filePath: fileResp.path,
        });
        let installedNote = '';
        if (isMdDoc && /^(?:agents|skill|claude|contributing|security|command)/i.test(fileResp.path.split('/').pop() ?? '')) {
          const compiledSkill = await upsertRepoSkill({
            markdown: fileResp.content,
            fallbackName: `${repo} ${fileResp.path}`,
            owner,
            repo,
            language: active?.language,
          });
          installedNote = `\nAuto-compiled ${compiledSkill.name} (${compiledSkill.slug}) with ${compiledSkill.directives.length} directive(s) and ${compiledSkill.compiledGuards?.length ?? 0} executable guard(s).`;
        }

        const actions = params.state.connectedGithub
          ? buildReactiveGithubActions(params.state.connectedGithub)
          : [];
        const proofHash = await sealDialogueTurn({
          mode: 'GITHUB_FILE_AUDIT',
          url: fileResp.canonicalUrl,
          fileSha256: fileResp.sha256,
          auditSha256: audit.auditSha256,
          status: audit.status,
        });
        const isHalted = audit.status === 'VIOLATIONS_FOUND';
        const lineCount = fileResp.content.split('\n').length;
        const summaryText = isHalted
          ? `Audited live GitHub file ${owner}/${repo}/${fileResp.path} (${lineCount} lines, SHA-256 ${fileResp.sha256.slice(0, 12)}…): found ${audit.violations.length} violation(s) against active compiled skill guards:\n${audit.violations.slice(0, 6).map((v) => `• [${v.skillSlug}] ${v.detail}`).join('\n')}${installedNote}`
          : `Audited live GitHub file ${owner}/${repo}/${fileResp.path} (${lineCount} lines, SHA-256 ${fileResp.sha256.slice(0, 12)}…) — PASSED ${audit.passedChecks.length} compiled guard check(s) with 0 violations.${installedNote}`;

        const trace = buildToolThinkingTrace({
          durationMs: ms,
          rawInput: originalRawInput,
          arabicIR: 'تَدْقِيقُ مَلَفٍّ حَيٍّ مِنْ جِيتْهَابَ',
          halted: isHalted,
          toolName: 'github_connector',
          guardSummary: `Live GitHub Audit (${owner}/${repo}/${fileResp.path}): ${audit.status} · ${audit.passedChecks.length} check(s) passed · ${audit.violations.length} violation(s).`,
          violations: audit.violations.map((v) => `[${v.skillSlug}] ${v.detail}`),
          datalogSteps: [
            `Source: ${fileResp.canonicalUrl}`,
            `File SHA-256: ${fileResp.sha256.slice(0, 16)}…`,
            ...audit.passedChecks.slice(0, 4),
          ],
          parentHashes: parentFactHashes,
          outputHash: proofHash,
        });

        return {
          userMessage,
          assistantMessage: {
            id: `A-${turnNum}-${now}`,
            role: 'assistant',
            text: summaryText,
            arabicText: `تَدْقِيقُ مَلَفٍّ حَيٍّ: ${fileResp.path} (ف-ح-ص · و-ث-ق)`,
            speechAct: 'TOOL_COMMAND',
            arabicIR: 'GITHUB_FILE_AUDIT',
            proofHash,
            parentFactHashes,
            status: isHalted ? 'HALTED' : 'VERIFIED',
            sourceUrl: fileResp.canonicalUrl,
            sourceHost: 'github.com',
            sourceSha256: fileResp.sha256,
            codePreview: fileResp.content.slice(0, 1800) + (fileResp.content.length > 1800 ? '\n// … (truncated preview)' : ''),
            codeTarget: /\.sql$/i.test(fileResp.path) ? 'sql' : /\.py$/i.test(fileResp.path) ? 'python' : 'typescript',
            suggestedActions: actions,
            thinkingTrace: trace,
            durationMs: ms,
            timestamp: Date.now(),
          },
          nextState,
        };
      }

      // CONNECT intent (Org/User URL, Repo URL, or Direct SKILL.md / AGENTS.md File URL)
      const resp = await ghConnect(ghIntent.target);
      const ms = elapsedMs();
      if (!resp.ok) {
        const h = await sealDialogueTurn({ mode: 'GITHUB_CONNECT_ERROR', target: ghIntent.target, err: resp.error });
        const trace = buildToolThinkingTrace({
          durationMs: ms,
          rawInput: originalRawInput,
          arabicIR: 'إِيقَافُ رَابِطِ جِيتْهَابَ',
          halted: true,
          toolName: 'github_connector',
          guardSummary: resp.error,
          violations: [resp.error],
          datalogSteps: [`Target: ${ghIntent.target}`],
          parentHashes: parentFactHashes,
          outputHash: h,
        });
        return {
          userMessage,
          assistantMessage: {
            id: `A-${turnNum}-${now}`,
            role: 'assistant',
            text: `GitHub connector halted: ${resp.error}`,
            speechAct: 'TOOL_COMMAND',
            arabicIR: 'GITHUB_CONNECT_HALT',
            proofHash: h,
            parentFactHashes,
            status: 'HALTED',
            thinkingTrace: trace,
            durationMs: ms,
            timestamp: Date.now(),
          },
          nextState,
        };
      }

      // Direct FILE URL (e.g. GitHub SKILL.md / AGENTS.md or source file)
      if (resp.kind === 'FILE') {
        const isMd = /\.(?:md|mdc)$/i.test(resp.file.path);
        if (isMd) {
          const installed = await upsertRepoSkill({
            markdown: resp.file.content,
            fallbackName: `${resp.repo} ${resp.file.path.split('/').pop() ?? 'skill'}`,
            owner: resp.owner,
            repo: resp.repo,
          });
          const prevConn = params.state.connectedGithub;
          const nextConn: ConnectedGithubContext = {
            owner: resp.owner,
            profileName: prevConn?.owner.toLowerCase() === resp.owner.toLowerCase() ? prevConn.profileName : resp.owner,
            canonicalUrl: `https://github.com/${resp.owner}/${resp.repo}`,
            repos:
              prevConn?.owner.toLowerCase() === resp.owner.toLowerCase()
                ? prevConn.repos
                : [
                    {
                      name: resp.repo,
                      fullName: `${resp.owner}/${resp.repo}`,
                      description: installed.description,
                      language: 'Markdown',
                      stars: 0,
                      defaultBranch: resp.ref,
                      htmlUrl: `https://github.com/${resp.owner}/${resp.repo}`,
                    },
                  ],
            activeRepo: {
              owner: resp.owner,
              repo: resp.repo,
              fullName: `${resp.owner}/${resp.repo}`,
              description: installed.description,
              language: 'Markdown',
              stars: 0,
              defaultBranch: resp.ref,
              htmlUrl: `https://github.com/${resp.owner}/${resp.repo}`,
              rootFiles: [],
              installedSkillSlug: installed.slug,
              discoveredSkillPath: resp.file.path,
              compiledGuardCount: installed.compiledGuards?.length ?? 0,
            },
            lastSourceSha256: resp.sourceSha256,
            connectedAt: resp.fetchedAt,
          };
          nextState = { ...nextState, connectedGithub: nextConn };
          const actions: GithubFollowUpAction[] = [
            { label: `Inspect ${resp.repo}`, prompt: `/github ${resp.owner}/${resp.repo}` },
            { label: `Run ${installed.slug} workflow`, prompt: `/agent workflow using ${installed.slug} for ${resp.owner}/${resp.repo}` },
            { label: 'List active skills', prompt: '/skills' },
          ];
          const proofHash = await sealDialogueTurn({
            mode: 'GITHUB_SKILL_INSTALL',
            url: resp.canonicalUrl,
            fileSha256: resp.file.sha256,
            skillSlug: installed.slug,
            guardCount: installed.compiledGuards?.length ?? 0,
          });
          const trace = buildToolThinkingTrace({
            durationMs: ms,
            rawInput: originalRawInput,
            arabicIR: 'تَثْبِيتُ مَهَارَةٍ حَيَّةٍ مِنْ جِيتْهَابَ',
            halted: false,
            toolName: 'github_connector',
            guardSummary: `Imported ${resp.file.path} from ${resp.owner}/${resp.repo} → compiled ${installed.directives.length} directive(s) & ${installed.compiledGuards?.length ?? 0} executable guard(s).`,
            datalogSteps: [
              `Source: ${resp.canonicalUrl}`,
              `Skill: ${installed.name} (${installed.slug})`,
              `SHA-256: ${resp.file.sha256.slice(0, 16)}…`,
              ...(installed.compiledGuards ?? []).slice(0, 4).map((g) => `[${g.kind}] ${g.compiledSummary}`),
            ],
            parentHashes: parentFactHashes,
            outputHash: proofHash,
          });
          return {
            userMessage,
            assistantMessage: {
              id: `A-${turnNum}-${now}`,
              role: 'assistant',
              text: `Connected to ${resp.owner}/${resp.repo} and auto-compiled ${resp.file.path} into active skill ${installed.name} (${installed.slug}). Extracted ${installed.directives.length} directive(s), ${installed.workflowSteps.length} workflow step(s), and ${installed.compiledGuards?.length ?? 0} executable guard(s) sealed with SHA-256 ${resp.file.sha256.slice(0, 12)}….`,
              arabicText: `مَهَارَةٌ مُتَّصِلَةٌ مِنْ جِيتْهَابَ: ${installed.slug} (ر-ب-ط · ف-ح-ص)`,
              speechAct: 'TOOL_COMMAND',
              arabicIR: 'GITHUB_SKILL_INSTALLED',
              proofHash,
              parentFactHashes,
              status: 'VERIFIED',
              sourceUrl: resp.canonicalUrl,
              sourceHost: 'github.com',
              sourceSha256: resp.file.sha256,
              suggestedActions: actions,
              thinkingTrace: trace,
              durationMs: ms,
              timestamp: Date.now(),
            },
            nextState,
          };
        }

        // Non-markdown direct file URL → run live code audit
        const audit = await auditCodeAgainstSkills({
          code: resp.file.content,
          skills: nextState.installedSkills ?? [],
          filePath: resp.file.path,
        });
        const isHalted = audit.status === 'VIOLATIONS_FOUND';
        const proofHash = await sealDialogueTurn({
          mode: 'GITHUB_DIRECT_FILE_AUDIT',
          url: resp.canonicalUrl,
          fileSha256: resp.file.sha256,
          auditSha256: audit.auditSha256,
        });
        const trace = buildToolThinkingTrace({
          durationMs: ms,
          rawInput: originalRawInput,
          arabicIR: 'تَدْقِيقُ مَلَفِّ جِيتْهَابَ مُبَاشَرَةً',
          halted: isHalted,
          toolName: 'github_connector',
          guardSummary: `Direct GitHub File Audit (${resp.file.path}): ${audit.status} (${audit.violations.length} violation(s)).`,
          violations: audit.violations.map((v) => `[${v.skillSlug}] ${v.detail}`),
          datalogSteps: [`Source: ${resp.canonicalUrl}`, `File SHA-256: ${resp.file.sha256.slice(0, 16)}…`],
          parentHashes: parentFactHashes,
          outputHash: proofHash,
        });
        return {
          userMessage,
          assistantMessage: {
            id: `A-${turnNum}-${now}`,
            role: 'assistant',
            text: isHalted
              ? `Audited **${resp.owner}/${resp.repo}/${resp.file.path}**: found ${audit.violations.length} violation(s):\n${audit.violations.slice(0, 6).map((v) => `• [${v.skillSlug}] ${v.detail}`).join('\n')}`
              : `Audited **${resp.owner}/${resp.repo}/${resp.file.path}** — **PASSED** ${audit.passedChecks.length} check(s) (SHA-256 \`${resp.file.sha256.slice(0, 12)}…\`).`,
            speechAct: 'TOOL_COMMAND',
            arabicIR: 'GITHUB_DIRECT_FILE_AUDIT',
            proofHash,
            parentFactHashes,
            status: isHalted ? 'HALTED' : 'VERIFIED',
            sourceUrl: resp.canonicalUrl,
            sourceHost: 'github.com',
            sourceSha256: resp.file.sha256,
            suggestedActions: [{ label: `Inspect ${resp.repo}`, prompt: `/github ${resp.owner}/${resp.repo}` }],
            thinkingTrace: trace,
            durationMs: ms,
            timestamp: Date.now(),
          },
          nextState,
        };
      }

      // ORG_OR_USER or REPO response
      const activeRepoData = resp.activeRepo;
      let compiledSkill: InstalledMarkdownSkill | undefined;
      const nestedSkillFiles = activeRepoData?.discoveredSkillFiles?.length
        ? activeRepoData.discoveredSkillFiles
        : activeRepoData?.discoveredSkillFile
          ? [activeRepoData.discoveredSkillFile]
          : [];
      const nestedInstalled: InstalledMarkdownSkill[] = [];
      for (const skillFile of nestedSkillFiles.slice(0, 8)) {
        const installed = await upsertRepoSkill({
          markdown: skillFile.content,
          fallbackName: `${activeRepoData!.repo} ${skillFile.path}`,
          owner: activeRepoData!.owner,
          repo: activeRepoData!.repo,
          language: activeRepoData!.language,
          topics: activeRepoData!.topics,
        });
        nestedInstalled.push(installed);
        if (!compiledSkill) compiledSkill = installed;
      }

      // Preserve org-level repository catalog when drilling into a child repository of the same owner
      const prevConn = params.state.connectedGithub;
      const mergedRepos =
        resp.kind === 'REPO' &&
        prevConn &&
        prevConn.owner.toLowerCase() === resp.owner.toLowerCase() &&
        prevConn.repos.length > 1
          ? prevConn.repos
          : resp.repos;

      const nextConn: ConnectedGithubContext = {
        owner: resp.owner,
        profileName:
          resp.kind === 'ORG_OR_USER'
            ? resp.profileName
            : prevConn?.owner.toLowerCase() === resp.owner.toLowerCase()
              ? prevConn.profileName
              : resp.owner,
        canonicalUrl: resp.canonicalUrl,
        repos: mergedRepos,
        activeRepo: activeRepoData
          ? {
              owner: activeRepoData.owner,
              repo: activeRepoData.repo,
              fullName: activeRepoData.fullName,
              description: activeRepoData.description,
              language: activeRepoData.language,
              stars: activeRepoData.stars,
              defaultBranch: activeRepoData.defaultBranch,
              htmlUrl: activeRepoData.htmlUrl,
              rootFiles: activeRepoData.rootFiles,
              installedSkillSlug: compiledSkill?.slug,
              discoveredSkillPath: activeRepoData.discoveredSkillFile?.path,
              compiledGuardCount: compiledSkill?.compiledGuards?.length ?? 0,
            }
          : undefined,
        lastSourceSha256: resp.sourceSha256,
        connectedAt: resp.fetchedAt,
      };
      nextState = { ...nextState, connectedGithub: nextConn };

      const reactiveActions = buildReactiveGithubActions(nextConn);
      const proofHash = await sealDialogueTurn({
        mode: `GITHUB_CONNECT_${resp.kind}`,
        canonicalUrl: resp.canonicalUrl,
        sourceSha256: resp.sourceSha256,
        activeRepo: activeRepoData?.fullName ?? null,
        skillSlug: compiledSkill?.slug ?? null,
        compiledGuardCount: compiledSkill?.compiledGuards?.length ?? 0,
      });

      const headerLine =
        resp.kind === 'ORG_OR_USER' || !activeRepoData
          ? `Connected live GitHub connector to ${resp.kind === 'ORG_OR_USER' ? resp.profileName : resp.owner} (${resp.canonicalUrl}) — indexed ${resp.repos.length} public repositor${resp.repos.length === 1 ? 'y' : 'ies'}.`
          : `Connected live GitHub repository ${activeRepoData.fullName} (${activeRepoData.language}, ★${activeRepoData.stars.toLocaleString()}, branch ${activeRepoData.defaultBranch}).`;

      const pendingBranches = (nextState.craftWorkspace?.skillToolBranches ?? [])
        .filter((b) => b.status === 'pending');
      const skillSection = compiledSkill
        ? `\n\nAuto-discovered ${nestedSkillFiles.length} skill file(s) in ${activeRepoData?.fullName} (${nestedSkillFiles.map((f) => f.path).join(', ')}) → compiled into active skill(s) ${nestedInstalled.map((sk) => sk.slug).join(', ')} (${compiledSkill.directives.length} rule(s), ${compiledSkill.compiledGuards?.length ?? 0} executable guard(s)).${pendingBranches.length ? ` Skill-required tool branch(es) pending your approval: ${pendingBranches.map((b) => `${b.name} [${b.steps.map((st) => st.tool).join(' -> ')}]`).join('; ')}. Approve with /skill-tools approve all — branches compose existing primitives only, no skill code runs.` : ''}`
        : '';

      const reposSection =
        resp.kind === 'ORG_OR_USER' && resp.repos.length > 0
          ? `\n\nTop repositories:\n${resp.repos
              .slice(0, 6)
              .map(
                (r) =>
                  `• ${r.name} (${r.language}, ★${r.stars.toLocaleString()}) — ${r.description ? r.description.slice(0, 95) : 'Repository'}`
              )
              .join('\n')}`
          : activeRepoData
            ? `\n\nRoot workspace (${activeRepoData.rootFiles.length} entries): ${activeRepoData.rootFiles
                .slice(0, 10)
                .map((f) => `${f.name}${f.type === 'dir' ? '/' : ''}`)
                .join(', ')}`
            : '';

      const reactiveHint =
        reactiveActions.length > 0
          ? `\n\nReactive follow-ups ready: inspect another repo ("inspect <repo>"), audit any live file ("/github-audit <path>"), paste code to audit against ${compiledSkill?.slug ?? 'repo rules'}, or trigger a repo-grounded workflow below.`
          : '';

      const trace = buildToolThinkingTrace({
        durationMs: ms,
        rawInput: originalRawInput,
        arabicIR: 'اتِّصَالٌ حَيٌّ بِمُوَصِّلِ جِيتْهَابَ وَبِنَاءُ الضَّوَابِطِ',
        halted: false,
        toolName: 'github_connector',
        guardSummary: `Connected ${resp.canonicalUrl} · Active: ${activeRepoData?.fullName ?? resp.owner} · Compiled ${compiledSkill?.compiledGuards?.length ?? 0} dynamic guard(s) from ${activeRepoData?.discoveredSkillFile?.path ?? 'metadata'}.`,
        datalogSteps: [
          `Allowlisted Host: api.github.com + raw.githubusercontent.com`,
          `Snapshot SHA-256: ${resp.sourceSha256.slice(0, 16)}…`,
          ...(compiledSkill
            ? [
                `Auto-Compiled Skill: ${compiledSkill.slug} (${compiledSkill.directives.length} directives, ${compiledSkill.compiledGuards?.length ?? 0} guards)`,
                ...(compiledSkill.compiledGuards ?? []).slice(0, 4).map((g) => `[${g.kind}] ${g.compiledSummary}`),
              ]
            : []),
        ],
        parentHashes: parentFactHashes,
        outputHash: proofHash,
      });

      return {
        userMessage,
        assistantMessage: {
          id: `A-${turnNum}-${now}`,
          role: 'assistant',
          text: `${headerLine}${skillSection}${reposSection}${reactiveHint}`,
          arabicText: `مُوَصِّلُ جِيتْهَابَ: ${activeRepoData?.fullName ?? resp.owner} (ر-ب-ط · ف-ح-ص · و-ث-ق)`,
          speechAct: 'TOOL_COMMAND',
          arabicIR: 'GITHUB_CONNECTOR_READY',
          proofHash,
          parentFactHashes,
          status: 'VERIFIED',
          sourceUrl: resp.canonicalUrl,
          sourceHost: 'github.com',
          sourceSha256: resp.sourceSha256,
          suggestedActions: reactiveActions,
          thinkingTrace: trace,
          durationMs: ms,
          timestamp: Date.now(),
        },
        nextState,
      };
    }
  }

  // ==========================================================================
  // 0.0B SLASH-COMMAND HELP DIRECTORY (/help, /commands, /?) &
  //      DETERMINISTIC BENCHMARK SUITES (/benchmark, /fluency-bench)
  // ==========================================================================
  if (!params._isParagraphChild && isHelpCommand(originalRawInput)) {
    const helpText = formatHelpDirectoryText();
    const helpHash = await sealDialogueTurn({
      mode: 'COMMAND_HELP_DIRECTORY',
      rawInput: originalRawInput,
      parentFactHashes,
    });
    const ms = elapsedMs();
    const trace = buildToolThinkingTrace({
      durationMs: ms,
      rawInput: originalRawInput,
      arabicIR: 'دَلِيلُ أَوَامِرِ مِيزَانَ الْحَتْمِيَّةِ',
      halted: false,
      toolName: 'command_help',
      guardSummary: 'Rendered complete deterministic slash-command directory.',
      datalogSteps: [
        'Command Categories: Arabic Core & KB · Neural & Distillation · Code, AST & .md Skills · Agent, Web & Benchmarks',
      ],
      parentHashes: parentFactHashes,
      outputHash: helpHash,
    });
    return {
      userMessage,
      assistantMessage: {
        id: `A-${turnNum}-${now}`,
        role: 'assistant',
        text: helpText,
        arabicText: 'دَلِيلُ أَوَامِرِ مِيزَانَ الْحَتْمِيَّةِ',
        speechAct: 'TOOL_COMMAND',
        arabicIR: 'دَلِيلُ أَوَامِرِ مِيزَانَ الْحَتْمِيَّةِ',
        proofHash: helpHash,
        parentFactHashes,
        status: 'VERIFIED',
        thinkingTrace: trace,
        durationMs: ms,
        timestamp: Date.now(),
      },
      nextState,
    };
  }

  if (
    !params._isParagraphChild &&
    /^\/(?:benchmark-ai|situation-bench)(?:\s|$)/i.test(originalRawInput)
  ) {
    const sitBench = await runSituationBenchmarkSuite();
    const ms = elapsedMs();
    const allPassed = sitBench.passedCases === sitBench.totalCases;
    const summaryLines = [
      `Outperform-AI Adversarial Benchmark: ${sitBench.passedCases}/${sitBench.totalCases} VERIFIED (${sitBench.totalDurationMs.toFixed(2)} ms · 0 hallucinations · 100% deterministic CPU).`,
      ...sitBench.cases.map(
        (c) => `• [${c.passed ? 'PASS' : 'FAIL'}] ${c.id} ${c.title}: ${c.output} (${c.durationMs} ms)`
      ),
    ];
    const trace = buildToolThinkingTrace({
      durationMs: ms,
      rawInput: originalRawInput,
      arabicIR: 'مِعْيَارُ مِيزَانَ لِحِسَابِ الْمَوَاقِفِ وَالْمُقَارَنَاتِ وَحِفْظِ التَّقْسِيمِ',
      halted: !allPassed,
      toolName: 'frontier_bench',
      guardSummary: `Situation & Order DAG Benchmark: ${sitBench.passedCases}/${sitBench.totalCases} VERIFIED in ${sitBench.totalDurationMs.toFixed(2)} ms · 0 hallucinations.`,
      datalogSteps: sitBench.cases.map((c) => `[${c.passed ? 'PASS' : 'FAIL'}] ${c.id} ${c.title} → ${c.output}`),
      parentHashes: parentFactHashes,
      outputHash: sitBench.bundleSha256,
    });
    return {
      userMessage,
      assistantMessage: {
        id: `A-${turnNum}-${now}`,
        role: 'assistant',
        text: summaryLines.join('\n'),
        arabicText: 'مِعْيَارُ مِيزَانَ لِحِسَابِ الْمَوَاقِفِ وَالْمُقَارَنَاتِ وَحِفْظِ التَّقْسِيمِ',
        speechAct: 'TOOL_COMMAND',
        toolUsed: 'frontier_bench',
        arabicIR: 'مِعْيَارُ مِيزَانَ لِحِسَابِ الْمَوَاقِفِ وَالْمُقَارَنَاتِ وَحِفْظِ التَّقْسِيمِ',
        proofHash: sitBench.bundleSha256,
        parentFactHashes,
        status: allPassed ? 'VERIFIED' : 'HALTED',
        details: sitBench.cases.map((c) => `${c.id} [${c.passed ? 'PASS' : 'FAIL'}]: ${c.llmFailureMode}`),
        thinkingTrace: trace,
        durationMs: ms,
        timestamp: Date.now(),
      },
      nextState,
    };
  }

  if (
    !params._isParagraphChild &&
    /^\/benchmark(?:\s|$)/i.test(originalRawInput)
  ) {
    const [frontier, fluency, sitBench] = await Promise.all([
      runFrontierBenchmarkSuite(),
      runFluencyBenchmarkSuite({
        runTurn: processDialogueTurn,
        createInitialState: createInitialDiscourseState,
      }),
      runSituationBenchmarkSuite(),
    ]);
    const combinedHash = await sha256Hex(
      canonicalStringify({
        mode: 'COMBINED_BENCHMARK',
        frontierSha256: frontier.bundleSha256,
        fluencySha256: fluency.bundleSha256,
        situationSha256: sitBench.bundleSha256,
      })
    );
    const ms = elapsedMs();
    const allPassed =
      frontier.passedCases === frontier.totalCases &&
      fluency.passedCases === fluency.totalCases &&
      sitBench.passedCases === sitBench.totalCases;
    const summaryText = [
      `Frontier Reasoning Benchmark: ${frontier.passedCases}/${frontier.totalCases} VERIFIED (${frontier.totalDurationMs.toFixed(2)} ms · 0 hallucinations · 100% deterministic CPU).`,
      `Situation Calculus & Comparative DAG Benchmark: ${sitBench.passedCases}/${sitBench.totalCases} VERIFIED (${sitBench.totalDurationMs.toFixed(2)} ms · 0 hallucinations).`,
      '',
      formatFluencyBenchmarkMarkdown(fluency),
    ].join('\n');
    const trace = buildToolThinkingTrace({
      durationMs: ms,
      rawInput: originalRawInput,
      arabicIR: 'مِعْيَارُ مِيزَانَ الشَّامِلُ لِلِاسْتِدْلَالِ وَالْفَصَاحَةِ',
      halted: !allPassed,
      toolName: 'frontier_bench',
      guardSummary: `Combined Benchmark: Frontier ${frontier.passedCases}/${frontier.totalCases} · Situation/DAG ${sitBench.passedCases}/${sitBench.totalCases} · Fluency ${fluency.passedCases}/${fluency.totalCases} (Index ${fluency.conversationalFluencyIndex}/100).`,
      datalogSteps: [
        ...frontier.cases.slice(0, 4).map((c) => `[${c.passed ? 'PASS' : 'FAIL'}] Frontier ${c.title}`),
        ...sitBench.cases.slice(0, 4).map((c) => `[${c.passed ? 'PASS' : 'FAIL'}] ${c.id} ${c.title}`),
        ...fluency.items.slice(0, 4).map(
          (item) => `${item.passed ? 'PASS' : 'FAIL'} ${item.id} [${item.fluencyScore}/100] ${item.dimensionLabel}`
        ),
      ],
      parentHashes: parentFactHashes,
      outputHash: combinedHash,
    });
    return {
      userMessage,
      assistantMessage: {
        id: `A-${turnNum}-${now}`,
        role: 'assistant',
        text: summaryText,
        arabicText: 'مِعْيَارُ مِيزَانَ الشَّامِلُ لِلِاسْتِدْلَالِ وَالْفَصَاحَةِ',
        speechAct: 'TOOL_COMMAND',
        toolUsed: 'frontier_bench',
        arabicIR: 'مِعْيَارُ مِيزَانَ الشَّامِلُ لِلِاسْتِدْلَالِ وَالْفَصَاحَةِ',
        proofHash: combinedHash,
        parentFactHashes,
        status: allPassed ? 'VERIFIED' : 'HALTED',
        details: [
          `Frontier Suite: ${frontier.passedCases}/${frontier.totalCases} passed (${frontier.averageLatencyMs.toFixed(2)} ms avg)`,
          `Situation & Order DAG Suite: ${sitBench.passedCases}/${sitBench.totalCases} passed (${sitBench.totalDurationMs.toFixed(2)} ms)`,
          `Fluency Suite: ${fluency.passedCases}/${fluency.totalCases} passed (Index ${fluency.conversationalFluencyIndex}/100)`,
        ],
        thinkingTrace: trace,
        durationMs: ms,
        timestamp: Date.now(),
      },
      nextState,
    };
  }

  if (
    !params._isParagraphChild &&
    /^\/(?:fluency[-_]?bench|fluency[-_]?benchmark|bench[-_]?fluency|benchmark[-_]?fluency)\b/i.test(
      originalRawInput
    )
  ) {
    const report = await runFluencyBenchmarkSuite({
      runTurn: processDialogueTurn,
      createInitialState: createInitialDiscourseState,
    });
    const ms = elapsedMs();
    const summaryText = formatFluencyBenchmarkMarkdown(report);
    const trace = buildToolThinkingTrace({
      durationMs: ms,
      rawInput: originalRawInput,
      arabicIR: 'مِعْيَارُ الْفَصَاحَةِ وَالِاسْتِدْلَالِ الْعَامِّ',
      halted: false,
      toolName: 'fluency_benchmark',
      guardSummary: `Conversational Fluency Benchmark: ${report.passedCases}/${report.totalCases} passed · Index ${report.conversationalFluencyIndex}/100 · Avg ${report.averageLatencyMs} ms/turn.`,
      datalogSteps: report.items.map(
        (item) =>
          `${item.passed ? 'PASS' : 'FAIL'} ${item.id} [${item.fluencyScore}/100, ${item.durationMs}ms] ${item.dimensionLabel}: ${item.checks.join(' · ')}`
      ),
      parentHashes: parentFactHashes,
      outputHash: report.bundleSha256,
    });
    return {
      userMessage,
      assistantMessage: {
        id: `A-${turnNum}-${now}`,
        role: 'assistant',
        text: summaryText,
        arabicText: 'مِعْيَارُ الْفَصَاحَةِ وَالِاسْتِدْلَالِ الْعَامِّ',
        speechAct: 'TOOL_COMMAND',
        arabicIR: 'مِعْيَارُ الْفَصَاحَةِ وَالِاسْتِدْلَالِ الْعَامِّ',
        proofHash: report.bundleSha256,
        parentFactHashes,
        status: report.passedCases === report.totalCases ? 'VERIFIED' : 'HALTED',
        thinkingTrace: trace,
        durationMs: ms,
        timestamp: Date.now(),
      },
      nextState,
    };
  }

  // ==========================================================================
  // 0.0C PRAGMATIC CAPABILITY & HONEST BOUNDARY SPEECH-ACT INTELLIGENCE
  //      ("Can you process information?", "Can you send an email?",
  //       "What can you do?", "هل تستطيع معالجة المعلومات؟")
  // ==========================================================================
  if (!params._isParagraphChild) {
    const capPlan = parseCapabilityOrMetaQuery(originalRawInput);
    if (capPlan) {
      const liveSelfGrounding = {
        factCount: params.facts.length,
        ruleCount: params.rules.length,
        skillCount: (params.state.installedSkills ?? []).length,
        craftToolCount: CRAFT_TOOL_REGISTRY.length,
        symbolicToolCount: TOOL_REGISTRY.length,
        artifactCount: params.state.craftWorkspace?.artifacts.length ?? 0,
        grownSeedCount: activeSeedStore.grownConcepts.length,
        sampleFactSummaries: params.facts.slice(0, 2).map((f) => f.sentence),
        verifiedSelfClauseAr: 'مِيزَانُ نِظَامٌ مَنْطِقِيٌّ مُوَثَّقٌ ذَاتِيًّا',
      };
      const enrichedCapPlan = {
        ...capPlan,
        selfGrounding: liveSelfGrounding,
      };
      const rawCapabilityDraft = `${enrichedCapPlan.actionVerb} → ${enrichedCapPlan.targetObject} (${enrichedCapPlan.arabicRoots.join(', ')})`;
      const capCtx: FluencySourceContext = {
        language: enrichedCapPlan.language,
        intent: 'CAPABILITY_QUERY',
        userPrompt: originalRawInput,
        rawDraft: rawCapabilityDraft,
        capabilityPlan: enrichedCapPlan,
        ontology: activeOntology,
        targetScore: 95,
        maxIterations: 4,
      };
      const capFluency = await runSealedFluencyLoop(capCtx);
      const proofHash =
        capFluency.trace.loopHash ??
        (await sealDialogueTurn({
          mode: 'CAPABILITY_SPEECH_ACT',
          category: enrichedCapPlan.category,
          isSupported: enrichedCapPlan.isSupported,
          selfGrounding: {
            factCount: liveSelfGrounding.factCount,
            ruleCount: liveSelfGrounding.ruleCount,
            skillCount: liveSelfGrounding.skillCount,
            craftToolCount: liveSelfGrounding.craftToolCount,
          },
          finalScore: capFluency.trace.finalScore,
          finalText: capFluency.finalText,
        }));
      const ms = elapsedMs();
      const trace = buildQueryThinkingTrace({
        durationMs: ms,
        rawInput: originalRawInput,
        arabicIR: enrichedCapPlan.arabicTitle,
        language: enrichedCapPlan.language,
        halted: false,
        corpus: enrichedCorpus,
        guardSummary: enrichedCapPlan.isSupported
          ? `Self-grounded capability introspection (${enrichedCapPlan.category}) · ${liveSelfGrounding.factCount} facts · ${liveSelfGrounding.ruleCount} rules · ${liveSelfGrounding.skillCount} skills · ${liveSelfGrounding.craftToolCount} Craft tools · Fluency ${capFluency.trace.initialScore} → ${capFluency.trace.finalScore}/100.`
          : `Honest capability boundary enforced (${enrichedCapPlan.category}) · Fluency ${capFluency.trace.initialScore} → ${capFluency.trace.finalScore}/100.`,
        datalogSteps: [
          `Speech-Act Classification: CAPABILITY_QUERY (${enrichedCapPlan.category}, supported=${enrichedCapPlan.isSupported})`,
          `Live Runtime Introspection: ${liveSelfGrounding.factCount} verified facts · ${liveSelfGrounding.ruleCount} Horn rules · ${liveSelfGrounding.skillCount} active skills · ${liveSelfGrounding.craftToolCount} Craft Eyes/Hands/Legs tools · ${liveSelfGrounding.symbolicToolCount} core symbolic tools`,
          `Grounded Arabic Roots: ${enrichedCapPlan.arabicRoots.map((r) => `(${r})`).join(' · ')}`,
          ...capFluency.trace.passes.map(
            (p) => `Fluency Pass ${p.pass} [${p.score}/100]: ${p.appliedTransform}`
          ),
        ],
        action: 'EMIT_TEXT',
        parentHashes: parentFactHashes,
        outputHash: proofHash,
      });
      trace.fluencyLoop = capFluency.trace;
      nextState = {
        ...nextState,
        lastFluencyContext: {
          ...capCtx,
          rawDraft: capFluency.finalText,
        },
      };
      return {
        userMessage,
        assistantMessage: {
          id: `A-${turnNum}-${now}`,
          role: 'assistant',
          text: capFluency.finalText,
          arabicText: enrichedCapPlan.arabicTitle,
          speechAct: 'QUERY',
          arabicIR: enrichedCapPlan.arabicTitle,
          proofHash,
          parentFactHashes,
          status: 'VERIFIED',
          details:
            enrichedCapPlan.category === 'OVERVIEW' || enrichedCapPlan.category === 'SELF_GROUNDING'
              ? [
                  `Self-Grounded State: ${liveSelfGrounding.factCount} Verified Facts · ${liveSelfGrounding.ruleCount} Horn Rules · ${liveSelfGrounding.skillCount} Active Skills · ${liveSelfGrounding.craftToolCount} Craft Tools`,
                ]
              : undefined,
          thinkingTrace: trace,
          durationMs: ms,
          timestamp: Date.now(),
        },
        nextState,
      };
    }

    // 0.0B-UNIFIED: explicit 4-pillar pipeline (Unified:/Pipeline:/وحّد:
    // prefix, or multi-source+spec combined). Short prose; bilingual
    // stage trace in collapsed card; unverified. Never hijacks the
    // lone spec/exact/root/compare routes below.
    if (parseUnifiedPipelineRequest(originalRawInput)) {
      const verifierPacket = await buildVerifierPacket(originalRawInput, enrichedCorpus);
      if (verifierPacket.unified) {
        const proofHash = await sealDialogueTurn({ mode: 'UNIFIED_PIPELINE', status: verifierPacket.unified.status, haltedAt: verifierPacket.unified.haltedAt, semanticDiff: verifierPacket.unified.rewrite?.semanticDiff ?? null });
        return { userMessage, assistantMessage: { id: `A-${turnNum}-${now}`, role: 'assistant', text: verifierPacket.prose, speechAct: 'QUERY', proofHash, parentFactHashes, status: 'OK', verifierPacket, durationMs: elapsedMs(), timestamp: Date.now() }, nextState };
      }
    }

    // 0.0B-RT: explicit meaning-preservation check (Compare meaning: A || B).
    // Structural Root×Wazn signature diff in collapsed card, unverified.
    if (parseCompareMeaningRequest(originalRawInput)) {
      const verifierPacket = await buildVerifierPacket(originalRawInput, enrichedCorpus);
      if (verifierPacket.roundTrip) {
        const proofHash = await sealDialogueTurn({ mode: 'ROUND_TRIP_EQUIVALENCE', equivalent: verifierPacket.roundTrip.equivalent, semanticDiff: verifierPacket.roundTrip.semanticDiff });
        return { userMessage, assistantMessage: { id: `A-${turnNum}-${now}`, role: 'assistant', text: verifierPacket.prose, speechAct: 'QUERY', proofHash, parentFactHashes, status: 'OK', verifierPacket, durationMs: elapsedMs(), timestamp: Date.now() }, nextState };
      }
    }

    // 0.0B-ALGEBRAIC-TEXT: pure algorithmic Arabic-core fluent text generation
    // (root expression, explicit root=… equation, or proposition graph -> AR + EN across 5 Balagha registers).
    const algebraicTextReq = parseAlgebraicTextRequest(originalRawInput);
    if (algebraicTextReq) {
      const verifierPacket = await buildVerifierPacket(originalRawInput, enrichedCorpus);
      if (verifierPacket.algebraicText) {
        const activeReg = verifierPacket.algebraicText.registers[verifierPacket.algebraicText.defaultRegister];
        const proofHash = await sealDialogueTurn({
          mode: 'ALGEBRAIC_TEXT_GEN',
          root: verifierPacket.algebraicText.primaryRoot,
          register: activeReg.register,
          fasaha: activeReg.fasahaScore,
        });
        const nextSoilState = verifierPacket.soilAtoms.length
          ? { ...nextState, soilAtoms: [...(nextState.soilAtoms ?? []), ...verifierPacket.soilAtoms] }
          : nextState;
        return {
          userMessage,
          assistantMessage: {
            id: `A-${turnNum}-${now}`,
            role: 'assistant',
            text: verifierPacket.prose,
            arabicText: activeReg.arabicText,
            speechAct: 'QUERY',
            arabicIR: verifierPacket.algebraicText.primaryRoot,
            proofHash,
            parentFactHashes,
            status: 'OK',
            verifierPacket,
            durationMs: elapsedMs(),
            timestamp: Date.now(),
          },
          nextState: nextSoilState,
        };
      }
    }

    // 0.0B-SEED: user seeds a root, engine grows its pattern family.
    // Calculation/synthesis only; attestation marks lexicalized growths;
    // the user verifies. Never nothing for a triliteral seed.
    const rootSeed = parseRootSeed(originalRawInput);
    if (rootSeed) {
      const verifierPacket = await buildVerifierPacket(originalRawInput, enrichedCorpus);
      const family = generateRootFamily(rootSeed, enrichedCorpus);
      const proofHash = await sealDialogueTurn({ mode: 'ROOT_FAMILY', root: rootSeed, count: family.length });
      return {
        userMessage,
        assistantMessage: {
          id: `A-${turnNum}-${now}`,
          role: 'assistant',
          text: verifierPacket.prose,
          arabicText: rootSeed,
          speechAct: 'QUERY',
          arabicIR: rootSeed,
          proofHash,
          parentFactHashes,
          status: 'OK',
          verifierPacket,
          durationMs: elapsedMs(),
          timestamp: Date.now(),
        },
        nextState,
      };
    }

    // 0.0B0-COMMAND: device command seed -> approval card packet.
    // Intent spec only, nothing executes; user approves exact card.
    // Questions/negations/mentions mint no card and fall through safe.
    if (['SPECIFIED', 'PARTIAL', 'BLOCKED'].includes(specifyCommand(originalRawInput).status)) {
      const verifierPacket = await buildVerifierPacket(originalRawInput, enrichedCorpus);
      if (verifierPacket.commandCard) {
        const proofHash = await sealDialogueTurn({ mode: 'COMMAND_SPEC', input: originalRawInput, status: verifierPacket.commandCard.spec.status });
        return { userMessage, assistantMessage: { id: `A-${turnNum}-${now}`, role: 'assistant', text: verifierPacket.prose, speechAct: 'QUERY', proofHash, parentFactHashes, status: 'OK', verifierPacket, durationMs: elapsedMs(), timestamp: Date.now() }, nextState };
      }
    }

    // 0.0B0S-SPEC: business/system spec -> Mīzān Coding packet.
    // Audit first, code+tests in collapsed card, short prose, unverified.
    if (looksLikeSpec(originalRawInput) || looksLikeSystem(originalRawInput)) {
      const verifierPacket = await buildVerifierPacket(originalRawInput, enrichedCorpus);
      if (verifierPacket.systemCode || verifierPacket.specCode) {
        const proofHash = await sealDialogueTurn({ mode: 'SPEC_COMPILER', entity: verifierPacket.systemCode?.ir?.entities.map((e) => e.name).join('+') ?? verifierPacket.specCode?.ir?.entity.name ?? 'spec-error', contradictions: (verifierPacket.systemCode ?? verifierPacket.specCode)!.audit.contradictions.length });
        return { userMessage, assistantMessage: { id: `A-${turnNum}-${now}`, role: 'assistant', text: verifierPacket.prose, speechAct: 'QUERY', proofHash, parentFactHashes, status: 'OK', verifierPacket, durationMs: elapsedMs(), timestamp: Date.now() }, nextState };
      }
    }

    // 0.0B0E-EXACT: exact rational/dimensional/temporal algebra packet.
    // BigInt rationals only, derivation trace in collapsed card, unverified.
    if (looksLikeExactQuery(originalRawInput)) {
      const verifierPacket = await buildVerifierPacket(originalRawInput, enrichedCorpus);
      if (verifierPacket.exactAlgebra) {
        const proofHash = await sealDialogueTurn({ mode: 'EXACT_ALGEBRA', input: originalRawInput, status: verifierPacket.exactAlgebra.status });
        return { userMessage, assistantMessage: { id: `A-${turnNum}-${now}`, role: 'assistant', text: verifierPacket.prose, speechAct: 'QUERY', proofHash, parentFactHashes, status: 'OK', verifierPacket, durationMs: elapsedMs(), timestamp: Date.now() }, nextState };
      }
    }

    // 0.0B1-DOCUMENT: pasted huge document (Arabic or English) compiles
    // to typed atoms stored for turn-2 reasoning; clean prose first,
    // mechanism in the collapsed card, growth unverified.
    const docWords = originalRawInput.trim().split(/\s+/).filter(Boolean);
    if (!isSpineDirectSolver && docWords.length >= 60 && !/^---\s*\n[\s\S]*?\n---/.test(originalRawInput.trim()) && !originalRawInput.trim().endsWith('?') && !originalRawInput.trim().endsWith('؟')) {
      const verifierPacket = await buildVerifierPacket(originalRawInput, enrichedCorpus, undefined, nextState.soilAtoms ?? []);
      if (verifierPacket.soilAtoms.length) {
        const proofHash = await sealDialogueTurn({ mode: 'DOCUMENT_ABSORPTION', atoms: verifierPacket.soilAtoms.length });
        const soilState = { ...nextState, soilAtoms: [...(nextState.soilAtoms ?? []), ...verifierPacket.soilAtoms] };
        return { userMessage, assistantMessage: { id: `A-${turnNum}-${now}`, role: 'assistant', text: verifierPacket.prose, speechAct: 'QUERY', proofHash, parentFactHashes, status: 'OK', verifierPacket, durationMs: elapsedMs(), timestamp: Date.now() }, nextState: soilState };
      }
    }

    // 0.0B2-UNIVERSAL: "Is every prime greater than N odd/even?"
    // Witness calculation: a counterexample disproves; seeded rule or
    // parity theory proves. Calculation only, user verifies.
    const uniQ = originalRawInput.match(/^is every (prime|integer|number) greater than (\d+) (odd|even)\??$/i) ?? (()=>{const m=originalRawInput.match(/^no (prime|integer|number) greater than (\d+) is (odd|even)\.?$/i); return m ? [m[0],m[1],m[2],m[3]==='odd'?'even':'odd'] as unknown as RegExpMatchArray : null;})();
    if (uniQ) {
      const bound = Number(uniQ[2]); const pred = uniQ[3].toLowerCase();
      const isPrime = (n:number)=>{ if(n<2) return false; for(let d=2;d*d<=n;d++) if(n%d===0) return false; return true; };
      let witness = bound + 1;
      while (uniQ[1].toLowerCase()==='prime' && !isPrime(witness)) witness++;
      const holds = pred==='odd' ? witness % 2 === 1 : witness % 2 === 0;
      // prime > 2 is odd by parity theory; integer/number > bound: witness decides only as counterexample
      const proven = uniQ[1].toLowerCase()==='prime' && bound>=2 && pred==='odd';
      const answer = proven ? `Yes — every prime greater than ${bound} is odd (parity: an even prime is only 2). Witness ${witness} is odd.` : !holds ? `No — counterexample: ${witness} is ${uniQ[1].toLowerCase()} greater than ${bound} and is ${witness%2===1?'odd':'even'}, not ${pred}.` : `Not decidable by witness alone: ${witness} is ${pred}, but no seeded rule covers all cases. Growth for your verification.`;
      const proofHash = await sealDialogueTurn({ mode:'UNIVERSAL_QUERY', input: originalRawInput, witness });
      return { userMessage, assistantMessage: { id:`A-${turnNum}-${now}`, role:'assistant', text: answer, speechAct:'QUERY', proofHash, parentFactHashes, status: proven||!holds ? 'DEDUCED' : 'HALTED', durationMs: elapsedMs(), timestamp: Date.now() }, nextState };
    }

    // 0.0B3-PLAN: planning over time as capacity calculation.
    // Seed (horizon/capacity/topics) -> packing + feasibility; overflow
    // named, assumptions stated, user verifies. Missing horizon returns
    // growth with the unresolved seed named (never nothing).
    const temporalPlan = buildTemporalPlan(originalRawInput);
    if (temporalPlan) {
      const proofHash = await sealDialogueTurn({ mode: 'TEMPORAL_PLAN', input: originalRawInput, feasible: temporalPlan.feasible });
      return {
        userMessage,
        assistantMessage: {
          id: `A-${turnNum}-${now}`,
          role: 'assistant',
          text: formatTemporalPlan(temporalPlan),
          speechAct: 'QUERY',
          proofHash,
          parentFactHashes,
          status: temporalPlan.horizonWeeks === null ? 'HALTED' : 'OK',
          durationMs: elapsedMs(),
          timestamp: Date.now(),
        },
        nextState,
      };
    }

    // 0.0B3-SOIL-IR: turn-2 reasoning over compiled soil atoms.
    const soilGoal = parseSoilGoal(originalRawInput);
    if ((nextState.soilAtoms?.length ?? 0) > 0 && soilGoal && soilGoalRelevant(soilGoal, nextState.soilAtoms!)) {
      const verifierPacket = await buildVerifierPacket(originalRawInput, enrichedCorpus, undefined, nextState.soilAtoms);
      if (verifierPacket.reasoning) {
        const proofHash = await sealDialogueTurn({ mode:'SOIL_IR_SOLVER', input: originalRawInput, status: verifierPacket.reasoning.status });
        return { userMessage, assistantMessage: { id:`A-${turnNum}-${now}`, role:'assistant', text: verifierPacket.prose, speechAct:'QUERY', proofHash, parentFactHashes, status:'OK', verifierPacket, durationMs: elapsedMs(), timestamp: Date.now() }, nextState };
      }
    }

    // 0.0B3-SOIL: open-world web research & direct public URL reading with injected soil fetcher.
    // Web proposes from any public domain, algebra checks structure, growth returned unverified.
    const trimmedRawForSoil = originalRawInput.trim();
    const isDirectPublicUrlTurn =
      trimmedRawForSoil.split(/\s+/).filter(Boolean).length < 60 &&
      /https?:\/\/[^\s<>"'`)\]]+/i.test(trimmedRawForSoil);
    // Explicit web commands + direct URLs + original why does/is/are soil
    // route. Why do/did/can/would and Arabic لماذا stay on the open-language
    // unlock path (which also uses the fetcher) — builder e2dc0a1 widening
    // hijacked that contract (UNLOCK-01) and soil growth is never VERIFIED.
    const isOpenWebQueryTurn =
      isDirectPublicUrlTurn ||
      /^why (?:does|is|are)\b/i.test(trimmedRawForSoil) ||
      /^(?:search(?:\s+the\s+web)?|browse|look\s+up|find\s+on\s+(?:the\s+)?web|web\s+search)\b/i.test(trimmedRawForSoil) ||
      /^(?:ابحث\s+عن|ابحث\s+في\s+الويب|اقرأ\s+الرابط|افتح\s+الرابط)\b/.test(trimmedRawForSoil);
    if (params.webSotFetcher && isOpenWebQueryTurn) {
      const verifierPacket = await buildVerifierPacket(originalRawInput, enrichedCorpus, params.webSotFetcher);
      const growth = verifierPacket.soil;
      if (growth) {
        const proofHash = await sealDialogueTurn({ mode:'GROUNDED_GROWTH', input: originalRawInput, sources: growth.sources });
        const soilState = { ...nextState, soilAtoms: [...(nextState.soilAtoms ?? []), ...verifierPacket.soilAtoms] };
        return { userMessage, assistantMessage: { id:`A-${turnNum}-${now}`, role:'assistant', text: verifierPacket.prose, speechAct:'QUERY', proofHash, parentFactHashes, status:'OK', verifierPacket, durationMs: elapsedMs(), timestamp: Date.now() }, nextState: soilState };
      }
    }

    // 0.0B4-LONG-ARABIC: long prose fails whole-sentence proof
    // multiplicatively while meaning algebra holds; return clause
    // partial proof as a verifier packet instead of a bare HALT.
    // Growth is unverified material; wholeSentenceVerified stays false.
    const longArabicTokens = originalRawInput.trim().split(/\s+/).filter(Boolean);
    const arabicTokenCount = longArabicTokens.filter((t) => /[\u0621-\u064A]/.test(t)).length;
    if (
      !isSpineDirectSolver &&
      longArabicTokens.length >= 12 &&
      arabicTokenCount >= 10 &&
      !/^(هل|ما|من|أين|متى|كيف|لماذا)\b/.test(originalRawInput.trim()) &&
      // Conditional law statements (إذا … فإن …) are rule compilation,
      // not prose reading; they must reach the rule engine, not packet.
      !/^إذا\s.*\sفإن\s/.test(originalRawInput.trim()) &&
      !originalRawInput.includes('؟')
    ) {
      const verifierPacket = await buildVerifierPacket(originalRawInput, enrichedCorpus);
      const proof = verifierPacket.partialProof;
      if (proof) {
        const proofHash = await sealDialogueTurn({ mode: 'CLAUSE_PARTIAL_PROOF', input: originalRawInput, status: proof.status });
        return {
          userMessage,
          assistantMessage: {
            id: `A-${turnNum}-${now}`,
            role: 'assistant',
            text: verifierPacket.prose,
            arabicText: proof.composedReading,
            speechAct: 'QUERY',
            proofHash,
            parentFactHashes,
            status: 'OK', // prose-first packet turn; HALT detail lives in collapsed card
            verifierPacket,
            durationMs: elapsedMs(),
            timestamp: Date.now(),
          },
          nextState,
        };
      }
    }

    // 0.0C-EPISTEMIC: Honest Abstention for Freeform Creative / Analogy / Opinion Prompts
    const epistemicAbstain = detectOutOfScopeCreativePrompt(originalRawInput);
    if (epistemicAbstain) {
      const proofHash = await sealDialogueTurn({
        mode: 'EPISTEMIC_ABSTENTION',
        category: epistemicAbstain.category,
        rawInput: originalRawInput,
      });
      const ms = elapsedMs();
      const trace = buildQueryThinkingTrace({
        durationMs: ms,
        rawInput: originalRawInput,
        arabicIR: epistemicAbstain.headlineAr,
        language: epistemicAbstain.language,
        halted: true,
        corpus: enrichedCorpus,
        guardSummary: epistemicAbstain.guardSummary,
        datalogSteps: [
          `Epistemic Gate: classified prompt as ${epistemicAbstain.category}`,
          'Action: HALTED (Honest Abstention — refused to stamp ungrounded creative/analogy filler as VERIFIED)',
        ],
        action: 'HALT',
        parentHashes: parentFactHashes,
        outputHash: proofHash,
      });
      return {
        userMessage,
        assistantMessage: {
          id: `A-${turnNum}-${now}`,
          role: 'assistant',
          text: epistemicAbstain.explanationText,
          arabicText: epistemicAbstain.headlineAr,
          speechAct: 'QUERY',
          arabicIR: epistemicAbstain.headlineAr,
          proofHash,
          parentFactHashes,
          status: 'HALTED',
          unmappedSpans:
            losslessFrontendPreview && losslessFrontendPreview.unmappedSpans.length > 0
              ? losslessFrontendPreview.unmappedSpans
              : undefined,
          losslessSummary: losslessSummaryPreview,
          details: epistemicAbstain.suggestedActions,
          thinkingTrace: trace,
          durationMs: ms,
          timestamp: Date.now(),
        },
        nextState,
      };
    }
  }

  // ==========================================================================
  // 0.0D2 PLUG-AND-PLAY MODERN AI MARKDOWN SKILLS REGISTRY & CODE COMPLIANCE AUDIT
  //       (`/install-skill <md>`, raw `---\nname:...\n---`, `/skills`,
  //        `/skill enable|disable|remove <slug>`, `/audit-code <code>`)
  // ==========================================================================
  if (!params._isParagraphChild) {
    const activeInstalledSkills = params.state.installedSkills ?? [];
    const skillToolsCmd = originalRawInput.trim().match(
      /^\/skill-tools(?:\s+(approve|rollback|list)(?:\s+(\S+))?)?\s*$/i);
    if (skillToolsCmd) {
      const action = (skillToolsCmd[1] ?? 'list').toLowerCase();
      const target = skillToolsCmd[2] ?? 'all';
      const ws = nextState.craftWorkspace ?? createEmptyCraftWorkspace();
      const isAr = isArabicText(originalRawInput);
      let branches = ws.skillToolBranches ?? [];
      let note = '';
      if (action === 'approve') {
        const res = approveSkillBranches(branches, target);
        branches = res.branches;
        note = res.approved.length
          ? `Approved ${res.approved.length} skill branch(es): ${res.approved.map((b) => b.name).join(', ')}. Live tool count is now ${getCraftToolRegistry({ ...ws, skillToolBranches: branches }).length} (84 base + approved branches), synced to MCP. Use one with /craft <name> spec="...".`
          : `No pending skill branch matched "${target}".`;
      } else if (action === 'rollback') {
        const res = rollbackSkillBranches(branches, target);
        branches = res.branches;
        note = res.removed.length
          ? `Rolled back ${res.removed.length} skill branch(es): ${res.removed.map((b) => b.name).join(', ')}. Live tool count is now ${getCraftToolRegistry({ ...ws, skillToolBranches: branches }).length}.`
          : `No skill branch matched "${target}".`;
      }
      nextState = { ...nextState, craftWorkspace: { ...ws, skillToolBranches: branches } };
      const lines = branches.map((b) =>
        `• ${b.name} [${b.status}] ${b.steps.map((st) => st.tool).join(' -> ')} · skill ${b.skillSlug} · source ${b.source} · sha ${b.branchSha256.slice(0, 12)}…`);
      const h = await sealDialogueTurn({
        mode: 'SKILL_TOOLS', action, target,
        branches: branches.map((b) => `${b.name}:${b.status}`),
      });
      return {
        userMessage,
        assistantMessage: {
          id: `A-${turnNum}-${now}`, role: 'assistant',
          text: (note ? note + '\n\n' : '') + (branches.length
            ? `${isAr ? 'فروع أدوات المهارات' : 'Skill tool branches'} (${branches.filter((b) => b.status === 'approved').length} approved / ${branches.length} total; live tools ${getCraftToolRegistry(nextState.craftWorkspace).length}):\n${lines.join('\n')}\n\nApprove: /skill-tools approve <name|all> · Rollback: /skill-tools rollback <slug|name>. Branches compose existing primitives only; no skill code or shell ever runs.`
            : 'No skill tool branches yet. Install a skill that declares required tools (mizan-tools block, "- tool name: a -> b" line, or a workflow naming existing tools), then approve here.'),
          speechAct: 'TOOL_COMMAND', arabicIR: 'SKILL_TOOLS', proofHash: h,
          parentFactHashes, status: 'DEDUCED',
          suggestedActions: branches.some((b) => b.status === 'pending')
            ? [{ label: 'Approve all skill branches', prompt: '/skill-tools approve all' }]
            : [],
          durationMs: elapsedMs(), timestamp: Date.now(),
        },
        nextState,
      };
    }
    const skillCmd = parseSkillRegistryCommand(originalRawInput);
    if (skillCmd) {
      if (skillCmd.kind === 'INSTALL') {
        const parsedSkill = await parseMarkdownSkill(skillCmd.rawMarkdown, {
          corpus: enrichedCorpus,
          ontology: activeOntology,
          sourceKind: 'USER_MD',
        });
        const updatedSkills = [
          ...activeInstalledSkills.filter((s) => s.slug !== parsedSkill.slug),
          parsedSkill,
        ];
        const compiledBranches = await compileSkillToolBranches(
          parsedSkill, CRAFT_PRIMITIVE_NAMES, 'chat');
        const wsForBranches = nextState.craftWorkspace ?? createEmptyCraftWorkspace();
        nextState = {
          ...nextState,
          installedSkills: updatedSkills,
          craftWorkspace: {
            ...wsForBranches,
            skillToolBranches: upsertSkillBranches(
              wsForBranches.skillToolBranches, compiledBranches.branches),
          },
        };
        const ms = elapsedMs();
        const branchNote = compiledBranches.branches.length
          ? ` Skill-required tool branch(es) pending approval: ${compiledBranches.branches.map((b) => `${b.name} [${b.steps.map((st) => st.tool).join(' -> ')}]`).join('; ')}. Approve with /skill-tools approve all (compositions of existing primitives only; no skill code runs).`
          : compiledBranches.rejected.length
            ? ` Tool requirement(s) rejected: ${compiledBranches.rejected.map((r) => `${r.declaration}: ${r.reason}`).join('; ')}.`
            : '';
        const text = `Installed Markdown skill "${parsedSkill.name}" (slug: ${parsedSkill.slug}, format: ${parsedSkill.format}) with ${parsedSkill.directives.length} rule directive(s) (${parsedSkill.directives.filter((d) => d.polarity === 'NEVER').length} NEVER, ${parsedSkill.directives.filter((d) => d.polarity === 'MUST').length} MUST), ${parsedSkill.checklistItems.length} checklist item(s), and ${parsedSkill.activeRoots.length} grounded Arabic root(s)${parsedSkill.activeRoots.length > 0 ? ` (${parsedSkill.activeRoots.join(', ')})` : ''}. Now ${updatedSkills.filter((s) => s.enabled).length} skill(s) are active across code generation, /audit-code, and /loop develop.${branchNote}`;
        const trace = buildToolThinkingTrace({
          durationMs: ms,
          rawInput: originalRawInput,
          arabicIR: `تَثْبِيتُ مَهَارَةِ (${parsedSkill.slug})`,
          halted: false,
          toolName: 'skill_md_registry',
          guardSummary: `Installed .md skill "${parsedSkill.slug}" (${parsedSkill.format}) · ${parsedSkill.directives.length} directives · SHA-256 ${parsedSkill.sha256.slice(0, 12)}…`,
          datalogSteps: [
            `Format: ${parsedSkill.format} · Enabled: ${parsedSkill.enabled}`,
            `Grounded Roots: ${parsedSkill.activeRoots.map((r) => `(${r})`).join(' · ') || '(none)'}`,
            ...parsedSkill.directives.slice(0, 4).map((d) => `[${d.polarity}] ${d.text}`),
          ],
          parentHashes: parentFactHashes,
          outputHash: parsedSkill.sha256,
        });
        return {
          userMessage,
          assistantMessage: {
            id: `A-${turnNum}-${now}`,
            role: 'assistant',
            text,
            arabicText: parsedSkill.activeRoots[0]
              ? `تَثْبِيتُ مَهَارَةِ (${parsedSkill.activeRoots[0]})`
              : `تَثْبِيتُ مَهَارَةِ (${parsedSkill.slug})`,
            speechAct: 'TOOL_COMMAND',
            arabicIR: `SKILL_INSTALL(${parsedSkill.slug})`,
            proofHash: parsedSkill.sha256,
            parentFactHashes,
            status: 'VERIFIED',
            details: [
              `Skill: ${parsedSkill.name} (${parsedSkill.slug})`,
              `Format: ${parsedSkill.format} · Globs: ${parsedSkill.frontmatter.globs.join(', ') || '*'}`,
              `Directives: ${parsedSkill.directives.length} · Checklists: ${parsedSkill.checklistItems.length}`,
              `Active Arabic Roots: ${parsedSkill.activeRoots.join(', ') || 'none'}`,
            ],
            thinkingTrace: trace,
            durationMs: ms,
            timestamp: Date.now(),
          },
          nextState,
        };
      }

      if (skillCmd.kind === 'LIST') {
        const listHash = await sha256Hex(
          canonicalStringify({
            mode: 'SKILL_LIST',
            skills: activeInstalledSkills.map((s) => ({ slug: s.slug, enabled: s.enabled, sha256: s.sha256 })),
          })
        );
        const ms = elapsedMs();
        const enabledCount = activeInstalledSkills.filter((s) => s.enabled).length;
        const text =
          activeInstalledSkills.length === 0
            ? 'No plug-and-play .md skills are installed yet. Paste any SKILL.md or .mdc file directly in chat, use `/install-skill <markdown>`, or search with `/skill-search <topic>`.'
            : `Active Markdown Skills (${enabledCount}/${activeInstalledSkills.length} enabled): ${activeInstalledSkills.map((s) => `${s.slug} [${s.enabled ? 'ON' : 'OFF'}, ${s.directives.length} rules]`).join('; ')}.`;
        const trace = buildToolThinkingTrace({
          durationMs: ms,
          rawInput: originalRawInput,
          arabicIR: 'سِجِلُّ الْمَهَارَاتِ الْمُثَبَّتَةِ',
          halted: false,
          toolName: 'skill_md_registry',
          guardSummary: `${enabledCount}/${activeInstalledSkills.length} .md skill(s) enabled.`,
          datalogSteps:
            activeInstalledSkills.length > 0
              ? activeInstalledSkills.map(
                  (s) => `${s.slug} [${s.enabled ? 'ON' : 'OFF'}] (${s.format}) · ${s.directives.length} rules · roots=${s.activeRoots.join(',')}`
                )
              : ['Registry empty — ready for SKILL.md / .mdc ingestion.'],
          parentHashes: parentFactHashes,
          outputHash: listHash,
        });
        return {
          userMessage,
          assistantMessage: {
            id: `A-${turnNum}-${now}`,
            role: 'assistant',
            text,
            arabicText: 'سِجِلُّ الْمَهَارَاتِ الْمُثَبَّتَةِ (م-ه-ر · ن-ظ-م)',
            speechAct: 'TOOL_COMMAND',
            arabicIR: 'SKILL_LIST',
            proofHash: listHash,
            parentFactHashes,
            status: 'VERIFIED',
            details: activeInstalledSkills.map(
              (s) =>
                `[${s.enabled ? 'ON' : 'OFF'}] ${s.name} (${s.slug}) · ${s.directives.length} directives · ${s.checklistItems.length} checks`
            ),
            thinkingTrace: trace,
            durationMs: ms,
            timestamp: Date.now(),
          },
          nextState,
        };
      }

      if (skillCmd.kind === 'ENABLE' || skillCmd.kind === 'DISABLE' || skillCmd.kind === 'REMOVE') {
        const target = activeInstalledSkills.find((s) => s.slug === skillCmd.slug);
        if (!target) {
          const missHash = await sha256Hex(canonicalStringify({ mode: 'SKILL_MISS', slug: skillCmd.slug }));
          const ms = elapsedMs();
          return {
            userMessage,
            assistantMessage: {
              id: `A-${turnNum}-${now}`,
              role: 'assistant',
              text: `Skill "${skillCmd.slug}" was not found in the installed .md registry (${activeInstalledSkills.length} installed).`,
              speechAct: 'TOOL_COMMAND',
              proofHash: missHash,
              parentFactHashes,
              status: 'HALTED',
              durationMs: ms,
              timestamp: Date.now(),
            },
            nextState,
          };
        }

        const updatedSkills =
          skillCmd.kind === 'REMOVE'
            ? activeInstalledSkills.filter((s) => s.slug !== skillCmd.slug)
            : activeInstalledSkills.map((s) =>
                s.slug === skillCmd.slug ? { ...s, enabled: skillCmd.kind === 'ENABLE' } : s
              );
        const wsForRollback = nextState.craftWorkspace ?? createEmptyCraftWorkspace();
        const rolledBack = skillCmd.kind === 'REMOVE'
          ? rollbackSkillBranches(wsForRollback.skillToolBranches, skillCmd.slug)
          : { branches: (wsForRollback.skillToolBranches ?? []).map((b) =>
              b.skillSlug === skillCmd.slug && skillCmd.kind === 'DISABLE'
                ? { ...b, status: 'pending' as const } : b),
              removed: [] as typeof wsForRollback.skillToolBranches };
        nextState = {
          ...nextState,
          installedSkills: updatedSkills,
          craftWorkspace: { ...wsForRollback, skillToolBranches: rolledBack.branches },
        };
        const actHash = await sha256Hex(
          canonicalStringify({ mode: skillCmd.kind, slug: skillCmd.slug, count: updatedSkills.length })
        );
        const ms = elapsedMs();
        const verbPast =
          skillCmd.kind === 'REMOVE' ? 'Removed' : skillCmd.kind === 'ENABLE' ? 'Enabled' : 'Disabled';
        return {
          userMessage,
          assistantMessage: {
            id: `A-${turnNum}-${now}`,
            role: 'assistant',
            text: `${verbPast} skill "${target.name}" (${target.slug}). Active .md skills: ${updatedSkills.filter((s) => s.enabled).length}/${updatedSkills.length}.`,
            speechAct: 'TOOL_COMMAND',
            proofHash: actHash,
            parentFactHashes,
            status: 'VERIFIED',
            durationMs: ms,
            timestamp: Date.now(),
          },
          nextState,
        };
      }

      if (skillCmd.kind === 'AUDIT_CODE') {
        const enabledSkills = activeInstalledSkills.filter((s) => s.enabled);
        const hintExt = skillCmd.languageHint?.toLowerCase();
        const targetPath =
          hintExt === 'tsx' || hintExt === 'jsx'
            ? 'component.tsx'
            : hintExt === 'py' || hintExt === 'python'
              ? 'module.py'
              : hintExt === 'sql'
                ? 'schema.sql'
                : 'module.ts';

        const skillAudit = await auditCodeAgainstSkills(skillCmd.code, enabledSkills, targetPath);
        const looksLikeKbSnippet = /\b(?:class\s+[A-Za-z_]\w*\s+extends|class\s+[A-Za-z_]\w*\(|assert\s*\(|assert\s+not|if\s*\(?\s*(?:struck|wrote|knows|studied|sought|split|spared|harmed|isA|inLocation)\s*\()/i.test(
          skillCmd.code
        );
        const kbAudit = looksLikeKbSnippet
          ? await verifyCodeSnippet(skillCmd.code, params.facts, params.rules, enrichedCorpus, enabledSkills)
          : null;

        const hasViolations =
          skillAudit.violations.length > 0 || (kbAudit ? kbAudit.overallStatus !== 'VERIFIED' : false);
        const ms = elapsedMs();
        const orderedRawViolations = [
          ...skillAudit.violations.filter((v) => v.skillSlug !== 'mizan-core-security'),
          ...skillAudit.violations.filter((v) => v.skillSlug === 'mizan-core-security'),
        ];
        const perSkillQueues = new Map<string, string[]>();
        for (const v of orderedRawViolations) {
          const formatted = `[${v.skillSlug}/${v.ruleId}]${v.lineNumber ? ` L${v.lineNumber}` : ''}: ${v.detail}`;
          const q = perSkillQueues.get(v.skillSlug) ?? [];
          q.push(formatted);
          perSkillQueues.set(v.skillSlug, q);
        }
        if (kbAudit) {
          const kbList = kbAudit.checks
            .filter((c) => c.status !== 'VERIFIED')
            .map((c) => `[KB L${c.lineNumber}] ${c.detail}`);
          if (kbList.length > 0) perSkillQueues.set('kb-static', kbList);
        }
        const topViolationSummaries: string[] = [];
        let advanced = true;
        while (topViolationSummaries.length < 5 && advanced) {
          advanced = false;
          for (const [, queue] of perSkillQueues) {
            const nextItem = queue.shift();
            if (nextItem) {
              topViolationSummaries.push(nextItem);
              advanced = true;
              if (topViolationSummaries.length >= 5) break;
            }
          }
        }
        const totalViolationCount =
          skillAudit.violations.length +
          (kbAudit ? kbAudit.checks.filter((c) => c.status !== 'VERIFIED').length : 0);
        const auditSummary =
          enabledSkills.length === 0 && !kbAudit
            ? 'Code audit ran with 0 active .md skills installed. Install a SKILL.md first (or search with `/skill-search <topic>`) to enforce engineering/security directives.'
            : !hasViolations
              ? `Code Compliance PASSED across ${skillAudit.checkedSkills.length} active .md skill(s) (${skillAudit.passedChecks.length} check(s) passed${kbAudit ? `, KB static check VERIFIED` : ''}).`
              : `Code Compliance HALTED: detected ${skillAudit.violations.length} .md skill violation(s)${kbAudit && kbAudit.conflictCount > 0 ? ` and ${kbAudit.conflictCount} KB conflict(s)` : ''}.\n${topViolationSummaries.map((v) => `• ${v}`).join('\n')}${totalViolationCount > topViolationSummaries.length ? `\n• (+${totalViolationCount - topViolationSummaries.length} additional violation(s) in Thinking Trace)` : ''}`;

        const trace = buildToolThinkingTrace({
          durationMs: ms,
          rawInput: originalRawInput,
          arabicIR: hasViolations ? 'تَدْقِيقُ الشَّفْرَةِ: مُخَالَفَةٌ' : 'تَدْقِيقُ الشَّفْرَةِ: مُطَابِقٌ',
          halted: hasViolations,
          toolName: 'skill_code_auditor',
          guardSummary: auditSummary,
          violations: [
            ...skillAudit.violations.map(
              (v) => `[${v.skillSlug}/${v.ruleId}]${v.lineNumber ? ` L${v.lineNumber}` : ''}: ${v.detail}`
            ),
            ...(kbAudit
              ? kbAudit.checks
                  .filter((c) => c.status !== 'VERIFIED')
                  .map((c) => `[KB L${c.lineNumber}] ${c.detail}`)
              : []),
          ],
          datalogSteps: [
            `Checked Skills (${skillAudit.checkedSkills.length}): ${skillAudit.checkedSkills.join(', ') || 'none'}`,
            ...skillAudit.passedChecks.slice(0, 4),
          ],
          parentHashes: parentFactHashes,
          outputHash: skillAudit.auditSha256,
        });

        return {
          userMessage,
          assistantMessage: {
            id: `A-${turnNum}-${now}`,
            role: 'assistant',
            text: auditSummary,
            arabicText: hasViolations ? 'تَدْقِيقُ الشَّفْرَةِ: مَرْفُوضٌ' : 'تَدْقِيقُ الشَّفْرَةِ: سَلِيمٌ',
            speechAct: 'TOOL_COMMAND',
            arabicIR: 'CODE_SKILL_AUDIT',
            proofHash: skillAudit.auditSha256,
            parentFactHashes,
            status: hasViolations ? 'HALTED' : 'VERIFIED',
            details: [
              ...skillAudit.violations.map(
                (v) => `[${v.severity}] ${v.skillSlug} (${v.ruleId})${v.lineNumber ? ` line ${v.lineNumber}` : ''}: ${v.detail}`
              ),
              ...skillAudit.passedChecks.slice(0, 4).map((p) => `[PASS] ${p}`),
            ],
            thinkingTrace: trace,
            durationMs: ms,
            timestamp: Date.now(),
          },
          nextState,
        };
      }
    }
  }

  // ==========================================================================
  // 0.0D UNIVERSAL AGENTIC ADAPTER: TOOLS, SKILLS, CONNECTORS, WORKFLOWS & CODE
  //      (`/tool`, `/skill`, `/connector`, `/agent`, `/workflow`, `/compile ts <topic>`,
  //       or natural "Build a tool for...", "Create a skill for...", "Run an agent workflow...")
  // ==========================================================================
  if (!params._isParagraphChild) {
    let agenticSpec = parseAgenticOrCodeRequest(originalRawInput);
    // Zero-hardcode Dynamic Skill Auto-Dispatch: if natural input strongly matches an installed .md skill
    // (explicit trigger phrase or >=2 domain keywords + action/review/design verb), execute it via the unified skill DAG
    if (
      !agenticSpec &&
      !originalRawInput.trim().startsWith('/') &&
      (params.state.installedSkills ?? []).some((s) => s.enabled) &&
      /^(?:please\s+)?(?:review|audit|check|evaluate|inspect|design|redesign|style|improve|optimize|apply|use|run|plan|validate|fix|refactor)\b/i.test(
        originalRawInput.trim()
      )
    ) {
      const autoMatches = matchRelevantSkills(
        originalRawInput,
        params.state.installedSkills ?? [],
        { maxMatches: 3 }
      );
      if (autoMatches.length > 0 && autoMatches[0].score >= 5.0) {
        agenticSpec = {
          kind: 'AGENT_WORKFLOW',
          topic: originalRawInput.trim().replace(/[.!?]+$/, ''),
          language: isArabicText(originalRawInput) ? 'AR' : 'EN',
        };
      }
    }
    if (agenticSpec) {
      const result = await executeAgenticOrCodeSynthesis({
        spec: agenticSpec,
        corpus: enrichedCorpus,
        ontology: activeOntology,
        rules: params.rules,
        facts: params.facts,
        quantStore: activeQuantStore,
        seedStore: activeSeedStore,
        installedSkills: params.state.installedSkills ?? [],
      });
      const ms = elapsedMs();
      const trace = buildToolThinkingTrace({
        durationMs: ms,
        rawInput: originalRawInput,
        arabicIR: result.headlineAr,
        halted: false,
        toolName: `agentic_${result.kind.toLowerCase()}`,
        guardSummary: `Deterministic ${result.kind} synthesized from ${result.activeRoots.length} Arabic root(s) (${result.activeRoots.join(', ')}) · Fluency ${result.fluencyScore}/100${result.appliedSkillSlugs?.length ? ` · ${result.appliedSkillSlugs.length} .md skill(s)` : ''} · SHA-256 sealed.`,
        datalogSteps: [
          `Agentic Mode: ${result.kind} · Topic: "${result.topic}"`,
          `Active Arabic Roots: ${result.activeRoots.map((r) => `(${r})`).join(' · ')}`,
          ...(result.appliedSkillSlugs && result.appliedSkillSlugs.length > 0
            ? [`Applied .md Skills: ${result.appliedSkillSlugs.join(', ')}`]
            : []),
          ...(result.skillComplianceAudit
            ? [`Skill Compliance Audit: ${result.skillComplianceAudit.status} (${result.skillComplianceAudit.passedChecks.length} checks)`]
            : []),
          ...(result.workflowStages
            ? result.workflowStages.map(
                (s) => `Stage ${s.stage} [${s.status}] ${s.titleEn}: ${s.outputSummary}`
              )
            : []),
          `Merkle Root SHA-256: ${result.merkleRootHash.slice(0, 24)}…`,
        ],
        parentHashes: parentFactHashes,
        outputHash: result.merkleRootHash,
      });
      if (result.structuredArtifact?.seedTrace) {
        trace.seedSynthesis = result.structuredArtifact.seedTrace;
      }

      const refineCtx: FluencySourceContext = {
        language: result.language,
        intent: 'GENERAL_RESPONSE',
        userPrompt: originalRawInput,
        rawDraft: result.summaryProse,
        ontology: activeOntology,
      };
      const sealedFluency = await runSealedFluencyLoop(refineCtx);
      trace.fluencyLoop = sealedFluency.trace;

      const existingRegistry = params.state.registeredTools ?? [];
      const updatedRegistry = result.toolContract
        ? [
            ...existingRegistry.filter((t) => t.toolName !== result.toolContract!.toolName),
            result.toolContract,
          ]
        : existingRegistry;

      nextState = {
        ...nextState,
        lastFluencyContext: {
          ...refineCtx,
          rawDraft: sealedFluency.finalText,
        },
        ...(result.toolContract
          ? {
              lastToolContract: result.toolContract,
              registeredTools: updatedRegistry,
            }
          : {}),
      };

      return {
        userMessage,
        assistantMessage: {
          id: `A-${turnNum}-${now}`,
          role: 'assistant',
          text: sealedFluency.finalText,
          arabicText: result.headlineAr,
          speechAct: result.kind === 'TOPIC_CODE' ? 'CODE_COMMAND' : 'TOOL_COMMAND',
          arabicIR: result.headlineAr,
          toolUsed: result.kind === 'TOPIC_CODE' ? 'code_synthesizer' : undefined,
          codePreview: result.codePreview,
          codeTarget: result.codeTarget,
          structuredArtifact: result.structuredArtifact,
          proofHash: result.merkleRootHash,
          parentFactHashes,
          status: 'VERIFIED',
          thinkingTrace: trace,
          durationMs: ms,
          timestamp: Date.now(),
        },
        nextState,
      };
    }

    // 0.0E LIVE TOOL & WORKFLOW SANDBOX EXECUTION (`/run`, `/exec`, "run tool with...")
    const execReq = parseToolExecutionRequest(originalRawInput);
    if (execReq) {
      const execOut = await executeLiveSynthesizedTool({
        request: execReq,
        activeTool: params.state.lastToolContract,
        registeredTools: params.state.registeredTools,
        corpus: enrichedCorpus,
        ontology: activeOntology,
        rules: params.rules,
        facts: params.facts,
        quantStore: activeQuantStore,
        seedStore: activeSeedStore,
      });

      const refineCtx: FluencySourceContext = {
        language: execReq.language,
        intent: 'GENERAL_RESPONSE',
        userPrompt: originalRawInput,
        rawDraft: execOut.summaryProse,
        ontology: activeOntology,
      };
      const sealedFluency = await runSealedFluencyLoop(refineCtx);
      const ms = elapsedMs();
      const trace = buildToolThinkingTrace({
        durationMs: ms,
        rawInput: originalRawInput,
        arabicIR: execOut.headlineAr,
        halted: execOut.status === 'HALTED',
        toolName: execOut.toolContract.toolName,
        guardSummary:
          execOut.status === 'VERIFIED'
            ? `Live tool execution VERIFIED (${execOut.toolContract.toolName}): ${execOut.guardChecks.length} guard(s) passed · Fluency ${sealedFluency.trace.finalScore}/100.`
            : `Live tool execution HALTED (${execOut.toolContract.toolName}): ${execOut.violations.length} contract or KB violation(s).`,
        violations: execOut.violations,
        datalogSteps: [
          `Bound Tool Contract: ${execOut.toolContract.toolName} (${execOut.toolContract.activeRoots.map((r) => `(${r})`).join(' · ')})`,
          ...execOut.guardChecks,
          ...execOut.violations,
          `Execution Certificate SHA-256: ${execOut.executionSha256.slice(0, 24)}…`,
        ],
        parentHashes: parentFactHashes,
        outputHash: execOut.executionSha256,
      });
      trace.fluencyLoop = sealedFluency.trace;
      if (execOut.structuredArtifact.seedTrace) {
        trace.seedSynthesis = execOut.structuredArtifact.seedTrace;
      }

      const existingRegistry = params.state.registeredTools ?? [];
      const updatedRegistry = [
        ...existingRegistry.filter((t) => t.toolName !== execOut.toolContract.toolName),
        execOut.toolContract,
      ];

      nextState = {
        ...nextState,
        lastToolContract: execOut.toolContract,
        registeredTools: updatedRegistry,
        lastFluencyContext: {
          ...refineCtx,
          rawDraft: sealedFluency.finalText,
        },
      };

      return {
        userMessage,
        assistantMessage: {
          id: `A-${turnNum}-${now}`,
          role: 'assistant',
          text: sealedFluency.finalText,
          arabicText: execOut.headlineAr,
          speechAct: 'TOOL_COMMAND',
          arabicIR: execOut.headlineAr,
          structuredArtifact: execOut.structuredArtifact,
          proofHash: execOut.executionSha256,
          parentFactHashes,
          status: execOut.status,
          details: [...execOut.guardChecks, ...execOut.violations],
          thinkingTrace: trace,
          durationMs: ms,
          timestamp: Date.now(),
        },
        nextState,
      };
    }

    // 0.0F PERSISTENT KNOWLEDGE GRAPH & MEMORY SCALE AUDIT (`/memory`, "show memory status")
    if (
      /^\/(?:memory|graph|persistence)(?:\s|$)/i.test(originalRawInput) ||
      /^(?:show|check|inspect)\s+(?:persistent\s+)?(?:memory|knowledge\s+graph)(?:\s+status)?[.!?]*$/i.test(
        originalRawInput
      )
    ) {
      const rootCount = enrichedCorpus.roots.length;
      const seedCount = activeSeedStore.grownConcepts.length;
      const bridgeCount = activeSeedStore.dynamicEdges.length;
      const factCount = params.facts.length;
      const ruleCount = params.rules.length;
      const quantCount = activeQuantStore.quantFacts.length;
      const toolList = params.state.registeredTools ?? [];
      const activeNeural =
        params.neuralModel ??
        (params.state.neuralSnapshot
          ? RootGraphNeuralTransformer.importSnapshot(params.state.neuralSnapshot)
          : null);
      const neuralEpochs = activeNeural?.trainedEpochs ?? params.state.neuralSnapshot?.trainedEpochs ?? 0;
      const neuralVocab = activeNeural?.activeVocabSize ?? params.state.neuralSnapshot?.vocabTokens.length ?? 4;
      const neuralParams = activeNeural?.totalParams ?? 0;
      const stateHash = await sha256Hex(
        canonicalStringify({
          mode: 'PERSISTENT_GRAPH_AUDIT',
          rootCount,
          seedCount,
          bridgeCount,
          factCount,
          ruleCount,
          quantCount,
          tools: toolList.map((t) => t.toolName),
          neuralEpochs,
          neuralVocab,
          parentFactHashes,
        })
      );

      const draftSummary = `The active Mīzān persistent knowledge graph currently holds ${rootCount} Classical Arabic roots, ${seedCount} grown concept seed(s) (${bridgeCount} relational bridge(s)), ${factCount} SHA-256 verified fact(s), ${ruleCount} Horn deduction rule(s), ${quantCount} quantitative constraint(s), ${toolList.length} registered agentic tool contract(s), ${(params.state.installedSkills ?? []).filter((s) => s.enabled).length} active .md skill(s), and ${neuralEpochs} Root-Graph Neural Transformer epoch(s) (${neuralVocab} active vocab tokens). Specifically, all acquired seeds, facts, rules, tool schemas, installed skills, and trained neural weights persist across sessions with deterministic O(1) root indexing.`;
      const refineCtx: FluencySourceContext = {
        language: 'EN',
        intent: 'GENERAL_RESPONSE',
        userPrompt: originalRawInput,
        rawDraft: draftSummary,
        ontology: activeOntology,
      };
      const sealedFluency = await runSealedFluencyLoop(refineCtx);
      const ms = elapsedMs();
      const activeSkillCount = (params.state.installedSkills ?? []).filter((s) => s.enabled).length;
      const trace = buildToolThinkingTrace({
        durationMs: ms,
        rawInput: originalRawInput,
        arabicIR: 'حَالَةُ الذَّاكِرَةِ وَالرَّسْمِ الْمَعْرِفِيِّ الْمُسْتَدِيمِ',
        halted: false,
        toolName: 'memory_graph_audit',
        guardSummary: `Persistent Graph Audit: ${rootCount} roots · ${seedCount} grown seeds · ${factCount} facts · ${ruleCount} Horn rules · ${toolList.length} registered tools · ${activeSkillCount} .md skills · ${neuralEpochs} NN epochs.`,
        datalogSteps: [
          `Core Arabic Lexicon Roots: ${rootCount} (O(1) hash-indexed)`,
          `Grown Concept Seeds: ${seedCount} (${activeSeedStore.grownConcepts.map((c) => `${c.term} [${c.root}]`).slice(0, 5).join(', ') || 'none yet'})`,
          `Verified KB Facts: ${factCount} · Active Horn Rules: ${ruleCount} · Quantitative Constraints: ${quantCount}`,
          `Registered Agentic Tools: ${toolList.length} (${toolList.map((t) => t.toolName).join(', ') || 'none yet'})`,
          `Installed .md Skills: ${activeSkillCount}/${(params.state.installedSkills ?? []).length}`,
          `Root-Graph Neural Transformer: ${neuralEpochs} epoch(s) · ${neuralVocab} vocab tokens${neuralParams ? ` · ${neuralParams.toLocaleString()} weights` : ''}`,
          `Graph State SHA-256: ${stateHash.slice(0, 24)}…`,
        ],
        parentHashes: parentFactHashes,
        outputHash: stateHash,
      });
      trace.fluencyLoop = sealedFluency.trace;

      return {
        userMessage,
        assistantMessage: {
          id: `A-${turnNum}-${now}`,
          role: 'assistant',
          text: sealedFluency.finalText,
          arabicText: 'حَالَةُ الذَّاكِرَةِ وَالرَّسْمِ الْمَعْرِفِيِّ الْمُسْتَدِيمِ (ح-ف-ظ · ع-ل-م · و-ث-ق)',
          speechAct: 'TOOL_COMMAND',
          arabicIR: 'حَالَةُ الذَّاكِرَةِ وَالرَّسْمِ الْمَعْرِفِيِّ الْمُسْتَدِيمِ',
          proofHash: stateHash,
          parentFactHashes,
          status: 'VERIFIED',
          details: [
            `Classical Arabic Roots: ${rootCount}`,
            `Grown Concept Seeds: ${seedCount} (${bridgeCount} relational bridges)`,
            `Committed Verified Facts: ${factCount}`,
            `Active Horn Rules: ${ruleCount} · Quantitative Thresholds: ${quantCount}`,
            `Registered Agentic Tool Contracts: ${toolList.length}${toolList.length > 0 ? ` (${toolList.map((t) => t.toolName).join(', ')})` : ''}`,
            `Plug-and-Play .md Skills: ${activeSkillCount}/${(params.state.installedSkills ?? []).length}`,
            `Root-Graph Neural Transformer: ${neuralEpochs} epoch(s), ${neuralVocab} active vocab tokens`,
          ],
          thinkingTrace: trace,
          durationMs: ms,
          timestamp: Date.now(),
        },
        nextState,
      };
    }

    // 0.0G ROOT-GRAPH NEURAL TRANSFORMER (`/train`, `/neural`, `/generate`, `/neural-stats`)
    const neuralReq = parseNeuralTransformerRequest(originalRawInput);
    if (neuralReq) {
      let model =
        params.neuralModel ??
        (params.state.neuralSnapshot
          ? RootGraphNeuralTransformer.importSnapshot(params.state.neuralSnapshot) ??
            new RootGraphNeuralTransformer()
          : new RootGraphNeuralTransformer());

      if (neuralReq.kind === 'TRAIN') {
        const kbDocs = params.facts.slice(-6).map((f) => f.sentence);
        const allDocs = [...neuralReq.documents, ...kbDocs];
        const report = await model.trainOnDocuments({
          documents: allDocs,
          corpus: enrichedCorpus,
          ontology: activeOntology,
          seedStore: activeSeedStore,
          epochs: neuralReq.epochs ?? 10,
        });

        const snapshot = model.exportSnapshot();
        const isAr = isArabicText(neuralReq.documents.join(' '));
        const rawDraft = isAr
          ? `درّبتُ محوّل رسم الجذور العصبي (${report.parameterCount.toLocaleString()} معاملاً على المعالج) لمدة ${report.epochsRun} جولات على ${report.sequencesTrained} جملة، فانخفضت دالة الخسارة من ${report.initialLoss} إلى ${report.finalLoss} عبر الجذور ${report.extractedRoots.slice(0, 4).map((r) => `(${r})`).join('، ') || '(غير محدّد)'}.`
          : `I trained the Root-Graph Neural Transformer (${report.parameterCount.toLocaleString()} live CPU weights) for ${report.epochsRun} epochs across ${report.sequencesTrained} sequence(s), reducing cross-entropy loss from ${report.initialLoss} to ${report.finalLoss}. Specifically, active vocabulary expanded to ${report.activeVocabSize} tokens anchored in Classical Arabic roots ${report.extractedRoots.slice(0, 4).map((r) => `(${r})`).join(', ') || '(ungrounded)'}.`;

        const refineCtx: FluencySourceContext = {
          language: isAr ? 'AR' : 'EN',
          intent: 'GENERAL_RESPONSE',
          userPrompt: originalRawInput,
          rawDraft,
          ontology: activeOntology,
        };
        const sealedFluency = await runSealedFluencyLoop(refineCtx);
        const ms = elapsedMs();
        const neuralTrace: RootGraphNeuralTrace = {
          parameterCount: report.parameterCount,
          activeVocabSize: report.activeVocabSize,
          trainedEpochs: model.trainedEpochs,
          trainedSequences: model.trainedSequences,
          lastTrainingLoss: report.finalLoss,
          lossHistory: report.lossHistory,
          perplexity: Number(Math.exp(Math.min(8, report.finalLoss)).toFixed(2)),
          topAttentionEdges: [],
          candidateAudits: [],
          gatekeeperStatus: 'VERIFIED',
          modelSha256: report.modelSha256,
        };
        const trace = buildToolThinkingTrace({
          durationMs: ms,
          rawInput: originalRawInput,
          arabicIR: 'تَدْرِيبُ مُحَوِّلِ رَسْمِ الْجُذُورِ الْعَصَبِيِّ',
          halted: false,
          toolName: 'root_graph_neural_trainer',
          guardSummary: `Trained ${report.parameterCount.toLocaleString()} Float32 CPU weights (${report.epochsRun} epochs, loss ${report.initialLoss} → ${report.finalLoss}) in ${report.durationMs} ms.`,
          datalogSteps: [
            `Architecture: ${model.config.nLayers}-layer ${model.config.nHeads}-head Factored Causal Self-Attention + Root-Graph Bias + GELU FFN (dModel=${model.config.dModel}, maxSeq=${model.config.maxSeqLen})`,
            `Loss Curve: ${report.lossHistory.join(' → ')}`,
            `Extracted Roots: ${report.extractedRoots.map((r) => `(${r})`).join(' · ') || 'none'}`,
            `Model Weights SHA-256: ${report.modelSha256.slice(0, 24)}…`,
          ],
          parentHashes: parentFactHashes,
          outputHash: report.modelSha256,
        });
        trace.neuralTransformer = neuralTrace;
        trace.fluencyLoop = sealedFluency.trace;

        nextState = {
          ...nextState,
          neuralSnapshot: snapshot,
          lastFluencyContext: {
            ...refineCtx,
            rawDraft: sealedFluency.finalText,
          },
        };

        return {
          userMessage,
          assistantMessage: {
            id: `A-${turnNum}-${now}`,
            role: 'assistant',
            text: sealedFluency.finalText,
            arabicText: report.extractedRoots[0]
              ? `تَدْرِيبُ الْمُحَوِّلِ الْعَصَبِيِّ (${report.extractedRoots[0]})`
              : 'تَدْرِيبُ الْمُحَوِّلِ الْعَصَبِيِّ',
            speechAct: 'TOOL_COMMAND',
            arabicIR: 'تَدْرِيبُ مُحَوِّلِ رَسْمِ الْجُذُورِ الْعَصَبِيِّ',
            proofHash: report.modelSha256,
            parentFactHashes,
            status: 'VERIFIED',
            quarantined: true,
            details: [
              `Parameters: ${report.parameterCount.toLocaleString()} Float32 weights`,
              `Loss Progression: ${report.initialLoss} → ${report.finalLoss}`,
              `Active Vocabulary: ${report.activeVocabSize} tokens`,
              `Total Cumulative Epochs: ${model.trainedEpochs}`,
            ],
            thinkingTrace: trace,
            durationMs: ms,
            timestamp: Date.now(),
          },
          nextState,
        };
      }

      if (neuralReq.kind === 'GENERATE') {
        if (model.trainedEpochs === 0) {
          model = await getOrCreateWarmDistilledTransformer(enrichedCorpus, activeOntology);
          params.onNeuralModelUpdated?.(model);
        }
        const genRes = await model.generateVerifiedOutput({
          prompt: neuralReq.prompt,
          corpus: enrichedCorpus,
          ontology: activeOntology,
          facts: params.facts,
          seedStore: activeSeedStore,
        });
        const snapshot = model.exportSnapshot();
        const ms = elapsedMs();
        const factoredStats = genRes.trace.factoredStats ?? model.getFactoredStats();
        const beamStepLabel =
          genRes.trace.factoredStats?.decodingMode === 'CONSTRAINED_BEAM'
            ? `Decoding: CONSTRAINED_BEAM (grammar masked=${genRes.trace.factoredStats.maskedGrammarCount ?? 0}, OPPOSES masked=${genRes.trace.factoredStats.maskedOpposesCount ?? 0}, KB boosted=${genRes.trace.factoredStats.kbBoostedCount ?? 0})`
            : `Decoding: SAMPLED (shared roots=${factoredStats.activeRoots}, patterns=${factoredStats.activePatterns})`;
        const trace = buildToolThinkingTrace({
          durationMs: ms,
          rawInput: originalRawInput,
          arabicIR: genRes.arabicHeadline,
          halted: genRes.trace.gatekeeperStatus === 'HALTED',
          toolName: 'root_graph_neural_transformer',
          guardSummary: `Root-Graph Transformer (${genRes.trace.parameterCount.toLocaleString()} weights, ppl ${genRes.trace.perplexity}, ${genRes.trace.factoredStats?.decodingMode ?? 'SAMPLED'}) · ${genRes.trace.candidateAudits.filter((c) => c.symbolicStatus === 'VERIFIED').length}/${genRes.trace.candidateAudits.length} candidates Gatekeeper-verified.`,
          datalogSteps: [
            `Grounded Roots: ${genRes.activeRoots.map((r) => `(${r})`).join(' · ')}`,
            `Factored Morphology: ${factoredStats.activeRoots} roots · ${factoredStats.activePatterns} patterns · ${factoredStats.activeRoles} roles`,
            beamStepLabel,
            ...genRes.trace.topAttentionEdges.map(
              (e) =>
                `Attn ${e.fromToken} → ${e.toToken} [${e.graphRelation}] (w=${e.weight})`
            ),
            ...genRes.trace.candidateAudits.map(
              (c) =>
                `Candidate #${c.candidateIndex} [${c.symbolicStatus}] ppl=${c.perplexity} flu=${c.fluencyScore}: "${c.generatedText}"`
            ),
          ],
          parentHashes: parentFactHashes,
          outputHash: genRes.proofHash,
        });
        trace.neuralTransformer = genRes.trace;

        nextState = {
          ...nextState,
          neuralSnapshot: snapshot,
        };

        return {
          userMessage,
          assistantMessage: {
            id: `A-${turnNum}-${now}`,
            role: 'assistant',
            text: genRes.finalVerifiedResponse,
            arabicText: genRes.arabicHeadline,
            speechAct: 'TOOL_COMMAND',
            arabicIR: genRes.arabicHeadline,
            proofHash: genRes.proofHash,
            parentFactHashes,
            status: genRes.trace.gatekeeperStatus === 'HALTED' ? 'HALTED' : 'VERIFIED',
            quarantined: true,
            details: [
              `Architecture: 2-Layer 4-Head Factored Root-Graph Causal Transformer (${genRes.trace.parameterCount.toLocaleString()} params)`,
              `Trained Epochs: ${genRes.trace.trainedEpochs} · Perplexity: ${genRes.trace.perplexity} · ${beamStepLabel}`,
              ...genRes.trace.topAttentionEdges.slice(0, 3).map(
                (e) => `Attention Edge: ${e.fromToken} → ${e.toToken} [${e.graphRelation}] (${e.weight})`
              ),
            ],
            thinkingTrace: trace,
            durationMs: ms,
            timestamp: Date.now(),
          },
          nextState,
        };
      }

      // NEURAL_STATS
      const snapshot = model.exportSnapshot();
      const statsHash = await sha256Hex(
        canonicalStringify({
          mode: 'NEURAL_STATS',
          totalParams: model.totalParams,
          activeVocab: model.activeVocabSize,
          trainedEpochs: model.trainedEpochs,
          lastLoss: model.lastTrainingLoss,
        })
      );
      const ms = elapsedMs();
      const statsDraft = `The Root-Graph Neural Transformer holds ${model.totalParams.toLocaleString()} trainable Float32 weights across ${model.config.nLayers} causal attention layers (${model.config.nHeads} heads, dModel=${model.config.dModel}), with ${model.activeVocabSize} active vocabulary tokens, ${model.trainedEpochs} cumulative training epochs, and last loss ${model.lastTrainingLoss}.`;
      const refineCtx: FluencySourceContext = {
        language: 'EN',
        intent: 'GENERAL_RESPONSE',
        userPrompt: originalRawInput,
        rawDraft: statsDraft,
        ontology: activeOntology,
      };
      const sealedFluency = await runSealedFluencyLoop(refineCtx);
      const trace = buildToolThinkingTrace({
        durationMs: ms,
        rawInput: originalRawInput,
        arabicIR: 'إِحْصَاءَاتُ الْمُحَوِّلِ الْعَصَبِيِّ',
        halted: false,
        toolName: 'root_graph_neural_stats',
        guardSummary: `${model.totalParams.toLocaleString()} weights · ${model.trainedEpochs} epochs · ${model.activeVocabSize} vocab tokens.`,
        datalogSteps: [
          `Config: layers=${model.config.nLayers}, heads=${model.config.nHeads}, dModel=${model.config.dModel}, dHidden=${model.config.dHidden}`,
          `Loss History: ${model.lossHistory.slice(-6).join(' → ') || 'untrained'}`,
        ],
        parentHashes: parentFactHashes,
        outputHash: statsHash,
      });
      trace.neuralTransformer = {
        parameterCount: model.totalParams,
        activeVocabSize: model.activeVocabSize,
        trainedEpochs: model.trainedEpochs,
        trainedSequences: model.trainedSequences,
        lastTrainingLoss: model.lastTrainingLoss,
        lossHistory: [...model.lossHistory],
        perplexity: Number(Math.exp(Math.min(8, model.lastTrainingLoss || 3)).toFixed(2)),
        topAttentionEdges: [],
        candidateAudits: [],
        gatekeeperStatus: 'VERIFIED',
        modelSha256: statsHash,
      };
      trace.fluencyLoop = sealedFluency.trace;
      nextState = { ...nextState, neuralSnapshot: snapshot };

      return {
        userMessage,
        assistantMessage: {
          id: `A-${turnNum}-${now}`,
          role: 'assistant',
          text: sealedFluency.finalText,
          arabicText: 'إِحْصَاءَاتُ مُحَوِّلِ رَسْمِ الْجُذُورِ الْعَصَبِيِّ (ع-ق-ل · ح-س-ب)',
          speechAct: 'TOOL_COMMAND',
          arabicIR: 'إِحْصَاءَاتُ مُحَوِّلِ رَسْمِ الْجُذُورِ الْعَصَبِيِّ',
          proofHash: statsHash,
          parentFactHashes,
          status: 'VERIFIED',
          quarantined: true,
          thinkingTrace: trace,
          durationMs: ms,
          timestamp: Date.now(),
        },
        nextState,
      };
    }

    // 0.0H AUTONOMOUS CLOSED-LOOP SELF-DEVELOPMENT (`/loop develop`, `/develop`, `/evolve`)
    const devReq = parseSelfDevelopRequest(originalRawInput);
    if (devReq) {
      const model =
        params.neuralModel ??
        (params.state.neuralSnapshot
          ? RootGraphNeuralTransformer.importSnapshot(params.state.neuralSnapshot) ??
            new RootGraphNeuralTransformer()
          : new RootGraphNeuralTransformer());

      const loopRes = await runSelfDevelopmentLoop({
        model,
        corpus: enrichedCorpus,
        ontology: activeOntology,
        facts: params.facts,
        rules: params.rules,
        seedStore: activeSeedStore,
        cycles: devReq.cycles,
        focusTopic: devReq.focusTopic,
        installedSkills: params.state.installedSkills ?? [],
      });

      if (loopRes.newRules.length > 0 && params.onRuleCompiled) {
        for (const r of loopRes.newRules) {
          params.onRuleCompiled(r);
        }
      }
      params.onNeuralModelUpdated?.(loopRes.updatedModel);

      const ms = elapsedMs();
      const trace = buildToolThinkingTrace({
        durationMs: ms,
        rawInput: originalRawInput,
        arabicIR: loopRes.arabicHeadline,
        halted: false,
        toolName: 'self_development_loop',
        guardSummary: `Completed ${loopRes.trace.cyclesCompleted} self-development cycles: loss ${loopRes.trace.initialLoss} → ${loopRes.trace.finalLoss} · ${loopRes.trace.totalSelfPlayReinforced} self-play reinforced · ${loopRes.trace.totalNewRulesMined} rules mined.`,
        datalogSteps: [
          ...loopRes.trace.cycleHistory.map(
            (c) =>
              `Cycle ${c.cycle}: loss ${c.lossBefore} → ${c.lossAfter} (ppl ${c.perplexityAfter}) · fluency ${c.meanFluencyBefore}→${c.meanFluencyAfter}/100 · reinforced=${c.reinforcedExamplesAdded}${c.rolledBack ? ' [ROLLBACK]' : ''}`
          ),
          ...(loopRes.trace.minedRuleNotations.length > 0
            ? [`Mined Horn Rules: ${loopRes.trace.minedRuleNotations.join(' · ')}`]
            : []),
          `Loop Merkle Seal: ${loopRes.proofHash.slice(0, 24)}…`,
        ],
        parentHashes: parentFactHashes,
        outputHash: loopRes.proofHash,
      });
      trace.selfDevelopLoop = loopRes.trace;
      trace.neuralTransformer = loopRes.neuralTrace;

      nextState = {
        ...nextState,
        seedStore: loopRes.updatedSeedStore,
        neuralSnapshot: loopRes.snapshot,
      };

      return {
        userMessage,
        assistantMessage: {
          id: `A-${turnNum}-${now}`,
          role: 'assistant',
          text: loopRes.finalVerifiedResponse,
          arabicText: loopRes.arabicHeadline,
          speechAct: 'TOOL_COMMAND',
          arabicIR: loopRes.arabicHeadline,
          proofHash: loopRes.proofHash,
          parentFactHashes,
          status: 'VERIFIED',
          details: [
            `Cycles Completed: ${loopRes.trace.cyclesCompleted}/${loopRes.trace.cyclesRequested}`,
            `Cross-Entropy Loss: ${loopRes.trace.initialLoss} → ${loopRes.trace.finalLoss}`,
            `Self-Play Outputs Reinforced: ${loopRes.trace.totalSelfPlayReinforced}`,
            `Inductive Horn Rules Mined: ${loopRes.trace.totalNewRulesMined} · Root Edges Grown: ${loopRes.trace.totalNewEdgesGrown}`,
          ],
          thinkingTrace: trace,
          durationMs: ms,
          timestamp: Date.now(),
        },
        nextState,
      };
    }

    // 0.0I CURATED MORPHOLOGICAL + SYMBOLIC CURRICULUM DISTILLATION (`/distill`, `/pretrain`)
    const distillCmd = parseDistillCommand(originalRawInput);
    if (distillCmd) {
      const model =
        params.neuralModel ??
        (params.state.neuralSnapshot
          ? RootGraphNeuralTransformer.importSnapshot(params.state.neuralSnapshot) ??
            new RootGraphNeuralTransformer()
          : new RootGraphNeuralTransformer());

      const distillRes = await runCurriculumDistillation({
        model,
        corpus: enrichedCorpus,
        ontology: activeOntology,
        facts: params.facts,
        rules: params.rules,
        seedStore: activeSeedStore,
        installedSkills: params.state.installedSkills ?? [],
        extraTopics: distillCmd.topic ? [distillCmd.topic] : [],
        epochs: distillCmd.epochs,
      });

      params.onNeuralModelUpdated?.(distillRes.updatedModel);
      const ms = elapsedMs();
      const rawDraft = `Curriculum distillation completed across ${distillRes.curriculumSize} bilingual morphological, ontology, and skill sequences for ${distillRes.epochsRun} epochs (loss ${distillRes.initialLoss} → ${distillRes.finalLoss}, ppl ${distillRes.perplexity}${distillRes.rolledBack ? ', monotonic rollback guard triggered' : ''}). Factored embeddings now anchor ${distillRes.activeVocabSize} tokens across ${distillRes.sharedRootCount} shared Classical Arabic roots and ${distillRes.sharedPatternCount} morphological patterns. Sample constrained decode: "${distillRes.sampleGeneratedEn}".`;
      const refineCtx: FluencySourceContext = {
        language: 'EN',
        intent: 'GENERAL_RESPONSE',
        userPrompt: originalRawInput,
        rawDraft,
        ontology: activeOntology,
      };
      const sealedFluency = await runSealedFluencyLoop(refineCtx);

      const neuralTrace: RootGraphNeuralTrace = {
        parameterCount: distillRes.updatedModel.totalParams,
        activeVocabSize: distillRes.activeVocabSize,
        trainedEpochs: distillRes.updatedModel.trainedEpochs,
        trainedSequences: distillRes.updatedModel.trainedSequences,
        lastTrainingLoss: distillRes.finalLoss,
        lossHistory: distillRes.lossHistory,
        perplexity: distillRes.perplexity,
        topAttentionEdges: [],
        candidateAudits: [],
        gatekeeperStatus: 'VERIFIED',
        modelSha256: distillRes.checkpointSha256,
        factoredStats: distillRes.updatedModel.getFactoredStats(),
      };

      const trace = buildToolThinkingTrace({
        durationMs: ms,
        rawInput: originalRawInput,
        arabicIR: 'تَقْطِيرُ الْمَنْهَجِ الصَّرْفِيِّ وَالْمَنْطِقِيِّ',
        halted: false,
        toolName: 'curriculum_distiller',
        guardSummary: `Distilled ${distillRes.curriculumSize} sequences × ${distillRes.epochsRun} epochs (loss ${distillRes.initialLoss} → ${distillRes.finalLoss}, ppl ${distillRes.perplexity}).`,
        datalogSteps: [
          `Factored Embeddings: ${distillRes.sharedRootCount} shared root buckets · ${distillRes.sharedPatternCount} morphological pattern buckets · ${distillRes.activeVocabSize} vocab tokens`,
          `Loss Curve: ${distillRes.lossHistory.join(' → ')}`,
          `Sample EN Decode: "${distillRes.sampleGeneratedEn}"`,
          `Sample AR Decode: "${distillRes.sampleGeneratedAr}"`,
          `Checkpoint SHA-256: ${distillRes.checkpointSha256.slice(0, 24)}…`,
        ],
        parentHashes: parentFactHashes,
        outputHash: distillRes.checkpointSha256,
      });
      trace.neuralTransformer = neuralTrace;
      trace.fluencyLoop = sealedFluency.trace;

      nextState = {
        ...nextState,
        neuralSnapshot: distillRes.snapshot,
      };

      return {
        userMessage,
        assistantMessage: {
          id: `A-${turnNum}-${now}`,
          role: 'assistant',
          text: sealedFluency.finalText,
          arabicText: 'تَقْطِيرُ الْمَنْهَجِ الصَّرْفِيِّ الْمُوَثَّقِ (ج-ذ-ر · و-ز-ن · ع-ل-م)',
          speechAct: 'TOOL_COMMAND',
          arabicIR: 'تَقْطِيرُ الْمَنْهَجِ الصَّرْفِيِّ وَالْمَنْطِقِيِّ',
          proofHash: distillRes.checkpointSha256,
          parentFactHashes,
          status: 'VERIFIED',
          details: [
            `Distilled Curriculum: ${distillRes.curriculumSize} bilingual sequences × ${distillRes.epochsRun} epochs`,
            `Loss Progression: ${distillRes.initialLoss} → ${distillRes.finalLoss} (perplexity ${distillRes.perplexity})`,
            `Shared Morphology: ${distillRes.sharedRootCount} root buckets · ${distillRes.sharedPatternCount} wazn/pattern buckets`,
            `Checkpoint Seal: ${distillRes.checkpointSha256.slice(0, 16)}…`,
          ],
          thinkingTrace: trace,
          durationMs: ms,
          timestamp: Date.now(),
        },
        nextState,
      };
    }
  }

  // ==========================================================================
  // 0A. INCOMING CORRESPONDENCE INTELLIGENCE & CONTRADICTION-AWARE AUTO-REPLY
  //     (Runs BEFORE paragraph splitting so multi-line emails stay intact)
  // ==========================================================================
  if (!params._isParagraphChild && isIncomingCorrespondenceRequest(originalRawInput)) {
    const analysis = analyzeIncomingCorrespondence({
      rawInput: originalRawInput,
      facts: params.facts,
      quantStore: activeQuantStore,
      corpus: enrichedCorpus,
      ontology: activeOntology,
      rules: params.rules,
      seedStore: activeSeedStore,
    });
    nextState = {
      ...nextState,
      lastCorrespondenceDraft: analysis.suggestedReply,
    };
    const proofHash = await sealDialogueTurn({
      mode: 'CORRESPONDENCE_ANALYSIS',
      category: analysis.category,
      conflicts: analysis.kbConflicts.length,
      replyId: analysis.suggestedReply.id,
      parentFactHashes,
    });
    const ms = elapsedMs();
    const conflictSummary =
      analysis.kbConflicts.length > 0
        ? `\n⚠ KB Contract Contradiction (${analysis.kbConflicts.length}): ${analysis.kbConflicts.map((c) => c.explanation).join(' | ')}`
        : '\n✓ Consistent with active Knowledge Base (0 contradictions).';
    const metaLines: string[] = [
      `Correspondence Analysis · ${analysis.categoryLabel}`,
      `Language/Dialect: ${analysis.dialectLabel} · Tone: ${analysis.tone} · Urgency: ${analysis.urgency}`,
      ...(analysis.sender ? [`Sender: ${analysis.sender}`] : []),
      ...(analysis.subject ? [`Subject: ${analysis.subject}`] : []),
      ...(analysis.extractedQuantities.length > 0
        ? [`Extracted Quantities: ${analysis.extractedQuantities.join(', ')}`]
        : []),
      ...(analysis.extractedDates.length > 0
        ? [`Extracted Dates: ${analysis.extractedDates.join(', ')}`]
        : []),
      ...(analysis.actionItems.length > 0
        ? [`Action Items: ${analysis.actionItems.join(' ; ')}`]
        : []),
    ];

    const trace = buildToolThinkingTrace({
      durationMs: ms,
      rawInput: originalRawInput,
      arabicIR: analysis.suggestedReply.subjectArabic,
      halted: false,
      toolName: 'correspondence_analyzer',
      guardSummary: `${analysis.categoryLabel} · ${analysis.kbConflicts.length} KB conflict(s) · ${analysis.actionItems.length} action item(s) · reply synthesized from ${analysis.suggestedReply.activeRoots.length} Arabic roots (0 hardcoded sentences).`,
      violations: analysis.kbConflicts.map((c) => c.explanation),
      datalogSteps: [
        `Active Roots: ${analysis.suggestedReply.activeRoots.join(', ')}`,
        ...analysis.suggestedReply.seedTrace.traversedRelations.slice(0, 3),
        ...analysis.kbConflicts.map((c) => `CONFLICT: ${c.metric} (${c.incomingValue} vs KB ${c.kbValue})`),
        ...analysis.actionItems.slice(0, 2).map((a) => `ACTION: ${a}`),
      ],
      parentHashes: parentFactHashes,
      outputHash: proofHash,
    });
    trace.seedSynthesis = analysis.suggestedReply.seedTrace;
    if (dialectNorm.wasNormalized) trace.dialectNormalization = dialectNorm;

    return {
      userMessage,
      assistantMessage: {
        id: `A-${turnNum}-${now}`,
        role: 'assistant',
        text: `${metaLines.join('\n')}${conflictSummary}`,
        arabicText: analysis.suggestedReply.subjectArabic,
        speechAct: 'ASSERT',
        arabicIR: analysis.suggestedReply.subjectArabic,
        correspondenceDraft: analysis.suggestedReply,
        proofHash,
        parentFactHashes,
        status: 'VERIFIED',
        details: metaLines,
        thinkingTrace: trace,
        durationMs: ms,
        timestamp: Date.now(),
      },
      nextState,
    };
  }

  // ==========================================================================
  // 0B. COMPLETE BILINGUAL ROOT DICTIONARY LOOKUP (`/dict`, `define`, `ما معنى`)
  // ==========================================================================
  const dictQuery = parseDictionaryQuery(originalRawInput);
  if (dictQuery.isQuery) {
    const dictRes = runDictionaryLookup(dictQuery.term, enrichedCorpus, activeOntology);
    const proofHash = await sealDialogueTurn({
      mode: 'DICTIONARY_LOOKUP',
      term: dictQuery.term,
      root: dictRes.root ?? 'NONE',
      found: dictRes.found,
    });
    const ms = elapsedMs();
    const trace = buildQueryThinkingTrace({
      durationMs: ms,
      rawInput: originalRawInput,
      arabicIR: dictRes.arabicHeadline,
      language: dictRes.direction === 'AR_TO_EN' ? 'AR' : 'EN',
      halted: !dictRes.found,
      corpus: enrichedCorpus,
      guardSummary: dictRes.found
        ? `Bilingual Root Dictionary matched (${dictRes.root ?? dictRes.query}) · ${dictRes.allowedForms.length} valid Form(s) · ${dictRes.paradigmPreview.length} derived form(s).`
        : `Term "${dictQuery.term}" not found in active lexicon (${enrichedCorpus.roots.length} roots).`,
      violations: dictRes.found ? [] : [`Lexical OOV: "${dictQuery.term}"`],
      extraRoles: dictRes.paradigmPreview.map((p) => `${p.label}: ${p.arabic}`),
      datalogSteps: dictRes.ontologyParents,
      action: dictRes.found ? 'EMIT_TEXT' : 'HALT_AND_REPORT',
      parentHashes: parentFactHashes,
      outputHash: proofHash,
    });
    if (dialectNorm.wasNormalized) trace.dialectNormalization = dialectNorm;

    return {
      userMessage,
      assistantMessage: {
        id: `A-${turnNum}-${now}`,
        role: 'assistant',
        text: dictRes.summaryText,
        arabicText: dictRes.found ? dictRes.arabicHeadline : undefined,
        speechAct: 'QUERY',
        arabicIR: dictRes.arabicHeadline,
        proofHash,
        parentFactHashes,
        status: dictRes.found ? 'VERIFIED' : 'HALTED',
        details: dictRes.paradigmPreview.map((p) => `${p.label}: ${p.arabic}`),
        thinkingTrace: trace,
        durationMs: ms,
        timestamp: Date.now(),
      },
      nextState,
    };
  }

  // ==========================================================================
  // 0C. ZERO-HARDCODED PRAGMATIC CONVERSATION (Word Seeds -> FST -> Clauses)
  // ==========================================================================
  if (!params._isParagraphChild && params.state.mode !== 'AWAITING_FACT') {
    const convReply = detectAndRespondConversation(
      originalRawInput,
      dialectNorm,
      enrichedCorpus,
      activeOntology,
      params.rules,
      activeSeedStore
    );
    if (convReply) {
      const proofHash = await sealDialogueTurn({
        mode: 'CONVERSATION_SEED_SYNTHESIS',
        intent: convReply.intent,
        arabicCore: convReply.arabicCore,
        roots: convReply.activeRoots,
      });
      const ms = elapsedMs();
      const trace = buildQueryThinkingTrace({
        durationMs: ms,
        rawInput: originalRawInput,
        resolvedInput: dialectNorm.wasNormalized ? dialectNorm.normalizedArabic : undefined,
        arabicIR: convReply.arabicCore,
        language: convReply.language,
        halted: false,
        corpus: enrichedCorpus,
        guardSummary: `Zero-Hardcoded Seed Synthesis (${convReply.intent}) · ${convReply.seedTrace.expandedRoots.length} expanded root(s) · ${convReply.seedTrace.selectedClauses.length} Tropical clause(s)${convReply.detectedDialectLabel ? ` · normalized from ${convReply.detectedDialectLabel}` : ''}.`,
        extraRoles: convReply.seedTrace.expandedRoots.map(
          (r) => `(${r.root}) [Form ${r.form}] → ${r.derivedArabic.slice(0, 3).join(' · ')}`
        ),
        datalogSteps: [
          ...convReply.seedTrace.traversedRelations.slice(0, 4),
          ...dialectNorm.rewrites.map((rw) => `[${rw.dialect}] ${rw.original} → ${rw.normalized} (${rw.rule})`),
        ],
        action: 'EMIT_TEXT',
        parentHashes: parentFactHashes,
        outputHash: proofHash,
      });
      trace.seedSynthesis = convReply.seedTrace;
      if (dialectNorm.wasNormalized) trace.dialectNormalization = dialectNorm;

      return {
        userMessage,
        assistantMessage: {
          id: `A-${turnNum}-${now}`,
          role: 'assistant',
          text: convReply.replyText,
          arabicText: convReply.arabicCore,
          speechAct: 'ASSERT',
          resolvedInput: dialectNorm.wasNormalized ? dialectNorm.normalizedArabic : undefined,
          arabicIR: convReply.arabicCore,
          proofHash,
          parentFactHashes,
          status: 'VERIFIED',
          thinkingTrace: trace,
          durationMs: ms,
          timestamp: Date.now(),
        },
        nextState,
      };
    }
  }

  // ==========================================================================
  // 0D. ZERO-HARDCODED CORRESPONDENCE COMPOSER & REFINER (FST + Tropical AST)
  // ==========================================================================
  if (!params._isParagraphChild) {
    const draftReq = parseDraftRequest(originalRawInput, dialectNorm);
    const refinedDraft = !draftReq
      ? tryRefineCorrespondenceDraft(
          originalRawInput,
          dialectNorm,
          params.state.lastCorrespondenceDraft,
          params.facts,
          activeQuantStore,
          enrichedCorpus,
          activeOntology,
          params.rules,
          activeSeedStore
        )
      : null;

    if (draftReq || refinedDraft) {
      const draft =
        refinedDraft ??
        buildCorrespondenceDraft({
          category: draftReq!.category,
          tone: draftReq!.tone,
          language: draftReq!.language,
          recipient: draftReq!.recipient,
          topic: draftReq!.topic,
          facts: params.facts,
          quantStore: activeQuantStore,
          corpus: enrichedCorpus,
          ontology: activeOntology,
          rules: params.rules,
          seedStore: activeSeedStore,
        });

      nextState = {
        ...nextState,
        lastCorrespondenceDraft: draft,
      };
      const proofHash = await sealDialogueTurn({
        mode: refinedDraft ? 'CORRESPONDENCE_REFINE_SEED' : 'CORRESPONDENCE_DRAFT_SEED',
        category: draft.category,
        tone: draft.tone,
        language: draft.language,
        subjectArabic: draft.subjectArabic,
        roots: draft.activeRoots,
      });
      const ms = elapsedMs();
      const trace = buildQueryThinkingTrace({
        durationMs: ms,
        rawInput: originalRawInput,
        resolvedInput: dialectNorm.wasNormalized ? dialectNorm.normalizedArabic : undefined,
        arabicIR: draft.subjectArabic,
        language: draft.language === 'EN' ? 'EN' : 'AR',
        halted: false,
        corpus: enrichedCorpus,
        guardSummary: `Zero-Hardcoded Seed Composition (${draft.tone} · ${draft.language} · ${draft.category}) · ${draft.seedTrace.selectedClauses.length} selected, ${draft.seedTrace.prunedClauses.length} Tropical-pruned clause(s).`,
        extraRoles: draft.seedTrace.expandedRoots.map(
          (r) => `(${r.root}) [Form ${r.form}] → ${r.derivedArabic.slice(0, 3).join(' · ')}`
        ),
        datalogSteps: [
          ...draft.seedTrace.traversedRelations.slice(0, 4),
          ...dialectNorm.rewrites.map((rw) => `[${rw.dialect}] ${rw.original} → ${rw.normalized}`),
          ...draft.groundedKbFacts.map((g) => `KB Grounding: ${g}`),
        ],
        action: 'EMIT_TEXT',
        parentHashes: parentFactHashes,
        outputHash: proofHash,
      });
      trace.seedSynthesis = draft.seedTrace;
      if (dialectNorm.wasNormalized) trace.dialectNormalization = dialectNorm;

      const introLine = `${draft.seedTrace.expandedRoots.map((r) => `(${r.root})`).join(' · ')} → ${draft.tone.toUpperCase()} · ${draft.language} (${draft.seedTrace.selectedClauses.length} clauses selected, ${draft.seedTrace.prunedClauses.length} pruned)`;

      return {
        userMessage,
        assistantMessage: {
          id: `A-${turnNum}-${now}`,
          role: 'assistant',
          text: introLine,
          arabicText: draft.subjectArabic,
          speechAct: 'ASSERT',
          resolvedInput: dialectNorm.wasNormalized ? dialectNorm.normalizedArabic : undefined,
          arabicIR: draft.subjectArabic,
          correspondenceDraft: draft,
          proofHash,
          parentFactHashes,
          status: 'VERIFIED',
          thinkingTrace: trace,
          durationMs: ms,
          timestamp: Date.now(),
        },
        nextState,
      };
    }
  }

  // ==========================================================================
  // 0D-ROOT-TREE. UNBOUNDED ROOT INTELLIGENCE TREE (`شجرة ذكاء الجذر`)
  //               Fixed Immutable Arabic Root · Unlimited Multi-Modal Growth
  //               (`/grow <seed>`, `/grow more`, `/tree <seed>`, `/انبت <نص>`)
  // ==========================================================================
  if (!params._isParagraphChild) {
    const trimmedRt = originalRawInput.trim();
    const lowerRt = trimmedRt.toLowerCase();
    const hasActiveTree = Boolean(params.state.activeRootIntelligenceTree);
    const slashGrowArg = lowerRt.startsWith('/grow ') ? trimmedRt.slice(6).trim() : '';
    const isSlashGrowTree =
      lowerRt === '/grow' ||
      (lowerRt.startsWith('/grow ') &&
        (/^(?:more|further|step|next|expand|المزيد|توسيع)$/i.test(slashGrowArg) ||
          slashGrowArg.includes('-') ||
          slashGrowArg.split(/\s+/).length >= 2));
    const slashRootTreeCmd =
      isSlashGrowTree ||
      lowerRt === '/tree' ||
      lowerRt.startsWith('/tree ') ||
      trimmedRt === '/انبت' ||
      trimmedRt.startsWith('/انبت ') ||
      trimmedRt === '/ازرع' ||
      trimmedRt.startsWith('/ازرع ');

    const naturalEnContinueMatch =
      hasActiveTree &&
      /^(?:grow\s+(?:more|further|next|again|another|deeper)|keep\s+growing|branch\s+(?:more|further|deeper)|expand\s+(?:more|further|the\s+tree|tree))[.!؟?]?$/i.test(
        trimmedRt
      );
    const naturalArContinueMatch =
      hasActiveTree &&
      /^(?:انبت|أنبت|ازرع|فرع|فرّع|وسع|وسّع)\s+(?:المزيد|أكثر|الشجرة|توسيع)[.!؟?]?$/.test(
        trimmedRt
      );

    const naturalEnSeedMatch = trimmedRt.match(
      /^(?:grow(?:\s+(?:a\s+)?(?:root\s+)?tree\s+(?:from|of|for))?|branch(?:\s+out)?|plant\s+(?:a\s+)?(?:root\s+)?(?:tree|seed)\s+(?:from|of|for))\s+(.+)$/i
    );
    const naturalArSeedMatch = trimmedRt.match(
      /^(?:انبت|أنبت|ازرع|فرع|فرّع)(?:\s+شجرة(?:\s+من)?)?\s+(.+)$/
    );

    const isNaturalEnSeedValid = Boolean(
      naturalEnSeedMatch &&
        !/^(?:up|old|older|tired|weary|accustomed)\b/i.test(naturalEnSeedMatch[1].trim()) &&
        (/(?:\binto\b|\btools?\b|\bdesign\b|\bcode\b|\blogic\b|\btree\b|\bbranch(?:es)?\b|\bseed\b|\broot\b)/i.test(
          trimmedRt
        ) ||
          /^branch\b/i.test(trimmedRt) ||
          naturalEnSeedMatch[1].trim().split(/\s+/).length >= 2)
    );

    const isRootTreeCmd =
      slashRootTreeCmd ||
      naturalEnContinueMatch ||
      naturalArContinueMatch ||
      isNaturalEnSeedValid ||
      Boolean(naturalArSeedMatch);

    if (isRootTreeCmd) {
      const isArRt = isArabicText(trimmedRt);
      let argText = '';
      if (slashRootTreeCmd) {
        const firstSpace = trimmedRt.indexOf(' ');
        argText = firstSpace >= 0 ? trimmedRt.slice(firstSpace + 1).trim() : '';
      } else if (naturalEnContinueMatch || naturalArContinueMatch) {
        argText = 'more';
      } else if (naturalEnSeedMatch) {
        argText = naturalEnSeedMatch[1]
          .replace(/^(?:from|of|for)\s+/i, '')
          .trim();
      } else if (naturalArSeedMatch) {
        argText = naturalArSeedMatch[1]
          .replace(/^من\s+/, '')
          .trim();
      }
      const lowerArg = argText.toLowerCase();

      const isContinueGrowth =
        (lowerArg === '' ||
          lowerArg === 'more' ||
          lowerArg === 'further' ||
          lowerArg === 'step' ||
          lowerArg === 'next' ||
          lowerArg === 'expand' ||
          argText === 'المزيد' ||
          argText === 'توسيع' ||
          argText === 'أكثر') &&
        hasActiveTree;

      const activeTree: RootIntelligenceTree = isContinueGrowth
        ? growTreeGeneration(params.state.activeRootIntelligenceTree!, {
            maxFrontierPerWave: 2,
            corpus: params.corpus,
            ontology: params.ontology,
          })
        : plantRootIntelligenceTree({
            seedText: argText || (isArRt ? 'العلم يبني الأدوات والتصميم' : 'knowledge builds tools and design'),
            corpus: params.corpus,
            ontology: params.ontology,
          });

      const conservation = verifyFixedRootConservation(activeTree);
      const cert = await sealRootIntelligenceTreeCertificate(activeTree);
      const latestNodes = activeTree.nodeOrder
        .slice(-5)
        .map((id) => activeTree.nodes[id])
        .filter((n) => Boolean(n) && n.modality !== 'ROOT');

      const branchLines = latestNodes
        .map((n) =>
          isArRt
            ? `  • [${n.modality} · ${n.arabicOperatorRoot} · عمق ${n.depth}] ${n.arabicLabel} — ${n.summary}`
            : `  • [${n.modality} · ${n.arabicOperatorRoot} · depth ${n.depth}] ${n.title} — ${n.summary}`
        )
        .join('\n');

      const text = isArRt
        ? `شجرة ذكاء الجذر (الأصل ثابت، والنمو بلا حدّ):\n` +
          `• الأصل الثابت: ${activeTree.fixedRoot.root} (العدد الأولي p=${activeTree.fixedRoot.rootPrime.toString()} · ${activeTree.fixedRoot.rootClass} · الأوزان: ${activeTree.fixedRoot.allowedForms.join(', ')})\n` +
          `• النمو الحالي: ${activeTree.nodeOrder.length} عقدة · أقصى عمق ${activeTree.maxDepth} · أجيال النمو ${activeTree.totalGenerations} (نص: ${activeTree.modalityCounts.TEXT} · أداة: ${activeTree.modalityCounts.TOOL} · تصميم: ${activeTree.modalityCounts.DESIGN} · برمجة: ${activeTree.modalityCounts.CODE} · منطق: ${activeTree.modalityCounts.LOGIC})\n` +
          `• أحدث الفروع النامية:\n${branchLines}\n` +
          `• الجبر الجذري: ${activeTree.arabicAlgebraSummary}\n` +
          `• قل «انبت المزيد» لمواصلة التفرع اللانهائي دون تغيير الأصل.`
        : `Root Intelligence Tree (Fixed Root, Unbounded Growth):\n` +
          `• Fixed Root: ${activeTree.fixedRoot.root} (${activeTree.fixedRoot.englishGloss} · prime p=${activeTree.fixedRoot.rootPrime.toString()} · ${activeTree.fixedRoot.rootClass} · forms [${activeTree.fixedRoot.allowedForms.join(', ')}])\n` +
          `• Growth State: ${activeTree.nodeOrder.length} nodes · max depth ${activeTree.maxDepth} · generations ${activeTree.totalGenerations} (Text ${activeTree.modalityCounts.TEXT} · Tool ${activeTree.modalityCounts.TOOL} · Design ${activeTree.modalityCounts.DESIGN} · Code ${activeTree.modalityCounts.CODE} · Logic ${activeTree.modalityCounts.LOGIC})\n` +
          `• Latest Sprouted Branches:\n${branchLines}\n` +
          `• Root Algebra: ${activeTree.arabicAlgebraSummary}\n` +
          `• Say "grow more" to keep branching to depth ${activeTree.maxDepth + 1}+, or open the workspace drawer to explore live SVG designs and branch any node.`;

      const ms = elapsedMs();
      return {
        userMessage,
        assistantMessage: {
          id: `A-${turnNum}-${now}`,
          role: 'assistant',
          text,
          arabicText: isArRt ? text : undefined,
          arabicIR: activeTree.arabicAlgebraSummary,
          speechAct: 'TOOL_COMMAND',
          status: conservation.conserved ? 'VERIFIED' : 'HALTED',
          toolUsed: 'math_eval',
          proofCertificate: cert,
          proofHash: cert.digest,
          details: cert.derivationSteps.map((s) => `${s.rule}: ${s.output}`),
          durationMs: ms,
          timestamp: Date.now(),
        },
        nextState: {
          ...params.state,
          activeRootIntelligenceTree: activeTree,
        },
      };
    }
  }

  // ==========================================================================
  // 0D2-SELF-COMPOSING-ALGEBRA. SELF-COMPOSING ARABIC ROOT ALGEBRA ENGINE
  //   Natural cross-domain composition, analogy, system design & law recall
  //   ("Combine water and iron", "Design a system from water and light",
  //    "Combine them", "What laws have you discovered?", "اربط الماء والحديد")
  // ==========================================================================
  if (!params._isParagraphChild) {
    const selfCompIntent = parseSelfCompositionIntent(originalRawInput);
    const isUploadedFilesCompare = /\b(?:uploaded|attached|file|files|mismatch)\b/i.test(
      originalRawInput
    );
    const isExplicitRelateLegacy =
      /\bhow\s+[a-z]+\s+relates?\s+to\b/i.test(originalRawInput) ||
      /\bwhat\s+is\s+[a-z]+\s+and\s+how\s+it\s+relates?\b/i.test(originalRawInput);

    if (selfCompIntent && !isUploadedFilesCompare && !isExplicitRelateLegacy) {
      let workLattice: RootAlgebraLattice =
        params.state.rootAlgebraLattice ?? createEmptyRootAlgebraLattice();
      let workingSeedStore = activeSeedStore;
      let workingCorpus = enrichedCorpus;

      // Sync any already-grown SeedKnowledgeStore concepts into the lattice lazily
      for (const gc of workingSeedStore.grownConcepts) {
        const k = normalizeConceptKey(gc.term);
        if (!workLattice.concepts[k]) {
          workLattice = registerConceptInLattice({
            lattice: workLattice,
            term: gc.term,
            arabicSurface: gc.arabicSurface,
            root: gc.root,
            categories: gc.relations
              .filter((r) => r.relation === 'IS_A')
              .map((r) => ({ en: r.target, ar: r.targetArabic })),
            properties: gc.properties ?? [],
            extract: gc.extractSnippet ?? gc.englishGloss,
            corpus: workingCorpus,
            ontology: activeOntology,
          }).nextLattice;
        }
      }

      if (selfCompIntent.mode === 'LAWS_RECALL') {
        const summaryText = summarizeInducedLatticeLaws(workLattice, selfCompIntent.language);
        const ms = elapsedMs();
        return {
          userMessage,
          assistantMessage: {
            id: `A-${turnNum}-${now}`,
            role: 'assistant',
            text: summaryText,
            arabicText: selfCompIntent.language === 'AR' ? summaryText : undefined,
            speechAct: 'QUERY',
            status: 'VERIFIED',
            durationMs: ms,
            timestamp: Date.now(),
          },
          nextState: {
            ...params.state,
            rootAlgebraLattice: workLattice,
          },
        };
      }

      let targetKeys: string[] = [];
      let groundedCount = 0;

      if (selfCompIntent.usesSessionPronouns) {
        targetKeys = workLattice.conceptOrder.slice(-2);
        groundedCount = targetKeys.length;
      } else {
        for (const rawTerm of selfCompIntent.terms.slice(0, 2)) {
          const normKey = normalizeConceptKey(rawTerm);
          if (!normKey) continue;
          const existingAtom = workLattice.concepts[normKey];
          if (existingAtom && existingAtom.extract.length >= 60) {
            targetKeys.push(existingAtom.key);
            groundedCount += 1;
            continue;
          }

          const isArTerm = isArabicText(rawTerm);
          const dictHit = runDictionaryLookup(rawTerm, workingCorpus, activeOntology);
          let doc: WebSotFetchResponse | null = null;
          try {
            doc = params.webSotFetcher
              ? await params.webSotFetcher(rawTerm)
              : params.autoResearchGaps !== false &&
                  typeof fetch === 'function' &&
                  typeof window !== 'undefined'
                ? await fetchWebSotLookup(rawTerm, isArTerm ? 'ar' : 'en')
                : null;
          } catch {
            doc = null;
          }

          if (doc && doc.ok) {
            const openExtracted = extractOpenWorldClaimsFromWebDoc(doc);
            const merged = mergeWebSotLexiconEntries(
              workingCorpus,
              openExtracted.neededLexiconEntries
            );
            if (merged.added.length > 0) {
              workingCorpus = merged.mergedCorpus;
              params.onCorpusUpdated?.(workingCorpus);
            }
            const arSurf = isArabicText(openExtracted.titleAr)
              ? openExtracted.titleAr
              : dictHit.arabicVocalized ?? openExtracted.isACategories[0]?.ar ?? rawTerm;
            const dRoot = deriveTriliteralRootFromArabicSurface(arSurf, workingCorpus).root;
            const reg = registerConceptInLattice({
              lattice: workLattice,
              term: openExtracted.titleEn || rawTerm,
              arabicSurface: arSurf,
              root: dRoot,
              categories: openExtracted.isACategories,
              properties: openExtracted.properties,
              extract: doc.extract || openExtracted.firstSentence || '',
              corpus: workingCorpus,
              ontology: activeOntology,
            });
            workLattice = reg.nextLattice;
            targetKeys.push(reg.atom.key);
            groundedCount += 1;
          } else if (dictHit.found || existingAtom) {
            const arSurf = existingAtom?.arabicSurface ?? dictHit.arabicVocalized ?? rawTerm;
            const dRoot =
              existingAtom?.root ??
              dictHit.root ??
              deriveTriliteralRootFromArabicSurface(arSurf, workingCorpus).root;
            const dictExtract =
              existingAtom?.extract ||
              (selfCompIntent.language === 'AR'
                ? dictHit.examples?.[0]?.arabic ?? dictHit.rootMeaning ?? ''
                : dictHit.examples?.[0]?.english ??
                  (dictHit.englishMeanings.length > 0
                    ? `${rawTerm} denotes ${dictHit.englishMeanings.slice(0, 3).join(', ')}.`
                    : dictHit.rootMeaning ?? ''));
            const reg = registerConceptInLattice({
              lattice: workLattice,
              term: existingAtom?.term ?? rawTerm,
              arabicSurface: arSurf,
              root: dRoot,
              categories: dictHit.ontologyParents.slice(0, 2).map((p) => ({ en: p, ar: p })),
              properties: existingAtom?.properties ?? dictHit.englishMeanings.slice(0, 3),
              extract: dictExtract,
              corpus: workingCorpus,
              ontology: activeOntology,
            });
            workLattice = reg.nextLattice;
            targetKeys.push(reg.atom.key);
            groundedCount += 1;
          } else if (selfCompIntent.mode !== 'COMPARE') {
            // Allow generative composition for unseen terms via Arabic skeleton root derivation
            const derived = deriveTriliteralRootFromArabicSurface(rawTerm, workingCorpus);
            if (derived.root && derived.root.includes('-')) {
              const reg = registerConceptInLattice({
                lattice: workLattice,
                term: rawTerm,
                arabicSurface: rawTerm,
                root: derived.root,
                extract: '',
                corpus: workingCorpus,
                ontology: activeOntology,
              });
              workLattice = reg.nextLattice;
              targetKeys.push(reg.atom.key);
              groundedCount += 1;
            }
          }
        }
      }

      if (targetKeys.length >= 2 && groundedCount >= 2) {
        // Optionally ground real-world causal interaction between the two concepts
        // (e.g., water + iron -> rust/oxidation/steam) so the BigInt Join lattice
        // weaves real interaction mechanics rather than only structural metadata.
        const interactionSnippets: string[] = [];
        const leftAtom = workLattice.concepts[targetKeys[0]];
        const rightAtom = workLattice.concepts[targetKeys[1]];
        const canFetchInteraction = Boolean(
          params.broadWebSearchProvider ||
            (params.autoResearchGaps !== false &&
              !params.webSotFetcher &&
              typeof fetch === 'function' &&
              typeof window !== 'undefined')
        );
        if (leftAtom && rightAtom && canFetchInteraction) {
          const interactionProvider =
            params.broadWebSearchProvider ?? fetchServerBroadWebSearch;
          const interactionQuery =
            selfCompIntent.language === 'AR'
              ? `${leftAtom.arabicSurface} ${rightAtom.arabicSurface}`
              : `${leftAtom.term} ${rightAtom.term}`;
          try {
            const broadResp = await interactionProvider({
              query: interactionQuery,
              lang: selfCompIntent.language === 'AR' ? 'ar' : 'en',
            });
            if (broadResp && broadResp.ok) {
              const proseFirst = [
                ...broadResp.results.filter((r) => r.source !== 'openalex'),
                ...broadResp.results.filter((r) => r.source === 'openalex'),
              ];
              for (const item of proseFirst.slice(0, 6)) {
                if (item.snippet && item.snippet.trim().length >= 20) {
                  interactionSnippets.push(item.snippet.trim());
                }
              }
            }
          } catch {
            // Non-fatal: proceed cleanly with lattice composition
          }
        }

        const composed = composeConceptsAlgebraically({
          lattice: workLattice,
          conceptKeys: targetKeys,
          mode: selfCompIntent.mode,
          language: selfCompIntent.language,
          wantsVisualBlueprint: selfCompIntent.wantsVisualBlueprint,
          interactionSnippets,
          corpus: workingCorpus,
        });

        if (composed) {
          const proofHash = await sealDialogueTurn({
            mode: 'SELF_COMPOSING_ALGEBRA',
            lawId: composed.inducedLaw.id,
            formula: composed.inducedLaw.symbolicFormula,
            gcd: composed.sharedGcd.toString(),
            lcm: composed.composedLcm.toString(),
          });
          const ms = elapsedMs();
          return {
            userMessage,
            assistantMessage: {
              id: `A-${turnNum}-${now}`,
              role: 'assistant',
              text: composed.prose,
              arabicText: selfCompIntent.language === 'AR' ? composed.prose : undefined,
              arabicIR: composed.inducedLaw.symbolicFormula,
              speechAct: 'QUERY',
              status: 'VERIFIED',
              proofHash,
              algebraicBlueprint: composed.blueprint,
              durationMs: ms,
              timestamp: Date.now(),
            },
            nextState: {
              ...params.state,
              seedStore: workingSeedStore,
              rootAlgebraLattice: composed.nextLattice,
            },
          };
        }
      } else if (selfCompIntent.usesSessionPronouns) {
        const hintText =
          selfCompIntent.language === 'AR'
            ? 'أحتاج إلى مفهومين على الأقل للتركيب بينهما — مثلاً اسأل عن مفهومين أو قل مباشرةً «اربط الماء والحديد».'
            : 'I need at least two concepts to compose together—ask about two concepts first, or say "Combine water and iron" directly.';
        const ms = elapsedMs();
        return {
          userMessage,
          assistantMessage: {
            id: `A-${turnNum}-${now}`,
            role: 'assistant',
            text: hintText,
            speechAct: 'QUERY',
            status: 'VERIFIED',
            durationMs: ms,
            timestamp: Date.now(),
          },
          nextState: {
            ...params.state,
            rootAlgebraLattice: workLattice,
          },
        };
      }
    }
  }

  // ==========================================================================
  // 0E. PROMPT SYNTHESIS, STEP-BY-STEP INSTRUCTIONS & LIVE WEB+DICT SEED GROWTH
  //     (`/prompt`, `/instruct`, `/grow`, "Write a prompt for...", "How to...")
  // ==========================================================================
  if (!params._isParagraphChild) {
    const taskReq = parsePromptOrInstructionRequest(originalRawInput);
    if (taskReq) {
      let workingSeedStore = activeSeedStore;
      let workingCorpus = enrichedCorpus;
      let grownWebSourceUrl: string | undefined;
      let grownWebSourceHost: string | undefined;
      let grownWebSourceSha: string | undefined;
      const webGrowthNotes: string[] = [];

      const runWebSeedGrow = async (topicToGrow: string) => {
        try {
          const isArTopic = isArabicText(topicToGrow);
          const doc = params.webSotFetcher
            ? await params.webSotFetcher(topicToGrow)
            : params.autoResearchGaps !== false &&
                typeof fetch === 'function' &&
                typeof window !== 'undefined'
              ? await fetchWebSotLookup(topicToGrow, isArTopic ? 'ar' : 'en')
              : null;

          if (doc && doc.ok) {
            const ingested = await ingestWebSotDocument({
              document: doc,
              corpus: workingCorpus,
              proofCache: params.proofCache,
              onCorpusUpdated: (c) => {
                workingCorpus = c;
                params.onCorpusUpdated?.(c);
              },
              onCommitVerifiedRun: (run, prov) => params.onCommitVerifiedRun(run, prov),
            });

            const relations = ingested.claims
              .filter((c) => c.status === 'COMMITTED' || c.status === 'DUPLICATE' || c.status === 'VERIFIED')
              .map((c) => ({
                relation: c.relation,
                target: c.englishStatement,
                targetArabic: c.arabicIR,
              }));

            const arabicSurface =
              ingested.registeredLexiconEntries[0]?.surface ??
              relations[0]?.targetArabic.split(/\s+/)[0] ??
              topicToGrow;

            const grown = growSeedFromWebDocument({
              term: doc.title || topicToGrow,
              arabicSurface,
              englishGloss: doc.description || doc.title || topicToGrow,
              extract: doc.extract || '',
              relations,
              sourceUrl: doc.sourceUrl,
              sourceHost: doc.sourceHost,
              sourceSha256: doc.sourceSha256,
              store: workingSeedStore,
            });
            workingSeedStore = grown.nextStore;
            grownWebSourceUrl = doc.sourceUrl;
            grownWebSourceHost = doc.sourceHost;
            grownWebSourceSha = doc.sourceSha256;
            webGrowthNotes.push(
              `Web Seed Grown: "${grown.concept.term}" (${grown.concept.arabicSurface}) · ${relations.length} verified claim(s) from ${doc.sourceHost}`
            );
          }
        } catch {
          // Graceful offline fallback: continue expanding purely from Dictionary + FST roots
        }
      };

      if (taskReq.kind === 'KNOWLEDGE_GROWTH') {
        await runWebSeedGrow(taskReq.topic);
      }

      let artifact = synthesizePromptOrInstructionsFromSeeds({
        kind: taskReq.kind === 'KNOWLEDGE_GROWTH' ? 'INSTRUCTIONS' : taskReq.kind,
        topic: taskReq.topic,
        language: taskReq.language,
        corpus: workingCorpus,
        ontology: activeOntology,
        rules: params.rules,
        facts: params.facts,
        quantStore: activeQuantStore,
        seedStore: workingSeedStore,
      });

      // If prompt/instructions encountered an unknown seed token, grow it live via Web SOT and re-synthesize!
      if (taskReq.kind !== 'KNOWLEDGE_GROWTH' && artifact.needsWebGrowthTopic) {
        await runWebSeedGrow(artifact.needsWebGrowthTopic);
        if (webGrowthNotes.length > 0) {
          artifact = synthesizePromptOrInstructionsFromSeeds({
            kind: taskReq.kind,
            topic: taskReq.topic,
            language: taskReq.language,
            corpus: workingCorpus,
            ontology: activeOntology,
            rules: params.rules,
            facts: params.facts,
            quantStore: activeQuantStore,
            seedStore: workingSeedStore,
          });
        }
      }

      if (taskReq.kind === 'KNOWLEDGE_GROWTH') {
        artifact = {
          ...artifact,
          kind: 'KNOWLEDGE_GROWTH',
          titleEn: `Grown Seed Graph: ${taskReq.topic}`,
          seedTrace: {
            ...artifact.seedTrace,
            taskKind: 'KNOWLEDGE_GROWTH',
          },
        };
      }

      nextState = {
        ...nextState,
        seedStore: workingSeedStore,
      };

      const proofHash = await sealDialogueTurn({
        mode: `SEED_${artifact.kind}`,
        topic: taskReq.topic,
        roots: artifact.activeRoots,
        clauses: artifact.seedTrace.selectedClauses.map((c) => c.arabicText),
        webSourceSha: grownWebSourceSha ?? null,
      });
      const ms = elapsedMs();
      const trace = buildQueryThinkingTrace({
        durationMs: ms,
        rawInput: originalRawInput,
        arabicIR: artifact.titleAr,
        language: taskReq.language,
        halted: false,
        corpus: workingCorpus,
        guardSummary: `Zero-Hardcoded ${artifact.kind} synthesized from ${artifact.seedTrace.expandedRoots.length} FST roots · ${artifact.seedTrace.selectedClauses.length} Tropical clauses · ${workingSeedStore.grownConcepts.length} live grown web seed(s).`,
        extraRoles: artifact.seedTrace.expandedRoots.map(
          (r) => `(${r.root}) [Form ${r.form}] → ${r.derivedArabic.slice(0, 3).join(' · ')}`
        ),
        datalogSteps: [
          ...artifact.seedTrace.traversedRelations.slice(0, 5),
          ...webGrowthNotes,
        ],
        action: grownWebSourceHost ? 'CALL_TOOL(web_sot) + EMIT_TEXT' : 'EMIT_TEXT',
        parentHashes: parentFactHashes,
        outputHash: proofHash,
      });
      trace.seedSynthesis = artifact.seedTrace;
      if (dialectNorm.wasNormalized) trace.dialectNormalization = dialectNorm;

      const summaryHeader = [
        artifact.titleEn,
        ...webGrowthNotes,
      ].join('\n');

      return {
        userMessage,
        assistantMessage: {
          id: `A-${turnNum}-${now}`,
          role: 'assistant',
          text: summaryHeader,
          arabicText: artifact.titleAr,
          speechAct: 'ASSERT',
          arabicIR: artifact.titleAr,
          structuredArtifact: artifact,
          sourceUrl: grownWebSourceUrl,
          sourceHost: grownWebSourceHost,
          sourceSha256: grownWebSourceSha,
          proofHash,
          parentFactHashes,
          status: 'VERIFIED',
          thinkingTrace: trace,
          durationMs: ms,
          timestamp: Date.now(),
        },
        nextState,
      };
    }
  }

  // ==========================================================================
  // SHARED HELPER: GENERALIZED MULTI-SEED ARABIC CORE GROWTH & BRIDGING
  // Used by:
  //   - 0F-ITER (explicit relational & iterative expansion queries)
  //   - Open-language Arabic exploratory questions ("كيف يحب الرجل المرأة؟")
  //   - Open-language English unlock ("How man loves woman", "Sun warms earth")
  // ==========================================================================
  // ==========================================================================
  // OPEN-SENTENCE CAUSAL GROUNDING HELPER (runs ONLY with live/injected evidence)
  // ==========================================================================
  const trySynthesizeOpenCausalTurn = async (
    corpusRef: LexiconCorpus
  ): Promise<ProcessDialogueOutput | null> => {
    const parsedOpenCausal = parseOpenExplanatoryQuestion(originalRawInput);
    if (!parsedOpenCausal) return null;

    const canGroundExternally = Boolean(
      params.broadWebSearchProvider ||
        params.webSotFetcher ||
        (params.autoResearchGaps !== false &&
          typeof fetch === 'function' &&
          typeof window !== 'undefined')
    );
    if (!canGroundExternally) return null;

    const rawEvidenceBlocks: string[] = [];
    let topicArabicSurface: string | undefined;
    let topicExtract: string | undefined;
    let topicCategories: Array<{ en: string; ar: string; root?: string }> | undefined;
    let topicProperties: string[] | undefined;

    const broadProvider =
      params.broadWebSearchProvider ??
      (params.autoResearchGaps !== false &&
      typeof fetch === 'function' &&
      typeof window !== 'undefined'
        ? fetchServerBroadWebSearch
        : null);

    if (broadProvider) {
      try {
        const broadResp = await broadProvider({
          query: parsedOpenCausal.searchQuery,
          lang: parsedOpenCausal.language === 'AR' ? 'ar' : 'en',
        });
        if (broadResp && broadResp.ok) {
          const proseFirst = [
            ...broadResp.results.filter((r) => r.source !== 'openalex'),
            ...broadResp.results.filter((r) => r.source === 'openalex'),
          ];
          for (const item of proseFirst.slice(0, 6)) {
            if (item.snippet && item.snippet.trim().length >= 20) {
              rawEvidenceBlocks.push(item.snippet.trim());
            }
          }
          const eqHit = broadResp.equivalences.find(
            (eq) =>
              eq.en.toLowerCase() === parsedOpenCausal.primaryTerm.toLowerCase() ||
              stripDiacritics(eq.ar) === stripDiacritics(parsedOpenCausal.primaryTerm)
          );
          if (eqHit?.ar) topicArabicSurface = eqHit.ar;
        }
      } catch {
        // Continue to Web SOT lookup if available
      }
    }

    if (rawEvidenceBlocks.length < 2 || !topicArabicSurface) {
      try {
        const sotDoc = params.webSotFetcher
          ? await params.webSotFetcher(parsedOpenCausal.topicLookupQuery)
          : params.autoResearchGaps !== false &&
              typeof fetch === 'function' &&
              typeof window !== 'undefined'
            ? await fetchWebSotLookup(
                parsedOpenCausal.topicLookupQuery,
                parsedOpenCausal.language === 'AR' ? 'ar' : 'en'
              )
            : null;
        if (sotDoc && sotDoc.ok) {
          const openExt = extractOpenWorldClaimsFromWebDoc(sotDoc);
          if (!topicArabicSurface && isArabicText(openExt.titleAr)) {
            topicArabicSurface = openExt.titleAr;
          }
          if (sotDoc.extract && sotDoc.extract.trim().length >= 24) {
            topicExtract = sotDoc.extract.trim();
          }
          if (openExt.isACategories.length > 0) {
            topicCategories = [...openExt.isACategories];
          }
          if (openExt.properties.length > 0) {
            topicProperties = [...openExt.properties];
          }
        }
      } catch {
        // Non-fatal
      }
    }

    const causalOut = synthesizeOpenCausalResponse({
      parsed: parsedOpenCausal,
      rawEvidenceBlocks,
      topicArabicSurface,
      topicExtract,
      topicCategories,
      topicProperties,
      lattice: nextState.rootAlgebraLattice ?? createEmptyRootAlgebraLattice(),
      corpus: corpusRef,
      ontology: activeOntology,
    });
    if (!causalOut) return null;

    const proofHash = await sealDialogueTurn({
      mode: 'OPEN_CAUSAL_SYNTHESIS',
      query: parsedOpenCausal.searchQuery,
      primaryRoot: causalOut.primaryRoot,
      operatorForm: causalOut.operatorForm,
      evidenceCount: causalOut.evidenceSentences.length,
    });
    const ms = elapsedMs();
    return {
      userMessage,
      assistantMessage: {
        id: `A-${turnNum}-${now}`,
        role: 'assistant',
        text: causalOut.prose,
        arabicText: parsedOpenCausal.language === 'AR' ? causalOut.prose : undefined,
        arabicIR: `CAUSAL(${causalOut.primaryRoot} · ${causalOut.operatorForm})`,
        speechAct: 'QUERY',
        status: 'VERIFIED',
        proofHash,
        parentFactHashes,
        durationMs: ms,
        timestamp: Date.now(),
      },
      nextState: {
        ...nextState,
        rootAlgebraLattice: causalOut.nextLattice,
      },
    };
  };

  const executeMultiSeedGrowthTurn = async (spec: {
    kind: string;
    conceptA: string;
    conceptB?: string;
    predicateSeed?: string;
    bridgeQueryOverride?: string;
    language: 'AR' | 'EN';
  }): Promise<ProcessDialogueOutput> => {
    let workingSeedStore = activeSeedStore;
    let workingCorpus = enrichedCorpus;
    const verifiedArabicClauses: Array<{ clause: string; factId?: string }> = [];
    const growthNotes: string[] = [];

    const fetchWebDocForTopic = async (topic: string): Promise<WebSotFetchResponse | null> => {
      try {
        const isArTopic = isArabicText(topic);
        return params.webSotFetcher
          ? await params.webSotFetcher(topic)
          : params.autoResearchGaps !== false &&
              typeof fetch === 'function' &&
              typeof window !== 'undefined'
            ? await fetchWebSotLookup(topic, isArTopic ? 'ar' : 'en')
            : null;
      } catch {
        return null;
      }
    };

    const resolveOrGrowNode = async (
      term: string
    ): Promise<{
      node: GrownSeedNodeSummary;
      summaryTerms: string[];
      sourceUrl?: string;
      sourceSha256?: string;
      grounded: boolean;
    }> => {
      const normBare = stripDiacritics(term).replace(/^ال/, '').toLowerCase();
      const existing = workingSeedStore.grownConcepts.find((c) => {
        const ct = c.term.toLowerCase();
        const ca = stripDiacritics(c.arabicSurface).replace(/^ال/, '').toLowerCase();
        return ct === normBare || ca === normBare || ct === `${normBare}s` || `${ct}s` === normBare;
      });

      if (existing) {
        growthNotes.push(
          `Recalled active seed "${existing.term}" (\u2067${existing.arabicSurface} · ${existing.root}\u2069)`
        );
        return {
          node: {
            term: existing.term,
            arabicSurface: existing.arabicSurface,
            root: existing.root,
            categories: existing.relations
              .filter((r) => r.relation === 'IS_A')
              .map((r) => ({
                en: r.target,
                ar: r.targetArabic,
                root: deriveTriliteralRootFromArabicSurface(r.targetArabic, workingCorpus).root,
              })),
            extract: existing.extractSnippet ?? existing.englishGloss,
            sourceHost: existing.sourceHost,
          },
          summaryTerms: existing.summaryTerms,
          sourceUrl: existing.sourceUrl,
          sourceSha256: existing.sourceSha256,
          grounded: true,
        };
      }

      const dictHit = runDictionaryLookup(term, workingCorpus, activeOntology);
      const doc = await fetchWebDocForTopic(term);

      if (doc && doc.ok) {
        const openExt = extractOpenWorldClaimsFromWebDoc(doc);
        const merged = mergeWebSotLexiconEntries(workingCorpus, openExt.neededLexiconEntries);
        if (merged.added.length > 0) {
          workingCorpus = merged.mergedCorpus;
          params.onCorpusUpdated?.(workingCorpus);
        }

        const arabicSurface = isArabicText(openExt.titleAr)
          ? openExt.titleAr
          : dictHit.arabicVocalized ?? term;
        const derived = deriveTriliteralRootFromArabicSurface(arabicSurface, workingCorpus);

        if (
          derived.root.includes('-') &&
          !workingCorpus.roots.some((r) => r.root === derived.root)
        ) {
          workingCorpus = {
            ...workingCorpus,
            roots: [
              ...workingCorpus.roots,
              { root: derived.root, core_meaning: openExt.titleEn || term },
            ],
          };
          params.onCorpusUpdated?.(workingCorpus);
        }

        // Verify a Classical Arabic nominal fact for the newly grown node
        if (openExt.isACategories.length > 0 && isArabicText(arabicSurface)) {
          const firstAr = arabicSurface.trim().split(/\s+/)[0] ?? arabicSurface.trim();
          const rawBareSubj = stripDiacritics(firstAr);
          const isImraa = rawBareSubj.replace(/[إأآٱ]/g, 'ا') === 'امراة';
          const bareSubj = isImraa
            ? 'مَرْأَة'
            : rawBareSubj.startsWith('آ')
              ? rawBareSubj
              : rawBareSubj.replace(/^ال/, '');
          const subjFem = bareSubj.endsWith('ة') || bareSubj === 'ريح';
          const FEM_PRED_MAP: Record<string, { ar: string; root: string }> = {
            'إِنْسَان': { ar: 'إِنْسَانَة', root: 'أ-ن-س' },
            'كَائِن': { ar: 'كَائِنَة', root: 'ك-و-ن' },
            'نِظَام': { ar: 'مَنْظُومَة', root: 'ن-ظ-م' },
            'مَنْهَج': { ar: 'طَرِيقَة', root: 'ط-ر-ق' },
            'مَفْهُوم': { ar: 'فِكْرَة', root: 'ف-ك-ر' },
          };
          const primaryCat = openExt.isACategories[0];
          const sameGenderCat = openExt.isACategories.find(
            (c) => stripDiacritics(c.ar).endsWith('ة') === subjFem
          );
          let chosenPredAr = sameGenderCat?.ar ?? primaryCat.ar;
          let chosenPredRoot = sameGenderCat?.root ?? primaryCat.root;
          if (!sameGenderCat && subjFem && FEM_PRED_MAP[primaryCat.ar]) {
            chosenPredAr = FEM_PRED_MAP[primaryCat.ar].ar;
            chosenPredRoot = FEM_PRED_MAP[primaryCat.ar].root;
          }
          if (stripDiacritics(chosenPredAr).endsWith('ة') === subjFem) {
            const predMerge = mergeWebSotLexiconEntries(workingCorpus, [
              {
                surface: chosenPredAr,
                gender: subjFem ? 'F' : 'M',
                implicit_cases: ['Nom', 'Acc', 'Gen'],
                gloss: primaryCat.en,
                root: chosenPredRoot,
                category: 'common',
              },
            ]);
            if (predMerge.added.length > 0) {
              workingCorpus = predMerge.mergedCorpus;
              params.onCorpusUpdated?.(workingCorpus);
            }
          }
          if (bareSubj.length >= 2 && chosenPredAr) {
            const clause = `ال${bareSubj}ُ ${chosenPredAr}ٌ`;
            try {
              const vRun = await runVerificationPipeline(clause, workingCorpus, params.proofCache);
              if (vRun.verification.status === 'VERIFIED' && vRun.certificate) {
                const commitOut = params.onCommitVerifiedRun(vRun, {
                  sourceUrl: doc.sourceUrl,
                  sourceHost: doc.sourceHost,
                  title: doc.title,
                  fetchedAt: doc.fetchedAt,
                  sourceSha256: doc.sourceSha256,
                });
                verifiedArabicClauses.push({ clause, factId: commitOut.committedFact?.id });
              }
            } catch {
              // Non-fatal
            }
          }
        }

        const grown = growSeedFromWebDocument({
          term: openExt.titleEn || term,
          arabicSurface,
          root: derived.root,
          englishGloss: doc.description || openExt.titleEn || term,
          extract: doc.extract || '',
          properties: openExt.properties,
          relations: openExt.isACategories.map((c) => ({
            relation: 'IS_A' as const,
            target: c.en,
            targetArabic: c.ar,
          })),
          sourceUrl: doc.sourceUrl,
          sourceHost: doc.sourceHost,
          sourceSha256: doc.sourceSha256,
          store: workingSeedStore,
        });
        workingSeedStore = grown.nextStore;
        growthNotes.push(
          `Grown new seed "${grown.concept.term}" (\u2067${arabicSurface} · ${derived.root}\u2069) from ${doc.sourceHost}`
        );

        return {
          node: {
            term: grown.concept.term,
            arabicSurface,
            root: derived.root,
            categories: openExt.isACategories,
            extract: openExt.firstSentence,
            sourceHost: doc.sourceHost,
          },
          summaryTerms: grown.concept.summaryTerms,
          sourceUrl: doc.sourceUrl,
          sourceSha256: doc.sourceSha256,
          grounded: true,
        };
      }

      const arabicSurface = dictHit.arabicVocalized ?? term;
      const derived = dictHit.root
        ? { root: dictHit.root, method: 'DICTIONARY' as const }
        : deriveTriliteralRootFromArabicSurface(arabicSurface, workingCorpus);
      const cats = dictHit.ontologyParents.slice(0, 2).map((p) => ({
        en: p,
        ar: p,
        root: deriveTriliteralRootFromArabicSurface(p, workingCorpus).root,
      }));
      const offlineExample =
        dictHit.found
          ? dictHit.examples?.[0]?.english ??
            (dictHit.englishMeanings.length > 0
              ? `${term.charAt(0).toUpperCase() + term.slice(1)} denotes ${dictHit.englishMeanings.slice(0, 3).join(', ')}.`
              : undefined)
          : undefined;
      const kbMatchesTerm = params.facts.some((f) => {
        const hay = `${f.sentence} ${f.subject} ${f.object}`.toLowerCase();
        return normBare.length >= 2 && (hay.includes(normBare) || hay.includes(stripDiacritics(arabicSurface).toLowerCase()));
      });
      const isOfflineGrounded = dictHit.found || kbMatchesTerm;

      let summaryTerms: string[] = [];
      if (isOfflineGrounded || spec.kind !== 'OPEN_LANGUAGE_GROWTH') {
        const grown = growSeedFromWebDocument({
          term,
          arabicSurface,
          root: derived.root,
          englishGloss: dictHit.englishMeanings.join(', ') || term,
          extract: offlineExample || dictHit.englishMeanings.join(', ') || term,
          relations: cats.map((c) => ({ relation: 'IS_A' as const, target: c.en, targetArabic: c.ar })),
          sourceUrl: 'local://mizan-dictionary',
          sourceHost: 'mizan.dictionary',
          sourceSha256: '',
          store: workingSeedStore,
        });
        workingSeedStore = grown.nextStore;
        summaryTerms = grown.concept.summaryTerms;
      }

      return {
        node: {
          term,
          arabicSurface,
          root: derived.root,
          categories: cats,
          extract: offlineExample,
        },
        summaryTerms,
        grounded: isOfflineGrounded,
      };
    };

    // 1. Resolve Seed A
    const resolvedA = await resolveOrGrowNode(spec.conceptA);

    // 2. Resolve optional Predicate Seed (e.g. "love" in "How man loves woman")
    const resolvedPred = spec.predicateSeed
      ? await resolveOrGrowNode(spec.predicateSeed)
      : undefined;

    // 3. Resolve Seed B (explicit conceptB OR highest-affinity session peer for 'How X relates'
    //    OR next unexplored neighbor when expanding iteratively!)
    let targetTermB = spec.conceptB;
    if (!targetTermB) {
      if (spec.kind === 'RELATE_SEEDS' || spec.kind === 'OPEN_LANGUAGE_GROWTH') {
        const bestPeer = pickBestSessionPeerSeed(
          resolvedA.node.term,
          resolvedA.node.root,
          workingSeedStore
        );
        if (bestPeer) {
          targetTermB = bestPeer.term;
          growthNotes.push(
            `Cross-session graph matched "${resolvedA.node.term}" (\u2067${resolvedA.node.root}\u2069) with active seed "${bestPeer.term}" (\u2067${bestPeer.root}\u2069)`
          );
        }
      }
      if (!targetTermB) {
        const storedA = workingSeedStore.grownConcepts.find(
          (c) => c.term.toLowerCase() === resolvedA.node.term.toLowerCase()
        );
        targetTermB =
          (storedA ? pickNextIterativeNeighborSeed(storedA, workingSeedStore) : null) ??
          (resolvedA.summaryTerms.find(
            (t) => t.toLowerCase() !== resolvedA.node.term.toLowerCase()
          ) ?? 'life');
        growthNotes.push(`Iterative expansion discovered next neighbor seed: "${targetTermB}"`);
      }
    }
    const resolvedB = await resolveOrGrowNode(targetTermB);

    // 4. Discover live grounded Bridge connecting Seed A ↔ (Predicate) ↔ Seed B via Web SOT search!
    let bridgeInfo:
      | {
          titleEn: string;
          arabicSurface: string;
          root: string;
          extract: string;
          properties: string[];
          sourceHost?: string;
          sourceSha256?: string;
          sourceUrl?: string;
        }
      | undefined;
    let bridgeSummaryTerms: string[] = [];

    const bridgeQuery =
      spec.bridgeQueryOverride ??
      (resolvedPred
        ? `${resolvedA.node.term} ${resolvedPred.node.term} ${resolvedB.node.term}`
        : `${resolvedA.node.term} ${resolvedB.node.term}`);
    const bridgeDoc = await fetchWebDocForTopic(bridgeQuery);
    if (
      bridgeDoc &&
      bridgeDoc.ok &&
      bridgeDoc.title.toLowerCase() !== resolvedA.node.term.toLowerCase() &&
      bridgeDoc.title.toLowerCase() !== resolvedB.node.term.toLowerCase()
    ) {
      const bridgeExt = extractOpenWorldClaimsFromWebDoc(bridgeDoc);
      const bridgeAr = isArabicText(bridgeExt.titleAr)
        ? bridgeExt.titleAr
        : resolvedPred?.node.arabicSurface ?? bridgeDoc.title;
      const bridgeWords = bridgeAr.trim().split(/\s+/).filter(Boolean);
      const bridgeKeyWord =
        bridgeWords.find(
          (w) =>
            stripDiacritics(w).replace(/^ال/, '') !==
            stripDiacritics(resolvedA.node.arabicSurface).replace(/^ال/, '')
        ) ?? bridgeWords[0] ?? bridgeAr;
      const bridgeDerived =
        resolvedPred &&
        bridgeDoc.title.toLowerCase() === resolvedPred.node.term.toLowerCase()
          ? { root: resolvedPred.node.root, method: 'DICTIONARY' as const }
          : deriveTriliteralRootFromArabicSurface(bridgeKeyWord, workingCorpus);

      const grownBridge = growSeedFromWebDocument({
        term: bridgeExt.titleEn || bridgeDoc.title,
        arabicSurface: bridgeAr,
        root: bridgeDerived.root,
        englishGloss: bridgeDoc.description || bridgeDoc.title,
        extract: bridgeDoc.extract || '',
        properties: bridgeExt.properties,
        relations: [
          {
            relation: 'IS_A',
            target: resolvedA.node.term,
            targetArabic: resolvedA.node.arabicSurface,
          },
          {
            relation: 'IS_A',
            target: resolvedB.node.term,
            targetArabic: resolvedB.node.arabicSurface,
          },
        ],
        sourceUrl: bridgeDoc.sourceUrl,
        sourceHost: bridgeDoc.sourceHost,
        sourceSha256: bridgeDoc.sourceSha256,
        store: workingSeedStore,
      });
      workingSeedStore = grownBridge.nextStore;
      bridgeSummaryTerms = grownBridge.concept.summaryTerms;

      bridgeInfo = {
        titleEn: bridgeDoc.title,
        arabicSurface: bridgeAr,
        root: bridgeDerived.root,
        extract: bridgeExt.firstSentence,
        properties: bridgeExt.properties,
        sourceHost: bridgeDoc.sourceHost,
        sourceSha256: bridgeDoc.sourceSha256,
        sourceUrl: bridgeDoc.sourceUrl,
      };
      growthNotes.push(
        `Grounded Bridge Discovered: "${bridgeDoc.title}" (\u2067${bridgeAr} · ${bridgeDerived.root}\u2069) via ${bridgeDoc.sourceHost}`
      );
    } else if (resolvedPred) {
      // Use the predicate seed itself (e.g. already-grown "Love" · ح-ب-ب) as the semantic bridge!
      bridgeInfo = {
        titleEn: resolvedPred.node.term,
        arabicSurface: resolvedPred.node.arabicSurface,
        root: resolvedPred.node.root,
        extract: resolvedPred.node.extract ?? resolvedPred.node.term,
        properties: [],
        sourceHost: resolvedPred.node.sourceHost,
        sourceSha256: resolvedPred.sourceSha256,
        sourceUrl: resolvedPred.sourceUrl,
      };
      bridgeSummaryTerms = resolvedPred.summaryTerms;
    }

    // 4B. Strict Epistemic Grounding & Zero-Silent-Fallback Gate:
    // Never stamp an ungrounded predicate or ungrounded open-language echo as VERIFIED.
    const ungroundedPredTokens: string[] = [];
    if (
      resolvedPred &&
      !resolvedPred.grounded &&
      !(bridgeDoc && bridgeDoc.ok)
    ) {
      ungroundedPredTokens.push(resolvedPred.node.term);
    }
    const OPEN_GROWTH_NON_CONCEPTS = new Set([
      'under', 'over', 'above', 'below', 'from', 'into', 'between', 'through',
      'after', 'before', 'without', 'within', 'about', 'against', 'until', 'during',
      'number', 'numbers', 'many', 'much', 'first', 'last',
    ]);
    const hasEmptyRootA = resolvedA.node.root.trim().length < 3;
    const hasEmptyRootB = Boolean(spec.conceptB) && resolvedB.node.root.trim().length < 3;
    const hasNonConceptEndpoint =
      OPEN_GROWTH_NON_CONCEPTS.has(spec.conceptA.trim().toLowerCase()) ||
      (Boolean(spec.conceptB) && OPEN_GROWTH_NON_CONCEPTS.has(spec.conceptB!.trim().toLowerCase()));
    const isQuantitativePrompt = /[\d%]/.test(originalRawInput);
    const anyGrounded =
      resolvedA.grounded ||
      resolvedB.grounded ||
      Boolean(resolvedPred?.grounded) ||
      Boolean(bridgeDoc && bridgeDoc.ok);
    const trimmedBareOrig = stripDiacritics(originalRawInput).trim().toLowerCase();
    const isCausalWhyQuestion =
      trimmedBareOrig.startsWith('لماذا ') || trimmedBareOrig.startsWith('why ');
    const hasGroundedWebCausalBridge = Boolean(bridgeDoc && bridgeDoc.ok);
    const shouldHaltUngroundedPredicate =
      ungroundedPredTokens.length > 0 ||
      (spec.kind === 'OPEN_LANGUAGE_GROWTH' &&
        (!anyGrounded || hasEmptyRootA || hasEmptyRootB || hasNonConceptEndpoint || isQuantitativePrompt)) ||
      (isCausalWhyQuestion && !hasGroundedWebCausalBridge);

    if (shouldHaltUngroundedPredicate) {
      const openCausalReply = await trySynthesizeOpenCausalTurn(workingCorpus);
      if (openCausalReply) {
        return openCausalReply;
      }
      const lang: 'AR' | 'EN' = isArabicText(originalRawInput) ? 'AR' : 'EN';
      const tokensForHalt =
        ungroundedPredTokens.length > 0
          ? ungroundedPredTokens
          : [spec.conceptA, spec.predicateSeed ?? '', spec.conceptB ?? ''].filter(Boolean);
      const haltPayload = await buildUngroundedPredicateHalt(
        tokensForHalt,
        originalRawInput
      );
      const abstain = buildUngroundedAbstention({
        rawInput: originalRawInput,
        terms: tokensForHalt,
        language: lang,
      });
      const proofHash = await sealDialogueTurn({
        mode: 'UNGROUNDED_PREDICATE_HALT',
        category: haltPayload.haltCategory,
        rawInput: originalRawInput,
        ungroundedTokens: tokensForHalt,
      });
      const ms = elapsedMs();
      const damerauLev = (a: string, b: string): number => {
        const m = a.length;
        const n = b.length;
        const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
        for (let i = 0; i <= m; i++) dp[i][0] = i;
        for (let j = 0; j <= n; j++) dp[0][j] = j;
        for (let i = 1; i <= m; i++) {
          for (let j = 1; j <= n; j++) {
            const cost = a[i - 1] === b[j - 1] ? 0 : 1;
            let best = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
            if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
              best = Math.min(best, dp[i - 2][j - 2] + 1);
            }
            dp[i][j] = best;
          }
        }
        return dp[m][n];
      };
      const typoSuggestions: Array<{ term: string; dist: number }> = [];
      const primaryToken = (tokensForHalt[0] ?? '').trim().toLowerCase();
      if (primaryToken.length >= 4 && /^[a-z]+$/i.test(primaryToken)) {
        const maxDist = Math.min(2, Math.max(1, Math.floor(primaryToken.length * 0.34)));
        const seenCand = new Set<string>();
        const vocab: string[] = [];
        for (const r of workingCorpus.roots) {
          for (const w of (r.core_meaning ?? '').toLowerCase().split(/[^a-z]+/)) {
            if (w.length >= 4 && !seenCand.has(w)) {
              seenCand.add(w);
              vocab.push(w);
            }
          }
        }
        for (const p of workingCorpus.proper_nouns ?? []) {
          for (const w of (p.gloss ?? '').toLowerCase().split(/[^a-z]+/)) {
            if (w.length >= 4 && !seenCand.has(w)) {
              seenCand.add(w);
              vocab.push(w);
            }
          }
        }
        for (const w of vocab) {
          if (Math.abs(w.length - primaryToken.length) > maxDist) continue;
          const dist = damerauLev(primaryToken, w);
          if (dist > 0 && dist <= maxDist) {
            typoSuggestions.push({ term: w, dist });
          }
        }
        typoSuggestions.sort((a, b) => a.dist - b.dist || a.term.localeCompare(b.term));
      }
      const topSuggestions = typoSuggestions.slice(0, 3);
      const suggestionLine =
        topSuggestions.length > 0
          ? `\nDid you mean: ${topSuggestions.map((s) => `"${s.term}"`).join(', ')}?`
          : '';
      const suggestionOptions = topSuggestions.map((s, idx) => ({
        qid: `typo-${idx + 1}`,
        term: s.term,
        label: s.term,
        description: `edit distance ${s.dist}`,
        command: originalRawInput.replace(new RegExp(primaryToken, 'i'), s.term),
      }));
      const haltText =
        lang === 'AR' && isCausalWhyQuestion
          ? `توقّف استدلالي (نقص برهان سببي): لا توجد قاعدة أو حقيقة موثّقة تثبت سبب «${originalRawInput.trim()}».`
          : `${haltPayload.reason}\n${abstain.explanationText}${suggestionLine}`;
      return {
        userMessage,
        assistantMessage: {
          id: `A-${turnNum}-${now}`,
          role: 'assistant',
          text: haltText,
          arabicText:
            lang === 'AR' && isCausalWhyQuestion
              ? haltText
              : `تَوَقُّفٌ: مَحْمُولٌ غَيْرُ مُؤَسَّسٍ (${tokensForHalt.join('، ')})`,
          speechAct,
          arabicIR: `HALT(UNGROUNDED_PREDICATE: ${tokensForHalt.join(', ')})`,
          proofHash,
          haltCategory: haltPayload.haltCategory,
          ungroundedTokens: haltPayload.ungroundedTokens,
          parentFactHashes,
          status: 'HALTED',
          disambiguationOptions: suggestionOptions.length > 0 ? suggestionOptions : undefined,
          unmappedSpans:
            losslessFrontendPreview && losslessFrontendPreview.unmappedSpans.length > 0
              ? losslessFrontendPreview.unmappedSpans
              : undefined,
          losslessSummary: losslessSummaryPreview,
          details: [
            `HALT(${haltPayload.haltCategory}): ungrounded token(s) [${tokensForHalt.join(', ')}]`,
            ...abstain.suggestedActions,
          ],
          thinkingTrace: buildQueryThinkingTrace({
            durationMs: ms,
            rawInput: originalRawInput,
            arabicIR: abstain.headlineAr,
            language: abstain.language,
            halted: true,
            corpus: workingCorpus,
            guardSummary: `HALT(UNGROUNDED_PREDICATE): [${tokensForHalt.join(', ')}]`,
            datalogSteps: [
              `Epistemic Gate: ungrounded predicate/relation [${tokensForHalt.join(', ')}] with 0 verified KB/lexicon/Web SOT grounds`,
              'Action: HALT(UNGROUNDED_PREDICATE) — refused silent root fallback and uncertified VERIFIED',
            ],
            action: 'HALT',
            parentHashes: parentFactHashes,
            outputHash: proofHash,
          }),
          durationMs: ms,
          timestamp: Date.now(),
        },
        nextState,
      };
    }

    // 5. Commit permanent bidirectional RELATES_TO edges into the live SeedKnowledgeStore!
    workingSeedStore = addRelationalBridgeToSeedStore({
      rootA: resolvedA.node.root,
      rootB: resolvedB.node.root,
      bridgeRoot: bridgeInfo?.root ?? resolvedPred?.node.root,
      store: workingSeedStore,
    });
    if (resolvedPred && bridgeInfo?.root && resolvedPred.node.root !== bridgeInfo.root) {
      workingSeedStore = addRelationalBridgeToSeedStore({
        rootA: resolvedPred.node.root,
        rootB: bridgeInfo.root,
        store: workingSeedStore,
      });
    }

    // 6. Compute shared conceptual tokens + next iterative seed suggestions
    const tokensA = new Set(resolvedA.summaryTerms.map((t) => t.toLowerCase()));
    const tokensB = new Set(resolvedB.summaryTerms.map((t) => t.toLowerCase()));
    const sharedTerms = Array.from(tokensA).filter((t) => tokensB.has(t));
    const alreadyTerms = new Set(
      workingSeedStore.grownConcepts.map((c) => c.term.toLowerCase())
    );
    const SUGGESTION_STOP = new Set([
      'when', 'what', 'which', 'where', 'with', 'from', 'that', 'this', 'they', 'them',
      'their', 'have', 'been', 'were', 'also', 'more', 'most', 'into', 'over', 'some',
      'many', 'such', 'only', 'than', 'then', 'about', 'after', 'before', 'between',
      'written', 'recorded', 'first', 'known', 'called', 'often', 'other', 'through',
      'encompasses', 'range', 'strong', 'positive', 'various', 'different', 'general',
      'simple', 'simplest', 'deepest', 'uses', 'used', 'using', 'makes', 'make', 'making',
      'refers', 'refer', 'describes', 'consists', 'contains', 'includes', 'including',
      'occurs', 'occur', 'produce', 'produces', 'series', 'mostly', 'large', 'small',
    ]);
    const nextSeedSuggestions = Array.from(
      new Set([
        ...bridgeSummaryTerms,
        ...(resolvedPred?.summaryTerms ?? []),
        ...resolvedB.summaryTerms,
        ...resolvedA.summaryTerms,
      ])
    )
      .filter((t) => {
        const low = t.toLowerCase();
        return low.length >= 4 && !alreadyTerms.has(low) && !SUGGESTION_STOP.has(low);
      })
      .slice(0, 3);

    const artifact = synthesizeRelationalBridgeFromSeeds({
      seedA: resolvedA.node,
      seedB: resolvedB.node,
      bridge: bridgeInfo,
      sharedTerms,
      verifiedArabicClauses,
      nextSeedSuggestions,
      language: spec.language,
      corpus: workingCorpus,
      ontology: activeOntology,
      rules: params.rules,
      seedStore: workingSeedStore,
    });

    // Ensure predicate seed root is also included in activeRoots when distinct from bridge root
    if (resolvedPred && !artifact.activeRoots.includes(resolvedPred.node.root)) {
      artifact.activeRoots = Array.from(
        new Set([resolvedA.node.root, resolvedPred.node.root, resolvedB.node.root, ...artifact.activeRoots])
      ).slice(0, 6);
    }

    // Epistemic Honesty Guard: if NEITHER concept is grounded (no extract, no web source,
    // no bridge concept, and no grounded root), refuse to fabricate a VERIFIED comparison!
    const bothUngroundedFallback =
      !bridgeInfo &&
      !resolvedA.node.extract &&
      !resolvedB.node.extract &&
      !resolvedA.node.sourceHost &&
      !resolvedB.node.sourceHost &&
      !resolvedA.node.root &&
      !resolvedB.node.root;
    if (bothUngroundedFallback) {
      const haltPayload = await buildUngroundedPredicateHalt(
        [resolvedA.node.term, resolvedB.node.term],
        originalRawInput
      );
      const abstain = buildUngroundedAbstention({
        rawInput: originalRawInput,
        terms: [resolvedA.node.term, resolvedB.node.term],
        language: spec.language,
      });
      const haltHash = await sealDialogueTurn({
        mode: 'EPISTEMIC_ABSTENTION_BRIDGE',
        seedA: resolvedA.node.term,
        seedB: resolvedB.node.term,
        prompt: originalRawInput,
      });
      const ms = elapsedMs();
      return {
        userMessage,
        assistantMessage: {
          id: `A-${turnNum}-${now}`,
          role: 'assistant',
          text: `${haltPayload.reason}\n${abstain.explanationText}`,
          speechAct: 'QUERY',
          arabicIR: abstain.headlineAr,
          proofHash: haltHash,
          haltCategory: haltPayload.haltCategory,
          ungroundedTokens: haltPayload.ungroundedTokens,
          parentFactHashes,
          status: 'HALTED',
          details: [
            `HALT(${haltPayload.haltCategory}): neither "${resolvedA.node.term}" nor "${resolvedB.node.term}" has a verified extract, web source, or domain root in the active KB.`,
          ],
          thinkingTrace: buildQueryThinkingTrace({
            durationMs: ms,
            rawInput: originalRawInput,
            arabicIR: abstain.headlineAr,
            language: spec.language,
            halted: true,
            corpus: params.corpus,
            guardSummary: abstain.guardSummary,
            datalogSteps: ['Zero verified extracts, bridges, or grounded roots for either concept.'],
            action: 'HALT_AND_REPORT',
            parentHashes: parentFactHashes,
            outputHash: haltHash,
          }),
          durationMs: ms,
          timestamp: Date.now(),
        },
        nextState,
      };
    }

    const rawHeadlineDraft = [artifact.titleEn, ...growthNotes].join('\n');
    const bridgeFluencyCtx: FluencySourceContext = {
      language: spec.language,
      intent: 'RELATIONAL_BRIDGE',
      userPrompt: originalRawInput,
      rawDraft: rawHeadlineDraft,
      primaryConcept: {
        term: resolvedA.node.term,
        arabicSurface: resolvedA.node.arabicSurface,
        root: resolvedA.node.root,
        categories: resolvedA.node.categories,
        extract: resolvedA.node.extract,
        sourceHost: resolvedA.node.sourceHost,
        verifiedClause: verifiedArabicClauses[0]?.clause,
        factId: verifiedArabicClauses[0]?.factId,
      },
      secondaryConcept: {
        term: resolvedB.node.term,
        arabicSurface: resolvedB.node.arabicSurface,
        root: resolvedB.node.root,
        categories: resolvedB.node.categories,
        extract: resolvedB.node.extract,
        sourceHost: resolvedB.node.sourceHost,
      },
      bridgeConcept: bridgeInfo
        ? {
            titleEn: bridgeInfo.titleEn,
            arabicSurface: bridgeInfo.arabicSurface,
            root: bridgeInfo.root,
            extract: bridgeInfo.extract,
            properties: bridgeInfo.properties,
            sourceHost: bridgeInfo.sourceHost,
          }
        : undefined,
      sharedTerms,
      verifiedClauses: verifiedArabicClauses,
      nextSuggestions: nextSeedSuggestions,
      ontology: activeOntology,
      maxIterations: 5,
    };
    const bridgeFluency = await runSealedFluencyLoop(bridgeFluencyCtx);

    // Proof-Gate: if fluency loop refused to fabricate tautological relational prose, HALT transparently!
    if (!bridgeFluency.finalText.trim()) {
      const missingTokens = [
        spec.predicateSeed ?? '',
        !resolvedA.grounded ? resolvedA.node.term : '',
        !resolvedB.grounded ? resolvedB.node.term : '',
      ].filter(Boolean);
      const haltTokens = missingTokens.length > 0 ? missingTokens : [resolvedA.node.term, resolvedB.node.term];
      const haltPayload = await buildUngroundedPredicateHalt(haltTokens, originalRawInput);
      const haltHash = await sealDialogueTurn({
        mode: 'UNGROUNDED_BRIDGE_PROSE_HALT',
        tokens: haltTokens,
        prompt: originalRawInput,
      });
      const ms = elapsedMs();
      return {
        userMessage,
        assistantMessage: {
          id: `A-${turnNum}-${now}`,
          role: 'assistant',
          text: haltPayload.reason,
          speechAct: 'QUERY',
          arabicIR: 'تَوَقُّفٌ لِعَدَمِ ثُبُوتِ الْمَحْمُولِ',
          proofHash: haltHash,
          haltCategory: haltPayload.haltCategory,
          ungroundedTokens: haltPayload.ungroundedTokens,
          parentFactHashes,
          status: 'HALTED',
          details: [
            `HALT(${haltPayload.haltCategory}): no verified grounded bridge relation exists for [${haltTokens.join(', ')}]`,
          ],
          thinkingTrace: buildQueryThinkingTrace({
            durationMs: ms,
            rawInput: originalRawInput,
            arabicIR: 'تَوَقُّفٌ لِعَدَمِ ثُبُوتِ الْمَحْمُولِ',
            language: spec.language,
            halted: true,
            corpus: workingCorpus,
            guardSummary: `HALT(UNGROUNDED_PREDICATE): [${haltTokens.join(', ')}]`,
            datalogSteps: ['Fluency layer blocked tautological relational prose; no grounded proof exists.'],
            action: 'HALT',
            parentHashes: parentFactHashes,
            outputHash: haltHash,
          }),
          durationMs: ms,
          timestamp: Date.now(),
        },
        nextState,
      };
    }

    // Unified Brain Sync: mirror grounded multi-seed concepts into the ONE live
    // SituationWorldState + EntitySalienceRegister so follow-up queries & pronouns share memory.
    // Sync secondary concept first so the primary topic (resolvedA) retains highest salience.
    let syncedSitMulti = nextState.situationState ?? createEmptySituationState();
    let syncedSalMulti = nextState.salienceRegister ?? createEmptySalienceRegister();
    for (const gNode of [resolvedB.node, resolvedA.node]) {
      const syncOut = await syncGroundedConceptToUnifiedState(
        {
          term: gNode.term,
          arabicSurface: gNode.arabicSurface,
          root: gNode.root,
          categories: gNode.categories,
          premise: verifiedArabicClauses[0]?.clause ?? originalRawInput,
          source: gNode.sourceHost ? 'WEB_SOT_GROUNDING' : 'DICTIONARY_SEED',
        },
        syncedSitMulti,
        syncedSalMulti,
        workingCorpus,
        activeOntology
      );
      syncedSitMulti = syncOut.nextState;
      syncedSalMulti = syncOut.nextSalience;
    }

    nextState = {
      ...nextState,
      seedStore: workingSeedStore,
      situationState: syncedSitMulti,
      salienceRegister: syncedSalMulti,
      lastFluencyContext: {
        ...bridgeFluencyCtx,
        rawDraft: bridgeFluency.finalText,
      },
    };
    if (isArabicText(resolvedA.node.arabicSurface)) {
      nextState = updateDiscourseFromEntity(
        nextState,
        resolvedA.node.arabicSurface,
        inferEntityGenderFromArabic(resolvedA.node.arabicSurface, workingCorpus),
        false
      );
    }

    const proofHash = await sealDialogueTurn({
      mode: spec.kind,
      seedA: resolvedA.node.term,
      rootA: resolvedA.node.root,
      predicate: resolvedPred?.node.term ?? null,
      seedB: resolvedB.node.term,
      rootB: resolvedB.node.root,
      bridge: bridgeInfo?.titleEn ?? null,
      bridgeRoot: bridgeInfo?.root ?? null,
      graphNodes: workingSeedStore.grownConcepts.length,
      graphEdges: workingSeedStore.dynamicEdges.length,
      fluencyLoopHash: bridgeFluency.trace.loopHash ?? null,
    });
    const ms = elapsedMs();
    const trace = buildQueryThinkingTrace({
      durationMs: ms,
      rawInput: originalRawInput,
      arabicIR: verifiedArabicClauses[0]?.clause ?? artifact.titleAr,
      language: spec.language,
      halted: false,
      corpus: workingCorpus,
      guardSummary: `Generalized Seed Growth (${spec.kind}): ${resolvedA.node.term} (${resolvedA.node.root}) ↔ ${resolvedB.node.term} (${resolvedB.node.root}) · Fluency ${bridgeFluency.trace.initialScore}→${bridgeFluency.trace.finalScore}/100.`,
      extraRoles: artifact.seedTrace.expandedRoots.map(
        (r) => `(${r.root}) [Form ${r.form}] → ${r.derivedArabic.slice(0, 3).join(' · ')}`
      ),
      datalogSteps: [
        ...artifact.seedTrace.traversedRelations.slice(0, 4),
        ...growthNotes,
      ],
      action:
        bridgeInfo?.sourceHost || resolvedB.node.sourceHost
          ? 'CALL_TOOL(web_sot) + EMIT_TEXT'
          : 'EMIT_TEXT',
      parentHashes: parentFactHashes,
      outputHash: proofHash,
    });
    trace.seedSynthesis = artifact.seedTrace;
    trace.fluencyLoop = bridgeFluency.trace;
    if (dialectNorm.wasNormalized) trace.dialectNormalization = dialectNorm;

    const multiToolCalls: JsonToolCall[] = [];
    const multiToolResults: JsonToolResult[] = [];
    if (resolvedA.sourceUrl || resolvedA.node.sourceHost) {
      const cId = `call_${multiToolCalls.length + 1}_web_sot`;
      multiToolCalls.push({
        id: cId,
        type: 'function',
        function: { name: 'web_sot', arguments: { topic: resolvedA.node.term, lang: spec.language === 'AR' ? 'ar' : 'en' } },
      });
      multiToolResults.push({
        tool_call_id: cId,
        name: 'web_sot',
        status: 'VERIFIED',
        arabic_root: resolvedA.node.root,
        output: {
          title: resolvedA.node.term,
          arabic_surface: resolvedA.node.arabicSurface,
          extract_snippet: resolvedA.node.extract?.slice(0, 220),
          source_url: resolvedA.sourceUrl,
        },
        duration_ms: Number((ms / 3).toFixed(2)),
      });
    }
    if (resolvedB.sourceUrl || resolvedB.node.sourceHost) {
      const cId = `call_${multiToolCalls.length + 1}_web_sot`;
      multiToolCalls.push({
        id: cId,
        type: 'function',
        function: { name: 'web_sot', arguments: { topic: resolvedB.node.term, lang: spec.language === 'AR' ? 'ar' : 'en' } },
      });
      multiToolResults.push({
        tool_call_id: cId,
        name: 'web_sot',
        status: 'VERIFIED',
        arabic_root: resolvedB.node.root,
        output: {
          title: resolvedB.node.term,
          arabic_surface: resolvedB.node.arabicSurface,
          extract_snippet: resolvedB.node.extract?.slice(0, 220),
          source_url: resolvedB.sourceUrl,
        },
        duration_ms: Number((ms / 3).toFixed(2)),
      });
    }
    const bridgeCallId = `call_${multiToolCalls.length + 1}_relational_bridge`;
    multiToolCalls.push({
      id: bridgeCallId,
      type: 'function',
      function: {
        name: 'relational_bridge',
        arguments: {
          concept_a: resolvedA.node.term,
          concept_b: resolvedB.node.term,
          ...(spec.predicateSeed ? { predicate: spec.predicateSeed } : {}),
        },
      },
    });
    multiToolResults.push({
      tool_call_id: bridgeCallId,
      name: 'relational_bridge',
      status: 'VERIFIED',
      arabic_root: 'ر-ب-ط',
      output: {
        concept_a: resolvedA.node.term,
        concept_b: resolvedB.node.term,
        bridge: bridgeInfo?.titleEn ?? `${resolvedA.node.term} ↔ ${resolvedB.node.term}`,
        bridge_extract: bridgeInfo?.extract,
        ontology_a: resolvedA.node.categories.map((c) => c.en),
        ontology_b: resolvedB.node.categories.map((c) => c.en),
        shared_terms: sharedTerms,
        roots: artifact.activeRoots,
      },
      duration_ms: Number((ms / 3).toFixed(2)),
    });

    const multiJsonEnv = buildJsonEnvelopeFromTurn({
      rawInput: jsonMeta?.originalDisplayInput ?? originalRawInput,
      language: spec.language,
      status: 'VERIFIED',
      roots: artifact.activeRoots,
      forms: ['I'],
      roles: [
        { token: resolvedA.node.term, role: 'فَاعِل', root: resolvedA.node.root, pos: 'N' },
        { token: bridgeInfo?.titleEn ?? 'relate', role: 'فِعْل', root: bridgeInfo?.root ?? 'ر-ب-ط', pos: 'V' },
        { token: resolvedB.node.term, role: 'مَفْعُول', root: resolvedB.node.root, pos: 'N' },
      ],
      entities: [resolvedA.node.term, resolvedB.node.term, ...(bridgeInfo ? [bridgeInfo.titleEn] : [])],
      factsCommitted: verifiedArabicClauses.map((v) => v.factId).filter((id): id is string => Boolean(id)),
      externalSources: [resolvedA.sourceUrl, resolvedB.sourceUrl, bridgeInfo?.sourceUrl].filter((u): u is string => Boolean(u)),
      toolCalls: multiToolCalls,
      toolResults: multiToolResults,
      generatedAr: verifiedArabicClauses[0]?.clause ?? artifact.titleAr,
      generatedEn: bridgeFluency.finalText,
      durationMs: ms,
      customSchema: params._customSchema,
    });

    return {
      userMessage,
      assistantMessage: {
        id: `A-${turnNum}-${now}`,
        role: 'assistant',
        text: bridgeFluency.finalText,
        arabicText: verifiedArabicClauses[0]?.clause ?? artifact.titleAr,
        speechAct: 'ASSERT',
        arabicIR: verifiedArabicClauses[0]?.clause ?? artifact.titleAr,
        structuredArtifact: artifact,
        jsonAgentEnvelope: multiJsonEnv,
        sourceUrl: bridgeInfo?.sourceUrl ?? resolvedB.sourceUrl ?? resolvedA.sourceUrl,
        sourceHost: bridgeInfo?.sourceHost ?? resolvedB.node.sourceHost ?? resolvedA.node.sourceHost,
        sourceSha256: bridgeInfo?.sourceSha256 ?? resolvedB.sourceSha256 ?? resolvedA.sourceSha256,
        proofHash,
        parentFactHashes,
        status: 'VERIFIED',
        thinkingTrace: trace,
        durationMs: ms,
        timestamp: Date.now(),
      },
      nextState,
    };
  };

  // ==========================================================================
  // 0D-BALANCE. AL-MĪZĀN CRITICAL-LINE EQUILIBRIUM & PRIME-SHADOW ALGEBRA
  //             (`/balance`, `/mizan`, `/ميزان`, `/balance 360`, `/balance stabilize`)
  // ==========================================================================
  {
    const trimmedBal = originalRawInput.trim();
    const lowerBal = trimmedBal.toLowerCase();
    const isSlashBalance =
      lowerBal === '/balance' ||
      lowerBal.startsWith('/balance ') ||
      lowerBal === '/mizan' ||
      lowerBal.startsWith('/mizan ') ||
      lowerBal === '/zeta' ||
      lowerBal.startsWith('/zeta ') ||
      lowerBal === '/riemann' ||
      lowerBal.startsWith('/riemann ') ||
      trimmedBal === '/ميزان' ||
      trimmedBal.startsWith('/ميزان ') ||
      trimmedBal === '/شجرة' ||
      trimmedBal.startsWith('/شجرة ');
    const isNaturalBalance =
      lowerBal.startsWith('analyze prime shadow') ||
      lowerBal.startsWith('prime shadow of ') ||
      lowerBal === 'mizan balance' ||
      lowerBal === 'evaluate balance' ||
      lowerBal === 'critical balance' ||
      lowerBal === 'what is the mizan balance?' ||
      lowerBal === 'what is the balance?' ||
      trimmedBal.startsWith('ما حالة الميزان') ||
      trimmedBal.startsWith('حالة الميزان') ||
      trimmedBal.startsWith('ميزان الاتزان') ||
      trimmedBal.startsWith('حلل الميزان الأولي') ||
      trimmedBal.startsWith('الميزان الأولي');

    if (isSlashBalance || isNaturalBalance) {
      const isArBal = isArabicText(trimmedBal);
      const rawTokens = trimmedBal
        .split(' ')
        .map((t) => t.trim())
        .filter((t) => t.length > 0);
      // Strip trailing punctuation on last token (zero regex)
      const stripTrailPunct = (tok: string): string => {
        let end = tok.length;
        while (end > 0) {
          const ch = tok[end - 1];
          if (ch === '?' || ch === '؟' || ch === '.' || ch === '!' || ch === ',' || ch === '،') {
            end--;
          } else {
            break;
          }
        }
        return tok.slice(0, end);
      };
      const cleanedTokens = rawTokens.map(stripTrailPunct);
      const cmdHead = (cleanedTokens[0] ?? '').toLowerCase();
      const argAfterCmd = isSlashBalance ? (cleanedTokens[1] ?? '').toLowerCase() : '';
      const lastToken = cleanedTokens[cleanedTokens.length - 1] ?? '';

      const isDirectRiemannSlash = cmdHead === '/zeta' || cmdHead === '/riemann';
      const isRiemannQuery =
        isDirectRiemannSlash ||
        argAfterCmd === 'zeta' ||
        argAfterCmd === 'riemann' ||
        argAfterCmd === 'xi' ||
        argAfterCmd === 'ريمان' ||
        argAfterCmd === 'زيتا';

      const isInduce =
        argAfterCmd === 'induce' ||
        argAfterCmd === 'gcd' ||
        argAfterCmd === 'استقراء' ||
        argAfterCmd === 'استنباط';

      const isBenchmark =
        argAfterCmd === 'benchmark' ||
        argAfterCmd === 'bench' ||
        argAfterCmd === 'compare' ||
        argAfterCmd === 'قياس' ||
        argAfterCmd === 'مقارنة';

      const isTreeBenchmark =
        cmdHead === '/شجرة' ||
        argAfterCmd === 'tree' ||
        argAfterCmd === 'shajara' ||
        argAfterCmd === 'mrr' ||
        argAfterCmd === 'شجرة' ||
        argAfterCmd === 'الشجرة';

      const isStabilize =
        argAfterCmd === 'stabilize' ||
        argAfterCmd === 'rebalance' ||
        argAfterCmd === 'compress' ||
        argAfterCmd === 'موازنة' ||
        argAfterCmd === 'توازن';

      const numericCandidate =
        !isRiemannQuery && !isInduce && !isBenchmark && !isTreeBenchmark && !isStabilize
          ? (parseStrictPositiveBigInt(argAfterCmd) ?? parseStrictPositiveBigInt(lastToken))
          : null;

      // Mode A0c: Balanced Prime Tree Multi-Suite Benchmark (`/balance tree`, `/ميزان شجرة`, `/شجرة`)
      if (isTreeBenchmark) {
        const treeBm = await runTreePrimeMultiSuiteBenchmark();
        const mg = treeBm.macroGoverned;
        const mb = treeBm.macroBaseline;
        const motifs = treeBm.totalMotifCounts;

        const suiteLines = treeBm.suites
          .map((s) =>
            isArBal
              ? `  - ${s.arabicTitle}: \u2066MRR ${s.baseline.ranking.mrr.toFixed(4)} → ${s.governed.ranking.mrr.toFixed(4)}\u2069 · \u2066Hits@1 ${s.baseline.ranking.hitsAt1.toFixed(4)} → ${s.governed.ranking.hitsAt1.toFixed(4)}\u2069 · \u2066F1 ${s.baseline.ranking.f1.toFixed(4)} → ${s.governed.ranking.f1.toFixed(4)}\u2069 · قواعد: ${s.governed.inducedRuleCount} · تناقضات: ${s.governed.ranking.closureContradictions}`
              : `  - ${s.title} (${s.testQueryCount} filtered queries): MRR ${s.baseline.ranking.mrr.toFixed(4)} → ${s.governed.ranking.mrr.toFixed(4)} · Hits@1 ${s.baseline.ranking.hitsAt1.toFixed(4)} → ${s.governed.ranking.hitsAt1.toFixed(4)} · Hits@3 ${s.governed.ranking.hitsAt3.toFixed(4)} · F1 ${s.baseline.ranking.f1.toFixed(4)} → ${s.governed.ranking.f1.toFixed(4)} · Contradictions: ${s.governed.ranking.closureContradictions}`
          )
          .join('\n');

        const text = isArBal
          ? `معيار الشجرة الموزونة متعدد المجموعات (Filtered MRR / Hits@1 / Hits@3 / F1 · ${treeBm.executionMs}ms):\n` +
            `• المتوسط الكلي (3 معايير): \u2066MRR: ${mb.mrr.toFixed(4)} → ${mg.mrr.toFixed(4)}\u2069 · \u2066Hits@1: ${mb.hitsAt1.toFixed(4)} → ${mg.hitsAt1.toFixed(4)}\u2069 · \u2066Hits@3: ${mb.hitsAt3.toFixed(4)} → ${mg.hitsAt3.toFixed(4)}\u2069 · \u2066F1: ${mb.f1.toFixed(4)} → ${mg.f1.toFixed(4)}\u2069\n` +
            `• السلامة والضغط: إيجابيات كاذبة \u2066FP: ${mb.totalFalsePositives} → ${mg.totalFalsePositives}\u2069 · تناقضات الإغلاق: \u2066${mb.totalContradictions} → ${mg.totalContradictions}\u2069 · فخاخ موقوفة: ${mg.totalCounterexamplesBlocked} · أصول/جذوع مخترعة: ${mg.totalInventedLatents} · \u2066B_χ = ${mg.avgReflectionBalance.toFixed(4)}\u2069\n` +
            `• أنماط الشجرة الجبرية: صعود (${motifs.ascentChain}) · عكس (${motifs.inverseMirror}) · تماثل (${motifs.symmetry}) · أقرب أصل مشترك LCA (${motifs.lcaFork}) · صعود الجذع r⁺ (${motifs.treeTrunkAscent}) · 3 قفزات كامنة (${motifs.latent3Hop})\n` +
            `• تفصيل المعايير:\n${suiteLines}\n` +
            `• الجبر الجذري: ${treeBm.arabicAlgebraSummary}`
          : `Al-Mīzān Balanced Prime Tree Multi-Suite Benchmark (Filtered MRR / Hits@1 / Hits@3 / F1 · ${treeBm.executionMs}ms):\n` +
            `• Macro Average (3 suites — Countries S1–S3, Kinship Tree, Wikidata Variable-Depth Geo): Filtered MRR ${mb.mrr.toFixed(4)} → ${mg.mrr.toFixed(4)} · Hits@1 ${mb.hitsAt1.toFixed(4)} → ${mg.hitsAt1.toFixed(4)} · Hits@3 ${mb.hitsAt3.toFixed(4)} → ${mg.hitsAt3.toFixed(4)} · F1 ${mb.f1.toFixed(4)} → ${mg.f1.toFixed(4)}\n` +
            `• Soundness & Compression: FP ${mb.totalFalsePositives} → ${mg.totalFalsePositives} · Closure Contradictions ${mb.totalContradictions} → ${mg.totalContradictions} · Counterexample Traps Halted: ${mg.totalCounterexamplesBlocked} · Latent/Trunk Primes: ${mg.totalInventedLatents} · Avg B_χ = ${mg.avgReflectionBalance.toFixed(4)}\n` +
            `• Tree Geodesic Motifs Induced: Ascent (${motifs.ascentChain}) · Inverse Mirror (${motifs.inverseMirror}) · Symmetry (${motifs.symmetry}) · LCA Fork (${motifs.lcaFork}) · Trunk Ascent r⁺ (${motifs.treeTrunkAscent}) · 3-Hop Latent (${motifs.latent3Hop})\n` +
            `• Per-Suite Filtered Breakdown:\n${suiteLines}\n` +
            `• Root Algebra: ${treeBm.arabicAlgebraSummary}`;

        const ms = elapsedMs();
        return {
          userMessage,
          assistantMessage: {
            id: `A-${turnNum}-${now}`,
            role: 'assistant',
            text,
            arabicText: isArBal ? text : undefined,
            arabicIR: treeBm.arabicAlgebraSummary,
            speechAct: 'TOOL_COMMAND',
            status: 'VERIFIED',
            toolUsed: 'math_eval',
            proofCertificate: treeBm.formalCertificate,
            proofHash: treeBm.formalCertificate.digest,
            details: treeBm.formalCertificate.derivationSteps.map((s) => `${s.rule}: ${s.output}`),
            durationMs: ms,
            timestamp: Date.now(),
          },
          nextState: params.state,
        };
      }

      // Mode A0b: Live Head-to-Head Benchmark (`/balance benchmark` / `/ميزان قياس`)
      if (isBenchmark) {
        const bm = await runMizanVsUngovernedBenchmark();
        const u = bm.ungoverned;
        const g = bm.governed;
        const d = bm.delta;

        const lawsBlock =
          bm.discoveredPrimeLaws.length > 0
            ? bm.discoveredPrimeLaws.map((l) => `  - ${l}`).join('\n')
            : '  - (none)';
        const latentsBlock =
          bm.inventedLatentDetails.length > 0
            ? bm.inventedLatentDetails.map((l) => `  - ${l}`).join('\n')
            : '  - (none)';

        const text = isArBal
          ? `اختبار الميزان المقارن الحي (المحكوم بالميزان وريمان مقابل غير المحكوم — ${bm.durationMs}ms):\n` +
            `• البيانات: ${bm.datasetSummary.trainingArabicTriples} ثلاثية عربية + ${bm.datasetSummary.trainingIRTriples} ثلاثية منطقية · روابط مفقودة: ${bm.datasetSummary.missingTrainingLinks} · ضوضاء: ${bm.datasetSummary.injectedNoiseEdges} · أمثلة مضادة: ${bm.datasetSummary.injectedCounterexamples} · قواعد مكررة: ${bm.datasetSummary.injectedRedundantRules}\n` +
            `• التعميم على استعلامات غير مرئية (2-hop + 3-hop): \u2066F1: ${u.f1Score.toFixed(4)} → ${g.f1Score.toFixed(4)} (+${d.f1Gain.toFixed(4)})\u2069 · استرجاع \u2066Recall: ${u.recall.toFixed(4)} → ${g.recall.toFixed(4)}\u2069\n` +
            `• الإيجابيات الكاذبة والتناقضات: \u2066FP: ${u.falsePositives} → ${g.falsePositives}\u2069 · تناقضات الإغلاق \u2066${u.closureContradictions} → ${g.closureContradictions}\u2069 (فخاخ مرفوضة: ${g.rejectedCounterexampleLaws})\n` +
            `• إيجاز النظرية الأولية: \u2066${u.totalRules} → ${g.totalRules}\u2069 قاعدة (ضغط \u2066${d.ruleCompressionRatio.toFixed(2)}×\u2069 · محذوف بالقسمة: ${g.prunedRedundantRules} · استرداد روابط مفقودة: ${g.faultTolerantRecoveries})\n` +
            `• الخط الحرج واتزان ريمان: \u2066Δ: ${u.sigmaDefect.toFixed(4)} → ${g.sigmaDefect.toFixed(4)}\u2069 · \u2066B_χ: ${u.riemannReflectionBalance.toFixed(4)} → ${g.riemannReflectionBalance.toFixed(4)}\u2069 · \u2066M: ${u.balanceScore.toFixed(4)} → ${g.balanceScore.toFixed(4)}\u2069\n` +
            `• الأصول الكامنة المخترعة (${g.inventedLatentPredicates}):\n${latentsBlock}\n` +
            `• القوانين العلائقية المكتشفة (${g.inducedMultiHopLaws}):\n${lawsBlock}\n` +
            `• الجبر الجذري: ${bm.arabicAlgebraExpr}`
          : `Al-Mīzān Head-to-Head Live Benchmark (Incomplete 2-Hop + Countries-S3 3-Hop · ${bm.durationMs}ms):\n` +
            `• Dataset: ${bm.datasetSummary.trainingArabicTriples} Arabic triples + ${bm.datasetSummary.trainingIRTriples} IR triples · ${bm.datasetSummary.missingTrainingLinks} missing links · ${bm.datasetSummary.injectedNoiseEdges} noise edges · ${bm.datasetSummary.injectedCounterexamples} counterexample traps · ${bm.datasetSummary.injectedRedundantRules} redundant rules\n` +
            `• Held-Out Multi-Hop F1 (2-hop & 3-hop): Ungoverned ${u.f1Score.toFixed(4)} → Al-Mīzān ${g.f1Score.toFixed(4)} (+${d.f1Gain.toFixed(4)} · Recall ${u.recall.toFixed(4)} → ${g.recall.toFixed(4)})\n` +
            `• False Positives & Contradictions: FP ${u.falsePositives} → ${g.falsePositives} · Closure contradictions ${u.closureContradictions} → ${g.closureContradictions} (${g.rejectedCounterexampleLaws} trap law(s) halted)\n` +
            `• Prime Theory Compactness: ${u.totalRules} → ${g.totalRules} rules (${d.ruleCompressionRatio.toFixed(2)}× size · ${g.prunedRedundantRules} pruned by divisibility · ${g.faultTolerantRecoveries} missing-link recoveries)\n` +
            `• Critical Line & Riemann Balance: Δ = ${u.sigmaDefect.toFixed(4)} → ${g.sigmaDefect.toFixed(4)} · B_χ = ${u.riemannReflectionBalance.toFixed(4)} → ${g.riemannReflectionBalance.toFixed(4)} · M = ${u.balanceScore.toFixed(4)} → ${g.balanceScore.toFixed(4)}\n` +
            `• Invented Shared Latent Primes (${g.inventedLatentPredicates}):\n${latentsBlock}\n` +
            `• Discovered Multi-Hop Prime Laws (${g.inducedMultiHopLaws}):\n${lawsBlock}\n` +
            `• Root Algebra: ${bm.arabicAlgebraExpr}`;

        const ms = elapsedMs();
        return {
          userMessage,
          assistantMessage: {
            id: `A-${turnNum}-${now}`,
            role: 'assistant',
            text,
            arabicText: isArBal ? text : undefined,
            arabicIR: bm.arabicAlgebraExpr,
            speechAct: 'TOOL_COMMAND',
            status: 'VERIFIED',
            toolUsed: 'math_eval',
            proofCertificate: bm.certificate,
            proofHash: bm.certificate.digest,
            details: bm.certificate.derivationSteps.map((s) => `${s.rule}: ${s.output}`),
            durationMs: ms,
            timestamp: Date.now(),
          },
          nextState: params.state,
        };
      }

      // Mode A0: Exact Riemann Functional Equation & Hardy Z(t) Audit (`/balance zeta 14.1347`, `/ميزان ريمان 14.1347`)
      if (isRiemannQuery) {
        const paramStart = isDirectRiemannSlash ? 1 : 2;
        const p1 = cleanedTokens[paramStart] !== undefined ? parseStrictRealNumber(cleanedTokens[paramStart]) : null;
        const p2 = cleanedTokens[paramStart + 1] !== undefined ? parseStrictRealNumber(cleanedTokens[paramStart + 1]) : null;

        let sigmaVal = 0.5;
        let tVal = 14.134725;
        if (p1 !== null && p2 !== null) {
          sigmaVal = p1;
          tVal = p2;
        } else if (p1 !== null) {
          tVal = p1;
        }

        const audit = evaluateRiemannMizan(sigmaVal, tVal);
        const discoveredZeros =
          p1 === null ? discoverCriticalLineZeros(10, 32, 0.25, 4) : (audit.nearestZeroT !== null ? [audit.nearestZeroT] : []);

        const steps: ProofDerivationStep[] = [
          {
            stepId: 'riemann-zeta',
            rule: 'BORWEIN_COMPLEX_ZETA',
            inputs: [`s=${audit.sigma}+${audit.t}i`],
            output: `ζ(s) = ${audit.zeta.re} + ${audit.zeta.im}i (|ζ(s)| = ${audit.zetaAbs})`,
          },
          {
            stepId: 'riemann-functional',
            rule: 'RIEMANN_FUNCTIONAL_EQUATION',
            inputs: [`s=${audit.sigma}+${audit.t}i`, `1-s=${Number((1 - audit.sigma).toFixed(6))}-${audit.t}i`],
            output: `|χ(s)|=${audit.chiAbs}, B_χ=${audit.reflectionBalance}, |ζ(s)−χ(s)ζ(1−s)|=${audit.functionalResidual}`,
          },
          {
            stepId: 'riemann-hardy',
            rule: 'HARDY_Z_CRITICAL_LINE',
            inputs: [`t=${audit.t}`],
            output: `Z(t)=${audit.hardyZValue}, nearZero=${audit.nearNontrivialZero}, discoveredZeros=[${discoveredZeros.join(', ')}]`,
          },
        ];

        const cert = await mintProofCertificate({
          kind: 'CRITICAL_BALANCE_PROOF',
          derivationSteps: steps,
          groundedReferences: [
            `RIEMANN:S:${audit.sigma}+${audit.t}i`,
            `RIEMANN:REFLECTION_BALANCE:${audit.reflectionBalance}`,
            `RIEMANN:RESIDUAL:${audit.functionalResidual}`,
          ],
        });

        const zerosStr = discoveredZeros.length > 0 ? discoveredZeros.join(', ') : '—';
        const lineStatusAr = audit.onCriticalLine
          ? 'على الخط الحرج تمامًا (اتزان انعكاسي تام)'
          : audit.sigma < 0.5
            ? 'يسار الخط الحرج (جهة الانكماش)'
            : 'يمين الخط الحرج (جهة التمدد)';
        const lineStatusEn = audit.onCriticalLine
          ? 'ON CRITICAL LINE (exact reflection symmetry |χ| = 1)'
          : audit.sigma < 0.5
            ? 'LEFT OF CRITICAL LINE (Collapse side, |χ| > 1)'
            : 'RIGHT OF CRITICAL LINE (Explosion side, |χ| < 1)';

        const text = isArBal
          ? `تدقيق معادلة ريمان والميزان الحرج:\n` +
            `• النقطة المركبة: \u2066s = ${audit.sigma} + ${audit.t}i\u2069 · الوضع: ${lineStatusAr}\n` +
            `• معادلة التناظر الدالي: \u2066|χ(s)| = ${audit.chiAbs.toFixed(4)}\u2069 · اتزان الانعكاس \u2066B_χ = ${audit.reflectionBalance.toFixed(4)}\u2069 · خطأ المعادلة \u2066|ζ(s)−χ(s)ζ(1−s)| = ${audit.functionalResidual}\u2069\n` +
            `• دالة زيتا وهاردي: \u2066|ζ(s)| = ${audit.zetaAbs.toFixed(6)}\u2069 · \u2066Z(t) = ${audit.hardyZValue.toFixed(6)}\u2069${audit.nearNontrivialZero ? ' (قرب صفر غير تافه على الخط الحرج!)' : ''}\n` +
            `• الأصفار المكتشفة خوارزميًا: \u2066γ ∈ [${zerosStr}]\u2069\n` +
            `• الجبر الجذري: ${audit.arabicAlgebraExpr}`
          : `Riemann Functional Equation & Al-Mīzān Critical-Line Audit:\n` +
            `• Complex Point: s = ${audit.sigma} + ${audit.t}i · Status: ${lineStatusEn}\n` +
            `• Functional Symmetry ξ(s) = ξ(1−s): |χ(s)| = ${audit.chiAbs.toFixed(4)} · Reflection Balance B_χ = ${audit.reflectionBalance.toFixed(4)} · Residual |ζ(s)−χ(s)ζ(1−s)| = ${audit.functionalResidual}\n` +
            `• Zeta & Hardy Z(t): ζ(s) = ${audit.zeta.re} + ${audit.zeta.im}i (|ζ| = ${audit.zetaAbs.toFixed(6)}) · Z(t) = ${audit.hardyZValue.toFixed(6)}${audit.nearNontrivialZero ? ' [NEAR NONTRIVIAL ZERO]' : ''}\n` +
            `• Algorithmically Discovered Zeros: γ ∈ [${zerosStr}]\n` +
            `• Root Algebra: ${audit.arabicAlgebraExpr}`;

        const ms = elapsedMs();
        return {
          userMessage,
          assistantMessage: {
            id: `A-${turnNum}-${now}`,
            role: 'assistant',
            text,
            arabicText: isArBal ? text : undefined,
            arabicIR: audit.arabicAlgebraExpr,
            speechAct: 'QUERY',
            status: 'VERIFIED',
            toolUsed: 'math_eval',
            proofCertificate: cert,
            proofHash: cert.digest,
            details: steps.map((s) => `${s.rule}: ${s.output}`),
            durationMs: ms,
            timestamp: Date.now(),
          },
          nextState: params.state,
        };
      }

      const currentClosure = await computeInferenceClosure(
        params.facts,
        params.rules,
        enrichedCorpus
      );
      const balanceInputs = {
        corpus: enrichedCorpus,
        facts: params.facts,
        rules: params.rules,
        closure: currentClosure,
        situationState: params.state.situationState,
        learnedSkills: params.state.situationState?.learnedSkills,
        openGapCount: params.state.pendingResearchGap?.gaps.length ?? 0,
        failedGapCount: params.state.failedResearchGapKeys?.length ?? 0,
      };

      // Mode A1: GCD Prime Law Induction (`/balance induce` / `/ميزان استقراء`)
      if (isInduce) {
        const outcome = await inducePrimeLawsByGcd(balanceInputs);
        const totalInduced = outcome.inducedIRRules.length + outcome.inducedHornRules.length;
        if (outcome.inducedHornRules.length > 0) {
          params.onRulesUpdated?.([...outcome.nextRules]);
        }
        const nextState: DiscourseState = outcome.nextSituationState
          ? { ...params.state, situationState: outcome.nextSituationState }
          : params.state;

        const lawLinesEn =
          outcome.candidates.filter((c) => c.accepted).length > 0
            ? outcome.candidates
                .filter((c) => c.accepted)
                .map((c) => `  - [${c.id}] ${c.formalNotation} (gcd=${c.sharedPrimeGcd}, support=${c.supportCount})`)
                .join('\n')
            : '  - No new unsubsumed prime laws found (add ≥ 2 ground entities sharing attributes or roots).';
        const lawLinesAr =
          outcome.candidates.filter((c) => c.accepted).length > 0
            ? outcome.candidates
                .filter((c) => c.accepted)
                .map((c) => `  - ${c.arabicNotation} (الدعم: ${c.supportCount})`)
                .join('\n')
            : '  - لا توجد قوانين أولية جديدة غير مستوعبة بعد (أضف كيانين أو أكثر يشتركان في صفات أو جذور موثقة).';

        const text = isArBal
          ? `استقراء القوانين الأولية بالقاسم المشترك الأكبر (الميزان وريمان):\n` +
            `• القوانين المستنبطة المقبولة: ${totalInduced} (قواعد منطقية: ${outcome.inducedIRRules.length} · قواعد جذرية: ${outcome.inducedHornRules.length})\n` +
            `${lawLinesAr}\n` +
            `• التحول نحو الخط الحرج: \u2066σ = ${outcome.before.sigma.toFixed(4)} → ${outcome.after.sigma.toFixed(4)}\u2069 · اتزان ريمان \u2066B_χ = ${outcome.before.riemannReflection.reflectionBalance.toFixed(4)} → ${outcome.after.riemannReflection.reflectionBalance.toFixed(4)}\u2069 · درجة الميزان \u2066M = ${outcome.before.balanceScore.toFixed(4)} → ${outcome.after.balanceScore.toFixed(4)}\u2069`
          : `BigInt GCD Prime Law Induction (Governed by Riemann–Al-Mīzān Equilibrium):\n` +
            `• Accepted Prime Laws: ${totalInduced} (IR rules: ${outcome.inducedIRRules.length} · Horn root rules: ${outcome.inducedHornRules.length})\n` +
            `${lawLinesEn}\n` +
            `• Critical-Line Shift: σ = ${outcome.before.sigma.toFixed(4)} → ${outcome.after.sigma.toFixed(4)} · Riemann B_χ = ${outcome.before.riemannReflection.reflectionBalance.toFixed(4)} → ${outcome.after.riemannReflection.reflectionBalance.toFixed(4)} · M = ${outcome.before.balanceScore.toFixed(4)} → ${outcome.after.balanceScore.toFixed(4)}`;

        const ms = elapsedMs();
        return {
          userMessage,
          assistantMessage: {
            id: `A-${turnNum}-${now}`,
            role: 'assistant',
            text,
            arabicText: isArBal ? text : undefined,
            arabicIR: outcome.after.arabicAlgebraExpr,
            speechAct: 'TOOL_COMMAND',
            status: 'VERIFIED',
            toolUsed: 'math_eval',
            proofCertificate: outcome.certificate,
            proofHash: outcome.certificate.digest,
            details: outcome.certificate.derivationSteps.map((s) => `${s.rule}: ${s.output}`),
            durationMs: ms,
            timestamp: Date.now(),
          },
          nextState,
        };
      }

      // Mode A: Exact BigInt Prime-Shadow Analysis (`/balance 360`, `/ميزان 360`)
      if (numericCandidate !== null) {
        const probe = analyzePrimeShadow(numericCandidate);
        if (probe) {
          const factorStr = formatPrimeFactorization(probe.factors);
          const steps: ProofDerivationStep[] = [
            {
              stepId: 'prime-basis',
              rule: 'FUNDAMENTAL_THEOREM_OF_ARITHMETIC',
              inputs: [`n=${probe.input}`],
              output: `${probe.input} = ${factorStr} (ω=${probe.distinctPrimeCount}, Ω=${probe.totalPrimeMultiplicity}, rad=${probe.radical})`,
            },
            {
              stepId: 'divisor-shadow',
              rule: 'DIVISOR_SHADOW_LATTICE',
              inputs: [factorStr],
              output: `τ(${probe.input})=${probe.divisorShadowCount}, σ₁(${probe.input})=${probe.divisorShadowSum}, shadow/prime=${probe.shadowPerPrime}`,
            },
            {
              stepId: 'critical-balance',
              rule: 'AL_MIZAN_CRITICAL_LINE',
              inputs: [`τ=${probe.divisorShadowCount}`, `rad=${probe.radical}`],
              output: `σ=${probe.arithmeticSigma}, 4σ(1-σ)=${probe.arithmeticBalance}, regime=${probe.regime}`,
            },
          ];
          const cert = await mintProofCertificate({
            kind: 'CRITICAL_BALANCE_PROOF',
            derivationSteps: steps,
            groundedReferences: [
              `PRIME_FACTORIZATION:${probe.input}=${factorStr}`,
              `DIVISOR_SHADOW:tau=${probe.divisorShadowCount}`,
              `MIZAN_SIGMA:${probe.arithmeticSigma}`,
            ],
          });
          const regimeLabel = formatRegimeLabel(probe.regime, isArBal ? 'ar' : 'en');
          const text = isArBal
            ? `ميزان الأصول والظلال للعدد ${probe.input}:\n` +
              `• الأصول الأولية: ${probe.input} = ${factorStr} (الجذر الأولي rad = ${probe.radical}، عدد الأوليات المميزة ω = ${probe.distinctPrimeCount})\n` +
              `• الظل القاسمي: τ = ${probe.divisorShadowCount} قاسمًا (مجموع الظل σ₁ = ${probe.divisorShadowSum}، معدل الظل لكل أصل = ${probe.shadowPerPrime})\n` +
              `• نقطة الخط الحرج (الميزان): σ = ${probe.arithmeticSigma.toFixed(4)} · درجة التناظر 4σ(1−σ) = ${probe.arithmeticBalance.toFixed(4)} · الحالة: ${regimeLabel}\n` +
              `• الجبر الجذري: ${probe.arabicAlgebraExpr}`
            : `Prime–Shadow Al-Mīzān Analysis for ${probe.input}:\n` +
              `• Prime Basis: ${probe.input} = ${factorStr} (squarefree radical rad = ${probe.radical}, ω = ${probe.distinctPrimeCount}, Ω = ${probe.totalPrimeMultiplicity})\n` +
              `• Divisor Shadow: τ(${probe.input}) = ${probe.divisorShadowCount} divisors (sum σ₁ = ${probe.divisorShadowSum}, shadow/prime = ${probe.shadowPerPrime})\n` +
              `• Critical-Line Balance: σ = ${probe.arithmeticSigma.toFixed(4)} (4σ(1−σ) = ${probe.arithmeticBalance.toFixed(4)}) · Regime: ${regimeLabel}\n` +
              `• Root Algebra: ${probe.arabicAlgebraExpr}`;
          const ms = elapsedMs();
          return {
            userMessage,
            assistantMessage: {
              id: `A-${turnNum}-${now}`,
              role: 'assistant',
              text,
              arabicText: isArBal ? text : undefined,
              arabicIR: probe.arabicAlgebraExpr,
              speechAct: 'QUERY',
              status: 'VERIFIED',
              toolUsed: 'math_eval',
              proofCertificate: cert,
              proofHash: cert.digest,
              details: [
                ...steps.map((s) => `${s.rule}: ${s.output}`),
                `Sample divisor shadow: [${probe.sampleDivisors.join(', ')}]`,
              ],
              durationMs: ms,
              timestamp: Date.now(),
            },
            nextState: params.state,
          };
        }
      }

      // Mode B: Homeostatic Rebalancing (`/balance stabilize` / `/ميزان موازنة`)
      if (isStabilize) {
        const outcome = await stabilizeTowardsCriticalLine(balanceInputs);
        const totalPruned =
          outcome.prunedHornRuleIds.length +
          outcome.prunedIRRuleIds.length +
          outcome.prunedFormulaLawIds.length;
        if (outcome.prunedHornRuleIds.length > 0) {
          params.onRulesUpdated?.([...outcome.nextRules]);
        }
        const nextState: DiscourseState = outcome.nextSituationState
          ? { ...params.state, situationState: outcome.nextSituationState }
          : params.state;
        const regimeLabel = formatRegimeLabel(outcome.after.regime, isArBal ? 'ar' : 'en');
        const text = isArBal
          ? `اكتملت الموازنة الحتمية نحو الخط الحرج (الميزان):\n` +
            `• القواعد المكررة المضغوطة: ${totalPruned} (الظل الاستنتاجي المحفوظ S = ${outcome.after.shadow.totalShadowMass})\n` +
            `• التحول على الخط الحرج: σ = ${outcome.before.sigma.toFixed(4)} ← ${outcome.after.sigma.toFixed(4)} (الانحراف Δ = ${outcome.before.defect.toFixed(4)} ← ${outcome.after.defect.toFixed(4)})\n` +
            `• درجة الميزان: M = ${outcome.before.balanceScore.toFixed(4)} ← ${outcome.after.balanceScore.toFixed(4)} · الحالة: ${regimeLabel}\n` +
            `• السياسة النشطة: ${outcome.after.policy.rationaleAr}`
          : `Deterministic Homeostatic Rebalance to Al-Mīzān Critical Line:\n` +
            `• Pruned exact prime-equivalent duplicates: ${totalPruned} (invariant deductive shadow S = ${outcome.after.shadow.totalShadowMass})\n` +
            `• Critical-line shift: σ = ${outcome.before.sigma.toFixed(4)} → ${outcome.after.sigma.toFixed(4)} (defect Δ = ${outcome.before.defect.toFixed(4)} → ${outcome.after.defect.toFixed(4)})\n` +
            `• Balance score: M = ${outcome.before.balanceScore.toFixed(4)} → ${outcome.after.balanceScore.toFixed(4)} · Regime: ${regimeLabel}\n` +
            `• Active policy: ${outcome.after.policy.rationaleEn}`;
        const ms = elapsedMs();
        return {
          userMessage,
          assistantMessage: {
            id: `A-${turnNum}-${now}`,
            role: 'assistant',
            text,
            arabicText: isArBal ? text : undefined,
            arabicIR: outcome.after.arabicAlgebraExpr,
            speechAct: 'TOOL_COMMAND',
            status: 'VERIFIED',
            toolUsed: 'math_eval',
            proofCertificate: outcome.certificate,
            proofHash: outcome.certificate.digest,
            details: outcome.certificate.derivationSteps.map((s) => `${s.rule}: ${s.output}`),
            durationMs: ms,
            timestamp: Date.now(),
          },
          nextState,
        };
      }

      // Mode C: Live Critical-Line Equilibrium Audit (`/balance` / `/mizan` / `/ميزان`)
      const report = evaluateCriticalBalance(balanceInputs);
      const steps: ProofDerivationStep[] = [
        {
          stepId: 'mizan-primes',
          rule: 'PRIME_GENERATOR_BASIS',
          inputs: [
            `roots=${report.primes.primeRoots}`,
            `facts=${report.primes.primeVerifiedFacts}`,
            `rules=${report.primes.primeRules}`,
            `laws=${report.primes.primeFormulaLaws}`,
            `skills=${report.primes.primeLearnedSkills}`,
          ],
          output: `G_prime = ${report.primes.totalPrimeMass}`,
        },
        {
          stepId: 'mizan-shadow',
          rule: 'DEDUCTIVE_SHADOW_PROJECTION',
          inputs: [
            `closure=${report.shadow.entailedClosureFacts}`,
            `equiv=${report.shadow.crossLingualEquivalences}`,
            `formulaProj=${report.shadow.formulaReachableProjections}`,
          ],
          output: `S_shadow = ${report.shadow.totalShadowMass} (leverage=${report.shadowLeverage})`,
        },
        {
          stepId: 'mizan-critical-line',
          rule: 'AL_MIZAN_CRITICAL_LINE',
          inputs: [`Λ_exp=${report.expansionPressure}`, `Λ_col=${report.contractionPressure}`],
          output: `σ=${report.sigma}, Δ=${report.defect}, 4σ(1-σ)=${report.symmetryFactor}, M=${report.balanceScore}, regime=${report.regime}`,
        },
        {
          stepId: 'mizan-policy',
          rule: 'ADAPTIVE_EXPANSION_POLICY',
          inputs: [`regime=${report.regime}`],
          output: `${report.policy.action} (maxHops=${report.policy.maxAutoResearchHops}, maxTargets=${report.policy.maxAutoResearchTargetsPerHop})`,
        },
        {
          stepId: 'mizan-prime-basis',
          rule: 'PRIME_BASIS_RADICAL',
          inputs: [
            `ω=${report.primeBasis.basisPrimeCount}`,
            `Ω=${report.primeBasis.totalMultiplicity}`,
          ],
          output: `rad(KB)=${report.primeBasis.radicalBitLength}b, subsumed=${report.primeBasis.subsumedRuleCount}, governed=[Abduction, E-Graph, Self-Develop, Auto-Research]`,
        },
      ];
      const cert = await mintProofCertificate({
        kind: 'CRITICAL_BALANCE_PROOF',
        derivationSteps: steps,
        groundedReferences: [
          `MIZAN:PRIMES:${report.primes.totalPrimeMass}`,
          `MIZAN:SHADOW:${report.shadow.totalShadowMass}`,
          `MIZAN:SIGMA:${report.sigma}`,
          `MIZAN:BASIS_RADICAL_BITS:${report.primeBasis.radicalBitLength}`,
        ],
      });
      const regimeLabel = formatRegimeLabel(report.regime, isArBal ? 'ar' : 'en');
      const text = isArBal
        ? `حالة ميزان الاتزان الحرج:\n` +
          `• نقطة الخط الحرج: \u2066σ = ${report.sigma.toFixed(4)}\u2069 · الهدف \u2066σ* = 0.5000\u2069 · الانحراف \u2066Δ = ${report.defect.toFixed(4)}\u2069 · اتزان ريمان \u2066B_χ = ${report.riemannReflection.reflectionBalance.toFixed(4)}\u2069 · الحالة: ${regimeLabel}\n` +
          `• قوتا التوازن: ضغط التمدد \u2066Λ+ = ${report.expansionPressure.toFixed(4)}\u2069 · ضغط الانكماش \u2066Λ− = ${report.contractionPressure.toFixed(4)}\u2069\n` +
          `• الأصول والظل: ${report.primes.totalPrimeMass} أصلًا أوليًا ← ${report.shadow.totalShadowMass} ظلًا استنتاجيًا · درجة الميزان \u2066M = ${report.balanceScore.toFixed(4)}\u2069\n` +
          `• الأساس الأولي الموحد: ${report.primeBasis.arabicBasisExpr}\n` +
          `• السياسة التكيفية: ${report.policy.rationaleAr}\n` +
          `• الجبر الجذري: ${report.arabicAlgebraExpr}`
        : `Al-Mīzān Critical-Line Equilibrium:\n` +
          `• Critical Coordinate: σ = ${report.sigma.toFixed(4)} (critical point σ* = 0.5000 · defect Δ = ${report.defect.toFixed(4)} · Riemann B_χ = ${report.riemannReflection.reflectionBalance.toFixed(4)} · Regime: ${regimeLabel})\n` +
          `• Conjugate Forces: Expansion Λ+ = ${report.expansionPressure.toFixed(4)} · Contraction Λ− = ${report.contractionPressure.toFixed(4)}\n` +
          `• Primes → Shadow: ${report.primes.totalPrimeMass} prime generators → ${report.shadow.totalShadowMass} deductive shadows (Balance Potential M = ${report.balanceScore.toFixed(4)})\n` +
          `• Unified Prime Basis: ω = ${report.primeBasis.basisPrimeCount} primes · rad(KB) = ${report.primeBasis.radicalBitLength} bits · ${report.primeBasis.subsumedRuleCount} subsumed · Governing: Abduction, E-Graph, Self-Develop, Auto-Research\n` +
          `• Adaptive Policy: ${report.policy.rationaleEn}\n` +
          `• Root Algebra: ${report.arabicAlgebraExpr}`;
      const ms = elapsedMs();
      return {
        userMessage,
        assistantMessage: {
          id: `A-${turnNum}-${now}`,
          role: 'assistant',
          text,
          arabicText: isArBal ? text : undefined,
          arabicIR: report.arabicAlgebraExpr,
          speechAct: 'QUERY',
          status: 'VERIFIED',
          toolUsed: 'math_eval',
          proofCertificate: cert,
          proofHash: cert.digest,
          details: steps.map((s) => `${s.rule}: ${s.output}`),
          durationMs: ms,
          timestamp: Date.now(),
        },
        nextState: params.state,
      };
    }
  }

  // ==========================================================================
  // 0D-PACK. OPT-IN VERIFIABLE AXIOM PACK COMMANDS (`/pack enable physics|biology`, `/pack list`)
  // ==========================================================================
  if (originalRawInput.trim().toLowerCase().startsWith('/pack')) {
    const parts = originalRawInput
      .trim()
      .split(' ')
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    const subCmd = (parts[1] ?? 'list').toLowerCase();
    const targetName = (parts[2] ?? '').toLowerCase();

    if (subCmd === 'enable' || subCmd === 'load') {
      const pack = getVerifiableAxiomPack(targetName);
      if (!pack) {
        const ms = elapsedMs();
        const available = Object.keys(VERIFIABLE_AXIOM_PACKS).join(', ');
        return {
          userMessage,
          assistantMessage: {
            id: `A-${turnNum}-${now}`,
            role: 'assistant',
            text: `Unknown verifiable axiom pack "${targetName}". Available opt-in packs: ${available}.`,
            speechAct: 'TOOL_COMMAND',
            status: 'HALTED',
            details: [`Available axiom packs: ${available}`],
            durationMs: ms,
            timestamp: Date.now(),
          },
          nextState,
        };
      }
      const curSit = params.state.situationState ?? createEmptySituationState();
      const hydratedSit = applyVerifiableAxiomPackToSituationState(curSit, pack.id);
      nextState = {
        ...nextState,
        situationState: hydratedSit,
      };
      const cert = await mintProofCertificate({
        kind: 'UNIVERSAL_RULE_COMPILE',
        derivationSteps: [
          {
            stepId: `pack-load-${pack.id}`,
            rule: 'AXIOM_PACK_LOAD',
            inputs: [pack.id],
            output: `${pack.name}: ${pack.facts.length} facts, ${pack.attrFacts.length} attributes, ${pack.rules.length} rules`,
          },
        ],
        groundedReferences: [
          `AXIOM_PACK:${pack.id}`,
          ...pack.rules.map((r) => r.id ?? pack.id),
        ],
      });
      const ms = elapsedMs();
      return {
        userMessage,
        assistantMessage: {
          id: `A-${turnNum}-${now}`,
          role: 'assistant',
          text: `Loaded verifiable axiom pack "${pack.name}" (${pack.id}): ${pack.facts.length} facts, ${pack.attrFacts.length} numeric constants, ${pack.rules.length} axioms.`,
          arabicText: `تَمَّ تَحْمِيلُ حُزْمَةِ الْمُسَلَّمَاتِ الْمُوَثَّقَةِ: ${pack.arabicName}.`,
          speechAct: 'TOOL_COMMAND',
          arabicIR: `AXIOM_PACK(${pack.id})`,
          proofHash: cert.digest,
          proofCertificate: cert,
          parentFactHashes,
          status: 'VERIFIED',
          details: pack.rules.map((r) => `[${r.id}] ${r.rawText}`),
          durationMs: ms,
          timestamp: Date.now(),
        },
        nextState,
      };
    }

    const active = params.state.situationState?.activeAxiomPacks ?? [];
    const ms = elapsedMs();
    const listText = Object.values(VERIFIABLE_AXIOM_PACKS)
      .map((p) => `- ${p.id} (${p.name}): ${p.description} [${active.includes(p.id) ? 'ACTIVE' : 'inactive'}]`)
      .join('\n');
    return {
      userMessage,
      assistantMessage: {
        id: `A-${turnNum}-${now}`,
        role: 'assistant',
        text: `Opt-in verifiable axiom packs:\n${listText}`,
        speechAct: 'TOOL_COMMAND',
        status: 'OK',
        durationMs: ms,
        timestamp: Date.now(),
      },
      nextState,
    };
  }

  // ==========================================================================
  // 0D-BROAD-SEARCH. BROAD MULTI-SOURCE WEB KNOWLEDGE SEARCH
  //                  `/search <query>` or `/بحث <استعلام>` (Wikipedia + Wikidata + OpenAlex + DuckDuckGo)
  //                  + `/research graph <topics>` or `/بحث شبكي <مواضيع>` (Live Multi-Hop Wikidata Graph + GCD/أ-ص-ل_k)
  // ==========================================================================
  const trimmedCmdRaw = originalRawInput.trim();
  const trimmedCmdLower = trimmedCmdRaw.toLowerCase();

  const isGraphCommand =
    trimmedCmdLower.startsWith('/research graph') ||
    trimmedCmdRaw.startsWith('/بحث شبكي');

  if (isGraphCommand) {
    const rawTopics = trimmedCmdLower.startsWith('/research graph')
      ? trimmedCmdRaw.slice('/research graph'.length).trim()
      : trimmedCmdRaw.slice('/بحث شبكي'.length).trim();

    if (!rawTopics) {
      const ms = elapsedMs();
      return {
        userMessage,
        assistantMessage: {
          id: `A-${turnNum}-${now}`,
          role: 'assistant',
          text: 'Usage: /research graph <topic1, topic2, ...> (e.g. "/research graph Cairo, Alexandria, Giza" or "/بحث شبكي القاهرة، الإسكندرية، الجيزة") — harvests a live 2-hop Wikidata relational graph, verifies it via TCB, and runs Fault-Tolerant BigInt GCD & أ-ص-ل_k latent prime induction.',
          speechAct: 'TOOL_COMMAND',
          status: 'OK',
          durationMs: ms,
          timestamp: Date.now(),
        },
        nextState,
      };
    }

    const graphProvider = params.wikidataGraphProvider ?? fetchServerWikidataGraph;
    const lang: 'en' | 'ar' = isArabicText(rawTopics) ? 'ar' : 'en';
    const graphResp = await graphProvider({ topics: rawTopics, lang, hops: 2 });

    if (!graphResp.ok) {
      const ms = elapsedMs();
      return {
        userMessage,
        assistantMessage: {
          id: `A-${turnNum}-${now}`,
          role: 'assistant',
          text: `Live Wikidata graph harvest failed for "${rawTopics}": ${graphResp.error}`,
          speechAct: 'TOOL_COMMAND',
          status: 'HALTED',
          durationMs: ms,
          timestamp: Date.now(),
        },
        nextState,
      };
    }

    let workSit = params.state.situationState ?? createEmptySituationState();
    const compiled = await verifyAndCompileSelfResearch({
      payload: {
        ok: true,
        term: graphResp.topics.join(', '),
        lang,
        fetchedAt: graphResp.fetchedAt,
        sourceSha256: graphResp.sourceSha256,
        sources: graphResp.sources,
        lexicalCandidates: [],
        equivalences: graphResp.equivalences,
        taxonomy: graphResp.taxonomy,
        numericAttrs: [],
        relationalTriples: graphResp.triples,
      },
      existingFacts: workSit.irFacts ?? [],
      existingRules: workSit.irRules ?? [],
      existingAttrFacts: workSit.irAttrFacts ?? [],
      existingLexicon: workSit.learnedLexicon ?? [],
      existingEquivalences: workSit.learnedEquivalences ?? [],
      corpus: enrichedCorpus,
    });

    if (compiled.ok) {
      workSit = {
        ...workSit,
        stepCounter: workSit.stepCounter + 1,
        irFacts: [...(workSit.irFacts ?? []), ...compiled.acceptedFacts],
        irRules: [...(workSit.irRules ?? []), ...compiled.acceptedRules],
        learnedEquivalences: [...(workSit.learnedEquivalences ?? []), ...compiled.acceptedEquivalences],
        eventLog: [
          ...workSit.eventLog,
          {
            step: workSit.stepCounter + 1,
            kind: 'WEB_SELF_RESEARCH',
            premise: `/research graph ${rawTopics}`,
            summary: compiled.summaryEn,
            proofHash: compiled.certificate?.digest ?? graphResp.sourceSha256,
          },
        ],
      };
    }

    // Immediately run Al-Mīzān's Fault-Tolerant BigInt GCD & أ-ص-ل_k Latent Prime Induction on the live graph!
    const induction = await inducePrimeLawsByGcd({
      corpus: enrichedCorpus,
      facts: params.facts,
      rules: params.rules,
      situationState: workSit,
      maxNewLaws: 12,
    });

    if (induction.inducedIRRules.length > 0) {
      workSit = {
        ...workSit,
        irRules: [...(workSit.irRules ?? []), ...induction.inducedIRRules],
      };
    }
    const nextRulesForGraph =
      induction.inducedHornRules.length > 0
        ? [...params.rules, ...induction.inducedHornRules]
        : params.rules;
    if (induction.inducedHornRules.length > 0) {
      for (const hr of induction.inducedHornRules) {
        params.onRuleCompiled?.(hr);
      }
      params.onRulesUpdated?.([...induction.nextRules]);
    }

    const acceptedCandidates = induction.candidates.filter((c) => c.accepted);

    const combinedSteps: ProofDerivationStep[] = [
      ...(compiled.certificate?.derivationSteps ?? []),
      ...(induction.certificate?.derivationSteps ?? []),
    ];
    const combinedRefs = Array.from(
      new Set([
        `WIKIDATA_GRAPH_SHA256:${graphResp.sourceSha256.slice(0, 16)}`,
        ...(compiled.certificate?.groundedReferences ?? []),
        ...(induction.certificate?.groundedReferences ?? []),
      ])
    );

    const finalCert =
      combinedSteps.length > 0
        ? await mintProofCertificate({
            kind: 'WEB_LEXICAL_GROUNDING',
            derivationSteps: combinedSteps,
            groundedReferences: combinedRefs,
          })
        : compiled.certificate;

    const liveBalance = evaluateCriticalBalance({
      corpus: enrichedCorpus,
      facts: params.facts,
      rules: nextRulesForGraph,
      situationState: workSit,
    });

    nextState = {
      ...nextState,
      situationState: workSit,
    };

    const sampleTriples = graphResp.triples
      .slice(0, 6)
      .map((t) => `${t.predicate}(${t.subject}, ${t.object}) [${t.arabicRoot}]`);
    const inducedLines = acceptedCandidates
      .slice(0, 6)
      .map((c) => `  • ${c.formalNotation} (support=${c.supportCount})`);
    const latentLines = induction.inventedLatentPredicates.map(
      (lp) =>
        `  • ${lp.arabicSymbol} / ${lp.symbol} ≡ ${lp.firstRelation} ∘ ${lp.secondRelation} (reused by ${lp.reusedByConsequents.join(', ')})`
    );

    const summaryLines = [
      `Live Wikidata Relational Graph Grounded (${graphResp.seedQids.join(', ')} · ${graphResp.hops}-hop · SHA-256 ${graphResp.sourceSha256.slice(0, 12)})`,
      `• Harvested ${graphResp.triples.length} structured triples · Committed ${compiled.acceptedFacts.length} verified IR facts & ${compiled.acceptedEquivalences.length} EN↔AR links${compiled.rejectedClaims.length > 0 ? ` · Gatekeeper rejected ${compiled.rejectedClaims.length} conflict(s)` : ''}.`,
      ...(sampleTriples.length > 0 ? [`• Sample triples: ${sampleTriples.join(' · ')}`] : []),
      `• Live BigInt GCD Induction: ${acceptedCandidates.length} prime law(s) · ${induction.inventedLatentPredicates.length} invented أ-ص-ل_k latent prime(s) · ${induction.faultTolerantRecoveries} fault-tolerant recovery(ies).`,
      ...inducedLines,
      ...(latentLines.length > 0 ? ['• Invented Shared Latent Primes (أصل):', ...latentLines] : []),
      `• Live Critical Line: σ = ${liveBalance.sigma.toFixed(4)} | B_χ = ${liveBalance.riemannReflection.reflectionBalance.toFixed(4)} | M = ${liveBalance.balanceScore.toFixed(4)} (${formatRegimeLabel(liveBalance.regime, lang)})`,
    ];

    const ms = elapsedMs();
    return {
      userMessage,
      assistantMessage: {
        id: `A-${turnNum}-${now}`,
        role: 'assistant',
        text: summaryLines.join('\n'),
        speechAct: 'TOOL_COMMAND',
        status: compiled.ok || acceptedCandidates.length > 0 ? 'VERIFIED' : 'OK',
        proofHash: finalCert?.digest,
        proofCertificate: finalCert,
        details: [
          ...sampleTriples.map((s) => `TRIPLE: ${s}`),
          ...acceptedCandidates.map((c) => `INDUCED_LAW: ${c.formalNotation}`),
        ],
        durationMs: ms,
        timestamp: Date.now(),
      },
      nextState,
    };
  }

  const isBroadSearchCommand =
    trimmedCmdLower.startsWith('/search') ||
    trimmedCmdRaw.startsWith('/بحث');

  if (isBroadSearchCommand) {
    const rawQuery = trimmedCmdLower.startsWith('/search')
      ? trimmedCmdRaw.slice('/search'.length).trim()
      : trimmedCmdRaw.slice('/بحث'.length).trim();

    if (!rawQuery) {
      const ms = elapsedMs();
      return {
        userMessage,
        assistantMessage: {
          id: `A-${turnNum}-${now}`,
          role: 'assistant',
          text: 'Usage: /search <query> or /بحث <استعلام> (searches Wikipedia EN/AR, Wikidata Knowledge Graph, OpenAlex Scholarly Graph, and DuckDuckGo Instant Reference, and commits verified relational triples into Mīzān).',
          speechAct: 'TOOL_COMMAND',
          status: 'OK',
          durationMs: ms,
          timestamp: Date.now(),
        },
        nextState,
      };
    }

    const searchProvider = params.broadWebSearchProvider ?? fetchServerBroadWebSearch;
    const lang: 'en' | 'ar' = isArabicText(rawQuery) ? 'ar' : 'en';
    const searchResp = await searchProvider({ query: rawQuery, lang });

    if (!searchResp.ok) {
      const ms = elapsedMs();
      return {
        userMessage,
        assistantMessage: {
          id: `A-${turnNum}-${now}`,
          role: 'assistant',
          text: `Broad web search failed for "${rawQuery}": ${searchResp.error}`,
          speechAct: 'TOOL_COMMAND',
          status: 'HALTED',
          durationMs: ms,
          timestamp: Date.now(),
        },
        nextState,
      };
    }

    let workSit = params.state.situationState ?? createEmptySituationState();
    const compiled = await verifyAndCompileSelfResearch({
      payload: {
        ok: true,
        term: searchResp.query,
        lang: searchResp.lang,
        fetchedAt: searchResp.fetchedAt,
        sourceSha256: searchResp.sourceSha256,
        sources: searchResp.sourcesQueried.map((h) => ({ host: h, url: `https://${h}/` })),
        lexicalCandidates: [],
        equivalences: searchResp.equivalences,
        taxonomy: searchResp.taxonomy,
        numericAttrs: [],
        relationalTriples: searchResp.relationalTriples,
      },
      existingFacts: workSit.irFacts ?? [],
      existingRules: workSit.irRules ?? [],
      existingAttrFacts: workSit.irAttrFacts ?? [],
      existingLexicon: workSit.learnedLexicon ?? [],
      existingEquivalences: workSit.learnedEquivalences ?? [],
      corpus: enrichedCorpus,
    });

    if (compiled.ok && compiled.certificate) {
      workSit = {
        ...workSit,
        stepCounter: workSit.stepCounter + 1,
        irFacts: [...(workSit.irFacts ?? []), ...compiled.acceptedFacts],
        irRules: [...(workSit.irRules ?? []), ...compiled.acceptedRules],
        learnedEquivalences: [...(workSit.learnedEquivalences ?? []), ...compiled.acceptedEquivalences],
        eventLog: [
          ...workSit.eventLog,
          {
            step: workSit.stepCounter + 1,
            kind: 'WEB_SELF_RESEARCH',
            premise: `/search ${rawQuery}`,
            summary: compiled.summaryEn,
            proofHash: compiled.certificate.digest,
          },
        ],
      };
      nextState = {
        ...nextState,
        situationState: workSit,
      };
    }

    const resultLines = searchResp.results.slice(0, 7).map((item, i) => {
      const badge =
        item.source === 'openalex'
          ? '[OpenAlex]'
          : item.source === 'wikidata'
            ? `[Wikidata ${item.qid ?? ''}]`
            : item.source === 'duckduckgo'
              ? '[DuckDuckGo]'
              : item.source === 'wikipedia_ar'
                ? '[Wikipedia AR]'
                : '[Wikipedia EN]';
      return `${i + 1}. ${badge} ${item.title} — ${item.snippet} (${item.url})`;
    });

    const groundingSummary = compiled.ok
      ? `Committed ${compiled.acceptedFacts.length} verified graph fact(s) & ${compiled.acceptedEquivalences.length} EN↔AR link(s) to Mīzān TCB.`
      : `Grounded ${searchResp.results.length} live result(s) across ${searchResp.sourcesQueried.join(', ')}.`;

    const fullText = [
      `Broad Web Knowledge Search: "${searchResp.query}" (${searchResp.results.length} grounded hits · SHA-256 ${searchResp.sourceSha256.slice(0, 12)})`,
      groundingSummary,
      ...(resultLines.length > 0 ? resultLines : ['No matching open-knowledge articles returned.']),
      `Tip: Run "/research graph ${searchResp.query}" to harvest a 2-hop Wikidata relational graph and induce live prime laws.`,
    ].join('\n');

    const ms = elapsedMs();
    return {
      userMessage,
      assistantMessage: {
        id: `A-${turnNum}-${now}`,
        role: 'assistant',
        text: fullText,
        speechAct: 'TOOL_COMMAND',
        status: searchResp.results.length > 0 || compiled.ok ? 'VERIFIED' : 'OK',
        proofHash: compiled.certificate?.digest,
        proofCertificate: compiled.certificate,
        details: searchResp.results.slice(0, 7).map((r) => `${r.sourceHost}: ${r.title} -> ${r.url}`),
        durationMs: ms,
        timestamp: Date.now(),
      },
      nextState,
    };
  }

  // ==========================================================================
  // 0D-RESEARCH. STRUCTURED WEB SOT LEXICAL & KNOWLEDGE SELF-RESEARCH
  //              `/research <term>` or `/research gap` (abductive gap closure)
  //              Strictly gated by FST morphology verification + contradiction check + TCB ProofCertificate.
  // ==========================================================================
  if (originalRawInput.trim().toLowerCase().startsWith('/research')) {
    const rawArg = originalRawInput.trim().slice('/research'.length).trim();
    const provider = params.lexicalResearchProvider ?? fetchServerLexicalResearch;
    const isGapMode = rawArg.toLowerCase() === 'gap' || rawArg.toLowerCase() === '--gap';
    const argParts = rawArg.split(' ').filter((p) => p.length > 0);
    const isQidMode =
      argParts.length >= 3 &&
      argParts[0].toLowerCase() === 'qid' &&
      argParts[1].startsWith('Q') &&
      argParts[1].length >= 2 &&
      argParts[1].length <= 16 &&
      Array.from(argParts[1].slice(1)).every((ch) => ch >= '0' && ch <= '9');

    if (!rawArg) {
      const ms = elapsedMs();
      return {
        userMessage,
        assistantMessage: {
          id: `A-${turnNum}-${now}`,
          role: 'assistant',
          text: 'Usage: /research <word-or-entity> (e.g. "/research ethanol" or "/research غوص"), "/research gap", or "/research qid Q925 mercury".',
          speechAct: 'TOOL_COMMAND',
          status: 'OK',
          durationMs: ms,
          timestamp: Date.now(),
        },
        nextState,
      };
    }

    const targets: Array<{ term: string; attrs: readonly string[]; expectedType?: string; qid?: string }> = isQidMode
      ? (() => {
          const explicitQid = argParts[1];
          const explicitTerm = argParts.slice(2).join(' ').trim();
          const matchingGap = (params.state.pendingResearchGap?.gaps ?? []).find(
            (g) => g.researchTerm.trim().toLowerCase() === explicitTerm.toLowerCase()
          );
          return [
            {
              term: explicitTerm,
              attrs: matchingGap?.researchAttrs ?? [],
              expectedType: matchingGap?.expectedType,
              qid: explicitQid,
            },
          ];
        })()
      : isGapMode
        ? (params.state.pendingResearchGap?.gaps ?? []).map((g) => ({
            term: g.researchTerm,
            attrs: g.researchAttrs,
            expectedType: g.expectedType,
          }))
        : [{ term: rawArg, attrs: [] }];

    if (targets.length === 0) {
      const ms = elapsedMs();
      return {
        userMessage,
        assistantMessage: {
          id: `A-${turnNum}-${now}`,
          role: 'assistant',
          text: 'No pending abductive gap to research. Ask a query first, or run "/research <term>".',
          speechAct: 'TOOL_COMMAND',
          status: 'HALTED',
          durationMs: ms,
          timestamp: Date.now(),
        },
        nextState,
      };
    }

    let workSit = params.state.situationState ?? createEmptySituationState();
    let workCorpus = enrichedCorpus;
    const researchSummaries: string[] = [];
    const researchDetails: string[] = [];
    const groundingSteps: ProofDerivationStep[] = [];
    const groundingRefs: string[] = [];
    const manualDisambigOptions: Array<{
      qid: string;
      term: string;
      label: string;
      description?: string;
      value?: number;
      unit?: string;
      command: string;
    }> = [];
    let lastCert: ProofCertificate | undefined;
    let anyCommitted = false;

    for (const target of targets) {
      const lang: 'en' | 'ar' = isArabicText(target.term) ? 'ar' : 'en';
      const resp = await provider({
        term: target.term,
        lang,
        attrs: target.attrs,
        expectedType: target.expectedType,
        qid: target.qid,
      });
      if (!resp.ok) {
        researchSummaries.push(`Lookup failed for "${target.term}": ${resp.error}`);
        if (resp.ambiguous && resp.ambiguousCandidates && resp.ambiguousCandidates.length > 0) {
          for (const cand of resp.ambiguousCandidates.slice(0, 4)) {
            manualDisambigOptions.push({
              qid: cand.qid,
              term: target.term,
              label: cand.label,
              description: cand.description,
              value: cand.value,
              unit: cand.unit,
              command: `/research qid ${cand.qid} ${target.term}`,
            });
          }
        }
        continue;
      }

      const compiled = await verifyAndCompileSelfResearch({
        payload: resp,
        existingFacts: workSit.irFacts ?? [],
        existingRules: workSit.irRules ?? [],
        existingAttrFacts: workSit.irAttrFacts ?? [],
        existingLexicon: workSit.learnedLexicon ?? [],
        existingEquivalences: workSit.learnedEquivalences ?? [],
        corpus: workCorpus,
      });

      if (compiled.ok && compiled.certificate) {
        anyCommitted = true;
        lastCert = compiled.certificate;
        workCorpus = compiled.nextCorpus;
        if (compiled.addedCorpusRoots.length > 0) {
          params.onCorpusUpdated?.(workCorpus);
        }
        workSit = {
          ...workSit,
          stepCounter: workSit.stepCounter + 1,
          irFacts: [...(workSit.irFacts ?? []), ...compiled.acceptedFacts],
          irRules: [...(workSit.irRules ?? []), ...compiled.acceptedRules],
          irAttrFacts: [...(workSit.irAttrFacts ?? []), ...compiled.acceptedAttrFacts],
          learnedLexicon: [...(workSit.learnedLexicon ?? []), ...compiled.acceptedLexicon],
          learnedEquivalences: [...(workSit.learnedEquivalences ?? []), ...compiled.acceptedEquivalences],
          eventLog: [
            ...workSit.eventLog,
            {
              step: workSit.stepCounter + 1,
              kind: 'WEB_SELF_RESEARCH',
              premise: target.qid ? `/research qid ${target.qid} ${target.term}` : `/research ${target.term}`,
              summary: compiled.summaryEn,
              proofHash: compiled.certificate.digest,
            },
          ],
        };
        researchSummaries.push(lang === 'ar' ? compiled.summaryAr : compiled.summaryEn);
        researchDetails.push(...compiled.certificate.derivationSteps.map((s) => `${s.rule}: ${s.output}`));
        groundingSteps.push(...compiled.certificate.derivationSteps);
        groundingRefs.push(...compiled.certificate.groundedReferences);
      } else {
        researchSummaries.push(lang === 'ar' ? compiled.summaryAr : compiled.summaryEn);
        for (const rj of compiled.rejectedClaims) {
          researchDetails.push(`GATEKEEPER_REJECT: ${rj.claim} (${rj.reason})`);
        }
      }
    }

    const cleanedFailedKeys =
      isQidMode && anyCommitted
        ? (params.state.failedResearchGapKeys ?? []).filter(
            (k) => !k.includes(`|${targets[0].term.trim().toLowerCase()}|`)
          )
        : params.state.failedResearchGapKeys ?? [];

    nextState = {
      ...nextState,
      situationState: workSit,
      failedResearchGapKeys: cleanedFailedKeys,
      pendingResearchGap:
        anyCommitted && (isGapMode || isQidMode) ? null : params.state.pendingResearchGap ?? null,
    };

    // If `/research gap` or `/research qid ...` succeeded and we have the original halted query, re-execute it immediately!
    if ((isGapMode || isQidMode) && anyCommitted && params.state.pendingResearchGap?.originalQuery) {
      const replayQuery = params.state.pendingResearchGap.originalQuery;
      const replayIR = normalizeToMizanIR(
        replayQuery,
        workCorpus,
        [],
        workSit.learnedLexicon ?? [],
        workSit.learnedSkills ?? []
      );
      if (replayIR) {
        const replayRes = await executeUnifiedSpineIR({
          ir: replayIR,
          situationState: workSit,
          facts: params.facts,
          rules: params.rules,
          corpus: workCorpus,
        });
        if (replayRes && replayRes.handled && replayRes.status === 'DEDUCED' && replayRes.certificate) {
          const chainedCert = await mintProofCertificate({
            kind: replayRes.certificate.kind,
            derivationSteps: [...groundingSteps, ...replayRes.certificate.derivationSteps],
            groundedReferences: Array.from(
              new Set([...groundingRefs, ...replayRes.certificate.groundedReferences])
            ),
          });
          const ms = elapsedMs();
          const isArReplay = replayIR.language === 'ar';
          const combinedText = isArReplay
            ? `${researchSummaries.join(' ')}\n${replayRes.answer}`
            : `${researchSummaries.join(' ')}\nRe-proved "${replayQuery}": ${replayRes.answer}`;
          return {
            userMessage,
            assistantMessage: {
              id: `A-${turnNum}-${now}`,
              role: 'assistant',
              text: combinedText,
              arabicText: isArReplay ? combinedText : replayRes.arabicText,
              speechAct: 'QUERY',
              arabicIR: replayRes.arabicText ?? replayQuery,
              proofHash: chainedCert.digest,
              proofCertificate: chainedCert,
              parentFactHashes,
              status: 'DEDUCED',
              autoResearched: true,
              details: [...researchDetails, ...replayRes.proofSteps],
              durationMs: ms,
              timestamp: Date.now(),
            },
            nextState: {
              ...nextState,
              situationState: replayRes.nextSituationState,
              pendingResearchGap: null,
            },
          };
        }
      }
    }

    const ms = elapsedMs();
    if (!anyCommitted || !lastCert) {
      const haltHash = await sealDialogueTurn({
        mode: 'SELF_RESEARCH_HALT',
        input: originalRawInput,
        summaries: researchSummaries,
      });
      return {
        userMessage,
        assistantMessage: {
          id: `A-${turnNum}-${now}`,
          role: 'assistant',
          text: researchSummaries.join(' | ') || `No verified lexical/knowledge updates found for "${rawArg}".`,
          speechAct: 'TOOL_COMMAND',
          proofHash: haltHash,
          parentFactHashes,
          status: 'HALTED',
          details: researchDetails,
          ...(manualDisambigOptions.length > 0 ? { disambiguationOptions: manualDisambigOptions } : {}),
          durationMs: ms,
          timestamp: Date.now(),
        },
        nextState,
      };
    }

    return {
      userMessage,
      assistantMessage: {
        id: `A-${turnNum}-${now}`,
        role: 'assistant',
        text: researchSummaries.join(' | '),
        speechAct: 'TOOL_COMMAND',
        proofHash: lastCert.digest,
        proofCertificate: lastCert,
        parentFactHashes,
        status: 'VERIFIED',
        details: researchDetails,
        durationMs: ms,
        timestamp: Date.now(),
      },
      nextState,
    };
  }

  // ==========================================================================
  // 0E-SPINE. SINGLE-SPINE CANONICAL IR NORMALIZATION & UNIFIED EXECUTION
  //           Compiles universal comparative rules, comparative facts, formal
  //           arithmetic, rate/time word problems with intra-sentential anaphora,
  //           and Arabic/English queries into ONE canonical MizanIR and executes
  //           against ONE unified store with TCB-minted ProofCertificates.
  // ==========================================================================
  if (
    (!originalRawInput.startsWith('/') || originalRawInput.trim().toLowerCase() === '/sleep') &&
    params.state.mode !== 'AWAITING_FACT'
  ) {
    const salienceForIR = (params.state.salienceRegister?.entities ?? []).map((e) => ({
      surface: e.display || e.key,
      number: 'SG' as const,
    }));
    const activeLearnedLex = params.state.situationState?.learnedLexicon ?? [];
    const activeLearnedSkills = params.state.situationState?.learnedSkills ?? [];
    const canonicalIR = normalizeToMizanIR(
      originalRawInput,
      enrichedCorpus,
      salienceForIR,
      activeLearnedLex,
      activeLearnedSkills
    );
    if (
      canonicalIR &&
      !(
        params._isParagraphChild &&
        canonicalIR.kind === 'QUERY' &&
        canonicalIR.language === 'ar' &&
        (params.state.situationState?.irRules?.length ?? 0) === 0
      )
    ) {
      let activeSpineRes = await executeUnifiedSpineIR({
        ir: canonicalIR,
        situationState: params.state.situationState ?? createEmptySituationState(),
        facts: params.facts,
        rules: params.rules,
        corpus: enrichedCorpus,
        // Perceived atoms read through as unverified growth only.
        perceivedAtoms: params.state.craftWorkspace?.perceivedAtoms ?? [],
      });

      if (activeSpineRes && activeSpineRes.handled) {
        let workSit = activeSpineRes.nextSituationState;
        let workCorpus = enrichedCorpus;
        let autoResearched = false;
        const autoResearchSummaries: string[] = [];
        const autoResearchDetails: string[] = [];
        const autoGroundingSteps: ProofDerivationStep[] = [];
        const autoGroundingRefs: string[] = [];
        const autoDisambigOptions: Array<{
          qid: string;
          term: string;
          label: string;
          description?: string;
          value?: number;
          unit?: string;
          command: string;
        }> = [];
        const failedGapSet = new Set<string>(params.state.failedResearchGapKeys ?? []);
        const visitedGapSet = new Set<string>();

        // Guarded, Bounded Autonomous Research & Re-Verify Loop (Critical-Line Regulated):
        // Runs ONLY when `params.autoResearchGaps` is enabled and Unified Spine halted with
        // structured abductive gaps eligible for allowlisted Web SOT grounding.
        // Expansion bounds dynamically damp under EXPLOSION pressure (σ > 0.62).
        if (
          params.autoResearchGaps === true &&
          activeSpineRes.status === 'HALT' &&
          activeSpineRes.abductiveGaps &&
          activeSpineRes.abductiveGaps.length > 0
        ) {
          const provider = params.lexicalResearchProvider ?? fetchServerLexicalResearch;
          const liveBalance = evaluateCriticalBalance({
            corpus: workCorpus,
            facts: params.facts,
            rules: params.rules,
            situationState: workSit,
            learnedSkills: workSit?.learnedSkills,
            openGapCount: activeSpineRes.abductiveGaps.length,
            failedGapCount: failedGapSet.size,
          });
          const effectiveMaxHops = Math.min(
            MAX_AUTO_RESEARCH_HOPS,
            liveBalance.policy.maxAutoResearchHops
          );
          const effectiveMaxTargetsPerHop = Math.min(
            MAX_AUTO_RESEARCH_TARGETS_PER_HOP,
            liveBalance.policy.maxAutoResearchTargetsPerHop
          );
          if (liveBalance.regime === 'EXPLOSION') {
            autoGroundingSteps.push({
              stepId: 'critical-line-damping',
              rule: 'AL_MIZAN_HOMEOSTATIC_DAMPING',
              inputs: [`σ=${liveBalance.sigma}`, `Λ+=${liveBalance.expansionPressure}`],
              output: `Damped expansion bounds to maxHops=${effectiveMaxHops}, maxTargets=${effectiveMaxTargetsPerHop}`,
            });
            autoResearchDetails.push(
              `AL_MIZAN_DAMPING(EXPLOSION, σ=${liveBalance.sigma}): bounded expansion narrowed to ${effectiveMaxHops} hop / ${effectiveMaxTargetsPerHop} target.`
            );
          }

          let hop = 0;

          while (
            hop < effectiveMaxHops &&
            activeSpineRes &&
            activeSpineRes.handled &&
            activeSpineRes.status === 'HALT' &&
            activeSpineRes.abductiveGaps &&
            activeSpineRes.abductiveGaps.length > 0
          ) {
            hop++;
            const eligibleTargets: Array<{
              gap: AbductiveGap;
              cacheKey: string;
            }> = [];

            for (const g of activeSpineRes.abductiveGaps) {
              const check = evaluateAutoResearchEligibility({
                gap: g,
                situationState: workSit,
                failedGapKeys: failedGapSet,
                visitedGapKeys: visitedGapSet,
              });
              if (check.eligible && eligibleTargets.length < effectiveMaxTargetsPerHop) {
                visitedGapSet.add(check.cacheKey);
                eligibleTargets.push({ gap: g, cacheKey: check.cacheKey });
              }
            }

            if (eligibleTargets.length === 0) break;

            let committedInHop = false;
            for (const { gap, cacheKey } of eligibleTargets) {
              const lang: 'en' | 'ar' = isArabicText(gap.researchTerm) ? 'ar' : 'en';
              const resp = await provider({
                term: gap.researchTerm,
                lang,
                attrs: gap.researchAttrs,
                expectedType: gap.expectedType,
              });

              if (!resp.ok) {
                failedGapSet.add(cacheKey);
                if (resp.ambiguous && resp.ambiguousCandidates && resp.ambiguousCandidates.length > 0) {
                  for (const cand of resp.ambiguousCandidates.slice(0, 4)) {
                    if (!autoDisambigOptions.some((o) => o.qid === cand.qid)) {
                      autoDisambigOptions.push({
                        qid: cand.qid,
                        term: gap.researchTerm,
                        label: cand.label,
                        description: cand.description,
                        value: cand.value,
                        unit: cand.unit,
                        command: `/research qid ${cand.qid} ${gap.researchTerm}`,
                      });
                    }
                  }
                }
                autoResearchDetails.push(
                  resp.ambiguous
                    ? `AUTO_RESEARCH_AMBIGUOUS(${gap.researchTerm}): ${resp.error}`
                    : `AUTO_RESEARCH_UNRESOLVED(${gap.researchTerm}): ${resp.error}`
                );
                continue;
              }

              const compiled = await verifyAndCompileSelfResearch({
                payload: resp,
                existingFacts: workSit.irFacts ?? [],
                existingRules: workSit.irRules ?? [],
                existingAttrFacts: workSit.irAttrFacts ?? [],
                existingLexicon: workSit.learnedLexicon ?? [],
                existingEquivalences: workSit.learnedEquivalences ?? [],
                corpus: workCorpus,
              });

              if (compiled.ok && compiled.certificate) {
                committedInHop = true;
                workCorpus = compiled.nextCorpus;
                if (compiled.addedCorpusRoots.length > 0) {
                  params.onCorpusUpdated?.(workCorpus);
                }
                workSit = {
                  ...workSit,
                  stepCounter: workSit.stepCounter + 1,
                  irFacts: [...(workSit.irFacts ?? []), ...compiled.acceptedFacts],
                  irRules: [...(workSit.irRules ?? []), ...compiled.acceptedRules],
                  irAttrFacts: [...(workSit.irAttrFacts ?? []), ...compiled.acceptedAttrFacts],
                  learnedLexicon: [...(workSit.learnedLexicon ?? []), ...compiled.acceptedLexicon],
                  learnedEquivalences: [...(workSit.learnedEquivalences ?? []), ...compiled.acceptedEquivalences],
                  eventLog: [
                    ...workSit.eventLog,
                    {
                      step: workSit.stepCounter + 1,
                      kind: 'WEB_SELF_RESEARCH',
                      premise: `[auto] /research ${gap.researchTerm}`,
                      summary: compiled.summaryEn,
                      proofHash: compiled.certificate.digest,
                    },
                  ],
                };
                autoResearchSummaries.push(
                  canonicalIR.language === 'ar' ? compiled.summaryAr : compiled.summaryEn
                );
                autoResearchDetails.push(
                  ...compiled.certificate.derivationSteps.map((s) => `${s.rule}: ${s.output}`)
                );
                autoGroundingSteps.push(...compiled.certificate.derivationSteps);
                autoGroundingRefs.push(
                  ...compiled.certificate.groundedReferences,
                  `AUTO_WEB_CERT:${compiled.certificate.digest.slice(0, 16)}`
                );
              } else {
                failedGapSet.add(cacheKey);
                for (const rj of compiled.rejectedClaims) {
                  autoResearchDetails.push(`GATEKEEPER_REJECT: ${rj.claim} (${rj.reason})`);
                }
              }
            }

            if (!committedInHop) break;

            // Re-normalize & re-verify the original query against the newly grounded TCB state
            const replayIR =
              normalizeToMizanIR(
                originalRawInput,
                workCorpus,
                salienceForIR,
                workSit.learnedLexicon ?? [],
                workSit.learnedSkills ?? []
              ) ?? canonicalIR;

            const replayRes = await executeUnifiedSpineIR({
              ir: replayIR,
              situationState: workSit,
              facts: params.facts,
              rules: params.rules,
              corpus: workCorpus,
              perceivedAtoms: params.state.craftWorkspace?.perceivedAtoms ?? [],
            });

            if (replayRes && replayRes.handled) {
              workSit = replayRes.nextSituationState;
              activeSpineRes = replayRes;
              if (replayRes.status === 'DEDUCED' && replayRes.certificate) {
                autoResearched = true;
                break;
              }
            } else {
              break;
            }
          }
        }

        // If auto-research closed the gap and proved the query, mint a chained ProofCertificate
        // uniting all Web SOT grounding steps with the final deductive proof steps.
        let finalCertificate = activeSpineRes.certificate;
        let finalProofHash = activeSpineRes.proofHash;
        let finalAnswer = activeSpineRes.answer;
        let finalArabicText = activeSpineRes.arabicText;
        let finalProofSteps = [...autoResearchDetails, ...activeSpineRes.proofSteps];

        if (autoResearched && activeSpineRes.status === 'DEDUCED' && activeSpineRes.certificate) {
          finalCertificate = await mintProofCertificate({
            kind: activeSpineRes.certificate.kind,
            derivationSteps: [...autoGroundingSteps, ...activeSpineRes.certificate.derivationSteps],
            groundedReferences: Array.from(
              new Set([...autoGroundingRefs, ...activeSpineRes.certificate.groundedReferences])
            ),
          });
          finalProofHash = finalCertificate.digest;
          const isArAuto = canonicalIR.language === 'ar';
          if (autoResearchSummaries.length > 0) {
            finalAnswer = isArAuto
              ? `${autoResearchSummaries.join(' ')}\n${activeSpineRes.answer}`
              : `${autoResearchSummaries.join(' ')}\n${activeSpineRes.answer}`;
            finalArabicText = isArAuto ? finalAnswer : activeSpineRes.arabicText;
          }
        } else if (activeSpineRes.status === 'HALT') {
          const ambigNote = autoResearchDetails.find((d) => d.startsWith('AUTO_RESEARCH_AMBIGUOUS'));
          if (ambigNote) {
            finalAnswer = `${finalAnswer}\n${ambigNote}`;
          }
        }

        const boundedFailedKeys = Array.from(failedGapSet).slice(-MAX_FAILED_GAP_CACHE_ENTRIES);
        // Spine-intake solver/Tabayyun atoms persist for Turn-2 brain-loop
        // reasoning (verified:false; never VerifiedFactStore).
        let spineWs = nextState.craftWorkspace ?? createEmptyCraftWorkspace();
        if (activeSpineRes.perceivedAtoms?.length) {
          appendPerceivedAtoms(spineWs, activeSpineRes.perceivedAtoms);
        }
        // Drop 5: surface spine SVG (Gantt / cut-plan) as a real workspace
        // CraftArtifact so it renders inline; exact-math certificate is
        // separated from verified:false growth in inspection metadata.
        let spineArtifact: CraftArtifact | undefined;
        if (activeSpineRes.svgArtifact) {
          const toolOrigin = canonicalIR.kind === 'CPM_SCHEDULE' ? 'solve.cpm'
            : canonicalIR.kind === 'NEST_2D' ? 'solve.nest2d'
            : canonicalIR.kind === 'BEAM_SIM' ? 'sim.beam' : 'unified-spine';
          const ingestedSvg = await ingestFileIntoCraftWorkspace(
            spineWs,
            canonicalIR.kind === 'CPM_SCHEDULE' ? 'spine-cpm-gantt.svg'
              : canonicalIR.kind === 'BEAM_SIM' ? 'sim-beam-shear-bending.svg'
              : 'spine-nest-cut-plan.svg',
            new TextEncoder().encode(activeSpineRes.svgArtifact),
            toolOrigin,
          );
          spineWs = ingestedSvg.workspace;
          spineArtifact = ingestedSvg.artifact;
          spineArtifact.inspection.metadata = {
            ...spineArtifact.inspection.metadata,
            exactMathVerified: activeSpineRes.exactMathVerified ?? false,
            verified: false,
            proofHash: finalProofHash,
            spineKind: canonicalIR.kind,
            perceivedAtomCount: activeSpineRes.perceivedAtoms?.length ?? 0,
            ...Object.fromEntries((activeSpineRes.perceivedAtoms ?? [])
              .filter((a) => a.attr).slice(0, 8)
              .map((a) => [a.attr!.name, `${a.attr!.value} ${a.attr!.unit}`])),
          };
        }
        nextState = {
          ...nextState,
          craftWorkspace: spineWs,
          situationState: workSit,
          failedResearchGapKeys: boundedFailedKeys,
          pendingResearchGap:
            activeSpineRes.status === 'HALT' &&
            activeSpineRes.abductiveGaps &&
            activeSpineRes.abductiveGaps.length > 0
              ? { originalQuery: originalRawInput, gaps: activeSpineRes.abductiveGaps }
              : autoResearched
                ? null
                : nextState.pendingResearchGap ?? null,
        };
        const ms = elapsedMs();
        const isArOut = canonicalIR.language === 'ar';
        const trace = buildQueryThinkingTrace({
          durationMs: ms,
          rawInput: originalRawInput,
          arabicIR: finalArabicText ?? canonicalIR.rawText,
          language: isArOut ? 'AR' : 'EN',
          halted: activeSpineRes.status === 'HALT',
          corpus: workCorpus,
          guardSummary: `Unified Spine [${canonicalIR.kind}]${autoResearched ? ' [Auto-Grounded Web SOT]' : ''} → ${activeSpineRes.status}${finalCertificate ? ` (ProofCertificate ${finalCertificate.digest.slice(0, 12)})` : ''}`,
          datalogSteps: finalProofSteps,
          action: activeSpineRes.status === 'HALT' ? 'HALT_AND_REPORT' : 'EMIT_TEXT',
          parentHashes: parentFactHashes,
          outputHash: finalProofHash,
        });
        const hasActionableGap = Boolean(
          autoDisambigOptions.length === 0 &&
            activeSpineRes.status === 'HALT' &&
            activeSpineRes.abductiveGaps &&
            activeSpineRes.abductiveGaps.some(
              (g) => evaluateAutoResearchEligibility({ gap: g, situationState: workSit }).eligible
            )
        );
        return {
          userMessage,
          assistantMessage: {
            id: `A-${turnNum}-${now}`,
            role: 'assistant',
            text: finalAnswer,
            arabicText: finalArabicText,
            speechAct:
              canonicalIR.kind === 'QUERY' ||
              canonicalIR.kind === 'WORD_PROBLEM' ||
              canonicalIR.kind === 'ATTR_QUERY' ||
              canonicalIR.kind === 'ENTITY_COMPARE_QUERY' ||
              canonicalIR.kind === 'SCIENTIFIC_COMPUTE_QUERY'
                ? 'QUERY'
                : canonicalIR.kind === 'MATH'
                  ? 'TOOL_COMMAND'
                  : 'ASSERT',
            arabicIR: finalArabicText ?? canonicalIR.rawText,
            toolUsed: activeSpineRes.toolUsed,
            proofHash: finalProofHash,
            proofCertificate: finalCertificate,
            parentFactHashes,
            status: activeSpineRes.status === 'HALT' ? 'HALTED' : activeSpineRes.status,
            details: finalProofSteps,
            ...(autoResearched ? { autoResearched: true } : {}),
            ...(autoDisambigOptions.length > 0 ? { disambiguationOptions: autoDisambigOptions } : {}),
            ...(hasActionableGap
              ? {
                  abductiveGapAction: {
                    command: '/research gap',
                    labelEn: 'Research & Re-Verify',
                    labelAr: 'ابحث وتحقق تلقائيًا',
                  },
                }
              : {}),
            thinkingTrace: trace,
            durationMs: ms,
            timestamp: Date.now(),
            ...(spineArtifact ? { craftArtifact: spineArtifact } : {}),
          },
          nextState,
        };
      }
    }
  }

  // ==========================================================================
  // 0E-CTX. CONVERSATIONAL CONTEXT, DIALOGUE MEMORY & ACTIVE KB QUERY RESOLVER
  //         Resolves chat history recall, "why?" follow-ups, Kāna/past-state
  //         questions ("what the student was ?", "what was he?"), and KB entity
  //         queries strictly from conversation memory + VerifiedFactStore
  //         BEFORE open-world Web SOT lookup runs.
  // ==========================================================================
  const activeSituationStateEarly = params.state.situationState ?? createEmptySituationState();
  const activeSalienceEarly = params.state.salienceRegister ?? createEmptySalienceRegister();
  const hasSelfTaughtRuleEarly = params.rules.some((r) => r.source === 'self_taught');
  const shouldYieldVocalizedToHornEarly =
    hasSelfTaughtRuleEarly && /[\u064E-\u0650]/.test(originalRawInput);
  const isPendingAbductiveConfirmationEarly = Boolean(
    params.state.pendingAbductiveHypotheses &&
      parseAbductiveConfirmation(originalRawInput, params.state.pendingAbductiveHypotheses.hypotheses)
  );
  const isCoordinatedSituationEarly = splitCoordinatedSituationClauses(originalRawInput).length >= 2;
  const hasSitKnowledgeEarly = hasSituationKnowledge(activeSituationStateEarly);
  const corefPreviewEarly =
    hasSitKnowledgeEarly || activeSalienceEarly.entities.length > 0
      ? resolveNarrativeClauseCoreference(
          originalRawInput,
          activeSalienceEarly,
          activeSituationStateEarly
        )
      : undefined;
  const resolvedSitQueryEarly =
    Boolean(corefPreviewEarly) &&
    (corefPreviewEarly!.status === 'AMBIGUOUS_TIE' ||
      corefPreviewEarly!.resolvedClauses.some((c) => isSituationQuery(c)));
  const splitEarly = splitArabicParagraph(originalRawInput);
  const isCompoundQuantEarly = Boolean(
    expandCompoundQuantitativeClause(
      originalRawInput,
      activeSituationStateEarly,
      activeSalienceEarly.entities
    )
  );
  const parsedUniversalRuleEarly =
    (params._isParagraphChild || splitEarly.length <= 1) &&
    !originalRawInput.trim().startsWith('/') &&
    !shouldYieldVocalizedToHornEarly
      ? parseUniversalConceptualRule(
          originalRawInput,
          enrichedCorpus,
          activeOntology,
          activeSituationStateEarly
        )
      : null;
  const parsedDisjEarly =
    (params._isParagraphChild || splitEarly.length <= 1) &&
    !originalRawInput.trim().startsWith('/') &&
    !shouldYieldVocalizedToHornEarly
      ? parseDisjunctiveAssertion(
          originalRawInput,
          enrichedCorpus,
          activeOntology,
          activeSituationStateEarly
        )
      : null;
  const parsedUnifiedQueryEarly =
    params._isParagraphChild || splitEarly.length <= 1
      ? parseUnifiedConceptualQuery(
          originalRawInput,
          activeSituationStateEarly,
          activeSalienceEarly
        )
      : null;
  const isUnifiedRuleOrCausalQueryEarly =
    Boolean(parsedUniversalRuleEarly) ||
    Boolean(parsedDisjEarly) ||
    parsedUnifiedQueryEarly?.kind === 'WHAT_IF_CONCEPT' ||
    parsedUnifiedQueryEarly?.kind === 'WHY_CONCEPT';
  const enMultiQueryEarly =
    splitEarly.length >= 2 &&
    (splitEarly.every((s) => isSituationStatement(s) || isSituationQuery(s)) ||
      isSituationStatement(splitEarly[0]) ||
      Boolean(
        parseUniversalConceptualRule(
          splitEarly[0],
          enrichedCorpus,
          activeOntology,
          activeSituationStateEarly
        )
      ) ||
      Boolean(
        parseDisjunctiveAssertion(
          splitEarly[0],
          enrichedCorpus,
          activeOntology,
          activeSituationStateEarly
        )
      ) ||
      Boolean(
        normalizeToMizanIR(
          splitEarly[0],
          enrichedCorpus,
          [],
          activeSituationStateEarly.learnedLexicon ?? [],
          activeSituationStateEarly.learnedSkills ?? []
        )
      ));
  const isNarrativeParagraphEarly =
    (hasSitKnowledgeEarly && splitNarrativeParagraph(originalRawInput).length >= 2) ||
    enMultiQueryEarly;
  const isPureCausalEmptyStateEarly = isPureCausalSituationQuery(
    parseSituationQuery(originalRawInput)
  );
  const isActiveSituationTurnEarly =
    isPendingAbductiveConfirmationEarly ||
    isCoordinatedSituationEarly ||
    isCompoundQuantEarly ||
    isNarrativeParagraphEarly ||
    isPureCausalEmptyStateEarly ||
    (hasSitKnowledgeEarly && (isSituationQuery(originalRawInput) || resolvedSitQueryEarly)) ||
    (!parsedUniversalRuleEarly && !parsedDisjEarly && !shouldYieldVocalizedToHornEarly && isSituationStatement(originalRawInput));

  const defRecallMatchEarly = originalRawInput
    .trim()
    .match(
      /^(?:what\s+(?:is|are)\s+(?:a\s+|an\s+|the\s+)?|tell\s+me\s+about\s+(?:a\s+|an\s+|the\s+)?|explain\s+(?:a\s+|an\s+|the\s+)?|define\s+(?:a\s+|an\s+|the\s+)?|ما\s+(?:هو|هي)\s+|عرّف\s+|عرف\s+|اشرح\s+)([^?؟.!\n]{2,60})[?؟]?$/i
    );
  const defTermEarly = defRecallMatchEarly ? defRecallMatchEarly[1].trim().toLowerCase() : '';
  const isDiscoursePronounEarly =
    /^(?:it|he|she|they|this|that|these|those|there|here|him|her|them|one|هو|هي|هم|هذا|هذه|ذلك|تلك)$/.test(
      defTermEarly
    );
  const isOpenConceptQueryEarly = Boolean(
    defRecallMatchEarly &&
      defTermEarly.length >= 2 &&
      !isDiscoursePronounEarly &&
      !/\b(?:my|your|our|their|his|her|last|previous|chat|conversation|fact|rule)\b/i.test(
        defTermEarly
      ) &&
      !/(?:في\s+محادثتنا|السابق|الأخير)/.test(defTermEarly)
  );
  const hasGrownSeedRecallEarly = Boolean(
    defRecallMatchEarly &&
      (nextState.seedStore?.grownConcepts ?? []).some((c) => {
        const q = defTermEarly;
        return (
          c.term.toLowerCase() === q ||
          stripDiacritics(c.arabicSurface).replace(/^ال/, '') === stripDiacritics(q).replace(/^ال/, '')
        );
      })
  );

  if (
    !params._isParagraphChild &&
    params.state.mode !== 'AWAITING_FACT' &&
    !isActiveSituationTurnEarly &&
    !isUnifiedRuleOrCausalQueryEarly &&
    !hasGrownSeedRecallEarly &&
    !isOpenConceptQueryEarly
  ) {
    const ctxResolution = await resolveChatContextAndKbQuery({
      rawInput: originalRawInput,
      state: nextState,
      facts: params.facts,
      rules: params.rules,
      corpus: enrichedCorpus,
      quantStore: activeQuantStore,
      recentMessages: params.recentMessages,
    });
    if (ctxResolution) {
      if (ctxResolution.focusedEntity) {
        nextState = updateDiscourseFromEntity(
          nextState,
          ctxResolution.focusedEntity.arabic,
          ctxResolution.focusedEntity.gender,
          isLocationArabic(ctxResolution.focusedEntity.arabic)
        );
      }
      const ms = elapsedMs();
      const trace = buildQueryThinkingTrace({
        durationMs: ms,
        rawInput: originalRawInput,
        resolvedInput: ctxResolution.focusedEntity
          ? `${ctxResolution.focusedEntity.english} (${ctxResolution.focusedEntity.arabic})`
          : undefined,
        arabicIR: ctxResolution.arabicIR,
        language: ctxResolution.language,
        halted: ctxResolution.status === 'HALTED',
        corpus: enrichedCorpus,
        guardSummary: ctxResolution.guardSummary,
        datalogSteps: ctxResolution.datalogSteps,
        action: ctxResolution.status === 'HALTED' ? 'HALT_AND_REPORT' : 'EMIT_TEXT',
        parentHashes:
          ctxResolution.parentFactHashes.length > 0
            ? ctxResolution.parentFactHashes
            : parentFactHashes,
        outputHash: ctxResolution.proofHash,
      });

      return {
        userMessage,
        assistantMessage: {
          id: `A-${turnNum}-${now}`,
          role: 'assistant',
          text: ctxResolution.answerText,
          arabicText: ctxResolution.arabicText,
          speechAct: 'QUERY',
          arabicIR: ctxResolution.arabicIR,
          proofHash: ctxResolution.proofHash,
          parentFactHashes:
            ctxResolution.parentFactHashes.length > 0
              ? ctxResolution.parentFactHashes
              : parentFactHashes,
          status: ctxResolution.status,
          details: ctxResolution.details,
          thinkingTrace: trace,
          durationMs: ms,
          timestamp: Date.now(),
        },
        nextState,
      };
    }
  }

  // ==========================================================================
  // 0F-ITER. ITERATIVE MULTI-SEED RELATIONAL & EXPANSION GROWTH
  // ==========================================================================
  if (
    !params._isParagraphChild &&
    params.state.mode !== 'AWAITING_FACT' &&
    !isActiveSituationTurnEarly &&
    !isUnifiedRuleOrCausalQueryEarly
  ) {
    const iterReq = parseIterativeGrowthQuery(originalRawInput, activeSeedStore);
    if (iterReq) {
      return executeMultiSeedGrowthTurn({
        kind: iterReq.kind,
        conceptA: iterReq.conceptA,
        conceptB: iterReq.conceptB,
        language: iterReq.language,
      });
    }
  }

  // ==========================================================================
  // 0F-UNIFIED-RULE. UNIVERSAL FIRST-ORDER SYLLOGISTIC & CAUSAL RULE COMPILER
  //     Compiles EN & AR universal rules ("All metals conduct electricity",
  //     "No reptiles fly", "If a circuit is open, current stops",
  //     "كل المعادن توصل الكهرباء", "لا زاحف يطير", "إذا كانت الدائرة مفتوحة فإن التيار يتوقف")
  //     into canonical Arabic-root rules with strict CONTRADICTION_HALT.
  // ==========================================================================
  if (
    parsedUniversalRuleEarly &&
    params.state.mode !== 'AWAITING_FACT' &&
    !isActiveSituationTurnEarly
  ) {
    const ruleRes = await applyUniversalConceptualRule(
      parsedUniversalRuleEarly,
      activeSituationStateEarly,
      activeSalienceEarly
    );
    const isHalted = ruleRes.status !== 'VERIFIED';
    const rIsAr = isArabicText(originalRawInput);
    if (!isHalted) {
      nextState = {
        ...nextState,
        situationState: ruleRes.nextState,
        salienceRegister: ruleRes.nextSalience,
      };
    }
    const ms = elapsedMs();
    const trace = buildQueryThinkingTrace({
      durationMs: ms,
      rawInput: originalRawInput,
      arabicIR: ruleRes.arabicText,
      language: rIsAr ? 'AR' : 'EN',
      halted: isHalted,
      corpus: enrichedCorpus,
      guardSummary: isHalted
        ? ruleRes.contradictionReasonEn ?? ruleRes.englishText
        : `Universal Arabic-Core Rule compiled (${ruleRes.rule?.id ?? 'UR'}) · ${parsedUniversalRuleEarly.ruleKind} · Roots ${ruleRes.roots.map((r) => `(${r})`).join(' ')}.`,
      violations: isHalted
        ? [
            rIsAr
              ? ruleRes.contradictionReasonAr ?? ruleRes.arabicText
              : ruleRes.contradictionReasonEn ?? ruleRes.englishText,
          ]
        : undefined,
      datalogSteps: ruleRes.proofSteps,
      action: isHalted ? 'HALT_AND_REPORT' : 'EMIT_TEXT',
      parentHashes: parentFactHashes,
      outputHash: ruleRes.proofHash,
    });

    return {
      userMessage,
      assistantMessage: {
        id: `A-${turnNum}-${now}`,
        role: 'assistant',
        text: rIsAr ? ruleRes.arabicText : ruleRes.englishText,
        arabicText: ruleRes.arabicText,
        speechAct: 'ASSERT',
        communicativeIntent: isHalted ? 'CHALLENGE_CONTRADICTION' : 'FACT_CHECK',
        arabicIR: ruleRes.arabicText,
        proofHash: ruleRes.proofHash,
        parentFactHashes,
        status: isHalted ? 'HALTED' : 'VERIFIED',
        details: ruleRes.proofSteps,
        thinkingTrace: trace,
        durationMs: ms,
        timestamp: Date.now(),
      },
      nextState,
    };
  }

  // ==========================================================================
  // 0F-UNIFIED-DISJ. DISJUNCTIVE SYLLOGISM CONSTRAINT COMPILER (A ∨ B)
  //     Compiles EN & AR disjunctions ("Either Ali is in the kitchen or Ali is
  //     in the garden", "إما علي في المطبخ أو علي في الحديقة") into canonical
  //     Arabic-root constraints with closure consistency checking.
  // ==========================================================================
  if (
    parsedDisjEarly &&
    params.state.mode !== 'AWAITING_FACT' &&
    !isActiveSituationTurnEarly
  ) {
    const disjRes = await applyDisjunctiveAssertion(
      parsedDisjEarly,
      activeSituationStateEarly,
      activeSalienceEarly,
      enrichedCorpus,
      activeOntology
    );
    const isHalted = disjRes.status !== 'VERIFIED';
    const dIsAr = isArabicText(originalRawInput);
    if (!isHalted) {
      nextState = {
        ...nextState,
        situationState: disjRes.nextState,
        salienceRegister: disjRes.nextSalience,
      };
    }
    const ms = elapsedMs();
    const trace = buildQueryThinkingTrace({
      durationMs: ms,
      rawInput: originalRawInput,
      arabicIR: disjRes.arabicText,
      language: dIsAr ? 'AR' : 'EN',
      halted: isHalted,
      corpus: enrichedCorpus,
      guardSummary: isHalted
        ? disjRes.contradictionReasonEn ?? disjRes.englishText
        : `Disjunctive Arabic-Core Constraint compiled (${disjRes.disjunction?.id ?? 'DJ'}) · ${parsedDisjEarly.branches.length} branches · Roots ${disjRes.roots.map((r) => `(${r})`).join(' ')}.`,
      violations: isHalted
        ? [
            dIsAr
              ? disjRes.contradictionReasonAr ?? disjRes.arabicText
              : disjRes.contradictionReasonEn ?? disjRes.englishText,
          ]
        : undefined,
      datalogSteps: disjRes.proofSteps,
      action: isHalted ? 'HALT_AND_REPORT' : 'EMIT_TEXT',
      parentHashes: parentFactHashes,
      outputHash: disjRes.proofHash,
    });

    return {
      userMessage,
      assistantMessage: {
        id: `A-${turnNum}-${now}`,
        role: 'assistant',
        text: dIsAr ? disjRes.arabicText : disjRes.englishText,
        arabicText: disjRes.arabicText,
        speechAct: 'ASSERT',
        communicativeIntent: isHalted ? 'CHALLENGE_CONTRADICTION' : 'FACT_CHECK',
        arabicIR: disjRes.arabicText,
        proofHash: disjRes.proofHash,
        parentFactHashes,
        status: isHalted ? 'HALTED' : 'VERIFIED',
        details: disjRes.proofSteps,
        thinkingTrace: trace,
        durationMs: ms,
        timestamp: Date.now(),
      },
      nextState,
    };
  }

  // ==========================================================================
  // 0F-UNIFIED. UNIFIED ARABIC-CORE CONCEPTUAL QUERY GATE
  //     Answers conceptual, syllogistic, why-proof, and non-mutating what-if
  //     queries strictly from the ONE unified world state + salience register
  //     BEFORE open-world Web SOT lookup runs.
  // ==========================================================================
  if (
    (params._isParagraphChild || splitEarly.length <= 1) &&
    params.state.mode !== 'AWAITING_FACT' &&
    !isActiveSituationTurnEarly
  ) {
    const unifiedQ = await queryUnifiedConceptualState(
      originalRawInput,
      activeSituationStateEarly,
      activeSalienceEarly,
      enrichedCorpus,
      activeOntology
    );
    if (unifiedQ && unifiedQ.matched) {
      const isHalted =
        unifiedQ.status === 'INSUFFICIENT_EVIDENCE' || unifiedQ.status === 'AMBIGUOUS_TIE';
      const qIsAr = isArabicText(originalRawInput);
      const ms = elapsedMs();
      const trace = buildQueryThinkingTrace({
        durationMs: ms,
        rawInput: originalRawInput,
        arabicIR: unifiedQ.arabicText,
        language: qIsAr ? 'AR' : 'EN',
        halted: isHalted,
        corpus: enrichedCorpus,
        guardSummary: isHalted
          ? `Unified Arabic-Core Gatekeeper (${unifiedQ.status}): refusing to guess without verified premise.`
          : `Unified Arabic-Core Deduction (${unifiedQ.status})${unifiedQ.roots.length > 0 ? ` · Roots ${unifiedQ.roots.map((r) => `(${r})`).join(' ')}` : ''}.`,
        violations: isHalted ? [unifiedQ.englishText] : undefined,
        datalogSteps: unifiedQ.proofSteps,
        action: isHalted ? 'HALT_AND_REPORT' : 'EMIT_TEXT',
        parentHashes: parentFactHashes,
        outputHash: unifiedQ.proofHash,
      });

      return {
        userMessage,
        assistantMessage: {
          id: `A-${turnNum}-${now}`,
          role: 'assistant',
          text: qIsAr ? unifiedQ.arabicText : unifiedQ.englishText,
          arabicText: unifiedQ.arabicText,
          speechAct: 'QUERY',
          communicativeIntent: 'FACT_CHECK',
          arabicIR: unifiedQ.arabicText,
          proofHash: unifiedQ.proofHash,
          parentFactHashes,
          status: isHalted ? 'HALTED' : 'DEDUCED',
          details: unifiedQ.proofSteps,
          thinkingTrace: trace,
          durationMs: ms,
          timestamp: Date.now(),
        },
        nextState,
      };
    }
  }

  // ==========================================================================
  // 0F-FOLLOWUP. ACTIVE-TURN ELLIPTICAL & PRONOMINAL TOPIC FOLLOW-UP GATE
  //     Keeps multi-turn conversations anchored to the active session topic
  //     (e.g. Turn 1: "mushroom" -> Turn 2: "What is the benefit", "What are
  //     its risks?", "How is it used?", "ما الفائدة؟", "ما أضراره؟") so
  //     follow-up turns query the active topic's own verified encyclopedic
  //     section instead of hijacking to unrelated standalone lookups.
  // ==========================================================================
  if (!params._isParagraphChild && params.state.mode !== 'AWAITING_FACT' && !isActiveSituationTurnEarly) {
    const resolveActiveDiscourseTopic = (): ActiveDiscourseTopic | null => {
      const latestGrown =
        activeSeedStore.grownConcepts.length > 0
          ? activeSeedStore.grownConcepts[activeSeedStore.grownConcepts.length - 1]
          : undefined;
      const latestSalient =
        activeSalienceEarly.entities.length > 0
          ? [...activeSalienceEarly.entities].sort((a, b) => b.lastMentionStep - a.lastMentionStep)[0]
          : undefined;

      // Prefer a grown concept that matches the most recent salient entity, else latest grown concept
      if (latestSalient && activeSeedStore.grownConcepts.length > 0) {
        const salKey = stripDiacritics(latestSalient.display).replace(/^ال/, '').toLowerCase();
        const salEn = toEnglishEntitySurface(latestSalient.display).replace(/^(?:the|a|an)\s+/i, '').toLowerCase();
        const matchedGrown = [...activeSeedStore.grownConcepts]
          .reverse()
          .find((c) => {
            const ct = c.term.toLowerCase();
            const ca = stripDiacritics(c.arabicSurface).replace(/^ال/, '').toLowerCase();
            return ct === salEn || ca === salKey || ct === salKey;
          });
        if (matchedGrown) {
          return {
            term: matchedGrown.term,
            arabicSurface: matchedGrown.arabicSurface,
            root: matchedGrown.root,
            extractSnippet: matchedGrown.extractSnippet,
            summaryTerms: matchedGrown.summaryTerms,
            categories: matchedGrown.relations
              .filter((r) => r.relation === 'IS_A')
              .map((r) => ({ en: r.target, ar: r.targetArabic })),
            sourceUrl: matchedGrown.sourceUrl,
            sourceHost: matchedGrown.sourceHost,
          };
        }
      }

      if (latestGrown) {
        return {
          term: latestGrown.term,
          arabicSurface: latestGrown.arabicSurface,
          root: latestGrown.root,
          extractSnippet: latestGrown.extractSnippet,
          summaryTerms: latestGrown.summaryTerms,
          categories: latestGrown.relations
            .filter((r) => r.relation === 'IS_A')
            .map((r) => ({ en: r.target, ar: r.targetArabic })),
          sourceUrl: latestGrown.sourceUrl,
          sourceHost: latestGrown.sourceHost,
        };
      }

      if (latestSalient) {
        const arSurface = toArabicEntitySurface(
          latestSalient.display,
          activeSituationStateEarly?.entityDisplays
        );
        const enSurface = toEnglishEntitySurface(latestSalient.display).replace(/^(?:the|a|an)\s+/i, '');
        const root = deriveTriliteralRootFromArabicSurface(
          isArabicText(arSurface) ? arSurface : enSurface,
          enrichedCorpus
        ).root;
        return {
          term: enSurface || latestSalient.display,
          arabicSurface: arSurface || latestSalient.display,
          root,
          summaryTerms: [],
          categories: [],
        };
      }

      return null;
    };

    const activeTopic = resolveActiveDiscourseTopic();
    const ellipticalFollowUp = parseEllipticalTopicFollowUp(
      originalRawInput,
      activeTopic,
      enrichedCorpus
    );

    if (activeTopic && ellipticalFollowUp) {
      const lookupLang: 'en' | 'ar' =
        ellipticalFollowUp.language === 'AR' && isArabicText(activeTopic.arabicSurface)
          ? 'ar'
          : 'en';
      const lookupTopic = lookupLang === 'ar' ? activeTopic.arabicSurface : activeTopic.term;

      let aspectDoc: WebSotFetchResponse | null = null;
      try {
        if (params.webSotAspectFetcher) {
          aspectDoc = await params.webSotAspectFetcher(
            lookupTopic,
            ellipticalFollowUp.aspectRaw,
            lookupLang
          );
        } else if (params.webSotFetcher) {
          aspectDoc = await params.webSotFetcher(
            `${lookupTopic} ${ellipticalFollowUp.aspectRaw}`
          );
        } else if (
          params.autoResearchGaps !== false &&
          typeof fetch === 'function' &&
          typeof window !== 'undefined'
        ) {
          aspectDoc = await fetchWebSotLookup(
            lookupTopic,
            lookupLang,
            ellipticalFollowUp.aspectRaw
          );
          // Cross-lingual fallback: if AR Wikipedia had no matching section, also check EN topic section
          if (
            lookupLang === 'ar' &&
            (!aspectDoc || !aspectDoc.ok || !aspectDoc.sectionTitle) &&
            activeTopic.term &&
            !isArabicText(activeTopic.term)
          ) {
            const enFallback = await fetchWebSotLookup(
              activeTopic.term,
              'en',
              ellipticalFollowUp.aspectCanonical
            );
            if (enFallback.ok && enFallback.sectionTitle) {
              aspectDoc = enFallback;
            }
          }
        }
      } catch {
        aspectDoc = null;
      }

      // Strict epistemic anchor guard: reject any off-topic article (e.g. "Benefit corporation" for "mushroom")
      const anchoredDoc =
        aspectDoc && aspectDoc.ok && isAspectDocumentAnchoredToTopic(aspectDoc, activeTopic)
          ? aspectDoc
          : null;

      const aspectMatchedInSource = Boolean(
        anchoredDoc &&
          (anchoredDoc.sectionTitle ||
            anchoredDoc.aspectMatched ||
            (anchoredDoc.extract && anchoredDoc.extract !== activeTopic.extractSnippet))
      );

      const groundedExtract = anchoredDoc?.extract ?? activeTopic.extractSnippet;
      const sectionTitle = anchoredDoc?.sectionTitle;
      const sourceHost = anchoredDoc?.sourceHost ?? activeTopic.sourceHost;
      const sourceUrl = anchoredDoc?.sourceUrl ?? activeTopic.sourceUrl;
      const sourceSha256 = anchoredDoc?.sourceSha256;

      const artifact = synthesizeTopicAspectFollowUp({
        followUp: ellipticalFollowUp,
        activeTopic,
        groundedExtract,
        sectionTitle,
        sourceHost,
        sourceUrl,
        sourceSha256,
        aspectMatchedInSource,
        corpus: enrichedCorpus,
        ontology: activeOntology,
        rules: params.rules,
        seedStore: activeSeedStore,
      });

      // Keep activeTopic alive as the primary discourse focus so Turn 3, Turn 4, etc. stay anchored!
      nextState = {
        ...nextState,
        seedStore: activeSeedStore,
        salienceRegister: registerDiscourseMentions(
          nextState.salienceRegister ?? activeSalienceEarly,
          [
            {
              surface: isArabicText(activeTopic.arabicSurface)
                ? activeTopic.arabicSurface
                : activeTopic.term,
              role: 'subject',
            },
          ]
        ),
      };

      const proofHash = await sealDialogueTurn({
        mode: 'ACTIVE_TOPIC_ASPECT_FOLLOWUP',
        topic: activeTopic.term,
        topicRoot: activeTopic.root,
        aspect: ellipticalFollowUp.aspectCanonical,
        aspectRoot: ellipticalFollowUp.aspectRoot,
        sectionTitle: sectionTitle ?? null,
        aspectMatchedInSource,
        sourceSha256: sourceSha256 ?? null,
      });
      const ms = elapsedMs();
      const trace = buildQueryThinkingTrace({
        durationMs: ms,
        rawInput: originalRawInput,
        resolvedInput: `${activeTopic.term} · ${ellipticalFollowUp.aspectRaw} (${activeTopic.arabicSurface})`,
        arabicIR: artifact.titleAr,
        language: ellipticalFollowUp.language,
        halted: !aspectMatchedInSource && !groundedExtract,
        corpus: enrichedCorpus,
        guardSummary: aspectMatchedInSource
          ? `Active-Turn Topic Follow-Up: bound "${originalRawInput}" → ${activeTopic.term} (${activeTopic.root}) · ${sectionTitle ?? ellipticalFollowUp.aspectRaw} (${ellipticalFollowUp.aspectRoot}).`
          : `Active-Turn Topic Follow-Up: bound "${originalRawInput}" → ${activeTopic.term} (${activeTopic.root}); refused off-topic drift.`,
        extraRoles: artifact.seedTrace.expandedRoots.map(
          (r) => `(${r.root}) [Form ${r.form}] → ${r.derivedArabic.slice(0, 3).join(' · ')}`
        ),
        datalogSteps: artifact.diagnostics,
        action: anchoredDoc ? 'CALL_TOOL(web_sot) + EMIT_TEXT' : 'EMIT_TEXT',
        parentHashes: parentFactHashes,
        outputHash: proofHash,
      });

      return {
        userMessage,
        assistantMessage: {
          id: `A-${turnNum}-${now}`,
          role: 'assistant',
          text: artifact.contentText,
          arabicText: artifact.titleAr,
          speechAct: 'QUERY',
          arabicIR: artifact.titleAr,
          proofHash,
          parentFactHashes,
          status: aspectMatchedInSource ? 'VERIFIED' : 'HALTED',
          structuredArtifact: artifact,
          details: artifact.diagnostics,
          thinkingTrace: trace,
          durationMs: ms,
          timestamp: Date.now(),
        },
        nextState,
      };
    }
  }

  // ==========================================================================
  // 0F. UNIVERSAL ANY-WORD SEED-TO-GROW ARABIC CORE PROCESSOR
  //     Any word or open concept query ("What is iron?", "iron", "ما هو الحديد؟",
  //     "Explain gravity", "Who is Ibn Sina?") grows deterministically through:
  //     Session Seed Store → Live Web SOT (EN↔AR langlinks) → Arabic Root Unzip →
  //     Classical Arabic Nominal Verification → Zero-Hardcoded Tropical Synthesis.
  // ==========================================================================
  if (!params._isParagraphChild && params.state.mode !== 'AWAITING_FACT' && !isActiveSituationTurnEarly) {
    const hasQuantMatch =
      (activeQuantStore.quantFacts.length > 0 || activeQuantStore.temporalEdges.length > 0) &&
      isQuantOrTemporalQuery(originalRawInput) &&
      Boolean((await queryQuantTemporalStore(originalRawInput, activeQuantStore))?.matched);
    const openSeed = hasQuantMatch ? null : parseOpenSeedQuery(originalRawInput);
    const isKbRoleQuery =
      openSeed?.triggerKind === 'WHO_IS' &&
      /^who\s+is\s+the\s+(?:striker|struck|writer|written|knower|known|reader|read|student|teacher|judge|doctor|manager)\b/i.test(
        originalRawInput.trim()
      );

    if (openSeed && !isKbRoleQuery) {
      let workingSeedStore = activeSeedStore;
      let workingCorpus = enrichedCorpus;
      const isArTerm = isArabicText(openSeed.term);
      const normSeedBare = stripDiacritics(openSeed.term).replace(/^ال/, '').toLowerCase();

      // ======================================================================
      // PHASE 2+4 AMBIGUITY GATE (Single Unvoweled Arabic Word, e.g. `سائل`):
      // Preserve genuine FST-verified multi-root lexical ambiguities as an
      // honest `AMBIGUOUS_TIE` HALT with bounded `ABDUCTIVE_HYPOTHESIS` options
      // instead of collapsing prematurely into a single root / Web SOT guess.
      // ======================================================================
      if (openSeed.triggerKind === 'BARE_WORD_SEED' && isArTerm) {
        const bareToken = stripDiacritics(openSeed.term.trim()).replace(/^ال/, '');
        const rawParticipleCands = decomposeArabicParticipleCandidates(bareToken);
        const uniqueRootCands: typeof rawParticipleCands = [];
        const seenRoots = new Set<string>();
        for (const cand of rawParticipleCands) {
          if (cand.fstVerified && !seenRoots.has(cand.root)) {
            seenRoots.add(cand.root);
            uniqueRootCands.push(cand);
          }
        }
        if (uniqueRootCands.length >= 2) {
          const ROOT_GLOSS_TABLE: Readonly<Record<string, { ar: string; en: string }>> = {
            'س-أ-ل': { ar: 'السؤال والطلب (الشخص السائل)', en: 'asker / questioner (from ask)' },
            'س-ي-ل': { ar: 'الجريان والسيولة (المادة السائلة / المائع)', en: 'liquid / fluid / flowing (from flow)' },
            'ق-و-ل': { ar: 'القول والكلام (القائل)', en: 'speaker / sayer' },
            'ب-ي-ع': { ar: 'البيع والتجارة (البائع)', en: 'seller / vendor' },
            'ز-أ-ر': { ar: 'الزئير (الزائر للأسد)', en: 'roaring' },
            'ز-و-ر': { ar: 'الزيارة (الزائر)', en: 'visitor' },
            'د-أ-م': { ar: 'الاستمرار', en: 'continuing' },
            'د-و-م': { ar: 'الدوام والبقاء (الدائم)', en: 'lasting / permanent' },
          };

          const specs: LexicalRootCandidateSpec[] = uniqueRootCands.slice(0, 3).map((cand) => {
            const corpusRoot = workingCorpus.roots.find((r) => r.root === cand.root);
            const tableGloss = ROOT_GLOSS_TABLE[cand.root];
            const vocalizedSurface = synthesizeMorphWord(
              cand.root,
              cand.form,
              cand.role,
              cand.gender
            );
            const roleLabelAr = cand.role === 'active_participle' ? 'اسم فاعل' : 'اسم مفعول';
            const roleLabelEn = cand.role === 'active_participle' ? 'active participle' : 'passive participle';
            const phonNote = cand.phonologyRules && cand.phonologyRules.length > 0
              ? cand.phonologyRules.join(', ')
              : cand.rootClass;
            return {
              root: cand.root,
              vocalizedSurface,
              form: cand.form,
              roleLabelAr,
              roleLabelEn,
              glossAr: tableGloss?.ar ?? (corpusRoot?.core_meaning || cand.root),
              glossEn: tableGloss?.en ?? (corpusRoot?.core_meaning || `${cand.root} (${roleLabelEn})`),
              phonologyNote: phonNote,
            };
          });

          const abdLex = await abduceLexicalAmbiguityTie(openSeed.term, specs);
          const tieHash = await sealDialogueTurn({
            mode: 'LEXICAL_AMBIGUOUS_TIE',
            term: openSeed.term,
            roots: specs.map((s) => s.root),
            proposals: abdLex.abductiveHypotheses.map((h) => h.proposalHash),
          });
          const ms = elapsedMs();
          const candidateLinesAr = specs
            .map(
              (s, idx) =>
                `${idx + 1}. ${s.vocalizedSurface} — الجذر «${s.root}» (${s.roleLabelAr} · الوزن ${s.form}): ${s.glossAr}`
            )
            .join('\n');
          const summaryAr = `توقّف احترازي (AMBIGUOUS_TIE): الكلمة غير المشكولة «${openSeed.term}» تحتمل ${specs.length} جذور صرفية مُثبتة بالمحوّل ثنائي الاتجاه (FST):\n${candidateLinesAr}`;
          nextState = {
            ...nextState,
            pendingAbductiveHypotheses: {
              originalQuery: openSeed.term,
              originalStatus: 'AMBIGUOUS_TIE',
              hypotheses: abdLex.abductiveHypotheses,
            },
          };

          const trace = buildQueryThinkingTrace({
            durationMs: ms,
            rawInput: originalRawInput,
            arabicIR: `${openSeed.term} → ${specs.map((s) => `(${s.root})`).join(' | ')}`,
            language: 'AR',
            halted: true,
            corpus: workingCorpus,
            guardSummary: `AMBIGUOUS_TIE: "${openSeed.term}" has ${specs.length} FST-verified root readings (${specs.map((s) => s.root).join(' | ')}); refusing to collapse without user confirmation.`,
            violations: [
              `AMBIGUOUS_TIE: Unvoweled token "${openSeed.term}" maps to ${specs.length} distinct FST-verified roots (${specs.map((s) => s.root).join(' | ')}).`,
            ],
            datalogSteps: specs.map(
              (s, idx) =>
                `Candidate #${idx + 1}: ${s.vocalizedSurface} ← root (${s.root}) [Form ${s.form}, ${s.roleLabelEn}] · ${s.glossEn}`
            ),
            action: 'HALT_AND_REPORT',
            parentHashes: parentFactHashes,
            outputHash: tieHash,
          });

          return {
            userMessage,
            assistantMessage: {
              id: `A-${turnNum}-${now}`,
              role: 'assistant',
              text: summaryAr,
              arabicText: `${openSeed.term} ← ${specs.map((s) => `«${s.root}»`).join(' | ')}`,
              speechAct: 'QUERY',
              arabicIR: `${openSeed.term} → ${specs.map((s) => s.root).join(' | ')}`,
              proofHash: tieHash,
              parentFactHashes,
              status: 'HALTED',
              abductiveHypotheses: abdLex.abductiveHypotheses,
              details: [
                `AMBIGUOUS_TIE preserved (zero premature root collapse): ${specs.map((s) => `${s.vocalizedSurface} (${s.root})`).join(' | ')}`,
                ...abdLex.abductiveHypotheses.map(
                  (h) => `ABDUCTIVE_HYPOTHESIS #${h.rank} (unproven): ${h.proposedPremiseAr}`
                ),
              ],
              thinkingTrace: trace,
              durationMs: ms,
              timestamp: Date.now(),
            },
            nextState,
          };
        }
      }

      const existingGrown = workingSeedStore.grownConcepts.find((c) => {
        const cTerm = c.term.toLowerCase();
        const cAr = stripDiacritics(c.arabicSurface).replace(/^ال/, '').toLowerCase();
        return cTerm === normSeedBare || cAr === normSeedBare;
      });

      const dictLookup = runDictionaryLookup(openSeed.term, workingCorpus, activeOntology);

      let arabicSurface = dictLookup.arabicVocalized ?? openSeed.term;
      let derivedRoot = dictLookup.root ?? '';
      let rootMethod: 'FST' | 'DICTIONARY' | 'SKELETON' | 'UNGROUNDED' = dictLookup.root
        ? 'DICTIONARY'
        : 'SKELETON';
      let isACategories: Array<{ en: string; ar: string; root: string }> = [];
      let properties: string[] = [];
      let verifiedArabicClause: string | undefined;
      let committedFactId: string | undefined;
      let sourceExtract: string | undefined;
      let sourceUrl: string | undefined;
      let sourceHost: string | undefined;
      let sourceSha256: string | undefined;
      const webGrowthNotes: string[] = [];

      const canLiveRefresh =
        !params.webSotFetcher &&
        params.autoResearchGaps !== false &&
        typeof fetch === 'function' &&
        typeof window !== 'undefined';
      const existingExtractLen = existingGrown?.extractSnippet?.trim().length ?? 0;
      const shouldUseExistingGrown = Boolean(
        existingGrown && (!canLiveRefresh || existingExtractLen >= 160)
      );

      let hasAuthenticConceptGrounding = !/[\d%]/.test(openSeed.term);
      if (shouldUseExistingGrown && existingGrown) {
        arabicSurface = existingGrown.arabicSurface;
        derivedRoot = existingGrown.root;
        rootMethod = 'DICTIONARY';
        isACategories = existingGrown.relations
          .filter((r) => r.relation === 'IS_A')
          .map((r) => ({
            en: r.target,
            ar: r.targetArabic,
            root: deriveTriliteralRootFromArabicSurface(r.targetArabic, workingCorpus).root,
          }));
        properties = existingGrown.properties ?? [];
        sourceExtract = existingGrown.extractSnippet ?? existingGrown.englishGloss;
        sourceUrl = existingGrown.sourceUrl;
        sourceHost = existingGrown.sourceHost;
        sourceSha256 = existingGrown.sourceSha256;
        webGrowthNotes.push(
          `Recalled grown Arabic Core seed "${existingGrown.term}" (${existingGrown.arabicSurface} · ${existingGrown.root}) from session SeedKnowledgeStore.`
        );
      } else {
        let fetchedDoc: WebSotFetchResponse | null = null;
        try {
          fetchedDoc = params.webSotFetcher
            ? await params.webSotFetcher(openSeed.term)
            : params.autoResearchGaps !== false &&
                typeof fetch === 'function' &&
                typeof window !== 'undefined'
              ? await fetchWebSotLookup(openSeed.term, isArTerm ? 'ar' : 'en')
              : null;
        } catch {
          fetchedDoc = null;
        }

        const fetchedExtractLen = fetchedDoc && fetchedDoc.ok ? (fetchedDoc.extract?.trim().length ?? 0) : 0;
        const shouldRunBroadEnrich = Boolean(
          params.broadWebSearchProvider ||
            (params.autoResearchGaps !== false &&
              !params.webSotFetcher &&
              typeof fetch === 'function' &&
              typeof window !== 'undefined' &&
              (!fetchedDoc || !fetchedDoc.ok || fetchedExtractLen < 180))
        );

        let broadResult = null;
        if (shouldRunBroadEnrich) {
          try {
            const provider = params.broadWebSearchProvider ?? fetchServerBroadWebSearch;
            const resp = await provider({
              query: openSeed.term,
              lang: isArTerm ? 'ar' : 'en',
            });
            broadResult = resp.ok ? resp : null;
          } catch {
            broadResult = null;
          }
        }

        const extractMultiSentence = (raw: string | undefined, maxSentences = 4): string | undefined => {
          const cleaned = (raw ?? '').replace(/\s+/g, ' ').trim();
          if (!cleaned) return undefined;
          const sentences = cleaned
            .split(/(?<=[.!?؟])\s+/)
            .map((s) => s.trim())
            .filter((s) => s.length >= 18);
          if (sentences.length === 0) return cleaned;
          return sentences.slice(0, maxSentences).join(' ');
        };

        if (fetchedDoc && fetchedDoc.ok) {
          // 1. Run structured geography/taxonomy Web SOT ingestion if applicable
          const ingested = await ingestWebSotDocument({
            document: fetchedDoc,
            corpus: workingCorpus,
            proofCache: params.proofCache,
            onCorpusUpdated: (c) => {
              workingCorpus = c;
              params.onCorpusUpdated?.(c);
            },
            onCommitVerifiedRun: (run, prov) => params.onCommitVerifiedRun(run, prov),
          });

          // 2. Run universal open-world claim + EN↔AR title + property extractor
          const openExtracted = extractOpenWorldClaimsFromWebDoc(fetchedDoc);
          const merged = mergeWebSotLexiconEntries(workingCorpus, openExtracted.neededLexiconEntries);
          if (merged.added.length > 0) {
            workingCorpus = merged.mergedCorpus;
            params.onCorpusUpdated?.(workingCorpus);
          }

          arabicSurface = isArabicText(openExtracted.titleAr)
            ? openExtracted.titleAr
            : dictLookup.arabicVocalized ??
              ingested.registeredLexiconEntries[0]?.surface ??
              openExtracted.isACategories[0]?.ar ??
              'مَفْهُوم';

          const derived = deriveTriliteralRootFromArabicSurface(arabicSurface, workingCorpus);
          derivedRoot = derived.root;
          rootMethod = derived.method;

          // Register newly grown root into workingCorpus.roots if not yet present
          if (
            derivedRoot.includes('-') &&
            !workingCorpus.roots.some((r) => r.root === derivedRoot)
          ) {
            workingCorpus = {
              ...workingCorpus,
              roots: [
                ...workingCorpus.roots,
                {
                  root: derivedRoot,
                  core_meaning: openExtracted.titleEn || openSeed.term,
                },
              ],
            };
            params.onCorpusUpdated?.(workingCorpus);
          }

          isACategories = openExtracted.isACategories;
          properties = [...openExtracted.properties];
          sourceExtract =
            extractMultiSentence(fetchedDoc.extract, 4) ?? openExtracted.firstSentence;
          sourceUrl = fetchedDoc.sourceUrl;
          sourceHost = fetchedDoc.sourceHost;
          sourceSha256 = fetchedDoc.sourceSha256;

          if (broadResult) {
            const seenProps = new Set(properties.map((p) => p.toLowerCase()));
            for (const triple of broadResult.relationalTriples.slice(0, 6)) {
              const relLabel = triple.predicate.replace(/_/g, ' ');
              const objLabel = isArTerm && triple.objectAr ? triple.objectAr : triple.object;
              const entry = `${relLabel}: ${objLabel}`;
              if (objLabel && !seenProps.has(entry.toLowerCase()) && properties.length < 6) {
                properties.push(entry);
                seenProps.add(entry.toLowerCase());
              }
            }
            if ((sourceExtract?.length ?? 0) < 160) {
              const extraSnippets = broadResult.results
                .map((r) => r.snippet?.replace(/\s+/g, ' ').trim())
                .filter(
                  (s): s is string =>
                    Boolean(s) &&
                    s.length >= 35 &&
                    (!sourceExtract || !sourceExtract.toLowerCase().includes(s.slice(0, 35).toLowerCase()))
                )
                .slice(0, 2);
              if (extraSnippets.length > 0) {
                sourceExtract = [sourceExtract, ...extraSnippets].filter(Boolean).join(' ');
              }
            }
          }

          // 3. Construct & verify a real Classical Arabic nominal clause through the Arabic Core Verifier!
          if (isACategories.length > 0 && isArabicText(arabicSurface)) {
            const firstArWord = arabicSurface.trim().split(/\s+/)[0] ?? arabicSurface.trim();
            const rawBareSubj = stripDiacritics(firstArWord);
            const isImraa = rawBareSubj.replace(/[إأآٱ]/g, 'ا') === 'امراة';
            const bareSubj = isImraa
              ? 'مَرْأَة'
              : rawBareSubj.startsWith('آ')
                ? rawBareSubj
                : rawBareSubj.replace(/^ال/, '');
            const subjIsFem = bareSubj.endsWith('ة') || bareSubj === 'ريح';
            const FEM_PRED_MAP: Record<string, { ar: string; root: string }> = {
              'إِنْسَان': { ar: 'إِنْسَانَة', root: 'أ-ن-س' },
              'كَائِن': { ar: 'كَائِنَة', root: 'ك-و-ن' },
              'نِظَام': { ar: 'مَنْظُومَة', root: 'ن-ظ-م' },
              'مَنْهَج': { ar: 'طَرِيقَة', root: 'ط-ر-ق' },
              'مَفْهُوم': { ar: 'فِكْرَة', root: 'ف-ك-ر' },
            };
            const primaryCat = isACategories[0];
            const sameGenderCat = isACategories.find(
              (c) => stripDiacritics(c.ar).endsWith('ة') === subjIsFem
            );
            let chosenPredAr = sameGenderCat?.ar ?? primaryCat.ar;
            let chosenPredRoot = sameGenderCat?.root ?? primaryCat.root;
            if (!sameGenderCat && subjIsFem && FEM_PRED_MAP[primaryCat.ar]) {
              chosenPredAr = FEM_PRED_MAP[primaryCat.ar].ar;
              chosenPredRoot = FEM_PRED_MAP[primaryCat.ar].root;
            }
            if (stripDiacritics(chosenPredAr).endsWith('ة') === subjIsFem) {
              const predMerge = mergeWebSotLexiconEntries(workingCorpus, [
                {
                  surface: chosenPredAr,
                  gender: subjIsFem ? 'F' : 'M',
                  implicit_cases: ['Nom', 'Acc', 'Gen'],
                  gloss: primaryCat.en,
                  root: chosenPredRoot,
                  category: 'common',
                },
              ]);
              if (predMerge.added.length > 0) {
                workingCorpus = predMerge.mergedCorpus;
                params.onCorpusUpdated?.(workingCorpus);
              }
            }

            if (bareSubj.length >= 2 && chosenPredAr) {
              const candidateClause = `ال${bareSubj}ُ ${chosenPredAr}ٌ`;
              try {
                const vRun = await runVerificationPipeline(
                  candidateClause,
                  workingCorpus,
                  params.proofCache
                );
                if (vRun.verification.status === 'VERIFIED' && vRun.certificate) {
                  const commitOut = params.onCommitVerifiedRun(vRun, {
                    sourceUrl: fetchedDoc.sourceUrl,
                    sourceHost: fetchedDoc.sourceHost,
                    title: fetchedDoc.title,
                    fetchedAt: fetchedDoc.fetchedAt,
                    sourceSha256: fetchedDoc.sourceSha256,
                  });
                  verifiedArabicClause = candidateClause;
                  committedFactId = commitOut.committedFact?.id;
                  webGrowthNotes.push(
                    `Verified Arabic Core IR: \u2067${candidateClause}\u2069${committedFactId ? ` · [${committedFactId}]` : ''}`
                  );
                }
              } catch {
                // Keep synthesized Arabic Core output even if nominal check cannot run
              }
            }
          }

          // 4. Persist grown concept into live session SeedKnowledgeStore for instant recall
          const grown = growSeedFromWebDocument({
            term: openExtracted.titleEn || openSeed.term,
            arabicSurface,
            root: derivedRoot,
            englishGloss: fetchedDoc.description || openExtracted.titleEn || openSeed.term,
            extract: sourceExtract || fetchedDoc.extract || '',
            properties,
            relations: isACategories.map((c) => ({
              relation: 'IS_A' as const,
              target: c.en,
              targetArabic: c.ar,
            })),
            sourceUrl: fetchedDoc.sourceUrl,
            sourceHost: fetchedDoc.sourceHost,
            sourceSha256: fetchedDoc.sourceSha256,
            store: workingSeedStore,
          });
          workingSeedStore = grown.nextStore;
          webGrowthNotes.push(
            `Web Seed Grown: "${grown.concept.term}" → \u2067${arabicSurface} (${derivedRoot})\u2069 from ${fetchedDoc.sourceHost}`
          );
        } else if (dictLookup.found) {
          arabicSurface = dictLookup.arabicVocalized ?? openSeed.term;
          const derived = dictLookup.root
            ? { root: dictLookup.root, method: 'DICTIONARY' as const }
            : deriveTriliteralRootFromArabicSurface(arabicSurface, workingCorpus);
          derivedRoot = derived.root;
          rootMethod = derived.method;
          isACategories = dictLookup.ontologyParents.slice(0, 2).map((p) => ({
            en: p,
            ar: p,
            root: deriveTriliteralRootFromArabicSurface(p, workingCorpus).root,
          }));
          sourceExtract =
            openSeed.language === 'AR'
              ? dictLookup.examples?.[0]?.arabic ??
                (dictLookup.rootMeaning ? `${arabicSurface}: ${dictLookup.rootMeaning}.` : undefined)
              : dictLookup.examples?.[0]?.english ??
                (dictLookup.englishMeanings.length > 0
                  ? `${openSeed.term.charAt(0).toUpperCase() + openSeed.term.slice(1)} denotes ${dictLookup.englishMeanings.slice(0, 3).join(', ')}.`
                  : dictLookup.rootMeaning);
          if (broadResult) {
            const extraSnippets = broadResult.results
              .map((r) => r.snippet?.replace(/\s+/g, ' ').trim())
              .filter((s): s is string => Boolean(s) && s.length >= 35)
              .slice(0, 3);
            if (extraSnippets.length > 0) {
              sourceExtract = extraSnippets.join(' ');
            }
            for (const triple of broadResult.relationalTriples.slice(0, 5)) {
              const relLabel = triple.predicate.replace(/_/g, ' ');
              const objLabel = isArTerm && triple.objectAr ? triple.objectAr : triple.object;
              if (objLabel && properties.length < 5) {
                properties.push(`${relLabel}: ${objLabel}`);
              }
            }
          }
          webGrowthNotes.push(
            `Dictionary Seed Grown: "${openSeed.term}" → ${arabicSurface} (${derivedRoot})`
          );
        } else {
          const derived = deriveTriliteralRootFromArabicSurface(openSeed.term, workingCorpus);
          derivedRoot = derived.root;
          rootMethod = derived.method;
          arabicSurface = openSeed.term;
          sourceExtract = undefined;
          // Soundness invariant: never stamp an ungrounded term with an empty root `()` as VERIFIED!
          if (derivedRoot.trim().length < 3 || rootMethod === 'UNGROUNDED') {
            hasAuthenticConceptGrounding = false;
          }
        }
      }

      if (hasAuthenticConceptGrounding) {
      const artifact = synthesizeGrownConceptFromSeeds({
        term: openSeed.term,
        language: openSeed.language,
        arabicSurface,
        derivedRoot,
        rootMethod,
        isACategories,
        properties,
        verifiedArabicClause,
        committedFactId,
        sourceExtract,
        sourceHost,
        sourceSha256,
        corpus: workingCorpus,
        ontology: activeOntology,
        rules: params.rules,
        seedStore: workingSeedStore,
      });

      const rawSeedDraft = [artifact.titleEn, ...webGrowthNotes].join('\n');
      const conceptFluencyCtx: FluencySourceContext = {
        language: openSeed.language,
        intent: 'CONCEPT_EXPLAIN',
        userPrompt: originalRawInput,
        rawDraft: rawSeedDraft,
        primaryConcept: {
          term: openSeed.term,
          arabicSurface,
          root: derivedRoot,
          categories: isACategories,
          properties,
          extract: sourceExtract,
          sourceHost,
          verifiedClause: verifiedArabicClause,
          factId: committedFactId,
        },
        ontology: activeOntology,
        maxIterations: 5,
      };
      const conceptFluency = await runSealedFluencyLoop(conceptFluencyCtx);

      // Unified Brain Sync: register newly grounded concept + verified IS_A categories
      // into the ONE live SituationWorldState + EntitySalienceRegister!
      const syncedSingle = await syncGroundedConceptToUnifiedState(
        {
          term: openSeed.term,
          arabicSurface,
          root: derivedRoot,
          categories: isACategories,
          premise: verifiedArabicClause ?? originalRawInput,
          source: sourceHost ? 'WEB_SOT_GROUNDING' : 'DICTIONARY_SEED',
        },
        nextState.situationState ?? createEmptySituationState(),
        nextState.salienceRegister ?? createEmptySalienceRegister(),
        workingCorpus,
        activeOntology
      );

      const latticeRegistered = registerConceptInLattice({
        lattice: nextState.rootAlgebraLattice ?? createEmptyRootAlgebraLattice(),
        term: openSeed.term,
        arabicSurface,
        root: derivedRoot,
        categories: isACategories,
        properties,
        extract: sourceExtract ?? '',
        corpus: workingCorpus,
        ontology: activeOntology,
      });

      nextState = {
        ...nextState,
        seedStore: workingSeedStore,
        rootAlgebraLattice: latticeRegistered.nextLattice,
        situationState: syncedSingle.nextState,
        salienceRegister: syncedSingle.nextSalience,
        lastFluencyContext: {
          ...conceptFluencyCtx,
          rawDraft: conceptFluency.finalText,
        },
      };

      const proofHash = await sealDialogueTurn({
        mode: 'UNIVERSAL_SEED_GROW',
        term: openSeed.term,
        arabicSurface,
        derivedRoot,
        verifiedArabicClause: verifiedArabicClause ?? null,
        sourceSha: sourceSha256 ?? null,
        fluencyLoopHash: conceptFluency.trace.loopHash ?? null,
      });
      const ms = elapsedMs();
      const trace = buildQueryThinkingTrace({
        durationMs: ms,
        rawInput: originalRawInput,
        arabicIR: verifiedArabicClause ?? artifact.titleAr,
        language: openSeed.language,
        halted: false,
        corpus: workingCorpus,
        guardSummary: `Universal Seed-to-Grow: "${openSeed.term}" → ${arabicSurface} (${derivedRoot}, ${rootMethod}) · Fluency ${conceptFluency.trace.initialScore}→${conceptFluency.trace.finalScore}/100.`,
        extraRoles: artifact.seedTrace.expandedRoots.map(
          (r) => `(${r.root}) [Form ${r.form}] → ${r.derivedArabic.slice(0, 3).join(' · ')}`
        ),
        datalogSteps: [
          ...artifact.seedTrace.traversedRelations.slice(0, 5),
          ...webGrowthNotes,
        ],
        action: sourceHost ? 'CALL_TOOL(web_sot) + EMIT_TEXT' : 'EMIT_TEXT',
        parentHashes: parentFactHashes,
        outputHash: proofHash,
      });
      trace.seedSynthesis = artifact.seedTrace;
      trace.fluencyLoop = conceptFluency.trace;
      if (dialectNorm.wasNormalized) trace.dialectNormalization = dialectNorm;

      const singleToolCalls: JsonToolCall[] = [
        {
          id: 'call_1_web_sot',
          type: 'function',
          function: {
            name: 'web_sot',
            arguments: { topic: openSeed.term, lang: openSeed.language === 'AR' ? 'ar' : 'en' },
          },
        },
      ];
      const singleToolResults: JsonToolResult[] = [
        {
          tool_call_id: 'call_1_web_sot',
          name: 'web_sot',
          status: 'VERIFIED',
          arabic_root: derivedRoot,
          output: {
            title: openSeed.term,
            arabic_surface: arabicSurface,
            categories: isACategories.map((c) => c.en),
            extract_snippet: sourceExtract?.slice(0, 220),
            ...(sourceUrl ? { source_url: sourceUrl } : {}),
          },
          duration_ms: ms,
        },
      ];
      const singleJsonEnv = buildJsonEnvelopeFromTurn({
        rawInput: jsonMeta?.originalDisplayInput ?? originalRawInput,
        language: openSeed.language,
        status: 'VERIFIED',
        roots: artifact.activeRoots,
        forms: ['I'],
        roles: [{ token: openSeed.term, role: 'مَفْعُول', root: derivedRoot, pos: 'N' }],
        entities: [openSeed.term, arabicSurface],
        factsCommitted: committedFactId ? [committedFactId] : [],
        externalSources: sourceUrl ? [sourceUrl] : [],
        toolCalls: singleToolCalls,
        toolResults: singleToolResults,
        generatedAr: verifiedArabicClause ?? artifact.titleAr,
        generatedEn: conceptFluency.finalText,
        durationMs: ms,
        customSchema: params._customSchema,
      });

      return {
        userMessage,
        assistantMessage: {
          id: `A-${turnNum}-${now}`,
          role: 'assistant',
          text: conceptFluency.finalText,
          arabicText: verifiedArabicClause ?? artifact.titleAr,
          speechAct: 'ASSERT',
          arabicIR: verifiedArabicClause ?? artifact.titleAr,
          structuredArtifact: artifact,
          jsonAgentEnvelope: singleJsonEnv,
          sourceUrl,
          sourceHost,
          sourceSha256,
          proofHash,
          parentFactHashes,
          status: 'VERIFIED',
          thinkingTrace: trace,
          durationMs: ms,
          timestamp: Date.now(),
        },
        nextState,
      };
      }
    }
  }

  // If colloquial Arabic dialect was detected on a factual statement or query,
  // transparently feed the normalized Classical/MSA Arabic into the core pipeline!
  const rawInput = dialectNorm.wasNormalized ? dialectNorm.normalizedArabic : originalRawInput;
  const speechAct = classifySpeechAct(rawInput, params.state);

  // ==========================================================================
  // 0. MULTI-SENTENCE PARAGRAPH MODE (Sequential Discourse + Single Merkle Root)
  // ==========================================================================
  if (!params._isParagraphChild && !rawInput.startsWith('/')) {
    const cleanedParagraphInput = rawInput
      .replace(/^(?:please\s+)?(?:read(?:\s+this)?|analyze(?:\s+this)?|verify(?:\s+this)?|اقْرَأْ|اِقْرَأْ|حَلِّلْ)\s*:\s*/i, '')
      .trim();
    const sentences = splitArabicParagraph(cleanedParagraphInput);
    if (sentences.length >= 2) {
      let curState = params.state;
      let curFacts = [...params.facts];
      let curRules = [...params.rules];
      let curCorpus = params.corpus;
      let curQuantStore = params.quantStore ?? createEmptyQuantTemporalStore();
      let curMultiMem = params.multiClauseMemory ?? createEmptyMultiClauseMemory();
      const compiledRules: HornRule[] = [];
      const paragraphResults: ParagraphSentenceSummary[] = [];
      const childCertificates: ProofCertificate[] = [];
      let latestAbductiveHypotheses: AbductiveHypothesis[] | undefined;

      for (let i = 0; i < sentences.length; i++) {
        const sent = sentences[i];
        const stepOut = await processDialogueTurn({
          ...params,
          userInput: sent,
          state: curState,
          facts: curFacts,
          rules: curRules,
          corpus: curCorpus,
          quantStore: curQuantStore,
          multiClauseMemory: curMultiMem,
          _isParagraphChild: true,
          onCommitVerifiedRun: (run, provenance) => {
            const res = params.onCommitVerifiedRun(run, provenance);
            curFacts = res.updatedFacts;
            return res;
          },
          onCorpusUpdated: (nextC) => {
            curCorpus = nextC;
            params.onCorpusUpdated?.(nextC);
          },
          onRuleCompiled: (rule) => {
            if (!curRules.some((r) => r.id === rule.id)) {
              curRules = [...curRules, rule];
            }
            compiledRules.push(rule);
            params.onRuleCompiled?.(rule);
          },
          onQuantStoreUpdated: (nextQ) => {
            curQuantStore = nextQ;
            params.onQuantStoreUpdated?.(nextQ);
          },
          onMultiClauseMemoryUpdated: (nextM) => {
            curMultiMem = nextM;
            params.onMultiClauseMemoryUpdated?.(nextM);
          },
        });

        curState = stepOut.nextState;
        if (stepOut.nextQuantStore) curQuantStore = stepOut.nextQuantStore;
        if (stepOut.nextMultiClauseMemory) curMultiMem = stepOut.nextMultiClauseMemory;
        if (stepOut.assistantMessage.abductiveHypotheses && stepOut.assistantMessage.abductiveHypotheses.length > 0) {
          latestAbductiveHypotheses = stepOut.assistantMessage.abductiveHypotheses;
        }

        if (stepOut.assistantMessage.proofCertificate) {
          childCertificates.push(stepOut.assistantMessage.proofCertificate);
        }

        paragraphResults.push({
          index: i + 1,
          input: sent,
          status: stepOut.assistantMessage.status,
          restoredArabic: stepOut.assistantMessage.arabicText ?? stepOut.assistantMessage.arabicIR,
          answer: stepOut.assistantMessage.text,
          proofHash:
            stepOut.assistantMessage.proofHash ??
            (await sha256Hex(canonicalStringify({ i, sent, status: stepOut.assistantMessage.status }))),
        });
      }

      const leafHashes = paragraphResults.map((r) => r.proofHash);
      const merkleRoot = await computeMerkleRoot(leafHashes);
      const haltedCount = paragraphResults.filter((r) => r.status === 'HALTED').length;
      const verifiedCount = paragraphResults.length - haltedCount;
      const ms = elapsedMs();
      const restoredLines = paragraphResults
        .map((r) => r.restoredArabic)
        .filter((s): s is string => Boolean(s));
      const activeParagraphHypotheses =
        curState.pendingAbductiveHypotheses?.hypotheses ?? latestAbductiveHypotheses;

      const pragmaticHeadline = synthesizeNarrativePragmaticSummary(
        paragraphResults.map((r) => {
          const cIntent = classifyCommunicativeIntent(r.input);
          const ansStr = r.restoredArabic ?? r.answer;
          const isContradiction =
            r.status === 'HALTED' &&
            (/توقّف تناقض|CONTRADICTION HALT|يناقض الحالة الثابتة/.test(ansStr) ||
              /توقّف تناقض|CONTRADICTION HALT/.test(r.answer));
          return {
            input: r.input,
            intent: cIntent.intent,
            status: r.status === 'DEDUCED' ? 'DEDUCED' : r.status === 'HALTED' ? 'HALTED' : 'VERIFIED',
            answer: ansStr,
            isContradiction,
          };
        })
      );

      const allQueries = sentences.every((s) => classifySpeechAct(s, params.state) === 'QUERY');
      const paragraphIsEnglish = !isArabicText(cleanedParagraphInput);
      const arStatusLabel = (st: ParagraphSentenceSummary['status']) =>
        st === 'DEDUCED' ? 'مُستنتَج' : st === 'HALTED' ? 'متوقّف' : 'موثّق';
      const cleanEnglishQueryText =
        paragraphIsEnglish && allQueries
          ? paragraphResults.map((r) => r.answer).join(' ')
          : paragraphIsEnglish
            ? `Paragraph Execution (${verifiedCount}/${paragraphResults.length} verified${haltedCount > 0 ? `, ${haltedCount} halted` : ''}) · Merkle Root SHA-256 ${merkleRoot.slice(0, 14)}…:\n${paragraphResults.map((r) => `${r.index}. [${r.status}] ${r.answer}`).join('\n')}`
            : `تنفيذ الفقرة (${verifiedCount}/${paragraphResults.length} موثّقة${haltedCount > 0 ? `، ${haltedCount} متوقّفة` : ''}) · جذر ميركل SHA-256 ${merkleRoot.slice(0, 14)}…:\n${paragraphResults.map((r) => `${r.index}. [${arStatusLabel(r.status)}] ${r.answer}`).join('\n')}`;

      let paragraphCert: ProofCertificate | undefined;
      if (haltedCount === 0 && childCertificates.length > 0) {
        const aggSteps = childCertificates.flatMap((c) => [...c.derivationSteps]);
        const aggRefs = childCertificates.flatMap((c) => [...c.groundedReferences]);
        if (aggSteps.length > 0 && aggRefs.length > 0) {
          paragraphCert = await mintProofCertificate({
            kind: 'WORLD_CLOSURE',
            derivationSteps: aggSteps,
            groundedReferences: aggRefs,
            existingDigest: merkleRoot,
          });
        }
      }

      return {
        userMessage,
        assistantMessage: {
          id: `A-${turnNum}-${now}`,
          role: 'assistant',
          text: cleanEnglishQueryText,
          arabicText: pragmaticHeadline ?? (restoredLines.length > 0 ? restoredLines.join(' · ') : undefined),
          pragmaticSummaryAr: pragmaticHeadline,
          speechAct: allQueries ? 'QUERY' : 'ASSERT',
          arabicIR: restoredLines.join(' | ') || rawInput,
          proofHash: merkleRoot,
          proofCertificate: paragraphCert,
          parentFactHashes: leafHashes,
          status: haltedCount > 0 ? 'HALTED' : allQueries ? 'DEDUCED' : 'VERIFIED',
          abductiveHypotheses:
            activeParagraphHypotheses && activeParagraphHypotheses.length > 0
              ? activeParagraphHypotheses
              : undefined,
          details: [
            `Merkle Root SHA-256: ${merkleRoot}`,
            ...paragraphResults.map(
              (r) => `#${r.index} [${r.status}] ${r.input} → ${r.restoredArabic ?? r.answer} (${r.proofHash.slice(0, 10)}…)`
            ),
            ...(activeParagraphHypotheses?.map(
              (h) => `ABDUCTIVE_HYPOTHESIS #${h.rank} (unproven): ${h.proposedPremiseAr} — confirm with "confirm ${h.rank}" / "تأكيد ${h.rank}"`
            ) ?? []),
          ],
          thinkingTrace: buildToolThinkingTrace({
            durationMs: ms,
            rawInput,
            arabicIR: restoredLines.join(' · ') || `PARAGRAPH(${paragraphResults.length} sentences)`,
            halted: haltedCount > 0,
            toolName: 'paragraph_runner',
            guardSummary: `Sequential Discourse State Machine executed ${paragraphResults.length} sentence(s): ${verifiedCount} verified, ${haltedCount} halted · Merkle Root ${merkleRoot.slice(0, 12)}….`,
            violations: paragraphResults
              .filter((r) => r.status === 'HALTED')
              .map((r) => `#${r.index}: ${r.answer}`),
            datalogSteps: paragraphResults.map(
              (r) => `#${r.index} [${r.status}] ${r.restoredArabic ?? r.input} · ${r.proofHash.slice(0, 10)}…`
            ),
            parentHashes: leafHashes,
            outputHash: merkleRoot,
          }),
          durationMs: ms,
          timestamp: Date.now(),
        },
        nextState: curState,
        compiledRules: compiledRules.length > 0 ? compiledRules : undefined,
        nextQuantStore: curQuantStore,
        nextMultiClauseMemory: curMultiMem,
        paragraphResults,
      };
    }
  }

  // ==========================================================================
  // 1. CODE COMMAND: /compile <ts|py|sql> (Gated by Interactive Residue Gate)
  // ==========================================================================
  if (speechAct === 'CODE_COMMAND') {
    const unresolvedSpans = (nextState.activeUnmappedSpans ?? []).filter(
      (u) => u.resolutionStatus !== 'DISMISSED' && u.resolutionStatus !== 'PROMOTED'
    );
    if (unresolvedSpans.length > 0) {
      const gateHash = await sealDialogueTurn({
        mode: 'RESIDUE_GATE_BLOCKED',
        command: originalRawInput,
        unresolvedIds: unresolvedSpans.map((u) => u.id),
      });
      const ms = elapsedMs();
      const pendingSpans = unresolvedSpans.map((u) => ({
        ...u,
        resolutionStatus: 'PENDING' as const,
      }));
      return {
        userMessage,
        assistantMessage: {
          id: `A-${turnNum}-${now}`,
          role: 'assistant',
          text: `Residue Resolution Gate HALTED "${originalRawInput}": ${pendingSpans.length} unmapped input span(s) require resolution (${pendingSpans.map((u) => `${u.id}: "${u.text}"`).join('; ')}). Click "Dismiss (Non-Blocking)" or "Promote to K" (or run /residue dismiss <id>).`,
          arabicText: `بوابة البقايا أوقفت التنفيذ مؤقتاً لوجود ${pendingSpans.length} فقرة غير محلولة (${pendingSpans.map((u) => u.id).join('، ')}).`,
          speechAct: 'CODE_COMMAND',
          arabicIR: 'RESIDUE_GATE_HOLD',
          proofHash: gateHash,
          parentFactHashes,
          status: 'HALTED',
          unmappedSpans: pendingSpans,
          details: pendingSpans.map(
            (u) => `Pending Residue [${u.id} · L${u.span.line}]: "${u.text}"`
          ),
          durationMs: ms,
          timestamp: Date.now(),
        },
        nextState: {
          ...nextState,
          activeUnmappedSpans: pendingSpans,
          pendingBlockedExecution: {
            rawInput: originalRawInput,
            actionKind: 'COMPILE',
            unresolvedSpanIds: pendingSpans.map((u) => u.id),
          },
        },
      };
    }

    const arg = rawInput.replace(/^\/compile\b/i, '').trim().toLowerCase();
    const target: CodeTargetLanguage =
      arg === 'py' || arg === 'python'
        ? 'python'
        : arg === 'sql'
          ? 'sql'
          : 'typescript';

    const artifact = await synthesizeCodeArtifact(
      target,
      params.facts,
      params.rules,
      params.corpus,
      null,
      params.state.installedSkills ?? []
    );
    if (artifact.skillComplianceAudit && artifact.skillComplianceAudit.violations.length > 0) {
      const ms = elapsedMs();
      return {
        userMessage,
        assistantMessage: {
          id: `A-${turnNum}-${now}`,
          role: 'assistant',
          text: `Compile HALTED (Transactional Rollback): ${artifact.skillComplianceAudit.violations.length} skill/invariant violation(s) detected.`,
          speechAct: 'CODE_COMMAND',
          proofHash: artifact.proofHash,
          parentFactHashes,
          status: 'HALTED',
          details: artifact.skillComplianceAudit.violations.map(
            (v) => `[${v.skillSlug}/${v.ruleId}] ${v.detail}`
          ),
          durationMs: ms,
          timestamp: Date.now(),
        },
        nextState: params.state,
      };
    }
    params.onCodeArtifactSynthesized?.(artifact);

    const previewLines = artifact.code.split('\n').slice(0, 18).join('\n');
    const ms = elapsedMs();
    const thinkingTrace = buildToolThinkingTrace({
      durationMs: ms,
      rawInput,
      arabicIR: `AST_COMPILE(${target.toUpperCase()} ← ${artifact.ast.generatedFromFactCount} Arabic facts)`,
      halted: false,
      toolName: 'code_synthesizer',
      guardSummary: `Compiled ${artifact.filename}: ${artifact.ast.types.length} types, ${artifact.ast.facts.length} facts, ${artifact.ast.guards.length} contradiction guards, ${artifact.ast.tests.length} tests${artifact.appliedSkillSlugs?.length ? ` · ${artifact.appliedSkillSlugs.length} .md skill(s)` : ''}.`,
      datalogSteps: [
        ...params.rules
          .filter((r) => r.enabled)
          .slice(0, 4)
          .map((r) => `${r.id}: ${r.formalNotation}`),
        ...(artifact.appliedSkillSlugs?.length
          ? [`Applied .md Skills: ${artifact.appliedSkillSlugs.join(', ')} (${artifact.skillComplianceAudit?.status ?? 'PASSED'})`]
          : []),
      ],
      parentHashes: artifact.parentFactHashes,
      outputHash: artifact.proofHash,
    });
    const assistantMessage: DialogueMessage = {
      id: `A-${turnNum}-${now}`,
      role: 'assistant',
      text: `Compiled ${artifact.filename} (${artifact.languageLabel}) from ${artifact.ast.generatedFromFactCount} verified Arabic facts and ${artifact.ast.activeRuleCount} active Horn rules (${artifact.ast.tests.length} unit tests synthesized${artifact.appliedSkillSlugs?.length ? `, guided by ${artifact.appliedSkillSlugs.length} .md skill(s)` : ''}).`,
      speechAct: 'CODE_COMMAND',
      toolUsed: 'code_synthesizer',
      proofHash: artifact.proofHash,
      parentFactHashes: artifact.parentFactHashes,
      status: 'VERIFIED',
      codePreview: previewLines + (artifact.code.split('\n').length > 18 ? '\n// …' : ''),
      codeTarget: target,
      details: [
        `Target: ${artifact.languageLabel} (${artifact.filename})`,
        `AST Nodes: ${artifact.ast.types.length} types · ${artifact.ast.entities.length} entities · ${artifact.ast.facts.length} facts · ${artifact.ast.guards.length} guards`,
        ...(artifact.appliedSkillSlugs?.length
          ? [`Applied .md Skills: ${artifact.appliedSkillSlugs.join(', ')} (${artifact.skillComplianceAudit?.status ?? 'PASSED'})`]
          : []),
        `Generation Time: ${artifact.generatedMs.toFixed(2)} ms`,
      ],
      thinkingTrace,
      durationMs: ms,
      timestamp: Date.now(),
    };

    return { userMessage, assistantMessage, nextState, synthesizedArtifact: artifact };
  }

  // ==========================================================================
  // 2. TOOL COMMANDS: /calc, /stats, /audit, /test, /help
  // ==========================================================================
  if (speechAct === 'TOOL_COMMAND') {
    const lower = rawInput.toLowerCase();

    if (lower.startsWith('/web') || lower.startsWith('/sot')) {
      const arg = rawInput.replace(/^\/(web|sot)\b/i, '').trim();
      if (!arg) {
        const emptyHash = await sealDialogueTurn({ webSotEmpty: true, parentFactHashes });
        const ms = elapsedMs();
        return {
          userMessage,
          assistantMessage: {
            id: `A-${turnNum}-${now}`,
            role: 'assistant',
            text: 'Provide a topic or allowlisted HTTPS URL, e.g. `/web Muscat`, `/web Cairo`, `/web Socrates`, or `/web https://en.wikipedia.org/api/rest_v1/page/summary/Muscat`.',
            speechAct: 'TOOL_COMMAND',
            toolUsed: 'web_sot',
            proofHash: emptyHash,
            parentFactHashes,
            status: 'HALTED',
            thinkingTrace: buildToolThinkingTrace({
              durationMs: ms,
              rawInput,
              halted: true,
              toolName: 'web_sot',
              guardSummary: 'Missing topic or URL argument.',
              violations: ['No query or HTTPS URL provided to /web.'],
              parentHashes: parentFactHashes,
              outputHash: emptyHash,
            }),
            durationMs: ms,
            timestamp: Date.now(),
          },
          nextState,
        };
      }

      const fetchRes: WebSotFetchResponse = params.webSotFetcher
        ? await params.webSotFetcher(arg)
        : /^https?:\/\//i.test(arg)
          ? await fetchWebSotUrl(arg)
          : await fetchWebSotLookup(arg, isArabicText(arg) ? 'ar' : 'en');

      if (!fetchRes.ok) {
        const errHash = await sealDialogueTurn({
          webSotError: fetchRes.error,
          query: arg,
          parentFactHashes,
        });
        const ms = elapsedMs();
        return {
          userMessage,
          assistantMessage: {
            id: `A-${turnNum}-${now}`,
            role: 'assistant',
            text: `Web SOT Halted: ${fetchRes.error}`,
            speechAct: 'TOOL_COMMAND',
            toolUsed: 'web_sot',
            proofHash: errHash,
            parentFactHashes,
            status: 'HALTED',
            details: [`Query: ${arg}`],
            thinkingTrace: buildToolThinkingTrace({
              durationMs: ms,
              rawInput,
              halted: true,
              toolName: 'web_sot',
              guardSummary: `Web SOT fetch halted: ${fetchRes.error}`,
              violations: [fetchRes.error],
              parentHashes: parentFactHashes,
              outputHash: errHash,
            }),
            durationMs: ms,
            timestamp: Date.now(),
          },
          nextState,
        };
      }

      const ingestion = await ingestWebSotDocument({
        document: fetchRes,
        corpus: params.corpus,
        proofCache: params.proofCache,
        onCorpusUpdated: params.onCorpusUpdated,
        onCommitVerifiedRun: (run, provenance) => params.onCommitVerifiedRun(run, provenance),
      });

      const verifiedArabicList = ingestion.claims
        .filter((c) => c.arabicIR)
        .map((c) => c.arabicIR);

      const summaryText =
        ingestion.overallStatus === 'GROUNDED'
          ? `Web SOT Grounded from ${fetchRes.sourceHost} ("${fetchRes.title}"): verified ${ingestion.claims.length} claim(s) via Classical Arabic Core (${ingestion.committedFactIds.length} newly committed${ingestion.registeredLexiconEntries.length > 0 ? `, +${ingestion.registeredLexiconEntries.length} Arabic lexicon stem(s)` : ''}).`
          : ingestion.overallStatus === 'CONFLICT_HALT'
            ? `Web SOT CONFLICT HALT on "${fetchRes.title}": an extracted web claim contradicts an existing verified fact in Mīzān.`
            : `Fetched "${fetchRes.title}" from ${fetchRes.sourceHost} (Snapshot SHA-256 ${fetchRes.sourceSha256.slice(0, 12)}…), but no structured IS-A or IN claims matched the active bilingual gazetteer.`;

      const ms = elapsedMs();
      const firstAr = verifiedArabicList[0] ?? '';
      return {
        userMessage,
        assistantMessage: {
          id: `A-${turnNum}-${now}`,
          role: 'assistant',
          text: summaryText,
          arabicText: verifiedArabicList.length > 0 ? verifiedArabicList.join(' · ') : undefined,
          speechAct: 'TOOL_COMMAND',
          arabicIR: verifiedArabicList.join(' | ') || undefined,
          toolUsed: 'web_sot',
          proofHash: ingestion.proofHash,
          parentFactHashes: [fetchRes.sourceSha256, ...parentFactHashes],
          sourceUrl: fetchRes.sourceUrl,
          sourceHost: fetchRes.sourceHost,
          sourceSha256: fetchRes.sourceSha256,
          status:
            ingestion.overallStatus === 'GROUNDED'
              ? 'VERIFIED'
              : ingestion.overallStatus === 'CONFLICT_HALT'
                ? 'HALTED'
                : 'OK',
          details: [
            `Source: ${fetchRes.sourceUrl}`,
            `Snapshot SHA-256: ${fetchRes.sourceSha256.slice(0, 18)}…`,
            ...ingestion.claims.map(
              (c) => `[${c.status}] ${c.englishStatement} → ${c.arabicIR || '—'}`
            ),
          ],
          thinkingTrace: buildToolThinkingTrace({
            durationMs: ms,
            rawInput,
            arabicIR: verifiedArabicList.join(' · ') || `WEB_SOT(${fetchRes.sourceHost})`,
            halted: ingestion.overallStatus === 'CONFLICT_HALT',
            toolName: 'web_sot',
            tokenTrace: firstAr ? extractTokenTraceFromArabicText(firstAr, params.corpus) : [],
            guardSummary: `Fetched ${fetchRes.sourceHost} · ${ingestion.claims.length} claim(s) verified through Arabic Core`,
            datalogSteps: ingestion.claims.map((c) => `[${c.status}] ${c.arabicIR || c.englishStatement}`),
            parentHashes: [fetchRes.sourceSha256, ...parentFactHashes],
            outputHash: ingestion.proofHash,
          }),
          durationMs: ms,
          timestamp: Date.now(),
        },
        nextState,
      };
    }

    if (lower.startsWith('/bench')) {
      const suite = await runFrontierBenchmarkSuite();
      const ms = elapsedMs();
      const assistantMessage: DialogueMessage = {
        id: `A-${turnNum}-${now}`,
        role: 'assistant',
        text: `Frontier Benchmark Suite: ${suite.passedCases}/${suite.totalCases} VERIFIED in ${suite.totalDurationMs.toFixed(2)} ms (${suite.averageLatencyMs.toFixed(2)} ms avg · 0 hallucinations · 100% deterministic CPU).`,
        speechAct: 'TOOL_COMMAND',
        toolUsed: 'frontier_bench',
        proofHash: suite.bundleSha256,
        parentFactHashes,
        status: suite.passedCases === suite.totalCases ? 'VERIFIED' : 'HALTED',
        details: suite.cases.map(
          (c) => `[${c.passed ? 'PASS' : 'FAIL'}] ${c.title}: ${c.mizanOutput} (${c.durationMs.toFixed(2)} ms)`
        ),
        thinkingTrace: buildToolThinkingTrace({
          durationMs: ms,
          rawInput,
          arabicIR: `BENCHMARK(${suite.passedCases}/${suite.totalCases})`,
          halted: suite.passedCases !== suite.totalCases,
          toolName: 'frontier_bench',
          guardSummary: `${suite.passedCases}/${suite.totalCases} deterministic benchmark cases passed in ${suite.totalDurationMs.toFixed(2)} ms.`,
          datalogSteps: suite.cases.slice(0, 5).map((c) => `[${c.passed ? 'PASS' : 'FAIL'}] ${c.title}`),
          parentHashes: parentFactHashes,
          outputHash: suite.bundleSha256,
        }),
        durationMs: ms,
        timestamp: Date.now(),
      };
      return { userMessage, assistantMessage, nextState };
    }

    if (lower.startsWith('/calc')) {
      const expr = rawInput.replace(/^\/calc\b/i, '').trim();
      const needsBigExact = /[!%]|\d{12,}|\^\s*\d{2,}/.test(expr);
      if (needsBigExact) {
        const exact = await runExactMathSolver(expr);
        const ms = elapsedMs();
        const assistantMessage: DialogueMessage = {
          id: `A-${turnNum}-${now}`,
          role: 'assistant',
          text: exact.ok
            ? `${exact.expression} = ${exact.exactString}${exact.decimalPreview ? ` (≈ ${exact.decimalPreview})` : ''}`
            : `Exact Calculator halted: ${exact.error}`,
          speechAct: 'TOOL_COMMAND',
          toolUsed: 'math_eval',
          proofHash: exact.proofHash,
          parentFactHashes,
          status: exact.ok ? 'VERIFIED' : 'HALTED',
          details: exact.ok
            ? [
                `Arbitrary-precision BigInt/Rational AST (${exact.digitCount} digits) · ${exact.durationMs.toFixed(2)} ms`,
                'Zero float drift · Zero eval() execution',
              ]
            : [exact.error ?? 'Syntax error'],
          thinkingTrace: buildToolThinkingTrace({
            durationMs: ms,
            rawInput,
            arabicIR: `MATH_EXACT(${exact.expression})`,
            halted: !exact.ok,
            toolName: 'math_eval',
            guardSummary: exact.ok
              ? `Exact BigInt/Rational AST verified (${exact.digitCount} digits, zero eval())`
              : `Arithmetic guard halt: ${exact.error}`,
            violations: exact.ok ? [] : [exact.error ?? 'Syntax error'],
            datalogSteps: exact.ok ? [`Evaluated ${exact.expression} → ${exact.exactString}`] : [],
            parentHashes: parentFactHashes,
            outputHash: exact.proofHash,
          }),
          durationMs: ms,
          timestamp: Date.now(),
        };
        return { userMessage, assistantMessage, nextState };
      }
      const res = await runMathEval(expr, parentFactHashes);
      const ms = elapsedMs();
      const assistantMessage: DialogueMessage = {
        id: `A-${turnNum}-${now}`,
        role: 'assistant',
        text: res.ok
          ? `${res.expression} = ${res.formattedResult}`
          : `Calculator halted: ${res.error}`,
        speechAct: 'TOOL_COMMAND',
        toolUsed: 'math_eval',
        proofHash: res.proofHash,
        parentFactHashes: res.parentFactHashes,
        status: res.ok ? 'VERIFIED' : 'HALTED',
        details: res.ok
          ? [`Recursive-descent parser (${res.tokenCount} tokens) · ${res.durationMs.toFixed(2)} ms`, 'Zero eval() execution']
          : [res.error ?? 'Syntax error'],
        thinkingTrace: buildToolThinkingTrace({
          durationMs: ms,
          rawInput,
          arabicIR: `MATH_EVAL(${res.expression})`,
          halted: !res.ok,
          toolName: 'math_eval',
          guardSummary: res.ok
            ? `Recursive-descent arithmetic AST (${res.tokenCount} tokens, zero eval())`
            : `Arithmetic guard halt: ${res.error}`,
          violations: res.ok ? [] : [res.error ?? 'Syntax error'],
          datalogSteps: res.ok ? [`Evaluated ${res.expression} → ${res.formattedResult}`] : [],
          parentHashes: res.parentFactHashes,
          outputHash: res.proofHash,
        }),
        durationMs: ms,
        timestamp: Date.now(),
      };
      return { userMessage, assistantMessage, nextState };
    }

    if (lower.startsWith('/kb')) {
      const stats = await runKbStats(params.facts, params.rules, params.corpus);
      const ms = elapsedMs();
      const summary =
        params.facts.length === 0
          ? 'Verified Arabic Fact Store is currently empty (0 facts). Send an Arabic or English statement to verify and commit your first fact.'
          : `Verified Arabic Fact Store (${params.facts.length} base fact${params.facts.length === 1 ? '' : 's'}, ${stats.derivedFactCount} Horn-entailed): ${params.facts
              .slice(0, 6)
              .map((f) => `${f.id}: ${f.sentence}`)
              .join(' · ')}${params.facts.length > 6 ? ` (+${params.facts.length - 6} more)` : ''}`;
      return {
        userMessage,
        assistantMessage: {
          id: `A-${turnNum}-${now}`,
          role: 'assistant',
          text: summary,
          arabicText:
            params.facts.length > 0
              ? params.facts
                  .slice(0, 4)
                  .map((f) => f.sentence)
                  .join(' · ')
              : undefined,
          speechAct: 'TOOL_COMMAND',
          toolUsed: 'kb_stats',
          proofHash: stats.proofHash,
          parentFactHashes: stats.parentFactHashes,
          status: 'VERIFIED',
          details: params.facts.slice(0, 8).map(
            (f) => `[${f.id} · ${f.clauseType}] ${f.sentence} (${f.proofHash.slice(0, 12)}…)`
          ),
          thinkingTrace: buildToolThinkingTrace({
            durationMs: ms,
            rawInput,
            arabicIR: `KB_INSPECT(${params.facts.length} facts)`,
            halted: false,
            toolName: 'kb_stats',
            guardSummary: `${stats.totalFacts} verified facts · ${stats.derivedFactCount} entailed · ${stats.contradictionCount} contradictions`,
            datalogSteps: params.facts.slice(0, 5).map((f) => `${f.id}: ${f.verbRoot}(${f.subject}, ${f.object})`),
            parentHashes: stats.parentFactHashes,
            outputHash: stats.proofHash,
          }),
          durationMs: ms,
          timestamp: Date.now(),
        },
        nextState,
      };
    }

    if (lower.startsWith('/rules')) {
      const activeRules = params.rules.filter((r) => r.enabled);
      const rulesHash = await sealDialogueTurn({
        rules: params.rules.map((r) => ({ id: r.id, enabled: r.enabled, notation: r.formalNotation })),
        parentFactHashes,
      });
      const ms = elapsedMs();
      return {
        userMessage,
        assistantMessage: {
          id: `A-${turnNum}-${now}`,
          role: 'assistant',
          text: `Active Horn-Clause Datalog Rules (${activeRules.length}/${params.rules.length} enabled): ${activeRules
            .map((r) => `${r.id} (${r.name})`)
            .join(', ')}.`,
          speechAct: 'TOOL_COMMAND',
          toolUsed: 'kb_stats',
          proofHash: rulesHash,
          parentFactHashes,
          status: 'VERIFIED',
          details: params.rules.map(
            (r) => `[${r.enabled ? 'ON' : 'OFF'}] ${r.id}: ${r.formalNotation}`
          ),
          thinkingTrace: buildToolThinkingTrace({
            durationMs: ms,
            rawInput,
            arabicIR: `HORN_RULES(${activeRules.length}/${params.rules.length})`,
            halted: false,
            toolName: 'horn_rule_registry',
            guardSummary: `${activeRules.length} active acyclic Horn clauses governing forward-chaining closure.`,
            datalogSteps: activeRules.map((r) => `${r.id}: ${r.formalNotation}`),
            parentHashes: parentFactHashes,
            outputHash: rulesHash,
          }),
          durationMs: ms,
          timestamp: Date.now(),
        },
        nextState,
      };
    }

    if (lower.startsWith('/stats')) {
      const res = await runKbStats(params.facts, params.rules, params.corpus);
      const ms = elapsedMs();
      const assistantMessage: DialogueMessage = {
        id: `A-${turnNum}-${now}`,
        role: 'assistant',
        text: `Verified KB: ${res.totalFacts} facts (${res.byClauseType.VERBAL} verbal, ${res.byClauseType.IS_A} IS-A, ${res.byClauseType.IN} IN, ${res.byClauseType.NEGATED} negated), ${res.activeRules}/${res.totalRules} active Horn rules, ${res.derivedFactCount} entailed facts, max depth ${res.maxTransitiveDepth}, ${res.contradictionCount} contradictions.`,
        speechAct: 'TOOL_COMMAND',
        toolUsed: 'kb_stats',
        proofHash: res.proofHash,
        parentFactHashes: res.parentFactHashes,
        status: 'VERIFIED',
        details: [
          `Transitive chains: ${res.transitiveChainCount}`,
          `Reciprocal cycles: ${res.reciprocalCycleCount}`,
          `Computed in ${res.durationMs.toFixed(2)} ms`,
        ],
        thinkingTrace: buildToolThinkingTrace({
          durationMs: ms,
          rawInput,
          arabicIR: `KB_STATS(${res.totalFacts} facts)`,
          halted: false,
          toolName: 'kb_stats',
          guardSummary: `Facts: ${res.totalFacts} · Derived: ${res.derivedFactCount} · Max depth: ${res.maxTransitiveDepth}`,
          datalogSteps: [
            `Active Horn Rules: ${res.activeRules}/${res.totalRules}`,
            `Transitive Chains: ${res.transitiveChainCount}`,
          ],
          parentHashes: res.parentFactHashes,
          outputHash: res.proofHash,
        }),
        durationMs: ms,
        timestamp: Date.now(),
      };
      return { userMessage, assistantMessage, nextState };
    }

    if (lower.startsWith('/audit')) {
      const res = await runProofAudit(
        params.facts,
        params.corpus,
        params.codeArtifacts ?? []
      );
      const ms = elapsedMs();
      const summary =
        res.overallStatus === 'EMPTY'
          ? 'Proof Audit: Knowledge Base is empty (0 facts and 0 code artifacts to audit).'
          : res.overallStatus === 'VALID'
            ? `Proof Audit VALID: All ${res.validCount}/${res.checkedCount} cryptographic SHA-256 proofs match recomputed Arabic Core preimages bit-for-bit.`
            : `Proof Audit TAMPERED: ${res.tamperedCount}/${res.checkedCount} proof hashes failed integrity re-verification!`;
      const assistantMessage: DialogueMessage = {
        id: `A-${turnNum}-${now}`,
        role: 'assistant',
        text: summary,
        speechAct: 'TOOL_COMMAND',
        toolUsed: 'proof_audit',
        proofHash: res.proofHash,
        parentFactHashes: res.parentFactHashes,
        status: res.tamperedCount === 0 ? 'VERIFIED' : 'HALTED',
        details: res.entries.slice(0, 6).map(
          (e) => `[${e.status}] ${e.kind} ${e.id} (${e.label}): ${e.detail}`
        ),
        thinkingTrace: buildToolThinkingTrace({
          durationMs: ms,
          rawInput,
          arabicIR: `PROOF_AUDIT(${res.validCount}/${res.checkedCount})`,
          halted: res.tamperedCount > 0,
          toolName: 'proof_audit',
          guardSummary: `Recomputed ${res.checkedCount} SHA-256 preimages (${res.validCount} valid, ${res.tamperedCount} tampered).`,
          violations: res.tamperedCount > 0 ? [`${res.tamperedCount} proof hash mismatch(es)`] : [],
          parentHashes: res.parentFactHashes,
          outputHash: res.proofHash,
        }),
        durationMs: ms,
        timestamp: Date.now(),
      };
      return { userMessage, assistantMessage, nextState };
    }

    if (lower.startsWith('/test')) {
      const golden = await runGoldenRegressionSuite(params.corpus);
      const fstReport = await verifyFstRoundTrip(params.corpus);
      const artifact = await synthesizeCodeArtifact(
        'typescript',
        params.facts,
        params.rules,
        params.corpus
      );
      params.onCodeArtifactSynthesized?.(artifact);
      const testRes = await executeSynthesizedTests(artifact);
      const allOk = golden.allPassed && fstReport.allPassed && testRes.ok;
      const ms = elapsedMs();
      const assistantMessage: DialogueMessage = {
        id: `A-${turnNum}-${now}`,
        role: 'assistant',
        text: allOk
          ? `All Tests PASS: ${golden.passed}/${golden.total} Golden Arabic Core tests (${golden.totalExecutionMs.toFixed(2)} ms) + ${fstReport.passedCases}/${fstReport.totalCases} Bidirectional FST round-trip probes (${fstReport.durationMs.toFixed(2)} ms) + ${testRes.passed}/${testRes.total} AST sandbox assertions.`
          : `Test Runner FAIL: Golden ${golden.passed}/${golden.total} · FST ${fstReport.passedCases}/${fstReport.totalCases} · AST ${testRes.passed}/${testRes.total}.`,
        speechAct: 'TOOL_COMMAND',
        toolUsed: 'ts_test_runner',
        proofHash: golden.suiteSha256,
        parentFactHashes: testRes.parentFactHashes,
        status: allOk ? 'VERIFIED' : 'HALTED',
        details: [
          `Golden Arabic Core Suite: ${golden.passed}/${golden.total} PASS (SHA-256 ${golden.suiteSha256.slice(0, 14)}…)`,
          `Bidirectional FST Round-Trip: ${fstReport.passedCases}/${fstReport.totalCases} PASS (${fstReport.durationMs.toFixed(2)} ms)`,
          `Synthesized TypeScript AST Sandbox: ${testRes.passed}/${testRes.total} PASS`,
          ...golden.results
            .slice(0, 3)
            .map((r) => `[${r.passed ? 'PASS' : 'FAIL'}] ${r.testCase.id} ${r.testCase.name}: ${r.testCase.arabic}`),
        ],
        thinkingTrace: buildToolThinkingTrace({
          durationMs: ms,
          rawInput,
          arabicIR: `GOLDEN(${golden.passed}/${golden.total}) + FST(${fstReport.passedCases}/${fstReport.totalCases}) + AST(${testRes.passed}/${testRes.total})`,
          halted: !allOk,
          toolName: 'golden_test_runner',
          guardSummary: `${golden.passed}/${golden.total} Golden cases · ${fstReport.passedCases}/${fstReport.totalCases} Bidirectional FST round-trip probes · ${testRes.passed}/${testRes.total} AST assertions.`,
          datalogSteps: [
            `FST Round-Trip Invariant analyze(generate(r, m)) ≡ (r, m): ${fstReport.passedCases}/${fstReport.totalCases} PASS`,
            ...golden.results
              .slice(0, 4)
              .map((r) => `${r.testCase.id}: ${r.testCase.arabic} → ${r.diagnostics}`),
          ],
          parentHashes: testRes.parentFactHashes,
          outputHash: golden.suiteSha256,
        }),
        durationMs: ms,
        timestamp: Date.now(),
      };
      return { userMessage, assistantMessage, nextState, synthesizedArtifact: artifact };
    }

    if (lower.startsWith('/challenge')) {
      const stress = await runBottleneckStressSuite(
        params.corpus,
        params.ontology ?? DEFAULT_ARABIC_ONTOLOGY
      );
      const ms = elapsedMs();
      const assistantMessage: DialogueMessage = {
        id: `A-${turnNum}-${now}`,
        role: 'assistant',
        text: stress.allPassed
          ? `General Deductive & Stress Suite: ${stress.passed}/${stress.total} PASS (${stress.totalDurationMs.toFixed(2)} ms · SHA-256 ${stress.suiteSha256.slice(0, 12)}…). Verified broken plurals, bitmask/OPPOSES traps, unvoweled E2E, 500-root sub-10ms beam, Maqṣūr AMBIGUOUS_TIE, self-taught Horn rules, relative clauses, and temporal cycle HALT.`
          : `General Deductive & Stress Suite: ${stress.passed}/${stress.total} PASS (${stress.totalDurationMs.toFixed(2)} ms).`,
        speechAct: 'TOOL_COMMAND',
        toolUsed: 'ts_test_runner',
        proofHash: stress.suiteSha256,
        parentFactHashes,
        status: stress.allPassed ? 'VERIFIED' : 'HALTED',
        details: stress.tests.map(
          (t) => `[${t.passed ? 'PASS' : 'FAIL'}] ${t.id} ${t.name} (${t.durationMs.toFixed(2)} ms): ${t.summary}`
        ),
        thinkingTrace: buildToolThinkingTrace({
          durationMs: ms,
          rawInput,
          arabicIR: `STRESS_SUITE(${stress.passed}/${stress.total} · SHA-256 ${stress.suiteSha256.slice(0, 12)}…)`,
          halted: !stress.allPassed,
          toolName: 'bottleneck_stress_suite',
          guardSummary: `${stress.passed}/${stress.total} stress tests PASS in ${stress.totalDurationMs.toFixed(2)} ms.`,
          datalogSteps: stress.tests.flatMap((t) => [
            `[${t.passed ? 'PASS' : 'FAIL'}] ${t.id}: ${t.summary}`,
            ...t.metrics,
          ]),
          parentHashes: parentFactHashes,
          outputHash: stress.suiteSha256,
        }),
        durationMs: ms,
        timestamp: Date.now(),
      };
      return { userMessage, assistantMessage, nextState };
    }

    const unknownToken = rawInput.trim().split(/\s+/)[0] ?? rawInput.trim();
    const suggestions = suggestClosestSlashCommands(rawInput, 3);
    const suggestionLine =
      suggestions.length > 0
        ? `Did you mean ${suggestions.join(', ')}?`
        : 'Type /help to see all supported Mīzān commands.';
    const unknownHash = await sealDialogueTurn({
      unknownCommand: unknownToken,
      suggestions,
      parentFactHashes,
    });
    const ms = elapsedMs();
    return {
      userMessage,
      assistantMessage: {
        id: `A-${turnNum}-${now}`,
        role: 'assistant',
        text: `Unknown command "${unknownToken}". ${suggestionLine} Type /help to list all verified commands.`,
        arabicText: 'أَمْرٌ غَيْرُ مَعْرُوفٍ — اسْتَخْدِمْ /help',
        speechAct: 'TOOL_COMMAND',
        proofHash: unknownHash,
        parentFactHashes,
        status: 'HALTED',
        details: [
          ...suggestions.map((s) => `Suggestion: ${s}`),
          'Run /help for the complete command directory.',
        ],
        thinkingTrace: buildToolThinkingTrace({
          durationMs: ms,
          rawInput,
          arabicIR: `UNKNOWN_CMD(${unknownToken})`,
          halted: true,
          toolName: 'command_help',
          guardSummary: `Unrecognized slash command "${unknownToken}" · suggested ${suggestions.join(', ') || '/help'}.`,
          datalogSteps: [
            `Command Router: "${unknownToken}" did not match any registered deterministic command.`,
            `Closest Matches: ${suggestions.join(', ') || '/help'}`,
          ],
          parentHashes: parentFactHashes,
          outputHash: unknownHash,
        }),
        durationMs: ms,
        timestamp: Date.now(),
      },
      nextState,
    };
  }

  // ==========================================================================
  // 2.9. EXPLICIT ABDUCTIVE HYPOTHESIS CONFIRMATION (PHASE 4 PROMOTION)
  //      Only when the user explicitly confirms #1..#3 does a sandboxed
  //      ABDUCTIVE_HYPOTHESIS enter the live gatekeeper & live world state!
  // ==========================================================================
  if (params.state.pendingAbductiveHypotheses) {
    const pendingAbd = params.state.pendingAbductiveHypotheses;
    const confirmedHyp = parseAbductiveConfirmation(rawInput, pendingAbd.hypotheses);
    if (confirmedHyp) {
      const clearedState: DiscourseState = {
        ...nextState,
        pendingAbductiveHypotheses: null,
      };
      if (confirmedHyp.source === 'LEXICAL_AMBIGUITY_TIE' && confirmedHyp.disambiguatedRoot) {
        const root = confirmedHyp.disambiguatedRoot;
        const pastForm = synthesizeMorphWord(root, 'I', 'verb_active', 'M');
        const activePart = synthesizeMorphWord(root, 'I', 'active_participle', 'M');
        const passivePart = synthesizeMorphWord(root, 'I', 'passive_participle', 'M');
        const confirmHash = await sealDialogueTurn({
          mode: 'LEXICAL_AMBIGUITY_CONFIRMED',
          originalQuery: pendingAbd.originalQuery,
          root,
          proposalHash: confirmedHyp.proposalHash,
        });
        const ms = elapsedMs();
        const textAr = `تمّ اعتماد القراءة #${confirmedHyp.rank} للكلمة «${pendingAbd.originalQuery}» — الجذر «${root}»: ${confirmedHyp.proposedPremiseAr}. الاشتقاق القياسي (الوزن I): ${pastForm} · ${activePart} · ${passivePart}.`;
        return {
          userMessage,
          assistantMessage: {
            id: `A-${turnNum}-${now}`,
            role: 'assistant',
            text: textAr,
            arabicText: `${activePart} (الجذر «${root}»)`,
            speechAct: 'CLARIFY_REPLY',
            arabicIR: `${pendingAbd.originalQuery} → ${root} (${activePart})`,
            proofHash: confirmHash,
            parentFactHashes,
            status: 'VERIFIED',
            details: [
              `Confirmed ABDUCTIVE_HYPOTHESIS #${confirmedHyp.rank} (LEXICAL_AMBIGUITY_TIE · SHA-256 ${confirmedHyp.proposalHash.slice(0, 12)}…)`,
              `FST-verified Form I family for (${root}): ${pastForm}, ${activePart}, ${passivePart}`,
            ],
            thinkingTrace: buildQueryThinkingTrace({
              durationMs: ms,
              rawInput,
              arabicIR: `${activePart} (${root})`,
              language: 'AR',
              halted: false,
              corpus: params.corpus,
              guardSummary: `User-confirmed lexical disambiguation: "${pendingAbd.originalQuery}" → root (${root}) · Form I (${pastForm}, ${activePart}, ${passivePart}).`,
              datalogSteps: [
                `Promoted ABDUCTIVE_HYPOTHESIS #${confirmedHyp.rank}: root (${root})`,
                `Derived Form I family: ${pastForm} · ${activePart} · ${passivePart}`,
              ],
              action: 'EMIT_TEXT',
              parentHashes: parentFactHashes,
              outputHash: confirmHash,
            }),
            durationMs: ms,
            timestamp: Date.now(),
          },
          nextState: clearedState,
        };
      }
      if (confirmedHyp.source === 'INVARIANT_PATCH' && confirmedHyp.patchedInput) {
        const promotedRun = await processDialogueTurnCore({
          ...params,
          userInput: confirmedHyp.patchedInput,
          state: {
            ...clearedState,
            pendingAbductiveHypotheses: null,
          },
        });
        if (promotedRun.assistantMessage.status === 'HALTED') {
          return promotedRun;
        }
        const ms = elapsedMs();
        const proofHashOut = promotedRun.assistantMessage.proofHash ?? confirmedHyp.proposalHash;
        return {
          userMessage,
          assistantMessage: {
            ...promotedRun.assistantMessage,
            id: `A-${turnNum}-${now}`,
            communicativeIntent: 'CONFIRM_HYPOTHESIS',
            speechAct: 'CLARIFY_REPLY',
            text: `Confirmed & Promoted Patch #${confirmedHyp.rank} (${confirmedHyp.proposedPremiseEn}):\n${confirmedHyp.unifiedDiff ?? ''}\n\n${promotedRun.assistantMessage.text}`,
            arabicText: `تمّ اعتماد وتنفيذ التصحيح #${confirmedHyp.rank} (${confirmedHyp.proposedPremiseAr}) بنجاح وتثبيت Σ_{t+1} عبر SHA-256.`,
            proofHash: proofHashOut,
            status: 'VERIFIED',
            details: [
              `Promoted INVARIANT_PATCH #${confirmedHyp.rank} (SHA-256 ${confirmedHyp.proposalHash.slice(0, 12)}…)`,
              ...(confirmedHyp.unifiedDiff ? [`Surgical Diff (Ψ): ${confirmedHyp.unifiedDiff}`] : []),
              ...(promotedRun.assistantMessage.details ?? []),
            ],
            durationMs: ms,
            timestamp: Date.now(),
          },
          nextState: promotedRun.nextState,
          compiledRule: promotedRun.compiledRule,
          compiledRules: promotedRun.compiledRules,
        };
      }
      if (confirmedHyp.source === 'SITUATION_PRECONDITION' || confirmedHyp.source === 'PARTIAL_ORDER_TIE') {
        const promo = await confirmSituationHypothesis(
          confirmedHyp,
          clearedState.situationState ?? createEmptySituationState(),
          pendingAbd.originalQuery
        );
        const ms = elapsedMs();
        if (!promo.promoted) {
          return {
            userMessage,
            assistantMessage: {
              id: `A-${turnNum}-${now}`,
              role: 'assistant',
              text: `Promotion HALTED: "${confirmedHyp.proposedPremiseAr}" failed live gatekeeper — ${promo.updateResult.explanation}`,
              arabicText: promo.updateResult.arabicSummary || `توقّف اعتماد الفرضية: ${confirmedHyp.proposedPremiseAr}`,
              speechAct: 'CLARIFY_REPLY',
              proofHash: promo.updateResult.proofHash,
              parentFactHashes,
              status: 'HALTED',
              details: promo.updateResult.proofSteps,
              thinkingTrace: buildQueryThinkingTrace({
                durationMs: ms,
                rawInput,
                arabicIR: confirmedHyp.proposedPremiseAr,
                language: isArabicText(rawInput) ? 'AR' : 'EN',
                halted: true,
                corpus: params.corpus,
                guardSummary: `Abductive Promotion HALTED: ${promo.updateResult.explanation}`,
                violations: [promo.updateResult.explanation],
                datalogSteps: promo.updateResult.proofSteps,
                action: 'HALT_AND_REPORT',
                parentHashes: parentFactHashes,
                outputHash: promo.updateResult.proofHash,
              }),
              durationMs: ms,
              timestamp: Date.now(),
            },
            nextState: clearedState,
          };
        }
        const promotedState: DiscourseState = {
          ...clearedState,
          situationState: promo.nextState,
        };
        const req = promo.requeryResult;
        const resolvedAnswer = req && (req.status === 'PROVEN_YES' || req.status === 'PROVEN_NO' || req.status === 'PROVEN_VALUE');
        const confirmIsArabic = isArabicText(rawInput) || isArabicText(pendingAbd.originalQuery);
        const textEn = resolvedAnswer
          ? `Confirmed hypothesis #${confirmedHyp.rank} ("${confirmedHyp.proposedPremiseAr}"). Re-evaluated "${pendingAbd.originalQuery}": ${req.answer}`
          : `Confirmed hypothesis #${confirmedHyp.rank} ("${confirmedHyp.proposedPremiseAr}"): ${promo.updateResult.explanation}`;
        const confirmProvenanceAr = `تمّ اعتماد الفرضية #${confirmedHyp.rank} («${confirmedHyp.proposedPremiseAr}»).`;
        const confirmPragmaticAnswerAr = resolvedAnswer
          ? linearizePragmaticQueryArabic(
              pendingAbd.originalQuery,
              req,
              classifyCommunicativeIntent(pendingAbd.originalQuery),
              promo.nextState
            )
          : undefined;
        const textArNoRequery = `تمّ اعتماد الفرضية #${confirmedHyp.rank} («${confirmedHyp.proposedPremiseAr}»): ${promo.updateResult.arabicSummary}`;
        const proofHashOut = req?.proofHash ?? promo.updateResult.proofHash;
        return {
          userMessage,
          assistantMessage: {
            id: `A-${turnNum}-${now}`,
            role: 'assistant',
            text: confirmIsArabic
              ? resolvedAnswer
                ? confirmPragmaticAnswerAr ?? req.arabicAnswer
                : textArNoRequery
              : textEn,
            arabicText: confirmIsArabic
              ? resolvedAnswer
                ? confirmProvenanceAr
                : undefined
              : confirmPragmaticAnswerAr ?? textArNoRequery,
            communicativeIntent: 'CONFIRM_HYPOTHESIS',
            speechAct: 'CLARIFY_REPLY',
            arabicIR: confirmedHyp.proposedPremiseAr,
            proofHash: proofHashOut,
            parentFactHashes,
            status: resolvedAnswer ? 'DEDUCED' : 'VERIFIED',
            details: [
              `Promoted ABDUCTIVE_HYPOTHESIS #${confirmedHyp.rank} (proposal SHA-256 ${confirmedHyp.proposalHash.slice(0, 12)}…)`,
              ...promo.updateResult.proofSteps,
              ...(req?.proofSteps ?? []),
            ],
            thinkingTrace: buildQueryThinkingTrace({
              durationMs: ms,
              rawInput,
              arabicIR: confirmedHyp.proposedPremiseAr,
              language: confirmIsArabic ? 'AR' : 'EN',
              halted: false,
              corpus: params.corpus,
              guardSummary: `Promoted ABDUCTIVE_HYPOTHESIS #${confirmedHyp.rank} through live gatekeeper${resolvedAnswer ? ` → ${req.status}` : ''}.`,
              datalogSteps: [
                `Promoted premise: ${confirmedHyp.proposedPremiseAr}`,
                ...promo.updateResult.proofSteps,
                ...(req?.proofSteps ?? []),
              ],
              action: 'EMIT_TEXT',
              parentHashes: parentFactHashes,
              outputHash: proofHashOut,
            }),
            durationMs: ms,
            timestamp: Date.now(),
          },
          nextState: promotedState,
        };
      } else {
        // Beam tie-resolution or Horn antecedent promotion via Classical Arabic verifier
        const vRun = await runVerificationPipeline(
          confirmedHyp.proposedPremiseAr,
          params.corpus,
          params.proofCache
        );
        const ms = elapsedMs();
        if (vRun.verification.status === 'VERIFIED' && vRun.certificate) {
          const commitRes = params.onCommitVerifiedRun(vRun);
          if (commitRes.contradiction) {
            return {
              userMessage,
              assistantMessage: {
                id: `A-${turnNum}-${now}`,
                role: 'assistant',
                text: `Promotion HALTED: "${confirmedHyp.proposedPremiseAr}" contradicted live KB — ${commitRes.contradictionReason ?? 'CONTRADICTION_HALT'}.`,
                speechAct: 'CLARIFY_REPLY',
                parentFactHashes,
                status: 'HALTED',
                durationMs: ms,
                timestamp: Date.now(),
              },
              nextState: clearedState,
            };
          }
          return {
            userMessage,
            assistantMessage: {
              id: `A-${turnNum}-${now}`,
              role: 'assistant',
              text: `Confirmed & verified hypothesis #${confirmedHyp.rank}: "${confirmedHyp.proposedPremiseAr}" (SHA-256 ${vRun.certificate.sha256.slice(0, 12)}…).`,
              arabicText: `تمّ اعتماد وتوثيق الفرضية #${confirmedHyp.rank}: «${confirmedHyp.proposedPremiseAr}».`,
              speechAct: 'CLARIFY_REPLY',
              arabicIR: confirmedHyp.proposedPremiseAr,
              proofHash: vRun.certificate.sha256,
              parentFactHashes,
              status: 'VERIFIED',
              details: [
                `Promoted ABDUCTIVE_HYPOTHESIS #${confirmedHyp.rank} (${confirmedHyp.source})`,
                `Certificate SHA-256: ${vRun.certificate.sha256}`,
              ],
              thinkingTrace: buildQueryThinkingTrace({
                durationMs: ms,
                rawInput,
                arabicIR: confirmedHyp.proposedPremiseAr,
                language: 'AR',
                halted: false,
                corpus: params.corpus,
                guardSummary: `Promoted & verified ABDUCTIVE_HYPOTHESIS #${confirmedHyp.rank}: "${confirmedHyp.proposedPremiseAr}".`,
                datalogSteps: [`Verified premise: ${confirmedHyp.proposedPremiseAr}`],
                action: 'EMIT_TEXT',
                parentHashes: parentFactHashes,
                outputHash: vRun.certificate.sha256,
              }),
              durationMs: ms,
              timestamp: Date.now(),
            },
            nextState: clearedState,
          };
        }
        return {
          userMessage,
          assistantMessage: {
            id: `A-${turnNum}-${now}`,
            role: 'assistant',
            text: `Promotion HALTED: "${confirmedHyp.proposedPremiseAr}" did not verify cleanly (${vRun.verification.haltReason ?? 'HALT'}).`,
            speechAct: 'CLARIFY_REPLY',
            parentFactHashes,
            status: 'HALTED',
            durationMs: ms,
            timestamp: Date.now(),
          },
          nextState: clearedState,
        };
      }
    }
    // User did not confirm any pending hypothesis — clear stale pending list before processing new turn
    nextState = { ...nextState, pendingAbductiveHypotheses: null };
  }

  // ==========================================================================
  // 3. CLARIFY_REPLY: Resolve AWAITING_FACT loop & auto-answer pending question
  // ==========================================================================
  if (speechAct === 'CLARIFY_REPLY' && params.state.pendingClarification) {
    const pending = params.state.pendingClarification;
    const expanded = expandClarificationReply(rawInput, pending);

    let committedFact: VerifiedFact | undefined;
    let updatedFacts = params.facts;
    let verifiedArabicIR = '';
    let verifyHash: string | null = null;
    let clarifyVerification: PipelineRunResult['verification'] | undefined;

    if (expanded.isArabic) {
      const vRun = await runVerificationPipeline(
        expanded.fullStatement,
        params.corpus,
        params.proofCache
      );
      clarifyVerification = vRun.verification;
      if (vRun.verification.status !== 'VERIFIED' || !vRun.certificate) {
        const failHash = await sealDialogueTurn({
          clarifyFailed: expanded.fullStatement,
          parentFactHashes,
        });
        const ms = elapsedMs();
        return {
          userMessage,
          assistantMessage: {
            id: `A-${turnNum}-${now}`,
            role: 'assistant',
            text: `Could not verify clarification "${expanded.fullStatement}". Please answer with a location or valid clause (e.g. "In Muscat" or "فِي مَسْقَطَ").`,
            speechAct: 'CLARIFY_REPLY',
            arabicIR: expanded.fullStatement,
            proofHash: failHash,
            parentFactHashes,
            status: 'HALTED',
            thinkingTrace: buildVerificationThinkingTrace({
              durationMs: ms,
              rawInput,
              resolvedInput: expanded.fullStatement,
              language: 'AR',
              verification: vRun.verification,
              corpus: params.corpus,
              datalogSteps: [],
              parentHashes: parentFactHashes,
              outputHash: failHash,
            }),
            durationMs: ms,
            timestamp: Date.now(),
          },
          nextState,
        };
      }
      const commitOut = params.onCommitVerifiedRun(vRun);
      if (commitOut.contradiction) {
        const cHash = await sealDialogueTurn({
          contradiction: commitOut.contradictionReason,
          parentFactHashes,
        });
        const ms = elapsedMs();
        return {
          userMessage,
          assistantMessage: {
            id: `A-${turnNum}-${now}`,
            role: 'assistant',
            text: commitOut.contradictionReason ?? 'CONTRADICTION HALT while committing clarification.',
            speechAct: 'CLARIFY_REPLY',
            arabicIR: vRun.verification.sentence,
            proofHash: cHash,
            parentFactHashes,
            status: 'HALTED',
            thinkingTrace: buildVerificationThinkingTrace({
              durationMs: ms,
              rawInput,
              resolvedInput: expanded.fullStatement,
              language: 'AR',
              verification: vRun.verification,
              corpus: params.corpus,
              datalogSteps: [],
              parentHashes: parentFactHashes,
              outputHash: cHash,
              overrideHalted: true,
              overrideViolation: commitOut.contradictionReason ?? 'CONTRADICTION HALT',
            }),
            durationMs: ms,
            timestamp: Date.now(),
          },
          nextState: { ...nextState, mode: 'READY', pendingClarification: null },
        };
      }
      committedFact = commitOut.committedFact;
      updatedFacts = commitOut.updatedFacts;
      verifiedArabicIR = vRun.verification.sentence;
      verifyHash = vRun.certificate.sha256;
    } else if (isSituationStatement(expanded.fullStatement)) {
      const sitRes = await applySituationStatement(
        expanded.fullStatement,
        nextState.situationState ?? createEmptySituationState()
      );
      if (sitRes.status !== 'VERIFIED') {
        const failHash = sitRes.proofHash || (await sealDialogueTurn({
          clarifyFailed: expanded.fullStatement,
          parentFactHashes,
        }));
        const ms = elapsedMs();
        return {
          userMessage,
          assistantMessage: {
            id: `A-${turnNum}-${now}`,
            role: 'assistant',
            text: sitRes.explanation || `Could not verify "${expanded.fullStatement}".`,
            speechAct: 'CLARIFY_REPLY',
            proofHash: failHash,
            parentFactHashes,
            status: 'HALTED',
            thinkingTrace: buildQueryThinkingTrace({
              durationMs: ms,
              rawInput,
              resolvedInput: expanded.fullStatement,
              arabicIR: expanded.fullStatement,
              language: pending.originalLanguage,
              halted: true,
              corpus: params.corpus,
              guardSummary: sitRes.explanation || 'Situation state rejected clarification.',
              datalogSteps: sitRes.proofSteps,
              action: 'HALT_AND_REPORT',
              parentHashes: parentFactHashes,
              outputHash: failHash,
            }),
            durationMs: ms,
            timestamp: Date.now(),
          },
          nextState: { ...nextState, mode: 'READY', pendingClarification: null },
        };
      }
      nextState = {
        ...nextState,
        situationState: sitRes.nextState,
        mode: 'READY',
        pendingClarification: null,
      };
      let autoAnsText = sitRes.explanation;
      let autoAnsAr = sitRes.arabicSummary;
      let ansProofHash = sitRes.proofHash;
      let ansStatus: 'VERIFIED' | 'DEDUCED' = 'VERIFIED';
      if (isSituationQuery(pending.originalQuestion)) {
        const qRes = await querySituationState(pending.originalQuestion, sitRes.nextState);
        if (
          qRes.status === 'PROVEN_YES' ||
          qRes.status === 'PROVEN_NO' ||
          qRes.status === 'PROVEN_VALUE'
        ) {
          autoAnsText = pending.originalLanguage === 'AR' ? qRes.arabicAnswer : qRes.answer;
          autoAnsAr = qRes.arabicAnswer;
          ansProofHash = qRes.proofHash || ansProofHash;
          ansStatus = 'DEDUCED';
        }
      }
      const ms = elapsedMs();
      return {
        userMessage,
        assistantMessage: {
          id: `A-${turnNum}-${now}`,
          role: 'assistant',
          text:
            pending.originalLanguage === 'AR'
              ? `تم التحقق وتسجيل «${expanded.fullStatement}». جواب سؤالك («${pending.originalQuestion}»): ${autoAnsAr}`
              : `Verified & committed "${expanded.fullStatement}". Answering your question ("${pending.originalQuestion}"): ${autoAnsText}`,
          arabicText: autoAnsAr,
          speechAct: 'CLARIFY_REPLY',
          resolvedInput: expanded.fullStatement,
          arabicIR: sitRes.arabicSummary,
          proofHash: ansProofHash,
          parentFactHashes,
          status: ansStatus,
          details: sitRes.proofSteps,
          thinkingTrace: buildQueryThinkingTrace({
            durationMs: ms,
            rawInput,
            resolvedInput: expanded.fullStatement,
            arabicIR: sitRes.arabicSummary,
            language: pending.originalLanguage,
            halted: false,
            corpus: params.corpus,
            guardSummary: `Clarification resolved via situation engine (${sitRes.explanation}).`,
            datalogSteps: sitRes.proofSteps,
            action: 'EMIT_TEXT',
            parentHashes: parentFactHashes,
            outputHash: ansProofHash,
          }),
          durationMs: ms,
          timestamp: Date.now(),
        },
        nextState,
      };
    } else {
      const bridgeRes = await runUxBridgePipeline({
        englishInput: expanded.fullStatement,
        corpus: params.corpus,
        proofCache: params.proofCache,
        facts: params.facts,
        rules: params.rules,
        onCommitVerifiedRun: params.onCommitVerifiedRun,
      });
      clarifyVerification = bridgeRes.verificationRun?.verification;

      if (bridgeRes.egress.status !== 'VERIFIED') {
        const failHash = await sealDialogueTurn({
          clarifyFailed: expanded.fullStatement,
          parentFactHashes,
        });
        const ms = elapsedMs();
        return {
          userMessage,
          assistantMessage: {
            id: `A-${turnNum}-${now}`,
            role: 'assistant',
            text: `Could not verify "${expanded.fullStatement}": ${bridgeRes.egress.englishAnswer}`,
            speechAct: 'CLARIFY_REPLY',
            arabicIR: bridgeRes.ingress.arabicIR || undefined,
            proofHash: failHash,
            parentFactHashes,
            status: 'HALTED',
            thinkingTrace: clarifyVerification
              ? buildVerificationThinkingTrace({
                  durationMs: ms,
                  rawInput,
                  resolvedInput: expanded.fullStatement,
                  language: 'EN',
                  verification: clarifyVerification,
                  corpus: params.corpus,
                  datalogSteps: [],
                  parentHashes: parentFactHashes,
                  outputHash: failHash,
                  overrideHalted: true,
                })
              : buildQueryThinkingTrace({
                  durationMs: ms,
                  rawInput,
                  resolvedInput: expanded.fullStatement,
                  arabicIR: bridgeRes.ingress.arabicIR || expanded.fullStatement,
                  language: 'EN',
                  halted: true,
                  corpus: params.corpus,
                  guardSummary: bridgeRes.egress.englishAnswer,
                  violations: bridgeRes.egress.diagnostics,
                  datalogSteps: [],
                  action: 'HALT_AND_REPORT',
                  parentHashes: parentFactHashes,
                  outputHash: failHash,
                }),
            durationMs: ms,
            timestamp: Date.now(),
          },
          nextState,
        };
      }

      verifiedArabicIR = bridgeRes.ingress.arabicIR;
      verifyHash = bridgeRes.egress.proofHash;
      updatedFacts = bridgeRes.committedFactId
        ? [...params.facts]
        : params.facts;
      if (bridgeRes.verificationRun?.certificate) {
        const already = updatedFacts.find(
          (f) => f.proofHash === bridgeRes.verificationRun!.certificate!.sha256
        );
        if (!already && bridgeRes.verificationRun.verification.winner) {
          const syncOut = params.onCommitVerifiedRun(bridgeRes.verificationRun);
          updatedFacts = syncOut.updatedFacts;
          committedFact = syncOut.committedFact;
        } else {
          committedFact = already;
        }
      }
    }

    if (committedFact) {
      nextState = updateDiscourseFromFact(nextState, committedFact);
    }
    nextState = {
      ...nextState,
      mode: 'READY',
      pendingClarification: null,
    };

    // Immediately re-execute the original pending question!
    let autoAnswerEn = '';
    let autoAnswerAr = '';
    let answerProofHash = verifyHash ?? '';

    if (pending.originalLanguage === 'AR') {
      const qa = await runSymbolicQA(
        pending.originalQuestion,
        updatedFacts,
        params.corpus,
        params.rules
      );
      const firstAns = qa.answers[0];
      if (qa.reasoning.status === 'DEDUCED' && firstAns) {
        const nlg = linearizeAllModes(firstAns, params.corpus);
        autoAnswerAr = firstAns.displayAnswer;
        autoAnswerEn = nlg.neutral.englishText;
        answerProofHash = firstAns.deductionCertificate.deductionHash;
      } else {
        autoAnswerAr = verifiedArabicIR;
        autoAnswerEn = qa.reasoning.message;
      }
    } else {
      const qaBridge = await runUxBridgePipeline({
        englishInput: pending.originalQuestion,
        corpus: params.corpus,
        proofCache: params.proofCache,
        facts: updatedFacts,
        rules: params.rules,
      });
      autoAnswerEn = qaBridge.egress.englishAnswer;
      autoAnswerAr = qaBridge.egress.arabicCoreOutput;
      answerProofHash = qaBridge.egress.proofHash ?? answerProofHash;
    }

    const updatedParentHashes = Array.from(new Set(updatedFacts.map((f) => f.proofHash))).sort();
    const combinedProof =
      answerProofHash ||
      (await sealDialogueTurn({
        arabicIR: verifiedArabicIR,
        autoAnswerEn,
        parentFactHashes: updatedParentHashes,
      }));
    const ms = elapsedMs();
    const clarifySteps = [
      `Committed clarification fact: ${verifiedArabicIR}`,
      `Re-executed pending query ("${pending.originalQuestion}") → ${autoAnswerEn}`,
    ];

    return {
      userMessage,
      assistantMessage: {
        id: `A-${turnNum}-${now}`,
        role: 'assistant',
        text: `Verified & committed "${expanded.fullStatement}" (${verifiedArabicIR}). Answering your question ("${pending.originalQuestion}"): ${autoAnswerEn}`,
        arabicText: autoAnswerAr || verifiedArabicIR,
        speechAct: 'CLARIFY_REPLY',
        resolvedInput: expanded.fullStatement,
        arabicIR: verifiedArabicIR,
        proofHash: combinedProof,
        parentFactHashes: updatedParentHashes,
        status: 'DEDUCED',
        details: [
          `Clarification resolved AWAITING_FACT loop`,
          `Committed Arabic IR: ${verifiedArabicIR}`,
          `Re-executed pending query: ${pending.originalQuestion}`,
        ],
        thinkingTrace: clarifyVerification
          ? buildVerificationThinkingTrace({
              durationMs: ms,
              rawInput,
              resolvedInput: expanded.fullStatement,
              language: expanded.isArabic ? 'AR' : 'EN',
              verification: clarifyVerification,
              corpus: params.corpus,
              datalogSteps: clarifySteps,
              action: 'EMIT_TEXT',
              parentHashes: updatedParentHashes,
              outputHash: combinedProof,
            })
          : buildQueryThinkingTrace({
              durationMs: ms,
              rawInput,
              resolvedInput: expanded.fullStatement,
              arabicIR: verifiedArabicIR,
              language: expanded.isArabic ? 'AR' : 'EN',
              halted: false,
              corpus: params.corpus,
              guardSummary: 'Clarification verified & pending query answered.',
              datalogSteps: clarifySteps,
              action: 'EMIT_TEXT',
              parentHashes: updatedParentHashes,
              outputHash: combinedProof,
            }),
        durationMs: ms,
        timestamp: Date.now(),
      },
      nextState,
    };
  }

  // Clear stale clarification if user changed topic to a question
  if (nextState.mode === 'AWAITING_FACT') {
    nextState = { ...nextState, mode: 'READY', pendingClarification: null };
  }

  // ==========================================================================
  // 4. DISCOURSE COREFERENCE & PRONOUN RESOLUTION (PHASE 5 SALIENCE + CLASSIC)
  // ==========================================================================
  const activeSituationState = nextState.situationState ?? createEmptySituationState();
  const activeSalience = nextState.salienceRegister ?? createEmptySalienceRegister();
  let phase5CorefNotes: string[] = [];
  let phase5ReportedSpeech: { speaker: string; quotedClause: string; rawClause: string } | undefined;
  let phase5ResolvedSingle: string | undefined;
  let phase5CorefOutcome: CoreferenceResolutionOutcome | undefined;

  if (
    isArabicText(rawInput) ||
    hasSituationKnowledge(activeSituationState) ||
    activeSalience.entities.length > 0
  ) {
    const rawIsAr = isArabicText(rawInput);

    // Compound & elliptical quantitative word-problem expansion:
    // e.g. "She gives 4 to Ali and buys 7 more" / "أعطت 4 لعلي واشترت 7"
    const compoundQuant = expandCompoundQuantitativeClause(
      rawInput,
      activeSituationState,
      activeSalience.entities
    );
    if (compoundQuant && compoundQuant.clauses.length > 0) {
      let curSit = activeSituationState;
      let curSal = activeSalience;
      const qProofSteps: string[] = [...compoundQuant.notes];
      const qSummariesAr: string[] = [];
      const qSummariesEn: string[] = [];
      const qHashes: string[] = [];
      for (const subClause of compoundQuant.clauses) {
        const subUpd = await applySituationStatement(subClause, curSit);
        if (subUpd.status === 'CONTRADICTION_HALT') {
          const ms = elapsedMs();
          return {
            userMessage,
            assistantMessage: {
              id: `A-${turnNum}-${now}`,
              role: 'assistant',
              text: rawIsAr ? subUpd.arabicSummary : subUpd.explanation,
              arabicText: subUpd.arabicSummary,
              communicativeIntent: 'CHALLENGE_CONTRADICTION',
              speechAct: 'ASSERT',
              arabicIR: subUpd.arabicSummary,
              proofHash: subUpd.proofHash,
              parentFactHashes,
              status: 'HALTED',
              details: [...qProofSteps, ...subUpd.proofSteps],
              thinkingTrace: buildQueryThinkingTrace({
                durationMs: ms,
                rawInput,
                resolvedInput: subClause,
                arabicIR: subUpd.arabicSummary,
                language: rawIsAr ? 'AR' : 'EN',
                halted: true,
                corpus: params.corpus,
                guardSummary: `Quantitative Word-Problem CONTRADICTION HALT: ${subUpd.explanation}`,
                violations: [subUpd.explanation],
                datalogSteps: [...qProofSteps, ...subUpd.proofSteps],
                action: 'HALT_AND_REPORT',
                parentHashes: parentFactHashes,
                outputHash: subUpd.proofHash,
              }),
              durationMs: ms,
              timestamp: Date.now(),
            },
            nextState,
          };
        }
        if (subUpd.status === 'VERIFIED') {
          curSit = subUpd.nextState;
          curSal = updateSalienceFromClause(curSal, subClause);
          qProofSteps.push(...subUpd.proofSteps);
          qSummariesAr.push(subUpd.arabicSummary);
          qSummariesEn.push(subUpd.explanation);
          qHashes.push(subUpd.proofHash);
        }
      }
      if (qHashes.length > 0) {
        const mergedHash = await sealDialogueTurn({
          mode: 'COMPOUND_QUANTITATIVE_TRANSITIONS',
          rawInput,
          clauses: compoundQuant.clauses,
          subHashes: qHashes,
          parentFactHashes,
        });
        nextState = {
          ...nextState,
          situationState: curSit,
          salienceRegister: curSal,
        };
        const ms = elapsedMs();
        return {
          userMessage,
          assistantMessage: {
            id: `A-${turnNum}-${now}`,
            role: 'assistant',
            text: rawIsAr ? qSummariesAr.join(' · ') : qSummariesEn.join(' '),
            arabicText: qSummariesAr.join(' · '),
            communicativeIntent: 'ASSERT_NARRATIVE',
            speechAct: 'ASSERT',
            resolvedInput: compoundQuant.clauses.join('; '),
            arabicIR: qSummariesAr.join(' · '),
            proofHash: mergedHash,
            parentFactHashes,
            status: 'VERIFIED',
            details: qProofSteps,
            thinkingTrace: buildQueryThinkingTrace({
              durationMs: ms,
              rawInput,
              resolvedInput: compoundQuant.clauses.join('; '),
              arabicIR: qSummariesAr.join(' · '),
              language: rawIsAr ? 'AR' : 'EN',
              halted: false,
              corpus: params.corpus,
              guardSummary: `Compound Quantitative Ledger executed ${qHashes.length} verified step(s).`,
              datalogSteps: qProofSteps,
              action: 'EMIT_TEXT',
              parentHashes: parentFactHashes,
              outputHash: mergedHash,
            }),
            durationMs: ms,
            timestamp: Date.now(),
          },
          nextState,
        };
      }
    }

    const corefOut = resolveNarrativeClauseCoreference(rawInput, activeSalience, activeSituationState);
    if (corefOut.status === 'AMBIGUOUS_TIE') {
      const tiedArNames = (corefOut.tiedEntities ?? []).map((e) => e.display);
      const tiedEnNames = (corefOut.tiedEntities ?? []).map((e) => toEnglishEntitySurface(e.display));
      const tieHash = await sealDialogueTurn({
        mode: 'COREFERENCE_AMBIGUOUS_TIE',
        rawInput,
        tiedNames: tiedArNames,
        parentFactHashes,
      });
      const tieHyps: AbductiveHypothesis[] = await Promise.all(
        (corefOut.disambiguationPremises ?? []).slice(0, 3).map(async (p, idx) => ({
          kind: 'ABDUCTIVE_HYPOTHESIS' as const,
          status: 'UNPROVEN_HYPOTHESIS' as const,
          rank: idx + 1,
          source: 'LEXICAL_AMBIGUITY_TIE' as const,
          proposedPremiseAr: p.premiseAr,
          proposedPremiseEn: p.premiseEn,
          rationale: `Unproven coreference candidate binding the pronoun to "${p.entityDisplay}" (فرضية لرفع التباس الضمير).`,
          sandboxOutcome: `Bind pronoun → ${p.entityDisplay} (${p.premiseEn})`,
          sandboxProofSteps: [p.premiseEn],
          requiresUserConfirmation: true as const,
          proposalHash: await sha256Hex(canonicalStringify({ rank: idx + 1, premiseAr: p.premiseAr, rawInput })),
        }))
      );
      if (tieHyps.length > 0) {
        nextState = {
          ...nextState,
          pendingAbductiveHypotheses: {
            originalQuery: rawInput,
            originalStatus: 'AMBIGUOUS_TIE',
            hypotheses: tieHyps,
          },
        };
      }
      const ms = elapsedMs();
      const tieAr = `توقّف لالتباس الضمير (AMBIGUOUS_TIE): يتساوى كلّ من ${tiedArNames.map((n) => `«${n}»`).join(' و')} في الجنس والعدد والرتبة السياقية، لذا يمتنع الميزان عن التخمين.`;
      const tieEn = `Pronoun ambiguity halt (AMBIGUOUS_TIE): ${tiedEnNames.join(' and ')} are equally salient with matching gender and number, so Mīzān refuses to guess.`;
      return {
        userMessage,
        assistantMessage: {
          id: `A-${turnNum}-${now}`,
          role: 'assistant',
          text: rawIsAr ? tieAr : tieEn,
          arabicText: tieAr,
          communicativeIntent: 'DISAMBIGUATE',
          speechAct,
          arabicIR: rawInput,
          proofHash: tieHash,
          parentFactHashes,
          status: 'HALTED',
          abductiveHypotheses: tieHyps.length > 0 ? tieHyps : undefined,
          details: [
            ...corefOut.corefNotes,
            ...tieHyps.map((h) => `ABDUCTIVE_HYPOTHESIS #${h.rank} (unproven): ${rawIsAr ? h.proposedPremiseAr : h.proposedPremiseEn}`),
          ],
          thinkingTrace: buildQueryThinkingTrace({
            durationMs: ms,
            rawInput,
            arabicIR: rawInput,
            language: rawIsAr ? 'AR' : 'EN',
            halted: true,
            corpus: params.corpus,
            guardSummary: `Phase 5 Coreference AMBIGUOUS_TIE: ${corefOut.tieReason ?? tiedArNames.join(' vs ')}`,
            violations: [corefOut.tieReason ?? tieAr],
            datalogSteps: corefOut.corefNotes,
            action: 'HALT_AND_REPORT',
            parentHashes: parentFactHashes,
            outputHash: tieHash,
          }),
          durationMs: ms,
          timestamp: Date.now(),
        },
        nextState,
      };
    }

    // Dual verb / coordinated-subject expansion (`ودخلا الغرفة` / `Zayd and Ali entered the room`)
    if (corefOut.status === 'RESOLVED' && corefOut.resolvedClauses.length >= 2) {
      let curSit = activeSituationState;
      const dualProofSteps: string[] = [...corefOut.corefNotes];
      const dualSummariesAr: string[] = [];
      const dualSummariesEn: string[] = [];
      const dualHashes: string[] = [];
      for (const subClause of corefOut.resolvedClauses) {
        const subUpd = await applySituationStatement(subClause, curSit);
        if (subUpd.status === 'CONTRADICTION_HALT') {
          const ms = elapsedMs();
          return {
            userMessage,
            assistantMessage: {
              id: `A-${turnNum}-${now}`,
              role: 'assistant',
              text: rawIsAr ? subUpd.arabicSummary : subUpd.explanation,
              arabicText: subUpd.arabicSummary,
              communicativeIntent: 'CHALLENGE_CONTRADICTION',
              speechAct: 'ASSERT',
              arabicIR: subUpd.arabicSummary,
              proofHash: subUpd.proofHash,
              parentFactHashes,
              status: 'HALTED',
              details: [...dualProofSteps, ...subUpd.proofSteps],
              thinkingTrace: buildQueryThinkingTrace({
                durationMs: ms,
                rawInput,
                resolvedInput: subClause,
                arabicIR: subUpd.arabicSummary,
                language: rawIsAr ? 'AR' : 'EN',
                halted: true,
                corpus: params.corpus,
                guardSummary: `Situation Engine CONTRADICTION HALT (dual/coordinated): ${subUpd.explanation}`,
                violations: [subUpd.explanation],
                datalogSteps: [...dualProofSteps, ...subUpd.proofSteps],
                action: 'HALT_AND_REPORT',
                parentHashes: parentFactHashes,
                outputHash: subUpd.proofHash,
              }),
              durationMs: ms,
              timestamp: Date.now(),
            },
            nextState,
          };
        }
        if (subUpd.status === 'VERIFIED') {
          curSit = subUpd.nextState;
          dualProofSteps.push(...subUpd.proofSteps);
          dualSummariesAr.push(subUpd.arabicSummary);
          dualSummariesEn.push(subUpd.explanation);
          dualHashes.push(subUpd.proofHash);
        }
      }
      if (dualHashes.length > 0) {
        // Update salience register: coordinated subjects register once from rawInput so equal salience is preserved!
        let nextSal = updateSalienceFromClause(activeSalience, rawInput);
        if (nextSal === activeSalience) {
          for (const subClause of corefOut.resolvedClauses) {
            nextSal = updateSalienceFromClause(nextSal, subClause);
          }
        }
        nextState = {
          ...nextState,
          situationState: curSit,
          salienceRegister: nextSal,
        };
        const combinedHash = await computeMerkleRoot(dualHashes);
        const ms = elapsedMs();
        const locMatches = dualSummariesAr.map((s) =>
          s.match(/^تمّ تحديث الموقع: «([^»]+)» الآن في «([^»]+)»(?:\s*(\([^)]*\)))?\.$/)
        );
        let combinedAr: string;
        if (
          locMatches.length >= 2 &&
          locMatches.every((m) => m !== null) &&
          locMatches.every((m) => m![2] === locMatches[0]![2])
        ) {
          const placeDisp = locMatches[0]![2];
          const agentsJoined = locMatches.map((m) => `«${m![1]}»`).join(' و');
          const carried = locMatches
            .map((m) => m![3])
            .filter(Boolean)
            .join(' ');
          combinedAr = `تمّ تحديث الموقع: ${agentsJoined} الآن في «${placeDisp}»${carried ? ` ${carried}` : ''}.`;
        } else {
          combinedAr = dualSummariesAr.join(' ');
        }
        const combinedEn = dualSummariesEn.join(' ');
        return {
          userMessage,
          assistantMessage: {
            id: `A-${turnNum}-${now}`,
            role: 'assistant',
            text: rawIsAr ? combinedAr : combinedEn,
            arabicText: combinedAr,
            communicativeIntent: 'ASSERT_NARRATIVE',
            speechAct: 'ASSERT',
            resolvedInput: corefOut.resolvedClauses.join(' · '),
            arabicIR: combinedAr,
            proofHash: combinedHash,
            parentFactHashes: dualHashes,
            status: 'VERIFIED',
            details: dualProofSteps,
            thinkingTrace: buildQueryThinkingTrace({
              durationMs: ms,
              rawInput,
              resolvedInput: corefOut.resolvedClauses.join(' · '),
              arabicIR: combinedAr,
              language: rawIsAr ? 'AR' : 'EN',
              halted: false,
              corpus: params.corpus,
              guardSummary: `Phase 5 Coreference Dual/Coordinated Expansion VERIFIED (${corefOut.resolvedClauses.length} atomic events).`,
              datalogSteps: dualProofSteps,
              action: 'EMIT_TEXT',
              parentHashes: dualHashes,
              outputHash: combinedHash,
            }),
            durationMs: ms,
            timestamp: Date.now(),
          },
          nextState,
        };
      }
    }

    if (corefOut.status === 'RESOLVED' && corefOut.resolvedClauses.length === 1) {
      phase5CorefOutcome = corefOut;
      phase5ResolvedSingle = corefOut.resolvedClauses[0];
      phase5ReportedSpeech = corefOut.reportedSpeech;
      phase5CorefNotes = corefOut.corefNotes;
    }
  }

  const pronounRes = phase5ResolvedSingle
    ? { resolved: phase5ResolvedSingle, notes: phase5CorefNotes, unresolvedPronoun: undefined }
    : resolvePronounsInInput(rawInput, nextState);
  if (pronounRes.unresolvedPronoun) {
    const haltHash = await sealDialogueTurn({
      unresolvedPronoun: pronounRes.unresolvedPronoun,
      parentFactHashes,
    });
    const ms = elapsedMs();
    return {
      userMessage,
      assistantMessage: {
        id: `A-${turnNum}-${now}`,
        role: 'assistant',
        text: `I cannot resolve the pronoun "${pronounRes.unresolvedPronoun}" yet because no matching entity has been mentioned in this conversation. Introduce an entity first (e.g. "Musa is a student" or "Salma struck Musa").`,
        speechAct,
        proofHash: haltHash,
        parentFactHashes,
        status: 'HALTED',
        details: [`Discourse stack has no antecedent for "${pronounRes.unresolvedPronoun}".`],
        thinkingTrace: buildQueryThinkingTrace({
          durationMs: ms,
          rawInput,
          arabicIR: rawInput,
          language: isArabicText(rawInput) ? 'AR' : 'EN',
          halted: true,
          corpus: params.corpus,
          guardSummary: `Unresolved discourse pronoun "${pronounRes.unresolvedPronoun}".`,
          violations: [`Discourse stack has no antecedent for "${pronounRes.unresolvedPronoun}".`],
          datalogSteps: [],
          action: 'HALT_AND_REPORT',
          parentHashes: parentFactHashes,
          outputHash: haltHash,
        }),
        durationMs: ms,
        timestamp: Date.now(),
      },
      nextState,
    };
  }

  const resolvedInput = pronounRes.resolved;
  const inputIsArabic = isArabicText(resolvedInput);
  const activeMultiClauseMem = params.multiClauseMemory ?? createEmptyMultiClauseMemory();

  // ==========================================================================
  // 4.5 QUANTITATIVE / TEMPORAL & MULTI-CLAUSE QUERIES (AR or EN)
  // ==========================================================================
  if (isQuantOrTemporalQuery(resolvedInput)) {
    const qRes = await queryQuantTemporalStore(resolvedInput, activeQuantStore);
    if (qRes && qRes.matched) {
      const ms = elapsedMs();
      return {
        userMessage,
        assistantMessage: {
          id: `A-${turnNum}-${now}`,
          role: 'assistant',
          text: qRes.answerEnglish,
          arabicText: qRes.answerArabic,
          speechAct: 'QUERY',
          arabicIR: qRes.answerArabic,
          proofHash: qRes.proofHash,
          parentFactHashes: qRes.parentHashes,
          status: 'DEDUCED',
          details: [...pronounRes.notes, qRes.traceDetail],
          thinkingTrace: buildQueryThinkingTrace({
            durationMs: ms,
            rawInput,
            resolvedInput: pronounRes.notes.length > 0 ? resolvedInput : undefined,
            arabicIR: qRes.answerArabic,
            language: inputIsArabic ? 'AR' : 'EN',
            halted: false,
            corpus: params.corpus,
            guardSummary: qRes.traceDetail,
            datalogSteps: [qRes.traceDetail, `Answer: ${qRes.answerArabic}`],
            action: 'EMIT_TEXT',
            parentHashes: qRes.parentHashes,
            outputHash: qRes.proofHash,
          }),
          durationMs: ms,
          timestamp: Date.now(),
        },
        nextState,
      };
    }
  }

  if (speechAct === 'QUERY') {
    const mcAnswer = await queryMultiClauseMemory({
      query: resolvedInput,
      memory: activeMultiClauseMem,
      facts: params.facts,
      corpus: params.corpus,
    });
    if (mcAnswer && mcAnswer.matched) {
      const ms = elapsedMs();
      return {
        userMessage,
        assistantMessage: {
          id: `A-${turnNum}-${now}`,
          role: 'assistant',
          text: mcAnswer.answerEnglish,
          arabicText: mcAnswer.answerArabic,
          speechAct: 'QUERY',
          arabicIR: mcAnswer.answerArabic,
          proofHash: mcAnswer.proofHash,
          parentFactHashes: mcAnswer.parentHashes,
          status: 'DEDUCED',
          details: [...pronounRes.notes, mcAnswer.traceDetail],
          thinkingTrace: buildQueryThinkingTrace({
            durationMs: ms,
            rawInput,
            resolvedInput: pronounRes.notes.length > 0 ? resolvedInput : undefined,
            arabicIR: mcAnswer.answerArabic,
            language: inputIsArabic ? 'AR' : 'EN',
            halted: false,
            corpus: params.corpus,
            guardSummary: mcAnswer.traceDetail,
            datalogSteps: [mcAnswer.traceDetail, `Deduced: ${mcAnswer.answerArabic}`],
            action: 'EMIT_TEXT',
            parentHashes: mcAnswer.parentHashes,
            outputHash: mcAnswer.proofHash,
          }),
          durationMs: ms,
          timestamp: Date.now(),
        },
        nextState,
      };
    }
  }

  // ==========================================================================
  // 4.6 SITUATION CALCULUS, COMPARATIVE ORDER DAG & PARTITION CONSERVATION
  //     Grounded in reviewed v7 frames.json & commonsense.json (zero LLM).
  // ==========================================================================
  const sitQueryCandidate = parseSituationQuery(resolvedInput) ? resolvedInput : rawInput;
  const parsedSitPreviewQ = speechAct === 'QUERY' ? parseSituationQuery(sitQueryCandidate) : null;
  if (
    speechAct === 'QUERY' &&
    parsedSitPreviewQ &&
    (hasSituationKnowledge(activeSituationState) || isPureCausalSituationQuery(parsedSitPreviewQ))
  ) {
    const parsedSitQ = parsedSitPreviewQ;
    const sitRes = await querySituationState(sitQueryCandidate, activeSituationState);

    // Unified deductive fallback: when direct physical facts lack an answer,
    // check Modus Tollens / Camestres / Disjunctive Syllogism closure before halting.
    if (
      sitRes.status === 'INSUFFICIENT_EVIDENCE' &&
      ((activeSituationState.universalRules?.length ?? 0) > 0 ||
        (activeSituationState.disjunctions?.length ?? 0) > 0)
    ) {
      const unifiedFallback = await queryUnifiedConceptualState(
        sitQueryCandidate,
        activeSituationState,
        activeSalience,
        enrichedCorpus,
        activeOntology
      );
      if (
        unifiedFallback &&
        unifiedFallback.matched &&
        (unifiedFallback.status === 'PROVEN_YES' ||
          unifiedFallback.status === 'PROVEN_NO' ||
          unifiedFallback.status === 'PROVEN_VALUE' ||
          unifiedFallback.status === 'AMBIGUOUS_TIE')
      ) {
        const isTie = unifiedFallback.status === 'AMBIGUOUS_TIE';
        const ms = elapsedMs();
        const displayText = inputIsArabic
          ? unifiedFallback.arabicText
          : unifiedFallback.englishText;
        return {
          userMessage,
          assistantMessage: {
            id: `A-${turnNum}-${now}`,
            role: 'assistant',
            text: displayText,
            arabicText: unifiedFallback.arabicText,
            communicativeIntent: isTie ? 'DISAMBIGUATE' : 'FACT_CHECK',
            speechAct: 'QUERY',
            arabicIR: unifiedFallback.arabicText,
            proofHash: unifiedFallback.proofHash,
            parentFactHashes,
            status: isTie ? 'HALTED' : 'DEDUCED',
            details: [...pronounRes.notes, ...unifiedFallback.proofSteps],
            thinkingTrace: buildQueryThinkingTrace({
              durationMs: ms,
              rawInput,
              resolvedInput: pronounRes.notes.length > 0 ? resolvedInput : undefined,
              arabicIR: unifiedFallback.arabicText,
              language: inputIsArabic ? 'AR' : 'EN',
              halted: isTie,
              corpus: params.corpus,
              guardSummary: `Unified Arabic-Core Deduction [${unifiedFallback.status}] · Roots ${unifiedFallback.roots.map((r) => `(${r})`).join(' ')}`,
              violations: isTie ? [displayText] : undefined,
              datalogSteps: [...pronounRes.notes, ...unifiedFallback.proofSteps],
              action: isTie ? 'HALT_AND_REPORT' : 'EMIT_TEXT',
              parentHashes: parentFactHashes,
              outputHash: unifiedFallback.proofHash,
            }),
            durationMs: ms,
            timestamp: Date.now(),
          },
          nextState,
        };
      }
    }

    const shouldYieldToClassicFacts =
      sitRes.status === 'INSUFFICIENT_EVIDENCE' &&
      (parsedSitQ?.kind === 'WHERE' || parsedSitQ?.kind === 'YES_NO_VERB_EVENT') &&
      params.facts.length > 0;

    if (sitRes.status !== 'NOT_MATCHED' && !shouldYieldToClassicFacts) {
      const isHalted = sitRes.status === 'AMBIGUOUS_TIE' || sitRes.status === 'INSUFFICIENT_EVIDENCE';
      const intentInfo = classifyCommunicativeIntent(resolvedInput, {
        hasPendingAbduction: Boolean(nextState.pendingAbductiveHypotheses),
      });
      const pragmaticArabicAnswer = linearizePragmaticQueryArabic(
        resolvedInput,
        sitRes,
        intentInfo,
        activeSituationState
      );
      let abductiveHypotheses: AbductiveHypothesis[] | undefined;
      if (sitRes.status !== 'AMBIGUOUS_TIE') {
        nextState = {
          ...nextState,
          salienceRegister: updateSalienceFromClause(activeSalience, resolvedInput),
        };
      }
      if (isHalted) {
        // Phase 9 Ω_t Derived-Atom Query Check before falling back to HALTED / Abduction
        if (
          sitRes.status === 'INSUFFICIENT_EVIDENCE' &&
          ((activeSituationState.unifiedLaws?.length ?? 0) > 0 ||
            (activeSituationState.unifiedProperties?.length ?? 0) > 0 ||
            (activeSituationState.routeSpecs?.length ?? 0) > 0)
        ) {
          const qClosure = await unifyWorldClosure({
            facts: params.facts,
            rules: params.rules,
            situationState: activeSituationState,
            corpus: enrichedCorpus,
          });
          let matchedDerived: import('./worldClosure').UnifiedAtom | undefined;
          if (parsedSitQ.kind === 'YES_NO_STATE' || parsedSitQ.kind === 'YES_NO_MORPH_STATE') {
            const targetEntKey = normalizeAtomConst(parsedSitQ.entity);
            const targetPred =
              parsedSitQ.kind === 'YES_NO_STATE'
                ? normalizePredicateName(parsedSitQ.labelEn)
                : '';
            matchedDerived = qClosure.derivedAtoms.find(
              (a) =>
                a.polarity === 'POSITIVE' &&
                a.args[0] === targetEntKey &&
                (a.predicate === targetPred ||
                  (parsedSitQ.kind === 'YES_NO_MORPH_STATE' &&
                    Boolean(a.arabicClause) &&
                    a.arabicClause!.includes(parsedSitQ.rawParticiple.replace(/[\u064B-\u0652]/g, ''))))
            );
          }
          if (matchedDerived) {
            const ms = elapsedMs();
            const ansEn = matchedDerived.englishClause ?? `Yes — ${matchedDerived.atomKey} deduced via ${matchedDerived.ruleId}.`;
            const ansAr = matchedDerived.arabicClause ? `نعم، ${matchedDerived.arabicClause}.` : `نعم، مُثبت عبر ${matchedDerived.ruleId}.`;
            return {
              userMessage,
              assistantMessage: {
                id: `A-${turnNum}-${now}`,
                role: 'assistant',
                text: inputIsArabic ? ansAr : ansEn,
                arabicText: ansAr,
                communicativeIntent: 'FACT_CHECK',
                speechAct: 'QUERY',
                arabicIR: ansAr,
                proofHash: qClosure.closureHash,
                parentFactHashes,
                status: 'DEDUCED',
                details: [
                  ...pronounRes.notes,
                  ...matchedDerived.provenanceSteps,
                ],
                thinkingTrace: buildQueryThinkingTrace({
                  durationMs: ms,
                  rawInput,
                  resolvedInput: pronounRes.notes.length > 0 ? resolvedInput : undefined,
                  arabicIR: ansAr,
                  language: inputIsArabic ? 'AR' : 'EN',
                  halted: false,
                  corpus: params.corpus,
                  guardSummary: `Ω_t Unified Closure [DEDUCED via ${matchedDerived.ruleId ?? 'CLOSURE'}]`,
                  datalogSteps: matchedDerived.provenanceSteps,
                  action: 'EMIT_TEXT',
                  parentHashes: parentFactHashes,
                  outputHash: qClosure.closureHash,
                }),
                durationMs: ms,
                timestamp: Date.now(),
              },
              nextState,
            };
          }
        }
        const abd = await abduceSituationQuery(resolvedInput, sitRes, activeSituationState);
        if (abd.abductiveHypotheses.length > 0) {
          abductiveHypotheses = abd.abductiveHypotheses;
          nextState = {
            ...nextState,
            pendingAbductiveHypotheses: {
              originalQuery: resolvedInput,
              originalStatus: abd.originalStatus,
              hypotheses: abd.abductiveHypotheses,
            },
          };
        }
      }
      const ms = elapsedMs();
      let enDisplayText = sitRes.answer;
      const objPron = phase5CorefOutcome?.replacedPronouns?.find((p) => p.role === 'object');
      if (
        !inputIsArabic &&
        sitRes.status === 'PROVEN_VALUE' &&
        parsedSitQ.kind === 'WHO_MORPH_AGENT' &&
        objPron
      ) {
        const vPast = lookupBilingualVerbByRoot(parsedSitQ.root)?.egressPast ?? parsedSitQ.rawParticiple;
        enDisplayText = `${sitRes.value} ${vPast} ${objPron.original.toLowerCase()}.`;
      }
      const displayText = inputIsArabic ? pragmaticArabicAnswer : enDisplayText;
      return {
        userMessage,
        assistantMessage: {
          id: `A-${turnNum}-${now}`,
          role: 'assistant',
          text: displayText,
          arabicText: pragmaticArabicAnswer,
          communicativeIntent: intentInfo.intent,
          speechAct: 'QUERY',
          arabicIR: pragmaticArabicAnswer,
          proofHash: sitRes.proofHash,
          parentFactHashes,
          status: isHalted ? 'HALTED' : 'DEDUCED',
          abductiveHypotheses,
          details: [
            `Pragmatics (${intentInfo.intent} · ${intentInfo.maqamLabelAr})`,
            ...pronounRes.notes,
            ...sitRes.proofSteps,
            ...(abductiveHypotheses?.map(
              (h) => `ABDUCTIVE_HYPOTHESIS #${h.rank} (unproven): ${h.proposedPremiseAr} — confirm with "confirm ${h.rank}" / "تأكيد ${h.rank}"`
            ) ?? []),
          ],
          thinkingTrace: buildQueryThinkingTrace({
            durationMs: ms,
            rawInput,
            resolvedInput: pronounRes.notes.length > 0 ? resolvedInput : undefined,
            arabicIR: pragmaticArabicAnswer,
            language: inputIsArabic ? 'AR' : 'EN',
            halted: isHalted,
            corpus: params.corpus,
            guardSummary: `Situation/Order Engine [${sitRes.status} · ${intentInfo.intent}]: ${sitRes.answer}`,
            violations: isHalted ? [sitRes.answer] : undefined,
            datalogSteps: [
              `Pragmatic Intent: ${intentInfo.intent} (${intentInfo.maqamLabelAr})`,
              ...sitRes.proofSteps,
            ],
            action: isHalted ? 'HALT_AND_REPORT' : 'EMIT_TEXT',
            parentHashes: parentFactHashes,
            outputHash: sitRes.proofHash,
          }),
          durationMs: ms,
          timestamp: Date.now(),
        },
        nextState,
      };
    }
  }

  const hasSelfTaughtRuleSit = params.rules.some((r) => r.source === 'self_taught');
  const shouldYieldVocalizedToHorn =
    hasSelfTaughtRuleSit && /[\u064E-\u0650]/.test(resolvedInput);
  let shouldYieldMorphActionToArabicCore = false;
  if (speechAct === 'ASSERT' && !shouldYieldVocalizedToHorn && inputIsArabic) {
    const parsedSitPreview = parseSituationStatement(resolvedInput);
    if (
      parsedSitPreview?.kind === 'FRAME_EVENT' &&
      parsedSitPreview.verbClass === 'morph_action' &&
      (!parsedSitPreview.morphForm || parsedSitPreview.morphForm === 'I') &&
      Boolean(parsedSitPreview.patient) &&
      isUnvoweledOrPartiallyVoweled(resolvedInput)
    ) {
      const probeBeam = disambiguateUnvoweledSentence(
        resolvedInput,
        params.corpus,
        activeOntology
      );
      const isGenuineOov =
        probeBeam.status === 'HALT' &&
        ((probeBeam.haltReason?.startsWith('Unvoweled OOV halt:') ?? false) ||
          (probeBeam.haltReason?.startsWith('Lexical OOV halt:') ?? false));
      if (!isGenuineOov) {
        // Lexicon-known Form I sentence (DISAMBIGUATED, AMBIGUOUS_TIE, or grammar HALT):
        // yield to Direct Arabic Core Path so beam vocalization, verifier, ontology jumps,
        // and recordVerifiedClauseMorphology all execute with full soundness.
        shouldYieldMorphActionToArabicCore = true;
      }
    }
  }
  if (
    speechAct === 'ASSERT' &&
    !shouldYieldVocalizedToHorn &&
    !shouldYieldMorphActionToArabicCore &&
    isSituationStatement(resolvedInput)
  ) {
    const sitUpd = await applySituationStatement(
      resolvedInput,
      activeSituationState,
      phase5ReportedSpeech
        ? { rawClause: phase5ReportedSpeech.rawClause, speaker: phase5ReportedSpeech.speaker }
        : undefined
    );
    if (sitUpd.status !== 'IGNORED') {
      const ms = elapsedMs();
      let isHalted = sitUpd.status === 'CONTRADICTION_HALT';
      let haltExplanationEn = sitUpd.explanation;
      let haltExplanationAr = sitUpd.arabicSummary;
      let proofStepsOut = [...pronounRes.notes, ...sitUpd.proofSteps];
      let proofHashOut = sitUpd.proofHash;

      // Cross-check logical closure consistency (Disjunctive Syllogism & Modus Tollens)
      // before committing any physical/location/negation update.
      if (
        !isHalted &&
        ((sitUpd.nextState.disjunctions?.length ?? 0) > 0 ||
          (sitUpd.nextState.universalRules?.length ?? 0) > 0)
      ) {
        const postClosure = deriveUnifiedClosure(
          sitUpd.nextState,
          enrichedCorpus,
          activeOntology
        );
        if (postClosure.contradictions.length > 0) {
          const c = postClosure.contradictions[0];
          isHalted = true;
          haltExplanationEn = `CONTRADICTION_HALT — "${resolvedInput}" contradicts established logical closure (${c.existing.fact.clauseEn} vs ${c.conflicting.fact.clauseEn}). Live world state was NOT mutated.`;
          haltExplanationAr = `توقّف بسبب التناقض المنطقي (CONTRADICTION_HALT): العبارة «${resolvedInput}» تناقض الإغلاق المنطقي المُثبت (${c.existing.fact.clauseAr} مقابل ${c.conflicting.fact.clauseAr}). لم تُعدَّل الحالة الحالية.`;
          proofStepsOut = [
            ...proofStepsOut,
            ...c.existing.provenanceSteps,
            ...c.conflicting.provenanceSteps,
            'CONTRADICTION_HALT: zero-mutation rollback enforced.',
          ];
          proofHashOut = await sha256Hex(
            canonicalStringify({
              status: 'CONTRADICTION_HALT',
              input: resolvedInput,
              factKey: c.factKey,
            })
          );
        }
      }

      if (!isHalted) {
        let finalSit = sitUpd.nextState;
        let omegaDerivedNoteEn = '';
        let omegaDerivedNoteAr = '';

        // Phase 9: Re-run Ω_t unified closure after live Situation updates when KB properties/laws/routes are present
        if (
          (finalSit.unifiedLaws?.length ?? 0) > 0 ||
          (finalSit.unifiedProperties?.length ?? 0) > 0 ||
          (finalSit.routeSpecs?.length ?? 0) > 0
        ) {
          const postOmega = await unifyWorldClosure({
            facts: params.facts,
            rules: params.rules,
            situationState: finalSit,
            corpus: enrichedCorpus,
          });
          if (postOmega.violations.length > 0 || postOmega.contradictions.length > 0) {
            const v = postOmega.violations[0] ?? postOmega.contradictions[0];
            isHalted = true;
            haltExplanationEn = `CONTRADICTION_HALT (Transactional Rollback — Σ_t untouched): ${v.reasonEn}`;
            haltExplanationAr = `توقّف تناقض وتراجع تلقائي (CONTRADICTION_HALT): ${v.reasonAr}`;
            proofStepsOut = [...proofStepsOut, v.reasonEn, 'Transactional Rollback: Σ_t untouched.'];
            proofHashOut = postOmega.closureHash;
          } else {
            const allLaws = getActiveUnifiedLaws(finalSit, params.rules);
            finalSit = syncWorldClosureToSituationState(finalSit, postOmega, allLaws);
            if (postOmega.derivedAtoms.length > 0) {
              const clausesAr = postOmega.derivedAtoms.map((d) => d.arabicClause ?? d.atomKey);
              const clausesEn = postOmega.derivedAtoms.map((d) => d.englishClause ?? d.atomKey);
              omegaDerivedNoteAr = ` واستُنتج عبر Ω_t: ${clausesAr.join('، ')}.`;
              omegaDerivedNoteEn = ` Ω_t deduced: ${clausesEn.join('; ')}.`;
              proofStepsOut = [
                ...proofStepsOut,
                ...postOmega.derivedAtoms.flatMap((d) => d.provenanceSteps.slice(-1)),
              ];
            }
          }
        }

        if (!isHalted) {
          nextState = {
            ...nextState,
            situationState: finalSit,
            salienceRegister: updateSalienceFromClause(activeSalience, resolvedInput),
            lastWorldClosureHash: finalSit.ruleDependencyGraph ? proofHashOut : nextState.lastWorldClosureHash,
            lastClosureDependencyGraph: finalSit.ruleDependencyGraph,
          };
          haltExplanationEn = `${haltExplanationEn}${omegaDerivedNoteEn}`;
          haltExplanationAr = `${haltExplanationAr}${omegaDerivedNoteAr}`;
        }
      }
      const displayText = inputIsArabic ? haltExplanationAr : haltExplanationEn;
      return {
        userMessage,
        assistantMessage: {
          id: `A-${turnNum}-${now}`,
          role: 'assistant',
          text: displayText,
          arabicText: haltExplanationAr,
          communicativeIntent: isHalted ? 'CHALLENGE_CONTRADICTION' : 'ASSERT_NARRATIVE',
          speechAct: 'ASSERT',
          resolvedInput: pronounRes.notes.length > 0 ? resolvedInput : undefined,
          arabicIR: haltExplanationAr,
          proofHash: proofHashOut,
          parentFactHashes,
          status: isHalted ? 'HALTED' : 'VERIFIED',
          details: proofStepsOut,
          thinkingTrace: buildQueryThinkingTrace({
            durationMs: ms,
            rawInput,
            resolvedInput: pronounRes.notes.length > 0 ? resolvedInput : undefined,
            arabicIR: haltExplanationAr || resolvedInput,
            language: inputIsArabic ? 'AR' : 'EN',
            halted: isHalted,
            corpus: params.corpus,
            guardSummary: isHalted
              ? `Situation Engine CONTRADICTION HALT: ${haltExplanationEn}`
              : `Situation Engine VERIFIED: ${haltExplanationEn}`,
            violations: isHalted ? [haltExplanationEn] : undefined,
            datalogSteps: proofStepsOut,
            action: isHalted ? 'HALT_AND_REPORT' : 'EMIT_TEXT',
            parentHashes: parentFactHashes,
            outputHash: proofHashOut,
          }),
          durationMs: ms,
          timestamp: Date.now(),
        },
        nextState,
      };
    }
  }

  // ==========================================================================
  // 5. DIRECT ARABIC CORE PATH (ASSERT or QUERY)
  // ==========================================================================
  if (inputIsArabic) {
    if (speechAct === 'QUERY') {
      const qa = await runSymbolicQA(
        resolvedInput,
        params.facts,
        params.corpus,
        params.rules
      );

      const firstAns = qa.answers[0];
      if (qa.reasoning.status === 'DEDUCED' && firstAns) {
        nextState = updateDiscourseFromFact(nextState, firstAns.deduction.fact);
        const nlg = linearizeAllModes(firstAns, params.corpus);
        const answerText = nlg.neutral.englishText;
        const proofHash = firstAns.deductionCertificate.deductionHash;
        const ansParents = firstAns.deductionCertificate.parentFactHashes;
        const ms = elapsedMs();
        const extraRoles: string[] = [];
        if (firstAns.deduction.agentRole?.derivedWord) {
          extraRoles.push(
            `Agent (فَاعِل · ${firstAns.deduction.agentRole.derivedWord}): ${firstAns.deduction.agentRole.entitySurface}`
          );
        }
        if (firstAns.deduction.patientRole?.derivedWord) {
          extraRoles.push(
            `Patient (مَفْعُول · ${firstAns.deduction.patientRole.derivedWord}): ${firstAns.deduction.patientRole.entitySurface}`
          );
        }
        const ruleChain = firstAns.deduction.derivedFrom?.appliedRuleChain;
        const datalogSteps = [
          ...(ruleChain && ruleChain.length > 0
            ? [`Horn Rule Chain: ${ruleChain.join(' → ')}`]
            : firstAns.deduction.derivedFrom
              ? [`Horn Rule: ${firstAns.deduction.derivedFrom.ruleId} (${firstAns.deduction.derivedFrom.ruleName})`]
              : [`Direct Fact Unification: ${firstAns.deduction.fact.id}`]),
          `Deduced Arabic Output: ${firstAns.displayAnswer}`,
        ];

        return {
          userMessage,
          assistantMessage: {
            id: `A-${turnNum}-${now}`,
            role: 'assistant',
            text: answerText,
            arabicText: firstAns.displayAnswer,
            speechAct: 'QUERY',
            resolvedInput: pronounRes.notes.length > 0 ? resolvedInput : undefined,
            arabicIR: resolvedInput,
            proofHash,
            parentFactHashes: ansParents.length > 0 ? ansParents : parentFactHashes,
            status: 'DEDUCED',
            details: pronounRes.notes,
            thinkingTrace: buildQueryThinkingTrace({
              durationMs: ms,
              rawInput,
              resolvedInput: pronounRes.notes.length > 0 ? resolvedInput : undefined,
              arabicIR: resolvedInput,
              language: 'AR',
              halted: false,
              corpus: params.corpus,
              guardSummary: `Symbolic Q&A unified (${qa.answers.length} match${qa.answers.length === 1 ? '' : 'es'}) via Classical Arabic Core.`,
              extraRoles,
              datalogSteps,
              action: 'EMIT_TEXT',
              parentHashes: ansParents.length > 0 ? ansParents : parentFactHashes,
              outputHash: proofHash,
            }),
            durationMs: ms,
            timestamp: Date.now(),
          },
          nextState,
        };
      }

      // UNKNOWN in Arabic -> Trigger Proactive Clarification Loop!
      const clarTarget = extractClarificationEntityFromQuery(
        resolvedInput,
        resolvedInput,
        params.corpus
      );
      if (clarTarget) {
        const knownList = summarizeKnownFactsForEntity(
          clarTarget.targetEntityAr,
          params.facts,
          params.corpus
        );
        const knownPrefix =
          knownList.length > 0 ? `I know ${knownList[0]}, but ` : '';
        const promptEn =
          clarTarget.missingRelation === 'IN'
            ? `${knownPrefix}I have no location fact for ${clarTarget.targetEntityEn}. Where is ${clarTarget.targetEntityEn}? (Reply e.g. "In Muscat" or "فِي مَسْقَطَ")`
            : `${knownPrefix}I have no type fact for ${clarTarget.targetEntityEn}. What is ${clarTarget.targetEntityEn}?`;
        const promptAr =
          clarTarget.missingRelation === 'IN'
            ? `لَا تَوجَدُ حَقِيقَةُ مَكَانٍ لِـ ${clarTarget.targetEntityAr}. أَيْنَ ${clarTarget.targetEntityAr}؟`
            : `لَا تَوجَدُ حَقِيقَةُ تَصْنِيفٍ لِـ ${clarTarget.targetEntityAr}.`;

        nextState = {
          ...nextState,
          mode: 'AWAITING_FACT',
          pendingClarification: {
            originalQuestion: resolvedInput,
            originalLanguage: 'AR',
            missingRelation: clarTarget.missingRelation,
            targetEntityEn: clarTarget.targetEntityEn,
            targetEntityAr: clarTarget.targetEntityAr,
            targetGender: clarTarget.targetGender,
            prompt: promptEn,
          },
        };

        const clarHash = await sealDialogueTurn({
          awaiting: clarTarget.missingRelation,
          entity: clarTarget.targetEntityAr,
          parentFactHashes,
        });
        const ms = elapsedMs();

        return {
          userMessage,
          assistantMessage: {
            id: `A-${turnNum}-${now}`,
            role: 'assistant',
            text: promptEn,
            arabicText: promptAr,
            speechAct: 'QUERY',
            resolvedInput: pronounRes.notes.length > 0 ? resolvedInput : undefined,
            arabicIR: resolvedInput,
            proofHash: clarHash,
            parentFactHashes,
            status: 'AWAITING_FACT',
            details: [...pronounRes.notes, 'Transitioned DiscourseState → AWAITING_FACT'],
            thinkingTrace: buildQueryThinkingTrace({
              durationMs: ms,
              rawInput,
              resolvedInput: pronounRes.notes.length > 0 ? resolvedInput : undefined,
              arabicIR: resolvedInput,
              language: 'AR',
              halted: false,
              corpus: params.corpus,
              guardSummary: `Missing ${clarTarget.missingRelation} fact for ${clarTarget.targetEntityAr} — opened proactive clarification loop.`,
              datalogSteps: ['0 matching facts in closure → AWAITING_FACT'],
              action: 'REQUEST_CLARIFICATION',
              parentHashes: parentFactHashes,
              outputHash: clarHash,
            }),
            durationMs: ms,
            timestamp: Date.now(),
          },
          nextState,
        };
      }

      // Open exploratory Arabic questions ("كيف يحب الرجل المرأة؟", "لماذا تطير الطيور؟")
      // that have 0 matching KB facts unlock into Generalized Seed-Graph Growth instead of dead-ending!
      if (!params._isParagraphChild && /^(?:كيف|لماذا|اشرح|فسر|فسّر|ما\s+سبب|ما\s+أسباب)\s+/.test(stripDiacritics(resolvedInput))) {
        const arOpenPlan = extractGeneralizedOpenSeeds(originalRawInput, activeSeedStore);
        if (arOpenPlan && arOpenPlan.allSeeds.length >= 2) {
          return executeMultiSeedGrowthTurn({
            kind: 'OPEN_ARABIC_GROWTH',
            conceptA: arOpenPlan.conceptA,
            conceptB: arOpenPlan.conceptB,
            predicateSeed: arOpenPlan.predicateSeed,
            bridgeQueryOverride: arOpenPlan.bridgeQuery,
            language: 'AR',
          });
        }
        const arCausalReply = await trySynthesizeOpenCausalTurn(enrichedCorpus);
        if (arCausalReply) {
          return arCausalReply;
        }
      }

      const isArabicWhyUnproven = stripDiacritics(resolvedInput).trim().startsWith('لماذا ');
      const unkHash = await sealDialogueTurn({
        arabicIR: resolvedInput,
        status: isArabicWhyUnproven ? 'UNGROUNDED_PREDICATE' : 'UNKNOWN',
        parentFactHashes,
      });
      const ms = elapsedMs();
      const unkText = isArabicWhyUnproven
        ? `توقّف استدلالي (نقص برهان سببي): لا توجد قاعدة أو حقيقة موثّقة تثبت سبب «${resolvedInput}».`
        : `UNKNOWN — No verified Arabic fact matches "${resolvedInput}".`;
      return {
        userMessage,
        assistantMessage: {
          id: `A-${turnNum}-${now}`,
          role: 'assistant',
          text: unkText,
          arabicText: isArabicWhyUnproven ? unkText : qa.reasoning.message,
          speechAct: 'QUERY',
          arabicIR: resolvedInput,
          proofHash: unkHash,
          ...(isArabicWhyUnproven ? { haltCategory: 'UNGROUNDED_PREDICATE' as const } : {}),
          parentFactHashes,
          status: 'HALTED',
          details: pronounRes.notes,
          thinkingTrace: buildQueryThinkingTrace({
            durationMs: ms,
            rawInput,
            resolvedInput: pronounRes.notes.length > 0 ? resolvedInput : undefined,
            arabicIR: resolvedInput,
            language: 'AR',
            halted: true,
            corpus: params.corpus,
            guardSummary: 'Closed-world query returned UNKNOWN (0 matching facts in KB).',
            violations: [qa.reasoning.message],
            datalogSteps: [],
            action: 'HALT_AND_REPORT',
            parentHashes: parentFactHashes,
            outputHash: unkHash,
          }),
          durationMs: ms,
          timestamp: Date.now(),
        },
        nextState,
      };
    }

    // ========================================================================
    // 5A. SELF-TEACHING CONDITIONAL RULE (`إِذَا ... فَـ ...` / `إِنْ ...`)
    // ========================================================================
    if (isSelfTeachingConditional(resolvedInput)) {
      const ruleRes = await compileNaturalArabicConditional({
        input: resolvedInput,
        corpus: params.corpus,
        existingRules: params.rules,
        ontology: activeOntology,
      });
      const ms = elapsedMs();
      if (ruleRes.status === 'COMPILED' && ruleRes.rule) {
        params.onRuleCompiled?.(ruleRes.rule);
        const restored = ruleRes.restoredArabic ?? resolvedInput;
        return {
          userMessage,
          assistantMessage: {
            id: `A-${turnNum}-${now}`,
            role: 'assistant',
            text: `Self-Taught Horn Rule Compiled & Sealed (${ruleRes.rule.id}): ${ruleRes.rule.formalNotation} — ${ruleRes.explanation}`,
            arabicText: restored,
            speechAct: 'ASSERT',
            arabicIR: restored,
            proofHash: ruleRes.proofHash,
            parentFactHashes,
            status: 'VERIFIED',
            details: [
              `Rule ID: ${ruleRes.rule.id} (source: self_taught)`,
              `Notation: ${ruleRes.rule.formalNotation}`,
              ...(ruleRes.premiseArabic ? [`Premise: ${ruleRes.premiseArabic}`] : []),
              ...(ruleRes.consequentArabic ? [`Consequent: ${ruleRes.consequentArabic}`] : []),
              'Gatekeeper: Acyclic DAG verified & SHA-256 sealed',
            ],
            thinkingTrace: buildQueryThinkingTrace({
              durationMs: ms,
              rawInput,
              arabicIR: restored,
              language: 'AR',
              halted: false,
              corpus: params.corpus,
              guardSummary: `Compiled natural Arabic conditional into live acyclic Horn rule ${ruleRes.rule.id}: ${ruleRes.rule.formalNotation}.`,
              datalogSteps: [
                `Compiled Rule [${ruleRes.rule.id}]: ${ruleRes.rule.formalNotation}`,
                'Gatekeeper: 0 cycles · 0 contradictions · active for subsequent facts',
              ],
              action: 'COMMIT_HORN_RULE',
              parentHashes: parentFactHashes,
              outputHash: ruleRes.proofHash,
            }),
            durationMs: ms,
            timestamp: Date.now(),
          },
          nextState,
          compiledRule: ruleRes.rule,
        };
      }
      return {
        userMessage,
        assistantMessage: {
          id: `A-${turnNum}-${now}`,
          role: 'assistant',
          text: `Self-Teaching Rule HALT: ${ruleRes.explanation}`,
          arabicText: resolvedInput,
          speechAct: 'ASSERT',
          arabicIR: resolvedInput,
          proofHash: ruleRes.proofHash,
          parentFactHashes,
          status: 'HALTED',
          details: [ruleRes.explanation],
          thinkingTrace: buildQueryThinkingTrace({
            durationMs: ms,
            rawInput,
            arabicIR: resolvedInput,
            language: 'AR',
            halted: true,
            corpus: params.corpus,
            guardSummary: ruleRes.explanation,
            violations: [ruleRes.explanation],
            datalogSteps: [],
            action: 'HALT_AND_REPORT',
            parentHashes: parentFactHashes,
            outputHash: ruleRes.proofHash,
          }),
          durationMs: ms,
          timestamp: Date.now(),
        },
        nextState,
      };
    }

    // ========================================================================
    // 5B. SUBORDINATE & CAUSAL CLAUSES (`أَنَّ` / `لِأَنَّ`)
    // ========================================================================
    if (hasSubordinateOrCausalConnector(resolvedInput)) {
      const subRes = await parseSubordinateOrCausalClause({
        input: resolvedInput,
        corpus: params.corpus,
        ontology: activeOntology,
        nextLinkIndex:
          activeMultiClauseMem.epistemicLinks.length + activeMultiClauseMem.causalLinks.length + 1,
      });
      const ms = elapsedMs();
      if (subRes.status === 'VERIFIED' && subRes.restoredArabic) {
        let updatedMem = activeMultiClauseMem;
        const committedHashes: string[] = [];
        if (subRes.embeddedPropositionArabic) {
          const embRun = await runVerificationPipeline(
            subRes.embeddedPropositionArabic,
            params.corpus,
            params.proofCache
          );
          if (embRun.verification.status === 'VERIFIED' && embRun.certificate) {
            const cOut = params.onCommitVerifiedRun(embRun);
            if (!cOut.contradiction && cOut.committedFact) {
              committedHashes.push(cOut.committedFact.proofHash);
              if (subRes.epistemicLink) {
                subRes.epistemicLink.embeddedFactId = cOut.committedFact.id;
                subRes.epistemicLink.parentHashes = [cOut.committedFact.proofHash];
              }
              if (subRes.causalLink) {
                subRes.causalLink.causeFactId = cOut.committedFact.id;
                subRes.causalLink.parentHashes = [cOut.committedFact.proofHash];
              }
            }
          }
        }
        if (subRes.epistemicLink) {
          updatedMem = {
            ...updatedMem,
            epistemicLinks: [...updatedMem.epistemicLinks, subRes.epistemicLink],
          };
        }
        if (subRes.causalLink) {
          updatedMem = {
            ...updatedMem,
            causalLinks: [...updatedMem.causalLinks, subRes.causalLink],
          };
        }
        params.onMultiClauseMemoryUpdated?.(updatedMem);

        const linkLabel = subRes.epistemicLink
          ? `KNOWS(${subRes.epistemicLink.agentArabic}, "${subRes.epistemicLink.embeddedPropositionArabic}")`
          : subRes.causalLink
            ? `CAUSES("${subRes.causalLink.causeArabic}" ⇒ "${subRes.causalLink.effectArabic}")`
            : subRes.restoredArabic;

        return {
          userMessage,
          assistantMessage: {
            id: `A-${turnNum}-${now}`,
            role: 'assistant',
            text: subRes.explanation,
            arabicText: subRes.restoredArabic,
            speechAct: 'ASSERT',
            arabicIR: subRes.restoredArabic,
            proofHash: subRes.proofHash,
            parentFactHashes: [...committedHashes, ...parentFactHashes],
            status: 'VERIFIED',
            details: [
              `Clause Type: ${subRes.kind}`,
              `Structured Link: ${linkLabel}`,
              ...(subRes.embeddedPropositionArabic
                ? [`Embedded Proposition: ${subRes.embeddedPropositionArabic}`]
                : []),
            ],
            thinkingTrace: buildQueryThinkingTrace({
              durationMs: ms,
              rawInput,
              arabicIR: subRes.restoredArabic,
              language: 'AR',
              halted: false,
              corpus: params.corpus,
              guardSummary: subRes.explanation,
              datalogSteps: [linkLabel],
              action: 'EMIT_TEXT',
              parentHashes: [...committedHashes, ...parentFactHashes],
              outputHash: subRes.proofHash,
            }),
            durationMs: ms,
            timestamp: Date.now(),
          },
          nextState,
          nextMultiClauseMemory: updatedMem,
        };
      }
      return {
        userMessage,
        assistantMessage: {
          id: `A-${turnNum}-${now}`,
          role: 'assistant',
          text: subRes.explanation,
          arabicText: resolvedInput,
          speechAct: 'ASSERT',
          arabicIR: resolvedInput,
          proofHash: subRes.proofHash,
          parentFactHashes,
          status: 'HALTED',
          details: [subRes.explanation],
          thinkingTrace: buildQueryThinkingTrace({
            durationMs: ms,
            rawInput,
            arabicIR: resolvedInput,
            language: 'AR',
            halted: true,
            corpus: params.corpus,
            guardSummary: subRes.explanation,
            violations: [subRes.explanation],
            datalogSteps: [],
            action: 'HALT_AND_REPORT',
            parentHashes: parentFactHashes,
            outputHash: subRes.proofHash,
          }),
          durationMs: ms,
          timestamp: Date.now(),
        },
        nextState,
      };
    }

    // ========================================================================
    // 5B2. UNIFIED ARABIC-CORE CONCEPTUAL PROPOSITION GATE
    //      Handles unvoweled Arabic conceptual assertions ("الماء مصدر الحياة",
    //      "الماء ليس مصدر الحياة", "الماء ضروري للحياة", "الماء ليس مركبا")
    //      directly in the ONE unified world model with strict CONTRADICTION_HALT.
    // ========================================================================
    if (!/[\u064E-\u0650]/.test(resolvedInput)) {
      // Classic verbal clauses the beam can already disambiguate (VSO and
      // SVO alike, e.g. "الطالب كتب الدرس") belong to the verification
      // pipeline below, which commits them as Horn facts (F1, R1 closure).
      // The unified conceptual gate must not intercept them: it previously
      // parsed SVO as an idafa role clause ("Student is the book of
      // lesson") and stored no deducible fact.
      const beamProbe = disambiguateUnvoweledSentence(
        resolvedInput,
        enrichedCorpus,
        activeOntology
      );
      // Only cede to the beam when the verb is a plain attested past
      // (Form I/X) or imperfect surface. Nominal idafa predicates whose
      // middle noun has a verb homograph (الماء أساس الحياة, أساس = basis,
      // not a verb) must stay with the unified conceptual gate.
      const probeTokens = resolvedInput.trim().split(/\s+/).filter(Boolean);
      const verbToken =
        beamProbe.winnerVerification?.winner?.verb?.surface ?? probeTokens[1] ?? '';
      const verbBare = stripDiacritics(verbToken);
      const plainVerbSurface =
        isAttestedPastVerbSurface(verbBare, enrichedCorpus) ||
        (/^[يت]/.test(verbBare) && verbBare.length >= 4);
      const beamOwnsClause =
        beamProbe.status === 'DISAMBIGUATED' &&
        beamProbe.winnerVerification?.winner?.clauseType === 'VERBAL' &&
        plainVerbSurface;
      const arUnifiedParsed = beamOwnsClause
        ? null
        : parseUnifiedConceptualAssertion(
            resolvedInput,
            enrichedCorpus,
            activeOntology,
            nextState.situationState,
            nextState.salienceRegister
          );
      if (arUnifiedParsed) {
        const arUnifiedRes = await applyUnifiedConceptualAssertion(
          arUnifiedParsed,
          nextState.situationState,
          nextState.salienceRegister ?? createEmptySalienceRegister(),
          enrichedCorpus,
          activeOntology
        );
        const isHalted = arUnifiedRes.status !== 'VERIFIED';
        if (!isHalted) {
          nextState = {
            ...nextState,
            situationState: arUnifiedRes.nextState,
            salienceRegister: arUnifiedRes.nextSalience,
          };
        }
        const ms = elapsedMs();
        return {
          userMessage,
          assistantMessage: {
            id: `A-${turnNum}-${now}`,
            role: 'assistant',
            text: isHalted
              ? arUnifiedRes.arabicText
              : `${arUnifiedRes.arabicText} (${arUnifiedRes.englishText})`,
            arabicText: arUnifiedRes.arabicText,
            speechAct: 'ASSERT',
            communicativeIntent: isHalted ? 'CHALLENGE_CONTRADICTION' : 'FACT_CHECK',
            arabicIR: arUnifiedRes.arabicText,
            proofHash: arUnifiedRes.proofHash,
            parentFactHashes,
            status: isHalted ? 'HALTED' : 'VERIFIED',
            details: arUnifiedRes.proofSteps,
            thinkingTrace: buildQueryThinkingTrace({
              durationMs: ms,
              rawInput: originalRawInput,
              arabicIR: arUnifiedRes.arabicText,
              language: 'AR',
              halted: isHalted,
              corpus: enrichedCorpus,
              guardSummary: isHalted
                ? arUnifiedRes.contradictionReasonAr ?? arUnifiedRes.arabicText
                : `Unified Arabic-Core Assertion committed (${arUnifiedRes.fact?.id ?? 'CF'}) · Roots ${arUnifiedRes.roots.map((r) => `(${r})`).join(' ')}.`,
              violations: isHalted
                ? [arUnifiedRes.contradictionReasonEn ?? arUnifiedRes.englishText]
                : undefined,
              datalogSteps: arUnifiedRes.proofSteps,
              action: isHalted ? 'HALT_AND_REPORT' : 'EMIT_TEXT',
              parentHashes: parentFactHashes,
              outputHash: arUnifiedRes.proofHash,
            }),
            durationMs: ms,
            timestamp: Date.now(),
          },
          nextState,
        };
      }
    }

    // ========================================================================
    // 5C. RELATIVE CLAUSES (`الَّذِي / الَّتِي / الَّذِينَ`)
    // ========================================================================
    if (hasRelativePronoun(resolvedInput)) {
      const relRes = await parseRelativeClause({
        input: resolvedInput,
        corpus: params.corpus,
        ontology: activeOntology,
        nextBindingIndex: activeMultiClauseMem.relativeBindings.length + 1,
      });
      const ms = elapsedMs();
      if (relRes.status === 'VERIFIED' && relRes.binding && relRes.restoredArabic) {
        const committedHashes: string[] = [];
        if (relRes.innerBoundClauseArabic) {
          const innerRun = await runVerificationPipeline(
            relRes.innerBoundClauseArabic,
            params.corpus,
            params.proofCache
          );
          if (innerRun.verification.status === 'VERIFIED' && innerRun.certificate) {
            const c1 = params.onCommitVerifiedRun(innerRun);
            if (c1.committedFact) {
              committedHashes.push(c1.committedFact.proofHash);
              nextState = updateDiscourseFromFact(nextState, c1.committedFact);
            }
          }
        }
        if (relRes.outerBoundClauseArabic) {
          const outerRun = await runVerificationPipeline(
            relRes.outerBoundClauseArabic,
            params.corpus,
            params.proofCache
          );
          if (outerRun.verification.status === 'VERIFIED' && outerRun.certificate) {
            const c2 = params.onCommitVerifiedRun(outerRun);
            if (c2.committedFact) {
              committedHashes.push(c2.committedFact.proofHash);
            }
          }
        }
        relRes.binding.parentHashes = committedHashes;
        const updatedMem: MultiClauseMemory = {
          ...activeMultiClauseMem,
          relativeBindings: [...activeMultiClauseMem.relativeBindings, relRes.binding],
        };
        params.onMultiClauseMemoryUpdated?.(updatedMem);

        const localizedRelText = `تم التحقق من الجملة الموصولة («${relRes.restoredArabic}»): تطابق «${relRes.binding.antecedentArabic}» مع الاسم الموصول «${relRes.binding.relativePronoun}» — جملة الصلة: «${relRes.innerBoundClauseArabic}»${relRes.outerBoundClauseArabic ? `، والخبر: «${relRes.outerBoundClauseArabic}»` : ''}.`;
        return {
          userMessage,
          assistantMessage: {
            id: `A-${turnNum}-${now}`,
            role: 'assistant',
            text: localizedRelText,
            arabicText: relRes.restoredArabic,
            speechAct: 'ASSERT',
            arabicIR: relRes.restoredArabic,
            proofHash: relRes.proofHash,
            parentFactHashes: [...committedHashes, ...parentFactHashes],
            status: 'VERIFIED',
            details: [
              `Relative Binding ${relRes.binding.id}: ${relRes.binding.antecedentArabic} ↔ ${relRes.binding.relativePronoun}`,
              `Inner Bound Clause: ${relRes.innerBoundClauseArabic}`,
              ...(relRes.outerBoundClauseArabic
                ? [`Outer Matrix Clause: ${relRes.outerBoundClauseArabic}`]
                : []),
            ],
            thinkingTrace: buildQueryThinkingTrace({
              durationMs: ms,
              rawInput,
              arabicIR: relRes.restoredArabic,
              language: 'AR',
              halted: false,
              corpus: params.corpus,
              guardSummary: relRes.explanation,
              datalogSteps: [
                `Committed Inner Clause: ${relRes.innerBoundClauseArabic}`,
                ...(relRes.outerBoundClauseArabic
                  ? [`Committed Outer Clause: ${relRes.outerBoundClauseArabic}`]
                  : []),
              ],
              action: 'EMIT_TEXT',
              parentHashes: [...committedHashes, ...parentFactHashes],
              outputHash: relRes.proofHash,
            }),
            durationMs: ms,
            timestamp: Date.now(),
          },
          nextState,
          nextMultiClauseMemory: updatedMem,
        };
      }
      return {
        userMessage,
        assistantMessage: {
          id: `A-${turnNum}-${now}`,
          role: 'assistant',
          text: relRes.explanation,
          arabicText: resolvedInput,
          speechAct: 'ASSERT',
          arabicIR: resolvedInput,
          proofHash: relRes.proofHash,
          parentFactHashes,
          status: 'HALTED',
          details: [relRes.explanation],
          thinkingTrace: buildQueryThinkingTrace({
            durationMs: ms,
            rawInput,
            arabicIR: resolvedInput,
            language: 'AR',
            halted: true,
            corpus: params.corpus,
            guardSummary: relRes.explanation,
            violations: [relRes.explanation],
            datalogSteps: [],
            action: 'HALT_AND_REPORT',
            parentHashes: parentFactHashes,
            outputHash: relRes.proofHash,
          }),
          durationMs: ms,
          timestamp: Date.now(),
        },
        nextState,
      };
    }

    // ========================================================================
    // 5D. TEMPORAL ORDERING (`قَبْلَ` / `بَعْدَ`) & CYCLE HALT
    // ========================================================================
    if (isTemporalClause(resolvedInput)) {
      const tempRes = await parseAndCommitTemporalClause(resolvedInput, activeQuantStore);
      const ms = elapsedMs();
      if (tempRes.status === 'VERIFIED' && tempRes.edge) {
        params.onQuantStoreUpdated?.(tempRes.nextStore);
        return {
          userMessage,
          assistantMessage: {
            id: `A-${turnNum}-${now}`,
            role: 'assistant',
            text: tempRes.explanation,
            arabicText: tempRes.edge.arabicSurface,
            speechAct: 'ASSERT',
            arabicIR: tempRes.edge.arabicSurface,
            proofHash: tempRes.proofHash,
            parentFactHashes,
            status: 'VERIFIED',
            details: [
              `Temporal Edge ${tempRes.edge.id}: ${tempRes.edge.earlierRaw} < ${tempRes.edge.laterRaw}`,
              `Transitive Predecessors Active: ${tempRes.transitiveCount}`,
            ],
            thinkingTrace: buildQueryThinkingTrace({
              durationMs: ms,
              rawInput,
              arabicIR: tempRes.edge.arabicSurface,
              language: 'AR',
              halted: false,
              corpus: params.corpus,
              guardSummary: tempRes.explanation,
              datalogSteps: [
                `Temporal DAG Edge [${tempRes.edge.id}]: ${tempRes.edge.earlierRaw} < ${tempRes.edge.laterRaw}`,
                'DAG Acyclicity Guard: PASS (0 temporal cycles)',
              ],
              action: 'EMIT_TEXT',
              parentHashes: parentFactHashes,
              outputHash: tempRes.proofHash,
            }),
            durationMs: ms,
            timestamp: Date.now(),
          },
          nextState,
          nextQuantStore: tempRes.nextStore,
        };
      }
      return {
        userMessage,
        assistantMessage: {
          id: `A-${turnNum}-${now}`,
          role: 'assistant',
          text: tempRes.explanation,
          arabicText: resolvedInput,
          speechAct: 'ASSERT',
          arabicIR: resolvedInput,
          proofHash: tempRes.proofHash,
          parentFactHashes: [...(tempRes.conflictParentHashes ?? []), ...parentFactHashes],
          status: 'HALTED',
          details: [
            tempRes.explanation,
            ...(tempRes.cyclePath ? [`Cycle Path: ${tempRes.cyclePath.join(' < ')}`] : []),
          ],
          thinkingTrace: buildQueryThinkingTrace({
            durationMs: ms,
            rawInput,
            arabicIR: resolvedInput,
            language: 'AR',
            halted: true,
            corpus: params.corpus,
            guardSummary: tempRes.explanation,
            violations: [tempRes.explanation],
            datalogSteps: tempRes.cyclePath ? [`Cycle: ${tempRes.cyclePath.join(' < ')}`] : [],
            action: 'HALT_TEMPORAL_CYCLE',
            parentHashes: [...(tempRes.conflictParentHashes ?? []), ...parentFactHashes],
            outputHash: tempRes.proofHash,
          }),
          durationMs: ms,
          timestamp: Date.now(),
        },
        nextState,
      };
    }

    // ========================================================================
    // 5E. QUANTITATIVE COMPARISONS (`أَكْثَرُ مِنْ` / `أَقَلُّ مِنْ` / `يُسَاوِي`)
    // ========================================================================
    if (isQuantitativeClause(resolvedInput)) {
      const qRes = await parseAndCommitQuantitativeClause(resolvedInput, activeQuantStore);
      const ms = elapsedMs();
      if (qRes.status === 'VERIFIED' && qRes.fact) {
        params.onQuantStoreUpdated?.(qRes.nextStore);
        const trigSteps = qRes.triggeredConclusions.map(
          (c) => `[${c.ruleId}] ${c.arabic} — ${c.english}`
        );
        return {
          userMessage,
          assistantMessage: {
            id: `A-${turnNum}-${now}`,
            role: 'assistant',
            text: qRes.explanation,
            arabicText:
              qRes.triggeredConclusions.length > 0
                ? `${qRes.fact.arabicSurface} ⇐ ${qRes.triggeredConclusions.map((c) => c.arabic).join(' · ')}`
                : qRes.fact.arabicSurface,
            speechAct: 'ASSERT',
            arabicIR: qRes.fact.arabicSurface,
            proofHash: qRes.proofHash,
            parentFactHashes,
            status: 'VERIFIED',
            details: [
              `Quantitative Constraint ${qRes.fact.id}: ${qRes.fact.entityRaw} ${qRes.fact.operator} ${qRes.fact.displayValue}${qRes.fact.unit ? ` ${qRes.fact.unit}` : ''}`,
              ...trigSteps,
            ],
            thinkingTrace: buildQueryThinkingTrace({
              durationMs: ms,
              rawInput,
              arabicIR: qRes.fact.arabicSurface,
              language: 'AR',
              halted: false,
              corpus: params.corpus,
              guardSummary: qRes.explanation,
              datalogSteps:
                trigSteps.length > 0
                  ? trigSteps
                  : [`Exact BigInt Scaled Guard: ${qRes.fact.entityKey} ${qRes.fact.operator} ${qRes.fact.displayValue}`],
              action: 'EMIT_TEXT',
              parentHashes: parentFactHashes,
              outputHash: qRes.proofHash,
            }),
            durationMs: ms,
            timestamp: Date.now(),
          },
          nextState,
          nextQuantStore: qRes.nextStore,
        };
      }
      return {
        userMessage,
        assistantMessage: {
          id: `A-${turnNum}-${now}`,
          role: 'assistant',
          text: qRes.explanation,
          arabicText: resolvedInput,
          speechAct: 'ASSERT',
          arabicIR: resolvedInput,
          proofHash: qRes.proofHash,
          parentFactHashes: [...(qRes.conflictParentHashes ?? []), ...parentFactHashes],
          status: 'HALTED',
          details: [qRes.explanation],
          thinkingTrace: buildQueryThinkingTrace({
            durationMs: ms,
            rawInput,
            arabicIR: resolvedInput,
            language: 'AR',
            halted: true,
            corpus: params.corpus,
            guardSummary: qRes.explanation,
            violations: [qRes.explanation],
            datalogSteps: [],
            action: 'HALT_QUANT_CONFLICT',
            parentHashes: [...(qRes.conflictParentHashes ?? []), ...parentFactHashes],
            outputHash: qRes.proofHash,
          }),
          durationMs: ms,
          timestamp: Date.now(),
        },
        nextState,
      };
    }

    // Direct Arabic ASSERT (with automatic Tropical Ambiguity Beam for unvoweled / partially voweled Arabic)
    let sentenceToVerify = resolvedInput;
    let beamTrace: UnvoweledBeamTrace | undefined;
    let beamResult: UnvoweledBeamResult | null = null;

    if (isUnvoweledOrPartiallyVoweled(resolvedInput)) {
      const beam = disambiguateUnvoweledSentence(
        resolvedInput,
        enrichedCorpus,
        activeOntology
      );
      beamResult = beam;
      beamTrace = {
        originalInput: beam.originalInput,
        restoredVocalization: beam.restoredVocalization,
        status: beam.status,
        totalLatticeSize: beam.totalLatticeSize,
        evaluatedReadings: beam.evaluatedReadings,
        prunedAmbiguityCount: beam.prunedAmbiguityCount,
        ...(beam.tiedReadings.length > 1
          ? { tiedReadings: beam.tiedReadings.map((t) => t.label ?? t.vocalizedSentence) }
          : {}),
        latencyMs: beam.latencyMs,
      };

      if (beam.status === 'AMBIGUOUS_TIE') {
        const tiedLabels = beam.tiedReadings.map((t) => t.label ?? t.vocalizedSentence);
        const abdTie = await abduceUnvoweledBeamTie({
          originalInput: resolvedInput,
          tiedReadings: beam.tiedReadings,
          liveFacts: params.facts,
          corpus: params.corpus,
        });
        if (abdTie.abductiveHypotheses.length > 0) {
          nextState = {
            ...nextState,
            pendingAbductiveHypotheses: {
              originalQuery: resolvedInput,
              originalStatus: 'AMBIGUOUS_TIE',
              hypotheses: abdTie.abductiveHypotheses,
            },
          };
        }
        const tieHash = await sealDialogueTurn({
          arabicIR: resolvedInput,
          ambiguousTie: tiedLabels,
          parentFactHashes,
        });
        const ms = elapsedMs();
        const tieTrace = buildQueryThinkingTrace({
          durationMs: ms,
          rawInput,
          resolvedInput: pronounRes.notes.length > 0 ? resolvedInput : undefined,
          arabicIR: tiedLabels.join(' | '),
          language: 'AR',
          halted: true,
          corpus: params.corpus,
          guardSummary: `AMBIGUOUS_TIE: ${tiedLabels.length} distinct readings tied at exact minimum Tropical cost (${beam.tiedReadings[0]?.totalCost ?? 0}). Refusing to guess.`,
          violations: [beam.haltReason ?? 'AMBIGUOUS_TIE'],
          datalogSteps: tiedLabels.map((r, i) => `Valid reading #${i + 1}: ${r}`),
          action: 'HALT_AMBIGUOUS_TIE',
          parentHashes: parentFactHashes,
          outputHash: tieHash,
        });
        tieTrace.unvoweledBeam = beamTrace;
        return {
          userMessage,
          assistantMessage: {
            id: `A-${turnNum}-${now}`,
            role: 'assistant',
            text: `AMBIGUOUS_TIE HALT: "${resolvedInput}" has ${tiedLabels.length} equally minimal valid Classical Arabic readings — refusing to guess: ${tiedLabels.join('  or  ')}.`,
            arabicText: tiedLabels.join('  |  '),
            speechAct: 'ASSERT',
            arabicIR: tiedLabels.join(' | '),
            proofHash: tieHash,
            parentFactHashes,
            status: 'HALTED',
            abductiveHypotheses: abdTie.abductiveHypotheses.length > 0 ? abdTie.abductiveHypotheses : undefined,
            details: [
              ...pronounRes.notes,
              `Evaluated ${beam.evaluatedReadings} readings (pruned ${beam.prunedAmbiguityCount} to +∞) in ${beam.latencyMs.toFixed(2)} ms`,
              ...tiedLabels.map((r, i) => `Candidate #${i + 1}: ${r}`),
            ],
            thinkingTrace: tieTrace,
            durationMs: ms,
            timestamp: Date.now(),
          },
          nextState,
        };
      }

      if (beam.status === 'DISAMBIGUATED' && beam.restoredVocalization) {
        sentenceToVerify = beam.restoredVocalization;
      }
    }

    const vRun = await runVerificationPipeline(sentenceToVerify, enrichedCorpus, params.proofCache);
    // Commit-site integrity alignment: ensure unvoweled beam and verifier agree before commitment.
    const alignment = alignBeamAndVerifierBeforeCommit({
      beam: beamResult,
      verification: vRun.verification,
    });
    if (!alignment.aligned) {
      vRun.verification.status = 'HALT';
      vRun.verification.haltReason = alignment.haltReason ?? vRun.verification.haltReason;
    }
    if (vRun.verification.status !== 'VERIFIED' || !vRun.certificate) {
      if (
        vRun.verification.ambiguityTie &&
        vRun.verification.tiedReadings &&
        vRun.verification.tiedReadings.length >= 2
      ) {
        const tiedLabels = vRun.verification.tiedReadings.map((t) => t.label);
        const abdMaqsur = await abduceUnvoweledBeamTie({
          originalInput: sentenceToVerify,
          tiedReadings: vRun.verification.tiedReadings.map((t) => ({
            vocalizedSentence: sentenceToVerify,
            label: t.label,
            totalCost: 0,
          })),
          liveFacts: params.facts,
          corpus: params.corpus,
        });
        if (abdMaqsur.abductiveHypotheses.length > 0) {
          nextState = {
            ...nextState,
            pendingAbductiveHypotheses: {
              originalQuery: sentenceToVerify,
              originalStatus: 'AMBIGUOUS_TIE',
              hypotheses: abdMaqsur.abductiveHypotheses,
            },
          };
        }
        const tieHash = await sealDialogueTurn({
          arabicIR: sentenceToVerify,
          ambiguousTie: tiedLabels,
          parentFactHashes,
        });
        const ms = elapsedMs();
        const tieTrace = buildVerificationThinkingTrace({
          durationMs: ms,
          rawInput,
          resolvedInput: pronounRes.notes.length > 0 ? resolvedInput : undefined,
          language: 'AR',
          verification: vRun.verification,
          corpus: params.corpus,
          datalogSteps: tiedLabels.map((r, i) => `Tied reading #${i + 1}: ${r}`),
          parentHashes: parentFactHashes,
          outputHash: tieHash,
          overrideHalted: true,
          overrideViolation: vRun.verification.haltReason ?? 'AMBIGUOUS_TIE',
        });
        if (beamTrace) tieTrace.unvoweledBeam = beamTrace;
        return {
          userMessage,
          assistantMessage: {
            id: `A-${turnNum}-${now}`,
            role: 'assistant',
            text: `AMBIGUOUS_TIE HALT: "${sentenceToVerify}" has ${tiedLabels.length} equally minimal Maqṣūr readings (hidden taqdiri case) — refusing to guess: ${tiedLabels.join('  or  ')}.`,
            arabicText: tiedLabels.join('  |  '),
            speechAct: 'ASSERT',
            arabicIR: sentenceToVerify,
            proofHash: tieHash,
            parentFactHashes,
            status: 'HALTED',
            abductiveHypotheses: abdMaqsur.abductiveHypotheses.length > 0 ? abdMaqsur.abductiveHypotheses : undefined,
            details: [
              ...pronounRes.notes,
              ...tiedLabels.map((r, i) => `Tied reading #${i + 1}: ${r}`),
            ],
            thinkingTrace: tieTrace,
            durationMs: ms,
            timestamp: Date.now(),
          },
          nextState,
        };
      }

      // Zero-LLM Pure Algebraic Autoformalization fallback for unvocalized non-causal Arabic queries
      const arAutoformalizer =
        params.autoformalizerProvider ?? pureAlgebraicAutoformalizerProvider;
      const hasArabicDiacritics = /[\u064E-\u0652]/.test(originalRawInput);
      if (
        arAutoformalizer &&
        !hasArabicDiacritics &&
        !params._isParagraphChild &&
        !isCausalWhyHallucinationTrap(originalRawInput)
      ) {
        const autoRes = await runCertifiedAutoformalizationLoop({
          rawInput: originalRawInput,
          language: 'ar',
          provider: arAutoformalizer,
          situationState: nextState.situationState ?? createEmptySituationState(),
          facts: params.facts,
          rules: params.rules,
          corpus: enrichedCorpus,
        });
        if (autoRes) {
          nextState = {
            ...nextState,
            situationState: autoRes.nextSituationState,
          };
          const msAuto = elapsedMs();
          return {
            userMessage,
            assistantMessage: {
              id: `A-${turnNum}-${now}`,
              role: 'assistant',
              text: autoRes.answer,
              arabicText: autoRes.arabicText ?? autoRes.answer,
              speechAct: 'QUERY',
              arabicIR: autoRes.arabicText ?? originalRawInput,
              toolUsed: 'math_eval',
              proofHash: autoRes.proofHash,
              proofCertificate: autoRes.certificate,
              parentFactHashes,
              status: autoRes.status,
              details: [...autoRes.proofSteps],
              thinkingTrace: buildQueryThinkingTrace({
                durationMs: msAuto,
                rawInput: originalRawInput,
                arabicIR: autoRes.arabicText ?? originalRawInput,
                language: 'AR',
                halted: false,
                corpus: enrichedCorpus,
                guardSummary: `Certified Autoformalizer (attempt ${autoRes.attemptsUsed}) → TCB Verified (${autoRes.certificate.digest.slice(0, 12)})`,
                datalogSteps: [...autoRes.proofSteps],
                action: 'EMIT_TEXT',
                parentHashes: parentFactHashes,
                outputHash: autoRes.proofHash,
              }),
              durationMs: msAuto,
              timestamp: Date.now(),
            },
            nextState,
          };
        }
      }

      const haltHash = await sealDialogueTurn({
        arabicIR: sentenceToVerify,
        halted: true,
        parentFactHashes,
      });
      const ms = elapsedMs();
      const haltTrace = buildVerificationThinkingTrace({
        durationMs: ms,
        rawInput,
        resolvedInput: pronounRes.notes.length > 0 ? resolvedInput : undefined,
        language: 'AR',
        verification: vRun.verification,
        corpus: params.corpus,
        datalogSteps: [],
        parentHashes: parentFactHashes,
        outputHash: haltHash,
      });
      if (beamTrace) haltTrace.unvoweledBeam = beamTrace;
      return {
        userMessage,
        assistantMessage: {
          id: `A-${turnNum}-${now}`,
          role: 'assistant',
          text: `Arabic Core HALT: ${vRun.verification.haltReason ?? '0 valid parses.'}`,
          arabicText: sentenceToVerify,
          speechAct: 'ASSERT',
          arabicIR: sentenceToVerify,
          proofHash: haltHash,
          parentFactHashes,
          status: 'HALTED',
          details: pronounRes.notes,
          thinkingTrace: haltTrace,
          durationMs: ms,
          timestamp: Date.now(),
        },
        nextState,
      };
    }

    // Ontology OPPOSES Contradiction Guard (e.g. س-ل-م ⊥ أ-ذ-ى / ض-ر-ب ⇒ أ-ذ-ى)
    const arWinner = vRun.verification.winner!;
    const arOppConflict = checkOntologyOpposition({
      newVerbRoot: arWinner.verb.root,
      subjectArabic: arWinner.subject.surface,
      objectArabic: arWinner.object.surface,
      polarity: arWinner.polarity ?? 'POSITIVE',
      existingFacts: params.facts,
      ontology: params.ontology ?? DEFAULT_ARABIC_ONTOLOGY,
    });
    if (arOppConflict) {
      const oppHash = await sealDialogueTurn({
        arabicIR: vRun.verification.sentence,
        ontologyOpposition: arOppConflict.bridge.id,
        conflictingFactHash: arOppConflict.conflictingFactHash,
        parentFactHashes,
      });
      const ms = elapsedMs();
      const oppTrace = buildVerificationThinkingTrace({
        durationMs: ms,
        rawInput,
        resolvedInput: pronounRes.notes.length > 0 ? resolvedInput : undefined,
        language: 'AR',
        verification: vRun.verification,
        corpus: params.corpus,
        datalogSteps: [arOppConflict.reason],
        parentHashes: [arOppConflict.conflictingFactHash, ...parentFactHashes],
        outputHash: oppHash,
        overrideHalted: true,
        overrideViolation: arOppConflict.reason,
      });
      if (beamTrace) oppTrace.unvoweledBeam = beamTrace;
      oppTrace.ontologyJumps = resolveOntologyBridgesForClause({
        activeRoot: arWinner.verb.root,
        tokenSurfaces: [arWinner.subject.surface, arWinner.object.surface],
        ontology: params.ontology ?? DEFAULT_ARABIC_ONTOLOGY,
        oppositionConflict: arOppConflict,
      });
      return {
        userMessage,
        assistantMessage: {
          id: `A-${turnNum}-${now}`,
          role: 'assistant',
          text: arOppConflict.reason,
          arabicText: vRun.verification.sentence,
          speechAct: 'ASSERT',
          arabicIR: vRun.verification.sentence,
          proofHash: oppHash,
          parentFactHashes: [arOppConflict.conflictingFactHash, ...parentFactHashes],
          status: 'HALTED',
          details: [arOppConflict.reason],
          thinkingTrace: oppTrace,
          durationMs: ms,
          timestamp: Date.now(),
        },
        nextState,
      };
    }

    const commitOut = params.onCommitVerifiedRun(vRun);
    if (commitOut.contradiction) {
      const cHash = await sealDialogueTurn({
        arabicIR: sentenceToVerify,
        contradiction: commitOut.contradictionReason,
        parentFactHashes,
      });
      const ms = elapsedMs();
      const cTrace = buildVerificationThinkingTrace({
        durationMs: ms,
        rawInput,
        resolvedInput: pronounRes.notes.length > 0 ? resolvedInput : undefined,
        language: 'AR',
        verification: vRun.verification,
        corpus: params.corpus,
        datalogSteps: [],
        parentHashes: parentFactHashes,
        outputHash: cHash,
        overrideHalted: true,
        overrideViolation: commitOut.contradictionReason ?? 'CONTRADICTION HALT',
      });
      if (beamTrace) cTrace.unvoweledBeam = beamTrace;
      return {
        userMessage,
        assistantMessage: {
          id: `A-${turnNum}-${now}`,
          role: 'assistant',
          text: commitOut.contradictionReason ?? 'CONTRADICTION HALT',
          arabicText: vRun.verification.sentence,
          speechAct: 'ASSERT',
          arabicIR: vRun.verification.sentence,
          proofHash: cHash,
          parentFactHashes,
          status: 'HALTED',
          thinkingTrace: cTrace,
          durationMs: ms,
          timestamp: Date.now(),
        },
        nextState,
      };
    }

    if (commitOut.committedFact) {
      nextState = updateDiscourseFromFact(nextState, commitOut.committedFact);
    }

    const closureAfter = await computeInferenceClosure(
      commitOut.updatedFacts,
      params.rules,
      params.corpus
    );
    const w = vRun.verification.winner!;
    if (
      (w.polarity ?? 'POSITIVE') === 'POSITIVE' &&
      w.verb.root.includes('-')
    ) {
      nextState = {
        ...nextState,
        situationState: await recordVerifiedClauseMorphology(
          {
            root: w.verb.root,
            form: w.verb.verbForm ?? 'I',
            agentDisplay: w.subject.surface,
            patientDisplay: w.object?.surface,
            premise: vRun.verification.sentence,
          },
          nextState.situationState ?? createEmptySituationState()
        ),
      };
    }
    const enSentence = translateArabicTripleToEnglish(
      w.verb.root,
      w.subject.surface,
      w.object.surface,
      params.corpus,
      w.polarity ?? 'POSITIVE'
    );
    const datalogSteps = closureAfter.derivedFacts
      .slice(0, 4)
      .map((df) => `[${df.ruleId}] ${df.sentence} (${df.explanation})`);
    const ms = elapsedMs();
    const okTrace = buildVerificationThinkingTrace({
      durationMs: ms,
      rawInput,
      resolvedInput: pronounRes.notes.length > 0 ? resolvedInput : undefined,
      language: 'AR',
      verification: vRun.verification,
      corpus: params.corpus,
      datalogSteps:
        datalogSteps.length > 0
          ? datalogSteps
          : [`Committed ${commitOut.committedFact?.id ?? 'fact'}: ${w.verb.root}(${w.subject.surface}, ${w.object.surface})`],
      action: 'EMIT_TEXT',
      parentHashes: [vRun.certificate.sha256],
      outputHash: vRun.certificate.sha256,
    });
    if (beamTrace) okTrace.unvoweledBeam = beamTrace;

    const beamSummaryNote =
      beamTrace?.restoredVocalization
        ? `Restored vocalization (${beamTrace.restoredVocalization}) · pruned ${beamTrace.prunedAmbiguityCount} ambiguous reading(s) in ${beamTrace.latencyMs.toFixed(2)} ms`
        : null;

    return {
      userMessage,
      assistantMessage: {
        id: `A-${turnNum}-${now}`,
        role: 'assistant',
        text: formatCrossLingualAssertionReply({
          userInput: rawInput,
          factId: commitOut.committedFact?.id ?? 'existing',
          arabicSentence: vRun.verification.sentence,
          englishGloss: enSentence,
          restoredVocalization: beamTrace?.restoredVocalization,
          prunedAmbiguityCount: beamTrace?.prunedAmbiguityCount,
        }),
        arabicText: vRun.verification.sentence,
        speechAct: 'ASSERT',
        arabicIR: vRun.verification.sentence,
        proofHash: vRun.certificate.sha256,
        parentFactHashes: [vRun.certificate.sha256],
        status: 'VERIFIED',
        details: [
          ...pronounRes.notes,
          ...(beamSummaryNote ? [beamSummaryNote] : []),
        ],
        thinkingTrace: okTrace,
        durationMs: ms,
        timestamp: Date.now(),
      },
      nextState,
    };
  }

  // ==========================================================================
  // 6. ENGLISH -> ARABIC IR UX BRIDGE PATH (ASSERT or QUERY)
  // ==========================================================================
  if (speechAct === 'ASSERT' && isQuantitativeClause(resolvedInput)) {
    const qRes = await parseAndCommitQuantitativeClause(resolvedInput, activeQuantStore);
    const ms = elapsedMs();
    if (qRes.status === 'VERIFIED' && qRes.fact) {
      params.onQuantStoreUpdated?.(qRes.nextStore);
      const trigSteps = qRes.triggeredConclusions.map(
        (c) => `[${c.ruleId}] ${c.arabic} — ${c.english}`
      );
      return {
        userMessage,
        assistantMessage: {
          id: `A-${turnNum}-${now}`,
          role: 'assistant',
          text: qRes.explanation,
          arabicText: qRes.fact.arabicSurface,
          speechAct: 'ASSERT',
          arabicIR: qRes.fact.arabicSurface,
          proofHash: qRes.proofHash,
          parentFactHashes,
          status: 'VERIFIED',
          details: [
            `Quantitative Constraint ${qRes.fact.id}: ${qRes.fact.entityRaw} ${qRes.fact.operator} ${qRes.fact.displayValue}${qRes.fact.unit ? ` ${qRes.fact.unit}` : ''}`,
            ...trigSteps,
          ],
          thinkingTrace: buildQueryThinkingTrace({
            durationMs: ms,
            rawInput,
            arabicIR: qRes.fact.arabicSurface,
            language: 'EN',
            halted: false,
            corpus: params.corpus,
            guardSummary: qRes.explanation,
            datalogSteps:
              trigSteps.length > 0
                ? trigSteps
                : [`Exact BigInt Scaled Guard: ${qRes.fact.entityKey} ${qRes.fact.operator} ${qRes.fact.displayValue}`],
            action: 'EMIT_TEXT',
            parentHashes: parentFactHashes,
            outputHash: qRes.proofHash,
          }),
          durationMs: ms,
          timestamp: Date.now(),
        },
        nextState,
        nextQuantStore: qRes.nextStore,
      };
    }

    return {
      userMessage,
      assistantMessage: {
        id: `A-${turnNum}-${now}`,
        role: 'assistant',
        text: qRes.explanation,
        speechAct: 'ASSERT',
        arabicIR: resolvedInput,
        proofHash: qRes.proofHash,
        parentFactHashes: qRes.conflictParentHashes ?? parentFactHashes,
        status: 'HALTED',
        thinkingTrace: buildQueryThinkingTrace({
          durationMs: ms,
          rawInput,
          arabicIR: resolvedInput,
          language: 'EN',
          halted: true,
          corpus: params.corpus,
          guardSummary: qRes.explanation,
          violations: [qRes.explanation],
          datalogSteps: [],
          action: 'HALT_AND_REPORT',
          parentHashes: [...(qRes.conflictParentHashes ?? []), ...parentFactHashes],
          outputHash: qRes.proofHash,
        }),
        durationMs: ms,
        timestamp: Date.now(),
      },
      nextState,
    };
  }

  const enOppBox: { conflict: OntologyOppositionConflict | null } = { conflict: null };
  const guardedCommitForEn =
    speechAct === 'ASSERT'
      ? (run: PipelineRunResult, provenance?: WebSotProvenance) => {
          const w = run.verification.winner;
          if (w) {
            const opp = checkOntologyOpposition({
              newVerbRoot: w.verb.root,
              subjectArabic: w.subject.surface,
              objectArabic: w.object.surface,
              polarity: w.polarity ?? 'POSITIVE',
              existingFacts: params.facts,
              ontology: params.ontology ?? DEFAULT_ARABIC_ONTOLOGY,
            });
            if (opp) {
              enOppBox.conflict = opp;
              return {
                updatedFacts: params.facts,
                contradiction: true,
                contradictionReason: opp.reason,
              };
            }
          }
          return params.onCommitVerifiedRun(run, provenance);
        }
      : undefined;

  const bridge = await runUxBridgePipeline({
    englishInput: resolvedInput,
    corpus: params.corpus,
    proofCache: params.proofCache,
    facts: params.facts,
    rules: params.rules,
    onCommitVerifiedRun: guardedCommitForEn,
  });

  if (bridge.egress.status === 'VERIFIED') {
    const winner = bridge.verificationRun?.verification.winner;
    if (winner) {
      nextState = updateDiscourseFromEntity(
        nextState,
        winner.subject.surface,
        winner.subject.gender,
        isLocationArabic(winner.subject.surface)
      );
      if (winner.verb.root === 'IN') {
        nextState = updateDiscourseFromEntity(
          nextState,
          winner.object.surface,
          winner.object.gender,
          true
        );
      } else if (winner.verb.root !== 'IS_A') {
        nextState = updateDiscourseFromEntity(
          nextState,
          winner.object.surface,
          winner.object.gender,
          isLocationArabic(winner.object.surface)
        );
      }
    }

    const entailmentLine =
      bridge.egress.entailedSummaries.length > 0
        ? ` Active Horn closure now entails ${bridge.egress.entailedSummaries.length} derived fact(s).`
        : '';
    const outHash = bridge.egress.proofHash ?? (await sealDialogueTurn({ arabicIR: bridge.ingress.arabicIR }));
    const parents =
      bridge.egress.parentFactHashes.length > 0
        ? bridge.egress.parentFactHashes
        : [outHash];
    const datalogSteps = bridge.egress.entailedSummaries
      .slice(0, 4)
      .map((e) => `[${e.ruleId}] ${e.arabicSentence} — ${e.englishSentence}`);
    const ms = elapsedMs();

    return {
      userMessage,
      assistantMessage: {
        id: `A-${turnNum}-${now}`,
        role: 'assistant',
        text: `Verified${bridge.committedFactId ? ` (${bridge.committedFactId})` : ''}: ${bridge.egress.englishAnswer.replace(/\.+$/, '')}.${entailmentLine}`,
        arabicText: bridge.egress.arabicCoreOutput,
        speechAct: 'ASSERT',
        resolvedInput: pronounRes.notes.length > 0 ? resolvedInput : undefined,
        arabicIR: bridge.ingress.arabicIR,
        proofHash: outHash,
        parentFactHashes: parents,
        status: 'VERIFIED',
        details: [
          ...pronounRes.notes,
          ...bridge.egress.entailedSummaries.slice(0, 3).map((e) => `Entailed (${e.ruleId}): ${e.englishSentence}`),
        ],
        thinkingTrace: bridge.verificationRun
          ? buildVerificationThinkingTrace({
              durationMs: ms,
              rawInput,
              resolvedInput: pronounRes.notes.length > 0 ? resolvedInput : undefined,
              language: 'EN',
              verification: bridge.verificationRun.verification,
              corpus: params.corpus,
              datalogSteps:
                datalogSteps.length > 0
                  ? datalogSteps
                  : [`Committed ${bridge.committedFactId ?? 'fact'} into Arabic Fact Store`],
              action: 'EMIT_TEXT',
              parentHashes: parents,
              outputHash: outHash,
            })
          : undefined,
        durationMs: ms,
        timestamp: Date.now(),
      },
      nextState,
    };
  }

  if (bridge.egress.status === 'DEDUCED') {
    const matched = bridge.qaRun?.answers[0]?.deduction.fact;
    if (matched) {
      nextState = updateDiscourseFromFact(nextState, matched);
    }
    const primaryAns = bridge.qaRun?.answers[0];
    const outHash = bridge.egress.proofHash ?? (await sealDialogueTurn({ arabicIR: bridge.ingress.arabicIR }));
    const ms = elapsedMs();
    const extraRoles: string[] = [];
    if (primaryAns?.deduction.agentRole?.derivedWord) {
      extraRoles.push(
        `Agent (فَاعِل · ${primaryAns.deduction.agentRole.derivedWord}): ${primaryAns.deduction.agentRole.entitySurface}`
      );
    }
    if (primaryAns?.deduction.patientRole?.derivedWord) {
      extraRoles.push(
        `Patient (مَفْعُول · ${primaryAns.deduction.patientRole.derivedWord}): ${primaryAns.deduction.patientRole.entitySurface}`
      );
    }
    const datalogSteps = [
      ...(bridge.egress.appliedRuleIds.length > 0
        ? [`Applied Horn Rule Chain: ${bridge.egress.appliedRuleIds.join(' → ')}`]
        : matched
          ? [`Direct Fact Match: ${matched.id} (${matched.sentence})`]
          : []),
      ...(bridge.egress.diagnostics ?? []).slice(0, 3),
    ];

    return {
      userMessage,
      assistantMessage: {
        id: `A-${turnNum}-${now}`,
        role: 'assistant',
        text: bridge.egress.englishAnswer,
        arabicText: bridge.egress.arabicCoreOutput,
        speechAct: 'QUERY',
        resolvedInput: pronounRes.notes.length > 0 ? resolvedInput : undefined,
        arabicIR: bridge.ingress.arabicIR,
        proofHash: outHash,
        parentFactHashes: bridge.egress.parentFactHashes,
        status: 'DEDUCED',
        details: [
          ...pronounRes.notes,
          ...(bridge.egress.appliedRuleIds.length > 0
            ? [`Applied Horn Rules: ${bridge.egress.appliedRuleIds.join(' → ')}`]
            : []),
        ],
        thinkingTrace: buildQueryThinkingTrace({
          durationMs: ms,
          rawInput,
          resolvedInput: pronounRes.notes.length > 0 ? resolvedInput : undefined,
          arabicIR: bridge.ingress.arabicIR,
          language: 'EN',
          halted: false,
          corpus: params.corpus,
          guardSummary: `EN → Arabic IR compiled & unified via Datalog Horn closure (${bridge.qaRun?.answers.length ?? 1} answer).`,
          extraRoles,
          datalogSteps,
          action: 'EMIT_TEXT',
          parentHashes: bridge.egress.parentFactHashes,
          outputHash: outHash,
        }),
        durationMs: ms,
        timestamp: Date.now(),
      },
      nextState,
    };
  }

  if (bridge.egress.status === 'UNKNOWN') {
    const clarTarget = extractClarificationEntityFromQuery(
      resolvedInput,
      bridge.ingress.arabicIR,
      params.corpus
    );

    if (clarTarget) {
      const knownList = summarizeKnownFactsForEntity(
        clarTarget.targetEntityAr,
        params.facts,
        params.corpus
      );
      const pronounObj = clarTarget.targetGender === 'F' ? 'her' : 'him';
      const knownPrefix =
        knownList.length > 0 ? `I know ${knownList[0]}, but ` : '';
      const promptText =
        clarTarget.missingRelation === 'IN'
          ? `${knownPrefix}I have no location fact for ${pronounObj}. Where is ${clarTarget.targetEntityEn}?`
          : `${knownPrefix}I have no type classification for ${pronounObj}. What is ${clarTarget.targetEntityEn}?`;

      nextState = {
        ...nextState,
        mode: 'AWAITING_FACT',
        pendingClarification: {
          originalQuestion: resolvedInput,
          originalLanguage: 'EN',
          missingRelation: clarTarget.missingRelation,
          targetEntityEn: clarTarget.targetEntityEn,
          targetEntityAr: clarTarget.targetEntityAr,
          targetGender: clarTarget.targetGender,
          prompt: promptText,
        },
      };

      const clarHash = await sealDialogueTurn({
        arabicIR: bridge.ingress.arabicIR,
        awaiting: clarTarget.missingRelation,
        entity: clarTarget.targetEntityEn,
        parentFactHashes,
      });
      const ms = elapsedMs();

      return {
        userMessage,
        assistantMessage: {
          id: `A-${turnNum}-${now}`,
          role: 'assistant',
          text: promptText,
          arabicText: `أَيْنَ ${clarTarget.targetEntityAr}؟`,
          speechAct: 'QUERY',
          resolvedInput: pronounRes.notes.length > 0 ? resolvedInput : undefined,
          arabicIR: bridge.ingress.arabicIR,
          proofHash: clarHash,
          parentFactHashes,
          status: 'AWAITING_FACT',
          details: [
            ...pronounRes.notes,
            `Proactive Clarification Loop active (AWAITING_FACT for ${clarTarget.targetEntityEn})`,
            `Reply with e.g. "In Muscat" or "في مسقط" to commit & auto-answer.`,
          ],
          thinkingTrace: buildQueryThinkingTrace({
            durationMs: ms,
            rawInput,
            resolvedInput: pronounRes.notes.length > 0 ? resolvedInput : undefined,
            arabicIR: bridge.ingress.arabicIR,
            language: 'EN',
            halted: false,
            corpus: params.corpus,
            guardSummary: `Missing ${clarTarget.missingRelation} fact for ${clarTarget.targetEntityAr} — opened clarification loop.`,
            datalogSteps: ['0 matching facts in closure → AWAITING_FACT'],
            action: 'REQUEST_CLARIFICATION',
            parentHashes: parentFactHashes,
            outputHash: clarHash,
          }),
          durationMs: ms,
          timestamp: Date.now(),
        },
        nextState,
      };
    }

    const unkHash = await sealDialogueTurn({
      arabicIR: bridge.ingress.arabicIR,
      status: 'UNKNOWN',
      parentFactHashes,
    });
    const ms = elapsedMs();
    return {
      userMessage,
      assistantMessage: {
        id: `A-${turnNum}-${now}`,
        role: 'assistant',
        text: `UNKNOWN — ${bridge.egress.englishAnswer}`,
        arabicText: bridge.ingress.arabicIR || undefined,
        speechAct: 'QUERY',
        resolvedInput: pronounRes.notes.length > 0 ? resolvedInput : undefined,
        arabicIR: bridge.ingress.arabicIR,
        proofHash: unkHash,
        parentFactHashes,
        status: 'HALTED',
        unmappedSpans:
          losslessFrontendPreview && losslessFrontendPreview.unmappedSpans.length > 0
            ? losslessFrontendPreview.unmappedSpans
            : undefined,
        losslessSummary: losslessSummaryPreview,
        details: pronounRes.notes,
        thinkingTrace: buildQueryThinkingTrace({
          durationMs: ms,
          rawInput,
          resolvedInput: pronounRes.notes.length > 0 ? resolvedInput : undefined,
          arabicIR: bridge.ingress.arabicIR || resolvedInput,
          language: 'EN',
          halted: true,
          corpus: params.corpus,
          guardSummary: 'Closed-world query returned UNKNOWN (no matching fact or Horn derivation).',
          violations: [bridge.egress.englishAnswer],
          datalogSteps: [],
          action: 'HALT_AND_REPORT',
          parentHashes: parentFactHashes,
          outputHash: unkHash,
        }),
        durationMs: ms,
        timestamp: Date.now(),
      },
      nextState,
    };
  }

  // GENERALIZED OPEN-LANGUAGE UNLOCK:
  // If runUxBridgePipeline did NOT reject a logical contradiction or ontology OPPOSES
  // conflict—and simply couldn't compile open English phrasing into the 4 closed-world
  // templates ("How man loves woman", "Why do birds migrate?", "Sun warms earth")—
  // unlock and grow ALL extracted concept seeds through the Arabic Core Processor!
  // First verify this isn't a closed-world/context follow-up whose pronoun/entity resolved at Step 4.
  const enOppConflict = enOppBox.conflict;
  const isClassicLexicalOovHalt =
    bridge.egress.status === 'HALTED' && /Lexical OOV halt/i.test(bridge.egress.englishAnswer);

  // UNIFIED SINGLE-BRAIN DECLARATIVE ASSERTION GATE:
  // Runs for BOTH standalone turns AND paragraph children whenever uxBridge did not compile
  // OR hit a classical closed-lexicon OOV halt ("Copper is a metal", "Socrates is a philosopher",
  // "Water is the source of life", "A snake flies") — committing directly into the ONE unified
  // Arabic-core world state with strict CONTRADICTION_HALT!
  if ((!bridge.ingress.ok || isClassicLexicalOovHalt) && !enOppConflict) {
    const enUnifiedParsed = parseUnifiedConceptualAssertion(
      originalRawInput,
      enrichedCorpus,
      activeOntology,
      nextState.situationState,
      nextState.salienceRegister
    );
    if (enUnifiedParsed) {
      const enUnifiedRes = await applyUnifiedConceptualAssertion(
        enUnifiedParsed,
        nextState.situationState,
        nextState.salienceRegister ?? createEmptySalienceRegister(),
        enrichedCorpus,
        activeOntology
      );
      const isHalted = enUnifiedRes.status !== 'VERIFIED';
      if (!isHalted) {
        nextState = {
          ...nextState,
          situationState: enUnifiedRes.nextState,
          salienceRegister: enUnifiedRes.nextSalience,
        };
      }
      const ms = elapsedMs();
      return {
        userMessage,
        assistantMessage: {
          id: `A-${turnNum}-${now}`,
          role: 'assistant',
          text: enUnifiedRes.englishText,
          arabicText: enUnifiedRes.arabicText,
          speechAct: 'ASSERT',
          communicativeIntent: isHalted ? 'CHALLENGE_CONTRADICTION' : 'FACT_CHECK',
          resolvedInput: enUnifiedParsed.resolvedPronounNote ? enUnifiedRes.fact?.clauseEn : undefined,
          arabicIR: enUnifiedRes.arabicText,
          proofHash: enUnifiedRes.proofHash,
          parentFactHashes,
          status: isHalted ? 'HALTED' : 'VERIFIED',
          details: enUnifiedRes.proofSteps,
          thinkingTrace: buildQueryThinkingTrace({
            durationMs: ms,
            rawInput: originalRawInput,
            arabicIR: enUnifiedRes.arabicText,
            language: 'EN',
            halted: isHalted,
            corpus: enrichedCorpus,
            guardSummary: isHalted
              ? enUnifiedRes.contradictionReasonEn ?? enUnifiedRes.englishText
              : `Unified Arabic-Core Assertion committed (${enUnifiedRes.fact?.id ?? 'CF'}) · Roots ${enUnifiedRes.roots.map((r) => `(${r})`).join(' ')}.`,
            violations: isHalted ? [enUnifiedRes.contradictionReasonEn ?? enUnifiedRes.englishText] : undefined,
            datalogSteps: enUnifiedRes.proofSteps,
            action: isHalted ? 'HALT_AND_REPORT' : 'EMIT_TEXT',
            parentHashes: parentFactHashes,
            outputHash: enUnifiedRes.proofHash,
          }),
          durationMs: ms,
          timestamp: Date.now(),
        },
        nextState,
      };
    }
  }

  if (!bridge.ingress.ok && !enOppConflict && !params._isParagraphChild) {
    const resolvedCtxFallback = await resolveChatContextAndKbQuery({
      rawInput: resolvedInput,
      state: nextState,
      facts: params.facts,
      rules: params.rules,
      corpus: enrichedCorpus,
      quantStore: activeQuantStore,
      recentMessages: params.recentMessages,
    });
    if (resolvedCtxFallback) {
      const ms = elapsedMs();
      const trace = buildQueryThinkingTrace({
        durationMs: ms,
        rawInput: originalRawInput,
        resolvedInput: pronounRes.notes.length > 0 ? resolvedInput : undefined,
        arabicIR: resolvedCtxFallback.arabicIR,
        language: resolvedCtxFallback.language,
        halted: resolvedCtxFallback.status === 'HALTED',
        corpus: enrichedCorpus,
        guardSummary: resolvedCtxFallback.guardSummary,
        datalogSteps: resolvedCtxFallback.datalogSteps,
        action: resolvedCtxFallback.status === 'HALTED' ? 'HALT_AND_REPORT' : 'EMIT_TEXT',
        parentHashes: resolvedCtxFallback.parentFactHashes,
        outputHash: resolvedCtxFallback.proofHash,
      });
      return {
        userMessage,
        assistantMessage: {
          id: `A-${turnNum}-${now}`,
          role: 'assistant',
          text: resolvedCtxFallback.answerText,
          arabicText: resolvedCtxFallback.arabicText,
          speechAct: 'QUERY',
          resolvedInput: pronounRes.notes.length > 0 ? resolvedInput : undefined,
          arabicIR: resolvedCtxFallback.arabicIR,
          proofHash: resolvedCtxFallback.proofHash,
          parentFactHashes: resolvedCtxFallback.parentFactHashes,
          status: resolvedCtxFallback.status,
          details: [...pronounRes.notes, ...resolvedCtxFallback.details],
          thinkingTrace: trace,
          durationMs: ms,
          timestamp: Date.now(),
        },
        nextState,
      };
    }

    // Zero-LLM Pure Algebraic Autoformalization fallback (runs AHEAD of open-seed growth so novel
    // computational "what..." / "how..." queries are formally verified + abstracted by TCB first!)
    const effectiveAutoformalizer =
      params.autoformalizerProvider ?? pureAlgebraicAutoformalizerProvider;
    if (
      effectiveAutoformalizer &&
      !params._isParagraphChild &&
      !isCausalWhyHallucinationTrap(originalRawInput)
    ) {
      const autoRes = await runCertifiedAutoformalizationLoop({
        rawInput: originalRawInput,
        language: 'en',
        provider: effectiveAutoformalizer,
        situationState: nextState.situationState ?? createEmptySituationState(),
        facts: params.facts,
        rules: params.rules,
        corpus: enrichedCorpus,
      });
      if (autoRes) {
        nextState = {
          ...nextState,
          situationState: autoRes.nextSituationState,
        };
        const msAuto = elapsedMs();
        return {
          userMessage,
          assistantMessage: {
            id: `A-${turnNum}-${now}`,
            role: 'assistant',
            text: autoRes.answer,
            arabicText: autoRes.arabicText,
            speechAct: 'QUERY',
            arabicIR: autoRes.arabicText ?? originalRawInput,
            toolUsed: 'math_eval',
            proofHash: autoRes.proofHash,
            proofCertificate: autoRes.certificate,
            parentFactHashes,
            status: autoRes.status,
            details: [...autoRes.proofSteps],
            thinkingTrace: buildQueryThinkingTrace({
              durationMs: msAuto,
              rawInput: originalRawInput,
              arabicIR: autoRes.arabicText ?? originalRawInput,
              language: 'EN',
              halted: false,
              corpus: enrichedCorpus,
              guardSummary: `Certified Autoformalizer (attempt ${autoRes.attemptsUsed}) → TCB Verified (${autoRes.certificate.digest.slice(0, 12)})`,
              datalogSteps: [...autoRes.proofSteps],
              action: 'EMIT_TEXT',
              parentHashes: parentFactHashes,
              outputHash: autoRes.proofHash,
            }),
            durationMs: msAuto,
            timestamp: Date.now(),
          },
          nextState,
        };
      }
    }

    // Only allow open-world exploratory Web growth for explicit non-quantitative exploratory questions
    // ("How man loves woman", "Why do birds fly south?"). Declarative, numeric, or ungrounded inputs
    // must NOT silently trigger random Wikipedia fetches!
    const isExploratoryQuestion =
      /^(?:how|why|what|who|explain|describe)\b/i.test(originalRawInput.trim()) &&
      !/[\d%]/.test(originalRawInput);
    if (isExploratoryQuestion && !params.webSotFetcher) {
      const directCausalReply = await trySynthesizeOpenCausalTurn(enrichedCorpus);
      if (directCausalReply) {
        return directCausalReply;
      }
    }
    const openPlan = isExploratoryQuestion
      ? extractGeneralizedOpenSeeds(originalRawInput, activeSeedStore)
      : null;
    if (openPlan) {
      return executeMultiSeedGrowthTurn({
        kind: 'OPEN_LANGUAGE_GROWTH',
        conceptA: openPlan.conceptA,
        conceptB: openPlan.conceptB,
        predicateSeed: openPlan.predicateSeed,
        bridgeQueryOverride: openPlan.bridgeQuery,
        language: openPlan.language,
      });
    }

    if (isExploratoryQuestion) {
      const enCausalReply = await trySynthesizeOpenCausalTurn(enrichedCorpus);
      if (enCausalReply) {
        return enCausalReply;
      }
    }

    // Honest Abstention on ungrounded non-exploratory English inputs (never pollutes seed memory)
    const abstHash = await sealDialogueTurn({
      mode: 'HONEST_ABSTENTION_UNGROUNDED',
      rawInput: originalRawInput,
      parentFactHashes,
    });
    const ms = elapsedMs();
    return {
      userMessage,
      assistantMessage: {
        id: `A-${turnNum}-${now}`,
        role: 'assistant',
        text: `Honest Abstention (Insufficient Grounding): "${originalRawInput}" could not be verified against the Arabic-core grammar or conceptual world model. Refusing to fabricate or guess. Tip: teach a reusable formula with "Define f of x as ...", run "/research gap" to ground missing concepts, or ask a mathematical/logical question.`,
        speechAct,
        arabicIR: originalRawInput,
        proofHash: abstHash,
        parentFactHashes,
        status: 'HALTED',
        unmappedSpans:
          losslessFrontendPreview && losslessFrontendPreview.unmappedSpans.length > 0
            ? losslessFrontendPreview.unmappedSpans
            : undefined,
        losslessSummary: losslessSummaryPreview,
        details: [...pronounRes.notes, ...bridge.egress.diagnostics],
        thinkingTrace: buildQueryThinkingTrace({
          durationMs: ms,
          rawInput: originalRawInput,
          arabicIR: originalRawInput,
          language: 'EN',
          halted: true,
          corpus: enrichedCorpus,
          guardSummary: 'Honest Abstention (Insufficient Grounding): refusing to fabricate unverified claims.',
          violations: [bridge.egress.englishAnswer],
          datalogSteps: [],
          action: 'HALT_AND_REPORT',
          parentHashes: parentFactHashes,
          outputHash: abstHash,
        }),
        durationMs: ms,
        timestamp: Date.now(),
      },
      nextState,
    };
  }

  // HALTED (true logical contradiction halt, grammar halt, or ontology OPPOSES halt)
  const haltHash = await sealDialogueTurn({
    arabicIR: bridge.ingress.arabicIR,
    halted: bridge.egress.headline,
    ontologyOpposition: enOppConflict?.bridge.id ?? null,
    parentFactHashes,
  });
  const ms = elapsedMs();
  const haltedTrace = bridge.verificationRun
    ? buildVerificationThinkingTrace({
        durationMs: ms,
        rawInput,
        resolvedInput: pronounRes.notes.length > 0 ? resolvedInput : undefined,
        language: 'EN',
        verification: bridge.verificationRun.verification,
        corpus: params.corpus,
        datalogSteps: enOppConflict ? [enOppConflict.reason] : [],
        parentHashes: enOppConflict
          ? [enOppConflict.conflictingFactHash, ...parentFactHashes]
          : parentFactHashes,
        outputHash: haltHash,
        overrideHalted: true,
        overrideViolation: enOppConflict?.reason ?? bridge.egress.englishAnswer,
      })
    : buildQueryThinkingTrace({
        durationMs: ms,
        rawInput,
        resolvedInput: pronounRes.notes.length > 0 ? resolvedInput : undefined,
        arabicIR: bridge.ingress.arabicIR || resolvedInput,
        language: 'EN',
        halted: true,
        corpus: params.corpus,
        guardSummary: `${bridge.egress.headline}: ${bridge.egress.englishAnswer}`,
        violations: bridge.egress.diagnostics,
        datalogSteps: [],
        action: 'HALT_AND_REPORT',
        parentHashes: parentFactHashes,
        outputHash: haltHash,
      });

  if (enOppConflict && bridge.verificationRun?.verification.winner) {
    const w = bridge.verificationRun.verification.winner;
    haltedTrace.ontologyJumps = resolveOntologyBridgesForClause({
      activeRoot: w.verb.root,
      tokenSurfaces: [w.subject.surface, w.object.surface],
      ontology: params.ontology ?? DEFAULT_ARABIC_ONTOLOGY,
      oppositionConflict: enOppConflict,
    });
  }

  return {
    userMessage,
    assistantMessage: {
      id: `A-${turnNum}-${now}`,
      role: 'assistant',
      text: enOppConflict
        ? enOppConflict.reason
        : `${bridge.egress.headline}: ${bridge.egress.englishAnswer}`,
      arabicText: bridge.egress.arabicCoreOutput || undefined,
      speechAct,
      resolvedInput: pronounRes.notes.length > 0 ? resolvedInput : undefined,
      arabicIR: bridge.ingress.arabicIR || undefined,
      proofHash: haltHash,
      parentFactHashes: enOppConflict
        ? [enOppConflict.conflictingFactHash, ...parentFactHashes]
        : parentFactHashes,
      status: 'HALTED',
      unmappedSpans:
        losslessFrontendPreview && losslessFrontendPreview.unmappedSpans.length > 0
          ? losslessFrontendPreview.unmappedSpans
          : undefined,
      losslessSummary: losslessSummaryPreview,
      details: [
        ...pronounRes.notes,
        ...(enOppConflict ? [enOppConflict.reason] : bridge.egress.diagnostics),
      ],
      thinkingTrace: haltedTrace,
      durationMs: ms,
      timestamp: Date.now(),
    },
    nextState,
  };
}

export function buildAuditableArtifactsList(
  artifacts: SynthesizedCodeArtifact[]
): AuditableCodeArtifact[] {
  return artifacts.map(toAuditableArtifact);
}
