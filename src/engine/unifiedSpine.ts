import {
  IRAtom,
  IRAttrFactNode,
  IRFactNode,
  IRFormulaLawNode,
  IRQueryNode,
  IRRuleNode,
  IRTerm,
  MizanIR,
  evaluateComparator,
  formatAttrDisplay,
  formatComparatorSymbol,
  formatIRAtom,
} from './canonicalIR';
import { normalizeArabicNounKey, normalizeEnLemma } from './ccgSemanticParser';
import { AbductiveGap, solveDefeasibleGoal } from './defeasibleSolver';
import { AUTO_RESEARCHABLE_NUMERIC_ATTRS } from './autoResearchGuard';
import { AxiomPackId, VERIFIABLE_AXIOM_PACKS } from './domainAxiomPacks';
import { VerifiedFact } from './factStore';
import { runExactMathSolver } from './frontierSolver';
import {
  computeInferenceClosure,
  HornRule,
  normalizeEntityKey as normalizeArabicEntityKey,
} from './generalReasoner';
import { runDictionaryLookup } from './dictionary';
import { LexiconCorpus } from './lexicon';
import {
  mintProofCertificate,
  ProofCertificate,
  ProofDerivationStep,
} from './proofCertificate';
import { canonicalStringify, sha256Hex } from './proof';
import { cloneSituationState, createEmptySituationState, SituationWorldState } from './situationEngine';
import { solveLinearSystem, solveSymbolicEquation } from './symbolicAlgebra';
import {
  evaluateLambdaExpr,
  LearnedLambdaSkill,
  parseLambdaProgram,
  validateLambdaBindings,
} from './lambdaLogicCore';
import { evaluateMathTheoryPredicate } from './egraphDatalog';
import { runInductiveRuleSynthesis } from './ruleInduction';
import {
  evaluatePhysicalPhase,
  foldArabicToken,
  formatPhaseLabel,
  formatSmartNumber,
  stripArabicDefiniteArticle,
} from './scientificReasoning';
import { solveLpExact, solveCpmSchedule, solveNest2d } from './craftSolvers';
import { solveFinanceExact, simulateBeam, solveAssignmentExact } from './craftBranches';
import {
  auditCrossModal, compilePerceptionToSoilAtoms, sha256HexSync,
} from './craftBrainBridge';
import { runUnifiedPipeline } from './unifiedPipeline';
import { soilRootOf, type SoilAtom } from './soilIr';
import { analyzeTabayyun, canonEntity, canonPredicate } from './tabayyun';
import {
  projectLambdaToArabicRootAlgebra,
  runStitchSleepCompression,
  wrapLtrIsolate,
} from './stitchCompression';

/**
 * ============================================================================
 * UNIFIED REASONING SPINE (SINGLE-SPINE GENERALIZATION)
 * ============================================================================
 *
 * Executes canonical `MizanIR` nodes against ONE unified store combining:
 *   - `SituationWorldState` (including `irFacts` and `irRules`)
 *   - `VerifiedFact[]` (from Arabic VSO / `FactStore`)
 *   - `HornRule[]` (including `R1: ك-ت-ب ⇒ ع-ل-م`, `R2`, `R3`, `IS_A`, `IN`)
 *   - `frontierSolver.ts` (arbitrary-precision BigInt/Rational evaluator)
 *
 * Every `VERIFIED` or `DEDUCED` result returned by this spine is strictly backed
 * by a TCB-minted `ProofCertificate`.
 */

export interface UnifiedSpineResult {
  readonly handled: boolean;
  readonly status: 'VERIFIED' | 'DEDUCED' | 'HALT';
  readonly answer: string;
  readonly arabicText?: string;
  readonly proofSteps: readonly string[];
  readonly certificate?: ProofCertificate;
  readonly proofHash: string;
  readonly nextSituationState: SituationWorldState;
  readonly toolUsed?: 'math_eval';
  readonly abductiveGaps?: readonly AbductiveGap[];
  /** Spine-intake solver/Tabayyun growth (verified:false), persisted by
   *  dialogue into workspace.perceivedAtoms for Turn-2 reasoning. */
  readonly perceivedAtoms?: SoilAtom[];
  readonly svgArtifact?: string;
  readonly exactMathVerified?: boolean;
  readonly verified?: false;
}

function atomTermKey(t: IRTerm): string {
  return t.kind === 'VAR' ? t.name : t.key;
}

function atomsEqual(a: IRAtom, b: IRAtom): boolean {
  if (a.kind !== b.kind || a.polarity !== b.polarity) return false;
  if (a.kind === 'IS_A' && b.kind === 'IS_A') {
    return atomTermKey(a.subject) === atomTermKey(b.subject) && a.typeKey === b.typeKey;
  }
  if (a.kind === 'COMP' && b.kind === 'COMP') {
    return atomTermKey(a.lhs) === atomTermKey(b.lhs) && a.op === b.op && a.rhs === b.rhs;
  }
  if (a.kind === 'ATTR_COMP' && b.kind === 'ATTR_COMP') {
    return (
      a.attr === b.attr &&
      a.op === b.op &&
      atomTermKey(a.lhs) === atomTermKey(b.lhs) &&
      atomTermKey(a.rhs) === atomTermKey(b.rhs)
    );
  }
  if (a.kind === 'PRED' && b.kind === 'PRED') {
    if (a.predKey !== b.predKey || a.args.length !== b.args.length) return false;
    return a.args.every((arg, idx) => atomTermKey(arg) === atomTermKey(b.args[idx]));
  }
  return false;
}

function atomsContradict(a: IRAtom, b: IRAtom): boolean {
  if (a.kind !== b.kind || a.polarity === b.polarity) return false;
  return atomsEqual(a, { ...b, polarity: a.polarity } as IRAtom);
}

function substituteTerm(t: IRTerm, binding: ReadonlyMap<string, IRTerm>): IRTerm {
  if (t.kind === 'VAR') {
    return binding.get(t.name) ?? t;
  }
  return t;
}

function substituteAtom(atom: IRAtom, binding: ReadonlyMap<string, IRTerm>): IRAtom {
  if (atom.kind === 'IS_A') {
    return { ...atom, subject: substituteTerm(atom.subject, binding) };
  }
  if (atom.kind === 'COMP') {
    return { ...atom, lhs: substituteTerm(atom.lhs, binding) };
  }
  if (atom.kind === 'ATTR_COMP') {
    return {
      ...atom,
      lhs: substituteTerm(atom.lhs, binding),
      rhs: substituteTerm(atom.rhs, binding),
    };
  }
  return {
    ...atom,
    args: atom.args.map((a) => substituteTerm(a, binding)),
  };
}

function isGroundAtomSatisfied(
  atom: IRAtom,
  knownFacts: readonly IRAtom[]
): { satisfied: boolean; ref: string } {
  // Direct fact match
  for (let i = 0; i < knownFacts.length; i++) {
    if (atomsEqual(atom, knownFacts[i])) {
      return { satisfied: true, ref: `IR_FACT:${formatIRAtom(knownFacts[i])}` };
    }
  }
  // Exact numeric comparative evaluation (e.g., gt(17, 2) -> 17 > 2 === true)
  if (atom.kind === 'COMP' && atom.lhs.kind === 'CONST' && typeof atom.lhs.numericValue === 'number') {
    const holds = evaluateComparator(atom.op, atom.lhs.numericValue, atom.rhs);
    const expected = atom.polarity === 'POSITIVE';
    if (holds === expected) {
      return {
        satisfied: true,
        ref: `ARITH_AXIOM:${atom.lhs.numericValue} ${formatComparatorSymbol(atom.op)} ${atom.rhsRaw}`,
      };
    }
  }
  // Procedural Mathematical Theory Predicates (prime, even, odd, number, integer, positive, negative, composite)
  if (atom.kind === 'IS_A' && atom.subject.kind === 'CONST' && typeof atom.subject.numericValue === 'number') {
    const th = evaluateMathTheoryPredicate(atom.typeKey, atom.subject.numericValue);
    if (th.recognized && th.holds === (atom.polarity === 'POSITIVE')) {
      return { satisfied: true, ref: th.axiomLabel };
    }
  }
  if (
    atom.kind === 'PRED' &&
    atom.args.length === 1 &&
    atom.args[0].kind === 'CONST' &&
    typeof atom.args[0].numericValue === 'number'
  ) {
    const th = evaluateMathTheoryPredicate(atom.predKey, atom.args[0].numericValue);
    if (th.recognized && th.holds === (atom.polarity === 'POSITIVE')) {
      return { satisfied: true, ref: th.axiomLabel };
    }
  }
  return { satisfied: false, ref: '' };
}

interface DerivedIRRecord {
  readonly atom: IRAtom;
  readonly steps: readonly ProofDerivationStep[];
  readonly refs: readonly string[];
}

function runUnifiedIRClosure(
  irFacts: readonly IRFactNode[],
  irRules: readonly IRRuleNode[],
  extraConstants: readonly IRTerm[] = [],
  maxHops = 6
): DerivedIRRecord[] {
  const known: DerivedIRRecord[] = [];
  const allAtoms: IRAtom[] = [];

  for (let fi = 0; fi < irFacts.length; fi++) {
    const f = irFacts[fi];
    const fid = f.id ?? `IRF-${fi + 1}`;
    for (const atom of f.atoms) {
      if (!allAtoms.some((x) => atomsEqual(x, atom))) {
        allAtoms.push(atom);
        known.push({
          atom,
          steps: [
            {
              stepId: `fact-${fid}`,
              rule: 'ASSERTED_FACT',
              inputs: [f.rawText],
              output: formatIRAtom(atom),
            },
          ],
          refs: [fid],
        });
      }
    }
  }

  // Collect all ground constant terms present in the EDB + query goal
  const constants = new Map<string, IRTerm>();
  const registerTerm = (t: IRTerm) => {
    if (t.kind === 'CONST') constants.set(t.key, t);
  };
  for (const t of extraConstants) registerTerm(t);
  for (const a of allAtoms) {
    if (a.kind === 'IS_A') registerTerm(a.subject);
    else if (a.kind === 'COMP') registerTerm(a.lhs);
    else if (a.kind === 'ATTR_COMP') {
      registerTerm(a.lhs);
      registerTerm(a.rhs);
    } else {
      a.args.forEach(registerTerm);
    }
  }

  for (let hop = 1; hop <= maxHops; hop++) {
    let added = false;
    for (let ri = 0; ri < irRules.length; ri++) {
      const rule = irRules[ri];
      if ((rule.modality ?? 'STRICT') !== 'STRICT') continue;
      if (rule.attrConstraints && rule.attrConstraints.length > 0) continue;
      const rid = rule.id ?? `IRR-${ri + 1}`;
      if (rule.forallVars.length !== 1) continue;
      const varName = rule.forallVars[0];

      for (const constTerm of constants.values()) {
        const binding = new Map<string, IRTerm>([[varName, constTerm]]);
        const premiseRefs: string[] = [rid];
        const premiseInputs: string[] = [];
        let allPremisesHold = true;

        for (const prem of rule.premises) {
          const groundPrem = substituteAtom(prem, binding);
          const check = isGroundAtomSatisfied(groundPrem, allAtoms);
          if (!check.satisfied) {
            allPremisesHold = false;
            break;
          }
          premiseRefs.push(check.ref);
          premiseInputs.push(formatIRAtom(groundPrem));
        }

        if (!allPremisesHold) continue;
        const derivedAtom = substituteAtom(rule.conclusion, binding);
        if (allAtoms.some((x) => atomsEqual(x, derivedAtom))) continue;

        allAtoms.push(derivedAtom);
        known.push({
          atom: derivedAtom,
          steps: [
            {
              stepId: `hop-${hop}-${rid}-${constTerm.kind === 'CONST' ? constTerm.key : 'v'}`,
              rule: `UNIVERSAL_MP(${rid})`,
              inputs: premiseInputs,
              output: formatIRAtom(derivedAtom),
            },
          ],
          refs: premiseRefs,
        });
        added = true;
      }
    }
    if (!added) break;
  }

  return known;
}

function answerArabicHornQuery(
  query: IRQueryNode,
  facts: readonly VerifiedFact[],
  rules: readonly HornRule[],
  corpus: LexiconCorpus
): Promise<{
  found: boolean;
  answerAr: string;
  proofSteps: string[];
  certificate?: ProofCertificate;
}> {
  return (async () => {
    if (query.goal.kind !== 'PRED' || !query.goal.arabicRoot || facts.length === 0) {
      return { found: false, answerAr: '', proofSteps: [] };
    }
    const targetRoot = query.goal.arabicRoot;
    const subjArg = query.goal.args[0];
    const objArg = query.goal.args[1];
    if (!subjArg || subjArg.kind !== 'CONST') {
      return { found: false, answerAr: '', proofSteps: [] };
    }
    const targetSubjKey = normalizeArabicEntityKey(subjArg.display);
    const targetObjKey = objArg && objArg.kind === 'CONST' ? normalizeArabicEntityKey(objArg.display) : null;

    // 1. Direct match in committed VerifiedFact[]
    const directFact = facts.find(
      (f) =>
        f.polarity === 'POSITIVE' &&
        f.verbRoot === targetRoot &&
        normalizeArabicEntityKey(f.subject) === targetSubjKey &&
        (!targetObjKey || normalizeArabicEntityKey(f.object) === targetObjKey)
    );
    if (directFact) {
      const steps: ProofDerivationStep[] = [
        {
          stepId: `direct-${directFact.id}`,
          rule: 'COMMITTED_FACT_LOOKUP',
          inputs: [directFact.sentence],
          output: `Fact(${directFact.verbRoot}, ${directFact.subject}, ${directFact.object})`,
        },
      ];
      const cert = await mintProofCertificate({
        kind: 'HORN_DEDUCTION',
        derivationSteps: steps,
        groundedReferences: [directFact.id, directFact.proofHash],
      });
      const answerAr = `نَعَمْ، ${query.goal.predDisplay} ${directFact.subject}${directFact.object ? ` ${directFact.object}` : ''} (مثبت في الحقيقة ${directFact.id}).`;
      return {
        found: true,
        answerAr,
        proofSteps: [`مطابقة مباشرة مع الحقيقة الموثقة ${directFact.id}: ${directFact.sentence}`],
        certificate: cert,
      };
    }

    // 2. Horn inference closure over FactStore + HornRule[] (e.g. R1: ك-ت-ب ⇒ ع-ل-م)
    const closure = await computeInferenceClosure([...facts], [...rules], corpus);
    const derived = closure.derivedFacts.find(
      (d) =>
        d.verbRoot === targetRoot &&
        normalizeArabicEntityKey(d.subject) === targetSubjKey &&
        (!targetObjKey || normalizeArabicEntityKey(d.object) === targetObjKey)
    );
    if (!derived) {
      return { found: false, answerAr: '', proofSteps: [] };
    }

    const parentSentences = derived.parentFactIds
      .map((pid) => facts.find((f) => f.id === pid)?.sentence ?? pid);
    const steps: ProofDerivationStep[] = [
      {
        stepId: `horn-${derived.id}`,
        rule: derived.ruleId,
        inputs: parentSentences,
        output: derived.sentence,
      },
    ];
    const cert = await mintProofCertificate({
      kind: 'HORN_DEDUCTION',
      derivationSteps: steps,
      groundedReferences: [derived.ruleId, ...derived.parentFactIds, ...derived.parentFactHashes],
      existingDigest: derived.derivationHash,
    });
    const ruleLabel = derived.appliedRuleChain?.join(' ← ') ?? derived.ruleId;
    const answerAr = `نَعَمْ، ${query.goal.predDisplay} ${derived.subject}${derived.object ? ` ${derived.object}` : ''} — ثبت ذلك بالاستنتاج المنطقي عبر القاعدة ${ruleLabel} انطلاقًا من: ${parentSentences.join('، ')}.`;
    return {
      found: true,
      answerAr,
      proofSteps: [
        `الاستدلال عبر القاعدة ${ruleLabel}: ${derived.sentence}`,
        `الحقائق المرجعية: ${derived.parentFactIds.join(', ')}`,
      ],
      certificate: cert,
    };
  })();
}

/**
 * Hydrates an opt-in verifiable domain axiom pack (`physics`, `biology`) into
 * a `SituationWorldState` idempotently (no duplicate IDs).
 */
export function applyVerifiableAxiomPackToSituationState(
  state: SituationWorldState,
  packId: AxiomPackId
): SituationWorldState {
  const pack = VERIFIABLE_AXIOM_PACKS[packId];
  const next = cloneSituationState(state);
  const existingFacts = [...(next.irFacts ?? [])];
  const existingAttrFacts = [...(next.irAttrFacts ?? [])];
  const existingRules = [...(next.irRules ?? [])];
  const activePacks = Array.from(new Set([...(next.activeAxiomPacks ?? []), packId]));

  for (const f of pack.facts) {
    if (!existingFacts.some((x) => x.id === f.id)) existingFacts.push(f);
  }
  for (const a of pack.attrFacts) {
    if (!existingAttrFacts.some((x) => x.id === a.id)) existingAttrFacts.push(a);
  }
  for (const r of pack.rules) {
    if (!existingRules.some((x) => x.id === r.id)) existingRules.push(r);
  }

  return {
    ...next,
    irFacts: existingFacts,
    irAttrFacts: existingAttrFacts,
    irRules: existingRules,
    activeAxiomPacks: activePacks,
  };
}

/**
 * Perceived SoilAtom read-through (Core Consolidation): when no formal
 * VERIFIED proof exists, answer from Craft perception/solver atoms as
 * unverified grounded growth — verified:false, no ProofCertificate,
 * never written into VerifiedFactStore. Conflicting perceived values
 * surface as TAARUD instead of picking a winner.
 */
function perceivedAttrAnswer(
  atoms: readonly SoilAtom[], entityKey: string, attr: string,
  entDisp: string, attrDisp: string, isAr: boolean,
  baseSit: SituationWorldState,
): UnifiedSpineResult | null {
  const ent = canonEntity(entityKey);
  const name = canonEntity(attr);
  const matches = atoms.filter((a) => a.attr
    && canonEntity(a.args[0] ?? '') === ent
    && canonEntity(a.attr.name) === name);
  if (!matches.length) return null;
  const report = analyzeTabayyun(matches);
  const sources = [...new Set(matches.map(
    (a) => `${a.provenance.source}: ${a.provenance.claim}`))];
  if (report.counts.taarud > 0) {
    const detail = report.taarud.map((c) => c.detail).join('; ');
    const answer = isAr
      ? `تَعَارُض (TAARUD) في القياسات المُدرَكة لـ${attrDisp} ${entDisp}: ${detail}. verified: false.`
      : `TAARUD among perceived measurements of ${attrDisp} of ${entDisp}: ${detail}. verified: false.`;
    return {
      handled: true, status: 'HALT', answer,
      arabicText: isAr ? answer : undefined,
      proofSteps: [`perceived read-through TAARUD: ${detail}`, ...sources],
      proofHash: sha256HexSync(JSON.stringify({ perceivedTaarud: ent, name, detail })),
      nextSituationState: baseSit, perceivedAtoms: [...matches],
      exactMathVerified: false, verified: false,
    };
  }
  const a = matches[0];
  const unc = a.attr!.uncertainty ? ` ± ${a.attr!.uncertainty}` : '';
  const val = `${a.attr!.value}${unc}${a.attr!.unit ? ` ${a.attr!.unit}` : ''}`;
  const answer = isAr
    ? `${attrDisp} ${entDisp} = ${val} (قياس مُدرَك غير مُتحقَّق، verified: false — المصدر: ${sources.join('؛ ')}).`
    : `The ${attrDisp} of ${entDisp} is ${val} (perceived measurement, unverified — verified: false; source: ${sources.join('; ')}).`;
  return {
    handled: true, status: 'DEDUCED', answer,
    arabicText: isAr ? answer : undefined,
    proofSteps: [
      `perceived read-through: ${name}(${ent}) = ${val} [${a.root}/${a.wazn}]`,
      ...sources.map((s) => `provenance: ${s}`),
    ],
    proofHash: sha256HexSync(JSON.stringify({
      perceived: ent, name, value: a.attr!.value, unit: a.attr!.unit, sources,
    })),
    nextSituationState: baseSit, perceivedAtoms: [...matches],
    exactMathVerified: false, verified: false,
  };
}

