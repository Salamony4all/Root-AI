/**
 * ============================================================================
 * COMBINATORIAL NATURAL-LANGUAGE RULE, RELATION & QUERY COMPILER (ZERO REGEX)
 * ============================================================================
 *
 * Implements the "Finite Alphabet → Infinite Knowledge" writing layer:
 * compiles finite English & Arabic grammatical structures into canonical
 * `MizanIR` rules, relational facts, algebraic entity-attribute formula laws,
 * and queries executed by `EgglogKernel` + `defeasibleSolver.ts` + `unifiedSpine.ts`:
 *
 *   1. Multi-variable conjunctive & disjunctive relational Horn rules (EN & AR):
 *      - "If x is a parent of y and y is a parent of z, then x is a grandparent of z"
 *      - "If x is a parent of y or x is a sibling of y, then x is a relative of y"
 *      - "إذا كان س والد ص و ص والد ع فإن س جد ع"
 *      - "إذا كان س والد ص أو س أخ ص فإن س قريب ص"
 *   2. Algebraic Entity-Attribute Formula Laws & Queries (EN & AR):
 *      - "If a rectangle has width w and height h, its area is w * h"
 *      - "إذا كان لمستطيل عرض س وارتفاع ص فإن مساحته س * ص"
 *      - "Box1 has width 6 and height 4" / "What is the area of Box1?"
 *   3. Multi-condition conjunctive & theory-predicate rules (EN & AR):
 *      - "If a number is even and greater than 10, it is special"
 *      - "Every even number greater than 10 is special"
 *      - "كل عدد أولي أكبر من 2 هو فردي"
 *      - "إذا كان العدد زوجيا وأكبر من 10 فإنه مميز"
 *   4. Bound-variable numeric-attribute threshold conditionals & facts (EN & AR):
 *      - "If a substance has density less than 1, it floats on water"
 *      - "إذا كانت كثافة جسم أصغر من 1 فإنه يطفو على الماء"
 *      - "الخشب كثافته 0.7" / "كثافة الخشب تساوي 0.7" / "Pine has density 0.5"
 *   5. Standalone defeasible default rules (EN & AR):
 *      - "Most birds fly" / "Typically birds fly" / "معظم الطيور تطير"
 *   6. Relational 2-place facts & queries + observational prepositional action facts + attribute queries:
 *      - "Ali is a parent of Omar" / "Is Ali a grandparent of Zaid?"
 *      - "Oak floats on water" / "Iron does not float on water"
 *      - "هل 19 فردي؟" / "هل يطفو الخشب على الماء؟" / "هل علي جد زيد؟"
 *
 * Strictly zero regexes. Pure character-class & token-algebra parsing.
 */

import {
  ComparatorOp,
  IRAtom,
  IRAttrConstraint,
  IRAttrFactNode,
  IRAttrQueryNode,
  IRCompoundNode,
  IRFactNode,
  IRFormulaLawNode,
  IRLanguage,
  IRQueryNode,
  IRRuleNode,
  IRTerm,
  MizanIR,
  isNumericToken,
} from './canonicalIR';
import { normalizeArabicNounKey, normalizeEnLemma } from './ccgSemanticParser';
import { stripDiacritics } from './lexicon';

interface RuleTok {
  readonly raw: string;
  readonly lower: string;
  readonly bareAr: string;
  readonly isNum: boolean;
  readonly isPunct: boolean;
  readonly isMathOp: boolean;
}

const ARTICLES = new Set(['a', 'an', 'the']);
const COPULAS = new Set(['is', 'are', 'was', 'were']);
const PREPOSITIONS = new Set(['on', 'in', 'into', 'over', 'through', 'at', 'to', 'with', 'from', 'under', 'above', 'below']);
const OBSERVATIONAL_PREPOSITIONS = new Set(['on', 'in', 'into', 'over', 'through', 'at', 'under', 'above', 'below']);
const EXCLUDED_SITUATION_VERBS = new Set([
  'be', 'is', 'are', 'was', 'were', 'has', 'have', 'had',
  'go', 'goes', 'went', 'move', 'moves', 'moved', 'walk', 'walks', 'walked',
  'travel', 'travels', 'traveled', 'journey', 'journeyed', 'return', 'returns', 'returned',
  'enter', 'enters', 'entered', 'leave', 'leaves', 'left', 'live', 'lives', 'lived',
  'sit', 'sits', 'sat', 'stand', 'stands', 'stood', 'stay', 'stays', 'stayed',
  'arrive', 'arrives', 'arrived', 'put', 'puts', 'place', 'places', 'placed',
  'drop', 'drops', 'dropped', 'give', 'gives', 'gave', 'take', 'takes', 'took',
  'pick', 'picks', 'picked', 'grab', 'grabs', 'grabbed', 'carry', 'carries', 'carried',
  'look', 'looks', 'looked', 'see', 'sees', 'saw', 'know', 'knows', 'believe', 'believes',
  'think', 'thinks', 'want', 'wants', 'seek', 'seeks', 'find', 'finds', 'found',
]);
const EN_SINGLE_VARS = new Set(['x', 'y', 'z', 'u', 'v', 'w', 'a', 'b', 'c', 'n', 'm', 'k', 'r', 'h', 'l', 't', 'd', 'p', 'q', 's', 'f', 'g']);
const AR_SINGLE_VARS = new Set(['س', 'ص', 'ع', 'ل', 'م', 'ن', 'ك', 'أ', 'ب', 'ج', 'ط', 'ق', 'ز', 'ح', 'ر']);
const EN_DEFEASIBLE_QUANTIFIERS = new Set(['most', 'usually', 'typically', 'normally', 'generally']);
const AR_DEFEASIBLE_QUANTIFIERS = new Set(['معظم', 'أغلب', 'اغلب', 'غالبية', 'غالبيه', 'عادة', 'عاده']);
const EN_UNIVERSAL_QUANTIFIERS = new Set(['every', 'all', 'each', 'any']);
const AR_COPULA_WORDS = new Set(['هو', 'هي', 'يكون', 'تكون', 'يعد', 'تعد', 'يعتبر', 'تعتبر']);
const AR_EQUALS_WORDS = new Set(['تساوي', 'يساوي', 'تبلغ', 'يبلغ', 'هي', 'هو', '=']);
const NON_ENTITY_SUBJECTS = new Set([
  'if', 'when', 'whenever', 'all', 'every', 'each', 'any', 'most', 'some', 'no',
  'none', 'usually', 'typically', 'normally', 'generally', 'it', 'they', 'he', 'she',
  'there', 'here', 'this', 'that', 'these', 'those', 'what', 'who', 'where', 'why', 'how',
]);

const KNOWN_NUMERIC_ATTRS = new Set([
  'density',
  'temperature',
  'temp',
  'mass',
  'weight',
  'speed',
  'velocity',
  'pressure',
  'height',
  'length',
  'width',
  'depth',
  'volume',
  'area',
  'perimeter',
  'radius',
  'diameter',
  'base',
  'side',
  'force',
  'acceleration',
  'distance',
  'time',
  'power',
  'work',
  'momentum',
  'age',
  'score',
  'price',
  'cost',
  'energy',
  'voltage',
  'current',
  'resistance',
  'frequency',
  'boiling_point',
  'melting_point',
  'atomic_number',
  'population',
  'elevation',
]);

const AR_ATTR_TO_EN: Readonly<Record<string, string>> = {
  كثافة: 'density',
  كثافه: 'density',
  كتلة: 'mass',
  كتله: 'mass',
  سرعة: 'speed',
  سرعه: 'speed',
  حرارة: 'temperature',
  حراره: 'temperature',
  ضغط: 'pressure',
  وزن: 'weight',
  طول: 'length',
  عرض: 'width',
  ارتفاع: 'height',
  عمق: 'depth',
  مساحة: 'area',
  مساحه: 'area',
  حجم: 'volume',
  محيط: 'perimeter',
  قوة: 'force',
  قوه: 'force',
  تسارع: 'acceleration',
  مسافة: 'distance',
  مسافه: 'distance',
  زمن: 'time',
  وقت: 'time',
  قدرة: 'power',
  قدره: 'power',
  طاقة: 'energy',
  طاقه: 'energy',
  عمر: 'age',
  سعر: 'price',
  تكلفة: 'cost',
  تكلفه: 'cost',
  قاعدة: 'base',
  قاعده: 'base',
  ضلع: 'side',
  قطر: 'diameter',
  نصف_قطر: 'radius',
  جهد: 'voltage',
  تيار: 'current',
  مقاومة: 'resistance',
  مقاومه: 'resistance',
  تردد: 'frequency',
  سكان: 'population',
  علو: 'elevation',
  انصهار: 'melting_point',
  غليان: 'boiling_point',
  عدد_ذري: 'atomic_number',
};

function isAsciiDigit(c: number): boolean {
  return c >= 48 && c <= 57;
}

function isLetterOrAr(c: number): boolean {
  if (c === 0x060c || c === 0x061b || c === 0x061f) return false;
  return (
    (c >= 65 && c <= 90) ||
    (c >= 97 && c <= 122) ||
    (c >= 0x0600 && c <= 0x06ff) ||
    c === 95
  );
}

function normalizeArBare(raw: string): string {
  const s = stripDiacritics(raw).trim();
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === 'أ' || ch === 'إ' || ch === 'آ' || ch === 'ٱ') out += 'ا';
    else if (ch === 'ة') out += 'ه';
    else if (ch === 'ى') out += 'ي';
    else out += ch;
  }
  return out;
}

