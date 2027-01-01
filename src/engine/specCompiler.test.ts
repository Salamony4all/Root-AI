import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { compileSpec, parseSpec, auditSpec, evaluateTransition, looksLikeSpec } from './specCompiler';

// Mīzān Coding probe — authored specs (smoke/probe, NOT sealed validation):
// the compiler has no domain templates, so 5 domains it was never written
// for must compile (tsc --noEmit on generated code), execute their own
// generated node:test suites at 100%, and audit with 0 contradictions.
const DOMAINS: Record<string, string> = {
  escrow: `
Entity Escrow: status:enum[open,funded,released,refunded], amount:number[0..100000], balance:number[0..100000], actorRole:enum[buyer,seller,admin]
Action fund (Form IV, root م-و-ل): when status == open and amount >= 1 then status = funded, balance += amount
Action release (Form IV, root ح-ر-ر): when status == funded and balance >= 1 then status = released, balance = 0
Action refund (Form IV, root ر-د-د): when status == funded then status = refunded, balance = 0
Forbidden noRefundAfterRelease: never refund when status == released
Forbidden noReleaseUnfunded: never release when status == open
Override adminRelease precedence 10: release when actorRole == admin bypass status`,
  rbac: `
Entity Access: role:enum[guest,user,admin], clearance:number[0..5], suspended:boolean, granted:boolean
Action grant (Form IV, root م-ن-ح): when role == admin and clearance >= 3 and suspended == false then granted = true
Action revoke (Form IV, root س-ح-ب): when granted == true then granted = false
Forbidden noGrantSuspended: never grant when suspended == true
Override breakGlass precedence 5: grant when role == admin bypass clearance`,
  rateLimiter: `
Entity Bucket: tokens:number[0..100], limit:number[1..100], blocked:boolean
Action consume (Form IV, root س-ح-ب): when tokens >= 1 and blocked == false then tokens -= 1
Action refill (Form IV, root م-ل-أ): when tokens < 100 then tokens = 100
Action block (Form IV, root ح-ج-ب): when tokens == 0 then blocked = true
Forbidden noConsumeBlocked: never consume when blocked == true
Override vipConsume precedence 3: consume when limit >= 100 bypass blocked`,
  orderFulfillment: `
Entity Order: status:enum[pending,paid,shipped,delivered,cancelled], total:number[0..10000], stock:number[0..1000]
Action pay (Form IV, root د-ف-ع): when status == pending and total >= 1 then status = paid
Action ship (Form IV, root ش-ح-ن): when status == paid and stock >= 1 then status = shipped, stock -= 1
Action deliver (Form VII, root س-ل-م): when status == shipped then status = delivered
Action cancel (Form IV, root ل-غ-ي): when status == pending then status = cancelled
Forbidden noShipCancelled: never ship when status == cancelled
Forbidden noCancelShipped: never cancel when status == shipped
Override expedite precedence 7: ship when total >= 5000 bypass status`,
  triageArabic: `
كيان Triage: severity:number[0..10], status:enum[waiting,treating,discharged], doctorAvailable:boolean
فعل admit (صيغة IV, جذر ق-ب-ل): عندما status == waiting و severity >= 5 و doctorAvailable == true ثم status = treating
Action discharge (Form IV, root خ-ر-ج): when status == treating and severity <= 2 then status = discharged
ممنوع noAdmitNoDoctor: أبدا admit عندما doctorAvailable == false
أولوية critical أسبقية 9: admit عندما severity >= 9 تجاوز doctorAvailable`,
};

