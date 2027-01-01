import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { compileSystem, parseSystem, auditSystem, evaluateSystem,
  ingestOpenApi, ingestPrisma, adaptExistingRepo, samplePattern,
  type EmittedFile } from './systemCompiler';

// Capability round — authored in-session specs/samples = smoke/probe, NOT
// sealed validation. Oracle: materialize emitted tree, tsc --strict,
// node --test 100%. Expected values derive from IR semantics.
function oracleFiles(name: string, files: EmittedFile[]) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `mizan-cap-${name}-`));
  try {
    for (const f of files) {
      const full = path.join(dir, f.path);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, f.content);
    }
    const tsc = path.resolve('node_modules/typescript/bin/tsc');
    const typeRoots = path.resolve('node_modules/@types');
    const tsFiles = files.filter(f => f.path.endsWith('.ts')).map(f => f.path);
    execFileSync(process.execPath, [tsc, '--ignoreConfig', '--strict', '--target', 'es2022',
      '--module', 'nodenext', '--moduleResolution', 'nodenext', '--types', 'node',
      '--typeRoots', typeRoots, '--outDir', 'dist', '--rootDir', '.', ...tsFiles],
      { cwd: dir, encoding: 'utf8' });
    const out = execFileSync(process.execPath,
      ['--test', '--test-reporter=tap', 'dist/tests/unit.test.js', 'dist/tests/workflows.test.js'],
      { cwd: dir, encoding: 'utf8', env: { ...process.env, NODE_TEST_CONTEXT: undefined } });
    assert.match(out, /# fail 0/, out);
    return Number(out.match(/# pass (\d+)/)?.[1] ?? 0);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

const CLINIC = `
Entity Clinic: code:string[pattern:^CL-[0-9]{4}$], name:string[2..40]
Entity Appointment: day:date[2027-01-01..2027-12-31], state:enum[booked,done,cancelled], clinic:ref[Clinic]
Action complete(a: Appointment): when a.state == booked and a.day >= 2027-06-01 then a.state = done
Action cancel(a: Appointment): when a.state == booked then a.state = cancelled
Forbidden noEarlyComplete: never complete when a.day < 2027-06-01`;

test('capability: temporal + string pattern/length oracle (authored clinic)', () => {
  const compiled = compileSystem(CLINIC);
  assert.equal(compiled.audit.contradictions.length, 0,
    JSON.stringify(compiled.audit.contradictions));
  const pass = oracleFiles('clinic', compiled.files);
  assert.ok(pass >= 10, `only ${pass} generated tests`);
  const get = (p: string) => compiled.files.find(f => f.path === p)!.content;
  assert.match(get('targets/db/schema.prisma'), /day DateTime/);
  assert.match(get('targets/db/schema.prisma'), /@db\.VarChar\(40\)/);
  assert.match(get('targets/db/schema.sql'), /length\("name"\) >= 2/);
  assert.match(get('targets/db/schema.sql'), /"day" >= '2027-01-01'/);
  const api = JSON.parse(get('targets/api/openapi.json'));
  assert.equal(api.components.schemas.Clinic.properties.code.pattern, '^CL-[0-9]{4}$');
  assert.equal(api.components.schemas.Appointment.properties.day.format, 'date');
  // Round-trip: foreign-format ingest recovers pattern/date/length.
  const back = ingestOpenApi(get('targets/api/openapi.json'));
  const clinic = back.entities.find(e => e.name === 'Clinic')!;
  assert.equal(clinic.fields.find(f => f.name === 'code')?.pattern, '^CL-[0-9]{4}$');
  assert.equal(clinic.fields.find(f => f.name === 'name')?.maxLen, 40);
  const appt = back.entities.find(e => e.name === 'Appointment')!;
  assert.equal(appt.fields.find(f => f.name === 'day')?.type, 'date');
  assert.equal(appt.fields.find(f => f.name === 'day')?.dateMin, '2027-01-01');
  console.log(`clinic: ${compiled.files.length} files, ${pass} generated tests pass`);
});

test('capability: free-form EN/AR date, pattern, length, sets-action', () => {
  const en = compileSystem(`
Clinic has code string matching ^CL-[0-9]{4}$
Clinic has name string length between 2 and 40.
Appointment has day date between 2027-01-01 and 2027-12-31.
Appointment has state one of booked or done.
Appointment references Clinic as clinic.
complete(a: Appointment) sets a.state to done when a.state == booked and a.day >= 2027-06-01`);
  assert.equal(en.audit.contradictions.length, 0, JSON.stringify(en.audit.contradictions));
  assert.equal(en.ir!.entities.find(e => e.name === 'Clinic')!
    .fields.find(f => f.name === 'code')?.pattern, '^CL-[0-9]{4}$');
  const ar = parseSystem(`
عيادة لها رمز نص يطابق ^CL-[0-9]{4}$
عيادة لها اسم نص طوله من 2 إلى 40
موعد له يوم تاريخ من 2027-01-01 إلى 2027-12-31
موعد له حالة واحدة من محجوز أو منجز
فعل إتمام(م: موعد): عندما م.حالة == محجوز و م.يوم >= 2027-06-01 ثم م.حالة = منجز`);
  assert.equal(auditSystem(ar).contradictions.length, 0,
    JSON.stringify(auditSystem(ar).contradictions));
  assert.equal(ar.entities.find(e => e.name === 'موعد')!
    .fields.find(f => f.name === 'يوم')?.type, 'date');
});

test('capability: audit + evaluator reject bad pattern/date/length literals', () => {
  const bad = compileSystem(`
Entity Clinic: code:string[pattern:^CL-[0-9]{4}$], name:string[2..40]
Entity Appointment: day:date[2027-01-01..2027-12-31], state:enum[booked,done], clinic:ref[Clinic]
Action complete(a: Appointment): when a.state == booked and a.day >= 2027-13-40 then a.state = done
Action rename(c: Clinic): when c.code == XX-1 then c.name = x
Action reschedule(a: Appointment): when a.state == booked then a.day = 2027-02-30`);
  const details = bad.audit.contradictions.map(c => c.detail).join('; ');
  assert.match(details, /not an ISO date/);
  assert.match(details, /violates pattern/);
  assert.match(details, /violates string pattern\/length/);
  const ir = parseSystem(CLINIC);
  const early = evaluateSystem(ir, 'complete', { a: {
    day: '2027-05-31', state: 'booked', clinic: { code: 'CL-0001', name: 'North' } } } as never);
  assert.deepEqual(early, { ok: false, reason: 'forbidden:noEarlyComplete' });
  const badCode = evaluateSystem(ir, 'cancel', { a: {
    day: '2027-06-01', state: 'booked', clinic: { code: 'XX', name: 'North' } } } as never);
  assert.equal(badCode.ok, false);
  if (!badCode.ok) assert.match(badCode.reason, /pattern:/);
  assert.equal(samplePattern('^CL-[0-9]{4}$'), 'CL-0000');
  assert.equal(samplePattern('^[A-Z]{2}-[a-z]+$'), 'AA-a');
  assert.equal(samplePattern('^(?:ab|cd)-\\d{2,4}$'), 'ab-00');
  assert.equal(samplePattern('(?=x)y'), null); // lookahead: named, never faked
});

const FOREIGN_PRISMA = `
generator client { provider = "prisma-client-js" }
datasource db { provider = "postgresql" url = env("DATABASE_URL") }
enum Role {
  ADMIN @map("admin")
  USER  @map("user")
  @@map("roles")
}
/// A user of the platform
model User {
  id        String   @id @default(cuid())
  email     String   @unique @db.VarChar(191)
  role      Role     @default(USER)
  tags      String[]
  scores    Int[]
  createdAt DateTime @default(now())
  profile   Profile?
  posts     Post[]   @relation("Author")
  @@map("users")
  @@index([email])
}
model Profile {
  id     Int     @id @default(autoincrement())
  bio    String? @db.Text
  userId String  @unique
  user   User    @relation(fields: [userId], references: [id])
}
model Post {
  id        String   @id @default(cuid())
  title     String   @db.VarChar(120)
  published Boolean  @default(false)
  publishAt DateTime
  authorId  String
  author    User     @relation("Author", fields: [authorId], references: [id])
  @@unique([authorId, title])
}
type Address {
  street String
  zip    String
}`;

test('capability: foreign Prisma ingest (@map/@db/lists/DateTime/composite)', () => {
  const ir = ingestPrisma(FOREIGN_PRISMA);
  const user = ir.entities.find(e => e.name === 'User')!;
  assert.equal(user.fields.find(f => f.name === 'email')?.maxLen, 191);
  assert.deepEqual(user.fields.find(f => f.name === 'role')?.values, ['ADMIN', 'USER']);
  assert.equal(user.fields.find(f => f.name === 'tags')?.type, 'collection');
  assert.equal(user.fields.find(f => f.name === 'createdAt')?.type, 'date');
  assert.equal(user.fields.find(f => f.name === 'posts')?.target, 'Post');
  assert.ok(!user.fields.some(f => f.name.startsWith('@@')));
  assert.ok(ir.entities.some(e => e.name === 'Address'));
  const post = ir.entities.find(e => e.name === 'Post')!;
  assert.equal(post.fields.find(f => f.name === 'publishAt')?.type, 'date');
  assert.ok(!post.fields.some(f => f.name === 'authorId')); // FK scalar is scaffolding
});

test('capability: foreign OpenAPI ingest (allOf/nullable/formats/inline object)', () => {
  const ir = ingestOpenApi(JSON.stringify({
    openapi: '3.1.0', info: { title: 'Stays', version: '2' },
    paths: { '/reservations': {
      parameters: [{ name: 'tenant', schema: { type: 'string' } },
        { $ref: '#/components/parameters/TraceId' }],
      post: { requestBody: { $ref: '#/components/requestBodies/CreateReservation' },
        responses: { '201': { description: 'created' } } },
      get: { operationId: 'listReservations', responses: {} },
    } },
    components: {
      parameters: { TraceId: { name: 'traceId', schema: { type: 'string', format: 'uuid' } } },
      requestBodies: { CreateReservation: { content: { 'application/json':
        { schema: { $ref: '#/components/schemas/Reservation' } } } } },
      schemas: {
        Base: { type: 'object', properties: {
          id: { type: 'string', format: 'uuid' },
          createdAt: { type: 'string', format: 'date-time' } } },
        Room: { type: 'object', properties: { beds: { type: 'integer' } } },
        Extra: { type: 'object', properties: { label: { type: 'string' } } },
        Reservation: { allOf: [{ $ref: '#/components/schemas/Base' },
          { type: 'object', properties: {
            code: { type: 'string', pattern: '^RS-[0-9]{6}$' },
            guests: { type: 'integer', minimum: 1, maximum: 8 },
            checkIn: { type: 'string', format: 'date' },
            note: { type: ['string', 'null'], maxLength: 200 },
            room: { $ref: '#/components/schemas/Room' },
            extras: { type: 'array', items: { $ref: '#/components/schemas/Extra' } },
            meta: { type: 'object', properties: { source: { type: 'string' } } },
          } }] },
      },
    },
  }));
  const res = ir.entities.find(e => e.name === 'Reservation')!;
  assert.equal(res.fields.find(f => f.name === 'createdAt')?.type, 'date'); // allOf merged
  assert.equal(res.fields.find(f => f.name === 'code')?.pattern, '^RS-[0-9]{6}$');
  assert.equal(res.fields.find(f => f.name === 'checkIn')?.type, 'date');
  assert.equal(res.fields.find(f => f.name === 'note')?.maxLen, 200);
  assert.equal(res.fields.find(f => f.name === 'meta')?.target, 'Reservation_meta');
  assert.ok(ir.entities.some(e => e.name === 'Reservation_meta'));
  const post = ir.actions.find(a => a.name === 'post_reservations')!;
  assert.deepEqual(post.params.map(p => p.name), ['body', 'tenant', 'traceId']);
  assert.equal(post.params[0].type, 'Reservation');
  assert.ok(ir.actions.some(a => a.name === 'listReservations'));
});

test('capability: adaptExistingRepo over foreign Prisma + temporal rules oracle', () => {
  const adapted = adaptExistingRepo(
    { 'prisma/schema.prisma': FOREIGN_PRISMA },
    `Action publish(post: Post): when post.published == false and post.publishAt >= 2027-01-01 then post.published = true`);
  assert.equal(adapted.audit.contradictions.length, 0,
    JSON.stringify(adapted.audit.contradictions));
  assert.ok(adapted.ingested.includes('prisma/schema.prisma'));
  assert.ok(adapted.conflicts.includes('prisma/schema.prisma')); // .mizan-new, never overwritten
  assert.ok(adapted.files.some(f => f.path === 'prisma/schema.prisma.mizan-new'));
  assert.equal(adapted.files.find(f => f.path === 'prisma/schema.prisma')!.content, FOREIGN_PRISMA);
  const pass = oracleFiles('adapt', adapted.files.filter(f => !f.path.endsWith('.mizan-new')));
  assert.ok(pass >= 5, `only ${pass} generated tests`);
  console.log(`adapt foreign prisma: ${pass} generated tests pass`);
});
