import { ArabicOntologyPack, DEFAULT_ARABIC_ONTOLOGY } from './arabicOntology';
import { BILINGUAL_DICTIONARY_ENTRIES, buildDictionaryEnrichedCorpus } from './dictionary';
import { DEFAULT_LEXICON, LexiconCorpus, stripDiacritics } from './lexicon';
import { canonicalStringify, sha256Hex } from './proof';
import { deriveTriliteralRootFromArabicSurface, extractWordSeeds } from './seedGenerator';
import { parseCodeAndStructuredIr } from './astIrParser';
import {
  compileDynamicSkillGuards,
  DynamicSkillGuard,
  evaluateDynamicSkillGuards,
} from './dynamicSkillCompiler';
export type { DynamicSkillGuard };

export interface SkillMdFrontmatter {
  name: string;
  description: string;
  license?: string;
  compatibility?: string;
  allowedTools: string[];
  globs: string[];
  alwaysApply: boolean;
  tags: string[];
  roots: string[];
  dialect?: string;
  language?: string;
  version?: string;
  metadata: Record<string, string>;
}

export interface SkillMdRuleDirective {
  id: string;
  polarity: 'MUST' | 'PREFER' | 'NEVER';
  text: string;
  keywords: string[];
  antiPatternReSource?: string;
}

export interface SkillMdCodeSnippet {
  language: string;
  code: string;
  purpose: 'example' | 'antipattern' | 'template';
}

export interface InstalledMarkdownSkill {
  id: string;
  slug: string;
  name: string;
  description: string;
  enabled: boolean;
  sourceKind: 'BUILTIN' | 'USER_MD' | 'GENERATED';
  format: 'AGENT_SKILL_MD' | 'CURSOR_MDC' | 'MIZAN_SKILL_MD';
  frontmatter: SkillMdFrontmatter;
  headings: string[];
  workflowSteps: string[];
  checklistItems: string[];
  directives: SkillMdRuleDirective[];
  compiledGuards?: DynamicSkillGuard[];
  codeSnippets: SkillMdCodeSnippet[];
  activeRoots: string[];
  rawMarkdown: string;
  sha256: string;
  installedAt: number;
}

export interface SkillMatchResult {
  skill: InstalledMarkdownSkill;
  score: number;
  matchReasons: string[];
}

export interface SkillAuditViolation {
  skillSlug: string;
  ruleId: string;
  severity: 'HIGH' | 'MEDIUM';
  ruleText: string;
  detail: string;
  lineNumber?: number;
}

export interface SkillComplianceAudit {
  status: 'PASSED' | 'VIOLATIONS_FOUND';
  checkedSkills: string[];
  passedChecks: string[];
  violations: SkillAuditViolation[];
  auditSha256: string;
}

export type SkillRegistryCommand =
  | { kind: 'LIST' }
  | { kind: 'INSTALL'; rawMarkdown: string }
  | { kind: 'ENABLE'; slug: string }
  | { kind: 'DISABLE'; slug: string }
  | { kind: 'REMOVE'; slug: string }
  | { kind: 'AUDIT_CODE'; code: string; languageHint?: string };

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'into', 'that', 'this', 'use', 'when', 'always',
  'never', 'must', 'should', 'avoid', 'all', 'any', 'are', 'not', 'only', 'over',
  'code', 'file', 'files', 'user', 'app', 'your', 'you', 'will', 'can', 'every',
  'make', 'keep', 'ensure', 'check', 'before', 'after', 'each', 'using', 'without',
]);

function normalizeSlug(raw: string): string {
  const slug = raw
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\u0600-\u06FF_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'custom-skill';
}

function unquoteYamlValue(raw: string): string {
  const s = raw.trim();
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    return s.slice(1, -1);
  }
  return s;
}

function splitYamlList(raw: string): string[] {
  const cleaned = raw.trim();
  if (cleaned.startsWith('[') && cleaned.endsWith(']')) {
    return cleaned
      .slice(1, -1)
      .split(',')
      .map((s) => unquoteYamlValue(s))
      .filter(Boolean);
  }
  return cleaned
    .split(',')
    .map((s) => unquoteYamlValue(s))
    .filter(Boolean);
}

/**
 * Parses YAML frontmatter supporting folded (`>-`, `>`), literal (`|`, `|-`),
 * inline/block lists, and nested `metadata:` key-value maps used across modern
 * Agent Skills (`SKILL.md`), Cursor `.mdc`, Claude Code, and Gemini CLI skills.
 */
