import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  solveFinanceExact, simulateBeam, solveAssignmentExact,
} from './craftBranches';
import {
  CRAFT_TOOL_REGISTRY, createEmptyCraftWorkspace,
  parseCraftCommandIntent, executeCraftCommand, executeMcpToolCall,
} from './craftRuntime';
import { listMcpTools } from './craftMcpBridge';
import { planNaturalLanguageCraftGoal } from './craftPlanner';
import { compilePerceptionToSoilAtoms } from './craftBrainBridge';
import { normalizeToMizanIR } from './irNormalizer';
import { executeUnifiedSpineIR } from './unifiedSpine';
import { DEFAULT_LEXICON } from './lexicon';
import { parseMessyQuantityClaims } from './clauseParser';
import { runUnifiedCapabilitiesBenchmark } from './frontierBenchmark';

const spine = async (text: string) => {
  const ir = normalizeToMizanIR(text, DEFAULT_LEXICON);
  assert.ok(ir, `no IR for: ${text}`);
  const res = await executeUnifiedSpineIR({
    ir, facts: [], rules: [], corpus: DEFAULT_LEXICON,
  });
  assert.ok(res, `no spine result for ${ir.kind}`);
  return { ir, res };
};

// ------------------------------------------------------------ finance
test('finance: exact cent ledger, 1-cent TAARUD + Furqan, SHA cert', () => {
  const r = solveFinanceExact({
    currency: 'USD',
    lines: [{ label: 'widget', qty: 3, unitPrice: '10.00' }],
    discountPercent: 10, taxPercent: 5, claimedTotal: '28.36',
  });
  assert.equal(r.status, 'TAARUD');
  assert.equal(r.verdict, 'TAARUD');
  assert.equal(r.grossSubtotalExact, '30');
  assert.equal(r.globalDiscountExact, '3');
  assert.equal(r.taxExact, '27/20');
  assert.equal(r.totalCents, '2835');
  assert.equal(r.totalRounded, '567/20');
  assert.equal(r.discrepancies.length, 1);
  assert.equal(r.discrepancies[0].delta, '1/100');
  assert.equal(r.discrepancies[0].isOneCent, true);
  assert.match(r.furqan!.questionEn, /exactly one cent/);
  assert.match(r.furqan!.questionAr, /سنت واحد/);
  assert.equal(r.certificate.centLedgerBalanced, true);
  assert.equal(r.certificate.exactGrossIdentity, true);
  assert.equal(r.exactMathVerified, true);
  assert.equal(r.verified, false);
  assert.match(r.proofSha256, /^[0-9a-f]{64}$/);
  // Deterministic seal.
  const again = solveFinanceExact({
    currency: 'USD',
    lines: [{ label: 'widget', qty: 3, unitPrice: '10.00' }],
    discountPercent: 10, taxPercent: 5, claimedTotal: '28.36',
  });
  assert.equal(again.proofSha256, r.proofSha256);
});

test('finance: MUHKAM ledger, per-line discount/tax, rounding modes', () => {
  const r = solveFinanceExact({
    currency: 'OMR',
    lines: [
      { label: 'chair', qty: 3, unitPrice: 25, discountPercent: 10 },
      { label: 'table', qty: '1/2', unitPrice: '10.01' },
    ],
    taxPercent: 5,
  });
  assert.equal(r.status, 'OK');
  assert.equal(r.verdict, 'MUHKAM');
  // chair net 67.5, table net 5.005 -> 501c half-up; netCents 6750+501
  assert.equal(r.netSubtotalCents, '7251');
  assert.equal(r.certificate.centLedgerBalanced, true);
  assert.equal(
    BigInt(r.netSubtotalCents) - BigInt(r.globalDiscountCents)
      + BigInt(r.taxCents),
    BigInt(r.totalCents));
  const halfEven = solveFinanceExact({
    lines: [{ label: 'x', qty: 1, unitPrice: '0.125' }],
    rounding: 'half-even',
  });
  assert.equal(halfEven.totalCents, '12'); // 12.5c -> 12 (even)
  const halfUp = solveFinanceExact({
    lines: [{ label: 'x', qty: 1, unitPrice: '0.125' }],
  });
  assert.equal(halfUp.totalCents, '13');
  const none = solveFinanceExact({
    lines: [{ label: 'x', qty: 1, unitPrice: '0.125' }],
    rounding: 'none',
  });
  assert.equal(none.status, 'HALT');
});

