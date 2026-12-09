/**
 * Mīzān Slash-Command Registry, Help Generator & Fuzzy Suggestion Router
 *
 * Ensures `/help`, `/benchmark`, and typos/unknown `/commands` never fall through
 * into English syntactic compilation, always returning structured guidance.
 */

export interface SlashCommandEntry {
  command: string;
  aliases: string[];
  category: 'Arabic Core & KB' | 'Neural & Distillation' | 'Code, AST & .md Skills' | 'Agent, Web & Benchmarks';
  usage: string;
  description: string;
}

export const MIZAN_SLASH_COMMANDS: ReadonlyArray<SlashCommandEntry> = [
  {
    command: '/help',
    aliases: ['/commands', '/?'],
    category: 'Agent, Web & Benchmarks',
    usage: '/help',
    description: 'List all verified Mīzān slash commands and capabilities.',
  },
  {
    command: '/benchmark',
    aliases: ['/bench', '/fluency-bench', '/fluency-benchmark', '/benchmark-fluency'],
    category: 'Agent, Web & Benchmarks',
    usage: '/benchmark',
    description: 'Run the deterministic Frontier Reasoning (10 cases) + Conversational Fluency benchmark suite.',
  },
  {
    command: '/distill',
    aliases: ['/pretrain', '/curriculum'],
    category: 'Neural & Distillation',
    usage: '/distill [epochs] [topic]',
    description: 'Distill the bilingual morphological, ontology, and skill curriculum into factored CPU neural weights.',
  },
  {
    command: '/neural',
    aliases: ['/generate', '/gen', '/sample'],
    category: 'Neural & Distillation',
    usage: '/neural <prompt>',
    description: 'Decode with the factored Root-Graph Transformer using verifier-guided constrained beam search.',
  },
  {
    command: '/train',
    aliases: ['/learn'],
    category: 'Neural & Distillation',
    usage: '/train <sentences>',
    description: 'Train the live CPU Root-Graph Transformer on custom Arabic or English text.',
  },
  {
    command: '/neural-stats',
    aliases: ['/weights', '/transformer', '/nn'],
    category: 'Neural & Distillation',
    usage: '/neural-stats',
    description: 'Inspect neural parameter count, factored root/pattern buckets, training loss, and SHA-256 seal.',
  },
  {
    command: '/loop',
    aliases: ['/develop', '/evolve'],
    category: 'Neural & Distillation',
    usage: '/loop develop [cycles] [topic]',
    description: 'Run the closed-loop neuro-symbolic self-development cycle with inductive Horn rule mining.',
  },
  {
    command: '/parse-ast',
    aliases: ['/ast', '/parse-ir'],
    category: 'Code, AST & .md Skills',
    usage: '/parse-ast <ts|sql|py|json|csv|table>',
    description: 'Tokenize & parse code or structured tables into typed AST diagnostics and Arabic Core IR claims.',
  },
  {
    command: '/compile',
    aliases: ['/code', '/codegen'],
    category: 'Code, AST & .md Skills',
    usage: '/compile <ts|react|python|sql> <spec>',
    description: 'Synthesize skill-compliant code verified against installed .md skills and security rules.',
  },
  {
    command: '/audit-code',
    aliases: ['/verify-code'],
    category: 'Code, AST & .md Skills',
    usage: '/audit-code <source code>',
    description: 'Audit code against AST syntax/security rules, installed .md skills, and active KB constraints.',
  },
  {
    command: '/skills',
    aliases: ['/skill-list', '/skill-install', '/skill-remove', '/skill-toggle'],
    category: 'Code, AST & .md Skills',
    usage: '/skills | /skill-install <SKILL.md>',
    description: 'Manage plug-and-play Markdown agent skills (.md / .mdc) loaded into code & reasoning pipelines.',
  },
  {
    command: '/agent',
    aliases: ['/run', '/workflow'],
    category: 'Agent, Web & Benchmarks',
    usage: '/agent <goal>',
    description: 'Execute a multi-step deterministic verification DAG workflow sealed with SHA-256.',
  },
  {
    command: '/web',
    aliases: ['/lookup', '/fetch'],
    category: 'Agent, Web & Benchmarks',
    usage: '/web <topic>',
    description: 'Fetch an allowlisted Source-of-Truth summary and ground claims into Classical Arabic IR.',
  },
  {
    command: '/github',
    aliases: ['/gh', '/connect-github', '/install-skill'],
    category: 'Agent, Web & Benchmarks',
    usage: '/github <https://github.com/owner[/repo[/blob/...]]>',
    description: 'Connect to any public GitHub org, repo, or SKILL.md/AGENTS.md file and auto-compile reactive guards.',
  },
  {
    command: '/github-audit',
    aliases: ['/gh-audit', '/github-file'],
    category: 'Code, AST & .md Skills',
    usage: '/github-audit <relative/file/path>',
    description: 'Fetch and audit a live file from the connected GitHub repository against its compiled rules.',
  },
  {
    command: '/craft',
    aliases: ['/inspect', '/photo', '/pdf', '/audio', '/zip', '/svg', '/ocr', '/mcp'],
    category: 'Agent, Web & Benchmarks',
    usage: '/craft <tools|goal|verify|inspect|svg.parse|svg.edit|svg.rasterize|vision.ocr|ground|mcp.bridge|mcp.call|photo.create|pdf.create|pipeline>',
    description: 'Run deterministic Eyes, Hands & Legs media, Image→SVG parser, Tiny OCR, Goal Planner, Multi-File Cross-Verifier & Craft MCP bridge tools.',
  },
  {
    command: '/exec',
    aliases: ['/run-js', '/exec-js', '/js'],
    category: 'Code, AST & .md Skills',
    usage: '/exec <javascript code>',
    description: 'Execute JavaScript inside the isolated server VM sandbox with stdout capture and SHA-256 sealing.',
  },
  {
    command: '/memory',
    aliases: ['/graph', '/status'],
    category: 'Arabic Core & KB',
    usage: '/memory',
    description: 'Audit persistent roots, grown seeds, verified facts, Horn rules, skills, and neural checkpoints.',
  },
  {
    command: '/kb',
    aliases: ['/facts', '/audit', '/rules'],
    category: 'Arabic Core & KB',
    usage: '/kb | /audit',
    description: 'Inspect committed SHA-256 facts or verify cryptographic integrity across the proof chain.',
  },
  {
    command: '/calc',
    aliases: ['/math'],
    category: 'Arabic Core & KB',
    usage: '/calc <expression>',
    description: 'Evaluate exact deterministic arithmetic with zero eval() and SHA-256 sealing.',
  },
];

