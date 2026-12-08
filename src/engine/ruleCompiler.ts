import { HornRule, HornRuleKind, HornRuleSource } from './generalReasoner';
import { LexiconCorpus } from './lexicon';
import { canonicalStringify, sha256Hex } from './proof';
import { stripDiacritics, unzipWord } from './unzipper';

export type GatekeeperStatus =
  | 'ACCEPTED'
  | 'REJECTED_SYNTAX'
  | 'REJECTED_LEXICON'
  | 'REJECTED_CYCLE'
  | 'REJECTED_CONTRADICTION'
  | 'REJECTED_DUPLICATE';

export interface RuleCompileResult {
  status: GatekeeperStatus;
  rule?: HornRule;
  diagnostics: string[];
  cyclePath?: string[];
  contradictionPair?: [string, string];
  extractedRoots?: {
    premiseRoot: string;
    secondPremiseRoot?: string;
    consequentRoot: string;
  };
}

export interface VisualRuleDraft {
  premiseRoot: string;
  secondPremiseRoot?: string;
  consequentRoot: string;
  binding: 'direct' | 'transitive';
  name?: string;
}

export interface RulePackImportResult {
  accepted: HornRule[];
  rejected: Array<{
    index: number;
    label: string;
    status: GatekeeperStatus;
    diagnostics: string[];
  }>;
  diagnostics: string[];
}

export interface ArabicRulePreset {
  id: string;
  arabic: string;
  label: string;
  expectedOutcome: 'ACCEPT' | 'REJECT_CYCLE' | 'REJECT_CONTRADICTION';
}

export const ARABIC_RULE_PRESETS: ArabicRulePreset[] = [
  {
    id: 'ar-rule-strike-harm',
    arabic: 'إِذَا ضَرَبَ X Y فَإِنَّهُ أَذَى X Y',
    label: 'Strike entails Harm (Valid)',
    expectedOutcome: 'ACCEPT',
  },
  {
    id: 'ar-rule-split-know',
    arabic: 'إِذَا فَلَقَ X Y فَإِنَّهُ عَلِمَ X Y',
    label: 'Split entails Know (Valid)',
    expectedOutcome: 'ACCEPT',
  },
  {
    id: 'ar-rule-cycle-test',
    arabic: 'إِذَا عَلِمَ X Y فَإِنَّهُ كَتَبَ X Y',
    label: 'Know entails Write (Cycle vs R1)',
    expectedOutcome: 'REJECT_CYCLE',
  },
  {
    id: 'ar-rule-contradiction-test',
    arabic: 'إِذَا سَلَمَ X Y فَإِنَّهُ أَذَى X Y',
    label: 'Peace entails Harm (Contradiction)',
    expectedOutcome: 'REJECT_CONTRADICTION',
  },
];

/**
 * Deterministic semantic opposition table checked by the Consistency Gatekeeper.
 * No root may entail (directly or transitively) a mutually contradictory root.
 */
export const CONTRADICTORY_ROOT_PAIRS: ReadonlyArray<[string, string]> = [
  ['س-ل-م', 'أ-ذ-ى'],
  ['س-ل-م', 'ض-ر-ب'],
];

function normalizeKeyword(token: string): string {
  return stripDiacritics(token)
    .replace(/[إأآٱ]/g, 'ا')
    .replace(/[؟?!.,،؛:()]+/g, '')
    .trim();
}

function isVariableToken(token: string): boolean {
  // Accept uppercase Latin variables (X, Y, Z, ?X) or single-letter Arabic schematic vars (س, ص, ع)
  const clean = token.replace(/^\?/, '').trim();
  return /^[A-Z][0-9]?$/.test(clean) || /^[سصعأبج]$/.test(clean);
}

function normalizeVariable(token: string): string {
  return token.replace(/^\?/, '').trim();
}

