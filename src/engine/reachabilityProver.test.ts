/**
 * Authored smoke tests for the reachability prover — NOT blind/sealed
 * validation (external verifier runs sealed unseen trap specs).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compileSystem, parseSystem } from './systemCompiler';
import { proveReachability } from './reachabilityProver';

test('smoke: multi-step forbidden loophole + minimal guard repair', () => {
  const ir = parseSystem(`
Entity Vault: state:enum[open,sealed], gold:number[0..100]
Action seal(v: Vault): when v.state == open then v.state = sealed
Action take(v: Vault): when v.gold >= 1 then v.gold -= 1
Forbidden no_take_sealed: never take when v.state == sealed`);
  const r = proveReachability(ir);
  assert.equal(r.verified, false);
  assert.equal(r.counterexample?.kind, 'forbidden');
  assert.equal(r.counterexample?.rule, 'no_take_sealed');
  assert.deepEqual(r.counterexample?.steps.map(s => s.action), ['seal', 'take']);
  assert.equal(r.repair?.action, 'take');
  assert.match(r.repair?.guard ?? '', /v\.state != "sealed"/);
  assert.equal(r.repair?.eliminatesCounterexample, true);
  assert.equal(r.repair?.keepsValidStatesReachable, true);
  assert.ok(r.certificate.arabic.some(l => l.includes('مثال مضاد')));
});

test('smoke: repeated deposits breach bound, repair is bound guard', () => {
  const ir = parseSystem(`
Entity Jar: coins:number[0..3]
Action deposit(j: Jar, amount: number): when amount == 1 then j.coins += amount`);
  const r = proveReachability(ir);
  assert.equal(r.counterexample?.kind, 'bound');
  assert.ok((r.counterexample?.depth ?? 0) >= 1);
  assert.match(r.repair?.guard ?? '', /j\.coins \+ amount <= 3/);
  assert.equal(r.repair?.eliminatesCounterexample, true);
});

test('smoke: deadlock reached, terminal state is not deadlock', () => {
  const ir = parseSystem(`
Entity Door: state:enum[closed,ajar,locked]
Action push(d: Door): when d.state == closed then d.state = ajar
Action slam(d: Door): when d.state == ajar then d.state = locked
Action open(d: Door): when d.state == ajar then d.state = closed`);
  const r = proveReachability(ir);
  // locked is terminal (no precondition expects it): no deadlock, safe.
  assert.equal(r.counterexample, null);
  assert.equal(r.provedSafeUpToDepth, 6);
  assert.ok(r.exploredStates > 0 && r.exploredTransitions > 0);
});

test('smoke: non-terminal deadlock with repair', () => {
  const ir = parseSystem(`
Entity Gate: state:enum[ready,stuck], key:boolean
Action enter(g: Gate): when g.state == ready then g.state = stuck
Action exit(g: Gate): when g.state == stuck && g.key == true then g.state = ready
Action dropKey(g: Gate): when g.state == ready && g.key == true then g.key = false`);
  const r = proveReachability(ir);
  assert.equal(r.counterexample?.kind, 'deadlock');
  assert.ok(r.repair);
});

test('smoke: guarded spec proved safe, compileSystem surfaces safety', () => {
  const c = compileSystem(`
Entity Vault: state:enum[open,sealed], gold:number[0..100]
Action seal(v: Vault): when v.state == open then v.state = sealed
Action take(v: Vault): when v.state == open && v.gold >= 1 then v.gold -= 1
Forbidden no_take_sealed: never take when v.state == sealed`);
  assert.equal(c.safety?.counterexample, null);
  assert.equal(c.safety?.provedSafeUpToDepth, 6);
  assert.match(c.prose, /no counterexample up to depth 6/);
});

test('smoke: pure Arabic spec prover + certificate', () => {
  const ir = parseSystem(`
كيان خزنة: حالة:قائمة[مفتوحة،مغلقة], ذهب:رقم[0..100]
فعل إغلاق(خ:خزنة): عندما خ.حالة == مفتوحة ثم خ.حالة = مغلقة
فعل أخذ(خ:خزنة): عندما خ.ذهب >= 1 ثم خ.ذهب -= 1
ممنوع منع_الأخذ: أبداً أخذ عندما خ.حالة == مغلقة`);
  const r = proveReachability(ir);
  assert.equal(r.counterexample?.kind, 'forbidden');
  assert.equal(r.repair?.eliminatesCounterexample, true);
  assert.ok(r.certificate.rootWazn.length >= 2);
});

test('regression (spent external trap): safety outranks shallow deadlock', () => {
  const ir = parseSystem(`
Entity GroundLink: mode:enum[standby,armed,jammed], power:number[0..100]
Entity Satellite: phase:enum[orbit,calibrating,transmitting], link:ref[GroundLink]
Action ArmLink(g:GroundLink): when g.mode == standby && g.power >= 20 then g.mode = armed
Action JamLink(g:GroundLink): when g.mode == armed then g.mode = jammed
Action BeginCalibrate(s:Satellite): when s.phase == orbit && s.link.mode == armed then s.phase = calibrating
Action Transmit(s:Satellite): when s.phase == calibrating then s.phase = transmitting
Forbidden no_transmit_when_jammed: never Transmit when s.link.mode == jammed`);
  const r = proveReachability(ir);
  assert.equal(r.counterexample?.kind, 'forbidden');
  assert.equal(r.counterexample?.depth, 3);
  assert.deepEqual(r.counterexample?.steps.map(s => s.action),
    ['BeginCalibrate', 'JamLink', 'Transmit']);
  assert.equal(r.repair?.eliminatesCounterexample, true);
  assert.equal(r.repair?.keepsValidStatesReachable, true);
});

test('regression (spent external trap): numeric-only keepsValid needs no enums', () => {
  const ir = parseSystem(`
Entity Battery: charge:number[0..100], cycles:number[0..10]
Action FastDischarge(b:Battery): when b.charge >= 30 then b.charge -= 45, b.cycles += 1
Action SlowCharge(b:Battery): when b.charge <= 80 then b.charge += 25`);
  const r = proveReachability(ir);
  assert.equal(r.counterexample?.kind, 'bound');
  assert.equal(r.repair?.eliminatesCounterexample, true);
  assert.equal(r.repair?.keepsValidStatesReachable, true);
});

test('regression (spent external trap): numeric deadlock is not false SAFE', () => {
  const ir = parseSystem(`
Entity Drone: fuel:number[0..100], altitude:number[0..500]
Action Climb(d:Drone): when d.fuel >= 25 && d.altitude <= 400 then d.fuel -= 25, d.altitude += 100
Action ReturnBase(d:Drone): when d.fuel >= 20 && d.altitude >= 100 then d.fuel -= 20, d.altitude -= 100`);
  const r = proveReachability(ir);
  assert.equal(r.provedSafeUpToDepth, null);
  assert.equal(r.counterexample?.kind, 'deadlock');
  assert.equal(r.deadlock?.kind, 'deadlock');
  // Resource-preserving guard: successor needs fuel >= 25 after fuel -= 25.
  assert.match(r.repair?.guard ?? '', /d\.fuel >= 50/);
  assert.equal(r.repair?.eliminatesCounterexample, true);
  assert.equal(r.repair?.keepsValidStatesReachable, true);
});

test('regression (spent sealed audit): valueRef reads pre-state args', () => {
  const ir = parseSystem(`
Entity E: x:number[0..10], y:number[0..5]
Action F(a:E, b:E): when a.x >= 9 then a.x = 0, b.y = a.x`);
  const r = proveReachability(ir);
  assert.equal(r.counterexample?.kind, 'bound');
  assert.equal(r.provedSafeUpToDepth, null);
});
