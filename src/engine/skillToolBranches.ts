/**
 * Skill-driven tool expansion: a declarative skill may *require* new tools.
 * Those requirements compile into branch tools that are safe compositions of
 * existing Craft primitives only — never arbitrary code, shell, or nested
 * skill tools. Branches start `pending`; only explicit user approval puts
 * them in the live registry / MCP table, and removing the skill rolls them
 * back. Provenance (skill slug + SHA-256 + source path) travels with every
 * branch so the tree stays auditable as it grows.
 */
import type { CraftToolDef } from './craftRuntime';
import type { InstalledMarkdownSkill } from './skillMdAdapter';
import { canonicalStringify, sha256Hex } from './proof';

export interface SkillToolBranchStep {
  /** Existing primitive command, e.g. `solve.finance`. */
  tool: string;
  /** Argument template; `{{spec}}` / `{{input}}` is replaced at call time. */
  args: string;
}

export interface SkillToolBranch {
  /** Internal command name, e.g. `skill.invoice-audit.audit_invoice`. */
  name: string;
  title: string;
  description: string;
  skillSlug: string;
  skillName: string;
  skillSha256: string;
  /** Where the requirement came from: repo path, `chat`, `upload`, … */
  source: string;
  steps: SkillToolBranchStep[];
  status: 'pending' | 'approved';
  /** How the branch was derived from the skill text. */
  origin: 'declared-json' | 'declared-line' | 'workflow-inferred';
  branchSha256: string;
}

export interface SkillBranchCompileResult {
  branches: SkillToolBranch[];
  rejected: Array<{ declaration: string; reason: string }>;
}

/** Primitives a skill may never compose: code execution, recursion, meta. */
export const FORBIDDEN_BRANCH_PRIMITIVES = new Set([
  'exec.js',
  'mcp.call',
  'mcp.bridge',
  'craft.goal',
  'craft.pipeline',
  'craft.tools',
  'audio.synthesize',
]);

const MAX_BRANCHES_PER_SKILL = 8;
const MAX_STEPS_PER_BRANCH = 6;

function sanitizeToolPart(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
}

function defaultArgsFor(tool: string): string {
  return /^(solve\.|sim\.|audit\.)/.test(tool) ? 'spec="{{spec}}"' : '';
}

interface RawDeclaration {
  name: string;
  title?: string;
  description?: string;
  steps: SkillToolBranchStep[];
  origin: SkillToolBranch['origin'];
  declaration: string;
}

function parseDeclaredJson(markdown: string): RawDeclaration[] {
  const out: RawDeclaration[] = [];
  const fenceRe = /```mizan-tools\s*\n([\s\S]*?)```/g;
  let m: RegExpExecArray | null;
  while ((m = fenceRe.exec(markdown)) !== null) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(m[1]);
    } catch {
      out.push({
        name: '',
        steps: [],
        origin: 'declared-json',
        declaration: 'mizan-tools block (invalid JSON)',
      });
      continue;
    }
    const list = Array.isArray(parsed)
      ? parsed
      : Array.isArray((parsed as { tools?: unknown })?.tools)
        ? ((parsed as { tools: unknown[] }).tools)
        : [];
    for (const item of list) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      const rawSteps = Array.isArray(rec.steps) ? rec.steps : [];
      const steps: SkillToolBranchStep[] = rawSteps
        .map((s) => {
          if (typeof s === 'string') return { tool: s.trim(), args: defaultArgsFor(s.trim()) };
          if (s && typeof s === 'object') {
            const sr = s as Record<string, unknown>;
            const tool = typeof sr.tool === 'string' ? sr.tool.trim() : '';
            return {
              tool,
              args: typeof sr.args === 'string' ? sr.args : defaultArgsFor(tool),
            };
          }
          return { tool: '', args: '' };
        })
        .filter((s) => s.tool);
      out.push({
        name: typeof rec.name === 'string' ? rec.name : '',
        title: typeof rec.title === 'string' ? rec.title : undefined,
        description: typeof rec.description === 'string' ? rec.description : undefined,
        steps,
        origin: 'declared-json',
        declaration: `mizan-tools:${typeof rec.name === 'string' ? rec.name : '?'}`,
      });
    }
  }
  return out;
}