/**
 * Pure algebraic attribute-name resolver for English & Arabic tokens.
 * Handles definite prefix (`ال`) and Arabic possessive suffixes (`ه` / `ها`, including
 * feminine construct `ت` → `ه` such as `كثافته` → `كثافة` → `density`, `مساحته` → `area`).
 */
function resolveNumericAttr(
  tok: RuleTok
): { attr: string; display: string; hadPossessive: boolean } | null {
  if (KNOWN_NUMERIC_ATTRS.has(tok.lower)) {
    return { attr: tok.lower, display: tok.raw, hadPossessive: false };
  }

  let b = tok.bareAr;
  if (AR_ATTR_TO_EN[b]) {
    return { attr: AR_ATTR_TO_EN[b], display: tok.raw, hadPossessive: false };
  }
  if (b.startsWith('ال') && b.length > 3) {
    const noAl = b.slice(2);
    if (AR_ATTR_TO_EN[noAl]) {
      return { attr: AR_ATTR_TO_EN[noAl], display: tok.raw, hadPossessive: false };
    }
    b = noAl;
  }

  // Strip Arabic attached conjunction 'و' (e.g. 'وارتفاعه')
  if (b.startsWith('و') && b.length > 3) {
    const noW = b.slice(1);
    if (AR_ATTR_TO_EN[noW]) {
      return { attr: AR_ATTR_TO_EN[noW], display: tok.raw.slice(1), hadPossessive: false };
    }
    b = noW;
  }

  // Check Arabic possessive suffixes `ها` and `ه`
  const tryPossessiveStem = (stem: string): string | null => {
    if (AR_ATTR_TO_EN[stem]) return AR_ATTR_TO_EN[stem];
    if (stem.endsWith('ت') && stem.length >= 3) {
      const fem = `${stem.slice(0, -1)}ه`;
      if (AR_ATTR_TO_EN[fem]) return AR_ATTR_TO_EN[fem];
    }
    return null;
  };

  if (b.endsWith('ها') && b.length >= 4) {
    const hit = tryPossessiveStem(b.slice(0, -2));
    if (hit) return { attr: hit, display: tok.raw, hadPossessive: true };
  }
  if (b.endsWith('ه') && b.length >= 3) {
    const hit = tryPossessiveStem(b.slice(0, -1));
    if (hit) return { attr: hit, display: tok.raw, hadPossessive: true };
  }

  return null;
}

function tokenizeRuleInput(raw: string): RuleTok[] {
  const out: RuleTok[] = [];
  let i = 0;
  const n = raw.length;

  while (i < n) {
    const ch = raw[i];
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') {
      i++;
      continue;
    }

    if ((ch === '>' || ch === '<') && raw[i + 1] === '=') {
      const s = raw.slice(i, i + 2);
      out.push({ raw: s, lower: s, bareAr: s, isNum: false, isPunct: false, isMathOp: false });
      i += 2;
      continue;
    }
    if (ch === '>' || ch === '<' || ch === '≥' || ch === '≤' || ch === '=') {
      out.push({ raw: ch, lower: ch, bareAr: ch, isNum: false, isPunct: false, isMathOp: false });
      i++;
      continue;
    }
    if (ch === ',' || ch === '،' || ch === '?' || ch === '؟' || ch === '.' || ch === ';' || ch === '؛') {
      out.push({ raw: ch, lower: ch, bareAr: ch, isNum: false, isPunct: true, isMathOp: false });
      i++;
      continue;
    }

    const code = ch.charCodeAt(0);
    const prevTok = out[out.length - 1];
    const allowUnaryMinus =
      !prevTok ||
      prevTok.isPunct ||
      prevTok.isMathOp ||
      prevTok.raw === '>' ||
      prevTok.raw === '<' ||
      prevTok.raw === '>=' ||
      prevTok.raw === '<=' ||
      prevTok.raw === '=' ||
      (!prevTok.isNum && prevTok.raw.length > 1);

    if (
      isAsciiDigit(code) ||
      (ch === '-' && allowUnaryMinus && i + 1 < n && isAsciiDigit(raw.charCodeAt(i + 1))) ||
      (ch === '.' && i + 1 < n && isAsciiDigit(raw.charCodeAt(i + 1)))
    ) {
      const start = i;
      if (ch === '-') i++;
      let seenDot = false;
      while (i < n) {
        const c = raw.charCodeAt(i);
        if (isAsciiDigit(c)) i++;
        else if (raw[i] === '.' && !seenDot && i + 1 < n && isAsciiDigit(raw.charCodeAt(i + 1))) {
          seenDot = true;
          i++;
        } else {
          break;
        }
      }
      const s = raw.slice(start, i);
      out.push({ raw: s, lower: s, bareAr: s, isNum: true, isPunct: false, isMathOp: false });
      continue;
    }

    if (
      ch === '+' ||
      ch === '-' ||
      ch === '*' ||
      ch === '/' ||
      ch === '^' ||
      ch === '(' ||
      ch === ')' ||
      ch === '×' ||
      ch === '÷'
    ) {
      const normOp = ch === '×' ? '*' : ch === '÷' ? '/' : ch;
      out.push({ raw: normOp, lower: normOp, bareAr: normOp, isNum: false, isPunct: false, isMathOp: true });
      i++;
      continue;
    }

    if (isLetterOrAr(code)) {
      const start = i;
      while (i < n) {
        const c = raw.charCodeAt(i);
        if (isLetterOrAr(c) || isAsciiDigit(c) || (raw[i] === '-' && i + 1 < n && isLetterOrAr(raw.charCodeAt(i + 1)))) {
          i++;
        } else {
          break;
        }
      }
      const s = raw.slice(start, i);
      out.push({
        raw: s,
        lower: s.toLowerCase(),
        bareAr: normalizeArBare(s),
        isNum: false,
        isPunct: false,
        isMathOp: false,
      });
      continue;
    }

    i++;
  }

  return out;
}

function makeConst(raw: string, normalizeNoun = true): IRTerm {
  const clean = raw.trim();
  const isNum = isNumericToken(clean);
  if (isNum) {
    const num = Number(clean);
    return {
      kind: 'CONST',
      key: String(num),
      display: clean,
      ...(Number.isFinite(num) ? { numericValue: num } : {}),
    };
  }
  const firstCode = clean.charCodeAt(0);
  const isAr = firstCode >= 0x0600 && firstCode <= 0x06ff;
  const key = normalizeNoun
    ? isAr
      ? normalizeArabicNounKey(clean)
      : normalizeEnLemma(clean)
    : clean.toLowerCase();
  return { kind: 'CONST', key, display: clean };
}

function parseCompAt(
  toks: readonly RuleTok[],
  idx: number
): { op: ComparatorOp; rhs: number; rhsRaw: string; nextIdx: number } | null {
  if (idx >= toks.length) return null;
  const w0 = toks[idx].lower;
  const b0 = toks[idx].bareAr;
  const w1 = idx + 1 < toks.length ? toks[idx + 1].lower : '';
  const b1 = idx + 1 < toks.length ? toks[idx + 1].bareAr : '';
  const t1 = idx + 1 < toks.length ? toks[idx + 1] : null;
  const t2 = idx + 2 < toks.length ? toks[idx + 2] : null;

  if (t1 && t1.isNum) {
    if (w0 === '>') return { op: 'gt', rhs: Number(t1.raw), rhsRaw: t1.raw, nextIdx: idx + 2 };
    if (w0 === '<') return { op: 'lt', rhs: Number(t1.raw), rhsRaw: t1.raw, nextIdx: idx + 2 };
    if (w0 === '>=' || w0 === '≥') return { op: 'gte', rhs: Number(t1.raw), rhsRaw: t1.raw, nextIdx: idx + 2 };
    if (w0 === '<=' || w0 === '≤') return { op: 'lte', rhs: Number(t1.raw), rhsRaw: t1.raw, nextIdx: idx + 2 };
    if (w0 === '=') return { op: 'eq', rhs: Number(t1.raw), rhsRaw: t1.raw, nextIdx: idx + 2 };
    if (w0 === 'above' || w0 === 'over' || w0 === 'exceeding') {
      return { op: 'gt', rhs: Number(t1.raw), rhsRaw: t1.raw, nextIdx: idx + 2 };
    }
    if (w0 === 'below' || w0 === 'under') {
      return { op: 'lt', rhs: Number(t1.raw), rhsRaw: t1.raw, nextIdx: idx + 2 };
    }
  }

  if (t2 && t2.isNum) {
    if ((w0 === 'greater' || w0 === 'more' || w0 === 'larger' || w0 === 'bigger' || w0 === 'higher') && w1 === 'than') {
      return { op: 'gt', rhs: Number(t2.raw), rhsRaw: t2.raw, nextIdx: idx + 3 };
    }
    if ((w0 === 'less' || w0 === 'smaller' || w0 === 'fewer' || w0 === 'lower') && w1 === 'than') {
      return { op: 'lt', rhs: Number(t2.raw), rhsRaw: t2.raw, nextIdx: idx + 3 };
    }
    if (w0 === 'at' && w1 === 'least') {
      return { op: 'gte', rhs: Number(t2.raw), rhsRaw: t2.raw, nextIdx: idx + 3 };
    }
    if (w0 === 'at' && w1 === 'most') {
      return { op: 'lte', rhs: Number(t2.raw), rhsRaw: t2.raw, nextIdx: idx + 3 };
    }
    if (w0 === 'equal' && w1 === 'to') {
      return { op: 'eq', rhs: Number(t2.raw), rhsRaw: t2.raw, nextIdx: idx + 3 };
    }
    if ((b0 === 'اكبر' || b0 === 'اعلي' || b0 === 'ازيد') && b1 === 'من') {
      return { op: 'gt', rhs: Number(t2.raw), rhsRaw: t2.raw, nextIdx: idx + 3 };
    }
    if ((b0 === 'اصغر' || b0 === 'اقل') && b1 === 'من') {
      return { op: 'lt', rhs: Number(t2.raw), rhsRaw: t2.raw, nextIdx: idx + 3 };
    }
  }

  return null;
}

