import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_ARABIC_ONTOLOGY } from './arabicOntology';
import {
  executeAgenticOrCodeSynthesis,
  parseAgenticOrCodeRequest,
} from './agenticAdapter';
import { synthesizeCodeArtifact, verifyCodeSnippet } from './codeSynthesizer';
import { createInitialDiscourseState, processDialogueTurn } from './dialogue';
import { VerifiedFact } from './factStore';
import { DEFAULT_HORN_RULES } from './generalReasoner';
import { DEFAULT_LEXICON } from './lexicon';
import { ProofCache } from './proof';
import { DEFAULT_ROOT_GRAPH_CONFIG, RootGraphNeuralTransformer } from './rootGraphTransformer';
import { createInitialSeedKnowledgeStore } from './seedGenerator';
import { runSelfDevelopmentLoop } from './selfDevelopLoop';
import {
  auditCodeAgainstSkills,
  extractSkillTrainingSentences,
  matchRelevantSkills,
  parseMarkdownSkill,
  parseSkillRegistryCommand,
} from './skillMdAdapter';

const SAMPLE_CURSOR_MDC = `---
description: >-
  Enforces strict REST API validation and prohibits unsafe dynamic evaluation
  or loose typing in backend route handlers.
globs: ["**/api/**/*.ts", "**/*.ts"]
alwaysApply: false
tags: [api, rest, security, typescript]
metadata:
  author: engineering-platform
  dialect: modern-backend
---

# Backend API Security & Hygiene

## Workflow
1. Parse and validate all request body parameters before executing business logic.
2. Seal every audit response with a deterministic SHA-256 hash.

## Guardrails
- NEVER use \`eval()\` or \`new Function()\` on request parameters.
- NEVER use \`as any\` or \`: any\` in API handlers.
- NEVER concatenate variables into SQL queries; use parameterized placeholders.
- MUST return structured JSON errors on invalid payloads.
- PREFER readonly interfaces for request DTOs.

## Verification Checklist
- [ ] Zero unsafe \`any\` casts or dynamic evaluation.
- [ ] All query parameters validated before persistence.
`;

/**
 * Test-only skill fixtures (not shipped or installed by default).
 */
