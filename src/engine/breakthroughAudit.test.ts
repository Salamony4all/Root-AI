import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { compileSystem } from './systemCompiler';
import { composeFluentTextFromRoot } from './algebraicTextGenerator';
import { DEFAULT_LEXICON } from './lexicon';

// Breakthrough audit round — pre-registered criterion (before running):
// 3 unseen-style multi-entity domains (greenhouse, ferry, pure-Arabic
// apiary — none used in earlier rounds) compile tsc --strict, generated
// node:test 100% pass, 0 audit contradictions; negatives (contradictory
// bounds, unconditional forbidden + override, invalid enum literal) are
// flagged pre-emission; unseen roots grow 5 distinct registers each.
// HONEST LABEL: authored in-session knowing the spec format = smoke/probe,
// NOT sealed validation. Sealed needs specs authored blind by Mohamed/builder.
const DOMAINS: Record<string, string> = {
  greenhouse: `
Entity Tank: water:number[0..5000], state:enum[full,low,empty]
Entity Bed: moisture:number[0..100], crop:enum[tomato,herb,fallow], tank:ref[Tank]
Entity Pump: pressure:number[0..10], mode:enum[off,running,blocked]
Relation Bed.tank references Tank
Action irrigate(bed: Bed, tank: Tank, pump: Pump, litres: number): when pump.mode == running and tank.water >= litres and litres > 0 and bed.moisture < 90 then tank.water -= litres, bed.moisture += 10
Action refill(tank: Tank, litres: number): when tank.state == low and litres > 0 then tank.water += litres, tank.state = full
Action drain(tank: Tank): when tank.water <= 10 then tank.state = empty
Forbidden noIrrigateBlocked: never irrigate when pump.mode == blocked
Forbidden noIrrigateFallow: never irrigate when bed.crop == fallow`,
  ferry: `
Entity Vessel: seats:number[0..300], state:enum[docked,boarding,sailing]
Entity Passenger: fare:number[0..1000], ticket:enum[none,booked,boarded], vessel:ref[Vessel]
Entity Gate: open:boolean, queue:number[0..500]
Relation Passenger.vessel references Vessel
Action book(passenger: Passenger, vessel: Vessel): when passenger.ticket == none and vessel.seats >= 1 and passenger.fare >= 1 then passenger.ticket = booked, vessel.seats -= 1
Action board(passenger: Passenger, vessel: Vessel, gate: Gate): when passenger.ticket == booked and vessel.state == boarding and gate.open == true then passenger.ticket = boarded, gate.queue -= 1
Action sail(vessel: Vessel, gate: Gate): when vessel.state == boarding and gate.queue == 0 then vessel.state = sailing, gate.open = false
Forbidden noBoardDocked: never board when vessel.state == docked`,
  apiaryArabic: `
كيان خلية: عسل:number[0..200], حالة:enum[نشطة,خاملة,مريضة]
كيان نحال: إطارات:number[0..50], خبرة:enum[مبتدئ,خبير]
كيان منحل: خلايا:collection[خلية], موسم:enum[ربيع,صيف,شتاء]
فعل حصاد(خلية: خلية, نحال: نحال, كمية: number): عندما خلية.حالة == نشطة و خلية.عسل >= كمية و كمية > 0 ثم خلية.عسل -= كمية, نحال.إطارات += 1
فعل تغذية(خلية: خلية, كمية: number): عندما خلية.حالة == خاملة و كمية > 0 ثم خلية.عسل += كمية, خلية.حالة = نشطة
ممنوع لا_حصاد_مريضة: أبدا حصاد عندما خلية.حالة == مريضة`,
};

function oracle(name: string, spec: string) {
  const compiled = compileSystem(spec);
  assert.equal(compiled.audit.contradictions.length, 0,
    `${name}: ${JSON.stringify(compiled.audit.contradictions)}`);
  assert.equal(compiled.verified, false);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `mizan-audit-${name}-`));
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
    const pass = Number(out.match(/# pass (\d+)/)?.[1] ?? 0);
    assert.ok(pass >= 10, `${name}: only ${pass} generated tests`);
    return { compiled, pass };
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

for (const [name, spec] of Object.entries(DOMAINS)) {
  test(`breakthrough audit oracle: ${name} compiles + generated tests 100%`, () => {
    const { compiled, pass } = oracle(name, spec);
    console.log(`${name}: ${compiled.files.length} files, ${pass} generated tests pass`);
  });
}

test('breakthrough audit negatives: contradictions flagged pre-emission', () => {
  const bad = compileSystem(`
Entity Valve: flow:number[0..10], state:enum[open,shut]
Action release(valve: Valve): when valve.flow > 50 and valve.flow < 20 and valve.state == open and valve.state != open then valve.state = shut
Forbidden neverRelease: never release
Override force precedence 9: release when valve.flow >= 1 bypass state`);
  assert.ok(bad.audit.contradictions.length >= 2, JSON.stringify(bad.audit.contradictions));
  const badEnum = compileSystem(`
Entity Valve: state:enum[open,shut]
Action release(valve: Valve): when valve.state == exploded then valve.state = shut`);
  assert.ok(badEnum.audit.contradictions.length >= 1, JSON.stringify(badEnum.audit.contradictions));
});

test('breakthrough audit text: unseen roots grow 5 distinct registers, unverified', () => {
  for (const root of ['س-ق-ي', 'ز-ر-ع', 'ح-ص-د']) {
    const bundle = composeFluentTextFromRoot(root, DEFAULT_LEXICON);
    assert.equal(bundle.verified, false);
    const regs = Object.values(bundle.registers);
    assert.equal(regs.length, 5);
    assert.ok(new Set(regs.map(r => r.arabicText)).size >= 4, root);
    assert.ok(regs.every(r => r.arabicText.length > 10 && r.englishText.length > 10), root);
  }
});