function perceivedQueryAnswer(
  atoms: readonly SoilAtom[], ir: IRQueryNode,
  baseSit: SituationWorldState,
): UnifiedSpineResult | null {
  const goal = ir.goal;
  let pred: string; let args: string[];
  if (goal.kind === 'IS_A') {
    if (goal.subject.kind !== 'CONST') return null;
    pred = 'is_a'; args = [goal.subject.key, goal.typeKey];
  } else if (goal.kind === 'PRED') {
    if (goal.args.some((t) => t.kind !== 'CONST')) return null;
    pred = goal.predKey;
    args = goal.args.map((t) => (t as { key: string }).key);
  } else {
    return null;
  }
  const cPred = canonPredicate(pred);
  const cArgs = args.map(canonEntity);
  const matches = atoms.filter((a) => !a.attr
    && canonPredicate(a.predicate) === cPred
    && a.args.length === cArgs.length
    && a.args.every((x, i) => canonEntity(x) === cArgs[i]));
  if (!matches.length) return null;
  const isAr = ir.language === 'ar';
  const sources = [...new Set(matches.map(
    (a) => `${a.provenance.source}: ${a.provenance.claim}`))];
  const polarities = new Set(matches.map((a) => a.polarity));
  if (polarities.size > 1) {
    const answer = isAr
      ? `تَعَارُض (TAARUD) في الإدراك حول ${cPred}(${cArgs.join('، ')}): مصادر متعارضة (${sources.join('؛ ')}). verified: false.`
      : `TAARUD among perceived atoms on ${cPred}(${cArgs.join(', ')}): conflicting sources (${sources.join('; ')}). verified: false.`;
    return {
      handled: true, status: 'HALT', answer,
      arabicText: isAr ? answer : undefined,
      proofSteps: [`perceived read-through TAARUD: ${cPred}(${cArgs.join(', ')})`, ...sources],
      proofHash: sha256HexSync(JSON.stringify({ perceivedTaarud: cPred, cArgs, sources })),
      nextSituationState: baseSit, perceivedAtoms: [...matches],
      exactMathVerified: false, verified: false,
    };
  }
  const holds = matches[0].polarity === goal.polarity;
  const answer = isAr
    ? `${holds ? 'نعم' : 'لا'} — ${cPred}(${cArgs.join('، ')}) بحسب الإدراك المُقاس (غير مُتحقَّق، verified: false — المصدر: ${sources.join('؛ ')}).`
    : `${holds ? 'Yes' : 'No'} — ${cPred}(${cArgs.join(', ')}) per perceived measurement (unverified, verified: false; source: ${sources.join('; ')}).`;
  return {
    handled: true, status: 'DEDUCED', answer,
    arabicText: isAr ? answer : undefined,
    proofSteps: [
      `perceived read-through: ${cPred}(${cArgs.join(', ')}) ${matches[0].polarity} [${matches[0].root}/${matches[0].wazn}]`,
      ...sources.map((s) => `provenance: ${s}`),
    ],
    proofHash: sha256HexSync(JSON.stringify({
      perceived: cPred, cArgs, polarity: matches[0].polarity, sources,
    })),
    nextSituationState: baseSit, perceivedAtoms: [...matches],
    exactMathVerified: false, verified: false,
  };
}

/**
 * Executes a normalized `MizanIR` node over the single unified store.
 */
