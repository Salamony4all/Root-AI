import {
  composeFluentTextFromSoilAtoms,
  type AlgebraicClauseSpec,
  type AlgebraicTextBundle,
  type BalaghaRegister,
} from './algebraicTextGenerator';
import {
  BILINGUAL_DICTIONARY_ENTRIES,
  EXPANDED_BILINGUAL_ENTITIES,
  EXPANDED_BILINGUAL_VERBS,
  EXTENDED_PROPER_AND_COMMON_NOUNS,
} from './dictionary';
import {
  normalizeNumerals,
  parseQuantity,
  rationalToString,
  type DimVector,
} from './exactAlgebraSolver';
import { compileSoilClaims, normalizeSoilKey, soilRootOf, type SoilAtom } from './soilIr';
import { stripDiacritics } from './unzipper';

/**
 * Meaning-preserving round-trip equivalence verifier.
 *
 * Source and target surface text (English, Arabic, or a Balagha
 * register shift) are each compiled into a canonical Arabic
 * Root×Wazn semantic signature; the signatures are then diffed
 * structurally. `equivalent` is true ONLY when every source clause
 * maps to a target clause with zero drift in polarity, quantifier,
 * modality, roles, predicate, exact numeric/unit value, and temporal
 * anchor. Growth is never verified: `verified: false` throughout —
 * the human verifier decides.
 */

export type RelationKind =
  | 'ACTION' | 'CAUSATIVE' | 'RESULTANT' | 'IS_A' | 'PART_OF' | 'CONTAINS'
  | 'BEFORE' | 'ATTR_VALUE' | 'COMPARATIVE' | 'OBLIGATION' | 'PROHIBITION'
  | 'PROPERTY' | 'CLAUSE';

export type Quantifier = 'all' | 'some' | 'none' | 'most' | 'unspecified';
export type Modality = 'must' | 'must_not' | 'may' | 'should' | 'none';

export interface NumericClaim {
  raw: string;
  /** Exact BigInt rational in base units, e.g. "1500" for 1.5 km. */
  value: string;
  dim: DimVector;
  unit?: string;
  currencyCode?: string;
}

export interface SemanticFrame {
  id: string;
  clause: string;
  root: string;
  wazn: string;
  relation: RelationKind;
  predicate: string;
  agent?: string;
  patient?: string;
  location?: string;
  /** Cross-lingual root keys for agent/patient (Arabic root algebra). */
  agentRoot?: string;
  patientRoot?: string;
  polarity: 'POSITIVE' | 'NEGATIVE';
  quantifier: Quantifier;
  modality: Modality;
  numeric: NumericClaim[];
  temporal: string[];
}

export interface SemanticSignature {
  text: string;
  frames: SemanticFrame[];
  verified: false;
}

export type SemanticDiffKind =
  | 'dropped_negation' | 'polarity_flip' | 'quantifier_drift' | 'modality_drift'
  | 'numeric_or_unit_drift' | 'temporal_drift' | 'role_swap' | 'predicate_drift'
  | 'missing_clause' | 'invented_clause';

export interface SemanticDiff {
  kind: SemanticDiffKind;
  detail: string;
  detailAr: string;
  sourceClause?: string;
  targetClause?: string;
}

export interface EquivalenceResult {
  equivalent: boolean;
  /** Number of semantic diffs; 0 only when equivalent. */
  semanticDiff: number;
  diffs: SemanticDiff[];
  source: SemanticSignature;
  target: SemanticSignature;
  summaryEn: string;
  summaryAr: string;
  verified: false;
}

export interface RegisterProof {
  register: BalaghaRegister;
  arabicText: string;
  englishText: string;
  diffsAr: SemanticDiff[];
  diffsEn: SemanticDiff[];
  semanticDiff: number;
}

export interface RewriteProof {
  bundle: AlgebraicTextBundle | null;
  source: SemanticSignature;
  registers: RegisterProof[];
  equivalent: boolean;
  semanticDiff: number;
  summaryEn: string;
  summaryAr: string;
  verified: false;
}

// ---------------------------------------------------------------------------
// Cross-lingual root keys: English gloss/verb -> Arabic root, Arabic
// surface -> root. Root is the canonical IR key; surface keys are kept
// alongside so same-language matching stays exact.
// ---------------------------------------------------------------------------

const EN_TO_ROOT = new Map<string, string>();
const EN_VERB_FORMS = new Set<string>();
const AR_TO_ROOT = new Map<string, string>();
function stripAr(s: string): string {
  return stripDiacritics(s).replace(/[ً-ٰٟ]/g, '').replace(/ـ/g, '').trim();
}
for (const v of EXPANDED_BILINGUAL_VERBS) {
  for (const f of v.englishForms) { EN_VERB_FORMS.add(f.toLowerCase()); if (!EN_TO_ROOT.has(f.toLowerCase())) EN_TO_ROOT.set(f.toLowerCase(), v.root); }
  if (v.egressBase && !EN_TO_ROOT.has(v.egressBase.toLowerCase())) EN_TO_ROOT.set(v.egressBase.toLowerCase(), v.root);
}
for (const e of BILINGUAL_DICTIONARY_ENTRIES) {
  const ar = stripAr(e.arabicSurface).replace(/^(ال)/, '');
  if (ar && !AR_TO_ROOT.has(ar)) AR_TO_ROOT.set(ar, e.root);
  for (const g of e.englishGlosses) {
    const w = g.toLowerCase().trim();
    if (/^[a-z]+$/.test(w) && !EN_TO_ROOT.has(w)) EN_TO_ROOT.set(w, e.root);
  }
}
for (const e of EXTENDED_PROPER_AND_COMMON_NOUNS) {
  if (!e.surface || !e.root) continue;
  const ar = stripAr(e.surface).replace(/^(ال)/, '');
  if (ar && !AR_TO_ROOT.has(ar)) AR_TO_ROOT.set(ar, e.root);
  for (const g of (e.gloss ?? '').split('/')) {
    const w = g.toLowerCase().trim();
    if (/^[a-z]+$/.test(w) && !EN_TO_ROOT.has(w)) EN_TO_ROOT.set(w, e.root);
  }
}
for (const e of EXPANDED_BILINGUAL_ENTITIES) {
  // Proper names: English alias and Arabic surface share one root key.
  if (!e.properSurface) continue;
  const ar = stripAr(e.properSurface).replace(/^(ال)/, '');
  const key = soilRootOf(ar);
  if (ar && !AR_TO_ROOT.has(ar)) AR_TO_ROOT.set(ar, key);
  for (const alias of e.englishAliases) {
    if (!EN_TO_ROOT.has(alias.toLowerCase())) EN_TO_ROOT.set(alias.toLowerCase(), key);
  }
}

