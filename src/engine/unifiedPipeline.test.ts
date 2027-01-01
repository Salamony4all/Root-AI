import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseUnifiedPipelineRequest, runUnifiedPipeline } from './unifiedPipeline';

// Authored smoke tests (labelled smoke, NOT blind/sealed validation).
const SAFE_SPEC = `Entity Vault: state:enum[open,sealed], gold:number[0..100]
Action seal(v: Vault): when v.state == open then v.state = sealed
Action take(v: Vault): when v.state == open && v.gold >= 1 then v.gold -= 1
Forbidden no_take_sealed: never take when v.state == sealed`;
const UNSAFE_SPEC = SAFE_SPEC.replace('when v.state == open && v.gold >= 1', 'when v.gold >= 1');

test('smoke: full pipeline happy path — all 4 pillars present, diff 0, verified false', () => {
  const r = runUnifiedPipeline({
    sources: [
      { name: 'docA', text: 'Rain causes flood.' },
      { name: 'docB', text: 'Rain causes flood.' },
    ],
    exactSystem: 'x = 1/3 + 1/6',
    spec: SAFE_SPEC,
    rootOrText: 'ع-ل-م',
  });
  assert.equal(r.status, 'completed');
  assert.equal(r.haltedAt, null);
  assert.deepEqual(r.stages.map((s) => s.pillar),
    ['tabayyun', 'exact', 'reachability', 'round_trip']);
  assert.deepEqual(r.stages.map((s) => s.pillarNumber), [2, 3, 1, 4]);
  assert.ok(r.stages.every((s) => s.status === 'ok' && s.verified === false
    && s.summaryEn.length > 0 && s.summaryAr.length > 0));
  assert.equal(r.tabayyun?.counts.muhkam, 1);
  assert.equal(r.exact?.values.x.rational, '1/2');
  assert.equal(r.reachability?.counterexample, null);
  assert.ok((r.reachability?.provedSafeUpToDepth ?? 0) > 0);
  assert.equal(r.safety?.status, 'proven_unbounded');
  assert.equal(r.rewrite?.semanticDiff, 0);
  assert.equal(r.traceEn.length, 4);
  assert.equal(r.traceAr.length, 4);
  assert.equal(r.verified, false);
});

test('smoke: conflicting sources => taarud + Furqan, downstream skipped_conflict', () => {
  const r = runUnifiedPipeline({
    sources: [
      { name: 'docA', text: 'Rain causes flood.' },
      { name: 'docB', text: 'Rain does not cause flood.' },
    ],
    exactSystem: 'x = 1',
    spec: SAFE_SPEC,
    rootOrText: 'ع-ل-م',
  });
  assert.equal(r.status, 'halted');
  assert.equal(r.haltedAt, 'tabayyun');
  assert.equal(r.stages[0].status, 'conflict');
  assert.ok((r.tabayyun?.counts.taarud ?? 0) >= 1);
  assert.ok(r.furqanQuestions.length >= 1);
  assert.ok(r.furqanQuestions[0].questionEn.length > 0);
  assert.ok(r.furqanQuestions[0].questionAr.length > 0);
  assert.deepEqual(r.furqanQuestions[0].sources.sort(), ['docA', 'docB']);
  // No downstream proof claimed on conflicting facts.
  assert.ok(r.stages.slice(1).every((s) => s.status === 'skipped_conflict'));
  assert.equal(r.exact, null);
  assert.equal(r.reachability, null);
  assert.equal(r.rewrite, null);
  assert.match(r.summaryEn, /Furqan:/);
  assert.equal(r.verified, false);
});

test('smoke: unsafe spec => counterexample + repair surfaced, bounded note kept', () => {
  const r = runUnifiedPipeline({ spec: UNSAFE_SPEC });
  const reach = r.stages.find((s) => s.pillar === 'reachability')!;
  assert.equal(reach.status, 'counterexample');
  assert.equal(r.reachability?.counterexample?.kind, 'forbidden');
  assert.equal(r.reachability?.counterexample?.rule, 'no_take_sealed');
  assert.deepEqual(r.reachability?.counterexample?.steps.map((s) => s.action), ['seal', 'take']);
  assert.match(r.reachability?.repair?.guard ?? '', /v\.state != "sealed"/);
  assert.equal(r.reachability?.repair?.eliminatesCounterexample, true);
  assert.match(reach.summaryEn, /repair/);
  assert.equal(reach.details.boundedOnly, false);
  assert.equal(r.safety?.status, 'counterexample');
  // Absent pillars are named skipped, never silently ok.
  assert.ok(r.stages.filter((s) => s.pillar !== 'reachability')
    .every((s) => s.status === 'skipped_no_input'));
  assert.equal(r.verified, false);
});

test('smoke: exact contradiction halts before reachability/realization', () => {
  const r = runUnifiedPipeline({
    exactSystem: 'a = b + 1\nb = a + 1', spec: SAFE_SPEC, rootOrText: 'ع-ل-م',
  });
  assert.equal(r.status, 'halted');
  assert.equal(r.haltedAt, 'exact');
  assert.equal(r.stages.find((s) => s.pillar === 'exact')?.status, 'contradiction');
  assert.equal(r.stages.find((s) => s.pillar === 'reachability')?.status, 'skipped_conflict');
  assert.equal(r.stages.find((s) => s.pillar === 'round_trip')?.status, 'skipped_conflict');
});

test('smoke: numeric claims surviving tabayyun feed exact consistency', () => {
  const r = runUnifiedPipeline({
    sources: [
      { name: 'A', text: 'The tunnel length is 120 km.' },
      { name: 'B', text: 'The tunnel length is 120000 m.' },
    ],
  });
  assert.equal(r.stages.find((s) => s.pillar === 'exact')?.status, 'ok');
  assert.equal(r.exact?.status, 'SOLVED');
});

test('smoke: explicit route parsing only — prefix or multi-source+spec, no hijack', () => {
  const parsed = parseUnifiedPipelineRequest(
    `Unified:\nSource A: Rain causes flood.\nSource B: Rain causes flood.\nExact: x = 1/3 + 1/6\nRoot: ع-ل-م\nSpec:\n${SAFE_SPEC}`);
  assert.equal(parsed?.sources?.length, 2);
  assert.equal(parsed?.exactSystem, 'x = 1/3 + 1/6');
  assert.equal(parsed?.rootOrText, 'ع-ل-م');
  assert.match(parsed?.spec ?? '', /Entity Vault/);
  assert.ok(parseUnifiedPipelineRequest('وحّد:\nمصدر أ: المطر يسبب الفيضان.\nجذر: ع-ل-م'));
  assert.ok(parseUnifiedPipelineRequest(
    `Source A: Rain causes flood.\nSource B: Rain causes flood.\nSpec:\n${SAFE_SPEC}`));
  // Existing routes keep their inputs.
  assert.equal(parseUnifiedPipelineRequest(SAFE_SPEC), null);
  assert.equal(parseUnifiedPipelineRequest('x = 1/3 + 1/6'), null);
  assert.equal(parseUnifiedPipelineRequest('ع-ل-م'), null);
  assert.equal(parseUnifiedPipelineRequest('Compare meaning: A || B'), null);
  assert.equal(parseUnifiedPipelineRequest('Rain causes flood.'), null);
});
