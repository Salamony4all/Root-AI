/**
 * ============================================================================
 * PURE ALGORITHMIC COMPARATIVE & UNIT-AWARE SCIENTIFIC REASONING (ZERO REGEX)
 * ============================================================================
 *
 * Implements Phase A mathematical & scientific reasoning over structured
 * MizanIR facts and Wikidata constants using pure token/order/dimensional
 * algebra (zero regexes, zero hardcoded entity answers):
 *
 *   1. Cross-Entity Comparative & Superlative Queries (`ENTITY_COMPARE_QUERY`)
 *      - Yes/No comparisons: "Is gold denser than tungsten?",
 *        "Does iron have a higher melting point than gold?",
 *        "هل الذهب أكثر كثافة من التنجستن؟"
 *      - Selection / Superlative queries: "Which is denser, gold or tungsten?",
 *        "Which has a higher boiling point: ethanol or water?",
 *        "أيهما أعلى نقطة انصهار: الحديد أم الذهب؟"
 *   2. Unit-Aware Scientific Formula Composition (`SCIENTIFIC_COMPUTE_QUERY`)
 *      - `mass = density × volume` (supports cm³, cc, mL, L, m³)
 *      - `volume = mass / density` (supports mg, g, kg, tonne)
 *      - `population_density = population / area` (people/km²)
 *      - Physical phase of matter `state(entity, T)` from `melting_point` &
 *        `boiling_point` across °C, K, and °F (open or yes/no verification).
 */

import type { IRLanguage } from './canonicalIR';

export type CompareDirection = 'gt' | 'lt';

export interface ParsedEntityCompareQuery {
  readonly kind: 'ENTITY_COMPARE_QUERY';
  readonly mode: 'YES_NO' | 'WHICH';
  readonly attr:
    | 'density'
    | 'melting_point'
    | 'boiling_point'
    | 'atomic_number'
    | 'mass'
    | 'population'
    | 'area'
    | 'elevation';
  readonly direction: CompareDirection;
  readonly entities: readonly { readonly key: string; readonly display: string }[];
  readonly rawText: string;
  readonly language: IRLanguage;
}

export type PhysicalPhase = 'solid' | 'liquid' | 'gas';

export type ScientificComputeOp =
  | {
      readonly op: 'MASS_FROM_DENSITY_VOLUME';
      readonly entityKey: string;
      readonly entityDisplay: string;
      readonly volumeValue: number;
      readonly volumeUnit: string;
      readonly volumeCm3: number;
    }
  | {
      readonly op: 'VOLUME_FROM_MASS_DENSITY';
      readonly entityKey: string;
      readonly entityDisplay: string;
      readonly massValue: number;
      readonly massUnit: string;
      readonly massGrams: number;
    }
  | {
      readonly op: 'POPULATION_DENSITY';
      readonly entityKey: string;
      readonly entityDisplay: string;
    }
  | {
      readonly op: 'PHASE_AT_TEMPERATURE';
      readonly entityKey: string;
      readonly entityDisplay: string;
      readonly tempValue: number;
      readonly tempUnit: '°C' | 'K' | '°F';
      readonly tempCelsius: number;
      readonly queriedPhase?: PhysicalPhase;
    };

export interface ParsedScientificComputeQuery {
  readonly kind: 'SCIENTIFIC_COMPUTE_QUERY';
  readonly compute: ScientificComputeOp;
  readonly rawText: string;
  readonly language: IRLanguage;
}

// ============================================================================
// PURE ZERO-REGEX CHARACTER & TOKEN UTILITIES
// ============================================================================

function isAsciiDigit(code: number): boolean {
  return code >= 48 && code <= 57;
}

function isArabicDiacritic(code: number): boolean {
  return (code >= 0x064b && code <= 0x065f) || code === 0x0670 || code === 0x0640;
}

export function foldArabicToken(s: string): string {
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i);
    if (isArabicDiacritic(code)) continue;
    const ch = s[i];
    if (ch === 'أ' || ch === 'إ' || ch === 'آ') out += 'ا';
    else if (ch === 'ة') out += 'ه';
    else if (ch === 'ى') out += 'ي';
    else out += ch;
  }
  return out.trim().toLowerCase();
}

export function stripArabicDefiniteArticle(folded: string): string {
  if (folded.startsWith('ال') && folded.length > 3) return folded.slice(2);
  return folded;
}

function stripOuterPunctuation(tok: string): string {
  let start = 0;
  let end = tok.length;
  const isPunct = (ch: string) =>
    ch === '?' ||
    ch === '؟' ||
    ch === '!' ||
    ch === '.' ||
    ch === ',' ||
    ch === '،' ||
    ch === ':' ||
    ch === ';' ||
    ch === '؛' ||
    ch === '"' ||
    ch === "'" ||
    ch === '«' ||
    ch === '»' ||
    ch === '(' ||
    ch === ')';
  while (start < end && isPunct(tok[start])) start++;
  while (end > start && isPunct(tok[end - 1])) end--;
  return tok.slice(start, end);
}

function splitWhitespace(text: string): string[] {
  const out: string[] = [];
  let cur = '';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') {
      if (cur.length > 0) {
        out.push(cur);
        cur = '';
      }
    } else {
      cur += ch;
    }
  }
  if (cur.length > 0) out.push(cur);
  return out;
}

function tokenizeKeepingSeparators(text: string): string[] {
  const out: string[] = [];
  let cur = '';
  const flush = () => {
    if (cur.length > 0) {
      out.push(cur);
      cur = '';
    }
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') {
      flush();
    } else if (
      ch === ',' ||
      ch === '،' ||
      ch === ':' ||
      ch === '?' ||
      ch === '؟' ||
      ch === '!' ||
      ch === ';' ||
      ch === '؛'
    ) {
      flush();
      out.push(ch);
    } else {
      cur += ch;
    }
  }
  flush();
  return out;
}

