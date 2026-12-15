import {
  ArabicOntologyPack,
  compileOntologyToHornRules,
  DEFAULT_ARABIC_ONTOLOGY,
} from './arabicOntology';
import {
  ArabicCoreThinkingTrace,
  computeMerkleRoot,
  CorrespondenceDraft,
  createInitialDiscourseState,
  DialogueMessage,
  DiscourseState,
  ParagraphSentenceSummary,
  processDialogueTurn,
  splitArabicParagraph,
  StructuredArtifactOutput,
} from './dialogue';
import { WebSotFetchResponse } from './webSot';
import type { AutoformalizerProvider } from './certifiedAutoformalizer';
import { applyDomainPacks, DomainPackId } from './domainPacks';
import { VerifiedFact, VerifiedFactStore } from './factStore';
import { DEFAULT_HORN_RULES, HornRule } from './generalReasoner';
import { DEFAULT_LEXICON, LexiconCorpus } from './lexicon';
import { createEmptyMultiClauseMemory, MultiClauseMemory } from './multiClause';
import { canonicalStringify, ProofCache, sha256Hex } from './proof';
import { isValidProofCertificate, ProofCertificate } from './proofCertificate';
import { createEmptyQuantTemporalStore, QuantTemporalStore } from './quantTemporal';
import { createEmptySituationState } from './situationEngine';
import { applyVerifiableAxiomPackToSituationState } from './unifiedSpine';

export { computeMerkleRoot, splitArabicParagraph };
export type { ParagraphSentenceSummary, ProofCertificate };

// =========================================================================
// HEADLESS ENGINE API CONTRACT (ZERO REACT / ZERO DOM DEPENDENCIES)
// =========================================================================

export interface MizanEngineState {
  activePacks: DomainPackId[];
  corpus: LexiconCorpus;
  ontology: ArabicOntologyPack;
  facts: VerifiedFact[];
  rules: HornRule[];
  discourseState: DiscourseState;
  quantStore: QuantTemporalStore;
  multiClauseMemory: MultiClauseMemory;
  proofChain: string[];
}

export type MizanRunStatus = 'VERIFIED' | 'DEDUCED' | 'AMBIGUOUS_TIE' | 'AWAITING_FACT' | 'HALT' | 'OK';

export interface MizanRunResult {
  status: MizanRunStatus;
  restoredArabic: string | null;
  answer: string;
  trace: ArabicCoreThinkingTrace | null;
  newState: MizanEngineState;
  proofHash: string;
  /** TCB-minted cryptographic proof certificate backing VERIFIED/DEDUCED responses */
  proofCertificate?: ProofCertificate;
  /** Structured HALT category (e.g. UNGROUNDED_PREDICATE) when status === 'HALT' */
  haltCategory?: string;
  /** Exact ungrounded token(s) when halting on UNGROUNDED_PREDICATE */
  ungroundedTokens?: readonly string[];
  /** True when output came from a quarantined sandbox tool (e.g. /neural) outside the TCB */
  quarantined?: boolean;
  paragraphResults?: ParagraphSentenceSummary[];
  correspondenceDraft?: CorrespondenceDraft;
  structuredArtifact?: StructuredArtifactOutput;
}

export interface MizanParagraphResult {
  status: 'VERIFIED' | 'HALT';
  sentenceCount: number;
  verifiedCount: number;
  haltedCount: number;
  sentences: ParagraphSentenceSummary[];
  merkleRoot: string;
  newState: MizanEngineState;
  durationMs: number;
}

export interface MizanStateBundle {
  schemaVersion: 'mizan-bundle-v1';
  exportedAt: string;
  activePacks: DomainPackId[];
  corpusStats: {
    roots: number;
    properNouns: number;
  };
  ontology: ArabicOntologyPack;
  facts: VerifiedFact[];
  rules: HornRule[];
  quantStore: QuantTemporalStore;
  multiClauseMemory: MultiClauseMemory;
  proofChain: string[];
  merkleRoot: string;
  bundleSha256: string;
}

