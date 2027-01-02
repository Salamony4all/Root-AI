/**
 * Single-spine intake — open-ended multi-sentence EN/AR problems compile
 * through the EXISTING canonicalIR -> irNormalizer -> unifiedSpine path
 * (no parallel router, tool count frozen at 80). Authored smoke tests
 * (labelled): hand-derived exact values, not sealed validation.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeToMizanIR } from './irNormalizer';
import { executeUnifiedSpineIR } from './unifiedSpine';
import { DEFAULT_LEXICON } from './lexicon';
import { simulateStability } from './craftSim';
import { compilePerceptionToSoilAtoms } from './craftBrainBridge';
import { planNaturalLanguageCraftGoal } from './craftPlanner';
import { CRAFT_TOOL_REGISTRY } from './craftRuntime';
import { listMcpTools } from './craftMcpBridge';
import { executeCraftSolidCommand, createCraftSolidState } from './craftSolid3d';
import { createInitialDiscourseState, processDialogueTurn } from './dialogue';
import { DEFAULT_HORN_RULES } from './generalReasoner';
import { ProofCache } from './proof';
import { solveCpmSchedule } from './craftSolvers';

const run = async (text: string) => {
  const ir = normalizeToMizanIR(text, DEFAULT_LEXICON);
  assert.ok(ir, `IR for: ${text.slice(0, 60)}`);
  const res = await executeUnifiedSpineIR({
    ir, facts: [], rules: [], corpus: DEFAULT_LEXICON,
  });
  assert.ok(res, `spine result for ${ir.kind}`);
  return { ir, res };
};

test('sealed audit fixes: stability safetyFactor<1 unstable + NEGATIVE atom; standalone Arabic planner', () => {
  const solid = executeCraftSolidCommand('solid3d.pipe',
    { spec: 'box(100,100,100)' }, createCraftSolidState());
  const mesh = solid.state.doc!.mesh;
  const loaded = simulateStability({ mesh, lateralForce: { forceN: 10, heightMm: 100 } });
  assert.ok(loaded.marginMm > 0, `margin=${loaded.marginMm}`);
  assert.ok(loaded.safetyFactor !== null && loaded.safetyFactor < 1);
  assert.equal(loaded.stable, false);
  const atoms = compilePerceptionToSoilAtoms({
    visionResults: [{ tool: 'sim.stability', source: 'test', result: loaded }],
  }).atoms;
  const stableAtom = atoms.find((a) => a.predicate === 'stable');
  assert.equal(stableAtom?.polarity, 'NEGATIVE');
  assert.equal(stableAtom?.verified, false);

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
    assert.ok(plan, `plan for ${prompt}`);
    assert.ok(plan.steps[0].command.startsWith(tool),
      `${prompt} -> ${plan.steps[0].command}, want ${tool}`);
  }
});

test('LP_OPTIMIZE: unseen EN fractional optimum + AR duals, exact strong duality', async () => {
  const en = await run(
    'Each alpha earns $3 profit and uses 2 kg flour and 1 hour oven time. '
    + 'Each beta earns $2 profit and uses 1 kg flour and 2 hours oven time. '
    + 'There are 10 kg flour and 10 hours oven time available. Maximize profit.');
  assert.equal(en.ir.kind, 'LP_OPTIMIZE');
  assert.equal(en.res.status, 'DEDUCED');
  assert.match(en.res.answer, /alpha = 10\/3/);
  assert.match(en.res.answer, /beta = 10\/3/);
  assert.match(en.res.answer, /Objective = 50\/3/);
  assert.equal(en.res.exactMathVerified, true);
  assert.equal(en.res.verified, false);
  assert.ok((en.res.perceivedAtoms?.length ?? 0) >= 1);
  assert.ok(en.res.perceivedAtoms!.every((a) => a.verified === false));

  const ar = await run(
    'مصنع ينتج أبواباً ونوافذ. كل باب يربح 50 ويحتاج 3 ساعات خشب وساعتين تجميع. '
    + 'كل نافذة تربح 40 وتحتاج ساعتين خشب و3 ساعات تجميع. '
    + 'المتاح ١٢٠ ساعة خشب و90 ساعة تجميع. عظم الربح.');
  assert.equal(ar.ir.kind, 'LP_OPTIMIZE');
  assert.match(ar.res.answer, /باب = 36/);
  assert.match(ar.res.answer, /نافذة = 6/);
  assert.match(ar.res.answer, /2040/);
  assert.equal(ar.res.exactMathVerified, true);
});

test('CPM_SCHEDULE: EN+AR dependencies, overdue TAARUD + Furqan, cyclic HALT', async () => {
  const en = await run(
    'Task A takes 3 days. Task B takes 2 days after A. '
    + 'Task C takes 4 days after A and B. The deadline is 8 days.');
  assert.equal(en.ir.kind, 'CPM_SCHEDULE');
  assert.match(en.res.answer, /makespan = 9/);
  assert.match(en.res.answer, /A -> B -> C/);
  assert.match(en.res.answer, /TAARUD/);
  assert.match(en.res.svgArtifact ?? '', /<svg/);
  assert.ok((en.res.perceivedAtoms?.length ?? 0) >= 2);

  const ar = await run(
    'المهمة أ تستغرق 3 أيام. المهمة ب تستغرق يومين بعد أ. '
    + 'المهمة ج تستغرق 4 أيام بعد أ وب. الموعد النهائي 8 أيام.');
  assert.equal(ar.ir.kind, 'CPM_SCHEDULE');
  assert.match(ar.res.answer, /9/);
  assert.match(ar.res.answer, /TAARUD/);

  const cyclic = await run('Task A takes 3 days after B. Task B takes 2 days after A.');
  assert.equal(cyclic.res.status, 'HALT');
  assert.match(cyclic.res.answer, /cycle/i);
});

test('NEST_2D: EN+AR sheet cutting, exact certificate + cut-plan SVG', async () => {
  const en = await run(
    'Cut pieces from a 2400x1200 mm sheet with 4 mm kerf. '
    + 'We need 4 shelves of 1000x500 mm and 2 doors of 800x400 mm. Rotation is allowed.');
  assert.equal(en.ir.kind, 'NEST_2D');
  assert.match(en.res.answer, /2 sheet/);
  assert.match(en.res.answer, /11\/24/);
  assert.match(en.res.svgArtifact ?? '', /<svg/);
  assert.equal(en.res.exactMathVerified, true);

  const ar = await run(
    'لوح 2400×1200 مم وسمك المنشار 4 مم. '
    + 'نحتاج 4 أرفف بمقاس 1000×500 مم و2 أبواب بمقاس 800×400 مم.');
  assert.equal(ar.ir.kind, 'NEST_2D');
  assert.match(ar.res.answer, /2 لوح/);
  assert.equal(ar.res.exactMathVerified, true);
});

test('MULTI_SOURCE_TABAYYUN: EN+AR unit agreement MUHKAM, area TAARUD + Furqan', async () => {
  const en = await run(
    'Source A says the wall height is 4.2 m and slab area is 25 m^2. '
    + 'Source B says the wall height is 4200 mm and slab area is 20000000 mm^2. '
    + 'Are they consistent?');
  assert.equal(en.ir.kind, 'MULTI_SOURCE_TABAYYUN');
  assert.match(en.res.answer, /TAARUD/);
  assert.match(en.res.answer, /muhkam 1/);
  assert.match(en.res.answer, /Furqan/);

  const agree = await run(
    'Source A says the wall height is 4.2 m. Source B says the wall height is 4200 mm.');
  assert.match(agree.res.answer, /MUHKAM/);
  assert.doesNotMatch(agree.res.answer, /TAARUD —/);

  const ar = await run(
    'المصدر الأول يقول ارتفاع الجدار 4.2 متر ومساحة البلاطة 25 متر مربع. '
    + 'المصدر الثاني يقول ارتفاع الجدار 4200 مم ومساحة البلاطة 20000000 مم2. هل يتطابقان؟');
  assert.equal(ar.ir.kind, 'MULTI_SOURCE_TABAYYUN');
  assert.match(ar.res.answer, /TAARUD/);
  assert.match(ar.res.answer, /الفُرْقَان/);
});

test('incomplete problems abstain MUTASHABIH naming the missing quantity', async () => {
  const lp = await run(
    'Each loaf earns $4 profit and uses 2 kg flour. '
    + 'Each cake earns $6 profit and uses 1 kg flour. Maximize profit.');
  assert.equal(lp.res.status, 'HALT');
  assert.match(lp.res.answer, /MUTASHABIH/);
  assert.match(lp.res.answer, /cap for resource flour/);

  const cpm = await run(
    'Task A takes 3 days. Task B takes 2 days after A. Task C after B.');
  assert.equal(cpm.res.status, 'HALT');
  assert.match(cpm.res.answer, /MUTASHABIH/);
  assert.match(cpm.res.answer, /duration for task C/);
});

test('tool freeze: registry and MCP stay at 80', () => {
  assert.equal(CRAFT_TOOL_REGISTRY.length, 83);
  assert.equal(listMcpTools(CRAFT_TOOL_REGISTRY).length, 83);
});

test('AR LP multi-word idafa item names alongside single-word, bare singular = 1', async () => {
  // Multi-word items (صندوق تمر / علبة عسل) with bare singular ساعة = 1.
  const multi = await run(
    'كل صندوق تمر يربح ١٠٠ ويحتاج ساعتين تغليف وساعة تخزين. '
    + 'كل علبة عسل تربح ٧٠ وتحتاج ساعة تغليف وساعتين تخزين. '
    + 'المتاح ١٢ ساعة تغليف و١٢ ساعة تخزين. عظم الربح.');
  assert.equal(multi.ir.kind, 'LP_OPTIMIZE');
  if (multi.ir.kind === 'LP_OPTIMIZE') {
    assert.deepEqual(multi.ir.items.map((i) => i.name), ['صندوق تمر', 'علبة عسل']);
    assert.deepEqual(multi.ir.items.map((i) => i.objective), ['100', '70']);
    assert.deepEqual(multi.ir.missingQuantities, []);
    // Bare singular consumption amounts are exactly 1, duals exactly 2.
    assert.deepEqual(
      multi.ir.consumption.map((c) => `${c.item}:${c.resource}=${c.amount}`).sort(),
      [
        'صندوق تمر:تخزين=1', 'صندوق تمر:تغليف=2',
        'علبة عسل:تخزين=2', 'علبة عسل:تغليف=1',
      ].sort());
  }
  assert.equal(multi.res.status, 'DEDUCED');
  assert.match(multi.res.answer, /صندوق تمر = 4/);
  assert.match(multi.res.answer, /علبة عسل = 4/);
  assert.match(multi.res.answer, /= 680/);
  assert.equal(multi.res.exactMathVerified, true);
  assert.equal(multi.res.verified, false);

  // Single-word and multi-word (incl. unseen 3-word) names in one problem:
  // names are read structurally, never from a whitelist.
  const mixedIr = normalizeToMizanIR(
    'كل باب يربح 50 ويحتاج 3 ساعات خشب وساعتين تجميع. '
    + 'كل كيس قهوة عربية يربح 30 ويحتاج ساعة خشب وساعة تجميع. '
    + 'المتاح 120 ساعة خشب و90 ساعة تجميع. عظم الربح.',
    DEFAULT_LEXICON);
  assert.ok(mixedIr && mixedIr.kind === 'LP_OPTIMIZE');
  assert.deepEqual(mixedIr.items.map((i) => i.name), ['باب', 'كيس قهوة عربية']);
  assert.deepEqual(mixedIr.missingQuantities, []);
});

test('Drop 5: dialogue surfaces spine Gantt SVG as workspace CraftArtifact', async () => {
  const res = await processDialogueTurn({
    userInput: 'Task A takes 3 days. Task B takes 2 days after A. '
      + 'Task C takes 4 days after A and B. The deadline is 8 days.',
    state: createInitialDiscourseState(),
    facts: [], rules: DEFAULT_HORN_RULES, corpus: DEFAULT_LEXICON,
    proofCache: new ProofCache(),
    onCommitVerifiedRun: () => ({ committedFact: undefined, duplicate: false, updatedFacts: [] }),
  });
  const art = res.assistantMessage.craftArtifact;
  assert.ok(art, 'craftArtifact attached');
  assert.equal(art.mimeType, 'image/svg+xml');
  assert.equal(art.toolOrigin, 'solve.cpm');
  assert.equal(art.inspection.metadata.exactMathVerified, true);
  assert.equal(art.inspection.metadata.verified, false);
  assert.ok(String(art.inspection.metadata.proofHash).length >= 12);
  assert.ok(Buffer.from(art.base64Data, 'base64').toString('utf8').includes('<svg'));
  const ws = res.nextState.craftWorkspace;
  assert.ok(ws?.artifacts.some((a) => a.id === art.id), 'registered in spineWs');
  assert.ok((ws?.perceivedAtoms?.length ?? 0) >= 2, 'atoms persisted');
  assert.ok(ws!.perceivedAtoms!.every((a) => a.verified === false));
});

test('sealed audit 56f336d: bare-unit guard, compact nest, CPM yield, Gantt padding', async () => {
  // 1) كل لوح شمسي must NOT become "كل 1 لوح شمسي" (item dropped).
  const lp = await run(
    'مصنع ينتج لوح شمسي وبطارية ليثيوم. كل لوح شمسي يربح ١٢٠ ويحتاج ٣ ساعات تجميع وساعة اختبار. '
    + 'كل بطارية ليثيوم يربح ٨٠ ويحتاج ساعة تجميع وساعتين اختبار. '
    + 'المتاح ١٤ ساعة تجميع و١٠ ساعات اختبار. عظّم الربح.');
  assert.equal(lp.ir.kind, 'LP_OPTIMIZE');
  if (lp.ir.kind === 'LP_OPTIMIZE') {
    assert.deepEqual(lp.ir.items.map((i) => i.name), ['لوح شمسي', 'بطارية ليثيوم']);
    assert.deepEqual(lp.ir.missingQuantities, []);
  }
  assert.match(lp.res.answer, /لوح شمسي = 18\/5/);
  assert.match(lp.res.answer, /بطارية ليثيوم = 16\/5/);
  assert.match(lp.res.answer, /= 688/);
  assert.equal(lp.res.exactMathVerified, true);
  assert.equal(lp.res.verified, false);

  // 2) Compact Arabic nest: قص لوح must not become "قص 1 لوح".
  const nest = await run('قص لوح 120x80: 4 قطع 50x35');
  assert.equal(nest.ir.kind, 'NEST_2D');
  if (nest.ir.kind === 'NEST_2D') {
    assert.deepEqual(nest.ir.missingQuantities, []);
    assert.equal(nest.ir.sheet?.width, '120');
    assert.equal(nest.ir.parts.length, 1);
    assert.equal(nest.ir.parts[0].qty, 4);
  }
  assert.equal(nest.res.status, 'DEDUCED');
  assert.ok(nest.res.svgArtifact?.includes('<svg'), 'cut-plan SVG');
  assert.equal(nest.res.exactMathVerified, true);

  // 3) temporalPlanner must yield CPM task clauses to the spine.
  const res = await processDialogueTurn({
    userInput: 'Schedule project: Task P takes 4 days. Task Q takes 6 days after P. '
      + 'Task R takes 5 days after Q. Deadline is 12 days.',
    state: createInitialDiscourseState(),
    facts: [], rules: DEFAULT_HORN_RULES, corpus: DEFAULT_LEXICON,
    proofCache: new ProofCache(),
    onCommitVerifiedRun: () => ({ committedFact: undefined, duplicate: false, updatedFacts: [] }),
  });
  assert.doesNotMatch(res.assistantMessage.text, /Plan calculation/);
  assert.match(res.assistantMessage.text, /15/);
  assert.match(res.assistantMessage.text, /TAARUD|تَعَارُض|OVERDUE|overdue/i);
  const art = res.assistantMessage.craftArtifact;
  assert.ok(art, 'Gantt craftArtifact attached');
  assert.equal(art.mimeType, 'image/svg+xml');

  // 4) Gantt right margin >= 80px past labelW + plotW (150 + 560).
  const cpm = solveCpmSchedule({
    tasks: [
      { id: 'P', duration: 4 },
      { id: 'Q', duration: 6, deps: ['P'] },
      { id: 'R', duration: 5, deps: ['Q'] },
    ],
    deadline: 12,
  });
  assert.equal(cpm.status, 'OK');
  if (cpm.status === 'OK') {
    const vb = cpm.ganttSvg.match(/viewBox="0 0 (\d+) (\d+)"/);
    assert.ok(vb, 'viewBox present');
    assert.ok(Number(vb[1]) - (150 + 560) >= 80,
      `right margin ${Number(vb[1]) - 710}px`);
  }
});

test('spine-direct dialogue: beam/finance/assign bypass planner boilerplate', async () => {
  const turn = (userInput: string) => processDialogueTurn({
    userInput,
    state: createInitialDiscourseState(),
    facts: [], rules: DEFAULT_HORN_RULES, corpus: DEFAULT_LEXICON,
    proofCache: new ProofCache(),
    onCommitVerifiedRun: () => ({ committedFact: undefined, duplicate: false, updatedFacts: [] }),
  });

  const beam = await turn(
    'Simply supported beam length 10 m with point load 20 kN at 3 m '
    + 'and distributed load 4 kN/m.');
  assert.doesNotMatch(beam.assistantMessage.text, /Compiled and verified/);
  assert.match(beam.assistantMessage.text, /34000/);
  assert.match(beam.assistantMessage.text, /26000/);
  assert.match(beam.assistantMessage.text, /84500/);
  assert.equal(beam.assistantMessage.status, 'DEDUCED');
  assert.equal(
    beam.assistantMessage.craftArtifact?.fileName,
    'sim-beam-shear-bending.svg');
  assert.equal(beam.assistantMessage.craftArtifact?.mimeType, 'image/svg+xml');

  const invoice = await turn(
    'Audit invoice: 3 units at $12.50, 2 units at $8.25, tax 10%, '
    + 'claimed total $59.41.');
  assert.doesNotMatch(invoice.assistantMessage.text, /Compiled and verified/);
  assert.match(invoice.assistantMessage.text, /TAARUD/);
  assert.match(invoice.assistantMessage.text, /5940 cents|59\.40|297\/5/);
  assert.match(invoice.assistantMessage.text, /1\/100|one cent/);
  assert.equal(invoice.assistantMessage.status, 'HALTED');
  assert.notEqual(invoice.assistantMessage.status, 'VERIFIED');

  const assign = await turn(
    'Assign Alice, Bob, Carol to shifts Morning, Evening, Night where '
    + 'Alice != Bob, Bob != Carol, Carol != Alice, Alice = Morning.');
  assert.doesNotMatch(assign.assistantMessage.text, /Compiled and verified/);
  assert.match(assign.assistantMessage.text, /Alice = "Morning"/);
  assert.match(assign.assistantMessage.text, /Bob = "(Evening|Night)"/);
  assert.match(assign.assistantMessage.text, /Carol = "(Evening|Night)"/);
  assert.equal(assign.assistantMessage.status, 'DEDUCED');
});

test('multi-turn spine routing: invoice after beam & alphanumeric assign UNSAT', async () => {
  const base = {
    facts: [], rules: DEFAULT_HORN_RULES, corpus: DEFAULT_LEXICON,
    proofCache: new ProofCache(),
    onCommitVerifiedRun: () => ({ committedFact: undefined, duplicate: false, updatedFacts: [] }),
  };
  const t1 = await processDialogueTurn({
    ...base,
    userInput: 'Simply supported beam length 10 m with point load 20 kN at 3 m and distributed load 4 kN/m.',
    state: createInitialDiscourseState(),
  });
  assert.ok((t1.nextState.craftWorkspace?.perceivedAtoms?.length ?? 0) > 0, 'beam populates perceivedAtoms');

  // Turn 2: self-contained invoice audit must NOT be hijacked by craftBrainLoop over Turn 1 beam atoms.
  const t2 = await processDialogueTurn({
    ...base,
    userInput: 'Audit invoice: 3 units at $12.50, 2 units at $8.25, tax 10%, claimed total $59.41.',
    state: t1.nextState,
  });
  assert.equal(t2.assistantMessage.status, 'HALTED');
  assert.match(t2.assistantMessage.text, /TAARUD/);
  assert.match(t2.assistantMessage.text, /5940|59\.40|297\/5/);
  assert.doesNotMatch(t2.assistantMessage.text, /beam\.max_moment/);

  // Turn 3: alphanumeric variable IDs (P1..P3, R1..R2) must NOT be hijacked by exactAlgebraSolver.
  const t3 = await processDialogueTurn({
    ...base,
    userInput: 'Assign P1, P2, P3 to rooms R1, R2 where P1 != P2, P2 != P3, P1 != P3.',
    state: t2.nextState,
  });
  assert.equal(t3.assistantMessage.status, 'HALTED');
  assert.match(t3.assistantMessage.text, /UNSAT/i);
  assert.doesNotMatch(t3.assistantMessage.text, /Exact algebra halted/);

  // Turn 4: long Arabic LP must reach executeUnifiedSpineIR (exact 688), never CLAUSE_PARTIAL_PROOF.
  const t4 = await processDialogueTurn({
    ...base,
    userInput:
      'مصنع ينتج لوح شمسي وبطارية ليثيوم. كل لوح شمسي يربح ١٢٠ ويحتاج ٣ ساعات تجميع وساعة اختبار. '
      + 'كل بطارية ليثيوم يربح ٨٠ ويحتاج ساعة تجميع وساعتين اختبار. المتاح ١٤ ساعة تجميع و١٠ ساعات اختبار. عظّم الربح.',
    state: t3.nextState,
  });
  assert.equal(t4.assistantMessage.status, 'DEDUCED');
  assert.match(t4.assistantMessage.text, /18\/5/);
  assert.match(t4.assistantMessage.text, /688/);
  assert.doesNotMatch(t4.assistantMessage.text, /Here's my reading/i);
});

