import type { SoilAtom } from './soilIr';
import { extractRootFromBareStem } from './unzipper';
import { DEFAULT_LEXICON } from './lexicon';
const rootOf = (w: string) => { try { return extractRootFromBareStem(w, DEFAULT_LEXICON); } catch { return ''; } };

/**
 * Semantic-type ontology dimension: Arabic as code, types as the type
 * system. Type is derived wazn-first (masdar=EVENT, mif'al=INSTRUMENT,
 * maf'al=PLACE, fa'il=AGENT, maf'ul=PATIENT, fa'il-adjective=PROPERTY);
 * a small closed seed field covers animate/abstract/time/nature heads
 * that wazn alone cannot type (soil may extend it, unverified).
 * Balagha on top of types:
 *  - isti'ara (استعارة): selectional mismatch — an animate-required
 *    verb (ضحك/بكى/نطق) predicated of abstract/time/nature, or is_a
 *    across disjoint types (العلم نور). Figurative, never literal fact.
 *  - kinaya (كناية): trait adjective + idafa of body/possession
 *    (كثير الرماد، طويل النجاد) stands for a trait; trait itself is
 *    soil knowledge, left unresolved, atom stays unverified.
 *  - saj' (سجع): consecutive clause-final rhyme; form only, mints no
 *    fact and changes no atom.
 *  - hadhf (حذف): conjunct ellipsis كتب الطالب الدرس والمعلم الكتاب
 *    recovers the elided verb for the second conjunct.
 * Soil self-typing: the document types its own unknown entities.
 * Positive is_a/equals edges (and nominal-class predicate atoms,
 * طائر[البومة]) form a type graph; an entity whose own type is
 * UNKNOWN inherits the strong type of its class, transitively
 * (الزمرد جوهرة، الجوهرة حجر => الزمرد CONCRETE), so a later
 * ابتسم الزمرد is isti'ara and ابتسمت البومة (البومة طائر) stays
 * literal. Only strong types propagate (seed fields, masdar EVENT,
 * مفعال INSTRUMENT, nisba ABSTRACT); weak wazn leans (مفعل PLACE,
 * فاعل AGENT) never type another entity. Conflicting class types
 * inherit nothing (honest unresolved), negative is_a types nothing,
 * a known-type subject never inherits (العلم نور stays isti'ara,
 * not retyped CONCRETE). Inherited type is soil growth: it only
 * steers figurative/literal typing, mints no fact, verified:false,
 * tier of the weakest edge on the chain.
 * Kinaya trait resolution: trait stays unresolved unless the soil
 * itself states it — يعني/يدل/يرمز/is_a with the kinaya phrase as
 * subject, or a nominal trait predicate over the phrase
 * (كثير الرماد كرم). Resolved trait rides as args[2] with the soil
 * claim in provenance; conflicting traits leave it unresolved.
 * Invariants: root/tier/verified:false never promoted by rhetoric.
 */