function parseLeadingNumberAndUnit(tok: string): { value: number; unitSuffix: string } | null {
  const clean = stripOuterPunctuation(tok);
  if (!clean) return null;
  let i = 0;
  if (clean[0] === '-' || clean[0] === '+') i = 1;
  let hasDigit = false;
  let hasDot = false;
  while (i < clean.length) {
    const c = clean.charCodeAt(i);
    if (isAsciiDigit(c)) {
      hasDigit = true;
      i++;
    } else if (clean[i] === '.' && !hasDot) {
      hasDot = true;
      i++;
    } else {
      break;
    }
  }
  if (!hasDigit) return null;
  const num = Number(clean.slice(0, i));
  if (!Number.isFinite(num)) return null;
  return { value: num, unitSuffix: clean.slice(i).trim() };
}

function cleanEntityPhrase(raw: string): { key: string; display: string } | null {
  let words = splitWhitespace(raw)
    .map((w) => stripOuterPunctuation(w))
    .filter((w) => w.length > 0);
  if (words.length === 0) return null;

  // Strip leading English determiners / prepositions or Arabic prepositions (`لـ`, `من`, `في`)
  const LEADING_DROPS = new Set(['the', 'a', 'an', 'of', 'for', 'in', 'on', 'between', 'من', 'في', 'عن', 'ل']);
  while (words.length > 1 && LEADING_DROPS.has(foldArabicToken(words[0]))) {
    words = words.slice(1);
  }
  if (words.length === 1) {
    const w0 = words[0];
    // Handle Arabic attached preposition `لـ` + `الـ` -> `للحديد` -> `الحديد` or `لمصر` -> `مصر`
    if (w0.startsWith('لل') && w0.length > 4) {
      words = [`ال${w0.slice(2)}`];
    } else if (w0.startsWith('ل') && !w0.startsWith('لا') && w0.length > 3 && w0.charCodeAt(1) >= 0x0621 && w0.charCodeAt(1) <= 0x064a) {
      // Only strip leading `ل` when preceded by Arabic "الكثافة السكانية لمصر" etc.
      const candidate = w0.slice(1);
      if (candidate.length >= 3) words = [candidate];
    }
  }

  // Reject question words or absurdly long phrases
  if (words.length === 0 || words.length > 4) return null;
  const display = words.join(' ').trim();
  const key = display.toLowerCase();
  const BAD_ENTITY = new Set([
    'what',
    'which',
    'who',
    'where',
    'when',
    'why',
    'how',
    'is',
    'are',
    'does',
    'do',
    'it',
    'they',
    'them',
    'solid',
    'liquid',
    'gas',
    'higher',
    'lower',
    'greater',
    'smaller',
    'larger',
    'denser',
    'heavier',
    'lighter',
    'more',
    'less',
    'ما',
    'هل',
    'أيهما',
    'ايهما',
    'أي',
    'اي',
    'صلب',
    'سائل',
    'غاز',
  ]);
  if (BAD_ENTITY.has(foldArabicToken(key))) return null;
  return { key, display };
}

// ============================================================================
// DIMENSIONAL UNIT CONVERSION ALGEBRA (PURE FUNCTIONS, ZERO REGEX)
// ============================================================================

export function convertVolumeToCm3(value: number, rawUnit: string): { cm3: number; canonicalUnit: string } | null {
  if (!Number.isFinite(value) || value <= 0) return null;
  const u = foldArabicToken(rawUnit);
  if (
    u === 'cm3' ||
    u === 'cm³' ||
    u === 'cc' ||
    u === 'ml' ||
    u === 'milliliter' ||
    u === 'milliliters' ||
    u === 'millilitre' ||
    u === 'millilitres' ||
    u === 'سم3' ||
    u === 'سم³' ||
    u === 'مل' ||
    u === 'مليلتر'
  ) {
    return { cm3: value, canonicalUnit: 'cm³' };
  }
  if (u === 'l' || u === 'liter' || u === 'liters' || u === 'litre' || u === 'litres' || u === 'لتر' || u === 'لترات') {
    return { cm3: value * 1000, canonicalUnit: 'L' };
  }
  if (u === 'm3' || u === 'm³' || u === 'م3' || u === 'م³') {
    return { cm3: value * 1_000_000, canonicalUnit: 'm³' };
  }
  if (u === 'mm3' || u === 'mm³' || u === 'مم3' || u === 'مم³') {
    return { cm3: value * 0.001, canonicalUnit: 'mm³' };
  }
  return null;
}

export function convertMassToGrams(value: number, rawUnit: string): { grams: number; canonicalUnit: string } | null {
  if (!Number.isFinite(value) || value <= 0) return null;
  const u = foldArabicToken(rawUnit);
  if (u === 'g' || u === 'gm' || u === 'gram' || u === 'grams' || u === 'جم' || u === 'غرام' || u === 'جرام' || u === 'غ') {
    return { grams: value, canonicalUnit: 'g' };
  }
  if (u === 'kg' || u === 'kilogram' || u === 'kilograms' || u === 'كجم' || u === 'كغ' || u === 'كيلوغرام' || u === 'كيلوجرام') {
    return { grams: value * 1000, canonicalUnit: 'kg' };
  }
  if (u === 'mg' || u === 'milligram' || u === 'milligrams' || u === 'ملغ' || u === 'مجم') {
    return { grams: value * 0.001, canonicalUnit: 'mg' };
  }
  if (u === 't' || u === 'tonne' || u === 'tonnes' || u === 'ton' || u === 'tons' || u === 'طن') {
    return { grams: value * 1_000_000, canonicalUnit: 'tonne' };
  }
  return null;
}