test('finance: NPV exact rational rate; HALTs never fabricate', () => {
  const r = solveFinanceExact({
    currency: 'USD', cashflows: [-1000, 600, 600], npvPercent: 10,
  });
  assert.equal(r.status, 'OK');
  assert.equal(r.npv!.rate, '1/10');
  assert.equal(r.npv!.npvExact, '5000/121');
  assert.equal(r.npv!.npvRounded, '1033/25');
  assert.equal(r.certificate.npvRecomputed, true);
  const fracRate = solveFinanceExact({
    cashflows: [{ period: 0, amount: -100 }, { period: 2, amount: 121 }],
    npvRate: '0.1',
  });
  assert.equal(fracRate.npv!.npvExact, '0');
  // Missing rate / currency mismatch / empty input all HALT.
  assert.equal(solveFinanceExact({ cashflows: [1, 2] }).status, 'HALT');
  assert.equal(solveFinanceExact({
    currency: 'USD',
    lines: [{ label: 'x', qty: 1, unitPrice: 1, currency: 'EUR' }],
  }).status, 'HALT');
  assert.equal(solveFinanceExact({}).status, 'HALT');
  assert.equal(solveFinanceExact({
    lines: [{ label: 'x', qty: 1 } as never],
  }).status, 'HALT');
  for (const bad of [
    solveFinanceExact({ cashflows: [1, 2] }),
    solveFinanceExact({}),
  ]) {
    assert.equal(bad.verified, false);
    assert.equal(bad.exactMathVerified, false);
    assert.match(bad.proofSha256, /^[0-9a-f]{64}$/);
  }
});

// ------------------------------------------------------------ beam
test('beam: simply-supported point load exact everything + SVG padding', () => {
  const r = simulateBeam({
    support: 'simply-supported', length: '6 m',
    pointLoads: [{ force: '10 kN', position: '3 m' }],
    section: { width: 200, height: 300, unit: 'mm' },
    youngsModulus: '200 GPa', yieldStress: '250 MPa',
  });
  assert.equal(r.status, 'OK');
  assert.equal(r.reactions.leftN, '5000');
  assert.equal(r.reactions.rightN, '5000');
  assert.equal(r.shear.maxAbsN, '5000');
  assert.equal(r.moment.maxAbsNm, '15000');
  assert.equal(r.moment.maxAbsAtM, '3');
  assert.equal(r.stress!.maxAbsMPa, '5');
  assert.equal(r.stress!.utilization, '1/50');
  assert.equal(r.stress!.withinYield, true);
  // PL^3/(48EI) = 1/2000 m exactly
  assert.equal(r.deflection!.maxAbsDownwardM, '1/2000');
  assert.equal(r.deflection!.maxAbsDownwardMm, '1/2');
  assert.equal(r.equilibrium.residual, '0');
  assert.equal(r.equilibrium.sumFyN, '0');
  assert.equal(r.equilibrium.sumMomentNm, '0');
  assert.equal(r.certificate.deflectionBoundaryExact, true);
  assert.equal(r.exactMathVerified, true);
  assert.equal(r.verified, false);
  assert.match(r.proofSha256, /^[0-9a-f]{64}$/);
  // Generous right padding: 900 wide, labels start at x=680.
  assert.match(r.beamSvg, /width="900"/);
  assert.match(r.beamSvg, /x="680"/);
  assert.match(r.beamSvg, /Shear V\(x\)/);
  assert.match(r.beamSvg, /Moment M\(x\)/);
});

