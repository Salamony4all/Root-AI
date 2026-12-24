import {
  evaluateComparator,
  formatAttrDisplay,
  formatComparatorSymbol,
  formatIRAtom,
  IRAtom,
  IRAttrFactNode,
  IRFactNode,
  IRRuleNode,
  IRTerm,
} from './canonicalIR';
import {
  DatalogPremisePattern,
  DatalogRuleSpec,
  DatalogTermPattern,
  EClassId,
  EgglogKernel,
  evaluateMathTheoryPredicate,
  seedCoreBilingualEquivalences,
} from './egraphDatalog';
import {
  saturateArabicMorphologyInEGraph,
  unifyArabicMorphOperatorsInEGraph,
} from './arabicAlgebraicCore';
import { ProofDerivationStep } from './proofCertificate';

/**
 * ============================================================================
 * GOAL-DIRECTED DEFEASIBLE & CONSTRAINT SOLVER (s(CASP)-STYLE) OVER EGGLOG
 * ============================================================================
 *
 * Combines:
 *   1. `EgglogKernel` congruence closure & multi-variable Datalog saturation
 *      for STRICT rules, taxonomy subsumption, cross-lingual equivalences, and
 *      numeric attribute constraints (e.g. density(X) < density(Y)).
 *   2. Non-monotonic DEFEASIBLE defaults (`modality: 'DEFEASIBLE'`) guarded by
 *      explicit negation-as-failure (`not ab(rule, X)`) and overruled by
 *      `EXCEPTION` rules or explicit negative facts (specificity override).
 *   3. Recursive `DefeasibleJustificationTree` extraction directly convertible
 *      into TCB `ProofDerivationStep[]` for cryptographic `ProofCertificate`s.
 *
 * Zero regexes, 100% deterministic, CPU-native, strict zero-hallucination:
 * ungrounded/unprovable goals always return `status: 'UNPROVED'`.
 */

export interface DefeasibleJustificationNode {
  readonly kind:
    | 'FACT'
    | 'STRICT_RULE'
    | 'DEFAULT_RULE'
    | 'EXCEPTION_OVERRIDE'
    | 'NAF_NO_EXCEPTION'
    | 'ARITH_CONSTRAINT'
    | 'EGRAPH_EQUIV';
  readonly ruleId: string;
  readonly statement: string;
  readonly children: readonly DefeasibleJustificationNode[];
}

export interface AbductiveGap {
  readonly kind:
    | 'MISSING_NUMERIC_ATTR'
    | 'MISSING_CLASS_MEMBERSHIP'
    | 'UNGROUNDED_PREDICATE_OR_LINK';
  readonly ruleId?: string;
  readonly entity?: string;
  readonly attr?: string;
  readonly expectedType?: string;
  readonly predicate?: string;
  readonly researchTerm: string;
  readonly researchAttrs: readonly string[];
  readonly promptEn: string;
  readonly promptAr: string;
}

export interface DefeasibleSolveResult {
  readonly status: 'PROVED_TRUE' | 'PROVED_FALSE' | 'UNPROVED';
  readonly modalityUsed?: 'STRICT' | 'DEFEASIBLE' | 'EXCEPTION';
  readonly justificationTree?: DefeasibleJustificationNode;
  readonly abductiveGaps?: readonly AbductiveGap[];
  readonly steps: readonly ProofDerivationStep[];
  readonly refs: readonly string[];
  readonly explanationEn: string;
  readonly explanationAr: string;
}

function termToPattern(t: IRTerm): DatalogTermPattern {
  return t.kind === 'VAR' ? { kind: 'VAR', name: t.name } : { kind: 'CONST', key: t.key };
}

function atomToPredAndArgs(atom: IRAtom): {
  pred: string;
  args: readonly IRTerm[];
  polarity: 'POSITIVE' | 'NEGATIVE';
} | null {
  if (atom.kind === 'IS_A') {
    return {
      pred: 'is_a',
      args: [
        atom.subject,
        { kind: 'CONST', key: atom.typeKey, display: atom.typeDisplay },
      ],
      polarity: atom.polarity,
    };
  }
  if (atom.kind === 'PRED') {
    return {
      pred: atom.predKey,
      args: atom.args,
      polarity: atom.polarity,
    };
  }
  return null;
}

function normalizePredKeyForEGraph(
  pred: string,
  kernel: EgglogKernel,
  predLabelMap?: Map<string, string>
): string {
  // Canonicalize predicate symbol modulo E-Graph equivalences (e.g. يطفو ≡ float, يطير ≡ fly)
  const pid = kernel.internConst(pred, pred);
  const key = `p_${kernel.find(pid)}`;
  kernel.registerPredSymbolName(key, pred);
  if (predLabelMap && !predLabelMap.has(key)) {
    predLabelMap.set(key, pred);
  }
  return key;
}

const CORE_EN_TO_AR_TRACE_LABELS: Readonly<Record<string, string>> = {
  penguin: 'بطريق',
  bird: 'طائر',
  mammal: 'ثديي',
  whale: 'حوت',
  ice: 'جليد',
  water: 'ماء',
  liquid: 'سائل',
  solid: 'صلب',
  fly: 'يطير',
  float: 'يطفو',
  sink: 'يغوص',
  swim: 'يسبح',
  square: 'مربع',
  rectangle: 'مستطيل',
  triangle: 'مثلث',
  side: 'ضلع',
  angle: 'زاوية',
  metal: 'معدن',
  copper: 'نحاس',
  reptile: 'زاحف',
};

function isArabicString(s: string): boolean {
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 0x0600 && c <= 0x06ff) return true;
  }
  return false;
}

function humanizeStepOutput(
  output: string,
  predLabelMap: ReadonlyMap<string, string>,
  preferArabic = false,
  arOverrides?: ReadonlyMap<string, string>
): string {
  let out = output;
  for (const [internalKey, humanLabel] of predLabelMap.entries()) {
    if (out.includes(`${internalKey}(`)) {
      out = out.split(`${internalKey}(`).join(`${humanLabel}(`);
    }
  }
  if (preferArabic) {
    const replacements = new Map<string, string>(Object.entries(CORE_EN_TO_AR_TRACE_LABELS));
    if (arOverrides) {
      for (const [k, v] of arOverrides.entries()) {
        replacements.set(k, v);
      }
    }
    for (const [enTok, arTok] of replacements.entries()) {
      // Replace English token inside argument slots: `(penguin`, `, penguin`, `penguin)`
      out = out
        .split(`(${enTok},`)
        .join(`(${arTok},`)
        .split(`(${enTok})`)
        .join(`(${arTok})`)
        .split(`, ${enTok})`)
        .join(`, ${arTok})`)
        .split(`, ${enTok},`)
        .join(`, ${arTok},`);
    }
  }
  return out;
}