const EN_STOP = new Set(['the', 'a', 'an', 'this', 'that', 'these', 'those', 'its', 'it', 'of', 'to', 'in', 'on', 'at', 'for', 'with', 'by', 'from', 'as', 'is', 'are', 'was', 'were', 'be', 'been', 'being']);
const AR_STOP = new Set(['ال', 'في', 'من', 'إلى', 'الى', 'على', 'عن', '(?:أن|ان)', 'ان', '(?:إن|ان)', 'هو', 'هي', 'كان', 'كانت', 'يكون', 'ذو', 'ذات']);

function lemmaEn(w: string): string {
  const x = w.toLowerCase().replace(/[^a-z-]/g, '');
  if (/ies$/.test(x) && x.length > 4) return x.replace(/ies$/, 'y');
  if (/(sses|shes|ches|xes|zes)$/.test(x)) return x.slice(0, -2);
  if (/s$/.test(x) && !/(ss|us|is)$/.test(x) && x.length > 3) return x.slice(0, -1);
  return x;
}
function verbLemmaEn(w: string): string {
  let x = w.toLowerCase().replace(/[^a-z-]/g, '');
  const irregular: Record<string, string> = {
    wrote: 'write', written: 'write', sent: 'send', paid: 'pay', bought: 'buy',
    brought: 'bring', taught: 'teach', gave: 'give', given: 'give', took: 'take',
    taken: 'take', made: 'make', did: 'do', done: 'do', went: 'go', gone: 'go',
    became: 'become', kept: 'keep', held: 'hold', left: 'leave', met: 'meet',
    read: 'read', said: 'say', told: 'tell', found: 'find', built: 'build',
  };
  if (irregular[x]) return irregular[x];
  if (/ied$/.test(x)) x = x.replace(/ied$/, 'y');
  else if (/ing$/.test(x) && x.length > 5) x = x.replace(/ing$/, '').replace(/(.)\1$/, '$1');
  else if (/ed$/.test(x) && x.length > 4) x = x.replace(/ed$/, '').replace(/(.)\1$/, '$1');
  else x = lemmaEn(x);
  // share/sharing -> shar -> share; approve/approved -> approv -> approve
  if (EN_TO_ROOT.has(`${x}e`) && !EN_TO_ROOT.has(x)) x = `${x}e`;
  return x;
}

