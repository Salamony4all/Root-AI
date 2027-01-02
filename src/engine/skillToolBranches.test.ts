import test from 'node:test';
import assert from 'node:assert/strict';
import { parseMarkdownSkill } from './skillMdAdapter';
import {
  approveSkillBranches,
  compileSkillToolBranches,
  rollbackSkillBranches,
} from './skillToolBranches';
import {
  CRAFT_PRIMITIVE_NAMES,
  CRAFT_TOOL_REGISTRY,
  createEmptyCraftWorkspace,
  executeCraftCommand,
  executeMcpToolCall,
  getCraftToolRegistry,
  parseCraftCommandIntent,
} from './craftRuntime';
import { listMcpTools } from './craftMcpBridge';
import { selectNestedSkillPaths } from '../server/githubService';
import { createInitialDiscourseState, processDialogueTurn } from './dialogue';
import { DEFAULT_HORN_RULES } from './generalReasoner';
import { DEFAULT_LEXICON } from './lexicon';
import { ProofCache } from './proof';

const INVOICE_SKILL = `---
name: invoice-audit
description: Audit invoices exactly and cross-check totals.
---

# Invoice Audit

## Required tools

\`\`\`mizan-tools
[{ "name": "audit_invoice", "title": "Audit Invoice",
   "steps": [{ "tool": "solve.finance" }, { "tool": "audit.cross_modal" }] }]
\`\`\`

- tool evil: exec.js -> solve.finance
- tool ghost: solve.nope
`;

test('compiler: declared branch pending, forbidden/unknown rejected with reasons', async () => {
  const skill = await parseMarkdownSkill(INVOICE_SKILL);
  const { branches, rejected } = await compileSkillToolBranches(
    skill, CRAFT_PRIMITIVE_NAMES, 'chat');
  assert.equal(branches.length, 1);
  assert.equal(branches[0].name, 'skill.invoice-audit.audit_invoice');
  assert.equal(branches[0].status, 'pending');
  assert.equal(branches[0].skillSha256, skill.sha256);
  assert.deepEqual(branches[0].steps.map((s) => s.tool),
    ['solve.finance', 'audit.cross_modal']);
  assert.equal(rejected.length, 2);
  assert.match(rejected.map((r) => r.reason).join(' '), /forbidden primitive "exec\.js"/);
  assert.match(rejected.map((r) => r.reason).join(' '), /unknown primitive "solve\.nope"/);
});

test('compiler: workflow naming existing tools infers a branch', async () => {
  const skill = await parseMarkdownSkill(`---
name: beam-check
description: Check beams.
---

# Beam Check

1. Run \`sim.beam\` on the member.
2. Then run \`sim.stability\` on the assembly.
`);
  const { branches } = await compileSkillToolBranches(
    skill, CRAFT_PRIMITIVE_NAMES, 'upload');
  assert.equal(branches.length, 1);
  assert.equal(branches[0].name, 'skill.beam-check.workflow');
  assert.equal(branches[0].origin, 'workflow-inferred');
  assert.deepEqual(branches[0].steps.map((s) => s.tool), ['sim.beam', 'sim.stability']);
});

