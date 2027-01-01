/**
 * Authored smoke tests for the unbounded symbolic invariant prover —
 * NOT blind/sealed validation (external verifier runs sealed traps).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSystem } from './systemCompiler';
import {
  proveSafety, proveUnbounded, verifyUnboundedCertificate,
} from './symbolicInvariantProver';

test('smoke: guarded counter proven unbounded beyond depth 6', () => {
  const ir = parseSystem(`
Entity Counter: x:number[0..1000]
Action inc(c: Counter): when c.x < 1000 then c.x += 1
Forbidden over: never inc when c.x > 1000`);
  const r = proveUnbounded(ir);
  assert.equal(r.verified, false);
  assert.equal(r.status, 'proven_unbounded');
  assert.ok(r.certificate);
  assert.ok(r.certificate!.checks.every(c => c.ok));
  assert.deepEqual(r.certificate!.actionsCovered, ['inc']);
  const inv = r.invariant.find(i => i.field === 'x');
  assert.equal(inv?.lo, '0');
  assert.equal(inv?.hi, '1000');
  assert.equal(inv?.integer, true);
  // Machine-checkable: independent re-verification of the certificate.
  assert.equal(verifyUnboundedCertificate(ir, r.certificate!), true);
  // Tampered invariant (hi narrowed below initial domain) must fail Base.
  const tampered = structuredClone(r.certificate!);
  tampered.invariant[0].hi = '50';
  assert.equal(verifyUnboundedCertificate(ir, tampered), false);
});

test('smoke: unguarded increment is counterexample, never safe, repair valid', () => {
  const ir = parseSystem(`
Entity Counter: x:number[0..10]
Action inc(c: Counter): when c.x >= 0 then c.x += 1
Forbidden over: never inc when c.x > 10`);
  const r = proveUnbounded(ir);
  assert.equal(r.status, 'counterexample');
  assert.equal(r.counterexample?.kind, 'bound');
  assert.ok(r.repair);
  assert.equal(r.repair!.eliminatesCounterexample, true);
  assert.equal(r.repair!.keepsValidStatesReachable, true);
  // Repair is a structured weakest-precondition guard; applying it and
  // re-proving yields an unbounded proof.
  assert.ok(r.repair!.cond);
  const fixed = structuredClone(ir);
  fixed.actions[0].preconditions.push(r.repair!.cond!);
  assert.equal(proveUnbounded(fixed).status, 'proven_unbounded');
});

test('smoke: enum state machine proven unbounded', () => {
  const ir = parseSystem(`
Entity Door: state:enum[closed,open,locked]
Action open(d: Door): when d.state == closed then d.state = open
Action lock(d: Door): when d.state == open then d.state = locked
Action unlock(d: Door): when d.state == locked then d.state = closed
Forbidden no_open_locked: never open when d.state == locked`);
  const r = proveSafety(ir);
  assert.equal(r.status, 'proven_unbounded');
  assert.ok(r.certificate!.checks.some(c => c.kind === 'safe-forbidden' && c.ok));
  assert.equal(verifyUnboundedCertificate(ir, r.certificate!), true);
});

test('smoke: affine scalar guard proven via difference constraints', () => {
  const ir = parseSystem(`
Entity Account: balance:number[0..100]
Action withdraw(a: Account, amount: number): when a.balance >= amount && amount > 0 then a.balance -= amount
Forbidden overdraw: never withdraw when a.balance < 0`);
  const r = proveUnbounded(ir);
  assert.equal(r.status, 'proven_unbounded');
  assert.equal(verifyUnboundedCertificate(ir, r.certificate!), true);
});

test('smoke: inconclusive unsupported effect is unknown, not safe', () => {
  // Setting a patterned string from an unconstrained scalar param cannot
  // be proven inside the pattern domain; bounded search finds no concrete
  // counterexample either, so the honest verdict is unknown.
  const ir = parseSystem(`
Entity Token: code:string[pattern:^A+$]
Action setCode(t: Token, s: string): when s != "" then t.code = s`);
  const r = proveUnbounded(ir);
  assert.equal(r.status, 'unknown');
  assert.equal(r.counterexample, null);
  assert.ok(r.unknownReasons.length > 0);
  assert.equal(r.verified, false);
});

test('smoke: ref-traversal guard is unknown, not safe', () => {
  const ir = parseSystem(`
Entity Link: mode:enum[standby,armed]
Entity Sat: phase:enum[orbit,tx], link:ref[Link]
Action transmit(s: Sat): when s.link.mode == armed then s.phase = tx
Action reset(s: Sat): when s.phase == tx then s.phase = orbit
Forbidden no_tx_standby: never transmit when s.link.mode == standby`);
  const r = proveUnbounded(ir);
  assert.notEqual(r.status, 'proven_unbounded');
  assert.ok(r.unknownReasons.some(x => x.includes('unsupported')));
});

test('smoke: forbidden loophole reachable in 2 steps is counterexample', () => {
  const ir = parseSystem(`
Entity Vault: state:enum[open,sealed], gold:number[0..100]
Action seal(v: Vault): when v.state == open then v.state = sealed
Action take(v: Vault): when v.gold >= 1 then v.gold -= 1
Forbidden no_take_sealed: never take when v.state == sealed`);
  const r = proveSafety(ir);
  assert.equal(r.status, 'counterexample');
  assert.equal(r.counterexample?.kind, 'forbidden');
  assert.ok(r.repair);
  assert.equal(r.repair!.eliminatesCounterexample, true);
});

test('regression (spent sealed audit): same-entity params join, never overwrite (false SAFE)', () => {
  // Violating write first (to.balance += 10 unguarded), safe write
  // second: overwriting `written` hid the breach behind the safe post.
  const ir = parseSystem(`
Entity Account: balance:number[0..100]
Action Move(from:Account, to:Account): when from.balance >= 50 then to.balance += 10, from.balance -= 50`);
  const r = proveUnbounded(ir, { skipBoundedFallback: true });
  assert.notEqual(r.status, 'proven_unbounded');
  if (r.certificate) assert.equal(verifyUnboundedCertificate(ir, r.certificate), false);
});

test('regression (spent sealed audit): valueRef reads pre-state, WP bound exact', () => {
  const ir = parseSystem(`
Entity E: x:number[0..10], y:number[0..5]
Action F(a:E, b:E): when a.x >= 9 then a.x = 0, b.y = a.x`);
  // evaluateSystem: b.y = pre-state a.x >= 9 breaches y <= 5.
  assert.notEqual(proveUnbounded(ir, { skipBoundedFallback: true }).status, 'proven_unbounded');
  const wp = proveUnbounded(parseSystem(`
Entity E: x:number[0..0.3]
Action G(a:E): when a.x >= 0 then a.x += 0.1`));
  assert.equal(wp.repair?.cond?.value, 0.2); // 0.3 - 0.1 exact, not 0.19999999999999998
});
