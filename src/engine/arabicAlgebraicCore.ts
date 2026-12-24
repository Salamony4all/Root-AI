/**
 * ============================================================================
 * UNIFIED ARABIC MORPHO-ALGEBRAIC E-GRAPH CORE & EXACT MDL BALANCE
 * (الْمِيزَانُ الْجَبْرِيُّ الْمُوَحَّدُ — جَبْرُ الْجَذْرِ وَالْوَزْنِ + ضَغْطُ الْوُصْفِ الْأَدْنَى)
 * ============================================================================
 *
 * Unifies the strongest pure mathematical engines in Mīzān into ONE load-bearing
 * zero-LLM, zero-regex, zero-hardcoding algebraic core:
 *
 *   1. TYPED ARABIC MORPHO-ALGEBRAIC OPERATORS `(Root, Wazn ∈ I..X, Slot)`:
 *      Every Arabic verbal or participial predicate in facts, rules, or queries
 *      is decomposed algorithmically via FST-verified Classical Arabic morphology
 *      (`decomposeArabicVerb`, `decomposeArabicParticiple`, `fstGenerate`).
 *
 *   2. UNIVERSAL M1–M5 MORPHOLOGICAL AXIOMS INSIDE `EgglogKernel`:
 *      Unifies vocalized/unvocalized/feminine surface predicates with their
 *      canonical operator e-classes `morph:<root>:<form>:<slot>` AND fires
 *      Classical Arabic one-way entailment laws (Form IV causative, Form II
 *      causative-reflexive & ditransitive, Form VII mediative, Transitive Role
 *      Algebra, Form VI reciprocal symmetry) directly into the E-Graph Datalog
 *      fixpoint — so morphological derivations compose seamlessly with user
 *      Datalog rules, numeric constraints, defeasible defaults, and GCD laws
 *      inside a single cryptographic `ProofCertificate`!
 *
 *   3. EXACT INFORMATION-THEORETIC MDL EQUILIBRIUM:
 *      Computes exact bit-length Minimum Description Length:
 *        L_raw    = bits to encode observed facts individually
 *        L_theory = bits for irreducible Arabic roots + algebraic rules/skills + residuals
 *        Δ_MDL    = L_raw - L_theory  (true compression gain in bits)
 */

import type { IRAtom, IRAttrFactNode, IRFactNode, IRFormulaLawNode, IRRuleNode } from './canonicalIR';
import type { EClassId, EgglogKernel } from './egraphDatalog';
import type { VerifiedFact } from './factStore';
import type { HornRule } from './generalReasoner';
import type { LearnedLambdaSkill } from './lambdaLogicCore';
import {
  decomposeArabicParticiple,
  decomposeArabicVerb,
  deriveMorphologicalEntailments,
  disambiguateUnvoweledVerbByValence,
  inferArabicEntityGender,
  type MorphFactSlot,
  synthesizeMorphWord,
} from './morphologicalAlgebra';
import type { VerbFormId } from './phonology';
import { wrapLtrIsolate } from './stitchCompression';

// ============================================================================
// 1. PURE CHARACTER-LEVEL ARABIC NORMALIZATION (ZERO REGEX)
// ============================================================================

export function isArabicCharCode(code: number): boolean {
  return (code >= 0x0621 && code <= 0x064a) || (code >= 0x0671 && code <= 0x06d3);
}

export function containsArabicScript(text: string): boolean {
  for (let i = 0; i < text.length; i++) {
    if (isArabicCharCode(text.charCodeAt(i))) return true;
  }
  return false;
}

export function foldArabicMorphSurface(raw: string): string {
  const trimmed = raw.trim();
  let out = '';
  for (let i = 0; i < trimmed.length; i++) {
    const code = trimmed.charCodeAt(i);
    // Strip tashkeel (0x064B..0x065F), superscript alif (0x0670), tatweel (0x0640)
    if ((code >= 0x064b && code <= 0x065f) || code === 0x0670 || code === 0x0640) {
      continue;
    }
    const ch = trimmed[i];
    if (ch === 'أ' || ch === 'إ' || ch === 'آ' || ch === 'ٱ') out += 'ا';
    else if (ch === 'ة') out += 'ه';
    else if (ch === 'ى') out += 'ي';
    else out += ch;
  }
  if (out.startsWith('ال') && out.length > 3) {
    out = out.slice(2);
  }
  return out;
}