/**
 * Creates a fresh, deterministic headless Mīzān engine state with optional swappable Domain Packs.
 */
export async function createMizanEngineState(
  packIds: DomainPackId[] = ['general']
): Promise<MizanEngineState> {
  const applied = await applyDomainPacks(packIds, DEFAULT_LEXICON, DEFAULT_ARABIC_ONTOLOGY, []);
  const compiledRules = await compileOntologyToHornRules(applied.ontology, applied.rules);
  const quantStore = createEmptyQuantTemporalStore();
  quantStore.quantRules = [...applied.quantRules];

  let discourseState = createInitialDiscourseState();
  let sitState = discourseState.situationState ?? createEmptySituationState();
  for (const pid of applied.activePacks) {
    if (pid === 'physics' || pid === 'biology') {
      sitState = applyVerifiableAxiomPackToSituationState(sitState, pid);
    }
  }
  discourseState = { ...discourseState, situationState: sitState };

  return {
    activePacks: applied.activePacks,
    corpus: applied.corpus,
    ontology: applied.ontology,
    facts: [],
    rules: compiledRules,
    discourseState,
    quantStore,
    multiClauseMemory: createEmptyMultiClauseMemory(),
    proofChain: [],
  };
}

/**
 * Switches or stacks Domain Ontology Packs onto an existing headless state while preserving
 * existing verified facts and self-taught rules.
 */
export async function applyPacksToMizanState(
  state: MizanEngineState,
  packIds: DomainPackId[]
): Promise<{ valid: boolean; state: MizanEngineState; errors: string[] }> {
  const applied = await applyDomainPacks(
    packIds,
    DEFAULT_LEXICON,
    DEFAULT_ARABIC_ONTOLOGY,
    state.rules
  );
  if (!applied.valid) {
    return { valid: false, state, errors: applied.errors };
  }
  const compiledRules = await compileOntologyToHornRules(applied.ontology, applied.rules);
  const nextQuantStore: QuantTemporalStore = {
    ...state.quantStore,
    quantRules: [...applied.quantRules],
  };

  let sitState = state.discourseState.situationState ?? createEmptySituationState();
  for (const pid of applied.activePacks) {
    if (pid === 'physics' || pid === 'biology') {
      sitState = applyVerifiableAxiomPackToSituationState(sitState, pid);
    }
  }

  return {
    valid: true,
    errors: [],
    state: {
      ...state,
      activePacks: applied.activePacks,
      corpus: applied.corpus,
      ontology: applied.ontology,
      rules: compiledRules,
      discourseState: { ...state.discourseState, situationState: sitState },
      quantStore: nextQuantStore,
    },
  };
}

function hydrateFactStore(facts: VerifiedFact[]): VerifiedFactStore {
  const store = new VerifiedFactStore();
  const mutable = store as unknown as {
    facts: VerifiedFact[];
    nextSeq: number;
  };
  mutable.facts = [...facts];
  mutable.nextSeq = facts.length + 1;
  return store;
}

function mapMessageStatusToCoreStatus(msg: DialogueMessage): MizanRunStatus {
  if (msg.status === 'VERIFIED') return 'VERIFIED';
  if (msg.status === 'DEDUCED') return 'DEDUCED';
  if (msg.status === 'AWAITING_FACT') return 'AWAITING_FACT';
  if (msg.status === 'OK') return 'OK';
  if (msg.text.includes('AMBIGUOUS_TIE')) return 'AMBIGUOUS_TIE';
  return 'HALT';
}

/**
 * Pure headless entrypoint for Mīzān:
 * `runMizan(input, state) -> { status, restoredArabic, answer, trace, newState, proofHash }`
 *
 * Works identically in Node.js CLI, backend Express routes, Web Workers, or React UI
 * with zero React/DOM dependencies and zero LLM calls.
 */