const TEST_SKILL_FIXTURES: ReadonlyArray<{
  slug: string;
  label: string;
  markdown: string;
}> = [
  {
    slug: 'strict-typescript-engineering',
    label: 'Strict TypeScript Engineering',
    markdown: `---
name: strict-typescript-engineering
description: >-
  Enforces strict TypeScript domain modeling, zero implicit any types, explicit
  input validation, parameterized queries, and paired unit tests.
allowed-tools: [read, write, compile, test]
globs: ["**/*.ts", "**/*.tsx"]
tags: [typescript, engineering, api, backend, architecture, validation]
---

# Strict TypeScript Engineering Skill

## Core Directives
- NEVER use \`any\` or \`as any\` type casts in TypeScript modules.
- NEVER use \`eval()\` or \`new Function()\` on untrusted input.
- NEVER use \`var\` declarations; always use \`const\` or \`let\`.
- NEVER hardcode API keys, tokens, or secrets in client or source code.
- MUST validate all public function parameters at runtime and throw typed errors on invalid state.
- MUST emit deterministic unit tests alongside every domain module.

## Verification Checklist
- [ ] All interfaces have explicit readonly or strict primitive/union types.
- [ ] Zero \`console.log\` debug leftovers in production exports.
`,
  },
  {
    slug: 'secure-sql-api-adapter',
    label: 'Secure SQL & API Adapter',
    markdown: `---
name: secure-sql-api-adapter
description: >-
  Guides safe backend REST/SQL endpoints, parameterized database queries,
  schema constraints, and strict server-side authorization checks.
allowed-tools: [sql, api, auth, audit]
globs: ["**/*.sql", "**/api/**", "**/server.ts"]
tags: [sql, database, postgres, api, rest, webhook, security, auth]
---

# Secure SQL & API Adapter Skill

## Security & Data Rules
- NEVER use string interpolation in SQL queries; always use parameterized placeholders.
- NEVER expose raw stack traces or private tokens in API responses.
- MUST enforce explicit CHECK constraints, PRIMARY KEYs, and NOT NULL invariants on SQL schemas.
- MUST return structured JSON envelopes with validation status and SHA-256 audit hashes.

## Verification Checklist
- [ ] Parameterized queries and typed DTOs verified.
- [ ] All error paths halt cleanly with structured status codes.
`,
  },
  {
    slug: 'accessible-ui-components',
    label: 'Accessible UI Design (Anti-Slop)',
    markdown: `---
name: accessible-ui-components
description: >-
  Enforces semantic HTML buttons/inputs, WCAG contrast, keyboard focus rings,
  clean whitespace over nested pill clutter, and zero blocking browser alerts.
allowed-tools: [ui, react, tailwind, playwright]
globs: ["**/*.tsx", "**/*.jsx", "**/*.css"]
tags: [ui, design, frontend, react, component, dashboard, layout, tailwind]
---

# Accessible UI Design Skill

## UI & Accessibility Contract
- NEVER use \`window.alert\`, \`window.confirm\`, or \`window.open\` inside React UI components.
- NEVER use \`dangerouslySetInnerHTML\` on user-controlled text.
- MUST use native semantic controls (\`<button>\`, \`<input>\`, \`<label>\`) instead of clickable \`<div>\` nodes.
- MUST provide \`aria-label\` on icon-only controls and \`focus-visible\` focus rings.

## Verification Checklist
- [ ] Keyboard navigation and accessible roles present on every control.
- [ ] Zero raw HTML injection or blocking popups.
`,
  },
];


test('SMD-01: parseMarkdownSkill ingests modern Agent SKILL.md and Cursor .mdc YAML frontmatter, directives, checklists, and Arabic roots', async () => {
  const mdcSkill = await parseMarkdownSkill(SAMPLE_CURSOR_MDC, {
    corpus: DEFAULT_LEXICON,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    sourceKind: 'USER_MD',
  });

  assert.equal(mdcSkill.format, 'CURSOR_MDC');
  assert.ok(mdcSkill.description.includes('strict REST API validation'));
  assert.deepEqual(mdcSkill.frontmatter.globs, ['**/api/**/*.ts', '**/*.ts']);
  assert.ok(mdcSkill.frontmatter.tags.includes('security'));
  assert.equal(mdcSkill.frontmatter.metadata.author, 'engineering-platform');
  assert.equal(mdcSkill.workflowSteps.length, 2);
  assert.equal(mdcSkill.checklistItems.length, 2);
  assert.ok(mdcSkill.directives.some((d) => d.polarity === 'NEVER' && /eval/i.test(d.text)));
  assert.ok(mdcSkill.directives.some((d) => d.polarity === 'MUST' && /structured json/i.test(d.text)));
  assert.ok(mdcSkill.activeRoots.length >= 1);
  assert.equal(mdcSkill.sha256.length, 64);

  const starterSkills = await Promise.all(
    TEST_SKILL_FIXTURES.map((s) =>
      parseMarkdownSkill(s.markdown, {
        corpus: DEFAULT_LEXICON,
        ontology: DEFAULT_ARABIC_ONTOLOGY,
        sourceKind: 'USER_MD',
      })
    )
  );
  assert.equal(starterSkills.length, 3);
  assert.equal(starterSkills[0].format, 'AGENT_SKILL_MD');
  assert.ok(starterSkills[0].frontmatter.allowedTools.includes('compile'));
  assert.ok(starterSkills.every((sk) => sk.directives.length >= 3 && sk.sha256.length === 64));
});