export function buildFormalNotation(
  kind: HornRuleKind,
  premiseRoot: string,
  consequentRoot: string,
  secondPremiseRoot?: string
): string {
  if (kind === 'transitive_chain') {
    if (premiseRoot === 'IS_A' && consequentRoot === 'IS_A') {
      return 'IS_A(?X, ?Y) ∧ IS_A(?Y, ?Z) ⇒ IS_A(?X, ?Z)';
    }
    if (premiseRoot === 'IN' && consequentRoot === 'IN') {
      return 'IN(?X, ?Y) ∧ IN(?Y, ?Z) ⇒ IN(?X, ?Z)';
    }
    if (premiseRoot === '*' && consequentRoot === '*') {
      return 'Fact(?R, ?X, ?Y) ∧ Fact(?R, ?Y, ?Z) ∧ (?X ≠ ?Z) ⇒ Chain(?R, ?X → ?Y → ?Z)';
    }
    const r2 = secondPremiseRoot ?? premiseRoot;
    return `Fact(${premiseRoot}, ?X, ?Y) ∧ Fact(${r2}, ?Y, ?Z) ∧ (?X ≠ ?Z) ⇒ Chain(${consequentRoot}, ?X → ?Y → ?Z)`;
  }
  return `Fact(${premiseRoot}, ?X, ?Y) ⇒ Entails(${consequentRoot}, ?X, ?Y)`;
}

/**
 * Seals any HornRule into a deterministic SHA-256 hash over its canonical sorted-key JSON payload.
 */
export async function computeRuleHash(rule: {
  kind: HornRuleKind;
  premiseRoot: string;
  secondPremiseRoot?: string;
  consequentRoot: string;
}): Promise<string> {
  const payload = canonicalStringify({
    consequentRoot: rule.consequentRoot,
    kind: rule.kind,
    premiseRoot: rule.premiseRoot,
    secondPremiseRoot: rule.secondPremiseRoot ?? null,
  });
  return sha256Hex(payload);
}

/**
 * Ensures seeded Horn rules carry deterministic SHA-256 hashes and source metadata.
 */
export async function sealRuleList(rules: HornRule[]): Promise<HornRule[]> {
  const sealed: HornRule[] = [];
  for (const r of rules) {
    const hash = r.ruleHash ?? (await computeRuleHash(r));
    sealed.push({
      ...r,
      source: r.source ?? 'seed',
      ruleHash: hash,
    });
  }
  return sealed;
}

const BUILTIN_RELATION_ROOTS = new Set(['IS_A', 'IN']);

function rootExistsInCorpus(root: string, corpus: LexiconCorpus): boolean {
  if (BUILTIN_RELATION_ROOTS.has(root)) {
    return true;
  }
  return corpus.roots.some((r) => r.root === root);
}

function buildImplicationAdjacency(rules: HornRule[]): Map<string, string[]> {
  const adj = new Map<string, string[]>();
  for (const r of rules) {
    if (!r.enabled || r.kind !== 'implication') continue;
    if (r.premiseRoot === '*' || r.consequentRoot === '*') continue;
    const list = adj.get(r.premiseRoot) ?? [];
    if (!list.includes(r.consequentRoot)) {
      list.push(r.consequentRoot);
    }
    adj.set(r.premiseRoot, list);
  }
  return adj;
}

/**
 * Finds a directed path from `start` to `target` in the implication graph using deterministic DFS.
 */
function findDirectedPath(
  adj: Map<string, string[]>,
  start: string,
  target: string
): string[] | null {
  const visited = new Set<string>();
  const stack: Array<{ node: string; path: string[] }> = [{ node: start, path: [start] }];

  while (stack.length > 0) {
    const current = stack.pop()!;
    if (current.node === target) {
      return current.path;
    }
    if (visited.has(current.node)) continue;
    visited.add(current.node);

    const neighbors = adj.get(current.node) ?? [];
    for (const next of neighbors) {
      if (!visited.has(next)) {
        stack.push({ node: next, path: [...current.path, next] });
      }
    }
  }

  return null;
}

function collectReachable(adj: Map<string, string[]>, start: string): Set<string> {
  const visited = new Set<string>([start]);
  const queue: string[] = [start];
  while (queue.length > 0) {
    const node = queue.shift()!;
    for (const next of adj.get(node) ?? []) {
      if (!visited.has(next)) {
        visited.add(next);
        queue.push(next);
      }
    }
  }
  return visited;
}

/**
 * Dry-run Consistency & Cycle Gatekeeper.
 * Validates a candidate Horn rule against the active lexicon and existing rule set:
 * 1. Verifies all roots exist in the active Arabic lexicon.
 * 2. Blocks duplicate rules.
 * 3. Detects direct self-loops and multi-hop graph cycles via DFS over active implications.
 * 4. Detects direct or transitive semantic contradictions (e.g. س-ل-م ⊥ أ-ذ-ى).
 * If valid, seals the rule with a native SHA-256 hash.
 */
