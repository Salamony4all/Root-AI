import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  auditCrossModal, compilePerceptionToSoilAtoms, compileTextSpec,
  craftLinkGraph, createCraftLinkState, sha256HexSync,
} from './craftBrainBridge';
import { answerGroundedCraftQuestion } from './craftGrounder';
import { sha256Hex } from './proof';
import {
  CRAFT_TOOL_REGISTRY, createEmptyCraftWorkspace, executeCraftCommand,
  parseCraftCommandIntent,
} from './craftRuntime';
import { listMcpTools } from './craftMcpBridge';
import { planNaturalLanguageCraftGoal } from './craftPlanner';

/**
 * Drop 3 eyes<->brain: perception SoilAtoms, Tabayyun interval/count
 * algebra, exact BOQ arithmetic, constraint intervals, link DAG
 * cycle/rollback, bilingual routing. Authored smoke, not sealed.
 */

const doorVision = {
  tool: 'vision.match_symbol', source: 'plan.png', label: 'door',
  result: {
    verified: false, count: 6, threshold: 0.55,
    detections: Array.from({ length: 6 }, (_, i) => ({
      x: i * 40, y: 10, w: 20, h: 30, centroid: [i * 40 + 10, 25],
      angleDeg: 0, scale: 1, score: 0.9,
    })),
  },
};
const doorBoq = (qty: number) => ({
  tool: 'pdf.extract_tables', source: 'boq.pdf',
  result: {
    verified: false, found: true,
    rows: [
      { kind: 'data', page: 1, y: 100, cells: ['Door', String(qty), '100', String(qty * 100)],
        values: { description: 'Door', qty: String(qty), rate: '100', amount: String(qty * 100) } },
      { kind: 'total', page: 1, y: 140, cells: ['Total', '', '', String(qty * 100)],
        values: { description: 'Total', amount: String(qty * 100) } },
    ],
  },
});

test('cross-modal TAARUD: 6 doors seen vs 9 billed, exact delta 3, Furqan', () => {
  const audit = auditCrossModal({ visionResults: [doorVision], pdfTables: [doorBoq(9)] });
  assert.equal(audit.verdict, 'TAARUD');
  assert.equal(audit.verified, false);
  const contra = audit.tabayyun.taarud.find((c) => c.detail.includes('doors.count'));
  assert.ok(contra, audit.summaryEn);
  assert.match(contra!.detail, /exact discrete count: 6 vs 9 count, delta 3/);
  assert.ok(contra!.furqan.questionEn.length > 0);
  assert.match(contra!.furqan.questionAr, /الْقِيمَةُ|الْفُرْقَانُ|مَا/);
  assert.match(audit.summaryAr, /تَعَارُض/);
  assert.match(audit.auditSvg, /تَعَارُض TAARUD/);
  // BOQ arithmetic itself is exact; the count contradiction is exact too.
  assert.ok(audit.arithmeticChecks.every((c) => c.ok));
  assert.equal(audit.exactMathVerified, false); // discrete count TAARUD
  const countAtom = audit.atoms.find((a) => a.attr?.name === 'count' && a.args[0] === 'doors');
  assert.equal(countAtom?.root, 'ع-د-د');
  assert.equal(countAtom?.attr?.exactDiscrete, true);
  assert.equal(countAtom?.verified, false);
});

