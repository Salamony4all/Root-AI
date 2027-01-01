import assert from 'node:assert/strict';
import test from 'node:test';
import {
  parseTapOutput,
  runLiveSystemVerification,
  sanitizeExistingFilesInput,
  validateSafeRelativePath,
} from './mizanCodingRunner';

test('validateSafeRelativePath blocks traversal, absolute paths, and backslashes', () => {
  assert.equal(validateSafeRelativePath('prisma/schema.prisma'), 'prisma/schema.prisma');
  assert.equal(validateSafeRelativePath('./openapi.json'), 'openapi.json');
  assert.equal(validateSafeRelativePath('../etc/passwd'), null);
  assert.equal(validateSafeRelativePath('a/../../b.ts'), null);
  assert.equal(validateSafeRelativePath('/etc/passwd'), null);
  assert.equal(validateSafeRelativePath('src\\evil.ts'), null);
  assert.equal(validateSafeRelativePath('bad\0file.ts'), null);
});

test('sanitizeExistingFilesInput rejects invalid entries cleanly', () => {
  assert.equal(sanitizeExistingFilesInput('not-array').ok, false);
  assert.equal(
    sanitizeExistingFilesInput([{ path: '../escape.prisma', content: 'model A {}' }]).ok,
    false
  );
  const good = sanitizeExistingFilesInput([
    { path: 'prisma/schema.prisma', content: 'model A { id String @id }' },
  ]);
  assert.equal(good.ok, true);
});

test('parseTapOutput extracts pass/fail counts and test names', () => {
  const sample = `TAP version 13
ok 1 - transfer: positive path
ok 2 - transfer: conservation of balance
not ok 3 - transfer: bad boundary
1..3
# pass 2
# fail 1`;
  const parsed = parseTapOutput(sample);
  assert.equal(parsed.passed, 2);
  assert.equal(parsed.failed, 1);
  assert.equal(parsed.tests.length, 3);
  assert.equal(parsed.tests[2].ok, false);
});

test('runLiveSystemVerification compiles and verifies a pure Arabic free-form multi-entity system', async () => {
  const spec = `
محفظة لها رصيد رقم من 0 إلى 1000
محفظة لها حالة واحدة من مفتوحة أو مجمدة
طلب له مبلغ رقم من 1 إلى 500
طلب يشير إلى محفظة باسم مالك
نقل(من: محفظة, إلى: محفظة, مقدار: رقم) يتطلب من.حالة == مفتوحة و إلى.حالة == مفتوحة و من.رصيد >= مقدار و مقدار > 0 ثم من.رصيد -= مقدار، إلى.رصيد += مقدار
ممنوع نقل عندما من.حالة == مجمدة
`;
  const report = await runLiveSystemVerification({ kind: 'system', spec });
  assert.equal(report.ok, true, JSON.stringify(report));
  assert.equal(report.verified, true);
  assert.equal(report.failed, 0);
  assert.ok(report.passed >= 10, `expected >= 10 passing tests, got ${report.passed}`);
});

test('runLiveSystemVerification verifies an adapted existing Prisma repo end-to-end', async () => {
  const report = await runLiveSystemVerification({
    kind: 'adapt',
    existingFiles: [
      {
        path: 'prisma/schema.prisma',
        content: `
enum RoomStatus {
  free
  booked
}
model Room {
  id String @id @default(cuid())
  status RoomStatus
  rate Int
}
model Guest {
  id String @id @default(cuid())
  balance Float
}
`,
      },
    ],
    rulesSpec: `
Action book(room: Room, guest: Guest): when room.status == free and guest.balance >= room.rate then room.status = booked, guest.balance -= room.rate
Action release(room: Room): when room.status == booked then room.status = free
`,
  });
  assert.equal(report.ok, true, JSON.stringify(report));
  assert.equal(report.verified, true);
  assert.equal(report.failed, 0);
  assert.ok(report.passed >= 3, `expected >= 3 passing tests, got ${report.passed}`);
});

test('runLiveSystemVerification rejects contradictory specs at audit stage before execution', async () => {
  const report = await runLiveSystemVerification({
    kind: 'system',
    spec: `
Entity A: x:number[0..100], status:enum[open,closed]
Entity B: y:number[0..100]
Action bad(a: A, b: B): when a.x > 50 and a.x < 10 then a.status = invalid_state
`,
  });
  assert.equal(report.ok, false);
  assert.equal(report.verified, false);
  assert.equal(report.stage, 'audit');
});