function parseYamlFrontmatterBlock(yamlText: string): {
  scalar: Record<string, string>;
  lists: Record<string, string[]>;
  metadata: Record<string, string>;
} {
  const scalar: Record<string, string> = {};
  const lists: Record<string, string[]> = {};
  const metadata: Record<string, string> = {};

  const lines = yamlText.replace(/\r\n/g, '\n').split('\n');
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim() || line.trim().startsWith('#')) {
      i++;
      continue;
    }

    const keyMatch = line.match(/^([a-zA-Z0-9_-]+)\s*:\s*(.*)$/);
    if (!keyMatch) {
      i++;
      continue;
    }

    const key = keyMatch[1].trim();
    const rest = keyMatch[2].trim();

    // Multiline folded/literal block (>- / > / | / |-)
    if (rest === '>-' || rest === '>' || rest === '|' || rest === '|-') {
      const folded = rest.startsWith('>');
      const blockLines: string[] = [];
      i++;
      while (i < lines.length) {
        const nextLine = lines[i];
        if (!nextLine.trim()) {
          blockLines.push('');
          i++;
          continue;
        }
        if (!/^[ \t]+/.test(nextLine)) break;
        blockLines.push(nextLine.trim());
        i++;
      }
      scalar[key] = folded
        ? blockLines.filter(Boolean).join(' ').replace(/\s+/g, ' ').trim()
        : blockLines.join('\n').trim();
      continue;
    }

    // Inline list `[a, b]`
    if (rest.startsWith('[') && rest.endsWith(']')) {
      lists[key] = splitYamlList(rest);
      i++;
      continue;
    }

    // Empty rest => indented block list (`- item`) or nested map (`metadata:`)
    if (!rest) {
      const arrItems: string[] = [];
      let isNestedMap = false;
      i++;
      while (i < lines.length) {
        const nextLine = lines[i];
        if (!nextLine.trim()) {
          i++;
          continue;
        }
        if (!/^[ \t]+/.test(nextLine)) break;
        const trimmedSub = nextLine.trim();
        const bullet = trimmedSub.match(/^-\s+(.*)$/);
        if (bullet) {
          arrItems.push(unquoteYamlValue(bullet[1]));
        } else {
          const kv = trimmedSub.match(/^([a-zA-Z0-9_-]+)\s*:\s*(.+)$/);
          if (kv) {
            isNestedMap = true;
            if (key === 'metadata') {
              metadata[kv[1].trim()] = unquoteYamlValue(kv[2]);
            } else {
              scalar[`${key}.${kv[1].trim()}`] = unquoteYamlValue(kv[2]);
            }
          }
        }
        i++;
      }
      if (!isNestedMap && arrItems.length > 0) {
        lists[key] = arrItems;
      }
      continue;
    }

    scalar[key] = unquoteYamlValue(rest);
    i++;
  }

  return { scalar, lists, metadata };
}

const SHORT_DOMAIN_TOKENS = new Set(['ui', 'ux', 'ts', 'js', 'py', 'db', 'ar', 'en', '3d', '2d', 'ai']);

function extractKeywordsFromText(text: string): string[] {
  const tokens = text
    .toLowerCase()
    .replace(/[^a-z0-9\u0600-\u06FF_-]+/g, ' ')
    .split(/\s+/)
    .filter((w) => (w.length >= 3 || SHORT_DOMAIN_TOKENS.has(w)) && !STOP_WORDS.has(w));
  return Array.from(new Set(tokens)).slice(0, 14);
}

/**
 * Joins wrapped continuation lines onto their parent Markdown bullet/numbered/checklist
 * item so multi-line directives in real-world SKILL.md files retain all backticked tokens.
 */
function coalesceMarkdownLines(bodyNoCode: string): string[] {
  const out: string[] = [];
  for (const rawLine of bodyNoCode.split('\n')) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    // Skip Markdown table separator lines
    if (/^[:|\-\s]+$/.test(trimmed)) continue;

    const isHeading = /^#{1,4}\s+/.test(trimmed);
    const isListItem = /^(?:[-*]|\d+\.)\s+/.test(trimmed);
    const isIndentedContinuation = /^[ \t]+\S/.test(rawLine) && !isListItem && !isHeading && !trimmed.startsWith('|');

    if (isIndentedContinuation && out.length > 0 && !/^#{1,4}\s+/.test(out[out.length - 1])) {
      out[out.length - 1] = `${out[out.length - 1]} ${trimmed}`;
    } else {
      out.push(trimmed);
    }
  }
  return out;
}

/**
 * Parses ANY modern AI Markdown Skill (`SKILL.md`, Cursor `.mdc`, Claude/Gemini/Codex skill)
 * into a structured, Arabic-root grounded, SHA-256 sealed `InstalledMarkdownSkill`.
 */