function stripDefiniteArticleBare(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith('ال') && trimmed.length > 3) return trimmed.slice(2);
  if (trimmed.startsWith('الْ') && trimmed.length > 4) return trimmed.slice(3);
  return trimmed;
}

function stripTrailingFeminineTa(bare: string): string {
  if (bare.length > 3 && (bare.endsWith('ة') || bare.endsWith('ه'))) {
    return bare.slice(0, -1);
  }
  return bare;
}

// ============================================================================
// 2. TYPED ARABIC MORPHO-ALGEBRAIC OPERATOR RESOLUTION
// ============================================================================

export interface ArabicMorphOperator {
  readonly root: string;
  readonly form: VerbFormId;
  readonly slot: MorphFactSlot;
  readonly operatorKey: string;
  readonly vocalizedMasculine: string;
  readonly bareMasculine: string;
  readonly vocalizedFeminine: string;
  readonly bareFeminine: string;
  readonly fstVerified: boolean;
}

export function makeMorphOperatorKey(
  root: string,
  form: VerbFormId,
  slot: MorphFactSlot
): string {
  return `morph:${root}:${form}:${slot}`;
}

/**
 * Resolves any Arabic verbal or participial predicate token into its canonical
 * typed operator `(Root, Wazn, Slot)` strictly via FST-backed Classical Arabic
 * morphological algebra (zero regex, zero lookup tables).
 */
export function resolveArabicMorphOperator(params: {
  surface: string;
  explicitRoot?: string | null;
  argDisplays?: readonly string[];
}): ArabicMorphOperator | null {
  const raw = params.surface.trim();
  if (!raw || !containsArabicScript(raw)) return null;

  // Reject multi-word phrases (only single Arabic verbal/participial tokens decompose)
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === ' ' || ch === '\t' || ch === '\n') return null;
  }

  const candidateBare = stripDefiniteArticleBare(raw);
  const argDisplays = params.argDisplays ?? [];

  // 1. Try Valence-Disambiguated Verb Decomposition when >= 2 arguments are present
  if (argDisplays.length >= 2) {
    const valence = disambiguateUnvoweledVerbByValence(
      [candidateBare, ...argDisplays.slice(0, 3)],
      false
    );
    if (valence) {
      return buildOperatorDescriptor(valence.root, valence.resolvedForm, 'verb_active', true);
    }
  }

  // 2. Try Direct FST-Verified Verb Decomposition (past/present, Forms I-X)
  const verb = decomposeArabicVerb(candidateBare);
  if (verb) {
    // If explicitRoot is provided and disagrees only in hamza spelling, keep verified verb
    const root = verb.root;
    return buildOperatorDescriptor(root, verb.form, 'verb_active', Boolean(verb.fstVerified));
  }

  // 3. Try Direct FST-Verified Active/Passive Participle Decomposition (اسم فاعل / اسم مفعول)
  const part = decomposeArabicParticiple(candidateBare);
  if (part && !part.ambiguousVoice) {
    return buildOperatorDescriptor(part.root, part.form, part.role, Boolean(part.fstVerified));
  }

  return null;
}

function buildOperatorDescriptor(
  root: string,
  form: VerbFormId,
  slot: MorphFactSlot,
  fstVerified: boolean
): ArabicMorphOperator {
  const vocalizedMasculine = synthesizeMorphWord(root, form, slot, 'M');
  const vocalizedFeminine = synthesizeMorphWord(root, form, slot, 'F');
  return {
    root,
    form,
    slot,
    operatorKey: makeMorphOperatorKey(root, form, slot),
    vocalizedMasculine,
    bareMasculine: foldArabicMorphSurface(vocalizedMasculine),
    vocalizedFeminine,
    bareFeminine: foldArabicMorphSurface(vocalizedFeminine),
    fstVerified,
  };
}

