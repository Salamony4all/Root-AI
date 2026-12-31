/**
 * Unified Zero-Hardcode Dynamic Skill IR & Execution Compiler
 *
 * Compiles ANY arbitrary Markdown Skill (SKILL.md, Cursor .mdc, custom workflow MD)
 * into executable code-audit guards, domain parameters, runtime invariant checks,
 * and executable multi-stage agent DAG plans — with ZERO hardcoded domain regex tables.
 */

import type {
  InstalledMarkdownSkill,
  SkillMdCodeSnippet,
  SkillMdRuleDirective,
} from './skillMdAdapter';

export type DynamicSkillGuardKind =
  | 'FORBID_REGEX'
  | 'TAG_REQUIRES_ATTR'
  | 'CALL_REQUIRES_TOKEN'
  | 'CLASS_CO_OCCURRENCE';

export interface DynamicSkillGuard {
  id: string;
  skillSlug: string;
  ruleId: string;
  polarity: 'MUST' | 'NEVER' | 'PREFER';
  kind: DynamicSkillGuardKind;
  ruleText: string;
  severity: 'HIGH' | 'MEDIUM';
  /** Compiled pattern for FORBID_REGEX */
  regexSource?: string;
  /** For TAG_REQUIRES_ATTR: HTML/JSX tag name + required attribute name (and optional condition attr) */
  targetTag?: string;
  requiredAttr?: string;
  conditionAttr?: string;
  /** For CALL_REQUIRES_TOKEN: call prefix regex + required argument/option token regex */
  callPatternSource?: string;
  requiredTokenSource?: string;
  requiredTokenLabel?: string;
  /** For CLASS_CO_OCCURRENCE: structural tokens that cannot co-occur on the same element/line */
  coOccurTag?: string;
  coOccurTokens?: string[];
  /** Human-readable description of what was dynamically compiled */
  compiledSummary: string;
}

export interface DynamicSkillParameter {
  name: string;
  type: 'string' | 'number' | 'integer' | 'boolean' | 'array';
  required: boolean;
  description: string;
  sourceRule?: string;
}

export interface DynamicSkillWorkflowStep {
  index: number;
  fnName: string;
  label: string;
  skillSlug: string;
  referencedTokens: string[];
  requiredTokens: string[];
  forbiddenTokens: string[];
  toolHint?: string;
}

export interface CompiledDynamicSkillPlan {
  appliedSkills: InstalledMarkdownSkill[];
  guards: DynamicSkillGuard[];
  inferredParams: DynamicSkillParameter[];
  workflowSteps: DynamicSkillWorkflowStep[];
  checklistGates: Array<{ skillSlug: string; text: string; tokens: string[] }>;
  allowedTools: string[];
  exampleSnippets: SkillMdCodeSnippet[];
}

function escapeRegExp(literal: string): string {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function extractBacktickSpans(text: string): string[] {
  const spans: string[] = [];
  const re = /`([^`\n]+)`/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const val = m[1].trim();
    if (val) spans.push(val);
  }
  return Array.from(new Set(spans));
}

/**
 * Splits a prohibition directive into the forbidden part vs. any recommended
 * replacement part (e.g. "NEVER call `redis.keys("*")` ; always use `SCAN`"
 * -> forbiddenClause="NEVER call `redis.keys("*")`", alternativeClause="always use `SCAN`").
 */
function splitProhibitionClause(text: string): {
  prohibitedPart: string;
  recommendedPart: string;
} {
  // For multi-sentence RFC 2119 paragraphs (e.g. AGENTS.md), keep only sentences that carry a prohibition cue
  const sentences = text
    .split(/(?<=[.!?])\s+(?=[A-Z`])/)
    .map((s) => s.trim())
    .filter(Boolean);
  const negSentRe =
    /\b(?:never|must\s+not|should\s+not|do\s+not|don'?t|prohibit(?:s|ed)?|forbid(?:s|den)?|avoid|ban(?:ned)?|zero|no\s+[a-z])\b/i;
  const scopedText =
    sentences.length > 1 && sentences.some((s) => negSentRe.test(s))
      ? sentences.filter((s) => negSentRe.test(s)).join(' ')
      : text;

  const splitRe =
    /(?:;\s*(?:always|instead|prefer|use|favor|wait|keep|run|fix|belong)\b|,\s*(?:always\s+use|instead\s+use|prefer|rather\s+than)\b|\b(?:instead\s+of|rather\s+than|in\s+favor\s+of)\b)/i;
  const idx = scopedText.search(splitRe);
  if (idx === -1) {
    return { prohibitedPart: scopedText, recommendedPart: '' };
  }
  // If "instead of X" appears, X is actually prohibited; handle "use A instead of B" cleanly
  const matchWord = scopedText.slice(idx).match(/^(instead\s+of|rather\s+than)/i);
  if (matchWord) {
    return {
      prohibitedPart: scopedText.slice(idx),
      recommendedPart: scopedText.slice(0, idx),
    };
  }
  return {
    prohibitedPart: scopedText.slice(0, idx),
    recommendedPart: scopedText.slice(idx),
  };
}

/**
 * Normalizes a CSS/Tailwind utility class list to structural shape tokens,
 * generalizing arbitrary color suffixes (e.g., `bg-emerald-500` -> `bg-`)
 * so structural bans generalize across themes. Small fixed dimensions
 * (`w-2`, `h-2`) are kept exact: they are what distinguishes a decorative
 * dot from a normal rounded button, and dropping them collapses a dot ban
 * into "rounded-full + any bg-", which false-positives on icon buttons
 * with `hover:bg-…`.
 */
