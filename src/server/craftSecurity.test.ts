import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs/promises';
import type { NextFunction, Request, Response } from 'express';
import { runIsolatedJsSandbox } from './craftSandbox';
import { isPrivateOrLoopbackIp } from './ssrfGuard';
import { createApiSecurityGuards } from './apiSecurity';
import {
  deleteSessionSnapshot,
  readSessionSnapshot,
  resolveSessionSnapshotPath,
  writeSessionSnapshot,
} from './sessionSnapshotStore';

test('Craft AST Sandbox: runs safe arithmetic, closures, arrays, JSON, and seals with SHA-256', () => {
  const out = runIsolatedJsSandbox(
    `
      const nums = [1, 2, 3, 4];
      const doubled = nums.map(n => n * 2).filter(n => n > 2);
      const total = doubled.reduce((a, b) => a + b, 0);
      console.log('sum=', total);
      JSON.stringify({ total, arg: INPUT.x });
    `,
    { x: 42 },
  );
  assert.equal(out.ok, true);
  assert.deepEqual(out.stdout, ['sum= 18']);
  assert.equal(out.resultPreview, '{"total":18,"arg":42}');
  assert.match(out.sha256, /^[a-f0-9]{64}$/);
});

test('Craft AST Sandbox: blocks all constructor/prototype escape PoCs including string concatenation', () => {
  const escapes = [
    "Object.constructor('return typeof process')()",
    "Object['con'+'structor']('return typeof process')()",
    "[].constructor.constructor('return 1')()",
    "((x) => x)['con'+'structor']('return process')()",
    "({}).__proto__",
    "({})['__pro'+'to__']",
    "process.env",
    "globalThis",
    "require('node:fs')",
    "eval('1 + 1')",
    "Function('return 1')()",
    "this",
  ];

  for (const payload of escapes) {
    const out = runIsolatedJsSandbox(payload);
    assert.equal(out.ok, false, `Expected sandbox to block payload: ${payload}`);
    assert.ok(out.error && out.error.length > 0, `Expected error message for: ${payload}`);
  }
});

test('Craft AST Sandbox: enforces step budget, recursion cap, and code length cap', () => {
  const loopOut = runIsolatedJsSandbox('while (true) {}');
  assert.equal(loopOut.ok, false);
  assert.match(loopOut.error ?? '', /budget|timed out/i);

  const recOut = runIsolatedJsSandbox('function f() { return f(); } f();');
  assert.equal(recOut.ok, false);
  assert.match(recOut.error ?? '', /depth/i);

  const hugeOut = runIsolatedJsSandbox('x'.repeat(20_000));
  assert.equal(hugeOut.ok, false);
  assert.match(hugeOut.error ?? '', /limit/i);
});

test('SSRF Guard: blocks IPv4 private/CGNAT/loopback and IPv6 ULA/link-local/IPv4-mapped (dotted & hex)', () => {
  const blocked = [
    '127.0.0.1',
    '10.0.0.1',
    '172.16.0.1',
    '172.31.255.254',
    '192.168.1.10',
    '100.64.0.1',
    '100.127.255.254',
    '169.254.169.254',
    '0.0.0.0',
    '::1',
    'fe80::1',
    'fc00::1',
    'fd12:3456:789a::1',
    '::ffff:127.0.0.1',
    '::ffff:172.16.0.1',
    '::ffff:100.64.0.1',
    '::ffff:169.254.169.254',
    '::ffff:7f00:1',
    '::ffff:ac10:0001',
    '::ffff:6440:0001',
  ];
  for (const ip of blocked) {
    assert.equal(isPrivateOrLoopbackIp(ip), true, `Expected IP to be blocked: ${ip}`);
  }

  const allowed = [
    '93.184.216.34',
    '1.1.1.1',
    '172.32.0.1',
    '100.128.0.1',
    '::ffff:0101:0101',
    '2606:4700:4700::1111',
  ];
  for (const ip of allowed) {
    assert.equal(isPrivateOrLoopbackIp(ip), false, `Expected public IP to be allowed: ${ip}`);
  }
});

function createMockReqRes(opts: {
  headers?: Record<string, string>;
  ip?: string;
  protocol?: string;
}) {
  const statusRes = { code: 200, body: null as unknown, cookies: [] as Array<{ name: string; value: string; opts: unknown }>, headers: {} as Record<string, string> };
  const req = {
    headers: { host: '127.0.0.1:3000', ...(opts.headers ?? {}) },
    ip: opts.ip ?? '127.0.0.1',
    protocol: opts.protocol ?? 'http',
    socket: { remoteAddress: '127.0.0.1' },
  } as unknown as Request;
  const res = {
    status(code: number) {
      statusRes.code = code;
      return this;
    },
    json(body: unknown) {
      statusRes.body = body;
      return this;
    },
    cookie(name: string, value: string, cookieOpts: unknown) {
      statusRes.cookies.push({ name, value, opts: cookieOpts });
      return this;
    },
    setHeader(k: string, v: string) {
      statusRes.headers[k] = v;
    },
  } as unknown as Response;
  return { req, res, statusRes };
}

