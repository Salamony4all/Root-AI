/**
 * Authored smoke tests for craftCode — NOT blind/sealed validation.
 * Specs below were written knowing the engines; they check the wiring,
 * honesty gates (halt / unknown / bounded-only / not-run), structural
 * editing with rollback, and undo/redo. Zero mocks: the sandbox runner
 * test really executes the derived snippet in-process.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  codeGenerate, codeEdit, codeVerify, codeUndo, codeRedo, codeHistory,
  executeCraftCodeCommand, serializeCraftCodeState, parseCraftCodeState,
  CRAFT_CODE_SPEC_PATH,
} from './craftCode';

const COUNTER = `
Entity Counter: x:number[0..1000]
Action inc(c: Counter): when c.x < 1000 then c.x += 1
Forbidden over: never inc when c.x > 1000`;

const UNGUARDED = `
Entity Counter: x:number[0..10]
Action inc(c: Counter): when c.x >= 0 then c.x += 1
Forbidden over: never inc when c.x > 10`;

const UNKNOWN = `
Entity Token: code:string[pattern:^A+$]
Action setCode(t: Token, s: string): when s != "" then t.code = s`;

test('smoke: generate EN spec -> real ZIP, files, verified only on full pass', async () => {
  const r = await codeGenerate(COUNTER);
  assert.equal(r.ok, true);
  assert.equal(r.halted, false);
  assert.ok(r.zipBytes);
  // ZIP local-file-header magic PK\x03\x04.
  assert.deepEqual([...r.zipBytes!.slice(0, 4)], [0x50, 0x4b, 0x03, 0x04]);
  assert.match(r.sha256 ?? '', /^[0-9a-f]{64}$/);
  assert.equal(r.sha256, r.zipSha256);
  assert.match(r.specSha256, /^[0-9a-f]{64}$/);
  for (const p of ['domain/Counter.ts', 'actions/inc.ts', 'tests/unit.test.ts',
                   'ir/spec.ir.json', CRAFT_CODE_SPEC_PATH, 'package.json'])
    assert.ok(r.filePaths.includes(p), `missing ${p}`);
  assert.equal(r.safety?.status, 'proven_unbounded');
  assert.equal(r.verified, true);
  assert.ok(r.checks.find(c => c.name === 'certificate')?.ok);
  assert.ok(r.checks.find(c => c.name === 'evaluate')?.ok);
  assert.ok(r.tests.count > 0);
  // No runner injected: sandbox named not-run, never faked as pass.
  const sandbox = r.checks.find(c => c.name === 'sandbox');
  assert.equal(sandbox?.status, 'not-run');
  assert.equal(sandbox?.ok, null);
  // State is serializable.
  const restored = parseCraftCodeState(serializeCraftCodeState(r.state));
  assert.deepEqual(restored.files, r.state.files);
});

test('smoke: Arabic idafa bare-field spec generates', async () => {
  const r = await codeGenerate(`
كيان مستودع: مخزون:رقم[0..1000], سعة:رقم[0..2000], حالة:قائمة[مفتوح،مغلق]
فعل إغلاق(م:مستودع): عندما مخزون == 0 و حالة == مفتوح ثم حالة = مغلق
فعل فتح(م:مستودع): عندما مخزون المستودع < سعة المستودع و حالة م == مغلق ثم حالة المستودع = مفتوح
ممنوع منع_الإغلاق: أبدا إغلاق عندما مخزون > 0`);
  assert.equal(r.ok, true, r.summary);
  assert.ok(r.zipBytes);
  assert.ok(r.filePaths.includes('domain/مستودع.ts'));
  const specFile = r.files.find(f => f.path === CRAFT_CODE_SPEC_PATH);
  assert.match(specFile?.content ?? '', /مخزون المستودع/);
  // Idafa binding landed in the IR (bare مخزون -> م.مخزون).
  const ir = JSON.parse(r.state.irJson ?? '{}');
  const close = ir.actions.find((a: { name: string }) => a.name === 'إغلاق');
  assert.deepEqual(close.preconditions.map((c: { path: string }) => c.path),
    ['م.مخزون', 'م.حالة']);
});

test('smoke: contradiction halts with no ZIP', async () => {
  const r = await codeGenerate(`
Entity Counter: x:number[10..0]
Action inc(c: Counter): when c.x < 10 then c.x += 1`);
  assert.equal(r.ok, false);
  assert.equal(r.halted, true);
  assert.equal(r.verified, false);
  assert.equal(r.zipBytes, null);
  assert.equal(r.sha256, null);
  assert.deepEqual(r.files, []);
  assert.match(r.reasons.join('; '), /bounds 10\.\.0 empty/);
});

test('smoke: counterexample halts; applyRepair re-proves and emits', async () => {
  const halted = await codeGenerate(UNGUARDED);
  assert.equal(halted.ok, false);
  assert.equal(halted.zipBytes, null);
  assert.equal(halted.safety?.status, 'counterexample');
  assert.ok(halted.repair?.cond);
  assert.match(halted.reasons.join('; '), /repair available/);

  const repaired = await codeGenerate(UNGUARDED, { applyRepair: true });
  assert.equal(repaired.ok, true, repaired.summary);
  assert.equal(repaired.repairApplied, true);
  assert.equal(repaired.safety?.status, 'proven_unbounded');
  assert.equal(repaired.verified, true);
  assert.ok(repaired.zipBytes);
  // The guard is in the shipped spec (c.x <= 9 is the weakest precondition).
  assert.match(repaired.state.spec, /c\.x <= 9/);
});

test('smoke: unknown safety emits ZIP but verified:false, named', async () => {
  const r = await codeGenerate(UNKNOWN);
  assert.equal(r.ok, true);
  assert.ok(r.zipBytes);
  assert.equal(r.verified, false);
  assert.equal(r.safety?.status, 'unknown');
  const safetyCheck = r.checks.find(c => c.name === 'safety');
  assert.ok(safetyCheck?.status === 'unknown' || safetyCheck?.status === 'bounded-only');
  assert.match(r.reasons.join('; '), /bounded-only|safety unknown/);
});

test('smoke: edit add_field commits with exact diff; undo/redo/history', async () => {
  const gen = await codeGenerate(COUNTER);
  const edited = codeEdit(gen.state,
    { kind: 'add_field', entity: 'Counter', field: 'label:string[1..20]' });
  assert.equal(edited.committed, true, edited.summary);
  assert.equal(edited.rolledBack, false);
  assert.deepEqual(edited.diff.added, []);
  assert.deepEqual(edited.diff.removed, []);
  const changedPaths = edited.diff.changed.map(c => c.path);
  for (const p of ['domain/Counter.ts', 'ir/spec.ir.json', CRAFT_CODE_SPEC_PATH])
    assert.ok(changedPaths.includes(p), `diff missing ${p}`);
  for (const c of edited.diff.changed) {
    assert.ok(c.addedLines + c.removedLines > 0);
  }
  assert.match(edited.state.spec, /label:string\[1\.\.20\]/);
  // Input state untouched (immutable edit).
  assert.doesNotMatch(gen.state.spec, /label/);

  const hist = codeHistory(edited.state);
  assert.equal(hist.undoDepth, 1);
  assert.equal(hist.redoDepth, 0);
  assert.match(hist.summary, /add_field Counter\.label/);

  const undone = codeUndo(edited.state);
  assert.equal(undone.ok, true);
  assert.deepEqual(undone.state.files, gen.state.files);
  assert.doesNotMatch(undone.state.spec, /label/);

  const redone = codeRedo(undone.state);
  assert.equal(redone.ok, true);
  assert.deepEqual(redone.state.files, edited.state.files);

  // Undo survives JSON serialization of the state.
  const restored = parseCraftCodeState(serializeCraftCodeState(edited.state));
  assert.equal(codeUndo(restored).ok, true);
  // Empty stacks are named, not faked.
  assert.equal(codeUndo(gen.state).ok, false);
  assert.equal(codeRedo(gen.state).ok, false);
});

test('smoke: structural edits add_action / edit_field / remove_field; unsafe edit rolls back', async () => {
  const gen = await codeGenerate(COUNTER);
  const withDec = codeEdit(gen.state, { kind: 'add_action',
    spec: 'Action dec(c: Counter): when c.x > 0 then c.x -= 1' });
  assert.equal(withDec.committed, true, withDec.summary);
  assert.ok(withDec.diff.added.includes('actions/dec.ts'));

  const widened = codeEdit(withDec.state,
    { kind: 'edit_field', entity: 'Counter', field: 'x:number[0..2000]' });
  // Guard c.x < 1000 no longer reaches the new max; still safe either way,
  // but the preview decides — assert only that state is consistent.
  assert.equal(widened.committed, true, widened.summary);
  assert.match(widened.state.spec, /x:number\[0\.\.2000\]/);

  // Removing a field the actions use must roll back (audit unknown path).
  const badRemove = codeEdit(widened.state,
    { kind: 'remove_field', entity: 'Counter', field: 'x' });
  assert.equal(badRemove.committed, false);
  assert.equal(badRemove.rolledBack, true);
  assert.equal(badRemove.state, widened.state);

  // Adding an unguarded action that breaches the bound rolls back.
  const badAction = codeEdit(gen.state, { kind: 'add_action',
    spec: 'Action boom(c: Counter): when c.x >= 0 then c.x += 5000' });
  assert.equal(badAction.committed, false);
  assert.equal(badAction.rolledBack, true);
  assert.match(badAction.reasons.join('; '), /counterexample|contradiction/);
});

test('smoke: patch_file rollback on unsafe spec patch and absent find; benign patch diverges honestly', async () => {
  const gen = await codeGenerate(COUNTER);

  const unsafe = codeEdit(gen.state, { kind: 'patch_file',
    path: CRAFT_CODE_SPEC_PATH, find: 'c.x < 1000', replace: 'c.x >= 0' });
  assert.equal(unsafe.committed, false);
  assert.equal(unsafe.rolledBack, true);
  assert.equal(unsafe.state, gen.state);
  assert.match(unsafe.reasons.join('; '), /counterexample/);

  const absent = codeEdit(gen.state, { kind: 'patch_file',
    path: CRAFT_CODE_SPEC_PATH, find: 'no such text anywhere', replace: 'x' });
  assert.equal(absent.committed, false);
  assert.equal(absent.rolledBack, true);
  assert.match(absent.reasons.join('; '), /absent/);

  const missingFile = codeEdit(gen.state, { kind: 'patch_file',
    path: 'nope.ts', find: 'a', replace: 'b' });
  assert.equal(missingFile.rolledBack, true);

  // Benign hand patch commits, but divergence blocks verified:true.
  const benign = codeEdit(gen.state, { kind: 'patch_file',
    path: 'package.json', find: 'mizan-generated-system', replace: 'counter-system' });
  assert.equal(benign.committed, true, benign.summary);
  assert.deepEqual(benign.diff.changed.map(c => c.path), ['package.json']);
  assert.equal(benign.diff.changed[0].addedLines, 1);
  assert.equal(benign.diff.changed[0].removedLines, 1);
  assert.deepEqual(benign.state.divergedPaths, ['package.json']);
  assert.equal(benign.verified, false);
  const v = await codeVerify(benign.state);
  assert.equal(v.verified, false);
  assert.match(v.reasons.join('; '), /diverge/);
});

test('smoke: apply_repair edit on a halted-counterexample state', async () => {
  // Generate halts, but its state carries spec+IR; repair edit fixes it.
  const halted = await codeGenerate(UNGUARDED);
  assert.equal(halted.ok, false);
  const fixed = codeEdit(halted.state, { kind: 'apply_repair' });
  assert.equal(fixed.committed, true, fixed.summary);
  assert.equal(fixed.safety?.status, 'proven_unbounded');
  assert.match(fixed.state.spec, /c\.x <= 9/);
  assert.ok(fixed.state.files.length > 0);
});

test('smoke: codeVerify honest — proven true, unknown/bounded false, sandbox real', async () => {
  const good = await codeVerify(COUNTER);
  assert.equal(good.verified, true, good.summary);
  assert.equal(good.sandbox.status, 'not-run');
  assert.ok(good.evaluate.every(p => p.ok));
  assert.ok(good.evaluate.some(p => p.kind === 'forbidden'));

  const unknown = await codeVerify(UNKNOWN);
  assert.equal(unknown.verified, false);
  assert.match(unknown.reasons.join('; '), /bounded-only|safety unknown/);

  const bad = await codeVerify(UNGUARDED);
  assert.equal(bad.verified, false);
  assert.match(bad.reasons.join('; '), /counterexample/);

  // Injected runner really executes the derived snippet (no mock).
  const ran = await codeVerify(COUNTER, {
    runner: async (code: string) => {
      const result = new Function(code)() as { entities: string[]; actions: string[] };
      return { ok: result.entities.includes('Counter') && result.actions.includes('inc'),
        resultPreview: JSON.stringify(result) };
    },
  });
  assert.equal(ran.sandbox.status, 'pass');
  assert.equal(ran.verified, true);

  const runnerFailed = await codeVerify(COUNTER, {
    runner: async () => ({ ok: false, error: 'boom' }),
  });
  assert.equal(runnerFailed.sandbox.status, 'fail');
  assert.equal(runnerFailed.verified, false);
});

test('smoke: dispatch code.generate/edit/verify + craft.undo/history', async () => {
  const gen = await executeCraftCodeCommand('code.generate', { spec: COUNTER }, null);
  assert.equal(gen.ok, true, gen.summary);
  assert.equal(gen.artifacts.length, 1);
  assert.equal(gen.artifacts[0].mimeType, 'application/zip');
  assert.deepEqual([...gen.artifacts[0].bytes.slice(0, 2)], [0x50, 0x4b]);
  assert.ok(gen.state);

  const edited = await executeCraftCodeCommand('code.edit',
    { edit: { kind: 'add_field', entity: 'Counter', field: 'note:string' } }, gen.state);
  assert.equal(edited.ok, true, edited.summary);
  assert.equal(edited.artifacts.length, 1);

  const verified = await executeCraftCodeCommand('code.verify', {}, edited.state);
  assert.equal(typeof verified.ok, 'boolean');
  assert.match(verified.summary, /erified/);

  const hist = await executeCraftCodeCommand('craft.history', {}, edited.state);
  assert.equal(hist.ok, true);
  assert.match(hist.summary, /add_field/);

  const undone = await executeCraftCodeCommand('craft.undo', {}, edited.state);
  assert.equal(undone.ok, true);
  assert.deepEqual(undone.state?.files, gen.state?.files);

  const redone = await executeCraftCodeCommand('craft.redo', {}, undone.state);
  assert.equal(redone.ok, true);
  assert.deepEqual(redone.state?.files, edited.state?.files);

  const unknownCmd = await executeCraftCodeCommand('code.nope', {}, gen.state);
  assert.equal(unknownCmd.ok, false);
  assert.equal(unknownCmd.state, gen.state);
});