function generalizeUtilityClasses(classSpec: string): string[] {
  const rawClasses = classSpec
    .trim()
    .split(/\s+/)
    .map((c) => c.trim())
    .filter(Boolean);

  const structural: string[] = [];
  for (const cls of rawClasses) {
    // Keep animation, rounding, border-side, and display/layout cues structurally
    if (/^(?:animate-[a-z0-9-]+|rounded-[a-z0-9-]+|border-[lrtb]-\d+|!important)$/.test(cls)) {
      structural.push(cls);
    } else if (/^bg-[a-z]+-\d+/.test(cls)) {
      structural.push('bg-');
    } else if (/^border(?:-[a-z]+-\d+)?$/.test(cls)) {
      structural.push('border');
    } else if (/^px-\d+/.test(cls)) {
      structural.push('px-');
    } else if (/^[wh]-(?:0\.5|1|1\.5|2|2\.5|3)$/.test(cls)) {
      // Small fixed size: structural for dot/badge bans, keep exact.
      structural.push(cls);
    } else if (!/^(?:w|h|p|m|py|my|mx|text|gap|flex|items|justify)-[a-z0-9/.]+$/.test(cls)) {
      structural.push(cls);
    }
  }
  return Array.from(new Set(structural));
}

/**
 * Dynamically compiles a single backticked code token inside a NEVER/prohibition
 * directive into a general structural regex or co-occurrence guard — zero domain hardcoding.
 */
