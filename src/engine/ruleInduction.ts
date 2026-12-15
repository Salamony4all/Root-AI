/**
 * ============================================================================
 * PURE ALGEBRAIC INDUCTIVE RULE SYNTHESIS (ILP) FOR WAKE–SLEEP CONSOLIDATION
 * ============================================================================
 *
 * Implements the "Synthesize" pillar of Mīzān's finite-alphabet intelligence
 * architecture ("Read · Write · Synthesize"):
 *   From verified ground observations (`irFacts` + `conceptualRelations`),
 *   discovers compact, zero-counterexample logical laws during `/sleep`:
 *
 *   1. Class-Property Defeasible Induction:
 *        If ≥ 2 distinct verified members of class C share property P(x)
 *        (or P(x, c)) and 0 verified members of C satisfy ¬P(x),
 *        induce: ∀x: IS_A(x, C) ⇒_defeasible P(x)
 *
 *   2. 2-Hop Relational Composition Induction:
 *        If ≥ 2 distinct verified 2-hop chains R1(a,b) ∧ R2(b,c) satisfy R3(a,c)
 *        and 0 chains satisfy ¬R3(a,c),
 *        induce: ∀?x,?y,?z: R1(?x,?y) ∧ R2(?y,?z) ⇒ R3(?x,?z)
 *
 * Pure set & relation algebra. Strictly zero regexes, zero eval, zero heuristics.
 * Every induced rule carries TCB zero-counterexample verification and an
 * Arabic Root-Algebra projection.
 */

import {
  IRAtom,
  IRAttrConstraint,
  IRAttrFactNode,
  IRFactNode,
  IRRuleNode,
  IRTerm,
  formatAttrDisplay,
  formatIRAtom,
} from './canonicalIR';
import { normalizeArabicNounKey, normalizeEnLemma } from './ccgSemanticParser';
import type { VerifiedFact } from './factStore';
import type { ConceptualRelationFact } from './situationEngine';

export interface RuleInductionInput {
  readonly existingIRRules: readonly IRRuleNode[];
  readonly irFacts: readonly IRFactNode[];
  readonly irAttrFacts?: readonly IRAttrFactNode[];
  readonly conceptualRelations: readonly ConceptualRelationFact[];
  readonly verifiedFacts?: readonly VerifiedFact[];
  readonly stepCounter: number;
  readonly maxNewRules?: number;
}

export interface InducedRuleDiscovery {
  readonly rule: IRRuleNode;
  readonly patternKind:
    | 'CLASS_PROPERTY_DEFEASIBLE'
    | 'RELATIONAL_COMPOSITION_2HOP'
    | 'NUMERIC_THRESHOLD_LAW';
  readonly supportCount: number;
  readonly counterexampleCount: number;
  readonly witnesses: readonly string[];
  readonly formalNotation: string;
  readonly arabicAlgebraNotation: string;
}

export interface RuleInductionReport {
  readonly discovered: readonly InducedRuleDiscovery[];
  readonly updatedIRRules: readonly IRRuleNode[];
  readonly analyzedFactCount: number;
}

interface UnaryPropEntry {
  readonly predKey: string;
  readonly predDisplay: string;
  readonly fixedObj?: { readonly key: string; readonly display: string };
  readonly entities: Map<string, string>;
}

interface BinaryEdge {
  readonly aKey: string;
  readonly aDisplay: string;
  readonly bKey: string;
  readonly bDisplay: string;
  readonly relDisplay: string;
}

function normalizeEntityKey(rawKey: string, rawDisp: string): string {
  const src = rawDisp.trim() || rawKey.trim();
  if (!src) return rawKey.toLowerCase();
  const c0 = src.charCodeAt(0);
  if (c0 >= 0x0600 && c0 <= 0x06ff) {
    return rawKey.trim().toLowerCase();
  }
  return normalizeEnLemma(src.toLowerCase());
}

