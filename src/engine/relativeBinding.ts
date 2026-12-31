import type { SoilAtom } from './soilIr';

/**
 * Relative-clause subject binding, wired into the LIVE skeleton
 * (parseDocumentClaims final layer). Previously this binding lived
 * only in the opt-in equationCandidates module, which never beat
 * the skeleton by the pre-registered sealed margin, so live atoms
 * kept the skeleton's wrong bindings:
 *   الزخم الزاوي لجسم يتحرك   -> يتحرك[الزخم_الزاوي]  (wrong)
 *   جسم صغير يتحرك            -> جسم[صغير, يتحرك]     (garbage)
 *   القوة التي تؤثر وتؤدي     -> تؤدي dropped
 *   الكتاب الذي قرأه الطالب   -> الذي[الكتاب, قرأه_الطالب] (garbage)
 *
 * Finite productions (closed class + morphology, no verb list):
 *   RelDef   := NPmax (الذي|التي|الذين|اللذان|اللتان) V[impf] Obj?
 *               -> V[NPmax, Obj?]        (antecedent is subject,
 *                  maximal NP: definite run only over modifier
 *                  morphology / idafa, never subject+object glue)
 *   RelEncl  := NPmax الذي V+enclitic NP -> V[NP, NPmax]
 *                  (resumptive pronoun saturates object slot)
 *   RelCoord := RelDef ... وV[impf] Obj? -> V[NPmax, Obj?]
 *                  (coordinated relative verb inherits bound subject)
 *   RelName  := NPmax الذي ... (تسمى|يسمى|تدعى|يدعى) NP
 *               -> is_a[NPmax, NP]
 *   RelIndef := (ل|ب)?N[indef] (Adj)? V[impf]   (جملة صفة)
 *               -> V[N(+Adj)]  (indefinite antecedent binds its
 *                  verb; a definite topic earlier in the clause
 *                  is NOT the subject)
 * Governed prepositions (في/إلى/على/عن) license the object NP;
 * adjunct prepositions (حول/بين/نحو) do not. Question mints
 * nothing. Wrong-binding atoms for the same verb in the same
 * claim, الذي-predicate garbage, and is_a into a prep-clitic
 * arg (لجسم) are superseded. Root/tier/verified:false preserved;
 * English untouched.
 */
const strip = (s: string) => s.replace(/[ً-ْٰـ]/g, '');
const toks = (s: string) => strip(s).replace(/[.,;:!?؟،؛()«»""]/g, ' ').split(/\s+/).filter(Boolean);
const key = (ws: string[]) => ws.join('_');
const REL = /^(و)?(الذي|التي|الذين|اللذان|اللتان|اللاتي|اللواتي)$/;
const PREP = /^(في|على|من|إلى|الى|عن|عند|بعد|قبل|بين|مع|لدى|نحو|حول|أمام|خلف|تحت|فوق|لدى|دون|خلال|ضد)$/;
const GOVERNED = /^(في|على|إلى|الى|عن)$/;
const PARTICLE = /^(أن|إن|ان|أنها|أنه|ما|لا|لم|لن|هو|هي|هذا|هذه|ذلك|تلك|كان|يكون|تكون|كانت|أي|كل|عندما|حيث|بينما|لذا|لذلك|كما|قد|لقد|سوف|يمكن|يتم|تم|أيضا|مثلا|أو|ثم|بل|لكن|حتى|إذا|لو|هل|غير|حوالي|ذو|ذات|عادة|غالبا|نتيجة|بسبب|عندها|فيها|فيه|منها|منه|بها|به|عليها|عليه|إليها|إليه|إما|أما)$/;
const NAMING = /^(تسمى|يسمى|تدعى|يدعى|تسمي|يسمي)$/;
const isImpf = (t: string) => /^[يتنأ][ء-ي]{2,}$/.test(t) && !/^ال/.test(t) && !/ة$/.test(t)
  && !/^(يكون|تكون|يمكن|يتم|يجب|ينبغي|يبدو|تبدو|يعتبر|تعتبر|يعد|تعد)$/.test(t) && !PARTICLE.test(t);
const isNounTok = (t: string) => /^[ء-ي]{2,}$/.test(t) && !PREP.test(t) && !PARTICLE.test(t) && !REL.test(t) && !isImpf(t);
/** Modifier morphology: nisba ي/ية, ة-agreement, فعيل pattern. */
const isModifier = (head: string, mod: string) => {
  const m = mod.replace(/^ال/, '');
  return (/ي[ة]?$/.test(m) && m.length >= 3)
    || (head.endsWith('ة') && mod.endsWith('ة'))
    || /^[ء-ي]{2}ي[ء-ي][ة]?$/.test(m);
};
/** Maximal antecedent NP ending at index i-1 (before relative pronoun). */
function antecedentNP(t: string[], i: number): string {
  // الطبقة السطحية أو المفتتة التي: antecedent is NP before أو
  const ou = t.lastIndexOf('أو', i - 1);
  if (ou > 0 && i - ou <= 3) return antecedentNP(t, ou);
  let j = i - 1;
  if (j < 0 || !isNounTok(t[j].replace(/^و(?=ال)/, ''))) return '';
  const parts = [t[j].replace(/^و(?=ال)/, '')];
  while (j > 0 && parts.length < 3) {
    const prev = t[j - 1].replace(/^و(?=ال)/, '');
    if (!isNounTok(prev) || PREP.test(prev.replace(/^و/, ''))) break;
    const head = parts[0];
    // extend left only over idafa (indef/ة head + definite) or
    // definite head whose right neighbour is its modifier
    const idafa = !/^ال/.test(prev) && /^ال/.test(head);
    const defMod = /^ال/.test(prev) && isModifier(prev, head);
    const indefMod = !/^ال/.test(prev) && !/^ال/.test(head) && isModifier(prev, head);
    if (idafa || defMod || indefMod) { parts.unshift(prev); j--; } else break;
  }
  return key(parts);
}
/** Object NP after verb at i: direct definite/indefinite NP, or
 *  governed-PP NP. Adjunct PP (حول/بين) licenses no object. */