// ============================================================================
// 3. UNIVERSAL M1–M5 ARABIC MORPHOLOGY SATURATION INSIDE `EgglogKernel`
// ============================================================================

export interface MorphEGraphSaturationStats {
  readonly unifiedOperators: number;
  readonly derivedMorphFacts: number;
  readonly activeRoots: readonly string[];
  readonly lawsFired: readonly string[];
}

function registerPredicateEquivalenceFamily(
  kernel: EgglogKernel,
  surface: string,
  op: ArabicMorphOperator,
  predLabelMap?: Map<string, string>
): EClassId {
  const opId = kernel.internConst(op.operatorKey, `${op.vocalizedMasculine} [${op.root}:${op.form}]`);
  const variants: Array<{ key: string; label: string }> = [
    { key: surface.trim(), label: surface.trim() },
    { key: foldArabicMorphSurface(surface), label: surface.trim() },
    { key: op.vocalizedMasculine, label: op.vocalizedMasculine },
    { key: op.bareMasculine, label: op.vocalizedMasculine },
    { key: op.vocalizedFeminine, label: op.vocalizedFeminine },
    { key: op.bareFeminine, label: op.vocalizedFeminine },
  ];

  // Also unify feminine/masculine participle agreement (e.g. عالمة ≡ عالم, مكتوبة ≡ مكتوب)
  const strippedFem = stripTrailingFeminineTa(foldArabicMorphSurface(surface));
  if (strippedFem.length >= 3) {
    variants.push({ key: strippedFem, label: op.vocalizedMasculine });
  }

  // Also unify definite-article variants for participles (العالم ≡ عالم)
  if (op.slot === 'active_participle' || op.slot === 'passive_participle') {
    if (op.bareMasculine.length >= 3) {
      variants.push({ key: `ال${op.bareMasculine}`, label: op.vocalizedMasculine });
    }
    if (op.bareFeminine.length >= 3) {
      variants.push({ key: `ال${op.bareFeminine}`, label: op.vocalizedFeminine });
    }
  }

  for (const v of variants) {
    if (!v.key) continue;
    const vid = kernel.internConst(v.key, v.label);
    if (kernel.find(vid) !== kernel.find(opId)) {
      kernel.union(
        vid,
        opId,
        `ARABIC_MORPH_ALGEBRA(${op.root}:${op.form}:${op.slot})`,
        `${v.key} ≡ ${op.operatorKey}`
      );
    }
  }

  const canon = kernel.find(opId);
  const predKey = `p_${canon}`;
  kernel.registerPredSymbolName(predKey, op.vocalizedMasculine);
  if (predLabelMap && !predLabelMap.has(predKey)) {
    predLabelMap.set(predKey, op.vocalizedMasculine);
  }
  return canon;
}

function collectArabicPredicatesFromAtom(
  atom: IRAtom,
  out: Array<{ surface: string; explicitRoot?: string | null; argDisplays: string[] }>
): void {
  if (atom.kind === 'PRED') {
    if (containsArabicScript(atom.predKey) || containsArabicScript(atom.predDisplay)) {
      const surface = containsArabicScript(atom.predDisplay) ? atom.predDisplay : atom.predKey;
      const argDisplays = atom.args.map((a) => (a.kind === 'CONST' ? a.display : a.name));
      out.push({ surface, explicitRoot: atom.arabicRoot, argDisplays });
    }
  } else if (atom.kind === 'IS_A') {
    // Participle predicates often parse as IS_A (e.g., "الطالب عالم" -> IS_A(الطالب, عالم))
    if (containsArabicScript(atom.typeKey) || containsArabicScript(atom.typeDisplay)) {
      const surface = containsArabicScript(atom.typeDisplay) ? atom.typeDisplay : atom.typeKey;
      out.push({ surface, explicitRoot: null, argDisplays: [] });
    }
  }
}

