import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compileTextSpec } from './craftBrainBridge';
import {
  recordPerceptionAtoms, tryResolveWithBrainLoop,
  type BrainLoopWorkspace, type BrainToolExecutor,
} from './craftBrainLoop';
import {
  createEmptyCraftWorkspace, executeCraftCommand, parseCraftCommandIntent,
  serializeCraftWorkspaceForRpc, hydrateCraftWorkspaceFromRpc,
  type CraftWorkspaceState,
} from './craftRuntime';
import { parseSceneSpec, renderSceneRgba } from './craftScene3d';
import { inverseFitVision } from './craftVision3dRecon';

/**
 * Drop 3B brain->body loop: structural entity extraction (no
 * whitelist), multi-turn perceived-atom memory, autonomous bounded
 * dispatch with trace, honest abstention / no hijack, box vs
 * cylinder MDL. Authored smoke, not sealed.
 */

const doorVision = {
  tool: 'vision.match_symbol', source: 'plan.png', label: 'door',
  result: { verified: false, count: 6, threshold: 0.55, detections: [] },
};
const calibrate = {
  tool: 'vision.calibrate_3d', source: 'facade.png',
  result: {
    verified: false,
    height: { refMm: 2000, heightMm: 4228, uncertaintyMm: 62 },
  },
};

function wsWith(...records: Array<Parameters<typeof recordPerceptionAtoms>[1]>): CraftWorkspaceState {
  const ws = createEmptyCraftWorkspace();
  for (const r of records) recordPerceptionAtoms(ws, r);
  return ws;
}

test('entity extraction is structural: crane / برج / unseen Arabic nouns', () => {
  const crane = compileTextSpec('max height of crane is 12 m');
  assert.equal(crane.constraints[0]?.entity, 'crane');
  assert.equal(crane.constraints[0]?.attr, 'height');
  const tower = compileTextSpec('الحد الأقصى لارتفاع البرج 15 متر');
  assert.equal(tower.constraints[0]?.entity, 'برج');
  assert.equal(tower.constraints[0]?.value, 15);
  for (const [text, entity, value] of [
    ['عدد النوافذ 8', 'windows', 8],
    ['عدد الأعمدة 12', 'columns', 12],
    ['عدد المصابيح 14', 'مصابيح', 14], // unseen noun: stays Arabic
  ] as const) {
    const spec = compileTextSpec(text);
    assert.equal(spec.atoms[0]?.args[0], entity, text);
    assert.equal(spec.atoms[0]?.attr?.value, value, text);
    assert.equal(spec.atoms[0]?.attr?.exactDiscrete, true, text);
  }
});

test('multi-turn memory: Turn-1 perception, Turn-2 plain reasoning', async () => {
  // Turn 1: vision saw 6 doors; atoms persist in workspace state.
  const ws = wsWith(doorVision);
  assert.ok(ws.perceivedAtoms?.some(
    (a) => a.args[0] === 'doors' && a.attr?.value === 6 && a.verified === false));

  // Turn 2: plain claim, no Craft prefix -> TAARUD + Furqan.
  const claim = await tryResolveWithBrainLoop(
    'The contract specifies 9 doors', ws);
  assert.ok(claim, 'brain loop must resolve');
  assert.equal(claim.verdict, 'TAARUD', claim.answerEn);
  assert.match(claim.answerEn, /Furqan/);
  assert.equal(claim.autonomousTrace.length, 0);
  assert.equal(claim.verified, false);
  assert.ok(claim.workspace.lastAudit);

  // Count question answered from memory (single source: MUTASHABIH).
  const count = await tryResolveWithBrainLoop(
    'How many doors were in the drawing?', claim.workspace);
  assert.ok(count);
  assert.match(count.answerEn, /doors count = 6/);
  const countAr = await tryResolveWithBrainLoop(
    'كم عدد الأبواب في المخطط؟', count.workspace);
  assert.ok(countAr);
  assert.match(countAr.answerEn, /doors count = 6/);

  // Calibrated height vs plain exceed question (EN + AR entity bind).
  const wsH = wsWith(calibrate);
  const exceed = await tryResolveWithBrainLoop(
    'Does the tower exceed 3 m?', wsH);
  assert.ok(exceed);
  assert.equal(exceed.verdict, 'TAARUD', exceed.answerEn);
  assert.match(exceed.answerEn, /VIOLATION/);
  const exceedAr = await tryResolveWithBrainLoop(
    'هل يتجاوز البرج 15 متر؟', exceed.workspace);
  assert.ok(exceedAr);
  assert.match(exceedAr.answerEn, /PASS/, exceedAr.answerEn);

  // Persistence survives serialize/hydrate (session state).
  const hydrated = hydrateCraftWorkspaceFromRpc(
    serializeCraftWorkspaceForRpc(exceedAr.workspace));
  assert.ok(hydrated.perceivedAtoms?.some((a) => a.attr?.name === 'height'));
  assert.ok(hydrated.lastAudit);
});

