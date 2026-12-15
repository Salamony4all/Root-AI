/**
 * Mīzān Closed-Loop Autonomous Self-Development Engine (ZERO-LLM, 100% Pure CPU)
 *
 * Orchestrates iterative self-improvement cycles uniting Mīzān's symbolic and neural subsystems:
 *   Cycle k:
 *     1. Symbolic Discovery: Inductive Horn Rule Mining (discoverInductiveRules + Gatekeeper)
 *        & safe Root-Graph Seed Relational Growth (addRelationalBridgeToSeedStore, OPPOSES-guarded).
 *     2. Neural Self-Training: Backpropagation + Adam over live KB facts, ontology entailments,
 *        mined rules, and prior cycles' Gatekeeper-verified self-play outputs.
 *     3. Neuro-Symbolic Self-Play: Samples continuations with Root-Graph Structural Attention,
 *        audits with the Ontology OPPOSES guard, scores via the 10-rule Fluency Critic, and feeds
 *        refined verified outputs back into the next cycle's curriculum.
 *     4. Monotonic Acceptance Guard: Snapshots Float32 weights prior to each cycle and rolls
 *        back automatically if cross-entropy loss destabilizes, sealing the full trajectory
 *        with a cryptographic SHA-256 proof.
 */

import { ArabicOntologyPack, DEFAULT_ARABIC_ONTOLOGY } from './arabicOntology';
import { buildDictionaryEnrichedCorpus } from './dictionary';
import { VerifiedFact } from './factStore';
import { critiqueResponseDraft, runFluencyRefinementLoop, runSealedFluencyLoop } from './fluencyLoop';
import { HornRule } from './generalReasoner';
import { LexiconCorpus, stripDiacritics } from './lexicon';
import { canonicalStringify, sha256Hex } from './proof';
import { discoverInductiveRules } from './reasoner';
import {
  RootGraphNeuralTrace,
  RootGraphNeuralTransformer,
  SerializedRootGraphSnapshot,
} from './rootGraphTransformer';
import {
  addRelationalBridgeToSeedStore,
  extractGeneralizedOpenSeeds,
  SeedKnowledgeStore,
} from './seedGenerator';
import {
  extractSkillTrainingSentences,
  InstalledMarkdownSkill,
} from './skillMdAdapter';
import { buildMasterDistillationCorpus } from './curriculumTrainer';
import {
  CriticalBalanceRegime,
  CriticalControlAction,
  evaluateCriticalBalance,
  inducePrimeLawsByGcd,
  stabilizeTowardsCriticalLine,
} from './criticalBalance';

export interface SelfDevelopRequest {
  cycles: number;
  focusTopic?: string;
}

export interface SelfDevelopCycleRecord {
  cycle: number;
  lossBefore: number;
  lossAfter: number;
  perplexityAfter: number;
  activeVocabSize: number;
  newRulesMined: number;
  newEdgesGrown: number;
  gatekeeperVerified: number;
  gatekeeperTotal: number;
  meanFluencyBefore: number;
  meanFluencyAfter: number;
  reinforcedExamplesAdded: number;
  rolledBack: boolean;
  /** Al-Mīzān critical-line governance telemetry for this cycle */
  mizanSigmaBefore?: number;
  mizanSigmaAfter?: number;
  mizanDefectAfter?: number;
  mizanRegime?: CriticalBalanceRegime;
  mizanAction?: CriticalControlAction;
  rulesPruned?: number;
  cycleSha256: string;
}

export interface SelfDevelopLoopTrace {
  cyclesRequested: number;
  cyclesCompleted: number;
  focusTopic?: string;
  initialLoss: number;
  finalLoss: number;
  lossDelta: number;
  initialFluency: number;
  finalFluency: number;
  totalNewRulesMined: number;
  totalNewEdgesGrown: number;
  totalSelfPlayReinforced: number;
  rollbacksTriggered: number;
  activeVocabSize: number;
  parameterCount: number;
  /** Al-Mīzān critical-line trajectory across self-development cycles */
  initialSigma?: number;
  finalSigma?: number;
  mizanDefectDelta?: number;
  totalRulesPruned?: number;
  cycleHistory: SelfDevelopCycleRecord[];
  minedRuleNotations: string[];
  modelSha256: string;
  loopSha256: string;
}

