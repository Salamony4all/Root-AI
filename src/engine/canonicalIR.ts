/**
 * ============================================================================
 * CANONICAL INTERMEDIATE REPRESENTATION (MizanIR)
 * ============================================================================
 *
 * Non-negotiable Kernel Invariant #3:
 *   All assertions, universal rules (including comparative restrictors),
 *   queries, state predicates, exact math expressions, and rate/quantity
 *   word problems compile into ONE typed logical IR (`MizanIR`) and execute
 *   against ONE unified store (`unifiedSpine.ts`).
 */

import type {
  ParsedEntityCompareQuery,
  ParsedScientificComputeQuery,
} from './scientificReasoning';

export type IRLanguage = 'ar' | 'en' | 'mixed';

export type ComparatorOp = 'gt' | 'lt' | 'gte' | 'lte' | 'eq';

export type IRTerm =
  | {
      readonly kind: 'VAR';
      readonly name: string;
    }
  | {
      readonly kind: 'CONST';
      readonly key: string;
      readonly display: string;
      readonly numericValue?: number;
    };

export type IRAtom =
  | {
      readonly kind: 'IS_A';
      readonly subject: IRTerm;
      readonly typeKey: string;
      readonly typeDisplay: string;
      readonly polarity: 'POSITIVE' | 'NEGATIVE';
    }
  | {
      readonly kind: 'COMP';
      readonly op: ComparatorOp;
      readonly lhs: IRTerm;
      readonly rhs: number;
      readonly rhsRaw: string;
      readonly polarity: 'POSITIVE' | 'NEGATIVE';
    }
  | {
      readonly kind: 'PRED';
      readonly predKey: string;
      readonly predDisplay: string;
      readonly args: readonly IRTerm[];
      readonly polarity: 'POSITIVE' | 'NEGATIVE';
      /** Authentic Classical Arabic triliteral root if grounded; null if ungrounded (NEVER defaults to ع-ل-م) */
      readonly arabicRoot: string | null;
      readonly grounded: boolean;
    }
  | {
      readonly kind: 'ATTR_COMP';
      readonly attr: string;
      readonly op: ComparatorOp;
      readonly lhs: IRTerm;
      readonly rhs: IRTerm;
      readonly polarity: 'POSITIVE' | 'NEGATIVE';
    };

export type MathExprNode =
  | { readonly kind: 'INT'; readonly raw: string }
  | { readonly kind: 'DEC'; readonly raw: string }
  | { readonly kind: 'UNARY_NEG'; readonly operand: MathExprNode }
  | { readonly kind: 'FACTORIAL'; readonly operand: MathExprNode }
  | {
      readonly kind: 'BIN_OP';
      readonly op: '+' | '-' | '*' | '/' | '%' | '^';
      readonly left: MathExprNode;
      readonly right: MathExprNode;
    };

export interface AnaphoraRef {
  readonly pronoun: string;
  readonly tokenIndex: number;
  readonly resolvedEntity: string | null;
  readonly resolutionScope: 'INTRA_SENTENCE' | 'DISCOURSE' | 'UNRESOLVED';
}

export interface IRFactNode {
  readonly kind: 'FACT';
  readonly id?: string;
  readonly atoms: readonly IRAtom[];
  readonly provenance: string;
  readonly rawText: string;
  readonly language: IRLanguage;
  readonly anaphora: readonly AnaphoraRef[];
}

export type IRRuleModality = 'STRICT' | 'DEFEASIBLE' | 'EXCEPTION';

export interface IRAttrConstraint {
  readonly attr: string;
  readonly op: ComparatorOp;
  readonly lhs: IRTerm;
  readonly rhs: IRTerm;
}

export interface IRRuleNode {
  readonly kind: 'RULE';
  readonly id?: string;
  readonly modality?: IRRuleModality;
  readonly forallVars: readonly string[];
  readonly premises: readonly IRAtom[];
  readonly attrConstraints?: readonly IRAttrConstraint[];
  readonly conclusion: IRAtom;
  readonly rawText: string;
  readonly language: IRLanguage;
}

