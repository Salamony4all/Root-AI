import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArabicOntologyPack,
  compileOntologyToHornRules,
  DEFAULT_ARABIC_ONTOLOGY,
} from './engine/arabicOntology';
import { DEFAULT_LEXICON, LexiconCorpus } from './engine/lexicon';
import { buildDictionaryEnrichedCorpus } from './engine/dictionary';
import { validateAndImportBulkRootPack } from './engine/lexiconIndex';
import { BULK_ROM_MIN_ROOTS, loadV6RomCorpus, selectTurnCorpus } from './engine/rollout';
import { PipelineRunResult, ProofCache, runVerificationPipeline } from './engine/proof';
import { VerifiedFact, VerifiedFactStore, WebSotProvenance } from './engine/factStore';
import {
  computeInferenceClosure,
  DEFAULT_HORN_RULES,
  HornRule,
  InferenceClosureResult,
} from './engine/generalReasoner';
import { checkRuleActivation, sealRuleList } from './engine/ruleCompiler';
import {
  SynthesizedCodeArtifact,
  toAuditableArtifact,
} from './engine/codeSynthesizer';
import {
  createInitialDiscourseState,
  DialogueMessage,
  DiscourseState,
  getActiveUnifiedLaws,
  InstalledMarkdownSkill,
  ParagraphSentenceSummary,
  processDialogueTurn,
} from './engine/dialogue';
import { applyDomainPacks, DomainPackId } from './engine/domainPacks';
import { createEmptyMultiClauseMemory, MultiClauseMemory } from './engine/multiClause';
import { createEmptyQuantTemporalStore, QuantTemporalStore } from './engine/quantTemporal';
import { RootGraphNeuralTransformer } from './engine/rootGraphTransformer';
import { getOrCreateWarmDistilledTransformer } from './engine/curriculumTrainer';
import {
  buildSealedDurableSnapshot,
  clearDurableSnapshotAll,
  loadBestBrowserAndServerSnapshot,
  MizanDurableSnapshot,
  persistDurableSnapshotAll,
} from './engine/memoryPersistence';
import { DrawerSection, MinimalHeader } from './components/MinimalHeader';
import { MinimalChatView } from './components/MinimalChatView';
import { TestsKbDrawer } from './components/TestsKbDrawer';
import { bytesToBase64 } from './engine/craftInspector';
import { fetchCraftPdfInflate } from './engine/craftRuntime';