export interface SelfDevelopLoopResult {
  language: 'EN' | 'AR';
  arabicHeadline: string;
  finalVerifiedResponse: string;
  trace: SelfDevelopLoopTrace;
  neuralTrace: RootGraphNeuralTrace;
  snapshot: SerializedRootGraphSnapshot;
  updatedModel: RootGraphNeuralTransformer;
  newRules: HornRule[];
  updatedSeedStore: SeedKnowledgeStore;
  proofHash: string;
}

const CORE_CURRICULUM_SEEDS: ReadonlyArray<string> = [
  'Classical Arabic roots encode semantic actions deterministically.',
  'Root graphs guide neural attention toward coherent verified reasoning.',
  'Ontology bridges link writing to knowing and studying to understanding.',
  'Symbolic Gatekeepers halt contradictions before committing verified proofs.',
  'الطالب كتب الدرس وفهم العلم.',
  'القراءة الصحيحة تقود إلى الفهم والبرهان.',
];

/**
 * Parses `/loop develop`, `/develop`, `/evolve`, or natural phrases like "loop develop".
 */
export function parseSelfDevelopRequest(rawInput: string): SelfDevelopRequest | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  // Slash commands: `/loop develop [cycles] [topic]`, `/loop-develop [cycles] [topic]`, `/develop [cycles] [topic]`, `/evolve [cycles] [topic]`
  const slashMatch = trimmed.match(
    /^\/(?:loop[-_\s]+develop|develop|evolve|self[-_]?(?:develop|train)|loop)(?:\s+(.*))?$/is
  );
  if (slashMatch) {
    const rest = (slashMatch[1] ?? '').trim();
    const numMatch = rest.match(/^(\d+)(?:\s+(.*))?$/);
    if (numMatch) {
      const cycles = Math.max(2, Math.min(8, Number.parseInt(numMatch[1], 10) || 3));
      const focusTopic = (numMatch[2] ?? '').trim() || undefined;
      return { cycles, focusTopic };
    }
    return {
      cycles: 3,
      focusTopic: rest || undefined,
    };
  }

  // Natural language commands: "loop develop", "run development loop", "self develop on Arabic logic"
  const natMatch = trimmed.match(
    /^(?:(?:run|start|execute|do)\s+)?(?:(?:a|the)\s+)?(?:loop\s+develop|develop(?:ment)?\s+loop|self[- ]?develop(?:ment)?(?:\s+loop)?|auto[- ]?evolve)(?:\s+(?:for\s+)?(\d+)\s+(?:cycles?|iterations?|rounds?))?(?:\s+(?:on|about|for)\s+(.+))?[.!?]*$/i
  );
  if (natMatch) {
    const cycles = natMatch[1]
      ? Math.max(2, Math.min(8, Number.parseInt(natMatch[1], 10) || 3))
      : 3;
    const focusTopic = natMatch[2]?.trim() || undefined;
    return { cycles, focusTopic };
  }

  return null;
}

function isOpposedPair(
  rootA: string,
  rootB: string,
  ontology: ArabicOntologyPack
): boolean {
  const a = stripDiacritics(rootA);
  const b = stripDiacritics(rootB);
  if (a === b) return false;
  return ontology.verbBridges.some(
    (br) =>
      br.kind === 'OPPOSES' &&
      ((stripDiacritics(br.fromRoot) === a && stripDiacritics(br.toRoot) === b) ||
        (stripDiacritics(br.fromRoot) === b && stripDiacritics(br.toRoot) === a))
  );
}