export async function parseMarkdownSkill(params: {
  rawMarkdown: string;
  corpus?: LexiconCorpus;
  ontology?: ArabicOntologyPack;
  sourceKind?: InstalledMarkdownSkill['sourceKind'];
  fallbackName?: string;
}): Promise<InstalledMarkdownSkill>;
export async function parseMarkdownSkill(
  rawMarkdown: string,
  options?: {
    corpus?: LexiconCorpus;
    ontology?: ArabicOntologyPack;
    sourceKind?: InstalledMarkdownSkill['sourceKind'];
    fallbackName?: string;
  }
): Promise<InstalledMarkdownSkill>;
export async function parseMarkdownSkill(
  rawOrParams:
    | string
    | {
        rawMarkdown: string;
        corpus?: LexiconCorpus;
        ontology?: ArabicOntologyPack;
        sourceKind?: InstalledMarkdownSkill['sourceKind'];
        fallbackName?: string;
      },
  optionsArg?: {
    corpus?: LexiconCorpus;
    ontology?: ArabicOntologyPack;
    sourceKind?: InstalledMarkdownSkill['sourceKind'];
    fallbackName?: string;
  }
): Promise<InstalledMarkdownSkill> {
  const params =
    typeof rawOrParams === 'string'
      ? {
          rawMarkdown: rawOrParams,
          corpus: optionsArg?.corpus,
          ontology: optionsArg?.ontology,
          sourceKind: optionsArg?.sourceKind,
          fallbackName: optionsArg?.fallbackName,
        }
      : rawOrParams;
  const raw = (params.rawMarkdown ?? '').replace(/\r\n/g, '\n').trim();
  const corpus = buildDictionaryEnrichedCorpus(params.corpus ?? DEFAULT_LEXICON);

  let yamlBlock = '';
  let body = raw;
  const fmMatch = raw.match(/^---\s*\n([\s\S]*?)\n---\s*\n?([\s\S]*)$/);
  if (fmMatch) {
    yamlBlock = fmMatch[1];
    body = fmMatch[2].trim();
  }

  const { scalar, lists, metadata } = yamlBlock
    ? parseYamlFrontmatterBlock(yamlBlock)
    : { scalar: {}, lists: {}, metadata: {} };

  const bodyClean = body.replace(/<!--[\s\S]*?-->/g, '').trim();
  const headingTitle = bodyClean.match(/^#\s+(.+)$/m)?.[1]?.trim();
  const name =
    scalar.name ||
    headingTitle?.replace(/^Skill:\s*/i, '').trim() ||
    params.fallbackName ||
    'Custom Markdown Skill';
  const slug = normalizeSlug(scalar.slug || scalar.name || name);

  // Extract first non-heading prose paragraph as description fallback
  const firstPara = bodyClean
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .find((p) => p && !p.startsWith('#') && !p.startsWith('```') && !p.startsWith('-') && !/^\d+\./.test(p));

  const description =
    scalar.description ||
    firstPara?.slice(0, 260) ||
    `Installed Markdown skill (${name}).`;

  const allowedTools = lists['allowed-tools'] ??
    lists.allowedTools ??
    (scalar['allowed-tools'] ? splitYamlList(scalar['allowed-tools']) : []);
  const globs = lists.globs ?? (scalar.globs ? splitYamlList(scalar.globs) : []);
  const alwaysApply =
    scalar.alwaysApply?.toLowerCase() === 'true' ||
    scalar['always-apply']?.toLowerCase() === 'true';
  const tags = lists.tags ?? (scalar.tags ? splitYamlList(scalar.tags) : []);
  const yamlRoots = lists.roots ?? (scalar.roots ? splitYamlList(scalar.roots) : []);

  const format: InstalledMarkdownSkill['format'] =
    yamlRoots.length > 0 || scalar.zero_llm
      ? 'MIZAN_SKILL_MD'
      : (scalar.name && allowedTools.length > 0) || scalar.license || scalar.compatibility
        ? 'AGENT_SKILL_MD'
        : globs.length > 0 || scalar.alwaysApply !== undefined
          ? 'CURSOR_MDC'
          : 'AGENT_SKILL_MD';

  const headings: string[] = [];
  const workflowSteps: string[] = [];
  const checklistItems: string[] = [];
  const directives: SkillMdRuleDirective[] = [];
  const codeSnippets: SkillMdCodeSnippet[] = [];

  // Extract fenced code blocks first cleanly
  const codeBlockRe = /```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g;
  let cm: RegExpExecArray | null;
  while ((cm = codeBlockRe.exec(body)) !== null) {
    const lang = (cm[1] || 'text').toLowerCase();
    const snippet = cm[2].trim();
    if (!snippet) continue;
    const isAnti = /(?:❌|DON'T|BAD|AVOID|NEVER)/i.test(snippet.split('\n')[0] ?? '');
    codeSnippets.push({
      language: lang,
      code: snippet,
      purpose: isAnti ? 'antipattern' : 'example',
    });
  }

  // Strip fenced blocks & HTML comments and coalesce multi-line wrapped bullets before scanning prose rules/headings
  const bodyNoCode = bodyClean.replace(/```[\s\S]*?```/g, '');
  let dirSeq = 1;
  let currentHeading = '';
  let inAntiPatternSection = false;
  let inCalibrationClusterList = false;

  for (const line of coalesceMarkdownLines(bodyNoCode)) {
    const hMatch = line.match(/^#{1,4}\s+(.+)$/);
    if (hMatch) {
      currentHeading = hMatch[1].trim();
      headings.push(currentHeading);
      inAntiPatternSection = /\b(?:anti-?patterns?|don'?ts?|avoid|prohibit|forbidden|ban|flag\s+these)\b/i.test(
        currentHeading
      );
      inCalibrationClusterList = false;
      continue;
    }

    if (/\b(?:ai-generated\s+design\s+.*clusters|defaults\s+rather\s+than\s+choices|clich[eé]s?\s+to\s+avoid)\b/i.test(line)) {
      inCalibrationClusterList = true;
    }

    const checkMatch = line.match(/^[-*]\s+\[[ xX]\]\s+(.+)$/);
    if (checkMatch) {
      const itemText = checkMatch[1].replace(/\*\*/g, '').trim();
      checklistItems.push(itemText);
      directives.push({
        id: `R-${slug.slice(0, 6).toUpperCase()}-${dirSeq++}`,
        polarity: 'MUST',
        text: itemText,
        keywords: extractKeywordsFromText(itemText),
      });
      continue;
    }

    const stepMatch = line.match(/^\d+\.\s+(.+)$/);
    if (stepMatch) {
      const stepClean = stepMatch[1].replace(/\*\*/g, '').trim();
      if (inCalibrationClusterList && /#[0-9A-Fa-f]{6}\b/.test(stepClean)) {
        directives.push({
          id: `R-${slug.slice(0, 6).toUpperCase()}-${dirSeq++}`,
          polarity: 'NEVER',
          text: stepClean,
          keywords: extractKeywordsFromText(stepClean),
        });
        continue;
      }
      workflowSteps.push(stepClean);
    }

    const isBullet = /^[-*]\s+/.test(line);
    const bulletOrLine = line
      .replace(/^(?:[-*]|\d+\.)\s+/, '')
      .replace(/\*\*/g, '')
      .trim();

    if (inAntiPatternSection && isBullet) {
      directives.push({
        id: `R-${slug.slice(0, 6).toUpperCase()}-${dirSeq++}`,
        polarity: 'NEVER',
        text: bulletOrLine,
        keywords: extractKeywordsFromText(bulletOrLine),
      });
    } else if (
      /^(?:❌|DON'?T\b|NEVER\b|PROHIBIT|BAN\b|DO NOT\b|AVOID\b|NO\s+[A-Z])/i.test(bulletOrLine) ||
      /\b(?:MUST NOT|SHOULD NOT|NEVER|FORBIDDEN|PROHIBIT(?:S|ED)?|BAN(?:NED)?|DO NOT)\b/i.test(bulletOrLine) ||
      /\(\s*not\s+`[^`\n]+`\s*\)/i.test(bulletOrLine)
    ) {
      directives.push({
        id: `R-${slug.slice(0, 6).toUpperCase()}-${dirSeq++}`,
        polarity: 'NEVER',
        text: bulletOrLine,
        keywords: extractKeywordsFromText(bulletOrLine),
      });
    } else if (
      /^(?:✅|DO:\s|ALWAYS\b|MUST\b|REQUIRE|ENSURE\b)/i.test(bulletOrLine) ||
      /\b(?:MUST|ALWAYS|REQUIRED|MANDATORY|STRICTLY)\b/i.test(bulletOrLine) ||
      (isBullet && /\bneed(?:s)?\b/i.test(bulletOrLine) && /`[^`\n]+`/.test(bulletOrLine))
    ) {
      directives.push({
        id: `R-${slug.slice(0, 6).toUpperCase()}-${dirSeq++}`,
        polarity: 'MUST',
        text: bulletOrLine,
        keywords: extractKeywordsFromText(bulletOrLine),
      });
    } else if (/^(?:PREFER\b|RECOMMEND)/i.test(bulletOrLine)) {
      directives.push({
        id: `R-${slug.slice(0, 6).toUpperCase()}-${dirSeq++}`,
        polarity: 'PREFER',
        text: bulletOrLine,
        keywords: extractKeywordsFromText(bulletOrLine),
      });
    }
  }

  const selectedDirectives = directives.slice(0, 80);

  // Ground skill concepts deterministically in Arabic triliteral roots
  const seedText = `${name} ${description} ${tags.join(' ')} ${headings.slice(0, 6).join(' ')}`;
  const { seeds } = extractWordSeeds(seedText, corpus);
  const dictRoots: string[] = [];
  for (const tok of extractKeywordsFromText(seedText)) {
    const hit = BILINGUAL_DICTIONARY_ENTRIES.find(
      (e) =>
        e.englishGlosses.some((g) => g.toLowerCase() === tok) ||
        stripDiacritics(e.arabicSurface).replace(/^ال/, '') === stripDiacritics(tok).replace(/^ال/, '')
    );
    if (hit && !dictRoots.includes(hit.root)) dictRoots.push(hit.root);
    else if (/[\u0600-\u06FF]/.test(tok)) {
      const dr = deriveTriliteralRootFromArabicSurface(tok, corpus).root;
      if (dr.includes('-') && !dictRoots.includes(dr)) dictRoots.push(dr);
    }
  }

  const activeRoots = Array.from(
    new Set([...yamlRoots, ...seeds.map((s) => s.root), ...dictRoots, 'ع-م-ل', 'ن-ظ-م', 'و-ث-ق'])
  ).slice(0, 6);

  const frontmatter: SkillMdFrontmatter = {
    name,
    description,
    license: scalar.license,
    compatibility: scalar.compatibility,
    allowedTools,
    globs,
    alwaysApply,
    tags,
    roots: activeRoots,
    dialect: scalar.dialect,
    language: scalar.language,
    version: scalar.version ?? metadata.version,
    metadata,
  };

  const sha256 = await sha256Hex(
    canonicalStringify({
      slug,
      name,
      description,
      directives: selectedDirectives.map((d) => `${d.polarity}:${d.text}`),
      activeRoots,
      rawMarkdown: raw,
    })
  );

  const draftSkill: InstalledMarkdownSkill = {
    id: `skill-${slug}-${sha256.slice(0, 8)}`,
    slug,
    name,
    description,
    enabled: true,
    sourceKind: params.sourceKind ?? 'USER_MD',
    format,
    frontmatter,
    headings: Array.from(new Set(headings)).slice(0, 24),
    workflowSteps: workflowSteps.slice(0, 20),
    checklistItems: checklistItems.slice(0, 24),
    directives: selectedDirectives,
    codeSnippets: codeSnippets.slice(0, 8),
    activeRoots,
    rawMarkdown: raw,
    sha256,
    installedAt: Date.now(),
  };

  // Dynamically compile zero-hardcode executable guards from all directives & antipattern fences
  const compiledGuards = compileDynamicSkillGuards(draftSkill);
  const guardByRule = new Map<string, string[]>();
  for (const g of compiledGuards) {
    const summaryPattern =
      g.regexSource ??
      g.callPatternSource ??
      (g.coOccurTokens ? g.coOccurTokens.join('+') : undefined) ??
      (g.targetTag && g.requiredAttr ? `<${g.targetTag}:${g.requiredAttr}>` : undefined);
    if (!summaryPattern) continue;
    const list = guardByRule.get(g.ruleId) ?? [];
    list.push(summaryPattern);
    guardByRule.set(g.ruleId, list);
  }
  const enrichedDirectives = selectedDirectives.map((d) => {
    const patterns = guardByRule.get(d.id);
    return patterns && patterns.length > 0
      ? { ...d, antiPatternReSource: patterns.join(' | ') }
      : d;
  });
  const prioritizedDirectives = [
    ...enrichedDirectives.filter((d) => Boolean(d.antiPatternReSource)),
    ...enrichedDirectives.filter((d) => !d.antiPatternReSource),
  ].slice(0, 80);

  return {
    ...draftSkill,
    directives: prioritizedDirectives,
    compiledGuards,
  };
}

/**
 * Scores and ranks installed `.md` skills for any coding, reasoning, or workflow prompt.
 */
export function matchRelevantSkills(
  queryOrTopic: string,
  skills: InstalledMarkdownSkill[],
  optionsOrPath?:
    | string
    | { targetLanguage?: string; filePath?: string; maxMatches?: number }
): SkillMatchResult[] {
  const enabled = skills.filter((s) => s.enabled);
  if (enabled.length === 0) return [];

  const options =
    typeof optionsOrPath === 'string'
      ? { filePath: optionsOrPath }
      : optionsOrPath ?? {};

  const topicLower = queryOrTopic.toLowerCase();
  const baseKeywords = extractKeywordsFromText(queryOrTopic);
  // Zero-hardcode lexical stem expansion (singular/plural + hyphenated parts)
  const expandedKeywords = new Set<string>(baseKeywords);
  for (const kw of baseKeywords) {
    if (kw.endsWith('s') && kw.length > 4) expandedKeywords.add(kw.slice(0, -1));
    if (kw.includes('-')) {
      for (const part of kw.split('-')) {
        if (part.length >= 2) expandedKeywords.add(part);
      }
    }
  }

  const langLower = options.targetLanguage?.toLowerCase();
  const pathLower = options.filePath?.toLowerCase();
  const inferredExt =
    pathLower && /\.[a-z0-9]+$/i.test(pathLower)
      ? pathLower.slice(pathLower.lastIndexOf('.'))
      : langLower === 'typescript'
        ? '.ts'
        : langLower === 'python'
          ? '.py'
          : langLower === 'sql'
            ? '.sql'
            : undefined;

  const matches: SkillMatchResult[] = [];

  for (const skill of enabled) {
    let score = 0;
    const matchReasons: string[] = [];

    if (skill.frontmatter.alwaysApply) {
      score += 4;
      matchReasons.push('alwaysApply');
    }

    if (topicLower.includes(skill.slug.toLowerCase()) || topicLower.includes(skill.name.toLowerCase())) {
      score += 10;
      matchReasons.push(`explicit:${skill.slug}`);
    }

    // Match explicit quoted trigger phrases declared in the skill's own description (e.g. "review my UI")
    const quotedTriggers = skill.description.match(/"([^"]{4,48})"/g) ?? [];
    for (const qt of quotedTriggers) {
      const cleanPhrase = qt.slice(1, -1).trim().toLowerCase();
      if (cleanPhrase && topicLower.includes(cleanPhrase)) {
        score += 8;
        matchReasons.push(`trigger:"${cleanPhrase}"`);
        break;
      }
    }

    if (inferredExt) {
      if (skill.frontmatter.globs.some((g) => g.toLowerCase().includes(inferredExt) || g.includes('**/*'))) {
        score += 3;
        matchReasons.push(`glob:${inferredExt}`);
      }
    }
    if (langLower && skill.description.toLowerCase().includes(langLower)) {
      score += 2;
      matchReasons.push(`lang:${langLower}`);
    }

    // Index the entire skill corpus dynamically (metadata + headings + workflow steps + directives + snippet languages)
    const snippetLangs = skill.codeSnippets.map((c) => c.language).join(' ');
    const directiveSample = skill.directives.slice(0, 12).map((d) => d.text).join(' ');
    const workflowSample = skill.workflowSteps.slice(0, 8).join(' ');
    const skillCorpus = `${skill.name} ${skill.slug} ${skill.description} ${skill.frontmatter.tags.join(' ')} ${skill.headings.join(' ')} ${workflowSample} ${directiveSample} ${snippetLangs}`.toLowerCase();
    const hits = Array.from(expandedKeywords).filter((kw) => skillCorpus.includes(kw));
    if (hits.length > 0) {
      score += hits.length * 2.5;
      matchReasons.push(`keywords:${hits.slice(0, 4).join(',')}`);
    }

    if (score >= 2.5) {
      matches.push({ skill, score, matchReasons });
    }
  }

  return matches
    .sort((a, b) => b.score - a.score)
    .slice(0, options.maxMatches ?? 4);
}

/**
 * Deterministic Code Compliance Auditor: verifies generated or pasted code against
 * universal security/quality invariants AND every matched installed `.md` skill's
 * NEVER / MUST / anti-pattern directives.
 */
export async function auditCodeAgainstSkills(params: {
  code: string;
  skills: InstalledMarkdownSkill[];
  targetLanguage?: string;
  filePath?: string;
}): Promise<SkillComplianceAudit>;
export async function auditCodeAgainstSkills(
  code: string,
  skills: InstalledMarkdownSkill[],
  filePath?: string
): Promise<SkillComplianceAudit>;
export async function auditCodeAgainstSkills(
  codeOrParams:
    | string
    | {
        code: string;
        skills: InstalledMarkdownSkill[];
        targetLanguage?: string;
        filePath?: string;
      },
  skillsArg?: InstalledMarkdownSkill[],
  _filePathArg?: string
): Promise<SkillComplianceAudit> {
  const code = typeof codeOrParams === 'string' ? codeOrParams : codeOrParams.code;
  const skills = typeof codeOrParams === 'string' ? (skillsArg ?? []) : codeOrParams.skills;
  const activeSkills = skills.filter((s) => s.enabled);
  const lines = code.split('\n');

  const violations: SkillAuditViolation[] = [];
  const passedChecks: string[] = [];

  const UNIVERSAL_GUARDS: ReadonlyArray<{
    id: string;
    label: string;
    severity: 'HIGH' | 'MEDIUM';
    re: RegExp;
  }> = [
    {
      id: 'CORE-SEC-01',
      label: 'No hardcoded API keys, tokens, or DB credentials',
      severity: 'HIGH',
      re: /(?:api[_-]?key|secret|password|auth[_-]?token)\s*[:=]\s*['"][A-Za-z0-9_\-]{12,}['"]/i,
    },
    {
      id: 'CORE-SEC-02',
      label: 'No dynamic eval() or Function() code execution',
      severity: 'HIGH',
      re: /\b(?:eval|Function)\s*\(/,
    },
    {
      id: 'CORE-SEC-03',
      label: 'No raw SQL template interpolation injection',
      severity: 'HIGH',
      re: /`[^`]*\b(?:SELECT|INSERT|UPDATE|DELETE)\b[^`]*\$\{[^}]+\}[^`]*`/i,
    },
    {
      id: 'CORE-SEC-04',
      label: 'No unescaped raw HTML injection (innerHTML / dangerouslySetInnerHTML)',
      severity: 'HIGH',
      re: /dangerouslySetInnerHTML|\.innerHTML\s*=/,
    },
    {
      id: 'CORE-UI-01',
      label: 'No browser-blocking window.alert / window.open inside app code',
      severity: 'MEDIUM',
      re: /\bwindow\.(?:alert|confirm|open)\s*\(/,
    },
  ];

  const isCommentLine = (rawLine: string): boolean => {
    const trimmedLine = rawLine.trim();
    return (
      !trimmedLine ||
      trimmedLine.startsWith('//') ||
      trimmedLine.startsWith('/*') ||
      trimmedLine.startsWith('{/*') ||
      trimmedLine.startsWith('*') ||
      trimmedLine.startsWith('#') ||
      trimmedLine.startsWith('--')
    );
  };

  for (const g of UNIVERSAL_GUARDS) {
    let hitLine: number | undefined;
    for (let idx = 0; idx < lines.length; idx++) {
      if (isCommentLine(lines[idx])) continue;
      if (g.re.test(lines[idx])) {
        hitLine = idx + 1;
        break;
      }
    }
    if (hitLine) {
      violations.push({
        skillSlug: 'mizan-core-security',
        ruleId: g.id,
        severity: g.severity,
        ruleText: g.label,
        detail: `Line ${hitLine} violated core safety guard (${g.id}).`,
        lineNumber: hitLine,
      });
    } else {
      passedChecks.push(`[CORE] ${g.label}`);
    }
  }

  // Execute dynamically compiled zero-hardcode guards for every active skill
  for (const skill of activeSkills) {
    const skillGuards =
      skill.compiledGuards && skill.compiledGuards.length > 0
        ? skill.compiledGuards
        : compileDynamicSkillGuards(skill);
    const { hits, passed } = evaluateDynamicSkillGuards(code, skillGuards);
    for (const h of hits) {
      violations.push({
        skillSlug: skill.slug,
        ruleId: h.guard.ruleId,
        severity: h.guard.severity,
        ruleText: h.guard.ruleText,
        detail: h.detail,
        lineNumber: h.lineNumber,
      });
    }
    for (const p of passed) {
      passedChecks.push(`[${skill.slug}] ${p.compiledSummary}`);
    }
  }

  // Real AST structural & syntax verification (brackets, unterminated strings, SQL template nodes, untyped any)
  const astParsed = await parseCodeAndStructuredIr(code);
  for (const diag of astParsed.diagnostics) {
    const alreadyCovered = violations.some(
      (v) =>
        v.lineNumber === diag.line &&
        ((diag.code === 'AST_UNSAFE_EVAL' && v.ruleId === 'CORE-SEC-02') ||
          (diag.code === 'AST_SQL_INTERPOLATION' && v.ruleId === 'CORE-SEC-03'))
    );
    if (alreadyCovered) continue;
    violations.push({
      skillSlug: 'mizan-ast-verifier',
      ruleId: diag.code,
      severity: diag.severity,
      ruleText: diag.message,
      detail: diag.message,
      lineNumber: diag.line,
    });
  }
  if (astParsed.diagnostics.length === 0) {
    passedChecks.push(
      `[AST] Verified ${astParsed.tokenCount} tokens (${astParsed.functions.length} fn, ${astParsed.types.length} types, ${astParsed.classes.length} classes, ${astParsed.sqlTables.length} tables)`
    );
  }

  const status: SkillComplianceAudit['status'] =
    violations.length === 0 ? 'PASSED' : 'VIOLATIONS_FOUND';

  const auditSha256 = await sha256Hex(
    canonicalStringify({
      status,
      checkedSkills: activeSkills.map((s) => s.slug),
      violationsCount: violations.length,
      passedCount: passedChecks.length,
      astProofHash: astParsed.proofHash,
    })
  );

  return {
    status,
    checkedSkills: ['mizan-core-security', 'mizan-ast-verifier', ...activeSkills.map((s) => s.slug)],
    passedChecks: passedChecks.slice(0, 16),
    violations,
    auditSha256,
  };
}

