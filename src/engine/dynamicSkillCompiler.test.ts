import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_ARABIC_ONTOLOGY } from './arabicOntology';
import { DEFAULT_LEXICON } from './lexicon';
import { DEFAULT_HORN_RULES } from './generalReasoner';
import { ProofCache } from './proof';
import { VerifiedFactStore } from './factStore';
import { createEmptyQuantTemporalStore } from './quantTemporal';
import { createEmptyMultiClauseMemory } from './multiClause';
import {
  auditCodeAgainstSkills,
  parseMarkdownSkill,
} from './skillMdAdapter';
import { compileDynamicSkillPlan } from './dynamicSkillCompiler';
import {
  createInitialDiscourseState,
  processDialogueTurn,
} from './dialogue';

const UNSEEN_REDIS_SKILL = `---
name: redis-production-guard
description: Enforces safe Redis caching patterns in Node/TypeScript services.
globs: ["**/*.ts"]
tags: [redis, cache, backend, ttl]
allowed-tools: [redis_client, schema_validator, audit]
---
# Redis Production Guard

## Workflow
1. Validate key namespace prefix (app:v1:) before cache lookup.
2. Read from Redis with explicit timeout guard.
3. Write cache entry with explicit EX TTL seconds.

## Rules
- NEVER call \`redis.keys("*")\` in production; always use \`SCAN\` iterator.
- NEVER use \`localStorage\` in server cache modules.
- MUST set an explicit \`EX\` TTL on every \`redis.set\` call.

## Checklist
- [ ] Zero blocking \`redis.keys\` calls.
- [ ] Every \`redis.set\` call includes an explicit \`EX\` TTL.
`;

const UNSEEN_STRIPE_SKILL = `---
name: stripe-idempotent-billing
description: Enforces idempotent Stripe payment charges and safe webhook verification.
globs: ["**/*.ts"]
allowed-tools: [stripe_api, webhook_verify]
---
# Stripe Idempotent Billing

## Workflow
1. Verify incoming webhook signature using \`webhookSecret\`.
2. Pass \`idempotencyKey\` to prevent duplicate billing charges.

## Rules
- NEVER call \`stripe.charges.createWithoutKey()\`; always attach an idempotency key.
- MUST pass \`idempotencyKey\` when calling \`stripe.charges.create\`.
- NEVER use \`Math.random()\` for payment transaction identifiers.
`;

function makeDialogueParams(userInput: string, state = createInitialDiscourseState()) {
  const factStore = new VerifiedFactStore();
  return {
    userInput,
    state,
    corpus: DEFAULT_LEXICON,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    facts: factStore.getAll(),
    rules: DEFAULT_HORN_RULES,
    closure: null,
    proofCache: new ProofCache(),
    quantStore: createEmptyQuantTemporalStore(),
    multiClauseMemory: createEmptyMultiClauseMemory(),
    codeArtifacts: [],
    onCommitVerifiedRun: (run: Parameters<VerifiedFactStore['commit']>[0]) => {
      const committed = factStore.commit(run);
      return { committedFact: committed.fact, updatedFacts: factStore.getAll() };
    },
    onAppendProofHash: () => {},
  };
}