test('SMD-02: matchRelevantSkills and auditCodeAgainstSkills enforce directives and flag unsafe code violations', async () => {
  const installed = await Promise.all(
    TEST_SKILL_FIXTURES.map((s) =>
      parseMarkdownSkill(s.markdown, {
        corpus: DEFAULT_LEXICON,
        ontology: DEFAULT_ARABIC_ONTOLOGY,
        sourceKind: 'USER_MD',
      })
    )
  );

  const apiMatches = matchRelevantSkills(
    'typescript rest api handler with sql storage',
    installed,
    'src/api/invoices.ts'
  );
  assert.ok(apiMatches.some((m) => m.skill.slug === 'strict-typescript-engineering'));
  assert.ok(apiMatches.some((m) => m.skill.slug === 'secure-sql-api-adapter'));

  const badCode = [
    'const apiKey = "sk-live-secret-1234567890abcd";',
    'export function runQuery(payload: any) {',
    '  const out = eval(payload.expr);',
    '  return `SELECT * FROM users WHERE id = ${payload.id}` + out;',
    '}',
  ].join('\n');

  const badAudit = await auditCodeAgainstSkills(badCode, installed, 'src/api/invoices.ts');
  assert.equal(badAudit.status, 'VIOLATIONS_FOUND');
  assert.ok(badAudit.violations.length >= 3, `Expected >=3 violations, got ${badAudit.violations.length}`);
  assert.ok(badAudit.violations.some((v) => /any/i.test(v.detail)));
  assert.ok(badAudit.violations.some((v) => /eval/i.test(v.detail)));
  assert.ok(badAudit.violations.some((v) => /secret|api/i.test(v.detail)));

  const cleanCode = [
    'export interface InvoiceRequest { readonly amount: number; }',
    'export function handleInvoice(req: InvoiceRequest): { status: string } {',
    '  if (req.amount < 0) { throw new Error("HALT_NEGATIVE_AMOUNT"); }',
    '  return { status: "VERIFIED" };',
    '}',
  ].join('\n');

  const cleanAudit = await auditCodeAgainstSkills(cleanCode, installed, 'src/api/invoices.ts');
  assert.equal(cleanAudit.status, 'PASSED');
  assert.equal(cleanAudit.violations.length, 0);
});

test('SMD-03: Upgraded coding adapter generates skill-compliant TS REST API, React UI TSX, Python, and SQL artifacts', async () => {
  const installed = await Promise.all(
    TEST_SKILL_FIXTURES.map((s) =>
      parseMarkdownSkill(s.markdown, {
        corpus: DEFAULT_LEXICON,
        ontology: DEFAULT_ARABIC_ONTOLOGY,
        sourceKind: 'USER_MD',
      })
    )
  );

  // 1. TypeScript REST API handler via natural prompt
  const apiSpec = parseAgenticOrCodeRequest('write a typescript rest api endpoint for contract audit');
  assert.ok(apiSpec);
  assert.equal(apiSpec.kind, 'TOPIC_CODE');
  assert.equal(apiSpec.codeLanguage, 'typescript');

  const apiRes = await executeAgenticOrCodeSynthesis({
    spec: apiSpec,
    corpus: DEFAULT_LEXICON,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    rules: DEFAULT_HORN_RULES,
    facts: [],
    installedSkills: installed,
  });
  assert.ok(apiRes.codePreview?.includes('handle'));
  assert.ok(apiRes.codePreview?.includes('RequestDTO'));
  assert.ok(apiRes.appliedSkillSlugs && apiRes.appliedSkillSlugs.length >= 1);
  assert.equal(apiRes.skillComplianceAudit?.status, 'PASSED');

  // 2. React UI component
  const uiSpec = parseAgenticOrCodeRequest('/compile ts react component for invoice review');
  assert.ok(uiSpec);
  const uiRes = await executeAgenticOrCodeSynthesis({
    spec: uiSpec,
    corpus: DEFAULT_LEXICON,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    rules: DEFAULT_HORN_RULES,
    facts: [],
    installedSkills: installed,
  });
  assert.ok(uiRes.codePreview?.includes('role="alert"'));
  assert.ok(uiRes.codePreview?.includes('aria-label="Submit'));
  assert.equal(uiRes.skillComplianceAudit?.status, 'PASSED');

  // 3. SQL schema & parameterized query via codeSynthesizer + installedSkills
  const sqlArtifact = await synthesizeCodeArtifact(
    'sql',
    [],
    DEFAULT_HORN_RULES,
    DEFAULT_LEXICON,
    null,
    installed
  );
  assert.ok(sqlArtifact.code.includes('Applied Markdown Skills'));
  assert.equal(sqlArtifact.skillComplianceAudit?.status, 'PASSED');

  // 4. Modern Agent Skill generation (/skill)
  const genSkillSpec = parseAgenticOrCodeRequest('/skill security auditing');
  assert.ok(genSkillSpec && genSkillSpec.kind === 'SKILL_SPEC');
  const genSkillRes = await executeAgenticOrCodeSynthesis({
    spec: genSkillSpec,
    corpus: DEFAULT_LEXICON,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    rules: DEFAULT_HORN_RULES,
    facts: [],
    installedSkills: installed,
  });
  const mdText = genSkillRes.structuredArtifact?.contentText ?? '';
  assert.ok(mdText.includes('allowed-tools:'));
  assert.ok(mdText.includes('metadata:'));
  assert.ok(mdText.includes('- [ ]'));
});