function splitConditionalClauses(
  toks: readonly RuleTok[]
): { ant: RuleTok[]; cons: RuleTok[]; isAr: boolean } | null {
  if (toks.length < 5) return null;
  const firstL = toks[0].lower;
  const firstAr = toks[0].bareAr;

  const isEnIf = firstL === 'if' || firstL === 'when' || firstL === 'whenever';
  const isArIf = firstAr === 'اذا' || firstAr === 'لو';
  if (!isEnIf && !isArIf) return null;

  let start = 1;
  if (isArIf && toks[1] && (toks[1].bareAr === 'كان' || toks[1].bareAr === 'كانت')) {
    start = 2;
  }

  let splitIdx = -1;
  let consStart = -1;
  for (let i = start; i < toks.length; i++) {
    const l = toks[i].lower;
    const b = toks[i].bareAr;
    if (l === 'then') {
      splitIdx = i;
      consStart = i + 1;
      break;
    }
    if (b === 'فان' || b === 'فانه' || b === 'فانها' || b === 'فإن' || b === 'فإنه' || b === 'فإنها') {
      splitIdx = i;
      consStart = i + 1;
      break;
    }
    if (toks[i].raw === ',' || toks[i].raw === '،') {
      splitIdx = i;
      consStart = i + 1;
      if (toks[consStart]?.lower === 'then') consStart++;
      break;
    }
  }

  if (splitIdx <= start || consStart >= toks.length) return null;
  const ant = toks.slice(start, splitIdx).filter((t) => !t.isPunct);
  const cons = toks.slice(consStart).filter((t) => !t.isPunct);
  if (ant.length === 0 || cons.length === 0) return null;
  return { ant, cons, isAr: isArIf };
}

function isRuleVariableTok(tok: RuleTok, isAr: boolean): boolean {
  if (tok.isMathOp || tok.isPunct || tok.isNum) return false;
  if (isAr) {
    return tok.raw.length === 1 && AR_SINGLE_VARS.has(tok.raw);
  }
  return tok.raw.length === 1 && EN_SINGLE_VARS.has(tok.lower);
}

/**
 * Parses a single 2-place relational clause into a `PRED(relKey, [arg1, arg2])` atom:
 *   - EN: `x is a parent of y` / `x is parent of y` / `x loves y`
 *   - AR: `س والد ص` / `س يحب ص`
 */
function parseBinaryRelationalClause(
  toks: readonly RuleTok[],
  isAr: boolean,
  varsOut: Set<string>,
  requireVars: boolean
): IRAtom | null {
  if (toks.length < 3) return null;

  const toTerm = (t: RuleTok): IRTerm => {
    if (isRuleVariableTok(t, isAr)) {
      const vName = `?${isAr ? t.raw : t.lower}`;
      varsOut.add(vName);
      return { kind: 'VAR', name: vName };
    }
    return makeConst(t.raw, false);
  };

  if (!isAr) {
    if (toks.length >= 5 && COPULAS.has(toks[1].lower)) {
      let idx = 2;
      let polarity: 'POSITIVE' | 'NEGATIVE' = 'POSITIVE';
      if (toks[idx]?.lower === 'not') {
        polarity = 'NEGATIVE';
        idx++;
      }
      if (ARTICLES.has(toks[idx]?.lower ?? '')) idx++;
      if (idx + 2 === toks.length - 1 && toks[idx + 1].lower === 'of') {
        const subj = toks[0];
        const rel = toks[idx];
        const obj = toks[idx + 2];
        if (requireVars && (!isRuleVariableTok(subj, false) || !isRuleVariableTok(obj, false))) {
          return null;
        }
        const relKey = normalizeEnLemma(rel.lower);
        return {
          kind: 'PRED',
          predKey: relKey,
          predDisplay: rel.raw,
          args: [toTerm(subj), toTerm(obj)],
          polarity,
          arabicRoot: null,
          grounded: true,
        };
      }
    }

    if (requireVars && toks.length === 3 && isRuleVariableTok(toks[0], false) && isRuleVariableTok(toks[2], false)) {
      const verb = toks[1];
      if (!COPULAS.has(verb.lower) && verb.lower !== 'and' && verb.lower !== 'or' && !verb.isMathOp) {
        const relKey = normalizeEnLemma(verb.lower);
        return {
          kind: 'PRED',
          predKey: relKey,
          predDisplay: verb.raw,
          args: [toTerm(toks[0]), toTerm(toks[2])],
          polarity: 'POSITIVE',
          arabicRoot: null,
          grounded: true,
        };
      }
    }
    return null;
  }

  if (toks.length === 3) {
    const subj = toks[0];
    const rel = toks[1];
    const obj = toks[2];
    if (requireVars && (!isRuleVariableTok(subj, true) || !isRuleVariableTok(obj, true))) {
      return null;
    }
    const relKey = normalizeArabicNounKey(rel.raw);
    return {
      kind: 'PRED',
      predKey: relKey,
      predDisplay: rel.raw,
      args: [toTerm(subj), toTerm(obj)],
      polarity: 'POSITIVE',
      arabicRoot: null,
      grounded: true,
    };
  }

  return null;
}

/**
 * 1. Multi-Variable Relational Horn Rules (Conjunctive AND Disjunctive `A ∨ B ⇒ C`):
 *    - "If x is a parent of y and y is a parent of z, then x is a grandparent of z"
 *    - "If x is a parent of y or x is a sibling of y, then x is a relative of y"
 *    - "إذا كان س والد ص و ص والد ع فإن س جد ع"
 *    - "إذا كان س والد ص أو س أخ ص فإن س قريب ص"
 */
function parseMultiVarRelationalRule(
  toks: readonly RuleTok[],
  rawText: string,
  language: IRLanguage
): IRRuleNode | IRCompoundNode | null {
  const split = splitConditionalClauses(toks);
  if (!split) return null;

  // Split antecedent on disjunction (`or` / `أو` / `او`) first
  const disjunctBranches: RuleTok[][] = [];
  let curBranch: RuleTok[] = [];
  for (const t of split.ant) {
    if ((!split.isAr && t.lower === 'or') || (split.isAr && t.bareAr === 'او')) {
      if (curBranch.length > 0) disjunctBranches.push(curBranch);
      curBranch = [];
    } else {
      curBranch.push(t);
    }
  }
  if (curBranch.length > 0) disjunctBranches.push(curBranch);
  if (disjunctBranches.length === 0 || disjunctBranches.length > 4) return null;

  const compiledRules: IRRuleNode[] = [];

  for (const branch of disjunctBranches) {
    const conjuncts: RuleTok[][] = [];
    let cur: RuleTok[] = [];
    for (const t of branch) {
      if ((!split.isAr && t.lower === 'and') || (split.isAr && t.raw === 'و')) {
        if (cur.length > 0) conjuncts.push(cur);
        cur = [];
      } else {
        cur.push(t);
      }
    }
    if (cur.length > 0) conjuncts.push(cur);
    if (conjuncts.length === 0 || conjuncts.length > 4) return null;

    const vars = new Set<string>();
    const premises: IRAtom[] = [];
    for (const conj of conjuncts) {
      const atom = parseBinaryRelationalClause(conj, split.isAr, vars, true);
      if (!atom) return null;
      premises.push(atom);
    }

    const conclusion = parseBinaryRelationalClause(split.cons, split.isAr, vars, true);
    if (!conclusion || vars.size < 2) return null;

    compiledRules.push({
      kind: 'RULE',
      modality: 'STRICT',
      forallVars: Array.from(vars),
      premises,
      conclusion,
      rawText,
      language,
    });
  }

  if (compiledRules.length === 1) return compiledRules[0];
  return {
    kind: 'COMPOUND',
    items: compiledRules,
    rawText,
    language,
  };
}

/**
 * 1B. Algebraic Entity-Attribute Formula Laws (`area = w * h`, `F = m * a`):
 *    - EN: "If a rectangle has width w and height h, its area is w * h"
 *    - EN: "If an object has mass m and acceleration a, then its force is m * a"
 *    - AR: "إذا كان لمستطيل عرض س وارتفاع ص فإن مساحته س * ص"
 */