export async function validateAndSealRule(
  candidate: Omit<HornRule, 'id' | 'ruleHash' | 'formalNotation'> & {
    id?: string;
    formalNotation?: string;
  },
  existingRules: HornRule[],
  corpus: LexiconCorpus,
  options?: { ignoreRuleId?: string; skipDuplicateCheck?: boolean }
): Promise<RuleCompileResult> {
  const diagnostics: string[] = [];
  const otherRules = options?.ignoreRuleId
    ? existingRules.filter((r) => r.id !== options.ignoreRuleId)
    : existingRules;

  // 1. Lexicon root existence checks
  if (candidate.kind === 'implication') {
    if (candidate.premiseRoot === '*' || !rootExistsInCorpus(candidate.premiseRoot, corpus)) {
      diagnostics.push(
        `Antecedent root "${candidate.premiseRoot}" was not found in the active Arabic lexicon.`
      );
    }
    if (candidate.consequentRoot === '*' || !rootExistsInCorpus(candidate.consequentRoot, corpus)) {
      diagnostics.push(
        `Consequent root "${candidate.consequentRoot}" was not found in the active Arabic lexicon.`
      );
    }
  } else {
    if (candidate.premiseRoot !== '*' && !rootExistsInCorpus(candidate.premiseRoot, corpus)) {
      diagnostics.push(
        `First premise root "${candidate.premiseRoot}" was not found in the active Arabic lexicon.`
      );
    }
    const r2 = candidate.secondPremiseRoot ?? candidate.premiseRoot;
    if (r2 !== '*' && !rootExistsInCorpus(r2, corpus)) {
      diagnostics.push(
        `Second premise root "${r2}" was not found in the active Arabic lexicon.`
      );
    }
    if (
      candidate.consequentRoot !== '*' &&
      !rootExistsInCorpus(candidate.consequentRoot, corpus)
    ) {
      diagnostics.push(
        `Consequent root "${candidate.consequentRoot}" was not found in the active Arabic lexicon.`
      );
    }
  }

  if (diagnostics.length > 0) {
    return {
      status: 'REJECTED_LEXICON',
      diagnostics,
    };
  }

  // 2. Duplicate rule check
  if (!options?.skipDuplicateCheck) {
    const duplicate = otherRules.find(
      (r) =>
        r.kind === candidate.kind &&
        r.premiseRoot === candidate.premiseRoot &&
        (r.secondPremiseRoot ?? (r.kind === 'transitive_chain' ? r.premiseRoot : '')) ===
          (candidate.secondPremiseRoot ??
            (candidate.kind === 'transitive_chain' ? candidate.premiseRoot : '')) &&
        r.consequentRoot === candidate.consequentRoot
    );

    if (duplicate) {
      return {
        status: 'REJECTED_DUPLICATE',
        diagnostics: [
          `Duplicate rule rejected: identical clause already exists as ${duplicate.id} (${duplicate.name}).`,
        ],
      };
    }
  }

  // 3. Cycle detection for implication rules (direct self-loop + multi-hop DFS cycle)
  if (candidate.kind === 'implication') {
    if (candidate.premiseRoot === candidate.consequentRoot) {
      return {
        status: 'REJECTED_CYCLE',
        cyclePath: [candidate.premiseRoot, candidate.consequentRoot],
        diagnostics: [
          `Reflexive self-loop cycle rejected: ${candidate.premiseRoot} → ${candidate.consequentRoot}. A Horn implication cannot entail its own antecedent root.`,
        ],
      };
    }

    const adj = buildImplicationAdjacency(otherRules);
    const existingReversePath = findDirectedPath(
      adj,
      candidate.consequentRoot,
      candidate.premiseRoot
    );

    if (existingReversePath) {
      const fullCycle = [candidate.premiseRoot, ...existingReversePath];
      return {
        status: 'REJECTED_CYCLE',
        cyclePath: fullCycle,
        diagnostics: [
          `Implication cycle rejected by Gatekeeper: adding ${candidate.premiseRoot} ⇒ ${candidate.consequentRoot} closes a directed loop (${fullCycle.join(' → ')}).`,
        ],
      };
    }

    // 4. Semantic contradiction check (direct or transitive reachability of contradictory pairs)
    const nextList = [...(adj.get(candidate.premiseRoot) ?? []), candidate.consequentRoot];
    adj.set(candidate.premiseRoot, nextList);

    const allNodes = new Set<string>([candidate.premiseRoot, candidate.consequentRoot]);
    for (const [k, vals] of adj.entries()) {
      allNodes.add(k);
      vals.forEach((v) => allNodes.add(v));
    }

    for (const startNode of allNodes) {
      const reachable = collectReachable(adj, startNode);
      for (const [pairA, pairB] of CONTRADICTORY_ROOT_PAIRS) {
        if (reachable.has(pairA) && reachable.has(pairB)) {
          return {
            status: 'REJECTED_CONTRADICTION',
            contradictionPair: [pairA, pairB],
            diagnostics: [
              `Logical contradiction rejected by Gatekeeper: root "${startNode}" would simultaneously entail opposing roots "${pairA}" and "${pairB}" (${pairA} ⊥ ${pairB}).`,
            ],
          };
        }
      }
    }
  } else {
    // Contradiction check for concrete transitive_chain rules
    const r2 = candidate.secondPremiseRoot ?? candidate.premiseRoot;
    for (const [pairA, pairB] of CONTRADICTORY_ROOT_PAIRS) {
      const premises = new Set([candidate.premiseRoot, r2]);
      if (
        (premises.has(pairA) && candidate.consequentRoot === pairB) ||
        (premises.has(pairB) && candidate.consequentRoot === pairA)
      ) {
        return {
          status: 'REJECTED_CONTRADICTION',
          contradictionPair: [pairA, pairB],
          diagnostics: [
            `Logical contradiction rejected by Gatekeeper: transitive rule entails "${candidate.consequentRoot}" from opposing premise (${pairA} ⊥ ${pairB}).`,
          ],
        };
      }
    }
  }

  // 5. Compute deterministic ID and SHA-256 rule seal
  const nextId = candidate.id ?? generateNextRuleId(otherRules);
  const formalNotation =
    candidate.formalNotation ??
    buildFormalNotation(
      candidate.kind,
      candidate.premiseRoot,
      candidate.consequentRoot,
      candidate.secondPremiseRoot
    );
  const ruleHash = await computeRuleHash({
    kind: candidate.kind,
    premiseRoot: candidate.premiseRoot,
    secondPremiseRoot: candidate.secondPremiseRoot,
    consequentRoot: candidate.consequentRoot,
  });

  const sealedRule: HornRule = {
    id: nextId,
    name: candidate.name,
    kind: candidate.kind,
    enabled: candidate.enabled,
    premiseRoot: candidate.premiseRoot,
    ...(candidate.secondPremiseRoot ? { secondPremiseRoot: candidate.secondPremiseRoot } : {}),
    consequentRoot: candidate.consequentRoot,
    description: candidate.description,
    formalNotation,
    ruleHash,
    source: candidate.source ?? 'visual_builder',
    ...(candidate.arabicRule ? { arabicRule: candidate.arabicRule } : {}),
  };

  return {
    status: 'ACCEPTED',
    rule: sealedRule,
    diagnostics: [
      `Gatekeeper passed (0 cycles, 0 contradictions). Sealed rule ${sealedRule.id} with SHA-256 ${ruleHash.slice(0, 14)}….`,
    ],
    extractedRoots: {
      premiseRoot: sealedRule.premiseRoot,
      secondPremiseRoot: sealedRule.secondPremiseRoot,
      consequentRoot: sealedRule.consequentRoot,
    },
  };
}

