import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { compileSystem, parseSystem, auditSystem, evaluateSystem,
  emitProjectTree, synthesizeWorkflows, looksLikeSystem, TARGETS, adaptProjectTree,
  ingestOpenApi, ingestPrisma, ingestSql, ingestTypeScriptInterfaces,
  adaptExistingRepo, satisfyingArgs } from './systemCompiler';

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
  try {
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
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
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

// Adversarial regressions (builder round, authored smoke): enum != +
// narrowing, Prisma idempotency, real OpenAPI, enum-literal audit,
// adaptExistingRepo.
test('adversarial 1: enum != picks a member; forbidden+precondition same enum compiles strict', () => {
  const spec = `
Entity Ticket: status:enum[open,closed], priority:number[0..5]
Entity Agent: load:number[0..10]
Action close(ticket: Ticket, agent: Agent): when ticket.status != closed then ticket.status = closed, agent.load += 1
Forbidden noClosedClose: never close when ticket.status == closed`;
  const ir = parseSystem(spec);
  const args = satisfyingArgs(ir, ir.actions[0]);
  assert.equal((args.ticket as Record<string, unknown>).status, 'open'); // member, never 'other'
  const { pass } = oracle('enumne', spec); // tsc --strict: no TS2367 narrowing crash
  assert.ok(pass >= 10);
});

test('adversarial 2: Prisma round-trip idempotent, no *_back_back; DateTime/BigInt/Json ingest', () => {
  const ir = parseSystem(DOMAINS.banking);
  const prisma1 = emitProjectTree(ir).find(f => f.path === 'targets/db/schema.prisma')!.content;
  const back = ingestPrisma(prisma1);
  assert.ok(!back.entities.some(e => e.fields.some(f => f.name.endsWith('_back'))));
  const prisma2 = emitProjectTree(back).find(f => f.path === 'targets/db/schema.prisma')!.content;
  assert.equal(prisma2, prisma1);
  const foreign = ingestPrisma(`
model Event {
  id String @id
  at DateTime
  big BigInt
  payload Json
  count Int
}`);
  assert.deepEqual(foreign.entities[0].fields.map(f => [f.name, f.type]),
    [['at', 'date'], ['big', 'number'], ['payload', 'string'], ['count', 'number']]);
});

test('adversarial 3: real-world OpenAPI integer/$ref/items.$ref/all methods', () => {
  const ir = ingestOpenApi(JSON.stringify({
    openapi: '3.1.0', info: { title: 'x', version: '1' },
    paths: {
      '/orders': {
        get: { operationId: 'listOrders', parameters: [{ name: 'limit', schema: { type: 'integer' } }] },
        post: { operationId: 'createOrder', requestBody: { content: { 'application/json':
          { schema: { type: 'object', properties: { order: { $ref: '#/components/schemas/Order' } } } } } } },
      },
      '/orders/{id}': {
        put: { operationId: 'replaceOrder', requestBody: { content: { 'application/json':
          { schema: { type: 'object', properties: { qty: { type: 'integer' } } } } } } },
        patch: { operationId: 'patchOrder', requestBody: { content: { 'application/json':
          { schema: { type: 'object', properties: { note: { type: 'string' } } } } } } },
        delete: { operationId: 'deleteOrder', parameters: [{ name: 'id', schema: { type: 'string' } }] },
      },
    },
    components: { schemas: {
      Customer: { type: 'object', properties: { name: { type: 'string' } } },
      Order: { type: 'object', properties: {
        qty: { type: 'integer', minimum: 0, maximum: 99 },
        customer: { $ref: '#/components/schemas/Customer' },
        lines: { type: 'array', items: { $ref: '#/components/schemas/Line' } } } },
      Line: { type: 'object', properties: { sku: { type: 'string' } } },
    } },
  }));
  const order = ir.entities.find(e => e.name === 'Order')!;
  assert.deepEqual(order.fields.find(f => f.name === 'qty'),
    { name: 'qty', type: 'number', min: 0, max: 99 });
  assert.deepEqual(order.fields.find(f => f.name === 'customer'),
    { name: 'customer', type: 'ref', target: 'Customer' });
  assert.deepEqual(order.fields.find(f => f.name === 'lines'),
    { name: 'lines', type: 'collection', target: 'Line' });
  assert.ok(ir.relations.some(r => r.kind === 'contains' && r.to === 'Line'));
  assert.deepEqual(ir.actions.map(a => a.name),
    ['listOrders', 'createOrder', 'replaceOrder', 'patchOrder', 'deleteOrder']);
  assert.deepEqual(ir.actions[0].params, [{ name: 'limit', type: 'number' }]);
});

test('adversarial 4: audit flags invalid enum literals everywhere', () => {
  const bad = compileSystem(`
Entity Ticket: status:enum[open,closed]
Entity Agent: load:number[0..10]
Action close(ticket: Ticket, agent: Agent): when ticket.status == pending then ticket.status = archived
Forbidden noWeird: never close when ticket.status != bogus
Override oops precedence 1: close when ticket.status == strange bypass ticket.status`);
  const details = bad.audit.contradictions.map(c => c.detail).join('; ');
  for (const lit of ['pending', 'archived', 'bogus', 'strange'])
    assert.match(details, new RegExp(`${lit} is not a member of enum`));
  const clean = compileSystem(DOMAINS.library);
  assert.equal(clean.audit.contradictions.length, 0);
});

test('adversarial 5: adaptExistingRepo ingests prisma+openapi, merges rules, respects paths', () => {
  const existing = [
    { path: 'README.md', content: '# mine\n' },
    { path: 'prisma/schema.prisma', content: `// hand-written
generator client { provider = "prisma-client-js" }
datasource db { provider = "sqlite" url = env("DATABASE_URL") }
enum Account_status { open frozen }
model Account {
  id String @id @default(cuid())
  balance Float
  status Account_status
}
model Order {
  id String @id @default(cuid())
  total Float
  accountId String?
  account Account? @relation(fields: [accountId], references: [id])
  Account_account_back Account[]
}
` },
    { path: 'openapi.json', content: JSON.stringify({ openapi: '3.1.0',
      info: { title: 'shop', version: '1' },
      paths: { '/orders': { get: { operationId: 'listOrders',
        parameters: [{ name: 'limit', schema: { type: 'integer' } }] } } },
      components: { schemas: { Order: { type: 'object', properties: {
        qty: { type: 'integer' } } } } } }) },
  ];
  const adapted = adaptExistingRepo(existing, `
Action pay(order: Order, account: Account): when account.balance >= order.total then account.balance -= order.total
Forbidden noNegative: never pay when account.balance < 0`);
  assert.equal(adapted.audit.contradictions.length, 0,
    JSON.stringify(adapted.audit.contradictions));
  assert.deepEqual(adapted.ingested.sort(), ['openapi.json', 'prisma/schema.prisma']);
  assert.ok(adapted.ir!.entities.some(e => e.name === 'Account' &&
    e.fields.some(f => f.name === 'status' && f.values?.includes('frozen'))));
  assert.ok(adapted.ir!.actions.some(a => a.name === 'pay'));
  assert.ok(adapted.ir!.actions.some(a => a.name === 'listOrders')); // ingested signature kept
  // Existing paths respected, nothing overwritten.
  assert.equal(adapted.files.find(f => f.path === 'README.md')!.content, '# mine\n');
  assert.match(adapted.files.find(f => f.path === 'prisma/schema.prisma')!.content, /hand-written/);
  assert.ok(adapted.conflicts.includes('prisma/schema.prisma'));
  assert.ok(adapted.files.some(f => f.path === 'prisma/schema.prisma.mizan-new'));
  assert.ok(!adapted.files.some(f => f.path === 'targets/db/schema.prisma'));
  assert.ok(adapted.added.includes('actions/pay.ts'));
  assert.match(adapted.prose, /Ingested/);
  assert.equal(adapted.verified, false);
  // Malformed rules: clean packet, existing files untouched.
  const broken = adaptExistingRepo(existing, 'Action broken line');
  assert.equal(broken.ir, null);
  assert.equal(broken.files.length, existing.length);
  // compileSystem prose mentions OpenAPI & Prisma.
  assert.match(compileSystem(DOMAINS.library).prose, /Prisma, OpenAPI 3\.1/);
});

// Bare-field idafa algebra (authored smoke, NOT sealed): a bare field
// binds to the one parameter entity carrying it; construct chains
// (<attribute> <entity>) bind by the named entity; ambiguity across
// entities or across two params of one entity stays unknown/audit.
test('bare Arabic fields resolve via idafa algebra; ambiguous stays audit', () => {
  const ir = parseSystem(`
كيان مستودع: مخزون:رقم[0..1000], سعة:رقم[0..2000], حالة:قائمة[مفتوح،مغلق]
كيان منتج: سعر:رقم[0..500]
فعل إغلاق(م:مستودع): عندما مخزون == 0 و حالة == مفتوح ثم حالة = مغلق
فعل فتح(م:مستودع): عندما مخزون المستودع < سعة المستودع و حالة م == مغلق ثم حالة المستودع = مفتوح
ممنوع منع_الإغلاق: أبدا إغلاق عندما مخزون > 0`);
  const close = ir.actions.find(a => a.name === 'إغلاق')!;
  assert.deepEqual(close.preconditions.map(c => c.path), ['م.مخزون', 'م.حالة']);
  assert.equal(close.preconditions[1].value, 'مفتوح'); // enum literal, not a field ref
  assert.deepEqual(close.effects.map(e => [e.path, e.value]), [['م.حالة', 'مغلق']]);
  const open = ir.actions.find(a => a.name === 'فتح')!;
  assert.equal(open.preconditions[0].path, 'م.مخزون');
  assert.equal(open.preconditions[0].valueRef, 'م.سعة'); // idafa value-side field ref
  assert.equal(open.preconditions[1].path, 'م.حالة'); // <attribute> <param>
  assert.equal(open.effects[0].path, 'م.حالة');
  assert.equal(ir.forbidden[0].when[0].path, 'م.مخزون');
  assert.equal(auditSystem(ir).contradictions.length, 0,
    JSON.stringify(auditSystem(ir).contradictions));
  assert.equal(ir.verified, false);
  // Ambiguous across entities (حالة on both) and across two params of
  // one entity (رصيد on من/إلى): no guessing, audit pinpoints both.
  const amb = parseSystem(`
كيان محفظة: رصيد:رقم[0..1000], حالة:قائمة[مفتوحة،مجمدة]
كيان طلب: مبلغ:رقم[0..500], حالة:قائمة[معلق،مدفوع]
فعل تحويل(من:محفظة, إلى:محفظة, ط:طلب): عندما رصيد > 0 و حالة == مفتوحة ثم رصيد -= 1`);
  const act = amb.actions[0];
  assert.deepEqual(act.preconditions.map(c => c.path), ['رصيد', 'حالة']);
  assert.equal(act.effects[0].path, 'رصيد');
  const details = auditSystem(amb).contradictions.map(c => c.detail).join(' | ');
  assert.match(details, /ambiguous bare field رصيد/);
  assert.match(details, /ambiguous bare field حالة/);
  assert.equal(amb.verified, false);
});