function buildDynamicCurriculum(params: {
  facts: VerifiedFact[];
  rules: HornRule[];
  ontology: ArabicOntologyPack;
  seedStore: SeedKnowledgeStore;
  focusTopic?: string;
  installedSkills?: InstalledMarkdownSkill[];
}): string[] {
  const docs: string[] = [];
  const seen = new Set<string>();
  const pushDoc = (s: string) => {
    const clean = s.replace(/\s+/g, ' ').trim();
    if (clean.length < 6) return;
    const key = clean.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      docs.push(clean);
    }
  };

  if (params.focusTopic) {
    const plan = extractGeneralizedOpenSeeds(params.focusTopic, params.seedStore);
    if (plan && plan.allSeeds.length > 0) {
      pushDoc(`${params.focusTopic} connects ${plan.allSeeds.slice(0, 3).join(' and ')} under verified logic.`);
    } else {
      pushDoc(`${params.focusTopic} guides deterministic root reasoning.`);
    }
  }

  for (const fact of params.facts.slice(-6)) {
    pushDoc(fact.sentence);
  }

  for (const rule of params.rules.filter((r) => r.enabled).slice(0, 4)) {
    if (rule.arabicRule) pushDoc(rule.arabicRule);
  }

  for (const bridge of params.ontology.verbBridges.filter((b) => b.kind === 'ENTAILS').slice(0, 3)) {
    pushDoc(`${bridge.description}`);
  }

  for (const sub of params.ontology.subsumptions.slice(0, 3)) {
    pushDoc(`A ${sub.childGloss} is a ${sub.parentGloss}.`);
    pushDoc(`${sub.childArabic} من جنس ${sub.parentArabic}.`);
  }

  for (const concept of params.seedStore.grownConcepts.slice(-3)) {
    if (concept.extractSnippet) {
      pushDoc(`${concept.term}: ${concept.extractSnippet.slice(0, 120)}`);
    } else {
      pushDoc(`${concept.term} connects to ${concept.arabicSurface}.`);
    }
  }

  if (params.installedSkills && params.installedSkills.length > 0) {
    const skillDocs = extractSkillTrainingSentences(params.installedSkills, params.ontology);
    for (const sd of skillDocs.slice(0, 6)) {
      pushDoc(sd);
    }
  }

  for (const core of CORE_CURRICULUM_SEEDS) {
    pushDoc(core);
  }

  for (const distilled of buildMasterDistillationCorpus({
    facts: params.facts,
    rules: params.rules,
    ontology: params.ontology,
    seedStore: params.seedStore,
    installedSkills: params.installedSkills,
    extraTopics: params.focusTopic ? [params.focusTopic] : [],
    maxSequences: 16,
  })) {
    pushDoc(distilled);
  }

  return docs.slice(0, 22);
}

/**
 * Executes an autonomous N-cycle Neuro-Symbolic Self-Development Loop on CPU.
 */
