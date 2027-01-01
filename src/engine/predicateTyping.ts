import type { SoilAtom } from './soilIr';
import { strongTypeOf } from './ontology';

/**
 * Predicate typing: the final composition layer. A production is only
 * well-typed when its predicate slot holds a verb/relation operator and
 * its argument slots hold nominal cores. Recurring skeleton garbage is
 * exactly a typing violation, so the rules are stated over closed
 * classes + morphology + ontology type, never over topics:
 *
 *   Predicate := Verb | Relation          (a PP cannot head a clause:
 *                                          لجسم / بالجاذبية / في / وفي /
 *                                          when are adjuncts, not heads)
 *   Arg       := NominalCore              (glue/PP adjuncts وفي_المقابل
 *                                          are dropped from arg slots,
 *                                          the verbal core survives)
 *   is_a      := NP ClassNP               (subject PP-headed = no is_a;
 *                                          object typed TIME/PLACE by
 *                                          closed temporal/locative class
 *                                          or ontology is a ظرف adjunct,
 *                                          not a class, unless the subject
 *                                          is itself TIME/PLACE)
 *   PassiveDesc := يوصف/يعرف/يسمى NP بأنه… (naming/description passive
 *                                          licenses direction only with
 *                                          its بـ-complement; a bare
 *                                          two-arg يوصف atom has reversed
 *                                          or truncated roles: dropped,
 *                                          never minted as growth)
 *   NominalDup := N[NP] beside is_a[NP, N…] (truncated duplicate of the
 *                                          definition object: dropped)
 *
 * Dropping is the honest outcome: an ill-typed atom is not repaired
 * into a guessed fact. Root, tier and verified:false are invariants.
 */

// closed preposition / glue heads: adjunct operators, never predicates
const PREP_HEAD = new Set([
  'في', 'من', 'على', 'إلى', 'الى', 'عن', 'عند', 'لدى', 'بين', 'مع', 'بعد',
  'قبل', 'نحو', 'حول', 'دون', 'خلال', 'أثناء', 'اثناء', 'لدى', 'لدن',
  'وفي', 'ففي', 'ومن', 'فمن', 'وعلى', 'فعلى', 'وإلى', 'وعن', 'وعند',
  'فيها', 'فيه', 'منها', 'منه', 'عليها', 'عليه', 'إليها', 'إليه', 'عنها',
  'عنه', 'وفيها', 'وفيه', 'ومنها', 'ومنه', 'وعليها', 'وعليه',
  'عندما', 'حينما', 'بينما', 'كلما', 'لما', 'إذا', 'اذا', 'حيث', 'إذ',
  'when', 'where', 'while', 'whereas', 'whenever', 'whereby',
]);
// closed temporal / locative (ظرف) heads: adjunct typing, not a class
const ZARF_HEAD = new Set([
  'لحظة', 'وقت', 'زمن', 'حين', 'أثناء', 'اثناء', 'فترة', 'مدة', 'يوم',
  'سنة', 'عام', 'شهر', 'أسبوع', 'ساعة', 'صباح', 'مساء', 'ليل', 'نهار',
  'مكان', 'موقع', 'جهة', 'ناحية', 'جانب', 'موضع', 'محل', 'منطقة',
]);
// passive naming/description verbs (closed roots وصف/عرف/سمي/لقب/نعت/دعو/طلق/شير):
// direction is licensed only by the بـ/بأنه complement on the surface
const PASSIVE_DESC = /^(ي|ت)(وصف|سمى|دعى|شار)$/; // passive-only spellings; يعرف/يلقب are active/passive ambiguous unvoweled, never dropped

const strip = (s: string) => s.replace(/[\u064b-\u0652\u0640]/g, '');
const toks = (s: string) => strip(s).split('_').filter(Boolean);
const head = (s: string) => toks(s)[0] ?? '';
const bare = (s: string) => head(s).replace(/^ال/, '');

