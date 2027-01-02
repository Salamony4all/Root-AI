/**
 * Planning over time as calculation, not advice.
 *
 * Seed (user): horizon, capacity, topics with optional hour costs.
 * DNA (rules): capacity = horizon x hours/week; topics pack sequentially
 * into weeks, splitting across week boundaries; overflow is named, never
 * silently dropped. Soil (topics/hours) is user-supplied; defaults are
 * stated as assumptions. The user verifies. Never returns nothing for a
 * plan/schedule seed: a missing horizon returns the growth template with
 * the unresolved seed named.
 */

export interface PlanTopic {
  name: string;
  hours: number;
  hoursAssumed: boolean;
}

export interface PlanWeek {
  week: number;
  allocations: Array<{ name: string; hours: number }>;
}

export interface TemporalPlan {
  horizonWeeks: number | null;
  hoursPerWeek: number;
  capacityHours: number | null;
  totalWorkHours: number | null;
  feasible: boolean | null;
  slackHours: number | null;
  topics: PlanTopic[];
  weeks: PlanWeek[];
  overflow: Array<{ name: string; hours: number }>;
  assumptions: string[];
  unresolved: string[];
}

const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';
function normalizeDigits(s: string): string {
  return s.replace(/[٠-٩]/g, (d) => String(AR_DIGITS.indexOf(d)));
}

// Request form only: a mere mention ("Delivery Schedule Extension" in a
// pasted email) is soil for other engines, not a planning seed.
const PLAN_INTENT =
  /\b(?:make|create|build|give|draft|prepare|design|need|want)\b[^.]{0,40}\b(?:plan|schedule|roadmap|timetable)\b|\bstudy\s+(?:plan|schedule)\b|^\s*(?:\d+\s*[- ]?\s*(?:week|month|day)s?\s+)?(?:plan|schedule|roadmap)\b|\bplan\s+(?:my|a|the)\b|(?:اعمل|اصنع|ضع|أريد|اريد)?\s*(?:خطة|جدول|برنامج)\s*(?:دراسة|مذاكرة)/i;

// Explicit CPM task-duration/dependency clauses belong to the unified
// spine (CPM_SCHEDULE + Gantt), not capacity planning: yield so
// "Task Q takes 6 days after P" / "مهمة ... تستغرق ... بعد" is never
// hijacked into a study/horizon plan.
const CPM_TASK_CLAUSE =
  /\btask\s+\S+\s+takes\s+[\d٠-٩]/i;
const CPM_TASK_CLAUSE_AR = /مهمة[^.!؟?\n]*تستغرق/;

export function isPlanRequest(input: string): boolean {
  if (CPM_TASK_CLAUSE.test(input) || CPM_TASK_CLAUSE_AR.test(input)) return false;
  return PLAN_INTENT.test(input);
}

function parseHorizonWeeks(input: string): number | null {
  const s = normalizeDigits(input);
  const m =
    s.match(/(\d+(?:\.\d+)?)\s*[- ]?\s*(weeks?|wks?|أسابيع|أسبوع)/i) ??
    s.match(/(\d+(?:\.\d+)?)\s*[- ]?\s*(months?|أشهر|شهر)/i) ??
    s.match(/(\d+(?:\.\d+)?)\s*[- ]?\s*(days?|أيام|يوم)/i);
  if (!m) return null;
  const n = Number(m[1]);
  if (!Number.isFinite(n) || n <= 0) return null;
  const unit = m[2].toLowerCase();
  if (/month|شهر|أشهر/.test(unit)) return Math.ceil(n * 4.345);
  if (/day|يوم|أيام/.test(unit)) return Math.ceil(n / 7);
  return Math.ceil(n);
}

function parseCapacity(input: string, assumptions: string[]): number {
  const s = normalizeDigits(input);
  const perWeek = s.match(/(\d+(?:\.\d+)?)\s*(?:h|hours?|ساعات|ساعة)\s*(?:a|per|\/)\s*(?:week|أسبوع)/i);
  if (perWeek) return Number(perWeek[1]);
  const perDay = s.match(/(\d+(?:\.\d+)?)\s*(?:h|hours?|ساعات|ساعة)\s*(?:a|per|\/)\s*(?:day|يوم)/i);
  const daysPerWeek = s.match(/(\d+)\s*(?:days?|أيام)\s*(?:a|per|\/)\s*(?:week|أسبوع)/i);
  const hpd = perDay ? Number(perDay[1]) : 1;
  const dpw = daysPerWeek ? Number(daysPerWeek[1]) : 5;
  if (!perDay) assumptions.push('capacity assumed 1 hour/day (seed it to change the calculation)');
  if (!daysPerWeek) assumptions.push('assumed 5 days/week');
  return hpd * dpw;
}

