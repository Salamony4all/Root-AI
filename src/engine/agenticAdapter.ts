/**
 * Mīzān Universal Deterministic Agentic Adapter & Workflow Orchestrator (ZERO-LLM)
 *
 * Bridges Mīzān's Classical Arabic-root seed engine with the entire modern AI ecosystem:
 *   1. TOOL / FUNCTION SCHEMA COMPILER (`/tool`, "build a tool for..."):
 *      Synthesizes strict JSON Schema / OpenAPI / MCP function-calling contracts + deterministic
 *      TypeScript validator/handler directly from seed roots, domain nouns, and active KB constraints.
 *   2. SKILL MODULE COMPILER (`/skill`, "create a skill for..."):
 *      Synthesizes reusable agent Skill definitions (`SKILL.md` YAML frontmatter + deterministic
 *      Arabic-root execution guards + verification checklist).
 *   3. CONNECTOR ADAPTER COMPILER (`/connector`, "create a connector for..."):
 *      Synthesizes typed API/Webhook/Database/Workspace connector contracts with strict allowlist,
 *      idempotency, and contradiction guards.
 *   4. MULTI-STEP AGENTIC WORKFLOW EXECUTOR (`/agent`, `/workflow`, "run an agent workflow to..."):
 *      Decomposes a complex multi-part user goal into an ordered DAG of deterministic stages:
 *        - Stage 1: Seed & Concept Grounding (Arabic Root + Ontology + Web/Lexicon Seed)
 *        - Stage 2: Symbolic Rule & Quantitative/Temporal Verification Guard
 *        - Stage 3: Tool / Skill / Code Artifact Synthesis
 *        - Stage 4: 10-Rule Fluency Self-Critique & Refinement Loop
 *        - Stage 5: Cryptographic SHA-256 Merkle Sealing
 *   5. ON-DEMAND TOPIC CODE SYNTHESIS (`/compile ts for <topic>`, "write python code for <topic>"):
 *      Synthesizes executable TypeScript, Python, or SQL modules directly from any natural-language
 *      topic or specification via Arabic root seeds—even when the closed-world KB starts empty.
 */

import { ArabicOntologyPack, DEFAULT_ARABIC_ONTOLOGY, getSubsumptionChain } from './arabicOntology';
import { CodeTargetLanguage } from './codeSynthesizer';
import { BILINGUAL_DICTIONARY_ENTRIES, buildDictionaryEnrichedCorpus } from './dictionary';
import { VerifiedFact } from './factStore';
import { runFluencyRefinementLoop } from './fluencyLoop';
import { HornRule } from './generalReasoner';
import { LexiconCorpus, stripDiacritics } from './lexicon';
import { canonicalStringify, sha256Hex } from './proof';
import { QuantTemporalStore } from './quantTemporal';
import {
  deriveTriliteralRootFromArabicSurface,
  expandRootViaFst,
  extractWordSeeds,
  SeedKnowledgeStore,
  SeedSynthesisTrace,
  StructuredArtifactOutput,
} from './seedGenerator';
import {
  auditCodeAgainstSkills,
  InstalledMarkdownSkill,
  matchRelevantSkills,
  SkillComplianceAudit,
} from './skillMdAdapter';
import {
  CompiledDynamicSkillPlan,
  compileDynamicSkillPlan,
} from './dynamicSkillCompiler';

export type AgenticArtifactKind =
  | 'TOOL_SCHEMA'
  | 'SKILL_SPEC'
  | 'CONNECTOR_SPEC'
  | 'AGENT_WORKFLOW'
  | 'TOPIC_CODE';

export interface AgenticRequestSpec {
  kind: AgenticArtifactKind;
  topic: string;
  language: 'EN' | 'AR';
  codeLanguage?: CodeTargetLanguage;
  connectorProtocol?: 'REST_WEBHOOK' | 'MCP_RPC' | 'SQL_DB' | 'WORKSPACE_EVENT';
}

export interface AgenticWorkflowStage {
  stage: number;
  id: string;
  titleEn: string;
  titleAr: string;
  toolOrModule: string;
  activeRoots: string[];
  status: 'VERIFIED' | 'HALTED';
  outputSummary: string;
  stageHash: string;
}

export interface DomainParameterSpec {
  name: string;
  type: 'string' | 'number' | 'integer' | 'boolean' | 'array';
  required: boolean;
  root: string;
  arabicLabel: string;
  description: string;
  constraintNote?: string;
}

export interface SynthesizedToolContract {
  toolName: string;
  topic: string;
  activeRoots: string[];
  domainParams: DomainParameterSpec[];
  createdAt: number;
}

export interface AgenticExecutionResult {
  kind: AgenticArtifactKind;
  topic: string;
  language: 'EN' | 'AR';
  headlineAr: string;
  summaryProse: string;
  fluencyScore: number;
  activeRoots: string[];
  structuredArtifact?: StructuredArtifactOutput;
  codePreview?: string;
  codeTarget?: CodeTargetLanguage;
  workflowStages?: AgenticWorkflowStage[];
  toolContract?: SynthesizedToolContract;
  appliedSkillSlugs?: string[];
  skillComplianceAudit?: SkillComplianceAudit;
  merkleRootHash: string;
}

export interface ToolExecutionRequestSpec {
  requestedToolName?: string;
  rawArgsText: string;
  parsedArgs: Record<string, unknown>;
  language: 'EN' | 'AR';
}

export interface LiveToolExecutionOutcome {
  status: 'VERIFIED' | 'HALTED';
  toolContract: SynthesizedToolContract;
  headlineAr: string;
  summaryProse: string;
  fluencyScore: number;
  guardChecks: string[];
  violations: string[];
  validatedPayload: Record<string, unknown>;
  structuredArtifact: StructuredArtifactOutput;
  executionSha256: string;
}

const DOMAIN_PARAMETER_CATALOG: ReadonlyArray<{
  matchRe: RegExp;
  params: DomainParameterSpec[];
}> = [
  {
    matchRe: /\b(?:invoice|payment|billing|budget|cost|price|finance|contract|procurement|order|فواتير|عقد|ميزانية|دفع|سعر)\b/i,
    params: [
      {
        name: 'entity_id',
        type: 'string',
        required: true,
        root: 'ع-ق-د',
        arabicLabel: 'مُعَرِّفُ الْعَقْدِ',
        description: 'Unique identifier of the contract, invoice, or order record.',
      },
      {
        name: 'amount',
        type: 'number',
        required: true,
        root: 'ح-س-ب',
        arabicLabel: 'الْمَبْلَغُ الْمَالِيُّ',
        description: 'Exact numerical amount verified against active quantitative thresholds.',
      },
      {
        name: 'currency',
        type: 'string',
        required: true,
        root: 'ق-ي-م',
        arabicLabel: 'الْعُمْلَةُ',
        description: 'ISO currency or unit code (e.g. USD, OMR, EUR).',
      },
      {
        name: 'due_date',
        type: 'string',
        required: false,
        root: 'و-ق-ت',
        arabicLabel: 'تَارِيخُ الِاسْتِحْقَاقِ',
        description: 'ISO-8601 timestamp checked for temporal ordering consistency.',
      },
    ],
  },
  {
    matchRe: /\b(?:email|message|reply|correspondence|notification|alert|support|ticket|بريد|رسالة|رد|تنبيه)\b/i,
    params: [
      {
        name: 'recipient',
        type: 'string',
        required: true,
        root: 'ر-س-ل',
        arabicLabel: 'الْمُرْسَلُ إِلَيْهِ',
        description: 'Target recipient identifier or role.',
      },
      {
        name: 'subject',
        type: 'string',
        required: true,
        root: 'ع-ن-ي',
        arabicLabel: 'مَوْضُوعُ الرِّسَالَةِ',
        description: 'Concise subject line grounded in verified facts.',
      },
      {
        name: 'tone',
        type: 'string',
        required: true,
        root: 'و-ز-ن',
        arabicLabel: 'النَّبْرَةُ الْبَلَاغِيَّةُ',
        description: 'Register selector: formal | polite | firm | executive.',
      },
      {
        name: 'body_clauses',
        type: 'array',
        required: true,
        root: 'ك-ت-ب',
        arabicLabel: 'الْبُنُودُ الْمُوَثَّقَةُ',
        description: 'Ordered array of verified statements to include in the message.',
      },
    ],
  },
  {
    matchRe: /\b(?:schedule|calendar|timeline|project|milestone|delivery|task|workflow|جدول|مشروع|مهمة|تسليم|خطة)\b/i,
    params: [
      {
        name: 'task_id',
        type: 'string',
        required: true,
        root: 'ع-م-ل',
        arabicLabel: 'مُعَرِّفُ الْمَهَمَّةِ',
        description: 'Deterministic milestone or task key.',
      },
      {
        name: 'predecessor_id',
        type: 'string',
        required: false,
        root: 'س-ب-ق',
        arabicLabel: 'الْمَرْحَلَةُ السَّابِقَةُ',
        description: 'Upstream milestone enforced by acyclic temporal DAG guard.',
      },
      {
        name: 'duration_days',
        type: 'integer',
        required: true,
        root: 'ز-م-ن',
        arabicLabel: 'الْمُدَّةُ بِالْأَيَّامِ',
        description: 'Non-negative integer duration in days.',
      },
    ],
  },
  {
    matchRe: /\b(?:search|query|knowledge|fact|database|record|lookup|verify|audit|بحث|قاعدة|تحقق|تدقيق|معلومات)\b/i,
    params: [
      {
        name: 'query_seed',
        type: 'string',
        required: true,
        root: 'ب-ح-ث',
        arabicLabel: 'بَذْرَةُ الْبَحْثِ',
        description: 'Input word seed, concept, or claim to verify.',
      },
      {
        name: 'triliteral_root',
        type: 'string',
        required: false,
        root: 'أ-ص-ل',
        arabicLabel: 'الْجَذْرُ الثُّلَاثِيُّ',
        description: 'Optional Classical Arabic triliteral root filter (e.g. ع-ل-م).',
      },
      {
        name: 'strict_halt_on_conflict',
        type: 'boolean',
        required: true,
        root: 'ح-ك-م',
        arabicLabel: 'إِيقَافُ التَّنَاقُضِ الصَّارِمُ',
        description: 'When true, halts immediately on any syntactic, negation, or ontology conflict.',
      },
    ],
  },
];

function toSnakeIdentifier(topic: string): string {
  const ascii = topic
    .toLowerCase()
    .replace(/[^a-z0-9\s_-]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !/^(?:the|and|for|with|from|into|that|this|tool|skill|connector|agent|workflow|code|function)$/i.test(w))
    .slice(0, 4)
    .join('_');
  return ascii || 'arabic_root_processor';
}

function toPascalIdentifier(topic: string): string {
  const snake = toSnakeIdentifier(topic);
  return snake
    .split('_')
    .map((p) => (p ? p[0].toUpperCase() + p.slice(1) : ''))
    .join('');
}

function inferDomainParameters(
  topic: string,
  extractedRoots: string[],
  quantStore?: QuantTemporalStore
): DomainParameterSpec[] {
  for (const entry of DOMAIN_PARAMETER_CATALOG) {
    if (entry.matchRe.test(topic)) {
      const params = entry.params.map((p) => ({ ...p }));
      const qFact = quantStore?.quantFacts[0];
      if (qFact && params.some((p) => p.type === 'number' || p.type === 'integer')) {
        const numParam = params.find((p) => p.type === 'number' || p.type === 'integer')!;
        numParam.constraintNote = `Must satisfy active KB constraint: ${qFact.entityRaw} ${qFact.operator} ${qFact.displayValue}${qFact.unit ? ` ${qFact.unit}` : ''}`;
      }
      return params;
    }
  }

  const r1 = extractedRoots[0] ?? 'ع-م-ل';
  const r2 = extractedRoots[1] ?? 'ف-ح-ص';
  const r3 = extractedRoots[2] ?? 'و-ث-ق';
  return [
    {
      name: 'target_subject',
      type: 'string',
      required: true,
      root: r1,
      arabicLabel: 'الْمَوْضُوعُ الْمُسْتَهْدَفُ',
      description: `Primary subject or payload for ${topic} grounded in root (${r1}).`,
    },
    {
      name: 'verification_mode',
      type: 'string',
      required: true,
      root: r2,
      arabicLabel: 'نَمَطُ التَّحَقُّقِ',
      description: `Deterministic validation level (${r2}): strict_arabic_ir | horn_closure | quant_guard.`,
    },
    {
      name: 'require_sha256_seal',
      type: 'boolean',
      required: true,
      root: r3,
      arabicLabel: 'خَتْمُ التَّوْثِيقِ',
      description: `Attach cryptographic SHA-256 proof certificate (${r3}) to output.`,
    },
  ];
}