/** PP-headed token: clitic preposition ل/ب/ك (+ optional ال) on a nominal
 *  stem. Imperfect-verb morphology (ليكتب/بـ verb) is not a PP head, and
 *  a ة-final or ال-final stem after the clitic is nominal by form. */
export function isPPHeaded(token: string): boolean {
  const t = strip(token);
  if (PREP_HEAD.has(t)) return true;
  // و/ف is a conjunction clitic only before a definite PP (وبالجاذبية);
  // فكرة/ولد are bare nominal roots, not ف+كرة / و+لد
  if (/^[وف][لبك](?!ال)/.test(t)) return false;
  if (/^[لبك]ا[\u0621-\u064a]{2}$/.test(t)) return false; // فاعل: بارد/كاتب/لاعب
  if (/^[لبك][\u0621-\u064a]ا[\u0621-\u064a]$/.test(t)) return false; // فعال: بخار/كتاب/لسان/بلاد
  if (/^(بعض|كل|معظم|جميع|كلا|كلتا)$/.test(t)) return false; // quantifier closed class
  if (/^[لبك](أحد|إحدى|احدى|أي|أية|اي)$/.test(t)) return true; // بأحد/لأي: quantifier under clitic prep, أ is not 1st-person here
  const m = t.match(/^[وف]?([لبك])(ال)?([\u0621-\u064a]{2,})$/);
  if (!m) return false;
  const stem = m[3];
  if (m[2]) return true; // للجسم / بالجاذبية / كالنور: definite PP
  if (stem.length < 3) return false; // لون/باب/بحر/بيت: triliteral noun, clitic stem would be 2 letters
  if (/^[يتنأ][\u0621-\u064a]{2,}$/.test(stem) && !/ة$/.test(stem)) return false; // ليكتب: purpose verb
  return true; // لجسم / بمحور / كمية? no: كمية stem مية... guarded below
}
// ك-initial nominal roots (كمية/كتلة/كتاب) are not ك-PPs: the clitic ك
// attaches to a definite or pronoun host in prose (كالنور/كذلك), so a
// bare ك+indefinite stem is only PP-headed when the claim shows ك+stem
// as a separate adjunct — undecidable here, keep the noun.
const isPP = (token: string, claim: string) => {
  const t = strip(token);
  if (/^ك[\u0621-\u064a]/.test(t) && !/^كال/.test(t)) return false;
  if (/^[لب][\u0621-\u064a]/.test(t) && !/^[لب]ال/.test(t)) {
    // لجسم/بمحور vs لسان/باب: PP only if the surface carries the clitic
    // form itself and the bare stem is not a standalone claim word
    const words = strip(claim).replace(/[،؛:()«»"؟?!.]/g, ' ').split(/\s+/).filter(Boolean);
    const wi = words.indexOf(t);
    if (wi > 0 && /^(في|من|إلى|الى|على|عن|عند|لدى|بين|مع|بعد|قبل|نحو|حول)$/.test(words[wi - 1])) return false; // إلى بخار: prep object is a nominal head
    if (words.includes(t) && !words.includes(t.slice(1))) return isPPHeaded(t);
    if (!words.includes(t)) return isPPHeaded(t);
    return false;
  }
  return isPPHeaded(t);
};

const isZarfClass = (arg: string) =>
  ZARF_HEAD.has(bare(arg)) || strongTypeOf(arg) === 'TIME' || strongTypeOf(arg) === 'PLACE';

export function applyPredicateTyping(atoms: SoilAtom[]): SoilAtom[] {
  const out: SoilAtom[] = [];
  for (const a of atoms) {
    const claim = a.provenance.claim ?? '';
    const pred = strip(a.predicate);
    // 1. predicate slot typing: PP/glue heads head no production.
    // A bare ل/ب-initial single-arg predicate may be a nominal class
    // (لسان[العلم], باب[الدار]): only definite PP or a multi-arg
    // production proves the clitic reading.
    const bareClitic = /^[لب][\u0621-\u064a]/.test(pred) && !/^[لب]ال/.test(pred);
    // في/عند/when are typed locative/temporal relations in this skeleton
    // (كان المركز في وسط المدينة, عند وصول الماء… when); conjunction+prep
    // glue (وفي/ومن) and subordinators head no production. A في whose
    // object is a ظرف temporal head is an adjunct, not a locative fact.
    const glueHead = /^(وفي|ففي|ومن|فمن|وعلى|فعلى|وإلى|وعن|وعند|وفيها|وفيه|ومنها|ومنه|وعليها|وعليه|عندما|حينما|بينما|كلما|حيث|إذ|where|while|whereas|whenever|whereby)$/.test(pred.toLowerCase());
    if (glueHead) continue;
    if (pred === 'في' && a.args[1] && ZARF_HEAD.has(bare(a.args[1]))) continue;
    if (!PREP_HEAD.has(pred.toLowerCase()) && isPP(pred, claim) && !(bareClitic && a.args.length === 1)) continue;
    // 2. passive-description direction needs its بـ complement
    if (PASSIVE_DESC.test(pred) && a.args.length >= 2 && !/بأن|بانه|بأنها|بأنه|(^|\s)ك(ال)?[\u0621-\u064a]{2,}(\s|$)/.test(strip(claim))) continue;
    // 2b. verb-as-subject: an imperfect/derived-verb form cannot fill the
    // nominal subject slot (اكتشف/يتحرك as subject = clause glue). Masdar
    // patterns (تفعيل/تفاعل/استفعال) and ة-nouns are nominal, kept.
    const subjHead = head(a.args[0] ?? '');
    const masdarForm = /^ت[\u0621-\u064a]{2}ي[\u0621-\u064a]$|^ت[\u0621-\u064a]ا[\u0621-\u064a]{2}$|^است[\u0621-\u064a]{3}$/.test(subjHead);
    if (!/^(implies|except|when|before|after|during|hal|purpose|manner|accompany|specify)$/.test(pred)
      && !masdarForm && !/ة$/.test(subjHead) && !/^ال/.test(subjHead)
      && (/^[ين][\u0621-\u064a]{3,}$/.test(subjHead) && !/^(يوم|يد|نوع|نهر|تمر|تين)$/.test(subjHead)
        || /^ت[\u0621-\u064a]{3,}(ون|ين)$/.test(subjHead) // ت-initial masdar تركز is nominal; plural verb ending is not
        || /^(ا[\u0621-\u064a]ت[\u0621-\u064a]{2}|ان[\u0621-\u064a]{3}|است[\u0621-\u064a]{3})$/.test(subjHead)
          && new RegExp(`(الذي|التي|أن|انه|أنها|حيث|عندما|بعدما)\\s+${subjHead}(\\s|$)`).test(strip(claim)))) continue;
    // 2c. mangled loanword clitic residue: بال_لازما (پلازما split by a
    // clitic strip) is not a nominal core in any slot
    if (a.args.some((g) => /(^|_)بال_/.test(g) || /(^|_)لل_/.test(g))) continue;
    // 2d. idafa adjacency: قانون أمبير / شدة التيار on the surface is one
    // NP, not a clause — a single-arg nominal predicate (or is_a) whose
    // subject head immediately precedes the predicate/object head in the
    // claim is an idafa truncation, dropped
    {
      const words = strip(claim).replace(/[،؛:()«»"؟?!.]/g, ' ').split(/\s+/).filter(Boolean);
      const adjacent = (x: string, y: string) => words.some((w, i) => (w === x || w === 'ل' + x || w === 'ب' + x || w === 'لل' + x.replace(/^ال/, '')) && words[i + 1] === y);
      // single-arg adjacency only for loanword predicates whose minted
      // root is not a subsequence of the surface (أمبير root م-ب-ي);
      // a real nominal class predicate (حجر[البرزخ]) is kept
      const radicals = (a.root ?? '').split('-').filter(Boolean);
      const norm = (s: string) => s.replace(/ئ/g, 'ي').replace(/ؤ/g, 'و').replace(/[أإآ]/g, 'ا');
      let ri = 0; for (const ch of norm(pred)) if (ch === norm(radicals[ri] ?? '')) ri++;
      const fakeRoot = pred.length >= 5 && radicals.length >= 3
        && (ri < radicals.length || /^أ[\u0621-\u064a]{2}ي[\u0621-\u064a]$/.test(pred)); // أمبير-type loanword pattern
      if (a.args.length === 1 && fakeRoot && !/^[يتن][\u0621-\u064a]{3,}$/.test(pred)
        && adjacent(head(a.args[0]), pred)) continue;
      // idafa head is indefinite + definite مضاف إليه (شدة التيار);
      // definite subject + indefinite predicate (الزمرد جوهرة) is a
      // nominal sentence, kept
      if (pred === 'is_a' && a.args.length === 2 && !/^ال/.test(head(a.args[0]))
        && /^ال/.test(head(a.args[1]))
        && adjacent(head(a.args[0]), head(a.args[1]))) continue;
    }
    // 3. argument slot typing
    let args = a.args.map((arg) => toks(arg).filter((t) => !PREP_HEAD.has(t)).join('_'));
    if (!args.length || args.some((x) => !x)) continue;
    if (a.predicate === 'is_a' && args.length === 2) {
      // PP-headed subject or object is an adjunct, not a class member/class
      if (isPP(head(args[0]), claim) || isPP(head(args[1]), claim)) continue;
      // ظرف object: السرعة هي لحظة… is not class membership; الفجر وقت keeps
      if (isZarfClass(args[1]) && !isZarfClass(args[0])) continue;
    } else {
      // verbal/relation atom: PP/glue adjunct args are dropped, core kept;
      // a PP-headed subject has no nominal core: atom dropped
      if (isPP(head(args[0]), claim)) continue;
      // clitic-stripped ظرف artifact subject: لحظة on the surface, حظة in
      // the atom — a temporal adjunct, never the clause subject
      if (ZARF_HEAD.has('ل' + bare(args[0])) && strip(claim).includes('ل' + bare(args[0]))) continue;
      // adjunct arg judged by its RAW head (وفي_المقابل), before glue
      // tokens inside it were stripped to a bare nominal residue
      args = [args[0], ...args.slice(1).filter((arg, i) => {
        const rawHead = head(a.args[i + 1]);
        return !PREP_HEAD.has(rawHead) && !isPP(rawHead, claim) && !isPP(head(arg), claim);
      })];
    }
    out.push({ ...a, args });
  }
  // 4. truncated generic-head nominal: حاصل[NP] where the surface has
  // حاصل ضرب… — a generic idafa head cannot stand as a predicate alone
  const GENERIC_HEAD = new Set(['حاصل', 'كمية', 'مقدار', 'معدل', 'نسبة', 'وجود', 'عملية', 'حدوث', 'نوع', 'شكل', 'كون']);
  const kept = out.filter((a) => {
    if (a.args.length !== 1 || !GENERIC_HEAD.has(strip(a.predicate))) return true;
    const words = strip(a.provenance.claim ?? '').replace(/[،؛:()«»"؟?!.]/g, ' ').split(/\s+/).filter(Boolean);
    const i = words.indexOf(strip(a.predicate));
    return !(i >= 0 && words[i + 1] && /^[\u0621-\u064a]/.test(words[i + 1]));
  });
  // 5. truncated nominal duplicate: حاصل[NP] beside is_a[NP, حاصل_…]
  return kept.filter((a) => {
    if (a.args.length !== 1 || /^(is_a|simile|part_of|contains|implies|equals)$/.test(a.predicate)) return true;
    if (/^[يتنأ][\u0621-\u064a]{3,}$/.test(strip(a.predicate))) return true; // verb predicate, not nominal
    return !kept.some((b) => b !== a && b.predicate === 'is_a' && b.args[0] === a.args[0]
      && head(b.args[1] ?? '') === strip(a.predicate));
  });
}