export interface IRAttrFactNode {
  readonly kind: 'ATTR_FACT';
  readonly id?: string;
  readonly entity: IRTerm;
  readonly attr: string;
  readonly value: number;
  readonly unit: string;
  readonly provenance?: string;
  readonly rawText: string;
  readonly language: IRLanguage;
}

export interface IRQueryNode {
  readonly kind: 'QUERY';
  readonly queryKind?: 'YES_NO' | 'WHY' | 'HOW_MANY';
  readonly isCopula?: boolean;
  readonly goal: IRAtom;
  readonly rawText: string;
  readonly language: IRLanguage;
  readonly anaphora: readonly AnaphoraRef[];
}

export interface IRMathNode {
  readonly kind: 'MATH';
  readonly ast: MathExprNode;
  readonly expression: string;
  readonly rawText: string;
  readonly language: IRLanguage;
}

export interface IREquationNode {
  readonly kind: 'EQUATION';
  readonly mode?: 'SOLVE' | 'ASSERT_CONSTRAINT' | 'QUERY_VAR';
  readonly equationText: string;
  readonly equations?: readonly string[];
  readonly targetVariable?: string;
  readonly rawText: string;
  readonly language: IRLanguage;
}

export interface IRWordProblemNode {
  readonly kind: 'WORD_PROBLEM';
  readonly entity: string;
  readonly verb: string;
  readonly rateValue: string;
  readonly rateNumeratorUnit: string;
  readonly rateDenominatorUnit: string;
  readonly durationValue: string;
  readonly durationUnit: string;
  readonly targetKind: 'DISTANCE' | 'TOTAL';
  readonly anaphora: readonly AnaphoraRef[];
  readonly rawText: string;
  readonly language: IRLanguage;
}

export interface IRLambdaNode {
  readonly kind: 'LAMBDA_PROGRAM';
  readonly programText: string;
  readonly matchedTemplateId?: string;
  readonly rawText: string;
  readonly language: IRLanguage;
}

export interface IRSkillDefNode {
  readonly kind: 'SKILL_DEF';
  readonly name: string;
  readonly params: readonly string[];
  readonly bodyProgram: string;
  readonly rawText: string;
  readonly language: IRLanguage;
}

export interface IRSkillListNode {
  readonly kind: 'SKILL_LIST';
  readonly rawText: string;
  readonly language: IRLanguage;
}

export interface IRSleepCompressNode {
  readonly kind: 'SLEEP_COMPRESS';
  readonly rawText: string;
  readonly language: IRLanguage;
}

export interface IRFormulaLawNode {
  readonly kind: 'FORMULA_LAW';
  readonly id?: string;
  readonly entityTypeKey?: string;
  readonly entityTypeDisplay?: string;
  readonly targetAttr: string;
  readonly targetAttrDisplay: string;
  readonly inputBindings: ReadonlyArray<{
    readonly attr: string;
    readonly attrDisplay: string;
    readonly varName: string;
  }>;
  readonly expression: string;
  readonly rawText: string;
  readonly language: IRLanguage;
}

export interface IRAttrQueryNode {
  readonly kind: 'ATTR_QUERY';
  readonly entity: IRTerm;
  readonly attr: string;
  readonly attrDisplay: string;
  readonly rawText: string;
  readonly language: IRLanguage;
}

export interface IRCompoundNode {
  readonly kind: 'COMPOUND';
  readonly items: readonly MizanIR[];
  readonly rawText: string;
  readonly language: IRLanguage;
}

/** Open-ended multi-sentence problem IR (single spine intake). All
 *  quantities stay exact rational strings; `missingQuantities` names
 *  every quantity the prose mentioned but did not bound, so the spine
 *  abstains (MUTASHABIH/HALT) instead of fabricating a value. */