test('MUHKAM within uncertainty; strict VIOLATION; limit inside sigma = MUTASHABIH', () => {
  const calibrate = {
    tool: 'vision.calibrate_3d', source: 'facade.png',
    result: {
      verified: false, focalPx: 812,
      height: { refMm: 2000, heightMm: 4228, uncertaintyMm: 62 },
    },
  };
  const agree = auditCrossModal({
    visionResults: [calibrate], textClaims: ['the height is 4.20 m'],
  });
  assert.equal(agree.verdict, 'MUHKAM', agree.summaryEn);
  assert.equal(agree.tabayyun.taarud.length, 0);

  const violate = auditCrossModal({
    visionResults: [calibrate],
    constraints: [{ entity: 'building', attr: 'height', op: '<=', value: 3.0, unit: 'm' }],
  });
  assert.equal(violate.verdict, 'TAARUD');
  assert.equal(violate.constraintChecks[0].verdict, 'VIOLATION');
  assert.match(violate.constraintChecks[0].detail, /strict violation/);

  const inside = auditCrossModal({
    visionResults: [calibrate],
    constraints: [{ entity: 'building', attr: 'height', op: '<=', value: 4.25, unit: 'm' }],
  });
  assert.equal(inside.verdict, 'MUTASHABIH', inside.summaryEn);
  assert.equal(inside.constraintChecks[0].verdict, 'INDETERMINATE');
  assert.match(inside.constraintChecks[0].detail, /falls inside/);

  // Arabic spec text compiles to the same constraint algebra.
  const ar = auditCrossModal({
    visionResults: [calibrate], textClaims: ['الحد الأقصى للارتفاع 3 متر'],
  });
  assert.equal(ar.constraintChecks[0]?.verdict, 'VIOLATION', ar.summaryEn);
  const arCount = compileTextSpec('عدد الأبواب 9');
  assert.equal(arCount.atoms[0]?.args[0], 'doors');
  assert.equal(arCount.atoms[0]?.attr?.value, 9);
});

test('exact BigInt BOQ arithmetic + 100 vs 101 count never forgiven', () => {
  const boq = (amount: string) => ({
    tool: 'pdf.extract_tables', source: 'invoice.pdf',
    result: {
      rows: [{ kind: 'data', page: 1, y: 1, cells: [],
        values: { description: 'Widget', qty: '4', rate: '25.50', amount } }],
    },
  });
  const pass = auditCrossModal({ pdfTables: [boq('102.00')] });
  assert.equal(pass.arithmeticChecks[0].ok, true);
  assert.equal(pass.arithmeticChecks[0].delta, '0');
  assert.equal(pass.exactMathVerified, true);

  const fail = auditCrossModal({ pdfTables: [boq('120.00')] });
  assert.equal(fail.verdict, 'TAARUD');
  assert.equal(fail.arithmeticChecks[0].ok, false);
  assert.equal(fail.arithmeticChecks[0].delta, '18');
  assert.equal(fail.exactMathVerified, false);

  const counts = auditCrossModal({
    textClaims: ['door count is 100'],
    visionResults: [{ ...doorVision, result: { count: 101, detections: [] } }],
  });
  assert.equal(counts.verdict, 'TAARUD', counts.summaryEn);
  assert.ok(counts.tabayyun.taarud.some((c) => c.detail.includes('delta 1')));
});

test('solid3d vs vision/spec: exact mm/mm^3 against m/L algebra', () => {
  const solid = {
    tool: 'solid3d.inspect', source: 'solid3d.inspect', entity: 'solid',
    result: {
      verified: false, ok: true, watertight: true, manifold: true,
      eulerCharacteristic: 2, volumeMm3: 2_000_000, surfaceAreaMm2: 600_000,
      bbox: { min: [0, 0, 0], max: [2000, 1000, 1000], size: [2000, 1000, 1000] },
    },
  };
  const audit = auditCrossModal({
    solidInspect: solid,
    textClaims: [
      'the width is 2 m', 'the height is 1 m', 'the depth is 1 m',
      'the volume is 2 l', 'the area is 0.6 m2',
    ],
    constraints: [{ entity: 'solid', attr: 'volume', op: '<=', value: 3, unit: 'l' }],
  });
  // Spec atoms land on entity "building" by default; solid atoms on
  // "solid" — volume constraint checks the solid atom exactly.
  assert.equal(audit.constraintChecks[0].verdict, 'PASS', audit.summaryEn);
  const volume = audit.atoms.find((a) => a.attr?.name === 'volume' && a.args[0] === 'solid');
  assert.equal(volume?.attr?.unit, 'mm^3');
  const euler = audit.atoms.find((a) => a.attr?.name === 'euler_characteristic');
  assert.equal(euler?.attr?.exactDiscrete, true);
  assert.ok(audit.atoms.some((a) => a.predicate === 'watertight' && a.polarity === 'POSITIVE'));
  assert.equal(audit.tabayyun.taarud.length, 0, audit.summaryEn);

  // Same-entity exact conversion: 2000 mm width == 2 m spec.
  const same = auditCrossModal({
    solidInspect: { ...solid, entity: 'building' },
    textClaims: ['the width is 2 m'],
  });
  assert.ok(same.tabayyun.muhkam.some((c) => c.predicate === 'width'), same.summaryEn);
});