function objectAfter(t: string[], i: number): string {
  let j = i + 1;
  if (j < t.length && GOVERNED.test(t[j])) j++;
  else if (j < t.length && PREP.test(t[j])) return '';
  else if (j < t.length && /^[بل]ال/.test(t[j])) { /* ب/ل clitic NP below */ }
  else if (j < t.length && /^[بل][ء-ي]{3,}$/.test(t[j]) && !/^ال/.test(t[j])) return '';
  if (j >= t.length) return '';
  const first = t[j].replace(/^[بل](?=ال)/, '');
  const governedEnclitic = j > i + 1 && /(ها|ه)$/.test(first) && first.length >= 4;
  if ((!isNounTok(first) && !governedEnclitic) || PARTICLE.test(first)) return '';
  const parts = [first];
  if (j + 1 < t.length) {
    const n = t[j + 1].replace(/^و(?=ال)/, '');
    if (isNounTok(n) && !/^و[يتنأ]/.test(t[j + 1]) && ((/^ال/.test(n) && isModifier(first, n)) || (!/^ال/.test(first) && /^ال/.test(n)) || (first.endsWith('ة') && isModifier(first, n)) || (first.endsWith('ات') && /ية$/.test(n)))) parts.push(n);
  }
  return key(parts);
}
const rootOf = (verb: string, atoms: SoilAtom[], claim: string) => {
  const same = atoms.find((a) => a.predicate === verb && a.provenance.claim.trim() === claim);
  if (same) return same.root;
  const stem = verb.replace(/^[يتنأ]/, '').replace(/(ها|ه)$/, '');
  return stem.slice(0, 3).split('').join('-');
};