export interface IRLpOptimizeNode {
  readonly kind: 'LP_OPTIMIZE';
  readonly rootAnchor: 'ع-ظ-م' | 'ق-ل-ل';
  readonly sense: 'max' | 'min';
  readonly items: readonly { readonly name: string; readonly objective?: string }[];
  readonly resources: readonly {
    readonly name: string;
    readonly cap?: string;
    readonly unit?: string;
  }[];
  readonly consumption: readonly {
    readonly item: string;
    readonly resource: string;
    readonly amount: string;
  }[];
  readonly missingQuantities: readonly string[];
  readonly rawText: string;
  readonly language: IRLanguage;
}

export interface IRCpmScheduleNode {
  readonly kind: 'CPM_SCHEDULE';
  readonly rootAnchor: 'ز-م-ن';
  readonly tasks: readonly {
    readonly id: string;
    readonly label: string;
    readonly duration?: string;
    readonly deps: readonly string[];
  }[];
  readonly deadline?: string;
  readonly unit: string;
  readonly missingQuantities: readonly string[];
  readonly rawText: string;
  readonly language: IRLanguage;
}

export interface IRNest2dNode {
  readonly kind: 'NEST_2D';
  readonly rootAnchor: 'ق-ط-ع';
  readonly sheet?: { readonly width: string; readonly height: string; readonly unit?: string };
  readonly kerf?: string;
  readonly parts: readonly {
    readonly id: string;
    readonly width: string;
    readonly height: string;
    readonly qty: number;
    readonly allowRotate: boolean;
  }[];
  readonly missingQuantities: readonly string[];
  readonly rawText: string;
  readonly language: IRLanguage;
}

export interface IRMultiSourceTabayyunNode {
  readonly kind: 'MULTI_SOURCE_TABAYYUN';
  readonly rootAnchor: 'ب-ي-ن';
  readonly sources: readonly { readonly name: string; readonly text: string }[];
  readonly missingQuantities: readonly string[];
  readonly rawText: string;
  readonly language: IRLanguage;
}

export interface IRFinanceLedgerNode {
  readonly kind: 'FINANCE_LEDGER';
  readonly rootAnchor: 'ح-س-ب';
  readonly currency?: string;
  readonly lines: readonly {
    readonly label: string; readonly qty: string; readonly unitPrice: string;
    readonly discountPercent?: string; readonly taxPercent?: string;
  }[];
  readonly discountPercent?: string;
  readonly taxPercent?: string;
  readonly claimedSubtotal?: string;
  readonly claimedDiscount?: string;
  readonly claimedTax?: string;
  readonly claimedTotal?: string;
  readonly cashflows: readonly { readonly period: number; readonly amount: string }[];
  readonly npvPercent?: string;
  readonly missingQuantities: readonly string[];
  readonly rawText: string;
  readonly language: IRLanguage;
}

export interface IRBeamSimNode {
  readonly kind: 'BEAM_SIM';
  readonly rootAnchor: 'ج-ه-د';
  readonly support?: 'simply-supported' | 'cantilever';
  readonly length?: string;
  readonly pointLoads: readonly {
    readonly force: string; readonly position?: string;
  }[];
  readonly udls: readonly {
    readonly intensity: string; readonly from?: string; readonly to?: string;
  }[];
  readonly section?: {
    readonly width?: string; readonly height?: string;
  };
  readonly youngsModulus?: string;
  readonly yieldStress?: string;
  readonly missingQuantities: readonly string[];
  readonly rawText: string;
  readonly language: IRLanguage;
}

export interface IRAssignNode {
  readonly kind: 'ASSIGN_CSP';
  readonly rootAnchor: 'ع-ي-ن';
  readonly variables: readonly {
    readonly id: string;
    readonly domain: readonly (string | number | boolean | null)[];
  }[];
  readonly constraints: readonly {
    readonly id: string; readonly type: string;
    readonly vars: readonly string[];
    readonly value?: string | number | boolean | null;
    readonly values?: readonly (string | number | boolean | null)[];
    readonly tuples?: readonly (readonly (string | number | boolean | null)[])[];
  }[];
  readonly missingQuantities: readonly string[];
  readonly rawText: string;
  readonly language: IRLanguage;
}