function parseFormulaLawRule(
  toks: readonly RuleTok[],
  rawText: string,
  language: IRLanguage
): IRFormulaLawNode | null {
  const split = splitConditionalClauses(toks);
  if (!split) return null;

  const inputBindings: Array<{ attr: string; attrDisplay: string; varName: string }> = [];
  let entityTypeKey: string | undefined;
  let entityTypeDisplay: string | undefined;
  let targetAttr = '';
  let targetAttrDisplay = '';
  let exprTokens: RuleTok[] = [];

  if (!split.isAr) {
    // Antecedent: `[a|an|the] <Type> has <attr1> <var1> [and <attr2> <var2>]*`
    const ant = split.ant;
    let hasIdx = -1;
    for (let i = 0; i < ant.length; i++) {
      if (ant[i].lower === 'has' || ant[i].lower === 'have') {
        hasIdx = i;
        break;
      }
    }
    if (hasIdx < 1 || hasIdx + 2 >= ant.length) return null;

    const typeIdx = hasIdx - 1;
    const typeTok = ant[typeIdx];
    if (!ARTICLES.has(typeTok.lower) && !NON_ENTITY_SUBJECTS.has(typeTok.lower)) {
      entityTypeKey = normalizeEnLemma(typeTok.lower);
      entityTypeDisplay = typeTok.raw;
    }

    // Parse `<attr> <var>` chunks separated by `and`
    const chunks: RuleTok[][] = [];
    let cur: RuleTok[] = [];
    for (let i = hasIdx + 1; i < ant.length; i++) {
      if (ant[i].lower === 'and') {
        if (cur.length > 0) chunks.push(cur);
        cur = [];
      } else {
        cur.push(ant[i]);
      }
    }
    if (cur.length > 0) chunks.push(cur);
    if (chunks.length === 0 || chunks.length > 4) return null;

    for (const ch of chunks) {
      let idx = 0;
      if (ARTICLES.has(ch[idx]?.lower ?? '')) idx++;
      if (idx + 1 !== ch.length - 1) return null;
      const attrHit = resolveNumericAttr(ch[idx]);
      const varTok = ch[idx + 1];
      if (!attrHit || !isRuleVariableTok(varTok, false)) return null;
      inputBindings.push({
        attr: attrHit.attr,
        attrDisplay: attrHit.display,
        varName: varTok.lower,
      });
    }

    // Consequent: `[its|the] <targetAttr> [is|=|equals] <expr>`
    const cons = split.cons;
    let cIdx = 0;
    if (cons[cIdx]?.lower === 'its' || ARTICLES.has(cons[cIdx]?.lower ?? '')) cIdx++;
    if (cIdx + 2 >= cons.length) return null;
    const targetHit = resolveNumericAttr(cons[cIdx]);
    if (!targetHit) return null;
    targetAttr = targetHit.attr;
    targetAttrDisplay = targetHit.display;
    cIdx++;

    if (
      COPULAS.has(cons[cIdx]?.lower ?? '') ||
      cons[cIdx]?.raw === '=' ||
      cons[cIdx]?.lower === 'equals'
    ) {
      cIdx++;
    } else {
      return null;
    }
    exprTokens = cons.slice(cIdx);
  } else {
    // Arabic: "إذا كان لمستطيل عرض س وارتفاع ص فإن مساحته [تساوي|=] س * ص"
    const ant = split.ant;
    if (ant.length < 3) return null;
    let startIdx = 0;
    if (ant[0].bareAr.startsWith('ل') && ant[0].bareAr.length >= 3) {
      const stripped = ant[0].raw.slice(1);
      entityTypeKey = normalizeArabicNounKey(stripped);
      entityTypeDisplay = stripped;
      startIdx = 1;
    } else if (ant[0].bareAr === 'لدي' && ant.length >= 4) {
      entityTypeKey = normalizeArabicNounKey(ant[1].raw);
      entityTypeDisplay = ant[1].raw;
      startIdx = 2;
    } else {
      return null;
    }

    // Parse `<attr> <var>` pairs in Arabic antecedent
    let i = startIdx;
    while (i < ant.length) {
      if (ant[i].raw === 'و') {
        i++;
        continue;
      }
      if (i + 1 >= ant.length) return null;
      const attrHit = resolveNumericAttr(ant[i]);
      const varTok = ant[i + 1];
      if (!attrHit || (!isRuleVariableTok(varTok, true) && !isRuleVariableTok(varTok, false))) {
        return null;
      }
      inputBindings.push({
        attr: attrHit.attr,
        attrDisplay: attrHit.display,
        varName: isRuleVariableTok(varTok, false) ? varTok.lower : varTok.raw,
      });
      i += 2;
    }
    if (inputBindings.length === 0 || inputBindings.length > 4) return null;

    // Arabic consequent: `<targetAttr>[ه|ها] [تساوي|يساوي|=] <expr>`
    const cons = split.cons;
    let cIdx = 0;
    const targetHit = resolveNumericAttr(cons[cIdx]);
    if (!targetHit) return null;
    targetAttr = targetHit.attr;
    targetAttrDisplay = targetHit.display;
    cIdx++;
    if (cIdx < cons.length && AR_EQUALS_WORDS.has(cons[cIdx].bareAr)) {
      cIdx++;
    }
    exprTokens = cons.slice(cIdx);
  }

  if (exprTokens.length === 0) return null;

  // Validate expression tokens: must contain only bound variables, numbers, and math ops,
  // and must reference at least one bound variable.
  const boundVars = new Set(inputBindings.map((b) => b.varName));
  let referencedBoundVar = false;
  const normalizedExprParts: string[] = [];
  for (const et of exprTokens) {
    if (et.isNum || et.isMathOp) {
      normalizedExprParts.push(et.raw);
      continue;
    }
    const vCand = boundVars.has(et.lower) ? et.lower : boundVars.has(et.raw) ? et.raw : null;
    if (vCand) {
      referencedBoundVar = true;
      normalizedExprParts.push(vCand);
      continue;
    }
    return null;
  }
  if (!referencedBoundVar) return null;

  return {
    kind: 'FORMULA_LAW',
    ...(entityTypeKey ? { entityTypeKey, entityTypeDisplay } : {}),
    targetAttr,
    targetAttrDisplay,
    inputBindings,
    expression: normalizedExprParts.join(' '),
    rawText,
    language,
  };
}

/**
 * 2. Bound-Variable Attribute-Threshold Conditional Rules:
 *    - "If a substance has density less than 1, it floats on water"
 *    - "If an object has mass greater than 50, it sinks in water"
 *    - "إذا كانت كثافة جسم أصغر من 1 فإنه يطفو على الماء"
 */
function parseAttributeThresholdConditionalRule(
  toks: readonly RuleTok[],
  rawText: string,
  language: IRLanguage
): IRRuleNode | null {
  const split = splitConditionalClauses(toks);
  if (!split) return null;

  const varX: IRTerm = { kind: 'VAR', name: '?x' };
  let attrName = '';
  let comp: { op: ComparatorOp; rhs: number; rhsRaw: string; nextIdx: number } | null = null;

  if (!split.isAr) {
    const ant = split.ant;
    let hasIdx = -1;
    for (let i = 0; i < ant.length; i++) {
      if (ant[i].lower === 'has' || ant[i].lower === 'have') {
        hasIdx = i;
        break;
      }
    }
    if (hasIdx === -1 || hasIdx + 2 >= ant.length) return null;
    let attrIdx = hasIdx + 1;
    if (ARTICLES.has(ant[attrIdx].lower)) attrIdx++;
    if (attrIdx >= ant.length) return null;
    const attrHit = resolveNumericAttr(ant[attrIdx]);
    if (!attrHit) return null;
    attrName = attrHit.attr;
    let cIdx = attrIdx + 1;
    if (ant[cIdx]?.lower === 'of') cIdx++;
    comp = parseCompAt(ant, cIdx);
    if (!comp || comp.nextIdx !== ant.length) return null;
  } else {
    const ant = split.ant;
    const attrHit = resolveNumericAttr(ant[0]);
    if (!attrHit) return null;
    attrName = attrHit.attr;
    for (let i = 1; i < ant.length; i++) {
      const c = parseCompAt(ant, i);
      if (c && c.nextIdx === ant.length) {
        comp = c;
        break;
      }
    }
    if (!comp) return null;
  }

  const cons = split.cons;
  let cIdx = 0;
  if (!split.isAr) {
    if (cons[cIdx]?.lower === 'it' || cons[cIdx]?.lower === 'they' || cons[cIdx]?.lower === 'that') {
      cIdx++;
    }
  }
  if (cIdx >= cons.length) return null;

  let polarity: 'POSITIVE' | 'NEGATIVE' = 'POSITIVE';
  while (cIdx < cons.length) {
    const w = cons[cIdx].lower;
    const b = cons[cIdx].bareAr;
    if (w === 'does' || w === 'do' || w === 'will' || w === 'can') {
      cIdx++;
      continue;
    }
    if (w === 'not' || w === 'never' || b === 'لا' || b === 'لن' || b === 'ليس') {
      polarity = 'NEGATIVE';
      cIdx++;
      continue;
    }
    break;
  }
  if (cIdx >= cons.length) return null;

  let conclusion: IRAtom;
  if (!split.isAr && COPULAS.has(cons[cIdx].lower)) {
    cIdx++;
    if (cons[cIdx]?.lower === 'not') {
      polarity = 'NEGATIVE';
      cIdx++;
    }
    if (ARTICLES.has(cons[cIdx]?.lower ?? '')) cIdx++;
    if (cIdx >= cons.length) return null;
    const predTok = cons[cIdx];
    conclusion = {
      kind: 'PRED',
      predKey: predTok.lower,
      predDisplay: predTok.raw,
      args: [varX],
      polarity,
      arabicRoot: null,
      grounded: true,
    };
  } else {
    const verbTok = cons[cIdx];
    cIdx++;
    const predKey = split.isAr ? verbTok.bareAr : normalizeEnLemma(verbTok.lower);
    const args: IRTerm[] = [varX];
    if (cIdx < cons.length) {
      if (
        (!split.isAr && PREPOSITIONS.has(cons[cIdx].lower)) ||
        (split.isAr && (cons[cIdx].bareAr === 'علي' || cons[cIdx].bareAr === 'في' || cons[cIdx].bareAr === 'فوق'))
      ) {
        cIdx++;
      }
      if (!split.isAr && ARTICLES.has(cons[cIdx]?.lower ?? '')) cIdx++;
      if (cIdx < cons.length) {
        args.push(makeConst(cons[cIdx].raw, true));
      }
    }
    conclusion = {
      kind: 'PRED',
      predKey,
      predDisplay: verbTok.raw,
      args,
      polarity,
      arabicRoot: null,
      grounded: true,
    };
  }

  const attrConstraint: IRAttrConstraint = {
    attr: attrName,
    op: comp.op,
    lhs: varX,
    rhs: {
      kind: 'CONST',
      key: String(comp.rhs),
      display: comp.rhsRaw,
      numericValue: comp.rhs,
    },
  };

  return {
    kind: 'RULE',
    modality: 'STRICT',
    forallVars: ['?x'],
    premises: [],
    attrConstraints: [attrConstraint],
    conclusion,
    rawText,
    language,
  };
}