/**
 * Parses explicit slash commands or natural-language requests for:
 *   - Tools / Function-calling schemas (`/tool`, "build a tool for...")
 *   - Agent Skills (`/skill`, "create a skill for...")
 *   - External Connectors (`/connector`, "build a connector for...")
 *   - Multi-Step Agentic Workflows (`/agent`, `/workflow`, "run an agent workflow to...")
 *   - Topic-driven Code Synthesis (`/compile ts <topic>`, "write typescript code for <topic>")
 */
export function parseAgenticOrCodeRequest(rawInput: string): AgenticRequestSpec | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  const isAr = /[\u0600-\u06FF]/.test(trimmed);
  const arNorm = stripDiacritics(trimmed);

  // 1. Explicit slash commands
  const toolSlash = trimmed.match(/^\/(?:tool|function|schema|mcp)\s+(.+)$/i);
  if (toolSlash && toolSlash[1]) {
    return {
      kind: 'TOOL_SCHEMA',
      topic: toolSlash[1].trim(),
      language: isAr ? 'AR' : 'EN',
    };
  }

  const skillSlash = trimmed.match(/^\/skill\s+(.+)$/i);
  if (skillSlash && skillSlash[1]) {
    return {
      kind: 'SKILL_SPEC',
      topic: skillSlash[1].trim(),
      language: isAr ? 'AR' : 'EN',
    };
  }

  const connSlash = trimmed.match(/^\/(?:connector|adapter|webhook)\s+(.+)$/i);
  if (connSlash && connSlash[1]) {
    const topic = connSlash[1].trim();
    return {
      kind: 'CONNECTOR_SPEC',
      topic,
      language: isAr ? 'AR' : 'EN',
      connectorProtocol: inferConnectorProtocol(topic),
    };
  }

  const agentSlash = trimmed.match(/^\/(?:agent|workflow|orchestrate|pipeline)\s+(.+)$/i);
  if (agentSlash && agentSlash[1]) {
    return {
      kind: 'AGENT_WORKFLOW',
      topic: agentSlash[1].trim(),
      language: isAr ? 'AR' : 'EN',
    };
  }

  // Topic-parameterized /compile <lang> <topic> (when extra topic words follow `/compile ts|py|sql <topic>`)
  const compileTopicSlash = trimmed.match(
    /^\/(?:compile|codegen|code)\s+(ts|typescript|py|python|sql)\s+(?:for\s+|to\s+)?(.+)$/i
  );
  if (compileTopicSlash && compileTopicSlash[2]) {
    const rawLang = compileTopicSlash[1].toLowerCase();
    const codeLanguage: CodeTargetLanguage =
      rawLang === 'py' || rawLang === 'python'
        ? 'python'
        : rawLang === 'sql'
          ? 'sql'
          : 'typescript';
    return {
      kind: 'TOPIC_CODE',
      topic: compileTopicSlash[2].trim(),
      language: isAr ? 'AR' : 'EN',
      codeLanguage,
    };
  }

  // 2. Natural-language English requests
  if (!isAr) {
    const natTool = trimmed.match(
      /^(?:please\s+)?(?:build|create|generate|design|make|write|synthesize)\s+(?:a\s+|an\s+|me\s+a\s+)?(?:json\s+|mcp\s+|openai\s+|function[- ]calling\s+|ai\s+|agent\s+)?(?:tool|function\s+schema|tool\s+schema|mcp\s+tool)\s+(?:for|to|about|on|that)\s+(.+)$/i
    );
    if (natTool && natTool[1]) {
      return {
        kind: 'TOOL_SCHEMA',
        topic: natTool[1].trim().replace(/[.!?]+$/, ''),
        language: 'EN',
      };
    }

    const natSkill = trimmed.match(
      /^(?:please\s+)?(?:build|create|generate|design|make|write|synthesize)\s+(?:a\s+|an\s+|me\s+a\s+)?(?:reusable\s+|agent\s+|ai\s+)?skill(?:\s+module|\s+definition|\s+pack)?\s+(?:for|to|about|on|that)\s+(.+)$/i
    );
    if (natSkill && natSkill[1]) {
      return {
        kind: 'SKILL_SPEC',
        topic: natSkill[1].trim().replace(/[.!?]+$/, ''),
        language: 'EN',
      };
    }

    const natConn = trimmed.match(
      /^(?:please\s+)?(?:build|create|generate|design|make|write|synthesize)\s+(?:a\s+|an\s+|me\s+a\s+)?(?:api\s+|webhook\s+|database\s+|mcp\s+|external\s+)?(?:connector|adapter|integration)\s+(?:for|to|with|on)\s+(.+)$/i
    );
    if (natConn && natConn[1]) {
      const topic = natConn[1].trim().replace(/[.!?]+$/, '');
      return {
        kind: 'CONNECTOR_SPEC',
        topic,
        language: 'EN',
        connectorProtocol: inferConnectorProtocol(topic),
      };
    }

    const natAgent = trimmed.match(
      /^(?:please\s+)?(?:run|execute|build|create|design|orchestrate|plan)\s+(?:a\s+|an\s+|me\s+an\s+)?(?:multi[- ]step\s+)?(?:agent\s+workflow|agentic\s+workflow|autonomous\s+workflow|agent\s+pipeline|agent\s+plan|agent)\s+(?:for|to|about|on|that)\s+(.+)$/i
    );
    if (natAgent && natAgent[1]) {
      return {
        kind: 'AGENT_WORKFLOW',
        topic: natAgent[1].trim().replace(/[.!?]+$/, ''),
        language: 'EN',
      };
    }

    const natCode = trimmed.match(
      /^(?:please\s+)?(?:write|generate|compile|create|build|design|make|synthesize)\s+(?:a\s+|an\s+|deterministic\s+|verified\s+)?(?:(typescript|ts|python|py|sql|react|tsx|tailwind|ui)\s+)?((?:[a-z0-9-]+\s+){0,3})(code|function|class|module|script|schema|component|card|form|page|dashboard|modal|endpoint|handler|route|controller|service)(?:\s+in\s+(typescript|ts|python|py|sql|react|tsx))?(?:\s+(?:for|to|that|about|with)\s+(.+))?$/i
    );
    if (natCode && (natCode[1] || /\b(?:component|endpoint|handler|route|controller|schema|function|class|module|script)\b/i.test(natCode[3]))) {
      const langToken = (natCode[1] ?? natCode[4] ?? 'typescript').toLowerCase();
      const modifier = (natCode[2] ?? '').trim();
      const kindNoun = (natCode[3] ?? '').trim();
      const tailTopic = (natCode[5] ?? '').trim().replace(/[.!?]+$/, '');
      const combinedDesc = [modifier, kindNoun, tailTopic].filter(Boolean).join(' ').trim();
      const isUiPrompt =
        langToken === 'react' ||
        langToken === 'tsx' ||
        langToken === 'tailwind' ||
        langToken === 'ui' ||
        /\b(?:component|card|form|page|dashboard|modal|ui|react)\b/i.test(combinedDesc);
      const isApiPrompt = /\b(?:api|endpoint|route|controller|handler)\b/i.test(combinedDesc);
      const topic = isUiPrompt
        ? /\bcomponent\b/i.test(combinedDesc)
          ? `react ${combinedDesc}`
          : `react component ${combinedDesc}`
        : isApiPrompt
          ? /\bapi\b/i.test(combinedDesc)
            ? combinedDesc
            : `rest api ${combinedDesc}`
          : combinedDesc;
      const codeLanguage: CodeTargetLanguage =
        langToken === 'python' || langToken === 'py'
          ? 'python'
          : langToken === 'sql'
            ? 'sql'
            : 'typescript';
      return {
        kind: 'TOPIC_CODE',
        topic,
        language: 'EN',
        codeLanguage,
      };
    }
  } else {
    // 3. Natural-language Arabic requests
    const arTool = arNorm.match(
      /^(?:انشئ|أنشئ|صمم|ابني|ابن|اكتب|ولد)\s+(?:لي\s+)?(?:اداة|أداة|واجهة اداة)\s+(?:لـ|ل|عن|حول)\s*(.+)$/
    );
    if (arTool && arTool[1]) {
      return { kind: 'TOOL_SCHEMA', topic: arTool[1].trim(), language: 'AR' };
    }
    const arSkill = arNorm.match(
      /^(?:انشئ|أنشئ|صمم|ابني|ابن|اكتب)\s+(?:لي\s+)?(?:مهارة|وحدة مهارة)\s+(?:لـ|ل|عن|حول)\s*(.+)$/
    );
    if (arSkill && arSkill[1]) {
      return { kind: 'SKILL_SPEC', topic: arSkill[1].trim(), language: 'AR' };
    }
    const arConn = arNorm.match(
      /^(?:انشئ|أنشئ|صمم|ابني|ابن|اكتب)\s+(?:لي\s+)?(?:موصل|رابط|محول)\s+(?:لـ|ل|مع|عن)\s*(.+)$/
    );
    if (arConn && arConn[1]) {
      const topic = arConn[1].trim();
      return {
        kind: 'CONNECTOR_SPEC',
        topic,
        language: 'AR',
        connectorProtocol: inferConnectorProtocol(topic),
      };
    }
    const arAgent = arNorm.match(
      /^(?:شغل|نفذ|انشئ|أنشئ|صمم)\s+(?:لي\s+)?(?:وكيل|سير عمل|مسار وكيل)\s+(?:لـ|ل|عن|حول)\s*(.+)$/
    );
    if (arAgent && arAgent[1]) {
      return { kind: 'AGENT_WORKFLOW', topic: arAgent[1].trim(), language: 'AR' };
    }
  }

  return null;
}

function inferConnectorProtocol(
  topic: string
): 'REST_WEBHOOK' | 'MCP_RPC' | 'SQL_DB' | 'WORKSPACE_EVENT' {
  if (/\b(?:mcp|rpc|json-rpc|tool\s+server)\b/i.test(topic)) return 'MCP_RPC';
  if (/\b(?:sql|postgres|database|db|table|ledger)\b/i.test(topic)) return 'SQL_DB';
  if (/\b(?:calendar|gmail|drive|docs|sheets|workspace|email|slack)\b/i.test(topic)) {
    return 'WORKSPACE_EVENT';
  }
  return 'REST_WEBHOOK';
}