export async function executeUnifiedSpineIR(params: {
  ir: MizanIR;
  situationState?: SituationWorldState;
  facts: readonly VerifiedFact[];
  rules: readonly HornRule[];
  corpus: LexiconCorpus;
  /** Craft perception/solver atoms (verified:false) for read-through
   *  when no formal proof exists. Never promoted to VERIFIED. */
  perceivedAtoms?: readonly SoilAtom[];
}): Promise<UnifiedSpineResult | null> {
  const baseSit = params.situationState
    ? cloneSituationState(params.situationState)
    : createEmptySituationState();

  const existingIRFacts: IRFactNode[] = [...(baseSit.irFacts ?? [])];
  const existingIRAttrFacts: IRAttrFactNode[] = [...(baseSit.irAttrFacts ?? [])];
  const existingIRRules: IRRuleNode[] = [...(baseSit.irRules ?? [])];
  const existingFormulaLaws: IRFormulaLawNode[] = [...(baseSit.irFormulaLaws ?? [])];

  // 0A-SPINE-INTAKE. Open-ended LP / CPM / nest / multi-source problems
  // execute here, inside the existing spine. Solver/Tabayyun growth is
  // verified:false with exact certificates tagged separately; it is
  // NEVER minted into a TCB ProofCertificate or VerifiedFactStore.
  if (
    params.ir.kind === 'LP_OPTIMIZE' || params.ir.kind === 'CPM_SCHEDULE'
    || params.ir.kind === 'NEST_2D' || params.ir.kind === 'MULTI_SOURCE_TABAYYUN'
    || params.ir.kind === 'FINANCE_LEDGER' || params.ir.kind === 'BEAM_SIM'
    || params.ir.kind === 'ASSIGN_CSP' || params.ir.kind === 'QUANTITY_CLAIMS'
  ) {
    const ir = params.ir;
    const isAr = ir.language === 'ar';
    const abstain = (missing: readonly string[]): UnifiedSpineResult => ({
      handled: true,
      status: 'HALT',
      answer: isAr
        ? `مُتَشَابِه (MUTASHABIH): لا يمكن الحل دون تخمين — الكميات الناقصة: ${missing.join('، ')}.`
        : `MUTASHABIH: cannot solve without guessing — missing quantities: ${missing.join(', ')}.`,
      arabicText: isAr
        ? `مُتَشَابِه (MUTASHABIH): الكميات الناقصة: ${missing.join('، ')}.`
        : undefined,
      proofSteps: [`spine-intake ${ir.kind}: abstain, missing ${missing.join('; ')}`],
      proofHash: sha256HexSync(JSON.stringify({ kind: ir.kind, missing, raw: ir.rawText })),
      nextSituationState: baseSit,
      perceivedAtoms: [],
      exactMathVerified: false,
      verified: false,
    });
    if (ir.missingQuantities.length > 0) return abstain(ir.missingQuantities);

    if (ir.kind === 'LP_OPTIMIZE') {
      const result = solveLpExact({
        sense: ir.sense,
        variables: ir.items.map((i) => i.name),
        objective: Object.fromEntries(ir.items.map((i) => [i.name, i.objective!])),
        constraints: ir.resources.map((r) => ({
          name: r.name,
          coeffs: Object.fromEntries(ir.items.map((i) => [
            i.name,
            ir.consumption.find((c) => c.item === i.name && c.resource === r.name)?.amount ?? '0',
          ])),
          op: '<=' as const,
          rhs: r.cap!,
        })),
      });
      const atoms = compilePerceptionToSoilAtoms({
        visionResults: [{ tool: 'solve.lp', source: 'spine-intake', result }],
      }).atoms;
      const vars = result.variables
        ? Object.entries(result.variables).map(([k, v]) => `${k} = ${v}`).join(', ')
        : '';
      const answer = result.status === 'OPTIMAL'
        ? (isAr
          ? `الحل الأمثل الدقيق: ${vars}. قيمة الهدف = ${result.objective}. شهادة الازدواجية القوية c^T x = b^T y = ${result.certificate?.dualObjective} (BigInt دقيق). verified: false.`
          : `Exact optimum: ${vars}. Objective = ${result.objective}. Strong-duality certificate c^T x = b^T y = ${result.certificate?.dualObjective} (exact BigInt). verified: false.`)
        : (isAr
          ? `البرمجة الخطية: ${result.status}${result.witness ? ` — ${result.witness}` : ''}${result.haltReason ? ` — ${result.haltReason}` : ''}. verified: false.`
          : `Linear program: ${result.status}${result.witness ? ` — ${result.witness}` : ''}${result.haltReason ? ` — ${result.haltReason}` : ''}. verified: false.`);
      return {
        handled: true,
        status: result.status === 'OPTIMAL' ? 'DEDUCED' : 'HALT',
        answer,
        arabicText: isAr ? answer : undefined,
        proofSteps: [
          `spine-intake LP_OPTIMIZE (${ir.rootAnchor}): ${result.status}, objective ${result.objective ?? 'n/a'}, iterations ${result.iterations}`,
          `strong duality exact: ${result.certificate?.strongDualityExact ?? false}`,
        ],
        proofHash: result.proofSha256,
        nextSituationState: baseSit,
        perceivedAtoms: atoms,
        exactMathVerified: result.exactMathVerified,
        verified: false,
      };
    }

    if (ir.kind === 'CPM_SCHEDULE') {
      const result = solveCpmSchedule({
        tasks: ir.tasks.map((t) => ({
          id: t.id, label: t.label, duration: t.duration!, deps: [...t.deps],
        })),
        deadline: ir.deadline,
        unit: ir.unit,
      });
      if (result.status === 'HALT') {
        return {
          handled: true, status: 'HALT',
          answer: isAr
            ? `توقّف الجدولة (HALT): ${result.haltReason ?? 'مدخل غير صالح'}${result.cycle ? ` — الدورة: ${result.cycle.join(' -> ')}` : ''}. verified: false.`
            : `Schedule HALT: ${result.haltReason ?? 'invalid input'}${result.cycle ? ` — cycle: ${result.cycle.join(' -> ')}` : ''}. verified: false.`,
          arabicText: isAr ? `توقّف الجدولة (HALT): ${result.haltReason ?? ''}` : undefined,
          proofSteps: [`spine-intake CPM_SCHEDULE: HALT ${result.haltReason ?? ''}`],
          proofHash: result.proofSha256,
          nextSituationState: baseSit,
          perceivedAtoms: [],
          exactMathVerified: false,
          verified: false,
        };
      }
      // Deadline cross-check through the same Tabayyun/audit algebra.
      const audit = ir.deadline !== undefined
        ? auditCrossModal({
          visionResults: [{ tool: 'solve.cpm', source: 'spine-intake', result }],
          constraints: [{
            entity: 'project', attr: 'makespan', op: '<=',
            value: ir.deadline, unit: ir.unit, source: 'contract-deadline',
          }],
        })
        : null;
      const atoms = audit?.atoms ?? compilePerceptionToSoilAtoms({
        visionResults: [{ tool: 'solve.cpm', source: 'spine-intake', result }],
      }).atoms;
      const overdue = result.deadlineCheck?.status === 'OVERDUE';
      const furqan = audit?.tabayyun.taarud[0]?.furqan;
      const answer = isAr
        ? `مدة المشروع الدقيقة = ${result.makespan} ${ir.unit}. المسار الحرج: ${result.criticalPath.join(' -> ')}.${result.deadlineCheck ? ` الموعد النهائي ${result.deadlineCheck.deadline}: ${overdue ? 'تَعَارُض (TAARUD) — متأخر' : 'مُحْكَم (MUHKAM) — في الموعد'}، الفائض الدقيق ${result.deadlineCheck.slack}.` : ''}${furqan ? ` الفُرْقَان: ${furqan.questionAr}` : ''} verified: false.`
        : `Exact makespan = ${result.makespan} ${ir.unit}. Critical path: ${result.criticalPath.join(' -> ')}.${result.deadlineCheck ? ` Deadline ${result.deadlineCheck.deadline}: ${overdue ? 'TAARUD — overdue' : 'MUHKAM — on time'}, exact slack ${result.deadlineCheck.slack}.` : ''}${furqan ? ` Furqan: ${furqan.questionEn}` : ''} verified: false.`;
      return {
        handled: true, status: overdue ? 'HALT' : 'DEDUCED', answer,
        arabicText: isAr ? answer : undefined,
        proofSteps: [
          `spine-intake CPM_SCHEDULE (${ir.rootAnchor}): makespan ${result.makespan} ${ir.unit}, critical ${result.criticalPath.join('->')}`,
          ...(audit ? [`audit.cross_modal verdict ${audit.verdict}`] : []),
        ],
        proofHash: audit?.proofSha256 ?? result.proofSha256,
        nextSituationState: baseSit,
        perceivedAtoms: atoms,
        svgArtifact: result.ganttSvg,
        exactMathVerified: result.exactMathVerified,
        verified: false,
      };
    }

    if (ir.kind === 'NEST_2D') {
      const result = solveNest2d({
        sheet: { width: ir.sheet!.width, height: ir.sheet!.height, kerf: ir.kerf },
        parts: ir.parts.map((p) => ({ ...p })),
      });
      const atoms = compilePerceptionToSoilAtoms({
        visionResults: [{ tool: 'solve.nest2d', source: 'spine-intake', result }],
      }).atoms;
      const answer = result.status === 'OK'
        ? (isAr
          ? `خطة التقطيع: ${result.sheets} لوح، الاستغلال الدقيق ${result.utilization} (${result.utilizationPercent}%). شهادة BigInt: لا تداخل واحتواء كامل. verified: false.`
          : `Cut plan: ${result.sheets} sheet(s), exact utilization ${result.utilization} (${result.utilizationPercent}%). BigInt certificate: zero overlap, full containment. verified: false.`)
        : (isAr
          ? `توقّف التقطيع (HALT): ${result.haltReason ?? 'مدخل غير صالح'}. verified: false.`
          : `Nesting HALT: ${result.haltReason ?? 'invalid input'}. verified: false.`);
      return {
        handled: true,
        status: result.status === 'OK' ? 'DEDUCED' : 'HALT',
        answer,
        arabicText: isAr ? answer : undefined,
        proofSteps: [
          `spine-intake NEST_2D (${ir.rootAnchor}): ${result.status}, sheets ${result.sheets}, utilization ${result.utilization}`,
        ],
        proofHash: result.proofSha256,
        nextSituationState: baseSit,
        perceivedAtoms: atoms,
        svgArtifact: result.cutPlanSvg || undefined,
        exactMathVerified: result.exactMathVerified,
        verified: false,
      };
    }

    if (ir.kind === 'FINANCE_LEDGER') {
      const result = solveFinanceExact({
        currency: ir.currency,
        lines: ir.lines.map((l) => ({ ...l })),
        discountPercent: ir.discountPercent,
        taxPercent: ir.taxPercent,
        claimedSubtotal: ir.claimedSubtotal,
        claimedDiscount: ir.claimedDiscount,
        claimedTax: ir.claimedTax,
        claimedTotal: ir.claimedTotal,
        cashflows: ir.cashflows.map((c) => ({ ...c })),
        npvPercent: ir.npvPercent,
      });
      const atoms = compilePerceptionToSoilAtoms({
        visionResults: [{ tool: 'solve.finance', source: 'spine-intake', result }],
      }).atoms;
      const npvPart = result.npv
        ? (isAr
          ? ` القيمة الحالية الصافية الدقيقة = ${result.npv.npvExact} (مقرّبة ${result.npv.npvRounded}).`
          : ` Exact NPV = ${result.npv.npvExact} (rounded ${result.npv.npvRounded}).`)
        : '';
      const answer = result.status === 'HALT'
        ? (isAr
          ? `توقّف الحساب المالي (HALT): ${result.haltReason ?? 'مدخل غير صالح'}. verified: false.`
          : `Finance HALT: ${result.haltReason ?? 'invalid input'}. verified: false.`)
        : result.status === 'TAARUD'
          ? (isAr
            ? `تَعَارُض (TAARUD): الإجمالي الدقيق = ${result.totalRounded} ${result.currency} (${result.totalCents} سنتًا)، لكن ${result.furqan?.questionAr ?? ''}${npvPart} verified: false.`
            : `TAARUD: exact total = ${result.totalRounded} ${result.currency} (${result.totalCents} cents), but ${result.furqan?.questionEn ?? ''}${npvPart} verified: false.`)
          : (isAr
            ? `مُحْكَم (MUHKAM): الإجمالي الدقيق = ${result.totalRounded} ${result.currency} (${result.totalCents} سنتًا؛ ضريبة ${result.taxCents} سنتًا، خصم ${result.totalDiscountCents} سنتًا). دفتر سنتات متوازن بالضبط (BigInt).${npvPart} verified: false.`
            : `MUHKAM: exact total = ${result.totalRounded} ${result.currency} (${result.totalCents} cents; tax ${result.taxCents} cents, discount ${result.totalDiscountCents} cents). Cent ledger balances exactly (BigInt).${npvPart} verified: false.`);
      return {
        handled: true,
        status: result.status === 'OK' ? 'DEDUCED' : 'HALT',
        answer, arabicText: isAr ? answer : undefined,
        proofSteps: [
          `spine-intake FINANCE_LEDGER (${ir.rootAnchor}): ${result.verdict}, totalCents=${result.totalCents}, discrepancies=${result.discrepancies.length}`,
          `cent ledger balanced exact: ${result.certificate.centLedgerBalanced}`,
        ],
        proofHash: result.proofSha256,
        nextSituationState: baseSit,
        perceivedAtoms: atoms,
        exactMathVerified: result.exactMathVerified,
        verified: false,
      };
    }

    if (ir.kind === 'BEAM_SIM') {
      const result = simulateBeam({
        support: ir.support, length: ir.length,
        pointLoads: ir.pointLoads.map((p) => ({ ...p })),
        udls: ir.udls.map((u) => ({ ...u })),
        section: ir.section ? { ...ir.section } : undefined,
        youngsModulus: ir.youngsModulus,
        yieldStress: ir.yieldStress,
      });
      const atoms = compilePerceptionToSoilAtoms({
        visionResults: [{ tool: 'sim.beam', source: 'spine-intake', result }],
      }).atoms;
      const reactionText = result.reactions.leftN !== undefined
        ? `R_left = ${result.reactions.leftN} N, R_right = ${result.reactions.rightN} N`
        : `R_fixed = ${result.reactions.fixedN} N, M_fixed = ${result.reactions.fixedEndMomentNm} N·m`;
      const answer = result.status === 'HALT'
        ? (isAr
          ? `توقّف تحليل الكمرة (HALT): ${result.haltReason ?? 'مدخل غير صالح'}. verified: false.`
          : `Beam HALT: ${result.haltReason ?? 'invalid input'}. verified: false.`)
        : (isAr
          ? `تحليل الكمرة الدقيق (${result.support}، البحر ${result.lengthM} م): ${reactionText}. أقصى عزم انحناء = ${result.moment.maxAbsNm} N·m عند x=${result.moment.maxAbsAtM} م، أقصى قص = ${result.shear.maxAbsN} N.${result.stress ? ` أقصى إجهاد = ${result.stress.maxAbsMPa} MPa.` : ''}${result.deflection ? ` أقصى انحراف = ${result.deflection.maxAbsDownwardMm} مم.` : ''} باقي الاتزان الدقيق = ${result.equilibrium.residual}. verified: false.`
          : `Exact beam analysis (${result.support}, span ${result.lengthM} m): ${reactionText}. Max |moment| = ${result.moment.maxAbsNm} N·m at x=${result.moment.maxAbsAtM} m, max |shear| = ${result.shear.maxAbsN} N.${result.stress ? ` Max stress = ${result.stress.maxAbsMPa} MPa.` : ''}${result.deflection ? ` Max deflection = ${result.deflection.maxAbsDownwardMm} mm.` : ''} Exact equilibrium residual = ${result.equilibrium.residual}. verified: false.`);
      return {
        handled: true,
        status: result.status === 'HALT' ? 'HALT' : 'DEDUCED',
        answer, arabicText: isAr ? answer : undefined,
        proofSteps: [
          `spine-intake BEAM_SIM (${ir.rootAnchor}): ${result.status}, maxMoment=${result.moment.maxAbsNm} N·m, residual=${result.equilibrium.residual}`,
        ],
        proofHash: result.proofSha256,
        nextSituationState: baseSit,
        perceivedAtoms: atoms,
        svgArtifact: result.status === 'OK' ? result.beamSvg : undefined,
        exactMathVerified: result.exactMathVerified,
        verified: false,
      };
    }

    if (ir.kind === 'ASSIGN_CSP') {
      const result = solveAssignmentExact({
        variables: ir.variables.map((v) => ({ id: v.id, domain: [...v.domain] })),
        constraints: ir.constraints.map((c) => ({
          id: c.id, type: c.type, vars: [...c.vars],
          value: c.value,
          values: c.values ? [...c.values] : undefined,
          tuples: c.tuples ? c.tuples.map((t) => [...t]) : undefined,
        })),
      });
      const atoms = compilePerceptionToSoilAtoms({
        visionResults: [{ tool: 'solve.assign', source: 'spine-intake', result }],
      }).atoms;
      const assignmentText = result.assignment
        ? Object.entries(result.assignment)
          .map(([k, v]) => `${k} = ${JSON.stringify(v)}`).join(', ')
        : '';
      const answer = result.status === 'FEASIBLE'
        ? (isAr
          ? `تعيين ممكن وموثّق الشهادة: ${assignmentText}. كل القيود أُعيد فحصها بالضبط. verified: false.`
          : `Feasible assignment with re-checked certificate: ${assignmentText}. Every constraint verified exactly. verified: false.`)
        : result.status === 'UNSAT'
          ? (isAr
            ? `غير قابل للإشباع (UNSAT): شاهد أصغري بالاحتواء [${result.witness?.constraintIds.join('، ') ?? ''}] — إزالة أي قيد منه تجعل الباقي قابلًا للإشباع (أُعيد حلّ كل إزالة). verified: false.`
            : `UNSAT: inclusion-minimal witness [${result.witness?.constraintIds.join(', ') ?? ''}] — removing any one witness constraint makes the remainder satisfiable (each removal re-solved). verified: false.`)
          : (isAr
            ? `توقّف التعيين (HALT): ${result.haltReason ?? 'مدخل غير صالح'}. verified: false.`
            : `Assign HALT: ${result.haltReason ?? 'invalid input'}. verified: false.`);
      return {
        handled: true,
        status: result.status === 'FEASIBLE' ? 'DEDUCED' : 'HALT',
        answer, arabicText: isAr ? answer : undefined,
        proofSteps: [
          `spine-intake ASSIGN_CSP (${ir.rootAnchor}): ${result.status}, nodes=${result.search.nodes}, backtracks=${result.search.backtracks}`,
        ],
        proofHash: result.proofSha256,
        nextSituationState: baseSit,
        perceivedAtoms: atoms,
        exactMathVerified: result.exactMathVerified,
        verified: false,
      };
    }

    if (ir.kind === 'QUANTITY_CLAIMS') {
      const ratNum = (s: string): number => {
        const [n, d] = s.split('/');
        return Number(n) / Number(d ?? 1);
      };
      const atoms: SoilAtom[] = ir.claims.map((c, i) => {
        const isRange = c.low !== undefined && c.high !== undefined;
        const mid = isRange
          ? (ratNum(c.low!) + ratNum(c.high!)) / 2 : ratNum(c.value ?? '0');
        const half = isRange
          ? Math.abs(ratNum(c.high!) - ratNum(c.low!)) / 2 : 0;
        return {
          id: `SPINE-QTY-${i + 1}`,
          root: soilRootOf(c.attr), wazn: 'ATTR_VALUE' as const,
          predicate: c.attr, args: [c.entity], polarity: 'POSITIVE' as const,
          provenance: {
            tier: 'USER' as const, source: 'spine-intake',
            claim: isRange
              ? `${c.attr} of ${c.entity.replace(/_/g, ' ')} is between ${c.low} and ${c.high} ${c.unit} (range preserved, exact)`
              : `${c.attr} of ${c.entity.replace(/_/g, ' ')} is ${c.value} ${c.unit} (exact, unit-normalized)`,
          },
          verified: false as const,
          attr: {
            name: c.attr, value: mid, unit: c.unit,
            ...(half > 0 ? { uncertainty: half } : {}),
          },
        };
      });
      const listing = ir.claims.map((c) => c.low !== undefined
        ? `${c.attr}(${c.entity}) ∈ [${c.low}, ${c.high}] ${c.unit}`
        : `${c.attr}(${c.entity}) = ${c.value} ${c.unit}`).join('; ');
      const answer = isAr
        ? `كميات مُجمّعة بدقة من النثر (وحدات مُطبّعة، المدى محفوظ كمدى لا قيمة مُختلقة): ${listing}. verified: false.`
        : `Quantities compiled exactly from messy prose (units normalized, ranges preserved as ranges — no fabricated point value): ${listing}. verified: false.`;
      return {
        handled: true, status: 'DEDUCED', answer,
        arabicText: isAr ? answer : undefined,
        proofSteps: [
          `spine-intake QUANTITY_CLAIMS (${ir.rootAnchor}): ${ir.claims.length} claim(s) -> SoilAtoms verified:false`,
        ],
        proofHash: sha256HexSync(JSON.stringify({
          kind: ir.kind, claims: ir.claims, raw: ir.rawText,
        })),
        nextSituationState: baseSit,
        perceivedAtoms: atoms,
        exactMathVerified: true,
        verified: false,
      };
    }

    // MULTI_SOURCE_TABAYYUN through the unified pipeline (pillar 2).
    const pipeline = runUnifiedPipeline({ sources: ir.sources });
    const report = pipeline.tabayyun;
    const atoms = report
      ? [...report.muhkam, ...report.mutashabih].flatMap((c) => c.atoms)
      : [];
    const verdict = !report ? 'HALT'
      : report.counts.taarud > 0 ? 'TAARUD'
        : report.counts.muhkam > 0 ? 'MUHKAM' : 'MUTASHABIH';
    const furqan = pipeline.furqanQuestions[0];
    const answer = isAr
      ? `التبيّن عبر المصادر: ${verdict === 'MUHKAM' ? 'مُحْكَم' : verdict === 'TAARUD' ? 'تَعَارُض' : verdict === 'MUTASHABIH' ? 'مُتَشَابِه' : 'HALT'} (${verdict}) — مُحْكَم ${report?.counts.muhkam ?? 0}، مُتَشَابِه ${report?.counts.mutashabih ?? 0}، تعارض ${report?.counts.taarud ?? 0}.${furqan ? ` الفُرْقَان: ${furqan.questionAr}` : ''} verified: false.`
      : `Multi-source Tabayyun: ${verdict} — muhkam ${report?.counts.muhkam ?? 0}, mutashabih ${report?.counts.mutashabih ?? 0}, taarud ${report?.counts.taarud ?? 0}.${furqan ? ` Furqan: ${furqan.questionEn}` : ''} verified: false.`;
    return {
      handled: true,
      status: verdict === 'MUHKAM' ? 'DEDUCED' : 'HALT',
      answer,
      arabicText: isAr ? answer : undefined,
      proofSteps: [
        `spine-intake MULTI_SOURCE_TABAYYUN (${ir.rootAnchor}): ${verdict}`,
        ...pipeline.traceEn,
      ],
      proofHash: sha256HexSync(JSON.stringify({
        kind: ir.kind, verdict, counts: report?.counts ?? null,
        sources: ir.sources.map((s) => s.text),
      })),
      nextSituationState: baseSit,
      perceivedAtoms: atoms,
      exactMathVerified: verdict === 'MUHKAM' || verdict === 'TAARUD',
      verified: false,
    };
  }

  // 0. Compound Compositional IR (e.g. "Penguins are birds that do not fly" -> Taxonomy + Exception)
  if (params.ir.kind === 'COMPOUND') {
    let curSit = baseSit;
    const allSteps: ProofDerivationStep[] = [];
    const allRefs: string[] = [];
    const stepTexts: string[] = [];

    for (const item of params.ir.items) {
      const sub = await executeUnifiedSpineIR({
        ...params,
        ir: item,
        situationState: curSit,
      });
      if (!sub || sub.status === 'HALT') return sub;
      curSit = sub.nextSituationState;
      if (sub.certificate) {
        allSteps.push(...sub.certificate.derivationSteps);
        allRefs.push(...sub.certificate.groundedReferences);
      }
      stepTexts.push(...sub.proofSteps);
    }

    const cert = await mintProofCertificate({
      kind: 'UNIVERSAL_RULE_COMPILE',
      derivationSteps:
        allSteps.length > 0
          ? allSteps
          : [
              {
                stepId: 'compound-compile',
                rule: 'CCG_COMPOUND_COMPILE',
                inputs: [params.ir.rawText],
                output: stepTexts.join(' ; '),
              },
            ],
      groundedReferences: allRefs.length > 0 ? allRefs : ['CCG_COMPOUND'],
    });

    const isAr = params.ir.language === 'ar';
    return {
      handled: true,
      status: 'VERIFIED',
      answer: isAr
        ? `تمّ توثيق وبناء القواعد المركّبة: ${stepTexts.join(' ؛ ')}.`
        : `Verified and compiled compound rules: ${stepTexts.join('; ')}.`,
      arabicText: isAr ? `تمّ توثيق وبناء القواعد المركّبة: ${stepTexts.join(' ؛ ')}.` : undefined,
      proofSteps: stepTexts,
      certificate: cert,
      proofHash: cert.digest,
      nextSituationState: curSit,
    };
  }

  // 0B. Numeric Attribute Fact (e.g. "The density of ice is 0.917 g/cm3", "الخشب كثافته 0.7")
  if (params.ir.kind === 'ATTR_FACT') {
    const attrId = params.ir.id ?? `IRAF-${existingIRAttrFacts.length + 1}`;
    const storedAttr: IRAttrFactNode = { ...params.ir, id: attrId };
    const isArAttr = storedAttr.language === 'ar';
    const attrDisp = formatAttrDisplay(storedAttr.attr, storedAttr.language);
    const entDisp =
      storedAttr.entity.kind === 'CONST' ? storedAttr.entity.display : storedAttr.entity.name;
    const summary = `${attrDisp}(${entDisp}) = ${storedAttr.value}${storedAttr.unit ? ` ${storedAttr.unit}` : ''}`;
    const cert = await mintProofCertificate({
      kind: 'CONCEPTUAL_FACT_COMMIT',
      derivationSteps: [
        {
          stepId: `attr-${attrId}`,
          rule: 'NUMERIC_ATTRIBUTE_COMMIT',
          inputs: [storedAttr.rawText],
          output: summary,
        },
      ],
      groundedReferences: [attrId, `ATTR:${storedAttr.attr}:${entDisp}`],
    });
    const nextSit: SituationWorldState = {
      ...baseSit,
      stepCounter: baseSit.stepCounter + 1,
      irAttrFacts: [...existingIRAttrFacts, storedAttr],
      eventLog: [
        ...baseSit.eventLog,
        {
          step: baseSit.stepCounter + 1,
          kind: 'IR_ATTR_FACT',
          premise: storedAttr.rawText,
          summary: `${attrId}: ${summary}`,
          proofHash: cert.digest,
        },
      ],
    };
    const answerText = isArAttr
      ? `تمّ توثيق الخاصية العددية [${attrId}]: ${summary}.`
      : `Verified and committed [${attrId}]: ${summary}.`;
    return {
      handled: true,
      status: 'VERIFIED',
      answer: answerText,
      arabicText: isArAttr ? answerText : undefined,
      proofSteps: [isArAttr ? `توثيق [${attrId}]: ${summary}` : `Committed [${attrId}]: ${summary}`],
      certificate: cert,
      proofHash: cert.digest,
      nextSituationState: nextSit,
    };
  }

  // 0B-FORMULA. Algebraic Entity-Attribute Formula Law ("If a rectangle has width w and height h, its area is w * h")
  if (params.ir.kind === 'FORMULA_LAW') {
    const isAr = params.ir.language === 'ar';
    const lawId = params.ir.id ?? `IRFL-${existingFormulaLaws.length + 1}`;
    const storedLaw: IRFormulaLawNode = { ...params.ir, id: lawId };
    const targetDisp = formatAttrDisplay(storedLaw.targetAttr, storedLaw.language);
    const bindingsSummary = storedLaw.inputBindings
      .map((b) => `${formatAttrDisplay(b.attr, storedLaw.language)}=${b.varName}`)
      .join(', ');
    const lawSig = `${storedLaw.entityTypeDisplay ? `${storedLaw.entityTypeDisplay}: ` : ''}${targetDisp} = ${storedLaw.expression} (${bindingsSummary})`;
    const cert = await mintProofCertificate({
      kind: 'UNIVERSAL_RULE_COMPILE',
      derivationSteps: [
        {
          stepId: `formula-law-${lawId}`,
          rule: 'ALGEBRAIC_FORMULA_LAW_COMPILE',
          inputs: [storedLaw.rawText],
          output: lawSig,
        },
      ],
      groundedReferences: [lawId, `FORMULA:${storedLaw.targetAttr}=${storedLaw.expression}`],
    });
    const nextSit: SituationWorldState = {
      ...baseSit,
      stepCounter: baseSit.stepCounter + 1,
      irFormulaLaws: [...existingFormulaLaws, storedLaw],
      eventLog: [
        ...baseSit.eventLog,
        {
          step: baseSit.stepCounter + 1,
          kind: 'IR_FORMULA_LAW',
          premise: storedLaw.rawText,
          summary: `${lawId}: ${lawSig}`,
          proofHash: cert.digest,
        },
      ],
    };
    const answerText = isAr
      ? `تمّ توثيق وبناء القانون الجبري [${lawId}]: ${lawSig}.`
      : `Verified and compiled algebraic law [${lawId}]: ${lawSig}.`;
    return {
      handled: true,
      status: 'VERIFIED',
      answer: answerText,
      arabicText: isAr ? answerText : undefined,
      proofSteps: [isAr ? `بناء القانون الجبري [${lawId}]: ${lawSig}` : `Compiled [${lawId}]: ${lawSig}`],
      certificate: cert,
      proofHash: cert.digest,
      nextSituationState: nextSit,
      toolUsed: 'math_eval',
    };
  }

  // Shared helper: lookup committed numeric attribute with bilingual E-Graph & Arabic folding
  const lookupEntityAttrFact = (entityKey: string, attr: string): IRAttrFactNode | undefined => {
    const foldKey = (s: string) => stripArabicDefiniteArticle(foldArabicToken(s));
    const matchedKeys = new Set<string>([
      entityKey.trim().toLowerCase(),
      foldArabicToken(entityKey),
      foldKey(entityKey),
    ]);
    for (const eq of baseSit.learnedEquivalences ?? []) {
      const enLow = eq.en.trim().toLowerCase();
      const arFold = foldArabicToken(eq.ar);
      const arBare = stripArabicDefiniteArticle(arFold);
      if (
        matchedKeys.has(enLow) ||
        matchedKeys.has(eq.ar.trim()) ||
        matchedKeys.has(arFold) ||
        matchedKeys.has(arBare)
      ) {
        matchedKeys.add(enLow);
        matchedKeys.add(eq.ar.trim());
        matchedKeys.add(arFold);
        matchedKeys.add(arBare);
      }
    }
    for (const af of existingIRAttrFacts) {
      if (af.attr !== attr || af.entity.kind !== 'CONST') continue;
      const afKey = af.entity.key.trim().toLowerCase();
      const afFold = foldArabicToken(af.entity.key);
      const afBare = stripArabicDefiniteArticle(afFold);
      if (matchedKeys.has(afKey) || matchedKeys.has(afFold) || matchedKeys.has(afBare)) {
        return af;
      }
    }
    return undefined;
  };

  // 0B-COMPARE. Cross-Entity Comparative & Superlative Attribute Query (EN & AR)
  if (params.ir.kind === 'ENTITY_COMPARE_QUERY') {
    const q = params.ir;
    const isAr = q.language === 'ar';
    const attrDisp = formatAttrDisplay(q.attr, q.language);
    const resolved: Array<{
      entity: { key: string; display: string };
      fact: IRAttrFactNode;
    }> = [];
    const missingGaps: AbductiveGap[] = [];

    for (const ent of q.entities) {
      const hit = lookupEntityAttrFact(ent.key, q.attr);
      if (hit) {
        resolved.push({ entity: ent, fact: hit });
      } else {
        missingGaps.push({
          kind: 'MISSING_NUMERIC_ATTR',
          entity: ent.key,
          attr: q.attr,
          expectedType: q.attr === 'atomic_number' ? 'element' : undefined,
          researchTerm: ent.display,
          researchAttrs: [q.attr],
          promptEn: `Missing numeric attribute ${q.attr}(${ent.display}).`,
          promptAr: `قيمة الخاصية العددية مفقودة: ${attrDisp}(${ent.display}).`,
        });
      }
    }

    if (missingGaps.length > 0) {
      const haltHash = await sha256Hex(
        canonicalStringify({ halt: 'ENTITY_COMPARE_MISSING_ATTR', attr: q.attr, missing: missingGaps.map((g) => g.entity) })
      );
      const missingStr = missingGaps.map((g) => (isAr ? g.promptAr : g.promptEn)).join('; ');
      const answerText = isAr
        ? `توقف الاستدلال (نقص بيانات مقارنة ${attrDisp}): ${missingStr}.`
        : `HALT (INSUFFICIENT_EVIDENCE): cannot compare ${attrDisp} yet. Missing: ${missingStr}.`;
      return {
        handled: true,
        status: 'HALT',
        answer: answerText,
        arabicText: isAr ? answerText : undefined,
        proofSteps: [`HALT(INSUFFICIENT_EVIDENCE): ${missingStr}`],
        proofHash: haltHash,
        nextSituationState: baseSit,
        abductiveGaps: missingGaps,
      };
    }

    // Verify unit compatibility across resolved numeric facts
    const units = Array.from(new Set(resolved.map((r) => (r.fact.unit || '').trim())));
    if (units.length > 1) {
      const haltHash = await sha256Hex(
        canonicalStringify({ halt: 'ENTITY_COMPARE_UNIT_MISMATCH', attr: q.attr, units })
      );
      const desc = resolved.map((r) => `${r.entity.display}=${r.fact.value} ${r.fact.unit}`).join(' vs ');
      const answerText = isAr
        ? `توقف الاستدلال (اختلاف الوحدات في ${attrDisp}): لا يمكن المقارنة المباشرة بين ${desc}.`
        : `HALT (UNIT_MISMATCH): cannot directly compare ${attrDisp} across incompatible units (${desc}).`;
      return {
        handled: true,
        status: 'HALT',
        answer: answerText,
        arabicText: isAr ? answerText : undefined,
        proofSteps: [`HALT(UNIT_MISMATCH): ${desc}`],
        proofHash: haltHash,
        nextSituationState: baseSit,
      };
    }

    const unitSuffix = units[0] ? ` ${units[0]}` : '';
    const steps: ProofDerivationStep[] = resolved.map((r, idx) => ({
      stepId: `cmp-lookup-${idx + 1}`,
      rule: 'VERIFIED_ATTR_PREMISE',
      inputs: [r.fact.rawText],
      output: `${q.attr}(${r.entity.display}) = ${formatSmartNumber(r.fact.value)}${unitSuffix}`,
    }));
    const refs = resolved.map((r) => r.fact.id ?? `ATTR:${q.attr}:${r.entity.key}`);

    if (q.mode === 'YES_NO' && resolved.length >= 2) {
      const a = resolved[0];
      const b = resolved[1];
      const diff = a.fact.value - b.fact.value;
      const isTie = Math.abs(diff) <= 1e-6;
      const holds = q.direction === 'gt' ? diff > 1e-6 : diff < -1e-6;
      const cmpSym = isTie ? '=' : diff > 0 ? '>' : '<';
      const relStr = `${q.attr}(${a.entity.display})=${formatSmartNumber(a.fact.value)}${unitSuffix} ${cmpSym} ${q.attr}(${b.entity.display})=${formatSmartNumber(b.fact.value)}${unitSuffix}`;
      steps.push({
        stepId: 'cmp-order-eval',
        rule: 'ORDER_ALGEBRA_COMPARE',
        inputs: resolved.map((r) => `${q.attr}(${r.entity.display})=${formatSmartNumber(r.fact.value)}${unitSuffix}`),
        output: `${relStr} ⇒ ${holds ? 'TRUE' : 'FALSE'}`,
      });
      const cert = await mintProofCertificate({
        kind: 'COMPARATIVE_DEDUCTION',
        derivationSteps: steps,
        groundedReferences: refs,
      });
      const absDiff = formatSmartNumber(Math.abs(diff));
      const answerText = isAr
        ? isTie
          ? `لا، هما متساويان في ${attrDisp}: ${a.entity.display} (${formatSmartNumber(a.fact.value)}${unitSuffix}) = ${b.entity.display} (${formatSmartNumber(b.fact.value)}${unitSuffix}).`
          : holds
            ? `نعم، ${a.entity.display} (${formatSmartNumber(a.fact.value)}${unitSuffix}) ${q.direction === 'gt' ? 'أعلى' : 'أقل'} في ${attrDisp} من ${b.entity.display} (${formatSmartNumber(b.fact.value)}${unitSuffix}) بفارق ${absDiff}${unitSuffix}.`
            : `لا، ${a.entity.display} (${formatSmartNumber(a.fact.value)}${unitSuffix}) ليس ${q.direction === 'gt' ? 'أعلى' : 'أقل'} في ${attrDisp} من ${b.entity.display} (${formatSmartNumber(b.fact.value)}${unitSuffix}) — الفارق ${absDiff}${unitSuffix}.`
        : isTie
          ? `No, they are equal in ${attrDisp}: ${a.entity.display} (${formatSmartNumber(a.fact.value)}${unitSuffix}) = ${b.entity.display} (${formatSmartNumber(b.fact.value)}${unitSuffix}).`
          : holds
            ? `Yes, ${a.entity.display} has a ${q.direction === 'gt' ? 'higher' : 'lower'} ${attrDisp} than ${b.entity.display} (${formatSmartNumber(a.fact.value)}${unitSuffix} ${cmpSym} ${formatSmartNumber(b.fact.value)}${unitSuffix}, difference ${absDiff}${unitSuffix}).`
            : `No, ${a.entity.display} does not have a ${q.direction === 'gt' ? 'higher' : 'lower'} ${attrDisp} than ${b.entity.display} (${formatSmartNumber(a.fact.value)}${unitSuffix} ${cmpSym} ${formatSmartNumber(b.fact.value)}${unitSuffix}, difference ${absDiff}${unitSuffix}).`;
      return {
        handled: true,
        status: 'DEDUCED',
        answer: answerText,
        arabicText: isAr ? answerText : undefined,
        proofSteps: steps.map((s) => `${s.rule}: ${s.output}`),
        certificate: cert,
        proofHash: cert.digest,
        nextSituationState: baseSit,
        toolUsed: 'math_eval',
      };
    }

    // WHICH / superlative ranking across 2..N entities
    const sorted = [...resolved].sort((x, y) =>
      q.direction === 'gt' ? y.fact.value - x.fact.value : x.fact.value - y.fact.value
    );
    const best = sorted[0];
    const tiedTop = sorted.filter((item) => Math.abs(item.fact.value - best.fact.value) <= 1e-6);
    const rankingStr = sorted
      .map((r) => `${r.entity.display} (${formatSmartNumber(r.fact.value)}${unitSuffix})`)
      .join(q.direction === 'gt' ? ' ≥ ' : ' ≤ ');

    steps.push({
      stepId: 'cmp-extremum-eval',
      rule: q.direction === 'gt' ? 'ORDER_ALGEBRA_ARGMAX' : 'ORDER_ALGEBRA_ARGMIN',
      inputs: resolved.map((r) => `${q.attr}(${r.entity.display})=${formatSmartNumber(r.fact.value)}${unitSuffix}`),
      output: `${rankingStr} ⇒ ${tiedTop.map((t) => t.entity.display).join(' = ')}`,
    });
    const cert = await mintProofCertificate({
      kind: 'COMPARATIVE_DEDUCTION',
      derivationSteps: steps,
      groundedReferences: refs,
    });

    const answerText = isAr
      ? tiedTop.length > 1
        ? `تتعادل القيم في ${attrDisp}: ${tiedTop.map((t) => t.entity.display).join(' و')} (${formatSmartNumber(best.fact.value)}${unitSuffix}). الترتيب: ${rankingStr}.`
        : `${best.entity.display} هو ${q.direction === 'gt' ? 'الأعلى' : 'الأقل'} في ${attrDisp} بقيمة ${formatSmartNumber(best.fact.value)}${unitSuffix} (${rankingStr}).`
      : tiedTop.length > 1
        ? `It is a tie in ${attrDisp}: ${tiedTop.map((t) => t.entity.display).join(' and ')} both have ${formatSmartNumber(best.fact.value)}${unitSuffix} (${rankingStr}).`
        : `${best.entity.display} has the ${q.direction === 'gt' ? 'highest' : 'lowest'} ${attrDisp} at ${formatSmartNumber(best.fact.value)}${unitSuffix} (${rankingStr}).`;

    return {
      handled: true,
      status: 'DEDUCED',
      answer: answerText,
      arabicText: isAr ? answerText : undefined,
      proofSteps: steps.map((s) => `${s.rule}: ${s.output}`),
      certificate: cert,
      proofHash: cert.digest,
      nextSituationState: baseSit,
      toolUsed: 'math_eval',
    };
  }

  // 0B-SCI-COMPUTE. Unit-Aware Scientific Formula Composition & Physical Phase Deduction (EN & AR)
  if (params.ir.kind === 'SCIENTIFIC_COMPUTE_QUERY') {
    const q = params.ir;
    const isAr = q.language === 'ar';
    const c = q.compute;

    if (c.op === 'MASS_FROM_DENSITY_VOLUME') {
      const densFact = lookupEntityAttrFact(c.entityKey, 'density');
      if (!densFact) {
        const gap: AbductiveGap = {
          kind: 'MISSING_NUMERIC_ATTR',
          entity: c.entityKey,
          attr: 'density',
          researchTerm: c.entityDisplay,
          researchAttrs: ['density'],
          promptEn: `Missing numeric attribute density(${c.entityDisplay}).`,
          promptAr: `قيمة الخاصية العددية مفقودة: كثافة(${c.entityDisplay}).`,
        };
        const haltHash = await sha256Hex(canonicalStringify({ halt: 'SCI_MASS_MISSING_DENSITY', entity: c.entityKey }));
        const answerText = isAr
          ? `توقف الاستدلال (نقص ثابت الكثافة): يتطلب حساب الكتلة معرفة كثافة ${c.entityDisplay}.`
          : `HALT (INSUFFICIENT_EVIDENCE): computing mass requires density(${c.entityDisplay}).`;
        return {
          handled: true,
          status: 'HALT',
          answer: answerText,
          arabicText: isAr ? answerText : undefined,
          proofSteps: [`HALT(INSUFFICIENT_EVIDENCE): ${isAr ? gap.promptAr : gap.promptEn}`],
          proofHash: haltHash,
          nextSituationState: baseSit,
          abductiveGaps: [gap],
        };
      }
      const massGrams = densFact.value * c.volumeCm3;
      const massGramsFmt = formatSmartNumber(Number(massGrams.toFixed(4)));
      const kgNote = massGrams >= 1000 ? ` (${formatSmartNumber(Number((massGrams / 1000).toFixed(4)))} kg)` : '';
      const steps: ProofDerivationStep[] = [
        {
          stepId: 'sci-dens-premise',
          rule: 'VERIFIED_ATTR_PREMISE',
          inputs: [densFact.rawText],
          output: `density(${c.entityDisplay}) = ${densFact.value} ${densFact.unit || 'g/cm³'}`,
        },
        {
          stepId: 'sci-vol-unit',
          rule: 'DIMENSIONAL_UNIT_NORMALIZE',
          inputs: [`V = ${c.volumeValue} ${c.volumeUnit}`],
          output: `V = ${formatSmartNumber(c.volumeCm3)} cm³`,
        },
        {
          stepId: 'sci-mass-formula',
          rule: 'FORMULA_COMPOSITION(mass = density × volume)',
          inputs: [`${densFact.value} g/cm³`, `${formatSmartNumber(c.volumeCm3)} cm³`],
          output: `mass = ${massGramsFmt} g${kgNote}`,
        },
      ];
      const cert = await mintProofCertificate({
        kind: 'EXACT_MATH_EVAL',
        derivationSteps: steps,
        groundedReferences: [densFact.id ?? `ATTR:density:${c.entityKey}`, 'FORMULA:mass=density*volume'],
      });
      const answerText = isAr
        ? `كتلة ${formatSmartNumber(c.volumeValue)} ${c.volumeUnit} من ${c.entityDisplay} تساوي ${massGramsFmt} جم${kgNote} (لأن الكتلة = الكثافة ${densFact.value} g/cm³ × الحجم ${formatSmartNumber(c.volumeCm3)} cm³).`
        : `The mass of ${formatSmartNumber(c.volumeValue)} ${c.volumeUnit} of ${c.entityDisplay} is ${massGramsFmt} g${kgNote} (mass = density ${densFact.value} g/cm³ × volume ${formatSmartNumber(c.volumeCm3)} cm³).`;
      return {
        handled: true,
        status: 'DEDUCED',
        answer: answerText,
        arabicText: isAr ? answerText : undefined,
        proofSteps: steps.map((s) => `${s.rule}: ${s.output}`),
        certificate: cert,
        proofHash: cert.digest,
        nextSituationState: baseSit,
        toolUsed: 'math_eval',
      };
    }

    if (c.op === 'VOLUME_FROM_MASS_DENSITY') {
      const densFact = lookupEntityAttrFact(c.entityKey, 'density');
      if (!densFact) {
        const gap: AbductiveGap = {
          kind: 'MISSING_NUMERIC_ATTR',
          entity: c.entityKey,
          attr: 'density',
          researchTerm: c.entityDisplay,
          researchAttrs: ['density'],
          promptEn: `Missing numeric attribute density(${c.entityDisplay}).`,
          promptAr: `قيمة الخاصية العددية مفقودة: كثافة(${c.entityDisplay}).`,
        };
        const haltHash = await sha256Hex(canonicalStringify({ halt: 'SCI_VOL_MISSING_DENSITY', entity: c.entityKey }));
        const answerText = isAr
          ? `توقف الاستدلال (نقص ثابت الكثافة): يتطلب حساب الحجم معرفة كثافة ${c.entityDisplay}.`
          : `HALT (INSUFFICIENT_EVIDENCE): computing volume requires density(${c.entityDisplay}).`;
        return {
          handled: true,
          status: 'HALT',
          answer: answerText,
          arabicText: isAr ? answerText : undefined,
          proofSteps: [`HALT(INSUFFICIENT_EVIDENCE): ${isAr ? gap.promptAr : gap.promptEn}`],
          proofHash: haltHash,
          nextSituationState: baseSit,
          abductiveGaps: [gap],
        };
      }
      const volCm3 = c.massGrams / densFact.value;
      const volFmt = formatSmartNumber(Number(volCm3.toFixed(4)));
      const literNote = volCm3 >= 1000 ? ` (${formatSmartNumber(Number((volCm3 / 1000).toFixed(4)))} L)` : '';
      const steps: ProofDerivationStep[] = [
        {
          stepId: 'sci-dens-premise',
          rule: 'VERIFIED_ATTR_PREMISE',
          inputs: [densFact.rawText],
          output: `density(${c.entityDisplay}) = ${densFact.value} ${densFact.unit || 'g/cm³'}`,
        },
        {
          stepId: 'sci-mass-unit',
          rule: 'DIMENSIONAL_UNIT_NORMALIZE',
          inputs: [`m = ${c.massValue} ${c.massUnit}`],
          output: `m = ${formatSmartNumber(c.massGrams)} g`,
        },
        {
          stepId: 'sci-vol-formula',
          rule: 'FORMULA_COMPOSITION(volume = mass ÷ density)',
          inputs: [`${formatSmartNumber(c.massGrams)} g`, `${densFact.value} g/cm³`],
          output: `volume = ${volFmt} cm³${literNote}`,
        },
      ];
      const cert = await mintProofCertificate({
        kind: 'EXACT_MATH_EVAL',
        derivationSteps: steps,
        groundedReferences: [densFact.id ?? `ATTR:density:${c.entityKey}`, 'FORMULA:volume=mass/density'],
      });
      const answerText = isAr
        ? `حجم ${formatSmartNumber(c.massValue)} ${c.massUnit} من ${c.entityDisplay} يساوي ${volFmt} سم³${literNote} (لأن الحجم = الكتلة ${formatSmartNumber(c.massGrams)} g ÷ الكثافة ${densFact.value} g/cm³).`
        : `The volume of ${formatSmartNumber(c.massValue)} ${c.massUnit} of ${c.entityDisplay} is ${volFmt} cm³${literNote} (volume = mass ${formatSmartNumber(c.massGrams)} g ÷ density ${densFact.value} g/cm³).`;
      return {
        handled: true,
        status: 'DEDUCED',
        answer: answerText,
        arabicText: isAr ? answerText : undefined,
        proofSteps: steps.map((s) => `${s.rule}: ${s.output}`),
        certificate: cert,
        proofHash: cert.digest,
        nextSituationState: baseSit,
        toolUsed: 'math_eval',
      };
    }

    if (c.op === 'POPULATION_DENSITY') {
      const popFact = lookupEntityAttrFact(c.entityKey, 'population');
      const areaFact = lookupEntityAttrFact(c.entityKey, 'area');
      const missingAttrs: string[] = [];
      if (!popFact) missingAttrs.push('population');
      if (!areaFact) missingAttrs.push('area');
      if (missingAttrs.length > 0) {
        const gap: AbductiveGap = {
          kind: 'MISSING_NUMERIC_ATTR',
          entity: c.entityKey,
          attr: missingAttrs[0],
          researchTerm: c.entityDisplay,
          researchAttrs: missingAttrs,
          promptEn: `Missing ${missingAttrs.join(' & ')} for ${c.entityDisplay}.`,
          promptAr: `تنقص بيانات ${missingAttrs.map((a) => formatAttrDisplay(a, 'ar')).join(' و')} لـ ${c.entityDisplay}.`,
        };
        const haltHash = await sha256Hex(
          canonicalStringify({ halt: 'SCI_POP_DENSITY_MISSING', entity: c.entityKey, missingAttrs })
        );
        const answerText = isAr
          ? `توقف الاستدلال (نقص بيانات الكثافة السكانية): يلزم معرفة ${missingAttrs.map((a) => formatAttrDisplay(a, 'ar')).join(' و')} لـ ${c.entityDisplay}.`
          : `HALT (INSUFFICIENT_EVIDENCE): computing population density requires ${missingAttrs.join(' and ')} of ${c.entityDisplay}.`;
        return {
          handled: true,
          status: 'HALT',
          answer: answerText,
          arabicText: isAr ? answerText : undefined,
          proofSteps: [`HALT(INSUFFICIENT_EVIDENCE): ${isAr ? gap.promptAr : gap.promptEn}`],
          proofHash: haltHash,
          nextSituationState: baseSit,
          abductiveGaps: [gap],
        };
      }
      const popDensity = popFact!.value / areaFact!.value;
      const pdFmt = formatSmartNumber(Number(popDensity.toFixed(2)));
      const steps: ProofDerivationStep[] = [
        {
          stepId: 'sci-pop-premise',
          rule: 'VERIFIED_ATTR_PREMISE',
          inputs: [popFact!.rawText],
          output: `population(${c.entityDisplay}) = ${formatSmartNumber(popFact!.value)} ${popFact!.unit || 'people'}`,
        },
        {
          stepId: 'sci-area-premise',
          rule: 'VERIFIED_ATTR_PREMISE',
          inputs: [areaFact!.rawText],
          output: `area(${c.entityDisplay}) = ${formatSmartNumber(areaFact!.value)} ${areaFact!.unit || 'km²'}`,
        },
        {
          stepId: 'sci-popdens-formula',
          rule: 'FORMULA_COMPOSITION(population_density = population ÷ area)',
          inputs: [`${formatSmartNumber(popFact!.value)}`, `${formatSmartNumber(areaFact!.value)} km²`],
          output: `population_density(${c.entityDisplay}) = ${pdFmt} people/km²`,
        },
      ];
      const cert = await mintProofCertificate({
        kind: 'EXACT_MATH_EVAL',
        derivationSteps: steps,
        groundedReferences: [
          popFact!.id ?? `ATTR:population:${c.entityKey}`,
          areaFact!.id ?? `ATTR:area:${c.entityKey}`,
          'FORMULA:population_density=population/area',
        ],
      });
      const answerText = isAr
        ? `الكثافة السكانية لـ ${c.entityDisplay} تساوي ${pdFmt} نسمة/كم² (${formatSmartNumber(popFact!.value)} نسمة ÷ ${formatSmartNumber(areaFact!.value)} كم²).`
        : `The population density of ${c.entityDisplay} is ${pdFmt} people/km² (${formatSmartNumber(popFact!.value)} people ÷ ${formatSmartNumber(areaFact!.value)} km²).`;
      return {
        handled: true,
        status: 'DEDUCED',
        answer: answerText,
        arabicText: isAr ? answerText : undefined,
        proofSteps: steps.map((s) => `${s.rule}: ${s.output}`),
        certificate: cert,
        proofHash: cert.digest,
        nextSituationState: baseSit,
        toolUsed: 'math_eval',
      };
    }

    if (c.op === 'PHASE_AT_TEMPERATURE') {
      const mpFact = lookupEntityAttrFact(c.entityKey, 'melting_point');
      const bpFact = lookupEntityAttrFact(c.entityKey, 'boiling_point');
      const phaseEval = evaluatePhysicalPhase({
        tempCelsius: c.tempCelsius,
        meltingPointC: mpFact?.value,
        boilingPointC: bpFact?.value,
      });

      if (phaseEval.status === 'MISSING_DATA') {
        const gap: AbductiveGap = {
          kind: 'MISSING_NUMERIC_ATTR',
          entity: c.entityKey,
          attr: phaseEval.missingAttrs[0],
          researchTerm: c.entityDisplay,
          researchAttrs: phaseEval.missingAttrs,
          promptEn: `Missing ${phaseEval.missingAttrs.join(' & ')} for ${c.entityDisplay}.`,
          promptAr: `تنقص ثوابت ${phaseEval.missingAttrs.map((a) => formatAttrDisplay(a, 'ar')).join(' و')} لـ ${c.entityDisplay}.`,
        };
        const haltHash = await sha256Hex(
          canonicalStringify({ halt: 'SCI_PHASE_MISSING_TEMP', entity: c.entityKey, missing: phaseEval.missingAttrs })
        );
        const answerText = isAr
          ? `توقف الاستدلال (نقص ثوابت الطور): يتطلب تحديد حالة ${c.entityDisplay} معرفة ${phaseEval.missingAttrs.map((a) => formatAttrDisplay(a, 'ar')).join(' و')}.`
          : `HALT (INSUFFICIENT_EVIDENCE): determining the physical phase of ${c.entityDisplay} requires ${phaseEval.missingAttrs.join(' and ')}.`;
        return {
          handled: true,
          status: 'HALT',
          answer: answerText,
          arabicText: isAr ? answerText : undefined,
          proofSteps: [`HALT(INSUFFICIENT_EVIDENCE): ${isAr ? gap.promptAr : gap.promptEn}`],
          proofHash: haltHash,
          nextSituationState: baseSit,
          abductiveGaps: [gap],
        };
      }

      const steps: ProofDerivationStep[] = [];
      const refs: string[] = ['PHASE_INTERVAL_ALGEBRA'];
      if (mpFact) {
        steps.push({
          stepId: 'sci-mp-premise',
          rule: 'VERIFIED_ATTR_PREMISE',
          inputs: [mpFact.rawText],
          output: `melting_point(${c.entityDisplay}) = ${mpFact.value} °C`,
        });
        refs.push(mpFact.id ?? `ATTR:melting_point:${c.entityKey}`);
      }
      if (bpFact) {
        steps.push({
          stepId: 'sci-bp-premise',
          rule: 'VERIFIED_ATTR_PREMISE',
          inputs: [bpFact.rawText],
          output: `boiling_point(${c.entityDisplay}) = ${bpFact.value} °C`,
        });
        refs.push(bpFact.id ?? `ATTR:boiling_point:${c.entityKey}`);
      }
      if (c.tempUnit !== '°C') {
        steps.push({
          stepId: 'sci-temp-norm',
          rule: 'DIMENSIONAL_UNIT_NORMALIZE',
          inputs: [`T = ${c.tempValue} ${c.tempUnit}`],
          output: `T = ${c.tempCelsius} °C`,
        });
      }
      steps.push({
        stepId: 'sci-phase-eval',
        rule: 'THERMAL_PHASE_INTERVAL_DEDUCTION',
        inputs: [phaseEval.relation],
        output: `phase(${c.entityDisplay}, ${c.tempCelsius}°C) = ${phaseEval.phase}`,
      });

      const cert = await mintProofCertificate({
        kind: 'COMPARATIVE_DEDUCTION',
        derivationSteps: steps,
        groundedReferences: refs,
      });

      const phaseLabel = formatPhaseLabel(phaseEval.phase, q.language);
      const tempDisp =
        c.tempUnit === '°C'
          ? `${c.tempValue}°C`
          : `${c.tempValue} ${c.tempUnit} (${c.tempCelsius}°C)`;

      let answerText: string;
      if (c.queriedPhase) {
        const matches = phaseEval.phase === c.queriedPhase;
        const queriedLabel = formatPhaseLabel(c.queriedPhase, q.language);
        answerText = isAr
          ? matches
            ? `نعم، ${c.entityDisplay} يكون في الحالة الـ${phaseLabel} عند ${tempDisp} (${phaseEval.relation}).`
            : `لا، ${c.entityDisplay} ليس ${queriedLabel} عند ${tempDisp} — بل هو ${phaseLabel} (${phaseEval.relation}).`
          : matches
            ? `Yes, ${c.entityDisplay} is ${phaseLabel} at ${tempDisp} (${phaseEval.relation}).`
            : `No, ${c.entityDisplay} is not ${queriedLabel} at ${tempDisp} — it is ${phaseLabel} (${phaseEval.relation}).`;
      } else {
        answerText = isAr
          ? `عند ${tempDisp}، يكون ${c.entityDisplay} في حالة ${phaseLabel} (${phaseEval.relation}).`
          : `At ${tempDisp}, ${c.entityDisplay} is ${phaseLabel} (${phaseEval.relation}).`;
      }

      return {
        handled: true,
        status: 'DEDUCED',
        answer: answerText,
        arabicText: isAr ? answerText : undefined,
        proofSteps: steps.map((s) => `${s.rule}: ${s.output}`),
        certificate: cert,
        proofHash: cert.digest,
        nextSituationState: baseSit,
        toolUsed: 'math_eval',
      };
    }
  }

  // 0B-ATTR-QUERY. Entity Attribute Value Query ("What is the area of Box1?", "What is the height of Box2?", "ما مساحة الصندوق؟")
  if (params.ir.kind === 'ATTR_QUERY') {
    const q = params.ir;
    const isAr = q.language === 'ar';
    const entKey = q.entity.kind === 'CONST' ? q.entity.key : q.entity.name;
    const entDisp = q.entity.kind === 'CONST' ? q.entity.display : q.entity.name;
    const attrDisp = formatAttrDisplay(q.attr, q.language);

    // Collect all committed numeric attributes for this entity (including learned EN<->AR equivalences)
    const foldAr = (s: string): string => {
      let out = '';
      for (let i = 0; i < s.length; i++) {
        const c = s.charCodeAt(i);
        if ((c >= 0x064b && c <= 0x065f) || c === 0x0670 || c === 0x0640) continue;
        const ch = s[i];
        if (ch === 'أ' || ch === 'إ' || ch === 'آ') out += 'ا';
        else if (ch === 'ة') out += 'ه';
        else if (ch === 'ى') out += 'ي';
        else out += ch;
      }
      const trimmed = out.trim().toLowerCase();
      return trimmed.startsWith('ال') && trimmed.length > 3 ? trimmed.slice(2) : trimmed;
    };
    const matchedEntityKeys = new Set<string>([entKey.toLowerCase(), foldAr(entKey)]);
    for (const eq of baseSit.learnedEquivalences ?? []) {
      const enLow = eq.en.trim().toLowerCase();
      const arFold = foldAr(eq.ar);
      if (
        matchedEntityKeys.has(enLow) ||
        matchedEntityKeys.has(eq.ar.trim()) ||
        matchedEntityKeys.has(arFold)
      ) {
        matchedEntityKeys.add(enLow);
        matchedEntityKeys.add(eq.ar.trim());
        matchedEntityKeys.add(arFold);
      }
    }

    const entAttrs = new Map<string, IRAttrFactNode>();
    for (const af of existingIRAttrFacts) {
      if (
        af.entity.kind === 'CONST' &&
        (matchedEntityKeys.has(af.entity.key.toLowerCase()) || matchedEntityKeys.has(foldAr(af.entity.key)))
      ) {
        entAttrs.set(af.attr, af);
      }
    }

    // 1. Direct lookup in committed numeric attributes
    const directHit = entAttrs.get(q.attr);
    if (directHit) {
      const valStr = `${directHit.value}${directHit.unit ? ` ${directHit.unit}` : ''}`;
      const cert = await mintProofCertificate({
        kind: 'EXACT_MATH_EVAL',
        derivationSteps: [
          {
            stepId: `attr-direct-${directHit.id ?? '1'}`,
            rule: 'DIRECT_ATTRIBUTE_LOOKUP',
            inputs: [directHit.rawText],
            output: `${q.attr}(${entDisp}) = ${valStr}`,
          },
        ],
        groundedReferences: [directHit.id ?? 'IRAF', `ATTR:${q.attr}:${entKey}`],
      });
      const answerText = isAr
        ? `${attrDisp} ${entDisp} تساوي ${valStr} (موثّق في ${directHit.id ?? 'IRAF'}).`
        : `The ${attrDisp} of ${entDisp} is ${valStr} (verified in ${directHit.id ?? 'IRAF'}).`;
      return {
        handled: true,
        status: 'DEDUCED',
        answer: answerText,
        arabicText: isAr ? answerText : undefined,
        proofSteps: [`Direct lookup [${directHit.id ?? 'IRAF'}]: ${q.attr}(${entDisp}) = ${valStr}`],
        certificate: cert,
        proofHash: cert.digest,
        nextSituationState: baseSit,
        toolUsed: 'math_eval',
      };
    }

    // Collect known entity types from irFacts, conceptualRelations, and VerifiedFactStore
    const entTypes = new Set<string>();
    for (const f of existingIRFacts) {
      for (const a of f.atoms) {
        if (a.kind === 'IS_A' && a.polarity === 'POSITIVE' && a.subject.kind === 'CONST' && a.subject.key === entKey) {
          entTypes.add(a.typeKey);
        }
      }
    }
    for (const rel of Object.values(baseSit.conceptualRelations ?? {})) {
      if (rel.relationKind === 'IS_A' && rel.polarity === 'POSITIVE') {
        const sKey = normalizeEnLemma((rel.subjectEn || rel.subjectKey).toLowerCase());
        const sArKey = normalizeArabicNounKey(rel.subjectAr || rel.subjectKey);
        if (sKey === entKey || sArKey === entKey) {
          if (rel.objectEn) entTypes.add(normalizeEnLemma(rel.objectEn.toLowerCase()));
          if (rel.objectAr) entTypes.add(normalizeArabicNounKey(rel.objectAr));
          entTypes.add(rel.objectKey.toLowerCase());
        }
      }
    }
    for (const vf of params.facts) {
      if (vf.polarity === 'POSITIVE' && (vf.clauseType === 'IS_A' || vf.clauseType === 'PHRASE')) {
        if (normalizeArabicNounKey(vf.subject) === entKey) {
          entTypes.add(normalizeArabicNounKey(vf.object));
        }
      }
    }

    const lawAppliesToEntity = (law: IRFormulaLawNode): boolean => {
      if (!law.entityTypeKey) return true;
      if (entTypes.size === 0) return true;
      return entTypes.has(law.entityTypeKey);
    };

    const substituteFormulaTokens = (expr: string, replacements: ReadonlyMap<string, string>): string => {
      return expr
        .split(' ')
        .map((tok) => replacements.get(tok) ?? tok)
        .join(' ');
    };

    const candidateGaps: AbductiveGap[] = [];

    // 2. Forward Evaluation via matching Algebraic Formula Law (targetAttr === q.attr)
    for (const law of existingFormulaLaws) {
      if (law.targetAttr !== q.attr || !lawAppliesToEntity(law)) continue;
      const missingInputs = law.inputBindings.filter((b) => !entAttrs.has(b.attr));
      if (missingInputs.length > 0) {
        for (const miss of missingInputs) {
          const missDisp = formatAttrDisplay(miss.attr, q.language);
          candidateGaps.push({
            kind: 'MISSING_NUMERIC_ATTR',
            ruleId: law.id ?? 'IRFL',
            entity: entDisp,
            attr: miss.attr,
            researchTerm: entDisp,
            researchAttrs: [miss.attr],
            promptEn: `Missing numeric attribute ${miss.attr}(${entDisp}) required by ${law.id ?? 'IRFL'}.`,
            promptAr: `قيمة الخاصية العددية مفقودة: ${missDisp}(${entDisp}) اللازمة للقانون ${law.id ?? 'IRFL'}.`,
          });
        }
        continue;
      }

      const subs = new Map<string, string>();
      const inputNotes: string[] = [];
      const groundedRefs: string[] = [law.id ?? 'IRFL'];
      for (const b of law.inputBindings) {
        const af = entAttrs.get(b.attr)!;
        subs.set(b.varName, af.value < 0 ? `(${af.value})` : String(af.value));
        inputNotes.push(`${b.attr}(${entDisp}) = ${af.value}`);
        if (af.id) groundedRefs.push(af.id);
      }

      const evalExpr = substituteFormulaTokens(law.expression, subs);
      const exact = await runExactMathSolver(evalExpr);
      if (exact.ok && exact.exactString) {
        const cert = await mintProofCertificate({
          kind: 'EXACT_MATH_EVAL',
          derivationSteps: [
            {
              stepId: `formula-fwd-${law.id ?? '1'}`,
              rule: `ALGEBRAIC_ATTRIBUTE_LAW(${law.id ?? 'IRFL'})`,
              inputs: inputNotes,
              output: `${q.attr}(${entDisp}) = ${evalExpr} = ${exact.exactString}`,
            },
          ],
          groundedReferences: [...groundedRefs, `EVAL:${evalExpr}=${exact.exactString}`],
        });
        const answerText = isAr
          ? `${attrDisp} ${entDisp} تساوي ${exact.exactString} (استُنتِج عبر القانون ${law.id ?? 'IRFL'}: ${law.expression} = ${evalExpr} = ${exact.exactString}).`
          : `The ${attrDisp} of ${entDisp} is ${exact.exactString} (deduced via ${law.id ?? 'IRFL'}: ${q.attr} = ${law.expression} = ${evalExpr} = ${exact.exactString}).`;
        return {
          handled: true,
          status: 'DEDUCED',
          answer: answerText,
          arabicText: isAr ? answerText : undefined,
          proofSteps: [
            `Applied algebraic law [${law.id ?? 'IRFL'}]: ${law.targetAttr} = ${law.expression}`,
            `Substituted ${inputNotes.join(', ')} ⇒ ${evalExpr} = ${exact.exactString}`,
          ],
          certificate: cert,
          proofHash: cert.digest,
          nextSituationState: baseSit,
          toolUsed: 'math_eval',
        };
      }
    }

    // 3. Inverse Algebraic Solving via exact symbolic equation solver (`solveSymbolicEquation`)
    for (const law of existingFormulaLaws) {
      if (!lawAppliesToEntity(law)) continue;
      const targetBinding = law.inputBindings.find((b) => b.attr === q.attr);
      if (!targetBinding) continue;
      const knownTarget = entAttrs.get(law.targetAttr);
      if (!knownTarget) continue;
      const otherBindings = law.inputBindings.filter((b) => b.attr !== q.attr);
      if (!otherBindings.every((b) => entAttrs.has(b.attr))) continue;

      const subs = new Map<string, string>();
      const inputNotes: string[] = [`${law.targetAttr}(${entDisp}) = ${knownTarget.value}`];
      const groundedRefs: string[] = [law.id ?? 'IRFL'];
      if (knownTarget.id) groundedRefs.push(knownTarget.id);
      subs.set(targetBinding.varName, 'x');
      for (const b of otherBindings) {
        const af = entAttrs.get(b.attr)!;
        subs.set(b.varName, af.value < 0 ? `(${af.value})` : String(af.value));
        inputNotes.push(`${b.attr}(${entDisp}) = ${af.value}`);
        if (af.id) groundedRefs.push(af.id);
      }

      const rhsExpr = substituteFormulaTokens(law.expression, subs);
      const eqStr = `${knownTarget.value} = ${rhsExpr}`;
      const eqRes = solveSymbolicEquation(eqStr);
      if (eqRes.status === 'SOLVED' && eqRes.formattedSolutions.length > 0) {
        // For physical/geometric quantities prefer positive root when quadratic yields ±r
        const positiveSol = eqRes.formattedSolutions.find((s) => !s.startsWith('-'));
        const solStr = positiveSol ?? eqRes.formattedSolutions[0];
        const cert = await mintProofCertificate({
          kind: 'EXACT_MATH_EVAL',
          derivationSteps: [
            {
              stepId: `formula-inv-${law.id ?? '1'}`,
              rule: `INVERSE_ALGEBRAIC_ATTRIBUTE_LAW(${law.id ?? 'IRFL'})`,
              inputs: inputNotes,
              output: `Solve ${eqStr} ⇒ ${q.attr}(${entDisp}) = ${solStr}`,
            },
            ...eqRes.steps,
          ],
          groundedReferences: [...groundedRefs, `INVERSE_EQ:${eqStr}`, 'AXIOM:EXACT_RATIONAL_ALGEBRA'],
        });
        const answerText = isAr
          ? `${attrDisp} ${entDisp} يساوي ${solStr} (استُنتِج عكسيًا عبر القانون ${law.id ?? 'IRFL'} بحلّ المعادلة ${eqStr}).`
          : `The ${attrDisp} of ${entDisp} is ${solStr} (deduced inversely via ${law.id ?? 'IRFL'} by solving ${eqStr}).`;
        return {
          handled: true,
          status: 'DEDUCED',
          answer: answerText,
          arabicText: isAr ? answerText : undefined,
          proofSteps: [
            `Inverted algebraic law [${law.id ?? 'IRFL'}]: ${law.targetAttr} = ${law.expression}`,
            `Formed exact equation from ${inputNotes.join(', ')}: ${eqStr}`,
            ...eqRes.steps.map((s) => `${s.rule}: ${s.output}`),
          ],
          certificate: cert,
          proofHash: cert.digest,
          nextSituationState: baseSit,
          toolUsed: 'math_eval',
        };
      }
    }

    // 3B. Perceived read-through: no formal proof above, but the eyes /
    // solvers may already have measured it — answer unverified growth.
    if (params.perceivedAtoms?.length) {
      const perceived = perceivedAttrAnswer(
        params.perceivedAtoms, entKey, q.attr, entDisp, attrDisp, isAr, baseSit);
      if (perceived) return perceived;
    }

    // 4. Honest HALT with abductive missing-attribute gaps if any law/attrs exist OR attr is Wikidata-researchable
    if (
      existingFormulaLaws.length > 0 ||
      existingIRAttrFacts.length > 0 ||
      AUTO_RESEARCHABLE_NUMERIC_ATTRS.has(q.attr.trim().toLowerCase())
    ) {
      const gaps: AbductiveGap[] =
        candidateGaps.length > 0
          ? candidateGaps
          : [
              {
                kind: 'MISSING_NUMERIC_ATTR',
                entity: entDisp,
                attr: q.attr,
                researchTerm: entDisp,
                researchAttrs: [q.attr],
                promptEn: `Missing numeric attribute ${q.attr}(${entDisp}).`,
                promptAr: `قيمة الخاصية العددية مفقودة: ${attrDisp}(${entDisp}).`,
              },
            ];
      const gapLines = gaps.map((g) => (isAr ? g.promptAr : g.promptEn));
      const haltHash = await sha256Hex(
        canonicalStringify({ halt: 'ATTR_QUERY_INSUFFICIENT_EVIDENCE', attr: q.attr, entity: entKey })
      );
      const haltMsg = isAr
        ? `توقّف (نقص بيانات عددية): لا يمكن حساب ${attrDisp} ${entDisp} بعد. البيانات الناقصة: ${gapLines.join(' ؛ ')}`
        : `HALT (INSUFFICIENT_EVIDENCE): cannot compute the ${attrDisp} of ${entDisp} yet. Missing: ${gapLines.join('; ')}`;
      return {
        handled: true,
        status: 'HALT',
        answer: haltMsg,
        arabicText: isAr ? haltMsg : undefined,
        proofSteps: gapLines,
        proofHash: haltHash,
        nextSituationState: baseSit,
        abductiveGaps: gaps,
      };
    }

    return null;
  }

  // 0B-SLEEP. Stitch AST Anti-Unification + Pure-Algebraic Inductive Rule Synthesis (ILP)
  if (params.ir.kind === 'SLEEP_COMPRESS') {
    const isAr = params.ir.language === 'ar';
    const report = runStitchSleepCompression({
      existingSkills: baseSit.learnedSkills ?? [],
      verifiedProgramHistory: baseSit.verifiedLambdaHistory ?? [],
      maxNewAbstractions: 3,
      stepCounter: baseSit.stepCounter + 1,
    });
    const ilpReport = runInductiveRuleSynthesis({
      existingIRRules,
      irFacts: existingIRFacts,
      irAttrFacts: existingIRAttrFacts,
      conceptualRelations: Object.values(baseSit.conceptualRelations ?? {}),
      verifiedFacts: params.facts,
      stepCounter: baseSit.stepCounter + 1,
      maxNewRules: 4,
    });

    const totalNewCount = report.discovered.length + ilpReport.discovered.length;

    const cert = await mintProofCertificate({
      kind: 'EXACT_MATH_EVAL',
      derivationSteps: [
        {
          stepId: 'stitch-sleep-1',
          rule: 'STITCH_ANTI_UNIFICATION_SLEEP',
          inputs: [`corpus=${report.corpusProgramCount}`],
          output: `discovered=${report.discovered.length}, mdlGain=${report.totalMdlGain}`,
        },
        ...report.discovered.map((d, idx) => ({
          stepId: `stitch-abs-${idx + 1}`,
          rule: 'TCB_EQUIVALENCE_VERIFIED_ABSTRACTION',
          inputs: [d.skill.id, `matches=${d.matchCount}`, `witnesses=${d.verifiedWitnessCount}`],
          output: `${d.skill.name}(${d.skill.params.join(', ')}) = ${d.skill.bodyProgram}`,
        })),
        {
          stepId: 'ilp-sleep-1',
          rule: 'INDUCTIVE_RULE_SYNTHESIS_SLEEP',
          inputs: [`facts=${ilpReport.analyzedFactCount}`],
          output: `induced=${ilpReport.discovered.length}`,
        },
        ...ilpReport.discovered.map((ind, idx) => ({
          stepId: `ilp-rule-${idx + 1}`,
          rule: 'TCB_ZERO_COUNTEREXAMPLE_INDUCTION',
          inputs: [
            ind.rule.id ?? `IRR-IND-${idx + 1}`,
            `support=${ind.supportCount}`,
            `counterexamples=${ind.counterexampleCount}`,
          ],
          output: ind.formalNotation,
        })),
      ],
      groundedReferences: [
        'STITCH_SLEEP_COMPRESSION',
        'INDUCTIVE_RULE_SYNTHESIS',
        ...report.discovered.map((d) => d.skill.id),
        ...ilpReport.discovered.map((ind) => ind.rule.id ?? 'IRR-IND'),
      ],
    });

    const nextSit: SituationWorldState = {
      ...baseSit,
      stepCounter: baseSit.stepCounter + 1,
      learnedSkills: [...report.updatedSkills],
      irRules: [...ilpReport.updatedIRRules],
      eventLog: [
        ...baseSit.eventLog,
        {
          step: baseSit.stepCounter + 1,
          kind: 'STITCH_SLEEP_COMPRESS',
          premise: params.ir.rawText,
          summary: `Analyzed ${report.corpusProgramCount} verified programs & ${ilpReport.analyzedFactCount} facts · discovered ${report.discovered.length} abstraction(s) (MDL +${report.totalMdlGain}) & induced ${ilpReport.discovered.length} rule(s)`,
          proofHash: cert.digest,
        },
      ],
    };

    const linesEn = [
      ...report.discovered.map(
        (d) =>
          `• [${d.skill.id}] ${d.skill.name}(${d.skill.params.join(', ')}) = ${d.skill.bodyProgram} (matches: ${d.matchCount}, MDL +${d.mdlGain}, witnesses verified: ${d.verifiedWitnessCount})`
      ),
      ...ilpReport.discovered.map(
        (ind) =>
          `• [${ind.rule.id}] ${ind.formalNotation} (induced · ${ind.supportCount} witnesses: ${ind.witnesses.join(', ')}, 0 counterexamples)`
      ),
    ];
    const linesAr = [
      ...report.discovered.map(
        (d) =>
          `• [${d.skill.id}] ${wrapLtrIsolate(`${d.skill.name}(${d.skill.params.join('، ')}) = ${d.arabicRootBody}`)} (تطابقات: ${d.matchCount}، ربح ضغط +${d.mdlGain}، شواهد موثّقة: ${d.verifiedWitnessCount})`
      ),
      ...ilpReport.discovered.map(
        (ind) =>
          `• [${ind.rule.id}] ${wrapLtrIsolate(ind.arabicAlgebraNotation)} (قاعدة مستقرأة · ${ind.supportCount} شواهد، 0 أمثلة مضادة)`
      ),
    ];

    const answerEn =
      totalNewCount === 0
        ? `Sleep Consolidation complete (${report.corpusProgramCount} verified programs & ${ilpReport.analyzedFactCount} facts analyzed): no new positive-MDL abstractions or zero-counterexample rules found yet. Solve more related tasks or assert verified facts, then run /sleep again.`
        : `Sleep Consolidation discovered ${report.discovered.length} verified abstraction${report.discovered.length === 1 ? '' : 's'} (MDL +${report.totalMdlGain}) and induced ${ilpReport.discovered.length} zero-counterexample rule${ilpReport.discovered.length === 1 ? '' : 's'}:\n${linesEn.join('\n')}`;
    const answerAr =
      totalNewCount === 0
        ? `اكتمل دمج النوم (${report.corpusProgramCount} برنامجًا موثّقًا و ${ilpReport.analyzedFactCount} حقيقة): لم تُكتشف تجريدات أو قواعد مستقرأة جديدة بعد.`
        : `اكتشف دمج النوم ${report.discovered.length} تجريدًا موثّقًا (ربح الضغط +${report.totalMdlGain}) واستقرأ ${ilpReport.discovered.length} قاعدة بلا أمثلة مضادة:\n${linesAr.join('\n')}`;

    return {
      handled: true,
      status: 'VERIFIED',
      answer: isAr ? answerAr : answerEn,
      arabicText: isAr ? answerAr : undefined,
      proofSteps:
        linesEn.length > 0
          ? linesEn
          : [
              `Sleep analyzed ${report.corpusProgramCount} programs & ${ilpReport.analyzedFactCount} facts: 0 new discoveries`,
            ],
      certificate: cert,
      proofHash: cert.digest,
      nextSituationState: nextSit,
      toolUsed: 'math_eval',
    };
  }

  // 0B-SKILL-LIST. Phase 2 Skill Library Introspection ("list my skills", "اعرض المهارات")
  if (params.ir.kind === 'SKILL_LIST') {
    const isAr = params.ir.language === 'ar';
    const skills = baseSit.learnedSkills ?? [];
    const fnSkills = skills.filter((s) => s.kind === 'FUNCTION' && s.origin !== 'STITCH_SLEEP');
    const sleepSkills = skills.filter((s) => s.origin === 'STITCH_SLEEP');
    const tplSkills = skills.filter((s) => s.kind === 'TEMPLATE');

    const lines = skills.map((s) => {
      const tag = s.origin === 'STITCH_SLEEP' ? ' [SLEEP]' : '';
      return s.kind === 'FUNCTION'
        ? `[${s.id}]${tag} ${s.name}(${s.params.join(', ')}) = ${s.bodyProgram}`
        : `[${s.id}] "${s.templateTokens?.join(' ') ?? s.sourceRaw}" ⇒ ${s.bodyProgram}`;
    });

    const answerEn =
      skills.length === 0
        ? 'No learned functional skills or wake–sleep templates yet. Teach one like: "Define square of x as x * x".'
        : `Learned Skills (${skills.length}: ${fnSkills.length} function${fnSkills.length === 1 ? '' : 's'}, ${sleepSkills.length} compressed abstraction${sleepSkills.length === 1 ? '' : 's'}, ${tplSkills.length} template${tplSkills.length === 1 ? '' : 's'}):\n${lines.map((l) => `• ${l}`).join('\n')}`;
    const answerAr =
      skills.length === 0
        ? 'لا توجد مهارات دالية مكتسبة بعد. يمكنك تعليم مهارة مثل: «عرّف مضاعف x بـ 2 * x + 1».'
        : `المهارات المكتسبة (${skills.length}: ${fnSkills.length} دالة، ${sleepSkills.length} تجريد مضغوط، ${tplSkills.length} قالب):\n${lines.map((l) => `• ${wrapLtrIsolate(l)}`).join('\n')}`;

    const cert = await mintProofCertificate({
      kind: 'EXACT_MATH_EVAL',
      derivationSteps: [
        {
          stepId: 'skill-list-1',
          rule: 'LEARNED_SKILL_LIBRARY_INSPECT',
          inputs: [params.ir.rawText],
          output: `${skills.length} verified skill(s)`,
        },
      ],
      groundedReferences: ['LEARNED_SKILL_LIBRARY', ...skills.map((s) => s.id)],
    });

    return {
      handled: true,
      status: 'VERIFIED',
      answer: isAr ? answerAr : answerEn,
      arabicText: isAr ? answerAr : undefined,
      proofSteps: lines.length > 0 ? lines : ['Skill library inspected: 0 skills'],
      certificate: cert,
      proofHash: cert.digest,
      nextSituationState: baseSit,
      toolUsed: 'math_eval',
    };
  }

  // 0B-SKILL. Phase 2 User-Defined Compositional Functional Skill ("Define square of x as x * x")
  if (params.ir.kind === 'SKILL_DEF') {
    const isAr = params.ir.language === 'ar';
    const existingSkills: LearnedLambdaSkill[] = [...(baseSit.learnedSkills ?? [])];
    const parsedBody = parseLambdaProgram(params.ir.bodyProgram);
    if (!parsedBody) {
      const haltHash = await sha256Hex(
        canonicalStringify({ halt: 'INVALID_SKILL_BODY', raw: params.ir.rawText })
      );
      return {
        handled: true,
        status: 'HALT',
        answer: isAr
          ? `توقّف التحقق: تعبير المهارة "${params.ir.name}" غير صالح نحويًا.`
          : `Verification HALT: Skill body for "${params.ir.name}" is syntactically invalid.`,
        arabicText: isAr
          ? `توقّف التحقق: تعبير المهارة "${params.ir.name}" غير صالح نحويًا.`
          : undefined,
        proofSteps: [`Rejected malformed skill body: ${params.ir.bodyProgram}`],
        proofHash: haltHash,
        nextSituationState: baseSit,
      };
    }

    const bindCheck = validateLambdaBindings(parsedBody, new Set(params.ir.params), existingSkills);
    if (!bindCheck.valid) {
      const haltHash = await sha256Hex(
        canonicalStringify({ halt: 'UNBOUND_SKILL_VAR', unbound: bindCheck.unbound })
      );
      return {
        handled: true,
        status: 'HALT',
        answer: isAr
          ? `توقّف التحقق: متغير غير معرّف في المهارة (${bindCheck.unbound.join('، ')}).`
          : `Verification HALT: Unbound identifier(s) in skill "${params.ir.name}": ${bindCheck.unbound.join(', ')}.`,
        arabicText: isAr
          ? `توقّف التحقق: متغير غير معرّف في المهارة (${bindCheck.unbound.join('، ')}).`
          : undefined,
        proofSteps: [`Rejected unbound identifiers: ${bindCheck.unbound.join(', ')}`],
        proofHash: haltHash,
        nextSituationState: baseSit,
      };
    }

    const skillId = `SKILL-FN-${existingSkills.length + 1}`;
    const newSkill: LearnedLambdaSkill = {
      id: skillId,
      kind: 'FUNCTION',
      origin: 'USER',
      name: params.ir.name,
      params: [...params.ir.params],
      bodyProgram: params.ir.bodyProgram,
      sourceRaw: params.ir.rawText,
      language: params.ir.language,
      verifiedAtStep: baseSit.stepCounter + 1,
    };
    const filteredSkills = existingSkills.filter(
      (s) => !(s.kind === 'FUNCTION' && s.name === newSkill.name)
    );
    const updatedSkills = [...filteredSkills, newSkill];
    const sig = `${newSkill.name}(${newSkill.params.join(', ')}) = ${newSkill.bodyProgram}`;

    const cert = await mintProofCertificate({
      kind: 'UNIVERSAL_RULE_COMPILE',
      derivationSteps: [
        {
          stepId: `skill-compile-${skillId}`,
          rule: 'LAMBDA_SKILL_COMPILE',
          inputs: [params.ir.rawText],
          output: sig,
        },
      ],
      groundedReferences: [skillId, `SKILL:${newSkill.name}`],
    });

    const nextSit: SituationWorldState = {
      ...baseSit,
      stepCounter: baseSit.stepCounter + 1,
      learnedSkills: updatedSkills,
      eventLog: [
        ...baseSit.eventLog,
        {
          step: baseSit.stepCounter + 1,
          kind: 'LAMBDA_SKILL_DEF',
          premise: params.ir.rawText,
          summary: `${skillId}: ${sig}`,
          proofHash: cert.digest,
        },
      ],
    };

    return {
      handled: true,
      status: 'VERIFIED',
      answer: isAr
        ? `تمّ التحقق من المهارة الدالية وتوثيقها [${skillId}]: ${sig}.`
        : `Verified and compiled skill [${skillId}]: ${sig}.`,
      arabicText: isAr
        ? `تمّ التحقق من المهارة الدالية وتوثيقها [${skillId}]: ${sig}.`
        : undefined,
      proofSteps: [`Compiled verified skill [${skillId}]: ${sig}`],
      certificate: cert,
      proofHash: cert.digest,
      nextSituationState: nextSit,
      toolUsed: 'math_eval',
    };
  }

  // 0B-LAMBDA. Phase 1 & 2 Universal Compositional Lambda-Logic Evaluation
  if (params.ir.kind === 'LAMBDA_PROGRAM') {
    const isAr = params.ir.language === 'ar';
    const existingSkills = baseSit.learnedSkills ?? [];
    const parsedExpr = parseLambdaProgram(params.ir.programText);
    if (!parsedExpr) {
      const haltHash = await sha256Hex(
        canonicalStringify({ halt: 'LAMBDA_PARSE_ERROR', prog: params.ir.programText })
      );
      return {
        handled: true,
        status: 'HALT',
        answer: isAr
          ? `توقّف التحقق: تعذّر تحليل البرنامج المنطقي "${params.ir.programText}".`
          : `Verification HALT: Failed to parse Lambda-Logic program "${params.ir.programText}".`,
        arabicText: isAr
          ? `توقّف التحقق: تعذّر تحليل البرنامج المنطقي "${params.ir.programText}".`
          : undefined,
        proofSteps: [`Parse failure: ${params.ir.programText}`],
        proofHash: haltHash,
        nextSituationState: baseSit,
        toolUsed: 'math_eval',
      };
    }

    const evalRes = evaluateLambdaExpr(parsedExpr, existingSkills);
    if (!evalRes.ok) {
      const haltHash = await sha256Hex(
        canonicalStringify({
          halt: evalRes.haltCode,
          prog: params.ir.programText,
          error: evalRes.error,
        })
      );
      return {
        handled: true,
        status: 'HALT',
        answer: isAr
          ? `توقّف آمن (${evalRes.haltCode}): ${evalRes.errorAr}`
          : `Safe Verification HALT (${evalRes.haltCode}): ${evalRes.error}`,
        arabicText: isAr
          ? `توقّف آمن (${evalRes.haltCode}): ${evalRes.errorAr}`
          : undefined,
        proofSteps: [`Halted [${evalRes.haltCode}]: ${evalRes.error}`],
        proofHash: haltHash,
        nextSituationState: baseSit,
        toolUsed: 'math_eval',
      };
    }

    const refs = ['LAMBDA_LOGIC_CORE', `PROG:${evalRes.programText}`];
    if (params.ir.matchedTemplateId) refs.push(`TEMPLATE:${params.ir.matchedTemplateId}`);

    const cert = await mintProofCertificate({
      kind: 'EXACT_MATH_EVAL',
      derivationSteps: [...evalRes.steps],
      groundedReferences: refs,
    });

    const valueDisplay = isAr ? evalRes.formattedAr : evalRes.formattedEn;
    const arRootForm = projectLambdaToArabicRootAlgebra(evalRes.programText);
    const answerEn = `${valueDisplay}\n(Verified Lambda-Logic proof: \`${evalRes.programText}\` · ${evalRes.stepsUsed} exact step${evalRes.stepsUsed === 1 ? '' : 's'})`;
    const answerAr = `${valueDisplay}\n(برهان الجبر الجذري الموثّق: ${wrapLtrIsolate(arRootForm)} · ${evalRes.stepsUsed} خطوة دقيقة)`;

    // Record verified program in rolling history for Stitch cross-task sleep compression
    const prevHistory = baseSit.verifiedLambdaHistory ?? [];
    const nextHistory = prevHistory.includes(evalRes.programText)
      ? prevHistory
      : [...prevHistory.slice(-63), evalRes.programText];
    const nextSit: SituationWorldState = {
      ...baseSit,
      verifiedLambdaHistory: nextHistory,
    };

    return {
      handled: true,
      status: 'DEDUCED',
      answer: isAr ? answerAr : answerEn,
      arabicText: isAr ? answerAr : undefined,
      proofSteps: [
        `Program: ${evalRes.programText}`,
        `Arabic Root-Algebra: ${arRootForm}`,
        ...evalRes.steps.map((s) => `${s.rule}: ${s.inputs.join(', ')} ⇒ ${s.output}`),
      ],
      certificate: cert,
      proofHash: cert.digest,
      nextSituationState: nextSit,
      toolUsed: 'math_eval',
    };
  }

  // 0C. Exact Symbolic Equation, Linear System & Stateful Cross-Turn Constraint Solver
  if (params.ir.kind === 'EQUATION') {
    const isAr = params.ir.language === 'ar';
    const existingConstraints = [...(baseSit.algebraicConstraints ?? [])];

    // 0C-1. Cross-turn stateful linear constraint assertion (e.g. Turn 1: "x + y = 10", Turn 2: "x - y = 2")
    if (params.ir.mode === 'ASSERT_CONSTRAINT') {
      const eqText = params.ir.equationText.trim();
      const combined = existingConstraints.includes(eqText)
        ? existingConstraints
        : [...existingConstraints, eqText];

      if (combined.length >= 2) {
        const sysRes = solveLinearSystem(combined);
        if (sysRes.status === 'NO_SOLUTION') {
          const haltHash = await sha256Hex(
            canonicalStringify({ halt: 'STATEFUL_ALGEBRA_CONTRADICTION', eqs: combined })
          );
          return {
            handled: true,
            status: 'HALT',
            answer: isAr ? sysRes.summaryAr : sysRes.summaryEn,
            arabicText: isAr ? sysRes.summaryAr : undefined,
            proofSteps: sysRes.steps.map((s) => `${s.rule}: ${s.output}`),
            proofHash: haltHash,
            nextSituationState: baseSit, // strictly no mutation on contradiction!
            toolUsed: 'math_eval',
          };
        }

        if (sysRes.status === 'SOLVED') {
          const eqId = `EQ-${combined.length}`;
          const cert = await mintProofCertificate({
            kind: 'EXACT_MATH_EVAL',
            derivationSteps: [
              {
                stepId: `constraint-${eqId}`,
                rule: 'ALGEBRA_CONSTRAINT_COMMIT',
                inputs: [eqText],
                output: `Committed ${eqId}: ${eqText}`,
              },
              ...sysRes.steps,
            ],
            groundedReferences: [
              eqId,
              ...sysRes.normalizedEquations.map((e) => `EQUATION:${e}`),
              'AXIOM:EXACT_GAUSS_JORDAN_RREF',
            ],
          });
          const nextSit: SituationWorldState = {
            ...baseSit,
            stepCounter: baseSit.stepCounter + 1,
            algebraicConstraints: combined,
            eventLog: [
              ...baseSit.eventLog,
              {
                step: baseSit.stepCounter + 1,
                kind: 'ALGEBRA_CONSTRAINT',
                premise: params.ir.rawText,
                summary: `${eqId}: ${eqText} ⇒ ${sysRes.summaryEn}`,
                proofHash: cert.digest,
              },
            ],
          };
          const answer = isAr
            ? `تمّ توثيق المعادلة [${eqId}]: ${eqText} ← الحل المستنتج: ${sysRes.summaryAr}`
            : `Recorded constraint [${eqId}]: ${eqText} → Deduced exact solution: ${sysRes.summaryEn}`;
          return {
            handled: true,
            status: 'DEDUCED',
            answer,
            arabicText: isAr ? answer : undefined,
            proofSteps: [
              `Committed [${eqId}]: ${eqText}`,
              ...sysRes.steps.map((s) => `${s.rule}: ${s.output}`),
            ],
            certificate: cert,
            proofHash: cert.digest,
            nextSituationState: nextSit,
            toolUsed: 'math_eval',
          };
        }
      }

      // First constraint or consistent underdetermined system — commit safely
      const eqId = `EQ-${combined.length}`;
      const cert = await mintProofCertificate({
        kind: 'CONCEPTUAL_FACT_COMMIT',
        derivationSteps: [
          {
            stepId: `constraint-${eqId}`,
            rule: 'ALGEBRA_CONSTRAINT_COMMIT',
            inputs: [params.ir.rawText],
            output: `${eqId}: ${eqText}`,
          },
        ],
        groundedReferences: [eqId, `EQUATION:${eqText}`],
      });
      const nextSit: SituationWorldState = {
        ...baseSit,
        stepCounter: baseSit.stepCounter + 1,
        algebraicConstraints: combined,
        eventLog: [
          ...baseSit.eventLog,
          {
            step: baseSit.stepCounter + 1,
            kind: 'ALGEBRA_CONSTRAINT',
            premise: params.ir.rawText,
            summary: `${eqId}: ${eqText}`,
            proofHash: cert.digest,
          },
        ],
      };
      const answer = isAr
        ? `تمّ توثيق المعادلة الجبرية [${eqId}]: ${eqText}.`
        : `Verified and recorded algebraic constraint [${eqId}]: ${eqText}.`;
      return {
        handled: true,
        status: 'VERIFIED',
        answer,
        arabicText: isAr ? answer : undefined,
        proofSteps: [`Committed algebraic constraint [${eqId}]: ${eqText}`],
        certificate: cert,
        proofHash: cert.digest,
        nextSituationState: nextSit,
        toolUsed: 'math_eval',
      };
    }

    // 0C-2. Cross-turn algebraic variable query ("What is x?", "ما قيمة x؟")
    if (params.ir.mode === 'QUERY_VAR') {
      const targetVar = params.ir.targetVariable;
      if (!targetVar || existingConstraints.length === 0) return null;

      if (existingConstraints.length >= 2) {
        const sysRes = solveLinearSystem(existingConstraints, targetVar);
        if (sysRes.status === 'SOLVED' && sysRes.formattedSolutions[targetVar] !== undefined) {
          const cert = await mintProofCertificate({
            kind: 'EXACT_MATH_EVAL',
            derivationSteps: [...sysRes.steps],
            groundedReferences: [
              ...sysRes.normalizedEquations.map((e) => `EQUATION:${e}`),
              'AXIOM:EXACT_GAUSS_JORDAN_RREF',
            ],
          });
          const answer = isAr ? sysRes.summaryAr : sysRes.summaryEn;
          return {
            handled: true,
            status: 'DEDUCED',
            answer,
            arabicText: isAr ? sysRes.summaryAr : undefined,
            proofSteps: sysRes.steps.map((s) => `${s.rule}: ${s.output}`),
            certificate: cert,
            proofHash: cert.digest,
            nextSituationState: baseSit,
            toolUsed: 'math_eval',
          };
        }
      }

      const haltHash = await sha256Hex(
        canonicalStringify({
          halt: 'UNDERDETERMINED_ALGEBRA_QUERY',
          targetVar,
          constraints: existingConstraints,
        })
      );
      const underMsg = isAr
        ? `توقّف (نقص معادلات): المعادلات الموثّقة (${existingConstraints.join(' ؛ ')}) غير كافية لتحديد قيمة ${targetVar} بشكل فريد.`
        : `HALT (INSUFFICIENT_EVIDENCE): active constraints (${existingConstraints.join(' ; ')}) are underdetermined to uniquely solve for ${targetVar}.`;
      return {
        handled: true,
        status: 'HALT',
        answer: underMsg,
        arabicText: isAr ? underMsg : undefined,
        proofSteps: [`Underdetermined system for ${targetVar}: ${existingConstraints.join(' ; ')}`],
        proofHash: haltHash,
        nextSituationState: baseSit,
        toolUsed: 'math_eval',
      };
    }

    // Multi-variable linear system (2+ equations)
    if (params.ir.equations && params.ir.equations.length >= 2) {
      const sysRes = solveLinearSystem(params.ir.equations, params.ir.targetVariable);
      if (sysRes.status === 'NO_SOLUTION') {
        const haltHash = await sha256Hex(
          canonicalStringify({ halt: 'LINEAR_SYSTEM_CONTRADICTION', eqs: params.ir.equations })
        );
        return {
          handled: true,
          status: 'HALT',
          answer: isAr ? sysRes.summaryAr : sysRes.summaryEn,
          arabicText: isAr ? sysRes.summaryAr : undefined,
          proofSteps: sysRes.steps.map((s) => `${s.rule}: ${s.output}`),
          proofHash: haltHash,
          nextSituationState: baseSit,
          toolUsed: 'math_eval',
        };
      }
      if (sysRes.status === 'SOLVED' || sysRes.status === 'INFINITE_SOLUTIONS') {
        const cert = await mintProofCertificate({
          kind: 'EXACT_MATH_EVAL',
          derivationSteps: [...sysRes.steps],
          groundedReferences: [
            ...sysRes.normalizedEquations.map((e) => `EQUATION:${e}`),
            'AXIOM:EXACT_GAUSS_JORDAN_RREF',
          ],
        });
        const answer = isAr ? sysRes.summaryAr : sysRes.summaryEn;
        return {
          handled: true,
          status: 'DEDUCED',
          answer,
          arabicText: isAr ? sysRes.summaryAr : undefined,
          proofSteps: sysRes.steps.map((s) => `${s.rule}: ${s.output}`),
          certificate: cert,
          proofHash: cert.digest,
          nextSituationState: baseSit,
          toolUsed: 'math_eval',
        };
      }
      return null;
    }

    const eqRes = solveSymbolicEquation(params.ir.equationText);

    if (eqRes.status === 'NO_SOLUTION') {
      const haltHash = await sha256Hex(
        canonicalStringify({ halt: 'EQUATION_CONTRADICTION', eq: params.ir.equationText })
      );
      return {
        handled: true,
        status: 'HALT',
        answer: isAr ? eqRes.summaryAr : eqRes.summaryEn,
        arabicText: isAr ? eqRes.summaryAr : undefined,
        proofSteps: eqRes.steps.map((s) => `${s.rule}: ${s.output}`),
        proofHash: haltHash,
        nextSituationState: baseSit,
        toolUsed: 'math_eval',
      };
    }

    if (eqRes.status === 'SOLVED' || eqRes.status === 'INFINITE_SOLUTIONS') {
      const cert = await mintProofCertificate({
        kind: 'EXACT_MATH_EVAL',
        derivationSteps: [...eqRes.steps],
        groundedReferences: [
          `EQUATION:${params.ir.equationText}`,
          `NORMALIZED:${eqRes.equationNormalized}`,
          'AXIOM:EXACT_RATIONAL_ALGEBRA',
        ],
      });
      const answer = isAr ? eqRes.summaryAr : eqRes.summaryEn;
      return {
        handled: true,
        status: 'DEDUCED',
        answer,
        arabicText: isAr ? eqRes.summaryAr : undefined,
        proofSteps: eqRes.steps.map((s) => `${s.rule}: ${s.output}`),
        certificate: cert,
        proofHash: cert.digest,
        nextSituationState: baseSit,
        toolUsed: 'math_eval',
      };
    }

    return null;
  }

  // 1. Exact Arbitrary-Precision Arithmetic (`frontierSolver.ts`)
  if (params.ir.kind === 'MATH') {
    const res = await runExactMathSolver(params.ir.expression);
    if (!res.ok || !res.exactString) {
      return {
        handled: true,
        status: 'HALT',
        answer: `Exact arithmetic halted: ${res.error ?? 'Invalid expression'}`,
        proofSteps: [res.error ?? 'Exact arithmetic guard halt'],
        proofHash: res.proofHash,
        nextSituationState: baseSit,
        toolUsed: 'math_eval',
      };
    }
    const cert = await mintProofCertificate({
      kind: 'EXACT_MATH_EVAL',
      derivationSteps: [
        {
          stepId: 'exact-math-ast',
          rule: 'BIGINT_RATIONAL_AST',
          inputs: [params.ir.expression],
          output: res.exactString,
        },
      ],
      groundedReferences: [`MATH_AST:${params.ir.expression}`, 'AXIOM:EXACT_ARITHMETIC'],
      existingDigest: res.proofHash,
    });
    const answer =
      params.ir.language === 'ar'
        ? `ناتج ${params.ir.expression} = ${res.exactString}`
        : `${params.ir.expression} = ${res.exactString}${res.decimalPreview ? ` (≈ ${res.decimalPreview})` : ''}`;
    return {
      handled: true,
      status: 'DEDUCED',
      answer,
      proofSteps: [
        `Parsed MathExpr AST: ${params.ir.expression}`,
        `Exact arbitrary-precision evaluation: ${res.exactString} (${res.digitCount ?? res.exactString.length} digits)`,
      ],
      certificate: cert,
      proofHash: cert.digest,
      nextSituationState: baseSit,
      toolUsed: 'math_eval',
    };
  }

  // 2. Compositional Rate × Duration Word Problem with Anaphora Resolution
  if (params.ir.kind === 'WORD_PROBLEM') {
    const wp = params.ir;
    const formula = `${wp.rateValue} * ${wp.durationValue}`;
    const exact = await runExactMathSolver(formula);
    if (!exact.ok || !exact.exactString) {
      return {
        handled: true,
        status: 'HALT',
        answer: `Could not evaluate word problem arithmetic (${formula}): ${exact.error ?? 'error'}`,
        proofSteps: [exact.error ?? 'Word problem evaluation halt'],
        proofHash: exact.proofHash,
        nextSituationState: baseSit,
      };
    }
    const anaphoraNotes = wp.anaphora.map(
      (a) => `Resolved pronoun "${a.pronoun}" → "${a.resolvedEntity}" (${a.resolutionScope})`
    );
    const cert = await mintProofCertificate({
      kind: 'WORD_PROBLEM_EVAL',
      derivationSteps: [
        ...anaphoraNotes.map((note, idx) => ({
          stepId: `anaphora-${idx + 1}`,
          rule: 'ANAPHORA_RESOLUTION',
          inputs: [wp.rawText],
          output: note,
        })),
        {
          stepId: 'rate-time-product',
          rule: 'DIMENSIONAL_RATE_PRODUCT',
          inputs: [
            `rate(${wp.entity}) = ${wp.rateValue} ${wp.rateNumeratorUnit}/${wp.rateDenominatorUnit}`,
            `duration(${wp.entity}) = ${wp.durationValue} ${wp.durationUnit}`,
          ],
          output: `${exact.exactString} ${wp.rateNumeratorUnit}`,
        },
      ],
      groundedReferences: [
        `ENTITY:${wp.entity}`,
        `RATE:${wp.rateValue}_${wp.rateNumeratorUnit}_per_${wp.rateDenominatorUnit}`,
        `DURATION:${wp.durationValue}_${wp.durationUnit}`,
      ],
    });
    const answer = `The ${wp.entity} travels ${exact.exactString} ${wp.rateNumeratorUnit} (${wp.rateValue} ${wp.rateNumeratorUnit}/${wp.rateDenominatorUnit} × ${wp.durationValue} ${wp.durationUnit} = ${exact.exactString} ${wp.rateNumeratorUnit}).`;
    return {
      handled: true,
      status: 'DEDUCED',
      answer,
      proofSteps: [
        ...anaphoraNotes,
        `Dimensional formula: ${wp.rateValue} ${wp.rateNumeratorUnit}/${wp.rateDenominatorUnit} × ${wp.durationValue} ${wp.durationUnit} = ${exact.exactString} ${wp.rateNumeratorUnit}`,
      ],
      certificate: cert,
      proofHash: cert.digest,
      nextSituationState: baseSit,
      toolUsed: 'math_eval',
    };
  }

  // 3. Universal Quantifier Rule with Comparative Restrictor
  if (params.ir.kind === 'RULE') {
    const ruleId = `IRR-${existingIRRules.length + 1}`;
    const storedRule: IRRuleNode = { ...params.ir, id: ruleId };
    const premParts = [
      ...storedRule.premises.map(formatIRAtom),
      ...(storedRule.attrConstraints ?? []).map((ac) => {
        const attrLabel = formatAttrDisplay(ac.attr, storedRule.language);
        const lhsStr = ac.lhs.kind === 'VAR' ? ac.lhs.name : ac.lhs.display;
        const rhsStr =
          ac.rhs.kind === 'VAR'
            ? `${attrLabel}(${ac.rhs.name})`
            : typeof ac.rhs.numericValue === 'number'
              ? ac.rhs.display
              : `${attrLabel}(${ac.rhs.display})`;
        const opSym =
          ac.op === 'gt' ? '>' : ac.op === 'lt' ? '<' : ac.op === 'gte' ? '>=' : ac.op === 'lte' ? '<=' : '=';
        return `${attrLabel}(${lhsStr}) ${opSym} ${rhsStr}`;
      }),
    ];
    const premStr = premParts.join(' ∧ ');
    const concStr = formatIRAtom(storedRule.conclusion);
    const cert = await mintProofCertificate({
      kind: 'UNIVERSAL_RULE_COMPILE',
      derivationSteps: [
        {
          stepId: `compile-${ruleId}`,
          rule: 'UNIVERSAL_RULE_NORMALIZATION',
          inputs: [storedRule.rawText],
          output: `∀${storedRule.forallVars.join(',')}: (${premStr}) ⇒ ${concStr}`,
        },
      ],
      groundedReferences: [ruleId, `PREMISE:${premStr}`, `CONCLUSION:${concStr}`],
    });
    const nextSit: SituationWorldState = {
      ...baseSit,
      stepCounter: baseSit.stepCounter + 1,
      irRules: [...existingIRRules, storedRule],
      eventLog: [
        ...baseSit.eventLog,
        {
          step: baseSit.stepCounter + 1,
          kind: 'IR_RULE',
          premise: storedRule.rawText,
          summary: `${ruleId}: ∀${storedRule.forallVars.join(',')}: (${premStr}) ⇒ ${concStr}`,
          proofHash: cert.digest,
        },
      ],
    };
    const isArRule = storedRule.language === 'ar';
    const ruleAnswer = isArRule
      ? `تمّ توثيق وبناء القاعدة [${ruleId}]: ∀${storedRule.forallVars.join(',')}: ${premStr} ⇒ ${concStr}.`
      : `Verified and compiled rule [${ruleId}]: ∀${storedRule.forallVars.join(',')}: ${premStr} ⇒ ${concStr}.`;
    return {
      handled: true,
      status: 'VERIFIED',
      answer: ruleAnswer,
      arabicText: isArRule ? ruleAnswer : undefined,
      proofSteps: [
        isArRule
          ? `بناء القاعدة [${ruleId}]: ∀${storedRule.forallVars.join(',')}: ${premStr} ⇒ ${concStr}`
          : `Compiled [${ruleId}]: ∀${storedRule.forallVars.join(',')}: ${premStr} ⇒ ${concStr}`,
      ],
      certificate: cert,
      proofHash: cert.digest,
      nextSituationState: nextSit,
    };
  }

  // 4. Grounded Assertion with Comparative Restrictor or CCG Copula Type
  if (params.ir.kind === 'FACT') {
    // Only capture plain `ccg_copula_fact` IS_A assertions inside IR facts when an
    // active IR rule (e.g., defeasible/exception/axiom pack) references the target type.
    // Otherwise let situationEngine commit the conceptual IS_A relation (which Step 5C
    // also projects automatically into the unified E-Graph / defeasible store).
    if (
      params.ir.provenance === 'ccg_copula_fact' &&
      params.ir.atoms.length === 1 &&
      params.ir.atoms[0].kind === 'IS_A'
    ) {
      const tKey = params.ir.atoms[0].typeKey;
      const referencedByIR =
        existingIRRules.some(
          (r) =>
            r.premises.some((p) => p.kind === 'IS_A' && p.typeKey === tKey) ||
            (r.conclusion.kind === 'IS_A' && r.conclusion.typeKey === tKey)
        ) || existingFormulaLaws.some((fl) => fl.entityTypeKey === tKey);
      if (!referencedByIR) {
        return null;
      }
    }
    if (
      params.ir.provenance === 'negated_action_fact' &&
      params.ir.atoms.length === 1 &&
      params.ir.atoms[0].kind === 'PRED'
    ) {
      const pKey = params.ir.atoms[0].predKey;
      const referencedByIR = existingIRRules.some(
        (r) =>
          (r.conclusion.kind === 'PRED' && r.conclusion.predKey === pKey) ||
          r.premises.some((p) => p.kind === 'PRED' && p.predKey === pKey)
      );
      if (!referencedByIR) {
        return null;
      }
    }
    if (
      (params.ir.provenance === 'prepositional_action_fact' ||
        params.ir.provenance === 'prepositional_negated_action_fact') &&
      params.ir.atoms.length === 1 &&
      params.ir.atoms[0].kind === 'PRED'
    ) {
      const pKey = params.ir.atoms[0].predKey;
      const ownedByLegacyUniversal = (baseSit.universalRules ?? []).some((ur) => {
        const cVerb = ur.consequent.relationEn ? normalizeEnLemma(ur.consequent.relationEn.toLowerCase()) : '';
        return cVerb === pKey;
      });
      if (ownedByLegacyUniversal) {
        return null;
      }
    }
    if (
      (params.ir.provenance === 'ar_relational_fact' || params.ir.provenance === 'relational_fact') &&
      params.ir.atoms.length === 1 &&
      params.ir.atoms[0].kind === 'PRED' &&
      params.ir.atoms[0].args.length === 2
    ) {
      const pKey = params.ir.atoms[0].predKey;
      const referencedByIR = existingIRRules.some(
        (r) =>
          (r.conclusion.kind === 'PRED' && r.conclusion.args.length === 2 && r.conclusion.predKey === pKey) ||
          r.premises.some((p) => p.kind === 'PRED' && p.args.length === 2 && p.predKey === pKey)
      );
      if (!referencedByIR) {
        return null;
      }
    }
    // Verify arithmetic soundness of any numeric comparative atoms before committing
    for (const atom of params.ir.atoms) {
      if (atom.kind === 'COMP' && atom.lhs.kind === 'CONST' && typeof atom.lhs.numericValue === 'number') {
        const holds = evaluateComparator(atom.op, atom.lhs.numericValue, atom.rhs);
        const expected = atom.polarity === 'POSITIVE';
        if (holds !== expected) {
          const hHash = await sha256Hex(canonicalStringify({ contradiction: formatIRAtom(atom) }));
          return {
            handled: true,
            status: 'HALT',
            answer: `CONTRADICTION_HALT: arithmetic constraint ${formatIRAtom(atom)} is false.`,
            proofSteps: [`Rejected false comparative assertion: ${formatIRAtom(atom)}`],
            proofHash: hHash,
            nextSituationState: baseSit,
          };
        }
      }
    }

    // Check against existing IR facts for polarity contradiction
    const allExistingAtoms = existingIRFacts.flatMap((f) => f.atoms);
    for (const atom of params.ir.atoms) {
      const conflict = allExistingAtoms.find((ex) => atomsContradict(atom, ex));
      if (conflict) {
        const hHash = await sha256Hex(canonicalStringify({ conflict: formatIRAtom(atom) }));
        return {
          handled: true,
          status: 'HALT',
          answer: `CONTRADICTION_HALT: "${params.ir.rawText}" contradicts committed fact ${formatIRAtom(conflict)}.`,
          proofSteps: [`Contradiction with ${formatIRAtom(conflict)}`],
          proofHash: hHash,
          nextSituationState: baseSit,
        };
      }
    }

    const factId = `IRF-${existingIRFacts.length + 1}`;
    const storedFact: IRFactNode = { ...params.ir, id: factId };
    const atomSummaries = storedFact.atoms.map(formatIRAtom);
    const cert = await mintProofCertificate({
      kind: 'CONCEPTUAL_FACT_COMMIT',
      derivationSteps: [
        {
          stepId: `commit-${factId}`,
          rule: 'FACT_ASSERTION_COMMIT',
          inputs: [storedFact.rawText],
          output: atomSummaries.join(' ∧ '),
        },
      ],
      groundedReferences: [factId, ...atomSummaries],
    });
    const nextSit: SituationWorldState = {
      ...baseSit,
      stepCounter: baseSit.stepCounter + 1,
      irFacts: [...existingIRFacts, storedFact],
      eventLog: [
        ...baseSit.eventLog,
        {
          step: baseSit.stepCounter + 1,
          kind: 'IR_FACT',
          premise: storedFact.rawText,
          summary: `${factId}: ${atomSummaries.join(' ∧ ')}`,
          proofHash: cert.digest,
        },
      ],
    };
    return {
      handled: true,
      status: 'VERIFIED',
      answer: `Verified and committed [${factId}]: ${atomSummaries.join(' ∧ ')}.`,
      proofSteps: [`Committed [${factId}]: ${atomSummaries.join(' ∧ ')}`],
      certificate: cert,
      proofHash: cert.digest,
      nextSituationState: nextSit,
    };
  }

  // 5. Unified Query (checks IR closure FIRST, then Arabic FactStore + Horn rules)
  if (params.ir.kind === 'QUERY') {
    // 5A. Check Arabic FactStore + Horn rules (e.g. R1: ك-ت-ب ⇒ ع-ل-م)
    if (params.ir.goal.kind === 'PRED' && params.ir.goal.arabicRoot) {
      const hornHit = await answerArabicHornQuery(
        params.ir,
        params.facts,
        params.rules,
        params.corpus
      );
      if (hornHit.found && hornHit.certificate) {
        return {
          handled: true,
          status: 'DEDUCED',
          answer: hornHit.answerAr,
          arabicText: hornHit.answerAr,
          proofSteps: hornHit.proofSteps,
          certificate: hornHit.certificate,
          proofHash: hornHit.certificate.digest,
          nextSituationState: baseSit,
        };
      }
    }

    // 5B. Check Unified IR Closure (comparative + universal rules + theory predicates + facts)
    if (existingIRFacts.length > 0 || existingIRRules.length > 0) {
      const queryNode = params.ir;
      const queryConsts: IRTerm[] = [];
      if (queryNode.goal.kind === 'IS_A') queryConsts.push(queryNode.goal.subject);
      else if (queryNode.goal.kind === 'COMP') queryConsts.push(queryNode.goal.lhs);
      else if (queryNode.goal.kind === 'ATTR_COMP') queryConsts.push(queryNode.goal.lhs, queryNode.goal.rhs);
      else queryConsts.push(...queryNode.goal.args);
      const derivedRecords = runUnifiedIRClosure(existingIRFacts, existingIRRules, queryConsts);
      const posHit = derivedRecords.find((r) => atomsEqual(r.atom, queryNode.goal));
      if (posHit) {
        const cert = await mintProofCertificate({
          kind: 'COMPARATIVE_DEDUCTION',
          derivationSteps: [...posHit.steps],
          groundedReferences: [...posHit.refs],
        });
        const goalAtom = queryNode.goal;
        const subjDisp =
          goalAtom.kind === 'IS_A'
            ? goalAtom.subject.kind === 'CONST'
              ? goalAtom.subject.display
              : goalAtom.subject.name
            : goalAtom.kind === 'PRED' && goalAtom.args[0]?.kind === 'CONST'
              ? goalAtom.args[0].display
              : '';
        const predDisp =
          goalAtom.kind === 'IS_A'
            ? `a ${goalAtom.typeDisplay}`
            : goalAtom.kind === 'PRED'
              ? goalAtom.predDisplay
              : '';
        const isCopulaReply = goalAtom.kind === 'IS_A' || Boolean(queryNode.isCopula);
        const objDisp =
          goalAtom.kind === 'PRED' && goalAtom.args[1]?.kind === 'CONST'
            ? ` ${goalAtom.args[1].display}`
            : '';
        const isArQ = queryNode.language === 'ar';
        const ruleChain = posHit.steps.map((s) => s.rule).join(' → ');
        const answer = isArQ
          ? isCopulaReply
            ? `نعم، ${subjDisp} ${predDisp}${objDisp} (استُنتِج عبر ${ruleChain}).`
            : `نعم، ${predDisp} ${subjDisp}${objDisp} (استُنتِج عبر ${ruleChain}).`
          : isCopulaReply
            ? `Yes, ${subjDisp} is ${predDisp}${objDisp} (deduced via ${ruleChain}).`
            : `Yes, ${subjDisp} does ${predDisp}${objDisp} (deduced via ${ruleChain}).`;
        return {
          handled: true,
          status: 'DEDUCED',
          answer,
          arabicText: isArQ ? answer : undefined,
          proofSteps: posHit.steps.map((s) => `${s.rule}: [${s.inputs.join(' ∧ ')}] ⇒ ${s.output}`),
          certificate: cert,
          proofHash: cert.digest,
          nextSituationState: baseSit,
        };
      }

      const negGoal: IRAtom = {
        ...params.ir.goal,
        polarity: params.ir.goal.polarity === 'POSITIVE' ? 'NEGATIVE' : 'POSITIVE',
      };
      const negHit = derivedRecords.find((r) => atomsEqual(r.atom, negGoal));
      if (negHit) {
        const cert = await mintProofCertificate({
          kind: 'COMPARATIVE_DEDUCTION',
          derivationSteps: [...negHit.steps],
          groundedReferences: [...negHit.refs],
        });
        const goalAtom = params.ir.goal;
        const subjDisp =
          goalAtom.kind === 'PRED' && goalAtom.args[0]?.kind === 'CONST'
            ? goalAtom.args[0].display
            : '';
        const predDisp = goalAtom.kind === 'PRED' ? goalAtom.predDisplay : '';
        const objDisp =
          goalAtom.kind === 'PRED' && goalAtom.args[1]?.kind === 'CONST'
            ? ` ${goalAtom.args[1].display}`
            : '';
        const isCopulaNeg = goalAtom.kind === 'IS_A' || Boolean(params.ir.isCopula);
        const isArQ = params.ir.language === 'ar';
        const ruleChain = negHit.steps.map((s) => s.rule).join(' → ');
        const negAnswer = isArQ
          ? isCopulaNeg
            ? `لا، ${subjDisp} ليس ${predDisp}${objDisp} (استُنتِج عبر ${ruleChain}).`
            : `لا، لا ${predDisp} ${subjDisp}${objDisp} (استُنتِج عبر ${ruleChain}).`
          : isCopulaNeg
            ? `No, ${subjDisp} is not ${predDisp}${objDisp} (deduced via ${ruleChain}).`
            : `No, ${subjDisp} does not ${predDisp}${objDisp} (deduced via ${ruleChain}).`;
        return {
          handled: true,
          status: 'DEDUCED',
          answer: negAnswer,
          arabicText: isArQ ? negAnswer : undefined,
          proofSteps: negHit.steps.map((s) => `${s.rule}: [${s.inputs.join(' ∧ ')}] ⇒ ${s.output}`),
          certificate: cert,
          proofHash: cert.digest,
          nextSituationState: baseSit,
        };
      }
    }

    // 5C. Unified Egglog E-Graph + s(CASP) Defeasible, Property-Inheritance & Numeric-Constraint Solver
    //     Handles: defeasible defaults & specificity exceptions (birds/penguins),
    //     multi-hop class property inheritance (IS_A + has_count from universalRules & unitRates),
    //     bilingual EN↔AR congruence closure, and physical/numeric attribute axioms (e.g., density).
    const projectedConceptualFacts: IRFactNode[] = [];
    const projectedIRRules: IRRuleNode[] = [];
    const projectedEquivs: Array<{ en: string; ar: string }> = [];

    for (const rel of Object.values(baseSit.conceptualRelations ?? {})) {
      if (rel.relationKind === 'IS_A' && rel.polarity === 'POSITIVE') {
        projectedConceptualFacts.push({
          kind: 'FACT',
          id: `CONCEPT-${rel.id}`,
          atoms: [
            {
              kind: 'IS_A',
              subject: { kind: 'CONST', key: rel.subjectKey, display: rel.subjectEn || rel.subjectAr },
              typeKey: rel.objectKey,
              typeDisplay: rel.objectEn || rel.objectAr,
              polarity: 'POSITIVE',
            },
          ],
          provenance: 'situation_conceptual_bridge',
          rawText: rel.clauseEn || rel.clauseAr,
          language: 'en',
          anaphora: [],
        });
        // Project plural class taxonomy assertions (e.g. "Penguins are birds") as a strict IS_A rule
        // ∀x: IS_A(x, penguin) ⇒ IS_A(x, bird) so defeasible inheritance & exceptions compose naturally!
        if (rel.subjectEn && rel.objectEn) {
          const subjLower = rel.subjectEn.trim().toLowerCase();
          const objLower = rel.objectEn.trim().toLowerCase();
          const normSubj = normalizeEnLemma(subjLower);
          const normObj = normalizeEnLemma(objLower);
          const looksPluralClass =
            (normSubj !== subjLower && subjLower.endsWith('s')) ||
            (normObj !== objLower && objLower.endsWith('s'));
          if (looksPluralClass && normSubj && normObj && normSubj !== normObj) {
            const xVar: IRTerm = { kind: 'VAR', name: 'x' };
            projectedIRRules.push({
              kind: 'RULE',
              id: `CONCEPT-TAX-${rel.id}`,
              modality: 'STRICT',
              forallVars: ['x'],
              premises: [
                {
                  kind: 'IS_A',
                  subject: xVar,
                  typeKey: normSubj,
                  typeDisplay: rel.subjectEn,
                  polarity: 'POSITIVE',
                },
              ],
              conclusion: {
                kind: 'IS_A',
                subject: xVar,
                typeKey: normObj,
                typeDisplay: rel.objectEn,
                polarity: 'POSITIVE',
              },
              rawText: rel.clauseEn || rel.premise,
              language: 'en',
            });
          }
        }
        if (rel.subjectEn) {
          const normSubjEn = normalizeEnLemma(rel.subjectEn);
          if (normSubjEn && normSubjEn !== rel.subjectKey) {
            projectedEquivs.push({ en: normSubjEn, ar: rel.subjectKey });
          }
        }
        if (rel.objectEn) {
          const normObjEn = normalizeEnLemma(rel.objectEn);
          if (normObjEn && normObjEn !== rel.objectKey) {
            projectedEquivs.push({ en: normObjEn, ar: rel.objectKey });
          }
        }
      } else if (rel.relationKind === 'ACTION' && rel.relationEn) {
        const predKey = normalizeEnLemma(rel.relationEn.trim().toLowerCase());
        const subjKey = rel.subjectEn ? normalizeEnLemma(rel.subjectEn) : rel.subjectKey;
        const args: IRTerm[] = [
          { kind: 'CONST', key: subjKey, display: rel.subjectEn || rel.subjectAr },
        ];
        if (rel.objectKey && rel.objectKey !== 'none' && (rel.objectEn || rel.objectAr)) {
          const objKey = rel.objectEn ? normalizeEnLemma(rel.objectEn) : rel.objectKey;
          args.push({ kind: 'CONST', key: objKey, display: rel.objectEn || rel.objectAr });
        }
        projectedConceptualFacts.push({
          kind: 'FACT',
          id: `CONCEPT-ACT-${rel.id}`,
          atoms: [
            {
              kind: 'PRED',
              predKey,
              predDisplay: rel.relationEn,
              args,
              polarity: rel.polarity,
              arabicRoot: null,
              grounded: true,
            },
          ],
          provenance: 'situation_conceptual_bridge',
          rawText: rel.clauseEn || rel.clauseAr,
          language: 'en',
          anaphora: [],
        });
      }
    }

    // Project verified Arabic FactStore IS_A / NOMINAL / PHRASE_NAT facts into the unified Egglog solver
    for (const vf of params.facts) {
      const isNominalIsA =
        vf.clauseType === 'IS_A' ||
        vf.clauseType === 'PHRASE' ||
        vf.verbRoot === 'NAT' ||
        vf.verbRoot === 'IS_A' ||
        vf.verbRoot === 'ك-و-ن';
      if (isNominalIsA && vf.polarity !== 'NEGATIVE' && vf.subject && vf.object) {
        const sKey = normalizeArabicNounKey(vf.subject);
        const oKey = normalizeArabicNounKey(vf.object);
        if (sKey && oKey) {
          projectedConceptualFacts.push({
            kind: 'FACT',
            id: `FACTSTORE-${vf.id}`,
            atoms: [
              {
                kind: 'IS_A',
                subject: { kind: 'CONST', key: sKey, display: vf.subject },
                typeKey: oKey,
                typeDisplay: vf.object,
                polarity: 'POSITIVE',
              },
            ],
            provenance: 'arabic_factstore_bridge',
            rawText: vf.sentence,
            language: 'ar',
            anaphora: [],
          });
        }
      }
    }

    // Project universal taxonomic rules (`Every square is a rectangle`, `كل مربع مستطيل`) into Egglog IS_A rules
    for (const uRule of baseSit.universalRules ?? []) {
      if (
        uRule.ruleKind === 'UNIVERSAL_ALL' &&
        uRule.antecedent.relationKind === 'IS_A' &&
        uRule.antecedent.polarity === 'POSITIVE' &&
        uRule.consequent.relationKind === 'IS_A' &&
        uRule.consequent.polarity === 'POSITIVE'
      ) {
        const subKey = uRule.antecedent.objectEn
          ? normalizeEnLemma(uRule.antecedent.objectEn)
          : normalizeArabicNounKey(uRule.antecedent.objectAr || uRule.antecedent.objectKey);
        const supKey = uRule.consequent.objectEn
          ? normalizeEnLemma(uRule.consequent.objectEn)
          : normalizeArabicNounKey(uRule.consequent.objectAr || uRule.consequent.objectKey);
        const xVar: IRTerm = { kind: 'VAR', name: 'x' };
        projectedIRRules.push({
          kind: 'RULE',
          id: `SIT-U-${uRule.id}`,
          modality: 'STRICT',
          forallVars: ['x'],
          premises: [
            {
              kind: 'IS_A',
              subject: xVar,
              typeKey: subKey,
              typeDisplay: uRule.antecedent.objectEn || uRule.antecedent.objectAr,
              polarity: 'POSITIVE',
            },
          ],
          conclusion: {
            kind: 'IS_A',
            subject: xVar,
            typeKey: supKey,
            typeDisplay: uRule.consequent.objectEn || uRule.consequent.objectAr,
            polarity: 'POSITIVE',
          },
          rawText: uRule.premise,
          language: uRule.antecedent.objectEn ? 'en' : 'ar',
        });
        if (uRule.antecedent.objectKey && uRule.antecedent.objectKey !== subKey) {
          projectedEquivs.push({ en: subKey, ar: uRule.antecedent.objectKey });
        }
        if (uRule.antecedent.objectAr) {
          const subAr = normalizeArabicNounKey(uRule.antecedent.objectAr);
          if (subAr && subAr !== subKey) projectedEquivs.push({ en: subKey, ar: subAr });
        }
        if (uRule.consequent.objectKey && uRule.consequent.objectKey !== supKey) {
          projectedEquivs.push({ en: supKey, ar: uRule.consequent.objectKey });
        }
        if (uRule.consequent.objectAr) {
          const supAr = normalizeArabicNounKey(uRule.consequent.objectAr);
          if (supAr && supAr !== supKey) projectedEquivs.push({ en: supKey, ar: supAr });
        }
      }
    }

    // Project unit-capacity / class-property count rules (`Every rectangle has 4 sides`) into Egglog has_count rules
    for (let urIdx = 0; urIdx < (baseSit.unitRates ?? []).length; urIdx++) {
      const ur = (baseSit.unitRates ?? [])[urIdx];
      const rawClass = ur.containerDisplay || ur.containerKey;
      const rawItem = ur.itemDisplay || ur.itemKey;
      const isArRate = rawClass.charCodeAt(0) >= 0x0600 && rawClass.charCodeAt(0) <= 0x06ff;
      const classKey = isArRate ? normalizeArabicNounKey(rawClass) : normalizeEnLemma(rawClass);
      const itemKey = isArRate ? normalizeArabicNounKey(rawItem) : normalizeEnLemma(rawItem);
      const xVar: IRTerm = { kind: 'VAR', name: 'x' };
      const numVal = Number(ur.perUnit);
      projectedIRRules.push({
        kind: 'RULE',
        id: `SIT-RATE-${urIdx + 1}`,
        modality: 'STRICT',
        forallVars: ['x'],
        premises: [
          {
            kind: 'IS_A',
            subject: xVar,
            typeKey: classKey,
            typeDisplay: ur.containerDisplay,
            polarity: 'POSITIVE',
          },
        ],
        conclusion: {
          kind: 'PRED',
          predKey: 'has_count',
          predDisplay: isArRate ? 'له' : 'has',
          args: [
            xVar,
            { kind: 'CONST', key: itemKey, display: ur.itemDisplay },
            {
              kind: 'CONST',
              key: ur.perUnit,
              display: ur.perUnit,
              ...(Number.isFinite(numVal) ? { numericValue: numVal } : {}),
            },
          ],
          polarity: 'POSITIVE',
          arabicRoot: null,
          grounded: true,
        },
        rawText: ur.premise,
        language: isArRate ? 'ar' : 'en',
      });
      if (ur.containerKey && ur.containerKey !== classKey) {
        projectedEquivs.push({ en: classKey, ar: ur.containerKey });
      }
      if (ur.itemKey && ur.itemKey !== itemKey) {
        projectedEquivs.push({ en: itemKey, ar: ur.itemKey });
      }
    }

    if (
      existingIRFacts.length > 0 ||
      existingIRAttrFacts.length > 0 ||
      existingIRRules.length > 0 ||
      projectedConceptualFacts.length > 0 ||
      projectedIRRules.length > 0
    ) {
      // Dynamic Dictionary E-Graph Bridging: automatically project verified EN↔AR lexicon
      // equivalences for active constant terms so rules taught in one language transfer
      // seamlessly to queries in the other language via Egglog congruence closure!
      const allFactsForSolver = [...existingIRFacts, ...projectedConceptualFacts];
      const allRulesForSolver = [...existingIRRules, ...projectedIRRules];
      const activeTerms = new Set<string>();
      const collectAtomTerms = (atom: IRAtom) => {
        if (atom.kind === 'IS_A') {
          if (atom.subject.kind === 'CONST') activeTerms.add(atom.subject.key);
          activeTerms.add(atom.typeKey);
        } else if (atom.kind === 'ATTR_COMP') {
          if (atom.lhs.kind === 'CONST' && atom.lhs.numericValue === undefined) activeTerms.add(atom.lhs.key);
          if (atom.rhs.kind === 'CONST' && atom.rhs.numericValue === undefined) activeTerms.add(atom.rhs.key);
        } else if (atom.kind === 'PRED') {
          if (atom.predKey !== 'has_count') activeTerms.add(atom.predKey);
          for (const a of atom.args) {
            if (a.kind === 'CONST' && a.numericValue === undefined) activeTerms.add(a.key);
          }
        }
      };
      collectAtomTerms(params.ir.goal);
      for (const f of allFactsForSolver) f.atoms.forEach(collectAtomTerms);
      for (const r of allRulesForSolver) {
        r.premises.forEach(collectAtomTerms);
        collectAtomTerms(r.conclusion);
      }

      const seenBridgePair = new Set<string>(projectedEquivs.map((e) => `${e.en}|${e.ar}`));
      for (const term of activeTerms) {
        if (!term || term.length < 2 || term.startsWith('?')) continue;
        const firstCode = term.charCodeAt(0);
        if (firstCode >= 48 && firstCode <= 57) continue;
        const isArTerm = firstCode >= 0x0600 && firstCode <= 0x06ff;
        const hit = runDictionaryLookup(term, params.corpus);
        if (!hit.found) continue;
        if (!isArTerm && hit.arabicVocalized) {
          const enKey = normalizeEnLemma(term);
          const arKey = normalizeArabicNounKey(hit.arabicVocalized);
          const pairKey = `${enKey}|${arKey}`;
          if (enKey && arKey && !seenBridgePair.has(pairKey)) {
            seenBridgePair.add(pairKey);
            projectedEquivs.push({ en: enKey, ar: arKey });
          }
        } else if (isArTerm && hit.englishMeanings.length > 0) {
          const arKey = normalizeArabicNounKey(term);
          for (const gloss of hit.englishMeanings.slice(0, 3)) {
            const cleanGloss = gloss.trim().toLowerCase();
            if (!cleanGloss || cleanGloss.includes(' ')) continue;
            const enKey = normalizeEnLemma(cleanGloss);
            const pairKey = `${enKey}|${arKey}`;
            if (enKey && arKey && !seenBridgePair.has(pairKey)) {
              seenBridgePair.add(pairKey);
              projectedEquivs.push({ en: enKey, ar: arKey });
            }
          }
        }
      }

      const defRes = solveDefeasibleGoal({
        goal: params.ir.goal,
        irFacts: allFactsForSolver,
        irAttrFacts: existingIRAttrFacts,
        irRules: allRulesForSolver,
        extraEquivalences: [...(baseSit.learnedEquivalences ?? []), ...projectedEquivs],
        queryKind: params.ir.queryKind,
        isCopula: params.ir.isCopula,
        language: params.ir.language,
      });

      if (defRes.status === 'PROVED_TRUE' || defRes.status === 'PROVED_FALSE') {
        const cert = await mintProofCertificate({
          kind: 'DEFEASIBLE_DEDUCTION',
          derivationSteps: [...defRes.steps],
          groundedReferences: [...defRes.refs],
        });
        const isAr = params.ir.language === 'ar';
        const answer = isAr ? defRes.explanationAr : defRes.explanationEn;
        return {
          handled: true,
          status: 'DEDUCED',
          answer,
          arabicText: isAr ? defRes.explanationAr : undefined,
          proofSteps: defRes.steps.map((s) => `${s.rule}: ${s.output}`),
          certificate: cert,
          proofHash: cert.digest,
          nextSituationState: baseSit,
        };
      }

      // If an active IR rule matched the goal predicate and pinpointed exact missing premises/attributes,
      // emit an honest HALT carrying the actionable abductive gaps (zero guessing, ready for /research gap).
      // Guard: never abductive-HALT a HOW_MANY query so inventory ledger queries fall through cleanly.
      const actionableGaps =
        params.ir.queryKind === 'HOW_MANY'
          ? []
          : (defRes.abductiveGaps ?? []).filter(
              (g) => g.kind === 'MISSING_NUMERIC_ATTR' || g.kind === 'MISSING_CLASS_MEMBERSHIP'
            );
      if (actionableGaps.length > 0) {
        const isAr = params.ir.language === 'ar';
        const gapLines = actionableGaps.map((g) => (isAr ? g.promptAr : g.promptEn));
        const answer = isAr
          ? `توقف الاستدلال (نقص مقدمة محددة): ${gapLines.join(' | ')} — شغّل /research gap للبحث الموثّق وإكمال البرهان.`
          : `HALT (INSUFFICIENT_EVIDENCE — Abductive Gap Identified): ${gapLines.join(' | ')} Run "/research gap" to self-research from structured Web SOT and re-prove.`;
        const haltHash = await sha256Hex(
          canonicalStringify({ halt: 'ABDUCTIVE_GAP', goal: formatIRAtom(params.ir.goal), gaps: actionableGaps })
        );
        return {
          handled: true,
          status: 'HALT',
          answer,
          arabicText: isAr ? answer : undefined,
          proofSteps: gapLines,
          proofHash: haltHash,
          nextSituationState: baseSit,
          abductiveGaps: actionableGaps,
        };
      }
    }

    // 5C. Exact Number-Theoretic Fallback ("Is 42 even?", "Is 15 odd?", "Is 97 prime?")
    //     Runs ONLY after KB/Horn/IR rules so rule-based deductions (e.g. GATE 2A) always win first!
    if (params.ir.goal.kind === 'PRED' || params.ir.goal.kind === 'IS_A') {
      const subjTerm =
        params.ir.goal.kind === 'IS_A' ? params.ir.goal.subject : params.ir.goal.args[0];
      const predRaw =
        params.ir.goal.kind === 'IS_A'
          ? params.ir.goal.typeKey.toLowerCase()
          : params.ir.goal.predKey.toLowerCase();
      if (subjTerm?.kind === 'CONST' && subjTerm.numericValue !== undefined && Number.isInteger(subjTerm.numericValue)) {
        const fnName =
          predRaw === 'even' || predRaw === 'زوجي'
            ? 'isEven'
            : predRaw === 'odd' || predRaw === 'فردي'
              ? 'isOdd'
              : predRaw === 'prime' || predRaw === 'أولي' || predRaw === 'اولي'
                ? 'isPrime'
                : null;
        if (fnName) {
          const progText = `${fnName}(${subjTerm.numericValue})`;
          const parsed = parseLambdaProgram(progText);
          if (parsed) {
            const evalRes = evaluateLambdaExpr(parsed, baseSit.learnedSkills ?? []);
            if (evalRes.ok) {
              const cert = await mintProofCertificate({
                kind: 'EXACT_MATH_EVAL',
                derivationSteps: [...evalRes.steps],
                groundedReferences: ['LAMBDA_LOGIC_CORE', `PROG:${evalRes.programText}`],
              });
              const isAr = params.ir.language === 'ar';
              const valDisplay = isAr ? evalRes.formattedAr : evalRes.formattedEn;
              const arRootForm = projectLambdaToArabicRootAlgebra(evalRes.programText);
              const answerEn = `${valDisplay}\n(Verified Lambda-Logic proof: \`${evalRes.programText}\` · ${evalRes.stepsUsed} exact step${evalRes.stepsUsed === 1 ? '' : 's'})`;
              const answerAr = `${valDisplay}\n(برهان الجبر الجذري الموثّق: ${wrapLtrIsolate(arRootForm)} · ${evalRes.stepsUsed} خطوة دقيقة)`;
              return {
                handled: true,
                status: 'DEDUCED',
                answer: isAr ? answerAr : answerEn,
                arabicText: isAr ? answerAr : undefined,
                proofSteps: [
                  `Program: ${evalRes.programText}`,
                  ...evalRes.steps.map((s) => `${s.rule}: ${s.inputs.join(', ')} ⇒ ${s.output}`),
                ],
                certificate: cert,
                proofHash: cert.digest,
                nextSituationState: baseSit,
                toolUsed: 'math_eval',
              };
            }
          }
        }
      }
    }

    // Perceived read-through: formal proof not found, but Craft
    // perception may already hold this property/class — unverified.
    if (params.perceivedAtoms?.length) {
      const perceived = perceivedQueryAnswer(params.perceivedAtoms, params.ir, baseSit);
      if (perceived) return perceived;
    }

    // Not proven in unified IR / E-Graph / Defeasible store — let downstream epistemic gate HALT cleanly
    return null;
  }

  return null;
}