function parseTopics(input: string): Array<{ name: string; hours: number | null }> {
  const listMatch = input.match(/(?:topics?|subjects?|المواضيع|المواد)\s*[:：]\s*(.+)$/i);
  if (listMatch) {
    return listMatch[1]
      .replace(/\.\s*$/, '')
      .split(/[,;،]/)
      .map((part) => part.trim())
      .filter(Boolean)
      .map((part) => {
        const hm = normalizeDigits(part).match(/^(.*?)\s*\(?\s*(\d+(?:\.\d+)?)\s*(?:h|hours?|ساعات|ساعة)\)?\s*$/i);
        return hm
          ? { name: hm[1].trim(), hours: Number(hm[2]) }
          : { name: part, hours: null };
      })
      .filter((t) => t.name.length > 0);
  }
  const single =
    input.match(/(?:plan|schedule|roadmap)\s+(?:for|to\s+(?:learn|study))\s+([^.,;]+)/i) ??
    input.match(/study\s+(?:plan|schedule)\s+(?:for\s+)?([^.,;]+)/i);
  if (single) {
    const name = single[1]
      .replace(/\s+(?:in|over|within)\s+\d+.*$/i, '')
      .replace(/\s+\d+\s*(?:h|hours?).*$/i, '')
      .trim();
    if (name && !/^(in|over|within)\b/i.test(name)) return [{ name, hours: null }];
  }
  return [];
}

const round1 = (n: number) => Math.round(n * 10) / 10;

export function buildTemporalPlan(input: string): TemporalPlan | null {
  if (!isPlanRequest(input)) return null;
  const assumptions: string[] = [];
  const unresolved: string[] = [];
  const horizonWeeks = parseHorizonWeeks(input);
  const hoursPerWeek = parseCapacity(input, assumptions);
  const rawTopics = parseTopics(input);

  if (horizonWeeks === null) {
    unresolved.push('horizon (e.g. "in 4 weeks")');
    return {
      horizonWeeks: null,
      hoursPerWeek,
      capacityHours: null,
      totalWorkHours: null,
      feasible: null,
      slackHours: null,
      topics: rawTopics.map((t) => ({ name: t.name, hours: t.hours ?? 0, hoursAssumed: t.hours === null })),
      weeks: [],
      overflow: [],
      assumptions,
      unresolved,
    };
  }

  const capacityHours = round1(horizonWeeks * hoursPerWeek);

  let topics: PlanTopic[];
  if (rawTopics.length === 0) {
    // No seeded topics: grow the architecture's own phases over the
    // horizon. Proportions are a stated template, not a truth claim.
    assumptions.push('no topics seeded: phase template seed 20% / grow 40% / practice 25% / verify 15% of capacity');
    const phases: Array<[string, number]> = [
      ['seed: define roots and scope', 0.2],
      ['grow: pattern coverage', 0.4],
      ['practice: worked derivations', 0.25],
      ['verify: check, correct, seal', 0.15],
    ];
    let assigned = 0;
    topics = phases.map(([name, frac], i) => {
      const hours = i === phases.length - 1 ? round1(capacityHours - assigned) : round1(capacityHours * frac);
      assigned = round1(assigned + hours);
      return { name, hours, hoursAssumed: true };
    });
  } else if (rawTopics.every((t) => t.hours === null)) {
    assumptions.push('topic hours not seeded: capacity split equally across topics');
    const each = round1(capacityHours / rawTopics.length);
    let assigned = 0;
    topics = rawTopics.map((t, i) => {
      const hours = i === rawTopics.length - 1 ? round1(capacityHours - assigned) : each;
      assigned = round1(assigned + hours);
      return { name: t.name, hours, hoursAssumed: true };
    });
  } else {
    const known = rawTopics.reduce((sum, t) => sum + (t.hours ?? 0), 0);
    const missing = rawTopics.filter((t) => t.hours === null).length;
    const share = missing > 0 ? round1(Math.max(capacityHours - known, missing) / missing) : 0;
    if (missing > 0) assumptions.push(`unseeded topic hours assumed ${share}h each (remaining capacity split equally)`);
    topics = rawTopics.map((t) => ({
      name: t.name,
      hours: t.hours ?? share,
      hoursAssumed: t.hours === null,
    }));
  }

  const totalWorkHours = round1(topics.reduce((sum, t) => sum + t.hours, 0));
  const feasible = totalWorkHours <= capacityHours + 1e-9;
  const slackHours = round1(capacityHours - totalWorkHours);

  // Pack sequentially; a topic may split across a week boundary.
  const weeks: PlanWeek[] = [];
  const overflow: Array<{ name: string; hours: number }> = [];
  let week = 1;
  let weekLeft = hoursPerWeek;
  let current: PlanWeek = { week, allocations: [] };
  for (const topic of topics) {
    let remaining = topic.hours;
    while (remaining > 1e-9) {
      if (weekLeft <= 1e-9 && week <= horizonWeeks) {
        weeks.push(current);
        week += 1;
        weekLeft = hoursPerWeek;
        current = { week, allocations: [] };
      }
      if (week > horizonWeeks) {
        overflow.push({ name: topic.name, hours: round1(remaining) });
        remaining = 0;
        break;
      }
      const take = Math.min(remaining, weekLeft);
      current.allocations.push({ name: topic.name, hours: round1(take) });
      remaining = round1(remaining - take);
      weekLeft = round1(weekLeft - take);
      if (weekLeft <= 1e-9 && remaining > 1e-9) {
        weeks.push(current);
        week += 1;
        weekLeft = hoursPerWeek;
        current = { week, allocations: [] };
      }
    }
  }
  if (current.allocations.length > 0 && week <= horizonWeeks) weeks.push(current);

  return {
    horizonWeeks,
    hoursPerWeek,
    capacityHours,
    totalWorkHours,
    feasible,
    slackHours,
    topics,
    weeks,
    overflow,
    assumptions,
    unresolved,
  };
}

