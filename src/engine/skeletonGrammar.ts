import type { SoilAtom } from './soilIr';
import { extractRootFromBareStem } from './unzipper';
import { DEFAULT_LEXICON } from './lexicon';

/**
 * Compositional skeleton grammar: a category/production layer over the
 * clause skeleton, not a shape list. Finite closed classes (preposition,
 * conjunction, relative, copula pronoun, kana, modal, quantifier,
 * demonstrative) + open-class morphology (definite ال, person-prefix
 * imperfect, masdar patterns) define:
 *
 *   NP        := Head (IdafaNP | AdjP[det-agree] | UnitPP)?
 *   Relation  := NP REL NP            (is_a/part_of/contains/equals/...)
 *   Verbal    := NP V[form] NP?       (valency by wazn: VII/V/VI 1-arg,
 *                                      transitive FORM_I/IV 2-arg)
 *   Property  := NP PRED              (1-arg, wazn PROPERTY/ATTR_VALUE)
 *
 * Atoms whose predicate/args cannot be derived by these productions are
 * garbage-shaped and dropped (never minted as growth); atoms whose NP
 * argument is a truncated idafa/unit phrase are completed compositionally
 * from the claim surface (head + following NP material). Root, tier and
 * verified:false are invariants: repair never promotes evidence.
 */

const PREP = new Set(['في','على','من','إلى','إلي','عن','عند','بعد','قبل','بين','لدى','نحو','عبر','خلال','ضد','دون','حول','أمام','خلف','فوق','تحت','منذ','حتى','ضمن','وفق','مع','رغم','أثناء','بواسطة','بوساطة','لدى']);
const CONJ = new Set(['و','أو','ثم','بل','لكن','لكنها','لكنه','ف']);
const REL = new Set(['الذي','التي','الذين','اللذان','اللتان','ما','من','حيث','عندما','إذا','لو','لأن','بينما','كما','كلما','أي','أيضا','كذلك','لذلك','لهذا','بهذا','بذلك','عليه','عليها','فيه','فيها','منه','منها','إليه','إليها','به','بها','له','لها']);
const COPULA = new Set(['هو','هي','هما','هم','هن','كان','كانت','يكون','تكون','ليس','ليست']); // ظل/بات kana sisters are also nouns (ظل القمر)
const MODAL = new Set(['يمكن','يجب','ينبغي','قد','سوف','لن','لم','لا','ما','غير','أن','إن','أنه','أنها','بأنه','بأنها','عبارة','ذو','ذات','ذوات']);
const DEM = new Set(['هذا','هذه','ذلك','تلك','هؤلاء','أولئك']);
const CLOSED = new Set([...PREP, ...CONJ, ...REL, ...COPULA, ...MODAL, ...DEM]);
const REL_PRED = new Set(['is_a','part_of','contains','equals','depends_on','implies','causes','prevents','increases','decreases','requires']);
const isAr = (s: string) => /[\u0621-\u064a]/.test(s);
const toks = (arg: string) => arg.split('_').filter(Boolean);
const stripConj = (t: string) =>
  /^و(?=ال[\u0621-\u064a]{2,})/.test(t) && !/^و(حدة|جه|صف|قت|جود|زن|سط)/.test(t) ? t.slice(1) : t;

/** NP production check: every token open-class, head not closed-class. */
export function isWellFormedNP(arg: string): boolean {
  if (!arg) return false;
  const ts = toks(arg);
  if (!ts.length || ts.length > 6) return false;
  if (DEM.has(ts[0]) && ts.length === 1) return true; // anaphoric demonstrative NP
  if (CLOSED.has(ts[0])) return false;
  // a lone closed-class token, or closed token glued inside, is not an NP
  if (ts.some((t) => CLOSED.has(t) && t !== 'في')) return false;
  if (ts.length === 1 && ts[0].length < 2) return false;
  return true;
}

/** Verb-slot check by morphology: person-prefix imperfect, or a known
 *  relation/property/attr predicate. A bare noun/masdar predicate
 *  (كمية, تحديد) cannot head a verbal clause production. */