test('approval grows registry+MCP dynamically; execution composes primitives; rollback shrinks', async () => {
  const skill = await parseMarkdownSkill(INVOICE_SKILL);
  const { branches } = await compileSkillToolBranches(
    skill, CRAFT_PRIMITIVE_NAMES, 'chat');
  const ws = { ...createEmptyCraftWorkspace(), skillToolBranches: branches };

  // Pending: not in registry, execution HALTs asking for approval.
  assert.equal(CRAFT_TOOL_REGISTRY.length, 83);
  assert.equal(getCraftToolRegistry(ws).length, 83);
  const pendingIntent = parseCraftCommandIntent(
    '/craft skill.invoice-audit.audit_invoice spec="3 widget @ 10"', ws);
  assert.ok(pendingIntent);
  const pendingOut = await executeCraftCommand(pendingIntent!, ws);
  assert.equal(pendingOut.status, 'HALTED');
  assert.match(pendingOut.summaryText, /pending approval/);

  // Approve: 83 -> 84 in registry and MCP, in sync.
  const { branches: approved } = approveSkillBranches(branches, 'all');
  const ws2 = { ...ws, skillToolBranches: approved };
  const registry = getCraftToolRegistry(ws2);
  assert.equal(registry.length, 84);
  const mcp = listMcpTools(registry);
  assert.equal(mcp.length, 84);
  assert.ok(mcp.some((t) => t.name === 'skill_invoice_audit_audit_invoice'
    && t.command === 'skill.invoice-audit.audit_invoice'));

  // Execute via chat command: finance step runs with the spec.
  const intent = parseCraftCommandIntent(
    '/craft skill.invoice-audit.audit_invoice spec="3 widget @ 10; tax=10%; claimedTotal=33.00"', ws2);
  const out = await executeCraftCommand(intent!, ws2);
  assert.match(out.summaryText, /Skill branch skill\.invoice-audit\.audit_invoice/);
  assert.match(out.summaryText, /solve\.finance:/);
  assert.match(out.summaryText, /verified: false/);

  // Execute via MCP name too.
  const mcpOut = await executeMcpToolCall(
    'skill_invoice_audit_audit_invoice',
    { spec: '3 widget @ 10; tax=10%; claimedTotal=33.00' }, ws2);
  assert.match(mcpOut.text, /Skill branch/);

  // Rollback by slug: back to 83.
  const { branches: after, removed } = rollbackSkillBranches(approved, 'invoice-audit');
  assert.equal(removed.length, 1);
  assert.equal(getCraftToolRegistry({ ...ws2, skillToolBranches: after }).length, 83);
});

test('nested skill discovery ranking: skills folders, depth, vendor excluded', () => {
  const paths = selectNestedSkillPaths([
    { path: 'README.md', type: 'blob', size: 500 },
    { path: 'skills/pdf/SKILL.md', type: 'blob', size: 900 },
    { path: 'AGENTS.md', type: 'blob', size: 900 },
    { path: '.claude/skills/beam/SKILL.md', type: 'blob', size: 900 },
    { path: 'node_modules/x/SKILL.md', type: 'blob', size: 900 },
    { path: 'rules/style.mdc', type: 'blob', size: 900 },
    { path: 'a/b/c/d/e/f/g/SKILL.md', type: 'blob', size: 900 },
    { path: 'tiny/SKILL.md', type: 'blob', size: 10 },
  ]);
  assert.equal(paths[0], 'AGENTS.md');
  assert.ok(paths.includes('skills/pdf/SKILL.md'));
  assert.ok(paths.includes('.claude/skills/beam/SKILL.md'));
  assert.ok(paths.includes('rules/style.mdc'));
  assert.ok(!paths.some((p) => p.includes('node_modules')));
  assert.ok(!paths.includes('tiny/SKILL.md'));
});

test('chat: install -> pending branch -> approve -> use -> remove rolls back', async () => {
  const base = {
    corpus: DEFAULT_LEXICON,
    proofCache: new ProofCache(),
    facts: [],
    rules: DEFAULT_HORN_RULES,
    onCommitVerifiedRun: () => ({ updatedFacts: [] }),
  };
  const installed = await processDialogueTurn({
    ...base,
    userInput: INVOICE_SKILL,
    state: createInitialDiscourseState(),
  });
  assert.match(installed.assistantMessage.text, /pending approval/);
  assert.match(installed.assistantMessage.text, /skill\.invoice-audit\.audit_invoice/);
  assert.equal(
    installed.nextState.craftWorkspace?.skillToolBranches?.length, 1);

  const approved = await processDialogueTurn({
    ...base,
    userInput: '/skill-tools approve all',
    state: installed.nextState,
  });
  assert.match(approved.assistantMessage.text, /Approved 1 skill branch/);
  assert.match(approved.assistantMessage.text, /Live tool count is now 84/);

  const used = await processDialogueTurn({
    ...base,
    userInput: '/craft skill.invoice-audit.audit_invoice spec="3 widget @ 10; tax=10%; claimedTotal=33.00"',
    state: approved.nextState,
  });
  assert.match(used.assistantMessage.text, /Skill branch/);
  assert.match(used.assistantMessage.text, /solve\.finance:/);

  const removed = await processDialogueTurn({
    ...base,
    userInput: '/skill remove invoice-audit',
    state: used.nextState,
  });
  assert.match(removed.assistantMessage.text, /Removed skill/);
  assert.equal(removed.nextState.craftWorkspace?.skillToolBranches?.length ?? 0, 0);
});
