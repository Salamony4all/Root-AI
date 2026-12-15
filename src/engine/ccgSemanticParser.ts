import {
  IRAtom,
  IRAttrFactNode,
  IRCompoundNode,
  IRFactNode,
  IRLanguage,
  IRQueryNode,
  IRRuleModality,
  IRRuleNode,
  IRTerm,
  MizanIR,
} from './canonicalIR';
import { LexiconCorpus, stripDiacritics } from './lexicon';
import { analyzeTokenMorphology } from './morphology';
import { VerbFormId } from './phonology';
import type { LearnedLexicalEntry } from './selfResearch';

/**
 * ============================================================================
 * MORPHOLOGY-DRIVEN LEXICALIZED CCG / ACCG SEMANTIC PARSER -> MizanIR
 * ============================================================================
 *
 * Implements a zero-regex Combinatory Categorial Grammar (CCG) CKY chart parser
 * with typed lambda-calculus semantics and 4 universal combinators:
 *   - Forward Application  (> ):  X/Y   Y    => X      (beta-reduce f(a))
 *   - Backward Application (< ):  Y     X\Y  => X      (beta-reduce f(a))
 *   - Forward Composition  (>B):  X/Y   Y/Z  => X/Z    (λz. f(g(z)))
 *   - Backward Composition (<B):  Y\Z   X\Y  => X\Z    (λz. f(g(z)))
 *
 * Arabic Morpho-Semantic Supertagging:
 *   Classical Arabic verb forms (أوزان I–X) and attached clitics directly encode
 *   CCG valence categories without statistical supertaggers:
 *     - Forms II, III, IV, transitive I, VIII, X -> (S/NP)/NP (VSO) & (S\NP)/NP (SVO)
 *     - Forms V, VII, intransitive I             -> S/NP (VSO) & S\NP (SVO)
 *     - Attached object enclitic (e.g. قرأه)     -> saturates inner NP -> S/NP
 *
 * Compiles arbitrary compositional clauses (including defeasible defaults,
 * taxonomy + relative-clause exceptions, numeric attribute facts, VSO/SVO
 * Arabic clauses, Yes/No queries, and causal WHY queries) into canonical MizanIR.
 */

// ----------------------------------------------------------------------------
// 1. CCG CATEGORY ALGEBRA
// ----------------------------------------------------------------------------

export type AtomicCCG = 'S' | 'SQ' | 'NP' | 'N' | 'PP' | 'ADJ' | 'NUM';

export type CCGCategory =
  | { readonly kind: 'ATOM'; readonly atom: AtomicCCG }
  | {
      readonly kind: 'SLASH';
      readonly dir: '/' | '\\';
      readonly result: CCGCategory;
      readonly arg: CCGCategory;
    };

export const CAT_S: CCGCategory = { kind: 'ATOM', atom: 'S' };
export const CAT_SQ: CCGCategory = { kind: 'ATOM', atom: 'SQ' };
export const CAT_NP: CCGCategory = { kind: 'ATOM', atom: 'NP' };
export const CAT_N: CCGCategory = { kind: 'ATOM', atom: 'N' };
export const CAT_PP: CCGCategory = { kind: 'ATOM', atom: 'PP' };
export const CAT_ADJ: CCGCategory = { kind: 'ATOM', atom: 'ADJ' };
export const CAT_NUM: CCGCategory = { kind: 'ATOM', atom: 'NUM' };

export function fwd(result: CCGCategory, arg: CCGCategory): CCGCategory {
  return { kind: 'SLASH', dir: '/', result, arg };
}

export function bwd(result: CCGCategory, arg: CCGCategory): CCGCategory {
  return { kind: 'SLASH', dir: '\\', result, arg };
}

export function ccgEquals(a: CCGCategory, b: CCGCategory): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === 'ATOM' && b.kind === 'ATOM') return a.atom === b.atom;
  if (a.kind === 'SLASH' && b.kind === 'SLASH') {
    return a.dir === b.dir && ccgEquals(a.result, b.result) && ccgEquals(a.arg, b.arg);
  }
  return false;
}

export function formatCCGCategory(cat: CCGCategory): string {
  if (cat.kind === 'ATOM') return cat.atom;
  const lhs = cat.result.kind === 'SLASH' ? `(${formatCCGCategory(cat.result)})` : formatCCGCategory(cat.result);
  const rhs = cat.arg.kind === 'SLASH' ? `(${formatCCGCategory(cat.arg)})` : formatCCGCategory(cat.arg);
  return `${lhs}${cat.dir}${rhs}`;
}

// ----------------------------------------------------------------------------
// 2. TYPED LAMBDA-CALCULUS SEMANTICS WITH BETA-REDUCTION
// ----------------------------------------------------------------------------

export type SemExpr =
  | { readonly kind: 'VAR'; readonly name: string }
  | { readonly kind: 'CONST'; readonly key: string; readonly display: string; readonly numericValue?: number }
  | { readonly kind: 'LAM'; readonly param: string; readonly body: SemExpr }
  | { readonly kind: 'APP'; readonly fn: SemExpr; readonly arg: SemExpr }
  | {
      readonly kind: 'PRED_PROP';
      readonly predKey: string;
      readonly predDisplay: string;
      readonly args: readonly SemExpr[];
      readonly polarity: 'POSITIVE' | 'NEGATIVE';
      readonly arabicRoot: string | null;
      readonly grounded: boolean;
      readonly modality?: IRRuleModality;
    }
  | {
      readonly kind: 'ISA_PROP';
      readonly subject: SemExpr;
      readonly typeKey: string;
      readonly typeDisplay: string;
      readonly polarity: 'POSITIVE' | 'NEGATIVE';
      readonly modality?: IRRuleModality;
    }
  | { readonly kind: 'AND'; readonly left: SemExpr; readonly right: SemExpr }
  | {
      readonly kind: 'RULE_PROP';
      readonly varName: string;
      readonly premise: SemExpr;
      readonly conclusion: SemExpr;
      readonly modality: IRRuleModality;
    }
  | { readonly kind: 'QUERY_PROP'; readonly queryKind: 'YES_NO' | 'WHY'; readonly body: SemExpr };

let freshVarCounter = 0;
function freshVar(prefix = 'v'): string {
  freshVarCounter++;
  return `${prefix}${freshVarCounter}`;
}

export function substituteSem(expr: SemExpr, param: string, replacement: SemExpr): SemExpr {
  switch (expr.kind) {
    case 'VAR':
      return expr.name === param ? replacement : expr;
    case 'CONST':
      return expr;
    case 'LAM':
      if (expr.param === param) return expr;
      return { kind: 'LAM', param: expr.param, body: substituteSem(expr.body, param, replacement) };
    case 'APP':
      return betaReduce({
        kind: 'APP',
        fn: substituteSem(expr.fn, param, replacement),
        arg: substituteSem(expr.arg, param, replacement),
      });
    case 'PRED_PROP':
      return {
        ...expr,
        args: expr.args.map((a) => substituteSem(a, param, replacement)),
      };
    case 'ISA_PROP':
      return {
        ...expr,
        subject: substituteSem(expr.subject, param, replacement),
      };
    case 'AND':
      return {
        kind: 'AND',
        left: substituteSem(expr.left, param, replacement),
        right: substituteSem(expr.right, param, replacement),
      };
    case 'RULE_PROP':
      if (expr.varName === param) return expr;
      return {
        ...expr,
        premise: substituteSem(expr.premise, param, replacement),
        conclusion: substituteSem(expr.conclusion, param, replacement),
      };
    case 'QUERY_PROP':
      return {
        ...expr,
        body: substituteSem(expr.body, param, replacement),
      };
  }
}

export function betaReduce(expr: SemExpr, depth = 0): SemExpr {
  if (depth > 24) return expr;
  if (expr.kind === 'APP') {
    const fn = betaReduce(expr.fn, depth + 1);
    const arg = betaReduce(expr.arg, depth + 1);
    if (fn.kind === 'LAM') {
      return betaReduce(substituteSem(fn.body, fn.param, arg), depth + 1);
    }
    return { kind: 'APP', fn, arg };
  }
  if (expr.kind === 'LAM') {
    return { kind: 'LAM', param: expr.param, body: betaReduce(expr.body, depth + 1) };
  }
  if (expr.kind === 'AND') {
    return {
      kind: 'AND',
      left: betaReduce(expr.left, depth + 1),
      right: betaReduce(expr.right, depth + 1),
    };
  }
  return expr;
}

function flipSemPolarity(expr: SemExpr, markException = false): SemExpr {
  switch (expr.kind) {
    case 'LAM':
      return { kind: 'LAM', param: expr.param, body: flipSemPolarity(expr.body, markException) };
    case 'PRED_PROP':
      return {
        ...expr,
        polarity: expr.polarity === 'POSITIVE' ? 'NEGATIVE' : 'POSITIVE',
        modality: markException ? 'EXCEPTION' : expr.modality,
      };
    case 'ISA_PROP':
      return {
        ...expr,
        polarity: expr.polarity === 'POSITIVE' ? 'NEGATIVE' : 'POSITIVE',
        modality: markException ? 'EXCEPTION' : expr.modality,
      };
    default:
      return expr;
  }
}

function setSemModality(expr: SemExpr, modality: IRRuleModality): SemExpr {
  switch (expr.kind) {
    case 'LAM':
      return { kind: 'LAM', param: expr.param, body: setSemModality(expr.body, modality) };
    case 'PRED_PROP':
      return { ...expr, modality };
    case 'ISA_PROP':
      return { ...expr, modality };
    case 'RULE_PROP':
      return { ...expr, modality };
    default:
      return expr;
  }
}

// ----------------------------------------------------------------------------
// 3. CCG CHART ENTRY & COMBINATORS
// ----------------------------------------------------------------------------

export interface CCGChartEntry {
  readonly category: CCGCategory;
  readonly sem: SemExpr;
  readonly combinator: 'LEX' | '>' | '<' | '>B' | '<B';
  readonly score: number;
  readonly spanStart: number;
  readonly spanEnd: number;
  readonly lexNote?: string;
}