/**
 * 3. Multi-Condition Conjunctive Rules (`A ∧ B ⇒ C`):
 *    - "If a number is even and greater than 10, it is special"
 *    - "Every even number greater than 10 is special"
 *    - "كل عدد أولي أكبر من 2 هو فردي"
 *    - "إذا كان العدد زوجيا وأكبر من 10 فإنه مميز"
 */
function parseConjunctiveRule(
  toks: readonly RuleTok[],
  rawText: string,
  language: IRLanguage
): IRRuleNode | null {
  const varX: IRTerm = { kind: 'VAR', name: '?x' };
  const nonPunct = toks.filter((t) => !t.isPunct);

  // Pattern A-EN: "Every <adj> <type> <comp> is [not] <pred>"
  if (nonPunct.length >= 6 && EN_UNIVERSAL_QUANTIFIERS.has(nonPunct[0].lower)) {
    let idx = 1;
    if (ARTICLES.has(nonPunct[idx]?.lower ?? '')) idx++;
    if (idx + 3 < nonPunct.length) {
      const adjTok = nonPunct[idx];
      const typeTok = nonPunct[idx + 1];
      const comp = parseCompAt(nonPunct, idx + 2);
      if (comp && comp.nextIdx + 1 < nonPunct.length && COPULAS.has(nonPunct[comp.nextIdx].lower)) {
        let cIdx = comp.nextIdx + 1;
        let polarity: 'POSITIVE' | 'NEGATIVE' = 'POSITIVE';
        if (nonPunct[cIdx]?.lower === 'not') {
          polarity = 'NEGATIVE';
          cIdx++;
        }
        if (ARTICLES.has(nonPunct[cIdx]?.lower ?? '')) cIdx++;
        if (cIdx === nonPunct.length - 1) {
          const predTok = nonPunct[cIdx];
          return {
            kind: 'RULE',
            modality: 'STRICT',
            forallVars: ['?x'],
            premises: [
              {
                kind: 'IS_A',
                subject: varX,
                typeKey: normalizeEnLemma(typeTok.lower),
                typeDisplay: typeTok.raw,
                polarity: 'POSITIVE',
              },
              {
                kind: 'PRED',
                predKey: adjTok.lower,
                predDisplay: adjTok.raw,
                args: [varX],
                polarity: 'POSITIVE',
                arabicRoot: null,
                grounded: true,
              },
              {
                kind: 'COMP',
                op: comp.op,
                lhs: varX,
                rhs: comp.rhs,
                rhsRaw: comp.rhsRaw,
                polarity: 'POSITIVE',
              },
            ],
            conclusion: {
              kind: 'PRED',
              predKey: predTok.lower,
              predDisplay: predTok.raw,
              args: [varX],
              polarity,
              arabicRoot: null,
              grounded: true,
            },
            rawText,
            language,
          };
        }
      }
    }
  }

  // Pattern A-AR: "كل <type> [<adj>] <comp> [هو|هي|يكون|تكون] [ليس|غير] <pred>"
  // e.g. "كل عدد أولي أكبر من 2 هو فردي" / "كل عدد أكبر من 10 هو كبير"
  if (nonPunct.length >= 6 && (nonPunct[0].bareAr === 'كل' || nonPunct[0].bareAr === 'جميع')) {
    const typeTok = nonPunct[1];
    // Try 2-word head `<type> <adj> <comp>` first (e.g. `عدد أولي أكبر من 2`)
    const compAfterAdj = parseCompAt(nonPunct, 3);
    const compDirect = !compAfterAdj ? parseCompAt(nonPunct, 2) : null;
    const comp = compAfterAdj ?? compDirect;
    const adjTok = compAfterAdj ? nonPunct[2] : null;

    if (comp && comp.nextIdx < nonPunct.length) {
      let cIdx = comp.nextIdx;
      let polarity: 'POSITIVE' | 'NEGATIVE' = 'POSITIVE';
      if (AR_COPULA_WORDS.has(nonPunct[cIdx]?.bareAr ?? '')) {
        cIdx++;
      }
      if (
        nonPunct[cIdx]?.bareAr === 'ليس' ||
        nonPunct[cIdx]?.bareAr === 'ليست' ||
        nonPunct[cIdx]?.bareAr === 'غير' ||
        nonPunct[cIdx]?.bareAr === 'لا'
      ) {
        polarity = 'NEGATIVE';
        cIdx++;
      }
      if (cIdx === nonPunct.length - 1) {
        const predTok = nonPunct[cIdx];
        const premises: IRAtom[] = [
          {
            kind: 'IS_A',
            subject: varX,
            typeKey: normalizeArabicNounKey(typeTok.raw),
            typeDisplay: typeTok.raw,
            polarity: 'POSITIVE',
          },
        ];
        if (adjTok) {
          premises.push({
            kind: 'PRED',
            predKey: normalizeArabicNounKey(adjTok.raw),
            predDisplay: adjTok.raw,
            args: [varX],
            polarity: 'POSITIVE',
            arabicRoot: null,
            grounded: true,
          });
        }
        premises.push({
          kind: 'COMP',
          op: comp.op,
          lhs: varX,
          rhs: comp.rhs,
          rhsRaw: comp.rhsRaw,
          polarity: 'POSITIVE',
        });
        return {
          kind: 'RULE',
          modality: 'STRICT',
          forallVars: ['?x'],
          premises,
          conclusion: {
            kind: 'PRED',
            predKey: normalizeArabicNounKey(predTok.raw),
            predDisplay: predTok.raw,
            args: [varX],
            polarity,
            arabicRoot: null,
            grounded: true,
          },
          rawText,
          language: 'ar',
        };
      }
    }
  }

  // Pattern B: "If a <Type> is <Cond1> and <Cond2>, [then] it is [not] <Pred>"
  const split = splitConditionalClauses(toks);
  if (!split) return null;

  const ant = split.ant;
  const cons = split.cons;

  if (!split.isAr) {
    let idx = 0;
    if (ARTICLES.has(ant[idx]?.lower ?? '')) idx++;
    if (idx + 2 >= ant.length) return null;
    const typeTok = ant[idx];
    idx++;
    if (!COPULAS.has(ant[idx]?.lower ?? '')) return null;
    idx++;

    const condChunks: RuleTok[][] = [];
    let cur: RuleTok[] = [];
    for (let i = idx; i < ant.length; i++) {
      if (ant[i].lower === 'and') {
        if (cur.length > 0) condChunks.push(cur);
        cur = [];
      } else {
        cur.push(ant[i]);
      }
    }
    if (cur.length > 0) condChunks.push(cur);
    if (condChunks.length < 2) return null;

    const premises: IRAtom[] = [
      {
        kind: 'IS_A',
        subject: varX,
        typeKey: normalizeEnLemma(typeTok.lower),
        typeDisplay: typeTok.raw,
        polarity: 'POSITIVE',
      },
    ];

    for (const chunk of condChunks) {
      let cStart = 0;
      if (COPULAS.has(chunk[cStart]?.lower ?? '')) cStart++;
      const comp = parseCompAt(chunk, cStart);
      if (comp && comp.nextIdx === chunk.length) {
        premises.push({
          kind: 'COMP',
          op: comp.op,
          lhs: varX,
          rhs: comp.rhs,
          rhsRaw: comp.rhsRaw,
          polarity: 'POSITIVE',
        });
        continue;
      }
      let pol: 'POSITIVE' | 'NEGATIVE' = 'POSITIVE';
      if (chunk[cStart]?.lower === 'not') {
        pol = 'NEGATIVE';
        cStart++;
      }
      if (ARTICLES.has(chunk[cStart]?.lower ?? '')) cStart++;
      if (cStart !== chunk.length - 1) return null;
      const pTok = chunk[cStart];
      premises.push({
        kind: 'PRED',
        predKey: pTok.lower,
        predDisplay: pTok.raw,
        args: [varX],
        polarity: pol,
        arabicRoot: null,
        grounded: true,
      });
    }

    let cIdx = 0;
    if (cons[cIdx]?.lower === 'it' || cons[cIdx]?.lower === 'they') cIdx++;
    if (!COPULAS.has(cons[cIdx]?.lower ?? '')) return null;
    cIdx++;
    let conclPol: 'POSITIVE' | 'NEGATIVE' = 'POSITIVE';
    if (cons[cIdx]?.lower === 'not') {
      conclPol = 'NEGATIVE';
      cIdx++;
    }
    let isNounType = false;
    if (ARTICLES.has(cons[cIdx]?.lower ?? '')) {
      isNounType = true;
      cIdx++;
    }
    if (cIdx !== cons.length - 1) return null;
    const predTok = cons[cIdx];

    const conclusion: IRAtom = isNounType
      ? {
          kind: 'IS_A',
          subject: varX,
          typeKey: normalizeEnLemma(predTok.lower),
          typeDisplay: predTok.raw,
          polarity: conclPol,
        }
      : {
          kind: 'PRED',
          predKey: predTok.lower,
          predDisplay: predTok.raw,
          args: [varX],
          polarity: conclPol,
          arabicRoot: null,
          grounded: true,
        };

    return {
      kind: 'RULE',
      modality: 'STRICT',
      forallVars: ['?x'],
      premises,
      conclusion,
      rawText,
      language,
    };
  }

  // Arabic conjunctive rule: "إذا كان العدد زوجيا وأكبر من 10 فإنه مميز"
  if (ant.length >= 4 && cons.length >= 1) {
    const typeTok = ant[0];
    const typeKey = normalizeArabicNounKey(typeTok.raw);
    const premises: IRAtom[] = [
      {
        kind: 'IS_A',
        subject: varX,
        typeKey,
        typeDisplay: typeTok.raw,
        polarity: 'POSITIVE',
      },
    ];
    let idx = 1;
    let condCount = 0;
    while (idx < ant.length) {
      const curTok = ant[idx];
      if (curTok.raw === 'و') {
        idx++;
        continue;
      }
      if (curTok.raw.startsWith('و') && curTok.raw.length >= 3) {
        const strippedRaw = curTok.raw.slice(1);
        const tempToks: RuleTok[] = [
          {
            raw: strippedRaw,
            lower: strippedRaw,
            bareAr: normalizeArBare(strippedRaw),
            isNum: false,
            isPunct: false,
            isMathOp: false,
          },
          ...ant.slice(idx + 1),
        ];
        const comp = parseCompAt(tempToks, 0);
        if (comp) {
          premises.push({
            kind: 'COMP',
            op: comp.op,
            lhs: varX,
            rhs: comp.rhs,
            rhsRaw: comp.rhsRaw,
            polarity: 'POSITIVE',
          });
          idx += comp.nextIdx;
          condCount++;
          continue;
        }
      }
      const comp = parseCompAt(ant, idx);
      if (comp) {
        premises.push({
          kind: 'COMP',
          op: comp.op,
          lhs: varX,
          rhs: comp.rhs,
          rhsRaw: comp.rhsRaw,
          polarity: 'POSITIVE',
        });
        idx = comp.nextIdx;
        condCount++;
        continue;
      }
      const pKey = normalizeArabicNounKey(curTok.raw);
      premises.push({
        kind: 'PRED',
        predKey: pKey,
        predDisplay: curTok.raw,
        args: [varX],
        polarity: 'POSITIVE',
        arabicRoot: null,
        grounded: true,
      });
      idx++;
      condCount++;
    }
    if (condCount >= 2 && cons.length === 1) {
      const cTok = cons[0];
      return {
        kind: 'RULE',
        modality: 'STRICT',
        forallVars: ['?x'],
        premises,
        conclusion: {
          kind: 'PRED',
          predKey: normalizeArabicNounKey(cTok.raw),
          predDisplay: cTok.raw,
          args: [varX],
          polarity: 'POSITIVE',
          arabicRoot: null,
          grounded: true,
        },
        rawText,
        language: 'ar',
      };
    }
  }

  return null;
}