export function isVerbPredicate(atom: SoilAtom): boolean {
  const p = atom.predicate;
  if (REL_PRED.has(p) || atom.wazn === 'PROPERTY' || atom.wazn === 'ATTR_VALUE' || atom.wazn === 'CONDITIONAL') return true;
  if (!isAr(p)) return /^[a-z][a-z_]*$/.test(p);
  const claim = atom.provenance?.claim ?? '';
  const words = claim.replace(/[،؛:()«»"]/g, ' ').split(/\s+/).filter(Boolean);
  if (/^ت[\u0621-\u064a]{2}ي[\u0621-\u064a]$/.test(p) || /^ت[\u0621-\u064a]ا[\u0621-\u064a]{2}$/.test(p))
    return /(يتم|تم)\s/.test(claim) || words.includes('ب' + p) || words.includes('ل' + p); // masdar licensed يتم/ب/ل-governed
  if (/^[يتنأ][\u0621-\u064a]{2,}$/.test(p)) return true; // imperfect wazn
  if (/^و[يتنأ][\u0621-\u064a]{2,}$/.test(p)) return true;
  if (/[\u0621-\u064a]{3,}(ت|وا|تم|نا)$/.test(p)) return true; // past verb suffix
  if (/^(است|ان|ا[\u0621-\u064a]ت)[\u0621-\u064a]{3,}$/.test(p)) return true; // X/VII/VIII past
  // nominal masdar predicate (يقوم بعملية): licensed when governed by ب-clitic
  // in the surface; a claim-initial noun head (كمية تسارع كائن ما هي...) is
  // subject material misread as predicate, not a clause production
  if (words.includes('ب' + p) || words.includes('ل' + p)) return true; // governed masdar
  if (words[0] === p && words.some((w) => COPULA.has(w))) return false; // noun head + copula
  if (/ة$/.test(p)) return words[0] !== p;
  return words.includes(p); // bare past verb in verb slot (زاد معامل...)
}

const rootOf = (w: string) => {
  const r = extractRootFromBareStem(w.replace(/^ال/, ''), DEFAULT_LEXICON);
  return r && !r.includes('NON') ? r : '';
};

/** Complete a truncated NP argument from the claim: head followed in the
 *  surface by idafa/adjective/unit-PP material composes one NP
 *  (معدل -> معدل_تغير_السرعة_المتجهة, متر -> متر_في_الثانية_المربعة).
 *  Stops at prepositions (except unit في+definite), relatives, verbs,
 *  conjunctions and punctuation. Only single-token indefinite heads. */
export function completeNP(arg: string, claim: string): string {
  const ts = toks(arg);
  if (ts.length !== 1 || !isAr(arg) || /^ال/.test(arg) || CLOSED.has(arg)) return arg;
  const words = claim.replace(/[،؛:()«»"«»]/g, ' ').split(/\s+/).filter(Boolean);
  const i = words.findIndex((w) => w === arg);
  if (i < 0 || i + 1 >= words.length) return arg;
  const out = [arg];
  for (let j = i + 1; j < words.length && out.length < 4; j++) {
    const w = words[j].replace(/[.!?؟]+$/, '');
    if (!w || CONJ.has(w) || REL.has(w) || COPULA.has(w) || MODAL.has(w) || DEM.has(w)) break;
    if (PREP.has(w)) {
      // unit PP: في + definite NP composes into the measure NP, then stop
      if (w === 'في' && words[j + 1] && /^ال/.test(words[j + 1]) && out.length === 1) {
        out.push('في', words[j + 1].replace(/[.!?؟]+$/, ''));
        const adj = words[j + 2]?.replace(/[.!?؟]+$/, '');
        if (adj && /^ال/.test(adj)) out.push(adj);
      }
      break;
    }
    if (/^[يتنأ][\u0621-\u064a]{2,}(ها|ه)$/.test(w)) break; // imperfect+enclitic verb boundary
    if (/^[ينأ][\u0621-\u064a]{3,}$/.test(w) || /^تت[\u0621-\u064a]{3,}$/.test(w)) break; // ي/ن/أ-imperfect verb boundary (ت- masdar ambiguous, allowed)
    if (/^[يتنأ][\u0621-\u064a]{3,}$/.test(w) && out.length > 1) break; // verb boundary
    out.push(stripConj(w));
    if (/^ال/.test(w)) {
      // definite adjective agreement may follow once, then NP is closed
      const adj = words[j + 1]?.replace(/[.!?؟]+$/, '');
      if (adj && /^ال/.test(adj) && out.length < 4) out.push(adj);
      break;
    }
  }
  return out.length > 1 ? out.join('_') : arg;
}

/** من حيث NP و NP is an adjunct enumeration, not a nominal clause:
 *  an is_a atom whose two args are exactly that enumeration is garbage. */
function isAdjunctEnumeration(atom: SoilAtom): boolean {
  if (atom.predicate !== 'is_a' || atom.args.length !== 2) return false;
  const claim = atom.provenance.claim;
  const m = claim.match(/من\s+حيث\s+(\S+)\s+و\s*(\S+)/);
  if (!m) return false;
  const norm = (s: string) => stripConj(s.replace(/[،.!?؟]+$/, ''));
  return norm(m[1]) === atom.args[0] && norm(m[2]) === atom.args[1];
}

export function applySkeletonGrammar(atoms: SoilAtom[]): SoilAtom[] {
  const out: SoilAtom[] = [];
  for (const a of atoms) {
    if (!isAr(a.predicate) && !a.args.some(isAr)) { out.push(a); continue; } // English path untouched
    let args = a.args.map((arg) => { const ts = toks(arg); ts[0] = stripConj(ts[0]); return ts.join('_'); });
    // adjunct object whose head is the predicate's own masdar
    // (يتغير بتغير السرعة): PP adjunct, not a second argument
    if (args.length === 2 && isAr(a.predicate)) {
      const pr = rootOf(a.predicate.replace(/^[يتنأ]/, ''));
      const oh = toks(args[1])[0];
      if (pr && oh && rootOf(oh) === pr && !/^ال/.test(oh)) args = [args[0]];
    }
    // NP completion only in relation-object position (definition/unit NP
    // truncation); subjects and verbal objects keep skeleton boundaries
    if ((a.predicate === 'is_a' || a.predicate === 'equals') && args.length === 2) {
      const done = completeNP(args[1], a.provenance.claim);
      if (done !== args[0]) args = [args[0], done];
    }
    const atom = { ...a, args };
    if (isAdjunctEnumeration(atom)) continue;
    if (!isVerbPredicate(atom)) continue;
    if (!args.length || !args.every(isWellFormedNP)) continue;
    if (REL_PRED.has(atom.predicate) && (args.length !== 2 || args[0] === args[1])) continue;
    const intransitive = ['FORM_VII_RESULTANT', 'FORM_V_MIDDLE', 'FORM_VI_MUTUAL', 'PROPERTY', 'ATTR_VALUE'].includes(atom.wazn);
    if (!REL_PRED.has(atom.predicate) && !intransitive && args.length < 2 && atom.wazn !== 'FORM_I_ACTION') continue;
    // intransitive FORM_I (يحدث) is a licensed 1-arg production; truncated
    // masdar predicates (تحديد) already fail the verb-slot check above
    out.push(atom);
  }
  return out;
}