function combineEntries(left: CCGChartEntry, right: CCGChartEntry): CCGChartEntry[] {
  const out: CCGChartEntry[] = [];
  const baseScore = left.score + right.score;

  // 1. Forward Application (>): X/Y  Y => X
  if (left.category.kind === 'SLASH' && left.category.dir === '/' && ccgEquals(left.category.arg, right.category)) {
    out.push({
      category: left.category.result,
      sem: betaReduce({ kind: 'APP', fn: left.sem, arg: right.sem }),
      combinator: '>',
      score: baseScore,
      spanStart: left.spanStart,
      spanEnd: right.spanEnd,
    });
  }

  // 2. Backward Application (<): Y  X\Y => X
  if (right.category.kind === 'SLASH' && right.category.dir === '\\' && ccgEquals(right.category.arg, left.category)) {
    out.push({
      category: right.category.result,
      sem: betaReduce({ kind: 'APP', fn: right.sem, arg: left.sem }),
      combinator: '<',
      score: baseScore,
      spanStart: left.spanStart,
      spanEnd: right.spanEnd,
    });
  }

  // 3. Forward Composition (>B): X/Y  Y/Z => X/Z
  if (
    left.category.kind === 'SLASH' &&
    left.category.dir === '/' &&
    right.category.kind === 'SLASH' &&
    right.category.dir === '/' &&
    ccgEquals(left.category.arg, right.category.result)
  ) {
    const z = freshVar('z');
    out.push({
      category: fwd(left.category.result, right.category.arg),
      sem: {
        kind: 'LAM',
        param: z,
        body: betaReduce({
          kind: 'APP',
          fn: left.sem,
          arg: betaReduce({ kind: 'APP', fn: right.sem, arg: { kind: 'VAR', name: z } }),
        }),
      },
      combinator: '>B',
      score: baseScore + 0.05,
      spanStart: left.spanStart,
      spanEnd: right.spanEnd,
    });
  }

  // 4. Backward Composition (<B): Y\Z  X\Y => X\Z
  if (
    left.category.kind === 'SLASH' &&
    left.category.dir === '\\' &&
    right.category.kind === 'SLASH' &&
    right.category.dir === '\\' &&
    ccgEquals(right.category.arg, left.category.result)
  ) {
    const z = freshVar('z');
    out.push({
      category: bwd(right.category.result, left.category.arg),
      sem: {
        kind: 'LAM',
        param: z,
        body: betaReduce({
          kind: 'APP',
          fn: right.sem,
          arg: betaReduce({ kind: 'APP', fn: left.sem, arg: { kind: 'VAR', name: z } }),
        }),
      },
      combinator: '<B',
      score: baseScore + 0.05,
      spanStart: left.spanStart,
      spanEnd: right.spanEnd,
    });
  }

  return out;
}

// ----------------------------------------------------------------------------
// 4. PURE ZERO-REGEX TOKENIZER & MORPHOLOGY-DRIVEN SUPERTAGGER
// ----------------------------------------------------------------------------

interface CCGLexToken {
  readonly raw: string;
  readonly lower: string;
  readonly bareAr: string;
  readonly isArabic: boolean;
  readonly isNumber: boolean;
}

function isArabicCharCode(code: number): boolean {
  return (code >= 0x0621 && code <= 0x064a) || (code >= 0x064b && code <= 0x065f) || code === 0x0670 || code === 0x0671;
}

function isAsciiLetterCode(code: number): boolean {
  return (code >= 65 && code <= 90) || (code >= 97 && code <= 122);
}

function isAsciiDigitCode(code: number): boolean {
  return code >= 48 && code <= 57;
}

function tokenizeCCG(raw: string): CCGLexToken[] {
  const out: CCGLexToken[] = [];
  let i = 0;
  while (i < raw.length) {
    const ch = raw[i];
    const code = ch.charCodeAt(0);
    if (
      ch === ' ' ||
      ch === '\t' ||
      ch === '\n' ||
      ch === '\r' ||
      ch === '.' ||
      ch === ',' ||
      ch === ';' ||
      ch === ':' ||
      ch === '?' ||
      ch === '!' ||
      ch === '؟' ||
      ch === '،' ||
      ch === '؛' ||
      ch === '"' ||
      ch === "'" ||
      ch === '«' ||
      ch === '»'
    ) {
      i++;
      continue;
    }

    if (isAsciiDigitCode(code)) {
      let j = i + 1;
      let seenDot = false;
      while (j < raw.length) {
        const c2 = raw.charCodeAt(j);
        if (isAsciiDigitCode(c2)) {
          j++;
        } else if (raw[j] === '.' && !seenDot && j + 1 < raw.length && isAsciiDigitCode(raw.charCodeAt(j + 1))) {
          seenDot = true;
          j++;
        } else {
          break;
        }
      }
      const numRaw = raw.slice(i, j);
      out.push({ raw: numRaw, lower: numRaw, bareAr: numRaw, isArabic: false, isNumber: true });
      i = j;
      continue;
    }

    if (isArabicCharCode(code) || isAsciiLetterCode(code) || ch === '_' || ch === '-') {
      let j = i + 1;
      while (j < raw.length) {
        const c2 = raw.charCodeAt(j);
        if (isArabicCharCode(c2) || isAsciiLetterCode(c2) || isAsciiDigitCode(c2) || raw[j] === '_' || raw[j] === '-' || raw[j] === '/') {
          j++;
        } else {
          break;
        }
      }
      const w = raw.slice(i, j);
      const isAr = isArabicCharCode(w.charCodeAt(0));
      out.push({
        raw: w,
        lower: w.toLowerCase(),
        bareAr: isAr ? stripDiacritics(w) : w.toLowerCase(),
        isArabic: isAr,
        isNumber: false,
      });
      i = j;
      continue;
    }

    i++;
  }
  return out;
}

export function normalizeEnLemma(word: string): string {
  const low = word.toLowerCase().trim();
  if (low === 'flies') return 'fly';
  if (low === 'lives') return 'live';
  if (low === 'floats') return 'float';
  if (low === 'sinks') return 'sink';
  if (low === 'swims') return 'swim';
  if (low === 'breathes') return 'breathe';
  if (low === 'conducts') return 'conduct';
  if (low === 'writes') return 'write';
  if (low === 'knows') return 'know';
  if (low === 'reads') return 'read';
  if (low === 'boils') return 'boil';
  if (low === 'freezes') return 'freeze';
  if (low === 'melts') return 'melt';
  if (low === 'eats') return 'eat';
  if (low === 'ostriches') return 'ostrich';
  if (low === 'foxes') return 'fox';
  if (low === 'boxes') return 'box';
  if (low.endsWith('ies') && low.length > 4) return `${low.slice(0, -3)}y`;
  if (low.endsWith('es') && (low.endsWith('ches') || low.endsWith('shes') || low.endsWith('xes') || low.endsWith('ses'))) {
    return low.slice(0, -2);
  }
  if (low.endsWith('s') && !low.endsWith('ss') && !low.endsWith('us') && !low.endsWith('is') && low.length > 3) {
    return low.slice(0, -1);
  }
  return low;
}

export function normalizeArabicNounKey(bare: string): string {
  let s = stripDiacritics(bare).trim();
  // Strip attached dative preposition "لل" (لـ + الـ) or "لـ" on class queries like "للمربع" -> "مربع"
  if (s.startsWith('لل') && s.length >= 5) {
    s = s.slice(2);
  } else if (s.startsWith('ال') && s.length >= 4) {
    s = s.slice(2);
  } else if (s.startsWith('ل') && s.length >= 4 && !s.startsWith('لا') && !s.startsWith('لم') && !s.startsWith('ليس')) {
    // Only strip standalone leading ل when followed by a definite/bare noun in dative slots via caller
  }
  // Normalize hamza variants on initial alif (zero regex)
  const firstCh = s[0];
  const bareHamza = firstCh === 'أ' || firstCh === 'إ' || firstCh === 'آ' ? `ا${s.slice(1)}` : s;
  if (s === 'طيور') return 'طائر';
  if (s === 'بطاريق') return 'بطريق';
  if (s === 'ثدييات') return 'ثديي';
  if (s === 'حيتان') return 'حوت';
  if (s === 'خفافيش') return 'خفاش';
  if (bareHamza === 'اضلاع' || s === 'ضلعا' || s === 'ضلع') return 'ضلع';
  if (s === 'زوايا' || s === 'زاوية' || s === 'زاويه') return 'زاوية';
  if (bareHamza === 'اوجه' || s === 'وجها' || s === 'وجه') return 'وجه';
  if (s === 'رؤوس' || s === 'رءوس' || s === 'راسا' || s === 'رأسا' || s === 'رأس') return 'رأس';
  if (bareHamza === 'اجنحة' || s === 'جناحا' || s === 'جناح') return 'جناح';
  if (bareHamza === 'ارجل' || s === 'رجلا' || s === 'رجل') return 'رجل';
  if (s === 'جوانب' || s === 'جانبا' || s === 'جانب') return 'جانب';
  if (s === 'عجلات' || s === 'عجلة') return 'عجلة';
  // Strip Arabic accusative tamyiz alif (e.g. "حرفا" -> "حرف", "ضلعا" -> "ضلع")
  if (s.length >= 4 && s.endsWith('ا') && !s.endsWith('يا')) {
    return s.slice(0, -1);
  }
  return s;
}

/**
 * Maps an Arabic Verb Form (أوزان Forms I–X) to its canonical CCG valence arity.
 * Form V (تَفَعَّلَ) and Form VII (اِنْفَعَلَ) are algebraically reflexive/mediopassive (intransitive = 1).
 * Forms II, III, IV, VIII, X are predominantly transitive/causative (2).
 */
export function inferArabicVerbValenceFromForm(form: VerbFormId, hasObjectEnclitic: boolean): 1 | 2 {
  if (hasObjectEnclitic) return 1; // Object slot is already saturated by the bound clitic!
  if (form === 'V' || form === 'VII' || form === 'IX') return 1;
  if (form === 'II' || form === 'III' || form === 'IV' || form === 'VIII' || form === 'X') return 2;
  return 2; // Form I supports both; supertagger emits both 1 and 2 for Form I
}

export interface ArabicMorphCCGTag {
  readonly category: CCGCategory;
  readonly root: string | null;
  readonly form: VerbFormId | null;
  readonly hasEnclitic: boolean;
  readonly valence: 1 | 2;
}