/**
 * 3B. Numeric Attribute Facts (EN single & multi-attribute, AR possessive/genitive/prepositional):
 *    - EN: "Pine has density 0.5" / "Box1 has width 6 and height 4" / "Box2 has area 24"
 *    - AR: "الخشب كثافته 0.7" / "كثافة الخشب 0.7" / "كثافة الخشب تساوي 0.7" / "للخشب كثافة 0.7"
 *    - AR multi: "الصندوق1 عرضه 6 وارتفاعه 4"
 */
function parseNumericAttrFact(
  toks: readonly RuleTok[],
  rawText: string,
  language: IRLanguage
): IRAttrFactNode | IRCompoundNode | null {
  if (toks.some((t) => t.raw === '?' || t.raw === '؟')) return null;
  const words = toks.filter((t) => !t.isPunct);
  if (words.length < 3 || words.length > 14) return null;

  // Guard against conditionals / questions
  if (
    words[0].lower === 'if' ||
    words[0].lower === 'when' ||
    words[0].bareAr === 'اذا' ||
    words[0].bareAr === 'لو' ||
    words[0].bareAr === 'هل' ||
    words[0].bareAr === 'ما' ||
    words[0].bareAr === 'كم'
  ) {
    return null;
  }

  // A. English: `[The] <Entity> has [a] <attr1> [of|=] <num1> [unit] [and <attr2> [of|=] <num2> [unit]]*`
  let idx = 0;
  if (ARTICLES.has(words[idx].lower)) idx++;
  if (
    idx + 3 < words.length &&
    !NON_ENTITY_SUBJECTS.has(words[idx].lower) &&
    !words[idx].isNum &&
    words[idx + 1].lower === 'has'
  ) {
    const entTok = words[idx];
    const entity = makeConst(entTok.raw, true);
    const attrItems: IRAttrFactNode[] = [];
    let p = idx + 2;
    let ok = true;

    while (p < words.length) {
      if (words[p].lower === 'and') {
        p++;
        continue;
      }
      if (ARTICLES.has(words[p]?.lower ?? '')) p++;
      if (p >= words.length) {
        ok = false;
        break;
      }
      const attrHit = resolveNumericAttr(words[p]);
      if (!attrHit) {
        ok = false;
        break;
      }
      p++;
      if (p < words.length && (words[p].lower === 'of' || words[p].raw === '=')) p++;
      if (p >= words.length || !words[p].isNum) {
        ok = false;
        break;
      }
      const val = Number(words[p].raw);
      p++;
      let unit = '';
      if (
        p < words.length &&
        words[p].lower !== 'and' &&
        !words[p].isNum &&
        !resolveNumericAttr(words[p])
      ) {
        unit = words[p].raw;
        p++;
        if (p + 1 < words.length && words[p].raw === '/') {
          unit += `/${words[p + 1].raw}`;
          p += 2;
        }
      }
      attrItems.push({
        kind: 'ATTR_FACT',
        entity,
        attr: attrHit.attr,
        value: val,
        unit,
        rawText,
        language,
      });
    }

    if (ok && attrItems.length > 0) {
      return attrItems.length === 1
        ? attrItems[0]
        : { kind: 'COMPOUND', items: attrItems, rawText, language };
    }
  }

  // B. Arabic Possessive (single or multi-attr): `<Entity> <attr+ه|ها> [تساوي|=] <num> [و <attr2+ه|ها> <num2>]*`
  //    e.g. "الخشب كثافته 0.7", "الخشب كثافته تساوي 0.7", "المستطيل1 عرضه 6 وارتفاعه 4"
  if (language === 'ar' || language === 'mixed') {
    const firstAttr = resolveNumericAttr(words[0]);
    const secondAttr = words.length >= 3 ? resolveNumericAttr(words[1]) : null;

    // B1. Possessive: `<Entity> <attr+ه|ها> [تساوي|=] <num> ...`
    if (!firstAttr && secondAttr && secondAttr.hadPossessive) {
      const entity = makeConst(words[0].raw, true);
      const attrItems: IRAttrFactNode[] = [];
      let p = 1;
      let ok = true;
      while (p < words.length) {
        if (words[p].raw === 'و') {
          p++;
          continue;
        }
        const ah = resolveNumericAttr(words[p]);
        if (!ah) {
          ok = false;
          break;
        }
        p++;
        if (p < words.length && AR_EQUALS_WORDS.has(words[p].bareAr)) p++;
        if (p >= words.length || !words[p].isNum) {
          ok = false;
          break;
        }
        const val = Number(words[p].raw);
        p++;
        let unit = '';
        if (p < words.length && words[p].raw !== 'و' && !words[p].isNum && !resolveNumericAttr(words[p])) {
          unit = words[p].raw;
          p++;
        }
        attrItems.push({
          kind: 'ATTR_FACT',
          entity,
          attr: ah.attr,
          value: val,
          unit,
          rawText,
          language: 'ar',
        });
      }
      if (ok && attrItems.length > 0) {
        return attrItems.length === 1
          ? attrItems[0]
          : { kind: 'COMPOUND', items: attrItems, rawText, language: 'ar' };
      }
    }

    // B2. Genitive: `<attr> <Entity> [تساوي|يساوي|=] <num> [unit]` (e.g. "كثافة الخشب 0.7", "كثافة الخشب تساوي 0.7")
    if (firstAttr && !firstAttr.hadPossessive && words.length >= 3 && words.length <= 5) {
      const entTok = words[1];
      let p = 2;
      if (p < words.length && AR_EQUALS_WORDS.has(words[p].bareAr)) p++;
      if (p < words.length && words[p].isNum) {
        const val = Number(words[p].raw);
        const unit = p + 1 < words.length ? words[p + 1].raw : '';
        if (p + 1 >= words.length || p + 2 === words.length) {
          return {
            kind: 'ATTR_FACT',
            entity: makeConst(entTok.raw, true),
            attr: firstAttr.attr,
            value: val,
            unit,
            rawText,
            language: 'ar',
          };
        }
      }
    }

    // B3. Prepositional: `ل<Entity> <attr> [تساوي|=] <num> [unit]` (e.g. "للخشب كثافة 0.7")
    if (
      !firstAttr &&
      secondAttr &&
      !secondAttr.hadPossessive &&
      words[0].bareAr.startsWith('ل') &&
      words[0].bareAr.length >= 3 &&
      words.length >= 3 &&
      words.length <= 5
    ) {
      const rawEnt = words[0].raw.startsWith('لل') ? `ال${words[0].raw.slice(2)}` : words[0].raw.slice(1);
      let p = 2;
      if (p < words.length && AR_EQUALS_WORDS.has(words[p].bareAr)) p++;
      if (p < words.length && words[p].isNum) {
        const val = Number(words[p].raw);
        const unit = p + 1 < words.length ? words[p + 1].raw : '';
        return {
          kind: 'ATTR_FACT',
          entity: makeConst(rawEnt, true),
          attr: secondAttr.attr,
          value: val,
          unit,
          rawText,
          language: 'ar',
        };
      }
    }
  }

  return null;
}