export function convertTemperatureToCelsius(
  value: number,
  rawUnit: string
): { celsius: number; canonicalUnit: '°C' | 'K' | '°F' } | null {
  if (!Number.isFinite(value)) return null;
  const u = foldArabicToken(rawUnit);
  if (
    u === 'c' ||
    u === '°c' ||
    u === 'celsius' ||
    u === 'centigrade' ||
    u === 'مئويه' ||
    u === 'سيلزيوس' ||
    u === 'م' ||
    u === '°م'
  ) {
    if (value < -273.15) return null;
    return { celsius: value, canonicalUnit: '°C' };
  }
  if (u === 'k' || u === 'kelvin' || u === 'كلفن') {
    if (value < 0) return null;
    return { celsius: Number((value - 273.15).toFixed(2)), canonicalUnit: 'K' };
  }
  if (u === 'f' || u === '°f' || u === 'fahrenheit' || u === 'فهرنهايت') {
    const c = ((value - 32) * 5) / 9;
    if (c < -273.15) return null;
    return { celsius: Number(c.toFixed(2)), canonicalUnit: '°F' };
  }
  return null;
}

/**
 * Pure interval algebra for physical phase of matter at temperature `T` (°C)
 * given verified `melting_point` (°C) and/or `boiling_point` (°C).
 */
export function evaluatePhysicalPhase(params: {
  tempCelsius: number;
  meltingPointC?: number;
  boilingPointC?: number;
}):
  | { readonly status: 'PROVED'; readonly phase: PhysicalPhase | 'melting_transition' | 'boiling_transition'; readonly relation: string }
  | { readonly status: 'MISSING_DATA'; readonly missingAttrs: readonly ('melting_point' | 'boiling_point')[] } {
  const { tempCelsius: t, meltingPointC: mp, boilingPointC: bp } = params;
  const eps = 1e-6;

  if (mp !== undefined && t < mp - eps) {
    return { status: 'PROVED', phase: 'solid', relation: `${t}°C < melting_point(${mp}°C)` };
  }
  if (mp !== undefined && Math.abs(t - mp) <= eps) {
    return { status: 'PROVED', phase: 'melting_transition', relation: `${t}°C = melting_point(${mp}°C)` };
  }
  if (bp !== undefined && t > bp + eps) {
    return { status: 'PROVED', phase: 'gas', relation: `${t}°C > boiling_point(${bp}°C)` };
  }
  if (bp !== undefined && Math.abs(t - bp) <= eps) {
    return { status: 'PROVED', phase: 'boiling_transition', relation: `${t}°C = boiling_point(${bp}°C)` };
  }
  if (mp !== undefined && bp !== undefined && t > mp + eps && t < bp - eps) {
    return {
      status: 'PROVED',
      phase: 'liquid',
      relation: `melting_point(${mp}°C) < ${t}°C < boiling_point(${bp}°C)`,
    };
  }

  const missing: Array<'melting_point' | 'boiling_point'> = [];
  if (mp === undefined) missing.push('melting_point');
  if (bp === undefined) missing.push('boiling_point');
  return { status: 'MISSING_DATA', missingAttrs: missing };
}

// ============================================================================
// COMPARATIVE ADJECTIVE & ATTRIBUTE MAPPINGS (EN & AR)
// ============================================================================

interface AttrCompSpec {
  readonly attr: ParsedEntityCompareQuery['attr'];
  readonly direction: CompareDirection;
}

const EN_SINGLE_ADJ_TO_ATTR: Readonly<Record<string, AttrCompSpec>> = {
  denser: { attr: 'density', direction: 'gt' },
  heavier: { attr: 'mass', direction: 'gt' },
  lighter: { attr: 'mass', direction: 'lt' },
  larger: { attr: 'area', direction: 'gt' },
  bigger: { attr: 'area', direction: 'gt' },
  smaller: { attr: 'area', direction: 'lt' },
  higher: { attr: 'elevation', direction: 'gt' },
  taller: { attr: 'elevation', direction: 'gt' },
  lower: { attr: 'elevation', direction: 'lt' },
};

const EN_ATTR_NAME_MAP: Readonly<Record<string, ParsedEntityCompareQuery['attr']>> = {
  density: 'density',
  mass: 'mass',
  population: 'population',
  area: 'area',
  elevation: 'elevation',
  altitude: 'elevation',
  'melting point': 'melting_point',
  'boiling point': 'boiling_point',
  'atomic number': 'atomic_number',
};

const AR_ATTR_NAME_MAP: Readonly<Record<string, ParsedEntityCompareQuery['attr']>> = {
  كثافه: 'density',
  الكثافه: 'density',
  كتله: 'mass',
  الكتله: 'mass',
  سكان: 'population',
  السكان: 'population',
  'عدد السكان': 'population',
  مساحه: 'area',
  المساحه: 'area',
  ارتفاع: 'elevation',
  الارتفاع: 'elevation',
  'نقطه انصهار': 'melting_point',
  'نقطه الانصهار': 'melting_point',
  'درجه انصهار': 'melting_point',
  'درجه الانصهار': 'melting_point',
  'نقطه غليان': 'boiling_point',
  'نقطه الغليان': 'boiling_point',
  'درجه غليان': 'boiling_point',
  'درجه الغليان': 'boiling_point',
  'عدد ذري': 'atomic_number',
  'العدد الذري': 'atomic_number',
};

const AR_GT_WORDS = new Set(['اعلي', 'اكبر', 'اكثر', 'اثقل', 'اكثف']);
const AR_LT_WORDS = new Set(['اقل', 'اصغر', 'ادني', 'اخف']);