/** Messy multi-sentence quantity claims (mixed units, ranges,
 *  percentages, informal connectors) compiled structurally. Ranges
 *  stay ranges (low/high exact strings) — never collapsed to a
 *  fabricated point value; unbounded mentions land in
 *  missingQuantities so execution abstains naming them. */
export interface IRQuantityClaimsNode {
  readonly kind: 'QUANTITY_CLAIMS';
  readonly rootAnchor: 'ق-د-ر';
  readonly claims: readonly {
    readonly entity: string;
    readonly attr: string;
    readonly value?: string;
    readonly low?: string;
    readonly high?: string;
    readonly unit: string;
    readonly raw: string;
  }[];
  readonly missingQuantities: readonly string[];
  readonly rawText: string;
  readonly language: IRLanguage;
}

export type MizanIR =
  | IRLpOptimizeNode
  | IRCpmScheduleNode
  | IRNest2dNode
  | IRMultiSourceTabayyunNode
  | IRFinanceLedgerNode
  | IRBeamSimNode
  | IRAssignNode
  | IRQuantityClaimsNode
  | IRFactNode
  | IRRuleNode
  | IRAttrFactNode
  | IRFormulaLawNode
  | IRAttrQueryNode
  | ParsedEntityCompareQuery
  | ParsedScientificComputeQuery
  | IRQueryNode
  | IRMathNode
  | IREquationNode
  | IRWordProblemNode
  | IRLambdaNode
  | IRSkillDefNode
  | IRSkillListNode
  | IRSleepCompressNode
  | IRCompoundNode;

const EN_ATTR_TO_AR_DISPLAY: Readonly<Record<string, string>> = {
  density: 'كثافة',
  mass: 'كتلة',
  weight: 'وزن',
  speed: 'سرعة',
  velocity: 'سرعة',
  temperature: 'حرارة',
  temp: 'حرارة',
  pressure: 'ضغط',
  width: 'عرض',
  height: 'ارتفاع',
  length: 'طول',
  depth: 'عمق',
  area: 'مساحة',
  volume: 'حجم',
  perimeter: 'محيط',
  force: 'قوة',
  acceleration: 'تسارع',
  energy: 'طاقة',
  power: 'قدرة',
  voltage: 'جهد',
  current: 'تيار',
  resistance: 'مقاومة',
  radius: 'نصف_قطر',
  distance: 'مسافة',
  time: 'زمن',
  age: 'عمر',
  price: 'سعر',
  cost: 'تكلفة',
  score: 'درجة',
  atomic_number: 'العدد_الذري',
  population: 'عدد_السكان',
  elevation: 'الارتفاع_عن_سطح_البحر',
  melting_point: 'نقطة_الانصهار',
  boiling_point: 'نقطة_الغليان',
};

export function formatAttrDisplay(attr: string, language: IRLanguage): string {
  const key = attr.trim().toLowerCase();
  if (language === 'ar') {
    return EN_ATTR_TO_AR_DISPLAY[key] ?? attr;
  }
  return attr;
}

// ============================================================================
// PURE ZERO-REGEX RECURSIVE-DESCENT MATH EXPRESSION AST PARSER
// ============================================================================

type MathLexToken =
  | { kind: 'NUM'; raw: string; isDec: boolean }
  | { kind: 'OP'; op: '+' | '-' | '*' | '/' | '%' | '^' | '!' }
  | { kind: 'LPAREN' }
  | { kind: 'RPAREN' };

function isAsciiDigit(ch: string): boolean {
  const code = ch.charCodeAt(0);
  return code >= 48 && code <= 57;
}