export function applyRelativeBinding(atoms: SoilAtom[], text = ''): SoilAtom[] {
  if (!text || !/[ء-ي]/.test(text)) return atoms;
  const tier = atoms[0]?.provenance.tier ?? 'WEB_PROSE';
  const source = atoms[0]?.provenance.source ?? 'relative';
  let n = 0;
  interface Mint { atom: SoilAtom; verb: string; claim: string }
  const mints: Mint[] = [];
  const dropHeads = new Set<string>(); // indefinite head garbage predicates, per claim
  const mk = (predicate: string, args: string[], claim: string, neg: boolean): SoilAtom => ({
    id: `relative-${n++}-${predicate}-${args.join('-')}`,
    root: predicate === 'is_a' ? rootOf(args[1] ?? predicate, atoms, claim) : rootOf(predicate, atoms, claim),
    wazn: predicate === 'is_a' ? 'IS_A' : 'FORM_I_ACTION',
    predicate, args, polarity: neg ? 'NEGATIVE' : 'POSITIVE',
    provenance: { tier, source, claim }, verified: false,
  });

  for (const raw of text.split(/(?<=[.!?؟])\s+/)) {
    const s = raw.replace(/[.!?؟]+$/, '').trim();
    if (!s || /؟\s*$/.test(raw) || /^\s*هل\s/.test(s)) continue;
    const t = toks(s);
    let firstAnt = '';
    const negBefore = (i: number) => t.slice(Math.max(0, i - 2), i).some((w) => /^(لا|لم|لن|ليس|ليست)$/.test(w.replace(/^و/, '')));

    for (let i = 0; i < t.length; i++) {
      // --- definite relative: NP الذي/التي V ... ---
      if (REL.test(t[i]) && i + 1 < t.length) {
        let ant = antecedentNP(t, i);
        if (/^و/.test(t[i]) && firstAnt) ant = firstAnt; // والتي تتغذى: coordinated relative
        if (!ant) continue;
        if (!firstAnt) firstAnt = ant;
        if (/^(يشار|يشير|تشار)$/.test(t[i + 1] ?? '') && /^(إليها|إليه|اليها|اليه)$/.test(t[i + 2] ?? '')) continue; // naming operator
        const verb = t[i + 1].replace(/^و(?=[يتنأ])/, '');
        // resumptive enclitic: الذي قرأه الطالب -> قرأ[الطالب, الكتاب]
        const encl = verb.match(/^([ء-ي]{3,}?)(ها|ه)$/);
        if (encl && !isImpf(verb) && t[i + 2] && isNounTok(t[i + 2])) {
          const subj = objectAfter(t, i + 1);
          if (subj) mints.push({ atom: mk(encl[1], [subj, ant], s, negBefore(i + 1)), verb: encl[1], claim: s });
        } else if (isImpf(verb) && /^(فيها|فيه|بها|به|عليها|عليه|منها|منه)$/.test(t[i + 2] ?? '')) {
          // التي يقطع فيها الجسم إزاحات: enclitic PP = place adjunct,
          // subject is the NP after it, object follows subject
          const subj = objectAfter(t, i + 2);
          const subjEnd = i + 3 + (subj ? subj.split('_').length - 1 : 0);
          const obj = subj ? objectAfter(t, subjEnd) : '';
          if (subj) mints.push({ atom: mk(verb, obj && obj !== subj ? [subj, obj] : [subj], s, negBefore(i + 1)), verb, claim: s });
        } else if (isImpf(verb)) {
          const obj = objectAfter(t, i + 1);
          mints.push({ atom: mk(verb, obj && obj !== ant ? [ant, obj] : [ant], s, negBefore(i + 1)), verb, claim: s });
          // coordinated relative verb inherits bound subject
          for (let k = i + 2; k < t.length; k++) {
            if (/^و[يتنأ][ء-ي]{2,}$/.test(t[k]) && isImpf(t[k].slice(1))) {
              const v2 = t[k].slice(1);
              if (NAMING.test(v2)) continue;
              const o2 = objectAfter(t, k);
              mints.push({ atom: mk(v2, o2 && o2 !== ant ? [ant, o2] : [ant], s, negBefore(k)), verb: v2, claim: s });
            }
          }
        }
        // naming after relative: ... تسمى NP -> is_a[ant, NP]
        const ni = t.findIndex((w, idx) => idx > i && NAMING.test(w));
        if (ni > i) {
          const name = objectAfter(t, ni);
          if (name && name !== ant) mints.push({ atom: mk('is_a', [ant, name], s, false), verb: 'is_a', claim: s });
        }
        continue;
      }
      // --- indefinite antecedent (جملة صفة): (ل|ب)?N (Adj)? V ---
      const headTok = t[i].replace(/^[لب](?=[ء-ي]{3,})/, '');
      const clitic = headTok !== t[i];
      if (!/^ال/.test(headTok) && isNounTok(headTok) && !/^[يتنأ]/.test(headTok)
        && (clitic || i === 0) && !/^(وهي|وهو|ولا|وهما|فهي|فهو)$/.test(headTok) && !PARTICLE.test(headTok.replace(/^و/, ''))) {
        let vi = -1; let adj = '';
        if (t[i + 1] && isImpf(t[i + 1])) vi = i + 1;
        else if (t[i + 1] && t[i + 2] && isNounTok(t[i + 1]) && isModifier(headTok, t[i + 1]) && isImpf(t[i + 2])) { adj = t[i + 1]; vi = i + 2; }
        if (vi > 0) {
          const subj = adj ? key([headTok, adj]) : headTok;
          const verb = t[vi];
          const obj = objectAfter(t, vi);
          mints.push({ atom: mk(verb, obj && obj !== subj ? [subj, obj] : [subj], s, negBefore(vi)), verb, claim: s });
          dropHeads.add(`${s}|${headTok}`);
          i = vi;
        }
      }
    }
  }
  if (!mints.length) return atoms;
  const norm = (x: string) => strip(x).replace(/[.!?؟]+$/, '').trim();
  const out: SoilAtom[] = [];
  for (const a of atoms) {
    const claim = norm(a.provenance.claim);
    if (/^(الذي|التي|الذين|اللذان|اللتان)$/.test(a.predicate)) continue; // relative-pronoun garbage
    const mint = mints.find((m) => norm(m.claim) === claim && m.verb === a.predicate);
    if (mint && a.args[0] !== mint.atom.args[0]) continue; // wrong binding superseded
    if (mint && a.args[0] === mint.atom.args[0] && a.args[1] && mint.atom.args[1]
      && a.args[1] !== mint.atom.args[1]
      && (mint.atom.args[1].startsWith(a.args[1]) || a.args[1].startsWith(mint.atom.args[1]))) continue; // truncated duplicate
    if (NAMING.test(a.predicate) && mints.some((m) => norm(m.claim) === claim && m.verb === 'is_a')) continue; // naming verb is operator
    if (a.predicate === 'is_a' && a.args[1] && /^[لب][ء-ي]{3,}$/.test(a.args[1])
      && mints.some((m) => norm(m.claim) === claim && m.atom.args[0] === a.args[1].slice(1))) continue; // is_a لجسم
    if (dropHeads.has(`${claim}|${a.predicate}`) && a.args.some((x) => isImpf(x))) continue; // جسم[صغير,يتحرك]
    out.push(a);
  }
  for (const m of mints) {
    if (!out.some((a) => a.predicate === m.atom.predicate && a.args.join() === m.atom.args.join() && a.polarity === m.atom.polarity)) out.push(m.atom);
  }
  return out;
}