const EN_GT_WORDS = new Set(['higher', 'greater', 'larger', 'bigger', 'more']);
const EN_LT_WORDS = new Set(['lower', 'smaller', 'less']);

function matchAttrPhraseAt(
  tokensFolded: readonly string[],
  startIdx: number,
  isAr: boolean
): { attr: ParsedEntityCompareQuery['attr']; consumed: number } | null {
  const map = isAr ? AR_ATTR_NAME_MAP : EN_ATTR_NAME_MAP;
  if (startIdx + 1 < tokensFolded.length) {
    const two = `${tokensFolded[startIdx]} ${tokensFolded[startIdx + 1]}`;
    if (map[two]) return { attr: map[two], consumed: 2 };
  }
  const one = tokensFolded[startIdx];
  if (one && map[one]) return { attr: map[one], consumed: 1 };
  return null;
}

function splitEntityList(rawSlice: string): Array<{ key: string; display: string }> {
  const toks = tokenizeKeepingSeparators(rawSlice);
  const parts: string[] = [];
  let cur: string[] = [];
  const flush = () => {
    const joined = cur.join(' ').trim();
    if (joined) parts.push(joined);
    cur = [];
  };
  for (const t of toks) {
    const f = foldArabicToken(t);
    if (t === ',' || t === '،' || t === ':' || t === '?' || t === '؟' || t === '!' || f === 'or' || f === 'and' || f === 'ام' || f === 'او' || f === 'و') {
      flush();
    } else {
      cur.push(t);
    }
  }
  flush();

  const out: Array<{ key: string; display: string }> = [];
  const seen = new Set<string>();
  for (const p of parts) {
    const cleaned = cleanEntityPhrase(p);
    if (cleaned && !seen.has(cleaned.key)) {
      seen.add(cleaned.key);
      out.push(cleaned);
    }
  }
  return out;
}

// ============================================================================
// 1. PARSER FOR CROSS-ENTITY COMPARATIVE & SUPERLATIVE QUERIES (EN & AR)
// ============================================================================