function isWhitespaceChar(ch: string): boolean {
  return ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r';
}

function lexMathExpr(raw: string): MathLexToken[] | null {
  const out: MathLexToken[] = [];
  let i = 0;
  while (i < raw.length) {
    const ch = raw[i];
    if (isWhitespaceChar(ch)) {
      i++;
      continue;
    }
    if (isAsciiDigit(ch) || (ch === '.' && i + 1 < raw.length && isAsciiDigit(raw[i + 1]))) {
      const start = i;
      let seenDot = false;
      while (i < raw.length) {
        const c = raw[i];
        if (isAsciiDigit(c)) {
          i++;
        } else if (c === '.' && !seenDot) {
          seenDot = true;
          i++;
        } else {
          break;
        }
      }
      out.push({ kind: 'NUM', raw: raw.slice(start, i), isDec: seenDot });
      continue;
    }
    if (ch === '+' || ch === '-' || ch === '*' || ch === '/' || ch === '%' || ch === '^' || ch === '!') {
      out.push({ kind: 'OP', op: ch });
      i++;
      continue;
    }
    if (ch === '×') {
      out.push({ kind: 'OP', op: '*' });
      i++;
      continue;
    }
    if (ch === '÷') {
      out.push({ kind: 'OP', op: '/' });
      i++;
      continue;
    }
    if (ch === '−') {
      out.push({ kind: 'OP', op: '-' });
      i++;
      continue;
    }
    if (ch === '(') {
      out.push({ kind: 'LPAREN' });
      i++;
      continue;
    }
    if (ch === ')') {
      out.push({ kind: 'RPAREN' });
      i++;
      continue;
    }
    return null;
  }
  return out;
}

/**
 * Parses a formal arithmetic string into a typed `MathExprNode` AST without regexes or `eval`.
 */
export function parseMathExprAST(raw: string): MathExprNode | null {
  const tokens = lexMathExpr(raw.trim());
  if (!tokens || tokens.length === 0) return null;

  let pos = 0;
  const peek = () => tokens[pos];
  const take = () => tokens[pos++];

  const parseAdd = (): MathExprNode | null => {
    let left = parseMul();
    if (!left) return null;
    while (true) {
      const p = peek();
      if (p?.kind === 'OP' && (p.op === '+' || p.op === '-')) {
        take();
        const right = parseMul();
        if (!right) return null;
        left = { kind: 'BIN_OP', op: p.op, left, right };
      } else {
        break;
      }
    }
    return left;
  };

  const parseMul = (): MathExprNode | null => {
    let left = parsePow();
    if (!left) return null;
    while (true) {
      const p = peek();
      if (p?.kind === 'OP' && (p.op === '*' || p.op === '/' || p.op === '%')) {
        take();
        const right = parsePow();
        if (!right) return null;
        left = { kind: 'BIN_OP', op: p.op, left, right };
      } else {
        break;
      }
    }
    return left;
  };

  const parsePow = (): MathExprNode | null => {
    const base = parseUnary();
    if (!base) return null;
    const p = peek();
    if (p?.kind === 'OP' && p.op === '^') {
      take();
      const exp = parsePow();
      if (!exp) return null;
      return { kind: 'BIN_OP', op: '^', left: base, right: exp };
    }
    return base;
  };

  const parseUnary = (): MathExprNode | null => {
    const p = peek();
    if (p?.kind === 'OP' && p.op === '+') {
      take();
      return parseUnary();
    }
    if (p?.kind === 'OP' && p.op === '-') {
      take();
      const inner = parseUnary();
      if (!inner) return null;
      return { kind: 'UNARY_NEG', operand: inner };
    }
    return parsePostfix();
  };

  const parsePostfix = (): MathExprNode | null => {
    let node = parsePrimary();
    if (!node) return null;
    while (true) {
      const p = peek();
      if (p?.kind === 'OP' && p.op === '!') {
        take();
        node = { kind: 'FACTORIAL', operand: node };
      } else {
        break;
      }
    }
    return node;
  };

  const parsePrimary = (): MathExprNode | null => {
    const p = peek();
    if (!p) return null;
    if (p.kind === 'NUM') {
      take();
      return p.isDec ? { kind: 'DEC', raw: p.raw } : { kind: 'INT', raw: p.raw };
    }
    if (p.kind === 'LPAREN') {
      take();
      const inner = parseAdd();
      if (!inner || peek()?.kind !== 'RPAREN') return null;
      take();
      return inner;
    }
    return null;
  };

  const ast = parseAdd();
  if (!ast || pos !== tokens.length) return null;
  return ast;
}