function makePropSignature(predKey: string, fixedObjKey?: string): string {
  return fixedObjKey ? `${predKey}::${fixedObjKey}` : predKey;
}

function ruleAlreadyCoversClassProp(
  rules: readonly IRRuleNode[],
  typeKey: string,
  predKey: string,
  fixedObjKey?: string
): boolean {
  for (const r of rules) {
    if (r.premises.length !== 1) continue;
    const p0 = r.premises[0];
    if (p0.kind !== 'IS_A' || p0.polarity !== 'POSITIVE' || p0.typeKey !== typeKey) continue;
    if (r.conclusion.kind !== 'PRED' || r.conclusion.polarity !== 'POSITIVE') continue;
    if (r.conclusion.predKey !== predKey) continue;
    if (fixedObjKey) {
      const a1 = r.conclusion.args[1];
      if (a1?.kind === 'CONST' && a1.key === fixedObjKey) return true;
    } else if (r.conclusion.args.length === 1) {
      return true;
    }
  }
  return false;
}

function ruleAlreadyCovers2Hop(
  rules: readonly IRRuleNode[],
  r1: string,
  r2: string,
  r3: string
): boolean {
  for (const rule of rules) {
    if (rule.premises.length !== 2) continue;
    const p0 = rule.premises[0];
    const p1 = rule.premises[1];
    const conc = rule.conclusion;
    if (
      p0.kind === 'PRED' &&
      p1.kind === 'PRED' &&
      conc.kind === 'PRED' &&
      p0.args.length === 2 &&
      p1.args.length === 2 &&
      conc.args.length === 2 &&
      p0.predKey === r1 &&
      p1.predKey === r2 &&
      conc.predKey === r3
    ) {
      return true;
    }
  }
  return false;
}

function ruleAlreadyCoversThreshold(
  rules: readonly IRRuleNode[],
  attr: string,
  predKey: string,
  fixedObjKey?: string
): boolean {
  for (const r of rules) {
    if (!r.attrConstraints || r.attrConstraints.length === 0) continue;
    if (!r.attrConstraints.some((ac) => ac.attr === attr)) continue;
    if (r.conclusion.kind !== 'PRED' || r.conclusion.polarity !== 'POSITIVE') continue;
    if (r.conclusion.predKey !== predKey) continue;
    if (fixedObjKey) {
      const a1 = r.conclusion.args[1];
      if (a1?.kind === 'CONST' && a1.key === fixedObjKey) return true;
    } else if (r.conclusion.args.length === 1) {
      return true;
    }
  }
  return false;
}

/**
 * Pure algebraic simplest separating threshold θ strictly inside (lo, hi).
 * Prefers the cleanest integer strictly inside (lo, hi) when one exists
 * (e.g. between 0.7 and 7.8 → θ = 1), otherwise exact midpoint (lo + hi) / 2.
 */
function pickExactSeparatingThreshold(lo: number, hi: number): number {
  const nextInt = Math.floor(lo) + 1;
  if (nextInt > lo && nextInt < hi) {
    return nextInt;
  }
  const mid = (lo + hi) / 2;
  return Number(mid.toFixed(6));
}