test('beam: cantilever UDL + partial UDL + mixed units dimensional', () => {
  const c = simulateBeam({
    support: 'cantilever', length: 3000, lengthUnit: 'mm',
    udl: '5 kN/m',
    section: { width: '100 mm', height: '200 mm' },
    E: '200 GPa',
  });
  assert.equal(c.status, 'OK');
  assert.equal(c.lengthM, '3');
  assert.equal(c.reactions.fixedN, '15000');
  assert.equal(c.reactions.fixedEndMomentNm, '-22500');
  assert.equal(c.reactions.reactionMomentNm, '22500');
  // wL^4/(8EI) tip, exact
  assert.equal(c.deflection!.characteristic[0].label, 'tip');
  assert.equal(c.deflection!.maxAbsAtM, '3');
  assert.equal(c.equilibrium.residual, '0');

  const partial = simulateBeam({
    support: 'simply-supported', length: '4 m',
    udls: [{ intensity: '2 kN/m', from: '1 m', to: '3 m' }],
  });
  assert.equal(partial.status, 'OK');
  assert.equal(partial.totalLoadN, '4000');
  assert.equal(partial.reactions.leftN, '2000');
  assert.equal(partial.reactions.rightN, '2000');
  // M(mid) = 2000*2 - 2000*(2-1.5)... exact: R*x - w*(x-1)^2/2 at x=2
  assert.equal(partial.moment.maxAbsNm, '3000');
  assert.equal(partial.equilibrium.residual, '0');
  // No section/E: stress/deflection absent, not fabricated.
  assert.equal(partial.stress, undefined);
  assert.equal(partial.deflection, undefined);
});

test('beam: dimensional HALTs (wrong unit, outside span, no loads)', () => {
  assert.equal(simulateBeam({
    support: 'simply-supported', length: '6 kN',
    pointLoads: [{ force: '1 kN', position: '1 m' }],
  }).status, 'HALT');
  assert.equal(simulateBeam({
    support: 'simply-supported', length: '6 m',
    pointLoads: [{ force: '1 kN', position: '7 m' }],
  }).status, 'HALT');
  assert.equal(simulateBeam({
    support: 'simply-supported', length: '6 m',
  }).status, 'HALT');
  assert.equal(simulateBeam({
    support: 'propped' as never, length: '6 m',
    pointLoads: [{ force: 1, position: 1 }],
  }).status, 'HALT');
  const halt = simulateBeam({ length: '6 m' });
  assert.equal(halt.verified, false);
  assert.match(halt.beamSvg, /HALT/);
});

// ------------------------------------------------------------ assign
test('assign: feasible certificate re-checked; forward checking prunes', () => {
  const r = solveAssignmentExact({
    variables: { A: [1, 2, 3], B: [1, 2, 3], C: [1, 2, 3] },
    constraints: [
      { id: 'ad', type: 'allDifferent', vars: ['A', 'B', 'C'] },
      { id: 'a-not-1', type: 'notIn', vars: ['A'], values: [1] },
      { id: 'b-before-c', type: 'before', vars: ['B', 'C'] },
    ],
  });
  assert.equal(r.status, 'FEASIBLE');
  assert.equal(r.satisfiable, true);
  assert.equal(r.certificate!.assignmentChecked, true);
  assert.ok(r.certificate!.constraintChecks.every((c) => c.ok));
  const a = r.assignment!;
  assert.equal(new Set([a.A, a.B, a.C]).size, 3);
  assert.notEqual(a.A, 1);
  assert.ok(Number(a.B) < Number(a.C));
  assert.ok(r.search.forwardChecks > 0);
  assert.equal(r.exactMathVerified, true);
  assert.equal(r.verified, false);
  assert.match(r.proofSha256, /^[0-9a-f]{64}$/);
});

