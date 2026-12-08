/**
 * Mīzān Offline / On-Demand Curriculum Distillation Engine (Zero-LLM, CPU Deterministic)
 *
 * Synthesizes a structured bilingual & morphological curriculum spanning:
 *   - Classical Arabic Form I–X triliteral root families (testing Root+Pattern generalization)
 *   - Kāna / Inna / VSO / Nominal IS_A verified grammar clauses
 *   - Ontology ENTAILS / IS_A deductive chains
 *   - Live VerifiedFactStore premises, mined Horn rules, & installed .md skill directives
 *
 * Trains the factored RootGraphNeuralTransformer cleanly with monotonic snapshot rollback
 * and seals the resulting model checkpoint with SHA-256.
 */

import { ArabicOntologyPack, DEFAULT_ARABIC_ONTOLOGY } from './arabicOntology';
import { BILINGUAL_DICTIONARY_ENTRIES, buildDictionaryEnrichedCorpus } from './dictionary';
import { VerifiedFact } from './factStore';
import { HornRule } from './generalReasoner';
import { LexiconCorpus } from './lexicon';
import { canonicalStringify, sha256Hex } from './proof';
import {
  DEFAULT_ROOT_GRAPH_CONFIG,
  RootGraphNeuralTransformer,
  SerializedRootGraphSnapshot,
} from './rootGraphTransformer';
import { SeedKnowledgeStore } from './seedGenerator';
import { extractSkillTrainingSentences, InstalledMarkdownSkill } from './skillMdAdapter';

export interface CurriculumDistillationReport {
  curriculumSize: number;
  epochsRun: number;
  initialLoss: number;
  finalLoss: number;
  lossHistory: number[];
  perplexity: number;
  activeVocabSize: number;
  sharedRootCount: number;
  sharedPatternCount: number;
  rolledBack: boolean;
  durationMs: number;
  checkpointSha256: string;
  sampleGeneratedEn: string;
  sampleGeneratedAr: string;
  updatedModel: RootGraphNeuralTransformer;
  snapshot: SerializedRootGraphSnapshot;
}

const MORPHOLOGY_DISTILLATION_SEQUENCES: ReadonlyArray<string> = [
  'الطالب كتب الدرس وفهم العلم.',
  'الكاتب يكتب الكتاب بدقة ومنطق.',
  'المكتوب محفوظ في قاعدة المعرفة الموثقة.',
  'كان الطالب مجتهدا في الدرس.',
  'إن العلم نور يهدي العقل إلى الحق.',
  'العالم يعلم التلميذ قواعد النحو والمنطق.',
  'تعلّم الطالب الصرف واشتق الجذور الثلاثية.',
  'الميزان يحلل الجذر والوزن دون هلوسة.',
  'القواعد المنطقية تستنتج الحقائق من المقدمات الموثقة.',
  'المنطق الصوري يرفض التناقض ويثبت البرهان.',
  'The student wrote the lesson and understood the science.',
  'The writer writes clear verified books with logic.',
  'The student was diligent in the verified study session.',
  'Writing the lesson entails knowing the lesson deterministically.',
  'Arabic roots connect inflected words through shared semantic geometry.',
  'Factored morphological embeddings unify root pattern and grammatical role.',
  'Constrained beam decoding blocks ontology contradictions before sampling.',
  'Every verified claim receives a cryptographic proof hash on CPU.',
  'Typed AST parsers compile source declarations into grounded semantic claims.',
  'Parameterized queries prevent SQL injection across backend API routes.',
  'Strict TypeScript modules validate runtime inputs before committing state.',
  'Durable memory stores facts rules and neural weights across sessions.',
];

