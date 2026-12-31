import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTemporalPlan, formatTemporalPlan } from './temporalPlanner';
import { createMizanEngineState, runMizan } from './mizanCore';

// Smoke tests authored with the implementation; not held-out validation.

test('seeded topics pack by capacity arithmetic', () => {
  const plan = buildTemporalPlan(
    'Make a 4-week study plan for Arabic morphology, 2 hours a day, 5 days a week. Topics: roots 10h, patterns 14h, case 8h, review 8h',
  );
  assert.ok(plan);
  assert.equal(plan.horizonWeeks, 4);
  assert.equal(plan.hoursPerWeek, 10);
  assert.equal(plan.capacityHours, 40);
  assert.equal(plan.totalWorkHours, 40);
  assert.equal(plan.feasible, true);
  assert.equal(plan.slackHours, 0);
  assert.deepEqual(
    plan.weeks.map((w) => w.allocations.reduce((s, a) => s + a.hours, 0)),
    [10, 10, 10, 10],
  );
  // patterns (14h) splits across weeks 2-3 rather than being dropped.
  assert.match(formatTemporalPlan(plan), /Week 2: patterns 10h/);
  assert.match(formatTemporalPlan(plan), /Week 3: patterns 4h \+ case 6h/);
  assert.ok(plan.weeks.every((w) => w.allocations.every((a) => a.hours > 0)));
});

test('infeasible plan names overflow instead of dropping it', () => {
  const plan = buildTemporalPlan(
    '2-week study plan, 5 hours a week. Topics: roots 8h, patterns 8h',
  );
  assert.ok(plan);
  assert.equal(plan.feasible, false);
  assert.equal(plan.slackHours, -6);
  assert.deepEqual(plan.overflow, [{ name: 'patterns', hours: 6 }]);
  assert.match(formatTemporalPlan(plan), /INFEASIBLE by 6h/);
  assert.match(formatTemporalPlan(plan), /Overflow beyond horizon \(not dropped\): patterns 6h/);
});

test('bare horizon grows phase template with assumptions stated', () => {
  const plan = buildTemporalPlan('Make a study schedule in 4 weeks');
  assert.ok(plan);
  assert.equal(plan.capacityHours, 20); // assumed 1h/day x 5 days
  assert.equal(plan.totalWorkHours, 20);
  assert.equal(plan.feasible, true);
  assert.ok(plan.assumptions.some((a) => /phase template/.test(a)));
  assert.ok(plan.assumptions.some((a) => /1 hour\/day/.test(a)));
});

test('missing horizon returns growth with unresolved seed named', () => {
  const plan = buildTemporalPlan('Make a study plan for Arabic morphology');
  assert.ok(plan);
  assert.equal(plan.horizonWeeks, null);
  assert.deepEqual(plan.unresolved, ['horizon (e.g. "in 4 weeks")']);
  assert.match(formatTemporalPlan(plan), /Unresolved: horizon/);
});

test('non-plan input is untouched', () => {
  assert.equal(buildTemporalPlan('Why does ice float?'), null);
  assert.equal(buildTemporalPlan('كتب الطالب الدرس'), null);
  // A mentioned schedule (pasted email) is not a planning request.
  assert.equal(
    buildTemporalPlan('Subject: Delivery Schedule Extension\nPlease note the delivery duration is 45 days.'),
    null,
  );
});

test('dialogue wiring: plan calculates, open-world still halts', async () => {
  const state = await createMizanEngineState(['general']);
  const plan = await runMizan('Make a study schedule in 4 weeks', state);
  assert.notEqual(plan.status, 'HALT');
  assert.match(plan.answer, /Plan calculation: 4 week\(s\) x 5h\/week = 20h capacity/);

  const state2 = await createMizanEngineState(['general']);
  const open = await runMizan('Why does ice float?', state2);
  assert.equal(open.status, 'HALT');
});