test('assign: UNSAT inclusion-minimal witness, redundant excluded', () => {
  const r = solveAssignmentExact({
    variables: { A: [1, 2], B: [1, 2], C: [1, 2] },
    constraints: [
      { id: 'ad', type: 'allDifferent', vars: ['A', 'B', 'C'] },
      { id: 'redundant', type: 'notEqual', vars: ['A', 'B'] },
      { id: 'also-redundant', type: 'notIn', vars: ['A'], values: [3] },
    ],
  });
  assert.equal(r.status, 'UNSAT');
  assert.equal(r.satisfiable, false);
  assert.equal(r.witness!.minimal, true);
  assert.deepEqual(r.witness!.constraintIds, ['ad']);
  assert.equal(r.witness!.removalProofs.length, 1);
  assert.match(
    r.witness!.removalProofs[0].assignmentSha256, /^[0-9a-f]{64}$/);
  assert.equal(r.exactMathVerified, true);
  assert.equal(r.verified, false);

  const empty = solveAssignmentExact({
    variables: { A: [], B: [1] }, constraints: [],
  });
  assert.equal(empty.status, 'UNSAT');
  assert.equal(empty.witness!.emptyDomainVariable, 'A');

  // Unknown variable / unknown type / no variables HALT.
  assert.equal(solveAssignmentExact({
    variables: { A: [1] },
    constraints: [{ type: 'notEqual', vars: ['A', 'Z'] }],
  }).status, 'HALT');
  assert.equal(solveAssignmentExact({
    variables: { A: [1] },
    constraints: [{ type: 'teleport', vars: ['A'] }],
  }).status, 'HALT');
  assert.equal(solveAssignmentExact({}).status, 'HALT');
});

test('assign: table/allowed + order-by-domain-index constraints', () => {
  const r = solveAssignmentExact({
    variables: [
      { id: 'shift', domain: ['mon', 'tue', 'wed'] },
      { id: 'backup', domain: ['mon', 'tue', 'wed'] },
    ],
    constraints: [
      { type: 'before', vars: ['shift', 'backup'] },
      {
        type: 'allowed', vars: ['shift', 'backup'],
        tuples: [['mon', 'wed'], ['tue', 'wed']],
      },
    ],
  });
  assert.equal(r.status, 'FEASIBLE');
  assert.equal(r.assignment!.backup, 'wed');
});

// ------------------------------------------------------------ prose
test('prose: messy multi-sentence mixed units/ranges/percent -> atoms', () => {
  const r = parseMessyQuantityClaims(
    'The tank height is between 2 and 3 m, btw its mass is 1,200 g. '
    + 'Also pressure rose 5%, and the pipe length is 30 cm then width unknown.',
    'test', 'USER');
  assert.equal(r.messy, true);
  const byAttr = Object.fromEntries(r.claims.map((c) => [c.attr, c]));
  assert.equal(byAttr.height.low, '2');
  assert.equal(byAttr.height.high, '3');
  assert.equal(byAttr.height.entity, 'tank');
  assert.equal(byAttr.mass.value, '6/5'); // 1200 g -> kg exact
  assert.equal(byAttr.mass.unit, 'kg');
  assert.equal(byAttr.pressure.value, '5');
  assert.equal(byAttr.pressure.unit, '%');
  assert.equal(byAttr.length.value, '3/10'); // 30 cm -> m exact
  assert.ok(r.missingQuantities.some((m) => m.includes('width')));
  assert.ok(r.atoms.every((a) => a.verified === false));
  const heightAtom = r.atoms.find((a) => a.predicate === 'height')!;
  assert.equal(heightAtom.attr!.value, 2.5);
  assert.equal(heightAtom.attr!.uncertainty, 0.5);

  const ar = parseMessyQuantityClaims(
    'ارتفاع الخزان بين 2 و3 متر، وكمان الكتلة 1200 غرام. الضغط زاد 5٪.',
    'test', 'USER');
  assert.equal(ar.claims.length, 3);
  assert.equal(ar.claims[0].attr, 'height');
  assert.equal(ar.claims[1].value, '6/5');
  assert.equal(ar.claims[2].unit, '%');
});