export function buildMasterDistillationCorpus(params: {
  facts?: VerifiedFact[];
  rules?: HornRule[];
  ontology?: ArabicOntologyPack;
  seedStore?: SeedKnowledgeStore;
  installedSkills?: InstalledMarkdownSkill[];
  extraTopics?: string[];
  maxSequences?: number;
}): string[] {
  const ontology = params.ontology ?? DEFAULT_ARABIC_ONTOLOGY;
  const maxSeq = Math.max(12, Math.min(140, params.maxSequences ?? 64));
  const out: string[] = [];
  const seen = new Set<string>();

  const push = (line: string) => {
    const clean = line.replace(/\s+/g, ' ').trim();
    if (clean.length < 6) return;
    const key = clean.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(clean);
    }
  };

  for (const s of MORPHOLOGY_DISTILLATION_SEQUENCES) {
    push(s);
  }

  for (const topic of params.extraTopics ?? []) {
    push(`${topic} connects to verified Arabic root reasoning.`);
  }

  for (const f of (params.facts ?? []).slice(-10)) {
    push(f.sentence);
  }

  for (const r of (params.rules ?? []).filter((rule) => rule.enabled).slice(0, 8)) {
    if (r.arabicRule) push(r.arabicRule);
  }

  for (const bridge of ontology.verbBridges.filter((b) => b.kind === 'ENTAILS').slice(0, 8)) {
    push(bridge.description);
  }

  for (const sub of ontology.subsumptions.slice(0, 3)) {
    push(`A ${sub.childGloss} belongs to the ${sub.parentGloss} class.`);
    push(`${sub.childArabic} من جنس ${sub.parentArabic}.`);
  }

  for (const entry of BILINGUAL_DICTIONARY_ENTRIES.slice(0, 10)) {
    if (entry.englishGlosses[0]) {
      push(`Arabic roots link ${entry.englishGlosses[0]} to verified semantic logic.`);
      push(`الجذور العربية تربط ${entry.arabicSurface} بالبرهان والمنطق.`);
    }
  }

  for (const c of (params.seedStore?.grownConcepts ?? []).slice(-8)) {
    if (c.extractSnippet) push(`${c.term}: ${c.extractSnippet.slice(0, 110)}`);
  }

  if (params.installedSkills && params.installedSkills.length > 0) {
    for (const s of extractSkillTrainingSentences(params.installedSkills, ontology).slice(0, 10)) {
      push(s);
    }
  }

  return out.slice(0, maxSeq);
}