function parseDeclaredLines(markdown: string): RawDeclaration[] {
  const out: RawDeclaration[] = [];
  const lineRe =
    /^[-*]?\s*tool\s*:?\s+([a-zA-Z][a-zA-Z0-9_-]*)\s*(?:=|:|->)\s*([a-z][a-z0-9_]*(?:\.[a-z0-9_]+)?(?:\s*->\s*[a-z][a-z0-9_]*(?:\.[a-z0-9_]+)?)*)\s*$/gim;
  let m: RegExpExecArray | null;
  while ((m = lineRe.exec(markdown)) !== null) {
    const tools = m[2].split(/\s*->\s*/).map((t) => t.trim()).filter(Boolean);
    out.push({
      name: m[1],
      steps: tools.map((tool) => ({ tool, args: defaultArgsFor(tool) })),
      origin: 'declared-line',
      declaration: m[0].trim().slice(0, 120),
    });
  }
  return out;
}

function inferWorkflowDeclaration(
  skill: InstalledMarkdownSkill,
  primitiveNames: ReadonlySet<string>
): RawDeclaration | null {
  const ordered: string[] = [];
  const scan = (text: string) => {
    for (const tok of text.match(/[a-z][a-z0-9_]*(?:\.[a-z0-9_]+)+/g) ?? []) {
      if (primitiveNames.has(tok) && !ordered.includes(tok)) ordered.push(tok);
    }
  };
  for (const step of skill.workflowSteps) scan(step);
  for (const t of skill.frontmatter.allowedTools) scan(t.toLowerCase());
  const usable = ordered.filter((t) => !FORBIDDEN_BRANCH_PRIMITIVES.has(t));
  if (usable.length === 0) return null;
  return {
    name: 'workflow',
    title: `${skill.name} workflow`,
    description: `Skill-required workflow composing ${usable.join(' -> ')} (from ${skill.slug}).`,
    steps: usable.slice(0, MAX_STEPS_PER_BRANCH).map((tool) => ({
      tool,
      args: defaultArgsFor(tool),
    })),
    origin: 'workflow-inferred',
    declaration: `workflow:${usable.join('->')}`,
  };
}

/**
 * Compile a skill's tool requirements into pending branch tools.
 * `primitiveNames` is the live base registry; anything outside it (or in the
 * forbidden set) is rejected with a named reason, never silently dropped.
 */