test('craft.link DAG: cycle HALT zero mutation, atomic rollback, undo/redo', () => {
  let journal = createCraftLinkState();
  const add = (from: string, to: string) => {
    const r = craftLinkGraph(journal, { op: 'add_link', from, to });
    journal = r.journal;
    return r;
  };
  assert.ok(add('blueprint', 'solid').ok);
  assert.ok(add('solid', 'audit').ok);
  const beforeCycle = journal.present;
  const cyclic = craftLinkGraph(journal, { op: 'add_link', from: 'audit', to: 'blueprint' });
  assert.equal(cyclic.ok, false);
  assert.match(cyclic.halt!, /cyclic link graph/);
  assert.deepEqual(cyclic.cycle, ['audit', 'blueprint', 'solid', 'audit']);
  assert.equal(cyclic.journal.present, beforeCycle); // zero mutation

  // Valid propagation in topological order.
  const propagated = craftLinkGraph(journal, {
    op: 'propagate',
    compute: {
      blueprint: () => ({ doors: 6 }),
      solid: (_n, inputs) => ({ watertight: true, from: inputs.blueprint }),
      audit: (_n, inputs) => ({ verdict: 'MUHKAM', from: inputs.solid }),
    },
  });
  assert.ok(propagated.ok, propagated.halt);
  assert.deepEqual(propagated.order, ['blueprint', 'solid', 'audit']);
  journal = propagated.journal;
  const snapshot = journal.present;

  // Downstream invariant failure rolls back ALL nodes exactly.
  const failed = craftLinkGraph(journal, {
    op: 'propagate', haltOnTaarud: true,
    compute: {
      blueprint: () => ({ doors: 9 }),
      solid: () => ({ watertight: false }),
      audit: () => ({ verdict: 'TAARUD' }),
    },
  });
  assert.equal(failed.ok, false);
  assert.match(failed.halt!, /rolled back/);
  assert.equal(failed.journal.present, snapshot);
  assert.deepEqual(
    (failed.workspace.nodes.blueprint.value as { doors: number }).doors, 6);

  // Throwing downstream step also rolls back.
  const thrown = craftLinkGraph(journal, {
    op: 'propagate',
    compute: { solid: () => { throw new Error('non-manifold candidate'); } },
  });
  assert.equal(thrown.ok, false);
  assert.equal(thrown.journal.present, snapshot);

  const undone = craftLinkGraph(journal, { op: 'undo' });
  assert.ok(undone.ok);
  assert.equal(undone.workspace.nodes.audit.value, null);
  const redone = craftLinkGraph(undone.journal, { op: 'redo' });
  assert.equal(
    (redone.workspace.nodes.audit.value as { verdict: string }).verdict, 'MUHKAM');
});