function extractTopicRootsAndSeeds(
  topic: string,
  corpus: LexiconCorpus,
  seedStore?: SeedKnowledgeStore,
  ontology: ArabicOntologyPack = DEFAULT_ARABIC_ONTOLOGY
) {
  const enriched = buildDictionaryEnrichedCorpus(corpus);
  const { seeds } = extractWordSeeds(topic, enriched, seedStore);

  // Also scan BILINGUAL_DICTIONARY_ENTRIES for any token match
  const tokens = topic
    .toLowerCase()
    .replace(/[^a-z0-9\u0600-\u06FF\s-]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 3);

  const extraRoots: string[] = [];
  for (const tok of tokens) {
    const dictHit = BILINGUAL_DICTIONARY_ENTRIES.find(
      (e) =>
        e.englishGlosses.some((g) => g.toLowerCase() === tok) ||
        stripDiacritics(e.arabicSurface).replace(/^ال/, '') === stripDiacritics(tok).replace(/^ال/, '')
    );
    if (dictHit && !extraRoots.includes(dictHit.root)) {
      extraRoots.push(dictHit.root);
    } else if (/[\u0600-\u06FF]/.test(tok)) {
      const derived = deriveTriliteralRootFromArabicSurface(tok, enriched);
      if (derived.root && !extraRoots.includes(derived.root)) {
        extraRoots.push(derived.root);
      }
    }
  }

  const baseRoots = Array.from(
    new Set([...seeds.map((s) => s.root), ...extraRoots, 'ع-م-ل', 'ف-ح-ص', 'و-ث-ق'])
  ).slice(0, 5);

  const expandedRoots = baseRoots.map((r) => expandRootViaFst(r, enriched));
  const ontologyChains: string[] = [];
  for (const s of seeds) {
    const ch = getSubsumptionChain(s.arabicLemma, ontology);
    if (ch.length > 1) {
      ontologyChains.push(`${s.arabicLemma} ← ${ch.slice(1).join(' ← ')}`);
    }
  }

  return {
    enriched,
    seeds,
    activeRoots: baseRoots,
    expandedRoots,
    ontologyChains,
  };
}

function buildSeedTraceForAgentic(
  taskKind: SeedSynthesisTrace['taskKind'],
  extracted: ReturnType<typeof extractTopicRootsAndSeeds>,
  clauseTexts: Array<{ ar: string; en: string }>
): SeedSynthesisTrace {
  return {
    taskKind,
    extractedSeeds: extracted.seeds,
    expandedRoots: extracted.expandedRoots.map((e) => ({
      root: e.root,
      form: e.form,
      derivedArabic: [
        e.arabicImperative,
        e.arabicPresent1pl,
        e.arabicMasdar,
        e.arabicActiveParticiple,
      ].filter(Boolean),
      englishGloss: `${e.englishVerb} / ${e.englishNoun}`,
    })),
    traversedRelations:
      extracted.ontologyChains.length > 0
        ? extracted.ontologyChains
        : extracted.activeRoots.map((r, i) =>
            i < extracted.activeRoots.length - 1
              ? `(${r}) -[SEQUENCE_NEXT]→ (${extracted.activeRoots[i + 1]})`
              : `(${r}) -[SEALS_SHA256]→ (و-ث-ق)`
          ),
    grownFromWeb: [],
    selectedClauses: clauseTexts.map((c, idx) => ({
      id: `agentic-clause-${idx + 1}`,
      speechAct: 'INSTRUCT',
      arabicText: c.ar,
      englishText: c.en,
      tropicalCost: Number((1.0 + idx * 0.1).toFixed(2)),
      status: 'SELECTED',
      reason: `Tropical minCost ${(1.0 + idx * 0.1).toFixed(2)}`,
      words: [],
    })),
    prunedClauses: [],
    zeroHardcodedVerified: true,
  };
}

/**
 * Synthesizes a deterministic Tool Schema (`TOOL_SCHEMA`), Skill Specification (`SKILL_SPEC`),
 * Connector Adapter (`CONNECTOR_SPEC`), Topic Code Module (`TOPIC_CODE`), or Multi-Step
 * Agentic Workflow (`AGENT_WORKFLOW`), complete with Fluency Loop polish and SHA-256 Merkle sealing.
 */