function generateNextRuleId(existingRules: HornRule[]): string {
  const existingIds = new Set(existingRules.map((r) => r.id));
  let idx = 1;
  while (existingIds.has(`D${idx}`)) {
    idx++;
  }
  return `D${idx}`;
}

/**
 * Checks whether toggling a currently disabled rule back to enabled would introduce
 * a cycle or contradiction with the currently active rule set.
 */
export async function checkRuleActivation(
  rule: HornRule,
  allRules: HornRule[],
  corpus: LexiconCorpus
): Promise<RuleCompileResult> {
  if (rule.enabled) {
    // Disabling a rule is always monotonicity-safe
    return {
      status: 'ACCEPTED',
      rule: { ...rule, enabled: false },
      diagnostics: [`Disabled rule ${rule.id}.`],
    };
  }
  return validateAndSealRule(
    { ...rule, enabled: true },
    allRules,
    corpus,
    { ignoreRuleId: rule.id, skipDuplicateCheck: true }
  );
}

/**
 * Method 1: Arabic Conditional Parser.
 * Parses structured Arabic إِذَا rules such as:
 *   - `إِذَا ضَرَبَ X Y فَإِنَّهُ أَذَى X Y`
 *   - `إِذَا كَتَبَ X Y فَإِنَّهُ عَلِمَ X Y`
 *   - `إِذَا ضَرَبَ X Y وَ ضَرَبَ Y Z فَإِنَّهُ أَذَى X Z`
 * Extracts verb roots deterministically via `unzipper.ts` and validates through the Gatekeeper.
 */