export async function runSelfDevelopmentLoop(params: {
  model: RootGraphNeuralTransformer;
  corpus: LexiconCorpus;
  ontology?: ArabicOntologyPack;
  facts: VerifiedFact[];
  rules: HornRule[];
  seedStore: SeedKnowledgeStore;
  cycles?: number;
  focusTopic?: string;
  installedSkills?: InstalledMarkdownSkill[];
}): Promise<SelfDevelopLoopResult> {
  const ontology = params.ontology ?? DEFAULT_ARABIC_ONTOLOGY;
  const enriched = buildDictionaryEnrichedCorpus(params.corpus);
  const numCycles = Math.max(2, Math.min(8, params.cycles ?? 3));
  const isAr = Boolean(params.focusTopic && /[\u0600-\u06FF]/.test(params.focusTopic));
  const language: 'EN' | 'AR' = isAr ? 'AR' : 'EN';

  let workingModel = params.model;
  let workingRules = [...params.rules];
  let workingSeedStore: SeedKnowledgeStore = {
    ...params.seedStore,
    grownConcepts: [...params.seedStore.grownConcepts],
    dynamicEdges: [...params.seedStore.dynamicEdges],
  };
  const discoveredRules: HornRule[] = [];
  const minedRuleNotations: string[] = [];
  const reinforcedSelfPlayBuffer: string[] = [];

  const baseCurriculum = buildDynamicCurriculum({
    facts: params.facts,
    rules: workingRules,
    ontology,
    seedStore: workingSeedStore,
    focusTopic: params.focusTopic,
    installedSkills: params.installedSkills,
  });

  const probePrompts: string[] = [
    params.focusTopic ? params.focusTopic : 'Arabic roots',
    'Root graphs verify',
    'الطالب كتب',
  ];

  const cycleHistory: SelfDevelopCycleRecord[] = [];
  let initialLoss = workingModel.lastTrainingLoss || 0;
  let initialFluency = 0;
  let finalFluency = 0;
  let totalNewRulesMined = 0;
  let totalNewEdgesGrown = 0;
  let totalSelfPlayReinforced = 0;
  let totalRulesPruned = 0;
  let rollbacksTriggered = 0;
  let lastGenResult: Awaited<ReturnType<RootGraphNeuralTransformer['generateVerifiedOutput']>> | null =
    null;

  const initialBalanceReport = evaluateCriticalBalance({
    corpus: enriched,
    facts: params.facts,
    rules: workingRules,
  });

  for (let c = 1; c <= numCycles; c++) {
    const preCycleSnapshot = workingModel.exportSnapshot();

    // 0. Al-Mīzān Critical-Line Governor: evaluate σ before symbolic expansion/compression
    const balanceBefore = evaluateCriticalBalance({
      corpus: enriched,
      facts: params.facts,
      rules: workingRules,
    });
    const mizanAction = balanceBefore.policy.action;

    // 1. Symbolic Knowledge Discovery OR Homeostatic Prime-Basis Compression
    let newRulesThisCycle = 0;
    let newEdgesThisCycle = 0;
    let rulesPrunedThisCycle = 0;

    if (mizanAction === 'COMPRESS_AND_PRUNE') {
      // System drifted into EXPLOSION (σ > 0.62): prune prime-equivalent/subsumed redundant rules
      // and suppress speculative expansion until equilibrium returns to σ* = 0.5
      const rebal = await stabilizeTowardsCriticalLine({
        corpus: enriched,
        facts: params.facts,
        rules: workingRules,
      });
      workingRules = [...rebal.nextRules];
      rulesPrunedThisCycle = rebal.prunedHornRuleIds.length;
      totalRulesPruned += rulesPrunedThisCycle;
    } else {
      // minSupport = 2 on COLLAPSE/CRITICAL_BALANCE; tighten to 3 when drifting near EXPLOSION (σ > 0.56)
      const minSupport = balanceBefore.sigma > 0.56 ? 3 : 2;
      const minedCandidates = await discoverInductiveRules(
        params.facts,
        workingRules,
        enriched,
        minSupport
      );
      for (const cand of minedCandidates) {
        if (cand.gatekeeper.status !== 'ACCEPTED' || !cand.gatekeeper.rule) continue;
        const sealedRule = cand.gatekeeper.rule;
        const alreadyExists = workingRules.some(
          (r) =>
            r.premiseRoot === cand.premiseRoot &&
            r.consequentRoot === cand.consequentRoot &&
            r.kind === sealedRule.kind
        );
        if (!alreadyExists) {
          workingRules.push(sealedRule);
          discoveredRules.push(sealedRule);
          minedRuleNotations.push(cand.formalNotation);
          newRulesThisCycle++;
          totalNewRulesMined++;
        }
      }

      // Also factor out shared Arabic-root prime laws via exact BigInt GCD (Riemann–Al-Mīzān governed)
      const gcdRes = await inducePrimeLawsByGcd({
        corpus: enriched,
        facts: params.facts,
        rules: workingRules,
        minSupport,
        maxNewLaws: 2,
      });
      for (const gcdRule of gcdRes.inducedHornRules) {
        const alreadyExists = workingRules.some(
          (r) =>
            r.premiseRoot === gcdRule.premiseRoot &&
            r.consequentRoot === gcdRule.consequentRoot &&
            r.kind === gcdRule.kind
        );
        if (!alreadyExists) {
          workingRules.push(gcdRule);
          discoveredRules.push(gcdRule);
          minedRuleNotations.push(gcdRule.formalNotation);
          newRulesThisCycle++;
          totalNewRulesMined++;
        }
      }

      // Grow up to 2 safe relational edges per cycle between co-occurring roots
      const edgesBefore = workingSeedStore.dynamicEdges.length;
      const docRoots = Array.from(
        new Set(
          baseCurriculum
            .flatMap((doc) => workingModel.encodeText(doc, enriched, false, false))
            .map((id) => workingModel.getVocabulary()[id] ?? '')
            .filter(Boolean)
            .map((tok) => {
              const ids = workingModel.encodeText(tok, enriched, false, false);
              return ids[0] !== undefined ? tok : '';
            })
        )
      );
      void docRoots; // keep reference clean; inspect workingModel.tokenRoots via bridge scan
      const activeVocabRoots = Array.from(
        new Set(
          baseCurriculum
            .slice(0, 4)
            .flatMap((doc) =>
              doc
                .split(/\s+/)
                .map((w) => {
                  const hit = ontology.verbBridges.find((b) =>
                    b.name.toLowerCase().includes(w.toLowerCase())
                  );
                  return hit?.fromRoot ?? null;
                })
                .filter((r): r is string => Boolean(r))
            )
        )
      );
      if (activeVocabRoots.length >= 2) {
        const rA = activeVocabRoots[0];
        const rB = activeVocabRoots[1];
        if (!isOpposedPair(rA, rB, ontology)) {
          workingSeedStore = addRelationalBridgeToSeedStore({
            rootA: rA,
            rootB: rB,
            store: workingSeedStore,
          });
        }
      }
      newEdgesThisCycle = Math.max(0, workingSeedStore.dynamicEdges.length - edgesBefore);
      totalNewEdgesGrown += newEdgesThisCycle;
    }

    // 2. Neural Self-Training Epoch on CPU
    const cycleDocs = [...baseCurriculum, ...reinforcedSelfPlayBuffer.slice(-4)].slice(0, 14);
    const trainReport = await workingModel.trainOnDocuments({
      documents: cycleDocs,
      corpus: enriched,
      ontology,
      seedStore: workingSeedStore,
      epochs: 4,
      learningRate: 0.025,
    });

    if (c === 1 && initialLoss === 0) {
      initialLoss = trainReport.initialLoss;
    }
    const lossBefore = trainReport.initialLoss;
    const lossAfter = trainReport.finalLoss;
    const perplexityAfter = Number(Math.exp(Math.min(8, lossAfter)).toFixed(2));

    // 3. Monotonic Rollback Safety Guard
    let rolledBack = false;
    if (!Number.isFinite(lossAfter) || (lossBefore > 0.05 && lossAfter > lossBefore * 1.25 + 0.1)) {
      const restored = RootGraphNeuralTransformer.importSnapshot(preCycleSnapshot);
      if (restored) {
        workingModel = restored;
        rolledBack = true;
        rollbacksTriggered++;
      }
    }

    // 4. Neuro-Symbolic Self-Play + 10-Rule Fluency Critique & Refinement
    const probePrompt = probePrompts[(c - 1) % probePrompts.length];
    const genRes = await workingModel.generateVerifiedOutput({
      prompt: probePrompt,
      corpus: enriched,
      ontology,
      facts: params.facts,
      seedStore: workingSeedStore,
      numCandidates: 3,
    });
    lastGenResult = genRes;

    const verifiedCands = genRes.trace.candidateAudits.filter(
      (a) => a.symbolicStatus === 'VERIFIED'
    );
    const meanFluencyBefore =
      verifiedCands.length > 0
        ? Math.round(
            verifiedCands.reduce((acc, cur) => acc + cur.fluencyScore, 0) / verifiedCands.length
          )
        : 0;

    let fluencyAfterSum = 0;
    let fluencyAfterCount = 0;
    let reinforcedAdded = 0;

    for (const cand of verifiedCands) {
      const candIsAr = /[\u0600-\u06FF]/.test(cand.generatedText);
      const refined = runFluencyRefinementLoop({
        language: candIsAr ? 'AR' : 'EN',
        intent: 'GENERAL_RESPONSE',
        userPrompt: probePrompt,
        rawDraft: cand.generatedText,
        ontology,
      });
      const refinedScore = critiqueResponseDraft(refined.finalText, {
        language: candIsAr ? 'AR' : 'EN',
        intent: 'GENERAL_RESPONSE',
        userPrompt: probePrompt,
        rawDraft: refined.finalText,
        ontology,
      }).score;
      fluencyAfterSum += Math.max(cand.fluencyScore, refinedScore);
      fluencyAfterCount++;

      // Feed improved Gatekeeper-verified outputs back into next cycle's training buffer
      if (
        refined.finalText.trim().length >= 12 &&
        !reinforcedSelfPlayBuffer.includes(refined.finalText.trim())
      ) {
        reinforcedSelfPlayBuffer.push(refined.finalText.trim());
        reinforcedAdded++;
        totalSelfPlayReinforced++;
      }
    }

    const meanFluencyAfter =
      fluencyAfterCount > 0 ? Math.round(fluencyAfterSum / fluencyAfterCount) : meanFluencyBefore;

    if (c === 1) initialFluency = meanFluencyBefore;
    finalFluency = meanFluencyAfter;

    const balanceAfter = evaluateCriticalBalance({
      corpus: enriched,
      facts: params.facts,
      rules: workingRules,
    });

    const cycleSha256 = await sha256Hex(
      canonicalStringify({
        cycle: c,
        lossBefore,
        lossAfter,
        perplexityAfter,
        newRulesThisCycle,
        newEdgesThisCycle,
        rulesPrunedThisCycle,
        mizanSigmaAfter: balanceAfter.sigma,
        meanFluencyAfter,
        rolledBack,
      })
    );

    cycleHistory.push({
      cycle: c,
      lossBefore,
      lossAfter,
      perplexityAfter,
      activeVocabSize: workingModel.activeVocabSize,
      newRulesMined: newRulesThisCycle,
      newEdgesGrown: newEdgesThisCycle,
      gatekeeperVerified: verifiedCands.length,
      gatekeeperTotal: genRes.trace.candidateAudits.length,
      meanFluencyBefore,
      meanFluencyAfter,
      reinforcedExamplesAdded: reinforcedAdded,
      rolledBack,
      mizanSigmaBefore: balanceBefore.sigma,
      mizanSigmaAfter: balanceAfter.sigma,
      mizanDefectAfter: balanceAfter.defect,
      mizanRegime: balanceAfter.regime,
      mizanAction,
      rulesPruned: rulesPrunedThisCycle,
      cycleSha256,
    });
  }

  const finalBalanceReport = evaluateCriticalBalance({
    corpus: enriched,
    facts: params.facts,
    rules: workingRules,
  });
  const mizanDefectDelta = Number(
    (finalBalanceReport.defect - initialBalanceReport.defect).toFixed(4)
  );

  const finalSnapshot = workingModel.exportSnapshot();
  const finalLoss = cycleHistory[cycleHistory.length - 1]?.lossAfter ?? workingModel.lastTrainingLoss;
  const lossDelta = Number((finalLoss - initialLoss).toFixed(4));
  const modelSha256 = await sha256Hex(
    canonicalStringify({
      trainedEpochs: workingModel.trainedEpochs,
      activeVocabSize: workingModel.activeVocabSize,
      finalLoss,
      cycleHistory: cycleHistory.map((h) => h.cycleSha256),
    })
  );
  const loopSha256 = await sha256Hex(
    canonicalStringify({
      mode: 'AUTONOMOUS_SELF_DEVELOPMENT_LOOP',
      cycles: numCycles,
      focusTopic: params.focusTopic ?? null,
      initialLoss,
      finalLoss,
      totalNewRulesMined,
      totalNewEdgesGrown,
      totalRulesPruned,
      totalSelfPlayReinforced,
      rollbacksTriggered,
      finalSigma: finalBalanceReport.sigma,
      modelSha256,
    })
  );

  const trace: SelfDevelopLoopTrace = {
    cyclesRequested: numCycles,
    cyclesCompleted: cycleHistory.length,
    focusTopic: params.focusTopic,
    initialLoss,
    finalLoss,
    lossDelta,
    initialFluency,
    finalFluency,
    totalNewRulesMined,
    totalNewEdgesGrown,
    totalSelfPlayReinforced,
    rollbacksTriggered,
    activeVocabSize: workingModel.activeVocabSize,
    parameterCount: workingModel.totalParams,
    initialSigma: initialBalanceReport.sigma,
    finalSigma: finalBalanceReport.sigma,
    mizanDefectDelta,
    totalRulesPruned,
    cycleHistory,
    minedRuleNotations,
    modelSha256,
    loopSha256,
  };

  const neuralTrace: RootGraphNeuralTrace = lastGenResult?.trace ?? {
    parameterCount: workingModel.totalParams,
    activeVocabSize: workingModel.activeVocabSize,
    trainedEpochs: workingModel.trainedEpochs,
    trainedSequences: workingModel.trainedSequences,
    lastTrainingLoss: finalLoss,
    lossHistory: workingModel.lossHistory,
    perplexity: Number(Math.exp(Math.min(8, finalLoss)).toFixed(2)),
    topAttentionEdges: [],
    candidateAudits: [],
    gatekeeperStatus: 'VERIFIED',
    modelSha256,
  };

  const rawDraft =
    language === 'AR'
      ? `أتممتُ ${cycleHistory.length} دورات تطوير ذاتي عصبي-رمزي (${workingModel.totalParams.toLocaleString()} معاملاً)، فانخفضت الخسارة من ${initialLoss} إلى ${finalLoss} مع تعزيز ${totalSelfPlayReinforced} مخرجاً موثقاً وتعدين ${totalNewRulesMined} قاعدة منطقية.`
      : `I completed ${cycleHistory.length} autonomous self-development cycle(s) on CPU (${workingModel.totalParams.toLocaleString()} Float32 weights, ${workingModel.activeVocabSize} vocab tokens), driving cross-entropy loss from ${initialLoss} to ${finalLoss}. Across self-play, the Gatekeeper reinforced ${totalSelfPlayReinforced} fluency-refined output(s), mined ${totalNewRulesMined} Horn rule(s), grew ${totalNewEdgesGrown} root edge(s), and triggered ${rollbacksTriggered} safety rollback(s).`;

  const sealed = await runSealedFluencyLoop({
    language,
    intent: 'GENERAL_RESPONSE',
    userPrompt: params.focusTopic ? `/loop develop ${params.focusTopic}` : '/loop develop',
    rawDraft,
    ontology,
  });

  return {
    language,
    arabicHeadline: `تَطْوِيرُ الْحَلْقَةِ الذَّاتِيَّةِ (${cycleHistory.length} دَوْرَاتٍ · ن-م-و)`,
    finalVerifiedResponse: sealed.finalText,
    trace,
    neuralTrace,
    snapshot: finalSnapshot,
    updatedModel: workingModel,
    newRules: discoveredRules,
    updatedSeedStore: workingSeedStore,
    proofHash: loopSha256,
  };
}