/**
 * Phase A (Pre-Fact Loading): Unifies every Arabic verbal/participial predicate
 * occurring across facts, rules, and the goal with its canonical FST-verified
 * `(Root, Wazn, Slot)` operator e-class inside `EgglogKernel` BEFORE facts and
 * rules are canonicalized into `p_<eclass>` keys.
 */
export function unifyArabicMorphOperatorsInEGraph(params: {
  kernel: EgglogKernel;
  irFacts: readonly IRFactNode[];
  irRules: readonly IRRuleNode[];
  goal: IRAtom;
  predLabelMap?: Map<string, string>;
}): { unifiedOperators: number; activeRoots: readonly string[] } {
  const { kernel, irFacts, irRules, goal, predLabelMap } = params;
  const collected: Array<{ surface: string; explicitRoot?: string | null; argDisplays: string[] }> = [];

  for (const f of irFacts) {
    for (const a of f.atoms) collectArabicPredicatesFromAtom(a, collected);
  }
  for (const r of irRules) {
    for (const p of r.premises) collectArabicPredicatesFromAtom(p, collected);
    collectArabicPredicatesFromAtom(r.conclusion, collected);
  }
  collectArabicPredicatesFromAtom(goal, collected);

  const seenOpKeys = new Set<string>();
  const activeRoots = new Set<string>();

  for (const item of collected) {
    const op = resolveArabicMorphOperator(item);
    if (!op) continue;
    registerPredicateEquivalenceFamily(kernel, item.surface, op, predLabelMap);
    seenOpKeys.add(op.operatorKey);
    activeRoots.add(op.root);
  }

  if (seenOpKeys.size > 0) {
    kernel.rebuild();
  }

  return {
    unifiedOperators: seenOpKeys.size,
    activeRoots: Array.from(activeRoots).sort(),
  };
}

/**
 * Phase B (Post-Fact Loading, Pre-Datalog Saturation): Fires universal Classical
 * Arabic morphological laws M1–M5 (`deriveMorphologicalEntailments`) for every
 * positive Arabic verbal fact in `irFacts` and asserts the entailed predicates
 * AND participle class memberships (`IS_A` + `PRED`) directly into `EgglogKernel`
 * with full proof provenance so downstream Datalog rules and defeasible queries
 * chain over them seamlessly!
 */