export default function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerSection, setDrawerSection] = useState<DrawerSection>('tests');

  const [activePacks, setActivePacks] = useState<DomainPackId[]>(['general']);
  const [corpus, setCorpus] = useState<LexiconCorpus>(() =>
    buildDictionaryEnrichedCorpus(DEFAULT_LEXICON),
  );
  const [ontology, setOntology] = useState<ArabicOntologyPack>(DEFAULT_ARABIC_ONTOLOGY);
  const [facts, setFacts] = useState<VerifiedFact[]>([]);
  const [rules, setRules] = useState<HornRule[]>(DEFAULT_HORN_RULES);
  const [closure, setClosure] = useState<InferenceClosureResult | null>(null);
  const [quantStore, setQuantStore] = useState<QuantTemporalStore>(createEmptyQuantTemporalStore);
  const [multiClauseMemory, setMultiClauseMemory] = useState<MultiClauseMemory>(
    createEmptyMultiClauseMemory
  );
  const [proofChain, setProofChain] = useState<string[]>([]);

  const [discourseState, setDiscourseState] = useState<DiscourseState>(createInitialDiscourseState);
  const [chatMessages, setChatMessages] = useState<DialogueMessage[]>([]);
  const [jsonOutputMode, setJsonOutputMode] = useState<boolean>(false);

  const cacheRef = useRef<ProofCache>(new ProofCache());
  const factStoreRef = useRef<VerifiedFactStore>(new VerifiedFactStore());
  const corpusRef = useRef<LexiconCorpus>(corpus);

  // Optional noun enrichment: 10k filtered common nouns (safe zone; 20k+ halts everything).
  useEffect(() => {
    let cancelled = false;
    fetch('/data/v6-nouns-10k.pack.json')
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`noun pack ${r.status}`))))
      .then((pack) => {
        if (cancelled) return;
        const res = validateAndImportBulkRootPack(JSON.stringify(pack), corpusRef.current);
        if (res.valid && res.corpus) {
          corpusRef.current = res.corpus;
          setCorpus(res.corpus);
        }
      })
      .catch(() => {
        /* enrichment is optional; the seed stays active */
      });
    return () => {
      cancelled = true;
    };
  }, []);
  const romCorpusPromiseRef = useRef<Promise<LexiconCorpus | null> | null>(null);
  const ontologyRef = useRef<ArabicOntologyPack>(ontology);
  const rulesRef = useRef<HornRule[]>(rules);
  const quantStoreRef = useRef<QuantTemporalStore>(quantStore);
  const multiClauseMemoryRef = useRef<MultiClauseMemory>(multiClauseMemory);
  const discourseStateRef = useRef<DiscourseState>(discourseState);
  const chatMessagesRef = useRef<DialogueMessage[]>(chatMessages);
  const jsonOutputModeRef = useRef<boolean>(jsonOutputMode);
  const codeArtifactsRef = useRef<SynthesizedCodeArtifact[]>([]);
  const neuralModelRef = useRef<RootGraphNeuralTransformer>(new RootGraphNeuralTransformer());
  const closureCounterRef = useRef<number>(0);
  const hydratedRef = useRef<boolean>(false);

  // Hydrate persistent cross-session knowledge graph from IndexedDB, Server, and localStorage
  useEffect(() => {
    const applySnapshot = (parsed: MizanDurableSnapshot) => {
      if (Array.isArray(parsed.facts) && parsed.facts.length > 0) {
        factStoreRef.current.hydrate(parsed.facts);
        setFacts(factStoreRef.current.getAll());
      }
      if (parsed.quantStore && Array.isArray(parsed.quantStore.quantFacts)) {
        quantStoreRef.current = parsed.quantStore;
        setQuantStore(parsed.quantStore);
      }
      if (parsed.neuralSnapshot) {
        const restored = RootGraphNeuralTransformer.importSnapshot(parsed.neuralSnapshot);
        if (restored) {
          neuralModelRef.current = restored;
        }
      }
      if (
        parsed.seedStore ||
        parsed.situationState ||
        parsed.salienceRegister ||
        parsed.registeredTools ||
        parsed.installedSkills ||
        parsed.lastToolContract ||
        parsed.neuralSnapshot ||
        Array.isArray(parsed.recentTurns)
      ) {
        setDiscourseState((prev) => {
          const next: DiscourseState = {
            ...prev,
            ...(parsed.seedStore ? { seedStore: parsed.seedStore } : {}),
            ...(parsed.situationState ? { situationState: parsed.situationState } : {}),
            ...(parsed.salienceRegister ? { salienceRegister: parsed.salienceRegister } : {}),
            ...(Array.isArray(parsed.registeredTools)
              ? { registeredTools: parsed.registeredTools }
              : {}),
            ...(Array.isArray(parsed.installedSkills)
              ? { installedSkills: parsed.installedSkills }
              : {}),
            ...(parsed.lastToolContract ? { lastToolContract: parsed.lastToolContract } : {}),
            ...(parsed.neuralSnapshot ? { neuralSnapshot: parsed.neuralSnapshot } : {}),
            ...(Array.isArray(parsed.recentTurns) ? { recentTurns: parsed.recentTurns } : {}),
          };
          discourseStateRef.current = next;
          return next;
        });
      }
      if (Array.isArray(parsed.customRules) && parsed.customRules.length > 0) {
        setRules((prev) => {
          const existingIds = new Set(prev.map((r) => r.id));
          const merged = [
            ...prev,
            ...parsed.customRules!.filter((r: HornRule) => r && !existingIds.has(r.id)),
          ];
          rulesRef.current = merged;
          return merged;
        });
      }
      if (Array.isArray(parsed.chatMessages) && parsed.chatMessages.length > 0) {
        chatMessagesRef.current = parsed.chatMessages;
        setChatMessages(parsed.chatMessages);
      }
    };

    let localUpdatedAt = 0;
    try {
      const raw = window.localStorage.getItem('mizan_persistent_knowledge_v1');
      if (raw) {
        const parsed = JSON.parse(raw) as MizanDurableSnapshot;
        if (parsed && Array.isArray(parsed.facts)) {
          localUpdatedAt = parsed.updatedAt ?? 0;
          applySnapshot(parsed);
        }
      }
    } catch {
      // Ignore malformed storage
    } finally {
      hydratedRef.current = true;
    }

    let cancelled = false;
    void loadBestBrowserAndServerSnapshot()
      .then((best) => {
        if (cancelled) return;
        if (best && (best.updatedAt ?? 0) > localUpdatedAt) {
          applySnapshot(best);
        }
        if (neuralModelRef.current.trainedEpochs === 0) {
          return getOrCreateWarmDistilledTransformer(
            corpusRef.current,
            ontologyRef.current
          ).then((warmModel) => {
            if (!cancelled && neuralModelRef.current.trainedEpochs === 0) {
              neuralModelRef.current = warmModel;
            }
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Automatically persist knowledge graph, neural checkpoints & chat turns to IndexedDB, localStorage, and Server
  useEffect(() => {
    if (!hydratedRef.current) return;
    let active = true;
    const customRules = rules.filter(
      (r) => r.source && r.source !== 'seed' && r.source !== 'ontology'
    );
    const timer = window.setTimeout(() => {
      const lightweightMessages = chatMessages.map((m) =>
        m.craftArtifact
          ? {
              ...m,
              craftArtifact: {
                ...m.craftArtifact,
                base64Data:
                  m.craftArtifact.base64Data.length > 96_000 ? '' : m.craftArtifact.base64Data,
                rgbaCache: undefined,
              },
            }
          : m
      );
      void buildSealedDurableSnapshot({
        facts,
        quantStore,
        seedStore: discourseState.seedStore,
        situationState: discourseState.situationState,
        salienceRegister: discourseState.salienceRegister,
        registeredTools: discourseState.registeredTools ?? [],
        installedSkills: discourseState.installedSkills ?? [],
        lastToolContract: discourseState.lastToolContract ?? null,
        neuralSnapshot: discourseState.neuralSnapshot ?? null,
        customRules,
        recentTurns: discourseState.recentTurns ?? [],
        chatMessages: lightweightMessages,
      }).then((snapshot) => {
        if (active) {
          void persistDurableSnapshotAll(snapshot, true);
        }
      });
    }, 180);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [
    facts,
    quantStore,
    discourseState.seedStore,
    discourseState.situationState,
    discourseState.salienceRegister,
    discourseState.registeredTools,
    discourseState.installedSkills,
    discourseState.lastToolContract,
    discourseState.neuralSnapshot,
    discourseState.recentTurns,
    rules,
    chatMessages,
  ]);

  useEffect(() => {
    corpusRef.current = corpus;
  }, [corpus]);

  useEffect(() => {
    ontologyRef.current = ontology;
  }, [ontology]);

  useEffect(() => {
    rulesRef.current = rules;
  }, [rules]);

  useEffect(() => {
    quantStoreRef.current = quantStore;
  }, [quantStore]);

  useEffect(() => {
    multiClauseMemoryRef.current = multiClauseMemory;
  }, [multiClauseMemory]);

  useEffect(() => {
    discourseStateRef.current = discourseState;
  }, [discourseState]);

  useEffect(() => {
    chatMessagesRef.current = chatMessages;
  }, [chatMessages]);

  useEffect(() => {
    jsonOutputModeRef.current = jsonOutputMode;
  }, [jsonOutputMode]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
  }, [theme]);

  // Auto-compile seeded Horn rules + active Arabic Ontology ENTAILS bridges with SHA-256 hashes
  useEffect(() => {
    let active = true;
    void sealRuleList(DEFAULT_HORN_RULES)
      .then((sealedDefaults) => compileOntologyToHornRules(ontology, sealedDefaults))
      .then((compiled) => {
        if (!active) return;
        setRules((prev) => {
          const compiledIds = new Set(compiled.map((r) => r.id));
          const preserved = prev.filter(
            (r) =>
              r.source &&
              r.source !== 'seed' &&
              r.source !== 'ontology' &&
              !compiledIds.has(r.id)
          );
          const merged = [...compiled, ...preserved];
          rulesRef.current = merged;
          return merged;
        });
      });
    return () => {
      active = false;
    };
  }, [ontology]);

  // Recompute Horn-clause fixed-point closure deterministically whenever facts, rules, or corpus change
  useEffect(() => {
    const reqId = ++closureCounterRef.current;
    void computeInferenceClosure(facts, rules, corpus).then((nextClosure) => {
      if (reqId === closureCounterRef.current) {
        setClosure(nextClosure);
      }
    });
  }, [facts, rules, corpus]);

  const commitRunToFactStore = useCallback(
    (result: PipelineRunResult, webSotSource?: WebSotProvenance) => {
      const outcome = factStoreRef.current.commit(result, webSotSource);
      if (outcome.committed) {
        setFacts(factStoreRef.current.getAll());
      }
      return outcome;
    },
    []
  );

  const registerCodeArtifact = useCallback((artifact: SynthesizedCodeArtifact) => {
    const filtered = codeArtifactsRef.current.filter((a) => a.target !== artifact.target);
    codeArtifactsRef.current = [...filtered, artifact];
  }, []);

  const handleApplyDomainPacks = useCallback(async (packIds: DomainPackId[]) => {
    const res = await applyDomainPacks(
      packIds,
      DEFAULT_LEXICON,
      DEFAULT_ARABIC_ONTOLOGY,
      rulesRef.current
    );
    if (!res.valid) {
      return { valid: false, errors: res.errors };
    }
    const compiledRules = await compileOntologyToHornRules(res.ontology, res.rules);
    setActivePacks(res.activePacks);
    corpusRef.current = res.corpus;
    setCorpus(res.corpus);
    rulesRef.current = compiledRules;
    setRules(compiledRules);
    ontologyRef.current = res.ontology;
    setOntology(res.ontology);

    const nextQuant: QuantTemporalStore = {
      ...quantStoreRef.current,
      quantRules: [...res.quantRules],
    };
    quantStoreRef.current = nextQuant;
    setQuantStore(nextQuant);
    return { valid: true, errors: [] };
  }, []);

  const loadRom = useCallback((base: LexiconCorpus) => {
    if (!romCorpusPromiseRef.current) {
      romCorpusPromiseRef.current = loadV6RomCorpus(base);
    }
    return romCorpusPromiseRef.current;
  }, []);

  const handleSendChatTurn = useCallback(
    async (
      text: string,
      attachedFile?: {
        fileName: string;
        bytes: Uint8Array;
        rgba?: { width: number; height: number; rgba: Uint8Array };
        inflatedPdfText?: string;
      }
    ) => {
      let turnCorpus = corpusRef.current;
      if (turnCorpus.roots.length < BULK_ROM_MIN_ROOTS) {
        const selected = await selectTurnCorpus(text, turnCorpus, () => loadRom(turnCorpus));
        if (selected.escalated) {
          turnCorpus = selected.corpus;
          corpusRef.current = selected.corpus;
          setCorpus(selected.corpus);
        }
      }
      const outcome = await processDialogueTurn({
        userInput: text,
        state: discourseStateRef.current,
        corpus: turnCorpus,
        proofCache: cacheRef.current,
        facts: factStoreRef.current.getAll(),
        rules: rulesRef.current,
        ontology: ontologyRef.current,
        quantStore: quantStoreRef.current,
        multiClauseMemory: multiClauseMemoryRef.current,
        codeArtifacts: codeArtifactsRef.current.map(toAuditableArtifact),
        neuralModel: neuralModelRef.current,
        recentMessages: chatMessagesRef.current,
        attachedFile,
        jsonOutputMode: jsonOutputModeRef.current,
        onNeuralModelUpdated: (nextModel) => {
          neuralModelRef.current = nextModel;
        },
        onCorpusUpdated: (nextCorpus) => {
          corpusRef.current = nextCorpus;
          setCorpus(nextCorpus);
        },
        onRuleCompiled: (rule) => {
          setRules((prev) => {
            if (prev.some((r) => r.id === rule.id)) return prev;
            const next = [...prev, rule];
            rulesRef.current = next;
            return next;
          });
        },
        onRulesUpdated: (nextRules) => {
          rulesRef.current = nextRules;
          setRules(nextRules);
        },
        onQuantStoreUpdated: (nextQuant) => {
          quantStoreRef.current = nextQuant;
          setQuantStore(nextQuant);
        },
        onMultiClauseMemoryUpdated: (nextMem) => {
          multiClauseMemoryRef.current = nextMem;
          setMultiClauseMemory(nextMem);
        },
        onCommitVerifiedRun: (verifiedRun, provenance) => {
          const commitOut = commitRunToFactStore(verifiedRun, provenance);
          return {
            committedFact: commitOut.fact,
            updatedFacts: factStoreRef.current.getAll(),
            contradiction: commitOut.contradiction,
            contradictionReason: commitOut.reason,
          };
        },
        onCodeArtifactSynthesized: (artifact) => {
          registerCodeArtifact(artifact);
        },
      });

      if (outcome.nextQuantStore) {
        quantStoreRef.current = outcome.nextQuantStore;
        setQuantStore(outcome.nextQuantStore);
      }
      if (outcome.nextMultiClauseMemory) {
        multiClauseMemoryRef.current = outcome.nextMultiClauseMemory;
        setMultiClauseMemory(outcome.nextMultiClauseMemory);
      }
      if (outcome.assistantMessage.proofHash) {
        setProofChain((prev) => [...prev, outcome.assistantMessage.proofHash!]);
      }

      discourseStateRef.current = outcome.nextState;
      setDiscourseState(outcome.nextState);
      chatMessagesRef.current = [
        ...chatMessagesRef.current,
        outcome.userMessage,
        outcome.assistantMessage,
      ];
      setChatMessages((prev) => [...prev, outcome.userMessage, outcome.assistantMessage]);
      return outcome;
    },
    [commitRunToFactStore, registerCodeArtifact]
  );

  const handleRunParagraphInDrawer = useCallback(
    async (
      paragraph: string
    ): Promise<{
      merkleRoot: string;
      sentences: ParagraphSentenceSummary[];
      status: DialogueMessage['status'];
    }> => {
      const outcome = await handleSendChatTurn(paragraph);
      const sentences: ParagraphSentenceSummary[] = outcome.paragraphResults ?? [
        {
          index: 1,
          input: paragraph.trim(),
          status: outcome.assistantMessage.status,
          restoredArabic:
            outcome.assistantMessage.arabicText ?? outcome.assistantMessage.arabicIR,
          answer: outcome.assistantMessage.text,
          proofHash: outcome.assistantMessage.proofHash ?? '',
        },
      ];
      return {
        merkleRoot: outcome.assistantMessage.proofHash ?? '',
        sentences,
        status: outcome.assistantMessage.status,
      };
    },
    [handleSendChatTurn]
  );

  const handleToggleRule = useCallback((ruleId: string) => {
    const target = rulesRef.current.find((r) => r.id === ruleId);
    if (!target) return;
    void checkRuleActivation(target, rulesRef.current, corpusRef.current).then((res) => {
      if (res.status === 'ACCEPTED' && res.rule) {
        setRules((prev) =>
          prev.map((r) => (r.id === ruleId ? { ...r, enabled: res.rule!.enabled } : r))
        );
      }
    });
  }, []);

  const handleSeedVerifiedFacts = useCallback(async () => {
    const sampleClauses = [
      'ضَرَبَتْ مُوسَى سَلْمَى',
      'ضَرَبَ الطَّالِبُ عِيسَى',
      'كَتَبَ الطَّالِبُ الدَّرْسَ',
      'مُوسَى طَالِبٌ',
      'الطَّالِبُ إِنْسَانٌ',
      'مُوسَى فِي مَسْقَطَ',
      'مَسْقَطُ فِي عُمَانَ',
    ];
    for (const clause of sampleClauses) {
      const verifiedRun = await runVerificationPipeline(clause, corpusRef.current, cacheRef.current);
      factStoreRef.current.commit(verifiedRun);
    }
    setFacts(factStoreRef.current.getAll());
  }, []);

  const handleClearMemory = useCallback(() => {
    factStoreRef.current.clear();
    setFacts([]);
    const clearedQuant: QuantTemporalStore = {
      quantFacts: [],
      temporalEdges: [],
      quantRules: [...quantStoreRef.current.quantRules],
    };
    quantStoreRef.current = clearedQuant;
    setQuantStore(clearedQuant);
    const clearedMc = createEmptyMultiClauseMemory();
    multiClauseMemoryRef.current = clearedMc;
    setMultiClauseMemory(clearedMc);
    neuralModelRef.current = new RootGraphNeuralTransformer();
    setProofChain([]);
    void clearDurableSnapshotAll();
  }, []);

  const handleResetDialogue = useCallback(() => {
    const preservedSkills = discourseStateRef.current.installedSkills ?? [];
    const initial: DiscourseState = {
      ...createInitialDiscourseState(),
      installedSkills: preservedSkills,
    };
    discourseStateRef.current = initial;
    setDiscourseState(initial);
    chatMessagesRef.current = [];
    setChatMessages([]);
  }, []);

  const handleUpdateInstalledSkills = useCallback((nextSkills: InstalledMarkdownSkill[]) => {
    setDiscourseState((prev) => {
      const updated: DiscourseState = {
        ...prev,
        installedSkills: nextSkills,
      };
      discourseStateRef.current = updated;
      return updated;
    });
  }, []);

  const handleOpenDrawer = useCallback((section: DrawerSection = 'tests') => {
    setDrawerSection(section);
    setDrawerOpen(true);
  }, []);

  const handleToggleJsonOutputMode = useCallback(() => {
    setJsonOutputMode((prev) => {
      const next = !prev;
      jsonOutputModeRef.current = next;
      return next;
    });
  }, []);

  const handleUploadSkillFilesInChat = useCallback(
    async (files: FileList | null) => {
      if (!files || files.length === 0) return;
      const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;
      for (const file of Array.from(files)) {
        if (file.size > MAX_UPLOAD_BYTES) continue;
        const lower = file.name.toLowerCase();
        // Markdown skills (.md / .mdc) route directly into the dynamic Skill Compiler
        if (lower.endsWith('.md') || lower.endsWith('.mdc')) {
          const content = await file.text();
          if (content.trim()) {
            await handleSendChatTurn(`/install-skill\n${content}`);
          }
          continue;
        }

        // All other media, document, archive, tabular, binary & code files route into Craft Eyes
        const bytes = new Uint8Array(await file.arrayBuffer());
        let rgba: { width: number; height: number; rgba: Uint8Array } | undefined;

        if (/^image\/(?:png|jpeg|webp|gif|bmp)$/i.test(file.type) || /\.(?:png|jpe?g|webp|gif|bmp)$/i.test(lower)) {
          try {
            const bmp = await createImageBitmap(file);
            const scale = Math.min(1, 768 / Math.max(bmp.width, bmp.height));
            const w = Math.max(1, Math.round(bmp.width * scale));
            const h = Math.max(1, Math.round(bmp.height * scale));
            const canvas = document.createElement('canvas');
            canvas.width = w;
            canvas.height = h;
            const ctx = canvas.getContext('2d');
            if (ctx) {
              ctx.drawImage(bmp, 0, 0, w, h);
              const imgData = ctx.getImageData(0, 0, w, h);
              rgba = { width: w, height: h, rgba: new Uint8Array(imgData.data) };
            }
            bmp.close();
          } catch {
            // Non-fatal: binary header inspection still succeeds
          }
        }

        let inflatedPdfText: string | undefined;
        if ((file.type === 'application/pdf' || lower.endsWith('.pdf')) && bytes.length <= 1_800_000) {
          const inflated = await fetchCraftPdfInflate(bytesToBase64(bytes));
          if (inflated.ok && inflated.extractedText) {
            inflatedPdfText = inflated.extractedText;
          }
        }

        await handleSendChatTurn(`Inspect attached file: ${file.name}`, {
          fileName: file.name,
          bytes,
          rgba,
          inflatedPdfText,
        });
      }
    },
    [handleSendChatTurn]
  );

  const activeSkillCount = (discourseState.installedSkills ?? []).filter((s) => s.enabled).length;

  const unifiedLaws = getActiveUnifiedLaws(discourseState.situationState, rules);
  const ruleDependencyGraph = discourseState.situationState?.ruleDependencyGraph ?? {};

  return (
    <div
      id="top"
      className="min-h-dvh bg-white text-slate-900 dark:bg-[#0B1120] dark:text-slate-100"
    >
      <MinimalHeader
        theme={theme}
        onToggleTheme={() => setTheme((prev) => (prev === 'light' ? 'dark' : 'light'))}
        onOpenDrawer={handleOpenDrawer}
        onResetChat={handleResetDialogue}
        factCount={facts.length}
        skillCount={activeSkillCount}
        messageCount={chatMessages.length}
      />

      <main>
        <MinimalChatView
          messages={chatMessages}
          discourseState={discourseState}
          factCount={facts.length}
          jsonOutputMode={jsonOutputMode}
          onToggleJsonOutputMode={handleToggleJsonOutputMode}
          onSendTurn={async (t) => {
            await handleSendChatTurn(t);
          }}
          onUploadSkillFiles={handleUploadSkillFilesInChat}
          onOpenDrawer={handleOpenDrawer}
        />
      </main>

      <TestsKbDrawer
        open={drawerOpen}
        initialSection={drawerSection}
        onClose={() => setDrawerOpen(false)}
        activePacks={activePacks}
        onApplyDomainPacks={handleApplyDomainPacks}
        corpus={corpus}
        onUpdateCorpus={setCorpus}
        ontology={ontology}
        onUpdateOntology={setOntology}
        installedSkills={discourseState.installedSkills ?? []}
        onUpdateInstalledSkills={handleUpdateInstalledSkills}
        facts={facts}
        rules={rules}
        unifiedLaws={unifiedLaws}
        ruleDependencyGraph={ruleDependencyGraph}
        onReviseRule={(ruleId, action) =>
          void handleSendChatTurn(`/rule ${action.toLowerCase()} ${ruleId}`)
        }
        closure={closure}
        quantStore={quantStore}
        multiClauseMemory={multiClauseMemory}
        proofChain={proofChain}
        onToggleRule={handleToggleRule}
        onSeedFacts={handleSeedVerifiedFacts}
        onClearMemory={handleClearMemory}
        onResetChat={handleResetDialogue}
        onRunParagraph={handleRunParagraphInDrawer}
      />
    </div>
  );
}