test('SMD-04: verifyCodeSnippet surfaces installed .md skill violations alongside Arabic KB checks', async () => {
  const mdcSkill = await parseMarkdownSkill(SAMPLE_CURSOR_MDC, {
    corpus: DEFAULT_LEXICON,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    sourceKind: 'USER_MD',
  });
  const facts: VerifiedFact[] = [];
  const res = await verifyCodeSnippet(
    'class Student extends Human {}\nconst danger: any = eval("1+1");',
    facts,
    DEFAULT_HORN_RULES,
    DEFAULT_LEXICON,
    [mdcSkill]
  );

  assert.equal(res.overallStatus, 'CONFLICT_HALT');
  assert.ok(res.checks.some((c) => c.kind === 'IS_A_CLASS' && c.status === 'VERIFIED'));
  assert.ok(res.checks.some((c) => c.kind === 'SKILL_GUARD' && c.status === 'CONFLICT_HALT'));
  assert.equal(res.skillComplianceAudit?.status, 'VIOLATIONS_FOUND');
});

test('SMD-05: End-to-end dialogue flow installs pasted SKILL.md, lists /skills, compiles code, audits violations, and trains /loop develop', async () => {
  const cache = new ProofCache();
  let state = createInitialDiscourseState();
  const onCommitVerifiedRun = () => ({
    committedFact: undefined,
    updatedFacts: [] as VerifiedFact[],
    contradiction: false,
  });

  assert.equal(parseSkillRegistryCommand('/skills')?.kind, 'LIST');
  assert.equal(parseSkillRegistryCommand('/skill enable strict-typescript-engineering')?.kind, 'ENABLE');
  assert.equal(parseSkillRegistryCommand('/skill contract engineering'), null);

  // 1. Direct paste of modern SKILL.md in chat
  const installTurn = await processDialogueTurn({
    userInput: SAMPLE_CURSOR_MDC,
    state,
    corpus: DEFAULT_LEXICON,
    proofCache: cache,
    facts: [],
    rules: DEFAULT_HORN_RULES,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    onCommitVerifiedRun,
  });
  state = installTurn.nextState;
  assert.equal(installTurn.assistantMessage.status, 'VERIFIED');
  assert.equal(state.installedSkills?.length, 1);

  // 2. /skills lists installed skill
  const listTurn = await processDialogueTurn({
    userInput: '/skills',
    state,
    corpus: DEFAULT_LEXICON,
    proofCache: cache,
    facts: [],
    rules: DEFAULT_HORN_RULES,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    onCommitVerifiedRun,
  });
  state = listTurn.nextState;
  assert.ok(listTurn.assistantMessage.text.includes('1/1 enabled'));

  // 3. /compile ts rest api applies installed skill and passes audit
  const compileTurn = await processDialogueTurn({
    userInput: '/compile ts rest api for invoice verification',
    state,
    corpus: DEFAULT_LEXICON,
    proofCache: cache,
    facts: [],
    rules: DEFAULT_HORN_RULES,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    onCommitVerifiedRun,
  });
  state = compileTurn.nextState;
  assert.equal(compileTurn.assistantMessage.status, 'VERIFIED');
  assert.ok(compileTurn.assistantMessage.codePreview?.includes('handle'));

  // 4. /audit-code halts on violating code snippet
  const auditBadTurn = await processDialogueTurn({
    userInput: '/audit-code const bad: any = eval(req.body);',
    state,
    corpus: DEFAULT_LEXICON,
    proofCache: cache,
    facts: [],
    rules: DEFAULT_HORN_RULES,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    onCommitVerifiedRun,
  });
  assert.equal(auditBadTurn.assistantMessage.status, 'HALTED');
  assert.ok(auditBadTurn.assistantMessage.text.includes('HALTED'));

  // 5. Skill training sentences feed cleanly into /loop develop curriculum
  const trainingSentences = extractSkillTrainingSentences(
    state.installedSkills ?? [],
    DEFAULT_ARABIC_ONTOLOGY
  );
  assert.ok(trainingSentences.length >= 2);

  const model = new RootGraphNeuralTransformer(DEFAULT_ROOT_GRAPH_CONFIG, 42);
  const loopRes = await runSelfDevelopmentLoop({
    model,
    corpus: DEFAULT_LEXICON,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    facts: [],
    rules: [...DEFAULT_HORN_RULES],
    seedStore: createInitialSeedKnowledgeStore(),
    cycles: 2,
    focusTopic: 'backend api security',
    installedSkills: state.installedSkills,
  });
  assert.equal(loopRes.trace.cyclesCompleted, 2);
  assert.ok(loopRes.trace.finalLoss <= loopRes.trace.initialLoss);
});

