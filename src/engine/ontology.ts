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

function repairAtom(a: SoilAtom): SoilAtom | null {
  const { predicate, args } = a;
  // kinaya: is_a/property whose object is a trait phrase -> kinaya, not literal
  if (args.length >= 2 && kinayaPhrase(args[1])) {
    return { ...a, predicate: 'kinaya', args: [args[0], args[1]] };
  }
  // isti'ara: animate-required verb, non-animate subject
  if (args.length >= 1 && isAnimateVerb(predicate) && NON_ANIMATE.includes(semTypeOf(args[0]))) {
    return { ...a, predicate: 'istiara', args: [args[0], predicate, ...args.slice(1)] };
  }
  // isti'ara / tashbih baligh: is_a across disjoint semantic types
  if (predicate === 'is_a' && args.length >= 2) {
    const ta = semTypeOf(args[0]); const tb = semTypeOf(args[1]);
    if (ta !== 'UNKNOWN' && tb !== 'UNKNOWN' && disjoint(ta, tb)) {
      return { ...a, predicate: 'istiara', root: 'ع-و-ر', args: [args[0], args[1]] };
    }
  }
  return a;
}

/** Minting: hadhf conjunct ellipsis, kinaya nominal, verb+PP glue repair. */
function mintOntology(text: string, atoms: SoilAtom[]): SoilAtom[] {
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
      out.push(mk('kinaya', [subj, `${t[ki]}_${t[ki + 1]}`], s, rootOf(head(t[ki])) || t[ki]));
      continue;
    }
    // verb + subject + PP glue: ابتسم الصباح للناس / ابتسم الطفل لأمه
    if (t.length === 3 && /^ال/.test(t[1]) && /^[لب]ال|^ل[\u0621-\u064a]/.test(t[2]) && !/^ال/.test(t[0])) {
      const already = atoms.some((a) => a.provenance.claim.trim() === s && a.args[0] === t[1]);
      if (!already) {
        if (isAnimateVerb(t[0]) && NON_ANIMATE.includes(semTypeOf(t[1]))) out.push(mk('istiara', [t[1], t[0]], s, verbRootOf(t[0]) || t[0]));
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
  const repaired = kept.map(repairAtom).filter((a): a is SoilAtom => !!a);
  return text ? [...repaired, ...mintOntology(text, repaired)] : repaired;
}