export function formatMathExprAST(node: MathExprNode): string {
  switch (node.kind) {
    case 'INT':
    case 'DEC':
      return node.raw;
    case 'UNARY_NEG':
      return `(-${formatMathExprAST(node.operand)})`;
    case 'FACTORIAL':
      return `${formatMathExprAST(node.operand)}!`;
    case 'BIN_OP': {
      const l =
        node.left.kind === 'BIN_OP' && node.op !== '+' && node.op !== '-'
          ? `(${formatMathExprAST(node.left)})`
          : formatMathExprAST(node.left);
      const r =
        node.right.kind === 'BIN_OP'
          ? `(${formatMathExprAST(node.right)})`
          : formatMathExprAST(node.right);
      return node.op === '^' ? `${l}^${r}` : `${l} ${node.op} ${r}`;
    }
  }
}

export function mathExprHasOperator(node: MathExprNode): boolean {
  return node.kind !== 'INT' && node.kind !== 'DEC';
}

// ============================================================================
// INTRA-SENTENTIAL & DISCOURSE-WINDOW ANAPHORA RESOLVER
// ============================================================================

const EN_ANAPHORA_PRONOUNS = new Set(['it', 'they', 'them', 'he', 'she']);
const EN_NON_ENTITY_STOPWORDS = new Set([
  'if', 'when', 'while', 'where', 'what', 'which', 'who', 'whom', 'whose', 'how',
  'a', 'an', 'the', 'this', 'that', 'these', 'those', 'some', 'any', 'every', 'all', 'each',
  'is', 'are', 'was', 'were', 'be', 'been', 'being', 'do', 'does', 'did', 'will', 'would',
  'can', 'could', 'should', 'may', 'might', 'must', 'have', 'has', 'had',
  'in', 'on', 'at', 'to', 'from', 'for', 'of', 'by', 'with', 'per', 'as', 'into', 'over',
  'far', 'much', 'many', 'long', 'fast', 'high', 'tall', 'old', 'then', 'than', 'and', 'or', 'but',
  'not', 'no', 'never', 'only', 'also', 'very', 'more', 'less', 'greater', 'smaller',
]);

export interface DiscourseEntityCandidate {
  readonly surface: string;
  readonly number: 'SG' | 'PL';
  readonly gender?: 'M' | 'F' | 'N';
}

/**
 * Resolves pronouns (`it`, `they`, `he`, `she`, Arabic `هو`/`هي`) within the current
 * sentence first (intra-sentential antecedent, e.g. "If a train travels ... how far does it travel?"),
 * then falls back to the discourse entity window.
 */