export function formatTemporalPlan(plan: TemporalPlan): string {
  if (plan.horizonWeeks === null) {
    const seeded = plan.topics.length
      ? `\nSeeded topics kept: ${plan.topics.map((t) => t.name).join(', ')}.`
      : '';
    return [
      'Plan growth (unresolved seed named, nothing claimed):',
      `Unresolved: ${plan.unresolved.join('; ')}.`,
      `Capacity rate: ${plan.hoursPerWeek}h/week. Once the horizon is seeded, capacity = weeks x ${plan.hoursPerWeek}h, topics pack sequentially into weeks, and overflow is named rather than dropped.${seeded}`,
      'Seed example: "4-week study plan, 2 hours a day, 5 days a week. Topics: roots 10h, patterns 14h".',
      ...(plan.assumptions.length ? [`Assumptions: ${plan.assumptions.join('; ')}.`] : []),
      'You verify; adjust any seed and the calculation re-runs.',
    ].join('\n');
  }
  const lines: string[] = [
    `Plan calculation: ${plan.horizonWeeks} week(s) x ${plan.hoursPerWeek}h/week = ${plan.capacityHours}h capacity; seeded work ${plan.totalWorkHours}h; ${
      plan.feasible ? `feasible, ${plan.slackHours}h slack unallocated` : `INFEASIBLE by ${round1(-(plan.slackHours ?? 0))}h`
    }.`,
  ];
  for (const w of plan.weeks) {
    lines.push(`Week ${w.week}: ${w.allocations.map((a) => `${a.name} ${a.hours}h`).join(' + ')}`);
  }
  if (plan.overflow.length) {
    lines.push(
      `Overflow beyond horizon (not dropped): ${plan.overflow.map((o) => `${o.name} ${o.hours}h`).join(', ')}. ` +
        `Fix by calculation: add ${Math.ceil((-(plan.slackHours ?? 0)) / plan.hoursPerWeek)} week(s), raise capacity, or cut seeded hours.`,
    );
  }
  if (plan.assumptions.length) lines.push(`Assumptions: ${plan.assumptions.join('; ')}.`);
  lines.push('Synthesis only, no truth claim: you verify the seeds, the arithmetic is the derivation.');
  return lines.join('\n');
}
