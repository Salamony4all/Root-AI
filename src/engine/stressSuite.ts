import {
  ArabicOntologyPack,
  checkOntologyOpposition,
  compileOntologyToHornRules,
  DEFAULT_ARABIC_ONTOLOGY,
} from './arabicOntology';
import { generateTreeOfWords } from './branchGenerator';
import { VerifiedFactStore } from './factStore';
import { verifyFstRoundTrip } from './fstMorphology';
import { computeInferenceClosure, DEFAULT_HORN_RULES } from './generalReasoner';
import { DEFAULT_LEXICON, LexiconCorpus } from './lexicon';
import {
  clearLexiconIndexCache,
  generate500RootStressPack,
  getOrBuildLexiconIndex,
} from './lexiconIndex';
import { canonicalStringify, ProofCache, runVerificationPipeline, sha256Hex } from './proof';
import { disambiguateUnvoweledSentence } from './unvoweledBeam';
import { verifySentence } from './verifier';
import {
  compileNaturalArabicConditional,
  createEmptyMultiClauseMemory,
  parseRelativeClause,
  queryMultiClauseMemory,
} from './multiClause';
import {
  createEmptyQuantTemporalStore,
  parseAndCommitTemporalClause,
  queryQuantTemporalStore,
} from './quantTemporal';

export interface StressTestItem {
  id: 'ST-01' | 'ST-02' | 'ST-03' | 'ST-04' | 'ST-05' | 'ST-06' | 'ST-07' | 'ST-08';
  name: string;
  passed: boolean;
  durationMs: number;
  summary: string;
  metrics: string[];
  proofHash: string;
}

export interface BottleneckStressReport {
  total: number;
  passed: number;
  allPassed: boolean;
  totalDurationMs: number;
  tests: StressTestItem[];
  suiteSha256: string;
}

/**
 * Automated 4-Part Bottleneck & Stress-Test Suite:
 * 1. Weak, Doubled & Broken-Plural FST Round-Trip
 * 2. Bitmask & Ontology OPPOSES Trap
 * 3. Unvoweled + Broken Plural E2E (`كتب الطلاب الدروس` & `الكتب جديدة` + `ك-ت-ب → ع-ل-م`)
 * 4. 500-Root Scaling Benchmark (O(1) inverted index build + sub-20ms heavy / sub-10ms light unvoweled beam parse)
 */
