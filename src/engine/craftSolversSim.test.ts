/**
 * Drop 4 — Exact Rational Optimization (solve.*) & Deterministic
 * Structural/Physics (sim.*). Authored smoke tests (labelled): exact
 * certificates are checked against hand-derived values, not sealed
 * validation.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { solveLpExact, solveCpmSchedule, solveNest2d } from './craftSolvers';
import { simulateStability, simulateTruss2d } from './craftSim';
import { auditCrossModal, compilePerceptionToSoilAtoms } from './craftBrainBridge';
import { tryResolveWithBrainLoop } from './craftBrainLoop';
import {
  CRAFT_TOOL_REGISTRY, createEmptyCraftWorkspace, executeCraftCommand,
  parseCraftCommandIntent, executeMcpToolCall,
  type CraftWorkspaceState,
} from './craftRuntime';
import { listMcpTools } from './craftMcpBridge';
import { planNaturalLanguageCraftGoal } from './craftPlanner';
import { executeCraftSolidCommand, createCraftSolidState } from './craftSolid3d';

const run = async (cmd: string, ws: CraftWorkspaceState) => {
  const intent = parseCraftCommandIntent(`/craft ${cmd}`, ws);
  assert.ok(intent, `parse /craft ${cmd}`);
  return executeCraftCommand(intent, ws);
};

test('solve.lp: exact fractional optimum + strong duality, degenerate, infeasible, unbounded', () => {
  const r = solveLpExact({
    sense: 'max', objective: { x: 5, y: 4 },
    constraints: [
      { name: 'c1', coeffs: { x: 1, y: 1 }, op: '<=', rhs: '17/3' },
      { name: 'c2', coeffs: { x: 2, y: 1 }, op: '<=', rhs: 9 },
    ],
  });
  assert.equal(r.status, 'OPTIMAL');
  assert.equal(r.variables?.x, '10/3');
  assert.equal(r.variables?.y, '7/3');
  assert.equal(r.objective, '26');
  assert.equal(r.shadowPrices?.c1, '3');
  assert.equal(r.shadowPrices?.c2, '1');
  assert.equal(r.certificate?.primalFeasible, true);
  assert.equal(r.certificate?.dualFeasible, true);
  assert.equal(r.certificate?.strongDualityExact, true);
  assert.equal(r.certificate?.primalObjective, r.certificate?.dualObjective);
  assert.equal(r.exactMathVerified, true);
  assert.equal(r.verified, false);
  assert.match(r.proofSha256, /^[0-9a-f]{64}$/);

  // Degenerate (Bland must terminate): max x+y, x<=1, y<=1, x+y<=2.
  const deg = solveLpExact({
    objective: { x: 1, y: 1 },
    constraints: [
      { coeffs: { x: 1 }, op: '<=', rhs: 1 },
      { coeffs: { y: 1 }, op: '<=', rhs: 1 },
      { coeffs: { x: 1, y: 1 }, op: '<=', rhs: 2 },
    ],
  });
  assert.equal(deg.status, 'OPTIMAL');
  assert.equal(deg.objective, '2');
  assert.equal(deg.certificate?.strongDualityExact, true);

  // Minimize with >= constraints: min 3x+2y, x+y>=4, x>=1 -> x=1,y=3,obj=9.
  const mn = solveLpExact({
    sense: 'min', objective: { x: 3, y: 2 },
    constraints: [
      { name: 'demand', coeffs: { x: 1, y: 1 }, op: '>=', rhs: 4 },
      { coeffs: { x: 1 }, op: '>=', rhs: 1 },
    ],
  });
  assert.equal(mn.status, 'OPTIMAL');
  assert.equal(mn.objective, '9');
  assert.equal(mn.variables?.x, '1');
  assert.equal(mn.variables?.y, '3');
  assert.equal(mn.certificate?.strongDualityExact, true);

  const inf = solveLpExact({
    objective: { x: 1 },
    constraints: [
      { coeffs: { x: 1 }, op: '<=', rhs: 1 },
      { coeffs: { x: 1 }, op: '>=', rhs: 3 },
    ],
  });
  assert.equal(inf.status, 'INFEASIBLE');
  assert.ok(inf.witness && inf.witness.length > 0);

  const unb = solveLpExact({
    objective: { x: 1, y: 1 },
    constraints: [{ coeffs: { x: 1, y: -1 }, op: '<=', rhs: 1 }],
  });
  assert.equal(unb.status, 'UNBOUNDED');
  assert.ok(unb.ray);
  // Ray verified exactly: d>=0, x-y<=0 direction, objective grows.
  const dx = Number(unb.ray!.x.split('/')[0]) / Number(unb.ray!.x.split('/')[1] ?? 1);
  const dy = Number(unb.ray!.y.split('/')[0]) / Number(unb.ray!.y.split('/')[1] ?? 1);
  assert.ok(dx >= 0 && dy >= 0 && dx - dy <= 0 && dx + dy > 0);

  const halt = solveLpExact({ objective: { x: 'abc' }, constraints: [] });
  assert.equal(halt.status, 'HALT');
});

test('solve.cpm: critical path, exact float, overdue -> TAARUD, cycle HALT, Gantt SVG', () => {
  const r = solveCpmSchedule({
    tasks: [
      { id: 'A', duration: 3 },
      { id: 'B', duration: 2, deps: ['A'] },
      { id: 'C', duration: '7/2', deps: ['A'] },
      { id: 'D', duration: 1, deps: ['B', 'C'] },
    ],
    deadline: 7,
  });
  assert.equal(r.status, 'OK');
  assert.equal(r.makespan, '15/2'); // 3 + 7/2 + 1
  assert.deepEqual(r.criticalPath, ['A', 'C', 'D']);
  const b = r.tasks.find((t) => t.id === 'B')!;
  assert.equal(b.totalFloat, '3/2');
  assert.equal(b.critical, false);
  assert.equal(r.deadlineCheck?.status, 'OVERDUE');
  assert.equal(r.deadlineCheck?.slack, '-1/2');
  assert.match(r.ganttSvg, /<svg/);
  assert.equal(r.exactMathVerified, true);
  assert.equal(r.verified, false);

  // Overdue schedule cross-checked in audit.cross_modal: on_time=false
  // vs a contract claim makespan <= 7 day -> strict VIOLATION/TAARUD.
  const audit = auditCrossModal({
    visionResults: [{ tool: 'solve.cpm', source: 'solve.cpm', result: r }],
    constraints: [{
      entity: 'project', attr: 'makespan', op: '<=', value: 7, unit: 'day',
      source: 'contract',
    }],
  });
  assert.equal(audit.verdict, 'TAARUD');
  assert.equal(audit.constraintChecks[0]?.verdict, 'VIOLATION');
  assert.equal(audit.verified, false);

  const cyc = solveCpmSchedule({
    tasks: [
      { id: 'A', duration: 1, deps: ['B'] },
      { id: 'B', duration: 1, deps: ['A'] },
    ],
  });
  assert.equal(cyc.status, 'HALT');
  assert.ok(cyc.cycle && cyc.cycle.length >= 2);
});

test('solve.nest2d: multi-sheet kerf+rotation exact certificate, oversized HALT, cut-plan SVG', () => {
  const r = solveNest2d({
    sheet: { width: 100, height: 100, kerf: 2 },
    parts: [
      { id: 'panel', width: 60, height: 40, qty: 4, allowRotate: true },
      { id: 'strip', width: 90, height: 20, qty: 2 },
    ],
  });
  assert.equal(r.status, 'OK');
  assert.equal(r.placements.length, 6);
  assert.ok(r.sheets >= 2, `sheets=${r.sheets}`);
  assert.equal(r.certificate.noOverlap, true);
  assert.equal(r.certificate.contained, true);
  assert.equal(r.certificate.countOk, true);
  assert.equal(r.certificate.exact, true);
  assert.equal(r.exactMathVerified, true);
  // Exact utilization: (4*2400 + 2*1800) / (sheets*10000)
  const [un, ud] = r.utilization.split('/').map(BigInt);
  assert.equal(un * BigInt(r.sheets) * 10000n, 13200n * (ud ?? 1n));
  assert.match(r.cutPlanSvg, /<svg/);
  assert.match(r.cutPlanSvg, /panel/);

  const over = solveNest2d({
    sheet: { width: 100, height: 50 },
    parts: [{ id: 'big', width: 120, height: 40 }],
  });
  assert.equal(over.status, 'HALT');
  // Same part fits rotated when allowed.
  const rot = solveNest2d({
    sheet: { width: 100, height: 50 },
    parts: [{ id: 'big', width: 40, height: 90, allowRotate: true }],
  });
  assert.equal(rot.status, 'OK');
  assert.equal(rot.placements[0].rotated, true);
});

test('sim.stability: watertight solid CG/margin, top-heavy tips, non-watertight HALT, brain loop', async () => {
  const solid = executeCraftSolidCommand('solid3d.pipe',
    { spec: 'box(100,100,100)' }, createCraftSolidState());
  assert.equal(solid.report.ok, true);
  const mesh = solid.state.doc!.mesh;
  const r = simulateStability({ mesh, densityKgPerM3: 1000 });
  assert.equal(r.status, 'OK');
  assert.equal(r.stable, true);
  assert.ok(Math.abs(r.cgMm[2] - 50) < 1e-6, `cgZ=${r.cgMm[2]}`);
  assert.ok(Math.abs(r.marginMm - 50) < 1e-6, `margin=${r.marginMm}`);
  assert.ok(Math.abs(r.criticalTiltDeg - 45) < 1e-6);
  assert.ok(Math.abs(r.massKg - 1) < 1e-9, `mass=${r.massKg}`); // 1e6 mm3 = 1 L
  assert.match(r.stabilitySvg, /<svg/);
  assert.equal(r.verified, false);

  // Lateral load safety factor: restoring m g margin / (F h).
  const loaded = simulateStability({
    mesh, lateralForce: { forceN: 10, heightMm: 100 },
  });
  assert.ok(loaded.safetyFactor !== null
    && Math.abs(loaded.safetyFactor - (1 * 9.80665 * 50) / (10 * 100)) < 1e-6);

  // Top-heavy offset assembly tips: CG projection outside footprint.
  const tip = simulateStability({
    bodies: [
      { id: 'base', massKg: 1, cg: [0, 0, 10], footprint: [[-50, -50], [50, -50], [50, 50], [-50, 50]] },
      { id: 'load', massKg: 10, cg: [200, 0, 500], footprint: [[-50, -50], [50, -50], [50, 50], [-50, 50]] },
    ],
  });
  assert.equal(tip.status, 'OK');
  assert.equal(tip.stable, false);
  assert.ok(tip.marginMm < 0, `margin=${tip.marginMm}`);

  const open = simulateStability({
    mesh: { vertices: mesh.vertices, faces: mesh.faces.slice(0, -1) },
  });
  assert.equal(open.status, 'HALT');
  assert.match(open.haltReason ?? '', /watertight/i);

  // Autonomous brain loop: active solid + plain question.
  let ws = createEmptyCraftWorkspace();
  const built = await run('solid3d.pipe spec="box(100,100,100)"', ws);
  ws = built.workspace;
  const loop = await tryResolveWithBrainLoop(
    'Is the solid stable?', ws, async (tool, w) => {
      const out = await run(tool, w as CraftWorkspaceState);
      return { workspace: out.workspace as never, ok: out.status !== 'HALTED' };
    });
  assert.ok(loop, 'brain loop resolves stability question');
  assert.equal(loop!.autonomousTrace[0]?.tool, 'sim.stability');
  assert.match(loop!.answerEn, /stable = true/);
  assert.match(loop!.answerEn, /tipping_margin=(?:50|49\.99)/);
});

test('sim.truss2d: closed-form reactions/forces, equilibrium <1e-6, yield, mechanism HALT', () => {
  const r = simulateTruss2d({
    nodes: [
      { id: 'A', x: 0, y: 0, fixX: true, fixY: true },
      { id: 'B', x: 1000, y: 0, fixY: true },
      { id: 'C', x: 500, y: 1000, fy: -10000 },
    ],
    members: [
      { id: 'AC', from: 'A', to: 'C', E: 200000, A: 100, yieldStressMPa: 250 },
      { id: 'BC', from: 'B', to: 'C', E: 200000, A: 100, yieldStressMPa: 250 },
      { id: 'AB', from: 'A', to: 'B', E: 200000, A: 100, yieldStressMPa: 250 },
    ],
  });
  assert.equal(r.status, 'OK');
  const node = (id: string) => r.nodes.find((n) => n.id === id)!;
  assert.ok(Math.abs(node('A').ry - 5000) < 1e-6, `Ay=${node('A').ry}`);
  assert.ok(Math.abs(node('B').ry - 5000) < 1e-6, `By=${node('B').ry}`);
  assert.ok(Math.abs(node('A').rx) < 1e-6, `Ax=${node('A').rx}`);
  const member = (id: string) => r.members.find((m) => m.id === id)!;
  const expectedDiag = -10000 / (2 * (1000 / Math.hypot(500, 1000)));
  assert.ok(Math.abs(member('AC').forceN - expectedDiag) < 1e-6,
    `AC=${member('AC').forceN} vs ${expectedDiag}`);
  assert.ok(Math.abs(member('AB').forceN - 2500) < 1e-6, `AB=${member('AB').forceN}`);
  assert.equal(member('AC').tension, false);
  assert.equal(member('AB').tension, true);
  assert.ok(r.equilibrium.maxResidual < 1e-6,
    `residual=${r.equilibrium.maxResidual}`);
  assert.equal(r.equilibrium.ok, true);
  assert.equal(r.structuralSafe, true);
  assert.match(r.trussSvg, /<svg/);
  assert.equal(r.verified, false);

  // Over-yield: tiny area -> stress beyond yield -> unsafe.
  const weak = simulateTruss2d({
    nodes: [
      { id: 'A', x: 0, y: 0, fixX: true, fixY: true },
      { id: 'B', x: 1000, y: 0, fixY: true },
      { id: 'C', x: 500, y: 1000, fy: -10000 },
    ],
    members: [
      { id: 'AC', from: 'A', to: 'C', E: 200000, A: 1, yieldStressMPa: 250 },
      { id: 'BC', from: 'B', to: 'C', E: 200000, A: 1, yieldStressMPa: 250 },
      { id: 'AB', from: 'A', to: 'B', E: 200000, A: 1, yieldStressMPa: 250 },
    ],
  });
  assert.equal(weak.status, 'OK');
  assert.equal(weak.structuralSafe, false);
  assert.ok(weak.maxStressMPa > 250);

  // Mechanism: no horizontal restraint path (C only connected via AB-less).
  const mech = simulateTruss2d({
    nodes: [
      { id: 'A', x: 0, y: 0, fixX: true, fixY: true },
      { id: 'B', x: 1000, y: 0, fixY: true },
      { id: 'C', x: 500, y: 1000, fy: -1000 },
    ],
    members: [
      { id: 'AB', from: 'A', to: 'B', E: 200000, A: 100 },
      { id: 'AC', from: 'A', to: 'C', E: 200000, A: 100 },
    ],
  });
  assert.equal(mech.status, 'HALT');
});

test('Drop 4 wiring: registry 83, MCP sync, planner EN/AR, runtime + cross-modal audit', async () => {
  const names = CRAFT_TOOL_REGISTRY.map((t) => t.name);
  assert.equal(names.length, 83);
  for (const n of ['solve.lp', 'solve.cpm', 'solve.nest2d', 'sim.stability', 'sim.truss2d'])
    assert.ok(names.includes(n), n);
  const mcp = listMcpTools(CRAFT_TOOL_REGISTRY);
  assert.equal(mcp.length, 83);
  for (const n of ['solve_lp', 'solve_cpm', 'solve_nest2d', 'sim_stability', 'sim_truss2d']) {
    assert.ok(mcp.some((t) => t.name === n), n);
    assert.match(n, /^[a-z0-9_]+$/);
  }
  const compact = listMcpTools(CRAFT_TOOL_REGISTRY, { compact: true });
  for (const n of ['solve_lp', 'sim_stability'])
    assert.ok(compact.some((t) => t.name === n), `compact ${n}`);

  const planCmd = (goal: string) =>
    planNaturalLanguageCraftGoal(goal, createEmptyCraftWorkspace(), true)
      ?.steps.map((s) => s.command).join(' | ') ?? '';
  assert.match(planCmd('maximize profit with linear programming'), /solve\.lp/);
  assert.match(planCmd('تعظيم الربح بالبرمجة الخطية'), /solve\.lp/);
  assert.match(planCmd('critical path schedule with gantt'), /solve\.cpm/);
  assert.match(planCmd('المسار الحرج وجدولة المشروع'), /solve\.cpm/);
  assert.match(planCmd('nesting cutting plan for panels'), /solve\.nest2d/);
  assert.match(planCmd('تقطيع الألواح'), /solve\.nest2d/);
  assert.match(planCmd('center of gravity and tipping stability'), /sim\.stability/);
  assert.match(planCmd('مركز الثقل والاستقرار'), /sim\.stability/);
  assert.match(planCmd('truss structural analysis member forces'), /sim\.truss2d/);
  assert.match(planCmd('تحليل الجمالون'), /sim\.truss2d/);

  // Runtime text specs end-to-end + perceived atoms persist.
  let ws = createEmptyCraftWorkspace();
  const lp = await run('solve.lp spec="max 5x+4y; x+y<=17/3; 2x+y<=9"', ws);
  assert.notEqual(lp.status, 'HALTED', lp.summaryText);
  assert.match(lp.summaryText, /objective = 26/);
  ws = lp.workspace;
  assert.ok((ws.perceivedAtoms ?? []).some(
    (a) => a.attr?.name === 'objective' && a.attr.value === 26 && !a.verified));

  const cpm = await run('solve.cpm spec="A:3; B:2 after A; C:4 after A; D:1 after B,C; deadline=9"', ws);
  assert.notEqual(cpm.status, 'HALTED', cpm.summaryText);
  assert.match(cpm.summaryText, /makespan = 8/);
  assert.equal(cpm.artifact?.mimeType, 'image/svg+xml');
  ws = cpm.workspace;

  const nest = await run('solve.nest2d spec="sheet 100x100 kerf=2; panel 60x40 qty=4 rotate"', ws);
  assert.notEqual(nest.status, 'HALTED', nest.summaryText);
  assert.equal(nest.artifact?.mimeType, 'image/svg+xml');
  ws = nest.workspace;
  assert.ok((ws.perceivedAtoms ?? []).some((a) => a.attr?.name === 'sheets'));

  // Cross-modal: solver makespan (8 day) vs contract deadline 7 day.
  const audit = await run(
    'audit.cross_modal', ws);
  assert.ok(audit.summaryText.length > 0);
  const compiled = compilePerceptionToSoilAtoms({
    visionResults: [
      { tool: 'solve.cpm', source: 'solve.cpm', result: solveCpmSchedule({
        tasks: [{ id: 'A', duration: 8 }], deadline: 7 }) },
      { tool: 'sim.truss2d', source: 'sim.truss2d', result: simulateTruss2d({
        nodes: [
          { id: 'A', x: 0, y: 0, fixX: true, fixY: true },
          { id: 'B', x: 1000, y: 0, fixY: true },
          { id: 'C', x: 500, y: 1000, fy: -10000 },
        ],
        members: [
          { id: 'AC', from: 'A', to: 'C', E: 200000, A: 100, yieldStressMPa: 250 },
          { id: 'BC', from: 'B', to: 'C', E: 200000, A: 100, yieldStressMPa: 250 },
          { id: 'AB', from: 'A', to: 'B', E: 200000, A: 100, yieldStressMPa: 250 },
        ] }) },
    ],
  });
  assert.ok(compiled.atoms.some((a) => a.attr?.name === 'makespan' && !a.verified));
  assert.ok(compiled.atoms.some((a) => a.attr?.name === 'max_stress' && a.attr.unit === 'mpa'));
  assert.ok(compiled.claims.some((c) => c.sourceLayer === 'solver_exact'));
  assert.ok(compiled.claims.some((c) => c.sourceLayer === 'sim_physics'));

  // MCP structured call.
  const mcpOut = await executeMcpToolCall('solve_lp', {
    objective: { x: 5, y: 4 },
    constraints: [
      { coeffs: { x: 1, y: 1 }, op: '<=', rhs: '17/3' },
      { coeffs: { x: 2, y: 1 }, op: '<=', rhs: 9 },
    ],
  }, createEmptyCraftWorkspace());
  assert.match(JSON.stringify(mcpOut), /26/);
});