/**
 * 4. Standalone Defeasible Quantifier Rules:
 *    - "Most birds fly" / "Usually birds fly" / "Typically birds fly"
 *    - "Most mammals live on land" / "معظم الطيور تطير"
 */
function parseDefeasibleQuantifierRule(
  toks: readonly RuleTok[],
  rawText: string,
  language: IRLanguage
): IRRuleNode | null {
  const words = toks.filter((t) => !t.isPunct);
  if (words.length < 3 || words.length > 7) return null;
  if (toks.some((t) => t.raw === '?' || t.raw === '؟')) return null;

  const isEnDef = EN_DEFEASIBLE_QUANTIFIERS.has(words[0].lower);
  const isArDef = AR_DEFEASIBLE_QUANTIFIERS.has(words[0].bareAr) || AR_DEFEASIBLE_QUANTIFIERS.has(words[0].raw);
  if (!isEnDef && !isArDef) return null;

  const xVar: IRTerm = { kind: 'VAR', name: 'x' };

  if (isEnDef) {
    const subjTok = words[1];
    let idx = 2;
    let polarity: 'POSITIVE' | 'NEGATIVE' = 'POSITIVE';
    while (idx < words.length) {
      const w = words[idx].lower;
      if (w === 'do' || w === 'does' || w === 'can') {
        idx++;
        continue;
      }
      if (w === 'not' || w === 'never') {
        polarity = 'NEGATIVE';
        idx++;
        continue;
      }
      break;
    }
    if (idx >= words.length) return null;

    let conclusion: IRAtom;
    if (COPULAS.has(words[idx].lower)) {
      idx++;
      if (words[idx]?.lower === 'not') {
        polarity = 'NEGATIVE';
        idx++;
      }
      if (ARTICLES.has(words[idx]?.lower ?? '')) idx++;
      if (idx >= words.length) return null;
      const predTok = words[idx];
      conclusion = {
        kind: 'PRED',
        predKey: predTok.lower,
        predDisplay: predTok.raw,
        args: [xVar],
        polarity,
        arabicRoot: null,
        grounded: true,
      };
    } else {
      const verbTok = words[idx];
      idx++;
      const args: IRTerm[] = [xVar];
      if (idx < words.length && PREPOSITIONS.has(words[idx].lower)) idx++;
      if (idx < words.length && ARTICLES.has(words[idx].lower)) idx++;
      if (idx < words.length) {
        args.push(makeConst(words[idx].raw, true));
      }
      conclusion = {
        kind: 'PRED',
        predKey: normalizeEnLemma(verbTok.lower),
        predDisplay: verbTok.raw,
        args,
        polarity,
        arabicRoot: null,
        grounded: true,
      };
    }

    return {
      kind: 'RULE',
      modality: polarity === 'NEGATIVE' ? 'EXCEPTION' : 'DEFEASIBLE',
      forallVars: ['x'],
      premises: [
        {
          kind: 'IS_A',
          subject: xVar,
          typeKey: normalizeEnLemma(subjTok.lower),
          typeDisplay: subjTok.raw,
          polarity: 'POSITIVE',
        },
      ],
      conclusion,
      rawText,
      language,
    };
  }

  const subjTok = words[1];
  let idx = 2;
  let polarity: 'POSITIVE' | 'NEGATIVE' = 'POSITIVE';
  if (words[idx]?.bareAr === 'لا' || words[idx]?.bareAr === 'ليس') {
    polarity = 'NEGATIVE';
    idx++;
  }
  if (idx >= words.length) return null;
  const verbTok = words[idx];
  idx++;
  const args: IRTerm[] = [xVar];
  if (idx < words.length && (words[idx].bareAr === 'في' || words[idx].bareAr === 'علي')) idx++;
  if (idx < words.length) {
    args.push(makeConst(words[idx].raw, true));
  }

  return {
    kind: 'RULE',
    modality: polarity === 'NEGATIVE' ? 'EXCEPTION' : 'DEFEASIBLE',
    forallVars: ['x'],
    premises: [
      {
        kind: 'IS_A',
        subject: xVar,
        typeKey: normalizeArabicNounKey(subjTok.raw),
        typeDisplay: subjTok.raw,
        polarity: 'POSITIVE',
      },
    ],
    conclusion: {
      kind: 'PRED',
      predKey: verbTok.bareAr,
      predDisplay: verbTok.raw,
      args,
      polarity,
      arabicRoot: null,
      grounded: true,
    },
    rawText,
    language: 'ar',
  };
}

/**
 * 5. Entity Attribute Value Queries + Attribute Threshold Queries + Relational Facts/Queries + Arabic Queries:
 *    - "What is the area of Box1?" / "Find the height of Box2" / "ما مساحة الصندوق؟"
 *    - "Does iron have density less than 1?"
 *    - "Ali is a parent of Omar" / "Is Ali a grandparent of Zaid?"
 *    - "هل 19 فردي؟" / "هل يطفو الخشب على الماء؟"
 */
function parseAttrAndRelQueriesOrEnFact(
  toks: readonly RuleTok[],
  rawText: string,
  language: IRLanguage
): IRFactNode | IRQueryNode | IRAttrQueryNode | null {
  const isQuestion = toks.some((t) => t.raw === '?' || t.raw === '؟');
  const words = toks.filter((t) => !t.isPunct);
  if (words.length < 3) return null;

  // 0A. English Entity Attribute Value Query: "What is [the] <attr> of <Entity>?" / "Find [the] <attr> of <Entity>"
  if (
    ((words[0].lower === 'what' && COPULAS.has(words[1]?.lower ?? '')) ||
      words[0].lower === 'find' ||
      words[0].lower === 'calculate' ||
      words[0].lower === 'compute') &&
    words.length >= 4 &&
    words.length <= 7
  ) {
    let idx = words[0].lower === 'what' ? 2 : 1;
    if (ARTICLES.has(words[idx]?.lower ?? '')) idx++;
    if (idx + 2 < words.length) {
      const attrHit = resolveNumericAttr(words[idx]);
      if (attrHit && words[idx + 1].lower === 'of') {
        let entIdx = idx + 2;
        if (ARTICLES.has(words[entIdx]?.lower ?? '')) entIdx++;
        if (entIdx === words.length - 1 && !NON_ENTITY_SUBJECTS.has(words[entIdx].lower)) {
          return {
            kind: 'ATTR_QUERY',
            entity: makeConst(words[entIdx].raw, true),
            attr: attrHit.attr,
            attrDisplay: attrHit.display,
            rawText,
            language,
          };
        }
      }
    }
  }

  // 0B. Arabic Entity Attribute Value Query: "ما [هي|هو] <attr> <Entity>؟" / "احسب <attr> <Entity>" / "كم <attr> <Entity>؟"
  if (
    (words[0].bareAr === 'ما' || words[0].bareAr === 'كم' || words[0].bareAr === 'احسب') &&
    words.length >= 3 &&
    words.length <= 5
  ) {
    let idx = 1;
    if (words[idx]?.bareAr === 'هي' || words[idx]?.bareAr === 'هو') idx++;
    if (idx + 1 === words.length - 1) {
      const attrHit = resolveNumericAttr(words[idx]);
      if (attrHit) {
        return {
          kind: 'ATTR_QUERY',
          entity: makeConst(words[idx + 1].raw, true),
          attr: attrHit.attr,
          attrDisplay: attrHit.display,
          rawText,
          language: 'ar',
        };
      }
    }
  }

  // 0C. Arabic Numeric Copula Query: "هل <Number> <Adj>؟" (e.g. "هل 19 فردي؟")
  if (words[0].bareAr === 'هل' && words.length === 3 && words[1].isNum) {
    const subjTerm = makeConst(words[1].raw, false);
    const predTok = words[2];
    return {
      kind: 'QUERY',
      queryKind: 'YES_NO',
      isCopula: true,
      goal: {
        kind: 'PRED',
        predKey: normalizeArabicNounKey(predTok.raw),
        predDisplay: predTok.raw,
        args: [subjTerm],
        polarity: 'POSITIVE',
        arabicRoot: null,
        grounded: true,
      },
      rawText,
      language: 'ar',
      anaphora: [],
    };
  }

  // 0D. Arabic Prepositional Action Query: "هل <Verb> <Subj> <على|في|فوق> <Obj>؟" (e.g. "هل يطفو الخشب على الماء؟")
  if (
    words[0].bareAr === 'هل' &&
    words.length === 5 &&
    (words[3].bareAr === 'علي' || words[3].bareAr === 'في' || words[3].bareAr === 'فوق')
  ) {
    const verbTok = words[1];
    const subjTok = words[2];
    const objTok = words[4];
    return {
      kind: 'QUERY',
      queryKind: 'YES_NO',
      goal: {
        kind: 'PRED',
        predKey: verbTok.bareAr,
        predDisplay: verbTok.raw,
        args: [makeConst(subjTok.raw, true), makeConst(objTok.raw, true)],
        polarity: 'POSITIVE',
        arabicRoot: null,
        grounded: true,
      },
      rawText,
      language: 'ar',
      anaphora: [],
    };
  }

  // A. Attribute Threshold Query: "Does <Entity> have <attr> <comp>?"
  if ((words[0].lower === 'does' || words[0].lower === 'do') && words.length >= 6) {
    let idx = 1;
    if (ARTICLES.has(words[idx].lower)) idx++;
    if (idx + 3 < words.length) {
      const entTok = words[idx];
      if (words[idx + 1].lower === 'have') {
        let attrIdx = idx + 2;
        if (ARTICLES.has(words[attrIdx]?.lower ?? '')) attrIdx++;
        if (attrIdx < words.length) {
          const attrHit = resolveNumericAttr(words[attrIdx]);
          if (attrHit) {
            const comp = parseCompAt(words, attrIdx + 1);
            if (comp && comp.nextIdx === words.length) {
              return {
                kind: 'QUERY',
                queryKind: 'YES_NO',
                goal: {
                  kind: 'ATTR_COMP',
                  attr: attrHit.attr,
                  op: comp.op,
                  lhs: makeConst(entTok.raw, true),
                  rhs: {
                    kind: 'CONST',
                    key: String(comp.rhs),
                    display: comp.rhsRaw,
                    numericValue: comp.rhs,
                  },
                  polarity: 'POSITIVE',
                },
                rawText,
                language,
                anaphora: [],
              };
            }
          }
        }
      }
    }
  }

  // B. English 2-Place Relational Query: "Is <Subj> [a|the] <Rel> of <Obj>?"
  if (COPULAS.has(words[0].lower) && words.length >= 5 && words.length <= 7) {
    let idx = 1;
    if (ARTICLES.has(words[idx].lower)) idx++;
    const subjTok = words[idx];
    idx++;
    if (ARTICLES.has(words[idx]?.lower ?? '')) idx++;
    if (idx + 2 === words.length - 1 && words[idx + 1].lower === 'of') {
      const relTok = words[idx];
      const objTok = words[idx + 2];
      return {
        kind: 'QUERY',
        queryKind: 'YES_NO',
        isCopula: true,
        goal: {
          kind: 'PRED',
          predKey: normalizeEnLemma(relTok.lower),
          predDisplay: `${relTok.raw} of`,
          args: [makeConst(subjTok.raw, false), makeConst(objTok.raw, false)],
          polarity: 'POSITIVE',
          arabicRoot: null,
          grounded: true,
        },
        rawText,
        language,
        anaphora: [],
      };
    }
  }

  if (isQuestion) return null;

  // C. English 2-Place Relational Fact: "<Subj> is [not] [a|the] <Rel> of <Obj>"
  if (!words[0].isNum && words.length >= 5 && words.length <= 7 && COPULAS.has(words[1].lower)) {
    const varsTmp = new Set<string>();
    const relAtom = parseBinaryRelationalClause(words, false, varsTmp, false);
    if (relAtom && varsTmp.size === 0) {
      return {
        kind: 'FACT',
        atoms: [relAtom],
        provenance: 'relational_fact',
        rawText,
        language,
        anaphora: [],
      };
    }
  }

  return null;
}