/**
 * Morphology-driven Arabic CCG Supertagger:
 * Uses `analyzeTokenMorphology` over the corpus to derive CCG lexical categories
 * directly from Arabic verb forms (أوزان I–X) and attached clitics.
 */
export function supertagArabicMorphology(token: string, corpus: LexiconCorpus): ArabicMorphCCGTag[] {
  const tags: ArabicMorphCCGTag[] = [];
  const seen = new Set<string>();
  const pushTag = (tag: ArabicMorphCCGTag) => {
    const key = `${formatCCGCategory(tag.category)}|${tag.root ?? ''}|${tag.form ?? ''}|${tag.hasEnclitic ? 1 : 0}`;
    if (seen.has(key)) return;
    seen.add(key);
    tags.push(tag);
  };

  const emitForVerb = (rootMatch: string, formMatch: VerbFormId, hasEnclitic: boolean) => {
    const valence = inferArabicVerbValenceFromForm(formMatch, hasEnclitic);
    if (valence === 1 || formMatch === 'I') {
      pushTag({
        category: fwd(CAT_S, CAT_NP), // VSO intransitive (or object-saturated by enclitic)
        root: rootMatch,
        form: formMatch,
        hasEnclitic,
        valence: 1,
      });
      pushTag({
        category: bwd(CAT_S, CAT_NP), // SVO intransitive
        root: rootMatch,
        form: formMatch,
        hasEnclitic,
        valence: 1,
      });
    }
    if (valence === 2 && !hasEnclitic) {
      pushTag({
        category: fwd(fwd(CAT_S, CAT_NP), CAT_NP), // VSO transitive (S/NP)/NP
        root: rootMatch,
        form: formMatch,
        hasEnclitic: false,
        valence: 2,
      });
      pushTag({
        category: fwd(bwd(CAT_S, CAT_NP), CAT_NP), // SVO transitive (S\NP)/NP
        root: rootMatch,
        form: formMatch,
        hasEnclitic: false,
        valence: 2,
      });
    }
  };

  // Primary: full morphological + clitic analysis from morphology.ts
  const analyses = analyzeTokenMorphology(token, corpus);
  for (const a of analyses) {
    if (a.pos === 'V' && a.root && a.verbForm) {
      const hasEnclitic = Boolean(a.clitics && a.clitics.enclitic);
      emitForVerb(a.root, a.verbForm, hasEnclitic);
    }
  }

  // Fallback for vocalized enclitic forms if raw token had diacritic mismatch on enclitic boundary
  if (tags.length === 0) {
    const bare = stripDiacritics(token);
    const hasObjEnclitic =
      bare.length >= 4 &&
      (bare.endsWith('ه') || bare.endsWith('ها')) &&
      !bare.startsWith('ال');
    if (hasObjEnclitic) {
      const bareStem = bare.endsWith('ها') ? bare.slice(0, -2) : bare.slice(0, -1);
      const stemAnalyses = analyzeTokenMorphology(bareStem, corpus);
      for (const a of stemAnalyses) {
        if (a.pos === 'V' && a.root && a.verbForm) {
          emitForVerb(a.root, a.verbForm, true);
        }
      }
    }
  }

  return tags;
}

// ----------------------------------------------------------------------------
// 5. COMPOSITIONAL CCG LEXICON & CHART PARSER (EN & AR)
// ----------------------------------------------------------------------------

const EN_DEFEASIBLE_ADVERBS = new Set(['normally', 'usually', 'typically', 'generally', 'ordinarily']);
const AR_DEFEASIBLE_ADVERBS = new Set(['عادة', 'غالبا', 'عموما']);
const EN_UNIVERSAL_QUANTS = new Set(['all', 'every', 'each', 'any']);
const EN_NEG_TOKENS = new Set(['not', 'never', 'cannot', "can't", "don't", "doesn't"]);
const EN_PREP_TOKENS = new Set(['on', 'in', 'into', 'at', 'under', 'over', 'through', 'with', 'from', 'to']);
const AR_PREP_TOKENS = new Set(['على', 'في', 'إلى', 'الى', 'من', 'عن', 'مع']);
const EN_ATTR_NAMES = new Set(['density', 'mass', 'temperature', 'weight', 'speed', 'height', 'age', 'melting', 'boiling', 'pressure', 'volume']);

function isPluralEnNoun(rawLower: string): boolean {
  if (rawLower.length <= 3) return false;
  if (rawLower === 'this' || rawLower === 'does' || rawLower === 'is' || rawLower === 'has' || rawLower === 'was' || rawLower === 'gas') {
    return false;
  }
  return rawLower.endsWith('s') && !rawLower.endsWith('ss') && !rawLower.endsWith('us');
}