function compileProhibitedTokenGuard(params: {
  token: string;
  directiveText: string;
  skillSlug: string;
  ruleId: string;
  polarity: SkillMdRuleDirective['polarity'];
  guardSeq: number;
}): DynamicSkillGuard | null {
  const { token, directiveText, skillSlug, ruleId, polarity, guardSeq } = params;
  const lowDir = directiveText.toLowerCase();
  const cleanTok = token.trim();
  if (!cleanTok) return null;

  // Never emit a blanket ban for bare universal HTML tags (`<a>`, `<button>`),
  // un-anchored array/collection methods (`.map()`), or bare universal DOM event props (`onClick`)
  if (
    /^<[a-zA-Z][a-zA-Z0-9-]*\s*\/?>$/.test(cleanTok) ||
    /^\.[a-zA-Z_$][a-zA-Z0-9_$]*\s*\([^)]*\)$/.test(cleanTok) ||
    /^on(?:Click|Change|Submit|Input|Focus|Blur|KeyDown|KeyUp|MouseDown|MouseUp)$/i.test(cleanTok)
  ) {
    return null;
  }

  // 0. HTML/JSX tag + forbidden attribute syntax: `<div onClick>`, `<a target="_blank">`
  const tagWithAttr = cleanTok.match(/^<([a-zA-Z][a-zA-Z0-9-]*)\s+([a-zA-Z][a-zA-Z0-9_-]*)(?:\s*=\s*["']?([^"'>\s]+)["']?)?\s*\/?>$/);
  if (tagWithAttr) {
    const tag = escapeRegExp(tagWithAttr[1]);
    const attr = escapeRegExp(tagWithAttr[2]);
    const valPart = tagWithAttr[3] ? `\\s*=\\s*['"]?${escapeRegExp(tagWithAttr[3])}['"]?` : '\\b';
    return {
      id: `${ruleId}-G${guardSeq}`,
      skillSlug,
      ruleId,
      polarity,
      kind: 'FORBID_REGEX',
      ruleText: directiveText,
      severity: polarity === 'NEVER' ? 'HIGH' : 'MEDIUM',
      regexSource: `<${tag}\\b[^>]*\\b${attr}${valPart}`,
      compiledSummary: `Forbid <${tagWithAttr[1]} ${tagWithAttr[2]}>`,
    };
  }

  // 1. Multi-class utility bundle (e.g., `bg-emerald-500 rounded-full animate-pulse`)
  if (cleanTok.includes(' ') && /^[a-z0-9_.:/!\-[\]\s]+$/i.test(cleanTok) && /-/.test(cleanTok)) {
    const genTokens = generalizeUtilityClasses(cleanTok);
    if (genTokens.length >= 2) {
      // Prioritize non-generic structural markers (rounded-full, animate-pulse, etc.),
      // but keep `bg-` when the bundle is a colored-dot shape (animation or
      // small fixed size): color is part of what makes it a status dot.
      const focused = genTokens.filter((t) => t !== 'bg-' && t !== 'border' && t !== 'px-');
      const isColoredDotShape =
        genTokens.includes('bg-') &&
        genTokens.some((t) => t.startsWith('animate-') || /^[wh]-/.test(t));
      const finalTokens =
        focused.length >= 2
          ? isColoredDotShape
            ? [...focused, 'bg-']
            : focused
          : genTokens.slice(0, 3);
      return {
        id: `${ruleId}-G${guardSeq}`,
        skillSlug,
        ruleId,
        polarity,
        kind: 'CLASS_CO_OCCURRENCE',
        ruleText: directiveText,
        severity: polarity === 'NEVER' ? 'HIGH' : 'MEDIUM',
        coOccurTokens: finalTokens,
        compiledSummary: `Forbid co-occurring utility tokens [${finalTokens.join(' + ')}]`,
      };
    }
  }

  // 2. Constructor call: `new Foo()` or `new Foo`
  const newCall = cleanTok.match(/^new\s+([A-Za-z_$][A-Za-z0-9_$.]*)\s*(?:\([^)]*\))?$/);
  if (newCall) {
    const ctor = escapeRegExp(newCall[1]);
    return {
      id: `${ruleId}-G${guardSeq}`,
      skillSlug,
      ruleId,
      polarity,
      kind: 'FORBID_REGEX',
      ruleText: directiveText,
      severity: polarity === 'NEVER' ? 'HIGH' : 'MEDIUM',
      regexSource: `\\bnew\\s+${ctor}\\s*\\(|\\b${ctor}\\s*\\(`,
      compiledSummary: `Forbid constructor/call ${newCall[1]}()`,
    };
  }

  // 3. Function or method call: `eval()`, `redis.keys("*")`, `window.alert()`, `fs.readFileSync()`
  const callMatch = cleanTok.match(/^([A-Za-z_$][A-Za-z0-9_$.]*)\s*\((.*)\)$/);
  if (callMatch) {
    const callee = callMatch[1];
    const calleeRe = callee
      .split('.')
      .map((seg) => escapeRegExp(seg))
      .join('\\s*\\.\\s*');
    const regexSource = `\\b${calleeRe}\\s*\\(`;
    return {
      id: `${ruleId}-G${guardSeq}`,
      skillSlug,
      ruleId,
      polarity,
      kind: 'FORBID_REGEX',
      ruleText: directiveText,
      severity: polarity === 'NEVER' ? 'HIGH' : 'MEDIUM',
      regexSource,
      compiledSummary: `Forbid call ${callee}(...)`,
    };
  }

  // 4. Dotted member / host / property access: `window.alert`, `console.log`, `images.unsplash.com`, `foo.bar`
  if (/^[A-Za-z0-9_$]+(?:\.[A-Za-z0-9_$-]+)+$/.test(cleanTok)) {
    const parts = cleanTok.split('.');
    const looksLikeDomain = parts[parts.length - 1].length >= 2 && /^(?:com|org|net|io|dev|photos|ai|app)$/i.test(parts[parts.length - 1]);
    const regexSource = looksLikeDomain
      ? escapeRegExp(cleanTok)
      : `\\b${parts.map(escapeRegExp).join('\\s*\\.\\s*')}\\b`;
    return {
      id: `${ruleId}-G${guardSeq}`,
      skillSlug,
      ruleId,
      polarity,
      kind: 'FORBID_REGEX',
      ruleText: directiveText,
      severity: polarity === 'NEVER' ? 'HIGH' : 'MEDIUM',
      regexSource,
      compiledSummary: `Forbid reference ${cleanTok}`,
    };
  }

  // 5. TypeScript type-cast / annotation syntax (`: any`, `as any`, or bare `any` when directive mentions type/cast)
  if (/^:\s*[A-Za-z_][A-Za-z0-9_]*$/.test(cleanTok)) {
    const typeName = cleanTok.replace(/^:\s*/, '');
    return {
      id: `${ruleId}-G${guardSeq}`,
      skillSlug,
      ruleId,
      polarity,
      kind: 'FORBID_REGEX',
      ruleText: directiveText,
      severity: polarity === 'NEVER' ? 'HIGH' : 'MEDIUM',
      regexSource: `:\\s*${escapeRegExp(typeName)}\\b`,
      compiledSummary: `Forbid type annotation : ${typeName}`,
    };
  }
  if (/^as\s+[A-Za-z_][A-Za-z0-9_]*$/.test(cleanTok)) {
    const typeName = cleanTok.replace(/^as\s+/, '');
    return {
      id: `${ruleId}-G${guardSeq}`,
      skillSlug,
      ruleId,
      polarity,
      kind: 'FORBID_REGEX',
      ruleText: directiveText,
      severity: polarity === 'NEVER' ? 'HIGH' : 'MEDIUM',
      regexSource: `\\bas\\s+${escapeRegExp(typeName)}\\b`,
      compiledSummary: `Forbid type cast "as ${typeName}"`,
    };
  }
  if (/^any$/i.test(cleanTok) && /\b(?:type|cast|typescript)\b/.test(lowDir)) {
    return {
      id: `${ruleId}-G${guardSeq}`,
      skillSlug,
      ruleId,
      polarity,
      kind: 'FORBID_REGEX',
      ruleText: directiveText,
      severity: polarity === 'NEVER' ? 'HIGH' : 'MEDIUM',
      regexSource: ':\\s*any\\b|\\bas\\s+any\\b',
      compiledSummary: 'Forbid untyped `: any` / `as any`',
    };
  }

  // 6. JS declaration keyword (`var`)
  if (cleanTok === 'var') {
    return {
      id: `${ruleId}-G${guardSeq}`,
      skillSlug,
      ruleId,
      polarity,
      kind: 'FORBID_REGEX',
      ruleText: directiveText,
      severity: polarity === 'NEVER' ? 'HIGH' : 'MEDIUM',
      regexSource: '^\\s*var\\s+[a-zA-Z_$]',
      compiledSummary: 'Forbid `var` variable declaration',
    };
  }

  // 7. Heading / UI prefix symbol tokens (`//`, `>_`, `#`) when directive refers to headers/titles/prefixes
  if (/^(?:\/\/|>_|\$|#)$/.test(cleanTok) && /\b(?:header|heading|title|prefix|card|section)\b/.test(lowDir)) {
    const sym = escapeRegExp(cleanTok);
    return {
      id: `${ruleId}-G${guardSeq}`,
      skillSlug,
      ruleId,
      polarity,
      kind: 'FORBID_REGEX',
      ruleText: directiveText,
      severity: polarity === 'NEVER' ? 'HIGH' : 'MEDIUM',
      regexSource: `<(?:h[1-6]|span|p|div)\\b[^>]*>\\s*${sym}`,
      compiledSummary: `Forbid prefix "${cleanTok}" inside UI heading/text elements`,
    };
  }

  // 8. Font name tokens when directive explicitly governs fonts/typography
  if (/\b(?:font|typeface|typography)\b/.test(lowDir) && /^[A-Z][A-Za-z0-9\s-]+$/.test(cleanTok) && cleanTok.length >= 3) {
    const fRe = escapeRegExp(cleanTok).replace(/\s+/g, '\\s+');
    return {
      id: `${ruleId}-G${guardSeq}`,
      skillSlug,
      ruleId,
      polarity,
      kind: 'FORBID_REGEX',
      ruleText: directiveText,
      severity: polarity === 'NEVER' ? 'HIGH' : 'MEDIUM',
      regexSource: `(?:fontFamily\\s*:\\s*['"][^'"]*\\b${fRe}\\b|font-\\[[^\\]]*${fRe}[^\\]]*\\]|font-family\\s*:[^;]*\\b${fRe}\\b)`,
      compiledSummary: `Forbid font "${cleanTok}"`,
    };
  }

  // 9. CSS/HTML/code identifier, flag, attribute, or directive literal (e.g., `border-l-4`, `!important`, `#[ignore]`, `--no-verify`, `localStorage`, `user-scalable=no`, `transition: all`)
  if (
    cleanTok.length >= 3 &&
    !/^(?:the|and|for|use|not|all|any|src|div|span|img|app|api|sql|css|tsx|jsx|main|master|dev|rev|allow|plan\/?|docs\/?|test|tests|true|false|null|none|auto|inside|wider|changed)$/i.test(
      cleanTok
    ) &&
    !/^##?\s+/.test(cleanTok)
  ) {
    const startsWord = /^[A-Za-z0-9_]/.test(cleanTok);
    const endsWord = /[A-Za-z0-9_]$/.test(cleanTok);
    // Allow CSS property: value spacing flexibility (e.g. `outline: none` / `transition: all`)
    const bodyRe = cleanTok.includes(': ')
      ? cleanTok.split(': ').map(escapeRegExp).join('\\s*:\\s*')
      : escapeRegExp(cleanTok);
    const regexSource = `${startsWord ? '\\b' : ''}${bodyRe}${endsWord ? '\\b' : ''}`;
    return {
      id: `${ruleId}-G${guardSeq}`,
      skillSlug,
      ruleId,
      polarity,
      kind: 'FORBID_REGEX',
      ruleText: directiveText,
      severity: polarity === 'NEVER' ? 'HIGH' : 'MEDIUM',
      regexSource,
      compiledSummary: `Forbid token "${cleanTok}"`,
    };
  }

  return null;
}