function parseRelationalFallback(
  toks: readonly RuleTok[],
  rawText: string,
  language: IRLanguage
): IRFactNode | IRQueryNode | null {
  const isQuestion = toks.some((t) => t.raw === '?' || t.raw === '؟');
  const words = toks.filter((t) => !t.isPunct);
  if (words.length < 3) return null;

  // A. Arabic 2-Place Relational Query: "هل <Subj> <Rel> <Obj>؟" (runs after parseQueryIR so VSO verb queries win)
  if (words[0].bareAr === 'هل' && words.length === 4) {
    const subjTok = words[1];
    const relTok = words[2];
    const objTok = words[3];
    return {
      kind: 'QUERY',
      queryKind: 'YES_NO',
      isCopula: true,
      goal: {
        kind: 'PRED',
        predKey: normalizeArabicNounKey(relTok.raw),
        predDisplay: relTok.raw,
        args: [makeConst(subjTok.raw, false), makeConst(objTok.raw, false)],
        polarity: 'POSITIVE',
        arabicRoot: null,
        grounded: true,
      },
      rawText,
      language: 'ar',
      anaphora: [],
    };
  }

  if (isQuestion) return null;

  // B. Singular Ground Negated Action Fact: "<Entity> does not <verb> [<prep> <Obj>]"
  //    Prepositional facts ("Iron does not float on water") get `prepositional_negated_action_fact`
  //    so they can seed Scientific Threshold Induction even before a rule exists.
  if (
    words.length >= 4 &&
    words.length <= 7 &&
    !EN_UNIVERSAL_QUANTIFIERS.has(words[0].lower) &&
    !EN_DEFEASIBLE_QUANTIFIERS.has(words[0].lower)
  ) {
    let idx = 0;
    if (ARTICLES.has(words[idx].lower)) idx++;
    const subjTok = words[idx];
    if (
      idx + 3 <= words.length &&
      words[idx + 1].lower === 'does' &&
      words[idx + 2].lower === 'not'
    ) {
      let vIdx = idx + 3;
      if (vIdx < words.length) {
        const verbTok = words[vIdx];
        vIdx++;
        const args: IRTerm[] = [makeConst(subjTok.raw, true)];
        let hasObservationalPrep = false;
        if (vIdx < words.length && PREPOSITIONS.has(words[vIdx].lower)) {
          hasObservationalPrep = OBSERVATIONAL_PREPOSITIONS.has(words[vIdx].lower);
          vIdx++;
        }
        if (vIdx < words.length && ARTICLES.has(words[vIdx].lower)) vIdx++;
        if (vIdx < words.length) {
          args.push(makeConst(words[vIdx].raw, true));
        }
        return {
          kind: 'FACT',
          atoms: [
            {
              kind: 'PRED',
              predKey: normalizeEnLemma(verbTok.lower),
              predDisplay: verbTok.raw,
              args,
              polarity: 'NEGATIVE',
              arabicRoot: null,
              grounded: true,
            },
          ],
          provenance: hasObservationalPrep ? 'prepositional_negated_action_fact' : 'negated_action_fact',
          rawText,
          language,
          anaphora: [],
        };
      }
    }
  }

  // B2. Singular Ground Positive Prepositional Observational Fact:
  //     "[The] <Entity> <verb> <on|in|into|over|under|through|at> [the] <Obj>"
  //     e.g. "Oak floats on water", "Cork floats on water", "Iron sinks in water"
  //     Strictly excludes spatial/situation-calculus verbs so bAbI tracking stays untouched.
  if (language !== 'ar' && words.length >= 4 && words.length <= 6) {
    let idx = 0;
    if (ARTICLES.has(words[idx].lower)) idx++;
    if (idx + 3 < words.length || idx + 3 === words.length) {
      const subjTok = words[idx];
      const verbTok = words[idx + 1];
      const prepTok = words[idx + 2];
      if (
        subjTok &&
        verbTok &&
        prepTok &&
        !subjTok.isNum &&
        !NON_ENTITY_SUBJECTS.has(subjTok.lower) &&
        !EXCLUDED_SITUATION_VERBS.has(verbTok.lower) &&
        OBSERVATIONAL_PREPOSITIONS.has(prepTok.lower)
      ) {
        let objIdx = idx + 3;
        if (objIdx < words.length && ARTICLES.has(words[objIdx].lower)) objIdx++;
        if (objIdx === words.length - 1 && !words[objIdx].isNum) {
          return {
            kind: 'FACT',
            atoms: [
              {
                kind: 'PRED',
                predKey: normalizeEnLemma(verbTok.lower),
                predDisplay: verbTok.raw,
                args: [makeConst(subjTok.raw, true), makeConst(words[objIdx].raw, true)],
                polarity: 'POSITIVE',
                arabicRoot: null,
                grounded: true,
              },
            ],
            provenance: 'prepositional_action_fact',
            rawText,
            language,
            anaphora: [],
          };
        }
      }
    }
  }

  // C. Arabic 3-Token Relational Fact: "<Subj> <Rel> <Obj>" (e.g. "علي والد عمر")
  if (
    language === 'ar' &&
    words.length === 3 &&
    !words[0].isNum &&
    !words[1].isNum &&
    !words[2].isNum
  ) {
    const varsTmp = new Set<string>();
    const relAtom = parseBinaryRelationalClause(words, true, varsTmp, false);
    if (relAtom && varsTmp.size === 0) {
      return {
        kind: 'FACT',
        atoms: [relAtom],
        provenance: 'ar_relational_fact',
        rawText,
        language: 'ar',
        anaphora: [],
      };
    }
  }

  return null;
}

/**
 * Main entry point for the Combinatorial Rule & Relation Compiler (zero regexes).
 */
export function parseCombinatorialRuleOrRelationIR(
  rawText: string,
  language: IRLanguage,
  phase: 'RULES_AND_ATTR' | 'ATTR_AND_REL_QUERIES' | 'RELATIONS_FALLBACK'
): MizanIR | null {
  const toks = tokenizeRuleInput(rawText);
  if (toks.length < 3) return null;

  if (phase === 'RULES_AND_ATTR') {
    const multiVar = parseMultiVarRelationalRule(toks, rawText, language);
    if (multiVar) return multiVar;

    const formulaLaw = parseFormulaLawRule(toks, rawText, language);
    if (formulaLaw) return formulaLaw;

    const attrRule = parseAttributeThresholdConditionalRule(toks, rawText, language);
    if (attrRule) return attrRule;

    const conjRule = parseConjunctiveRule(toks, rawText, language);
    if (conjRule) return conjRule;

    const attrFact = parseNumericAttrFact(toks, rawText, language);
    if (attrFact) return attrFact;

    const defRule = parseDefeasibleQuantifierRule(toks, rawText, language);
    if (defRule) return defRule;

    return null;
  }

  if (phase === 'ATTR_AND_REL_QUERIES') {
    return parseAttrAndRelQueriesOrEnFact(toks, rawText, language);
  }

  return parseRelationalFallback(toks, rawText, language);
}