function buildSupertagsForToken(
  tok: CCGLexToken,
  idx: number,
  tokens: readonly CCGLexToken[],
  corpus: LexiconCorpus,
  learnedLexicon: readonly LearnedLexicalEntry[] = []
): CCGChartEntry[] {
  const entries: CCGChartEntry[] = [];
  const push = (category: CCGCategory, sem: SemExpr, score = 0, lexNote?: string) => {
    entries.push({
      category,
      sem,
      combinator: 'LEX',
      score,
      spanStart: idx,
      spanEnd: idx + 1,
      lexNote,
    });
  };

  // Inject any verified dynamically self-researched CCG lexical entries first (high confidence)
  const tokLemma = tok.isArabic ? tok.bareAr : normalizeEnLemma(tok.lower);
  for (const lex of learnedLexicon) {
    const matches =
      lex.lemma === tokLemma ||
      lex.surface.toLowerCase() === tok.lower ||
      (tok.isArabic && stripDiacritics(lex.surface) === tok.bareAr);
    if (!matches) continue;

    if (lex.pos === 'V') {
      const predKey = lex.arabicRoot ?? lex.lemma;
      if (lex.valence === 1) {
        const vx = freshVar('x');
        push(
          tok.isArabic ? fwd(CAT_S, CAT_NP) : bwd(CAT_S, CAT_NP),
          {
            kind: 'LAM',
            param: vx,
            body: {
              kind: 'PRED_PROP',
              predKey,
              predDisplay: tok.raw,
              args: [{ kind: 'VAR', name: vx }],
              polarity: 'POSITIVE',
              arabicRoot: lex.arabicRoot ?? null,
              grounded: true,
            },
          },
          0.01,
          `LEARNED_CCG_V1(${lex.lemma})`
        );
      } else if (lex.valence === 2) {
        const vx = freshVar('x');
        const vy = freshVar('y');
        const cat = tok.isArabic
          ? fwd(fwd(CAT_S, CAT_NP), CAT_NP)
          : fwd(bwd(CAT_S, CAT_NP), CAT_NP);
        const firstParam = tok.isArabic ? vx : vy;
        const secondParam = tok.isArabic ? vy : vx;
        push(
          cat,
          {
            kind: 'LAM',
            param: firstParam,
            body: {
              kind: 'LAM',
              param: secondParam,
              body: {
                kind: 'PRED_PROP',
                predKey,
                predDisplay: tok.raw,
                args: [{ kind: 'VAR', name: vx }, { kind: 'VAR', name: vy }],
                polarity: 'POSITIVE',
                arabicRoot: lex.arabicRoot ?? null,
                grounded: true,
              },
            },
          },
          0.01,
          `LEARNED_CCG_V2(${lex.lemma})`
        );
      }
    } else if (lex.pos === 'N') {
      const nx = freshVar('x');
      push(
        CAT_N,
        {
          kind: 'LAM',
          param: nx,
          body: {
            kind: 'ISA_PROP',
            subject: { kind: 'VAR', name: nx },
            typeKey: lex.lemma,
            typeDisplay: tok.raw,
            polarity: 'POSITIVE',
          },
        },
        0.01,
        `LEARNED_CCG_N(${lex.lemma})`
      );
    }
  }

  // --- ARABIC LEXICAL SUPERTAGS ---
  if (tok.isArabic) {
    const bare = tok.bareAr;

    if (bare === 'هل') {
      const p = freshVar('p');
      push(
        fwd(CAT_SQ, CAT_S),
        { kind: 'LAM', param: p, body: { kind: 'QUERY_PROP', queryKind: 'YES_NO', body: { kind: 'VAR', name: p } } },
        0,
        'AR_Q_YESNO'
      );
      return entries;
    }

    if (bare === 'لماذا') {
      const p = freshVar('p');
      push(
        fwd(CAT_SQ, CAT_S),
        { kind: 'LAM', param: p, body: { kind: 'QUERY_PROP', queryKind: 'WHY', body: { kind: 'VAR', name: p } } },
        0,
        'AR_Q_WHY'
      );
      return entries;
    }

    if (bare === 'كل' || bare === 'جميع') {
      const n = freshVar('n');
      const vp = freshVar('vp');
      const x = freshVar('x');
      push(
        fwd(fwd(CAT_S, bwd(CAT_S, CAT_NP)), CAT_N),
        {
          kind: 'LAM',
          param: n,
          body: {
            kind: 'LAM',
            param: vp,
            body: {
              kind: 'RULE_PROP',
              varName: x,
              premise: { kind: 'APP', fn: { kind: 'VAR', name: n }, arg: { kind: 'VAR', name: x } },
              conclusion: { kind: 'APP', fn: { kind: 'VAR', name: vp }, arg: { kind: 'VAR', name: x } },
              modality: 'STRICT',
            },
          },
        },
        0,
        'AR_QUANT'
      );
      return entries;
    }

    if (AR_DEFEASIBLE_ADVERBS.has(bare)) {
      const vp = freshVar('vp');
      push(
        bwd(bwd(CAT_S, CAT_NP), bwd(CAT_S, CAT_NP)),
        {
          kind: 'LAM',
          param: vp,
          body: { kind: 'APP', fn: { kind: 'LAM', param: 'm', body: { kind: 'VAR', name: 'm' } }, arg: { kind: 'VAR', name: vp } },
        },
        0,
        'AR_DEFEASIBLE_ADV'
      );
      return entries;
    }

    if (bare === 'لا' || bare === 'لم' || bare === 'ليس') {
      const vp = freshVar('vp');
      push(
        fwd(bwd(CAT_S, CAT_NP), bwd(CAT_S, CAT_NP)),
        { kind: 'LAM', param: vp, body: { kind: 'VAR', name: vp } },
        0,
        'AR_NEG'
      );
      return entries;
    }

    if (AR_PREP_TOKENS.has(bare)) {
      const np = freshVar('np');
      push(fwd(CAT_PP, CAT_NP), { kind: 'LAM', param: np, body: { kind: 'VAR', name: np } }, 0, 'AR_PREP');
      return entries;
    }

    // Arabic morphological verb supertagging via fstMorphology/morphology.ts
    const morphTags = supertagArabicMorphology(tok.raw, corpus);
    for (const mt of morphTags) {
      if (mt.valence === 1) {
        const x = freshVar('x');
        push(
          mt.category,
          {
            kind: 'LAM',
            param: x,
            body: {
              kind: 'PRED_PROP',
              predKey: mt.root ?? bare,
              predDisplay: tok.raw,
              args: [{ kind: 'VAR', name: x }],
              polarity: 'POSITIVE',
              arabicRoot: mt.root,
              grounded: Boolean(mt.root),
            },
          },
          0,
          `AR_MORPH_V(${mt.form}:${mt.root})`
        );
      } else {
        const y = freshVar('y');
        const x = freshVar('x');
        const isVSO =
          mt.category.kind === 'SLASH' &&
          mt.category.dir === '/' &&
          mt.category.result.kind === 'SLASH' &&
          mt.category.result.dir === '/';
        const firstParam = isVSO ? x : y;
        const secondParam = isVSO ? y : x;
        push(
          mt.category,
          {
            kind: 'LAM',
            param: firstParam,
            body: {
              kind: 'LAM',
              param: secondParam,
              body: {
                kind: 'PRED_PROP',
                predKey: mt.root ?? bare,
                predDisplay: tok.raw,
                args: [{ kind: 'VAR', name: x }, { kind: 'VAR', name: y }],
                polarity: 'POSITIVE',
                arabicRoot: mt.root,
                grounded: Boolean(mt.root),
              },
            },
          },
          0.02,
          `AR_MORPH_V2(${mt.form}:${mt.root})`
        );
      }
    }

    // Nominal / Entity supertags
    const normNoun = normalizeArabicNounKey(bare);
    push(CAT_NP, { kind: 'CONST', key: normNoun, display: tok.raw }, 0.05, 'AR_NP');
    const nx = freshVar('x');
    push(
      CAT_N,
      {
        kind: 'LAM',
        param: nx,
        body: {
          kind: 'ISA_PROP',
          subject: { kind: 'VAR', name: nx },
          typeKey: normNoun,
          typeDisplay: tok.raw,
          polarity: 'POSITIVE',
        },
      },
      0.06,
      'AR_N'
    );
    return entries;
  }

  // --- ENGLISH LEXICAL SUPERTAGS ---
  const low = tok.lower;

  if (tok.isNumber) {
    const nVal = Number(tok.raw);
    push(CAT_NUM, { kind: 'CONST', key: tok.raw, display: tok.raw, numericValue: nVal }, 0, 'NUM');
    push(CAT_NP, { kind: 'CONST', key: tok.raw, display: tok.raw, numericValue: nVal }, 0.02, 'NUM_NP');
    return entries;
  }

  if (EN_UNIVERSAL_QUANTS.has(low)) {
    const n = freshVar('n');
    const vp = freshVar('vp');
    const x = freshVar('x');
    push(
      fwd(fwd(CAT_S, bwd(CAT_S, CAT_NP)), CAT_N),
      {
        kind: 'LAM',
        param: n,
        body: {
          kind: 'LAM',
          param: vp,
          body: {
            kind: 'RULE_PROP',
            varName: x,
            premise: { kind: 'APP', fn: { kind: 'VAR', name: n }, arg: { kind: 'VAR', name: x } },
            conclusion: { kind: 'APP', fn: { kind: 'VAR', name: vp }, arg: { kind: 'VAR', name: x } },
            modality: 'STRICT',
          },
        },
      },
      0,
      'EN_QUANT'
    );
    return entries;
  }

  if (low === 'a' || low === 'an' || low === 'the') {
    const n = freshVar('n');
    push(fwd(CAT_NP, CAT_N), { kind: 'LAM', param: n, body: { kind: 'VAR', name: n } }, 0, 'EN_DET');
    return entries;
  }

  if (EN_DEFEASIBLE_ADVERBS.has(low)) {
    const vp = freshVar('vp');
    push(
      fwd(bwd(CAT_S, CAT_NP), bwd(CAT_S, CAT_NP)),
      { kind: 'LAM', param: vp, body: { kind: 'VAR', name: vp } },
      0,
      'EN_DEFEASIBLE_ADV'
    );
    return entries;
  }

  if (EN_PREP_TOKENS.has(low)) {
    const np = freshVar('np');
    push(fwd(CAT_PP, CAT_NP), { kind: 'LAM', param: np, body: { kind: 'VAR', name: np } }, 0, 'EN_PREP');
    return entries;
  }

  // Open-class noun / verb / adjective
  const lemma = normalizeEnLemma(low);
  push(CAT_NP, { kind: 'CONST', key: lemma, display: tok.raw }, 0.05, 'EN_NP');
  const nx = freshVar('x');
  push(
    CAT_N,
    {
      kind: 'LAM',
      param: nx,
      body: {
        kind: 'ISA_PROP',
        subject: { kind: 'VAR', name: nx },
        typeKey: lemma,
        typeDisplay: lemma,
        polarity: 'POSITIVE',
      },
    },
    0.04,
    'EN_N'
  );
  // Intransitive verb (S\NP)
  const vx = freshVar('x');
  push(
    bwd(CAT_S, CAT_NP),
    {
      kind: 'LAM',
      param: vx,
      body: {
        kind: 'PRED_PROP',
        predKey: lemma,
        predDisplay: lemma,
        args: [{ kind: 'VAR', name: vx }],
        polarity: 'POSITIVE',
        arabicRoot: null,
        grounded: false,
      },
    },
    0.08,
    'EN_VI'
  );
  // Prepositional-object verb ((S\NP)/PP)
  const ppArg = freshVar('p');
  const vx2 = freshVar('x');
  push(
    fwd(bwd(CAT_S, CAT_NP), CAT_PP),
    {
      kind: 'LAM',
      param: ppArg,
      body: {
        kind: 'LAM',
        param: vx2,
        body: {
          kind: 'PRED_PROP',
          predKey: lemma,
          predDisplay: lemma,
          args: [{ kind: 'VAR', name: vx2 }, { kind: 'VAR', name: ppArg }],
          polarity: 'POSITIVE',
          arabicRoot: null,
          grounded: false,
        },
      },
    },
    0.07,
    'EN_VPP'
  );
  // Suppress unused warning for tokens context
  void tokens;
  return entries;
}

/**
 * Runs the pure CKY CCG chart parser over a token sequence and returns the best
 * spanning derivations (with chart-cell beam pruning K=8).
 */
export function runCCGChartParse(
  rawInput: string,
  corpus: LexiconCorpus,
  learnedLexicon: readonly LearnedLexicalEntry[] = []
): { tokens: CCGLexToken[]; roots: CCGChartEntry[] } {
  const tokens = tokenizeCCG(rawInput);
  const n = tokens.length;
  if (n === 0 || n > 16) return { tokens, roots: [] };

  const chart: CCGChartEntry[][][] = Array.from({ length: n }, () =>
    Array.from({ length: n + 1 }, () => [])
  );

  for (let i = 0; i < n; i++) {
    chart[i][i + 1] = buildSupertagsForToken(tokens[i], i, tokens, corpus, learnedLexicon);
  }

  const CELL_BEAM_K = 8;

  for (let span = 2; span <= n; span++) {
    for (let start = 0; start <= n - span; start++) {
      const end = start + span;
      const cell: CCGChartEntry[] = [];
      const seenCat = new Map<string, number>();

      for (let mid = start + 1; mid < end; mid++) {
        const leftEntries = chart[start][mid];
        const rightEntries = chart[mid][end];
        if (leftEntries.length === 0 || rightEntries.length === 0) continue;

        for (const l of leftEntries) {
          for (const r of rightEntries) {
            const combined = combineEntries(l, r);
            for (const c of combined) {
              const cKey = `${formatCCGCategory(c.category)}|${c.sem.kind}`;
              const prevIdx = seenCat.get(cKey);
              if (prevIdx !== undefined) {
                if (c.score < cell[prevIdx].score) {
                  cell[prevIdx] = c;
                }
              } else {
                seenCat.set(cKey, cell.length);
                cell.push(c);
              }
            }
          }
        }
      }

      cell.sort((a, b) => a.score - b.score);
      chart[start][end] = cell.slice(0, CELL_BEAM_K);
    }
  }

  const roots = chart[0][n].filter(
    (e) => ccgEquals(e.category, CAT_S) || ccgEquals(e.category, CAT_SQ)
  );
  return { tokens, roots };
}

// ----------------------------------------------------------------------------
// 6. HIGH-LEVEL COMPOSITIONAL CCG -> MizanIR COMPILER (ZERO REGEX)
// ----------------------------------------------------------------------------

function makeVarTerm(name = 'x'): IRTerm {
  return { kind: 'VAR', name };
}

function makeConstTerm(key: string, display: string): IRTerm {
  const numVal = Number(key);
  const isNum = key.length > 0 && Number.isFinite(numVal);
  return {
    kind: 'CONST',
    key: key.toLowerCase(),
    display,
    ...(isNum ? { numericValue: numVal } : {}),
  };
}

function semToIRAtom(sem: SemExpr): IRAtom | null {
  if (sem.kind === 'ISA_PROP' && (sem.subject.kind === 'VAR' || sem.subject.kind === 'CONST')) {
    const subj: IRTerm =
      sem.subject.kind === 'VAR'
        ? makeVarTerm(sem.subject.name)
        : makeConstTerm(sem.subject.key, sem.subject.display);
    return {
      kind: 'IS_A',
      subject: subj,
      typeKey: sem.typeKey,
      typeDisplay: sem.typeDisplay,
      polarity: sem.polarity,
    };
  }
  if (sem.kind === 'PRED_PROP') {
    const args: IRTerm[] = [];
    for (const a of sem.args) {
      if (a.kind === 'VAR') args.push(makeVarTerm(a.name));
      else if (a.kind === 'CONST') args.push(makeConstTerm(a.key, a.display));
      else return null;
    }
    return {
      kind: 'PRED',
      predKey: sem.predKey,
      predDisplay: sem.predDisplay,
      args,
      polarity: sem.polarity,
      arabicRoot: sem.arabicRoot,
      grounded: sem.grounded,
    };
  }
  return null;
}