export function parseEntityCompareQueryIR(
  rawText: string,
  language: IRLanguage
): ParsedEntityCompareQuery | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;
  const rawTokens = tokenizeKeepingSeparators(trimmed);
  const words = rawTokens.filter(
    (t) => t !== '?' && t !== '؟' && t !== '!' && t !== ';' && t !== '؛'
  );
  if (words.length < 4) return null;

  const folded = words.map((w) => foldArabicToken(w));

  // ---------- ENGLISH PATTERNS ----------
  if (language !== 'ar') {
    const first = folded[0];

    // Pattern E1: "Is <A> denser/larger/higher/heavier/lighter/smaller than <B>?"
    //             "Is <A> more/less dense/populous/massive than <B>?"
    if (first === 'is') {
      const thanIdx = folded.indexOf('than');
      if (thanIdx >= 3 && thanIdx < words.length - 1) {
        const rhsEnt = cleanEntityPhrase(words.slice(thanIdx + 1).join(' '));
        if (rhsEnt) {
          // Check "more/less <adj> than"
          const prev1 = folded[thanIdx - 1];
          const prev2 = thanIdx >= 4 ? folded[thanIdx - 2] : '';
          let attrSpec: AttrCompSpec | null = null;
          let lhsEnd = thanIdx - 1;

          if ((prev2 === 'more' || prev2 === 'less') && (prev1 === 'dense' || prev1 === 'populous' || prev1 === 'massive')) {
            const dir: CompareDirection = prev2 === 'more' ? 'gt' : 'lt';
            const attr: ParsedEntityCompareQuery['attr'] =
              prev1 === 'dense' ? 'density' : prev1 === 'populous' ? 'population' : 'mass';
            attrSpec = { attr, direction: dir };
            lhsEnd = thanIdx - 2;
          } else if (EN_SINGLE_ADJ_TO_ATTR[prev1]) {
            attrSpec = EN_SINGLE_ADJ_TO_ATTR[prev1];
            lhsEnd = thanIdx - 1;
          }

          if (attrSpec && lhsEnd > 1) {
            const lhsEnt = cleanEntityPhrase(words.slice(1, lhsEnd).join(' '));
            if (lhsEnt && lhsEnt.key !== rhsEnt.key) {
              return {
                kind: 'ENTITY_COMPARE_QUERY',
                mode: 'YES_NO',
                attr: attrSpec.attr,
                direction: attrSpec.direction,
                entities: [lhsEnt, rhsEnt],
                rawText: trimmed,
                language,
              };
            }
          }
        }
      }
    }

    // Pattern E2: "Does <A> have a higher/lower/larger/smaller <attr> than <B>?"
    if (first === 'does') {
      const haveIdx = folded.indexOf('have');
      const thanIdx = folded.indexOf('than');
      if (haveIdx >= 2 && thanIdx > haveIdx + 1 && thanIdx < words.length - 1) {
        const lhsEnt = cleanEntityPhrase(words.slice(1, haveIdx).join(' '));
        const rhsEnt = cleanEntityPhrase(words.slice(thanIdx + 1).join(' '));
        if (lhsEnt && rhsEnt && lhsEnt.key !== rhsEnt.key) {
          let cursor = haveIdx + 1;
          if (folded[cursor] === 'a' || folded[cursor] === 'an' || folded[cursor] === 'the') cursor++;
          const dirTok = folded[cursor];
          const direction: CompareDirection | null = EN_GT_WORDS.has(dirTok)
            ? 'gt'
            : EN_LT_WORDS.has(dirTok)
              ? 'lt'
              : null;
          if (direction) {
            const attrMatch = matchAttrPhraseAt(folded, cursor + 1, false);
            if (attrMatch && cursor + 1 + attrMatch.consumed === thanIdx) {
              return {
                kind: 'ENTITY_COMPARE_QUERY',
                mode: 'YES_NO',
                attr: attrMatch.attr,
                direction,
                entities: [lhsEnt, rhsEnt],
                rawText: trimmed,
                language,
              };
            }
          }
        }
      }
    }

    // Pattern E3: "Which is denser, gold or tungsten?" / "Which is more populous: Cairo or Riyadh?"
    //             "Which has a higher boiling point, ethanol or water?"
    if (first === 'which') {
      // Find comma or colon separating attribute spec from entity list, OR find `or` after attribute
      let attr: ParsedEntityCompareQuery['attr'] | null = null;
      let direction: CompareDirection | null = null;
      let listStartIdx = -1;

      if (folded[1] === 'is') {
        if ((folded[2] === 'more' || folded[2] === 'less') && folded[3]) {
          const adj = folded[3];
          if (adj === 'dense' || adj === 'populous' || adj === 'massive') {
            direction = folded[2] === 'more' ? 'gt' : 'lt';
            attr = adj === 'dense' ? 'density' : adj === 'populous' ? 'population' : 'mass';
            listStartIdx = 4;
          }
        } else if (EN_SINGLE_ADJ_TO_ATTR[folded[2]]) {
          attr = EN_SINGLE_ADJ_TO_ATTR[folded[2]].attr;
          direction = EN_SINGLE_ADJ_TO_ATTR[folded[2]].direction;
          listStartIdx = 3;
        }
      } else if (folded[1] === 'has') {
        let cursor = 2;
        if (folded[cursor] === 'a' || folded[cursor] === 'an' || folded[cursor] === 'the') cursor++;
        const dirTok = folded[cursor];
        direction = EN_GT_WORDS.has(dirTok) ? 'gt' : EN_LT_WORDS.has(dirTok) ? 'lt' : null;
        if (direction) {
          const attrMatch = matchAttrPhraseAt(folded, cursor + 1, false);
          if (attrMatch) {
            attr = attrMatch.attr;
            listStartIdx = cursor + 1 + attrMatch.consumed;
          }
        }
      }

      if (attr && direction && listStartIdx > 0 && listStartIdx < words.length) {
        if (words[listStartIdx] === ',' || words[listStartIdx] === ':') listStartIdx++;
        if (folded[listStartIdx] === 'between') listStartIdx++;
        const entities = splitEntityList(words.slice(listStartIdx).join(' '));
        if (entities.length >= 2 && entities.length <= 4) {
          return {
            kind: 'ENTITY_COMPARE_QUERY',
            mode: 'WHICH',
            attr,
            direction,
            entities,
            rawText: trimmed,
            language,
          };
        }
      }
    }
  }

  // ---------- ARABIC PATTERNS ----------
  if (language === 'ar' || language === 'mixed') {
    const first = folded[0];

    // Pattern A1: "أيهما أكثر كثافة: الذهب أم التنجستن؟" / "أيهما أعلى نقطة انصهار: الحديد أم الذهب؟"
    //             "أيهما أكبر مساحة: مصر أم فرنسا؟" / "أيهما أكثف: الذهب أم التنجستن؟"
    if (first === 'ايهما' || first === 'ايهم') {
      let direction: CompareDirection | null = null;
      let attr: ParsedEntityCompareQuery['attr'] | null = null;
      let listStartIdx = -1;

      const dTok = folded[1];
      if (dTok === 'اكثف') {
        direction = 'gt';
        attr = 'density';
        listStartIdx = 2;
      } else if (dTok === 'اثقل') {
        direction = 'gt';
        attr = 'mass';
        listStartIdx = 2;
      } else if (dTok === 'اخف') {
        direction = 'lt';
        attr = 'mass';
        listStartIdx = 2;
      } else if (AR_GT_WORDS.has(dTok) || AR_LT_WORDS.has(dTok)) {
        direction = AR_GT_WORDS.has(dTok) ? 'gt' : 'lt';
        let cursor = 2;
        if (folded[cursor] === 'في' || folded[cursor] === 'من' || folded[cursor] === 'حيث') cursor++;
        if (folded[cursor] === 'حيث') cursor++;
        const attrMatch = matchAttrPhraseAt(folded, cursor, true);
        if (attrMatch) {
          attr = attrMatch.attr;
          listStartIdx = cursor + attrMatch.consumed;
        } else if (dTok === 'اكبر' || dTok === 'اصغر') {
          attr = 'area';
          listStartIdx = 2;
        }
      }

      if (attr && direction && listStartIdx > 0 && listStartIdx < words.length) {
        if (words[listStartIdx] === ':' || words[listStartIdx] === ',' || words[listStartIdx] === '،') {
          listStartIdx++;
        }
        const entities = splitEntityList(words.slice(listStartIdx).join(' '));
        if (entities.length >= 2 && entities.length <= 4) {
          return {
            kind: 'ENTITY_COMPARE_QUERY',
            mode: 'WHICH',
            attr,
            direction,
            entities,
            rawText: trimmed,
            language: 'ar',
          };
        }
      }
    }

    // Pattern A2: "هل الذهب أكثر كثافة من التنجستن؟" / "هل مصر أكبر مساحة من فرنسا؟" / "هل التنجستن أكثف من الذهب؟"
    if (first === 'هل') {
      // Find comparative token (`اكثر`, `اعلي`, `اكبر`, `اقل`, `اصغر`, `اكثف`, `اثقل`, `اخف`)
      let compIdx = -1;
      for (let i = 2; i < folded.length - 1; i++) {
        if (AR_GT_WORDS.has(folded[i]) || AR_LT_WORDS.has(folded[i])) {
          compIdx = i;
          break;
        }
      }
      if (compIdx >= 2) {
        const minIdx = folded.indexOf('من', compIdx + 1);
        if (minIdx > compIdx && minIdx < words.length - 1) {
          const dTok = folded[compIdx];
          const direction: CompareDirection = AR_GT_WORDS.has(dTok) ? 'gt' : 'lt';
          const lhsEnt = cleanEntityPhrase(words.slice(1, compIdx).join(' '));
          const rhsEnt = cleanEntityPhrase(words.slice(minIdx + 1).join(' '));
          if (lhsEnt && rhsEnt && lhsEnt.key !== rhsEnt.key) {
            let attr: ParsedEntityCompareQuery['attr'] | null = null;
            if (compIdx + 1 === minIdx) {
              if (dTok === 'اكثف') attr = 'density';
              else if (dTok === 'اثقل' || dTok === 'اخف') attr = 'mass';
              else if (dTok === 'اكبر' || dTok === 'اصغر') attr = 'area';
              else if (dTok === 'اعلي') attr = 'elevation';
            } else {
              const attrMatch = matchAttrPhraseAt(folded, compIdx + 1, true);
              if (attrMatch && compIdx + 1 + attrMatch.consumed === minIdx) {
                attr = attrMatch.attr;
              }
            }
            if (attr) {
              return {
                kind: 'ENTITY_COMPARE_QUERY',
                mode: 'YES_NO',
                attr,
                direction,
                entities: [lhsEnt, rhsEnt],
                rawText: trimmed,
                language: 'ar',
              };
            }
          }
        }
      }
    }
  }

  return null;
}