function compileIRRuleToDatalog(
  rule: IRRuleNode,
  ruleId: string,
  kernel: EgglogKernel,
  predLabelMap: Map<string, string>
): DatalogRuleSpec | null {
  const conclPA = atomToPredAndArgs(rule.conclusion);
  if (!conclPA) return null;

  const premises: DatalogPremisePattern[] = [];
  for (const p of rule.premises) {
    if (p.kind === 'COMP') {
      premises.push({
        kind: 'NUM_COMP',
        op: p.op,
        lhs: termToPattern(p.lhs),
        rhs: p.rhs,
      });
    } else {
      const pa = atomToPredAndArgs(p);
      if (!pa) return null;
      premises.push({
        kind: 'REL',
        pred: pa.pred === 'is_a' ? 'is_a' : normalizePredKeyForEGraph(pa.pred, kernel, predLabelMap),
        args: pa.args.map(termToPattern),
        polarity: pa.polarity,
      });
    }
  }

  for (const ac of rule.attrConstraints ?? []) {
    premises.push({
      kind: 'ATTR_COMP',
      attr: ac.attr,
      op: ac.op,
      lhs: termToPattern(ac.lhs),
      rhs: termToPattern(ac.rhs),
    });
  }

  return {
    id: ruleId,
    vars: [...rule.forallVars],
    premises,
    conclusion: {
      pred: conclPA.pred === 'is_a' ? 'is_a' : normalizePredKeyForEGraph(conclPA.pred, kernel, predLabelMap),
      args: conclPA.args.map(termToPattern),
      polarity: conclPA.polarity,
    },
    description: rule.rawText,
  };
}

function normalizeArabicEquivKey(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  let out = '';
  for (let i = 0; i < trimmed.length; i++) {
    const c = trimmed.charCodeAt(i);
    // Strip Arabic diacritics (0x064B..0x065F, 0x0670, 0x0640 tatweel)
    if ((c >= 0x064b && c <= 0x065f) || c === 0x0670 || c === 0x0640) continue;
    const ch = trimmed[i];
    if (ch === 'أ' || ch === 'إ' || ch === 'آ') out += 'ا';
    else if (ch === 'ة') out += 'ه';
    else if (ch === 'ى') out += 'ي';
    else out += ch;
  }
  if (out.startsWith('ال') && out.length > 3) {
    out = out.slice(2);
  }
  return out;
}

function internTerm(t: IRTerm, kernel: EgglogKernel): EClassId {
  if (t.kind === 'CONST') {
    const id = kernel.internConst(t.key, t.display);
    if (isArabicString(t.key)) {
      const norm = normalizeArabicEquivKey(t.key);
      if (norm && norm !== t.key) {
        const normId = kernel.internConst(norm, t.display);
        kernel.union(id, normId, 'ARABIC_ORTHOGRAPHY_EQUIV', `${t.key} ≡ ${norm}`);
      }
    }
    return id;
  }
  return kernel.internConst(t.name, t.name);
}

/**
 * Solves a ground `IRAtom` query against the unified E-Graph + Datalog + Defeasible
 * knowledge base using goal-directed `s(CASP)`-style justification semantics.
 */