const REAL_DESIGN_SKILL_MD = `---
name: "frontend-design"
description: >
  Universal design constitution and domain-specific architectural guidelines
  for building distinctive, production-grade frontend web applications. Use when
  building or restyling websites, landing pages, SaaS dashboards, e-commerce stores,
  or developer consoles. Enforces anti-AI slop rules, zero-pill discipline,
  typographic hierarchy, and dual-theme safety.
---

# Universal Frontend Design Constitution

## 1. Domain-Native Aesthetics & Anti-Slop Bans

### A. Zero-Pill & Metadata Discipline
-   **No Static Pill Enclosures**: Never wrap metadata (categories, tags, dates,
    statuses, scores) in rounded pill boxes, bordered chips, or colored capsules.
    Render metadata as clean, unboxed text with subtle separators.

\`\`\`tsx
// ❌ DON'T: Static metadata wrapped in pill boxes / bordered chips
<div className="flex items-center gap-2">
  <span className="bg-slate-100 border border-slate-200 rounded-full px-2 py-0.5 text-xs">Robotics</span>
</div>
\`\`\`

### B. Eradicating Mechanical Pseudo-Technical Clutter
-   **No Code-Comment Headers**: Prohibit prefixing section headers or card
    titles with comment syntax (\`//\`, \`>_ \`, \`#\`) or snake-case IDs.

### C. Component Architecture & Spatial Presence
-   **No Thick Left Accent Borders**: Prohibit placing thick left accent bars
    (\`border-l-4\`, \`border-l-2\`, or colored vertical accent stripes) on cards,
    callouts, hero boxes, or blockquotes.

### D. Typographic Hierarchy, Font Selection & Tabular Discipline
-   **Font Selection & Anti-Defaulting Rule**: Never use \`Inter\`, \`Geist\`,
    \`Space Grotesk\`, or \`Roboto\` as lazy default fonts.

### E. Visual Restraint & Icon Decoupling
-   **No Decorative Status or Pulsing Dots**: Absolutely prohibit placing
    decorative colored or pulsing dots (\`bg-emerald-500 rounded-full
    animate-pulse\`, \`w-2 h-2 rounded-full bg-green-500\`) next to headings.

### F. Dual-Theme Architecture
2.  **No Brittle \`!important\` Inversion Hacks**: NEVER invert an existing
    single-theme app via global CSS overrides using \`!important\`.

## 3. High-Fidelity Image Asset Generation
-   **NEVER** use unverified external image hosts (\`images.unsplash.com\`,
    \`picsum.photos\`, \`placeholder.com\`, \`via.placeholder.com\`).
-   Always specify \`referrerPolicy="no-referrer"\` and descriptive \`alt\` text on
    \`<img>\` tags.

| Category Set | Reference |
| :----------- | :-------- |
| **SaaS**     | references/3_saas_dashboard.md |

## 5. Pre-Flight Verification Checklist
- [ ] Zero \`animate-pulse\` decorative dots or \`border-l-4\` accent borders.
- [ ] Every \`<img>\` specifies \`referrerPolicy="no-referrer"\` and valid assets.
`;