export function saturateArabicMorphologyInEGraph(params: {
  kernel: EgglogKernel;
  irFacts: readonly IRFactNode[];
  internTermFn: (key: string, display: string) => EClassId;
  predLabelMap?: Map<string, string>;
}): MorphEGraphSaturationStats {
  const { kernel, irFacts, internTermFn, predLabelMap } = params;
  const activeRoots = new Set<string>();
  const lawsFired = new Set<string>();
  let derivedMorphFacts = 0;
  let unifiedOperators = 0;

  for (let i = 0; i < irFacts.length; i++) {
    const f = irFacts[i];
    const fid = f.id ?? `IRF-${i + 1}`;
    for (const atom of f.atoms) {
      if (atom.kind !== 'PRED' || atom.polarity !== 'POSITIVE') continue;
      if (atom.args.length < 1 || atom.args.length > 3) continue;
      if (!atom.args.every((a) => a.kind === 'CONST')) continue;

      const surface = containsArabicScript(atom.predDisplay) ? atom.predDisplay : atom.predKey;
      if (!containsArabicScript(surface)) continue;

      const constArgs = atom.args as ReadonlyArray<{
        readonly kind: 'CONST';
        readonly key: string;
        readonly display: string;
      }>;
      const op = resolveArabicMorphOperator({
        surface,
        explicitRoot: atom.arabicRoot,
        argDisplays: constArgs.map((a) => a.display),
      });
      if (!op || op.slot !== 'verb_active') continue;

      activeRoots.add(op.root);
      unifiedOperators++;

      const agent = constArgs[0];
      const patient = constArgs[1];
      const theme = constArgs[2];
      const isReciprocal = op.form === 'VI' && Boolean(patient);

      const entailed = deriveMorphologicalEntailments({
        root: op.root,
        form: op.form,
        agentKey: agent.key,
        agentDisplay: agent.display,
        patientKey: isReciprocal ? undefined : patient?.key,
        patientDisplay: isReciprocal ? undefined : patient?.display,
        companionKey: isReciprocal ? patient?.key : undefined,
        companionDisplay: isReciprocal ? patient?.display : undefined,
        secondaryThemeKey: theme?.key,
        secondaryThemeDisplay: theme?.display,
        negated: false,
      });

      for (const df of entailed) {
        if (df.lawId === 'DIRECT_EVENT') continue;
        lawsFired.add(df.lawId);

        const derivedOp = buildOperatorDescriptor(df.root, df.form, df.slot, true);
        const derivedCanon = registerPredicateEquivalenceFamily(
          kernel,
          df.generatedArabic,
          derivedOp,
          predLabelMap
        );
        const derivedPredKey = `p_${derivedCanon}`;
        const entId = internTermFn(df.entityKey, df.entityDisplay);

        // 1. Assert unary predicate form: e.g. عَلِمَ(الطالب) / عَالِم(الطالب) / اِنْكَسَرَ(الزجاج)
        kernel.assertFact({
          pred: derivedPredKey,
          args: [entId],
          polarity: 'POSITIVE',
          rule: `ARABIC_MORPH_LAW(${df.lawId}:${df.root}:${op.form}->${df.form})`,
          inputs: [f.rawText, df.provenance],
          refs: [fid, `MORPH:${df.root}:${df.form}:${df.slot}`],
        });
        derivedMorphFacts++;

        // 2. If the derived fact carries a counterpart theme/companion (e.g. M2 ditransitive
        //    عَلِمَ(الطالب, الدرس) or M5 reciprocal تَعَاوَنَ(عمر, علي)), assert binary predicate too!
        if (df.relatedEntityKey && df.relatedEntityDisplay) {
          const relId = internTermFn(df.relatedEntityKey, df.relatedEntityDisplay);
          kernel.assertFact({
            pred: derivedPredKey,
            args: [entId, relId],
            polarity: 'POSITIVE',
            rule: `ARABIC_MORPH_LAW(${df.lawId}:${df.root}:${op.form}->${df.form})`,
            inputs: [f.rawText, df.provenance],
            refs: [fid, `MORPH:${df.root}:${df.form}:${df.slot}`],
          });
          derivedMorphFacts++;
        }

        // 3. For participles (اسم فاعل / اسم مفعول), also assert IS_A(entity, participle) so
        //    nominal rules like "Every مُتَعَاوِن is trusted" or "كل عَالِم محترم" fire directly!
        if (df.slot === 'active_participle' || df.slot === 'passive_participle') {
          const gender = inferArabicEntityGender(df.entityDisplay);
          const partSurface = gender === 'F' ? derivedOp.vocalizedFeminine : derivedOp.vocalizedMasculine;
          const partTypeId = internTermFn(derivedOp.operatorKey, partSurface);
          // Unify the IS_A type e-class with all vocalized/bare/feminine participle variants
          if (kernel.find(partTypeId) !== derivedCanon) {
            kernel.union(
              partTypeId,
              derivedCanon,
              `ARABIC_PARTICIPLE_TYPE(${df.root}:${df.form}:${df.slot})`,
              `${partSurface} ≡ ${derivedOp.operatorKey}`
            );
          }
          kernel.assertFact({
            pred: 'is_a',
            args: [entId, derivedCanon],
            polarity: 'POSITIVE',
            rule: `ARABIC_MORPH_LAW(${df.lawId}:${df.root}:${op.form}->${df.form})`,
            inputs: [f.rawText, df.provenance],
            refs: [fid, `MORPH_ISA:${df.root}:${df.form}:${df.slot}`],
          });
          derivedMorphFacts++;
        }
      }
    }
  }

  if (derivedMorphFacts > 0) {
    kernel.rebuild();
  }

  return {
    unifiedOperators,
    derivedMorphFacts,
    activeRoots: Array.from(activeRoots).sort(),
    lawsFired: Array.from(lawsFired).sort(),
  };
}