// ============================================================================
// 2. PARSER FOR UNIT-AWARE SCIENTIFIC COMPOSITION & PHASE QUERIES (EN & AR)
// ============================================================================

function extractNumberAndUnitPair(
  words: readonly string[],
  startIdx: number
): { value: number; unit: string; consumed: number } | null {
  const first = words[startIdx];
  if (!first) return null;
  const parsed = parseLeadingNumberAndUnit(first);
  if (!parsed) return null;
  if (parsed.unitSuffix.length > 0) {
    // Handle e.g. "1600°C", "25cm³", "100g"
    // Also handle "1600°" followed by "C"
    if (parsed.unitSuffix === '°' && startIdx + 1 < words.length) {
      return { value: parsed.value, unit: `°${stripOuterPunctuation(words[startIdx + 1])}`, consumed: 2 };
    }
    return { value: parsed.value, unit: parsed.unitSuffix, consumed: 1 };
  }
  if (startIdx + 1 < words.length) {
    const next1 = stripOuterPunctuation(words[startIdx + 1]);
    const next1Fold = foldArabicToken(next1);
    // Handle "1600 degrees Celsius" or "1600 درجة مئوية"
    if (
      (next1Fold === 'degree' || next1Fold === 'degrees' || next1Fold === 'درجه' || next1Fold === 'درجات') &&
      startIdx + 2 < words.length
    ) {
      return {
        value: parsed.value,
        unit: stripOuterPunctuation(words[startIdx + 2]),
        consumed: 3,
      };
    }
    if (next1) {
      return { value: parsed.value, unit: next1, consumed: 2 };
    }
  }
  return null;
}