test('SMD-06: Real-world design SKILL.md (frontend-design) parses cleanly and audits real React/TS project code', async () => {
  const designSkill = await parseMarkdownSkill(REAL_DESIGN_SKILL_MD, {
    corpus: DEFAULT_LEXICON,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    sourceKind: 'USER_MD',
  });

  assert.equal(designSkill.slug, 'frontend-design');
  assert.equal(designSkill.format, 'AGENT_SKILL_MD');
  assert.ok(designSkill.description.includes('Universal design constitution'));
  assert.ok(designSkill.directives.length >= 8, `Expected >=8 directives from frontend-design SKILL.md, got ${designSkill.directives.length}`);
  assert.ok(designSkill.codeSnippets.some((s) => s.purpose === 'antipattern'));

  const guardedCount = designSkill.directives.filter((d) => Boolean(d.antiPatternReSource)).length;
  assert.ok(guardedCount >= 6, `Expected >=6 executable anti-pattern guards, got ${guardedCount}`);

  // 1. Audit clean real app components & engine source files against real design SKILL.md
  const realFiles = [
    path.resolve('src/components/MinimalHeader.tsx'),
    path.resolve('src/components/MinimalChatView.tsx'),
  ];
  for (const filePath of realFiles) {
    const src = fs.readFileSync(filePath, 'utf8');
    const cleanAudit = await auditCodeAgainstSkills(src, [designSkill], filePath);
    assert.equal(
      cleanAudit.status,
      'PASSED',
      `Expected ${path.basename(filePath)} to pass frontend-design SKILL.md audit, got violations: ${JSON.stringify(cleanAudit.violations)}`
    );
  }

  // 2. Audit real-world React/CSS anti-slop code (including patterns directly forbidden in frontend-design/SKILL.md)
  const sloppyRealComponent = [
    `<header className="flex items-center justify-between px-6 py-4">`,
    `  <span className="bg-emerald-50 border border-slate-200 rounded-full px-2 py-0.5 text-xs">Active</span>`,
    `  <div className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />`,
    `  <h3 className="font-mono">// 01_CORE_PIPELINE</h3>`,
    `</header>`,
    `<div className="border-l-4 border-emerald-500 p-4 font-['Inter']">`,
    `  <img src="https://images.unsplash.com/photo-12345" />`,
    `</div>`,
    `const overrideCss = ".card { background: #fff !important; }";`,
  ].join('\n');

  const dirtyAudit = await auditCodeAgainstSkills(sloppyRealComponent, [designSkill], 'src/components/BrokenCard.tsx');
  assert.equal(dirtyAudit.status, 'VIOLATIONS_FOUND');
  assert.ok(
    dirtyAudit.violations.length >= 6,
    `Expected >=6 design violations on sloppy TSX snippet, got ${dirtyAudit.violations.length}: ${dirtyAudit.violations.map((v) => v.detail).join(' | ')}`
  );
  assert.ok(dirtyAudit.violations.some((v) => /pill|rounded-full/i.test(v.ruleText)));
  assert.ok(dirtyAudit.violations.some((v) => /pulsing|dots|animate-pulse/i.test(v.ruleText)));
  assert.ok(dirtyAudit.violations.some((v) => /left accent|border-l/i.test(v.ruleText)));
  assert.ok(dirtyAudit.violations.some((v) => /unsplash|external image/i.test(v.ruleText)));
  assert.ok(dirtyAudit.violations.some((v) => /comment header|comment syntax/i.test(v.ruleText)));
  assert.ok(dirtyAudit.violations.some((v) => /!important/i.test(v.ruleText)));
});