test('autonomous dispatch: un-inspected solid + PDF gap, trace, cap', async () => {
  // Build a real solid, then wipe perceived memory: the brain must
  // dispatch solid3d.inspect itself to answer in one turn.
  const intent = parseCraftCommandIntent('/craft solid3d.pipe spec="box(200,100,100)"');
  const built = await executeCraftCommand(intent!, createEmptyCraftWorkspace());
  assert.ok(built.workspace.perceivedAtoms?.length, 'pipe captures perceived atoms');
  const ws: CraftWorkspaceState = {
    ...built.workspace, perceivedAtoms: [], lastAudit: null,
    craftBrainState: null,
    artifacts: built.workspace.artifacts.map((a) => ({ ...a, perception: undefined })),
  };
  const executor: BrainToolExecutor<CraftWorkspaceState> = async (tool, w) => {
    const i = parseCraftCommandIntent(`/craft ${tool}`, w);
    assert.ok(i, tool);
    const out = await executeCraftCommand(i, w);
    return { workspace: out.workspace, ok: out.status !== 'HALTED', summary: out.summaryText };
  };
  const res = await tryResolveWithBrainLoop(
    'What is the volume of the solid and is it under 2 L?', ws, executor);
  assert.ok(res);
  assert.equal(res.autonomousTrace.length, 1, res.answerEn);
  assert.equal(res.autonomousTrace[0].tool, 'solid3d.inspect');
  assert.ok(res.autonomousTrace[0].atomCount > 0);
  assert.match(res.answerEn, /volume/);
  // 2,000,000 mm^3 == 2 L exactly: PASS (<=), never float-coerced.
  assert.match(res.answerEn, /PASS/, res.answerEn);
  assert.ok(res.workspace.perceivedAtoms?.some((a) => a.attr?.name === 'volume'));

  const water = await tryResolveWithBrainLoop(
    'Is the solid watertight and under 2 L?', res.workspace, executor);
  assert.ok(water);
  assert.match(water.answerEn, /watertight = true/);
  assert.equal(water.autonomousTrace.length, 0, 'already perceived: no re-dispatch');

  // PDF invoice gap: executor supplies the table perception record;
  // exact BOQ arithmetic runs in the same turn.
  const pdfWs: BrainLoopWorkspace = {
    artifacts: [{
      id: 'inv-1', fileName: 'invoice.pdf', mimeType: 'application/pdf',
    }],
    activeArtifactId: 'inv-1', perceivedAtoms: [],
  };
  let calls = 0;
  const pdfExecutor: BrainToolExecutor<BrainLoopWorkspace> = async (tool, w) => {
    calls++;
    assert.equal(tool, 'pdf.extract_tables');
    return {
      workspace: w, ok: true,
      perception: {
        tool: 'pdf.extract_tables', source: 'invoice.pdf',
        result: {
          rows: [{ kind: 'data', values: {
            description: 'Door', qty: '4', rate: '25.50', amount: '120.00',
          } }],
        },
      },
    };
  };
  const inv = await tryResolveWithBrainLoop(
    'Check the invoice arithmetic', pdfWs, pdfExecutor);
  assert.ok(inv);
  assert.equal(calls, 1);
  assert.equal(inv.autonomousTrace[0].tool, 'pdf.extract_tables');
  assert.match(inv.answerEn, /TAARUD delta 18/, inv.answerEn);
  assert.ok(inv.workspace.perceivedAtoms?.length);
});

test('honest abstention + no hijack of unrelated dialogue', async () => {
  const empty = createEmptyCraftWorkspace();
  assert.equal(await tryResolveWithBrainLoop(
    'What is the height of the Eiffel Tower?', empty), null);
  assert.equal(await tryResolveWithBrainLoop(
    'The contract specifies 9 doors', empty), null,
    'claim with no perceived counterpart passes through');
  assert.equal(await tryResolveWithBrainLoop(
    'Explain photosynthesis', wsWith(doorVision)), null);

  // Metric question, uncalibrated image only: abstain, name the gap.
  const imgWs: BrainLoopWorkspace = {
    artifacts: [{ id: 'img-1', fileName: 'photo.png', mimeType: 'image/png' }],
    activeArtifactId: 'img-1', perceivedAtoms: [],
  };
  const abstain = await tryResolveWithBrainLoop(
    'Does the building exceed 3 m?', imgWs);
  assert.ok(abstain);
  assert.equal(abstain.verdict, 'MUTASHABIH');
  assert.match(abstain.answerEn, /no metric scale|no calibrated/);
  assert.equal(abstain.verified, false);
});

test('inverse_fit MDL: red box is box, blue cylinder is cylinder', () => {
  const render = (spec: string) => {
    const r = renderSceneRgba(parseSceneSpec(spec),
      { width: 128, height: 96, samples: 1 });
    return { width: 128, height: 96, rgba: Array.from(r.rgba) };
  };
  const box = inverseFitVision(render('a red box'), { kind: 'auto' });
  assert.equal(box.kind, 'box', JSON.stringify(box.candidates));
  assert.ok(box.silhouetteIoU >= 0.9, `box IoU ${box.silhouetteIoU}`);
  const cyl = inverseFitVision(render('a blue cylinder'), { kind: 'auto' });
  assert.equal(cyl.kind, 'cylinder', JSON.stringify(cyl.candidates));
  assert.ok(cyl.silhouetteIoU >= 0.9, `cyl IoU ${cyl.silhouetteIoU}`);
});