export async function compileSkillToolBranches(
  skill: InstalledMarkdownSkill,
  primitiveNames: ReadonlySet<string>,
  source: string
): Promise<SkillBranchCompileResult> {
  const declarations = [
    ...parseDeclaredJson(skill.rawMarkdown),
    ...parseDeclaredLines(skill.rawMarkdown),
  ];
  if (declarations.length === 0) {
    const inferred = inferWorkflowDeclaration(skill, primitiveNames);
    if (inferred) declarations.push(inferred);
  }

  const branches: SkillToolBranch[] = [];
  const rejected: SkillBranchCompileResult['rejected'] = [];
  const seen = new Set<string>();

  for (const decl of declarations.slice(0, MAX_BRANCHES_PER_SKILL + 4)) {
    const part = sanitizeToolPart(decl.name);
    if (!part) {
      rejected.push({ declaration: decl.declaration, reason: 'missing or invalid tool name' });
      continue;
    }
    if (decl.steps.length === 0) {
      rejected.push({ declaration: decl.declaration, reason: 'no composition steps' });
      continue;
    }
    if (decl.steps.length > MAX_STEPS_PER_BRANCH) {
      rejected.push({
        declaration: decl.declaration,
        reason: `too many steps (${decl.steps.length} > ${MAX_STEPS_PER_BRANCH})`,
      });
      continue;
    }
    const bad = decl.steps.find(
      (s) => FORBIDDEN_BRANCH_PRIMITIVES.has(s.tool) || s.tool.startsWith('skill.')
    );
    if (bad) {
      rejected.push({
        declaration: decl.declaration,
        reason: `forbidden primitive "${bad.tool}" (no code execution, recursion, or meta tools in skill branches)`,
      });
      continue;
    }
    const unknown = decl.steps.find((s) => !primitiveNames.has(s.tool));
    if (unknown) {
      rejected.push({
        declaration: decl.declaration,
        reason: `unknown primitive "${unknown.tool}" — branches compose existing tools only`,
      });
      continue;
    }
    // Argument templates are data, not code: reject shell/code metacharacters
    // that could smuggle a second command into a step.
    const badArgs = decl.steps.find((s) => /[;|&$`\\]|\$\(/.test(s.args.replace(/\{\{spec\}\}|\{\{input\}\}/g, '')));
    if (badArgs) {
      rejected.push({
        declaration: decl.declaration,
        reason: `unsafe argument template for "${badArgs.tool}"`,
      });
      continue;
    }
    const name = `skill.${skill.slug}.${part}`;
    if (seen.has(name)) continue;
    seen.add(name);
    if (branches.length >= MAX_BRANCHES_PER_SKILL) {
      rejected.push({ declaration: decl.declaration, reason: 'branch cap per skill reached' });
      continue;
    }
    const branchSha256 = await sha256Hex(
      canonicalStringify({
        name,
        skillSlug: skill.slug,
        skillSha256: skill.sha256,
        source,
        steps: decl.steps,
      })
    );
    branches.push({
      name,
      title: decl.title ?? `${skill.name}: ${part.replace(/_/g, ' ')}`,
      description:
        decl.description ??
        `Skill branch from ${skill.slug} (${source}): ${decl.steps.map((s) => s.tool).join(' -> ')}. Declarative composition of existing primitives; verified: false.`,
      skillSlug: skill.slug,
      skillName: skill.name,
      skillSha256: skill.sha256,
      source,
      steps: decl.steps,
      status: 'pending',
      origin: decl.origin,
      branchSha256,
    });
  }
  return { branches, rejected };
}

/** Replace a skill's branches wholesale (reinstall = fresh pending set). */
export function upsertSkillBranches(
  existing: SkillToolBranch[] | undefined,
  next: SkillToolBranch[]
): SkillToolBranch[] {
  const slugs = new Set(next.map((b) => b.skillSlug));
  return [...(existing ?? []).filter((b) => !slugs.has(b.skillSlug)), ...next];
}

/** Rollback: remove every branch a skill grew (skill removed / rolled back). */
export function rollbackSkillBranches(
  existing: SkillToolBranch[] | undefined,
  slugOrName: string
): { branches: SkillToolBranch[]; removed: SkillToolBranch[] } {
  const all = existing ?? [];
  const removed = all.filter(
    (b) => b.skillSlug === slugOrName || b.name === slugOrName
  );
  return { branches: all.filter((b) => !removed.includes(b)), removed };
}

export function approveSkillBranches(
  existing: SkillToolBranch[] | undefined,
  nameOrAll: string
): { branches: SkillToolBranch[]; approved: SkillToolBranch[] } {
  const all = existing ?? [];
  const approved: SkillToolBranch[] = [];
  const branches = all.map((b) => {
    if (nameOrAll === 'all' || b.name === nameOrAll || b.skillSlug === nameOrAll) {
      if (b.status !== 'approved') approved.push({ ...b, status: 'approved' as const });
      return { ...b, status: 'approved' as const };
    }
    return b;
  });
  return { branches, approved };
}

/** Approved branches as registry definitions (dynamic tool count). */
export function skillBranchToolDefs(
  branches: SkillToolBranch[] | undefined
): CraftToolDef[] {
  return (branches ?? [])
    .filter((b) => b.status === 'approved')
    .map((b) => ({
      name: b.name,
      pillar: 'LEGS' as const,
      inspiredBy: `skill:${b.skillSlug}`,
      title: b.title,
      description: b.description,
      readOnly: false,
      destructive: false,
      example: `/craft ${b.name} spec="..."`,
      inputSchema: {
        type: 'object',
        properties: { spec: { type: 'string' } },
      },
    }));
}

export function renderBranchStepCommand(
  step: SkillToolBranchStep,
  spec: string
): string {
  const args = step.args
    .replace(/\{\{spec\}\}|\{\{input\}\}/g, spec.replace(/"/g, "'"))
    .trim();
  return args ? `${step.tool} ${args}` : step.tool;
}
