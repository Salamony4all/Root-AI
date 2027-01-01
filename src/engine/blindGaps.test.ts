import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { compileSystem, parseSystem, auditSystem, evaluateSystem,
  satisfyingArgs } from './systemCompiler';
import { compileSpec } from './specCompiler';
import { compileSoilClaims, parseSoilGoal, solveSoilGoal } from './soilIr';
import { DEFAULT_LEXICON } from './lexicon';
import { composeFluentTextFromRoot, parseAlgebraicTextRequest } from './algebraicTextGenerator';
import { buildVerifierPacket } from './verifierLoop';

// Regression for Mohamed's blind sealed specs (2027-01-01). Those specs
// are SPENT — this is curriculum regression, NOT fresh sealed validation.
// A fresh blind set from Mohamed/builder is still needed.

const TELESCOPE = `
Entity Telescope: aperture:number[10..400], dome:enum[closed,opening,open,locked], tracking:boolean
Entity Observation: target:string, exposure_sec:number[1..3600], status:enum[queued,running,aborted,done], scope:ref[Telescope]
Action StartExposure(o:Observation): when o.status == queued && o.scope.dome == open && o.scope.tracking == true then o.status = running
Action AbortExposure(o:Observation): when o.status == running then o.status = aborted
Forbidden no_closed_dome_exposure: never StartExposure when o.scope.dome != open`;

const DAM = `
كيان سَدّ: منسوب:رقم[0..100], بوابة:قائمة[مغلقة،مفتوحة،صيانة], طوارئ:منطقي
فعل فتح_البوابة(س:سَدّ): عندما س.منسوب >= 85 && س.بوابة == مغلقة ثم س.بوابة = مفتوحة
ممنوع منع_الفتح_في_الصيانة: أبداً فتح_البوابة عندما س.بوابة == صيانة`;

