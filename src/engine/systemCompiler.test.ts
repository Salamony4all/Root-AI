import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { compileSystem, parseSystem, auditSystem, evaluateSystem,
  emitProjectTree, synthesizeWorkflows, looksLikeSystem, TARGETS, adaptProjectTree,
  ingestOpenApi, ingestPrisma, ingestSql, ingestTypeScriptInterfaces } from './systemCompiler';

// Milestone 2 probe — authored multi-entity specs (smoke/probe, NOT sealed
// validation): materialize the emitted folder tree, compile cross-file
// imports with tsc --strict, run node --test at 100% on 3 domains
// (one pure Arabic). Expected values derive from IR semantics; the oracle
// proves compilation+execution fidelity, not external spec truth.
const DOMAINS: Record<string, string> = {
  banking: `
Entity Account: balance:number[0..1000000], status:enum[open,frozen]
Entity Order: total:number[0..100000], state:enum[pending,paid,shipped], account:ref[Account]
Entity Inventory: stock:number[0..10000], items:collection[Order]
Relation Order.account references Account
Relation Inventory.items contains Order
Action transfer(from: Account, to: Account, amount: number): when from.balance >= amount and amount > 0 and from.status == open then from.balance -= amount, to.balance += amount
Action pay(order: Order, account: Account): when order.state == pending and account.balance >= order.total then order.state = paid, account.balance -= order.total
Action ship(order: Order, inventory: Inventory): when order.state == paid and inventory.stock >= 1 then order.state = shipped, inventory.stock -= 1
Forbidden noFrozenTransfer: never transfer when from.status == frozen
Override vipTransfer precedence 10: transfer when amount > 1000 bypass from.status`,
  library: `
Entity Member: loans:number[0..10], standing:enum[good,suspended]
Entity Book: copies:number[0..100], state:enum[available,loaned]
Entity Loan: days:number[0..60], state:enum[active,returned], member:ref[Member], book:ref[Book]
Action borrow(member: Member, book: Book, loan: Loan): when member.standing == good and book.copies >= 1 and loan.state == returned then book.copies -= 1, member.loans += 1, loan.state = active, book.state = loaned
Action giveBack(member: Member, book: Book, loan: Loan): when loan.state == active then book.copies += 1, member.loans -= 1, loan.state = returned, book.state = available
Forbidden noSuspendedBorrow: never borrow when member.standing == suspended`,
  arabic: `
كيان محفظة: رصيد:number[0..100000], حالة:enum[مفتوحة,مجمدة]
كيان طلب: مبلغ:number[0..10000], حالة:enum[معلق,مدفوع,مشحون], محفظة:ref[محفظة]
كيان مخزون: كمية:number[0..1000], طلبات:collection[طلب]
فعل تحويل(من: محفظة, إلى: محفظة, قيمة: number): عندما من.رصيد >= قيمة و قيمة > 0 و من.حالة == مفتوحة ثم من.رصيد -= قيمة, إلى.رصيد += قيمة
فعل دفع(طلب: طلب, محفظة: محفظة): عندما طلب.حالة == معلق و محفظة.رصيد >= طلب.مبلغ ثم طلب.حالة = مدفوع, محفظة.رصيد -= طلب.مبلغ
فعل شحن(طلب: طلب, مخزون: مخزون): عندما طلب.حالة == مدفوع و مخزون.كمية >= 1 ثم طلب.حالة = مشحون, مخزون.كمية -= 1
ممنوع لا_تحويل_مجمد: أبدا تحويل عندما من.حالة == مجمدة`,
};