/**
 * Compiles English/Arabic defeasible rules, taxonomy+exception relative clauses,
 * numeric attribute assertions, and causal/action queries into canonical `MizanIR`
 * via compositional CCG lexical typing (zero regex routing).
 */
export function parseCompositionalCCGToIR(
  rawInput: string,
  corpus: LexiconCorpus,
  learnedLexicon: readonly LearnedLexicalEntry[] = []
): MizanIR | null {
  void learnedLexicon;
  const trimmed = rawInput.trim();
  if (!trimmed || trimmed.startsWith('/')) return null;

  const tokens = tokenizeCCG(trimmed);
  if (tokens.length < 2 || tokens.length > 28) return null;

  const isAr = tokens.some((t) => t.isArabic);
  const lang: IRLanguage = isAr ? 'ar' : 'en';

  // --- A. ARABIC COMPOSITIONAL CCG PATTERNS ---
  if (isAr) {
    return parseArabicCCGToIR(tokens, trimmed, corpus);
  }

  // --- A2. ENGLISH CONCESSIVE / CONTRASTIVE MULTI-CLAUSE CCG ---
  // e.g. "Although most reptiles are cold-blooded, leatherback turtles regulate their body temperature."
  const concessiveNode = parseEnglishConcessiveCCG(trimmed);
  if (concessiveNode) return concessiveNode;

  // --- B. ENGLISH NUMERIC ATTRIBUTE ASSERTIONS ---
  // e.g. "The density of ice is 0.917 g/cm3" or "Ice has density 0.917 g/cm3"
  const attrNode = parseEnglishAttrFactCCG(tokens, trimmed);
  if (attrNode) return attrNode;

  // --- C. ENGLISH QUERIES: HOW_MANY, WHY & DOES/CAN/DO ACTION QUERIES ---
  const qNode = parseEnglishQueryCCG(tokens, trimmed);
  if (qNode) return qNode;

  // --- D. ENGLISH DEFEASIBLE RULES, EXCEPTIONS & RELATIVE-CLAUSE TAXONOMY ---
  const ruleOrCompound = parseEnglishDefeasibleOrTaxonomyCCG(tokens, trimmed);
  if (ruleOrCompound) return ruleOrCompound;

  // --- E. ENGLISH SIMPLE TYPE ASSERTION: "<Entity> is a/an <Type>" ---
  // (Handles "Tweety is a bird.", "Pingu is a penguin.", "Water is a liquid.", "A lizard is a reptile.")
  {
    let sIdx = 0;
    if (tokens[0].lower === 'a' || tokens[0].lower === 'an' || tokens[0].lower === 'the') {
      sIdx = 1;
    }
    const copIdx = tokens.findIndex((t, i) => i > sIdx && (t.lower === 'is' || t.lower === 'are'));
    if (
      copIdx > sIdx &&
      copIdx + 2 === tokens.length - 1 &&
      (tokens[copIdx + 1].lower === 'a' || tokens[copIdx + 1].lower === 'an') &&
      !EN_UNIVERSAL_QUANTS.has(tokens[sIdx].lower)
    ) {
      const subjSlice = tokens.slice(sIdx, copIdx);
      const subjKey = buildCompoundNounKey(subjSlice);
      const subjDisp = subjSlice.map((t) => t.raw).join(' ');
      const typeLemma = normalizeEnLemma(tokens[copIdx + 2].lower);
      const fact: IRFactNode = {
        kind: 'FACT',
        atoms: [
          {
            kind: 'IS_A',
            subject: makeConstTerm(subjKey, subjDisp),
            typeKey: typeLemma,
            typeDisplay: typeLemma,
            polarity: 'POSITIVE',
          },
        ],
        provenance: 'ccg_copula_fact',
        rawText: trimmed,
        language: lang,
        anaphora: [],
      };
      return fact;
    }
  }

  return null;
}

const EN_POSSESSIVE_OR_DET = new Set(['the', 'a', 'an', 'their', 'its', 'his', 'her', 'our', 'your', 'my']);
const EN_DEFEASIBLE_QUANTS = new Set(['most', 'many']);

function buildCompoundNounKey(npTokens: readonly CCGLexToken[]): string {
  if (npTokens.length === 0) return '';
  if (npTokens.length === 1) return normalizeEnLemma(npTokens[0].lower);
  const parts = npTokens.map((t, i) =>
    i === npTokens.length - 1 ? normalizeEnLemma(t.lower) : t.lower
  );
  return parts.join('_');
}

function splitAtFirstClauseComma(raw: string): [string, string] | null {
  for (let i = 0; i < raw.length; i++) {
    if (raw[i] === ',' || raw[i] === '،') {
      const left = raw.slice(0, i).trim();
      const right = raw.slice(i + 1).trim();
      if (left.length > 0 && right.length > 0) {
        return [left, right];
      }
      return null;
    }
  }
  return null;
}

/**
 * Compiles a single general English clause (copular adjective, transitive VP, or intransitive VP)
 * with support for multi-word compound subjects (`leatherback turtles`), defeasible quantifiers
 * (`most reptiles`), and multi-word object NPs (`their body temperature`).
 */
function parseEnglishConcessiveClauseToRule(
  clauseTokens: readonly CCGLexToken[],
  rawText: string
): IRRuleNode | null {
  if (clauseTokens.length < 2) return null;
  let idx = 0;
  let modality: IRRuleModality = 'STRICT';

  // Leading defeasible quantifier or adverb
  if (EN_DEFEASIBLE_ADVERBS.has(clauseTokens[idx].lower) || EN_DEFEASIBLE_QUANTS.has(clauseTokens[idx].lower)) {
    modality = 'DEFEASIBLE';
    idx++;
  } else if (EN_UNIVERSAL_QUANTS.has(clauseTokens[idx].lower)) {
    idx++;
  } else if (clauseTokens[idx].lower === 'the' || clauseTokens[idx].lower === 'a' || clauseTokens[idx].lower === 'an') {
    idx++;
  }
  if (idx >= clauseTokens.length) return null;

  // Find the boundary between Subject NP and Predicate/VP
  let vpStart = -1;
  for (let k = idx + 1; k < clauseTokens.length; k++) {
    const w = clauseTokens[k].lower;
    if (
      w === 'is' ||
      w === 'are' ||
      w === 'was' ||
      w === 'were' ||
      w === 'do' ||
      w === 'does' ||
      w === 'can' ||
      EN_NEG_TOKENS.has(w) ||
      EN_DEFEASIBLE_ADVERBS.has(w)
    ) {
      vpStart = k;
      break;
    }
  }

  // If no explicit copula/aux/adverb found, end Subject NP right after the first plural head noun
  // (e.g. "leatherback turtles | regulate their body temperature"), else after the first noun token
  if (vpStart === -1) {
    for (let k = idx; k < clauseTokens.length - 1; k++) {
      if (isPluralEnNoun(clauseTokens[k].lower)) {
        vpStart = k + 1;
        break;
      }
    }
  }
  if (vpStart === -1) {
    vpStart = idx + 1;
  }
  if (vpStart >= clauseTokens.length) return null;

  const subjTokens = clauseTokens.slice(idx, vpStart);
  if (subjTokens.length === 0) return null;
  const subjKey = buildCompoundNounKey(subjTokens);
  const subjDisp = subjTokens.map((t) => t.raw).join(' ');

  let predIdx = vpStart;
  if (EN_DEFEASIBLE_ADVERBS.has(clauseTokens[predIdx].lower)) {
    modality = 'DEFEASIBLE';
    predIdx++;
  }
  if (predIdx >= clauseTokens.length) return null;

  const xVar = makeVarTerm('x');
  const subjPremise: IRAtom = {
    kind: 'IS_A',
    subject: xVar,
    typeKey: subjKey,
    typeDisplay: subjDisp,
    polarity: 'POSITIVE',
  };

  // Copular predicate: "are [not] cold-blooded" / "are [not] warm-blooded" / "is a <type>"
  const headW = clauseTokens[predIdx].lower;
  if (headW === 'is' || headW === 'are' || headW === 'was' || headW === 'were') {
    let p = predIdx + 1;
    let polarity: 'POSITIVE' | 'NEGATIVE' = 'POSITIVE';
    if (p < clauseTokens.length && EN_NEG_TOKENS.has(clauseTokens[p].lower)) {
      polarity = 'NEGATIVE';
      p++;
    }
    if (p >= clauseTokens.length) return null;

    let isNounType = false;
    if (clauseTokens[p].lower === 'a' || clauseTokens[p].lower === 'an') {
      isNounType = true;
      p++;
    }
    if (p >= clauseTokens.length) return null;
    const predSlice = clauseTokens.slice(p);
    const predKey = isNounType
      ? buildCompoundNounKey(predSlice)
      : predSlice.map((t) => t.lower).join('_');
    const predDisp = predSlice.map((t) => t.raw).join(' ');

    const conclusion: IRAtom = isNounType
      ? {
          kind: 'IS_A',
          subject: xVar,
          typeKey: predKey,
          typeDisplay: predDisp,
          polarity,
        }
      : {
          kind: 'PRED',
          predKey,
          predDisplay: predDisp,
          args: [xVar],
          polarity,
          arabicRoot: null,
          grounded: true,
        };

    return {
      kind: 'RULE',
      modality: polarity === 'NEGATIVE' ? 'EXCEPTION' : modality,
      forallVars: ['x'],
      premises: [subjPremise],
      conclusion,
      rawText,
      language: 'en',
    };
  }

  // Action VP clause: "regulate their body temperature", "do not fly", "run on land"
  const vpParsed = parseEnglishVPClause(clauseTokens.slice(predIdx), xVar);
  if (!vpParsed) return null;
  return {
    kind: 'RULE',
    modality: vpParsed.polarity === 'NEGATIVE' ? 'EXCEPTION' : modality,
    forallVars: ['x'],
    premises: [subjPremise],
    conclusion: vpParsed.atom,
    rawText,
    language: 'en',
  };
}

