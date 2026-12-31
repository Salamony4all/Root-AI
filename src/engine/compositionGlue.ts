import type { SoilAtom } from './soilIr';

/**
 * Composition skeleton glue: discourse connectives are composition
 * operators between clauses, never clause material. Finite closed class
 * (result/cause/contrast/addition glue: لذلك، نتيجة، بسبب، بالمثل،
 * وإن، فإن...) + open-class morphology define the productions:
 *
 *   Clause   := Glue? CoreClause        (glue heads no production)
 *   NP       := CoreNP (Glue CoreNP)*   (glue inside an NP is boundary)
 *   Subject  := NP                      (a glued V+NP subject repairs
 *                                        to its NP: يؤثر_مجال -> مجال)
 *   Relation := NP REL NP               (a PP object بالجاذبية is not a
 *                                        nominal class: no is_a)
 *   Object   := GenericMasdar NP        (وجود تلك القوى composes one NP)
 *
 * Repair is compositional, not a shape list: glue tokens are stripped
 * wherever they were glued into predicate/args, atoms left with no core
 * are dropped (never minted as growth), and a truncated generic-masdar
 * object completes from the claim surface. Root, tier and verified:false
 * are invariants: repair never promotes evidence.
 */

const GLUE = new Set([
  'لذلك', 'ولذلك', 'لهذا', 'ولهذا', 'بالتالي', 'وبالتالي', 'نتيجة', 'نتيجه',
  'بسبب', 'وبسبب', 'بفضل', 'نظرا', 'نظرًا', 'علاوة', 'إضافة', 'اضافة',
  'بالمثل', 'وبالمثل', 'كذلك', 'وكذلك', 'أيضا', 'ايضا', 'وأيضا',
  'وإن', 'فإن', 'وإنما', 'فإنما', 'وأن', 'فأن', 'حيث', 'إذ', 'لاسيما',
  'خاصة', 'عموما', 'إجمالا', 'خلاصة', 'أما', 'فأما', 'لكن', 'ولكن',
  'بينما', 'فيما', 'عندئذ', 'حينئذ', 'آنذاك', 'معذلك', 'رغم', 'بالرغم',
  'منها', 'منه', 'فيها', 'فيه', 'عليها', 'عليه', 'إليها', 'إليه',
]);
// generic masdar heads that cannot stand alone as a verbal object:
// وجود/عملية/حدوث + following NP material composes one object NP
const GENERIC_HEAD = new Set(['وجود', 'عملية', 'حدوث', 'قيام', 'كون', 'حصول']);
const isAr = (s: string) => /[\u0621-\u064a]/.test(s);
const toks = (arg: string) => arg.split('_').filter(Boolean);
const isGlue = (t: string) => GLUE.has(t) || GLUE.has(t.replace(/ً$/, ''));
// imperfect verb token glued into an NP arg (يؤثر_مجال_مغناطيسي)
const isVerbTok = (t: string) => /^[يتنأ][\u0621-\u064a]{3,}$/.test(t) && !/^ال/.test(t) && !/ة$/.test(t); // نقطة is a noun head, not imperfect

/** Strip glue tokens from an NP arg; a glued V+NP subject repairs to NP. */
export function deglueNP(arg: string, isSubject: boolean): string {
  let ts = toks(arg).filter((t) => !isGlue(t));
  if (isSubject && ts.length > 1 && isVerbTok(ts[0])) ts = ts.slice(1);
  return ts.join('_');
}

/** Complete a truncated generic-masdar object from the claim:
 *  وجود + تلك القوى المغناطيسية composes وجود_القوى_المغناطيسية. */
export function completeGenericObject(arg: string, claim: string): string {
  const ts = toks(arg);
  if (ts.length !== 1 || !GENERIC_HEAD.has(ts[0])) return arg;
  const words = claim.replace(/[،؛:()«»"]/g, ' ').split(/\s+/).filter(Boolean);
  const i = words.findIndex((w) => w === ts[0]);
  if (i < 0) return arg;
  const out = [ts[0]];
  for (let j = i + 1; j < words.length && out.length < 4; j++) {
    const w = words[j].replace(/[.!?؟]+$/, '');
    if (!w || isGlue(w)) break;
    if (/^(هذا|هذه|ذلك|تلك|هؤلاء|أولئك)$/.test(w)) continue; // demonstrative determiner
    if (/^(في|على|من|إلى|عن|عند|بعد|قبل|بين|مع)$/.test(w)) break;
    if (isVerbTok(w)) break;
    out.push(w);
    if (/^ال/.test(w) && out.length >= 3) break;
  }
  return out.length > 1 ? out.join('_') : arg;
}

export function applyCompositionGlue(atoms: SoilAtom[]): SoilAtom[] {
  const out: SoilAtom[] = [];
  for (const a of atoms) {
    if (!isAr(a.predicate) && !a.args.some(isAr)) { out.push(a); continue; } // English path untouched
    // discourse glue cannot head a verbal/relation production
    if (isGlue(a.predicate)) continue;
    let args = a.args.map((arg, i) => deglueNP(arg, i === 0));
    if (!args.length || args.some((x) => !x)) continue; // no core left: drop, never mint
    // is_a object must be a nominal class, not a PP (بالجاذبية/للموجات)
    if (a.predicate === 'is_a' && args.length === 2 && /^[بل]ال[\u0621-\u064a]{2,}$/.test(toks(args[1])[0] ?? '')) continue;
    if (args.length === 2) args = [args[0], completeGenericObject(args[1], a.provenance.claim)];
    if (args.length === 2 && args[0] === args[1]) continue;
    out.push({ ...a, args });
  }
  return out;
}