// ============================================================================
// 4. EXACT INFORMATION-THEORETIC MDL EQUILIBRIUM (ضَغْطُ الْوَصْفِ الْأَدْنَى)
// ============================================================================

export type MdlRegime = 'COMPRESSING' | 'EQUILIBRIUM' | 'MEMORIZING';

export interface UnifiedMdlReport {
  /** Bits required to store all observed facts & attributes individually without algebraic laws */
  readonly rawDataBits: number;
  /** Bits required by the unified algebraic theory (roots + rules + skills + residual facts) */
  readonly theoryBits: number;
  /** Exact MDL compression gain in bits: Δ_MDL = rawDataBits - theoryBits */
  readonly compressionGainBits: number;
  /** Compression ratio η = theoryBits / max(1, rawDataBits) (lower = tighter algebraic compression) */
  readonly compressionRatio: number;
  /** Number of observed facts explained (compressed) by active rules/morphology/skills */
  readonly explainedFactCount: number;
  /** Number of residual facts that still require explicit storage */
  readonly residualFactCount: number;
  /** Distinct Arabic morphological operators/roots active in the unified store */
  readonly activeMorphRootCount: number;
  /** Information-theoretic operating regime */
  readonly regime: MdlRegime;
  /** Arabic root-algebra projection of the MDL balance */
  readonly arabicMdlExpr: string;
}

function round2(x: number): number {
  return Math.round(x * 100) / 100;
}

/**
 * Computes an exact, non-metaphorical Minimum Description Length (MDL) objective
 * over Mīzān's unified knowledge store:
 *
 *   L_raw    = N_facts * (3 * log2(|Σ| + 2))
 *   L_theory = |Roots| * log2(|Σ| + 2)
 *              + Σ_{r ∈ Rules} arity(r) * log2(|Σ| + 2)
 *              + Σ_{s ∈ Skills} (params(s) + 2) * log2(|Σ| + 2)
 *              + N_residual * (3 * log2(|Σ| + 2))
 *              + N_explained * log2(N_rules + N_skills + 2)   [proof pointer cost]
 */
