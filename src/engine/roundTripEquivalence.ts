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
import { arFormOf, arVerbRoot } from './clauseParser';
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
  /** Bound direction: at most/up to <=, at least >=, plain value ==. */
  comparator: '<=' | '>=' | '==';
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
  /** Agent is the implicit same-root فاعل entailed by a passive
   *  participle (مُسَبَّبٌ), not a named entity on the surface. */
  agentImplicit?: boolean;
  location?: string;
  /** Cross-lingual root keys for agent/patient (Arabic root algebra). */
  agentRoot?: string;
  patientRoot?: string;
  /** Explicit structural root tag [C1-C2-C3] carried by the surface
   *  (lexicon-free unseen-root identity), when present. */
  rootTag?: string;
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
const AR_STOP = new Set(['ال', 'في', 'من', 'إلى', 'الى', 'على', 'عن', 'أن', 'ان', 'إن', 'هو', 'هي', 'كان', 'كانت', 'يكون', 'ذو', 'ذات', 'أي', 'اي']);

function lemmaEn(w: string): string {
  const x = w.toLowerCase().replace(/[^a-z-]/g, '');
  if (/ies$/.test(x) && x.length > 4) return x.replace(/ies$/, 'y');
  if (/(sses|shes|ches|xes|zes)$/.test(x)) return x.slice(0, -2);
  if (/s$/.test(x) && !/(ss|us|is)$/.test(x) && x.length > 3) return x.slice(0, -1);
  return x;
}
const EN_IRREGULAR: Record<string, string> = {
    wrote: 'write', written: 'write', sent: 'send', paid: 'pay', bought: 'buy',
    brought: 'bring', taught: 'teach', gave: 'give', given: 'give', took: 'take',
    taken: 'take', made: 'make', did: 'do', done: 'do', went: 'go', gone: 'go',
    became: 'become', kept: 'keep', held: 'hold', left: 'leave', met: 'meet',
    read: 'read', said: 'say', told: 'tell', found: 'find', built: 'build',
    saw: 'see', seen: 'see',
    knew: 'know', known: 'know', grew: 'grow', grown: 'grow', fell: 'fall',
    fallen: 'fall', rose: 'rise', risen: 'rise', broke: 'break', broken: 'break',
};
/** Irregular participle/past surface (built, read, sent): lemma may
 *  equal the surface (read -> read), so participle-hood is carried
 *  by membership in the closed irregular morphology, not the lemma. */
const isParticipleEn = (w: string): boolean =>
  /(?:ed|en)$/i.test(w) || w.toLowerCase() in EN_IRREGULAR;
function verbLemmaEn(w: string): string {
  let x = w.toLowerCase().replace(/[^a-z-]/g, '');
  if (EN_IRREGULAR[x]) return EN_IRREGULAR[x];
  if (/ied$/.test(x)) x = x.replace(/ied$/, 'y');
  // Orthographic undoubling only for consonants English doubles
  // before -ed/-ing (stopped/planned/running); base-final ss/ll/ff
  // (consciousnessed -> consciousness, called -> call) never undoubles.
  else if (/ing$/.test(x) && x.length > 5) x = x.replace(/ing$/, '').replace(/([bdgmnprt])\1$/, '$1');
  else if (/ed$/.test(x) && x.length > 4) x = x.replace(/ed$/, '').replace(/([bdgmnprt])\1$/, '$1');
  else x = lemmaEn(x);
  // Silent-e restoration, general orthography (no dictionary gate):
  // arrived -> arriv -> arrive, seized -> seiz -> seize,
  // approved -> approv -> approve, closed -> clos -> close.
  // A stem ending in a single fricative/affricate consonant after a
  // vowel, from an -ed/-ing surface, regains its silent e; doubled
  // finals (passed, called) and plain consonant stems (sealed ->
  // seal, visited -> visit) never do.
  if (/(?:ed|ing)$/.test(w.toLowerCase()) && /[aeiou][vzcgs]$/.test(x) && !/(ss|zz)$/.test(x))
    x = `${x}e`;
  // share/sharing -> shar -> share (dictionary-confirmed)
  else if (EN_TO_ROOT.has(`${x}e`) && !EN_TO_ROOT.has(x)) x = `${x}e`;
  // Latinate -ate verbs: illuminated/illuminating -> illuminate
  // (consonant + at, long stem; treat/defeat keep no -e).
  else if (/[^aeiou]at$/.test(x) && x.length >= 6) x = `${x}e`;
  return x;
}

/** Final-radical shadda is the doubled radical itself (ذعّ = ذعع,
 *  الذاعّ = الذاعع): expand it before diacritic stripping erases a
 *  radical. Sun-letter assimilation (الشّمس) is non-final, untouched. */