test('API Security Guards: enforces session cookie + CSRF token + origin + rate limit', () => {
  const guards = createApiSecurityGuards({ apiBearerToken: 'test-bearer-secret' });

  // 1. Cross-origin session mint blocked
  {
    const { req, res, statusRes } = createMockReqRes({
      headers: { origin: 'https://evil.example' },
    });
    guards.issueSession(req, res);
    assert.equal(statusRes.code, 403);
  }

  // 2. Valid same-origin session mint returns HttpOnly cookie + signed token
  let sidCookie = '';
  let mintedToken = '';
  {
    const { req, res, statusRes } = createMockReqRes({
      headers: { origin: 'http://127.0.0.1:3000' },
    });
    guards.issueSession(req, res);
    assert.equal(statusRes.code, 200);
    assert.equal(statusRes.cookies.length, 1);
    assert.equal(statusRes.cookies[0].name, 'mizan_sid');
    assert.equal((statusRes.cookies[0].opts as { httpOnly: boolean }).httpOnly, true);
    sidCookie = `${statusRes.cookies[0].name}=${statusRes.cookies[0].value}`;
    mintedToken = (statusRes.body as { ok: boolean; token: string }).token;
    assert.ok(mintedToken.length === 64);
  }

  // 3. Unauthenticated request blocked with 401
  {
    const { req, res, statusRes } = createMockReqRes({});
    let calledNext = false;
    guards.requireSessionAndOrigin(req, res, (() => { calledNext = true; }) as NextFunction);
    assert.equal(calledNext, false);
    assert.equal(statusRes.code, 401);
  }

  // 4. Tampered token blocked with 403
  {
    const { req, res, statusRes } = createMockReqRes({
      headers: { cookie: sidCookie, 'x-mizan-token': '0'.repeat(64) },
    });
    let calledNext = false;
    guards.requireSessionAndOrigin(req, res, (() => { calledNext = true; }) as NextFunction);
    assert.equal(calledNext, false);
    assert.equal(statusRes.code, 403);
  }

  // 5. Valid cookie + token + localhost/127.0.0.1 origin succeeds
  {
    const { req, res } = createMockReqRes({
      headers: {
        origin: 'http://localhost:3000',
        cookie: sidCookie,
        'x-mizan-token': mintedToken,
      },
    });
    let calledNext = false;
    guards.requireSessionAndOrigin(req, res, (() => { calledNext = true; }) as NextFunction);
    assert.equal(calledNext, true);
  }

  // 6. Rate limiter triggers 429 after maxRequests
  {
    const limiter = guards.createRateLimiter({ windowMs: 60_000, maxRequests: 2, bucketName: 'test' });
    for (let i = 0; i < 2; i++) {
      const { req, res } = createMockReqRes({});
      let nextCalled = false;
      limiter(req, res, (() => { nextCalled = true; }) as NextFunction);
      assert.equal(nextCalled, true);
    }
    const { req, res, statusRes } = createMockReqRes({});
    let thirdNext = false;
    limiter(req, res, (() => { thirdNext = true; }) as NextFunction);
    assert.equal(thirdNext, false);
    assert.equal(statusRes.code, 429);
  }
});

test('Session Snapshot Store: isolates sessions and blocks path traversal', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'mizan-sess-'));
  try {
    assert.throws(() => resolveSessionSnapshotPath(tmpDir, '../escape'), /Invalid session snapshot/);
    assert.throws(() => resolveSessionSnapshotPath(tmpDir, '../../etc/passwd'), /Invalid session snapshot/);

    const guards = createApiSecurityGuards({ apiBearerToken: 'test-bearer-secret' });
    const reqA = createMockReqRes({ headers: { cookie: 'mizan_sid=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' } }).req;
    const reqB = createMockReqRes({ headers: { cookie: 'mizan_sid=bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' } }).req;
    const keyA = guards.getSessionPartitionKey(reqA);
    const keyB = guards.getSessionPartitionKey(reqB);
    assert.notEqual(keyA, keyB);

    await writeSessionSnapshot(tmpDir, keyA, { version: 2, updatedAt: 100, facts: [{ id: 'F1' }] });
    await writeSessionSnapshot(tmpDir, keyB, { version: 2, updatedAt: 200, facts: [{ id: 'F2' }] });

    const snapA = (await readSessionSnapshot(tmpDir, keyA)) as { facts: Array<{ id: string }> };
    const snapB = (await readSessionSnapshot(tmpDir, keyB)) as { facts: Array<{ id: string }> };
    assert.equal(snapA.facts[0].id, 'F1');
    assert.equal(snapB.facts[0].id, 'F2');

    await deleteSessionSnapshot(tmpDir, keyA);
    assert.equal(await readSessionSnapshot(tmpDir, keyA), null);
    assert.notEqual(await readSessionSnapshot(tmpDir, keyB), null);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('API Security Guards: emits Secure Partitioned SameSite=None cookie over HTTPS', () => {
  const guards = createApiSecurityGuards();
  const { req, res, statusRes } = createMockReqRes({
    headers: {
      host: 'app.example.run.app',
      origin: 'https://app.example.run.app',
      'x-forwarded-proto': 'https',
    },
    protocol: 'https',
  });
  guards.issueSession(req, res);
  assert.equal(statusRes.code, 200);
  const opts = statusRes.cookies[0].opts as {
    httpOnly: boolean;
    secure: boolean;
    sameSite: string;
    partitioned?: boolean;
  };
  assert.equal(opts.httpOnly, true);
  assert.equal(opts.secure, true);
  assert.equal(opts.sameSite, 'none');
  assert.equal(opts.partitioned, true);
});