export async function compileArabicConditionalRule(
  rawInput: string,
  existingRules: HornRule[],
  corpus: LexiconCorpus,
  customName?: string
): Promise<RuleCompileResult> {
  const trimmed = rawInput.trim().replace(/[.,،؛؟?!]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!trimmed) {
    return {
      status: 'REJECTED_SYNTAX',
      diagnostics: [
        'Empty Arabic conditional rule. Expected format: إِذَا <فعل> X Y فَإِنَّهُ <فعل> X Y',
      ],
    };
  }

  const rawTokens = trimmed.split(' ').filter((t) => t.length > 0);
  if (rawTokens.length < 7) {
    return {
      status: 'REJECTED_SYNTAX',
      diagnostics: [
        'Rule is too short. Expected: إِذَا <فعل١> X Y فَإِنَّهُ <فعل٢> X Y (or transitive: إِذَا <فعل١> X Y وَ <فعل٢> Y Z فَإِنَّهُ <فعل٣> X Z).',
      ],
    };
  }

  // Guard 1: Must begin with إِذَا
  const firstNorm = normalizeKeyword(rawTokens[0]);
  if (firstNorm !== 'اذا') {
    return {
      status: 'REJECTED_SYNTAX',
      diagnostics: [
        `Rule must begin with the Arabic conditional particle "إِذَا" (received "${rawTokens[0]}").`,
      ],
    };
  }

  // Guard 2: Find consequent marker فَإِنَّهُ / فَإِنَّ / فَإِن
  const thenKeywords = new Set(['فانه', 'فان', 'فانها']);
  const thenIdx = rawTokens.findIndex((tok, i) => i > 0 && thenKeywords.has(normalizeKeyword(tok)));
  if (thenIdx === -1) {
    return {
      status: 'REJECTED_SYNTAX',
      diagnostics: [
        'Missing Arabic consequent marker "فَإِنَّهُ" (or "فَإِنَّ"). Expected: إِذَا <فعل١> X Y فَإِنَّهُ <فعل٢> X Y.',
      ],
    };
  }

  const antecedentTokens = rawTokens.slice(1, thenIdx);
  const consequentTokens = rawTokens.slice(thenIdx + 1);

  // Guard 3: Reject negated consequent heads (لَا) as Horn contradiction
  if (consequentTokens.length > 0 && normalizeKeyword(consequentTokens[0]) === 'لا') {
    return {
      status: 'REJECTED_CONTRADICTION',
      diagnostics: [
        'Negated consequent head ("لَا ...") is prohibited in positive Horn clauses and constitutes a contradiction.',
      ],
    };
  }

  if (consequentTokens.length !== 3) {
    return {
      status: 'REJECTED_SYNTAX',
      diagnostics: [
        `Consequent clause must contain exactly 3 tokens (<verb> <var1> <var2>), received ${consequentTokens.length} ("${consequentTokens.join(' ')}").`,
      ],
    };
  }

  const [consVerbTok, consVar1Tok, consVar2Tok] = consequentTokens;
  if (!isVariableToken(consVar1Tok) || !isVariableToken(consVar2Tok)) {
    return {
      status: 'REJECTED_SYNTAX',
      diagnostics: [
        `Consequent variables must be symbolic variables (e.g. X Y or X Z), received "${consVar1Tok} ${consVar2Tok}".`,
      ],
    };
  }
  const consV1 = normalizeVariable(consVar1Tok);
  const consV2 = normalizeVariable(consVar2Tok);

  // Unzip consequent verb via unzipper.ts
  const unzippedConsVerb = unzipWord(consVerbTok, corpus);
  const consVerbCand = unzippedConsVerb.candidates.find((c) => c.pos === 'V');
  if (!consVerbCand) {
    return {
      status: 'REJECTED_LEXICON',
      diagnostics: [
        `Consequent verb "${consVerbTok}" could not be unzipped into a verb (POS=V) in the active Arabic lexicon.`,
      ],
    };
  }

  // Case A: Direct Implication — antecedent has 3 tokens: <V1> X Y
  if (antecedentTokens.length === 3) {
    const [premVerbTok, premVar1Tok, premVar2Tok] = antecedentTokens;
    if (!isVariableToken(premVar1Tok) || !isVariableToken(premVar2Tok)) {
      return {
        status: 'REJECTED_SYNTAX',
        diagnostics: [
          `Antecedent variables must be symbolic variables (e.g. X Y), received "${premVar1Tok} ${premVar2Tok}".`,
        ],
      };
    }

    const premV1 = normalizeVariable(premVar1Tok);
    const premV2 = normalizeVariable(premVar2Tok);
    if (premV1 === premV2) {
      return {
        status: 'REJECTED_SYNTAX',
        diagnostics: ['Antecedent variables must be distinct (e.g. X Y).'],
      };
    }
    if (consV1 !== premV1 || consV2 !== premV2) {
      return {
        status: 'REJECTED_SYNTAX',
        diagnostics: [
          `Variable binding mismatch: antecedent binds (${premV1}, ${premV2}) but consequent references (${consV1}, ${consV2}). Expected (${premV1}, ${premV2}).`,
        ],
      };
    }

    const unzippedPremVerb = unzipWord(premVerbTok, corpus);
    const premVerbCand = unzippedPremVerb.candidates.find((c) => c.pos === 'V');
    if (!premVerbCand) {
      return {
        status: 'REJECTED_LEXICON',
        diagnostics: [
          `Antecedent verb "${premVerbTok}" could not be unzipped into a verb (POS=V) in the active Arabic lexicon.`,
        ],
      };
    }

    const premMeaning =
      corpus.roots.find((r) => r.root === premVerbCand.root)?.core_meaning ?? premVerbCand.root;
    const consMeaning =
      corpus.roots.find((r) => r.root === consVerbCand.root)?.core_meaning ?? consVerbCand.root;

    const ruleName =
      customName?.trim() || `${premVerbTok} (${premMeaning}) ⇒ ${consVerbTok} (${consMeaning})`;

    return validateAndSealRule(
      {
        name: ruleName,
        kind: 'implication',
        enabled: true,
        premiseRoot: premVerbCand.root,
        consequentRoot: consVerbCand.root,
        description: `Compiled from Arabic conditional "${trimmed}" via unzipper.ts (${premVerbCand.root} ⇒ ${consVerbCand.root}).`,
        source: 'arabic_conditional',
        arabicRule: trimmed,
      },
      existingRules,
      corpus
    );
  }

  // Case B: Transitive 2-Premise Implication:
  // `إِذَا <V1> X Y وَ <V2> Y Z فَإِنَّهُ <V3> X Z` or attached `وَ<V2>`
  let prem1VerbTok: string | null = null;
  let p1v1 = '';
  let p1v2 = '';
  let prem2VerbTok: string | null = null;
  let p2v1 = '';
  let p2v2 = '';

  if (antecedentTokens.length === 7 && normalizeKeyword(antecedentTokens[3]) === 'و') {
    [prem1VerbTok, p1v1, p1v2] = antecedentTokens.slice(0, 3);
    [prem2VerbTok, p2v1, p2v2] = antecedentTokens.slice(4, 7);
  } else if (
    antecedentTokens.length === 6 &&
    antecedentTokens[3].startsWith('و')
  ) {
    [prem1VerbTok, p1v1, p1v2] = antecedentTokens.slice(0, 3);
    // Strip leading conjunction وَ or و
    prem2VerbTok = antecedentTokens[3].replace(/^و[\u064E\u0652]?/, '');
    [p2v1, p2v2] = antecedentTokens.slice(4, 6);
  }

  if (prem1VerbTok && prem2VerbTok) {
    if (
      !isVariableToken(p1v1) ||
      !isVariableToken(p1v2) ||
      !isVariableToken(p2v1) ||
      !isVariableToken(p2v2)
    ) {
      return {
        status: 'REJECTED_SYNTAX',
        diagnostics: ['Transitive rule variables must be symbolic variables (X, Y, Z).'],
      };
    }
    const nv1 = normalizeVariable(p1v1);
    const nv2 = normalizeVariable(p1v2);
    const nv2b = normalizeVariable(p2v1);
    const nv3 = normalizeVariable(p2v2);

    if (nv2 !== nv2b || consV1 !== nv1 || consV2 !== nv3 || nv1 === nv3) {
      return {
        status: 'REJECTED_SYNTAX',
        diagnostics: [
          `Transitive binding mismatch: expected (${nv1}, ${nv2}) ∧ (${nv2}, ${nv3}) ⇒ (${nv1}, ${nv3}).`,
        ],
      };
    }

    const cand1 = unzipWord(prem1VerbTok, corpus).candidates.find((c) => c.pos === 'V');
    const cand2 = unzipWord(prem2VerbTok, corpus).candidates.find((c) => c.pos === 'V');
    if (!cand1 || !cand2) {
      return {
        status: 'REJECTED_LEXICON',
        diagnostics: [
          `Could not unzip transitive premise verb(s): "${!cand1 ? prem1VerbTok : prem2VerbTok}" not found as POS=V in lexicon.`,
        ],
      };
    }

    const ruleName =
      customName?.trim() || `Transitive ${cand1.root} ∧ ${cand2.root} ⇒ ${consVerbCand.root}`;

    return validateAndSealRule(
      {
        name: ruleName,
        kind: 'transitive_chain',
        enabled: true,
        premiseRoot: cand1.root,
        secondPremiseRoot: cand2.root,
        consequentRoot: consVerbCand.root,
        description: `Compiled transitive Arabic conditional "${trimmed}" via unzipper.ts.`,
        source: 'arabic_conditional',
        arabicRule: trimmed,
      },
      existingRules,
      corpus
    );
  }

  return {
    status: 'REJECTED_SYNTAX',
    diagnostics: [
      `Unsupported antecedent structure ("${antecedentTokens.join(' ')}"). Expected 3 tokens (<verb> X Y) or transitive (<verb1> X Y وَ <verb2> Y Z).`,
    ],
  };
}