function oracle(name: string, spec: string) {
  const compiled = compileSystem(spec);
  assert.equal(compiled.error, undefined, `${name}: ${compiled.error}`);
  assert.equal(compiled.audit.contradictions.length, 0,
    `${name}: ${JSON.stringify(compiled.audit.contradictions)}`);
  assert.equal(compiled.verified, false);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `mizan-blind-${name}-`));
  try {
    for (const f of compiled.files) {
      const full = path.join(dir, f.path);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, f.content);
    }
    const tsc = path.resolve('node_modules/typescript/bin/tsc');
    const typeRoots = path.resolve('node_modules/@types');
    const tsFiles = compiled.files.filter(f => f.path.endsWith('.ts')).map(f => f.path);
    execFileSync(process.execPath, [tsc, '--ignoreConfig', '--strict', '--target', 'es2022',
      '--module', 'nodenext', '--moduleResolution', 'nodenext', '--types', 'node',
      '--typeRoots', typeRoots, '--outDir', 'dist', '--rootDir', '.', ...tsFiles],
      { cwd: dir, encoding: 'utf8' });
    const out = execFileSync(process.execPath,
      ['--test', '--test-reporter=tap', 'dist/tests/unit.test.js', 'dist/tests/workflows.test.js'],
      { cwd: dir, encoding: 'utf8', env: { ...process.env, NODE_TEST_CONTEXT: undefined } });
    assert.match(out, /# fail 0/, out);
    return { compiled, pass: Number(out.match(/# pass (\d+)/)?.[1] ?? 0) };
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

test('blind regression: nested ref paths in preconditions + Forbidden (telescope oracle)', () => {
  const { pass } = oracle('telescope', TELESCOPE);
  assert.ok(pass >= 10, `only ${pass} generated tests`);
  const ir = parseSystem(TELESCOPE);
  const start = ir.actions.find(a => a.name === 'StartExposure')!;
  const good = satisfyingArgs(ir, start);
  assert.equal((good.o as unknown as { scope: { dome: string } }).scope.dome, 'open');
  assert.equal(evaluateSystem(ir, 'StartExposure', good).ok, true);
  const bad = structuredClone(good);
  (bad.o as unknown as { scope: { dome: string } }).scope.dome = 'closed';
  const rejected = evaluateSystem(ir, 'StartExposure', bad);
  assert.equal(rejected.ok, false);
  if (!rejected.ok) assert.match(rejected.reason, /forbidden:no_closed_dome_exposure/);
  // Unknown nested hop is an audit contradiction, never silently accepted.
  const broken = parseSystem(TELESCOPE.replace('o.scope.dome != open', 'o.scope.lens != open'));
  assert.ok(auditSystem(broken).contradictions.some(c => /unknown path o\.scope\.lens/.test(c.detail)));
  const badEnum = parseSystem(TELESCOPE.replace('o.scope.dome != open', 'o.scope.dome != ajar'));
  assert.ok(auditSystem(badEnum).contradictions.some(c => /not a member of enum/.test(c.detail)));
});

test('blind regression: pure Arabic types/comma/diacritic spec (dam oracle + single-entity)', () => {
  const { compiled, pass } = oracle('dam', DAM);
  assert.ok(pass >= 5, `only ${pass} generated tests`);
  assert.equal(compiled.ir!.entities[0].name, 'سَدّ');
  assert.deepEqual(compiled.ir!.entities[0].fields.map(f => f.type), ['number', 'enum', 'boolean']);
  assert.deepEqual(compiled.ir!.entities[0].fields[1].values, ['مغلقة', 'مفتوحة', 'صيانة']);
  // Same surface through the single-entity compiler.
  const single = compileSpec(DAM.replace('(س:سَدّ)', '').replaceAll('س.', ''));
  assert.equal(single.error, undefined, single.error);
  assert.equal(single.audit.contradictions.length, 0);
});

test('blind regression: root ن-ظ-م gloss is organize, not enact', () => {
  const en = composeFluentTextFromRoot('ن-ظ-م').registers.neutral.englishText;
  assert.match(en, /organizer organized/);
  assert.doesNotMatch(en, /enact/);
});

test('blind regression: combined root-compose + Express bullets both run', async () => {
  const combined = '- Compose fluent Arabic and English text from root ن-ظ-م\n' +
    '- Express: drought reduces river flow; reduced river flow lowers reservoir level; low reservoir level restricts hydropower';
  const req = parseAlgebraicTextRequest(combined);
  assert.equal(req?.root, 'ن-ظ-م');
  assert.match(req?.propositionsText ?? '', /drought reduces/);
  const pkt = await buildVerifierPacket(combined, DEFAULT_LEXICON);
  assert.match(pkt.prose, /organizer organized/);
  assert.match(pkt.prose, /Drought reduces river flow/);
  assert.match(pkt.prose, /restricts hydropower/);
  assert.equal(pkt.verified, false);
  assert.ok(pkt.soilAtoms?.some(a => a.predicate === 'restrict'));
});

test('blind regression: causal state-qualified chain composes, negatives stay UNPROVED', () => {
  const atoms = compileSoilClaims([
    'drought reduces river flow',
    'reduced river flow lowers reservoir level',
    'low reservoir level restricts hydropower',
  ], 'user proposition algebra', 'USER', DEFAULT_LEXICON);
  // No garbage CLAUSE fallback atom beside the structured atoms.
  assert.equal(atoms.length, 3, JSON.stringify(atoms.map(a => [a.id, a.predicate, a.args])));
  const ask = (q: string) => solveSoilGoal(parseSoilGoal(q)!, atoms).status;
  assert.equal(ask('Does drought restrict hydropower?'), 'PROVED_TRUE');
  assert.equal(ask('Does drought lower reservoir level?'), 'PROVED_TRUE');
  assert.equal(ask('Does drought increase hydropower?'), 'UNPROVED');
  assert.equal(ask('Does drought restrict rainfall?'), 'UNPROVED');
  // Sign-flip chain yields causes only, never the flipped verb.
  const flip = compileSoilClaims([
    'drought reduces river flow',
    'reduced river flow increases erosion',
  ], 'user proposition algebra', 'USER', DEFAULT_LEXICON);
  assert.equal(solveSoilGoal(parseSoilGoal('Does drought increase erosion?')!, flip).status, 'UNPROVED');
});