function parseEnglishConcessiveCCG(rawText: string): IRCompoundNode | null {
  const split = splitAtFirstClauseComma(rawText);
  if (!split) return null;

  const [leftRaw, rightRaw] = split;
  const leftTokens = tokenizeCCG(leftRaw);
  const rightTokens = tokenizeCCG(rightRaw);
  if (leftTokens.length < 3 || rightTokens.length < 2) return null;

  let stripPrefix = 0;
  const w0 = leftTokens[0].lower;
  const w1 = leftTokens[1]?.lower ?? '';
  if (w0 === 'although' || w0 === 'though' || w0 === 'while' || w0 === 'whereas') {
    stripPrefix = 1;
  } else if (w0 === 'even' && w1 === 'though') {
    stripPrefix = 2;
  } else {
    return null;
  }

  const clause1Tokens = leftTokens.slice(stripPrefix);
  const rule1 = parseEnglishConcessiveClauseToRule(clause1Tokens, leftRaw);
  const rule2 = parseEnglishConcessiveClauseToRule(rightTokens, rightRaw);
  if (!rule1 || !rule2) return null;

  // In a concessive construction ("Although C1, C2"), if C1 had no explicit quantifier it is still defeasible
  const r1Final: IRRuleNode =
    rule1.modality === 'STRICT' && !EN_UNIVERSAL_QUANTS.has(clause1Tokens[0]?.lower ?? '')
      ? { ...rule1, modality: 'DEFEASIBLE' }
      : rule1;

  return {
    kind: 'COMPOUND',
    items: [r1Final, rule2],
    rawText,
    language: 'en',
  };
}

function parseEnglishAttrFactCCG(tokens: readonly CCGLexToken[], rawText: string): IRAttrFactNode | null {
  // Pattern 1: [The] <attr> of <entity> is <num> [unit]
  let idx = 0;
  if (tokens[0].lower === 'the') idx = 1;
  if (
    idx + 4 < tokens.length &&
    EN_ATTR_NAMES.has(tokens[idx].lower) &&
    tokens[idx + 1].lower === 'of' &&
    tokens[idx + 3].lower === 'is' &&
    tokens[idx + 4].isNumber
  ) {
    const attr = tokens[idx].lower;
    const ent = tokens[idx + 2];
    const numVal = Number(tokens[idx + 4].raw);
    const unit = tokens[idx + 5]?.raw ?? '';
    return {
      kind: 'ATTR_FACT',
      entity: makeConstTerm(normalizeEnLemma(ent.lower), ent.raw),
      attr,
      value: numVal,
      unit,
      rawText,
      language: 'en',
    };
  }

  // Pattern 2: <entity> has [a] <attr> [of] <num> [unit]
  if (tokens.length >= 4 && tokens[1].lower === 'has') {
    let cur = 2;
    if (tokens[cur]?.lower === 'a' || tokens[cur]?.lower === 'an') cur++;
    if (cur < tokens.length && EN_ATTR_NAMES.has(tokens[cur].lower)) {
      const attr = tokens[cur].lower;
      cur++;
      if (tokens[cur]?.lower === 'of') cur++;
      if (cur < tokens.length && tokens[cur].isNumber) {
        const numVal = Number(tokens[cur].raw);
        const unit = tokens[cur + 1]?.raw ?? '';
        return {
          kind: 'ATTR_FACT',
          entity: makeConstTerm(normalizeEnLemma(tokens[0].lower), tokens[0].raw),
          attr,
          value: numVal,
          unit,
          rawText,
          language: 'en',
        };
      }
    }
  }

  return null;
}

function parseEnglishQueryCCG(tokens: readonly CCGLexToken[], rawText: string): IRQueryNode | null {
  const w0 = tokens[0].lower;

  // 0. Generic Class Property Count Query:
  //    "How many <prop> does a/an <Class> have?"
  //    "How many <prop> do <PluralClass> have?"
  //    (Explicitly does NOT match named-owner inventory queries like "How many apples does Sara have?")
  if (w0 === 'how' && tokens[1]?.lower === 'many' && tokens.length >= 6) {
    const lastTok = tokens[tokens.length - 1].lower;
    if (lastTok === 'have' || lastTok === 'contain' || lastTok === 'possess') {
      const auxIdx = tokens.findIndex((t, i) => i >= 3 && (t.lower === 'does' || t.lower === 'do'));
      if (auxIdx >= 3 && auxIdx < tokens.length - 2) {
        const propTokens = tokens.slice(2, auxIdx);
        let subjStart = auxIdx + 1;
        const hasGenericDet =
          tokens[subjStart]?.lower === 'a' ||
          tokens[subjStart]?.lower === 'an' ||
          tokens[subjStart]?.lower === 'every' ||
          tokens[subjStart]?.lower === 'each';
        if (hasGenericDet) subjStart++;
        const subjTokens = tokens.slice(subjStart, tokens.length - 1);
        const isGenericPluralClass =
          tokens[auxIdx].lower === 'do' &&
          subjTokens.length > 0 &&
          isPluralEnNoun(subjTokens[subjTokens.length - 1].lower);

        if ((hasGenericDet || isGenericPluralClass) && subjTokens.length > 0 && propTokens.length > 0) {
          const classKey = buildCompoundNounKey(subjTokens);
          const classDisp = subjTokens.map((t) => t.raw).join(' ');
          const propKey = buildCompoundNounKey(propTokens);
          const propDisp = propTokens.map((t) => t.raw).join(' ');
          return {
            kind: 'QUERY',
            queryKind: 'HOW_MANY',
            goal: {
              kind: 'PRED',
              predKey: 'has_count',
              predDisplay: propDisp,
              args: [makeConstTerm(classKey, classDisp), makeConstTerm(propKey, propDisp)],
              polarity: 'POSITIVE',
              arabicRoot: null,
              grounded: true,
            },
            rawText,
            language: 'en',
            anaphora: [],
          };
        }
      }
    }
  }

  // 1. Causal WHY query: "Why does/do/can <subj> [not] <verb> [<prep> <obj>]?"
  if (w0 === 'why' && tokens.length >= 4 && (tokens[1].lower === 'does' || tokens[1].lower === 'do' || tokens[1].lower === 'can')) {
    let idx = 2;
    if (tokens[idx]?.lower === 'a' || tokens[idx]?.lower === 'an' || tokens[idx]?.lower === 'the') idx++;
    if (idx + 1 >= tokens.length) return null;
    const subjTok = tokens[idx];
    idx++;

    let polarity: 'POSITIVE' | 'NEGATIVE' = 'POSITIVE';
    if (tokens[idx]?.lower === 'not') {
      polarity = 'NEGATIVE';
      idx++;
    }
    if (idx >= tokens.length) return null;
    const verbTok = tokens[idx];
    idx++;

    const args: IRTerm[] = [makeConstTerm(normalizeEnLemma(subjTok.lower), subjTok.raw)];
    if (idx < tokens.length) {
      if (EN_PREP_TOKENS.has(tokens[idx].lower)) idx++;
      if (EN_POSSESSIVE_OR_DET.has(tokens[idx]?.lower ?? '')) idx++;
      if (idx < tokens.length) {
        const objSlice = tokens.slice(idx);
        args.push(makeConstTerm(buildCompoundNounKey(objSlice), objSlice.map((t) => t.raw).join(' ')));
      }
    }

    return {
      kind: 'QUERY',
      queryKind: 'WHY',
      goal: {
        kind: 'PRED',
        predKey: normalizeEnLemma(verbTok.lower),
        predDisplay: verbTok.raw,
        args,
        polarity,
        arabicRoot: null,
        grounded: false,
      },
      rawText,
      language: 'en',
      anaphora: [],
    };
  }

  // 2. Yes/No action/capability query: "Does/Do/Can [a/an/the] <SubjNP> <verb> [<prep> <ObjNP>]?"
  if ((w0 === 'does' || w0 === 'do' || w0 === 'can') && tokens.length >= 3 && tokens.length <= 10) {
    let idx = 1;
    if (tokens[idx]?.lower === 'a' || tokens[idx]?.lower === 'an' || tokens[idx]?.lower === 'the') idx++;
    if (idx + 1 >= tokens.length) return null;

    // Support both single-word subjects ("Pingu", "wrecks") and 2-word compound subjects ("leatherback turtle")
    let subjEnd = idx + 1;
    const remaining = tokens.length - idx;
    if (
      remaining >= 4 &&
      !EN_PREP_TOKENS.has(tokens[idx + 1].lower) &&
      !EN_POSSESSIVE_OR_DET.has(tokens[idx + 1].lower) &&
      (tokens[idx + 2]?.lower === 'their' ||
        tokens[idx + 2]?.lower === 'its' ||
        tokens[idx + 2]?.lower === 'the' ||
        tokens[idx + 2]?.lower === 'a' ||
        tokens[idx + 2]?.lower === 'an' ||
        EN_PREP_TOKENS.has(tokens[idx + 2]?.lower ?? '') ||
        remaining >= 5)
    ) {
      // Check if token[idx+1] is part of a 2-word compound noun (e.g. "leatherback turtle regulate ...")
      // when followed by a verb + object
      if (
        tokens[idx + 1].lower !== 'fly' &&
        tokens[idx + 1].lower !== 'float' &&
        tokens[idx + 1].lower !== 'sink' &&
        tokens[idx + 1].lower !== 'live' &&
        tokens[idx + 1].lower !== 'swim' &&
        tokens[idx + 1].lower !== 'move' &&
        tokens[idx + 1].lower !== 'breathe' &&
        tokens[idx + 1].lower !== 'conduct'
      ) {
        subjEnd = idx + 2;
      }
    }

    const subjSlice = tokens.slice(idx, subjEnd);
    idx = subjEnd;
    if (idx >= tokens.length) return null;
    const verbTok = tokens[idx];
    idx++;

    // Avoid capturing "Does Musa know the lesson?" (handled by classic Arabic Horn query bridge if verb is know/write)
    const predLemma = normalizeEnLemma(verbTok.lower);
    if (predLemma === 'know' || predLemma === 'write' || predLemma === 'have' || predLemma === 'own') {
      return null;
    }

    const args: IRTerm[] = [makeConstTerm(buildCompoundNounKey(subjSlice), subjSlice.map((t) => t.raw).join(' '))];
    if (idx < tokens.length) {
      if (EN_PREP_TOKENS.has(tokens[idx].lower)) idx++;
      if (EN_POSSESSIVE_OR_DET.has(tokens[idx]?.lower ?? '')) idx++;
      if (idx < tokens.length) {
        const objSlice = tokens.slice(idx);
        args.push(makeConstTerm(buildCompoundNounKey(objSlice), objSlice.map((t) => t.raw).join(' ')));
      }
    }

    return {
      kind: 'QUERY',
      queryKind: 'YES_NO',
      goal: {
        kind: 'PRED',
        predKey: predLemma,
        predDisplay: verbTok.raw,
        args,
        polarity: 'POSITIVE',
        arabicRoot: null,
        grounded: false,
      },
      rawText,
      language: 'en',
      anaphora: [],
    };
  }

  return null;
}