function expandFinalShadda(s: string): string {
  const PARTICLES = new Set(['إن', 'ان', 'أن', 'لكن', 'لعل', 'كأن', 'ثم', 'كل', 'أي', 'اي', 'رب', 'قط', 'هلا', 'ألا', 'إلا', 'الا']);
  const parts = s.split(/(\s+)/);
  const words = parts.filter((p) => p.trim());
  return parts.map((tok) => {
    if (!tok.trim()) return tok;
    const bare = stripAr(tok).replace(/[.,;:!?؟،؛"«»]/g, '').replace(/^[وف]/, '');
    if (PARTICLES.has(bare)) {
      // أَيَّ as a doubled weak verb (أ-ي-ي) in verb slot — clause
      // head followed by two definite NPs (subject + object) — is
      // not the particle أيّ; its shadda is the doubled radical.
      const idx = words.indexOf(tok);
      const verbSlot = idx >= 0
        && /^ال/.test(stripAr(words[idx + 1] ?? ''))
        && (/^ال/.test(stripAr(words[idx + 2] ?? ''))
          || /^(إلا|الا)$/.test(stripAr(words[idx + 2] ?? '')));
      if (!verbSlot) return tok;
    }
    return tok.replace(/([ء-ي])([ً-ٟ]*)ّ(?=[ً-ٟ]*(?:$|[.,;:!?؟،؛]))/g, '$1$1$2');
  }).join('');
}

function cleanEntity(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  let s = stripAr(expandFinalShadda(raw))
    // Structural root tags [C1-C2-C3] are root identity, not entity
    // surface: strip them so "enacted [ز-خ-ر] work" == "enacted work"
    // (the tag itself is carried separately as frame rootTag/root).
    .replace(/\[[ء-ي]-[ء-ي]-[ء-ي]\]/g, ' ')
    .replace(/[.,;:!?؟،؛"“”'()[\]]/g, ' ').replace(/\s+/g, ' ').trim();
  s = s.replace(/^(?:indeed|notably|precisely|strictly speaking|specifically|moreover|furthermore|consequently|ultimately|because of this|since|only)\b[,\s]*/i, '');
  s = s.replace(/^(?:ومن ثم|وبسبب ذلك|وكذلك|وفي النهاية|إذ|اذ|لقد|قد|إنما|انما)\s+/, '');
  // Numeric / temporal / bound phrases are claims, not entity identity:
  // stripping them here keeps "cargo up to 2 km" == "cargo up to 2000 m"
  // and "before 2027-06-01" out of the patient key (direction lives in
  // the temporal/numeric claim, where a flip is classified correctly).
  s = s.replace(/\b(?:before|after|on|by|until|since)\s+\d{4}-\d{2}-\d{2}\b/gi, ' ');
  s = s.replace(/\b\d{4}-\d{2}-\d{2}\b/g, ' ');
  s = s.replace(/\b(?:at most|at least|up to|no more than|no less than|not more than|not less than|more than|less than|within|over|under|exactly|about|approximately)\s+-?[\d٠-٩]+(?:\.\d+)?\s*(?:km\/h|m\/s|kg|km|cm|mm|meters?|metres?|kilometers?|seconds?|minutes?|hours?|days?|weeks?|months?|years?|liters?|litres?|ml|grams?|percent|%|m|g|t|l|s|h)?\b/gi, ' ');
  s = s.replace(/-?[\d٠-٩]+(?:\.\d+)?\s*(?:km\/h|m\/s|kg\/m3|m2|m3|kg|km|cm|mm|meters?|metres?|kilometers?|centimeters?|millimeters?|seconds?|minutes?|hours?|days?|weeks?|months?|years?|liters?|litres?|ml|grams?|tonnes?|tons?|usd|eur|sar|omr|aed|kwd|dollars?|euros?|riyals?|dirhams?|percent|%|كم\/ساعة|م\/ث|كجم|كم|متر|أمتار|امتار|سم|ملم|جرام|غرام|ثانية|ثوان|دقيقة|دقائق|ساعة|ساعات|يوم|أيام|ايام|أسبوع|اسبوع|شهر|أشهر|سنة|سنوات|عام|لتر|مل|ريال|درهم|دينار|دولار|يورو|٪|m|g|t|l|s|h)\b/gi, ' ');
  s = s.replace(/(?:قبل|بعد)\s+(?:\d{4}(?:-\d{2}-\d{2})?|عام\s+\d{4}|سنة\s+\d{4})/g, ' ');
  s = s.replace(/(?:بحد أقصى|بحد أدنى|على الأقل|على الأكثر|حتى)\s+-?[\d٠-٩]+(?:\.\d+)?\s*\S*/g, ' ');
  s = s.replace(/\b(?:every|each)\s+(?:day|week|month|year)\b/gi, ' ');
  s = s.replace(/(?:^|\s)كل\s+(?:عام|سنة|يوم|شهر|أسبوع|اسبوع|ساعة)(?=\s|$)/g, ' ');
  s = s.replace(/\s+/g, ' ').trim();
  const toks = s.split(' ').filter(Boolean).filter((t) => {
    const low = t.toLowerCase();
    if (EN_STOP.has(low) || AR_STOP.has(t)) return false;
    if (/^(all|every|each|some|any|none|most|كل|جميع|كافة|بعض|معظم)$/i.test(t)) return false;
    if (/^(must|shall|should|may|can|could|not|never|no|يجب|يلزم|يجوز|يمكن|يحظر|يمنع|ممنوع|لا|لم|لن|ليس|ليست)$/i.test(t)) return false;
    return true;
  }).map((t) => (/^[A-Za-z-]+$/.test(t) ? lemmaEn(t) : t.replace(/^لل(?=[ء-ي]{3,})/, 'ال').replace(/^ب(?=ال[ء-ي]{2,})/, '').replace(/^ال/, '').replace(/[ً-ٟ]$/g, '')));
  // Nominalised participle/gerund + generic head ("known work",
  // "knowing process") — the head noun is filler, the derived form
  // carries the root identity.
  if (toks.length >= 2 && /^(work|process|thing|matter)$/i.test(toks[toks.length - 1])
    && /(?:ed|en|own|ing)$/i.test(toks[toks.length - 2])) toks.pop();
  const key = toks.join('_').toLowerCase();
  return key || undefined;
}

/** Lexicon-free wazn-template root extraction: the pattern algebra
 *  itself recovers C1-C2-C3 from فاعل / مفعول / مفعل / تفعل / افتعل /
 *  استفعل / imperfect-stem / bare-triliteral surfaces, including
 *  roots whose first radical looks like a prefix (ت-د-ص، ن-د-ر،
 *  م-ه-خ) where generic stem stripping mis-extracts. */
function templateRootAr(raw: string): string | undefined {
  const t = stripAr(expandFinalShadda(raw)).replace(/^ال/, '').replace(/ة$/, '');
  // Ilal/hamza merged surfaces first: آئب (فاعل of أ-و-ب: hamza +
  // pattern ا merge to آ, weak C2 surfaces ئ), آب (past أ-و-ب),
  // بآ (past ب-أ-و: C2 hamza + weak C3 merge to آ). The weak
  // radical identity و/ي is recovered up to weak equivalence.
  if (/^آ([ء-ي]{2})$/.test(t)) return `أ-${t[1]}-${t[2]}`;
  if (/^آ([ء-ي])$/.test(t)) return `أ-و-${t[1]}`;
  if (/^([ء-ي])آ$/.test(t)) return `${t[0]}-أ-و`;
  if (/^مآ([ء-ي])$/.test(t)) return `أ-و-${t[2]}`; // مُآب مُفْعَل of أ-و-ب
  const patterns: RegExp[] = [
    /^مست([ء-ي]{3})$/, /^است([ء-ي]{3})$/, // X participle / past
    // م-initial derived patterns: first radical is never bare ا —
    // م+ا is فاعل (ماوي = م-و-ي, ماوء = م-و-ء), not مفعل with
    // radical ا. Excluding ا stops the مفعل family hijacking فاعل
    // of weak/hamzated roots (lafif maqrun م-و-ي/م-ي-و, م-و-ء).
    /^م([^ا][ء-ي])و([ء-ي])$/, // مفعول (before مت/من participle parses)
    /^م([^ا][ء-ي])(ي)$/, /^م([^ا])(و)([ء-ي])$/, // weak-final / hollow مفعول (weak radical captured)
    /^م([^ا][ء-ي])(ي)ي$/, // final-weak مفعول, pattern ي merged with radical (مضظيي)
    /^مت([^ا])ا([ء-ي]{2})$/, /^ت([^ا])ا([ء-ي]{2})$/, // VI participle / past
    /^مت([^ا][ء-ي]{2})$/, /^ت([^ا][ء-ي]{2})$/, // V participle / past
    /^من([^ا][ء-ي]{2})$/, /^ان([^ا][ء-ي]{2})$/, // VII participle / past
    /^م([^ا])ت([ء-ي]{2})$/, /^ا([ء-ي])ت([ء-ي]{2})$/, // VIII participle / past
    /^([ء-ي])ا([ء-ي]{2})$/, // فاعل
    /^[يتنأ]ست([ء-ي]{3})$/, /^[يتنأ]ت([^ا])ا([ء-ي]{2})$/,
    /^[يتنأ]ت([^ا][ء-ي]{2})$/, /^[يتنأ]ن([^ا][ء-ي]{2})$/,
    /^[يتنأ]([ء-ي])ت([ء-ي]{2})$/, /^[يتنأ]([ء-ي])ا([ء-ي]{2})$/,
    /^م([^ا][ء-ي]{2})$/, // مفعل derived participle / place
    /^[يتنأ]([ء-ي]{3})$/, // imperfect stem
    /^([ء-ي]{2})ي([ء-ي])$/, /^([ء-ي]{2})ا([ء-ي])$/, // فعيل / فعال
    /^([ء-ي]{3})$/, // bare triliteral
  ];
  for (const re of patterns) {
    const m = t.match(re);
    if (m) return m.slice(1).join('').split('').join('-');
  }
  return undefined;
}

function rootKeyOf(entity: string | undefined): string | undefined {
  if (!entity) return undefined;
  const parts = entity.split('_').map((t) => {
    if (/^[ء-ي]-[ء-ي]-[ء-ي]$/.test(t)) return t;
    if (/[؀-ۿ]/.test(t)) {
      const dict = AR_TO_ROOT.get(t);
      const templ = templateRootAr(t);
      if (dict && /^[ء-ي]-[ء-ي]-[ء-ي]$/.test(dict)) return dict;
      return templ ?? dict ?? soilRootOf(t);
    }
    const direct = EN_TO_ROOT.get(t) ?? EN_TO_ROOT.get(verbLemmaEn(t));
    if (direct) return direct;
    // Derivational morphology: agent/instrument -er/-or, -ing, -ness,
    // -ment, -ity nominalisations resolve to their verb root
    // (knower/knowing/known -> know -> ع-ل-م).
    for (const stem of [t.replace(/(?:er|or)$/, ''), t.replace(/ing$/, ''), t.replace(/ness$/, ''), t.replace(/ment$/, ''), t.replace(/ity$/, '')]) {
      const r = EN_TO_ROOT.get(stem) ?? EN_TO_ROOT.get(verbLemmaEn(stem)) ?? EN_TO_ROOT.get(`${stem}e`);
      if (r) return r;
    }
    return t;
  });
  return parts.join('_');
}

/** Weak/hamza radical alternation (إعلال): هائث/هوث، قائل/قول،
 *  بائع/بيع surface with ئ/ؤ/ا where the root carries و/ي — same
 *  root under alternation, not a different root. */
function rootsMatch(a: string | undefined, b: string | undefined): boolean {
  if (!a || !b) return false;
  if (a === b) return true;
  const WEAK = new Set(['و', 'ي', 'ا', 'ئ', 'ؤ', 'أ', 'إ', 'آ', 'ى', 'ة', 'ء']);
  const pa = a.split('-'); const pb = b.split('-');
  if (pa.length !== 3 || pb.length !== 3) return false;
  return pa.every((r, i) => r === pb[i] || (WEAK.has(r) && WEAK.has(pb[i])));
}

function entityMatch(a: string | undefined, aRoot: string | undefined, b: string | undefined, bRoot: string | undefined): boolean {
  if (!a || !b) return false;
  if (a === b) return true;
  // containment: "data" vs "personal_data" is a scope change, not a match,
  // unless one side is a single token contained as head (last token).
  const ah = a.split('_').pop(); const bh = b.split('_').pop();
  if (ah && ah === bh && (a.split('_').length === 1 || b.split('_').length === 1)) return true;
  return rootsMatch(aRoot, bRoot);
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
  s = s.replace(/^(?:only)\s+(?=[A-Za-z])/i, '');
  // Classical Arabic Balagha / discourse particles are register, not
  // meaning: لقد، قد، إنما، إنّ، إذ، وكذلك، ومن ثم، وبسبب ذلك،
  // وفي النهاية، لذلك، ثم — strip (voweled or not) before framing.
  const bare = stripAr(s);
  const stripped = bare.replace(/^(?:(?:ومن ثم|وبسبب ذلك|وكذلك|وفي النهاية|لذلك|ثم|لقد|قد|إنما|انما|إن|ان|إذ|اذ)\s+)+/, '');
  if (stripped !== bare) s = stripped;
  // Qasr ما ... إلا is affirmative restriction: ما كتب الطالب إلا الدرس
  // == كتب الطالب الدرس; ما تعلم المعلوم إلا المعلوم == تعلم المعلوم
  // (excepted term restating the subject is dropped as duplicate).
  const qasr = stripAr(s).match(/^ما\s+(.+?)\s+(?:إلا|الا)\s+(.+)$/);
  if (qasr) {
    const toks = `${qasr[1]} ${qasr[2]}`.split(/\s+/).filter(Boolean);
    if (toks.length >= 2 && toks[toks.length - 1] === toks[toks.length - 2]) toks.pop();
    s = toks.join(' ');
  }
  // Arabic conjunction proclitic و/ف on a modality/causal/imperfect
  // head: ويحظر، ويجوز، ويجب، ويسبب، ويتعلم — the proclitic is
  // discourse glue, never part of the operator.
  s = s.replace(/^[وف](?=(?:يجب|يلزم|يتعين|يجوز|يمكن|يسمح|يحظر|يمنع|ممنوع|محظور|ينبغي|يسبب|تسبب|يؤدي|تؤدي|يمنع|تمنع|يزيد|تزيد|يقلل|تقلل)(?:\s|$))/, '');
  s = s.replace(/^[وف](?=[يتنأ][ء-ي]{3,}(?:\s|$))/, (m0, offset, whole) => {
    // only when the remainder is not a definite noun (والعالم keeps و)
    return /^ال/.test(whole.slice(1)) ? m0 : '';
  });
  return s.trim();
}

/** Arabic detection surface: diacritics stripped, و/ف proclitics on
 *  modality/quantifier heads and ل on quantifiers removed, so
 *  ويحظر/ويجوز/لبعض/لجميع match their bare operators. */
function arDetectSurface(clause: string): string {
  return stripAr(clause)
    .replace(/(^|\s)[وف](?=(?:يجب|يلزم|يتعين|يجوز|يمكن|يسمح|يحظر|يمنع|ممنوع|محظور|ينبغي|لا|كل|جميع|كافة|بعض|معظم)(?:\s|$))/g, '$1')
    .replace(/(^|\s)ل(?=(?:بعض|جميع|كل|كافة|معظم)(?:\s|$))/g, '$1');
}

/** Lexical Form IV يُلْزِمُ (root ل-ز-م, "binds/obliges X") vs the
 *  impersonal modal يَلْزَمُ ("must"). Vocalization decides when
 *  present (يُـ damma + kasra stem = Form IV active); unvocalized,
 *  modal syntax is يلزم على NP / يلزم أن, while an explicit subject
 *  before يلزم or a بـ-complement after its object is lexical. */
function isLexicalYalzam(clause: string): boolean {
  if (/يُلْزِم|تُلْزِم|نُلْزِم|أُلْزِم/.test(clause)) return true;
  const s = arDetectSurface(clause);
  const toks = s.split(/\s+/).filter(Boolean);
  const i = toks.indexOf('يلزم');
  if (i < 0) return false;
  if (toks[i + 1] === 'على' || toks[i + 1] === 'أن' || toks[i + 1] === 'ان') return false;
  if (i > 0 && !/^(?:إن|ان|إنما|انما|لقد|قد|و|ف|ثم)$/.test(toks[i - 1])) return true;
  return toks.slice(i + 1).some((t) => /^ب[ء-ي]{3,}$/.test(t) && !/^بـ?$/.test(t));
}

function detectModality(clause: string): Modality {
  let s = arDetectSurface(clause);
  // Lexical يُلْزِمُ is a causative verb, not the must-modal: remove
  // it from the detection surface so it cannot mint modality.
  if (isLexicalYalzam(clause)) s = s.replace(/(^|\s)يلزم(?=\s|$)/g, '$1');
  // Leading "No <noun> may/can/shall" is a prohibition, not permission.
  if (/^\s*no\s+\w+\s+(?:may|can|shall|must)\b/i.test(s)) return 'must_not';
  if (/\b(?:must not|shall not|may not|mustn't|is prohibited|are prohibited|is forbidden|are forbidden|not allowed|not permitted|prohibited from|forbidden from)\b/i.test(s)
    || /(?:^|\s)(?:يحظر|يمنع|ممنوع|محظور)(?:\s|$)|(?:^|\s)لا يجوز(?:\s|$)|(?:^|\s)(?:يجب|يلزم) (?:ألا|أن لا|ان لا)(?:\s|$)/.test(s)) return 'must_not';
  if (/\b(?:must|shall|required to|obliged to|obligated to|has to|have to|is required|are required)\b/i.test(s)
    || /(?:^|\s)(?:يجب|يلزم|يتعين)(?:\s|$)|(?:^|\s)على .+ (?:أن|ان)(?:\s|$)/.test(s)) return 'must';
  if (/\b(?:should|ought to|recommended)\b/i.test(s) || /(?:^|\s)(?:ينبغي|يستحسن)(?:\s|$)/.test(s)) return 'should';
  if (/\b(?:may|can|could|allowed to|permitted to|is allowed|are allowed)\b/i.test(s)
    || /(?:^|\s)(?:يجوز|يمكن|يسمح|مسموح|جائز)(?:\s|$)/.test(s)) return 'may';
  return 'none';
}

function detectQuantifier(clause: string): Quantifier {
  const s = arDetectSurface(clause);
  if (/\b(?:no one|nobody|none of|no \w+ (?:may|must|shall|can|is|are))\b/i.test(s) || /(?:لا أحد|لا احد|لا شيء)/.test(s)) return 'none';
  // Arabic quantifiers are token-level (proclitics already stripped);
  // كل + temporal noun (كل عام) is a temporal anchor, not "all".
  const toks = s.split(/\s+/).filter(Boolean);
  const TEMPORAL_NOUN = new Set(['عام', 'سنة', 'يوم', 'شهر', 'أسبوع', 'اسبوع', 'ساعة', 'ليلة']);
  let arQ: Quantifier | null = null;
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (t === 'جميع' || t === 'كافة' || (t === 'كل' && !TEMPORAL_NOUN.has(toks[i + 1] ?? ''))) { arQ = 'all'; break; }
    if (t === 'معظم' || t === 'أغلب' || t === 'اغلب') { arQ = arQ ?? 'most'; }
    if (t === 'بعض') { arQ = arQ ?? 'some'; }
  }
  if (arQ) return arQ;
  if (/\b(?:all|every|each|any and all)\b/i.test(s)) return 'all';
  if (/\b(?:most|majority)\b/i.test(s)) return 'most';
  if (/\b(?:some|several|certain)\b/i.test(s)) return 'some';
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

function boundComparatorBefore(prefix: string): '<=' | '>=' | '==' {
  const p = prefix.toLowerCase();
  // nearest bound phrase wins
  const le = Math.max(
    p.lastIndexOf('at most'), p.lastIndexOf('up to'), p.lastIndexOf('no more than'),
    p.lastIndexOf('not more than'), p.lastIndexOf('within'), p.lastIndexOf('بحد أقصى'),
    p.lastIndexOf('على الأكثر'), p.lastIndexOf('حتى'),
  );
  const ge = Math.max(
    p.lastIndexOf('at least'), p.lastIndexOf('no less than'), p.lastIndexOf('not less than'),
    p.lastIndexOf('على الأقل'), p.lastIndexOf('بحد أدنى'),
  );
  if (le < 0 && ge < 0) return '==';
  return le > ge ? '<=' : '>=';
}

function extractNumeric(clause: string): NumericClaim[] {
  // ISO dates are temporal anchors; mask them so 2027-06-01 does not
  // leak fragment numerics (-06, -01) into the numeric claim list.
  const s = normalizeNumerals(stripAr(clause)).replace(/\d{4}-\d{2}-\d{2}/g, (d) => ' '.repeat(d.length));
  const out: NumericClaim[] = [];
  const re = new RegExp(`(-?\\d+\\s*\\/\\s*\\d+|-?\\d+(?:\\.\\d+)?)\\s*(${UNIT_RE})?(?![\\p{L}\\p{N}])`, 'giu');
  let m: RegExpExecArray | null;
  while ((m = re.exec(s)) !== null) {
    const rawNum = m[1].replace(/\s+/g, '');
    const unit = m[2]?.trim();
    // bare 4-digit years are temporal anchors, handled separately
    if (!unit && /^(?:19|20)\d{2}$/.test(rawNum)) continue;
    const comparator = boundComparatorBefore(s.slice(0, m.index));
    try {
      const q = parseQuantity(unit ? `${rawNum} ${unit}` : rawNum);
      out.push({
        raw: m[0].trim(), value: rationalToString(q.value), dim: q.dim, comparator,
        ...(q.unit ? { unit: q.unit } : {}),
        ...(q.currencyCode ? { currencyCode: q.currencyCode } : {}),
      });
    } catch {
      out.push({ raw: m[0].trim(), value: rawNum, dim: [0, 0, 0, 0, 0], comparator });
    }
  }
  return out;
}

function extractTemporal(clause: string): string[] {
  const s = normalizeNumerals(stripAr(clause));
  const out: string[] = [];
  // A 4-digit number immediately followed by a physical/currency unit
  // is a quantity, never a calendar year: 2000 m, 2000 kg, 1950 L,
  // 2025 SAR must not emit year:2000 / year:2025.
  const NOT_UNIT = `(?![\\s]*(?:${UNIT_RE})(?![\\p{L}\\p{N}]))`;
  // Direction-qualified anchors: before/after/on + ISO date or year,
  // Arabic قبل/بعد + date/year. Flipping direction is temporal drift.
  for (const m of s.matchAll(/\b(before|after|on|by|until)\s+(\d{4}-\d{2}-\d{2})\b/gi)) {
    out.push(`${m[1].toLowerCase() === 'by' || m[1].toLowerCase() === 'until' ? 'before' : m[1].toLowerCase()}:${m[2]}`);
  }
  for (const m of s.matchAll(/(قبل|بعد)\s+(\d{4}-\d{2}-\d{2})/g)) {
    out.push(`${m[1] === 'قبل' ? 'before' : 'after'}:${m[2]}`);
  }
  for (const m of s.matchAll(new RegExp(`\\b(before|after)\\s+((?:19|20)\\d{2})\\b(?![-\\d])${NOT_UNIT}`, 'giu'))) {
    out.push(`${m[1].toLowerCase()}:year:${m[2]}`);
  }
  for (const m of s.matchAll(new RegExp(`(قبل|بعد)\\s+(?:عام\\s+|سنة\\s+)?((?:19|20)\\d{2})\\b(?![-\\d])${NOT_UNIT}`, 'gu'))) {
    out.push(`${m[1] === 'قبل' ? 'before' : 'after'}:year:${m[2]}`);
  }
  for (const m of s.matchAll(/\b\d{4}-\d{2}-\d{2}\b/g)) {
    if (!out.some((t) => t.endsWith(m[0]))) out.push(`on:${m[0]}`);
  }
  for (const m of s.matchAll(new RegExp(`(?:\\bin\\b|عام|سنة)\\s+((?:19|20)\\d{2})\\b(?![-\\d])${NOT_UNIT}`, 'giu'))) {
    out.push(`year:${m[1]}`);
  }
  // 'deadline' only for an explicit deadline phrase, or within/خلال
  // governing a time/duration unit — never a spatial distance
  // (within 2 km / within 2000 m is a bound, not a deadline).
  const explicitDeadline = /\b(?:deadline|no later than)\b/i.test(s)
    || /(?:في موعد أقصاه|قبل انتهاء|الموعد النهائي|خلال المهلة|خلال الموعد)/.test(s);
  const withinDuration = /\bwithin\s+(?:the\s+|a\s+|an\s+)?(?:\d+(?:\.\d+)?\s*)?(?:seconds?|minutes?|hours?|days?|weeks?|months?|years?|s|h)\b/i.test(s)
    || /خلال\s+(?:\d+(?:\.\d+)?\s*)?(?:ثانية|ثوان|دقيقة|دقائق|ساعة|ساعات|يوم|أيام|ايام|أسبوع|اسبوع|أسابيع|شهر|أشهر|سنة|سنوات|عام|أعوام)(?:\s|$)/.test(s);
  if (explicitDeadline || withinDuration) out.push('deadline');
  if (/\b(?:daily|every day)\b/i.test(s) || /يوميا|كل يوم/.test(s)) out.push('daily');
  if (/\b(?:weekly|every week)\b/i.test(s) || /أسبوعيا|اسبوعيا|كل أسبوع|كل اسبوع/.test(s)) out.push('weekly');
  if (/\b(?:monthly|every month)\b/i.test(s) || /شهريا|كل شهر/.test(s)) out.push('monthly');
  if (/\b(?:annually|yearly|every year)\b/i.test(s) || /سنويا|كل عام|كل سنة/.test(s)) out.push('annually');
  return [...new Set(out)];
}

// ---------------------------------------------------------------------------
// Frame extraction per clause
// ---------------------------------------------------------------------------

interface FrameDraft {
  relation: RelationKind; predicate: string; root: string; wazn: string;
  agent?: string; patient?: string; location?: string;
  /** Arabic transitive VSO with omitted repeated subject: inherit the
   *  preceding clause's agent in extractSemanticSignature. */
  proDrop?: boolean;
  /** Passive-participle implicit agent (see SemanticFrame). */
  implicitAgent?: boolean;
}

const REL_WAZN: Record<string, string> = {
  ACTION: 'FORM_I_ACTION', CAUSATIVE: 'FORM_IV_CAUSATIVE', RESULTANT: 'FORM_VII_RESULTANT',
  IS_A: 'IS_A', PART_OF: 'IS_A', CONTAINS: 'IS_A', BEFORE: 'FORM_I_ACTION',
  ATTR_VALUE: 'ATTR_VALUE', COMPARATIVE: 'COMPARATIVE', OBLIGATION: 'FORM_IV_CAUSATIVE',
  PROHIBITION: 'FORM_IV_CAUSATIVE', PROPERTY: 'PROPERTY', CLAUSE: 'FORM_I_ACTION',
};

/** Strip a trailing locative PP (in the place of knowing / في المعلم)
 *  from a role capture — location is an adjunct, not role identity. */
function stripLocativePP(raw: string | undefined): string | undefined {
  if (!raw) return raw;
  return raw
    .replace(/\s+(?:in|at|on)\s+(?:the\s+|a\s+|an\s+)?.*$/i, '')
    .replace(/\s+في\s+.*$/, '')
    .trim() || undefined;
}

function draft(relation: RelationKind, predicate: string, agent?: string, patient?: string, root?: string): FrameDraft {
  return {
    relation, predicate, wazn: REL_WAZN[relation],
    root: root ?? rootKeyOf(predicate)?.split('_')[0] ?? soilRootOf(predicate),
    agent: cleanEntity(stripLocativePP(agent)), patient: cleanEntity(stripLocativePP(patient)),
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

const AR_QUANTIFIER_TOKENS = new Set(['جميع', 'كل', 'كافة', 'بعض', 'معظم', 'أي', 'اي']);
const AR_PARTICLES = new Set(['أن', 'ان', 'إن', 'ما', 'لا', 'لم', 'لن', 'هو', 'هي', 'في', 'من', 'إلى', 'الى', 'على', 'عن', 'مع', 'عند', 'بعد', 'قبل', 'كان', 'كانت', 'يكون', 'ذو', 'ذات', 'هذا', 'هذه', 'ذلك', 'تلك', 'التي', 'الذي', 'قد', 'لقد', 'سوف', 'أيضا', 'ايضا', 'مثلا']);

/** Take one Arabic NP starting at i: quantifier+noun, definite noun,
 *  or noun+definite idafa. Returns [surface, nextIndex]. */
function takeArabicNP(toks: string[], i: number): [string, number] | null {
  const t = toks[i];
  if (!t || AR_PARTICLES.has(t)) return null;
  if (AR_QUANTIFIER_TOKENS.has(t) && toks[i + 1] && !AR_PARTICLES.has(toks[i + 1])) {
    return [`${t} ${toks[i + 1]}`, i + 2];
  }
  if (/^ال[ء-ي]{2,}$/.test(t)) return [t, i + 1];
  if (/^[ء-ي]{2,}$/.test(t) && toks[i + 1] && /^ال[ء-ي]{2,}$/.test(toks[i + 1])) {
    return [`${t} ${toks[i + 1]}`, i + 2];
  }
  if (/^[ء-ي]{2,}$/.test(t) || /^[A-Za-z][A-Za-z-]*$/.test(t)) return [t, i + 1];
  return null;
}

/** Arabic verb morphology by wazn template (live algebra, no verb
 *  list): imperfect person-prefix stems, derived past stems, and
 *  bare Form-I past only when the root algebra confirms the
 *  triliteral and a definite NP follows (علم العالم، كتب الطالب). */
function arVerbLike(t: string, next?: string, allowA = true): { form: string; root: string } | null {
  if (!t || AR_PARTICLES.has(t) || /^ال/.test(t) || /ة$/.test(t)) return null;
  if (/^(?:يجب|يتعين|يجوز|يمكن|يسمح|يحظر|يمنع|ينبغي|يكون|تكون|يتم)$/.test(t)) return null;
  // يلزم: modal only in impersonal syntax (يلزم على NP / يلزم أن);
  // otherwise the lexical Form IV verb of root ل-ز-م.
  if (t === 'يلزم' && (next === 'على' || next === 'أن' || next === 'ان')) return null;
  let form: string | null = null;
  // Ilal-merged two-letter past (آب أ-و-ب, بآ ب-أ-و, وآ و-أ-و):
  // hamza/weak radicals merge into آ, verb slot before a definite
  // subject NP recovers the root up to weak equivalence.
  if ((/^آ[ء-ي]$/.test(t) || /^[ء-ي]آ$/.test(t)) && next && /^ال[ء-ي]{2,}$/.test(next)) form = 'I';
  // Derived past stems before imperfect ت-: تعلم = Form V past
  // (تفعّل) in VSO slot, تفاعل = Form VI past — same priority as
  // the live morphology verbInfo template fallback.
  if (/^ت[ء-ي]ا[ء-ي]{2}$/.test(t)) form = 'VI';
  else if (/^ت[ء-ي]{3}$/.test(t)) form = 'V';
  // أ-initial imperfect/IV is noun-ambiguous (أساس) in SVO slot
  else if (/^[يتن][ء-ي]{3,}$/.test(t) || (allowA && /^أ[ء-ي]{3,}$/.test(t))) form = arFormOf(t);
  else if (/^است[ء-ي]{3}$/.test(t)) form = 'X';
  else if (/^ان[ء-ي]{3}$/.test(t)) form = 'VII';
  else if (/^ا[ء-ي]ت[ء-ي]{2}$/.test(t)) form = 'VIII';
  else if (allowA && /^أ[ء-ي]{3}$/.test(t)) form = 'IV';
  else if (/^[ء-ي]{3}$/.test(t) && next && /^ال[ء-ي]{2,}$/.test(next)) form = 'I';
  if (!form) return null;
  return { form, root: templateRootAr(t) ?? arVerbRoot(t) };
}

/** Arabic obligation/prohibition/permission: يجب/يحظر على NP PRED Y,
 *  يجوز لNP PRED Y — NP may carry a quantifier (جميع المهندسين،
 *  أي مقاول) or the ل+ال contraction (للمقاول، للموظفين). */
function arabicObligationFrame(s: string): FrameDraft | null {
  const toks = s.split(/\s+/).filter(Boolean);
  const head = toks[0];
  const kind = /^(?:يجب|يلزم|يتعين)$/.test(head) ? 'OBLIGATION'
    : /^(?:يحظر|يمنع|ممنوع|محظور)$/.test(head) ? 'PROHIBITION'
    : /^(?:يجوز|يمكن|يسمح)$/.test(head) ? 'OBLIGATION' : null;
  if (!kind) return null;
  let i = 1;
  if (toks[i] === 'على' || toks[i] === 'ل') i++;
  else if (toks[i] && /^ل/.test(toks[i]) && kind === 'OBLIGATION' && /^(?:يجوز|يمكن|يسمح)$/.test(head)) {
    // ل proclitic: للمقاول -> المقاول, لبعض -> بعض, لطالب -> طالب
    toks[i] = /^لل[ء-ي]/.test(toks[i]) ? `ال${toks[i].slice(2)}` : toks[i].slice(1);
  }
  const np = takeArabicNP(toks, i);
  if (!np) return null;
  i = np[1];
  if (toks[i] === 'أن' || toks[i] === 'ان') i++;
  const predicate = toks[i];
  if (!predicate) return null;
  const patient = toks.slice(i + 1).join(' ') || undefined;
  return draft(kind, predicate, np[0], patient, templateRootAr(predicate) ?? arVerbRoot(predicate));
}

/** Arabic nominal participle clause, roles by participle voice:
 *  active فاعل / مُفعِل / مُستفعِل (penultimate kasra) — subject is
 *  agent, following NP patient (الطالب كاتب الدرس, sunlight
 *  مُسَبِّبٌ evaporation); passive مفعول / مُفعَل / مُستفعَل
 *  (penultimate fatha) — subject is patient, بـ-NP is the explicit
 *  agent, bare form entails only an implicit same-root فاعل agent
 *  (evaporation مُسَبَّبٌ). The implicit agent is flagged as such:
 *  it matches a root-derived source agent algebraically, while a
 *  different named source agent still pinpoints as agent drift in
 *  compareMeaning of arbitrary text — never filled from the source. */
function arabicParticipleFrame(s: string, rawClause = ''): FrameDraft | null {
  const toks = s.split(/\s+/).filter(Boolean);
  const np = takeArabicNP(toks, 0);
  if (!np) return null;
  const part = toks[np[1]];
  if (!part || /^ال/.test(part)) return null;
  const rest = toks.slice(np[1] + 1).join(' ');
  const restIsAdjunct = !rest || /^في\s+/.test(rest);
  const root = templateRootAr(part) ?? (arVerbRoot(part).split('-').length === 3 ? arVerbRoot(part) : soilRootOf(part));
  const rawPart = rawClause.split(/\s+/).filter(Boolean)
    .find((t) => stripAr(t).replace(/[.,;:!?؟،؛"«»]/g, '') === part);
  // مفعول shapes: sound مكتوب, final-weak مضظيي, and HOLLOW
  // مَبِيع / مَقُول (م + C1 + weak C2 + C3, pattern و merged into
  // the weak radical). A damma-م vocalization (مُقِيم) is instead
  // the derived active participle, so hollow shape counts as
  // مفعول only without the derived-participle damma prefix.
  const mafulShape = /^م[ء-ي]{2}و[ء-ي]ة?$/.test(part) || /^م[ء-ي]{2}يي$/.test(part)
    || (/^م[^ا][يو][ء-ي]ة?$/.test(part) && !(rawPart && /^مُ/.test(rawPart)));
  // Voice from vocalization when present: derived participle
  // مُفعِل/مُستفعِل/مُفتعِل (kasra) vs مُفعَل/مُستفعَل (fatha).
  let voice: 'active' | 'passive' | null = null;
  // Derived participles carry damma on the م prefix (مُفعِل/مُفعَل);
  // fatha-prefix مَءِيب is مفعول of a weak-middle root, whose kasra
  // is a radical vowel, not active voice.
  if (rawPart && /^مُ/.test(rawPart) && !mafulShape) {
    const vowels = [...rawPart].filter((c) => /[ً-ٟ]/.test(c) && c !== 'ّ' && c !== 'ْ');
    const stemVowels = vowels.slice(0, -1); // drop final case/tanwin
    const penult = stemVowels[stemVowels.length - 1];
    if (penult === 'ِ') voice = 'active';
    else if (penult === 'َ') voice = 'passive';
  }
  // Form VII participle مُنْفَعِل (منكسر، hollow منباع): resultant
  // voice by wazn — the subject is the undergoer, no patient is
  // invented (الْمَبِيعُ مُنْبَاعٌ == the sold work becomes sold).
  if (((/^من[ء-ي]{3}$/.test(part) && part[3] !== 'و') || /^من[ء-ي]ا[ء-ي]$/.test(part))
    && restIsAdjunct && root.split('-').length === 3)
    return draft('RESULTANT', part, np[0], undefined, root);
  const active = !mafulShape && voice !== 'passive' && (voice === 'active'
    || /^مت[ء-ي]{3,}$/.test(part) || /^مست[ء-ي]{3}$/.test(part)
    || /^آ[ء-ي]{2}$/.test(part) // آئب فاعل of أ-و-ب, hamza+ا merged
    || (/^[ء-ي]ا[ء-ي]{2}$/.test(part) && root === `${part[0]}-${part[2]}-${part[3]}`));
  if (active && (restIsAdjunct || rest)) {
    const rel: RelationKind = /^مت/.test(part) ? 'RESULTANT' : 'ACTION';
    return draft(rel, part, np[0], restIsAdjunct ? undefined : rest, root);
  }
  const passive = mafulShape || voice === 'passive' || /^م[ء-ي]{3}ة?$/.test(part)
    || /^مست[ء-ي]{3}$/.test(part) || /^مآ[ء-ي]ة?$/.test(part); // مُآب مُفْعَل hamza-weak merged
  if (passive && root.split('-').length === 3) {
    const agentM = rest.match(/^بـ?\s*(.+)$/);
    if (agentM && !restIsAdjunct) return draft('ACTION', part, agentM[1], np[0], root);
    if (restIsAdjunct) {
      const [r1, r2, r3] = root.split('-');
      const d = draft('ACTION', part, `${r1}ا${r2}${r3}`, np[0], root);
      d.implicitAgent = true;
      return d;
    }
  }
  return null;
}

/** Arabic verbal clause by wazn valency: VSO علم العالم المعلوم,
 *  SVO العالم يعلم العلم, intransitive يتعلم المعلوم (Form V/VII/VI
 *  agent only), transitive pro-drop يعلم العلم (patient only, subject
 *  inherited from the preceding clause). */
function arabicVerbalFrame(s: string, clauseRaw = ''): FrameDraft | null {
  // Vocalized derived-form voice: يُفْعِلُ (prefix damma, sukun C1,
  // kasra C2) is Form IV causative — يُلْزِمُ root ل-ز-م, not the
  // modal and not Form I; يُفَعِّلُ (shadda C2) is Form II.
  const vocalForm = (bare: string): string | null => {
    const raw = clauseRaw.split(/\s+/).filter(Boolean)
      .find((t) => stripAr(t).replace(/[.,;:!?؟،؛"«»]/g, '') === bare);
    if (!raw) return null;
    if (/^[يتنأ]ُ[ء-ي]ْ[ء-ي]ِ/.test(raw)) return 'IV';
    if (/^[يتنأ]ُ[ء-ي]َ[ء-ي]ّ/.test(raw)) return 'II';
    return null;
  };
  const toks = s.split(/\s+/).filter(Boolean);
  if (toks.length < 2) return null;
  const intransitive = (form: string) => ['V', 'VII', 'VI', 'IX', 'VIII'].includes(form);
  const relationOf = (form: string): RelationKind =>
    form === 'IV' || form === 'II' ? 'CAUSATIVE' : form === 'V' || form === 'VII' ? 'RESULTANT' : 'ACTION';
  // Hamza/weak past homographic with a preposition (إلَى إ-ل-ي,
  // عَلَى ع-ل-و): verb slot only when two definite NPs follow
  // (subject + object) — a preposition reading would leave the
  // second NP ungoverned. Root recovered up to weak equivalence.
  if (/^(إلى|الى|على)$/.test(toks[0])) {
    const np1 = takeArabicNP(toks, 1);
    const np2 = np1 ? takeArabicNP(toks, np1[1]) : null;
    if (np1 && np2 && /^ال/.test(toks[1])) {
      const root = templateRootAr(toks[0].replace(/ى$/, 'ي')) ?? soilRootOf(toks[0]);
      return draft('ACTION', toks[0], np1[0], toks.slice(np1[1], np2[1]).join(' '), root);
    }
  }
  // Hamza-elided imperfect (يُرِي ر-أ-ي): the verb surface carries
  // only C1+C3; when its object is the same-root masdar (الرأي),
  // the masdar root binds the predicate root — stem radicals are
  // the masdar radicals with the hamza elided, in order.
  const elidedRoot = (verb: string, patientHead: string | undefined, fallback: string): string => {
    if (!patientHead || !/^[يتنأ][ء-ي]{2}$/.test(verb)) return fallback;
    const pRoot = templateRootAr(patientHead.replace(/^ال/, '')) ?? soilRootOf(patientHead);
    const radicals = pRoot.split('-');
    if (radicals.length === 3 && radicals.filter((r) => !/^[ءأإؤئ]$/.test(r)).join('') === verb.slice(1))
      return pRoot;
    return fallback;
  };
  // VSO
  const v0raw = arVerbLike(toks[0], toks[1]);
  const v0 = v0raw ? { ...v0raw, form: vocalForm(toks[0]) ?? v0raw.form } : null;
  if (v0) {
    const np1 = takeArabicNP(toks, 1);
    if (!np1) {
      const d = draft(relationOf(v0.form), toks[0], undefined, undefined, v0.root);
      d.proDrop = true;
      return d;
    }
    const rest = toks.slice(np1[1]);
    const np2 = rest.length && !/^في$/.test(rest[0]) ? takeArabicNP(rest, 0) : null;
    if (np2) return draft(relationOf(v0.form), toks[0], np1[0], rest.slice(0, np2[1]).join(' '),
      elidedRoot(toks[0], rest[0], v0.root));
    if (intransitive(v0.form)) return draft(relationOf(v0.form), toks[0], np1[0], undefined, v0.root);
    const d = draft(relationOf(v0.form), toks[0], undefined, np1[0],
      elidedRoot(toks[0], toks[1], v0.root));
    d.proDrop = true;
    return d;
  }
  // SVO
  const np = takeArabicNP(toks, 0);
  if (np) {
    const verb = toks[np[1]];
    const vRaw = verb ? arVerbLike(verb, toks[np[1] + 1], false) : null;
    const v = vRaw && verb ? { ...vRaw, form: vocalForm(verb) ?? vRaw.form } : null;
    if (v) {
      const rest = toks.slice(np[1] + 1).join(' ');
      const patient = rest && !/^في\s+/.test(rest) ? rest : undefined;
      return draft(relationOf(v.form), verb, np[0], intransitive(v.form) ? undefined : patient,
        elidedRoot(verb, toks[np[1] + 1], v.root));
    }
  }
  return null;
}

/** Vocalized Arabic passive voice is carried by the vowels alone:
 *  imperfect passive يُفْعَلُ (prefix damma, penultimate fatha) vs
 *  Form IV active يُفْعِلُ (penultimate kasra); past passive فُعِلَ
 *  (first radical damma, second kasra) vs active فَعَلَ. Diacritic
 *  stripping would erase the distinction, so detect it on the
 *  vocalized surface: PASSIVE_VERB + NP is a resultant whose NP is
 *  the undergoer (نائب الفاعل), not a pro-drop transitive object. */
function isVocalizedPassiveVerb(tok: string): boolean {
  const t = tok.replace(/[.,;:!?؟،؛"«»]/g, '');
  const bare = stripAr(t);
  if (!/^[ء-ي]{3,}$/.test(bare) || /^ال/.test(bare)) return false;
  const vowels = [...t].filter((c) => /[ً-ٟ]/.test(c));
  if (/^[يتنأ]ُ/.test(t)) {
    // Imperfect passive يُفْعَلُ / يُذَعْعُ / يُهَاثُ: prefix damma and
    // the last stem vowel is fatha (active IV يُفْعِلُ / يُذِعْعُ kasra).
    // Hamza-weak merged stem يُآبُ (أ-و-ب): the madda آ carries the
    // stem fatha with no vowel mark; active would be يُئِيبُ.
    const stemVowels = vowels.slice(1, -1).filter((v) => v !== 'ْ');
    if (stemVowels.length && stemVowels[stemVowels.length - 1] === 'َ') return true;
    if (/^[يتنأ]ُآ[ء-ي]ُ?$/.test(t)) return true;
  }
  // Doubled-weak past passive after shadda expansion (أُيي أ-ي-ي):
  // damma-initial with doubled final radical; active أَيي is fatha.
  if (vowels[0] === 'ُ' && bare.length === 3 && bare[1] === bare[2]
    && !/^[يتنأ]/.test(bare)) return true;
  // Final fatha, or shadda-final doubled passive (أُيَّ أ-ي-ي, where
  // the doubled radical carries the shadda and no final vowel).
  if ((/َ$/.test(t) || /ّ$/.test(t)) && (/^[ء-ي]ُ[ء-ي]ِ/.test(t) || /^أُ[ء-ي]ْ?[ء-ي]ِ/.test(t) || /^اُسْتُ[ء-ي]ْ?[ء-ي]ِ/.test(t)
    || /^[ء-ي]ِي[ء-ي]/.test(t)
    // Doubled past passive ذُعْعَ: first vowel damma, no kasra stem.
    || (vowels[0] === 'ُ' && !vowels.includes('ِ')))) return true;
  return false;
}

function arabicPassiveResultantFrame(clauseRaw: string): FrameDraft | null {
  const rawToks = clauseRaw.split(/\s+/).filter(Boolean);
  const bareToks = rawToks.map((t) => stripAr(t).replace(/[.,;:!?؟،؛"«»]/g, ''));
  const DISCOURSE = new Set(['لقد', 'قد', 'إنما', 'انما', 'إن', 'ان', 'إذ', 'اذ', 'وكذلك', 'ومن', 'ثم', 'وبسبب', 'ذلك', 'وفي', 'النهاية', 'لذلك', 'ما', 'و', 'ف']);
  let i = 0;
  // وفي as discourse (وفي النهاية) vs وفي as vocalized passive verb
  // (وُفِيَ الْمَوْفِيُّ إِلَّا...): voice vowels decide, never skip
  // a passive verb token as discourse glue.
  while (i < bareToks.length && DISCOURSE.has(bareToks[i])
    && !isVocalizedPassiveVerb(rawToks[i])) i++;
  if (i >= rawToks.length || !isVocalizedPassiveVerb(rawToks[i])) return null;
  const verb = bareToks[i];
  const np = takeArabicNP(bareToks, i + 1);
  if (!np) return null;
  const rest = bareToks.slice(np[1]).join(' ');
  // Explicit agent (بواسطة / من قبل NP): genuine passive action.
  const agentM = rest.match(/^(?:بواسطة|من قبل)\s+(.+)$/);
  if (agentM) return draft('ACTION', verb, agentM[1], np[0], (templateRootAr(verb) ?? arVerbRoot(verb)));
  // Qasr restatement (ما فُعِلَ NP إلا NP) and locative adjuncts do
  // not add a patient: the NP is the resultant undergoer.
  if (!rest || /^في\s+/.test(rest) || /^(?:إلا|الا)\s+/.test(rest)) {
    return draft('RESULTANT', verb, np[0], undefined, (templateRootAr(verb) ?? arVerbRoot(verb)));
  }
  return null;
}

function extractFrame(clauseRaw: string, modality: Modality): FrameDraft {
  // Structural root tags [C1-C2-C3] are identity, not surface syntax:
  // strip before parsing so "enacted [ز-خ-ر] the enacted [ز-خ-ر] work"
  // frames as enacted -> enacted work (tag carried as rootTag).
  clauseRaw = expandFinalShadda(clauseRaw.replace(/\[[ء-ي]-[ء-ي]-[ء-ي]\]/g, ' ')).replace(/\s+/g, ' ').trim();
  const clause = stripDiscourse(clauseRaw);
  const s = stripAr(clause);
  let m: RegExpMatchArray | null;

  // --- Balagha cleft: "it is specifically X that ..." — X is the
  // fronted role (patient when the inner clause has agent+verb,
  // agent when the inner clause is verb-initial).
  if ((m = s.match(/^it is (?:specifically )?(.+?) that (.+)$/i))) {
    const fronted = m[1];
    const inner = m[2];
    const comp = inner.match(/^(?:has|have|is|are)\s+(less|more|greater|higher|lower|faster|slower|bigger|smaller)\s+(?:([a-z]+)\s+)?than\s+(.+)$/i);
    if (comp) {
      const dir = /less|lower|slower|smaller/.test(comp[1].toLowerCase()) ? 'less' : 'more';
      const attr = comp[2] ? lemmaEn(comp[2]) : comp[1].toLowerCase();
      return draft('COMPARATIVE', `${dir}_${attr}_than`, fronted, comp[3]);
    }
    const caus = inner.match(/^(causes?|leads to|results in|produces?|prevents?|increases?|decreases?|reduces?|lowers?|raises?)\s+(.+)$/i);
    if (caus) {
      const v = verbLemmaEn(caus[1].split(' ')[0]);
      const pred = v === 'lead' || v === 'result' || v === 'produce' ? 'causes' : `${v}s`;
      return draft('CAUSATIVE', pred, fronted, caus[2], 'س-ب-ب');
    }
    const d = extractFrame(inner, modality);
    if (!d.patient && cleanEntity(fronted) !== d.agent) d.patient = cleanEntity(stripLocativePP(fronted));
    else if (!d.agent) d.agent = cleanEntity(stripLocativePP(fronted));
    return d;
  }
  // --- English resultant: X becomes/stands/remains <participle>
  if ((m = s.match(/^(.+?)\s+(?:becomes|become|became|stands|stand|stood|remains|remain|remained)\s+(?:not\s+)?([a-z]+)\b.*$/i))
    && isParticipleEn(m[2])) {
    const verb = verbLemmaEn(m[2]);
    return draft('RESULTANT', verb, m[1], undefined, EN_TO_ROOT.get(verb));
  }
  // --- Arabic obligation/prohibition/permission (quantifier NP aware)
  if (/[؀-ۿ]/.test(s)) {
    const obl = arabicObligationFrame(s);
    if (obl) return obl;
    const passive = arabicPassiveResultantFrame(clauseRaw);
    if (passive) return passive;
  }

  // --- Obligation / prohibition, English passive: X must be VERBed by Y
  if ((m = s.match(/^(.+?)\s+(?:must|shall|should|may|can)\s+(?:not\s+)?be\s+([a-z]+)\s+by\s+(.+)$/i))
    && isParticipleEn(m[2])) {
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
  // Arabic participial Y مُسَبَّبٌ (بـX): explicit بـ-agent when present;
  // bare form falls through to the general participle frame, which
  // names the implicit same-root agent algebraically.
  if ((m = s.match(/^(.+?)\s+(?:مسبب)\s+بـ?\s*(.+)$/))) {
    return draft('CAUSATIVE', 'causes', m[2], m[1], 'س-ب-ب');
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
    // Participial property (was seized / is built) lemmatizes as a
    // verb, so active seized == passive was seized predicate-wise.
    return draft('PROPERTY',
      isParticipleEn(m[2]) ? verbLemmaEn(m[2]) : lemmaEn(m[2]), m[1], undefined);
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
  if ((m = s.match(/^(.+?)\s+(?:is|are|was|were)\s+(?:not\s+)?([a-z]+)\s+by\s+(.+)$/i))
    && isParticipleEn(m[2])) {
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
      const isVerbShape = /(?:s|ed|ing)$/.test(raw) || EN_VERB_FORMS.has(raw) || EN_VERB_FORMS.has(lemma) || lemma !== raw || /[aeiou][vzcgs]e$/.test(raw);
      if (!isVerbShape) continue;
      const subject = toks.slice(0, i).join(' ');
      let object = toks.slice(i + 1).join(' ')
        .replace(/^(?:in|on|at|within|before|after|by)\s+.*$/i, '')
        .replace(/\s+(?:in|on|at|within|before|after|by)\s+.*$/i, '');
      if (!cleanEntity(subject)) break;
      return draft('ACTION', lemma, subject, object || undefined, EN_TO_ROOT.get(lemma));
    }
  }

  // --- Arabic nominal participle / verbal clause by wazn algebra
  if (/[؀-ۿ]/.test(s)) {
    const part = arabicParticipleFrame(s, clauseRaw);
    if (part) return part;
    const verbal = arabicVerbalFrame(s, clauseRaw);
    if (verbal) return verbal;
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
  const frames: SemanticFrame[] = [];
  splitClauses(text).forEach((clause, i) => {
    const modality = detectModality(clause);
    const d = extractFrame(clause, modality);
    // Lexicon-free structural root tag [C1-C2-C3]: explicit root
    // identity for the predicate and for structural enact-family
    // roles (enacter / enacted work / enacting process), so an
    // unseen root links EN surface <-> AR surface with no dictionary.
    const rootTag = clause.match(/\[([ء-ي]-[ء-ي]-[ء-ي])\]/)?.[1];
    if (rootTag && ['ACTION', 'CAUSATIVE', 'RESULTANT', 'OBLIGATION', 'PROHIBITION'].includes(d.relation)) {
      d.root = rootTag;
    }
    const structuralRole = (e?: string) => Boolean(e && /^enact(?:er|ed|ing)?$/.test(e));
    const roleRoot = (e?: string) => (rootTag && structuralRole(e) ? rootTag : rootKeyOf(e));
    // Arabic pro-drop: transitive VSO omitting the repeated subject
    // inherits the preceding clause's agent (يعلم العلم after
    // علم العالم المعلوم — subject is العالم, patient العلم).
    if (d.proDrop && !d.agent && frames.length && frames[frames.length - 1].agent) {
      d.agent = frames[frames.length - 1].agent;
    }
    // obligation surface with may-modality stays OBLIGATION relation;
    // modality field carries must/may/must_not strength for drift.
    const lexicalModalityVerb = ['يجب', 'يلزم', 'يتعين', 'يجوز', 'يمكن', 'يسمح', 'يحظر', 'يمنع', 'جائز', 'مسموح', 'ممنوع', 'محظور'].includes(d.predicate)
      && !['OBLIGATION', 'PROHIBITION'].includes(d.relation);
    frames.push({
      id: `F${i + 1}`,
      clause,
      root: d.root,
      wazn: d.wazn,
      relation: d.relation,
      predicate: d.predicate,
      ...(d.agent ? { agent: d.agent, agentRoot: roleRoot(d.agent) } : {}),
      ...(d.implicitAgent ? { agentImplicit: true } : {}),
      ...(d.patient ? { patient: d.patient, patientRoot: roleRoot(d.patient) } : {}),
      ...(rootTag ? { rootTag } : {}),
      ...(d.location ? { location: d.location } : {}),
      polarity: detectPolarity(clause, modality),
      quantifier: detectQuantifier(clause),
      modality: lexicalModalityVerb ? 'none' : modality,
      numeric: extractNumeric(clause),
      temporal: extractTemporal(clause),
    });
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
      numeric: a.attr ? [{ raw: `${a.attr.value} ${a.attr.unit}`, value: String(a.attr.value), dim: [0, 0, 0, 0, 0] as DimVector, unit: a.attr.unit, comparator: '==' as const }] : [],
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
    const agentAr = c.relation === 'CONTAINS' ? c.patientAr : c.agentAr;
    const patientAr = c.relation === 'CONTAINS' ? c.agentAr : c.patientAr;
    // Bind role roots from the clause's Arabic morphological surface:
    // when agentAr/patientAr extract (by wazn algebra, no lexicon)
    // back to clause.root — the root-derived فاعل/مفعول/مصدر roles of
    // an unseen root — that root is the role identity, linking the
    // English structural surface (enacter / enacted [root] work) to
    // the Arabic surface (زاخر / مزخور) with zero dictionary entries.
    const boundRoot = (ar: string | undefined, en: string | undefined): string | undefined => {
      const bare = cleanEntity(ar);
      const candidates = bare ? [templateRootAr(bare), AR_TO_ROOT.get(bare), soilRootOf(bare)] : [];
      if (candidates.some((x) => x && rootsMatch(x, c.root))) return c.root;
      return rootKeyOf(en);
    };
    const rootTag = [c.predicateRaw, c.agentEn, c.patientEn ?? '']
      .map((x) => x.match(/\[([ء-ي]-[ء-ي]-[ء-ي])\]/)?.[1]).find(Boolean);
    return {
      id: `F${i + 1}`, clause: `${c.agentEn} ${c.predicateRaw} ${c.patientEn ?? ''}`.trim(),
      root: c.root, wazn: REL_WAZN[rel], relation: rel,
      predicate: c.relation === 'CAUSATIVE' ? 'causes' : c.relation === 'CONTAINS' ? 'part_of'
        : c.predicateRaw.replace(/\[[ء-ي]-[ء-ي]-[ء-ي]\]/g, '').replace(/\s+/g, ' ').trim(),
      ...(agent ? { agent, agentRoot: boundRoot(agentAr, agent) } : {}),
      ...(patient ? { patient, patientRoot: boundRoot(patientAr, patient) } : {}),
      ...(rootTag ? { rootTag } : {}),
      polarity: c.polarity, quantifier: 'unspecified' as Quantifier, modality: 'none' as Modality,
      numeric: c.attr ? [{ raw: `${c.attr.value} ${c.attr.unit}`, value: String(c.attr.value), dim: [0, 0, 0, 0, 0] as DimVector, unit: c.attr.unit, comparator: '==' as const }] : [],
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
  if (a.predicate === b.predicate || rootsMatch(a.root, b.root)) score += 3;
  if (entityMatch(a.agent, a.agentRoot, b.agent, b.agentRoot)) score += 3;
  if (entityMatch(a.patient, a.patientRoot, b.patient, b.patientRoot)) score += 3;
  // crossed roles still pair (role_swap is reported, not missing+invented)
  if (entityMatch(a.agent, a.agentRoot, b.patient, b.patientRoot)
    && entityMatch(a.patient, a.patientRoot, b.agent, b.agentRoot)) score += 5;
  if (a.numeric.length && b.numeric.length) score += 1;
  return score;
}

function numericKey(n: NumericClaim): string {
  return `${n.comparator}${n.value}|${n.dim.join(',')}|${n.currencyCode ?? ''}`;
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
    if ((sf.predicate !== tf.predicate && !rootsMatch(sf.root, tf.root))
      || (sf.rootTag && tf.rootTag && sf.rootTag !== tf.rootTag)) {
      push('predicate_drift', `predicate ${sf.predicate} [${sf.rootTag ?? sf.root}] → ${tf.predicate} [${tf.rootTag ?? tf.root}]`, sf, tf);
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
    ? `مُتَكَافِئٌ: الفرق الدلالي = 0 في ${srcSig.frames.length} جملة؛ حُفظ النفي والمكمِّم والجهة والأدوار والمسند والعدد والوحدة والزمن. غير مُتحقَّق منه — أنت المُتحقِّق.`
    : `غير مُتَكَافِئٍ: الفرق الدلالي = ${diffs.length} — ${diffs.map((d) => DIFF_AR[d.kind]).join('، ')}. غير مُتحقَّق منه — أنت المُتحقِّق.`;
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
        const targetAr = extractSemanticSignature(r.arabicText);
        if (reg === 'participial') {
          // Generated participial surface drops the named agent
          // (evaporation مُسَبَّبٌ): the agent link is recoverable
          // from the bundle clause structure that generated this
          // register, and only there. Bind an implicit-agent frame
          // to the source clause with matching root + patient.
          // Arbitrary text in compareMeaning gets no such binding —
          // a dropped named agent there still pinpoints as drift.
          for (const tf of targetAr.frames) {
            if (!tf.agentImplicit) continue;
            const sf = source.frames.find((f) => f.agent
              && rootsMatch(f.root, tf.root)
              && entityMatch(f.patient, f.patientRoot, tf.patient, tf.patientRoot));
            if (sf) { tf.agent = sf.agent; tf.agentRoot = sf.agentRoot; }
          }
        }
        const diffsAr = diffSemanticSignatures(source, targetAr).diffs;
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
    ? 'لم تُولَّد حزمة جبرية من المصدر — لا إعادة صياغة ولا ادعاء. غير مُتحقَّق منه — أنت المُتحقِّق.'
    : equivalent
      ? 'برهان إعادة الصياغة: الفرق الدلالي = 0 في السجلات البلاغية الخمسة (عربي + إنجليزي). غير مُتحقَّق منه — أنت المُتحقِّق.'
      : `برهان إعادة الصياغة: الفرق الدلالي = ${semanticDiff} في السجلات الخمسة. الانحراف مُحدَّد في البطاقة. غير مُتحقَّق منه — أنت المُتحقِّق.`;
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