export function parseScientificComputeQueryIR(
  rawText: string,
  language: IRLanguage
): ParsedScientificComputeQuery | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;
  const rawTokens = tokenizeKeepingSeparators(trimmed);
  const words = rawTokens.filter(
    (t) => t !== '?' && t !== '؟' && t !== '!' && t !== ';' && t !== '؛'
  );
  if (words.length < 4) return null;
  const folded = words.map((w) => foldArabicToken(w));

  // ---------- 2A. POPULATION DENSITY (EN & AR) ----------
  // EN: "What is the population density of <entity>?" / "Compute population density of <entity>"
  if (language !== 'ar') {
    for (let i = 0; i < folded.length - 2; i++) {
      if (folded[i] === 'population' && folded[i + 1] === 'density' && (folded[i + 2] === 'of' || folded[i + 2] === 'in')) {
        const ent = cleanEntityPhrase(words.slice(i + 3).join(' '));
        if (ent) {
          return {
            kind: 'SCIENTIFIC_COMPUTE_QUERY',
            compute: {
              op: 'POPULATION_DENSITY',
              entityKey: ent.key,
              entityDisplay: ent.display,
            },
            rawText: trimmed,
            language,
          };
        }
      }
    }
  }
  // AR: "ما الكثافة السكانية لمصر؟" / "ما الكثافة السكانية في مصر؟" / "احسب الكثافة السكانية لمصر"
  if (language === 'ar' || language === 'mixed') {
    for (let i = 0; i < folded.length - 1; i++) {
      if (
        (folded[i] === 'الكثافه' || folded[i] === 'كثافه') &&
        (folded[i + 1] === 'السكانيه' || folded[i + 1] === 'سكانيه')
      ) {
        let cursor = i + 2;
        if (folded[cursor] === 'في' || folded[cursor] === 'ل' || folded[cursor] === 'لدوله' || folded[cursor] === 'لمدينه') {
          cursor++;
        }
        const ent = cleanEntityPhrase(words.slice(cursor).join(' '));
        if (ent) {
          return {
            kind: 'SCIENTIFIC_COMPUTE_QUERY',
            compute: {
              op: 'POPULATION_DENSITY',
              entityKey: ent.key,
              entityDisplay: ent.display,
            },
            rawText: trimmed,
            language: 'ar',
          };
        }
      }
    }
  }

  // ---------- 2B. MASS FROM DENSITY × VOLUME / VOLUME FROM MASS ÷ DENSITY ----------
  // EN: "What is the mass of 25 cm³ of tungsten?" / "What is the volume of 100 g of gold?"
  if (language !== 'ar') {
    const massIdx = folded.indexOf('mass');
    const volIdx = folded.indexOf('volume');

    if (massIdx >= 0 && folded[massIdx + 1] === 'of') {
      const qty = extractNumberAndUnitPair(words, massIdx + 2);
      if (qty) {
        const volConv = convertVolumeToCm3(qty.value, qty.unit);
        const ofIdx = massIdx + 2 + qty.consumed;
        if (volConv && folded[ofIdx] === 'of') {
          const ent = cleanEntityPhrase(words.slice(ofIdx + 1).join(' '));
          if (ent) {
            return {
              kind: 'SCIENTIFIC_COMPUTE_QUERY',
              compute: {
                op: 'MASS_FROM_DENSITY_VOLUME',
                entityKey: ent.key,
                entityDisplay: ent.display,
                volumeValue: qty.value,
                volumeUnit: volConv.canonicalUnit,
                volumeCm3: volConv.cm3,
              },
              rawText: trimmed,
              language,
            };
          }
        }
      }
    }

    if (volIdx >= 0 && folded[volIdx + 1] === 'of') {
      const qty = extractNumberAndUnitPair(words, volIdx + 2);
      if (qty) {
        const massConv = convertMassToGrams(qty.value, qty.unit);
        const ofIdx = volIdx + 2 + qty.consumed;
        if (massConv && folded[ofIdx] === 'of') {
          const ent = cleanEntityPhrase(words.slice(ofIdx + 1).join(' '));
          if (ent) {
            return {
              kind: 'SCIENTIFIC_COMPUTE_QUERY',
              compute: {
                op: 'VOLUME_FROM_MASS_DENSITY',
                entityKey: ent.key,
                entityDisplay: ent.display,
                massValue: qty.value,
                massUnit: massConv.canonicalUnit,
                massGrams: massConv.grams,
              },
              rawText: trimmed,
              language,
            };
          }
        }
      }
    }
  }

  // AR: "ما كتلة 25 سم³ من التنجستن؟" / "ما حجم 100 جم من الذهب؟"
  if (language === 'ar' || language === 'mixed') {
    const massIdx = folded.findIndex((t) => t === 'كتله' || t === 'الكتله');
    const volIdx = folded.findIndex((t) => t === 'حجم' || t === 'الحجم');

    if (massIdx >= 0) {
      const qty = extractNumberAndUnitPair(words, massIdx + 1);
      if (qty) {
        const volConv = convertVolumeToCm3(qty.value, qty.unit);
        const minIdx = massIdx + 1 + qty.consumed;
        if (volConv && folded[minIdx] === 'من') {
          const ent = cleanEntityPhrase(words.slice(minIdx + 1).join(' '));
          if (ent) {
            return {
              kind: 'SCIENTIFIC_COMPUTE_QUERY',
              compute: {
                op: 'MASS_FROM_DENSITY_VOLUME',
                entityKey: ent.key,
                entityDisplay: ent.display,
                volumeValue: qty.value,
                volumeUnit: volConv.canonicalUnit,
                volumeCm3: volConv.cm3,
              },
              rawText: trimmed,
              language: 'ar',
            };
          }
        }
      }
    }

    if (volIdx >= 0) {
      const qty = extractNumberAndUnitPair(words, volIdx + 1);
      if (qty) {
        const massConv = convertMassToGrams(qty.value, qty.unit);
        const minIdx = volIdx + 1 + qty.consumed;
        if (massConv && folded[minIdx] === 'من') {
          const ent = cleanEntityPhrase(words.slice(minIdx + 1).join(' '));
          if (ent) {
            return {
              kind: 'SCIENTIFIC_COMPUTE_QUERY',
              compute: {
                op: 'VOLUME_FROM_MASS_DENSITY',
                entityKey: ent.key,
                entityDisplay: ent.display,
                massValue: qty.value,
                massUnit: massConv.canonicalUnit,
                massGrams: massConv.grams,
              },
              rawText: trimmed,
              language: 'ar',
            };
          }
        }
      }
    }
  }

  // ---------- 2C. PHYSICAL PHASE AT TEMPERATURE (EN & AR) ----------
  // EN: "Is iron solid, liquid, or gas at 1600°C?"
  //     "Is iron liquid at 1600°C?" / "Is ethanol a gas at 100 C?"
  //     "What state is gold at 1200°C?" / "What is the state of iron at 1600°C?"
  if (language !== 'ar') {
    const atIdx = folded.lastIndexOf('at');
    if (atIdx >= 3 && atIdx < words.length - 1) {
      const tempQty = extractNumberAndUnitPair(words, atIdx + 1);
      if (tempQty) {
        const tempConv = convertTemperatureToCelsius(tempQty.value, tempQty.unit);
        if (tempConv) {
          // Case 1: "Is <entity> solid, liquid, or gas at <T>?" or "Is <entity> (a) solid/liquid/gas at <T>?"
          if (folded[0] === 'is') {
            const phaseTokenIdx = folded.findIndex(
              (t, idx) => idx >= 2 && idx < atIdx && (t === 'solid' || t === 'liquid' || t === 'gas')
            );
            if (phaseTokenIdx >= 2) {
              // Exclude optional "a" before phase word
              const entEnd = folded[phaseTokenIdx - 1] === 'a' ? phaseTokenIdx - 1 : phaseTokenIdx;
              const ent = cleanEntityPhrase(words.slice(1, entEnd).join(' '));
              if (ent) {
                const phasesInClause = new Set<PhysicalPhase>();
                for (let k = phaseTokenIdx; k < atIdx; k++) {
                  if (folded[k] === 'solid' || folded[k] === 'liquid' || folded[k] === 'gas') {
                    phasesInClause.add(folded[k] as PhysicalPhase);
                  }
                }
                const queriedPhase: PhysicalPhase | undefined =
                  phasesInClause.size === 1 ? Array.from(phasesInClause)[0] : undefined;
                return {
                  kind: 'SCIENTIFIC_COMPUTE_QUERY',
                  compute: {
                    op: 'PHASE_AT_TEMPERATURE',
                    entityKey: ent.key,
                    entityDisplay: ent.display,
                    tempValue: tempQty.value,
                    tempUnit: tempConv.canonicalUnit,
                    tempCelsius: tempConv.celsius,
                    queriedPhase,
                  },
                  rawText: trimmed,
                  language,
                };
              }
            }
          }

          // Case 2: "What state/phase is <entity> at <T>?" or "What is the state/phase of <entity> at <T>?"
          if (folded[0] === 'what') {
            const stateIdx = folded.findIndex((t, idx) => idx > 0 && idx < atIdx && (t === 'state' || t === 'phase'));
            if (stateIdx > 0) {
              let entStart = stateIdx + 1;
              if (folded[entStart] === 'of' && folded[entStart + 1] === 'matter') entStart += 2;
              if (folded[entStart] === 'is' || folded[entStart] === 'of') entStart++;
              let entEnd = atIdx;
              if (folded[entEnd - 1] === 'in') entEnd--;
              const ent = cleanEntityPhrase(words.slice(entStart, entEnd).join(' '));
              if (ent) {
                return {
                  kind: 'SCIENTIFIC_COMPUTE_QUERY',
                  compute: {
                    op: 'PHASE_AT_TEMPERATURE',
                    entityKey: ent.key,
                    entityDisplay: ent.display,
                    tempValue: tempQty.value,
                    tempUnit: tempConv.canonicalUnit,
                    tempCelsius: tempConv.celsius,
                  },
                  rawText: trimmed,
                  language,
                };
              }
            }
          }
        }
      }
    }
  }

  // AR: "ما حالة الحديد عند 1600 درجة مئوية؟" / "هل الحديد صلب أم سائل أم غاز عند 1600°C؟" / "هل الحديد سائل عند 1600°C؟"
  if (language === 'ar' || language === 'mixed') {
    const indIdx = folded.lastIndexOf('عند');
    if (indIdx >= 2 && indIdx < words.length - 1) {
      let tempStart = indIdx + 1;
      if (folded[tempStart] === 'درجه' && folded[tempStart + 1] === 'حراره') tempStart += 2;
      else if (folded[tempStart] === 'حراره') tempStart += 1;
      const tempQty = extractNumberAndUnitPair(words, tempStart);
      if (tempQty) {
        const tempConv = convertTemperatureToCelsius(tempQty.value, tempQty.unit);
        if (tempConv) {
          const arPhaseMap: Record<string, PhysicalPhase> = {
            صلب: 'solid',
            صلبه: 'solid',
            سائل: 'liquid',
            سائله: 'liquid',
            غاز: 'gas',
            غازي: 'gas',
            غازيه: 'gas',
          };
          if (folded[0] === 'هل') {
            const phaseIdx = folded.findIndex((t, idx) => idx >= 2 && idx < indIdx && Boolean(arPhaseMap[t]));
            if (phaseIdx >= 2) {
              const ent = cleanEntityPhrase(words.slice(1, phaseIdx).join(' '));
              if (ent) {
                const phases = new Set<PhysicalPhase>();
                for (let k = phaseIdx; k < indIdx; k++) {
                  if (arPhaseMap[folded[k]]) phases.add(arPhaseMap[folded[k]]);
                }
                const queriedPhase = phases.size === 1 ? Array.from(phases)[0] : undefined;
                return {
                  kind: 'SCIENTIFIC_COMPUTE_QUERY',
                  compute: {
                    op: 'PHASE_AT_TEMPERATURE',
                    entityKey: ent.key,
                    entityDisplay: ent.display,
                    tempValue: tempQty.value,
                    tempUnit: tempConv.canonicalUnit,
                    tempCelsius: tempConv.celsius,
                    queriedPhase,
                  },
                  rawText: trimmed,
                  language: 'ar',
                };
              }
            }
          }
          if (folded[0] === 'ما' && (folded[1] === 'حاله' || folded[1] === 'الحاله')) {
            const ent = cleanEntityPhrase(words.slice(2, indIdx).join(' '));
            if (ent) {
              return {
                kind: 'SCIENTIFIC_COMPUTE_QUERY',
                compute: {
                  op: 'PHASE_AT_TEMPERATURE',
                  entityKey: ent.key,
                  entityDisplay: ent.display,
                  tempValue: tempQty.value,
                  tempUnit: tempConv.canonicalUnit,
                  tempCelsius: tempConv.celsius,
                },
                rawText: trimmed,
                language: 'ar',
              };
            }
          }
        }
      }
    }
  }

  return null;
}

export function formatPhaseLabel(
  phase: PhysicalPhase | 'melting_transition' | 'boiling_transition',
  language: IRLanguage
): string {
  if (language === 'ar') {
    if (phase === 'solid') return 'صلب';
    if (phase === 'liquid') return 'سائل';
    if (phase === 'gas') return 'غاز';
    if (phase === 'melting_transition') return 'عند نقطة الانصهار';
    return 'عند نقطة الغليان';
  }
  if (phase === 'melting_transition') return 'at its melting transition point';
  if (phase === 'boiling_transition') return 'at its boiling transition point';
  return phase;
}

export function formatSmartNumber(n: number): string {
  if (!Number.isFinite(n)) return String(n);
  if (Math.abs(n) >= 1000 && Number.isInteger(n)) return n.toLocaleString('en-US');
  if (Number.isInteger(n)) return String(n);
  return Number(n.toFixed(4)).toString();
}