test('prose spine: finance/beam/assign EN+AR, abstain on missing', async () => {
  const fin = await spine(
    'Invoice: 3 widgets at $10.00 each, plus 5% tax, btw discount 10%. '
    + 'The total says $28.36.');
  assert.equal(fin.ir.kind, 'FINANCE_LEDGER');
  assert.match(fin.res.answer, /TAARUD/);
  assert.match(fin.res.answer, /delta 1\/100/);
  assert.equal(fin.res.verified, false);
  assert.ok((fin.res.perceivedAtoms ?? []).every((a) => a.verified === false));

  const finAr = await spine(
    'فاتورة: ٣ كراسي بسعر ٢٥ ريال للواحد، وخصم ١٠٪، وضريبة ٥٪. المجموع ٧٠.٨٨ ريال.');
  assert.equal(finAr.ir.kind, 'FINANCE_LEDGER');
  assert.match(finAr.res.answer, /MUHKAM/);

  const beam = await spine(
    'A simply supported beam, span 6 m, point load 10 kN at midspan, '
    + 'section 200 mm x 300 mm, E = 200 GPa. What is the deflection?');
  assert.equal(beam.ir.kind, 'BEAM_SIM');
  assert.match(beam.res.answer, /R_left = 5000 N/);
  assert.ok((beam.res.svgArtifact ?? '').includes('<svg'));
  assert.ok((beam.res.perceivedAtoms ?? []).length > 0);

  const beamAr = await spine(
    'كمرة كابولي طولها 3 متر، حمل موزع 5 كيلونيوتن/متر، '
    + 'مقطع 100 مم x 200 مم، معامل المرونة 200 جيجاباسكال.');
  assert.equal(beamAr.ir.kind, 'BEAM_SIM');
  assert.equal(beamAr.res.status, 'DEDUCED');

  const assign = await spine(
    'Assign A, B, C to slots 1, 2, 3. All different. A is not 1. B before C.');
  assert.equal(assign.ir.kind, 'ASSIGN_CSP');
  assert.match(assign.res.answer, /Feasible assignment/);

  const assignAr = await spine(
    'عيّن أ، ب، ج إلى الخانات 1، 2، 3. كلها مختلفة. أ ليست 1.');
  assert.equal(assignAr.ir.kind, 'ASSIGN_CSP');
  assert.equal(assignAr.res.status, 'DEDUCED');

  // Abstention: named missing quantities, no fabricated answer/atoms.
  const missing = await spine(
    'Check this invoice, tax is 5% but no lines given.');
  assert.equal(missing.res.status, 'HALT');
  assert.match(missing.res.answer, /MUTASHABIH/);
  assert.match(missing.res.answer, /invoice line quantities/);
  assert.equal(missing.res.perceivedAtoms?.length ?? 0, 0);

  const missingBeam = await spine(
    'A beam with a point load 10 kN. What is the deflection?');
  assert.equal(missingBeam.ir.kind, 'BEAM_SIM');
  assert.equal(missingBeam.res.status, 'HALT');
  assert.match(missingBeam.res.answer, /MUTASHABIH/);
});