const PLURAL_HTML_TAG_MAP: ReadonlyArray<{ re: RegExp; tag: string }> = [
  { re: /^\s*images?\b/i, tag: 'img' },
  { re: /^\s*inputs?\b/i, tag: 'input' },
  { re: /^\s*iframes?\b/i, tag: 'iframe' },
  { re: /^\s*videos?\b/i, tag: 'video' },
];

/**
 * Dynamically compiles a `MUST` directive into structural co-occurrence guards:
 *  - Tag + required attribute: "Always specify `referrerPolicy="no-referrer"` on `<img>` tags"
 *  - Plural HTML subject + need: "Images need `alt`", "`<img>` needs explicit `width` and `height`"
 *  - Conditioned tag attr: "Inputs with `value` need `onChange`"
 *  - Call + required option/arg: "MUST set an explicit `EX` TTL on every `redis.set` call"
 */
function compileMustDirectiveGuards(params: {
  directive: SkillMdRuleDirective;
  skillSlug: string;
  startSeq: number;
}): DynamicSkillGuard[] {
  const { directive, skillSlug } = params;
  const text = directive.text;
  const spans = extractBacktickSpans(text);
  const guards: DynamicSkillGuard[] = [];
  let seq = params.startSeq;

  if (spans.length === 0) return guards;

  // Pattern A: Tag + required attribute (`<img>` + `referrerPolicy="no-referrer"`, or `Images need alt`, or `Inputs with value need onChange`)
  const needIdx = text.search(/\bneed(?:s)?\b/i);
  const subjectPart = needIdx >= 0 ? text.slice(0, needIdx) : text;
  const subjectSpans = extractBacktickSpans(subjectPart);
  const explicitTagSpan = subjectSpans.find((s) => /^<[a-zA-Z][a-zA-Z0-9-]*\s*\/?>$/.test(s));
  const inferredTagEntry = explicitTagSpan
    ? undefined
    : PLURAL_HTML_TAG_MAP.find((entry) => entry.re.test(text));
  const tagName = explicitTagSpan
    ? explicitTagSpan.replace(/[<>/\s]/g, '')
    : inferredTagEntry?.tag;

  if (tagName) {
    // Detect optional condition attribute: "Inputs with `value` need `onChange`"
    const condMatch = text.match(/\bwith\s+`([a-zA-Z][a-zA-Z0-9_-]*)`\s+need/i);
    const conditionAttr = condMatch?.[1];
    const reqPart = /\bneed(?:s)?\b/i.test(text) ? text.slice(text.search(/\bneed(?:s)?\b/i)) : text;
    // Ignore optional parenthetical alternatives like `(or use defaultValue for uncontrolled)`
    const reqCore = reqPart.replace(/\([^)]*\)/g, '');
    const reqSpans = extractBacktickSpans(reqCore).filter(
      (s) => s !== explicitTagSpan && s !== conditionAttr && /^[a-zA-Z][a-zA-Z0-9_-]*(?:=.*)?$/.test(s)
    );
    const attrSpans =
      reqSpans.length > 0
        ? reqSpans
        : spans.filter(
            (s) => s !== explicitTagSpan && s !== conditionAttr && /^[a-zA-Z][a-zA-Z0-9_-]*(?:=.*)?$/.test(s)
          );
    for (const attrRaw of attrSpans) {
      const attrName = attrRaw.split('=')[0].trim();
      if (attrName.length < 2) continue;
      guards.push({
        id: `${directive.id}-M${seq++}`,
        skillSlug,
        ruleId: directive.id,
        polarity: 'MUST',
        kind: 'TAG_REQUIRES_ATTR',
        ruleText: text,
        severity: 'MEDIUM',
        targetTag: tagName,
        requiredAttr: attrName,
        ...(conditionAttr ? { conditionAttr } : {}),
        compiledSummary: conditionAttr
          ? `Require attribute "${attrName}" on <${tagName} ${conditionAttr}=...>`
          : `Require attribute "${attrName}" on <${tagName}> elements`,
      });
    }
    if (guards.length > 0) return guards;
  }

  // Pattern B: Call/method + required token/option
  // e.g. "MUST set an explicit `EX` TTL on every `redis.set` call"
  // or "MUST pass `idempotencyKey` when calling `stripe.charges.create`"
  const contextTargetMatch = text.match(
    /\b(?:on\s+every|for\s+every|on\s+all|when\s+calling|for\s+each|with\s+every|in\s+every|to\s+every|to)\s+`([^`\n]+)`/i
  );
  if (contextTargetMatch) {
    const targetRaw = contextTargetMatch[1].trim().replace(/\([^)]*\)$/, '');
    const requiredCandidates = spans.filter(
      (s) => s.replace(/\([^)]*\)$/, '') !== targetRaw && s.length >= 2
    );
    if (targetRaw && requiredCandidates.length > 0 && /^[A-Za-z_$][A-Za-z0-9_$.]*$/.test(targetRaw)) {
      const callRe = targetRaw
        .split('.')
        .map(escapeRegExp)
        .join('\\s*\\.\\s*');
      const reqTok = requiredCandidates[0];
      const reqRe = /^[A-Za-z0-9_]+$/.test(reqTok)
        ? `\\b${escapeRegExp(reqTok)}\\b`
        : escapeRegExp(reqTok);
      guards.push({
        id: `${directive.id}-M${seq++}`,
        skillSlug,
        ruleId: directive.id,
        polarity: 'MUST',
        kind: 'CALL_REQUIRES_TOKEN',
        ruleText: text,
        severity: 'HIGH',
        callPatternSource: `\\b${callRe}\\s*\\(`,
        requiredTokenSource: reqRe,
        requiredTokenLabel: reqTok,
        compiledSummary: `Require "${reqTok}" whenever calling ${targetRaw}(...)`,
      });
    }
  }

  return guards;
}

/**
 * Dynamically extracts structural guards from `antipattern` fenced code blocks
 * (e.g. `// ❌ DON'T: <span className="bg-slate-100 border rounded-full px-2">...`).
 */
function compileAntipatternSnippetGuards(
  skill: InstalledMarkdownSkill,
  startSeq: number
): DynamicSkillGuard[] {
  const guards: DynamicSkillGuard[] = [];
  let seq = startSeq;

  for (const snippet of skill.codeSnippets) {
    if (snippet.purpose !== 'antipattern') continue;
    const snippetLines = snippet.code.split('\n');
    const firstComment =
      snippetLines
        .find((l) => /^\s*(?:\/\/|#|\/\*|--)/.test(l))
        ?.replace(/^\s*(?:\/\/|#|\/\*|--)\s*/, '')
        .trim() || `Antipattern code example in ${skill.slug}`;

    // Extract JSX/HTML element className antipatterns (e.g., static pill spans, accented divs)
    const jsxTagRe = /<([a-zA-Z][a-zA-Z0-9]*)\b[^>]*class(?:Name)?=["']([^"']+)["']/g;
    let m: RegExpExecArray | null;
    while ((m = jsxTagRe.exec(snippet.code)) !== null) {
      const tag = m[1].toLowerCase();
      const classes = generalizeUtilityClasses(m[2]);
      // Skip purely layout containers (`flex items-center gap-2` yields 0 structural ban tokens)
      if (classes.length < 2) continue;
      // Place distinctive shape/animation markers (e.g. rounded-full, animate-*) first so they act as primary anchors
      const sortedClasses = [...classes].sort((a, b) => {
        const score = (c: string) => (c.startsWith('rounded-') || c.startsWith('animate-') || c.startsWith('border-l-') ? 0 : 1);
        return score(a) - score(b);
      });
      guards.push({
        id: `ANTI-${skill.slug.slice(0, 6).toUpperCase()}-${seq++}`,
        skillSlug: skill.slug,
        ruleId: `ANTI-${seq - 1}`,
        polarity: 'NEVER',
        kind: 'CLASS_CO_OCCURRENCE',
        ruleText: firstComment,
        severity: 'HIGH',
        coOccurTag: tag,
        coOccurTokens: sortedClasses.slice(0, 3),
        compiledSummary: `Forbid <${tag}> with antipattern classes [${sortedClasses.slice(0, 3).join(' + ')}]`,
      });
    }
  }

  return guards;
}

/**
 * Unified Zero-Hardcode Dynamic Guard Compiler for any `InstalledMarkdownSkill`.
 * Works identically for built-in skills, real frontend-design SKILL.md, and
 * completely unseen user-supplied Markdown skills.
 */
export function compileDynamicSkillGuards(skill: InstalledMarkdownSkill): DynamicSkillGuard[] {
  const guards: DynamicSkillGuard[] = [];
  const seenKeys = new Set<string>();
  let seq = 1;

  const pushUnique = (g: DynamicSkillGuard | null) => {
    if (!g) return;
    const dedupKey = JSON.stringify({
      kind: g.kind,
      regexSource: g.regexSource,
      targetTag: g.targetTag,
      requiredAttr: g.requiredAttr,
      callPatternSource: g.callPatternSource,
      requiredTokenSource: g.requiredTokenSource,
      coOccurTag: g.coOccurTag,
      coOccurTokens: g.coOccurTokens,
    });
    if (seenKeys.has(dedupKey)) return;
    seenKeys.add(dedupKey);
    guards.push(g);
  };

  for (const dir of skill.directives) {
    // 1. If it's a NEVER directive (or checklist mentioning "Zero `...`"), extract prohibited backtick tokens
    const isZeroBanChecklist =
      dir.polarity === 'MUST' && /^\s*(?:zero|no)\s+/i.test(dir.text);

    if (dir.polarity === 'NEVER' || isZeroBanChecklist) {
      // Handle explicit parenthetical negation `(not \`<div onClick>\`)` cleanly
      const parenNotMatch = dir.text.match(/\(\s*not\s+([^)]+)\)/i);
      const rawProhibited = parenNotMatch
        ? parenNotMatch[1]
        : splitProhibitionClause(dir.text).prohibitedPart;
      // Strip parenthetical recommendations like `(should be \`<button>\`)`, `(use \`Intl.*\`)`, `(prefer ...)`
      const withoutParenRecs = rawProhibited.replace(
        /\(\s*(?:should\s+be|use|prefer|instead|replace\s+with|favor|e\.g\.)[^)]*\)/gi,
        ' '
      );
      // In anti-pattern phrasing ("Icon buttons without `aria-label`", "Inline `onClick` without `<a>`"),
      // everything after `without`/`missing`/`lacking` names the REQUIRED positive token, not a forbidden one.
      const withoutIdx = withoutParenRecs.search(/\b(?:without|missing|lacking)\b/i);
      const effectiveProhibited =
        withoutIdx >= 0 ? withoutParenRecs.slice(0, withoutIdx).trim() : withoutParenRecs;

      // Handle co-occurring forbidden pair: `` `A` + `B` `` or `` `A` with `B` `` (e.g. `onPaste` + `preventDefault`)
      const coPairMatch = effectiveProhibited.match(/`([^`\n]+)`\s*(?:\+|with)\s*`([^`\n]+)`/i);
      if (coPairMatch && coPairMatch[1] && coPairMatch[2]) {
        const tokA = coPairMatch[1].trim();
        const tokB = coPairMatch[2].trim();
        pushUnique({
          id: `${dir.id}-G${seq++}`,
          skillSlug: skill.slug,
          ruleId: dir.id,
          polarity: 'NEVER',
          kind: 'CLASS_CO_OCCURRENCE',
          ruleText: dir.text,
          severity: 'HIGH',
          coOccurTokens: [tokA, tokB],
          compiledSummary: `Forbid co-occurring [${tokA} + ${tokB}]`,
        });
        continue;
      }

      // Handle `<div>` or `<span>` with click handlers
      if (/\bclick\s+handlers?\b/i.test(effectiveProhibited)) {
        const tagSpans = extractBacktickSpans(effectiveProhibited).filter((s) => /^<[a-zA-Z]+>$/.test(s));
        if (tagSpans.length > 0) {
          for (const ts of tagSpans) {
            const tag = ts.replace(/[<>]/g, '');
            pushUnique({
              id: `${dir.id}-G${seq++}`,
              skillSlug: skill.slug,
              ruleId: dir.id,
              polarity: 'NEVER',
              kind: 'FORBID_REGEX',
              ruleText: dir.text,
              severity: 'HIGH',
              regexSource: `<${escapeRegExp(tag)}\\b[^>]*\\bonClick\\b`,
              compiledSummary: `Forbid <${tag} onClick>`,
            });
          }
          continue;
        }
      }

      const tokens = extractBacktickSpans(effectiveProhibited);
      for (const tok of tokens) {
        pushUnique(
          compileProhibitedTokenGuard({
            token: tok,
            directiveText: dir.text,
            skillSlug: skill.slug,
            ruleId: dir.id,
            polarity: isZeroBanChecklist ? 'NEVER' : dir.polarity,
            guardSeq: seq++,
          })
        );
      }

      // Extract explicit 6-digit hex color clichés warned against in prose-only design skills (e.g. #F4F1EA, #D97757)
      if (tokens.length === 0) {
        const hexMatches = effectiveProhibited.match(/#[0-9A-Fa-f]{6}\b/g);
        if (hexMatches && hexMatches.length > 0) {
          for (const hex of Array.from(new Set(hexMatches))) {
            pushUnique({
              id: `${dir.id}-G${seq++}`,
              skillSlug: skill.slug,
              ruleId: dir.id,
              polarity: 'NEVER',
              kind: 'FORBID_REGEX',
              ruleText: dir.text,
              severity: 'MEDIUM',
              regexSource: `${escapeRegExp(hex)}\\b`,
              compiledSummary: `Flag cliché default hex color ${hex}`,
            });
          }
        }
      }

      // General prose fallback for SQL string interpolation / hardcoded secrets if no backticks were written
      if (tokens.length === 0) {
        const low = dir.text.toLowerCase();
        if (/(?:sql\s+injection|interpolat|concatenat).*\bsql\b|\bsql\b.*(?:interpolat|concatenat)/.test(low)) {
          pushUnique({
            id: `${dir.id}-G${seq++}`,
            skillSlug: skill.slug,
            ruleId: dir.id,
            polarity: 'NEVER',
            kind: 'FORBID_REGEX',
            ruleText: dir.text,
            severity: 'HIGH',
            regexSource: '(?:SELECT|INSERT|UPDATE|DELETE)\\b[^;\\n]*\\$\\{',
            compiledSummary: 'Forbid SQL template interpolation',
          });
        } else if (/hardcod(?:e|ed).*(?:key|secret|password|token)/.test(low)) {
          pushUnique({
            id: `${dir.id}-G${seq++}`,
            skillSlug: skill.slug,
            ruleId: dir.id,
            polarity: 'NEVER',
            kind: 'FORBID_REGEX',
            ruleText: dir.text,
            severity: 'HIGH',
            regexSource: '(?:api[_-]?key|secret|password|token)\\s*[:=]\\s*[\'"][^\'"]{8,}[\'"]',
            compiledSummary: 'Forbid hardcoded credentials/secrets',
          });
        }
      }
    } else if (dir.polarity === 'MUST') {
      const mustGuards = compileMustDirectiveGuards({
        directive: dir,
        skillSlug: skill.slug,
        startSeq: seq,
      });
      seq += mustGuards.length;
      for (const mg of mustGuards) pushUnique(mg);
    }
  }

  // 2. Compile structural guards directly from antipattern fenced code blocks
  const antiGuards = compileAntipatternSnippetGuards(skill, seq);
  for (const ag of antiGuards) pushUnique(ag);

  return guards;
}

export interface DynamicGuardAuditHit {
  guard: DynamicSkillGuard;
  lineNumber: number;
  detail: string;
}

function isCommentOnlyLine(rawLine: string): boolean {
  const t = rawLine.trim();
  return (
    !t ||
    t.startsWith('//') ||
    t.startsWith('/*') ||
    t.startsWith('{/*') ||
    t.startsWith('*') ||
    (t.startsWith('#') && !t.startsWith('#[') && !t.startsWith('#![')) ||
    t.startsWith('--')
  );
}

/**
 * Extracts the attribute body of an HTML/JSX opening tag `<tag ...>` while
 * properly tracking string quotes (`"`, `'`, `` ` ``) and nested JSX braces `{...}`
 * so arrow functions like `onChange={() => {}}` never prematurely close the tag.
 */
function extractOpenTagBody(windowText: string, tagName: string): string | null {
  const startMatch = windowText.match(new RegExp(`<${escapeRegExp(tagName)}\\b`, 'i'));
  if (!startMatch || startMatch.index === undefined) return null;
  const bodyStart = startMatch.index + startMatch[0].length;
  let quote: '"' | "'" | '`' | null = null;
  let braceDepth = 0;
  for (let idx = bodyStart; idx < windowText.length; idx++) {
    const ch = windowText[idx];
    if (quote) {
      if (ch === '\\') {
        idx++;
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      quote = ch;
    } else if (ch === '{') {
      braceDepth++;
    } else if (ch === '}') {
      if (braceDepth > 0) braceDepth--;
    } else if (ch === '>' && braceDepth === 0) {
      return windowText.slice(bodyStart, idx);
    }
  }
  return null;
}

/**
 * Evaluates a list of dynamically compiled skill guards against arbitrary source code.
 */
export function evaluateDynamicSkillGuards(
  code: string,
  guards: DynamicSkillGuard[]
): { hits: DynamicGuardAuditHit[]; passed: DynamicSkillGuard[] } {
  const lines = code.split('\n');
  const hits: DynamicGuardAuditHit[] = [];
  const passed: DynamicSkillGuard[] = [];

  for (const g of guards) {
    let hitLine: number | undefined;
    let detail = '';

    if (g.kind === 'FORBID_REGEX' && g.regexSource) {
      let re: RegExp;
      try {
        re = new RegExp(g.regexSource, 'i');
      } catch {
        continue;
      }
      for (let i = 0; i < lines.length; i++) {
        if (isCommentOnlyLine(lines[i])) continue;
        if (re.test(lines[i])) {
          hitLine = i + 1;
          detail = `Line ${hitLine} violated [${g.polarity}] "${g.ruleText.slice(0, 96)}" (${g.compiledSummary}).`;
          break;
        }
      }
    } else if (g.kind === 'CLASS_CO_OCCURRENCE' && g.coOccurTokens && g.coOccurTokens.length >= 2) {
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (isCommentOnlyLine(line)) continue;
        if (g.coOccurTag) {
          const tagRe = new RegExp(`<${escapeRegExp(g.coOccurTag)}\\b`, 'i');
          if (!tagRe.test(line)) continue;
        }
        const matchCount = g.coOccurTokens.filter((tok) => {
          if (tok.endsWith('-')) {
            // Exclude variant-prefixed utilities (`hover:bg-…`, `dark:bg-…`):
            // an interactive state color is not a static decorative fill.
            return new RegExp(`(?<![\\w:-])${escapeRegExp(tok)}[a-z0-9]`, 'i').test(line);
          }
          return new RegExp(`\\b${escapeRegExp(tok)}\\b`, 'i').test(line);
        }).length;
        // Require every token in the bundle. Partial matching (primary + any
        // one other) collapses e.g. [rounded-full + animate-pulse + bg-]
        // into "rounded-full + bg-", false-positiving on ordinary rounded
        // buttons that merely have a background color.
        const triggered = matchCount === g.coOccurTokens.length;
        if (triggered) {
          hitLine = i + 1;
          detail = `Line ${hitLine} matched forbidden structural pattern [${g.coOccurTokens.join(' + ')}] from "${g.ruleText.slice(0, 88)}".`;
          break;
        }
      }
    } else if (g.kind === 'TAG_REQUIRES_ATTR' && g.targetTag && g.requiredAttr) {
      const tagStartRe = new RegExp(`<${escapeRegExp(g.targetTag)}\\b`, 'i');
      const attrRe = new RegExp(`\\b${escapeRegExp(g.requiredAttr)}\\s*=`, 'i');
      const condRe = g.conditionAttr
        ? new RegExp(`\\b${escapeRegExp(g.conditionAttr)}\\s*=`, 'i')
        : null;
      for (let i = 0; i < lines.length; i++) {
        if (isCommentOnlyLine(lines[i])) continue;
        if (!tagStartRe.test(lines[i])) continue;
        // Join up to 4 lines for multi-line JSX tags, parsing opening tag with brace/quote tracking
        // so JSX arrow functions like `onChange={() => {}}` never prematurely terminate the tag.
        const windowText = lines.slice(i, Math.min(lines.length, i + 4)).join(' ');
        const tagBody = extractOpenTagBody(windowText, g.targetTag);
        if (tagBody !== null && (!condRe || condRe.test(tagBody)) && !attrRe.test(tagBody)) {
          hitLine = i + 1;
          detail = `Line ${hitLine} <${g.targetTag}> is missing required attribute "${g.requiredAttr}" (${g.ruleText.slice(0, 84)}).`;
          break;
        }
      }
    } else if (
      g.kind === 'CALL_REQUIRES_TOKEN' &&
      g.callPatternSource &&
      g.requiredTokenSource
    ) {
      let callRe: RegExp;
      let reqRe: RegExp;
      try {
        callRe = new RegExp(g.callPatternSource, 'i');
        reqRe = new RegExp(g.requiredTokenSource);
      } catch {
        continue;
      }
      for (let i = 0; i < lines.length; i++) {
        if (isCommentOnlyLine(lines[i])) continue;
        if (!callRe.test(lines[i])) continue;
        // Inspect the call expression across up to 3 lines
        const callWindow = lines.slice(i, Math.min(lines.length, i + 3)).join(' ');
        if (!reqRe.test(callWindow)) {
          hitLine = i + 1;
          detail = `Line ${hitLine} call is missing required "${g.requiredTokenLabel}" (${g.ruleText.slice(0, 88)}).`;
          break;
        }
      }
    }

    if (hitLine) {
      hits.push({ guard: g, lineNumber: hitLine, detail });
    } else {
      passed.push(g);
    }
  }

  return { hits, passed };
}

function toSafeSnakeName(raw: string): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (!cleaned) return 'step_exec';
  return /^[0-9]/.test(cleaned) ? `step_${cleaned}` : cleaned.slice(0, 36);
}

/**
 * Extracts dynamic domain parameters, executable workflow steps, checklist gates,
 * and compiled guards from ANY matched Markdown skills so `/compile` and `/agent`
 * adapt structurally to the skill itself rather than running hardcoded templates.
 */
export function compileDynamicSkillPlan(
  skills: InstalledMarkdownSkill[]
): CompiledDynamicSkillPlan {
  const enabled = skills.filter((s) => s.enabled);
  const guards = enabled.flatMap((s) => compileDynamicSkillGuards(s));
  const allowedTools = Array.from(
    new Set(enabled.flatMap((s) => s.frontmatter.allowedTools))
  );
  const exampleSnippets = enabled.flatMap((s) =>
    s.codeSnippets.filter((sn) => sn.purpose !== 'antipattern')
  );

  // 1. Dynamically infer domain parameters from skill workflow steps, MUST directives, and code snippets
  const paramMap = new Map<string, DynamicSkillParameter>();
  const addParam = (p: DynamicSkillParameter) => {
    if (!paramMap.has(p.name) && paramMap.size < 6) {
      paramMap.set(p.name, p);
    }
  };

  for (const skill of enabled) {
    // From CALL_REQUIRES_TOKEN guards (e.g. `EX` TTL -> `ttl_seconds` / `ex_ttl`)
    const skillGuards = guards.filter((g) => g.skillSlug === skill.slug);
    for (const g of skillGuards) {
      if (g.kind === 'CALL_REQUIRES_TOKEN' && g.requiredTokenLabel) {
        const isNumeric = /\b(?:ttl|seconds|ms|timeout|limit|count|max|min|port|amount|retry|retries)\b/i.test(
          g.ruleText
        );
        const paramName = toSafeSnakeName(
          isNumeric && g.requiredTokenLabel.length <= 3
            ? `${g.requiredTokenLabel}_ttl_seconds`
            : g.requiredTokenLabel
        );
        addParam({
          name: paramName,
          type: isNumeric ? 'integer' : 'string',
          required: true,
          description: `Required by [${skill.slug}]: ${g.ruleText.slice(0, 90)}`,
          sourceRule: g.ruleId,
        });
      }
    }

    // Dynamically extract parameters from workflow steps & positive MUST directives (zero domain hardcoding)
    const positiveLines = [
      ...skill.workflowSteps,
      ...skill.directives.filter((d) => d.polarity === 'MUST').map((d) => d.text),
    ];
    for (const line of positiveLines) {
      // 1. Explicit prefixed format literal like `(app:v1:)`
      const prefixParen = line.match(/([a-zA-Z0-9_-]+:[a-zA-Z0-9_-]+:)/);
      if (prefixParen) {
        addParam({
          name: 'namespace_prefix',
          type: 'string',
          required: true,
          description: `Prefix pattern enforced by [${skill.slug}] (e.g. "${prefixParen[1]}")`,
        });
      }
      // 2. Backticked camelCase / snake_case identifiers in MUST directives or workflow steps
      for (const tok of extractBacktickSpans(line)) {
        if (/^[a-z][a-zA-Z0-9_]{2,28}$/.test(tok) && !/^(?:true|false|null|const|let|var|async|await|return|void|any|string|number|boolean)$/.test(tok)) {
          const snake = toSafeSnakeName(tok.replace(/([a-z])([A-Z])/g, '$1_$2'));
          const isNumeric = /(?:ms|sec|seconds|ttl|limit|count|max|min|size|port|retries|timeout|amount|rate)$/i.test(snake);
          addParam({
            name: snake,
            type: isNumeric ? 'integer' : 'string',
            required: true,
            description: `Extracted from [${skill.slug}]: ${line.slice(0, 90)}`,
          });
        }
      }
      // 3. General quantitative/configuration parameter nouns mentioned in steps (e.g. "with timeout guard", "with explicit TTL")
      const nounMatch = line.match(/\b(?:with|using|set|check|validate|pass|require)\s+(?:an?\s+|explicit\s+|valid\s+)?([a-z][a-z0-9_-]{2,20})\s+(?:guard|prefix|seconds|ms|key|token|header|limit|budget|threshold|schema|payload)\b/i);
      if (nounMatch) {
        const combined = toSafeSnakeName(`${nounMatch[1]}_${nounMatch[0].trim().split(/\s+/).pop()}`);
        const isNum = /(?:seconds|ms|limit|budget|threshold|ttl|timeout)/.test(combined);
        addParam({
          name: combined,
          type: isNum ? 'integer' : 'string',
          required: true,
          description: `Workflow parameter from [${skill.slug}]: ${line.slice(0, 90)}`,
        });
      }
    }

    for (const sn of skill.codeSnippets) {
      if (sn.purpose === 'antipattern') continue;
      const fieldRe = /^\s*(?:readonly\s+)?([a-zA-Z_][a-zA-Z0-9_]*)\s*(\?)?\s*:\s*(string|number|boolean|string\[\]|int|float|str|bool)\b/gm;
      let fm: RegExpExecArray | null;
      while ((fm = fieldRe.exec(sn.code)) !== null) {
        const rawType = fm[3];
        const mappedType: DynamicSkillParameter['type'] =
          rawType === 'number' || rawType === 'float'
            ? 'number'
            : rawType === 'int'
              ? 'integer'
              : rawType === 'boolean' || rawType === 'bool'
                ? 'boolean'
                : rawType === 'string[]'
                  ? 'array'
                  : 'string';
        addParam({
          name: toSafeSnakeName(fm[1]),
          type: mappedType,
          required: !fm[2],
          description: `Typed field extracted from [${skill.slug}] example snippet`,
        });
      }
    }
  }

  // 2. Compile executable workflow steps directly from installed skills
  const workflowSteps: DynamicSkillWorkflowStep[] = [];
  let stepIdx = 1;
  for (const skill of enabled) {
    const skillGuards = guards.filter((g) => g.skillSlug === skill.slug);
    const forbiddenTokens = skillGuards
      .filter((g) => g.polarity === 'NEVER')
      .map((g) => g.compiledSummary)
      .slice(0, 4);
    const requiredTokens = skillGuards
      .filter((g) => g.polarity === 'MUST')
      .map((g) => g.requiredTokenLabel || g.requiredAttr || g.compiledSummary)
      .filter(Boolean)
      .slice(0, 4);

    for (const rawStep of skill.workflowSteps.slice(0, 6)) {
      const tokens = extractBacktickSpans(rawStep);
      const matchedTool = skill.frontmatter.allowedTools.find((t) =>
        rawStep.toLowerCase().includes(t.toLowerCase())
      );
      workflowSteps.push({
        index: stepIdx++,
        fnName: `step_${stepIdx - 1}_${toSafeSnakeName(rawStep.split(/[.,:(]/)[0] ?? rawStep)}`,
        label: rawStep,
        skillSlug: skill.slug,
        referencedTokens: tokens,
        requiredTokens,
        forbiddenTokens,
        toolHint: matchedTool,
      });
    }
  }

  // 3. Extract checklist gates
  const checklistGates = enabled.flatMap((s) =>
    s.checklistItems.slice(0, 6).map((text) => ({
      skillSlug: s.slug,
      text,
      tokens: extractBacktickSpans(text),
    }))
  );

  return {
    appliedSkills: enabled,
    guards,
    inferredParams: Array.from(paramMap.values()),
    workflowSteps,
    checklistGates,
    allowedTools,
    exampleSnippets: exampleSnippets.slice(0, 4),
  };
}