/**
 * Method 2: Visual Rule Builder Compiler.
 * Compiles dropdown selections for Antecedent Root, Consequent Root, and Variable Binding
 * into a Gatekeeper-verified, SHA-256-sealed HornRule.
 */
export async function compileVisualRule(
  draft: VisualRuleDraft,
  existingRules: HornRule[],
  corpus: LexiconCorpus
): Promise<RuleCompileResult> {
  const kind: HornRuleKind = draft.binding === 'transitive' ? 'transitive_chain' : 'implication';
  const secondPremiseRoot =
    kind === 'transitive_chain' ? draft.secondPremiseRoot ?? draft.premiseRoot : undefined;

  const premLabel =
    draft.premiseRoot === '*'
      ? 'Any Root'
      : corpus.roots.find((r) => r.root === draft.premiseRoot)?.core_meaning ?? draft.premiseRoot;
  const consLabel =
    draft.consequentRoot === '*'
      ? 'Same Root'
      : corpus.roots.find((r) => r.root === draft.consequentRoot)?.core_meaning ??
        draft.consequentRoot;

  const defaultName =
    kind === 'transitive_chain'
      ? `Transitive: ${draft.premiseRoot} → ${draft.consequentRoot}`
      : `${draft.premiseRoot} (${premLabel}) ⇒ ${draft.consequentRoot} (${consLabel})`;

  return validateAndSealRule(
    {
      name: draft.name?.trim() || defaultName,
      kind,
      enabled: true,
      premiseRoot: draft.premiseRoot,
      ...(secondPremiseRoot ? { secondPremiseRoot } : {}),
      consequentRoot: draft.consequentRoot,
      description:
        kind === 'transitive_chain'
          ? `Visual transitive rule: (${draft.premiseRoot}, X, Y) ∧ (${secondPremiseRoot}, Y, Z) ⇒ (${draft.consequentRoot}, X, Z).`
          : `Visual implication rule: (${draft.premiseRoot}, X, Y) ⇒ (${draft.consequentRoot}, X, Y).`,
      source: 'visual_builder',
    },
    existingRules,
    corpus
  );
}