// ------------------------------------------------------------ wiring
test('wiring: registry+MCP 84/84, planner EN/AR, runtime, brain atoms', async () => {
  assert.equal(CRAFT_TOOL_REGISTRY.length, 84);
  const mcp = listMcpTools(CRAFT_TOOL_REGISTRY);
  assert.equal(mcp.length, 84);
  const names = CRAFT_TOOL_REGISTRY.map((t) => t.name);
  for (const n of ['solve.finance', 'sim.beam', 'solve.assign']) {
    assert.ok(names.includes(n), n);
    assert.ok(mcp.some((t) => t.command === n), `mcp ${n}`);
  }
  const compact = listMcpTools(CRAFT_TOOL_REGISTRY, { compact: true });
  for (const n of ['solve_finance', 'sim_beam', 'solve_assign']) {
    assert.ok(compact.some((t) => t.name === n), `compact ${n}`);
  }

  for (const [goal, cmd] of [
    ['Check this invoice: 3 widgets at $10 each, discount 10%, tax 5%. Total says $28.36.', 'solve.finance'],
    ['فاتورة: 3 كراسي بسعر 25 ريال للواحد، خصم 10٪ وضريبة 5٪. المجموع 70.88 ريال.', 'solve.finance'],
    ['Analyze a simply supported beam, span 6 m, point load 10 kN at midspan.', 'sim.beam'],
    ['حلل كمرة كابولي طولها 3 متر وحمل موزع 5 كيلونيوتن/متر.', 'sim.beam'],
    ['Assign A, B, C to slots 1, 2, 3. All different. A is not 1.', 'solve.assign'],
    ['عيّن أ، ب، ج إلى الخانات 1، 2، 3. كلها مختلفة. أ ليست 1.', 'solve.assign'],
  ] as const) {
    const plan = planNaturalLanguageCraftGoal(goal, null, false);
    assert.ok(plan, goal);
    assert.ok(plan.steps[0].command.startsWith(cmd),
      `${goal} -> ${plan.steps[0].command}`);
  }

  const run = async (cmd: string) => {
    const intent = parseCraftCommandIntent(cmd, createEmptyCraftWorkspace());
    assert.ok(intent, cmd);
    return executeCraftCommand(intent, createEmptyCraftWorkspace());
  };
  const fin = await run(
    '/craft solve.finance spec="3 widget @ 10; discount=10%; tax=5%; claimedTotal=28.36; currency=USD"');
  assert.equal(fin.toolName, 'solve.finance');
  assert.match(fin.summaryText, /TAARUD/);
  assert.ok((fin.workspace.perceivedAtoms ?? []).length > 0);
  assert.ok((fin.workspace.perceivedAtoms ?? []).every((a) => a.verified === false));

  const beam = await run(
    '/craft sim.beam spec="simply supported beam, span 6 m, point load 10 kN at midspan, section 200 mm x 300 mm, E = 200 GPa"');
  assert.equal(beam.toolName, 'sim.beam');
  assert.equal(beam.artifact?.mimeType, 'image/svg+xml');
  assert.match(beam.summaryText, /equilibrium residual=0/);

  const assign = await run(
    '/craft solve.assign spec="Assign A, B, C to slots 1, 2, 3. All different. A is not 1. B before C."');
  assert.equal(assign.toolName, 'solve.assign');
  assert.match(assign.summaryText, /FEASIBLE/);

  // MCP structured calls dispatch to the same engines.
  const mcpFin = await executeMcpToolCall('solve_finance',
    { lines: [{ label: 'w', qty: 1, unitPrice: '10' }], taxPercent: 5 },
    createEmptyCraftWorkspace());
  assert.equal(mcpFin.ok, true);
  const mcpBeam = await executeMcpToolCall('sim_beam',
    { support: 'cantilever', length: '3 m', udl: '5 kN/m' },
    createEmptyCraftWorkspace());
  assert.equal(mcpBeam.ok, true);
  const mcpAssign = await executeMcpToolCall('solve_assign',
    {
      variables: { A: [1, 2], B: [1, 2] },
      constraints: [{ type: 'notEqual', vars: ['A', 'B'] }],
    },
    createEmptyCraftWorkspace());
  assert.equal(mcpAssign.ok, true);

  // Brain bridge: SoilAtoms verified:false, exact values in claims.
  const compiled = compilePerceptionToSoilAtoms({
    visionResults: [
      {
        tool: 'solve.finance', source: 'test',
        result: solveFinanceExact({
          currency: 'USD', lines: [{ label: 'w', qty: 3, unitPrice: 10 }],
          discountPercent: 10, taxPercent: 5, claimedTotal: '28.36',
        }),
      },
      {
        tool: 'sim.beam', source: 'test',
        result: simulateBeam({
          support: 'simply-supported', length: '6 m',
          pointLoads: [{ force: '10 kN', position: '3 m' }],
        }),
      },
      {
        tool: 'solve.assign', source: 'test',
        result: solveAssignmentExact({
          variables: { A: [1, 2], B: [1, 2], C: [1, 2] },
          constraints: [{ id: 'ad', type: 'allDifferent', vars: ['A', 'B', 'C'] }],
        }),
      },
    ],
  });
  assert.ok(compiled.atoms.length >= 8);
  assert.ok(compiled.atoms.every((a) => a.verified === false));
  assert.ok(compiled.atoms.some(
    (a) => a.predicate === 'ledger_consistent' && a.polarity === 'NEGATIVE'));
  assert.ok(compiled.atoms.some(
    (a) => a.predicate === 'equilibrium_residual' && a.attr?.value === 0));
  assert.ok(compiled.atoms.some(
    (a) => a.predicate === 'satisfiable' && a.polarity === 'NEGATIVE'));
});