export function runInductiveRuleSynthesis(input: RuleInductionInput): RuleInductionReport {
  const maxNew = input.maxNewRules ?? 4;

  // 1. Aggregate verified ground observations from both IRFactNodes and ConceptualRelationFacts
  const classMembers = new Map<string, Map<string, string>>();
  const classDisplay = new Map<string, string>();
  const posProps = new Map<string, UnaryPropEntry>();
  const negProps = new Map<string, Set<string>>();
  const posBinary = new Map<string, BinaryEdge[]>();
  const negBinary = new Map<string, Set<string>>();

  let analyzedFactCount = 0;

  const recordIsA = (entityKey: string, entityDisp: string, typeKey: string, typeDisp: string) => {
    const cleanEnt = entityKey.trim().toLowerCase();
    const cleanType = typeKey.trim().toLowerCase();
    if (!cleanEnt || !cleanType || cleanEnt === cleanType) return;
    let map = classMembers.get(cleanType);
    if (!map) {
      map = new Map<string, string>();
      classMembers.set(cleanType, map);
    }
    map.set(cleanEnt, entityDisp || cleanEnt);
    if (!classDisplay.has(cleanType)) {
      classDisplay.set(cleanType, typeDisp || cleanType);
    }
  };

  const recordUnaryOrFixedProp = (
    predKey: string,
    predDisp: string,
    entKey: string,
    entDisp: string,
    polarity: 'POSITIVE' | 'NEGATIVE',
    fixedObj?: { readonly key: string; readonly display: string }
  ) => {
    const cleanPred = predKey.trim().toLowerCase();
    const cleanEnt = entKey.trim().toLowerCase();
    if (!cleanPred || !cleanEnt) return;
    const sig = makePropSignature(cleanPred, fixedObj?.key);
    if (polarity === 'NEGATIVE') {
      let set = negProps.get(sig);
      if (!set) {
        set = new Set<string>();
        negProps.set(sig, set);
      }
      set.add(cleanEnt);
      return;
    }
    let entry = posProps.get(sig);
    if (!entry) {
      entry = {
        predKey: cleanPred,
        predDisplay: predDisp || cleanPred,
        ...(fixedObj ? { fixedObj } : {}),
        entities: new Map<string, string>(),
      };
      posProps.set(sig, entry);
    }
    entry.entities.set(cleanEnt, entDisp || cleanEnt);
  };

  const recordBinaryRel = (
    relKey: string,
    relDisp: string,
    aKey: string,
    aDisp: string,
    bKey: string,
    bDisp: string,
    polarity: 'POSITIVE' | 'NEGATIVE'
  ) => {
    const cleanRel = relKey.trim().toLowerCase();
    const ca = aKey.trim().toLowerCase();
    const cb = bKey.trim().toLowerCase();
    if (!cleanRel || !ca || !cb) return;
    if (polarity === 'NEGATIVE') {
      let set = negBinary.get(cleanRel);
      if (!set) {
        set = new Set<string>();
        negBinary.set(cleanRel, set);
      }
      set.add(`${ca}|${cb}`);
      return;
    }
    let list = posBinary.get(cleanRel);
    if (!list) {
      list = [];
      posBinary.set(cleanRel, list);
    }
    if (!list.some((e) => e.aKey === ca && e.bKey === cb)) {
      list.push({
        aKey: ca,
        aDisplay: aDisp || ca,
        bKey: cb,
        bDisplay: bDisp || cb,
        relDisplay: relDisp || cleanRel,
      });
    }
  };

  // A. Ingest IRFactNodes
  for (const fact of input.irFacts) {
    for (const atom of fact.atoms) {
      analyzedFactCount++;
      if (atom.kind === 'IS_A' && atom.polarity === 'POSITIVE' && atom.subject.kind === 'CONST') {
        const eKey = normalizeEntityKey(atom.subject.key, atom.subject.display);
        recordIsA(eKey, atom.subject.display, atom.typeKey, atom.typeDisplay);
      } else if (atom.kind === 'PRED') {
        if (atom.args.length === 1 && atom.args[0].kind === 'CONST') {
          const eKey = normalizeEntityKey(atom.args[0].key, atom.args[0].display);
          recordUnaryOrFixedProp(atom.predKey, atom.predDisplay, eKey, atom.args[0].display, atom.polarity);
        } else if (
          atom.args.length === 2 &&
          atom.args[0].kind === 'CONST' &&
          atom.args[1].kind === 'CONST'
        ) {
          const aKey = normalizeEntityKey(atom.args[0].key, atom.args[0].display);
          const bKey = normalizeEntityKey(atom.args[1].key, atom.args[1].display);
          recordBinaryRel(
            atom.predKey,
            atom.predDisplay,
            aKey,
            atom.args[0].display,
            bKey,
            atom.args[1].display,
            atom.polarity
          );
          recordUnaryOrFixedProp(atom.predKey, atom.predDisplay, aKey, atom.args[0].display, atom.polarity, {
            key: bKey,
            display: atom.args[1].display,
          });
        }
      }
    }
  }

  // B. Ingest ConceptualRelationFacts from situationEngine
  for (const rel of input.conceptualRelations) {
    analyzedFactCount++;
    if (rel.relationKind === 'IS_A' && rel.polarity === 'POSITIVE') {
      const subjDisp = rel.subjectEn || rel.subjectAr || rel.subjectKey;
      const objDisp = rel.objectEn || rel.objectAr || rel.objectKey;
      const eKey = normalizeEntityKey(rel.subjectKey, subjDisp);
      const tKey = normalizeEntityKey(rel.objectKey, objDisp);
      // Skip plural class-to-class taxonomy rows ("Penguins are birds") as individuals
      const subjLow = subjDisp.trim().toLowerCase();
      if (!(subjLow.endsWith('s') && normalizeEnLemma(subjLow) !== subjLow)) {
        recordIsA(eKey, subjDisp, tKey, objDisp);
      }
    } else if (rel.relationKind === 'ACTION' && (rel.relationEn || rel.relationAr)) {
      const subjDisp = rel.subjectEn || rel.subjectAr || rel.subjectKey;
      const eKey = normalizeEntityKey(rel.subjectKey, subjDisp);
      const predDisp = rel.relationEn || rel.relationAr;
      const predKey = rel.relationEn
        ? normalizeEnLemma(rel.relationEn.trim().toLowerCase())
        : rel.relationKey;
      const hasObj = Boolean(rel.objectKey && rel.objectKey !== 'none' && (rel.objectEn || rel.objectAr));
      const fixedObj = hasObj
        ? {
            key: normalizeEntityKey(rel.objectKey, rel.objectEn || rel.objectAr),
            display: rel.objectEn || rel.objectAr,
          }
        : undefined;
      recordUnaryOrFixedProp(predKey, predDisp, eKey, subjDisp, rel.polarity, fixedObj);
    } else if (rel.relationKind === 'ROLE_OF' && (rel.relationEn || rel.relationAr)) {
      const subjDisp = rel.subjectEn || rel.subjectAr || rel.subjectKey;
      const objDisp = rel.objectEn || rel.objectAr || rel.objectKey;
      const relDisp = rel.relationEn || rel.relationAr;
      const aKey = normalizeEntityKey(rel.subjectKey, subjDisp);
      const bKey = normalizeEntityKey(rel.objectKey, objDisp);
      const relKey = rel.relationEn
        ? normalizeEnLemma(rel.relationEn.trim().toLowerCase())
        : rel.relationKey;
      if (aKey && bKey && relKey) {
        recordBinaryRel(relKey, relDisp, aKey, subjDisp, bKey, objDisp, rel.polarity);
      }
    }
  }

  // C. Build Arabic-core <-> English canonical alias map from conceptualRelations
  //    so VerifiedFactStore Arabic facts (e.g. `النَّسْرُ الطَّائِرُ` -> `نسر IS_A طائر`)
  //    unify seamlessly with English/bilingual conceptual facts (`eagle`, `bird`)!
  const arKeyToCanon = new Map<string, { key: string; display: string }>();
  for (const rel of input.conceptualRelations) {
    if (rel.subjectKey && rel.subjectEn) {
      const arS = normalizeArabicNounKey(rel.subjectKey);
      const enS = normalizeEntityKey(rel.subjectKey, rel.subjectEn);
      if (arS && enS) arKeyToCanon.set(arS, { key: enS, display: rel.subjectEn });
    }
    if (rel.objectKey && rel.objectEn) {
      const arO = normalizeArabicNounKey(rel.objectKey);
      const enO = normalizeEntityKey(rel.objectKey, rel.objectEn);
      if (arO && enO) arKeyToCanon.set(arO, { key: enO, display: rel.objectEn });
    }
  }

  // D. Ingest verified Arabic FactStore facts (IS_A / NOMINAL / PHRASE_NAT & VSO actions)
  for (const vf of input.verifiedFacts ?? []) {
    analyzedFactCount++;
    const pol: 'POSITIVE' | 'NEGATIVE' = vf.polarity === 'NEGATIVE' ? 'NEGATIVE' : 'POSITIVE';
    const subjArKey = normalizeArabicNounKey(vf.subject);
    const objArKey = normalizeArabicNounKey(vf.object);
    const subjCanon = arKeyToCanon.get(subjArKey) ?? { key: subjArKey, display: vf.subject };
    const objCanon = arKeyToCanon.get(objArKey) ?? { key: objArKey, display: vf.object };

    const isNominalOrPhraseIsA =
      vf.clauseType === 'IS_A' ||
      vf.clauseType === 'PHRASE' ||
      vf.verbRoot === 'NAT' ||
      vf.verbRoot === 'IS_A' ||
      vf.verbRoot === 'ك-و-ن';

    if (isNominalOrPhraseIsA && pol === 'POSITIVE' && subjCanon.key && objCanon.key) {
      recordIsA(subjCanon.key, subjCanon.display, objCanon.key, objCanon.display);
    } else if (vf.verbRoot && vf.verbRoot !== 'IN' && subjCanon.key) {
      const fixedObj = objCanon.key ? { key: objCanon.key, display: objCanon.display } : undefined;
      recordUnaryOrFixedProp(vf.verbRoot, vf.verbSurface || vf.verbRoot, subjCanon.key, subjCanon.display, pol, fixedObj);
    }
  }

  const workingRules: IRRuleNode[] = [...input.existingIRRules];
  const discovered: InducedRuleDiscovery[] = [];
  let nextIndIndex =
    workingRules.filter((r) => (r.id ?? '').startsWith('IRR-IND-')).length + 1;

  // 2. Schema 1: Class-Property Defeasible Induction (≥ 2 witnesses, 0 counterexamples)
  for (const [typeKey, members] of classMembers.entries()) {
    if (discovered.length >= maxNew) break;
    if (members.size < 2) continue;
    const typeDisp = classDisplay.get(typeKey) ?? typeKey;

    for (const [sig, propEntry] of posProps.entries()) {
      if (discovered.length >= maxNew) break;
      if (ruleAlreadyCoversClassProp(workingRules, typeKey, propEntry.predKey, propEntry.fixedObj?.key)) {
        continue;
      }

      const witnesses: string[] = [];
      let counterexamples = 0;
      const negSet = negProps.get(sig);

      for (const [entKey, entDisp] of members.entries()) {
        if (negSet?.has(entKey)) {
          counterexamples++;
          continue;
        }
        if (propEntry.entities.has(entKey)) {
          witnesses.push(entDisp);
        }
      }

      // Strict TCB Zero-Counterexample Gate
      if (witnesses.length >= 2 && counterexamples === 0) {
        const ruleId = `IRR-IND-${nextIndIndex++}`;
        const xVar: IRTerm = { kind: 'VAR', name: 'x' };
        const concArgs: IRTerm[] = [xVar];
        if (propEntry.fixedObj) {
          concArgs.push({
            kind: 'CONST',
            key: propEntry.fixedObj.key,
            display: propEntry.fixedObj.display,
          });
        }
        const premiseAtom: IRAtom = {
          kind: 'IS_A',
          subject: xVar,
          typeKey,
          typeDisplay: typeDisp,
          polarity: 'POSITIVE',
        };
        const conclusionAtom: IRAtom = {
          kind: 'PRED',
          predKey: propEntry.predKey,
          predDisplay: propEntry.predDisplay,
          args: concArgs,
          polarity: 'POSITIVE',
          arabicRoot: null,
          grounded: true,
        };
        const formalNotation = `∀x: ${formatIRAtom(premiseAtom)} ⇒_defeasible ${formatIRAtom(conclusionAtom)}`;
        const arObjPart = propEntry.fixedObj ? `، ${propEntry.fixedObj.display}` : '';
        const arabicAlgebraNotation = `∀س: (س ∈ ${typeDisp}) ⟹ ${propEntry.predDisplay}(س${arObjPart})`;

        const inducedRule: IRRuleNode = {
          kind: 'RULE',
          id: ruleId,
          modality: 'DEFEASIBLE',
          forallVars: ['x'],
          premises: [premiseAtom],
          conclusion: conclusionAtom,
          rawText: `Induced law (${witnesses.length} witnesses: ${witnesses.join(', ')}; 0 counterexamples): Most ${typeDisp} ${propEntry.predDisplay}${propEntry.fixedObj ? ` ${propEntry.fixedObj.display}` : ''}`,
          language: 'en',
        };

        workingRules.push(inducedRule);
        discovered.push({
          rule: inducedRule,
          patternKind: 'CLASS_PROPERTY_DEFEASIBLE',
          supportCount: witnesses.length,
          counterexampleCount: 0,
          witnesses,
          formalNotation,
          arabicAlgebraNotation,
        });
      }
    }
  }

  // 3. Schema 2: 2-Hop Relational Composition Induction (≥ 2 witnesses, 0 counterexamples)
  const relKeys = Array.from(posBinary.keys());
  for (const r1 of relKeys) {
    if (discovered.length >= maxNew) break;
    const edges1 = posBinary.get(r1) ?? [];
    for (const r2 of relKeys) {
      if (discovered.length >= maxNew) break;
      const edges2 = posBinary.get(r2) ?? [];

      // Compute join chains (a, b, c) where R1(a,b) ∧ R2(b,c) and a ≠ c
      const chains: Array<{ aKey: string; aDisp: string; bDisp: string; cKey: string; cDisp: string }> = [];
      const seenPairs = new Set<string>();
      for (const e1 of edges1) {
        for (const e2 of edges2) {
          if (e1.bKey === e2.aKey && e1.aKey !== e2.bKey) {
            const pairKey = `${e1.aKey}|${e2.bKey}`;
            if (!seenPairs.has(pairKey)) {
              seenPairs.add(pairKey);
              chains.push({
                aKey: e1.aKey,
                aDisp: e1.aDisplay,
                bDisp: e1.bDisplay,
                cKey: e2.bKey,
                cDisp: e2.bDisplay,
              });
            }
          }
        }
      }
      if (chains.length < 2) continue;

      for (const r3 of relKeys) {
        if (discovered.length >= maxNew) break;
        if (ruleAlreadyCovers2Hop(workingRules, r1, r2, r3)) continue;

        const edges3 = posBinary.get(r3) ?? [];
        const pos3Set = new Set(edges3.map((e) => `${e.aKey}|${e.bKey}`));
        const neg3Set = negBinary.get(r3);

        const witnesses: string[] = [];
        let counterexamples = 0;
        for (const ch of chains) {
          const pk = `${ch.aKey}|${ch.cKey}`;
          if (neg3Set?.has(pk)) {
            counterexamples++;
          } else if (pos3Set.has(pk)) {
            witnesses.push(`(${ch.aDisp}→${ch.bDisp}→${ch.cDisp})`);
          }
        }

        if (witnesses.length >= 2 && counterexamples === 0) {
          const ruleId = `IRR-IND-${nextIndIndex++}`;
          const vx: IRTerm = { kind: 'VAR', name: '?x' };
          const vy: IRTerm = { kind: 'VAR', name: '?y' };
          const vz: IRTerm = { kind: 'VAR', name: '?z' };
          const r1Disp = edges1[0]?.relDisplay ?? r1;
          const r2Disp = edges2[0]?.relDisplay ?? r2;
          const r3Disp = edges3[0]?.relDisplay ?? r3;
          const p1: IRAtom = {
            kind: 'PRED',
            predKey: r1,
            predDisplay: r1Disp,
            args: [vx, vy],
            polarity: 'POSITIVE',
            arabicRoot: null,
            grounded: true,
          };
          const p2: IRAtom = {
            kind: 'PRED',
            predKey: r2,
            predDisplay: r2Disp,
            args: [vy, vz],
            polarity: 'POSITIVE',
            arabicRoot: null,
            grounded: true,
          };
          const conc: IRAtom = {
            kind: 'PRED',
            predKey: r3,
            predDisplay: r3Disp,
            args: [vx, vz],
            polarity: 'POSITIVE',
            arabicRoot: null,
            grounded: true,
          };
          const formalNotation = `∀?x,?y,?z: ${formatIRAtom(p1)} ∧ ${formatIRAtom(p2)} ⇒ ${formatIRAtom(conc)}`;
          const arabicAlgebraNotation = `∀س،ص،ع: (${r1Disp}(س،ص) ∧ ${r2Disp}(ص،ع)) ⟹ ${r3Disp}(س،ع)`;

          const inducedRule: IRRuleNode = {
            kind: 'RULE',
            id: ruleId,
            modality: 'STRICT',
            forallVars: ['?x', '?y', '?z'],
            premises: [p1, p2],
            conclusion: conc,
            rawText: `Induced relational law (${witnesses.length} witnesses; 0 counterexamples): ${formalNotation}`,
            language: 'en',
          };

          workingRules.push(inducedRule);
          discovered.push({
            rule: inducedRule,
            patternKind: 'RELATIONAL_COMPOSITION_2HOP',
            supportCount: witnesses.length,
            counterexampleCount: 0,
            witnesses,
            formalNotation,
            arabicAlgebraNotation,
          });
        }
      }
    }
  }

  // 4. Schema 3: Exact 1D Numeric Threshold Induction (Scientific Law Synthesis)
  //    Given numeric attributes attr(x) = v and ground observations P(x) / ¬P(x):
  //    if positive & negative observations are strictly separated (maxPos < minNeg or maxNeg < minPos)
  //    with ≥ 3 total distinct entities and 0 misclassifications, induce:
  //      ∀?x: attr(?x) < θ ⇒ P(?x)  (or attr(?x) > θ ⇒ P(?x))
  const attrValuesByAttr = new Map<string, Map<string, { val: number; display: string }>>();
  for (const af of input.irAttrFacts ?? []) {
    if (af.entity.kind !== 'CONST') continue;
    analyzedFactCount++;
    const eKey = normalizeEntityKey(af.entity.key, af.entity.display);
    let m = attrValuesByAttr.get(af.attr);
    if (!m) {
      m = new Map<string, { val: number; display: string }>();
      attrValuesByAttr.set(af.attr, m);
    }
    m.set(eKey, { val: af.value, display: af.entity.display || eKey });
  }

  for (const [attr, entMap] of attrValuesByAttr.entries()) {
    if (discovered.length >= maxNew) break;
    if (entMap.size < 3) continue;

    for (const [sig, propEntry] of posProps.entries()) {
      if (discovered.length >= maxNew) break;
      const negSet = negProps.get(sig);
      if (!negSet || negSet.size === 0) continue;
      if (ruleAlreadyCoversThreshold(workingRules, attr, propEntry.predKey, propEntry.fixedObj?.key)) {
        continue;
      }

      const posSamples: Array<{ key: string; disp: string; val: number }> = [];
      const negSamples: Array<{ key: string; disp: string; val: number }> = [];

      for (const [eKey, rec] of entMap.entries()) {
        const isPos = propEntry.entities.has(eKey);
        const isNeg = negSet.has(eKey);
        if (isPos && isNeg) continue;
        if (isPos) posSamples.push({ key: eKey, disp: rec.display, val: rec.val });
        else if (isNeg) negSamples.push({ key: eKey, disp: rec.display, val: rec.val });
      }

      if (posSamples.length === 0 || negSamples.length === 0) continue;
      if (posSamples.length + negSamples.length < 3) continue;

      let minPos = posSamples[0].val;
      let maxPos = posSamples[0].val;
      for (const s of posSamples) {
        if (s.val < minPos) minPos = s.val;
        if (s.val > maxPos) maxPos = s.val;
      }
      let minNeg = negSamples[0].val;
      let maxNeg = negSamples[0].val;
      for (const s of negSamples) {
        if (s.val < minNeg) minNeg = s.val;
        if (s.val > maxNeg) maxNeg = s.val;
      }

      let sepOp: 'lt' | 'gt' | null = null;
      let threshold = 0;
      if (maxPos < minNeg) {
        sepOp = 'lt';
        threshold = pickExactSeparatingThreshold(maxPos, minNeg);
      } else if (maxNeg < minPos) {
        sepOp = 'gt';
        threshold = pickExactSeparatingThreshold(maxNeg, minPos);
      }
      if (!sepOp) continue;

      const ruleId = `IRR-IND-${nextIndIndex++}`;
      const vx: IRTerm = { kind: 'VAR', name: '?x' };
      const concArgs: IRTerm[] = [vx];
      if (propEntry.fixedObj) {
        concArgs.push({
          kind: 'CONST',
          key: propEntry.fixedObj.key,
          display: propEntry.fixedObj.display,
        });
      }
      const attrConstraint: IRAttrConstraint = {
        attr,
        op: sepOp,
        lhs: vx,
        rhs: {
          kind: 'CONST',
          key: String(threshold),
          display: String(threshold),
          numericValue: threshold,
        },
      };
      const conclusionAtom: IRAtom = {
        kind: 'PRED',
        predKey: propEntry.predKey,
        predDisplay: propEntry.predDisplay,
        args: concArgs,
        polarity: 'POSITIVE',
        arabicRoot: null,
        grounded: true,
      };
      const opSym = sepOp === 'lt' ? '<' : '>';
      const formalNotation = `∀?x: ${attr}(?x) ${opSym} ${threshold} ⇒ ${formatIRAtom(conclusionAtom)}`;
      const arAttr = formatAttrDisplay(attr, 'ar');
      const arObjPart = propEntry.fixedObj ? `، ${propEntry.fixedObj.display}` : '';
      const arabicAlgebraNotation = `∀س: (${arAttr}(س) ${opSym} ${threshold}) ⟹ ${propEntry.predDisplay}(س${arObjPart})`;
      const witnesses = [
        ...posSamples.map((s) => `${s.disp}(${s.val})+`),
        ...negSamples.map((s) => `${s.disp}(${s.val})−`),
      ];

      const inducedRule: IRRuleNode = {
        kind: 'RULE',
        id: ruleId,
        modality: 'STRICT',
        forallVars: ['?x'],
        premises: [],
        attrConstraints: [attrConstraint],
        conclusion: conclusionAtom,
        rawText: `Induced threshold law (${witnesses.length} observations: ${witnesses.join(', ')}; 0 misclassifications): ${formalNotation}`,
        language: 'en',
      };

      workingRules.push(inducedRule);
      discovered.push({
        rule: inducedRule,
        patternKind: 'NUMERIC_THRESHOLD_LAW',
        supportCount: posSamples.length + negSamples.length,
        counterexampleCount: 0,
        witnesses,
        formalNotation,
        arabicAlgebraNotation,
      });
    }
  }

  return {
    discovered,
    updatedIRRules: workingRules,
    analyzedFactCount,
  };
}