export type SemType = 'ANIMATE' | 'ABSTRACT' | 'CONCRETE' | 'PLACE' | 'TIME' | 'EVENT' | 'INSTRUMENT' | 'AGENT' | 'PATIENT' | 'PROPERTY' | 'UNKNOWN';
const strip = (s: string) => s.replace(/[\u064b-\u0652\u0640]/g, '');
const toks = (s: string) => strip(s).replace(/[.,;:!?؟،؛()«»"]/g, ' ').split(/\s+/).filter(Boolean);
const head = (s: string) => { const w = strip(s).split('_')[0].replace(/^ال/, ''); const m = w.match(/^(.{3,}?)(ها|هم|هن|ه|ك|ي)$/); return m ? m[1] : w; };

const ANIMATE = new Set(['إنسان', 'رجل', 'امرأة', 'طفل', 'طالب', 'طالبة', 'معلم', 'كاتب', 'شاعر', 'ملك', 'أسد', 'حصان', 'طائر', 'سمك', 'كلب', 'قط', 'ناس', 'قوم', 'أم', 'أب', 'ابن', 'بنت', 'شيخ', 'فتى', 'فتاة', 'عالم', 'حكيم', 'بطل', 'جندي', 'فلاح', 'تاجر', 'طبيب', 'مهندس', 'قاضي', 'وزير', 'رئيس', 'شعب', 'جيش', 'حيوان', 'كائن']);
const ABSTRACT = new Set(['علم', 'حق', 'عدل', 'حب', 'خوف', 'أمل', 'حرية', 'سلام', 'حرب', 'قوة', 'ضعف', 'حياة', 'موت', 'روح', 'عقل', 'قلب', 'فكر', 'إيمان', 'كفر', 'صدق', 'كذب', 'جمال', 'قبح', 'خير', 'شر', 'نصر', 'هزيمة', 'مجد', 'شرف', 'كرامة', 'ذل', 'عز', 'جهل', 'حكمة', 'أدب', 'شعر', 'فن', 'دين', 'قانون', 'نظام', 'فكرة', 'معنى', 'حقيقة', 'وهم', 'حلم', 'ذكرى', 'سعادة', 'حزن', 'فرح', 'غضب', 'رحمة', 'ظلم', 'ظلام']);
const TIME = new Set(['صباح', 'مساء', 'ليل', 'نهار', 'يوم', 'سنة', 'عام', 'شهر', 'أسبوع', 'ساعة', 'وقت', 'زمن', 'عصر', 'فجر', 'ظهر', 'مغرب', 'عشاء', 'شتاء', 'صيف', 'ربيع', 'خريف', 'ماضي', 'مستقبل', 'حاضر', 'أبد', 'دهر']);
const NATURE = new Set(['حجر', 'سحاب', 'برق', 'شمس', 'قمر', 'بحر', 'نهر', 'ريح', 'مطر', 'نار', 'نور', 'أرض', 'سماء', 'جبل', 'شجر', 'زهر', 'ورد', 'ماء', 'هواء', 'تراب', 'رمل', 'ثلج', 'غيم', 'نجم', 'كوكب', 'ضوء', 'ظل', 'موج', 'صخر', 'حديد', 'ذهب', 'فضة', 'خشب', 'باب', 'دار', 'بيت', 'طريق', 'جسر', 'سفينة', 'قلم', 'كتاب', 'سيف', 'رماد', 'نجاد', 'قرط', 'يد', 'لسان', 'عين', 'وجه', 'رأس', 'صدر', 'ظهر', 'جناح', 'دم', 'عظم', 'جلد']);
const PLACE = new Set(['مدينة', 'قرية', 'بلد', 'وطن', 'مدرسة', 'جامعة', 'مسجد', 'سوق', 'مكتب', 'مجلس', 'مقعد', 'منزل', 'قصر', 'حديقة', 'ميدان', 'شارع', 'حي', 'منطقة', 'دولة', 'مملكة', 'جزيرة', 'صحراء', 'وادي', 'كهف', 'غابة', 'حقل', 'مزرعة', 'ميناء', 'مطار', 'محطة', 'مستشفى', 'مصنع', 'متحف', 'مكتبة']);

/** Semantic type of a word/NP head: wazn algebra first, seed field second. */
export function semTypeOf(word: string): SemType {
  const w = head(word);
  if (!w || w.length < 2) return 'UNKNOWN';
  if (ANIMATE.has(w)) return 'ANIMATE';
  if (TIME.has(w)) return 'TIME';
  if (ABSTRACT.has(w)) return 'ABSTRACT';
  if (PLACE.has(w)) return 'PLACE';
  if (NATURE.has(w)) return 'CONCRETE';
  // wazn algebra
  if (/^است[\u0621-\u064a]{2}ا[\u0621-\u064a]$/.test(w) || /^ان[\u0621-\u064a]{2}ا[\u0621-\u064a]$/.test(w) || /^ات[\u0621-\u064a]{2}ا[\u0621-\u064a]$/.test(w) || /^ت[\u0621-\u064a]{2}ي[\u0621-\u064a]$/.test(w) || /^م[\u0621-\u064a]ا[\u0621-\u064a]لة$/.test(w) || /^ت[\u0621-\u064a]ا[\u0621-\u064a]{2}$/.test(w)) return 'EVENT'; // استفعال/انفعال/افتعال/تفعيل/مفاعلة/تفاعل masdar
  if (/^م[\u0621-\u064a]{2}ا[\u0621-\u064a]$/.test(w)) return 'INSTRUMENT'; // مفعال
  if (/^[\u0621-\u064a]ا[\u0621-\u064a]{2}$/.test(w)) return 'AGENT'; // فاعل
  if (/^م[\u0621-\u064a]{2}و[\u0621-\u064a]$/.test(w)) return 'PATIENT'; // مفعول
  if (/^م[\u0621-\u064a]{3,4}$/.test(w) && !/ة$/.test(w)) return 'PLACE'; // مفعل مكان leaning
  if (/^[\u0621-\u064a]{2}ي[\u0621-\u064a]$/.test(w)) return 'PROPERTY'; // فعيل
  if (/ية$/.test(w)) return 'ABSTRACT'; // nisba-masdar صناعية/حرية shape
  return 'UNKNOWN';
}
/** Strong type: safe to propagate through the soil type graph.
 *  Seed fields + derivational EVENT/INSTRUMENT + nisba ABSTRACT.
 *  Weak wazn leans (مفعل PLACE, فاعل AGENT, مفعول PATIENT, فعيل
 *  PROPERTY) describe the word itself, never type another entity. */
export function strongTypeOf(word: string): SemType {
  const w = head(word);
  if (!w || w.length < 2) return 'UNKNOWN';
  if (ANIMATE.has(w)) return 'ANIMATE';
  if (TIME.has(w)) return 'TIME';
  if (ABSTRACT.has(w)) return 'ABSTRACT';
  if (PLACE.has(w)) return 'PLACE';
  if (NATURE.has(w)) return 'CONCRETE';
  const t = semTypeOf(word);
  return t === 'EVENT' || t === 'INSTRUMENT' || t === 'ABSTRACT' ? t : 'UNKNOWN';
}
export interface SoilType { type: SemType; via: string[]; tier: SoilAtom['provenance']['tier'] }
const TIER_RANK: Record<SoilAtom['provenance']['tier'], number> = { USER: 4, AXIOM: 3, STRUCTURED: 2, WEB_PROSE: 1 };
const weakerTier = (a: SoilAtom['provenance']['tier'], b: SoilAtom['provenance']['tier']) => TIER_RANK[a] <= TIER_RANK[b] ? a : b;

/** Document self-typing over its own soil atoms. Returns head ->
 *  inherited type for entities whose own type is UNKNOWN. */
export function documentTypes(atoms: SoilAtom[]): Map<string, SoilType> {
  interface Edge { from: string; to: string; tier: SoilAtom['provenance']['tier'] }
  const edges: Edge[] = [];
  for (const a of atoms) {
    if (a.polarity !== 'POSITIVE' || !a.args[0]) continue;
    if ((a.predicate === 'is_a' || a.predicate === 'equals') && a.args[1]) {
      edges.push({ from: head(a.args[0]), to: a.args[1], tier: a.provenance.tier });
    } else if (a.args.length === 1 && strongTypeOf(a.predicate) !== 'UNKNOWN' && head(a.predicate) !== head(a.args[0])) {
      edges.push({ from: head(a.args[0]), to: a.predicate, tier: a.provenance.tier }); // nominal class: طائر[البومة]
    }
  }
  const known = new Map<string, SoilType>();
  const conflicted = new Set<string>();
  for (let round = 0; round < edges.length + 1; round++) {
    let changed = false;
    for (const e of edges) {
      if (conflicted.has(e.from) || semTypeOf(e.from) !== 'UNKNOWN') continue;
      const direct = strongTypeOf(e.to);
      const inherited = direct !== 'UNKNOWN' ? { type: direct, via: [e.to], tier: e.tier }
        : known.has(head(e.to)) ? { type: known.get(head(e.to))!.type, via: [e.to, ...known.get(head(e.to))!.via], tier: weakerTier(e.tier, known.get(head(e.to))!.tier) }
        : null;
      if (!inherited) continue;
      const prev = known.get(e.from);
      if (prev && prev.type !== inherited.type) { known.delete(e.from); conflicted.add(e.from); changed = true; }
      else if (!prev) { known.set(e.from, inherited); changed = true; }
    }
    if (!changed) break;
  }
  return known;
}
/** Effective type: own algebra/seed type first, soil graph second. */
export function effectiveTypeOf(word: string, types: Map<string, SoilType>): SemType {
  const own = semTypeOf(word);
  return own !== 'UNKNOWN' ? own : types.get(head(word))?.type ?? 'UNKNOWN';
}

/** Kinaya trait from soil only: يعني/يدل/يرمز/is_a over the phrase,
 *  or a nominal trait predicate over it. Conflict => unresolved. */
export function resolveKinayaTrait(phrase: string, atoms: SoilAtom[]): { trait: string; claim: string } | null {
  const found = new Map<string, string>();
  for (const a of atoms) {
    if (a.polarity !== 'POSITIVE' || head(a.args[0] ?? '') !== head(phrase) || strip(a.args[0] ?? '') !== strip(phrase)) continue;
    if (/^(يعني|يدل|يرمز|is_a|equals)$/.test(a.predicate) && a.args[1] && !kinayaPhrase(a.args[1])) found.set(head(a.args[1]), a.provenance.claim);
    else if (a.args.length === 1 && /^[\u0621-\u064a]{3,}$/.test(a.predicate) && !isAnimateVerb(a.predicate) && !/^[يتنأ]/.test(a.predicate)) found.set(head(a.predicate), a.provenance.claim);
  }
  if (found.size !== 1) return null;
  const [[trait, claim]] = [...found.entries()];
  return { trait, claim };
}

/** Animate-required verb roots: speech, affect, cognition, sleep. */
const ANIMATE_VERB_ROOTS = new Set(['ض-ح-ك', 'ب-ك-ي', 'ب-س-م', 'ن-ط-ق', 'ق-و-ل', 'ك-ل-م', 'غ-ن-ي', 'ر-ق-ص', 'ن-و-م', 'ي-ق-ظ', 'ح-ل-م', 'ف-ك-ر', 'ش-ع-ر', 'ب-ك-ى', 'ص-ر-خ', 'ه-م-س', 'غ-ض-ب', 'ف-ر-ح', 'ح-ز-ن', 'خ-و-ف', 'ح-ب-ب', 'ك-ر-ه', 'أ-م-ل', 'ي-ئ-س', 'ن-د-م', 'خ-ج-ل', 'ع-ج-ب', 'د-ه-ش', 'س-أ-ل', 'ج-و-ب', 'د-ع-و', 'ن-د-ي', 'و-ع-د', 'ك-ذ-ب', 'ص-د-ق']);
const verbRootOf = (pred: string) => rootOf(head(pred).replace(/^[يتنأ](?=[\u0621-\u064a]{2,})/, ''));
export const isAnimateVerb = (pred: string) => ANIMATE_VERB_ROOTS.has(verbRootOf(pred)) || ANIMATE_VERB_ROOTS.has(rootOf(head(pred)));
const NON_ANIMATE: SemType[] = ['ABSTRACT', 'TIME', 'CONCRETE', 'PLACE', 'EVENT', 'INSTRUMENT'];
// EVENT (masdar) object is a definition nominalization, never isti'ara.
const DISJOINT: [SemType, SemType][] = [['ABSTRACT', 'CONCRETE'], ['ABSTRACT', 'ANIMATE'], ['ABSTRACT', 'PLACE'], ['TIME', 'ANIMATE'], ['TIME', 'CONCRETE']];
const disjoint = (a: SemType, b: SemType) => DISJOINT.some(([x, y]) => (a === x && b === y) || (a === y && b === x));

/** Kinaya phrase: trait adjective (فعيل/كثير/طويل...) + idafa body/possession. */
const KINAYA_ADJ = /^(كثير|قليل|طويل|قصير|بعيد|قريب|عريض|واسع|ضيق|ثقيل|خفيف|نظيف|طاهر|عفيف|شريف|كريم|بخيل)$/;
const KINAYA_NOUN = new Set(['رماد', 'نجاد', 'قرط', 'يد', 'لسان', 'باب', 'دار', 'ثوب', 'رداء', 'وجه', 'صدر', 'ظهر', 'جيب', 'كف', 'سيف', 'عرض', 'سمعة', 'ظل', 'جناح', 'قامة', 'ذراع', 'عنق', 'جبهة']);
export function kinayaPhrase(phrase: string): boolean {
  const p = strip(phrase).split('_').filter(Boolean);
  return p.length >= 2 && KINAYA_ADJ.test(p[0].replace(/^ال/, '')) && KINAYA_NOUN.has(head(p[1]));
}

/** Saj': consecutive clauses ending in the same rhyme (final 2 letters). */
export function sajPairs(text: string): number {
  const clauses = strip(text).split(/[،؛.!?؟\n]+/).map((c) => c.trim()).filter((c) => c.split(/\s+/).length >= 3);
  let n = 0;
  for (let i = 1; i < clauses.length; i++) {
    const a = toks(clauses[i - 1]).pop() ?? ''; const b = toks(clauses[i]).pop() ?? '';
    if (a.length >= 3 && b.length >= 3 && a.slice(-2) === b.slice(-2) && a !== b) n++;
  }
  return n;
}
export const hasIstiaara = (claim: string) => {
  const t = toks(claim);
  return t.length >= 2 && isAnimateVerb(t[0]) && NON_ANIMATE.includes(semTypeOf(t[1]));
};
export const hasKinaya = (claim: string) => {
  const t = toks(claim);
  return t.some((_, i) => i + 1 < t.length && kinayaPhrase(`${t[i]}_${t[i + 1]}`));
};

/**
 * Majaz mursal (المجاز المرسل): figurative by relation, not similarity
 * (that is isti'ara). Relation algebra over the soil graph + finite
 * anatomical/place classes:
 *  part_for_whole   العيون تراقب / أرسلت العيون (part named, whole meant)
 *  whole_for_part   أصابعهم في آذانهم (whole named, fingertip meant)
 *  place_for_inhabitants اسأل القرية (place named, people meant)
 *  cause_for_effect رعينا الغيث (rain named, vegetation meant)
 * Soil-graph form: term part_of whole in soil + animate verb on term
 * => majaz(part_for_whole, term, whole, verb), never literal fact.
 * اعتبار ما كان/سيكون needs temporal type of object: unresolved here.
 */
const PART_NOUN = new Set(['عين', 'عيون', 'يد', 'أيدي', 'رأس', 'قلب', 'لسان', 'وجه', 'رقبة', 'صدر', 'أذن', 'آذان', 'إصبع', 'أصابع', 'كف', 'ذراع', 'عنق', 'جبين', 'ظهر', 'ساق', 'قدم']);
const PLACE_INHABITED = new Set(['قرية', 'مدينة', 'بلدة', 'بلد', 'دار', 'وطن', 'أرض', 'مصر', 'بغداد', 'دمشق', 'القاهرة']);
const CAUSE_NOUN = new Set(['غيث', 'مطر', 'سحاب', 'نار', 'شمس']);
export type MajazRelation = 'part_for_whole' | 'whole_for_part' | 'place_for_inhabitants' | 'cause_for_effect';
export function majazOf(claim: string): { relation: MajazRelation; term: string } | null {
  const t = toks(claim);
  // whole_for_part: part-noun + في + part-noun
  const fi = t.indexOf('في');
  if (fi >= 1 && t[fi + 1] && PART_NOUN.has(head(t[fi - 1])) && PART_NOUN.has(head(t[fi + 1])))
    return { relation: 'whole_for_part', term: t[fi - 1] };
  // place_for_inhabitants: animate verb + inhabited place (subject or object)
  if (t.length >= 2 && isAnimateVerb(t[0]) && PLACE_INHABITED.has(head(t[1])))
    return { relation: 'place_for_inhabitants', term: t[1] };
  // part_for_whole: part noun subject of a verb (العيون تراقب) or
  // definite part-noun object of a sending/placing verb (أرسلت العيون)
  if (t.length >= 2 && PART_NOUN.has(head(t[0])) && /^[يتنأ][\u0621-\u064a]{2,}$/.test(t[1]))
    return { relation: 'part_for_whole', term: t[0] };
  if (t.length >= 2 && /^(أرسل|أرسلت|بعث|بعثت|وضع|وضعت|جعل|جعلت|يجعلون|ترسل|يبعث)$/.test(t[0]) && PART_NOUN.has(head(t[1])))
    return { relation: 'part_for_whole', term: t[1] };
  // cause_for_effect: grazing/eating verb + rain noun object
  if (t.length >= 2 && /^(رعى|رعينا|رعت|أكل|أكلنا)$/.test(t[0]) && CAUSE_NOUN.has(head(t[1])))
    return { relation: 'cause_for_effect', term: t[1] };
  return null;
}
export const hasMajaz = (claim: string) => majazOf(claim) !== null;

function repairAtom(a: SoilAtom, types: Map<string, SoilType>, soil: SoilAtom[]): SoilAtom | null {
  const { predicate, args } = a;
  // kinaya: is_a/property whose object is a trait phrase -> kinaya, not literal;
  // trait resolved only when the soil itself states it (args[2])
  if (args.length >= 2 && kinayaPhrase(args[1])) {
    const resolved = resolveKinayaTrait(args[1], soil);
    return resolved
      ? { ...a, predicate: 'kinaya', args: [args[0], args[1], resolved.trait], provenance: { ...a.provenance, claim: `${a.provenance.claim} | trait soil: ${resolved.claim}` } }
      : { ...a, predicate: 'kinaya', args: [args[0], args[1]] };
  }
  // majaz mursal: relation-figurative, typed before isti'ara so
  // اسأل القرية is place_for_inhabitants, not similarity-figurative.
  {
    const mj = majazOf(a.provenance.claim);
    if (mj && (args.some((x) => head(x) === head(mj.term)) || predicate === mj.term)) {
      const verb = head(predicate) === head(mj.term) ? (toks(a.provenance.claim).find((w) => /^[يتنأ][\u0621-\u064a]{2,}$/.test(w)) ?? predicate) : predicate;
      return { ...a, predicate: 'majaz', root: 'ج-و-ز', args: [mj.relation, mj.term, verb, ...args.filter((x) => head(x) !== head(mj.term) && head(x) !== head(verb))] };
    }
    // soil-graph: subject part_of whole in soil + animate verb
    if (args.length >= 1 && isAnimateVerb(predicate)) {
      const whole = soil.find((x) => x.predicate === 'part_of' && head(x.args[0] ?? '') === head(args[0]))?.args[1]
        ?? soil.find((x) => x.predicate === 'contains' && head(x.args[1] ?? '') === head(args[0]))?.args[0];
      if (whole) return { ...a, predicate: 'majaz', root: 'ج-و-ز', args: ['part_for_whole', args[0], whole, predicate, ...args.slice(1)] };
    }
  }
  // isti'ara: animate-required verb, non-animate subject (own or soil type)
  if (args.length >= 1 && isAnimateVerb(predicate) && NON_ANIMATE.includes(effectiveTypeOf(args[0], types))) {
    return { ...a, predicate: 'istiara', args: [args[0], predicate, ...args.slice(1)] };
  }
  // isti'ara / tashbih baligh: is_a across disjoint semantic types
  if (predicate === 'is_a' && args.length >= 2) {
    const ta = effectiveTypeOf(args[0], types); const tb = effectiveTypeOf(args[1], types);
    if (ta !== 'UNKNOWN' && tb !== 'UNKNOWN' && disjoint(ta, tb)) {
      return { ...a, predicate: 'istiara', root: 'ع-و-ر', args: [args[0], args[1]] };
    }
  }
  return a;
}

/** Minting: hadhf conjunct ellipsis, kinaya nominal, verb+PP glue repair. */
function mintOntology(text: string, atoms: SoilAtom[], types: Map<string, SoilType>): SoilAtom[] {
  const out: SoilAtom[] = [];
  const tier = atoms[0]?.provenance.tier ?? 'WEB_PROSE';
  const source = atoms[0]?.provenance.source ?? 'ontology';
  let n = 0;
  const mk = (predicate: string, args: string[], claim: string, root: string): SoilAtom => ({
    id: `ontology-${n++}-${predicate}-${args.join('-')}`, root, wazn: 'FORM_I_ACTION',
    predicate, args, polarity: 'POSITIVE', provenance: { tier, source, claim }, verified: false,
  });
  for (const raw of text.split(/(?<=[.!?؟])\s+/)) {
    const s = raw.replace(/[.!?؟]+$/, '').trim();
    if (!s) continue;
    const t = toks(s);
    // majaz mursal mint when no repaired atom already carries it
    const mj = majazOf(s);
    if (mj && !atoms.some((a) => a.provenance.claim.trim().replace(/[.!?؟]+$/, '') === s && a.predicate === 'majaz')) {
      out.push(mk('majaz', [mj.relation, mj.term, t[0]], s, 'ج-و-ز'));
      continue;
    }
    // hadhf: VERB NP NP وNP NP — elided verb recovered for 2nd conjunct
    if (t.length === 5 && /^و[\u0621-\u064a]{2,}$/.test(t[3]) && /^ال/.test(t[1]) && /^ال/.test(t[2]) && /^ال/.test(t[4])
      && !/^[يتنأ]/.test(t[0]) && t[0].length >= 3 && !/^ال/.test(t[0])) {
      out.push(mk(t[0], [t[1], t[2]], s, rootOf(t[0]) || t[0]));
      out.push(mk(t[0], [t[3].slice(1), t[4]], s, rootOf(t[0]) || t[0]));
      continue;
    }
    // kinaya nominal: (هو|NP) ADJ الNOUN with no atom minted by skeleton
    const ki = t.findIndex((_, i) => i + 1 < t.length && kinayaPhrase(`${t[i]}_${t[i + 1]}`));
    if (ki >= 1 && !atoms.some((a) => a.provenance.claim.trim() === s && a.predicate === 'kinaya')) {
      const subj = /^(هو|هي)$/.test(t[ki - 1]) ? t[ki - 1] : t.slice(0, ki).join('_');
      const phrase = `${t[ki]}_${t[ki + 1]}`;
      const resolved = resolveKinayaTrait(phrase, atoms);
      const atom = mk('kinaya', resolved ? [subj, phrase, resolved.trait] : [subj, phrase], s, rootOf(head(t[ki])) || t[ki]);
      if (resolved) atom.provenance.claim = `${s} | trait soil: ${resolved.claim}`;
      out.push(atom);
      continue;
    }
    // verb + subject + PP glue: ابتسم الصباح للناس / ابتسم الطفل لأمه
    if (t.length === 3 && /^ال/.test(t[1]) && /^[لب]ال|^ل[\u0621-\u064a]/.test(t[2]) && !/^ال/.test(t[0])) {
      const already = atoms.some((a) => a.provenance.claim.trim() === s && a.args[0] === t[1]);
      if (!already) {
        if (isAnimateVerb(t[0]) && NON_ANIMATE.includes(effectiveTypeOf(t[1], types))) out.push(mk('istiara', [t[1], t[0]], s, verbRootOf(t[0]) || t[0]));
        else out.push(mk(t[0], [t[1]], s, rootOf(t[0]) || t[0]));
      }
    }
  }
  return out;
}

export function applyOntology(atoms: SoilAtom[], text = ''): SoilAtom[] {
  // drop glue atoms the minting layer replaces (verb_subject as subject)
  const claims = new Set(atoms.map((a) => a.provenance.claim.trim()));
  const kept = atoms.filter((a) => {
    const t = toks(a.provenance.claim);
    if (t.length === 5 && /^و/.test(t[3] ?? '') && a.args[0] === `${t[0]}_${t[1]}`) return false; // hadhf glue
    if (t.length === 3 && a.args[0] === `${t[0]}_${t[1]}` && /^[لب]/.test(t[2] ?? '')) return false; // verb+PP glue
    if (/^(في|على|إلى|عن|من)$/.test(a.predicate) && a.args[0] === `${t[0]}_${t[1]}`) return false; // PP atom over verb_subject glue
    return true;
  });
  void claims;
  const types = documentTypes(kept);
  const repaired = kept.map((a) => repairAtom(a, types, kept)).filter((a): a is SoilAtom => !!a);
  return text ? [...repaired, ...mintOntology(text, repaired, types)] : repaired;
}