describe('Unified Zero-Hardcode Dynamic Skill Compiler & Plug-and-Play Execution', () => {
  it('DSC-01: dynamically compiles unseen Redis SKILL.md rules into executable FORBID + CALL_REQUIRES_TOKEN guards and catches all violations', async () => {
    const skill = await parseMarkdownSkill(UNSEEN_REDIS_SKILL);
    assert.equal(skill.slug, 'redis-production-guard');
    assert.ok((skill.compiledGuards?.length ?? 0) >= 3, `Expected >=3 dynamic guards, got ${skill.compiledGuards?.length}`);

    const badCode = [
      'export async function dumpCache(redis: RedisClient) {',
      '  const keys = await redis.keys("*");',
      '  await redis.set("user:1", "payload");',
      '  localStorage.setItem("debug", "1");',
      '  return keys;',
      '}',
    ].join('\n');

    const audit = await auditCodeAgainstSkills(badCode, [skill]);
    assert.equal(audit.status, 'VIOLATIONS_FOUND');
    assert.ok(
      audit.violations.some((v) => v.skillSlug === 'redis-production-guard' && /redis\.keys/i.test(v.detail)),
      `Expected redis.keys violation, got: ${JSON.stringify(audit.violations)}`
    );
    assert.ok(
      audit.violations.some((v) => v.skillSlug === 'redis-production-guard' && /localStorage/i.test(v.detail)),
      `Expected localStorage violation, got: ${JSON.stringify(audit.violations)}`
    );
    assert.ok(
      audit.violations.some((v) => v.skillSlug === 'redis-production-guard' && /\bEX\b/.test(v.detail)),
      `Expected missing EX TTL violation on redis.set, got: ${JSON.stringify(audit.violations)}`
    );

    const goodCode = [
      'export async function safeCache(redis: RedisClient) {',
      '  const cursor = await redis.scan(0, "MATCH", "app:v1:*");',
      '  await redis.set("app:v1:user:1", "payload", "EX", 300);',
      '  return cursor;',
      '}',
    ].join('\n');
    const cleanAudit = await auditCodeAgainstSkills(goodCode, [skill]);
    assert.equal(cleanAudit.status, 'PASSED', `Expected clean Redis code to pass, got: ${JSON.stringify(cleanAudit.violations)}`);
  });

  it('DSC-02: unseen Redis skill dynamically shapes /compile codegen AND executes its workflow steps inside /agent DAG', async () => {
    let state = createInitialDiscourseState();

    // 1. Plug-and-play install via chat paste
    const installRes = await processDialogueTurn(makeDialogueParams(UNSEEN_REDIS_SKILL, state));
    state = installRes.nextState;
    assert.equal(installRes.assistantMessage.status, 'VERIFIED');
    assert.equal(state.installedSkills?.length, 1);

    // 2. /compile synthesizes skill-derived parameters & executable workflow step functions (not boilerplate comments)
    const compileRes = await processDialogueTurn(
      makeDialogueParams('/compile ts redis cache session service', state)
    );
    state = compileRes.nextState;
    assert.equal(compileRes.assistantMessage.status, 'VERIFIED');
    const code = compileRes.assistantMessage.codePreview ?? '';
    assert.ok(code.includes('namespace_prefix'), 'Expected skill-derived namespace_prefix parameter in synthesized code');
    assert.ok(code.includes('ex_ttl_seconds'), 'Expected skill-derived ex_ttl_seconds parameter in synthesized code');
    assert.ok(code.includes('export function step_1_'), 'Expected executable skill workflow step_1 function');
    assert.ok(code.includes('export function step_2_'), 'Expected executable skill workflow step_2 function');
    assert.ok(code.includes('export function step_3_'), 'Expected executable skill workflow step_3 function');
    assert.ok(code.includes('_SKILL_GUARDS'), 'Expected compiled runtime skill guard table in synthesized module');

    // 3. /agent actually executes all 3 workflow steps from the unseen Redis skill + dynamic contract audit!
    const agentRes = await processDialogueTurn(
      makeDialogueParams('/agent redis cache session service', state)
    );
    assert.equal(agentRes.assistantMessage.status, 'VERIFIED');
    assert.match(agentRes.assistantMessage.text, /redis-production-guard/);
    const planText = agentRes.assistantMessage.structuredArtifact?.contentText ?? '';
    assert.match(planText, /Active Plug-and-Play Skills:\s*redis-production-guard/);
    assert.match(planText, /Validate key namespace prefix \(app:v1:\)/);
    assert.match(planText, /Read from Redis with explicit timeout guard/);
    assert.match(planText, /Write cache entry with explicit EX TTL seconds/);
    assert.match(planText, /Skill Contract Execution & Dynamic Guard Audit \(PASSED\)/);
  });

  it('DSC-03: works identically on a second completely unrelated unseen skill (Stripe billing) with zero hardcoded domain logic', async () => {
    const stripeSkill = await parseMarkdownSkill(UNSEEN_STRIPE_SKILL);
    const plan = compileDynamicSkillPlan([stripeSkill]);
    assert.ok(plan.guards.length >= 3);
    assert.ok(plan.inferredParams.some((p) => p.name === 'idempotency_key'));
    assert.ok(plan.inferredParams.some((p) => p.name === 'webhook_secret'));
    assert.equal(plan.workflowSteps.length, 2);

    const badStripe = [
      'export async function charge(stripe: StripeClient, amount: number) {',
      '  const txId = Math.random().toString();',
      '  return stripe.charges.create({ amount, currency: "usd", metadata: { txId } });',
      '}',
    ].join('\n');
    const badAudit = await auditCodeAgainstSkills(badStripe, [stripeSkill]);
    assert.equal(badAudit.status, 'VIOLATIONS_FOUND');
    assert.ok(badAudit.violations.some((v) => /Math\.random/i.test(v.detail)));
    assert.ok(badAudit.violations.some((v) => /idempotencyKey/.test(v.detail)));

    const goodStripe = [
      'export async function charge(stripe: StripeClient, amount: number, idempotencyKey: string) {',
      '  return stripe.charges.create({ amount, currency: "usd" }, { idempotencyKey });',
      '}',
    ].join('\n');
    const goodAudit = await auditCodeAgainstSkills(goodStripe, [stripeSkill]);
    assert.equal(goodAudit.status, 'PASSED', `Unexpected violations: ${JSON.stringify(goodAudit.violations)}`);
  });

  it('DSC-04: real GitHub design-skill Markdown patterns compile cleanly with zero false positives and auto-dispatch natural UI prompts', async () => {
    const GITHUB_DESIGN_SKILL = `---
name: github-ui-design-guidelines
description: Review UI code for web interface and editorial design guidelines. Triggers on "review my UI", "check accessibility", "audit design".
---
# Web Design & Accessibility Guidelines

## Editorial Calibration
1. Avoid default warm cream (#F4F1EA) paired with terracotta (#D97757) clichés.

## Accessibility & Forms
- \`<button>\` for actions, \`<a>\`/\`<Link>\` for navigation (not \`<div onClick>\`)
- Form controls need \`<label>\` or \`aria-label\`
- Images need \`alt\` (or \`alt=""\` if decorative)
- \`<img>\` needs explicit \`width\` and \`height\`
- Inputs need \`autocomplete\` and meaningful \`name\`
- Inputs with \`value\` need \`onChange\` (or use \`defaultValue\`)
- Never block paste (\`onPaste\` + \`preventDefault\`)

### Anti-patterns (flag these)
- \`user-scalable=no\` or \`maximum-scale=1\` disabling zoom
- \`outline-none\` without focus-visible replacement
- Inline \`onClick\` navigation without \`<a>\`
- \`<div>\` or \`<span>\` with click handlers (should be \`<button>\`)
- Icon buttons without \`aria-label\`
- Hardcoded date/number formats (use \`Intl.*\`)
`;

    const skill = await parseMarkdownSkill(GITHUB_DESIGN_SKILL);
    const summaries = (skill.compiledGuards ?? []).map((g) => g.compiledSummary);
    assert.ok(
      !summaries.some((s) => /Forbid token "(?:aria-label|<a>|<button>|onClick|Intl\.\*)"/i.test(s)),
      `Must not emit false-positive bans from positive clauses: ${JSON.stringify(summaries)}`
    );
    assert.ok(
      !summaries.some((s) => /Require attribute "aria-label" on <label>/i.test(s)),
      `Must not treat <label> object alternative as target tag: ${JSON.stringify(summaries)}`
    );

    const badUi = [
      'export function BadCard() {',
      '  return (',
      '    <div style={{ background: "#F4F1EA", color: "#D97757" }} onClick={() => {}} className="outline-none">',
      '      <img src="/a.png" />',
      '      <input type="email" value="x@y.com" onPaste={(e) => e.preventDefault()} />',
      '      <meta name="viewport" content="width=device-width, user-scalable=no" />',
      '    </div>',
      '  );',
      '}',
    ].join('\n');
    const badAudit = await auditCodeAgainstSkills(badUi, [skill]);
    assert.equal(badAudit.status, 'VIOLATIONS_FOUND');
    assert.ok(badAudit.violations.length >= 9, `Expected >=9 genuine violations, got ${badAudit.violations.length}`);

    const cleanUi = [
      'export function CleanCard() {',
      '  const onSubmit = (e: React.FormEvent) => { e.preventDefault(); };',
      '  return (',
      '    <form onSubmit={onSubmit}>',
      '      <label htmlFor="email">Email</label>',
      '      <button type="submit" aria-label="Save" className="focus-visible:ring-2">Save</button>',
      '      <img src="/a.png" alt="Roastery" width={400} height={300} />',
      '      <input id="email" type="email" value="x@y.com" onChange={() => {}} autoComplete="email" name="email" />',
      '    </form>',
      '  );',
      '}',
    ].join('\n');
    const cleanAudit = await auditCodeAgainstSkills(cleanUi, [skill]);
    assert.equal(
      cleanAudit.status,
      'PASSED',
      `Expected clean JSX (with arrow fn onChange & form preventDefault) to pass with 0 false positives, got: ${JSON.stringify(cleanAudit.violations)}`
    );

    // End-to-end natural prompts via processDialogueTurn
    let state = createInitialDiscourseState();
    const install = await processDialogueTurn(makeDialogueParams(GITHUB_DESIGN_SKILL, state));
    state = install.nextState;
    assert.equal(install.assistantMessage.status, 'VERIFIED');

    const natBuild = await processDialogueTurn(
      makeDialogueParams('Build a React pricing card component for a coffee roastery', state)
    );
    state = natBuild.nextState;
    assert.equal(natBuild.assistantMessage.status, 'VERIFIED');
    assert.ok((natBuild.assistantMessage.codePreview ?? '').includes('export function'), 'Expected React component synthesis');
    assert.match(natBuild.assistantMessage.text, /PASSED/);

    const natReview = await processDialogueTurn(
      makeDialogueParams('review my UI accessibility and focus states', state)
    );
    assert.equal(natReview.assistantMessage.status, 'VERIFIED');
    assert.match(natReview.assistantMessage.text, /github-ui-design-guidelines/);
  });
});