test('bilingual planner routing, registry 84, MCP sync, runtime audit/link', async () => {
  const names = CRAFT_TOOL_REGISTRY.map((t) => t.name);
  assert.equal(names.length, 84);
  for (const n of ['audit.cross_modal', 'craft.link']) assert.ok(names.includes(n), n);
  const mcp = listMcpTools(CRAFT_TOOL_REGISTRY);
  assert.equal(mcp.length, 84);
  assert.ok(mcp.every((t) => /^[a-z0-9_]+$/.test(t.name)));
  const compact = listMcpTools(CRAFT_TOOL_REGISTRY, { compact: true }).map((t) => t.name);
  for (const n of ['audit_cross_modal', 'craft_link']) assert.ok(compact.includes(n), n);

  const route = (goal: string) =>
    (planNaturalLanguageCraftGoal(goal, null, false)?.steps ?? [])
      .map((s) => s.command).join(' | ');
  assert.match(route('Compare the door count in the plan against the BOQ'), /audit\.cross_modal/);
  assert.match(route('هل عدد الأبواب في المخطط يطابق جدول الكميات؟'), /audit\.cross_modal/);
  assert.match(route('Does the calibrated height exceed the 3 m limit?'), /audit\.cross_modal/);
  assert.match(route('هل الارتفاع المقاس يتجاوز الحد المسموح 3 متر؟'), /audit\.cross_modal/);
  assert.match(route('Audit the blueprint against the invoice and 3D model'), /audit\.cross_modal/);
  assert.match(route('دقّق التطابق بين المخطط والفاتورة والنموذج ثلاثي الأبعاد'), /audit\.cross_modal/);
  assert.match(route('Link blueprint to 3D solid and audit'), /craft\.link/);
  assert.match(route('اربط المخطط بالنموذج ثلاثي الأبعاد والتدقيق'), /craft\.link/);

  // Runtime: solid -> perception captured -> audit sees it; link ops journal.
  let ws = createEmptyCraftWorkspace();
  const run = async (cmd: string) => {
    const intent = parseCraftCommandIntent(cmd, ws);
    assert.ok(intent, cmd);
    const out = await executeCraftCommand(intent!, ws);
    ws = out.workspace;
    return out;
  };
  const solidOut = await run('/craft solid3d.pipe spec="box(2000,1000,1000)"');
  assert.equal(solidOut.status, 'VERIFIED', solidOut.summaryText);
  assert.ok(ws.craftBrainState?.perception.some((p) => p.tool === 'solid3d.inspect'));
  const auditOut = await run('/craft audit.cross_modal spec="max height is 3 m"');
  assert.match(auditOut.summaryText, /audit\.cross_modal (MUHKAM|MUTASHABIH)/);
  assert.ok(auditOut.artifact?.fileName.startsWith('audit-cross-modal-'));
  const linkOut = await run('/craft craft.link op=add_link from=blueprint to=audit');
  assert.equal(linkOut.status, 'VERIFIED', linkOut.summaryText);
  const cycleOut = await run('/craft craft.link op=add_link from=audit to=blueprint');
  assert.equal(cycleOut.status, 'HALTED');
  assert.match(cycleOut.summaryText, /cyclic/);
  const propOut = await run('/craft craft.link op=propagate');
  assert.equal(propOut.status, 'VERIFIED', propOut.summaryText);
});

test('Q&A abstains without data; sha256 sync matches WebCrypto; HALT paths', async () => {
  const abstain = answerGroundedCraftQuestion(
    'Compare the door count in the plan against the BOQ', {});
  assert.equal(abstain.matched, false);
  assert.match(abstain.answerText, /Abstaining/);

  const answered = answerGroundedCraftQuestion(
    'هل عدد الأبواب في المخطط يطابق جدول الكميات؟',
    { visionResults: [doorVision], pdfTables: [doorBoq(9)] });
  assert.equal(answered.matched, true);
  assert.equal(answered.verdict, 'TAARUD');

  assert.equal(sha256HexSync('mizan'), await sha256Hex('mizan'));
  assert.equal(
    sha256HexSync('التَّبَيُّن'), await sha256Hex('التَّبَيُّن'));

  const empty = auditCrossModal({});
  assert.equal(empty.verdict, 'HALT');
  const badUnit = auditCrossModal({
    visionResults: [doorVision],
    constraints: [{ entity: 'doors', attr: 'count', op: '<=', value: 3, unit: 'furlongs' }],
  });
  assert.equal(badUnit.verdict, 'HALT');
  assert.match(badUnit.haltReason!, /unrecognised/);
  const incompatible = auditCrossModal({
    visionResults: [{
      tool: 'vision.lines', source: 'photo.png',
      result: { count: 3, lines: [{ length: 120 }] },
    }],
    constraints: [{ entity: 'longest_line', attr: 'length', op: '<=', value: 3, unit: 'm' }],
  });
  assert.equal(incompatible.verdict, 'HALT');
  assert.match(incompatible.haltReason!, /incompatible dimensions/);

  const compiled = compilePerceptionToSoilAtoms({ visionResults: [doorVision] });
  assert.equal(compiled.claims[0].sourceLayer, 'vision_symbol');
  assert.equal(compiled.atoms[0].provenance.tier, 'STRUCTURED');
});