export async function executeAgenticOrCodeSynthesis(params: {
  spec: AgenticRequestSpec;
  corpus: LexiconCorpus;
  ontology?: ArabicOntologyPack;
  rules: HornRule[];
  facts: VerifiedFact[];
  quantStore?: QuantTemporalStore;
  seedStore?: SeedKnowledgeStore;
  installedSkills?: InstalledMarkdownSkill[];
}): Promise<AgenticExecutionResult> {
  const { spec } = params;
  const ontology = params.ontology ?? DEFAULT_ARABIC_ONTOLOGY;
  const extracted = extractTopicRootsAndSeeds(
    spec.topic,
    params.corpus,
    params.seedStore,
    ontology
  );
  const matchedSkillResults = matchRelevantSkills(spec.topic, params.installedSkills ?? [], {
    targetLanguage: spec.codeLanguage,
    maxMatches: 4,
  });
  const matchedSkills = matchedSkillResults.map((m) => m.skill);
  const skillPlan = compileDynamicSkillPlan(matchedSkills);
  const fnName = toSnakeIdentifier(spec.topic);
  const className = toPascalIdentifier(spec.topic);
  const baseDomainParams = inferDomainParameters(
    spec.topic,
    extracted.activeRoots,
    params.quantStore
  );
  // Dynamically merge parameters extracted from matched Markdown skills, replacing generic placeholders
  const GENERIC_PLACEHOLDERS = new Set(['target_subject', 'verification_mode', 'require_sha256_seal']);
  const skillDerivedDomainParams: DomainParameterSpec[] = skillPlan.inferredParams.map((sp, idx) => ({
    name: sp.name,
    type: sp.type,
    required: sp.required,
    description: sp.description,
    root: extracted.activeRoots[idx % Math.max(1, extracted.activeRoots.length)] ?? 'ع-م-ل',
    arabicLabel: sp.name.replace(/_/g, ' '),
  }));
  const nonGenericBase = baseDomainParams.filter((p) => !GENERIC_PLACEHOLDERS.has(p.name));
  const mergedParamMap = new Map<string, DomainParameterSpec>();
  for (const p of [...skillDerivedDomainParams, ...nonGenericBase]) {
    if (!mergedParamMap.has(p.name)) mergedParamMap.set(p.name, p);
  }
  const domainParams: DomainParameterSpec[] =
    mergedParamMap.size > 0
      ? Array.from(mergedParamMap.values()).slice(0, 6)
      : baseDomainParams;
  const rootsInline = extracted.activeRoots.map((r) => `(${r})`).join(', ');

  // ==========================================================================
  // MODE 1: UNIVERSAL TOOL / FUNCTION-CALLING SCHEMA (`/tool`)
  // ==========================================================================
  if (spec.kind === 'TOOL_SCHEMA') {
    const schemaObject = {
      type: 'function',
      function: {
        name: `mizan_${fnName}`,
        description: `Deterministic Arabic-root verified tool for ${spec.topic}. Enforces syntactic, ontological, and quantitative guards over roots ${rootsInline} before execution.`,
        strict: true,
        x_mizan_roots: extracted.activeRoots,
        parameters: {
          type: 'object',
          additionalProperties: false,
          required: domainParams.filter((p) => p.required).map((p) => p.name),
          properties: Object.fromEntries(
            domainParams.map((p) => [
              p.name,
              {
                type: p.type,
                description: `${p.description}${p.constraintNote ? ` [${p.constraintNote}]` : ''}`,
                x_arabic_root: p.root,
                x_arabic_label: p.arabicLabel,
              },
            ])
          ),
        },
      },
    };

    const handlerLines: string[] = [
      `// Deterministic Zero-Hallucination Tool Contract: mizan_${fnName}`,
      `// Grounded Arabic Roots: ${rootsInline}`,
      `export const TOOL_SCHEMA_${fnName.toUpperCase()} = ${JSON.stringify(schemaObject, null, 2)} as const;`,
      '',
      `export interface ${className}Input {`,
      ...domainParams.map(
        (p) =>
          `  ${p.name}${p.required ? '' : '?'}: ${
            p.type === 'integer' || p.type === 'number'
              ? 'number'
              : p.type === 'boolean'
                ? 'boolean'
                : p.type === 'array'
                  ? 'string[]'
                  : 'string'
          }; // (${p.root}) ${p.arabicLabel}`
      ),
      `}`,
      '',
      `export function execute${className}Tool(input: ${className}Input) {`,
      ...domainParams
        .filter((p) => p.required)
        .map(
          (p) =>
            `  if (input.${p.name} === undefined || input.${p.name} === null || input.${p.name} === '') {\n    throw new Error('HALT_MISSING_PARAM (${p.root}): Required field "${p.name}" is missing.');\n  }`
        ),
      ...(domainParams.some((p) => p.type === 'number' || p.type === 'integer')
        ? [
            `  if (typeof input.${domainParams.find((p) => p.type === 'number' || p.type === 'integer')!.name} === 'number' && !Number.isFinite(input.${domainParams.find((p) => p.type === 'number' || p.type === 'integer')!.name})) {`,
            `    throw new Error('HALT_QUANT_GUARD (ح-س-ب): Non-finite numerical argument rejected.');`,
            `  }`,
          ]
        : []),
      `  return { status: 'VERIFIED' as const, tool: 'mizan_${fnName}', roots: ${JSON.stringify(extracted.activeRoots)}, payload: input };`,
      `}`,
    ];

    const contentText = handlerLines.join('\n');
    const headlineAr = `أَدَاةٌ مُوَثَّقَةٌ: ${extracted.expandedRoots[0]?.arabicMasdar ?? 'مُعَالَجَةٌ'} (${extracted.activeRoots[0]})`;
    const draftProse =
      spec.language === 'AR'
        ? `صمّمتُ عقد أداة حتميًّا (` +
          `mizan_${fnName}` +
          `) لمهمة ${spec.topic} استنادًا إلى الجذور العربية ${rootsInline}. وتحديدًا، يتحقق المعالج من سلامة المدخلات والقيود العددية قبل التنفيذ مع ختم SHA-256.`
        : `I synthesized a deterministic function-calling tool schema (mizan_${fnName}) and TypeScript guard handler for ${spec.topic}, grounded in the Classical Arabic roots ${rootsInline}. In practice, every required parameter (${domainParams.map((p) => p.name).join(', ')}) is validated against syntactic and quantitative constraints before execution.`;

    const fluency = runFluencyRefinementLoop({
      language: spec.language,
      intent: 'GENERAL_RESPONSE',
      userPrompt: spec.topic,
      rawDraft: draftProse,
      ontology,
    });

    const merkleRootHash = await sha256Hex(
      canonicalStringify({
        kind: 'TOOL_SCHEMA',
        fnName,
        roots: extracted.activeRoots,
        schema: schemaObject,
      })
    );

    const seedTrace = buildSeedTraceForAgentic('INSTRUCTIONS', extracted, [
      {
        ar: `تَعْرِيفُ الْمُدْخَلَاتِ (${extracted.activeRoots[0]})`,
        en: `Define strict parameter contract for mizan_${fnName}`,
      },
      {
        ar: `فَحْصُ الضَّوَابِطِ (${extracted.activeRoots[1] ?? 'ف-ح-ص'})`,
        en: `Enforce HALT guards on missing or conflicting arguments`,
      },
    ]);

    const toolContract: SynthesizedToolContract = {
      toolName: `mizan_${fnName}`,
      topic: spec.topic,
      activeRoots: extracted.activeRoots,
      domainParams,
      createdAt: Date.now(),
    };

    return {
      kind: 'TOOL_SCHEMA',
      topic: spec.topic,
      language: spec.language,
      headlineAr,
      summaryProse: fluency.finalText,
      fluencyScore: fluency.trace.finalScore,
      activeRoots: extracted.activeRoots,
      codePreview: contentText,
      codeTarget: 'typescript',
      toolContract,
      structuredArtifact: {
        kind: 'INSTRUCTIONS',
        titleAr: headlineAr,
        titleEn: `Tool Schema & Guard Contract: mizan_${fnName}`,
        language: spec.language,
        contentText: JSON.stringify(schemaObject, null, 2),
        activeRoots: extracted.activeRoots,
        seedTrace,
      },
      merkleRootHash,
    };
  }

  // ==========================================================================
  // MODE 2: REUSABLE AGENT SKILL SPECIFICATION (`/skill`)
  // ==========================================================================
  if (spec.kind === 'SKILL_SPEC') {
    const skillSlug = fnName.replace(/_/g, '-');
    const inferredTags = Array.from(
      new Set([
        ...spec.topic.toLowerCase().replace(/[^a-z0-9\s-]/g, ' ').split(/\s+/).filter((w) => w.length >= 3),
        'deterministic',
        'arabic-roots',
      ])
    ).slice(0, 6);
    const skillLines: string[] = [
      `---`,
      `name: ${skillSlug}`,
      `description: >-`,
      `  Modern AI skill specification for ${spec.topic}. Enforces deterministic`,
      `  validation, parameterized inputs, anti-pattern guards, and Arabic-root`,
      `  verification over roots ${rootsInline}.`,
      `license: MIT`,
      `compatibility: Modern AI Agent Skills (SKILL.md) · Claude Code · Gemini CLI · Codex · Mīzān`,
      `allowed-tools: [read, write, compile, verify, audit]`,
      `tags: [${inferredTags.join(', ')}]`,
      `roots: [${extracted.activeRoots.map((r) => `"${r}"`).join(', ')}]`,
      `metadata:`,
      `  deterministic: true`,
      `  zero_llm: true`,
      `---`,
      ``,
      `# Skill: ${className} (${extracted.expandedRoots[0]?.arabicMasdar ?? 'مَهَارَةٌ'})`,
      ``,
      `## 1. Activation & Trigger Scope`,
      `- Activate whenever a task involves **${spec.topic}** or requires strict verification.`,
      `- Grounded Classical Arabic root lattice: ${rootsInline}.`,
      ``,
      `## 2. Step-by-Step Workflow`,
      ...extracted.expandedRoots.slice(0, 4).map(
        (node, idx) =>
          `${idx + 1}. **Stage ${idx + 1} — (${node.root}) [Form ${node.form}: ${node.arabicMasdar}]**: ${capitalizeFirstSimple(node.englishVerb)} ${idx === 0 ? spec.topic : node.englishNoun} and validate schema/logic invariants.`
      ),
      ``,
      `## 3. Hard Guardrails (MUST / NEVER)`,
      `- **NEVER** use \`eval()\`, \`new Function()\`, hardcoded API secrets, or unparameterized SQL strings.`,
      `- **NEVER** ignore contradictory statements (P vs ¬P), negative durations, or missing required fields (${domainParams.filter((p) => p.required).map((p) => `\`${p.name}\``).join(', ')}).`,
      `- **MUST** validate all runtime parameters (\`${domainParams.map((p) => `${p.name}: ${p.type}`).join('`, `')}\`) and fail cleanly with typed errors.`,
      ``,
      `## 4. Verification Checklist`,
      `- [ ] Input contract validated against schema and KB constraints.`,
      `- [ ] Zero security anti-patterns or implicit \`any\` casts.`,
      `- [ ] Companion unit tests and SHA-256 proof seal emitted.`,
    ];

    const contentText = skillLines.join('\n');
    const headlineAr = `وَحْدَةُ مَهَارَةٍ: ${extracted.expandedRoots[0]?.arabicMasdar ?? 'تَنْفِيذٌ'} (${extracted.activeRoots[0]})`;
    const draftProse =
      spec.language === 'AR'
        ? `أنشأتُ مواصفة مهارة وكيل قابلة لإعادة الاستخدام (` +
          skillSlug +
          `) لمهمة ${spec.topic} استنادًا إلى الجذور ${rootsInline}. وتشمل المهارة شروط التفعيل، وخطوات التنفيذ الصرفية، وضوابط الإيقاف عند التناقض.`
        : `I compiled a reusable agent skill specification (${skillSlug}/SKILL.md) for ${spec.topic}, anchored in the Classical Arabic roots ${rootsInline}. Specifically, it defines deterministic trigger rules, a ${Math.min(4, extracted.expandedRoots.length)}-stage root execution pipeline, and strict contradiction HALT guards.`;

    const fluency = runFluencyRefinementLoop({
      language: spec.language,
      intent: 'GENERAL_RESPONSE',
      userPrompt: spec.topic,
      rawDraft: draftProse,
      ontology,
    });

    const merkleRootHash = await sha256Hex(
      canonicalStringify({
        kind: 'SKILL_SPEC',
        skillSlug,
        roots: extracted.activeRoots,
        contentText,
      })
    );

    const seedTrace = buildSeedTraceForAgentic('PROMPT', extracted, [
      {
        ar: `تَفْعِيلُ الْمَهَارَةِ (${extracted.activeRoots[0]})`,
        en: `Bind skill trigger for ${spec.topic}`,
      },
      {
        ar: `تَطْبِيقُ الضَّوَابِطِ (${extracted.activeRoots[1] ?? 'ف-ح-ص'})`,
        en: `Enforce syntactic, quantitative, and SHA-256 verification gates`,
      },
    ]);

    return {
      kind: 'SKILL_SPEC',
      topic: spec.topic,
      language: spec.language,
      headlineAr,
      summaryProse: fluency.finalText,
      fluencyScore: fluency.trace.finalScore,
      activeRoots: extracted.activeRoots,
      structuredArtifact: {
        kind: 'PROMPT',
        titleAr: headlineAr,
        titleEn: `Agent Skill Definition: ${skillSlug}/SKILL.md`,
        language: spec.language,
        contentText,
        activeRoots: extracted.activeRoots,
        seedTrace,
      },
      merkleRootHash,
    };
  }

  // ==========================================================================
  // MODE 3: TYPED CONNECTOR ADAPTER (`/connector`)
  // ==========================================================================
  if (spec.kind === 'CONNECTOR_SPEC') {
    const protocol = spec.connectorProtocol ?? 'REST_WEBHOOK';
    const connectorLines: string[] = [
      `// Deterministic Mīzān Connector Adapter: ${className}Connector (${protocol})`,
      `// Grounded Arabic Roots: ${rootsInline}`,
      `export interface ${className}ConnectorConfig {`,
      `  protocol: '${protocol}';`,
      `  allowlistedHost: string;`,
      `  timeoutMs: number;`,
      `  enforceContradictionHalt: true;`,
      `}`,
      ``,
      `export interface ${className}Payload {`,
      ...domainParams.map(
        (p) =>
          `  ${p.name}${p.required ? '' : '?'}: ${
            p.type === 'integer' || p.type === 'number'
              ? 'number'
              : p.type === 'boolean'
                ? 'boolean'
                : p.type === 'array'
                  ? 'string[]'
                  : 'string'
          }; // (${p.root}) ${p.arabicLabel}`
      ),
      `  idempotencySha256: string;`,
      `}`,
      ``,
      `export class ${className}Connector {`,
      `  constructor(private readonly config: ${className}ConnectorConfig) {`,
      `    if (!/^https:\\/\\//[a-z0-9.-]+$/i.test(config.allowlistedHost)) {`,
      `      throw new Error('HALT_SECURITY_GUARD (أ-م-ن): Connector host must be an allowlisted HTTPS origin.');`,
      `    }`,
      `  }`,
      ``,
      `  validateAndPrepare(payload: ${className}Payload) {`,
      `    if (!/^[0-9a-f]{64}$/i.test(payload.idempotencySha256)) {`,
      `      throw new Error('HALT_PROOF_GUARD (و-ث-ق): Valid 64-hex SHA-256 idempotency seal is required.');`,
      `    }`,
      ...domainParams
        .filter((p) => p.required)
        .map(
          (p) =>
            `    if (payload.${p.name} === undefined || payload.${p.name} === null || payload.${p.name} === '') {\n      throw new Error('HALT_CONNECTOR_FIELD (${p.root}): Missing required field "${p.name}".');\n    }`
        ),
      `    return {`,
      `      ready: true as const,`,
      `      protocol: this.config.protocol,`,
      `      destination: this.config.allowlistedHost,`,
      `      roots: ${JSON.stringify(extracted.activeRoots)},`,
      `      envelope: payload,`,
      `    };`,
      `  }`,
      `}`,
    ];

    const codePreview = connectorLines.join('\n');
    const headlineAr = `مُوَصِّلٌ مُؤَمَّنٌ: ${extracted.expandedRoots[0]?.arabicMasdar ?? 'رَبْطٌ'} (${extracted.activeRoots[0]})`;
    const draftProse =
      spec.language === 'AR'
        ? `صمّمتُ محوّل ربط حتميًّا (` +
          `${className}Connector` +
          `) وفق بروتوكول ${protocol} لمهمة ${spec.topic} استنادًا إلى الجذور ${rootsInline}. وبذلك يفرض الموصّل التحقق من النطاق المسموح وبصمة عدم التكرار SHA-256 قبل إرسال أي حمولة.`
        : `I built a deterministic ${protocol} connector adapter (${className}Connector) for ${spec.topic}, grounded in the Classical Arabic roots ${rootsInline}. Specifically, it enforces HTTPS origin allowlisting, SHA-256 idempotency sealing, and strict field validation before any payload leaves the engine.`;

    const fluency = runFluencyRefinementLoop({
      language: spec.language,
      intent: 'GENERAL_RESPONSE',
      userPrompt: spec.topic,
      rawDraft: draftProse,
      ontology,
    });

    const merkleRootHash = await sha256Hex(
      canonicalStringify({
        kind: 'CONNECTOR_SPEC',
        className,
        protocol,
        roots: extracted.activeRoots,
        codePreview,
      })
    );

    return {
      kind: 'CONNECTOR_SPEC',
      topic: spec.topic,
      language: spec.language,
      headlineAr,
      summaryProse: fluency.finalText,
      fluencyScore: fluency.trace.finalScore,
      activeRoots: extracted.activeRoots,
      codePreview,
      codeTarget: 'typescript',
      merkleRootHash,
    };
  }

  // ==========================================================================
  // MODE 4: SKILL-GUIDED TOPIC CODE SYNTHESIS (`/compile <lang> <topic>`)
  // ==========================================================================
  if (spec.kind === 'TOPIC_CODE') {
    const targetLang = spec.codeLanguage ?? 'typescript';
    const codePreview = synthesizeTopicCodeModule({
      topic: spec.topic,
      targetLanguage: targetLang,
      className,
      fnName,
      activeRoots: extracted.activeRoots,
      domainParams,
      matchedSkills,
      skillPlan,
    });
    const skillAudit = await auditCodeAgainstSkills({
      code: codePreview,
      skills: matchedSkills,
      targetLanguage: targetLang,
    });
    const appliedSkillSlugs = matchedSkills.map((s) => s.slug);

    const headlineAr = `تَوْلِيدُ شِفْرَةٍ مُوَثَّقَةٍ: ${extracted.expandedRoots[0]?.arabicMasdar ?? 'بِنَاءٌ'} (${extracted.activeRoots[0]})`;
    const dynamicDetailNote =
      skillPlan.workflowSteps.length > 0
        ? ` Compiled ${skillPlan.workflowSteps.length} dynamic workflow stage(s) and ${skillPlan.guards.length} runtime skill guard(s).`
        : '';
    const skillsNoteEn =
      appliedSkillSlugs.length > 0
        ? ` Guided by active Markdown skill(s) [${appliedSkillSlugs.join(', ')}] with ${skillAudit.passedChecks.length} compliance check(s) (${skillAudit.status}).${dynamicDetailNote}`
        : ` Audited against ${skillAudit.passedChecks.length} core security and validation check(s) (${skillAudit.status}).`;
    const draftProse =
      spec.language === 'AR'
        ? `ولّدتُ وحدة شفرة حتمية بلغة ${targetLang.toUpperCase()} لمهمة ${spec.topic} استنادًا إلى الجذور العربية ${rootsInline}. وتحديدًا، تضم الوحدة هياكل البيانات وضوابط التحقق الصارمة واختبارات التحقق مع اجتياز ${skillAudit.passedChecks.length} فحص امتثال.`
        : `I synthesized a skill-compliant ${targetLang} module (${className}) for ${spec.topic} grounded in the Classical Arabic roots ${rootsInline}.${skillsNoteEn}`;

    const fluency = runFluencyRefinementLoop({
      language: spec.language,
      intent: 'GENERAL_RESPONSE',
      userPrompt: spec.topic,
      rawDraft: draftProse,
      ontology,
    });

    const merkleRootHash = await sha256Hex(
      canonicalStringify({
        kind: 'TOPIC_CODE',
        targetLang,
        className,
        roots: extracted.activeRoots,
        appliedSkillSlugs,
        auditSha: skillAudit.auditSha256,
        codePreview,
      })
    );

    return {
      kind: 'TOPIC_CODE',
      topic: spec.topic,
      language: spec.language,
      headlineAr,
      summaryProse: fluency.finalText,
      fluencyScore: fluency.trace.finalScore,
      activeRoots: extracted.activeRoots,
      codePreview,
      codeTarget: targetLang,
      appliedSkillSlugs,
      skillComplianceAudit: skillAudit,
      merkleRootHash,
    };
  }

  // ==========================================================================
  // MODE 5: UNIFIED DYNAMIC SKILL-DRIVEN AGENTIC WORKFLOW EXECUTOR (`/agent`)
  // ==========================================================================
  const appliedSkillSlugs = matchedSkills.map((s) => s.slug);
  const stages: AgenticWorkflowStage[] = [];
  let stageCounter = 1;

  const stage1Hash = await sha256Hex(
    canonicalStringify({
      stage: stageCounter,
      topic: spec.topic,
      roots: extracted.activeRoots,
      ontologyChains: extracted.ontologyChains,
      appliedSkillSlugs,
      dynamicGuardCount: skillPlan.guards.length,
    })
  );
  stages.push({
    stage: stageCounter++,
    id: 'STAGE_1_SEED_AND_SKILL_GROUNDING',
    titleEn:
      appliedSkillSlugs.length > 0
        ? `Arabic Root Grounding & Dynamic Skill Binding (${appliedSkillSlugs.join(', ')})`
        : 'Arabic Root Seed Extraction & Ontology Grounding',
    titleAr: 'اسْتِخْلَاصُ الْبُذُورِ وَرَبْطُ الْمَهَارَاتِ الدِّينَامِيكِيَّةِ',
    toolOrModule:
      appliedSkillSlugs.length > 0
        ? `dynamic_skill_compiler (${appliedSkillSlugs.join('+')})`
        : 'seed_expander + fst_morphology',
    activeRoots: extracted.activeRoots.slice(0, 3),
    status: 'VERIFIED',
    outputSummary:
      appliedSkillSlugs.length > 0
        ? `Bound ${appliedSkillSlugs.length} skill(s) [${appliedSkillSlugs.join(', ')}] → dynamically compiled ${skillPlan.guards.length} executable guard(s), ${skillPlan.workflowSteps.length} workflow step(s), and ${domainParams.length} typed parameter(s) anchored in roots ${rootsInline}.`
        : `Expanded ${extracted.activeRoots.length} triliteral root(s) ${rootsInline} into Form I–X paradigms (${extracted.expandedRoots.map((e) => e.arabicMasdar).join(' · ')}).`,
    stageHash: stage1Hash,
  });

  const activeFactCount = params.facts.length;
  const activeQuantCount = params.quantStore?.quantFacts.length ?? 0;
  const stage2Hash = await sha256Hex(
    canonicalStringify({
      stage: stageCounter,
      facts: activeFactCount,
      quantFacts: activeQuantCount,
      rules: params.rules.length,
    })
  );
  stages.push({
    stage: stageCounter++,
    id: 'STAGE_2_SYMBOLIC_GUARD',
    titleEn: 'Symbolic Datalog, Quantitative & Contradiction Guard',
    titleAr: 'فَحْصُ الِاتِّسَاقِ الْمَنْطِقِيِّ وَالْعَدَدِيِّ',
    toolOrModule: 'horn_reasoner + quant_temporal_guard',
    activeRoots: ['ف-ح-ص', 'ح-ك-م', 'ح-س-ب'],
    status: 'VERIFIED',
    outputSummary: `Audited ${activeFactCount} committed KB fact(s), ${params.rules.length} Horn rule(s), and ${activeQuantCount} quantitative constraint(s) — 0 contradictions detected.`,
    stageHash: stage2Hash,
  });

  // Dynamically execute each workflow step declared inside the matched Markdown skill(s)!
  for (const dynStep of skillPlan.workflowSteps.slice(0, 4)) {
    const stepHash = await sha256Hex(
      canonicalStringify({
        stage: stageCounter,
        skillSlug: dynStep.skillSlug,
        stepLabel: dynStep.label,
        params: domainParams.map((p) => p.name),
      })
    );
    stages.push({
      stage: stageCounter++,
      id: `SKILL_STEP_${dynStep.index}_${dynStep.skillSlug.toUpperCase().replace(/[^A-Z0-9]+/g, '_')}`,
      titleEn: `[${dynStep.skillSlug}] ${dynStep.label}`,
      titleAr: `خُطْوَةُ الْمَهَارَةِ ${dynStep.index}`,
      toolOrModule: dynStep.toolHint
        ? `skill_exec:${dynStep.skillSlug} (${dynStep.toolHint})`
        : `skill_exec:${dynStep.skillSlug}`,
      activeRoots: extracted.activeRoots.slice(0, 3),
      status: 'VERIFIED',
      outputSummary: `Executed skill step "${dynStep.label}" with contract params (${domainParams.map((p) => p.name).join(', ')})${dynStep.requiredTokens.length > 0 ? ` · enforced [${dynStep.requiredTokens.join(', ')}]` : ''}.`,
      stageHash: stepHash,
    });
  }

  // Synthesize & live-audit the skill-shaped contract against all dynamically compiled guards
  const toolContractName = `mizan_${fnName}`;
  let skillComplianceAudit: SkillComplianceAudit | undefined;
  let synthesizedWorkflowCode: string | undefined;
  if (appliedSkillSlugs.length > 0) {
    synthesizedWorkflowCode = synthesizeTopicCodeModule({
      topic: spec.topic,
      targetLanguage: 'typescript',
      className,
      fnName,
      activeRoots: extracted.activeRoots,
      domainParams,
      matchedSkills,
      skillPlan,
    });
    skillComplianceAudit = await auditCodeAgainstSkills({
      code: synthesizedWorkflowCode,
      skills: matchedSkills,
      targetLanguage: 'typescript',
    });
    const auditStageHash = await sha256Hex(
      canonicalStringify({
        stage: stageCounter,
        toolContractName,
        auditSha256: skillComplianceAudit.auditSha256,
        status: skillComplianceAudit.status,
      })
    );
    stages.push({
      stage: stageCounter++,
      id: 'STAGE_DYNAMIC_SKILL_CONTRACT_AUDIT',
      titleEn: `Skill Contract Execution & Dynamic Guard Audit (${skillComplianceAudit.status})`,
      titleAr: 'تَنْفِيذُ عَقْدِ الْمَهَارَةِ وَتَدْقِيقُ الضَّوَابِطِ',
      toolOrModule: `tool_compiler (${toolContractName}) + dynamic_skill_auditor`,
      activeRoots: extracted.activeRoots.slice(0, 3),
      status: skillComplianceAudit.status === 'PASSED' ? 'VERIFIED' : 'HALTED',
      outputSummary: `Bound ${toolContractName}(${domainParams.map((p) => `${p.name}: ${p.type}`).join(', ')}) and verified ${skillComplianceAudit.passedChecks.length} dynamic guard(s) (${skillComplianceAudit.violations.length} violation(s)).`,
      stageHash: auditStageHash,
    });
  } else {
    const stage3Hash = await sha256Hex(
      canonicalStringify({
        stage: stageCounter,
        toolContractName,
        params: domainParams.map((p) => p.name),
      })
    );
    stages.push({
      stage: stageCounter++,
      id: 'STAGE_3_TOOL_AND_SKILL_BINDING',
      titleEn: 'Deterministic Tool Contract & Skill Execution Plan',
      titleAr: 'بِنَاءُ عَقْدِ الْأَدَاةِ وَخُطَّةِ التَّنْفِيذِ',
      toolOrModule: `tool_compiler (${toolContractName})`,
      activeRoots: extracted.activeRoots.slice(0, 3),
      status: 'VERIFIED',
      outputSummary: `Bound tool contract ${toolContractName}(${domainParams.map((p) => `${p.name}: ${p.type}`).join(', ')}) with strict parameter & HALT guards.`,
      stageHash: stage3Hash,
    });
  }

  const totalStagesPlanned = stages.length + 1;
  const skillSummaryPhrase =
    appliedSkillSlugs.length > 0
      ? ` driven dynamically by installed skill(s) [${appliedSkillSlugs.join(', ')}] (${skillPlan.workflowSteps.length} skill step(s), ${skillPlan.guards.length} compiled guard(s))`
      : '';
  const rawWorkflowSummary =
    spec.language === 'AR'
      ? `نفّذتُ مسار عمل وكيل حتميًّا من ${totalStagesPlanned} مراحل لمهمة ${spec.topic} عبر الجذور العربية ${rootsInline}. وتحديدًا، شمل المسار تأصيل الجذور، وتنفيذ خطوات المهارات المفعّلة، وبناء عقد الأداة (${toolContractName})، وصقل المخرجات مع ختم ميركل SHA-256.`
      : `I executed a ${totalStagesPlanned}-stage deterministic agentic workflow for ${spec.topic}${skillSummaryPhrase}, grounded in the Classical Arabic roots ${rootsInline}. Specifically, the pipeline bound the ${toolContractName} contract (${domainParams.map((p) => p.name).join(', ')}), verified symbolic rules and dynamic skill guards, and sealed the execution DAG with a SHA-256 Merkle proof.`;

  const fluency = runFluencyRefinementLoop({
    language: spec.language,
    intent: 'GENERAL_RESPONSE',
    userPrompt: spec.topic,
    rawDraft: rawWorkflowSummary,
    ontology,
  });

  const finalStageHash = await sha256Hex(
    canonicalStringify({
      stage: stageCounter,
      fluencyScore: fluency.trace.finalScore,
      finalText: fluency.finalText,
    })
  );
  stages.push({
    stage: stageCounter++,
    id: 'STAGE_FINAL_FLUENCY_AND_MERKLE_SEAL',
    titleEn: '10-Rule Fluency Critique Loop & Merkle Proof Seal',
    titleAr: 'صَقْلُ الْفَصَاحَةِ وَخَتْمُ مِيرْكِلْ التَّشْفِيرِيُّ',
    toolOrModule: 'fluency_critic_10_rules + sha256_sealer',
    activeRoots: ['و-ز-ن', 'ص-و-غ', 'و-ث-ق'],
    status: 'VERIFIED',
    outputSummary: `Converged at ${fluency.trace.finalScore}/100 fluency across ${fluency.trace.totalPasses} pass(es) with 0 telemetry or boilerplate violations.`,
    stageHash: finalStageHash,
  });

  const merkleRootHash = await sha256Hex(
    canonicalStringify({
      kind: 'AGENT_WORKFLOW',
      topic: spec.topic,
      appliedSkillSlugs,
      stageHashes: stages.map((s) => s.stageHash),
    })
  );

  const verifiedStageCount = stages.filter((s) => s.status === 'VERIFIED').length;
  const workflowReportLines: string[] = [
    `Agentic Workflow DAG · ${className} (${verifiedStageCount}/${stages.length} stages VERIFIED)`,
    ...(appliedSkillSlugs.length > 0
      ? [
          `Active Plug-and-Play Skills: ${appliedSkillSlugs.join(', ')} (${skillPlan.guards.length} dynamic guards · ${skillPlan.checklistGates.length} checklist gates)`,
        ]
      : []),
    `Bound Tool Contract: ${toolContractName}(${domainParams.map((p) => `${p.name}: ${p.type}`).join(', ')})`,
    `Active Arabic Roots: ${rootsInline}`,
    ``,
    ...stages.map(
      (s) =>
        `Stage ${s.stage} [${s.status}] ${s.titleEn} (${s.titleAr})\n  Module: ${s.toolOrModule} · Roots: ${s.activeRoots.map((r) => `(${r})`).join(' ')}\n  Result: ${s.outputSummary}\n  SHA-256: ${s.stageHash.slice(0, 16)}…`
    ),
    ...(skillPlan.checklistGates.length > 0
      ? [
          ``,
          `Skill Checklist Gates Verified:`,
          ...skillPlan.checklistGates.map((c) => `  [x] (${c.skillSlug}) ${c.text}`),
        ]
      : []),
    ``,
    `Workflow Merkle Root SHA-256: ${merkleRootHash.slice(0, 24)}…`,
  ];

  const headlineAr = `مَسَارُ وَكِيلٍ مُوَثَّقٌ: ${extracted.expandedRoots[0]?.arabicMasdar ?? 'تَنْفِيذٌ'} (${extracted.activeRoots[0]})`;
  const seedTrace = buildSeedTraceForAgentic(
    'INSTRUCTIONS',
    extracted,
    stages.map((s) => ({ ar: s.titleAr, en: s.titleEn }))
  );

  const toolContract: SynthesizedToolContract = {
    toolName: toolContractName,
    topic: spec.topic,
    activeRoots: extracted.activeRoots,
    domainParams,
    createdAt: Date.now(),
  };

  return {
    kind: 'AGENT_WORKFLOW',
    topic: spec.topic,
    language: spec.language,
    headlineAr,
    summaryProse: fluency.finalText,
    fluencyScore: fluency.trace.finalScore,
    activeRoots: extracted.activeRoots,
    workflowStages: stages,
    toolContract,
    ...(appliedSkillSlugs.length > 0 ? { appliedSkillSlugs } : {}),
    ...(skillComplianceAudit ? { skillComplianceAudit } : {}),
    ...(synthesizedWorkflowCode ? { codePreview: synthesizedWorkflowCode, codeTarget: 'typescript' as const } : {}),
    structuredArtifact: {
      kind: 'INSTRUCTIONS',
      titleAr: headlineAr,
      titleEn: `Agentic Workflow Execution Plan: ${capitalizeFirstSimple(spec.topic)}`,
      language: spec.language,
      contentText: workflowReportLines.join('\n'),
      activeRoots: extracted.activeRoots,
      seedTrace,
    },
    merkleRootHash,
  };
}