export function solveDefeasibleGoal(params: {
  goal: IRAtom;
  irFacts: readonly IRFactNode[];
  irAttrFacts: readonly IRAttrFactNode[];
  irRules: readonly IRRuleNode[];
  extraEquivalences?: readonly { en: string; ar: string; qid?: string }[];
  queryKind?: 'YES_NO' | 'WHY' | 'HOW_MANY';
  isCopula?: boolean;
  language?: 'ar' | 'en' | 'mixed';
}): DefeasibleSolveResult {
  const isAttrCompGoal = params.goal.kind === 'ATTR_COMP';
  const goalPA = isAttrCompGoal ? null : atomToPredAndArgs(params.goal);
  if (!isAttrCompGoal && !goalPA) {
    return { status: 'UNPROVED', steps: [], refs: [], explanationEn: '', explanationAr: '' };
  }

  // 1. Build unified EgglogKernel & seed verified bilingual equivalences + learned Wikidata links
  const kernel = new EgglogKernel();
  const predLabelMap = new Map<string, string>();
  const arOverrides = new Map<string, string>();
  const preferArTrace = params.language === 'ar';
  seedCoreBilingualEquivalences(kernel);
  for (const eq of params.extraEquivalences ?? []) {
    const enKey = eq.en.trim().toLowerCase();
    const arRaw = eq.ar.trim();
    if (!enKey || !arRaw) continue;
    const enId = kernel.internConst(enKey, eq.en);
    const arId = kernel.internConst(arRaw, arRaw);
    if (isArabicString(arRaw) && !isArabicString(enKey)) {
      arOverrides.set(enKey, arRaw);
    }
    const ruleTag = eq.qid ? `WIKIDATA_SOT(${eq.qid})` : 'LEARNED_BILINGUAL_EQUIV';
    kernel.union(enId, arId, ruleTag, `${enKey} ≡ ${arRaw}`);
    if (isArabicString(arRaw)) {
      const normAr = normalizeArabicEquivKey(arRaw);
      if (normAr && normAr !== arRaw) {
        const normArId = kernel.internConst(normAr, arRaw);
        kernel.union(enId, normArId, ruleTag, `${enKey} ≡ ${normAr}`);
      }
      if (normAr && !arRaw.startsWith('ال')) {
        const defAr = `ال${normAr}`;
        const defArId = kernel.internConst(defAr, defAr);
        kernel.union(enId, defArId, ruleTag, `${enKey} ≡ ${defAr}`);
      }
    }
  }
  kernel.rebuild();

  // 1B. Unified Arabic Morpho-Algebraic Operator Unification:
  //     Decomposes Arabic verbal/participial predicates via FST (`morph:<root>:<form>:<slot>`)
  //     and unifies vocalized, bare, and feminine agreement surfaces into canonical E-classes
  //     BEFORE ground facts and Datalog rules are interned.
  unifyArabicMorphOperatorsInEGraph({
    kernel,
    irFacts: params.irFacts,
    irRules: params.irRules,
    goal: params.goal,
    predLabelMap,
  });

  // 2. Load ground attribute facts (e.g., density(ice) = 0.917 g/cm³)
  for (let i = 0; i < params.irAttrFacts.length; i++) {
    const af = params.irAttrFacts[i];
    const afId = af.id ?? `IRAF-${i + 1}`;
    const entId = internTerm(af.entity, kernel);
    kernel.setNumericAttribute(af.attr, entId, af.value, af.unit, afId, af.rawText);
  }

  // 3. Load ground relational facts into E-Graph Datalog store
  for (let i = 0; i < params.irFacts.length; i++) {
    const f = params.irFacts[i];
    const fid = f.id ?? `IRF-${i + 1}`;
    for (const atom of f.atoms) {
      const pa = atomToPredAndArgs(atom);
      if (!pa) continue;
      const predKey =
        pa.pred === 'is_a' ? 'is_a' : normalizePredKeyForEGraph(pa.pred, kernel, predLabelMap);
      const argIds = pa.args.map((a) => internTerm(a, kernel));
      kernel.assertFact({
        pred: predKey,
        args: argIds,
        polarity: pa.polarity,
        rule: 'ASSERTED_FACT',
        inputs: [f.rawText],
        refs: [fid],
      });
    }
  }

  // 3A. Universal Classical Arabic Morphological Algebra Saturation (Laws M1–M5):
  //     Fires one-way FST-verified causative, reflexive, ditransitive, mediative,
  //     participle, and reciprocal entailments directly into EgglogKernel so they
  //     compose seamlessly with Datalog rules and defeasible defaults!
  saturateArabicMorphologyInEGraph({
    kernel,
    irFacts: params.irFacts,
    internTermFn: (key, display) => internTerm({ kind: 'CONST', key, display }, kernel),
    predLabelMap,
  });

  // 3B. Reflexive Generic Class Skolemization:
  //     When querying a class type itself (e.g., "هل يطير البطريق؟", "Do wrecks move?",
  //     "How many sides does a square have?") where that entity appears as a class type
  //     in committed IS_A rules, introduce a canonical class-member witness `is_a(C, C)`.
  const knownRuleTypes = new Set<EClassId>();
  for (const r of params.irRules) {
    for (const p of r.premises) {
      if (p.kind === 'IS_A') {
        knownRuleTypes.add(kernel.find(kernel.internConst(p.typeKey, p.typeDisplay)));
      }
    }
    if (r.conclusion.kind === 'IS_A') {
      knownRuleTypes.add(kernel.find(kernel.internConst(r.conclusion.typeKey, r.conclusion.typeDisplay)));
    }
  }
  const goalSubjTerm =
    params.goal.kind === 'ATTR_COMP'
      ? params.goal.lhs
      : goalPA?.args[0];
  if (goalSubjTerm && goalSubjTerm.kind === 'CONST') {
    const subjId = internTerm(goalSubjTerm, kernel);
    if (goalSubjTerm.numericValue !== undefined) {
      kernel.registerNumericConstant(subjId, goalSubjTerm.numericValue);
    }
    if (knownRuleTypes.has(kernel.find(subjId))) {
      kernel.assertFact({
        pred: 'is_a',
        args: [subjId, subjId],
        polarity: 'POSITIVE',
        rule: 'CLASS_SKOLEMIZATION',
        inputs: [`Generic class query over "${goalSubjTerm.display}"`],
        refs: [`CLASS_WITNESS:${goalSubjTerm.key}`],
      });
    }
  }
  if (!isAttrCompGoal && goalPA) {
    for (const arg of goalPA.args) {
      if (arg.kind === 'CONST') {
        const aid = internTerm(arg, kernel);
        if (arg.numericValue !== undefined) {
          kernel.registerNumericConstant(aid, arg.numericValue);
        }
      }
    }
  }

  // 4. Separate STRICT, EXCEPTION, and DEFEASIBLE rules
  const strictSpecs: DatalogRuleSpec[] = [];
  const exceptionSpecs: DatalogRuleSpec[] = [];
  const defeasibleRules: Array<{ rule: IRRuleNode; id: string; spec: DatalogRuleSpec }> = [];

  for (let i = 0; i < params.irRules.length; i++) {
    const r = params.irRules[i];
    const rid = r.id ?? `IRR-${i + 1}`;
    const spec = compileIRRuleToDatalog(r, rid, kernel, predLabelMap);
    if (!spec) continue;
    const mod = r.modality ?? 'STRICT';
    if (mod === 'STRICT') {
      strictSpecs.push(spec);
    } else if (mod === 'EXCEPTION') {
      exceptionSpecs.push(spec);
    } else {
      defeasibleRules.push({ rule: r, id: rid, spec });
    }
  }

  // 5. Saturate STRICT + EXCEPTION rules in the E-Graph Datalog kernel
  //    (Exceptions derive explicit NEGATIVE facts that automatically override defaults!)
  kernel.saturate([...strictSpecs, ...exceptionSpecs], [], 8);

  // 5A-ATTR: Direct Numeric Attribute Comparison & Modus Tollens Contrapositive Goal Solving
  //          (e.g. "Does iron have density less than 1?" given "If density < 1 -> floats" & "Iron does not float")
  if (params.goal.kind === 'ATTR_COMP') {
    const attrGoal = params.goal;
    const lhsId = internTerm(attrGoal.lhs, kernel);
    const lhsDisp = attrGoal.lhs.kind === 'CONST' ? attrGoal.lhs.display : attrGoal.lhs.name;
    const rhsDisp = attrGoal.rhs.kind === 'CONST' ? attrGoal.rhs.display : attrGoal.rhs.name;
    const rhsNum =
      attrGoal.rhs.kind === 'CONST'
        ? (attrGoal.rhs.numericValue ?? Number(attrGoal.rhs.key))
        : NaN;
    const opSym = formatComparatorSymbol(attrGoal.op);

    const arAttrDisp = formatAttrDisplay(attrGoal.attr, 'ar');
    // 5A-1. Direct numeric attribute lookup
    const lhsAttrVal = kernel.getNumericAttribute(attrGoal.attr, lhsId);
    if (lhsAttrVal && Number.isFinite(rhsNum)) {
      const holds = evaluateComparator(attrGoal.op, lhsAttrVal.value, rhsNum);
      const compOut = `${attrGoal.attr}(${lhsDisp})=${lhsAttrVal.value} ${opSym} ${rhsDisp}`;
      const compOutAr = `${arAttrDisp}(${lhsDisp})=${lhsAttrVal.value} ${opSym} ${rhsDisp}`;
      const step: ProofDerivationStep = {
        stepId: `attr-direct-${attrGoal.attr}-${lhsDisp}`,
        rule: `NUMERIC_ATTR_COMPARE(${attrGoal.attr})`,
        inputs: [lhsAttrVal.raw, rhsDisp],
        output: holds ? compOut : `¬(${compOut})`,
      };
      return {
        status: holds ? 'PROVED_TRUE' : 'PROVED_FALSE',
        modalityUsed: 'STRICT',
        steps: [step],
        refs: [lhsAttrVal.ref, `ATTR_COMPARE:${attrGoal.attr}`],
        explanationEn: holds
          ? `Yes, ${lhsDisp} has ${attrGoal.attr} ${opSym} ${rhsDisp} (${compOut}).`
          : `No, ${lhsDisp} does not have ${attrGoal.attr} ${opSym} ${rhsDisp} (${attrGoal.attr}(${lhsDisp}) = ${lhsAttrVal.value}).`,
        explanationAr: holds
          ? `نَعَمْ، ${lhsDisp} له ${arAttrDisp} ${opSym} ${rhsDisp} (${compOutAr}).`
          : `لا، ${lhsDisp} ليس له ${arAttrDisp} ${opSym} ${rhsDisp} (${arAttrDisp}(${lhsDisp}) = ${lhsAttrVal.value}).`,
      };
    }

    // 5A-2. Modus Tollens (Contrapositive Proof):
    //       If STRICT rule R says `attr(?x) op rhs ⇒ Q(?x, ...)` and `¬Q(lhs, ...)` is proved,
    //       then by Modus Tollens deduce `¬(attr(lhs) op rhs)`!
    for (let i = 0; i < params.irRules.length; i++) {
      const r = params.irRules[i];
      if ((r.modality ?? 'STRICT') !== 'STRICT') continue;
      if (r.premises.length > 0) continue;
      if (!r.attrConstraints || r.attrConstraints.length !== 1) continue;
      const ac = r.attrConstraints[0];
      if (ac.attr !== attrGoal.attr || ac.op !== attrGoal.op) continue;
      if (ac.lhs.kind !== 'VAR' || ac.rhs.kind !== 'CONST') continue;
      const acRhsNum = ac.rhs.numericValue ?? Number(ac.rhs.key);
      if (!Number.isFinite(rhsNum) || acRhsNum !== rhsNum) continue;

      const conclPA = atomToPredAndArgs(r.conclusion);
      if (!conclPA) continue;
      const varName = ac.lhs.name;
      const subArgs: EClassId[] = [];
      let allSubOk = true;
      for (const a of conclPA.args) {
        if (a.kind === 'VAR') {
          if (a.name === varName) {
            subArgs.push(lhsId);
          } else {
            allSubOk = false;
            break;
          }
        } else {
          subArgs.push(internTerm(a, kernel));
        }
      }
      if (!allSubOk) continue;
      const conclPredKey =
        conclPA.pred === 'is_a' ? 'is_a' : normalizePredKeyForEGraph(conclPA.pred, kernel, predLabelMap);
      const oppConclPol: 'POSITIVE' | 'NEGATIVE' =
        conclPA.polarity === 'POSITIVE' ? 'NEGATIVE' : 'POSITIVE';
      const contrapositiveHit = kernel.queryFact(conclPredKey, subArgs, oppConclPol);
      if (contrapositiveHit.found && contrapositiveHit.fact) {
        const rid = r.id ?? `IRR-${i + 1}`;
        const cleanSteps = contrapositiveHit.steps.map((s) => ({
          ...s,
          output: humanizeStepOutput(s.output, predLabelMap, preferArTrace, arOverrides),
        }));
        const mtStep: ProofDerivationStep = {
          stepId: `modus-tollens-${rid}-${lhsDisp}`,
          rule: `MODUS_TOLLENS(${rid})`,
          inputs: [
            `${rid}: ${attrGoal.attr}(${varName}) ${opSym} ${rhsDisp} ⇒ ${formatIRAtom(r.conclusion)}`,
            cleanSteps[cleanSteps.length - 1]?.output ?? `¬${formatIRAtom(r.conclusion)}`,
          ],
          output: `¬(${attrGoal.attr}(${lhsDisp}) ${opSym} ${rhsDisp})`,
        };
        const allSteps = [...cleanSteps, mtStep];
        return {
          status: 'PROVED_FALSE',
          modalityUsed: 'STRICT',
          steps: allSteps,
          refs: Array.from(new Set([rid, ...contrapositiveHit.refs, 'AXIOM:MODUS_TOLLENS'])),
          explanationEn: `No, ${lhsDisp} does not have ${attrGoal.attr} ${opSym} ${rhsDisp} — deduced by Modus Tollens (${rid}) from ${cleanSteps[cleanSteps.length - 1]?.output ?? 'negated consequent'}.`,
          explanationAr: `لا، ${lhsDisp} ليس له ${arAttrDisp} ${opSym} ${rhsDisp} — ثبت بنقض التالي (${rid}).`,
        };
      }
    }

    return {
      status: 'UNPROVED',
      abductiveGaps: [
        {
          kind: 'MISSING_NUMERIC_ATTR',
          entity: attrGoal.lhs.kind === 'CONST' ? attrGoal.lhs.key : lhsDisp,
          attr: attrGoal.attr,
          researchTerm: attrGoal.lhs.kind === 'CONST' ? attrGoal.lhs.key : lhsDisp,
          researchAttrs: [attrGoal.attr],
          promptEn: `Missing numeric attribute ${attrGoal.attr}(${lhsDisp}) needed to evaluate ${attrGoal.attr}(${lhsDisp}) ${opSym} ${rhsDisp}. You can assert it or run /research ${lhsDisp}.`,
          promptAr: `ينقصنا المقدار العددي ${arAttrDisp}(${lhsDisp}) لتقييم ${arAttrDisp}(${lhsDisp}) ${opSym} ${rhsDisp}.`,
        },
      ],
      steps: [],
      refs: [],
      explanationEn: '',
      explanationAr: '',
    };
  }

  if (!goalPA) {
    return { status: 'UNPROVED', steps: [], refs: [], explanationEn: '', explanationAr: '' };
  }

  const goalPredKey =
    goalPA.pred === 'is_a' ? 'is_a' : normalizePredKeyForEGraph(goalPA.pred, kernel, predLabelMap);
  const goalArgIds = goalPA.args.map((a) => internTerm(a, kernel));
  const targetPol = goalPA.polarity;
  const oppPol: 'POSITIVE' | 'NEGATIVE' = targetPol === 'POSITIVE' ? 'NEGATIVE' : 'POSITIVE';

  // Helper to format subject/predicate cleanly
  const subjDisp = goalPA.args[0]?.kind === 'CONST' ? goalPA.args[0].display : '';
  const objDisp = goalPA.args[1]?.kind === 'CONST' ? goalPA.args[1].display : '';
  const predDisp = goalPA.pred === 'is_a' ? objDisp : goalPA.pred;

  // 5B. Special HOW_MANY inherited property-count query:
  //     goal = PRED('has_count', [entity, propertyName]) -> match derived `has_count(entity, propertyName, N)`!
  if (params.queryKind === 'HOW_MANY' && goalPA.pred === 'has_count' && goalArgIds.length === 2) {
    const countFacts = kernel.getFacts(goalPredKey);
    const canonEnt = kernel.find(goalArgIds[0]);
    const canonProp = kernel.find(goalArgIds[1]);
    const matched = countFacts.find(
      (f) =>
        f.polarity === 'POSITIVE' &&
        f.args.length === 3 &&
        kernel.find(f.args[0]) === canonEnt &&
        kernel.find(f.args[1]) === canonProp
    );
    if (matched) {
      const countLabel = kernel.getLabel(matched.rawArgs[2] ?? matched.args[2]);
      const rawSteps: ProofDerivationStep[] = [
        ...matched.parentSteps,
        {
          stepId: `count-${matched.id}`,
          rule: matched.rule,
          inputs: matched.inputs,
          output: `has_count(${subjDisp}, ${objDisp}, ${countLabel})`,
        },
      ];
      const cleanSteps = rawSteps.map((s) => ({
        ...s,
        output: humanizeStepOutput(s.output, predLabelMap, preferArTrace, arOverrides),
      }));
      const explanationEn = `A ${subjDisp} has ${countLabel} ${objDisp} (deduced via ${matched.rule}).`;
      const explanationAr = `لـ ${subjDisp} عدد ${countLabel} من ${objDisp} (ثبت بالاستدلال عبر ${matched.rule}).`;
      return {
        status: 'PROVED_TRUE',
        modalityUsed: 'STRICT',
        steps: cleanSteps,
        refs: Array.from(new Set([...matched.refs, matched.id])),
        explanationEn,
        explanationAr,
      };
    }
  }

  const formatArSummary = (stepsList: readonly ProofDerivationStep[], limit = 3): string => {
    const filtered = stepsList.filter((s) => !s.output.includes('≡'));
    const chosen = (filtered.length > 0 ? filtered : stepsList).slice(0, limit);
    return chosen.map((s) => s.output).join('؛ ');
  };

  // 6. Check EXCEPTION / Explicit Negative Override FIRST (Defeasible Specificity Priority)
  const negHit = kernel.queryFact(goalPredKey, goalArgIds, oppPol);
  if (negHit.found && negHit.fact) {
    const cleanSteps = negHit.steps.map((s) => ({
      ...s,
      output: humanizeStepOutput(s.output, predLabelMap, preferArTrace, arOverrides),
    }));
    const isExc = negHit.fact.refs.some((r) =>
      params.irRules.some((ir, idx) => (ir.id ?? `IRR-${idx + 1}`) === r && ir.modality === 'EXCEPTION')
    );
    const tree: DefeasibleJustificationNode = {
      kind: isExc ? 'EXCEPTION_OVERRIDE' : 'STRICT_RULE',
      ruleId: negHit.fact.rule,
      statement: `¬${formatIRAtom(params.goal)}`,
      children: cleanSteps.map((s) => ({
        kind: s.rule.startsWith('NUMERIC_ATTR_COMPARE')
          ? 'ARITH_CONSTRAINT'
          : s.rule.startsWith('BILINGUAL') || s.rule.startsWith('CONGRUENCE')
            ? 'EGRAPH_EQUIV'
            : 'FACT',
        ruleId: s.rule,
        statement: s.output,
        children: [],
      })),
    };
    const reasonSummary = cleanSteps.map((s) => s.output).slice(0, 3).join('; ');
    const reasonSummaryAr = formatArSummary(cleanSteps, 3);
    const enArtNeg = predDisp.length > 0 && 'aeiou'.includes(predDisp[0].toLowerCase()) ? 'an' : 'a';
    const enNegClause =
      goalPA.pred === 'is_a'
        ? `${subjDisp} is not ${enArtNeg} ${predDisp}`
        : params.isCopula
          ? objDisp
            ? `${subjDisp} is not ${enArtNeg} ${predDisp} of ${objDisp}`
            : `${subjDisp} is not ${predDisp}`
          : `${subjDisp} does not ${predDisp}${objDisp ? ` ${objDisp}` : ''}`;
    const explanationEn =
      targetPol === 'POSITIVE'
        ? `No, ${enNegClause} — ${isExc ? 'defeasible exception override' : 'strict proof'}: ${reasonSummary}.`
        : `Yes, ${enNegClause} — ${reasonSummary}.`;
    const explanationAr =
      targetPol === 'POSITIVE'
        ? `لا، ${subjDisp} لا ${predDisp}${objDisp && goalPA.pred !== 'is_a' ? ` ${objDisp}` : ''} — ثبت الاستثناء المنطقي: ${reasonSummaryAr}.`
        : `نَعَمْ، ${subjDisp} لا ${predDisp}${objDisp && goalPA.pred !== 'is_a' ? ` ${objDisp}` : ''} — ${reasonSummaryAr}.`;

    return {
      status: targetPol === 'POSITIVE' ? 'PROVED_FALSE' : 'PROVED_TRUE',
      modalityUsed: isExc ? 'EXCEPTION' : 'STRICT',
      justificationTree: tree,
      steps: cleanSteps,
      refs: negHit.refs,
      explanationEn,
      explanationAr,
    };
  }

  // 7. Check STRICT Positive Proof in the saturated E-Graph Datalog kernel
  const posHit = kernel.queryFact(goalPredKey, goalArgIds, targetPol);
  if (posHit.found && posHit.fact) {
    const cleanSteps = posHit.steps.map((s) => ({
      ...s,
      output: humanizeStepOutput(s.output, predLabelMap, preferArTrace, arOverrides),
    }));
    const tree: DefeasibleJustificationNode = {
      kind: 'STRICT_RULE',
      ruleId: posHit.fact.rule,
      statement: formatIRAtom(params.goal),
      children: cleanSteps.map((s) => ({
        kind: s.rule.startsWith('NUMERIC_ATTR_COMPARE')
          ? 'ARITH_CONSTRAINT'
          : s.rule.startsWith('BILINGUAL') || s.rule.startsWith('CONGRUENCE')
            ? 'EGRAPH_EQUIV'
            : 'FACT',
        ruleId: s.rule,
        statement: s.output,
        children: [],
      })),
    };
    const reasonSummary = cleanSteps.map((s) => s.output).slice(0, 4).join('; ');
    const reasonSummaryAr = formatArSummary(cleanSteps, 4);
    const isWhy = params.queryKind === 'WHY';
    const enArt = predDisp.length > 0 && 'aeiou'.includes(predDisp[0].toLowerCase()) ? 'an' : 'a';
    const enPosClause =
      goalPA.pred === 'is_a'
        ? `${subjDisp} is ${enArt} ${predDisp}`
        : params.isCopula
          ? objDisp
            ? `${subjDisp} is ${enArt} ${predDisp} of ${objDisp}`
            : `${subjDisp} is ${predDisp}`
          : `${subjDisp} ${predDisp}${objDisp ? ` ${objDisp}` : ''}`;
    const explanationEn = isWhy
      ? `Because ${reasonSummary} (strict proof via ${posHit.fact.rule}).`
      : `Yes, ${enPosClause} — deduced via ${posHit.fact.rule} (${reasonSummary}).`;
    const explanationAr = isWhy
      ? `لأنّ ${reasonSummaryAr} (برهان منطقي عبر ${posHit.fact.rule}).`
      : `نَعَمْ، ${subjDisp} ${predDisp}${objDisp && goalPA.pred !== 'is_a' ? ` ${objDisp}` : ''} — ثبت بالاستدلال عبر ${posHit.fact.rule} (${reasonSummaryAr}).`;

    return {
      status: 'PROVED_TRUE',
      modalityUsed: 'STRICT',
      justificationTree: tree,
      steps: cleanSteps,
      refs: posHit.refs,
      explanationEn,
      explanationAr,
    };
  }

  // 8. Goal-Directed DEFEASIBLE Default Evaluation with Negation-As-Failure (not ab(rule, x))
  //    Try applying defeasible rules on a non-destructive saturation pass; since Step 6 already
  //    verified no exception or negative fact defeats `goal`, any derived default conclusion holds
  //    under s(CASP) negation-as-failure!
  if (defeasibleRules.length > 0) {
    kernel.saturate(
      defeasibleRules.map((d) => d.spec),
      [],
      4
    );
    const defHit = kernel.queryFact(goalPredKey, goalArgIds, targetPol);
    if (defHit.found && defHit.fact) {
      const cleanDefSteps = defHit.steps.map((s) => ({
        ...s,
        output: humanizeStepOutput(s.output, predLabelMap, preferArTrace, arOverrides),
      }));
      const nafStep: ProofDerivationStep = {
        stepId: `naf-no-exception-${defHit.fact.id}`,
        rule: 'SCASP_NAF(not_abnormal)',
        inputs: [formatIRAtom(params.goal)],
        output: `No contradicting exception proved for ¬${formatIRAtom(params.goal)}`,
      };
      const allSteps = [...cleanDefSteps, nafStep];
      const allRefs = Array.from(new Set([...defHit.refs, 'SCASP_NAF_CLEAR']));

      const tree: DefeasibleJustificationNode = {
        kind: 'DEFAULT_RULE',
        ruleId: defHit.fact.rule,
        statement: formatIRAtom(params.goal),
        children: [
          ...cleanDefSteps.map((s) => ({
            kind: 'FACT' as const,
            ruleId: s.rule,
            statement: s.output,
            children: [],
          })),
          {
            kind: 'NAF_NO_EXCEPTION',
            ruleId: 'SCASP_NAF(not_abnormal)',
            statement: nafStep.output,
            children: [],
          },
        ],
      };

      const reasonSummary = cleanDefSteps.map((s) => s.output).slice(0, 3).join('; ');
      const enArtDef = predDisp.length > 0 && 'aeiou'.includes(predDisp[0].toLowerCase()) ? 'an' : 'a';
      const enDefClause =
        goalPA.pred === 'is_a'
          ? `${subjDisp} is ${enArtDef} ${predDisp}`
          : params.isCopula
            ? objDisp
              ? `${subjDisp} is ${enArtDef} ${predDisp} of ${objDisp}`
              : `${subjDisp} is ${predDisp}`
            : `${subjDisp} ${predDisp}${objDisp ? ` ${objDisp}` : ''}`;
      const explanationEn = `Yes, ${enDefClause} (defeasible default via ${defHit.fact.rule}; no exception applies — ${reasonSummary}).`;
      const explanationAr = `نَعَمْ، ${subjDisp} ${predDisp}${objDisp && goalPA.pred !== 'is_a' ? ` ${objDisp}` : ''} (قاعدة افتراضية قابلة للاستثناء عبر ${defHit.fact.rule} دون وجود مانع).`;

      return {
        status: 'PROVED_TRUE',
        modalityUsed: 'DEFEASIBLE',
        justificationTree: tree,
        steps: allSteps,
        refs: allRefs,
        explanationEn,
        explanationAr,
      };
    }
  }

  // 8B. General Unary Modus Tollens (Contrapositive Inference for STRICT single-premise rules):
  //     If STRICT rule R says `∀x: P(x) ⇒ Q(x)` and `¬Q(a)` is proved, deduce `¬P(a)`!
  if (goalPA && targetPol === 'POSITIVE') {
    for (let i = 0; i < params.irRules.length; i++) {
      const r = params.irRules[i];
      if ((r.modality ?? 'STRICT') !== 'STRICT') continue;
      if (r.premises.length !== 1 || (r.attrConstraints && r.attrConstraints.length > 0)) continue;
      const premPA = atomToPredAndArgs(r.premises[0]);
      const conclPA = atomToPredAndArgs(r.conclusion);
      if (!premPA || !conclPA) continue;
      if (premPA.polarity !== 'POSITIVE' || premPA.args.length !== goalPA.args.length) continue;

      const premPredKey =
        premPA.pred === 'is_a' ? 'is_a' : normalizePredKeyForEGraph(premPA.pred, kernel, predLabelMap);
      if (premPredKey !== goalPredKey) continue;

      const varBind = new Map<string, EClassId>();
      let matchedPrem = true;
      for (let a = 0; a < premPA.args.length; a++) {
        const pat = premPA.args[a];
        const gId = goalArgIds[a];
        if (pat.kind === 'VAR') {
          const prev = varBind.get(pat.name);
          if (prev !== undefined && !kernel.areEquivalent(prev, gId)) {
            matchedPrem = false;
            break;
          }
          varBind.set(pat.name, gId);
        } else {
          const cId = internTerm(pat, kernel);
          if (!kernel.areEquivalent(cId, gId)) {
            matchedPrem = false;
            break;
          }
        }
      }
      if (!matchedPrem) continue;

      const conclArgs: EClassId[] = [];
      let allBound = true;
      for (const a of conclPA.args) {
        if (a.kind === 'VAR') {
          const b = varBind.get(a.name);
          if (b === undefined) {
            allBound = false;
            break;
          }
          conclArgs.push(b);
        } else {
          conclArgs.push(internTerm(a, kernel));
        }
      }
      if (!allBound) continue;

      const conclPredKey =
        conclPA.pred === 'is_a' ? 'is_a' : normalizePredKeyForEGraph(conclPA.pred, kernel, predLabelMap);
      const oppConclPol: 'POSITIVE' | 'NEGATIVE' =
        conclPA.polarity === 'POSITIVE' ? 'NEGATIVE' : 'POSITIVE';
      const mtHit = kernel.queryFact(conclPredKey, conclArgs, oppConclPol);
      if (mtHit.found && mtHit.fact) {
        const rid = r.id ?? `IRR-${i + 1}`;
        const cleanSteps = mtHit.steps.map((s) => ({
          ...s,
          output: humanizeStepOutput(s.output, predLabelMap, preferArTrace, arOverrides),
        }));
        const mtStep: ProofDerivationStep = {
          stepId: `modus-tollens-unary-${rid}-${subjDisp}`,
          rule: `MODUS_TOLLENS(${rid})`,
          inputs: [r.rawText, cleanSteps[cleanSteps.length - 1]?.output ?? 'negated consequent'],
          output: `¬${formatIRAtom(params.goal)}`,
        };
        const enArtMt = predDisp.length > 0 && 'aeiou'.includes(predDisp[0].toLowerCase()) ? 'an' : 'a';
        const enNegMt =
          goalPA.pred === 'is_a'
            ? `${subjDisp} is not ${enArtMt} ${predDisp}`
            : params.isCopula
              ? `${subjDisp} is not ${predDisp}`
              : `${subjDisp} does not ${predDisp}${objDisp ? ` ${objDisp}` : ''}`;
        return {
          status: 'PROVED_FALSE',
          modalityUsed: 'STRICT',
          steps: [...cleanSteps, mtStep],
          refs: Array.from(new Set([rid, ...mtHit.refs, 'AXIOM:MODUS_TOLLENS'])),
          explanationEn: `No, ${enNegMt} — deduced by Modus Tollens (${rid}) from ${cleanSteps[cleanSteps.length - 1]?.output ?? 'negated consequent'}.`,
          explanationAr: `لا، ${subjDisp} ليس ${predDisp} — ثبت بنقض التالي (${rid}).`,
        };
      }
    }
  }

  // 9. Abductive Gap Discovery (Zero Guessing — pinpoint exact missing attribute/premise/link)
  const abductiveGaps = computeAbductiveGaps({
    goalPA: goalPA!,
    goalPredKey,
    goalArgIds,
    irRules: params.irRules,
    kernel,
  });

  return {
    status: 'UNPROVED',
    abductiveGaps,
    steps: [],
    refs: [],
    explanationEn: '',
    explanationAr: '',
  };
}

