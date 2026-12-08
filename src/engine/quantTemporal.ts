import { stripDiacritics } from './lexicon';
import { canonicalStringify, sha256Hex } from './proof';

// =========================================================================
// DETERMINISTIC QUANTITATIVE & TEMPORAL ENGINE (ZERO-LLM, EXACT ARITHMETIC)
// =========================================================================

export type QuantOperator = '>' | '<' | '==' | '>=' | '<=';

export interface QuantitativeFact {
  id: string;
  entityRaw: string;
  entityKey: string;
  operator: QuantOperator;
  /** Exact scaled BigInt numerator (scale = 10^6) so decimal comparisons have zero IEEE-754 drift */
  scaledValue: string; // serialized BigInt string for JSON portability
  displayValue: string;
  unit: string | null;
  arabicSurface: string;
  proofHash: string;
}

export interface TemporalEdge {
  id: string;
  /** Canonical direction: earlier < later */
  earlierRaw: string;
  earlierKey: string;
  laterRaw: string;
  laterKey: string;
  /** Original Arabic surface (may have been expressed via قَبْلَ or بَعْدَ) */
  arabicSurface: string;
  isoDateEarlier?: string;
  isoDateLater?: string;
  proofHash: string;
}

export interface QuantitativeTriggerRule {
  id: string;
  name: string;
  entityKey: string;
  operator: QuantOperator;
  thresholdValue: string;
  consequentArabic: string;
  consequentEnglish: string;
  source: 'domain_pack' | 'self_taught';
  ruleHash?: string;
}

export interface QuantTemporalStore {
  quantFacts: QuantitativeFact[];
  temporalEdges: TemporalEdge[];
  quantRules: QuantitativeTriggerRule[];
}

export function createEmptyQuantTemporalStore(): QuantTemporalStore {
  return {
    quantFacts: [],
    temporalEdges: [],
    quantRules: [],
  };
}

const SCALE_DIGITS = 6;
const SCALE_FACTOR = 1_000_000n;

function normalizeArabicDigits(input: string): string {
  return input
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/٫/g, '.');
}

export function parseExactScaledDecimal(raw: string): bigint | null {
  const clean = normalizeArabicDigits(raw).replace(/,/g, '').trim();
  const match = clean.match(/^(-?\d+)(?:\.(\d+))?$/);
  if (!match) return null;
  const intPart = BigInt(match[1]);
  const fracRaw = (match[2] ?? '').slice(0, SCALE_DIGITS).padEnd(SCALE_DIGITS, '0');
  const fracPart = BigInt(fracRaw);
  return intPart < 0n || clean.startsWith('-')
    ? intPart * SCALE_FACTOR - fracPart
    : intPart * SCALE_FACTOR + fracPart;
}

export function normalizeQuantEntityKey(entity: string): string {
  return stripDiacritics(entity)
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة$/g, 'ه')
    .replace(/^ال/, '')
    .replace(/[؟?!.,،؛]+$/g, '')
    .replace(/^(?:the|a|an)\s+/i, '')
    .trim()
    .toLowerCase();
}