export async function runMizan(
  input: string,
  state?: MizanEngineState,
  options?: {
    webSotFetcher?: (queryOrUrl: string) => Promise<WebSotFetchResponse>;
    autoformalizerProvider?: AutoformalizerProvider;
  }
): Promise<MizanRunResult> {
  const baseState = state ?? (await createMizanEngineState(['general']));
  const factStore = hydrateFactStore(baseState.facts);
  const proofCache = new ProofCache();

  let nextCorpus = baseState.corpus;
  let nextRules = [...baseState.rules];
  let nextQuantStore = baseState.quantStore;
  let nextMultiMem = baseState.multiClauseMemory;
  let nextFacts = [...baseState.facts];

  const turn = await processDialogueTurn({
    userInput: input,
    state: baseState.discourseState,
    corpus: nextCorpus,
    proofCache,
    facts: nextFacts,
    rules: nextRules,
    ontology: baseState.ontology,
    quantStore: nextQuantStore,
    multiClauseMemory: nextMultiMem,
    webSotFetcher: options?.webSotFetcher,
    autoformalizerProvider: options?.autoformalizerProvider,
    onCommitVerifiedRun: (run, provenance) => {
      const res = factStore.commit(run, provenance);
      nextFacts = factStore.getAll();
      return {
        committedFact: res.fact,
        duplicate: res.duplicate,
        updatedFacts: nextFacts,
        contradiction: res.contradiction,
        contradictionReason: res.reason,
      };
    },
    onCorpusUpdated: (c) => {
      nextCorpus = c;
    },
    onRuleCompiled: (rule) => {
      if (!nextRules.some((r) => r.id === rule.id)) {
        nextRules = [...nextRules, rule];
      }
    },
    onQuantStoreUpdated: (qs) => {
      nextQuantStore = qs;
    },
    onMultiClauseMemoryUpdated: (mc) => {
      nextMultiMem = mc;
    },
  });

  if (turn.nextQuantStore) nextQuantStore = turn.nextQuantStore;
  if (turn.nextMultiClauseMemory) nextMultiMem = turn.nextMultiClauseMemory;

  const proofHash =
    turn.assistantMessage.proofHash ??
    (await sha256Hex(canonicalStringify({ input, text: turn.assistantMessage.text })));

  const newState: MizanEngineState = {
    activePacks: baseState.activePacks,
    corpus: nextCorpus,
    ontology: baseState.ontology,
    facts: nextFacts,
    rules: nextRules,
    discourseState: turn.nextState,
    quantStore: nextQuantStore,
    multiClauseMemory: nextMultiMem,
    proofChain: [...baseState.proofChain, proofHash],
  };

  const rawStatus = mapMessageStatusToCoreStatus(turn.assistantMessage);
  const validCertificate = isValidProofCertificate(turn.assistantMessage.proofCertificate)
    ? turn.assistantMessage.proofCertificate
    : undefined;
  // TCB Invariant: non-quarantined reasoning verdicts of VERIFIED/DEDUCED must carry a valid ProofCertificate
  const enforcedStatus: MizanRunStatus =
    (rawStatus === 'VERIFIED' || rawStatus === 'DEDUCED') &&
    !validCertificate &&
    !turn.assistantMessage.quarantined &&
    turn.assistantMessage.speechAct !== 'TOOL_COMMAND'
      ? 'HALT'
      : rawStatus;

  return {
    status: enforcedStatus,
    restoredArabic: turn.assistantMessage.arabicText ?? turn.assistantMessage.arabicIR ?? null,
    answer: turn.assistantMessage.text,
    trace: turn.assistantMessage.thinkingTrace ?? null,
    newState,
    proofHash,
    proofCertificate: validCertificate,
    haltCategory:
      turn.assistantMessage.haltCategory ??
      (enforcedStatus === 'HALT' && rawStatus !== 'HALT' ? 'MISSING_PROOF_CERTIFICATE' : undefined),
    ungroundedTokens: turn.assistantMessage.ungroundedTokens,
    quarantined: turn.assistantMessage.quarantined,
    paragraphResults: turn.paragraphResults,
    correspondenceDraft: turn.assistantMessage.correspondenceDraft,
    structuredArtifact: turn.assistantMessage.structuredArtifact,
  };
}