/**
 * Goal-directed Abductive Gap Finder:
 * Inspects active IR rules whose conclusion unifies with `goal` (modulo E-Graph equivalence)
 * and identifies the exact missing numeric attribute(s) or `is_a` class membership(s)
 * preventing a proof. Never invents facts — only reports minimal researchable gaps.
 */
function computeAbductiveGaps(params: {
  goalPA: { pred: string; args: readonly IRTerm[]; polarity: 'POSITIVE' | 'NEGATIVE' };
  goalPredKey: string;
  goalArgIds: readonly EClassId[];
  irRules: readonly IRRuleNode[];
  kernel: EgglogKernel;
}): AbductiveGap[] {
  const gaps: AbductiveGap[] = [];
  const seen = new Set<string>();
  const pushGap = (g: AbductiveGap) => {
    const key = `${g.kind}|${g.researchTerm}|${g.attr ?? ''}|${g.expectedType ?? ''}|${g.predicate ?? ''}`;
    if (seen.has(key)) return;
    seen.add(key);
    gaps.push(g);
  };

  let matchedAnyRuleHead = false;

  for (let i = 0; i < params.irRules.length; i++) {
    const r = params.irRules[i];
    const rid = r.id ?? `IRR-${i + 1}`;
    const conclPA = atomToPredAndArgs(r.conclusion);
    if (!conclPA || conclPA.args.length !== params.goalPA.args.length) continue;

    const conclPredKey =
      conclPA.pred === 'is_a' ? 'is_a' : normalizePredKeyForEGraph(conclPA.pred, params.kernel);
    if (conclPredKey !== params.goalPredKey) continue;

    // Bind rule conclusion variables to goal argument constants
    const varBind = new Map<string, { term: IRTerm; eId: EClassId }>();
    let compatible = true;
    for (let a = 0; a < conclPA.args.length; a++) {
      const pat = conclPA.args[a];
      const gTerm = params.goalPA.args[a];
      const gId = params.goalArgIds[a];
      if (pat.kind === 'VAR') {
        const prev = varBind.get(pat.name);
        if (prev && !params.kernel.areEquivalent(prev.eId, gId)) {
          compatible = false;
          break;
        }
        varBind.set(pat.name, { term: gTerm, eId: gId });
      } else {
        const pId = internTerm(pat, params.kernel);
        if (!params.kernel.areEquivalent(pId, gId)) {
          compatible = false;
          break;
        }
      }
    }
    if (!compatible) continue;
    matchedAnyRuleHead = true;

    // Check which numeric attribute constraints are missing an entity's value
    for (const ac of r.attrConstraints ?? []) {
      const arAttrDisp = formatAttrDisplay(ac.attr, 'ar');
      const checkEndpoint = (ep: IRTerm) => {
        if (ep.kind === 'CONST' && typeof ep.numericValue === 'number') return;
        const resolved = ep.kind === 'VAR' ? varBind.get(ep.name) : { term: ep, eId: internTerm(ep, params.kernel) };
        if (!resolved) return;
        if (resolved.term.kind === 'CONST' && typeof resolved.term.numericValue === 'number') return;
        const val = params.kernel.getNumericAttribute(ac.attr, resolved.eId);
        if (!val && resolved.term.kind === 'CONST') {
          const entName = resolved.term.display;
          const entKey = resolved.term.key;
          pushGap({
            kind: 'MISSING_NUMERIC_ATTR',
            ruleId: rid,
            entity: entKey,
            attr: ac.attr,
            researchTerm: entKey,
            researchAttrs: [ac.attr],
            promptEn: `Missing numeric attribute ${ac.attr}(${entName}) needed by rule ${rid} (${ac.attr} ${formatComparatorSymbol(ac.op)}). You can assert it or run /research ${entName}.`,
            promptAr: `ينقصنا المقدار العددي ${arAttrDisp}(${entName}) اللازم لتطبيق القاعدة ${rid}. يمكنك تزويده أو تشغيل /research ${entName}.`,
          });
        }
      };
      checkEndpoint(ac.lhs);
      checkEndpoint(ac.rhs);
    }

    // Skip rules whose arithmetic COMP premise is demonstrably FALSE for the bound number (e.g. `2 > 2` is false!)
    let hasFalsifiedNumericPremise = false;
    for (const prem of r.premises) {
      if (prem.kind === 'COMP') {
        const resolved =
          prem.lhs.kind === 'VAR'
            ? varBind.get(prem.lhs.name)
            : { term: prem.lhs, eId: internTerm(prem.lhs, params.kernel) };
        if (resolved && resolved.term.kind === 'CONST' && typeof resolved.term.numericValue === 'number') {
          const holds = evaluateComparator(prem.op, resolved.term.numericValue, prem.rhs);
          const expected = prem.polarity === 'POSITIVE';
          if (holds !== expected) {
            hasFalsifiedNumericPremise = true;
            break;
          }
        }
      }
    }
    if (hasFalsifiedNumericPremise) continue;

    // Check which IS_A premises are missing for the bound entity
    for (const prem of r.premises) {
      if (prem.kind !== 'IS_A') continue;
      const resolved =
        prem.subject.kind === 'VAR'
          ? varBind.get(prem.subject.name)
          : { term: prem.subject, eId: internTerm(prem.subject, params.kernel) };
      if (!resolved || resolved.term.kind !== 'CONST') continue;
      // Never ask for a taxonomy premise that is already decidable by our built-in mathematical theory
      if (typeof resolved.term.numericValue === 'number') {
        const th = evaluateMathTheoryPredicate(prem.typeKey, resolved.term.numericValue);
        if (th.recognized) continue;
      }
      const typeId = params.kernel.internConst(prem.typeKey, prem.typeDisplay);
      const hit = params.kernel.queryFact('is_a', [resolved.eId, typeId], 'POSITIVE');
      if (!hit.found) {
        const entName = resolved.term.display;
        const entKey = resolved.term.key;
        pushGap({
          kind: 'MISSING_CLASS_MEMBERSHIP',
          ruleId: rid,
          entity: entKey,
          expectedType: prem.typeKey,
          researchTerm: entKey,
          researchAttrs: ['subclass', 'instance_of'],
          promptEn: `Missing taxonomy premise: is "${entName}" a "${prem.typeDisplay}" (needed by rule ${rid})? You can assert "${entName} is a ${prem.typeDisplay}" or run /research ${entName}.`,
          promptAr: `ينقصنا التصنيف: هل "${entName}" من فئة "${prem.typeDisplay}" (اللازم للقاعدة ${rid})؟ يمكنك إثباته أو تشغيل /research ${entName}.`,
        });
      }
    }
  }

  if (!matchedAnyRuleHead && gaps.length === 0) {
    const subjTerm = params.goalPA.args[0];
    const entKey = subjTerm?.kind === 'CONST' ? subjTerm.key : undefined;
    const entDisp = subjTerm?.kind === 'CONST' ? subjTerm.display : '';
    pushGap({
      kind: 'UNGROUNDED_PREDICATE_OR_LINK',
      predicate: params.goalPA.pred,
      entity: entKey,
      researchTerm: params.goalPA.pred === 'is_a' && entKey ? entKey : params.goalPA.pred,
      researchAttrs: [],
      promptEn: `No committed rule defines "${params.goalPA.pred}"${entDisp ? ` for "${entDisp}"` : ''}. Run /research ${params.goalPA.pred} or teach a rule.`,
      promptAr: `لا توجد قاعدة موثّقة تعرّف المحمول "${params.goalPA.pred}"${entDisp ? ` للكيان "${entDisp}"` : ''}. يمكنك تشغيل /research ${params.goalPA.pred} أو تعليم قاعدة جديدة.`,
    });
  }

  return gaps.slice(0, 3);
}