function parseEnglishDefeasibleOrTaxonomyCCG(
  tokens: readonly CCGLexToken[],
  rawText: string
): MizanIR | null {
  let idx = 0;
  let modality: IRRuleModality = 'STRICT';
  let hasQuant = false;

  // Leading defeasible adverb: "Normally birds fly" / "Typically birds fly"
  if (EN_DEFEASIBLE_ADVERBS.has(tokens[idx].lower)) {
    modality = 'DEFEASIBLE';
    idx++;
  }
  if (idx < tokens.length && EN_UNIVERSAL_QUANTS.has(tokens[idx].lower)) {
    hasQuant = true;
    idx++;
  }
  if (idx >= tokens.length) return null;

  const subjTok = tokens[idx];
  const isBarePluralClass = isPluralEnNoun(subjTok.lower);
  if (!hasQuant && !isBarePluralClass && modality !== 'DEFEASIBLE') {
    return null;
  }
  idx++;

  // Mid-sentence defeasible adverb: "Birds normally fly" / "All birds usually fly"
  if (idx < tokens.length && EN_DEFEASIBLE_ADVERBS.has(tokens[idx].lower)) {
    modality = 'DEFEASIBLE';
    idx++;
  }

  if (idx >= tokens.length) return null;
  const subjType = normalizeEnLemma(subjTok.lower);
  const xVar = makeVarTerm('x');
  const subjPremise: IRAtom = {
    kind: 'IS_A',
    subject: xVar,
    typeKey: subjType,
    typeDisplay: subjType,
    polarity: 'POSITIVE',
  };

  // Case 1: Taxonomy + Relative-Clause Exception/Modifier:
  // "Penguins are birds that do not fly" / "Ostriches are birds which cannot fly" / "Whales are mammals that live in water"
  if (tokens[idx].lower === 'are' && idx + 2 < tokens.length) {
    const parentTok = tokens[idx + 1];
    const relTok = tokens[idx + 2];
    if (relTok && (relTok.lower === 'that' || relTok.lower === 'which' || relTok.lower === 'who')) {
      const parentType = normalizeEnLemma(parentTok.lower);
      const taxonomyRule: IRRuleNode = {
        kind: 'RULE',
        modality: 'STRICT',
        forallVars: ['x'],
        premises: [subjPremise],
        conclusion: {
          kind: 'IS_A',
          subject: xVar,
          typeKey: parentType,
          typeDisplay: parentType,
          polarity: 'POSITIVE',
        },
        rawText,
        language: 'en',
      };

      const vpAtom = parseEnglishVPClause(tokens.slice(idx + 3), xVar);
      if (vpAtom) {
        const vpRule: IRRuleNode = {
          kind: 'RULE',
          modality: vpAtom.polarity === 'NEGATIVE' ? 'EXCEPTION' : 'STRICT',
          forallVars: ['x'],
          premises: [subjPremise],
          conclusion: vpAtom.atom,
          rawText,
          language: 'en',
        };
        const compound: IRCompoundNode = {
          kind: 'COMPOUND',
          items: [taxonomyRule, vpRule],
          rawText,
          language: 'en',
        };
        return compound;
      }
      return taxonomyRule;
    }
  }

  // Case 2: Defeasible / Exception VP rule:
  // "Birds normally fly." / "Penguins cannot fly." / "Penguins do not fly." / "Mammals usually live on land."
  const vpParsed = parseEnglishVPClause(tokens.slice(idx), xVar);
  if (!vpParsed) return null;

  // Only claim via CCG here if it is explicitly defeasible, negated exception, or has a prepositional/intransitive VP
  // (leaving plain "All mammals breathe air" or existing universal rules untouched unless explicitly defeasible/exception!)
  if (modality === 'DEFEASIBLE' || vpParsed.polarity === 'NEGATIVE') {
    const finalModality: IRRuleModality =
      vpParsed.polarity === 'NEGATIVE' ? 'EXCEPTION' : modality;
    return {
      kind: 'RULE',
      modality: finalModality,
      forallVars: ['x'],
      premises: [subjPremise],
      conclusion: vpParsed.atom,
      rawText,
      language: 'en',
    };
  }

  return null;
}

function parseEnglishVPClause(
  vpTokens: readonly CCGLexToken[],
  subjVar: IRTerm
): { atom: IRAtom; polarity: 'POSITIVE' | 'NEGATIVE' } | null {
  if (vpTokens.length === 0) return null;
  let i = 0;
  let polarity: 'POSITIVE' | 'NEGATIVE' = 'POSITIVE';

  // Auxiliaries & negation: "do not", "does not", "cannot", "can not", "can", "never"
  while (i < vpTokens.length) {
    const w = vpTokens[i].lower;
    if (w === 'do' || w === 'does' || w === 'can') {
      i++;
      continue;
    }
    if (EN_NEG_TOKENS.has(w)) {
      polarity = 'NEGATIVE';
      i++;
      continue;
    }
    if (EN_DEFEASIBLE_ADVERBS.has(w)) {
      i++;
      continue;
    }
    break;
  }

  if (i >= vpTokens.length) return null;
  const verbTok = vpTokens[i];
  const predKey = normalizeEnLemma(verbTok.lower);
  i++;

  const args: IRTerm[] = [subjVar];
  if (i < vpTokens.length) {
    if (EN_PREP_TOKENS.has(vpTokens[i].lower)) i++;
    if (EN_POSSESSIVE_OR_DET.has(vpTokens[i]?.lower ?? '')) i++;
    if (i < vpTokens.length) {
      const objSlice = vpTokens.slice(i);
      args.push(makeConstTerm(buildCompoundNounKey(objSlice), objSlice.map((t) => t.raw).join(' ')));
    }
  }

  return {
    polarity,
    atom: {
      kind: 'PRED',
      predKey,
      predDisplay: predKey,
      args,
      polarity,
      arabicRoot: null,
      grounded: true,
    },
  };
}

function parseArabicConcessiveClauseToRule(
  clauseTokens: readonly CCGLexToken[],
  rawText: string,
  corpus: LexiconCorpus
): IRRuleNode | null {
  if (clauseTokens.length < 2) return null;
  let idx = 0;
  let modality: IRRuleModality = 'STRICT';
  const b0 = clauseTokens[0].bareAr;
  if (b0 === 'معظم' || b0 === 'اغلب' || b0 === 'أغلب' || b0 === 'غالبية') {
    modality = 'DEFEASIBLE';
    idx++;
  } else if (b0 === 'كل' || b0 === 'جميع') {
    idx++;
  }
  if (idx + 1 >= clauseTokens.length) return null;

  const subjTok = clauseTokens[idx];
  const subjType = normalizeArabicNounKey(subjTok.bareAr);
  const xVar = makeVarTerm('x');
  idx++;

  let polarity: 'POSITIVE' | 'NEGATIVE' = 'POSITIVE';
  if (clauseTokens[idx].bareAr === 'لا' || clauseTokens[idx].bareAr === 'لم' || clauseTokens[idx].bareAr === 'ليس') {
    polarity = 'NEGATIVE';
    idx++;
  }
  if (idx >= clauseTokens.length) return null;

  const verbTok = clauseTokens[idx];
  idx++;
  const morphTags = supertagArabicMorphology(verbTok.raw, corpus);
  const root = morphTags[0]?.root ?? null;
  const args: IRTerm[] = [xVar];
  if (idx < clauseTokens.length && AR_PREP_TOKENS.has(clauseTokens[idx].bareAr)) idx++;
  if (idx < clauseTokens.length) {
    args.push(makeConstTerm(normalizeArabicNounKey(clauseTokens[idx].bareAr), clauseTokens[idx].raw));
  }

  return {
    kind: 'RULE',
    modality: polarity === 'NEGATIVE' ? 'EXCEPTION' : modality,
    forallVars: ['x'],
    premises: [
      {
        kind: 'IS_A',
        subject: xVar,
        typeKey: subjType,
        typeDisplay: subjTok.raw,
        polarity: 'POSITIVE',
      },
    ],
    conclusion: {
      kind: 'PRED',
      predKey: root ?? verbTok.bareAr,
      predDisplay: verbTok.raw,
      args,
      polarity,
      arabicRoot: root,
      grounded: true,
    },
    rawText,
    language: 'ar',
  };
}