/**
 * Method 3a: Export current Horn rules as a portable JSON rule pack.
 */
export function exportRulePackJson(rules: HornRule[]): string {
  const portable = rules.map((r) => ({
    id: r.id,
    name: r.name,
    kind: r.kind,
    enabled: r.enabled,
    premiseRoot: r.premiseRoot,
    ...(r.secondPremiseRoot ? { secondPremiseRoot: r.secondPremiseRoot } : {}),
    consequentRoot: r.consequentRoot,
    description: r.description,
    ...(r.arabicRule ? { arabicRule: r.arabicRule } : {}),
    ...(r.ruleHash ? { ruleHash: r.ruleHash } : {}),
  }));
  return JSON.stringify(portable, null, 2);
}

/**
 * Method 3b: Import a JSON array of Horn rules at runtime, validating every entry sequentially
 * through the Consistency & Cycle Gatekeeper before sealing and activating.
 */
export async function importRulePackJson(
  rawJson: string,
  existingRules: HornRule[],
  corpus: LexiconCorpus
): Promise<RulePackImportResult> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch (err) {
    return {
      accepted: [],
      rejected: [],
      diagnostics: [
        `Invalid JSON syntax: ${err instanceof Error ? err.message : 'Unable to parse rule pack'}.`,
      ],
    };
  }

  const rawArray = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' && Array.isArray((parsed as Record<string, unknown>).rules)
      ? ((parsed as Record<string, unknown>).rules as unknown[])
      : null;

  if (!rawArray) {
    return {
      accepted: [],
      rejected: [],
      diagnostics: ['Rule pack JSON must be an array of Horn rule objects (or { "rules": [...] }).'],
    };
  }

  if (rawArray.length === 0) {
    return {
      accepted: [],
      rejected: [],
      diagnostics: ['Rule pack JSON array is empty.'],
    };
  }

  const accepted: HornRule[] = [];
  const rejected: RulePackImportResult['rejected'] = [];
  const diagnostics: string[] = [];
  const workingRules: HornRule[] = [...existingRules];

  for (let i = 0; i < rawArray.length; i++) {
    const item = rawArray[i];
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      rejected.push({
        index: i,
        label: `Rule #${i + 1}`,
        status: 'REJECTED_SYNTAX',
        diagnostics: [`rules[${i}] must be a JSON object.`],
      });
      continue;
    }

    const obj = item as Record<string, unknown>;
    const kind = obj.kind === 'transitive_chain' ? 'transitive_chain' : obj.kind === 'implication' ? 'implication' : null;
    const premiseRoot = typeof obj.premiseRoot === 'string' ? obj.premiseRoot.trim() : '';
    const consequentRoot = typeof obj.consequentRoot === 'string' ? obj.consequentRoot.trim() : '';
    const secondPremiseRoot =
      typeof obj.secondPremiseRoot === 'string' && obj.secondPremiseRoot.trim()
        ? obj.secondPremiseRoot.trim()
        : undefined;
    const name =
      typeof obj.name === 'string' && obj.name.trim()
        ? obj.name.trim()
        : `${premiseRoot || '?'} ⇒ ${consequentRoot || '?'}`;
    const description =
      typeof obj.description === 'string' && obj.description.trim()
        ? obj.description.trim()
        : `Imported from JSON rule pack (${premiseRoot} ⇒ ${consequentRoot}).`;
    const enabled = typeof obj.enabled === 'boolean' ? obj.enabled : true;
    const arabicRule = typeof obj.arabicRule === 'string' ? obj.arabicRule.trim() : undefined;

    if (!kind || !premiseRoot || !consequentRoot) {
      rejected.push({
        index: i,
        label: name,
        status: 'REJECTED_SYNTAX',
        diagnostics: [
          `rules[${i}] requires "kind" ("implication" | "transitive_chain"), "premiseRoot", and "consequentRoot".`,
        ],
      });
      continue;
    }

    const requestedId =
      typeof obj.id === 'string' && obj.id.trim() && !workingRules.some((r) => r.id === obj.id)
        ? obj.id.trim()
        : undefined;

    const gate = await validateAndSealRule(
      {
        id: requestedId,
        name,
        kind,
        enabled,
        premiseRoot,
        secondPremiseRoot,
        consequentRoot,
        description,
        source: 'json_import',
        arabicRule,
      },
      workingRules,
      corpus
    );

    if (gate.status === 'ACCEPTED' && gate.rule) {
      accepted.push(gate.rule);
      workingRules.push(gate.rule);
    } else {
      rejected.push({
        index: i,
        label: name,
        status: gate.status,
        diagnostics: gate.diagnostics,
      });
    }
  }

  diagnostics.push(
    `Imported ${accepted.length} valid rule${accepted.length === 1 ? '' : 's'}${
      rejected.length > 0
        ? `; Gatekeeper rejected ${rejected.length} invalid/cyclic/conflicting rule${rejected.length === 1 ? '' : 's'}`
        : ''
    }.`
  );

  return { accepted, rejected, diagnostics };
}