/**
 * Executes a multi-sentence Arabic or bilingual paragraph sequentially through the
 * Discourse State Machine and seals the entire execution under a single Merkle Root SHA-256.
 */
export async function runMizanParagraph(
  paragraph: string,
  state?: MizanEngineState
): Promise<MizanParagraphResult> {
  const t0 = performance.now();
  let curState = state ?? (await createMizanEngineState(['general']));
  const rawSentences = splitArabicParagraph(paragraph);
  const sentences: ParagraphSentenceSummary[] = [];

  for (let i = 0; i < rawSentences.length; i++) {
    const sent = rawSentences[i];
    const res = await runMizan(sent, curState);
    curState = res.newState;
    sentences.push({
      index: i + 1,
      input: sent,
      status:
        res.status === 'VERIFIED'
          ? 'VERIFIED'
          : res.status === 'DEDUCED'
            ? 'DEDUCED'
            : res.status === 'AWAITING_FACT'
              ? 'AWAITING_FACT'
              : res.status === 'OK'
                ? 'OK'
                : 'HALTED',
      restoredArabic: res.restoredArabic ?? undefined,
      answer: res.answer,
      proofHash: res.proofHash,
    });
  }

  const merkleRoot = await computeMerkleRoot(sentences.map((s) => s.proofHash));
  const haltedCount = sentences.filter((s) => s.status === 'HALTED').length;
  const verifiedCount = sentences.length - haltedCount;
  const durationMs = Number(Math.max(0.01, performance.now() - t0).toFixed(2));

  return {
    status: haltedCount === 0 ? 'VERIFIED' : 'HALT',
    sentenceCount: sentences.length,
    verifiedCount,
    haltedCount,
    sentences,
    merkleRoot,
    newState: {
      ...curState,
      proofChain: [...curState.proofChain, merkleRoot],
    },
    durationMs,
  };
}

/**
 * Exports the entire deterministic engine state (KB, active rules, ontology, active packs,
 * quantitative/temporal store, multi-clause links, and SHA-256 Merkle chain) as a verifiable JSON bundle.
 */
export async function exportMizanStateBundle(state: {
  activePacks: DomainPackId[];
  corpus: LexiconCorpus;
  ontology: ArabicOntologyPack;
  facts: VerifiedFact[];
  rules: HornRule[];
  quantStore: QuantTemporalStore;
  multiClauseMemory: MultiClauseMemory;
  proofChain?: string[];
}): Promise<MizanStateBundle> {
  const factHashes = state.facts.map((f) => f.proofHash);
  const quantHashes = [
    ...state.quantStore.quantFacts.map((f) => f.proofHash),
    ...state.quantStore.temporalEdges.map((e) => e.proofHash),
  ];
  const mcHashes = [
    ...state.multiClauseMemory.epistemicLinks.map((e) => e.proofHash),
    ...state.multiClauseMemory.causalLinks.map((c) => c.proofHash),
    ...state.multiClauseMemory.relativeBindings.map((r) => r.proofHash),
  ];
  const fullChain =
    state.proofChain && state.proofChain.length > 0
      ? state.proofChain
      : [...factHashes, ...quantHashes, ...mcHashes];
  const merkleRoot = await computeMerkleRoot(fullChain);

  const corePayload = {
    schemaVersion: 'mizan-bundle-v1' as const,
    activePacks: state.activePacks,
    corpusStats: {
      roots: state.corpus.roots.length,
      properNouns: state.corpus.proper_nouns.length,
    },
    ontology: state.ontology,
    facts: state.facts,
    rules: state.rules,
    quantStore: state.quantStore,
    multiClauseMemory: state.multiClauseMemory,
    proofChain: fullChain,
    merkleRoot,
  };

  const bundleSha256 = await sha256Hex(canonicalStringify(corePayload));
  return {
    ...corePayload,
    exportedAt: new Date().toISOString(),
    bundleSha256,
  };
}