test('benchmark: 13 cases live, hallucinations 0, bundle reproducible', async () => {
  const run1 = await runUnifiedCapabilitiesBenchmark();
  const run2 = await runUnifiedCapabilitiesBenchmark();
  assert.equal(run1.totalCases, 13);
  assert.equal(run1.passedCases, 13,
    run1.cases.filter((c) => !c.passed)
      .map((c) => `${c.id}: ${c.output}`).join('\n'));
  assert.equal(run1.hallucinations, 0);
  // Benchmark drawer chrome is 100% English (Arabic input still exercised).
  assert.ok(run1.cases.every((c) => !/[\u0621-\u064A]/.test(c.title)),
    run1.cases.map((c) => c.title).join(' | '));
  assert.equal(run1.verified, false);
  assert.match(run1.bundleSha256, /^[0-9a-f]{64}$/);
  assert.equal(run1.bundleSha256, run2.bundleSha256);
  for (const id of [
    'unified-finance-one-cent-taarud-npv',
    'unified-beam-exact-residual-svg',
    'unified-assign-certificate-minimal-unsat-messy-prose',
  ]) {
    assert.ok(run1.cases.some((c) => c.id === id && c.passed), id);
  }
});

test('assign where-clause: domain stops at where, all comma constraints enforced', async () => {
  const { ir, res } = await spine(
    'Assign Alice, Bob, Carol to shifts Morning, Evening, Night where '
    + 'Alice != Bob, Bob != Carol, Carol != Alice, Alice = Morning.');
  assert.equal(ir.kind, 'ASSIGN_CSP');
  if (ir.kind === 'ASSIGN_CSP') {
    assert.deepEqual(ir.variables.map((v) => v.domain),
      [['Morning', 'Evening', 'Night'], ['Morning', 'Evening', 'Night'],
       ['Morning', 'Evening', 'Night']]);
    assert.equal(ir.constraints.length, 4);
    const solved = solveAssignmentExact({
      variables: ir.variables.map((v) => ({ id: v.id, domain: [...v.domain] })),
      constraints: ir.constraints.map((c) => ({
        id: c.id, type: c.type, vars: [...c.vars], value: c.value,
        values: c.values ? [...c.values] : undefined,
        tuples: c.tuples ? c.tuples.map((x) => [...x]) : undefined,
      })),
    });
    assert.equal(solved.status, 'FEASIBLE');
    assert.equal(solved.certificate?.constraintChecks.length, 4);
    assert.ok(solved.certificate?.constraintChecks.every((c) => c.ok));
    assert.equal(solved.assignment?.Alice, 'Morning');
    assert.deepEqual(
      new Set([solved.assignment?.Bob, solved.assignment?.Carol]),
      new Set(['Evening', 'Night']));
  }
  assert.equal(res.status, 'DEDUCED');
  assert.match(res.answer, /Alice = "Morning"/);

  const unsat = await spine(
    'Assign A, B, C, D to shifts Day, Night where A != B, A != C, B != C');
  assert.equal(unsat.ir.kind, 'ASSIGN_CSP');
  if (unsat.ir.kind === 'ASSIGN_CSP') {
    assert.equal(unsat.ir.constraints.length, 3);
    assert.ok(unsat.ir.variables.every(
      (v) => v.domain.join() === 'Day,Night'));
  }
  assert.equal(unsat.res.status, 'HALT');
  assert.match(unsat.res.answer, /UNSAT/);
  assert.match(unsat.res.answer, /witness/);
});
