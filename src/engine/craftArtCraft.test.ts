import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CRAFT_TOOL_REGISTRY, createEmptyCraftWorkspace, executeCraftCommand,
  executeMcpToolCall, parseCraftCommandIntent,
} from './craftRuntime';
import { planNaturalLanguageCraftGoal } from './craftPlanner';
import { buildStorytoldMcpConfig } from './craftMcpBridge';

// Authored smoke (labelled smoke, NOT blind/sealed): runtime wiring of the
// ArtCraft tracks through registry, intent parser, workspace journal state,
// MCP dispatch, and planner.
test('smoke: registry + planner + gateway descriptors cover artcraft tracks', () => {
  const names = CRAFT_TOOL_REGISTRY.map((t) => t.name);
  for (const n of ['code.generate','code.edit','code.verify','motion.create','motion.edit','motion.export',
    'visual.create','visual.edit','visual.export','cad.create','cad.edit','cad.export',
    'craft.undo','craft.redo','craft.history']) assert.ok(names.includes(n), n);
  const plan = planNaturalLanguageCraftGoal('Create an animation timeline and export it, then draw a CAD blueprint with dimensions', null, true);
  assert.ok(plan && plan.steps.some((s) => s.command.startsWith('motion.create')));
  const cfg = buildStorytoldMcpConfig('./craft-workspace') as { gatewayDescriptors: Array<{ cli: string; modes: string[] }> };
  assert.deepEqual(cfg.gatewayDescriptors.map((g) => g.cli),
    ['cadcraft-cli','vectorcraft-cli','filmcraft-cli','photocraft-cli']);
  assert.ok(cfg.gatewayDescriptors.every((g) => g.modes.includes('--headless') && g.modes.includes('--bridge')));
});

test('smoke: visual/motion/cad/code commands render real artifacts + undo', async () => {
  let ws = createEmptyCraftWorkspace();
  const run = async (cmd: string) => {
    const intent = parseCraftCommandIntent(cmd, ws);
    assert.ok(intent, cmd);
    const r = await executeCraftCommand(intent!, ws);
    ws = r.workspace;
    return r;
  };
  let r = await run('/craft visual.create spec="artboard width=200 height=120 unit=px; rect id=a x=10 y=10 w=50 h=30 fill=#ff0000; text id=t x=10 y=80 text=Hi fontSize=20"');
  assert.equal(r.status, 'VERIFIED', r.summaryText);
  assert.ok(ws.artifacts.some((a) => a.fileName.endsWith('.svg')));
  assert.ok(ws.artifacts.some((a) => a.fileName.endsWith('.png')));
  assert.ok(ws.artifacts.some((a) => a.fileName.endsWith('.pdf')));
  r = await run('/craft craft.undo');
  assert.equal(r.status, 'VERIFIED', r.summaryText);
  r = await run('/craft craft.redo');
  assert.equal(r.status, 'VERIFIED', r.summaryText);

  r = await run('/craft motion.create spec="motion fps=10 duration=2 width=200 height=100; rect id=box x=0 y=10 w=20 h=20 fill=#ff0000 start=0 duration=2; keyframe layer=box time=0 x=0; keyframe layer=box time=2 x=100"');
  assert.equal(r.status, 'VERIFIED', r.summaryText);
  assert.ok(ws.artifacts.some((a) => a.fileName.includes('lottie') || a.fileName.endsWith('.json')));
  assert.ok(ws.artifacts.some((a) => a.fileName.endsWith('.apng') || a.mimeType === 'image/apng'));

  r = await run('/craft cad.create spec="drawing unit=mm width=200 height=120; rect id=plate x=10 y=10 w=80 h=50; circle id=hole cx=140 cy=60 r=20"');
  assert.equal(r.status, 'VERIFIED', r.summaryText);
  assert.ok(ws.artifacts.some((a) => a.fileName.endsWith('.dxf')));

  const mcp = await executeMcpToolCall('code_generate',
    { spec: 'Entity Counter: x:number[0..1000]\nAction inc(c: Counter): when c.x < 1000 then c.x += 1\nForbidden over: never inc when c.x > 1000' },
    createEmptyCraftWorkspace());
  assert.equal(mcp.ok, true, mcp.text);
  assert.ok(mcp.artifact?.fileName.endsWith('.zip'));
});