export function resolveAnaphoraInWindow(
  words: readonly string[],
  discourseEntities: readonly DiscourseEntityCandidate[] = []
): AnaphoraRef[] {
  const refs: AnaphoraRef[] = [];
  const intraCandidates: DiscourseEntityCandidate[] = [];

  for (let i = 0; i < words.length; i++) {
    const raw = words[i];
    const low = raw.toLowerCase();

    if (EN_ANAPHORA_PRONOUNS.has(low) || raw === 'هو' || raw === 'هي') {
      const wantsPlural = low === 'they' || low === 'them';
      const matchingIntra = [...intraCandidates]
        .reverse()
        .find((c) => (wantsPlural ? c.number === 'PL' : c.number === 'SG'));
      if (matchingIntra) {
        refs.push({
          pronoun: raw,
          tokenIndex: i,
          resolvedEntity: matchingIntra.surface,
          resolutionScope: 'INTRA_SENTENCE',
        });
        continue;
      }
      const matchingDiscourse = [...discourseEntities]
        .reverse()
        .find((c) => (wantsPlural ? c.number === 'PL' : c.number === 'SG'));
      if (matchingDiscourse) {
        refs.push({
          pronoun: raw,
          tokenIndex: i,
          resolvedEntity: matchingDiscourse.surface,
          resolutionScope: 'DISCOURSE',
        });
        continue;
      }
      refs.push({
        pronoun: raw,
        tokenIndex: i,
        resolvedEntity: null,
        resolutionScope: 'UNRESOLVED',
      });
      continue;
    }

    // Track noun-phrase antecedents preceded by determiner (`a train`, `the car`, `an aircraft`, `the pump`)
    if (i > 0) {
      const prevLow = words[i - 1].toLowerCase();
      if (
        (prevLow === 'a' || prevLow === 'an' || prevLow === 'the' || prevLow === 'one') &&
        !EN_NON_ENTITY_STOPWORDS.has(low) &&
        !isNumericToken(raw)
      ) {
        const isPlural = low.length > 3 && low.endsWith('s') && !low.endsWith('ss');
        intraCandidates.push({
          surface: raw,
          number: isPlural ? 'PL' : 'SG',
          gender: 'N',
        });
      }
    }
  }

  return refs;
}

export function isNumericToken(tok: string): boolean {
  if (!tok) return false;
  let seenDot = false;
  let seenDigit = false;
  for (let i = 0; i < tok.length; i++) {
    const ch = tok[i];
    if (i === 0 && ch === '-' && tok.length > 1) continue;
    if (isAsciiDigit(ch)) {
      seenDigit = true;
    } else if (ch === '.' && !seenDot) {
      seenDot = true;
    } else {
      return false;
    }
  }
  return seenDigit;
}

export function evaluateComparator(op: ComparatorOp, lhs: number, rhs: number): boolean {
  switch (op) {
    case 'gt':
      return lhs > rhs;
    case 'lt':
      return lhs < rhs;
    case 'gte':
      return lhs >= rhs;
    case 'lte':
      return lhs <= rhs;
    case 'eq':
      return lhs === rhs;
  }
}

export function formatComparatorSymbol(op: ComparatorOp): string {
  switch (op) {
    case 'gt':
      return '>';
    case 'lt':
      return '<';
    case 'gte':
      return '≥';
    case 'lte':
      return '≤';
    case 'eq':
      return '=';
  }
}

export function formatIRAtom(atom: IRAtom): string {
  const neg = atom.polarity === 'NEGATIVE' ? '¬' : '';
  if (atom.kind === 'IS_A') {
    const s = atom.subject.kind === 'VAR' ? atom.subject.name : atom.subject.display;
    return `${neg}IS_A(${s}, ${atom.typeKey})`;
  }
  if (atom.kind === 'COMP') {
    const l = atom.lhs.kind === 'VAR' ? atom.lhs.name : atom.lhs.display;
    return `${neg}${atom.op}(${l}, ${atom.rhsRaw})`;
  }
  if (atom.kind === 'ATTR_COMP') {
    const l = atom.lhs.kind === 'VAR' ? atom.lhs.name : atom.lhs.display;
    const r = atom.rhs.kind === 'VAR' ? atom.rhs.name : atom.rhs.display;
    return `${neg}${atom.attr}(${l}) ${formatComparatorSymbol(atom.op)} ${r}`;
  }
  const argStr = atom.args
    .map((a) => (a.kind === 'VAR' ? a.name : a.display))
    .join(', ');
  return `${neg}${atom.predKey}(${argStr})`;
}