test('mizan coding spec compiler', async (t) => {
  await t.test('audit detects contradictions and abduces missing cases before code', () => {
    const bad = parseSpec(`
Entity X: status:enum[a,b], n:number[10..1]
Action go (Form IV, root ف-ع-ل): when status == a and status == b and n >= 1 then status = c
Forbidden neverGo: never go when status == a`);
    const audit = auditSpec(bad);
    assert.ok(audit.contradictions.length >= 3, JSON.stringify(audit.contradictions));
    assert.equal(audit.verified, false);
    const open = compileSpec(DOMAINS.escrow);
    assert.equal(open.audit.contradictions.length, 0);
    assert.ok(open.audit.questions.length >= 1); // unreachable initial state abduced
    assert.equal(open.verified, false);
    assert.ok(looksLikeSpec(DOMAINS.triageArabic));
    assert.ok(!looksLikeSpec('Open YouTube on my phone'));
  });

  await t.test('IR semantics: forbidden, override precedence, boundaries', () => {
    const ir = parseSpec(DOMAINS.escrow);
    const funded = { status: 'funded', amount: 50, balance: 50, actorRole: 'buyer' };
    assert.equal(evaluateTransition(ir, funded, 'release').ok, true);
    assert.equal(evaluateTransition(ir, { ...funded, status: 'released' }, 'refund').ok, false);
    assert.equal(evaluateTransition(ir, { ...funded, status: 'open' }, 'release').ok, false);
    assert.equal(evaluateTransition(ir, { ...funded, status: 'open', actorRole: 'admin' }, 'release').ok, true);
    assert.equal(evaluateTransition(ir, { ...funded, balance: 0 }, 'release').ok, false);
  });

  await t.test('adversarial: unconditional forbidden cannot be bypassed by override', () => {
    const spec = `
Entity Vault: status:enum[sealed,open], admin:boolean
Action open (Form IV, root ف-ت-ح): when status == sealed then status = open
Forbidden neverOpen: never open
Override adminOpen precedence 10: open when admin == true bypass status`;
    const ir = parseSpec(spec);
    const r = evaluateTransition(ir, { status: 'sealed', admin: true }, 'open');
    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.reason, 'forbidden:neverOpen');
    assert.ok(auditSpec(ir).contradictions.some(c => /unconditional/.test(c.detail)));
    const compiled = compileSpec(spec, 'spec');
    assert.match(compiled.code, /0 > 0/); // generated guard requires when.length > 0
    assert.match(compiled.tests, /forbidden neverOpen/);
  });

  await t.test('adversarial: pure Arabic identifiers end-to-end', () => {
    const spec = `
كيان صيدلية: الحالة:enum[مفتوحة,مغلقة], المخزون:number[0..100], المدير:boolean
فعل صرف (صيغة IV, جذر ص-ر-ف): عندما الحالة == مفتوحة و المخزون >= 1 ثم المخزون -= 1
ممنوع منع_الصرف: أبدا صرف عندما المدير == false
أولوية تجاوز_المدير أسبقية 5: صرف عندما المدير == true تجاوز المخزون`;
    assert.ok(looksLikeSpec(spec));
    const ir = parseSpec(spec);
    assert.equal(ir.entity.name, 'صيدلية');
    assert.equal(evaluateTransition(ir, { 'الحالة': 'مفتوحة', 'المخزون': 3, 'المدير': true }, 'صرف').ok, true);
    assert.equal(evaluateTransition(ir, { 'الحالة': 'مفتوحة', 'المخزون': 3, 'المدير': false }, 'صرف').ok, false);
    const compiled = compileSpec(spec, 'spec');
    assert.equal(compiled.audit.contradictions.length, 0, JSON.stringify(compiled.audit.contradictions));
    assert.match(compiled.code, /export function صرف/);
    assert.match(compiled.code, /المخزون: number/);
    // Generated Arabic-identifier TS must actually compile + pass its tests.
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mizan-arabic-'));
    try {
      fs.writeFileSync(path.join(dir, 'spec.ts'), compiled.code);
      fs.writeFileSync(path.join(dir, 'spec.test.ts'), compiled.tests);
      const tsc = path.join(process.cwd(), 'node_modules', 'typescript', 'bin', 'tsc');
      execFileSync(process.execPath, [tsc, '--strict', '--target', 'es2022',
        '--module', 'nodenext', '--moduleResolution', 'nodenext', '--types', 'node',
        '--typeRoots', path.join(process.cwd(), 'node_modules', '@types'), '--outDir', 'out',
        'spec.ts', 'spec.test.ts'], { cwd: dir, stdio: 'pipe' });
      const out = execFileSync(process.execPath, ['--test', '--test-reporter=tap', 'out/spec.test.js'],
        { cwd: dir, encoding: 'utf8', env: { ...process.env, NODE_TEST_CONTEXT: undefined } });
      assert.equal(Number(out.match(/# fail (\d+)/)?.[1] ?? -1), 0, out);
      assert.ok(Number(out.match(/# pass (\d+)/)?.[1] ?? 0) >= 5, out);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });

  await t.test('adversarial: interval and ==/!= contradictions flagged in audit', () => {
    const interval = auditSpec(parseSpec(`
Entity Room: temp:number[-50..100], status:enum[open,closed]
Action heat (Form IV, root س-خ-ن): when temp > 50 and temp < 20 then status = open`));
    assert.ok(interval.contradictions.some(c => /interval empty/.test(c.detail)),
      JSON.stringify(interval.contradictions));
    const strictEdge = auditSpec(parseSpec(`
Entity Room: temp:number[-50..100], status:enum[open,closed]
Action heat (Form IV, root س-خ-ن): when temp >= 20 and temp < 20 then status = open`));
    assert.ok(strictEdge.contradictions.some(c => /interval empty/.test(c.detail)));
    const eqNe = auditSpec(parseSpec(`
Entity Room: temp:number[-50..100], status:enum[open,closed]
Action heat (Form IV, root س-خ-ن): when status == open and status != open then temp = 20`));
    assert.ok(eqNe.contradictions.some(c => /== open and != open/.test(c.detail)),
      JSON.stringify(eqNe.contradictions));
    const okSpec = auditSpec(parseSpec(`
Entity Room: temp:number[-50..100], status:enum[open,closed]
Action heat (Form IV, root س-خ-ن): when temp >= 20 and temp <= 20 and status != closed then status = open`));
    assert.ok(!okSpec.contradictions.some(c => /interval empty|!=/.test(c.detail)),
      JSON.stringify(okSpec.contradictions));
  });

  await t.test('adversarial: malformed spec never throws, returns audit error packet', () => {
    const bad = `
Entity Broken: status:enum[open,closed]
Action go (Form IV, root ف-ع-ل): when status ~~ open then status = closed`;
    assert.ok(looksLikeSpec(bad));
    const compiled = compileSpec(bad); // must not throw
    assert.equal(compiled.ir, null);
    assert.ok(compiled.error);
    assert.equal(compiled.code, '');
    assert.equal(compiled.audit.contradictions.length, 1);
    assert.match(compiled.prose, /couldn't parse/);
    assert.equal(compiled.verified, false);
    const noEntity = compileSpec('Action go: then x = 1');
    assert.equal(noEntity.ir, null);
    assert.ok(noEntity.error);
  });

  for (const [name, spec] of Object.entries(DOMAINS)) {
    await t.test(`unseen domain ${name}: generated code compiles + tests 100%`, () => {
      const compiled = compileSpec(spec, 'spec');
      assert.equal(compiled.audit.contradictions.length, 0,
        `${name}: ${JSON.stringify(compiled.audit.contradictions)}`);
      assert.match(compiled.code, /Form IV/);
      assert.match(compiled.tests, /forbidden/);
      assert.match(compiled.tests, /boundary|bound/);
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), `mizan-${name}-`));
      try {
        fs.writeFileSync(path.join(dir, 'spec.ts'), compiled.code);
        fs.writeFileSync(path.join(dir, 'spec.test.ts'), compiled.tests);
        const tsc = path.join(process.cwd(), 'node_modules', 'typescript', 'bin', 'tsc');
        execFileSync(process.execPath, [tsc, '--noEmit', '--strict', '--target', 'es2022',
          '--module', 'nodenext', '--moduleResolution', 'nodenext', '--types', 'node', '--typeRoots', path.join(process.cwd(), 'node_modules', '@types'), 'spec.ts', 'spec.test.ts'],
          { cwd: dir, stdio: 'pipe' });
        execFileSync(process.execPath, [tsc, '--strict', '--target', 'es2022',
          '--module', 'nodenext', '--moduleResolution', 'nodenext', '--types', 'node', '--typeRoots', path.join(process.cwd(), 'node_modules', '@types'), '--outDir', 'out',
          'spec.ts', 'spec.test.ts'], { cwd: dir, stdio: 'pipe' });
        const out = execFileSync(process.execPath, ['--test', '--test-reporter=tap', 'out/spec.test.js'],
          { cwd: dir, encoding: 'utf8', env: { ...process.env, NODE_TEST_CONTEXT: undefined } });
        const pass = Number(out.match(/# pass (\d+)/)?.[1] ?? 0);
        const fail = Number(out.match(/# fail (\d+)/)?.[1] ?? -1);
        assert.equal(fail, 0, out);
        assert.ok(pass >= 10, `${name}: only ${pass} generated tests`);
      } finally { fs.rmSync(dir, { recursive: true, force: true }); }
    });
  }
});