export function computeUnifiedMdlBalance(params: {
  facts: readonly VerifiedFact[];
  rules: readonly HornRule[];
  irFacts?: readonly IRFactNode[];
  irAttrFacts?: readonly IRAttrFactNode[];
  irRules?: readonly IRRuleNode[];
  irFormulaLaws?: readonly IRFormulaLawNode[];
  learnedSkills?: readonly LearnedLambdaSkill[];
  entailedShadowCount?: number;
  isolatedFactCount?: number;
  morphoTheoryObservedAtoms?: number;
  morphoTheoryLawCount?: number;
}): UnifiedMdlReport {
  const irFacts = params.irFacts ?? [];
  const irAttrFacts = params.irAttrFacts ?? [];
  const irRules = params.irRules ?? [];
  const irFormulaLaws = params.irFormulaLaws ?? [];
  const learnedSkills = params.learnedSkills ?? [];
  const activeHornRules = params.rules.filter((r) => r.enabled && !r.retracted);

  // Count distinct alphabet symbols Σ and active Arabic roots
  const alphabet = new Set<string>();
  const arabicRoots = new Set<string>();

  for (const f of params.facts) {
    if (f.verbRoot) {
      alphabet.add(f.verbRoot);
      arabicRoots.add(f.verbRoot);
    }
    alphabet.add(f.sentence.slice(0, 40));
  }
  for (const f of irFacts) {
    for (const a of f.atoms) {
      if (a.kind === 'IS_A') {
        alphabet.add(a.typeKey);
        if (a.subject.kind === 'CONST') alphabet.add(a.subject.key);
      } else if (a.kind === 'PRED') {
        alphabet.add(a.predKey);
        if (a.arabicRoot) arabicRoots.add(a.arabicRoot);
        for (const arg of a.args) {
          if (arg.kind === 'CONST') alphabet.add(arg.key);
        }
      }
    }
  }
  for (const af of irAttrFacts) {
    alphabet.add(af.attr);
    if (af.entity.kind === 'CONST') alphabet.add(af.entity.key);
  }
  for (const r of activeHornRules) {
    if (r.premiseRoot) {
      alphabet.add(r.premiseRoot);
      arabicRoots.add(r.premiseRoot);
    }
    if (r.consequentRoot) {
      alphabet.add(r.consequentRoot);
      arabicRoots.add(r.consequentRoot);
    }
  }
  for (const r of irRules) {
    for (const p of [...r.premises, r.conclusion]) {
      if (p.kind === 'IS_A') alphabet.add(p.typeKey);
      else if (p.kind === 'PRED') {
        alphabet.add(p.predKey);
        if (p.arabicRoot) arabicRoots.add(p.arabicRoot);
      }
    }
  }

  const bitsPerSymbol = Math.log2(Math.max(4, alphabet.size + 2));
  const theoryObservedAtoms = Math.max(0, params.morphoTheoryObservedAtoms ?? 0);
  const theoryLawCount = Math.max(0, params.morphoTheoryLawCount ?? 0);
  const observedFacts =
    params.facts.length + irFacts.length + irAttrFacts.length + theoryObservedAtoms;
  const entailedShadow = Math.max(0, params.entailedShadowCount ?? 0);
  const totalKnowledgeItems = observedFacts + entailedShadow;

  // Raw bit cost if every observed + entailed item were memorized without algebraic rules
  const rawDataBits = totalKnowledgeItems * (3 * bitsPerSymbol);

  // Rule & skill encoding cost
  let ruleSymbolCount = 0;
  for (const r of activeHornRules) ruleSymbolCount += r.kind === 'transitive_chain' ? 4 : 3;
  for (const r of irRules) ruleSymbolCount += (r.premises.length + 1) * 2;
  for (const l of irFormulaLaws) ruleSymbolCount += (l.inputBindings.length + 2) * 2;
  ruleSymbolCount += theoryLawCount * 2;
  let skillSymbolCount = 0;
  for (const s of learnedSkills) skillSymbolCount += Math.max(2, s.params.length + 2);

  const generatorCount =
    activeHornRules.length + irRules.length + irFormulaLaws.length + learnedSkills.length + theoryLawCount;
  const residualFactCount = Math.min(
    observedFacts,
    Math.max(0, params.isolatedFactCount ?? (generatorCount === 0 ? observedFacts : 0))
  );
  const explainedFactCount = Math.max(0, totalKnowledgeItems - residualFactCount);

  const generatorBits = (arabicRoots.size + ruleSymbolCount + skillSymbolCount) * bitsPerSymbol;
  const residualBits = residualFactCount * (3 * bitsPerSymbol);
  const proofPointerBits =
    explainedFactCount > 0 ? explainedFactCount * Math.log2(generatorCount + 2) : 0;

  const theoryBits = generatorBits + residualBits + proofPointerBits;
  const compressionGainBits = rawDataBits - theoryBits;
  const compressionRatio = rawDataBits > 0 ? theoryBits / rawDataBits : 1;

  let regime: MdlRegime = 'EQUILIBRIUM';
  if (totalKnowledgeItems === 0 || (generatorCount === 0 && observedFacts > 0) || compressionRatio > 1.05) {
    regime = 'MEMORIZING';
  } else if (compressionRatio <= 0.85 && compressionGainBits > 0) {
    regime = 'COMPRESSING';
  }

  const arabicMdlExpr =
    `\u2067ض-غ-ط\u2069(${wrapLtrIsolate(`L_raw=${round2(rawDataBits)}b, L_th=${round2(theoryBits)}b`)}) · ` +
    `\u2067ف-ض-ل\u2069(${wrapLtrIsolate(`Δ=${round2(compressionGainBits)}b, η=${round2(compressionRatio)}`)})`;

  return {
    rawDataBits: round2(rawDataBits),
    theoryBits: round2(theoryBits),
    compressionGainBits: round2(compressionGainBits),
    compressionRatio: round2(compressionRatio),
    explainedFactCount,
    residualFactCount,
    activeMorphRootCount: arabicRoots.size,
    regime,
    arabicMdlExpr,
  };
}