export function isHelpCommand(rawInput: string): boolean {
  return /^\/(?:help|commands|\?)(?:\s|$)/i.test(rawInput.trim());
}

export function isCombinedBenchmarkCommand(rawInput: string): boolean {
  return /^\/(?:benchmark|bench|fluency[-_]?bench|fluency[-_]?benchmark|bench[-_]?fluency|benchmark[-_]?fluency)(?:\s|$)/i.test(
    rawInput.trim()
  );
}

export function formatHelpDirectoryText(): string {
  const groups = new Map<string, SlashCommandEntry[]>();
  for (const entry of MIZAN_SLASH_COMMANDS) {
    const list = groups.get(entry.category) ?? [];
    list.push(entry);
    groups.set(entry.category, list);
  }
  const lines: string[] = [
    'Mīzān Deterministic Command Reference (Zero-LLM · CPU · SHA-256 Verified):',
  ];
  for (const [cat, entries] of groups.entries()) {
    lines.push(`\n${cat}:`);
    for (const e of entries) {
      lines.push(`• ${e.usage} — ${e.description}`);
    }
  }
  lines.push(
    '\nNatural Input: Type Classical/Dialect Arabic or English facts/questions directly (e.g., "كَانَ الطَّالِبُ مُجْتَهِدًا", "The student wrote the lesson", "what the student was ?").'
  );
  return lines.join('\n');
}

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  return dp[m][n];
}

export function suggestClosestSlashCommands(rawInput: string, limit = 3): string[] {
  const token = rawInput.trim().split(/\s+/)[0]?.toLowerCase() ?? '';
  if (!token.startsWith('/')) return [];
  const candidates: Array<{ cmd: string; dist: number }> = [];
  for (const entry of MIZAN_SLASH_COMMANDS) {
    const names = [entry.command, ...entry.aliases];
    let best = Infinity;
    for (const nm of names) {
      const d = levenshtein(token, nm.toLowerCase());
      const prefixBonus = nm.toLowerCase().startsWith(token) || token.startsWith(nm.toLowerCase()) ? -1.5 : 0;
      best = Math.min(best, d + prefixBonus);
    }
    candidates.push({ cmd: entry.command, dist: best });
  }
  candidates.sort((a, b) => a.dist - b.dist);
  return candidates.slice(0, limit).map((c) => c.cmd);
}