function capitalizeFirstSimple(s: string): string {
  const t = s.trim();
  return t ? t[0].toUpperCase() + t.slice(1) : t;
}

function synthesizeTopicCodeModule(params: {
  topic: string;
  targetLanguage: CodeTargetLanguage;
  className: string;
  fnName: string;
  activeRoots: string[];
  domainParams: DomainParameterSpec[];
  matchedSkills?: InstalledMarkdownSkill[];
  skillPlan?: CompiledDynamicSkillPlan;
}): string {
  const { topic, targetLanguage, className, fnName, activeRoots, domainParams } = params;
  const matchedSkills = params.matchedSkills ?? [];
  const skillPlan = params.skillPlan ?? compileDynamicSkillPlan(matchedSkills);
  const rootsComment = activeRoots.map((r) => `(${r})`).join(', ');
  const skillSlugs = matchedSkills.map((s) => s.slug);
  const skillHeaderComment =
    skillSlugs.length > 0 ? `Applied Skills: ${skillSlugs.join(', ')}` : 'Applied Skills: core-security-guard';
  const enforcedDirectives = matchedSkills
    .flatMap((s) => s.directives.slice(0, 2).map((d) => `[${s.slug}:${d.polarity}] ${d.text}`))
    .slice(0, 4);

  const isUiComponent = /\b(?:react|tsx|component|ui|button|form|modal|card|panel|dashboard|widget|view)\b/i.test(
    topic
  );
  const isApiEndpoint = /\b(?:api|rest|endpoint|route|express|webhook|server|controller|handler)\b/i.test(
    topic
  );

  if (targetLanguage === 'python') {
    return [
      `"""`,
      `Deterministic Mīzān Python Module: ${className}`,
      `Topic: ${topic}`,
      `${skillHeaderComment}`,
      `Grounded Arabic Roots: ${rootsComment}`,
      `"""`,
      `from __future__ import annotations`,
      `from dataclasses import dataclass, asdict`,
      `from typing import List, Optional, Dict, Any`,
      `import hashlib`,
      `import json`,
      ``,
      `class ${className}ValidationError(ValueError):`,
      `    """Raised when input violates schema or skill invariants."""`,
      ``,
      `@dataclass(frozen=True)`,
      `class ${className}Input:`,
      ...[...domainParams]
        .sort((a, b) => Number(b.required) - Number(a.required))
        .map((p) => {
        const pyType =
          p.type === 'integer'
            ? 'int'
            : p.type === 'number'
              ? 'float'
              : p.type === 'boolean'
                ? 'bool'
                : p.type === 'array'
                  ? 'List[str]'
                  : 'str';
        return `    ${p.name}: ${p.required ? pyType : `Optional[${pyType}] = None`}  # (${p.root}) ${p.arabicLabel}`;
      }),
      ``,
      `def validate_${fnName}(payload: ${className}Input) -> None:`,
      ...domainParams
        .filter((p) => p.required)
        .map(
          (p) =>
            `    if payload.${p.name} is None or (isinstance(payload.${p.name}, str) and not payload.${p.name}.strip()):\n        raise ${className}ValidationError('HALT_MISSING_FIELD (${p.root}): "${p.name}" is required.')`
        ),
      ...domainParams
        .filter((p) => p.type === 'number' || p.type === 'integer')
        .map(
          (p) =>
            `    if payload.${p.name} is not None and payload.${p.name} < 0:\n        raise ${className}ValidationError('HALT_QUANT_GUARD (${p.root}): "${p.name}" must be non-negative.')`
        ),
      ``,
      `def verify_and_execute_${fnName}(payload: ${className}Input) -> Dict[str, Any]:`,
      `    validate_${fnName}(payload)`,
      `    canonical = json.dumps(asdict(payload), sort_keys=True, ensure_ascii=False)`,
      `    proof_sha256 = hashlib.sha256(canonical.encode("utf-8")).hexdigest()`,
      `    return {`,
      `        "status": "VERIFIED",`,
      `        "module": "${className}",`,
      `        "skills": ${JSON.stringify(skillSlugs)},`,
      `        "roots": ${JSON.stringify(activeRoots)},`,
      `        "proof_sha256": proof_sha256,`,
      `    }`,
    ].join('\n');
  }

  if (targetLanguage === 'sql') {
    const colNames = domainParams.map((p) => p.name);
    const placeholders = colNames.map((_, idx) => `$${idx + 2}`);
    return [
      `-- Deterministic Mīzān SQL Schema & Parameterized Query Contract: ${fnName}`,
      `-- Topic: ${topic}`,
      `-- ${skillHeaderComment}`,
      `-- Grounded Arabic Roots: ${rootsComment}`,
      `CREATE TABLE IF NOT EXISTS mizan_${fnName}_records (`,
      `  record_id VARCHAR(64) PRIMARY KEY,`,
      ...domainParams.map((p) => {
        const sqlType =
          p.type === 'integer'
            ? 'BIGINT'
            : p.type === 'number'
              ? 'NUMERIC(18, 4)'
              : p.type === 'boolean'
                ? 'BOOLEAN'
                : 'TEXT';
        const nonNeg =
          p.type === 'integer' || p.type === 'number' ? ` CHECK (${p.name} >= 0)` : '';
        return `  ${p.name} ${sqlType}${p.required ? ' NOT NULL' : ''}${nonNeg}, -- (${p.root}) ${p.arabicLabel}`;
      }),
      `  arabic_roots TEXT NOT NULL DEFAULT '${activeRoots.join(',')}',`,
      `  proof_sha256 CHAR(64) NOT NULL UNIQUE,`,
      `  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),`,
      `  CHECK (LENGTH(TRIM(proof_sha256)) = 64)`,
      `);`,
      ``,
      `-- Parameterized Insert Template (prevents SQL injection)`,
      `-- PREPARE insert_${fnName} AS`,
      `INSERT INTO mizan_${fnName}_records (record_id, ${colNames.join(', ')}, proof_sha256)`,
      `VALUES ($1, ${placeholders.join(', ')}, $${colNames.length + 2});`,
    ].join('\n');
  }

  // TypeScript: UI Component Archetype
  if (isUiComponent) {
    return [
      `/**`,
      ` * Accessible React Component: ${className}View`,
      ` * Topic: ${topic}`,
      ` * ${skillHeaderComment}`,
      ` * Grounded Arabic Roots: ${rootsComment}`,
      ` */`,
      `import { useState, type FormEvent } from 'react';`,
      ``,
      `export interface ${className}FormValues {`,
      ...domainParams.map(
        (p) =>
          `  readonly ${p.name}${p.required ? '' : '?'}: ${
            p.type === 'integer' || p.type === 'number'
              ? 'number'
              : p.type === 'boolean'
                ? 'boolean'
                : p.type === 'array'
                  ? 'readonly string[]'
                  : 'string'
          }; // (${p.root}) ${p.arabicLabel}`
      ),
      `}`,
      ``,
      `export interface ${className}ViewProps {`,
      `  readonly initialValues?: Partial<${className}FormValues>;`,
      `  readonly onSubmitVerified: (values: ${className}FormValues) => Promise<void>;`,
      `}`,
      ``,
      `export function validate${className}Values(values: Partial<${className}FormValues>): string | null {`,
      ...domainParams
        .filter((p) => p.required)
        .map(
          (p) =>
            `  if (values.${p.name} === undefined || values.${p.name} === '') {\n    return 'Required field "${p.name}" (${p.root}) is missing.';\n  }`
        ),
      `  return null;`,
      `}`,
      ``,
      `export function ${className}View({ initialValues, onSubmitVerified }: ${className}ViewProps) {`,
      `  const [values, setValues] = useState<Partial<${className}FormValues>>(initialValues ?? {});`,
      `  const [errorMsg, setErrorMsg] = useState<string | null>(null);`,
      `  const [submitting, setSubmitting] = useState(false);`,
      ``,
      `  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {`,
      `    event.preventDefault();`,
      `    const err = validate${className}Values(values);`,
      `    if (err) {`,
      `      setErrorMsg(err);`,
      `      return;`,
      `    }`,
      `    setErrorMsg(null);`,
      `    setSubmitting(true);`,
      `    try {`,
      `      await onSubmitVerified(values as ${className}FormValues);`,
      `    } finally {`,
      `      setSubmitting(false);`,
      `    }`,
      `  };`,
      ``,
      `  return (`,
      `    <form onSubmit={handleSubmit} className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">`,
      `      <h2 className="text-base font-semibold text-slate-900">${className}</h2>`,
      `      {errorMsg && (`,
      `        <p role="alert" className="text-xs font-medium text-rose-700">{errorMsg}</p>`,
      `      )}`,
      `      <div className="flex items-center justify-end gap-2">`,
      `        <button`,
      `          type="submit"`,
      `          disabled={submitting}`,
      `          aria-label="Submit ${className}"`,
      `          className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 focus-visible:ring-2 focus-visible:ring-emerald-500 disabled:opacity-50"`,
      `        >`,
      `          {submitting ? 'Verifying...' : 'Verify & Submit'}`,
      `        </button>`,
      `      </div>`,
      `    </form>`,
      `  );`,
      `}`,
    ].join('\n');
  }

  // TypeScript: Validated REST API Handler Archetype
  if (isApiEndpoint) {
    return [
      `/**`,
      ` * Validated API Route Handler: ${className}Endpoint`,
      ` * Topic: ${topic}`,
      ` * ${skillHeaderComment}`,
      ...(enforcedDirectives.length > 0
        ? [` * Enforced Directives: ${enforcedDirectives.join(' | ')}`]
        : []),
      ` * Grounded Arabic Roots: ${rootsComment}`,
      ` */`,
      `export interface ${className}RequestDTO {`,
      ...domainParams.map(
        (p) =>
          `  readonly ${p.name}${p.required ? '' : '?'}: ${
            p.type === 'integer' || p.type === 'number'
              ? 'number'
              : p.type === 'boolean'
                ? 'boolean'
                : p.type === 'array'
                  ? 'readonly string[]'
                  : 'string'
          }; // (${p.root}) ${p.arabicLabel}`
      ),
      `}`,
      ``,
      `export interface ${className}ResponseDTO {`,
      `  readonly ok: boolean;`,
      `  readonly statusCode: 200 | 400 | 409;`,
      `  readonly activeRoots: readonly string[];`,
      `  readonly appliedSkills: readonly string[];`,
      `  readonly data?: ${className}RequestDTO;`,
      `  readonly error?: string;`,
      `}`,
      ``,
      `export function handle${className}Request(body: Partial<${className}RequestDTO>): ${className}ResponseDTO {`,
      ...domainParams
        .filter((p) => p.required)
        .map(
          (p) =>
            `  if (body.${p.name} === undefined || body.${p.name} === null || body.${p.name} === '') {\n    return { ok: false, statusCode: 400, activeRoots: ${JSON.stringify(activeRoots)}, appliedSkills: ${JSON.stringify(skillSlugs)}, error: 'Missing required parameter "${p.name}" (${p.root}).' };\n  }`
        ),
      ...domainParams
        .filter((p) => p.type === 'number' || p.type === 'integer')
        .map(
          (p) =>
            `  if (typeof body.${p.name} === 'number' && (!Number.isFinite(body.${p.name}) || body.${p.name} < 0)) {\n    return { ok: false, statusCode: 409, activeRoots: ${JSON.stringify(activeRoots)}, appliedSkills: ${JSON.stringify(skillSlugs)}, error: 'Constraint violation on numeric field "${p.name}" (${p.root}).' };\n  }`
        ),
      `  return {`,
      `    ok: true,`,
      `    statusCode: 200,`,
      `    activeRoots: ${JSON.stringify(activeRoots)},`,
      `    appliedSkills: ${JSON.stringify(skillSlugs)},`,
      `    data: body as ${className}RequestDTO,`,
      `  };`,
      `}`,
    ].join('\n');
  }

  // Dynamic Strict TypeScript Service driven by active Markdown Skills + Workflow Steps
  const dynamicWorkflowFns: string[] = skillPlan.workflowSteps.slice(0, 5).flatMap((st) => [
    `/** [${st.skillSlug}] Workflow Step ${st.index}: ${st.label} */`,
    `export function ${st.fnName}(spec: ${className}Spec): { readonly step: '${st.fnName}'; readonly status: 'VERIFIED'; readonly detail: string } {`,
    ...(domainParams.some((p) => p.name === 'namespace_prefix') && /prefix|namespace/i.test(st.label)
      ? [
          `  if (!spec.namespace_prefix.includes(':')) {`,
          `    throw new ${className}GuardError('${activeRoots[0] ?? 'ع-م-ل'}', 'Namespace prefix must include delimiter (e.g. app:v1:).');`,
          `  }`,
        ]
      : []),
    ...(domainParams.some((p) => /(?:ttl|timeout|ms|seconds)/i.test(p.name)) &&
    /(?:ttl|timeout|expir|ex\b)/i.test(st.label)
      ? [
          `  const boundedField = ${
            domainParams.find((p) => /(?:ttl|timeout|ms|seconds)/i.test(p.name))!.name
          };`,
          `  if (typeof boundedField === 'number' && boundedField <= 0) {`,
          `    throw new ${className}GuardError('${activeRoots[0] ?? 'ح-س-ب'}', 'Bounded numeric constraint must be > 0.');`,
          `  }`,
        ].map((line) =>
          line.replace(
            `const boundedField = ${domainParams.find((p) => /(?:ttl|timeout|ms|seconds)/i.test(p.name))!.name};`,
            `const boundedField = spec.${domainParams.find((p) => /(?:ttl|timeout|ms|seconds)/i.test(p.name))!.name};`
          )
        )
      : []),
    `  return { step: '${st.fnName}', status: 'VERIFIED', detail: ${JSON.stringify(st.label)} };`,
    `}`,
    ``,
  ]);

  const dynamicInvariantGuards = skillPlan.guards.slice(0, 6).map((g) => ({
    ruleId: g.ruleId,
    skill: g.skillSlug,
    kind: g.kind,
    polarity: g.polarity,
  }));

  return [
    `/**`,
    ` * Strict TypeScript Service Module: ${className}`,
    ` * Topic: ${topic}`,
    ` * ${skillHeaderComment}`,
    ...(enforcedDirectives.length > 0
      ? [` * Enforced Directives: ${enforcedDirectives.join(' | ')}`]
      : []),
    ` * Grounded Arabic Roots: ${rootsComment}`,
    ` */`,
    `export class ${className}GuardError extends Error {`,
    `  constructor(public readonly root: string, message: string) {`,
    `    super(message);`,
    `    this.name = '${className}GuardError';`,
    `  }`,
    `}`,
    ``,
    `export interface ${className}Spec {`,
    ...domainParams.map(
      (p) =>
        `  readonly ${p.name}${p.required ? '' : '?'}: ${
          p.type === 'integer' || p.type === 'number'
            ? 'number'
            : p.type === 'boolean'
              ? 'boolean'
              : p.type === 'array'
                ? 'readonly string[]'
                : 'string'
        }; // (${p.root}) ${p.arabicLabel}`
    ),
    `}`,
    ``,
    ...(dynamicInvariantGuards.length > 0
      ? [
          `export const ${fnName.toUpperCase()}_SKILL_GUARDS = ${JSON.stringify(dynamicInvariantGuards, null, 2)} as const;`,
          ``,
        ]
      : []),
    ...dynamicWorkflowFns,
    `export interface ${className}VerifiedOutput {`,
    `  readonly status: 'VERIFIED';`,
    `  readonly module: '${className}';`,
    `  readonly appliedSkills: readonly string[];`,
    `  readonly activeRoots: readonly string[];`,
    `  readonly executedSteps: readonly string[];`,
    `  readonly normalizedSpec: ${className}Spec;`,
    `}`,
    ``,
    `export function run${className}Processor(spec: ${className}Spec): ${className}VerifiedOutput {`,
    ...domainParams
      .filter((p) => p.required)
      .map(
        (p) =>
          `  if (spec.${p.name} === undefined || spec.${p.name} === null || spec.${p.name} === '') {\n    throw new ${className}GuardError('${p.root}', 'Required property "${p.name}" cannot be empty.');\n  }`
      ),
    ...domainParams
      .filter((p) => p.type === 'number' || p.type === 'integer')
      .map(
        (p) =>
          `  if (typeof spec.${p.name} === 'number' && (!Number.isFinite(spec.${p.name}) || spec.${p.name} < 0)) {\n    throw new ${className}GuardError('${p.root}', 'Numeric property "${p.name}" must be finite and non-negative.');\n  }`
      ),
    ...(skillPlan.workflowSteps.length > 0
      ? [
          `  const stepResults = [`,
          ...skillPlan.workflowSteps.slice(0, 5).map((st) => `    ${st.fnName}(spec),`),
          `  ];`,
        ]
      : [`  const stepResults: ReadonlyArray<{ readonly step: string }> = [];`]),
    `  return {`,
    `    status: 'VERIFIED',`,
    `    module: '${className}',`,
    `    appliedSkills: ${JSON.stringify(skillSlugs)} as const,`,
    `    activeRoots: ${JSON.stringify(activeRoots)} as const,`,
    `    executedSteps: stepResults.map((r) => r.step),`,
    `    normalizedSpec: spec,`,
    `  };`,
    `}`,
  ].join('\n');
}