export async function runCurriculumDistillation(params: {
  model?: RootGraphNeuralTransformer;
  corpus: LexiconCorpus;
  ontology?: ArabicOntologyPack;
  facts?: VerifiedFact[];
  rules?: HornRule[];
  seedStore?: SeedKnowledgeStore;
  installedSkills?: InstalledMarkdownSkill[];
  extraTopics?: string[];
  epochs?: number;
  learningRate?: number;
  maxSequences?: number;
}): Promise<CurriculumDistillationReport> {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const ontology = params.ontology ?? DEFAULT_ARABIC_ONTOLOGY;
  const enriched = buildDictionaryEnrichedCorpus(params.corpus);
  const workingModel =
    params.model ?? new RootGraphNeuralTransformer(DEFAULT_ROOT_GRAPH_CONFIG, 1337);

  const curriculum = buildMasterDistillationCorpus({
    facts: params.facts,
    rules: params.rules,
    ontology,
    seedStore: params.seedStore,
    installedSkills: params.installedSkills,
    extraTopics: params.extraTopics,
    maxSequences: params.maxSequences ?? 48,
  });

  const epochs = Math.max(2, Math.min(20, params.epochs ?? 6));
  const preSnapshot = workingModel.exportSnapshot();
  const report = await workingModel.trainOnDocuments({
    documents: curriculum,
    corpus: enriched,
    ontology,
    seedStore: params.seedStore,
    epochs,
    learningRate: params.learningRate ?? 0.025,
  });

  let finalModel = workingModel;
  let rolledBack = false;
  if (
    !Number.isFinite(report.finalLoss) ||
    (report.initialLoss > 0 && report.finalLoss > report.initialLoss * 1.15)
  ) {
    const restored = RootGraphNeuralTransformer.importSnapshot(preSnapshot);
    if (restored) {
      finalModel = restored;
      rolledBack = true;
    }
  }

  const genEn = await finalModel.generateVerifiedOutput({
    prompt: 'Arabic roots guide',
    corpus: enriched,
    ontology,
    facts: params.facts ?? [],
    seedStore: params.seedStore,
    numCandidates: 2,
  });
  const genAr = await finalModel.generateVerifiedOutput({
    prompt: 'الطالب كتب',
    corpus: enriched,
    ontology,
    facts: params.facts ?? [],
    seedStore: params.seedStore,
    numCandidates: 2,
  });

  const factored = finalModel.getFactoredStats();
  const snapshot = finalModel.exportSnapshot();
  const checkpointSha256 = await sha256Hex(
    canonicalStringify({
      mode: 'CURRICULUM_DISTILLATION',
      curriculumSize: curriculum.length,
      epochsRun: report.epochsRun,
      finalLoss: report.finalLoss,
      sharedRoots: factored.activeRoots,
      modelSha: report.modelSha256,
    })
  );

  const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  return {
    curriculumSize: curriculum.length,
    epochsRun: report.epochsRun,
    initialLoss: report.initialLoss,
    finalLoss: report.finalLoss,
    lossHistory: report.lossHistory,
    perplexity: Number(Math.exp(Math.min(8, finalModel.lastTrainingLoss || report.finalLoss)).toFixed(2)),
    activeVocabSize: finalModel.activeVocabSize,
    sharedRootCount: factored.activeRoots,
    sharedPatternCount: factored.activePatterns,
    rolledBack,
    durationMs: Number(Math.max(0.1, t1 - t0).toFixed(2)),
    checkpointSha256,
    sampleGeneratedEn: genEn.generatedContinuation || 'verified logic on CPU',
    sampleGeneratedAr: genAr.generatedContinuation || 'الدرس وفهم العلم',
    updatedModel: finalModel,
    snapshot,
  };
}

export function parseDistillCommand(
  rawInput: string
): { epochs: number; topic?: string } | null {
  const trimmed = rawInput.trim();
  const m = trimmed.match(/^\/(?:distill|pretrain|curriculum)(?:\s+(\d+))?(?:\s+(.*))?$/is);
  if (!m) return null;
  const epochs = m[1] ? Math.max(2, Math.min(16, Number.parseInt(m[1], 10) || 6)) : 6;
  const topic = m[2]?.trim() || undefined;
  return { epochs, topic };
}

let cachedWarmSnapshot: SerializedRootGraphSnapshot | null = null;
let warmInitPromise: Promise<SerializedRootGraphSnapshot> | null = null;

/**
 * Returns a fresh clone of a pre-distilled factored Root-Graph Transformer checkpoint
 * so /neural and fresh sessions warm-start with trained morphological embeddings
 * instead of cold 0-epoch random weights.
 */
export async function getOrCreateWarmDistilledTransformer(
  corpus: LexiconCorpus,
  ontology: ArabicOntologyPack = DEFAULT_ARABIC_ONTOLOGY
): Promise<RootGraphNeuralTransformer> {
  if (!cachedWarmSnapshot) {
    if (!warmInitPromise) {
      warmInitPromise = (async () => {
        const res = await runCurriculumDistillation({
          corpus,
          ontology,
          epochs: 6,
          learningRate: 0.028,
          maxSequences: 32,
        });
        cachedWarmSnapshot = res.snapshot;
        return res.snapshot;
      })();
    }
    cachedWarmSnapshot = await warmInitPromise;
  }
  const cloned = RootGraphNeuralTransformer.importSnapshot(cachedWarmSnapshot);
  return cloned ?? new RootGraphNeuralTransformer(DEFAULT_ROOT_GRAPH_CONFIG, 1337);
}