function bareArabic(s: string): string {
  return normalizeArabicDigits(stripDiacritics(s))
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/[؟?!.,،؛]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isIsoDate(tok: string): boolean {
  return ISO_DATE_RE.test(normalizeArabicDigits(tok).trim());
}

// =========================================================================
// DETECTION
// =========================================================================

export function isQuantitativeClause(input: string): boolean {
  const b = bareArabic(input);
  if (/^(هل|كم|is|what|how)\b/i.test(b)) return false;
  if (/^(اذا|ان|if)\b/i.test(b)) return false;
  if (/(اكثر من|اكبر من|اقل من|اصغر من|يساوي|تساوي|تجاوز|يتجاوز|لا يقل عن|لا يتجاوز)/.test(b)) {
    return /\d/.test(b);
  }
  if (
    /^(?:the\s+)?[a-z_][a-z0-9_\s]{1,30}\s+(?:is\s+|equals\s+|does\s+not\s+exceed\s+|cannot\s+exceed\s+|must\s+not\s+exceed\s+|is\s+at\s+most\s+|is\s+at\s+least\s+|is\s+greater\s+than\s+|is\s+less\s+than\s+)-?\d+(?:\.\d+)?(?:\s+[a-zA-Z$€£%]+)?$/i.test(
      b
    )
  ) {
    return true;
  }
  // Direct measurement predication: e.g. `المدة 30 يوما`, `السعر 500`, `الكمية 120 مترا`
  const parts = b.split(/\s+/);
  if (parts.length >= 2 && parts.length <= 4 && parseExactScaledDecimal(parts[1]) !== null) {
    return true;
  }
  return false;
}

export function isTemporalClause(input: string): boolean {
  const b = bareArabic(input);
  if (/^(هل|متى)\b/.test(b)) return false;
  if (/^(اذا|ان)\b/.test(b)) return false;
  const tokens = b.split(/\s+/);
  return tokens.length >= 3 && tokens.some((t, i) => i > 0 && i < tokens.length - 1 && (t === 'قبل' || t === 'بعد'));
}

export function isQuantOrTemporalQuery(input: string): boolean {
  const b = bareArabic(input);
  const trimmed = input.trim();
  if (/^هل\s+.+\s+(قبل|بعد)\s+\S+/.test(b)) return true;
  if (/^هل\s+.+\s+(اكثر من|اقل من|يساوي|اكبر من|اصغر من)\s+-?\d/.test(b)) return true;
  if (/^كم\s+\S+/.test(b)) return true;
  if (/^is\s+.+\s+(before|after|greater than|more than|less than|at most|at least|equal to)\s+/i.test(trimmed)) {
    return true;
  }
  if (/^(?:what(?:'s|\s+is)|how\s+(?:much|many)(?:\s+is)?)\s+(?:the\s+)?[a-z0-9_\s-]{2,40}\??$/i.test(trimmed)) {
    return true;
  }
  return false;
}

// =========================================================================
// QUANTITATIVE PARSING, CONSISTENCY GUARD & RULE FIRING
// =========================================================================

export interface QuantCommitResult {
  status: 'VERIFIED' | 'HALT';
  fact?: QuantitativeFact;
  nextStore: QuantTemporalStore;
  triggeredConclusions: Array<{
    ruleId: string;
    ruleName: string;
    arabic: string;
    english: string;
    proofHash: string;
  }>;
  explanation: string;
  conflictParentHashes?: string[];
  proofHash: string;
}

function checkQuantPairConflict(
  opA: QuantOperator,
  valA: bigint,
  opB: QuantOperator,
  valB: bigint
): string | null {
  // Check satisfiability of (x opA valA) ∧ (x opB valB) over exact scaled decimals
  const checkPoint = (x: bigint, op: QuantOperator, v: bigint): boolean => {
    switch (op) {
      case '==':
        return x === v;
      case '>':
        return x > v;
      case '>=':
        return x >= v;
      case '<':
        return x < v;
      case '<=':
        return x <= v;
    }
  };

  if (opA === '==' && !checkPoint(valA, opB, valB)) {
    return `Exact value (${valA / SCALE_FACTOR}) violates ${opB} ${valB / SCALE_FACTOR}`;
  }
  if (opB === '==' && !checkPoint(valB, opA, valA)) {
    return `Exact value (${valB / SCALE_FACTOR}) violates ${opA} ${valA / SCALE_FACTOR}`;
  }

  // Lower bound vs upper bound check
  const lowerA = opA === '>' || opA === '>=' ? { v: valA, strict: opA === '>' } : null;
  const upperA = opA === '<' || opA === '<=' ? { v: valA, strict: opA === '<' } : null;
  const lowerB = opB === '>' || opB === '>=' ? { v: valB, strict: opB === '>' } : null;
  const upperB = opB === '<' || opB === '<=' ? { v: valB, strict: opB === '<' } : null;

  const lower = lowerA ?? lowerB;
  const upper = upperA ?? upperB;
  if (lower && upper) {
    if (lower.v > upper.v || (lower.v === upper.v && (lower.strict || upper.strict))) {
      return `Unsatisfiable interval: cannot be simultaneously ${opA} ${Number(valA) / 1e6} and ${opB} ${Number(valB) / 1e6}`;
    }
  }
  return null;
}

function doesFactTriggerRule(
  factOp: QuantOperator,
  factVal: bigint,
  ruleOp: QuantOperator,
  ruleVal: bigint
): boolean {
  if (factOp === '==') {
    if (ruleOp === '>') return factVal > ruleVal;
    if (ruleOp === '>=') return factVal >= ruleVal;
    if (ruleOp === '<') return factVal < ruleVal;
    if (ruleOp === '<=') return factVal <= ruleVal;
    if (ruleOp === '==') return factVal === ruleVal;
  }
  if (ruleOp === '>' && (factOp === '>' || factOp === '>=')) {
    return factOp === '>' ? factVal >= ruleVal : factVal > ruleVal;
  }
  if (ruleOp === '>=' && (factOp === '>' || factOp === '>=')) {
    return factVal >= ruleVal;
  }
  if (ruleOp === '<' && (factOp === '<' || factOp === '<=')) {
    return factOp === '<' ? factVal <= ruleVal : factVal < ruleVal;
  }
  if (ruleOp === '<=' && (factOp === '<' || factOp === '<=')) {
    return factVal <= ruleVal;
  }
  return false;
}

export async function parseAndCommitQuantitativeClause(
  input: string,
  store: QuantTemporalStore
): Promise<QuantCommitResult> {
  const b = bareArabic(input);

  let entityRaw = '';
  let operator: QuantOperator = '==';
  let numStr = '';
  let unit: string | null = null;

  const opPatterns: Array<{ re: RegExp; op: QuantOperator }> = [
    { re: /^(.+?)\s+(?:اكثر من او يساوي|لا يقل عن)\s+(-?\d+(?:\.\d+)?)(?:\s+(\S+))?$/, op: '>=' },
    { re: /^(.+?)\s+(?:اقل من او يساوي|لا يتجاوز)\s+(-?\d+(?:\.\d+)?)(?:\s+(\S+))?$/, op: '<=' },
    { re: /^(.+?)\s+(?:اكثر من|اكبر من|يتجاوز|تجاوز)\s+(-?\d+(?:\.\d+)?)(?:\s+(\S+))?$/, op: '>' },
    { re: /^(.+?)\s+(?:اقل من|اصغر من)\s+(-?\d+(?:\.\d+)?)(?:\s+(\S+))?$/, op: '<' },
    { re: /^(.+?)\s+(?:يساوي|تساوي)\s+(-?\d+(?:\.\d+)?)(?:\s+(\S+))?$/, op: '==' },
    { re: /^(?:the\s+)?(.+?)\s+(?:is\s+at\s+least|is\s+greater\s+than\s+or\s+equal\s+to)\s+(-?\d+(?:\.\d+)?)(?:\s+(\S+))?$/i, op: '>=' },
    { re: /^(?:the\s+)?(.+?)\s+(?:is\s+at\s+most|does\s+not\s+exceed|cannot\s+exceed|must\s+not\s+exceed|is\s+less\s+than\s+or\s+equal\s+to)\s+(-?\d+(?:\.\d+)?)(?:\s+(\S+))?$/i, op: '<=' },
    { re: /^(?:the\s+)?(.+?)\s+(?:is\s+greater\s+than|exceeds)\s+(-?\d+(?:\.\d+)?)(?:\s+(\S+))?$/i, op: '>' },
    { re: /^(?:the\s+)?(.+?)\s+(?:is\s+less\s+than)\s+(-?\d+(?:\.\d+)?)(?:\s+(\S+))?$/i, op: '<' },
    { re: /^(?:the\s+)?(.+?)\s+(?:is|equals)\s+(-?\d+(?:\.\d+)?)(?:\s+(\S+))?$/i, op: '==' },
    { re: /^(\S+)\s+(-?\d+(?:\.\d+)?)(?:\s+(\S+))?$/, op: '==' },
  ];

  let matched = false;
  for (const p of opPatterns) {
    const m = b.match(p.re);
    if (m) {
      entityRaw = m[1].trim();
      operator = p.op;
      numStr = m[2].trim();
      unit = m[3]?.trim() ?? null;
      matched = true;
      break;
    }
  }

  const scaled = matched ? parseExactScaledDecimal(numStr) : null;
  if (!matched || scaled === null || !entityRaw) {
    const h = await sha256Hex(canonicalStringify({ halt: 'quant_parse_fail', input }));
    return {
      status: 'HALT',
      nextStore: store,
      triggeredConclusions: [],
      explanation: `Could not parse quantitative clause "${input}". Use e.g. "السعر أكثر من 500" or "المدة 30 يوما".`,
      proofHash: h,
    };
  }

  const entityKey = normalizeQuantEntityKey(entityRaw);

  // Check consistency against all existing quantitative constraints for the same entity
  for (const existing of store.quantFacts) {
    if (existing.entityKey !== entityKey) continue;
    const conflict = checkQuantPairConflict(
      existing.operator,
      BigInt(existing.scaledValue),
      operator,
      scaled
    );
    if (conflict) {
      const h = await sha256Hex(
        canonicalStringify({
          halt: 'QUANT_CONTRADICTION',
          entityKey,
          incoming: `${operator} ${numStr}`,
          existingId: existing.id,
          parentHash: existing.proofHash,
        })
      );
      return {
        status: 'HALT',
        nextStore: store,
        triggeredConclusions: [],
        conflictParentHashes: [existing.proofHash],
        explanation: `CONTRADICTION HALT: Quantitative Conflict on "${entityRaw}" — ${conflict} (conflicts with committed ${existing.id}: "${existing.arabicSurface}", hash ${existing.proofHash.slice(0, 12)}…).`,
        proofHash: h,
      };
    }
  }

  const opAr =
    operator === '>'
      ? 'أَكْثَرُ مِنْ'
      : operator === '<'
        ? 'أَقَلُّ مِنْ'
        : operator === '>='
          ? 'لَا يَقِلُّ عَنْ'
          : operator === '<='
            ? 'لَا يَتَجَاوَزُ'
            : 'يُسَاوِي';
  const arabicSurface = `${entityRaw} ${opAr} ${numStr}${unit ? ` ${unit}` : ''}`;

  const factId = `Q${store.quantFacts.length + 1}`;
  const proofHash = await sha256Hex(
    canonicalStringify({
      id: factId,
      entityKey,
      operator,
      scaledValue: scaled.toString(),
      unit,
      arabicSurface,
    })
  );

  const fact: QuantitativeFact = {
    id: factId,
    entityRaw,
    entityKey,
    operator,
    scaledValue: scaled.toString(),
    displayValue: numStr,
    unit,
    arabicSurface,
    proofHash,
  };

  // Evaluate quantitative trigger rules (from domain packs or self-taught rules)
  const triggeredConclusions: QuantCommitResult['triggeredConclusions'] = [];
  for (const rule of store.quantRules) {
    if (normalizeQuantEntityKey(rule.entityKey) !== entityKey) continue;
    const ruleScaled = parseExactScaledDecimal(rule.thresholdValue);
    if (ruleScaled === null) continue;
    if (doesFactTriggerRule(operator, scaled, rule.operator, ruleScaled)) {
      const trigHash = await sha256Hex(
        canonicalStringify({
          ruleId: rule.id,
          parentFactHash: proofHash,
          consequentArabic: rule.consequentArabic,
        })
      );
      triggeredConclusions.push({
        ruleId: rule.id,
        ruleName: rule.name,
        arabic: rule.consequentArabic,
        english: rule.consequentEnglish,
        proofHash: trigHash,
      });
    }
  }

  const nextStore: QuantTemporalStore = {
    ...store,
    quantFacts: [...store.quantFacts, fact],
  };

  return {
    status: 'VERIFIED',
    fact,
    nextStore,
    triggeredConclusions,
    explanation: `Verified quantitative constraint ${factId}: ${entityRaw} ${operator} ${numStr}${unit ? ` ${unit}` : ''}${triggeredConclusions.length > 0 ? ` → triggered ${triggeredConclusions.map((c) => `${c.ruleId}: ${c.arabic}`).join('; ')}` : ''}.`,
    proofHash,
  };
}

// =========================================================================
// TEMPORAL ORDERING (`قَبْلَ` / `بَعْدَ`), TRANSITIVITY & CYCLE HALT
// =========================================================================

export interface TemporalCommitResult {
  status: 'VERIFIED' | 'HALT';
  edge?: TemporalEdge;
  nextStore: QuantTemporalStore;
  cyclePath?: string[];
  conflictParentHashes?: string[];
  transitiveCount: number;
  explanation: string;
  proofHash: string;
}

/**
 * Finds a directed temporal path from `fromKey` to `toKey` via BFS over `temporalEdges`.
 * Returns the path of node labels and parent proof hashes if reachable, or null otherwise.
 */
export function findTemporalPath(
  fromKey: string,
  toKey: string,
  edges: TemporalEdge[]
): { pathKeys: string[]; pathLabels: string[]; parentHashes: string[] } | null {
  if (fromKey === toKey) {
    return { pathKeys: [fromKey], pathLabels: [fromKey], parentHashes: [] };
  }

  const adj = new Map<string, TemporalEdge[]>();
  const labelMap = new Map<string, string>();
  for (const e of edges) {
    const list = adj.get(e.earlierKey) ?? [];
    list.push(e);
    adj.set(e.earlierKey, list);
    labelMap.set(e.earlierKey, e.earlierRaw);
    labelMap.set(e.laterKey, e.laterRaw);
  }

  const visited = new Set<string>([fromKey]);
  const queue: Array<{
    node: string;
    pathKeys: string[];
    pathLabels: string[];
    hashes: string[];
  }> = [
    {
      node: fromKey,
      pathKeys: [fromKey],
      pathLabels: [labelMap.get(fromKey) ?? fromKey],
      hashes: [],
    },
  ];

  while (queue.length > 0) {
    const cur = queue.shift()!;
    for (const edge of adj.get(cur.node) ?? []) {
      const next = edge.laterKey;
      const nextKeys = [...cur.pathKeys, next];
      const nextLabels = [...cur.pathLabels, edge.laterRaw];
      const nextHashes = [...cur.hashes, edge.proofHash];
      if (next === toKey) {
        return { pathKeys: nextKeys, pathLabels: nextLabels, parentHashes: nextHashes };
      }
      if (!visited.has(next)) {
        visited.add(next);
        queue.push({
          node: next,
          pathKeys: nextKeys,
          pathLabels: nextLabels,
          hashes: nextHashes,
        });
      }
    }
  }

  return null;
}

export async function parseAndCommitTemporalClause(
  input: string,
  store: QuantTemporalStore
): Promise<TemporalCommitResult> {
  const b = bareArabic(input);
  const m = b.match(/^(.+?)\s+(قبل|بعد)\s+(.+)$/);
  if (!m) {
    const h = await sha256Hex(canonicalStringify({ halt: 'temporal_parse_fail', input }));
    return {
      status: 'HALT',
      nextStore: store,
      transitiveCount: 0,
      explanation: `Could not parse temporal ordering in "${input}". Use "<A> قَبْلَ <B>" or "<A> بَعْدَ <B>".`,
      proofHash: h,
    };
  }

  const leftRaw = m[1].trim();
  const op = m[2].trim();
  const rightRaw = m[3].trim();

  // Normalize to canonical directed edge: earlier < later
  const earlierRaw = op === 'قبل' ? leftRaw : rightRaw;
  const laterRaw = op === 'قبل' ? rightRaw : leftRaw;
  const earlierKey = normalizeQuantEntityKey(earlierRaw);
  const laterKey = normalizeQuantEntityKey(laterRaw);

  // Explicit ISO date order check when both sides are ISO dates!
  if (isIsoDate(earlierRaw) && isIsoDate(laterRaw)) {
    if (earlierRaw >= laterRaw) {
      const h = await sha256Hex(
        canonicalStringify({ halt: 'TEMPORAL_ISO_CONTRADICTION', earlierRaw, laterRaw })
      );
      return {
        status: 'HALT',
        nextStore: store,
        cyclePath: [earlierRaw, laterRaw],
        transitiveCount: 0,
        explanation: `CONTRADICTION HALT: Temporal Cycle / Date Inversion — ISO date ${earlierRaw} is NOT earlier than ${laterRaw}.`,
        proofHash: h,
      };
    }
  }

  // Self-loop check (`A قبل A`)
  if (earlierKey === laterKey) {
    const h = await sha256Hex(canonicalStringify({ halt: 'TEMPORAL_SELF_CYCLE', earlierKey }));
    return {
      status: 'HALT',
      nextStore: store,
      cyclePath: [earlierRaw, earlierRaw],
      transitiveCount: 0,
      explanation: `CONTRADICTION HALT: Temporal Cycle detected (${earlierRaw} < ${earlierRaw}) — an event cannot strictly precede itself.`,
      proofHash: h,
    };
  }

  // Strict DAG Cycle Check: if `laterKey` already transitively precedes `earlierKey`, adding `earlierKey < laterKey` creates a cycle!
  const reversePath = findTemporalPath(laterKey, earlierKey, store.temporalEdges);
  if (reversePath) {
    const cyclePath = [...reversePath.pathLabels, laterRaw];
    const h = await sha256Hex(
      canonicalStringify({
        halt: 'TEMPORAL_CYCLE',
        incoming: `${earlierKey} < ${laterKey}`,
        cyclePath,
        parentHashes: reversePath.parentHashes,
      })
    );
    return {
      status: 'HALT',
      nextStore: store,
      cyclePath,
      conflictParentHashes: reversePath.parentHashes,
      transitiveCount: 0,
      explanation: `CONTRADICTION HALT: Temporal Cycle detected (${cyclePath.join(' < ')}) — conflicts with committed temporal chain (${reversePath.parentHashes.map((p) => p.slice(0, 10)).join(', ')}).`,
      proofHash: h,
    };
  }

  const edgeId = `T${store.temporalEdges.length + 1}`;
  const arabicSurface = `${earlierRaw} قَبْلَ ${laterRaw}`;
  const proofHash = await sha256Hex(
    canonicalStringify({
      id: edgeId,
      earlierKey,
      laterKey,
      arabicSurface,
    })
  );

  const edge: TemporalEdge = {
    id: edgeId,
    earlierRaw,
    earlierKey,
    laterRaw,
    laterKey,
    arabicSurface,
    ...(isIsoDate(earlierRaw) ? { isoDateEarlier: earlierRaw } : {}),
    ...(isIsoDate(laterRaw) ? { isoDateLater: laterRaw } : {}),
    proofHash,
  };

  const nextEdges = [...store.temporalEdges, edge];

  // Count transitive predecessors of `earlierKey` that now transitively precede `laterKey`
  let transitiveCount = 0;
  for (const prev of store.temporalEdges) {
    if (prev.laterKey === earlierKey || findTemporalPath(prev.earlierKey, earlierKey, store.temporalEdges)) {
      transitiveCount++;
    }
  }

  return {
    status: 'VERIFIED',
    edge,
    nextStore: {
      ...store,
      temporalEdges: nextEdges,
    },
    transitiveCount,
    explanation: `Verified temporal ordering ${edgeId}: ${earlierRaw} قَبْلَ ${laterRaw} (${earlierRaw} < ${laterRaw})${transitiveCount > 0 ? ` · ${transitiveCount} transitive temporal implication(s) active` : ''}.`,
    proofHash,
  };
}

// =========================================================================
// QUANTITATIVE & TEMPORAL QUERIES
// =========================================================================

export interface QuantTemporalQueryResult {
  matched: boolean;
  answerArabic: string;
  answerEnglish: string;
  parentHashes: string[];
  proofHash: string;
  traceDetail: string;
}

export async function queryQuantTemporalStore(
  query: string,
  store: QuantTemporalStore
): Promise<QuantTemporalQueryResult | null> {
  const b = bareArabic(query);

  // 1. Temporal query: `هل A قبل C` / `هل C بعد A` / `Is A before C`
  const arTemp = b.match(/^هل\s+(.+?)\s+(قبل|بعد)\s+(.+)$/);
  const enTemp = query.trim().match(/^is\s+(.+?)\s+(before|after)\s+(.+?)\??$/i);
  if (arTemp || enTemp) {
    const leftRaw = (arTemp ? arTemp[1] : enTemp![1]).trim();
    const op = arTemp ? arTemp[2] : enTemp![2].toLowerCase();
    const rightRaw = (arTemp ? arTemp[3] : enTemp![3]).trim();
    const earlierRaw = op === 'قبل' || op === 'before' ? leftRaw : rightRaw;
    const laterRaw = op === 'قبل' || op === 'before' ? rightRaw : leftRaw;
    const eKey = normalizeQuantEntityKey(earlierRaw);
    const lKey = normalizeQuantEntityKey(laterRaw);

    const fwd = findTemporalPath(eKey, lKey, store.temporalEdges);
    if (fwd) {
      const proofHash = await sha256Hex(
        canonicalStringify({ query: b, answer: 'YES', path: fwd.pathLabels, parents: fwd.parentHashes })
      );
      return {
        matched: true,
        answerArabic: `نَعَمْ، ${earlierRaw} قَبْلَ ${laterRaw} (${fwd.pathLabels.join(' < ')})`,
        answerEnglish: `Yes — ${earlierRaw} is strictly before ${laterRaw} via transitive temporal chain: ${fwd.pathLabels.join(' < ')}.`,
        parentHashes: fwd.parentHashes,
        proofHash,
        traceDetail: `Temporal Transitivity: ${fwd.pathLabels.join(' < ')}`,
      };
    }

    const rev = findTemporalPath(lKey, eKey, store.temporalEdges);
    if (rev) {
      const proofHash = await sha256Hex(
        canonicalStringify({ query: b, answer: 'NO', path: rev.pathLabels, parents: rev.parentHashes })
      );
      return {
        matched: true,
        answerArabic: `لَا، بَلْ ${laterRaw} قَبْلَ ${earlierRaw} (${rev.pathLabels.join(' < ')})`,
        answerEnglish: `No — the verified temporal order proves ${laterRaw} is before ${earlierRaw} (${rev.pathLabels.join(' < ')}).`,
        parentHashes: rev.parentHashes,
        proofHash,
        traceDetail: `Temporal Refutation: ${rev.pathLabels.join(' < ')}`,
      };
    }
  }

  // 2. Quantitative value query: `كم المدة` / `كم السعر` / `What is the budget?` / `How much is the price?`
  const kamMatch = b.match(/^كم\s+(.+)$/);
  const enValMatch = query
    .trim()
    .match(/^(?:what(?:'s|\s+is)|how\s+(?:much|many)(?:\s+is)?)\s+(.+?)\??$/i);
  if (kamMatch || enValMatch) {
    const rawTarget = (kamMatch ? kamMatch[1] : enValMatch![1]).trim();
    const key = normalizeQuantEntityKey(rawTarget);
    const hits = store.quantFacts.filter((f) => f.entityKey === key);
    if (hits.length > 0) {
      const latest = hits[hits.length - 1];
      const proofHash = await sha256Hex(
        canonicalStringify({ query: b, factId: latest.id, parent: latest.proofHash })
      );
      return {
        matched: true,
        answerArabic: latest.arabicSurface,
        answerEnglish: `${latest.entityRaw} ${latest.operator === '==' ? 'is' : latest.operator} ${latest.displayValue}${latest.unit ? ` ${latest.unit}` : ''} (verified ${latest.id}).`,
        parentHashes: [latest.proofHash],
        proofHash,
        traceDetail: `Quantitative Lookup [${latest.id}]: ${latest.arabicSurface}`,
      };
    }
  }

  // 3. Quantitative boolean query: `هل السعر أكثر من 400` / `Is the budget greater than 1000?`
  const qBool = b.match(/^هل\s+(.+?)\s+(اكثر من|اكبر من|اقل من|اصغر من|يساوي)\s+(-?\d+(?:\.\d+)?)/);
  const enQBool = query
    .trim()
    .match(/^is\s+(.+?)\s+(greater than|more than|less than|at most|at least|equal to)\s+(-?\d+(?:\.\d+)?)\??$/i);
  if (qBool || enQBool) {
    const rawTarget = qBool ? qBool[1] : enQBool![1];
    const key = normalizeQuantEntityKey(rawTarget);
    let qOp: QuantOperator = '==';
    if (qBool) {
      qOp =
        qBool[2] === 'اكثر من' || qBool[2] === 'اكبر من'
          ? '>'
          : qBool[2] === 'اقل من' || qBool[2] === 'اصغر من'
            ? '<'
            : '==';
    } else if (enQBool) {
      const opStr = enQBool[2].toLowerCase();
      qOp =
        opStr === 'greater than' || opStr === 'more than'
          ? '>'
          : opStr === 'less than'
            ? '<'
            : opStr === 'at most'
              ? '<='
              : opStr === 'at least'
                ? '>='
                : '==';
    }
    const rawNum = qBool ? qBool[3] : enQBool![3];
    const qVal = parseExactScaledDecimal(rawNum);
    if (qVal !== null) {
      const matchingFact = store.quantFacts.find(
        (f) => f.entityKey === key && doesFactTriggerRule(f.operator, BigInt(f.scaledValue), qOp, qVal)
      );
      if (matchingFact) {
        const proofHash = await sha256Hex(
          canonicalStringify({ query: b, answer: 'YES', factId: matchingFact.id, parent: matchingFact.proofHash })
        );
        return {
          matched: true,
          answerArabic: `نَعَمْ (${matchingFact.arabicSurface})`,
          answerEnglish: `Yes — entailed by verified constraint ${matchingFact.id}: ${matchingFact.entityRaw} ${matchingFact.operator} ${matchingFact.displayValue}${matchingFact.unit ? ` ${matchingFact.unit}` : ''}.`,
          parentHashes: [matchingFact.proofHash],
          proofHash,
          traceDetail: `Quantitative Entailment [${matchingFact.id}]: ${matchingFact.operator} ${matchingFact.displayValue} ⇒ ${qOp} ${rawNum}`,
        };
      }
    }
  }

  return null;
}