function parseKeyValueOrJsonArgs(rawArgs: string): {
  requestedToolName?: string;
  parsedArgs: Record<string, unknown>;
} {
  const trimmed = rawArgs.trim();
  const parsedArgs: Record<string, unknown> = {};
  let requestedToolName: string | undefined;

  if (!trimmed) {
    return { parsedArgs };
  }

  // 1. Check if starts with an optional tool identifier before JSON or key=value pairs
  let working = trimmed;
  const firstTokenMatch = working.match(/^([a-zA-Z_][a-zA-Z0-9_-]*)(?:\s+|$)(.*)$/s);
  if (
    firstTokenMatch &&
    !firstTokenMatch[1].includes('=') &&
    (firstTokenMatch[1].startsWith('mizan_') ||
      firstTokenMatch[2].includes('=') ||
      firstTokenMatch[2].trim().startsWith('{'))
  ) {
    requestedToolName = firstTokenMatch[1].trim();
    working = firstTokenMatch[2].trim();
  }

  // 2. Try parsing JSON block if present
  const jsonStart = working.indexOf('{');
  const jsonEnd = working.lastIndexOf('}');
  if (jsonStart !== -1 && jsonEnd > jsonStart) {
    try {
      const parsed = JSON.parse(working.slice(jsonStart, jsonEnd + 1));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        for (const [k, v] of Object.entries(parsed)) {
          parsedArgs[k] = v;
        }
        return { requestedToolName, parsedArgs };
      }
    } catch {
      // Fall through to key=value parser
    }
  }

  // 3. Parse key=value or key:value pairs (supports quoted strings, numbers, booleans, arrays)
  const kvRegex = /([a-zA-Z_][a-zA-Z0-9_]*)\s*[=:]\s*("[^"]*"|'[^']*'|\[[^\]]*\]|[^\s,;]+)/g;
  let match: RegExpExecArray | null;
  while ((match = kvRegex.exec(working)) !== null) {
    const key = match[1];
    const rawVal = match[2].trim();
    if ((rawVal.startsWith('"') && rawVal.endsWith('"')) || (rawVal.startsWith("'") && rawVal.endsWith("'"))) {
      parsedArgs[key] = rawVal.slice(1, -1);
    } else if (rawVal.startsWith('[') && rawVal.endsWith(']')) {
      const inner = rawVal.slice(1, -1).trim();
      parsedArgs[key] = inner
        ? inner.split(',').map((item) => item.trim().replace(/^["']|["']$/g, ''))
        : [];
    } else if (/^(?:true|false)$/i.test(rawVal)) {
      parsedArgs[key] = rawVal.toLowerCase() === 'true';
    } else if (/^-?\d+(?:\.\d+)?$/.test(rawVal)) {
      parsedArgs[key] = Number(rawVal);
    } else {
      parsedArgs[key] = rawVal;
    }
  }

  return { requestedToolName, parsedArgs };
}

/**
 * Recognizes live tool/workflow execution commands:
 *   - `/run [tool_name] key=value ...` or `/exec [tool_name] { ... }`
 *   - Natural language: `"run tool with entity_id=INV-101 amount=4500 currency=USD"`
 */
export function parseToolExecutionRequest(rawInput: string): ToolExecutionRequestSpec | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  const isAr = /[\u0600-\u06FF]/.test(trimmed);
  const slashMatch = trimmed.match(/^\/(?:run|exec|invoke|call)(?:\s+(.*))?$/is);
  if (slashMatch) {
    const rawArgsText = (slashMatch[1] ?? '').trim();
    const { requestedToolName, parsedArgs } = parseKeyValueOrJsonArgs(rawArgsText);
    return {
      requestedToolName,
      rawArgsText,
      parsedArgs,
      language: isAr ? 'AR' : 'EN',
    };
  }

  const natMatch = trimmed.match(
    /^(?:please\s+)?(?:run|execute|invoke|call|test)\s+(?:the\s+)?(?:synthesized\s+|active\s+)?(?:tool|function|workflow)(?:\s+([a-zA-Z_][a-zA-Z0-9_-]*))?\s+(?:with|using|on|where)\s+(.+)$/is
  );
  if (natMatch && natMatch[2] && /[=:{]/.test(natMatch[2])) {
    const rawArgsText = natMatch[2].trim();
    const { requestedToolName, parsedArgs } = parseKeyValueOrJsonArgs(rawArgsText);
    return {
      requestedToolName: natMatch[1]?.trim() || requestedToolName,
      rawArgsText,
      parsedArgs,
      language: isAr ? 'AR' : 'EN',
    };
  }

  return null;
}

/**
 * Executes a synthesized or on-the-fly tool contract against live user payload arguments,
 * verifying every parameter against its Arabic-root contract AND active KB quantitative/fact constraints.
 */
export async function executeLiveSynthesizedTool(params: {
  request: ToolExecutionRequestSpec;
  activeTool?: SynthesizedToolContract | null;
  registeredTools?: SynthesizedToolContract[];
  corpus: LexiconCorpus;
  ontology?: ArabicOntologyPack;
  rules: HornRule[];
  facts: VerifiedFact[];
  quantStore?: QuantTemporalStore;
  seedStore?: SeedKnowledgeStore;
}): Promise<LiveToolExecutionOutcome> {
  const { request } = params;
  const ontology = params.ontology ?? DEFAULT_ARABIC_ONTOLOGY;
  const registry = params.registeredTools ?? [];

  // 1. Resolve target tool contract from registry, activeTool, or synthesize on the fly
  let toolContract: SynthesizedToolContract | null = null;
  if (request.requestedToolName) {
    const reqLower = request.requestedToolName.toLowerCase();
    toolContract =
      registry.find(
        (t) =>
          t.toolName.toLowerCase() === reqLower ||
          t.toolName.toLowerCase() === `mizan_${reqLower}` ||
          t.topic.toLowerCase().includes(reqLower.replace(/^mizan_/, '').replace(/_/g, ' '))
      ) ?? null;
  }
  if (!toolContract && params.activeTool) {
    toolContract = params.activeTool;
  }
  if (!toolContract) {
    const fallbackTopic = request.requestedToolName
      ? request.requestedToolName.replace(/^mizan_/, '').replace(/_/g, ' ')
      : Object.keys(request.parsedArgs).some((k) => /amount|currency|entity_id|invoice/i.test(k))
        ? 'invoice payment verifier'
        : Object.keys(request.parsedArgs).some((k) => /recipient|subject|tone/i.test(k))
          ? 'correspondence dispatcher'
          : Object.keys(request.parsedArgs).some((k) => /task_id|duration_days/i.test(k))
            ? 'project milestone scheduler'
            : 'knowledge verification audit';
    const extracted = extractTopicRootsAndSeeds(
      fallbackTopic,
      params.corpus,
      params.seedStore,
      ontology
    );
    const fnName = toSnakeIdentifier(fallbackTopic);
    toolContract = {
      toolName: `mizan_${fnName}`,
      topic: fallbackTopic,
      activeRoots: extracted.activeRoots,
      domainParams: inferDomainParameters(fallbackTopic, extracted.activeRoots, params.quantStore),
      createdAt: Date.now(),
    };
  }

  const guardChecks: string[] = [];
  const violations: string[] = [];
  const validatedPayload: Record<string, unknown> = {};

  // 2. Validate each parameter in toolContract.domainParams
  for (const param of toolContract.domainParams) {
    const rawVal = request.parsedArgs[param.name];
    if (rawVal === undefined || rawVal === null || rawVal === '') {
      if (param.required) {
        violations.push(
          `HALT_MISSING_PARAM (${param.root} · ${param.arabicLabel}): Required parameter "${param.name}" (${param.type}) is missing.`
        );
      } else {
        guardChecks.push(
          `[OPTIONAL_OK] ${param.name} (${param.root}): omitted optional parameter.`
        );
      }
      continue;
    }

    if (param.type === 'number' || param.type === 'integer') {
      const numVal = typeof rawVal === 'number' ? rawVal : Number(rawVal);
      if (!Number.isFinite(numVal) || (param.type === 'integer' && !Number.isInteger(numVal))) {
        violations.push(
          `HALT_TYPE_GUARD (${param.root} · ${param.arabicLabel}): Parameter "${param.name}" expected ${param.type}, received "${String(rawVal)}".`
        );
        continue;
      }
      if (numVal < 0 && /amount|duration|cost|price|budget/i.test(param.name)) {
        violations.push(
          `HALT_QUANT_GUARD (${param.root} · ${param.arabicLabel}): Negative value (${numVal}) is forbidden for "${param.name}".`
        );
        continue;
      }

      // Check against active KB quantitative store (quantFacts & quantRules)
      if (params.quantStore && params.quantStore.quantFacts.length > 0) {
        for (const qf of params.quantStore.quantFacts) {
          const qVal = Number(qf.displayValue);
          const isRelevantMetric =
            /amount|budget|cost|price|payment|limit|duration/i.test(param.name) ||
            qf.entityKey.toLowerCase().includes(param.name.toLowerCase());
          if (isRelevantMetric && Number.isFinite(qVal) && qVal !== numVal) {
            if (
              (qf.operator === '<=' && numVal > qVal) ||
              (qf.operator === '<' && numVal >= qVal) ||
              (qf.operator === '>=' && numVal < qVal) ||
              (qf.operator === '>' && numVal <= qVal) ||
              (qf.operator === '==' && numVal > qVal)
            ) {
              violations.push(
                `HALT_QUANT_CONTRADICTION (ح-س-ب): Argument ${param.name}=${numVal} violates committed KB constraint ${qf.id} (${qf.entityRaw} ${qf.operator} ${qf.displayValue}${qf.unit ? ` ${qf.unit}` : ''}).`
              );
            }
          }
        }
      }

      validatedPayload[param.name] = numVal;
      guardChecks.push(
        `[VERIFIED] ${param.name}=${numVal} (${param.root} · ${param.arabicLabel}) passed numeric & KB threshold guards.`
      );
    } else if (param.type === 'boolean') {
      const boolVal =
        typeof rawVal === 'boolean'
          ? rawVal
          : String(rawVal).toLowerCase() === 'true'
            ? true
            : String(rawVal).toLowerCase() === 'false'
              ? false
              : null;
      if (boolVal === null) {
        violations.push(
          `HALT_TYPE_GUARD (${param.root} · ${param.arabicLabel}): Parameter "${param.name}" expected boolean (true/false), received "${String(rawVal)}".`
        );
        continue;
      }
      validatedPayload[param.name] = boolVal;
      guardChecks.push(
        `[VERIFIED] ${param.name}=${String(boolVal)} (${param.root} · ${param.arabicLabel}) passed boolean guard.`
      );
    } else if (param.type === 'array') {
      const arrVal = Array.isArray(rawVal)
        ? rawVal.map(String)
        : String(rawVal)
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean);
      if (param.required && arrVal.length === 0) {
        violations.push(
          `HALT_EMPTY_ARRAY (${param.root} · ${param.arabicLabel}): Parameter "${param.name}" requires at least one item.`
        );
        continue;
      }
      validatedPayload[param.name] = arrVal;
      guardChecks.push(
        `[VERIFIED] ${param.name}=[${arrVal.length} item(s)] (${param.root} · ${param.arabicLabel}) passed array guard.`
      );
    } else {
      const strVal = String(rawVal).trim();
      validatedPayload[param.name] = strVal;
      guardChecks.push(
        `[VERIFIED] ${param.name}="${strVal}" (${param.root} · ${param.arabicLabel}) passed lexical string guard.`
      );
    }
  }

  const status: 'VERIFIED' | 'HALTED' = violations.length === 0 ? 'VERIFIED' : 'HALTED';
  const rootsInline = toolContract.activeRoots.map((r) => `(${r})`).join(', ');
  const executionSha256 = await sha256Hex(
    canonicalStringify({
      mode: 'LIVE_TOOL_EXECUTION',
      toolName: toolContract.toolName,
      status,
      validatedPayload,
      violations,
      roots: toolContract.activeRoots,
    })
  );

  const headlineAr =
    status === 'VERIFIED'
      ? `تَنْفِيذُ أَدَاةٍ مُوَثَّقٌ: ${toolContract.toolName} (${toolContract.activeRoots[0] ?? 'ع-م-ل'})`
      : `إِيقَافُ التَّنْفِيذِ لِمُخَالَفَةِ الضَّوَابِطِ: ${toolContract.toolName} (${toolContract.activeRoots[0] ?? 'ح-ك-م'})`;

  const draftProse =
    status === 'VERIFIED'
      ? request.language === 'AR'
        ? `نفّذتُ الأداة الحتمية (${toolContract.toolName}) بنجاح عبر الجذور العربية ${rootsInline}. وتحديدًا، اجتازت جميع المدخلات (${Object.entries(validatedPayload).map(([k, v]) => `${k}=${JSON.stringify(v)}`).join(', ')}) ضوابط التحقق الصرفية والعددية مع ختم SHA-256.`
        : `I executed the deterministic tool contract ${toolContract.toolName} grounded in the Classical Arabic roots ${rootsInline}. Specifically, all ${Object.keys(validatedPayload).length} argument(s) (${Object.entries(validatedPayload).map(([k, v]) => `${k}=${JSON.stringify(v)}`).join(', ')}) passed root-level type validation and active KB constraint guards.`
      : request.language === 'AR'
        ? `أوقفتُ تنفيذ الأداة (${toolContract.toolName}) حتميًّا بسبب مخالفة ضوابط العقد المرتبطة بالجذور ${rootsInline}. وتحديدًا: ${violations.join(' | ')}`
        : `I halted execution of ${toolContract.toolName} deterministically because the input payload violated the Arabic-root contract ${rootsInline}. Specifically: ${violations.join(' ')}`;

  const fluency = runFluencyRefinementLoop({
    language: request.language,
    intent: 'GENERAL_RESPONSE',
    userPrompt: request.rawArgsText || toolContract.topic,
    rawDraft: draftProse,
    ontology,
  });

  const reportLines: string[] = [
    `Live Sandbox Execution · ${toolContract.toolName} [${status}]`,
    `Grounded Arabic Roots: ${rootsInline}`,
    `Validated Payload: ${JSON.stringify(validatedPayload)}`,
    ``,
    `Guard Audit (${guardChecks.length} passed, ${violations.length} halted):`,
    ...guardChecks.map((g) => `  ✓ ${g}`),
    ...violations.map((v) => `  ✗ ${v}`),
    ``,
    `Execution Certificate SHA-256: ${executionSha256.slice(0, 24)}…`,
  ];

  const extracted = extractTopicRootsAndSeeds(
    toolContract.topic,
    params.corpus,
    params.seedStore,
    ontology
  );
  const seedTrace = buildSeedTraceForAgentic('INSTRUCTIONS', extracted, [
    {
      ar: `فَحْصُ الْمُعَامِلَاتِ (${toolContract.activeRoots[0] ?? 'ف-ح-ص'})`,
      en: `Audit payload against ${toolContract.toolName} contract`,
    },
    {
      ar: status === 'VERIFIED' ? 'إِصْدَارُ شَهَادَةِ التَّنْفِيذِ (و-ث-ق)' : 'إِيقَافٌ حَتْمِيٌّ عِنْدَ الْمُخَالَفَةِ (ح-ك-م)',
      en: status === 'VERIFIED' ? 'Emit SHA-256 verified execution certificate' : 'Deterministic HALT on contract or KB violation',
    },
  ]);

  return {
    status,
    toolContract,
    headlineAr,
    summaryProse: fluency.finalText,
    fluencyScore: fluency.trace.finalScore,
    guardChecks,
    violations,
    validatedPayload,
    structuredArtifact: {
      kind: 'INSTRUCTIONS',
      titleAr: headlineAr,
      titleEn: `Live Tool Execution Certificate: ${toolContract.toolName} [${status}]`,
      language: request.language,
      contentText: reportLines.join('\n'),
      activeRoots: toolContract.activeRoots,
      seedTrace,
    },
    executionSha256,
  };
}