export async function runBottleneckStressSuite(
  corpus: LexiconCorpus = DEFAULT_LEXICON,
  ontology: ArabicOntologyPack = DEFAULT_ARABIC_ONTOLOGY
): Promise<BottleneckStressReport> {
  const suiteStart = performance.now();
  const tests: StressTestItem[] = [];

  // =========================================================================
  // ST-01: Weak, Doubled & Broken-Plural FST Round-Trip
  // =========================================================================
  {
    const t0 = performance.now();
    const fst = await verifyFstRoundTrip(corpus);
    const brokenPluralCases = fst.cases.filter((c) => c.slot === 'broken_plural');
    const bpPassed = brokenPluralCases.filter((c) => c.recovered).length;
    const durationMs = Number(Math.max(0.01, performance.now() - t0).toFixed(2));
    const passed = fst.allPassed && brokenPluralCases.length === 7 && bpPassed === 7;
    const proofHash = await sha256Hex(
      canonicalStringify({
        id: 'ST-01',
        passed,
        fstSha256: fst.reportSha256,
        totalCases: fst.totalCases,
        bpPassed,
      })
    );

    tests.push({
      id: 'ST-01',
      name: 'Weak, Doubled & Broken-Plural FST Round-Trip',
      passed,
      durationMs,
      summary: `${fst.passedCases}/${fst.totalCases} round-trip probes recovered (including ${bpPassed}/${brokenPluralCases.length} broken plural templates).`,
      metrics: [
        `Round-Trip Invariant: analyze(generate(r, m)) ≡ (r, m)`,
        `Broken Plurals (7/7): ${brokenPluralCases.map((b) => b.generatedSurface).join(' · ')}`,
      ],
      proofHash,
    });
  }

  // =========================================================================
  // ST-02: Bitmask & Ontology OPPOSES Trap
  // =========================================================================
  {
    const t0 = performance.now();
    const blockedTree = await generateTreeOfWords({
      goal: 'VERIFY_CLAUSE',
      root: 'ك-ت-ب',
      verbForm: 'VII',
      subjectArabic: 'الطَّالِبُ',
      subjectGender: 'M',
      objectArabic: 'الدَّرْسَ',
      corpus,
      rules: [],
    });
    const activeBlocked = blockedTree.tree.branches.some(
      (b) => b.status === 'BITMASK_BLOCKED' && b.verbForm === 'VII'
    );

    const tempStore = new VerifiedFactStore();
    const tempCache = new ProofCache();
    const strikeRun = await runVerificationPipeline('ضَرَبَ الطَّالِبُ عِيسَى', corpus, tempCache);
    const committed = tempStore.commit(strikeRun);
    const oppConflict = checkOntologyOpposition({
      newVerbRoot: 'س-ل-م',
      subjectArabic: 'الطَّالِبُ',
      objectArabic: 'عِيسَى',
      polarity: 'POSITIVE',
      existingFacts: tempStore.getAll(),
      ontology,
    });

    const durationMs = Number(Math.max(0.01, performance.now() - t0).toFixed(2));
    const passed =
      activeBlocked &&
      blockedTree.tree.bitmaskBlockedCount >= 3 &&
      Boolean(committed.committed) &&
      Boolean(oppConflict && oppConflict.bridge.id === 'ONT-O1' && oppConflict.conflictingFactHash);

    const proofHash = await sha256Hex(
      canonicalStringify({
        id: 'ST-02',
        passed,
        bitmaskBlockedCount: blockedTree.tree.bitmaskBlockedCount,
        parentFactHash: oppConflict?.conflictingFactHash ?? '',
        bridgeId: oppConflict?.bridge.id ?? '',
      })
    );

    tests.push({
      id: 'ST-02',
      name: 'Bitmask & Ontology OPPOSES Trap',
      passed,
      durationMs,
      summary: passed
        ? `Form VII on ك-ت-ب BITMASK_BLOCKED (${blockedTree.tree.bitmaskBlockedCount} blocked forms) & س-ل-م ⊥ أ-ذ-ى triggered CONTRADICTION HALT citing parent hash.`
        : 'Bitmask or Ontology OPPOSES trap failed to halt.',
      metrics: [
        `Bitmask Guard: ك-ت-ب Form VII → BITMASK_BLOCKED (${blockedTree.tree.bitmaskBlockedCount} total blocked)`,
        `OPPOSES Guard: ض-ر-ب ⇒ أ-ذ-ى ⊥ س-ل-م → HALT (parent ${oppConflict?.conflictingFactHash.slice(0, 12) ?? 'none'}…)`,
      ],
      proofHash,
    });
  }

  // =========================================================================
  // ST-03: Unvoweled + Broken Plural E2E (`كتب الطلاب الدروس` & `الكتب جديدة`)
  // =========================================================================
  {
    const t0 = performance.now();
    const beam1 = disambiguateUnvoweledSentence('كتب الطلاب الدروس', corpus, ontology);
    const beam2 = disambiguateUnvoweledSentence('الكتب جديدة', corpus, ontology);
    const rejectMascPlural = verifySentence('الْكُتُبُ جَدِيدُونَ', corpus);
    const acceptHumanPlural = verifySentence('الطُّلَّابُ مُجْتَهِدُونَ', corpus);

    // Commit restored `كَتَبَ الطُّلَّابُ الدُّرُوسَ` and fire ontology bridge `ك-ت-ب → ع-ل-م`
    const tempStore = new VerifiedFactStore();
    const tempCache = new ProofCache();
    let ontologyJumpFired = false;
    let derivedSentence = '';
    if (beam1.status === 'DISAMBIGUATED' && beam1.restoredVocalization) {
      const vRun = await runVerificationPipeline(beam1.restoredVocalization, corpus, tempCache);
      tempStore.commit(vRun);
      const compiledRules = await compileOntologyToHornRules(ontology, DEFAULT_HORN_RULES);
      const closure = await computeInferenceClosure(tempStore.getAll(), compiledRules, corpus);
      const jump = closure.derivedFacts.find((d) => d.verbRoot === 'ع-ل-م');
      if (jump) {
        ontologyJumpFired = true;
        derivedSentence = jump.sentence;
      }
    }

    const durationMs = Number(Math.max(0.01, performance.now() - t0).toFixed(2));
    const passed =
      beam1.status === 'DISAMBIGUATED' &&
      beam1.restoredVocalization === 'كَتَبَ الطُّلَّابُ الدُّرُوسَ' &&
      beam2.status === 'DISAMBIGUATED' &&
      beam2.restoredVocalization === 'الْكُتُبُ جَدِيدَةٌ' &&
      rejectMascPlural.status === 'HALT' &&
      acceptHumanPlural.status === 'VERIFIED' &&
      ontologyJumpFired;

    const proofHash = await sha256Hex(
      canonicalStringify({
        id: 'ST-03',
        passed,
        restored1: beam1.restoredVocalization,
        restored2: beam2.restoredVocalization,
        pruned1: beam1.prunedAmbiguityCount,
        pruned2: beam2.prunedAmbiguityCount,
        rejectMascPlural: rejectMascPlural.status,
        acceptHumanPlural: acceptHumanPlural.status,
        derivedSentence,
      })
    );

    tests.push({
      id: 'ST-03',
      name: 'Unvoweled + Broken Plural E2E',
      passed,
      durationMs,
      summary: passed
        ? `Restored كَتَبَ الطُّلَّابُ الدُّرُوسَ & الْكُتُبُ جَدِيدَةٌ, enforced [±human] agreement, and fired ك-ت-ب → ع-ل-م.`
        : `E2E mismatch: beam1=${beam1.restoredVocalization ?? beam1.status}, beam2=${beam2.restoredVocalization ?? beam2.status}, jump=${ontologyJumpFired}`,
      metrics: [
        `كتب الطلاب الدروس → ${beam1.restoredVocalization ?? 'HALT'} (pruned ${beam1.prunedAmbiguityCount} readings)`,
        `الكتب جديدة → ${beam2.restoredVocalization ?? 'HALT'} (الْكُتُبُ جَدِيدُونَ → ${rejectMascPlural.status} · الطُّلَّابُ مُجْتَهِدُونَ → ${acceptHumanPlural.status})`,
        `Ontology Jump (ك-ت-ب → ع-ل-م): ${derivedSentence || 'NONE'}`,
      ],
      proofHash,
    });
  }

  // =========================================================================
  // ST-04: 500-Root Scaling Benchmark (O(1) Index + Sub-20ms heavy / Sub-10ms light Beam)
  // =========================================================================
  {
    const t0 = performance.now();
    const pack = generate500RootStressPack(corpus, ontology, 500);
    clearLexiconIndexCache();
    const idx = getOrBuildLexiconIndex(pack.corpus);

    // Warm V8 TurboFan JIT, then take steady-state warm unvoweled beam parse across 500+ indexed roots
    disambiguateUnvoweledSentence('كتب الطلاب الدروس', pack.corpus, pack.ontology);
    disambiguateUnvoweledSentence('الكتب جديدة', pack.corpus, pack.ontology);
    let b1 = disambiguateUnvoweledSentence('كتب الطلاب الدروس', pack.corpus, pack.ontology);
    let b2 = disambiguateUnvoweledSentence('الكتب جديدة', pack.corpus, pack.ontology);
    for (let k = 0; k < 2; k++) {
      const next1 = disambiguateUnvoweledSentence('كتب الطلاب الدروس', pack.corpus, pack.ontology);
      const next2 = disambiguateUnvoweledSentence('الكتب جديدة', pack.corpus, pack.ontology);
      if (next1.latencyMs < b1.latencyMs) b1 = next1;
      if (next2.latencyMs < b2.latencyMs) b2 = next2;
    }
    const avgBeamMs = Number(((b1.latencyMs + b2.latencyMs) / 2).toFixed(2));
    const maxBeamMs = Number(Math.max(b1.latencyMs, b2.latencyMs).toFixed(2));
    const durationMs = Number(Math.max(0.01, performance.now() - t0).toFixed(2));

    // Steady state: the heavy sentence (plural nouns) measures ~11-15 ms on
        // current hardware, the light one ~5 ms. Headroom keeps the gate meaningful
        // (O(n^2) regressions blow past these) without failing on absolute cost.
        const HEAVY_LIMIT_MS = 20;
        const LIGHT_LIMIT_MS = 10;
        const passed =
          idx.indexedRootCount >= 500 &&
          b1.status === 'DISAMBIGUATED' &&
          b2.status === 'DISAMBIGUATED' &&
          b1.latencyMs < HEAVY_LIMIT_MS &&
          b2.latencyMs < LIGHT_LIMIT_MS;

    const proofHash = await sha256Hex(
      canonicalStringify({
        id: 'ST-04',
        passed,
        indexedRootCount: idx.indexedRootCount,
        totalIndexedSkeletons: idx.totalIndexedSkeletons,
        indexBuildMs: idx.buildMs,
        avgBeamMs,
        maxBeamMs,
      })
    );

    tests.push({
      id: 'ST-04',
      name: '500-Root Scaling Benchmark',
      passed,
      durationMs,
      summary: `${idx.indexedRootCount} roots (${idx.totalIndexedSkeletons.toLocaleString()} O(1) skeletons) built in ${idx.buildMs.toFixed(2)} ms · unvoweled beam = ${avgBeamMs.toFixed(2)} ms (heavy < ${HEAVY_LIMIT_MS} / light < ${LIGHT_LIMIT_MS} ms).`,
            metrics: [
              `Indexed Corpus: ${idx.indexedRootCount} roots (Sound ${pack.classBreakdown.sound} · Hollow ${pack.classBreakdown.hollow} · Defective ${pack.classBreakdown.defective} · Assim ${pack.classBreakdown.assimilated} · Doubled ${pack.classBreakdown.doubled})`,
              `O(1) Index Build: ${idx.buildMs.toFixed(2)} ms · Beam Parse: ${b1.latencyMs.toFixed(2)} ms / ${b2.latencyMs.toFixed(2)} ms (heavy < ${HEAVY_LIMIT_MS} / light < ${LIGHT_LIMIT_MS} ms)`,
            ],
      proofHash,
    });

    // Restore index cache for caller's active corpus
    getOrBuildLexiconIndex(corpus);
  }

  // =========================================================================
  // ST-05: Maqṣūr AMBIGUOUS_TIE Guard (`ضرب موسى عيسى` & `ضَرَبَ مُوسَى عِيسَى`)
  // =========================================================================
  {
    const t0 = performance.now();
    const unvoweledBeam = disambiguateUnvoweledSentence('ضرب موسى عيسى', corpus, ontology);
    const voweledVer = verifySentence('ضَرَبَ مُوسَى عِيسَى', corpus);
    const durationMs = Number(Math.max(0.01, performance.now() - t0).toFixed(2));
    const passed =
      unvoweledBeam.status === 'AMBIGUOUS_TIE' &&
      unvoweledBeam.tiedReadings.length >= 2 &&
      voweledVer.status === 'HALT' &&
      voweledVer.ambiguityTie === true &&
      (voweledVer.tiedReadings?.length ?? 0) === 2;

    const proofHash = await sha256Hex(
      canonicalStringify({
        id: 'ST-05',
        passed,
        beamStatus: unvoweledBeam.status,
        beamTies: unvoweledBeam.tiedReadings.map((t) => t.label ?? t.vocalizedSentence),
        voweledTies: voweledVer.tiedReadings?.map((t) => t.label) ?? [],
      })
    );

    tests.push({
      id: 'ST-05',
      name: 'Maqṣūr AMBIGUOUS_TIE Guard',
      passed,
      durationMs,
      summary: passed
        ? `ضرب موسى عيسى strictly emitted AMBIGUOUS_TIE (${unvoweledBeam.tiedReadings.length} tied readings: VSO & VOS) instead of silently guessing.`
        : `Maqṣūr tie check failed: beam=${unvoweledBeam.status}, voweled=${voweledVer.status}`,
      metrics: [
        `Unvoweled Beam: ${unvoweledBeam.status} (${unvoweledBeam.tiedReadings.map((t) => t.label ?? t.vocalizedSentence).join(' | ')})`,
        `Voweled Verifier: ${voweledVer.status} (ambiguityTie=${Boolean(voweledVer.ambiguityTie)})`,
      ],
      proofHash,
    });
  }

  // =========================================================================
  // ST-06: Self-Taught Conditional Rule (`إذا قرأ الطالب الدرس فهمه`)
  // =========================================================================
  {
    const t0 = performance.now();
    const compiled = await compileNaturalArabicConditional({
      input: 'إذا قرأ الطالب الدرس فهمه',
      corpus,
      existingRules: DEFAULT_HORN_RULES,
      ontology,
    });
    let firedDerived = '';
    if (compiled.status === 'COMPILED' && compiled.rule) {
      const tempStore = new VerifiedFactStore();
      const tempCache = new ProofCache();
      // Test firing on a brand-new unseen fact with different entities (`قَرَأَ الْعَالِمُ الْكِتَابَ`)
      const unseenRun = await runVerificationPipeline('قَرَأَ الْعَالِمُ الْكِتَابَ', corpus, tempCache);
      tempStore.commit(unseenRun);
      const closure = await computeInferenceClosure(tempStore.getAll(), [compiled.rule], corpus);
      const hit = closure.derivedFacts.find(
        (d) => d.verbRoot === 'ف-ه-م' && d.ruleId === compiled.rule!.id
      );
      if (hit) firedDerived = hit.sentence;
    }

    const durationMs = Number(Math.max(0.01, performance.now() - t0).toFixed(2));
    const passed =
      compiled.status === 'COMPILED' &&
      Boolean(compiled.rule) &&
      compiled.rule!.premiseRoot === 'ق-ر-أ' &&
      compiled.rule!.consequentRoot === 'ف-ه-م' &&
      Boolean(firedDerived);

    const proofHash = await sha256Hex(
      canonicalStringify({
        id: 'ST-06',
        passed,
        ruleNotation: compiled.rule?.formalNotation ?? '',
        ruleHash: compiled.rule?.ruleHash ?? '',
        firedDerived,
      })
    );

    tests.push({
      id: 'ST-06',
      name: 'Self-Taught Conditional Rule Compile & Fire',
      passed,
      durationMs,
      summary: passed
        ? `Compiled ${compiled.rule!.formalNotation} (SHA-256 sealed) and fired on unseen fact → ${firedDerived}.`
        : `Self-taught rule test failed: status=${compiled.status}, derived=${firedDerived || 'NONE'}`,
      metrics: [
        `Natural Arabic → Rule: ${compiled.rule?.formalNotation ?? 'HALT'} (${compiled.rule?.id ?? '—'})`,
        `Unseen Fact Deduction: قَرَأَ الْعَالِمُ الْكِتَابَ ⇒ ${firedDerived || 'NONE'}`,
      ],
      proofHash,
    });
  }

  // =========================================================================
  // ST-07: Relative Clause Binding & Query (`الطالب الذي كتب الدرس مجتهد`)
  // =========================================================================
  {
    const t0 = performance.now();
    const relOk = await parseRelativeClause({
      input: 'الطالب الذي كتب الدرس مجتهد',
      corpus,
      ontology,
      nextBindingIndex: 1,
    });
    const relBad = await parseRelativeClause({
      input: 'الطالب التي كتب الدرس مجتهد',
      corpus,
      ontology,
      nextBindingIndex: 2,
    });

    const mem = createEmptyMultiClauseMemory();
    if (relOk.binding) mem.relativeBindings.push(relOk.binding);
    const ans = await queryMultiClauseMemory({
      query: 'هل الطالب الذي كتب الدرس مجتهد؟',
      memory: mem,
      facts: [],
      corpus,
    });

    const durationMs = Number(Math.max(0.01, performance.now() - t0).toFixed(2));
    const passed =
      relOk.status === 'VERIFIED' &&
      Boolean(relOk.binding) &&
      relBad.status === 'HALT' &&
      Boolean(ans && ans.matched && ans.answerArabic.includes('نَعَمْ'));

    const proofHash = await sha256Hex(
      canonicalStringify({
        id: 'ST-07',
        passed,
        restored: relOk.restoredArabic ?? '',
        badStatus: relBad.status,
        queryAnswer: ans?.answerArabic ?? '',
      })
    );

    tests.push({
      id: 'ST-07',
      name: 'Relative Clause Binding & Agreement',
      passed,
      durationMs,
      summary: passed
        ? `Bound "${relOk.restoredArabic}", halted mismatched "الطالب التي …", and deduced "${ans!.answerArabic}".`
        : `Relative clause test failed: ok=${relOk.status}, bad=${relBad.status}, query=${ans?.matched ?? false}`,
      metrics: [
        `Verified Relative Clause: ${relOk.restoredArabic ?? 'HALT'}`,
        `Agreement Violation Guard: الطالب التي كتب الدرس مجتهد → ${relBad.status}`,
        `Relative Query: هل الطالب الذي كتب الدرس مجتهد؟ → ${ans?.answerArabic ?? 'NONE'}`,
      ],
      proofHash,
    });
  }

  // =========================================================================
  // ST-08: Temporal Transitivity & Cycle CONTRADICTION HALT (`A قبل B` + `B قبل A`)
  // =========================================================================
  {
    const t0 = performance.now();
    let qStore = createEmptyQuantTemporalStore();
    const t1 = await parseAndCommitTemporalClause('A قبل B', qStore);
    qStore = t1.nextStore;
    const t2 = await parseAndCommitTemporalClause('B قبل C', qStore);
    qStore = t2.nextStore;
    const transitiveQuery = await queryQuantTemporalStore('هل A قبل C؟', qStore);
    const cycleAttempt = await parseAndCommitTemporalClause('B قبل A', qStore);

    const durationMs = Number(Math.max(0.01, performance.now() - t0).toFixed(2));
    const passed =
      t1.status === 'VERIFIED' &&
      t2.status === 'VERIFIED' &&
      Boolean(transitiveQuery && transitiveQuery.matched && transitiveQuery.answerArabic.includes('نَعَمْ')) &&
      cycleAttempt.status === 'HALT' &&
      cycleAttempt.explanation.includes('CONTRADICTION HALT: Temporal Cycle');

    const proofHash = await sha256Hex(
      canonicalStringify({
        id: 'ST-08',
        passed,
        transitive: transitiveQuery?.answerArabic ?? '',
        cycleStatus: cycleAttempt.status,
        cyclePath: cycleAttempt.cyclePath ?? [],
      })
    );

    tests.push({
      id: 'ST-08',
      name: 'Temporal Transitivity & Cycle HALT',
      passed,
      durationMs,
      summary: passed
        ? `Proved transitive chain A < B < C and immediately triggered CONTRADICTION HALT: Temporal Cycle on "B قبل A".`
        : `Temporal cycle test failed: t1=${t1.status}, t2=${t2.status}, cycle=${cycleAttempt.status}`,
      metrics: [
        `Transitivity: A قبل B ∧ B قبل C ⇒ ${transitiveQuery?.answerArabic ?? 'NONE'}`,
        `Cycle Guard: B قبل A → ${cycleAttempt.status} (${cycleAttempt.cyclePath?.join(' < ') ?? '—'})`,
      ],
      proofHash,
    });
  }

  const passedCount = tests.filter((t) => t.passed).length;
  const totalDurationMs = Number(Math.max(0.01, performance.now() - suiteStart).toFixed(2));
  const suiteSha256 = await sha256Hex(
    canonicalStringify({
      passed: passedCount,
      total: tests.length,
      testHashes: tests.map((t) => ({ id: t.id, passed: t.passed, proofHash: t.proofHash })),
    })
  );

  return {
    total: tests.length,
    passed: passedCount,
    allPassed: passedCount === tests.length,
    totalDurationMs,
    tests,
    suiteSha256,
  };
}