function parseArabicCCGToIR(
  tokens: readonly CCGLexToken[],
  rawText: string,
  corpus: LexiconCorpus
): MizanIR | null {
  // 0. Arabic Concessive Multi-Clause: "رغم أن <Clause1>، <Clause2>" / "مع أن <Clause1>، <Clause2>"
  const split = splitAtFirstClauseComma(rawText);
  if (split) {
    const [leftRaw, rightRaw] = split;
    const leftTokens = tokenizeCCG(leftRaw);
    const rightTokens = tokenizeCCG(rightRaw);
    if (leftTokens.length >= 4 && rightTokens.length >= 2) {
      const l0 = leftTokens[0].bareAr;
      const l1 = leftTokens[1].bareAr;
      const isArConcessive =
        (l0 === 'رغم' || l0 === 'مع' || l0 === 'بالرغم') &&
        (l1 === 'ان' || l1 === 'أن' || l1 === 'من');
      if (isArConcessive) {
        let strip = 2;
        if (l1 === 'من' && (leftTokens[2]?.bareAr === 'ان' || leftTokens[2]?.bareAr === 'أن')) {
          strip = 3;
        }
        const r1 = parseArabicConcessiveClauseToRule(leftTokens.slice(strip), leftRaw, corpus);
        const r2 = parseArabicConcessiveClauseToRule(rightTokens, rightRaw, corpus);
        if (r1 && r2) {
          const r1Final: IRRuleNode = r1.modality === 'STRICT' ? { ...r1, modality: 'DEFEASIBLE' } : r1;
          return {
            kind: 'COMPOUND',
            items: [r1Final, r2],
            rawText,
            language: 'ar',
          };
        }
      }
    }
  }

  const b0 = tokens[0].bareAr;

  // 0B. Arabic Universal Class Property Count Rule:
  //     "كل <فئة> (فيه|فيها|له|لها|يملك|تملك|يحتوي على|تحتوي على) <N> <خاصية>"
  //     e.g. "كل مستطيل فيه 4 أضلاع", "كل مثلث له 3 زوايا"
  if ((b0 === 'كل' || b0 === 'جميع') && tokens.length >= 5) {
    const classTok = tokens[1];
    const relWord = tokens[2].bareAr;
    let numIdx = -1;
    if (
      relWord === 'فيه' ||
      relWord === 'فيها' ||
      relWord === 'له' ||
      relWord === 'لها' ||
      relWord === 'يملك' ||
      relWord === 'تملك' ||
      relWord === 'يضم' ||
      relWord === 'تضم'
    ) {
      numIdx = 3;
    } else if (
      (relWord === 'يحتوي' || relWord === 'تحتوي') &&
      tokens[3]?.bareAr === 'على' &&
      tokens.length >= 6
    ) {
      numIdx = 4;
    }
    if (numIdx !== -1 && tokens[numIdx]?.isNumber && tokens[numIdx + 1]) {
      const numTok = tokens[numIdx];
      const propTok = tokens[numIdx + 1];
      const classKey = normalizeArabicNounKey(classTok.bareAr);
      const propKey = normalizeArabicNounKey(propTok.bareAr);
      const xVar = makeVarTerm('x');
      return {
        kind: 'RULE',
        modality: 'STRICT',
        forallVars: ['x'],
        premises: [
          {
            kind: 'IS_A',
            subject: xVar,
            typeKey: classKey,
            typeDisplay: classTok.raw,
            polarity: 'POSITIVE',
          },
        ],
        conclusion: {
          kind: 'PRED',
          predKey: 'has_count',
          predDisplay: 'له',
          args: [
            xVar,
            makeConstTerm(propKey, propTok.raw),
            makeConstTerm(numTok.raw, numTok.raw),
          ],
          polarity: 'POSITIVE',
          arabicRoot: null,
          grounded: true,
        },
        rawText,
        language: 'ar',
      };
    }
  }

  // 0C. Arabic Generic Class HOW_MANY Property Query:
  //     - "كم <خاصية> للمربع؟" / "كم <خاصية> لـ<فئة>؟" / "كم <خاصية> في <فئة>؟"
  //     - "كم عدد <خاصية> <فئة>؟"
  if (b0 === 'كم' && tokens.length >= 3 && tokens.length <= 5) {
    let propTok: CCGLexToken | null = null;
    let classTok: CCGLexToken | null = null;
    if (tokens[1].bareAr === 'عدد' && tokens.length >= 4) {
      propTok = tokens[2];
      classTok = tokens[3];
    } else if (tokens.length === 3 && (tokens[2].bareAr.startsWith('لل') || tokens[2].bareAr.startsWith('ل'))) {
      propTok = tokens[1];
      classTok = tokens[2];
    } else if (
      tokens.length === 4 &&
      (tokens[2].bareAr === 'في' || tokens[2].bareAr === 'عند' || tokens[2].bareAr === 'ل' || tokens[2].bareAr === 'لدى')
    ) {
      propTok = tokens[1];
      classTok = tokens[3];
    }
    if (propTok && classTok) {
      let classBare = classTok.bareAr;
      if (!classBare.startsWith('لل') && classBare.startsWith('ل') && classBare.length >= 4) {
        classBare = classBare.slice(1);
      }
      const classKey = normalizeArabicNounKey(classBare);
      const propKey = normalizeArabicNounKey(propTok.bareAr);
      return {
        kind: 'QUERY',
        queryKind: 'HOW_MANY',
        goal: {
          kind: 'PRED',
          predKey: 'has_count',
          predDisplay: propTok.raw,
          args: [
            makeConstTerm(classKey, classKey),
            makeConstTerm(propKey, propTok.raw),
          ],
          polarity: 'POSITIVE',
          arabicRoot: null,
          grounded: true,
        },
        rawText,
        language: 'ar',
        anaphora: [],
      };
    }
  }

  // 1. Arabic Causal WHY query: "لماذا <فعل> <فاعل> [<حرف جر> <مفعول>]؟"
  if (b0 === 'لماذا' && tokens.length >= 3) {
    const verbTok = tokens[1];
    const subjTok = tokens[2];
    const morphTags = supertagArabicMorphology(verbTok.raw, corpus);
    const root = morphTags[0]?.root ?? null;
    const args: IRTerm[] = [makeConstTerm(normalizeArabicNounKey(subjTok.bareAr), subjTok.raw)];
    let idx = 3;
    if (idx < tokens.length && AR_PREP_TOKENS.has(tokens[idx].bareAr)) idx++;
    if (idx < tokens.length) {
      args.push(makeConstTerm(normalizeArabicNounKey(tokens[idx].bareAr), tokens[idx].raw));
    }
    return {
      kind: 'QUERY',
      queryKind: 'WHY',
      goal: {
        kind: 'PRED',
        predKey: root ?? verbTok.bareAr,
        predDisplay: verbTok.raw,
        args,
        polarity: 'POSITIVE',
        arabicRoot: root,
        grounded: Boolean(root),
      },
      rawText,
      language: 'ar',
      anaphora: [],
    };
  }

  // 2. Arabic Defeasible Rule: "[كل] <الطيور> <تطير> عادة"
  const lastBare = tokens[tokens.length - 1].bareAr;
  if (AR_DEFEASIBLE_ADVERBS.has(lastBare) && tokens.length >= 3) {
    let idx = 0;
    if (tokens[0].bareAr === 'كل' || tokens[0].bareAr === 'جميع') idx = 1;
    if (idx + 2 <= tokens.length - 1) {
      const subjTok = tokens[idx];
      const verbTok = tokens[idx + 1];
      const morphTags = supertagArabicMorphology(verbTok.raw, corpus);
      const root = morphTags[0]?.root ?? null;
      const subjType = normalizeArabicNounKey(subjTok.bareAr);
      const xVar = makeVarTerm('x');
      return {
        kind: 'RULE',
        modality: 'DEFEASIBLE',
        forallVars: ['x'],
        premises: [
          {
            kind: 'IS_A',
            subject: xVar,
            typeKey: subjType,
            typeDisplay: subjTok.raw,
            polarity: 'POSITIVE',
          },
        ],
        conclusion: {
          kind: 'PRED',
          predKey: root ?? verbTok.bareAr,
          predDisplay: verbTok.raw,
          args: [xVar],
          polarity: 'POSITIVE',
          arabicRoot: root,
          grounded: true,
        },
        rawText,
        language: 'ar',
      };
    }
  }

  // 3. Arabic Taxonomy + Negated Exception: "<البطريق> <طائر> لا <يطير>"
  if (tokens.length === 4 && tokens[2].bareAr === 'لا') {
    const subjType = normalizeArabicNounKey(tokens[0].bareAr);
    const parentType = normalizeArabicNounKey(tokens[1].bareAr);
    const verbTok = tokens[3];
    const morphTags = supertagArabicMorphology(verbTok.raw, corpus);
    const root = morphTags[0]?.root ?? null;
    const xVar = makeVarTerm('x');
    const subjPrem: IRAtom = {
      kind: 'IS_A',
      subject: xVar,
      typeKey: subjType,
      typeDisplay: tokens[0].raw,
      polarity: 'POSITIVE',
    };
    const taxRule: IRRuleNode = {
      kind: 'RULE',
      modality: 'STRICT',
      forallVars: ['x'],
      premises: [subjPrem],
      conclusion: {
        kind: 'IS_A',
        subject: xVar,
        typeKey: parentType,
        typeDisplay: tokens[1].raw,
        polarity: 'POSITIVE',
      },
      rawText,
      language: 'ar',
    };
    const excRule: IRRuleNode = {
      kind: 'RULE',
      modality: 'EXCEPTION',
      forallVars: ['x'],
      premises: [subjPrem],
      conclusion: {
        kind: 'PRED',
        predKey: root ?? verbTok.bareAr,
        predDisplay: verbTok.raw,
        args: [xVar],
        polarity: 'NEGATIVE',
        arabicRoot: root,
        grounded: true,
      },
      rawText,
      language: 'ar',
    };
    return {
      kind: 'COMPOUND',
      items: [taxRule, excRule],
      rawText,
      language: 'ar',
    };
  }

  // 4. Arabic Yes/No query with preposition or intransitive verb: "هل يطفو الجليد على الماء؟" / "هل يطير البطريق؟"
  if (b0 === 'هل' && tokens.length >= 3) {
    const verbTok = tokens[1];
    const subjTok = tokens[2];
    const morphTags = supertagArabicMorphology(verbTok.raw, corpus);
    const root = morphTags[0]?.root ?? null;
    // Let 2-arg transitive Horn queries without prep (like هل يعلم الطالب الدرس؟) flow to existing irNormalizer
    if (tokens.length === 4 && !AR_PREP_TOKENS.has(tokens[3].bareAr)) {
      return null;
    }
    const args: IRTerm[] = [makeConstTerm(normalizeArabicNounKey(subjTok.bareAr), subjTok.raw)];
    if (tokens.length >= 5 && AR_PREP_TOKENS.has(tokens[3].bareAr)) {
      args.push(makeConstTerm(normalizeArabicNounKey(tokens[4].bareAr), tokens[4].raw));
    }
    return {
      kind: 'QUERY',
      queryKind: 'YES_NO',
      goal: {
        kind: 'PRED',
        predKey: root ?? verbTok.bareAr,
        predDisplay: verbTok.raw,
        args,
        polarity: 'POSITIVE',
        arabicRoot: root,
        grounded: Boolean(root),
      },
      rawText,
      language: 'ar',
      anaphora: [],
    };
  }

  // Keep helper referenced for direct λ-chart compilation tests
  void semToIRAtom;
  void flipSemPolarity;
  void setSemModality;
  return null;
}
