/**
 * Core Consolidation Phase 1 — bidirectional MizanIR <-> SoilAtom
 * bridge + perceived read-through in the ONE existing spine.
 * Authored smoke tests (labelled), not sealed validation. Prior
 * stability/Arabic/spine-intake work (f0b95ec) is regression-checked
 * here, not re-implemented.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  mizanIrToSoilAtoms, situationStateToSoilAtoms, type SoilAtom,
} from './soilIr';
import { analyzeTabayyun } from './tabayyun';
import { executeUnifiedSpineIR } from './unifiedSpine';
import { normalizeToMizanIR } from './irNormalizer';
import { createEmptySituationState } from './situationEngine';
import { DEFAULT_LEXICON } from './lexicon';
import { simulateStability } from './craftSim';
import { compilePerceptionToSoilAtoms } from './craftBrainBridge';
import { planNaturalLanguageCraftGoal } from './craftPlanner';
import { CRAFT_TOOL_REGISTRY } from './craftRuntime';
import { listMcpTools } from './craftMcpBridge';
import { executeCraftSolidCommand, createCraftSolidState } from './craftSolid3d';
import type { MizanIR } from './canonicalIR';

const perceivedHeight = (value: number, unit: string): SoilAtom => ({
  id: 'PERC-1', root: 'ر-ف-ع', wazn: 'ATTR_VALUE', predicate: 'height',
  args: ['tower'], polarity: 'POSITIVE', verified: false,
  provenance: {
    tier: 'STRUCTURED', source: 'vision.calibrate_3d',
    claim: `tower height measured ${value} ${unit}`,
  },
  attr: { name: 'height', value, unit, uncertainty: 62 },
});

test('prior sealed fixes hold: stability SF<1 unstable; Arabic planner standalone', () => {
  const solid = executeCraftSolidCommand('solid3d.pipe',
    { spec: 'box(100,100,100)' }, createCraftSolidState());
  const loaded = simulateStability({
    mesh: solid.state.doc!.mesh,
    lateralForce: { forceN: 10, heightMm: 100 },
  });
  assert.ok(loaded.marginMm > 0 && (loaded.safetyFactor ?? 1) < 1);
  assert.equal(loaded.stable, false);
  const atoms = compilePerceptionToSoilAtoms({
    visionResults: [{ tool: 'sim.stability', source: 'test', result: loaded }],
  }).atoms;
  assert.equal(atoms.find((a) => a.predicate === 'stable')?.polarity, 'NEGATIVE');

  const cases: Array<[string, string]> = [
    ['حل برمجة خطية لتعظيم الربح', 'solve.lp'],
    ['تقليل التكلفة', 'solve.lp'],
    ['احسب المسار الحرج ومخطط جانت للمشروع', 'solve.cpm'],
    ['تقطيع الألواح ثنائي الأبعاد', 'solve.nest2d'],
    ['احسب مركز الثقل واستقرار المجسم ضد الانقلاب', 'sim.stability'],
    ['تحليل الجمالون وحساب القوى الإنشائية والإجهاد', 'sim.truss2d'],
  ];
  for (const [prompt, tool] of cases) {
    const plan = planNaturalLanguageCraftGoal(prompt, null, false);
    assert.ok(plan?.steps[0].command.startsWith(tool),
      `${prompt} -> ${plan?.steps[0].command}, want ${tool}`);
  }
});

test('situation belief audited against vision measurement via SoilAtoms', () => {
  const sit = createEmptySituationState();
  sit.irAttrFacts = [{
    kind: 'ATTR_FACT', id: 'IRAF-1',
    entity: { kind: 'CONST', key: 'wall', display: 'wall' },
    attr: 'height', value: 4.2, unit: 'm',
    rawText: 'wall height is 4.2 m', language: 'en',
  }];
  const belief = situationStateToSoilAtoms(sit);
  assert.equal(belief.length, 1);
  assert.equal(belief[0].verified, false);
  assert.equal(belief[0].provenance.tier, 'USER');

  const vision = (mm: number): SoilAtom => ({
    id: `VIS-${mm}`, root: 'ر-ف-ع', wazn: 'ATTR_VALUE', predicate: 'height',
    args: ['wall'], polarity: 'POSITIVE', verified: false,
    provenance: {
      tier: 'STRUCTURED', source: 'vision.calibrate_3d',
      claim: `wall height measured ${mm} mm`,
    },
    attr: { name: 'height', value: mm, unit: 'mm' },
  });

  const agree = analyzeTabayyun([...belief, vision(4200)]);
  assert.equal(agree.counts.taarud, 0);
  assert.ok(agree.counts.muhkam >= 1, agree.reportEn);
  assert.equal(agree.verified, false);

  const clash = analyzeTabayyun([...belief, vision(3500)]);
  assert.ok(clash.counts.taarud >= 1, clash.reportEn);
  assert.ok(clash.taarud[0].furqan.questionEn.length > 0);
  assert.ok(clash.taarud[0].furqan.questionAr.length > 0);
});

test('mizanIrToSoilAtoms: facts project, rules/queries fabricate nothing', () => {
  const fact: MizanIR = {
    kind: 'FACT', id: 'F1', provenance: 'user', rawText: 'model is a box',
    language: 'en', anaphora: [],
    atoms: [{
      kind: 'IS_A',
      subject: { kind: 'CONST', key: 'model', display: 'model' },
      typeKey: 'box', typeDisplay: 'box', polarity: 'POSITIVE',
    }],
  };
  const atoms = mizanIrToSoilAtoms(fact);
  assert.equal(atoms.length, 1);
  assert.equal(atoms[0].predicate, 'is_a');
  assert.deepEqual(atoms[0].args, ['model', 'box']);
  assert.equal(atoms[0].verified, false);

  const rule: MizanIR = {
    kind: 'RULE', forallVars: ['x'], premises: [], rawText: 'all x are y',
    language: 'en',
    conclusion: {
      kind: 'IS_A', subject: { kind: 'VAR', name: 'x' },
      typeKey: 'y', typeDisplay: 'y', polarity: 'POSITIVE',
    },
  };
  assert.deepEqual(mizanIrToSoilAtoms(rule), []);
});

test('perceived read-through: ATTR_QUERY + IS_A answered unverified, no certificate', async () => {
  const facts: never[] = [];
  const attrQuery: MizanIR = {
    kind: 'ATTR_QUERY',
    entity: { kind: 'CONST', key: 'tower', display: 'tower' },
    attr: 'height', attrDisplay: 'height',
    rawText: 'What is the height of the tower?', language: 'en',
  };
  const res = await executeUnifiedSpineIR({
    ir: attrQuery, facts, rules: [], corpus: DEFAULT_LEXICON,
    perceivedAtoms: [perceivedHeight(12000, 'mm')],
  });
  assert.ok(res);
  assert.match(res.answer, /12000/);
  assert.match(res.answer, /verified: false/);
  assert.match(res.answer, /vision\.calibrate_3d/);
  assert.equal(res.verified, false);
  assert.equal(res.certificate, undefined);
  assert.equal(facts.length, 0, 'VerifiedFactStore untouched');

  const isAQuery: MizanIR = {
    kind: 'QUERY', queryKind: 'YES_NO', isCopula: true,
    goal: {
      kind: 'IS_A',
      subject: { kind: 'CONST', key: 'model', display: 'model' },
      typeKey: 'box', typeDisplay: 'box', polarity: 'POSITIVE',
    },
    rawText: 'Is the model a box?', language: 'en', anaphora: [],
  };
  const perceivedIsA: SoilAtom = {
    id: 'PERC-2', root: 'ص-ن-د', wazn: 'IS_A', predicate: 'is_a',
    args: ['model', 'box'], polarity: 'POSITIVE', verified: false,
    provenance: {
      tier: 'STRUCTURED', source: 'vision.inverse_fit',
      claim: 'fitted primitive kind=box IoU 0.947',
    },
  };
  const res2 = await executeUnifiedSpineIR({
    ir: isAQuery, facts, rules: [], corpus: DEFAULT_LEXICON,
    perceivedAtoms: [perceivedIsA],
  });
  assert.ok(res2);
  assert.match(res2.answer, /^Yes/);
  assert.equal(res2.verified, false);
  assert.equal(res2.certificate, undefined);

  // Conflicting perceived values: TAARUD halt, never pick a winner.
  const clash = await executeUnifiedSpineIR({
    ir: attrQuery, facts, rules: [], corpus: DEFAULT_LEXICON,
    perceivedAtoms: [perceivedHeight(12000, 'mm'), {
      ...perceivedHeight(9000, 'mm'), id: 'PERC-3',
      provenance: {
        tier: 'STRUCTURED', source: 'vision.measure',
        claim: 'tower height measured 9000 mm',
      },
      attr: { name: 'height', value: 9000, unit: 'mm' },
    }],
  });
  assert.ok(clash);
  assert.equal(clash.status, 'HALT');
  assert.match(clash.answer, /TAARUD/);
});

test('single-spine intake still exact; tool freeze 83', async () => {
  const ir = normalizeToMizanIR(
    'Each alpha earns $3 profit and uses 2 kg flour and 1 hour oven time. '
    + 'Each beta earns $2 profit and uses 1 kg flour and 2 hours oven time. '
    + 'There are 10 kg flour and 10 hours oven time available. Maximize profit.',
    DEFAULT_LEXICON);
  assert.ok(ir);
  assert.equal(ir.kind, 'LP_OPTIMIZE');
  const res = await executeUnifiedSpineIR({
    ir, facts: [], rules: [], corpus: DEFAULT_LEXICON,
  });
  assert.ok(res);
  assert.match(res.answer, /Objective = 50\/3/);
  assert.equal(res.exactMathVerified, true);
  assert.equal(res.verified, false);
  assert.equal(CRAFT_TOOL_REGISTRY.length, 83);
  assert.equal(listMcpTools(CRAFT_TOOL_REGISTRY).length, 83);
});

test('parser fixes: of-resource, Arabic bare singular, attr-of fact', async () => {
  // 1. "hours of assembly" and "hours assembly" are one resource.
  const enIr = normalizeToMizanIR(
    'Each chair earns $30 profit and uses 4 hours of assembly and 2 kg aluminum. '
    + 'Each table earns $50 profit and uses 2 hours assembly and 5 kg of aluminum. '
    + 'Available: 20 hours assembly and 30 kg aluminum. Maximize profit.',
    DEFAULT_LEXICON);
  assert.ok(enIr && enIr.kind === 'LP_OPTIMIZE');
  assert.deepEqual(enIr.resources.map((r) => r.name).sort(), ['aluminum', 'assembly']);
  assert.deepEqual(enIr.missingQuantities, []);
  const enRes = await executeUnifiedSpineIR({
    ir: enIr, facts: [], rules: [], corpus: DEFAULT_LEXICON,
  });
  assert.match(enRes!.answer, /Objective = 325/);
  assert.equal(enRes!.exactMathVerified, true);

  // 2. Natural Arabic bare singular unit = 1 (وساعة خياطة), duals intact.
  const arIr = normalizeToMizanIR(
    'ورشة تصنع حقائب وأحذية. كل حقيبة تربح ٦٠ وتحتاج ساعتين قص وساعة خياطة. '
    + 'كل حذاء يربح ٤٠ ويحتاج ساعة قص وساعتين خياطة. '
    + 'المتاح ١٠ ساعات قص و٨ ساعات خياطة. عظّم الربح.',
    DEFAULT_LEXICON);
  assert.ok(arIr && arIr.kind === 'LP_OPTIMIZE');
  assert.deepEqual(arIr.missingQuantities, []);
  const arRes = await executeUnifiedSpineIR({
    ir: arIr, facts: [], rules: [], corpus: DEFAULT_LEXICON,
  });
  assert.match(arRes!.answer, /حقيبة = 4, حذاء = 2/);
  assert.match(arRes!.answer, /= 320/);
  assert.equal(arRes!.exactMathVerified, true);
  assert.equal(arRes!.verified, false);

  // 3. "The height of the mast is 14.5 m." -> ATTR_FACT -> situation
  //    -> SoilAtoms -> Tabayyun MUHKAM vs 14500 mm, TAARUD vs 12000 mm.
  const factIr = normalizeToMizanIR('The height of the mast is 14.5 m.', DEFAULT_LEXICON);
  assert.ok(factIr && factIr.kind === 'ATTR_FACT');
  assert.equal(factIr.attr, 'height');
  assert.equal(factIr.value, 14.5);
  assert.equal(factIr.unit, 'm');
  const committed = await executeUnifiedSpineIR({
    ir: factIr, facts: [], rules: [], corpus: DEFAULT_LEXICON,
    situationState: createEmptySituationState(),
  });
  assert.ok(committed?.nextSituationState);
  const belief = situationStateToSoilAtoms(committed.nextSituationState);
  assert.equal(belief.length, 1);
  const vision = (mm: number): SoilAtom => ({
    id: `VIS-MAST-${mm}`, root: 'ر-ف-ع', wazn: 'ATTR_VALUE', predicate: 'height',
    args: ['mast'], polarity: 'POSITIVE', verified: false,
    provenance: {
      tier: 'STRUCTURED', source: 'vision.calibrate_3d',
      claim: `mast height measured ${mm} mm`,
    },
    attr: { name: 'height', value: mm, unit: 'mm' },
  });
  const agree = analyzeTabayyun([...belief, vision(14500)]);
  assert.equal(agree.counts.taarud, 0);
  assert.ok(agree.counts.muhkam >= 1, agree.reportEn);
  const clash = analyzeTabayyun([...belief, vision(12000)]);
  assert.ok(clash.counts.taarud >= 1, clash.reportEn);

  assert.equal(CRAFT_TOOL_REGISTRY.length, 83);
  assert.equal(listMcpTools(CRAFT_TOOL_REGISTRY).length, 83);
});