function cleanEntity(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  let s = stripAr(raw).replace(/[.,;:!?؟،؛"“”'()[\]]/g, ' ').replace(/\s+/g, ' ').trim();
  s = s.replace(/^(?:indeed|notably|precisely|strictly speaking|specifically|moreover|furthermore|consequently|ultimately|because of this|since|only)\b[,\s]*/i, '');
  s = s.replace(/^(?:وَمِنْ ثَمَّ|ومن ثم|وَبِسَبَبِ ذَلِكَ|وبسبب ذلك|وَكَذَلِكَ|وكذلك|وَفِي النِّهَايَةِ|وفي النهاية|إِذْ|اذ)\s+/, '');
  const toks = s.split(' ').filter(Boolean).filter((t) => {
    const low = t.toLowerCase();
    if (EN_STOP.has(low) || AR_STOP.has(t)) return false;
    if (/^(all|every|each|some|any|none|most|كل|جميع|كافة|بعض|معظم)$/i.test(t)) return false;
    if (/^(must|shall|should|may|can|could|not|never|no|يجب|يلزم|يجوز|يمكن|يحظر|يمنع|ممنوع|لا|لم|لن|ليس|ليست)$/i.test(t)) return false;
    return true;
  }).map((t) => (/^[A-Za-z-]+$/.test(t) ? lemmaEn(t) : t.replace(/^لل/, 'ال').replace(/^[لب](?=ال)/, '').replace(/^ال/, '').replace(/[ً-ٟ]$/g, '')));
  const key = toks.join('_').toLowerCase();
  return key || undefined;
}

function rootKeyOf(entity: string | undefined): string | undefined {
  if (!entity) return undefined;
  const parts = entity.split('_').map((t) => {
    if (/[؀-ۿ]/.test(t)) return AR_TO_ROOT.get(t) ?? soilRootOf(t);
    return EN_TO_ROOT.get(t) ?? EN_TO_ROOT.get(verbLemmaEn(t)) ?? t;
  });
  return parts.join('_');
}

function entityMatch(a: string | undefined, aRoot: string | undefined, b: string | undefined, bRoot: string | undefined): boolean {
  if (!a || !b) return false;
  if (a === b) return true;
  // containment: "data" vs "personal_data" is a scope change, not a match,
  // unless one side is a single token contained as head (last token).
  const ah = a.split('_').pop(); const bh = b.split('_').pop();
  if (ah && ah === bh && (a.split('_').length === 1 || b.split('_').length === 1)) return true;
  return Boolean(aRoot && bRoot && aRoot === bRoot);
}

// ---------------------------------------------------------------------------
// Clause-level feature extraction
// ---------------------------------------------------------------------------

function splitClauses(text: string): string[] {
  return text
    .split(/\n+|(?<=[.!?؟؛;])\s+|؛|;/)
    .map((c) => c.replace(/^[•\-*]\s*/, '').replace(/[.!?؟]+$/, '').trim())
    .filter((c) => c.length > 1);
}

function stripDiscourse(clause: string): string {
  let s = clause.trim();
  s = s.replace(/^(?:indeed|notably|precisely|strictly speaking|specifically|moreover|furthermore|consequently|ultimately|because of this|since|therefore|however|in addition)\b[,\s]*/i, '');
  s = s.replace(/^(?:وَمِنْ ثَمَّ|ومن ثم|وَبِسَبَبِ ذَلِكَ|وبسبب ذلك|وَكَذَلِكَ|وكذلك|وَفِي النِّهَايَةِ|وفي النهاية|إِذْ|لِذَلِكَ|لذلك|ثُمَّ|ثم)\s+/, '');
  // Balagha clefts are register, not meaning: "it is specifically X that VERBs Y"
  s = s.replace(/^it is specifically (.+?) that /i, '$1 ');
  s = s.replace(/^it is (.+?) that /i, '$1 ');
  s = s.replace(/^only (?=[A-Z])/i, '');
  return s.trim();
}

function detectModality(clause: string): Modality {
  const s = stripAr(clause);
  if (/\b(?:must not|shall not|may not|mustn't|is prohibited|are prohibited|is forbidden|are forbidden|not allowed|not permitted|prohibited from|forbidden from)\b/i.test(s)
    || /(?:يحظر|يُحظر|يمنع|يُمنع|ممنوع|محظور|لا يجوز|يجب ألا|يجب (?:أن|ان) لا|يلزم ألا)/.test(s)) return 'must_not';
  if (/\b(?:must|shall|required to|obliged to|obligated to|has to|have to|is required|are required)\b/i.test(s)
    || /(?:يجب|يلزم|وجب|يتعين|على .+ (?:أن|ان))/.test(s)) return 'must';
  if (/\b(?:should|ought to|recommended)\b/i.test(s) || /(?:ينبغي|يستحسن)/.test(s)) return 'should';
  if (/\b(?:may|can|could|allowed to|permitted to|is allowed|are allowed)\b/i.test(s)
    || /(?:يجوز|يمكن|يسمح|مسموح|جائز)/.test(s)) return 'may';
  return 'none';
}

function detectQuantifier(clause: string): Quantifier {
  const s = stripAr(clause);
  if (/\b(?:no one|nobody|none of|no \w+ (?:may|must|shall|can|is|are))\b/i.test(s) || /(?:لا أحد|لا احد|لا شيء)/.test(s)) return 'none';
  if (/\b(?:all|every|each|any and all)\b/i.test(s) || /(?:^|\s)(?:كل|جميع|كافة|كلّ)(?:\s|$)/.test(s)) return 'all';
  if (/\b(?:most|majority)\b/i.test(s) || /(?:معظم|أغلب|اغلب)/.test(s)) return 'most';
  if (/\b(?:some|several|certain)\b/i.test(s) || /(?:^|\s)(?:بعض)(?:\s|$)/.test(s)) return 'some';
  return 'unspecified';
}

function detectPolarity(clause: string, modality: Modality): 'POSITIVE' | 'NEGATIVE' {
  const s = stripAr(clause);
  if (modality === 'must_not') return 'NEGATIVE';
  if (/\b(?:not|never|n't|no longer|by no means)\b/i.test(s)) return 'NEGATIVE';
  // Arabic negation particles; ما...(?:إلا|الا) (qasr) is affirmative restriction.
  if (/ما\s+.+\s+(?:إلا|الا)/.test(s)) return 'POSITIVE';
  if (/(?:^|\s)(?:لا|لم|لن|ليس|ليست|غير|دون)(?:\s|$)/.test(s) && !/لا أحد|لا احد/.test(s)) return 'NEGATIVE';
  if (/(?:^|\s)ما\s+[\u0621-\u064A]+/.test(s) && !/ما\s+.+\s+(?:إلا|الا)/.test(s)) return 'NEGATIVE';
  return 'POSITIVE';
}

const UNIT_WORDS = [
  'km/h', 'm/s', 'kg/m^3', 'kg/m3', 'm^2', 'm2', 'm^3', 'm3', 'km', 'cm', 'mm', 'kg', 'mg',
  'meters', 'metres', 'meter', 'metre', 'kilometers', 'kilometres', 'centimeters', 'millimeters',
  'seconds', 'second', 'minutes', 'minute', 'hours', 'hour', 'days', 'day', 'weeks', 'week',
  'months', 'month', 'years', 'year', 'liters', 'litres', 'liter', 'litre', 'ml', 'grams', 'gram',
  'tonnes', 'tons', 'ton', 'usd', 'eur', 'sar', 'omr', 'aed', 'kwd', 'dollars', 'euros', 'riyals', 'dirhams',
  'percent', '%', 'm', 'g', 't', 'l', 's', 'h',
  'كم/ساعة', 'م/ث', 'كجم/م3', 'كم', 'متر', 'أمتار', 'امتار', 'سم', 'ملم', 'كجم', 'جرام', 'غرام',
  'ثانية', 'ثوان', 'دقيقة', 'دقائق', 'ساعة', 'ساعات', 'يوم', 'أيام', 'ايام', 'أسبوع', 'اسبوع',
  'شهر', 'أشهر', 'سنة', 'سنوات', 'عام', 'لتر', 'مل', 'ريال', 'درهم', 'دينار', 'دولار', 'يورو', '٪',
];
const UNIT_RE = UNIT_WORDS.slice().sort((a, b) => b.length - a.length)
  .map((u) => u.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');

function extractNumeric(clause: string): NumericClaim[] {
  const s = normalizeNumerals(stripAr(clause));
  const out: NumericClaim[] = [];
  const re = new RegExp(`(-?\\d+\\s*\\/\\s*\\d+|-?\\d+(?:\\.\\d+)?)\\s*(${UNIT_RE})?(?![\\p{L}\\p{N}])`, 'giu');
  let m: RegExpExecArray | null;
  while ((m = re.exec(s)) !== null) {
    const rawNum = m[1].replace(/\s+/g, '');
    const unit = m[2]?.trim();
    // bare 4-digit years are temporal anchors, handled separately
    if (!unit && /^(?:19|20)\d{2}$/.test(rawNum)) continue;
    try {
      const q = parseQuantity(unit ? `${rawNum} ${unit}` : rawNum);
      out.push({
        raw: m[0].trim(), value: rationalToString(q.value), dim: q.dim,
        ...(q.unit ? { unit: q.unit } : {}),
        ...(q.currencyCode ? { currencyCode: q.currencyCode } : {}),
      });
    } catch {
      out.push({ raw: m[0].trim(), value: rawNum, dim: [0, 0, 0, 0, 0] });
    }
  }
  return out;
}

function extractTemporal(clause: string): string[] {
  const s = stripAr(clause);
  const out: string[] = [];
  for (const m of s.matchAll(/\b\d{4}-\d{2}-\d{2}\b/g)) out.push(m[0]);
  for (const m of s.matchAll(/(?:in|by|before|after|عام|سنة)\s+((?:19|20)\d{2})\b/gi)) out.push(`year:${m[1]}`);
  if (/\b(?:within|deadline|no later than)\b/i.test(s) || /(?:خلال|في موعد أقصاه|قبل انتهاء)/.test(s)) out.push('deadline');
  if (/\b(?:daily|every day)\b/i.test(s) || /يوميا|يومياً/.test(s)) out.push('daily');
  if (/\b(?:monthly|every month)\b/i.test(s) || /شهريا|شهرياً/.test(s)) out.push('monthly');
  if (/\b(?:annually|yearly|every year)\b/i.test(s) || /سنويا|سنوياً/.test(s)) out.push('annually');
  return [...new Set(out)];
}

// ---------------------------------------------------------------------------
// Frame extraction per clause
// ---------------------------------------------------------------------------

interface FrameDraft {
  relation: RelationKind; predicate: string; root: string; wazn: string;
  agent?: string; patient?: string; location?: string;
}

const REL_WAZN: Record<string, string> = {
  ACTION: 'FORM_I_ACTION', CAUSATIVE: 'FORM_IV_CAUSATIVE', RESULTANT: 'FORM_VII_RESULTANT',
  IS_A: 'IS_A', PART_OF: 'IS_A', CONTAINS: 'IS_A', BEFORE: 'FORM_I_ACTION',
  ATTR_VALUE: 'ATTR_VALUE', COMPARATIVE: 'COMPARATIVE', OBLIGATION: 'FORM_IV_CAUSATIVE',
  PROHIBITION: 'FORM_IV_CAUSATIVE', PROPERTY: 'PROPERTY', CLAUSE: 'FORM_I_ACTION',
};

function draft(relation: RelationKind, predicate: string, agent?: string, patient?: string, root?: string): FrameDraft {
  return {
    relation, predicate, wazn: REL_WAZN[relation],
    root: root ?? rootKeyOf(predicate)?.split('_')[0] ?? soilRootOf(predicate),
    agent: cleanEntity(agent), patient: cleanEntity(patient),
  };
}

const AR_VERB_REL: [RegExp, RelationKind, string, string][] = [
  [/^(?:يسبب|تسبب|سبّب|سبب|يؤدي إلى|تؤدي إلى|ينتج عنه|تنتج عنها)$/, 'CAUSATIVE', 'causes', 'س-ب-ب'],
  [/^(?:يمنع|تمنع|يحول دون)$/, 'CAUSATIVE', 'prevents', 'م-ن-ع'],
  [/^(?:يزيد|تزيد|يرفع|ترفع)$/, 'CAUSATIVE', 'increases', 'ز-ي-د'],
  [/^(?:يقلل|تقلل|يخفض|تخفض|ينقص|تنقص)$/, 'CAUSATIVE', 'decreases', 'ق-ل-ل'],
  [/^(?:يحتوي|تحتوي|يضم|تضم|يشمل|تشمل)$/, 'CONTAINS', 'contains', 'ح-و-ي'],
  [/^(?:يعتمد على|تعتمد على)$/, 'ACTION', 'depends_on', 'ع-م-د'],
];

function extractFrame(clauseRaw: string, modality: Modality): FrameDraft {
  const clause = stripDiscourse(clauseRaw);
  const s = stripAr(clause);
  let m: RegExpMatchArray | null;

  // --- Obligation / prohibition, English passive: X must be VERBed by Y
  if ((m = s.match(/^(.+?)\s+(?:must|shall|should|may|can)\s+(?:not\s+)?be\s+([a-z]+(?:ed|en))\s+by\s+(.+)$/i))) {
    const verb = verbLemmaEn(m[2]);
    return draft(modality === 'must_not' ? 'PROHIBITION' : 'OBLIGATION', verb, m[3], m[1], EN_TO_ROOT.get(verb));
  }
  // --- English: X is prohibited/forbidden from VERBing Y
  if ((m = s.match(/^(.+?)\s+(?:is|are)\s+(?:prohibited|forbidden|not allowed|not permitted)\s+from\s+([a-z]+ing)\s*(.*)$/i))) {
    const verb = verbLemmaEn(m[2]);
    return draft('PROHIBITION', verb, m[1], m[3] || undefined, EN_TO_ROOT.get(verb));
  }
  // --- English obligation active: X must/may/shall/should (not) VERB Y
  if ((m = s.match(/^(.+?)\s+(?:must|shall|should|may|can|could|has to|have to|is required to|are required to|is allowed to|are allowed to)\s+(?:not\s+)?([a-z]+)\s*(.*)$/i))
    && !/^(be|have)$/i.test(m[2])) {
    const verb = verbLemmaEn(m[2]);
    const patient = (m[3] ?? '').replace(/\s+(?:within|before|after|by|in|on|at)\s+.*$/i, '');
    return draft(modality === 'must_not' ? 'PROHIBITION' : 'OBLIGATION', verb, m[1], patient || undefined, EN_TO_ROOT.get(verb));
  }
  // --- Arabic obligation: يجب على X (?:أن|ان) VERB Y / يحظر على X VERB Y / يجوز لX (?:أن|ان)...
  if ((m = s.match(/^(?:يجب|يلزم|يتعين)\s+على\s+(.+?)\s+(?:أن|ان)\s+(\S+)\s*(.*)$/))) {
    return draft('OBLIGATION', m[2], m[1], m[3] || undefined, soilRootOf(m[2]));
  }
  if ((m = s.match(/^(?:يحظر|يُحظر|يمنع|يُمنع|ممنوع|محظور)\s+على\s+(.+?)\s+(?:(?:أن|ان)\s+)?(\S+)\s*(.*)$/))) {
    return draft('PROHIBITION', m[2], m[1], m[3] || undefined, soilRootOf(m[2]));
  }
  if ((m = s.match(/^(?:يجوز|يمكن|يسمح)\s+لـ?\s*(.+?)\s+(?:أن|ان)\s+(\S+)\s*(.*)$/))) {
    return draft('OBLIGATION', m[2], m[1], m[3] || undefined, soilRootOf(m[2]));
  }
  // Arabic obligation with masdar, no (?:أن|ان): يجب على X حماية Y / يجوز للX حماية Y
  if ((m = s.match(/^(?:يجب|يلزم|يتعين)\s+على\s+(\S+)\s+(\S+)\s*(.*)$/))) {
    return draft('OBLIGATION', m[2], m[1], m[3] || undefined, soilRootOf(m[2]));
  }
  if ((m = s.match(/^(?:يحظر|يمنع|ممنوع|محظور)\s+على\s+(\S+)\s+(\S+)\s*(.*)$/))) {
    return draft('PROHIBITION', m[2], m[1], m[3] || undefined, soilRootOf(m[2]));
  }
  if ((m = s.match(/^(?:يجوز|يمكن|يسمح)\s+ل(\S+)\s+(\S+)\s*(.*)$/))) {
    return draft('OBLIGATION', m[2], m[1], m[3] || undefined, soilRootOf(m[2]));
  }
  if ((m = s.match(/^(.+?)\s+(?:يجب|يلزم)\s+(?:ألا|(?:أن|ان) لا|(?:أن|ان))\s+(\S+)\s*(.*)$/))) {
    return draft(modality === 'must_not' ? 'PROHIBITION' : 'OBLIGATION', m[2], m[1], m[3] || undefined, soilRootOf(m[2]));
  }

  // --- Temporal before/after
  if ((m = s.match(/^(.+?)(?:\s+(?:happened|occurred|came|was|took place))?\s+(before|after)\s+(.+)$/i))
    && !/\b(?:is|are)\s+(?:less|more)\b/i.test(s) && !/\d/.test(m[3])) {
    const pred = m[2].toLowerCase();
    // canonicalise after -> before with swapped roles
    return pred === 'before'
      ? draft('BEFORE', 'before', m[1], m[3], 'ق-ب-ل')
      : draft('BEFORE', 'before', m[3], m[1], 'ق-ب-ل');
  }
  if ((m = s.match(/^(.+?)(?:\s+(?:حدث|وقع|كان|كانت))?\s+(قبل|بعد)\s+(.+)$/)) && !/\d/.test(m[3])) {
    return m[2] === 'قبل'
      ? draft('BEFORE', 'before', m[1], m[3], 'ق-ب-ل')
      : draft('BEFORE', 'before', m[3], m[1], 'ق-ب-ل');
  }

  // --- Causative / antonym causal, English
  if ((m = s.match(/^(.+?)\s+(?:does not|do not|did not|cannot|never)?\s*(causes?|leads to|results in|produces?|prevents?|increases?|decreases?|reduces?|lowers?|raises?)\s+(.+)$/i))) {
    const v = verbLemmaEn(m[2].split(' ')[0]);
    const pred = v === 'lead' || v === 'result' || v === 'produce' ? 'causes' : `${v}s`;
    return draft('CAUSATIVE', pred, m[1], m[3], 'س-ب-ب');
  }
  // Arabic VSO causative: يسبب X Y / (?:(?:إن|ان)ما|انما) يسبب X Y / (?:إن|ان) X يسبب Y handled by SVO below
  if ((m = s.match(/^(?:(?:(?:إن|ان)ما|انما)\s+|(?:إن|ان)\s+)?(يسبب|تسبب|يؤدي إلى|تؤدي إلى|يمنع|تمنع|يزيد|تزيد|يقلل|تقلل)\s+(\S+)\s+(.+)$/))) {
    const rel = AR_VERB_REL.find(([re]) => re.test(m![1]));
    return draft('CAUSATIVE', rel?.[2] ?? 'causes', m[2], m[3], rel?.[3] ?? 'س-ب-ب');
  }
  // Arabic causative SVO: X يسبب Y
  if ((m = s.match(/^(.+?)\s+(يسبب|تسبب|يؤدي إلى|تؤدي إلى|يمنع|تمنع|يزيد|تزيد|يقلل|تقلل|يخفض|تخفض)\s+(.+)$/))) {
    const rel = AR_VERB_REL.find(([re]) => re.test(m![2]));
    return draft('CAUSATIVE', rel?.[2] ?? 'causes', m[1], m[3], rel?.[3] ?? 'س-ب-ب');
  }
  // Arabic participial resultant: Y مُسَبَّبٌ (بـX) — agent may be dropped by surface
  if ((m = s.match(/^(.+?)\s+(?:مسبب|مُسَبَّب)(?:\s+بـ?\s*(.+))?$/))) {
    return draft('CAUSATIVE', 'causes', m[2] || undefined, m[1], 'س-ب-ب');
  }

  // --- Part of / contains
  if ((m = s.match(/^(.+?)\s+(?:is|are|was|were)\s+(?:not\s+)?(?:a\s+|an\s+|the\s+)?(?:part|member|component|element)\s+of\s+(.+)$/i))
    || (m = s.match(/^(.+?)\s+(?:belongs?|belonged)\s+to\s+(.+)$/i))) {
    return draft('PART_OF', 'part_of', m[1], m[2], 'ج-ز-ء');
  }
  if ((m = s.match(/^(.+?)\s+(?:contains?|includes?|comprises?|consists? of)\s+(.+)$/i))) {
    // contains canonicalises to part_of with swapped roles
    return draft('PART_OF', 'part_of', m[2], m[1], 'ج-ز-ء');
  }
  if ((m = s.match(/^(?:(?:(?:إن|ان)ما|انما)\s+|(?:إن|ان)\s+)?(.+?)\s+(?:جزء|قسم)\s+من\s+(.+)$/))) {
    return draft('PART_OF', 'part_of', m[1], m[2], 'ج-ز-ء');
  }
  if ((m = s.match(/^(.+?)\s+(?:يحتوي على|تحتوي على|يضم|تضم|يشمل|تشمل)\s+(.+)$/))) {
    return draft('PART_OF', 'part_of', m[2], m[1], 'ج-ز-ء');
  }

  // --- Comparative
  if ((m = s.match(/^(.+?)\s+(?:is|are|has|have)\s+(less|more|greater|higher|lower|faster|slower|bigger|smaller)\s+(?:([a-z]+)\s+)?than\s+(.+)$/i))) {
    const dir = /less|lower|slower|smaller/.test(m[2].toLowerCase()) ? 'less' : 'more';
    const attr = m[3] ? lemmaEn(m[3]) : m[2].toLowerCase();
    return draft('COMPARATIVE', `${dir}_${attr}_than`, m[1], m[4]);
  }
  if ((m = s.match(/^(?:(?:(?:إن|ان)ما|انما)\s+|(?:إن|ان)\s+)?(.+?)\s+ل?(أقل|أكثر|أكبر|أصغر|أعلى|أدنى)\s*(?:(\S+)\s+)?من\s+(.+)$/))) {
    const dir = /أقل|أصغر|أدنى/.test(m[2]) ? 'less' : 'more';
    return draft('COMPARATIVE', `${dir}_${m[3] ?? 'value'}_than`, m[1], m[4]);
  }

  // --- Numeric attribute: the length of X is 1.5 km / X is 500 m / طول X 200 متر
  if ((m = s.match(/^(?:the\s+)?([a-z][a-z ]*?)\s+of\s+(.+?)\s+(?:is|are|was|were|equals?)\s+(.+)$/i)) && /\d/.test(m[3])) {
    return draft('ATTR_VALUE', normalizeSoilKey(m[1]), m[2], undefined);
  }
  if ((m = s.match(/^(طول|عرض|ارتفاع|قطر|محيط|سرعة|عمق|مسافة|وزن|حجم|قيمة)\s+(.+?)\s+(?:هو|هي|يبلغ|تبلغ)?\s*-?[\d٠-٩]/))) {
    return draft('ATTR_VALUE', m[1], m[2], undefined);
  }
  if ((m = s.match(/^(.+?)\s+(?:is|are|was|were|equals?)\s+(?:about\s+|approximately\s+)?-?[\d]/i))) {
    return draft('ATTR_VALUE', 'value', m[1], undefined);
  }

  // --- IS_A / property, English (incl. participial classification)
  if ((m = s.match(/^(.+?)\s+(?:stands?\s+)?classified\s+as\s+(?:not\s+)?(.+)$/i))
    || (m = s.match(/^(.+?)\s+(?:is|are|was|were)\s+(?:not\s+)?(?:a|an|the)\s+(.+)$/i))) {
    return draft('IS_A', 'is_a', m[1], m[2]);
  }
  if ((m = s.match(/^(.+?)\s+(?:is|are|was|were)\s+(?:not\s+)?([a-z][a-z-]*)$/i))) {
    return draft('PROPERTY', lemmaEn(m[2]), m[1], undefined);
  }
  // Arabic nominal: X هو Y / (?:إن|ان) X لY / (?:(?:إن|ان)ما|انما) X Y / X مصنف ضمن Y / X ليس Y
  if ((m = s.match(/^(.+?)\s+(?:غير\s+)?(?:مصنف|مُصَنَّف|مصنفة|مُصَنَّفَة)\s+ضمن\s+(.+)$/))) {
    return draft('IS_A', 'is_a', m[1], m[2]);
  }
  if ((m = s.match(/^(?:(?:(?:إن|ان)ما|انما)\s+|(?:إن|ان)\s+)?(.+?)\s+(?:هو|هي)\s+(.+)$/))) {
    return draft('IS_A', 'is_a', m[1], m[2]);
  }
  if ((m = s.match(/^(?:(?:إن|ان)\s+)?(.+?)\s+(?:ليس|ليست)\s+(.+)$/))) {
    return draft('IS_A', 'is_a', m[1], m[2]);
  }
  if ((m = s.match(/^ما\s+(.+?)\s+بـ?\s*(\S+)$/))) {
    return draft('IS_A', 'is_a', m[1], m[2]);
  }

  // --- Passive English: Y is/was VERBed by X (participial register)
  if ((m = s.match(/^(.+?)\s+(?:is|are|was|were)\s+(?:not\s+)?(?:brought about|caused)\s+by\s+(.+)$/i))) {
    return draft('CAUSATIVE', 'causes', m[2], m[1], 'س-ب-ب');
  }
  if ((m = s.match(/^(.+?)\s+(?:is|are|was|were)\s+(?:not\s+)?([a-z]+(?:ed|en))\s+by\s+(.+)$/i))) {
    const verb = verbLemmaEn(m[2]);
    return draft('ACTION', verb, m[3], m[1], EN_TO_ROOT.get(verb));
  }

  // --- Generic English S-V-O: subject, verb (3sg/past/base), object
  const toks = s.split(/\s+/).filter(Boolean);
  if (/^[A-Za-z]/.test(s) && toks.length >= 2) {
    for (let i = 1; i < Math.min(toks.length, 6); i++) {
      const raw = toks[i].toLowerCase().replace(/[^a-z-]/g, '');
      if (['is', 'are', 'was', 'were', 'does', 'do', 'did', 'has', 'have', 'not', 'never'].includes(raw)) continue;
      const lemma = verbLemmaEn(raw);
      const isVerbShape = /(?:s|ed|ing)$/.test(raw) || EN_VERB_FORMS.has(raw) || EN_VERB_FORMS.has(lemma) || lemma !== raw;
      if (!isVerbShape) continue;
      const subject = toks.slice(0, i).join(' ');
      let object = toks.slice(i + 1).join(' ')
        .replace(/\s+(?:in|on|at|within|before|after|by)\s+.*$/i, '');
      if (!cleanEntity(subject)) break;
      return draft('ACTION', lemma, subject, object || undefined, EN_TO_ROOT.get(lemma));
    }
  }

  // --- Arabic generic via soil clause compiler (structured atoms only)
  if (/[؀-ۿ]/.test(s)) {
    const atoms = compileSoilClaims([clause], 'round-trip', 'USER')
      .filter((a) => !a.id.startsWith('CLAUSE-'));
    if (atoms.length) {
      const a = atoms[0];
      const rel: RelationKind = a.predicate === 'causes' ? 'CAUSATIVE'
        : a.predicate === 'is_a' ? 'IS_A'
        : a.predicate === 'part_of' || a.predicate === 'contains' ? 'PART_OF'
        : a.predicate === 'before' || a.predicate === 'after' ? 'BEFORE'
        : a.wazn === 'ATTR_VALUE' ? 'ATTR_VALUE'
        : a.wazn === 'COMPARATIVE' ? 'COMPARATIVE'
        : a.wazn === 'PROPERTY' ? 'PROPERTY' : 'ACTION';
      const d = draft(rel, a.predicate, a.args[0], a.args[1], a.root);
      // soil args are already normalised keys; keep them verbatim
      d.agent = a.args[0]; d.patient = a.args[1];
      return d;
    }
    // Arabic SVO fallback: X VERB Y (verb = middle token with root)
    const atoks = s.split(/\s+/).filter(Boolean)
      .filter((t) => !/^((?:(?:إن|ان)ما|انما)|(?:إن|ان)|لقد|قد|و|ف)$/.test(t));
    if (atoks.length >= 3) {
      return draft('ACTION', atoks[1], atoks[0], atoks.slice(2).join(' '), soilRootOf(atoks[1]));
    }
    if (atoks.length === 2) {
      return draft('PROPERTY', atoks[1], atoks[0], undefined, soilRootOf(atoks[1]));
    }
  }

  // Fallback: whole-clause content frame — never silently equivalent
  // unless the content keys are identical.
  const content = cleanEntity(s) ?? normalizeSoilKey(s);
  return { relation: 'CLAUSE', predicate: 'clause', root: soilRootOf(content), wazn: REL_WAZN.CLAUSE, agent: content };
}

/** Compile any English/Arabic text into its canonical semantic signature. */
export function extractSemanticSignature(text: string): SemanticSignature {
  const frames: SemanticFrame[] = splitClauses(text).map((clause, i) => {
    const modality = detectModality(clause);
    const d = extractFrame(clause, modality);
    // obligation surface with may-modality stays OBLIGATION relation;
    // modality field carries must/may/must_not strength for drift.
    return {
      id: `F${i + 1}`,
      clause,
      root: d.root,
      wazn: d.wazn,
      relation: d.relation,
      predicate: d.predicate,
      ...(d.agent ? { agent: d.agent, agentRoot: rootKeyOf(d.agent) } : {}),
      ...(d.patient ? { patient: d.patient, patientRoot: rootKeyOf(d.patient) } : {}),
      ...(d.location ? { location: d.location } : {}),
      polarity: detectPolarity(clause, modality),
      quantifier: detectQuantifier(clause),
      modality,
      numeric: extractNumeric(clause),
      temporal: extractTemporal(clause),
    };
  });
  return { text, frames, verified: false };
}

export function signatureFromAtoms(atoms: readonly SoilAtom[], text = ''): SemanticSignature {
  const frames: SemanticFrame[] = atoms.map((a, i) => {
    const rel: RelationKind = a.predicate === 'causes' ? 'CAUSATIVE'
      : a.predicate === 'is_a' ? 'IS_A'
      : a.predicate === 'part_of' || a.predicate === 'contains' ? 'PART_OF'
      : a.predicate === 'before' || a.predicate === 'after' ? 'BEFORE'
      : a.wazn === 'ATTR_VALUE' ? 'ATTR_VALUE'
      : a.wazn === 'COMPARATIVE' ? 'COMPARATIVE'
      : a.wazn === 'PROPERTY' ? 'PROPERTY' : 'ACTION';
    const agent = a.predicate === 'contains' ? a.args[1] : a.args[0];
    const patient = a.predicate === 'contains' ? a.args[0] : a.args[1];
    return {
      id: `F${i + 1}`, clause: a.provenance.claim, root: a.root, wazn: a.wazn,
      relation: rel, predicate: a.predicate === 'contains' ? 'part_of' : a.predicate,
      ...(agent ? { agent, agentRoot: rootKeyOf(agent) } : {}),
      ...(patient ? { patient, patientRoot: rootKeyOf(patient) } : {}),
      polarity: a.polarity, quantifier: 'unspecified' as Quantifier, modality: 'none' as Modality,
      numeric: a.attr ? [{ raw: `${a.attr.value} ${a.attr.unit}`, value: String(a.attr.value), dim: [0, 0, 0, 0, 0] as DimVector, unit: a.attr.unit }] : [],
      temporal: [],
    };
  });
  return { text, frames, verified: false };
}

export function signatureFromClauses(clauses: readonly AlgebraicClauseSpec[]): SemanticSignature {
  const frames: SemanticFrame[] = clauses.map((c, i) => {
    const rel: RelationKind = c.relation === 'CONTAINS' ? 'PART_OF'
      : c.relation === 'MUTUAL' || c.relation === 'REFLEXIVE' || c.relation === 'DEPENDS_ON' ? 'ACTION'
      : c.relation;
    const agent = c.relation === 'CONTAINS' ? cleanEntity(c.patientEn) : cleanEntity(c.agentEn);
    const patient = c.relation === 'CONTAINS' ? cleanEntity(c.agentEn) : cleanEntity(c.patientEn);
    return {
      id: `F${i + 1}`, clause: `${c.agentEn} ${c.predicateRaw} ${c.patientEn ?? ''}`.trim(),
      root: c.root, wazn: REL_WAZN[rel], relation: rel,
      predicate: c.relation === 'CAUSATIVE' ? 'causes' : c.relation === 'CONTAINS' ? 'part_of' : c.predicateRaw,
      ...(agent ? { agent, agentRoot: rootKeyOf(agent) } : {}),
      ...(patient ? { patient, patientRoot: rootKeyOf(patient) } : {}),
      polarity: c.polarity, quantifier: 'unspecified' as Quantifier, modality: 'none' as Modality,
      numeric: c.attr ? [{ raw: `${c.attr.value} ${c.attr.unit}`, value: String(c.attr.value), dim: [0, 0, 0, 0, 0] as DimVector, unit: c.attr.unit }] : [],
      temporal: [],
    };
  });
  return { text: '', frames, verified: false };
}

// ---------------------------------------------------------------------------
// Structural diff
// ---------------------------------------------------------------------------

function frameScore(a: SemanticFrame, b: SemanticFrame): number {
  let score = 0;
  if (a.relation === b.relation) score += 3;
  if (a.predicate === b.predicate || a.root === b.root) score += 3;
  if (entityMatch(a.agent, a.agentRoot, b.agent, b.agentRoot)) score += 3;
  if (entityMatch(a.patient, a.patientRoot, b.patient, b.patientRoot)) score += 3;
  // crossed roles still pair (role_swap is reported, not missing+invented)
  if (entityMatch(a.agent, a.agentRoot, b.patient, b.patientRoot)
    && entityMatch(a.patient, a.patientRoot, b.agent, b.agentRoot)) score += 5;
  if (a.numeric.length && b.numeric.length) score += 1;
  return score;
}

function numericKey(n: NumericClaim): string {
  return `${n.value}|${n.dim.join(',')}|${n.currencyCode ?? ''}`;
}

const DIFF_AR: Record<SemanticDiffKind, string> = {
  dropped_negation: 'سقط النفي',
  polarity_flip: 'انقلبت القطبية',
  quantifier_drift: 'انحرف المكمِّم',
  modality_drift: 'انحرفت الجهة (وجوب/جواز/حظر)',
  numeric_or_unit_drift: 'انحرف العدد أو الوحدة',
  temporal_drift: 'انحرف المرساة الزمنية',
  role_swap: 'تبدّل الفاعل والمفعول',
  predicate_drift: 'انحرف المسند',
  missing_clause: 'سقطت جملة من المصدر',
  invented_clause: 'أُضيفت جملة مختلقة',
};

/** Exact structural diff between two semantic signatures. */
export function diffSemanticSignatures(
  srcSig: SemanticSignature,
  targetSig: SemanticSignature,
): EquivalenceResult {
  const diffs: SemanticDiff[] = [];
  const usedTarget = new Set<number>();
  const pairs: [SemanticFrame, SemanticFrame | null][] = [];

  for (const sf of srcSig.frames) {
    let best = -1; let bestScore = 0;
    targetSig.frames.forEach((tf, j) => {
      if (usedTarget.has(j)) return;
      const sc = frameScore(sf, tf);
      if (sc > bestScore) { bestScore = sc; best = j; }
    });
    if (best >= 0 && bestScore >= 4) {
      usedTarget.add(best);
      pairs.push([sf, targetSig.frames[best]]);
    } else {
      pairs.push([sf, null]);
    }
  }

  const push = (kind: SemanticDiffKind, detail: string, sf?: SemanticFrame, tf?: SemanticFrame) => {
    diffs.push({
      kind, detail, detailAr: `${DIFF_AR[kind]}: ${detail}`,
      ...(sf ? { sourceClause: sf.clause } : {}),
      ...(tf ? { targetClause: tf.clause } : {}),
    });
  };

  for (const [sf, tf] of pairs) {
    if (!tf) {
      push('missing_clause', `source clause not mapped in target: "${sf.clause}"`, sf);
      continue;
    }
    const crossed = entityMatch(sf.agent, sf.agentRoot, tf.patient, tf.patientRoot)
      && entityMatch(sf.patient, sf.patientRoot, tf.agent, tf.agentRoot)
      && !entityMatch(sf.agent, sf.agentRoot, tf.agent, tf.agentRoot);
    if (crossed) {
      push('role_swap', `agent/patient inverted: ${sf.agent ?? '?'}→${sf.patient ?? '?'} became ${tf.agent ?? '?'}→${tf.patient ?? '?'}`, sf, tf);
    } else {
      if (sf.agent && tf.agent && !entityMatch(sf.agent, sf.agentRoot, tf.agent, tf.agentRoot)) {
        push('role_swap', `agent changed: ${sf.agent} → ${tf.agent}`, sf, tf);
      }
      if (sf.patient && tf.patient && !entityMatch(sf.patient, sf.patientRoot, tf.patient, tf.patientRoot)) {
        push('role_swap', `patient changed: ${sf.patient} → ${tf.patient}`, sf, tf);
      }
      if (sf.agent && !tf.agent) push('missing_clause', `agent dropped: ${sf.agent}`, sf, tf);
      if (!sf.agent && tf.agent) push('invented_clause', `agent invented: ${tf.agent}`, sf, tf);
      if (sf.patient && !tf.patient) push('missing_clause', `patient dropped: ${sf.patient}`, sf, tf);
      if (!sf.patient && tf.patient) push('invented_clause', `patient invented: ${tf.patient}`, sf, tf);
    }
    if (sf.predicate !== tf.predicate && sf.root !== tf.root) {
      push('predicate_drift', `predicate ${sf.predicate} [${sf.root}] → ${tf.predicate} [${tf.root}]`, sf, tf);
    }
    if (sf.polarity !== tf.polarity) {
      if (sf.polarity === 'NEGATIVE' && tf.polarity === 'POSITIVE') {
        push('dropped_negation', `negation dropped: "${sf.clause}" → "${tf.clause}"`, sf, tf);
      } else {
        push('polarity_flip', `polarity ${sf.polarity} → ${tf.polarity}`, sf, tf);
      }
    }
    if (sf.quantifier !== tf.quantifier) {
      push('quantifier_drift', `quantifier ${sf.quantifier} → ${tf.quantifier}`, sf, tf);
    }
    if (sf.modality !== tf.modality) {
      push('modality_drift', `modality ${sf.modality} → ${tf.modality}`, sf, tf);
    }
    const srcNums = sf.numeric.map(numericKey).sort();
    const tgtNums = tf.numeric.map(numericKey).sort();
    if (srcNums.join(';') !== tgtNums.join(';')) {
      push('numeric_or_unit_drift',
        `numeric ${sf.numeric.map((n) => n.raw).join(', ') || '∅'} → ${tf.numeric.map((n) => n.raw).join(', ') || '∅'} (exact base values ${srcNums.join(',') || '∅'} vs ${tgtNums.join(',') || '∅'})`,
        sf, tf);
    }
    if (sf.temporal.join(';') !== tf.temporal.join(';')) {
      push('temporal_drift', `temporal anchor ${sf.temporal.join(',') || '∅'} → ${tf.temporal.join(',') || '∅'}`, sf, tf);
    }
  }
  targetSig.frames.forEach((tf, j) => {
    if (!usedTarget.has(j)) push('invented_clause', `target clause has no source counterpart: "${tf.clause}"`, undefined, tf);
  });
  if (!srcSig.frames.length) {
    push('missing_clause', 'source produced no semantic frames — nothing to verify against');
  }

  const equivalent = diffs.length === 0 && srcSig.frames.length > 0
    && srcSig.frames.length === targetSig.frames.length;
  const summaryEn = equivalent
    ? `Equivalent: semanticDiff = 0 across ${srcSig.frames.length} clause(s); polarity, quantifier, modality, roles, predicate, exact numeric/unit and temporal anchors all preserved. Unverified — you verify.`
    : `Not equivalent: semanticDiff = ${diffs.length} — ${diffs.map((d) => d.kind).join(', ')}. Unverified — you verify.`;
  const summaryAr = equivalent
    ? `مُتَكَافِئٌ: الفرق الدلالي = 0 في ${srcSig.frames.length} جملة؛ حُفظ النفي والمكمِّم والجهة والأدوار والمسند والعدد والوحدة والزمن. غير مُتحقَّق منه — (?:أن|ان)ت المُتحقِّق.`
    : `غير مُتَكَافِئٍ: الفرق الدلالي = ${diffs.length} — ${diffs.map((d) => DIFF_AR[d.kind]).join('، ')}. غير مُتحقَّق منه — (?:أن|ان)ت المُتحقِّق.`;
  return {
    equivalent, semanticDiff: diffs.length, diffs,
    source: srcSig, target: targetSig, summaryEn, summaryAr, verified: false,
  };
}

/** Compare two texts for meaning preservation. */
export function compareMeaning(sourceText: string, targetText: string): EquivalenceResult {
  return diffSemanticSignatures(
    extractSemanticSignature(sourceText),
    extractSemanticSignature(targetText),
  );
}
export const verifyEquivalence = compareMeaning;

// ---------------------------------------------------------------------------
// Self-verifying rewriter
// ---------------------------------------------------------------------------

/**
 * Generate all 5 Balagha registers (from source text via soil atoms, or
 * from an existing bundle) and round-trip-check every register surface
 * — Arabic and English — against the canonical clause signature.
 * Drift is pinpointed, never hidden; verified:false throughout.
 */
export function rewriteWithProof(
  input: string | AlgebraicTextBundle,
): RewriteProof {
  let bundle: AlgebraicTextBundle | null = null;
  let source: SemanticSignature;
  if (typeof input === 'string') {
    source = extractSemanticSignature(input);
    const parts = splitClauses(input);
    const atoms = compileSoilClaims(parts, 'round-trip source', 'USER')
      .filter((a) => !a.id.startsWith('CLAUSE-'));
    bundle = atoms.length ? composeFluentTextFromSoilAtoms(atoms, { mode: 'PROPOSITION_GRAPH' }) : null;
    if (bundle) source = signatureFromClauses(bundle.clauses);
  } else {
    bundle = input;
    source = signatureFromClauses(bundle.clauses);
  }
  const registers: RegisterProof[] = bundle
    ? (Object.keys(bundle.registers) as BalaghaRegister[]).map((reg) => {
        const r = bundle!.registers[reg];
        const diffsAr = diffSemanticSignatures(source, extractSemanticSignature(r.arabicText)).diffs;
        const diffsEn = diffSemanticSignatures(source, extractSemanticSignature(r.englishText)).diffs;
        return {
          register: reg, arabicText: r.arabicText, englishText: r.englishText,
          diffsAr, diffsEn, semanticDiff: diffsAr.length + diffsEn.length,
        };
      })
    : [];
  const semanticDiff = registers.reduce((n, r) => n + r.semanticDiff, 0);
  const equivalent = Boolean(bundle) && semanticDiff === 0;
  const summaryEn = !bundle
    ? 'No algebraic bundle could be generated from the source — nothing rewritten, nothing claimed. Unverified — you verify.'
    : equivalent
      ? `Rewrite proof: semanticDiff = 0 across all 5 Balagha registers (Arabic + English). Unverified — you verify.`
      : `Rewrite proof: semanticDiff = ${semanticDiff} across 5 registers — ${registers.filter((r) => r.semanticDiff > 0).map((r) => `${r.register}:${r.semanticDiff}`).join(', ')}. Drift pinpointed in the card. Unverified — you verify.`;
  const summaryAr = !bundle
    ? 'لم تُولَّد حزمة جبرية من المصدر — لا إعادة صياغة ولا ادعاء. غير مُتحقَّق منه — (?:أن|ان)ت المُتحقِّق.'
    : equivalent
      ? 'برهان إعادة الصياغة: الفرق الدلالي = 0 في السجلات البلاغية الخمسة (عربي + (?:إن|ان)جليزي). غير مُتحقَّق منه — (?:أن|ان)ت المُتحقِّق.'
      : `برهان إعادة الصياغة: الفرق الدلالي = ${semanticDiff} في السجلات الخمسة. الانحراف مُحدَّد في البطاقة. غير مُتحقَّق منه — (?:أن|ان)ت المُتحقِّق.`;
  return { bundle, source, registers, equivalent, semanticDiff, summaryEn, summaryAr, verified: false };
}

// ---------------------------------------------------------------------------
// Chat surface: "Compare meaning: A || B" / "قارن المعنى: A || B"
// ---------------------------------------------------------------------------

export function parseCompareMeaningRequest(
  raw: string,
): { source: string; target: string } | null {
  const s = raw.trim();
  const m = s.match(/^(?:compare meaning|verify equivalence|check equivalence|قارن المعنى|تحقق من التكافؤ|قارن)\s*[:：]\s*([\s\S]+)$/i);
  if (!m) return null;
  const body = m[1].trim();
  const sep = body.split(/\s*\|\|\s*|\n\s*---\s*\n|\s+vs\.?\s+|\s+مقابل\s+/i);
  if (sep.length < 2) return null;
  const source = sep[0].trim();
  const target = sep.slice(1).join(' ').trim();
  if (!source || !target) return null;
  return { source, target };
}