test('SMD-07: Dialogue flow ingests real multi-line design SKILL.md, guides React UI synthesis cleanly, and halts /audit-code on design violations', async () => {
  const strictStarter = await parseMarkdownSkill(TEST_SKILL_FIXTURES[0].markdown, {
    corpus: DEFAULT_LEXICON,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    sourceKind: 'USER_MD',
  });

  const cache = new ProofCache();
  let state = createInitialDiscourseState();
  state = { ...state, installedSkills: [strictStarter] };
  const onCommitVerifiedRun = () => ({
    committedFact: undefined,
    updatedFacts: [] as VerifiedFact[],
    contradiction: false,
  });

  // 1. Paste entire real frontend-design SKILL.md directly into dialogue
  const installTurn = await processDialogueTurn({
    userInput: REAL_DESIGN_SKILL_MD,
    state,
    corpus: DEFAULT_LEXICON,
    proofCache: cache,
    facts: [],
    rules: DEFAULT_HORN_RULES,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    onCommitVerifiedRun,
  });
  state = installTurn.nextState;
  assert.equal(installTurn.assistantMessage.status, 'VERIFIED');
  assert.ok(state.installedSkills?.some((s) => s.slug === 'frontend-design'));

  // 2. Ask to synthesize a React UI component — frontend-design must match and synthesized code must pass audit
  const uiTurn = await processDialogueTurn({
    userInput: '/compile ts react component for design dashboard card',
    state,
    corpus: DEFAULT_LEXICON,
    proofCache: cache,
    facts: [],
    rules: DEFAULT_HORN_RULES,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    onCommitVerifiedRun,
  });
  state = uiTurn.nextState;
  assert.equal(uiTurn.assistantMessage.status, 'VERIFIED');
  assert.ok(uiTurn.assistantMessage.text.includes('frontend-design'));
  assert.ok(uiTurn.assistantMessage.text.includes('PASSED'));

  // 3. Audit real sloppy TSX + unsafe TS via /audit-code command
  const auditTurn = await processDialogueTurn({
    userInput: [
      '/audit-code ```tsx',
      'const cfg: any = eval("1");',
      '<div className="border-l-4 p-4">',
      '  <span className="bg-slate-100 rounded-full px-2 py-0.5">Tag</span>',
      '  <img src="https://images.unsplash.com/photo-1" />',
      '</div>',
      '```',
    ].join('\n'),
    state,
    corpus: DEFAULT_LEXICON,
    proofCache: cache,
    facts: [],
    rules: DEFAULT_HORN_RULES,
    ontology: DEFAULT_ARABIC_ONTOLOGY,
    onCommitVerifiedRun,
  });
  assert.equal(auditTurn.assistantMessage.status, 'HALTED');
  assert.ok(auditTurn.assistantMessage.text.includes('frontend-design'));
  assert.ok(auditTurn.assistantMessage.text.includes('strict-typescript-engineering'));
});