function oracle(name: string, spec: string) {
  const compiled = compileSystem(spec);
  assert.equal(compiled.audit.contradictions.length, 0,
    `${name}: ${JSON.stringify(compiled.audit.contradictions)}`);
  assert.equal(compiled.verified, false);
  const paths = compiled.files.map(f => f.path);
  for (const p of ['ir/spec.ir.json', 'domain/index.ts', 'actions/index.ts',
    'policies/rules.ts', 'targets/db/schema.sql', 'targets/db/schema.prisma', 'targets/api/routes.ts', 'targets/api/openapi.json',
    'tests/unit.test.ts', 'tests/workflows.test.ts', 'package.json', 'tsconfig.json'])
    assert.ok(paths.includes(p), `${name} missing ${p}`);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `mizan-sys-${name}-`));
  for (const f of compiled.files) {
    const full = path.join(dir, f.path);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, f.content);
  }
  const tsc = path.resolve('node_modules/typescript/bin/tsc');
  const typeRoots = path.resolve('node_modules/@types');
  execFileSync(process.execPath, [tsc, '--ignoreConfig', '--strict', '--noEmit', '--target', 'es2022',
    '--module', 'nodenext', '--moduleResolution', 'nodenext', '--types', 'node',
    '--typeRoots', typeRoots,
    ...compiled.files.filter(f => f.path.endsWith('.ts')).map(f => f.path)],
    { cwd: dir, encoding: 'utf8' });
  execFileSync(process.execPath, [tsc, '--ignoreConfig', '--strict', '--target', 'es2022',
    '--module', 'nodenext', '--moduleResolution', 'nodenext', '--types', 'node',
    '--typeRoots', typeRoots, '--outDir', 'dist', '--rootDir', '.',
    ...compiled.files.filter(f => f.path.endsWith('.ts')).map(f => f.path)],
    { cwd: dir, encoding: 'utf8' });
  const out = execFileSync(process.execPath,
    ['--test', '--test-reporter=tap', 'dist/tests/unit.test.js', 'dist/tests/workflows.test.js'],
    { cwd: dir, encoding: 'utf8', env: { ...process.env, NODE_TEST_CONTEXT: undefined } });
  assert.match(out, /# fail 0/, out);
  const pass = Number(out.match(/# pass (\d+)/)?.[1] ?? 0);
  assert.ok(pass >= 10, `${name}: only ${pass} generated tests`);
  return { compiled, pass };
}

test('milestone2 oracle: banking multi-entity tree compiles + tests 100%', () => {
  const { compiled, pass } = oracle('banking', DOMAINS.banking);
  assert.ok(compiled.ir!.invariants.some(i => i.kind === 'conservation' && i.field === 'balance'));
  assert.ok(synthesizeWorkflows(compiled.ir!).some(w => w.actions.join(',') === 'pay,ship'));
  console.log(`banking: ${compiled.files.length} files, ${pass} generated tests pass`);
});
test('milestone2 oracle: library multi-entity tree compiles + tests 100%', () => {
  const { pass } = oracle('library', DOMAINS.library);
  console.log(`library: ${pass} generated tests pass`);
});
test('milestone2 oracle: pure Arabic multi-entity tree compiles + tests 100%', () => {
  const { compiled, pass } = oracle('arabic', DOMAINS.arabic);
  assert.ok(compiled.ir!.invariants.some(i => i.field === 'رصيد'));
  console.log(`arabic: ${compiled.files.length} files, ${pass} generated tests pass`);
});

test('plug-and-play targets read strictly from IR', () => {
  const ir = parseSystem(DOMAINS.banking);
  assert.deepEqual(TARGETS.map(t => t.name), ['typescript', 'sql', 'prisma', 'rest', 'openapi', 'tests']);
  const sql = TARGETS.find(t => t.name === 'sql')!.generate(ir)[0].content;
  assert.match(sql, /CREATE TABLE "Account"/);
  assert.match(sql, /REFERENCES "Account"\("id"\)/);
  assert.match(sql, /CHECK \("balance" >= 0 AND "balance" <= 1000000\)/);
  assert.match(sql, /CREATE TABLE "Inventory_items"/);
  const rest = TARGETS.find(t => t.name === 'rest')!.generate(ir)[0].content;
  assert.match(rest, /path: "\/actions\/transfer"/);
  // A new target plugs in without touching parser/verifier.
  const custom = { name: 'names', generate: (i: typeof ir) =>
    [{ path: 'names.txt', content: i.entities.map(e => e.name).join(',') }] };
  assert.ok(emitProjectTree(ir, [custom]).some(f => f.path === 'names.txt'));
});

test('free-form EN/AR compiles to same IR; structured stays compatible', () => {
  const en = compileSystem(`
Account has balance number between 0 and 1000.
Account has status one of open or frozen.
Wallet has balance number between 0 and 1000.
Action move(from: Account, to: Wallet, amount: number): when from.balance >= amount and amount > 0 then from.balance -= amount, to.balance += amount`);
  assert.equal(en.audit.contradictions.length, 0, JSON.stringify(en.audit.contradictions));
  assert.equal(en.ir!.entities.length, 2);
  const ar = parseSystem(`
محفظة لها رصيد رقم من 0 إلى 1000
محفظة لها حالة واحدة من مفتوحة أو مجمدة
كيان طلب: مبلغ:number[0..100]
فعل دفع(محفظة: محفظة, طلب: طلب): عندما محفظة.رصيد >= طلب.مبلغ ثم محفظة.رصيد -= طلب.مبلغ`);
  assert.equal(ar.entities[0].fields.length, 2);
  assert.equal(auditSystem(ar).contradictions.length, 0);
  assert.ok(looksLikeSystem(DOMAINS.banking));
});

test('audit: unknown path/entity, unconditional forbidden, interval', () => {
  const bad = compileSystem(`
Entity A: x:number[0..10]
Entity B: y:number[0..10]
Action go(a: A, b: B): when a.x > 50 and a.x < 20 then b.y += 1
Action zap(a: A, ghost: Nope): when a.zzz == 1 then a.x = 1
Forbidden neverGo: never go
Override oops precedence 1: go when a.x > 1 bypass a.x`);
  const details = bad.audit.contradictions.map(c => c.detail).join('; ');
  assert.match(details, /interval empty/);
  assert.match(details, /unknown type Nope/);
  assert.match(details, /unknown path a\.zzz/);
  assert.match(details, /unconditional forbidden/);
  const ir = parseSystem(DOMAINS.banking);
  const r = evaluateSystem(ir, 'transfer',
    { from: { balance: 5000, status: 'frozen' }, to: { balance: 0, status: 'open' }, amount: 2000 });
  assert.equal(r.ok, true); // vip override bypasses frozen status
  const r2 = evaluateSystem(ir, 'transfer',
    { from: { balance: 100, status: 'frozen' }, to: { balance: 0, status: 'open' }, amount: 10 });
  assert.deepEqual(r2, { ok: false, reason: 'forbidden:noFrozenTransfer' });
  const malformed = compileSystem('Entity A: x:number[0..1]\nEntity B: y:number\nAction broken line here');
  assert.equal(malformed.ir, null);
  assert.match(malformed.prose, /couldn't parse/);
});

test('bidirectional: OpenAPI 3.1 / Prisma / SQL / TS interfaces round-trip', () => {
  const ir = parseSystem(DOMAINS.banking);
  const files = emitProjectTree(ir);
  const get = (path: string) => files.find(f => f.path === path)!.content;
  const api = JSON.parse(get('targets/api/openapi.json'));
  assert.equal(api.openapi, '3.1.0');
  const fromApi = ingestOpenApi(get('targets/api/openapi.json'));
  assert.deepEqual(fromApi.entities.map(e => e.name), ['Account', 'Order', 'Inventory']);
  const transfer = fromApi.actions.find(a => a.name === 'transfer')!;
  assert.deepEqual(transfer.params, [
    { name: 'from', type: 'Account' }, { name: 'to', type: 'Account' },
    { name: 'amount', type: 'number' }]);
  assert.equal(fromApi.entities[0].fields.find(f => f.name === 'balance')!.max, 1000000);
  const fromPrisma = ingestPrisma(get('targets/db/schema.prisma'));
  assert.deepEqual(fromPrisma.entities.map(e => e.name), ['Account', 'Order', 'Inventory']);
  assert.ok(fromPrisma.relations.some(r => r.from === 'Order' && r.to === 'Account'));
  assert.deepEqual(fromPrisma.entities[0].fields.find(f => f.name === 'status')!.values,
    ['open', 'frozen']);
  const fromSql = ingestSql(get('targets/db/schema.sql'));
  assert.ok(fromSql.entities.some(e => e.name === 'Account'));
  assert.ok(fromSql.relations.some(r => r.from === 'Order' && r.to === 'Account'));
  const fromTs = ingestTypeScriptInterfaces(get('domain/Account.ts'));
  assert.deepEqual(fromTs.entities[0].fields.map(f => f.name), ['balance', 'status']);
  assert.deepEqual(fromTs.entities[0].fields[1].values, ['open', 'frozen']);
});

test('adapt existing tree non-destructively; greenfield unchanged', () => {
  const ir = parseSystem(DOMAINS.library);
  const green = emitProjectTree(ir);
  const existing = [
    { path: 'README.md', content: '# mine\n' },
    { path: 'domain/Book.ts', content: '// hand-edited, do not overwrite\n' },
    green.find(f => f.path === 'package.json')!,
  ];
  const adapted = adaptProjectTree(existing, ir);
  assert.equal(adapted.files.find(f => f.path === 'README.md')!.content, '# mine\n');
  assert.equal(adapted.files.find(f => f.path === 'domain/Book.ts')!.content,
    '// hand-edited, do not overwrite\n');
  assert.ok(adapted.files.some(f => f.path === 'domain/Book.ts.mizan-new'));
  assert.deepEqual(adapted.conflicts, ['domain/Book.ts']);
  assert.ok(adapted.kept.includes('package.json'));
  assert.ok(adapted.added.includes('targets/api/openapi.json'));
});