/**
 * Extracts clean monolingual training sentences from installed `.md` skills
 * so `/loop develop` can train Mīzān's Root-Graph Neural Transformer directly
 * on user-supplied skills.
 */
export function extractSkillTrainingSentences(
  skills: InstalledMarkdownSkill[],
  _ontology: ArabicOntologyPack = DEFAULT_ARABIC_ONTOLOGY
): string[] {
  const out: string[] = [];
  for (const s of skills) {
    if (!s.enabled) continue;
    const descClean = s.description.replace(/\s+/g, ' ').trim();
    if (descClean.length >= 12) {
      out.push(descClean.endsWith('.') ? descClean : `${descClean}.`);
    }
    for (const d of s.directives.slice(0, 4)) {
      const clean = d.text.replace(/[❌✅]/g, '').replace(/\s+/g, ' ').trim();
      if (clean.length >= 12) {
        out.push(clean.endsWith('.') ? clean : `${clean}.`);
      }
    }
  }
  return Array.from(new Set(out));
}

/**
 * Curated starter modern AI `.md` skills ready for 1-click plug-and-play installation.
 */
export const STARTER_MODERN_MD_SKILLS: ReadonlyArray<{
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

/**
 * Parses `/install-skill`, `/skills`, `/skill enable|disable|remove <slug>`,
 * `/audit-code <code>`, or raw pasted `SKILL.md` frontmatter documents in chat.
 */
export function parseSkillRegistryCommand(rawInput: string): SkillRegistryCommand | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  // Raw SKILL.md / .mdc paste detected directly in chat
  if (/^---\s*\n[\s\S]*?\b(?:name|description|globs)\s*:[\s\S]*?\n---/m.test(trimmed)) {
    return { kind: 'INSTALL', rawMarkdown: trimmed };
  }

  if (/^\/(?:skills|list-skills|installed-skills)\s*$/i.test(trimmed)) {
    return { kind: 'LIST' };
  }

  const toggleMatch = trimmed.match(/^\/skill\s+(enable|disable|remove|delete|uninstall)\s+([a-zA-Z0-9\u0600-\u06FF_-]+)\s*$/i);
  if (toggleMatch) {
    const act = toggleMatch[1].toLowerCase();
    const slug = normalizeSlug(toggleMatch[2]);
    if (act === 'enable') return { kind: 'ENABLE', slug };
    if (act === 'disable') return { kind: 'DISABLE', slug };
    return { kind: 'REMOVE', slug };
  }

  const installMatch = trimmed.match(
    /^\/(?:install-skill|load-skill|add-skill|import-skill)\s+([\s\S]+)$/i
  );
  if (installMatch && installMatch[1]) {
    let md = installMatch[1].trim();
    const fenced = md.match(/^```(?:markdown|md|yaml)?\n([\s\S]*?)```$/i);
    if (fenced) md = fenced[1].trim();
    return { kind: 'INSTALL', rawMarkdown: md };
  }

  const auditMatch = trimmed.match(/^\/(?:audit-code|check-code|verify-code)\s+([\s\S]+)$/i);
  if (auditMatch && auditMatch[1]) {
    let code = auditMatch[1].trim();
    let languageHint: string | undefined;
    const fenced = code.match(/^```([a-zA-Z0-9_-]*)\n([\s\S]*?)```$/);
    if (fenced) {
      languageHint = fenced[1] || undefined;
      code = fenced[2].trim();
    }
    return { kind: 'AUDIT_CODE', code, languageHint };
  }

  return null;
}
