import type { SoilAtom, ProvenanceTier } from './soilIr';
import { parseDocumentClaims, normalizeSoilKey, arFormOf, arVerbRoot, arRelationOf, arEncliticObject, soilRootOf } from './clauseParser';
import { equationScore, coherence, hardReject } from './compositionSolver';
import { unzipWord } from './unzipper';
import { DEFAULT_LEXICON } from './lexicon';
import { VERB_FORMS_I_TO_X } from './morphology';

/**
 * Equation candidate generation (core, Arabic as code).
 * Previous solver only reranked skeleton atoms: if the skeleton
 * minted garbage or nothing for a clause, no rival equation
 * existed to choose. Here candidates are generated directly
 * from the equation inventory over the claim surface:
 *  - verbal equations: SVO / VSO / intransitive-by-valency /
 *    governed-PP / enclitic-topicalization, for every imperfect
 *    verb slot (morphology, no verb list)
 *  - modal/complement equations: يمكن أن V, يمكن لNP أن V,
 *    أنها/أنه V (subject = discourse topic) — modal and
 *    complementizer are operators, never core predicate/subject
 *  - nominal equations: NP هو NP (is_a), NP جزء من NP
 *    (part_of), NP مثل NP (simile), NP في NP (place)
 *  - adjunct مثلا/أيضا stripped before generation
 * Generated candidates compete with skeleton atoms in one
 * joint beam (coherence: duplicate/chain/topic); a novel
 * equation is adopted only inside a set beating the skeleton
 * set by margin, else skeleton stands. Question mints
 * nothing; ضرب موسى عيسى (indeclinable, no imperfect slot,
 * no definite NP) generates no role pair. verified:false,
 * tier inherited, root by wazn algebra.
 */
const PREP = new Set(['في','على','من','إلى','الى','عن','مع','عند','لدى','بين','حول','نحو','ضد','دون','خلال','أمام','خلف','فوق','تحت']);
const PARTICLE = new Set(['أن','إن','ان','أنها','أنه','أنهم','ما','لا','لم','لن','هو','هي','هذا','هذه','ذلك','تلك','التي','الذي','كان','يكون','تكون','أي','كل','بعد','قبل','عندما','حيث','بينما','لذا','لذلك','كما','قد','لقد','سوف','يمكن','يتم','تم','أيضا','مثلا','جدا','ذات','نتيجة','بسبب','عندها','فيها','فيه','منها','منه','بها','به','عليها','عليه','إليها','إليه','أو','و','ثم','بل','لكن','حتى','إذا','لو','هل','لأن','لأنها','لأنه','غير','نحو','حوالي','ذو','ذات','أيضا','عادة','غالبا']);
const strip = (s: string) => s.replace(/[\u064b-\u0652\u0640]/g, '');
const key = (s: string) => normalizeSoilKey(strip(s));
const toks = (claim: string) => strip(claim).replace(/[.,;:!?؟،؛()«»""]/g, ' ').split(/\s+/).filter(Boolean)
  .filter((w) => !/^(مثلا|أيضا|ايضا)$/.test(w.replace(/^و/, '')));

interface Chunk { k: string; pos: number; end: number; prep: boolean }
/** NP boundary: a definite run is ONE NP only when the following
 *  definite is a modifier (na't) by morphology — nisba ي/ية,
 *  ة-agreement, فعيل pattern. الطالب الدرس is subject+object,
 *  never one NP; الزخم الزاوي is head+modifier, one NP. */
const isModifierDef = (head: string, mod: string) => {
  const m = mod.replace(/^ال/, '');
  const genderAgree = head.endsWith('ة') === mod.endsWith('ة'); // المهندس الخوارزمية never glues
  return genderAgree && ((/ي[ة]?$/.test(m) && m.length >= 3) // nisba الزاوي/الدورانية/الخطي
    || head.endsWith('ة') // ة-agreement
    || /^[\u0621-\u064a]{2}ي[\u0621-\u064a][ة]?$/.test(m)); // فعيل الكبير/الجديد
};
function npChunks(t: string[]): Chunk[] {
  const out: Chunk[] = [];
  for (let i = 0; i < t.length; i++) {
    const w = t[i].replace(/^و(?=ال)/, '');
    const prep = i > 0 && (PREP.has(t[i - 1].replace(/^و/, '')) || /^[بل]ال/.test(t[i - 1]));
    if (/^ال[\u0621-\u064a]{2,}$/.test(w)) {
      const parts = [w]; let j = i + 1;
      while (j < Math.min(i + 3, t.length)) {
        const n = t[j].replace(/^و(?=ال)/, '');
        if (/^ال[\u0621-\u064a]{2,}$/.test(n) && !PARTICLE.has(n) && isModifierDef(parts[parts.length - 1], n)) { parts.push(n); j++; } else break;
      }
      out.push({ k: key(parts.join(' ')), pos: i, end: j - 1, prep });
      for (let q = 0; q < parts.length; q++) out.push({ k: key(parts[q]), pos: i + q, end: i + q, prep: q === 0 ? prep : false });
    } else if (/^[\u0621-\u064a]{3,}$/.test(w) && !PARTICLE.has(w) && !PREP.has(w) && !verbInfo(w, i>0?t[i-1]:'')
      && i + 1 < t.length && /^[\u0621-\u064a]{3,}$/.test(t[i+1]) && !/^ال/.test(t[i+1])
      && !PARTICLE.has(t[i+1]) && !PREP.has(t[i+1]) && (/ي[ة]?$/.test(t[i+1]) || !verbInfo(t[i+1], w))
      && w.endsWith('ة') === t[i+1].endsWith('ة')
      && (/ي[ة]?$/.test(t[i+1]) || /^[\u0621-\u064a]{2}ي[\u0621-\u064a][ة]?$/.test(t[i+1]) || /[ة]$/.test(t[i+1]))) {
      out.push({ k: key(`${w} ${t[i + 1]}`), pos: i, end: i + 1, prep }); // indefinite N+Adj إبرة ممغنطة / نظام أمني
    } else if (/^[\u0621-\u064a]{3,}$/.test(w) && !PARTICLE.has(w) && !PREP.has(w)
      && i + 1 < t.length && /^ال[\u0621-\u064a]{2,}$/.test(t[i + 1].replace(/^و(?=ال)/, ''))
      && !verbInfo(w, i>0?t[i-1]:'')) {
      out.push({ k: key(`${w} ${t[i + 1].replace(/^و(?=ال)/, '')}`), pos: i, end: i + 1, prep });
    }
  }
  return out.filter((c) => c.k && !PARTICLE.has(c.k));
}

export interface VerbInfo { surface: string; root: string; form: string; mood: string; gender: 'M' | 'F'; passive: boolean; source: 'unzipper' | 'template' }
const MODAL = new Set(['يكون','تكون','يمكن','يتم','يجب','ينبغي','يبدو','تبدو','كان','كانت','ليس','ليست']);
/** Real morphology verb detection (builder plateau fix):
 *  1. unzipper.ts candidates over lexicon.ts (pos V, verbForm
 *     I-X, mood past/indicative/passive pattern, gender). A token
 *     the lexicon knows only as a noun is not a verb.
 *  2. Template fallback from VERB_FORMS_I_TO_X skeletons for
 *     roots outside the seed lexicon: imperfect person-prefix +
 *     form stem (يستفعل X, ينفعل VII, يتفاعل VI, يفتعل VIII,
 *     يتفعل V, يفاعل III, يفعل I/II/IV) and distinctive past
 *     stems (استفعل/انفعل/تفاعل/افتعل/تفعل). Bare past Form I
 *     (فعل) requires an unzipper verb candidate, so جزء/علم
 *     nouns never become verb slots. No /^[يتنأ]/ regex alone. */
export function verbInfo(wRaw: string, prev = ''): VerbInfo | null {
  const w = strip(wRaw).replace(/^و(?=[\u0621-\u064a]{3,})/, '');
  if (!w || PARTICLE.has(w) || PREP.has(w) || MODAL.has(w) || /^ال/.test(w) || /ة$/.test(w)) return null;
  const uz = unzipWord(wRaw.replace(/^و/, ''), DEFAULT_LEXICON);
  // noun-ambiguous triliteral after prep/copula is a noun slot: في علم / هو علم
  if (/^[\u0621-\u064a]{3}$/.test(w) && (PREP.has(prev.replace(/^و/,'')) || /^(هو|هي|كان|كانت)$/.test(prev.replace(/^و/,'')))
    && uz.candidates.some((c) => c.pos !== 'V')) return null;
  const vc = uz.candidates.find((c) => c.pos === 'V');
  if (vc) {
    const passive = /يُ|فُعِل|فُعِّل|أُفْعِل|اُسْتُفْعِل|يُفْعَل|يُفَعَّل/.test(vc.pattern) || /^يُ/.test(wRaw);
    return { surface: w, root: vc.root, form: vc.verbForm ?? arFormOf(w), mood: vc.mood ?? 'indicative', gender: vc.gender, passive, source: 'unzipper' };
  }
  if (uz.candidates.length && uz.candidates.every((c) => c.pos !== 'V')) return null; // lexicon knows it as noun/particle
  const forms = new Set(VERB_FORMS_I_TO_X.map((f) => f.form));
  const mk = (form: string, mood: string): VerbInfo | null => forms.has(form as never)
    ? { surface: w, root: arVerbRoot(w), form, mood, gender: /^ت/.test(w) || /ت$/.test(w) && mood === 'past' ? 'F' : 'M', passive: /^يُ/.test(wRaw), source: 'template' } : null;
  // Form V/VI past before feminine imperfect ت-: تجمع V, تفاعل VI
  if (/^ت[\u0621-\u064a]ا[\u0621-\u064a]{2}$/.test(w)) return mk('VI', 'past');
  if (/^ت[\u0621-\u064a]{3}$/.test(w) && !/^تت/.test(w)) return mk('V', 'past');
  // imperfect: person prefix + form stem
  const imp = w.match(/^[يتنأ]([\u0621-\u064a]{3,})$/);
  if (imp) {
    const stem = imp[1];
    if (/^ست[\u0621-\u064a]{3}$/.test(stem)) return mk('X', 'indicative');
    if (/^ن[\u0621-\u064a]{3}$/.test(stem)) return mk('VII', 'indicative');
    if (/^ت[\u0621-\u064a]ا[\u0621-\u064a]{2}$/.test(stem)) return mk('VI', 'indicative');
    if (/^[\u0621-\u064a]ت[\u0621-\u064a]{2}$/.test(stem)) return mk('VIII', 'indicative');
    if (/^ت[\u0621-\u064a]{3}$/.test(stem)) return mk('V', 'indicative');
    if (/^[\u0621-\u064a]ا[\u0621-\u064a]{2}$/.test(stem)) return mk('III', 'indicative');
    if (/^[\u0621-\u064a]{3,4}$/.test(stem)) return mk('I', 'indicative');
    return null;
  }
  // distinctive past stems
  if (/^است[\u0621-\u064a]{3}$/.test(w)) return mk('X', 'past');
  if (/^ان[\u0621-\u064a]{3}$/.test(w)) return mk('VII', 'past');
  if (/^ت[\u0621-\u064a]ا[\u0621-\u064a]{2}$/.test(w)) return mk('VI', 'past');
  if (/^ا[\u0621-\u064a]ت[\u0621-\u064a]{2}$/.test(w)) return mk('VIII', 'past');
  if (/^ت[\u0621-\u064a]{3}$/.test(w)) return mk('V', 'past');
  if (/^أ[\u0621-\u064a]{3}$/.test(w)) return mk('IV', 'past');
  return null;
}
const isVerb = (w: string) => verbInfo(w) !== null;
/** Forms I-X valency: V/VII/VI/IX intransitive (governed PP
 *  only), I/II/III/IV/VIII/X transitive-capable. */
export const formValency = (form: string): 'intransitive' | 'transitive' =>
  ['V', 'VII', 'VI', 'IX'].includes(form) ? 'intransitive' : 'transitive';

let seq = 0;
function mkAtom(predicate: string, args: string[], claim: string, source: string, tier: ProvenanceTier, pol: 'POSITIVE' | 'NEGATIVE', verb?: string): SoilAtom {
  const rel = verb ? arRelationOf(verb) : undefined;
  return {
    id: `EQGEN-${++seq}`, root: verb ? arVerbRoot(verb) : soilRootOf(args[1] ?? args[0] ?? predicate),
    wazn: rel || ['is_a', 'part_of', 'simile'].includes(predicate) ? 'IS_A' : 'FORM_I_ACTION',
    predicate: rel ?? predicate, args, polarity: pol,
    provenance: { tier, source, claim: claim.slice(0, 300) }, verified: false,
  };
}

/** Generate equation candidates directly from claim surface. */
export function generateEquationCandidates(text: string, source: string, tier: ProvenanceTier = 'WEB_PROSE'): SoilAtom[] {
  const out: SoilAtom[] = [];
  const sentences = text.split(/(?<=[.!?؟])\s+/).filter((s) => s.trim().length > 2);
  let topic = '';
  for (const sentence of sentences) {
    if (/^\s*(هل|أ)\s/.test(sentence) || sentence.includes('؟')) continue; // question asserts nothing
    const t = toks(sentence);
    const chunks = npChunks(t);
    if (!topic && chunks.length) topic = chunks[0].k;
    const maximal = (cs: Chunk[]) => cs.filter((c) => !cs.some((d) => d !== c && d.pos <= c.pos && d.end >= c.end && (d.end - d.pos) > (c.end - c.pos)));
    const negBefore = (i: number) => t.slice(Math.max(0, i - 2), i).some((w) => /^(لا|لم|لن|ليس|ليست)$/.test(w.replace(/^و/, '')));
    const push = (a: SoilAtom) => { if (a.args.length && a.args.every(Boolean) && !(a.args.length === 2 && a.args[0] === a.args[1])) out.push(a); };

    // nominal equations
    for (let i = 0; i < t.length; i++) {
      const w = t[i].replace(/^و/, '');
      const before = maximal(chunks.filter((c) => c.end < i && !c.prep)).pop();
      const after = maximal(chunks.filter((c) => c.pos > i && (!c.prep || w === 'جزء')))[0];
      if (!before || !after) continue;
      if (/^(هو|هي)$/.test(w)) push(mkAtom('is_a', [before.k, after.k], sentence, source, tier, negBefore(i) ? 'NEGATIVE' : 'POSITIVE'));
      else if (w === 'مثل') push(mkAtom('simile', [before.k, after.k], sentence, source, tier, 'POSITIVE'));
      else if (w === 'جزء' && t[i + 1] === 'من') { const o = chunks.find((c) => c.pos > i + 1); if (o) push(mkAtom('part_of', [before.k, o.k], sentence, source, tier, negBefore(i) ? 'NEGATIVE' : 'POSITIVE')); }
      else if (w === 'في' && i > 0 && !isVerb(t[i - 1])) { const o = chunks.find((c) => c.pos > i); if (o) push(mkAtom('في', [before.k, o.k], sentence, source, tier, 'POSITIVE')); }
    }

    // verbal equations, every imperfect slot
    let boundSubj = ''; // relative-clause subject, inherited by و-coordinated verb
    for (let i = 0; i < t.length; i++) {
      if (!isVerb(t[i])) continue;
      if (i > 0 && /^(هو|هي)$/.test(t[i - 1])) continue; // nominal predicate, not verb slot
      const info = verbInfo(t[i])!; const verb = info.surface;
      const pol = negBefore(i) ? 'NEGATIVE' as const : 'POSITIVE' as const;
      const form = info.form;
      const intransitive = ['VII', 'V', 'VI'].includes(form);
      // maximal NP only: subsumed chunk (الزاوي inside
      // الزخم الزاوي) is not a rival boundary.
      const before = maximal(chunks.filter((c) => c.end < i && !c.prep));
      const after = maximal(chunks.filter((c) => c.pos > i && !c.prep));
      // relative-clause subject binding: antecedent, never the
      // nearest definite modifier. الذي/التي V, indefinite
      // antecedent V (جملة صفة: لجسم يتحرك), وV inherits.
      let relSubj = '';
      const prevTok = i > 0 ? t[i - 1].replace(/^و/, '') : '';
      if (/^(الذي|التي|الذين|اللذان|اللتان)$/.test(prevTok)) {
        relSubj = maximal(chunks.filter((c) => c.end < i - 1)).pop()?.k || topic;
      } else if (/^[بل]?[\u0621-\u064a]{3,}$/.test(prevTok) && !/^ال/.test(prevTok)
        && !PARTICLE.has(prevTok) && !PREP.has(prevTok) && !isVerb(prevTok)
        && !/^(ما|من|أي|كل|غير|ذو|ذات)$/.test(prevTok)) {
        const head = prevTok.replace(/^[بل](?=[\u0621-\u064a]{3,})/, '');
        const beforeHead = i > 1 ? t[i - 2].replace(/^و/, '') : '';
        // جسم صغير يتحرك: adjective before verb, head before it
        relSubj = (/ي[ة]?$/.test(head) || /^[\u0621-\u064a]{2}ي[\u0621-\u064a][ة]?$/.test(head))
          && /^[بل]?[\u0621-\u064a]{3,}$/.test(beforeHead) && !/^ال/.test(beforeHead) && !PARTICLE.has(beforeHead)
          ? key(`${beforeHead.replace(/^[بل]/, '')} ${head}`) : key(head);
      } else if (/^و/.test(t[i]) && boundSubj) {
        relSubj = boundSubj; // القوة التي تؤثر ... وتؤدي: coordinated relative
      }
      if (relSubj) boundSubj = relSubj;
      const governedPrep = i + 1 < t.length && PREP.has(t[i + 1].replace(/^و/, ''));
      const governed = governedPrep ? chunks.find((c) => c.pos > i + 1) : undefined;
      // modal / complement subject: يمكن لNP أن V | أنها V | يمكن أن V (topic)
      let modalSubj = '';
      const prev = t.slice(Math.max(0, i - 4), i).join(' ');
      const lm = prev.match(/يمكن\s+لل?([\u0621-\u064a]+(?:\s+ال[\u0621-\u064a]+)?)\s+أن$/);
      if (lm) modalSubj = key(/^ال/.test(lm[1]) ? lm[1] : 'ال' + lm[1]);
      else if (/(أنها|أنه|أنهم)\s*$/.test(prev) || /يمكن\s+أن\s*$/.test(prev)) modalSubj = topic;
      const subjBefore = modalSubj || relSubj || before[before.length - 1]?.k || '';
      const objAfter = after.find((c) => c.k !== subjBefore)?.k || '';

      if (arEncliticObject(verb)) {
        // نجده أيضا في دورات: enclitic pronoun is object, subject is topic, PP is adjunct
        if (t[i + 1] && PREP.has(t[i + 1].replace(/^و/, '')) && topic) { push(mkAtom(verb, [topic], sentence, source, tier, pol, verb)); continue; }
        const subj = after[0]?.k; const obj = before[before.length - 1]?.k;
        if (subj && obj) push(mkAtom(verb, [subj, obj], sentence, source, tier, pol, verb));
        continue;
      }
      if (subjBefore) {
        if (governed && governed.k !== subjBefore) push(mkAtom(verb, [subjBefore, governed.k], sentence, source, tier, pol, verb));
        else if (!intransitive && objAfter) push(mkAtom(verb, [subjBefore, objAfter], sentence, source, tier, pol, verb));
        push(mkAtom(verb, [subjBefore], sentence, source, tier, pol, verb)); // intransitive rival
      }
      // VSO rival: first NP after is subject (never when the
      // subject is bound by a relative antecedent/modal)
      if (!modalSubj && !relSubj && after.length) {
        const subj = after[0].k;
        const obj = after.find((c) => c.k !== subj && c.pos > after[0].end)?.k || '';
        if (!intransitive && obj && subj !== before[before.length - 1]?.k) push(mkAtom(verb, [subj, obj], sentence, source, tier, pol, verb));
        if (intransitive || !obj) push(mkAtom(verb, [subj], sentence, source, tier, pol, verb));
      }
      if (!subjBefore && !after.length && topic) push(mkAtom(verb, [topic], sentence, source, tier, pol, verb));
    }
  }
  const seen = new Set<string>();
  return out.filter((a) => { const k = `${a.predicate}|${a.args.join(',')}|${a.polarity}|${a.provenance.claim}`; if (seen.has(k)) return false; seen.add(k); return true; });
}

export interface EquationGenResult { atoms: SoilAtom[]; generated: number; novel: number; adopted: boolean; margin: number }

/** Joint selection: skeleton atoms + generated equation rivals.
 *  Groups share claim+predicate; novel groups choose/none.
 *  Adopted set must beat skeleton set by margin >= 2. */
export function solveEquationGeneration(text: string, source: string, tier: ProvenanceTier = 'WEB_PROSE'): EquationGenResult {
  const skeleton = parseDocumentClaims(text, source, tier);
  const generated = generateEquationCandidates(text, source, tier);
  const skelKeys = new Set(skeleton.map((a) => `${a.predicate}|${a.args.join(',')}|${a.polarity}`));
  const novel = generated.filter((a) => !skelKeys.has(`${a.predicate}|${a.args.join(',')}|${a.polarity}`));
  interface Cand { atom: SoilAtom | null; score: number; original: boolean }
  const groups: Cand[][] = skeleton.map((a) => [{ atom: a, score: equationScore(a, a.args), original: true }, { atom: null, score: 0, original: false }]); // no +2 handicap
  const groupOf = (a: SoilAtom) => skeleton.findIndex((s) => s.provenance.claim === a.provenance.claim && (s.predicate === a.predicate || s.root === a.root));
  const novelGroups = new Map<string, Cand[]>();
  const OPPORTUNITY = 0; // minting nothing scores 0; no null:4 accounting bug
  for (const g of novel) {
    if (hardReject(g, g.args)) continue; // hard Nahw/Sarf violation never adopted
    const sc = equationScore(g, g.args); // no -2 generation handicap
    if (sc <= 0) continue; // weak equation: never adopted
    const gi = groupOf(g);
    if (gi >= 0) {
      // No cross-subsidy: a replacement must individually beat
      // the skeleton atom it replaces (incl. skeleton prior).
      // A good drop elsewhere cannot pay for a worse reading.
      if (sc <= groups[gi][0].score) continue;
      groups[gi].push({ atom: g, score: sc, original: false });
    } else {
      // Novel equation must beat its opportunity cost by margin
      // on its own equation score, before coherence bonuses.
      if (sc <= OPPORTUNITY + 1) continue; // novel must clear margin on its own score
      const k = `${g.provenance.claim}|${g.predicate}`; // rivals for one slot: choose at most one
      if (!novelGroups.has(k)) novelGroups.set(k, [{ atom: null, score: OPPORTUNITY, original: true }]);
      novelGroups.get(k)!.push({ atom: g, score: sc, original: false });
    }
  }
  for (const grp of novelGroups.values()) groups.push(grp);
  interface State { picks: (SoilAtom | null)[]; score: number }
  let beam: State[] = [{ picks: [], score: 0 }];
  for (const group of groups) {
    const next: State[] = [];
    for (const st of beam) for (const c of group) {
      let sc = st.score + c.score;
      if (c.atom) for (const p of st.picks) if (p) sc += coherence(p, c.atom) * (p.provenance.claim === c.atom.provenance.claim ? 1 : 0.5);
      next.push({ picks: [...st.picks, c.atom], score: sc });
    }
    next.sort((x, y) => y.score - x.score);
    beam = next.slice(0, 64);
  }
  // Baseline = all-original picks, INCLUDING novel-group null
  // opportunity scores the beam also collects. Omitting them
  // inflated margin by 4 per novel group (accounting bug).
  const origScore = skeleton.reduce((s, a) => s + equationScore(a, a.args), 0)
    + novelGroups.size * OPPORTUNITY
    + skeleton.reduce((s, a, i) => s + skeleton.slice(0, i).reduce((s2, b) => s2 + coherence(b, a) * (b.provenance.claim === a.provenance.claim ? 1 : 0.5), 0), 0);
  const best = beam[0];
  const margin = best.score - origScore;
  if (margin < 2) return { atoms: skeleton, generated: generated.length, novel: novel.length, adopted: false, margin };
  return { atoms: best.picks.filter((p): p is SoilAtom => Boolean(p)), generated: generated.length, novel: novel.length, adopted: true, margin };
}

export function parseDocumentClaimsEquationGen(text: string, source: string, tier: ProvenanceTier = 'WEB_PROSE'): SoilAtom[] {
  return solveEquationGeneration(text, source, tier).atoms;
}

/**
 * Disjoint token-span clause partitioner (builder plateau fix).
 * Each token gets at most one role: verb / subject / object /
 * governed-PP / adjunct-PP. Whole-clause partitions are scored
 * jointly by valency satisfaction (Forms I-X), minimum
 * unexplained content tokens, and topic continuity — instead
 * of isolated atoms competing token-by-token, which is how the
 * same NP became subject in one atom and object in another.
 * Hard Nahw/Sarf violations are rejected, never soft-penalized.
 */
export interface ClausePartition {
  atom: SoilAtom;
  spans: { verb: [number, number]; subject: [number, number] | null; object: [number, number] | null; governedPP: [number, number] | null; adjuncts: [number, number][] };
  unexplained: string[];
  score: number;
  verbForm: string;
  morphology: 'unzipper' | 'template';
}

const CONTENT = (w: string) => /^[\u0621-\u064a]{2,}$/.test(w) && !PARTICLE.has(w.replace(/^و/, '')) && !PREP.has(w.replace(/^و/, ''));

export function partitionClause(sentence: string, topic = '', source = 'partition', tier: ProvenanceTier = 'WEB_PROSE'): ClausePartition | null {
  if (/^\s*(هل|أ)\s/.test(sentence) || sentence.includes('؟')) return null;
  const t = toks(sentence);
  const chunksAll = npChunks(t);
  const maximal = chunksAll.filter((c) => !chunksAll.some((d) => d !== c && d.pos <= c.pos && d.end >= c.end && (d.end - d.pos) > (c.end - c.pos)));
  // disjoint chunk set: longest first, no token reused
  const usedTok = new Set<number>(); const chunks: Chunk[] = [];
  for (const c of [...maximal].sort((a, b) => (b.end - b.pos) - (a.end - a.pos) || a.pos - b.pos)) {
    let overlap = false; for (let q = c.pos; q <= c.end; q++) if (usedTok.has(q)) overlap = true;
    if (overlap) continue;
    for (let q = c.pos; q <= c.end; q++) usedTok.add(q);
    chunks.push(c);
  }
  chunks.sort((a, b) => a.pos - b.pos);
  const negBefore = (i: number) => t.slice(Math.max(0, i - 2), i).some((w) => /^(لا|لم|لن|ليس|ليست)$/.test(w.replace(/^و/, '')));
  let best: ClausePartition | null = null;

  for (let i = 0; i < t.length; i++) {
    const info = verbInfo(t[i]);
    if (!info) continue;
    if (i > 0 && /^(هو|هي)$/.test(t[i - 1])) continue;
    const verb = info.surface;
    const pol = negBefore(i) ? 'NEGATIVE' as const : 'POSITIVE' as const;
    // governed PP may follow the subject span: V Subj Prep Obj
    // (يتفاعل الجسم مع الماء), not only V Prep Obj.
    let govPrepTok = -1; let governedChunk: Chunk | undefined;
    for (let q = i + 1; q < Math.min(i + 5, t.length); q++) {
      if (!PREP.has(t[q].replace(/^و/, ''))) continue;
      const between = chunks.filter((c) => c.pos > i && c.end < q && !c.prep);
      if (q > i + 1 && !between.length) continue; // intervening tokens must be subject span
      const gc = chunks.find((c) => c.pos === q + 1 || (c.pos > q && c.prep));
      if (gc) { govPrepTok = q; governedChunk = gc; break; }
    }
    const before = chunks.filter((c) => c.end < i && !c.prep);
    const after = chunks.filter((c) => c.pos > i && !c.prep);
    type Role = { k: string; span: [number, number] | null };
    const prevTok = i > 0 ? t[i - 1].replace(/^و/, '') : '';
    const relAntecedent = /^(الذي|التي|الذين|اللذان|اللتان)$/.test(prevTok)
      ? chunks.filter((c) => c.end < i - 1).pop() : undefined;
    const enclitic = arEncliticObject(verb) || (/(ها|ه)$/.test(verb) && verbInfo(verb.replace(/(ها|ه)$/, '')) !== null); // past قرأه too
    const subjCands: Role[] = [
      ...(relAntecedent ? [{ k: relAntecedent.k, span: [relAntecedent.pos, relAntecedent.end] as [number, number] }] : []),
      ...(before.length ? [{ k: before[before.length - 1].k, span: [before[before.length - 1].pos, before[before.length - 1].end] as [number, number] }] : []),
      ...(after.length ? [{ k: after[0].k, span: [after[0].pos, after[0].end] as [number, number] }] : []),
      // topic subject is pro-drop fallback only: an explicit NP
      // in the clause saturates the subject slot (يسخن الماء,
      // not topic-as-subject + الماء-as-object)
      ...(topic && !relAntecedent && (!before.length && !after.length
        || /^(الذي|التي|الذين|اللذان|اللتان)$/.test(prevTok) // antecedent in previous segment = topic
        || (!before.length && after.length && !/^ال/.test(after[0].k))) // indefinite after-NP is object, subject pro-dropped to topic: تنتج الشمس طاقة
        ? [{ k: topic, span: null }] : []),
    ];
    const objCands: (Role & { governed: boolean })[] = [
      // enclitic object binds antecedent/topic: الكتاب الذي قرأه الطالب
      ...(enclitic && (relAntecedent || topic) ? [{ k: relAntecedent?.k || topic, span: relAntecedent ? [relAntecedent.pos, relAntecedent.end] as [number, number] : null, governed: false }] : []),
      ...after.filter((c) => !/^[بل][\u0621-\u064a]{3,}$/.test(t[c.pos]) || /^ال/.test(t[c.pos].slice(1)))
        .map((c) => ({ k: c.k, span: [c.pos, c.end] as [number, number], governed: false })), // ل+masdar purpose (لتحديد الحرارة) is adjunct, never object
      ...(governedChunk ? [{ k: governedChunk.k, span: [governedChunk.pos, governedChunk.end] as [number, number], governed: true }] : []),
      { k: '', span: null, governed: false },
    ];
    for (const subj of subjCands) for (const obj of objCands) {
      if (enclitic && relAntecedent && subj.k === relAntecedent.k) continue; // antecedent is enclitic object, not subject
      if (obj.k && obj.k === subj.k) continue;
      if (subj.span && obj.span && subj.span[0] <= obj.span[1] && obj.span[0] <= subj.span[1]) continue; // disjoint spans
      const args = obj.k ? [subj.k, obj.k] : [subj.k];
      const atom = mkAtom(verb, args, sentence, source, tier, pol, verb);
      atom.root = info.root; atom.wazn = arRelationOf(verb) ? 'IS_A' : info.form === 'IV' ? 'FORM_IV_CAUSATIVE' : info.form === 'VII' ? 'FORM_VII_RESULTANT' : info.form === 'VI' ? 'FORM_VI_MUTUAL' : 'FORM_I_ACTION';
      if (hardReject(atom, args)) continue;
      // adjunct PP spans: prep + chunk, disjoint from chosen roles
      const adjuncts: [number, number][] = [];
      const covered = new Set<number>([i]);
      const cover = (span: [number, number] | null) => { if (span) for (let q = span[0]; q <= span[1]; q++) covered.add(q); };
      cover(subj.span); cover(obj.span);
      if (obj.governed && govPrepTok >= 0) covered.add(govPrepTok);
      for (const c of chunks) {
        if (!c.prep) continue;
        const prepPos = c.pos - 1;
        if (prepPos >= 0 && !covered.has(c.pos) && !covered.has(prepPos)) {
          adjuncts.push([prepPos, c.end]); covered.add(prepPos); cover([c.pos, c.end]);
        }
      }
      // Scope unexplained to this clause's own span: trailing
      // relative/subordinate/purpose tokens (تحدث عندما...,
      // تستخدم لتحديد...) belong to another clause, not this
      // partition, and must not be charged -2 each here.
      const spanToks = [i, ...(subj.span ?? []), ...(obj.span ?? []), ...(obj.governed && govPrepTok >= 0 ? [govPrepTok] : [])];
      const lo = Math.min(...spanToks), hi = Math.max(...spanToks);
      const unexplained = t.filter((w, q) => q >= lo && q <= hi && CONTENT(w) && !covered.has(q) && q !== i);
      let score = 0;
      const valency = formValency(info.form);
      if (info.passive) score += obj.k ? -2 : 3;
      else if (valency === 'transitive') score += obj.k ? 3 : subj.span ? 2 : 0; // explicit subject saturates VSO/SVO, object pro-dropped/passive
      else score += obj.k ? (obj.governed ? 3 : -100) : 3;
      if (score < 0) continue;
      const sPos = subj.span?.[0] ?? -1, oPos = obj.span?.[0] ?? -1;
      if (sPos >= 0 && oPos >= 0 && ((i < sPos && sPos < oPos) || (sPos < i && i < oPos))) score += 2; // VSO / SVO order
      else if (sPos >= 0 && Math.abs(sPos - i) <= 2) score += 1;
      if (topic && subj.k === topic) score += 2; // topic continuity
      const boundTopic = !subj.span && topic && subj.k === topic && /^(الذي|التي|الذين|اللذان|اللتان)$/.test(prevTok);
      if (!subj.span && !boundTopic) score -= 3; // implicit topic loses to explicit NP, unless relative-bound
      if (boundTopic) score += 3; // antecedent (previous segment) binds relative subject
      if (relAntecedent && subj.k === relAntecedent.k) score += 3; // relative binding
      if (enclitic && obj.k && obj.k !== subj.k) score += 2; // enclitic object saturated
      if (/^ال/.test(subj.k)) score += 1;
      score += info.source === 'unzipper' ? 2 : 1;
      score -= 2 * unexplained.length; // minimum unexplained content tokens
      if (!best || score > best.score) {
        best = {
          atom, score, unexplained, verbForm: info.form, morphology: info.source,
          spans: { verb: [i, i], subject: subj.span, object: obj.governed ? null : obj.span, governedPP: obj.governed ? (govPrepTok >= 0 ? [govPrepTok, obj.span![1]] : obj.span) : null, adjuncts },
        };
      }
    }
  }
  // Nominal / copula partitions (builder: these always fell
  // back to skeleton, re-injecting its garbage). Same disjoint
  // spans: operator / subject / predicate-NP, unexplained
  // content penalized identically. هو/هي, كان/يكون, إنّ/أنّ,
  // ليس, يُعد/يُعتبر, جزء من, مثل, في-place, bare nominal.
  type NP = { k: string; span: [number, number] };
  // Predicate/subject NP must IMMEDIATELY follow the operator:
  // never jump across verbs or prepositions to a later NP
  // (that jump is how nominal() stole verbal clauses), and a
  // verb-shaped token is never an NP head.
  const npAfter = (i: number): NP | undefined => {
    const w = t[i + 1]?.replace(/^و/, '');
    if (!w || PREP.has(w) || PARTICLE.has(w) || verbInfo(w)) return undefined;
    const c = chunks.find((x) => x.pos === i + 1 && !x.prep);
    if (c) return verbInfo(t[c.pos].replace(/^و/, '')) ? undefined : { k: c.k, span: [c.pos, c.end] };
    if (/^[\u0621-\u064a]{2,}$/.test(w)) return { k: key(w), span: [i + 1, i + 1] };
    return undefined;
  };
  const npBefore = (i: number): NP | undefined => {
    const c = chunks.filter((x) => x.end < i && !x.prep).pop();
    if (c) return { k: c.k, span: [c.pos, c.end] };
    for (let q = i - 1; q >= 0; q--) {
      const w = t[q].replace(/^و/, '');
      if (PREP.has(w) || PARTICLE.has(w)) continue;
      if (/^[\u0621-\u064a]{2,}$/.test(w) && !verbInfo(w)) return { k: key(w), span: [q, q] };
    }
    return undefined;
  };
  const nominal = (opPos: number, subj: NP | undefined, pred: NP | undefined, predicate: string, pol: 'POSITIVE' | 'NEGATIVE', bonus = 0) => {
    if (!subj || !pred || subj.k === pred.k) return;
    if (subj.span[0] <= pred.span[1] && pred.span[0] <= subj.span[1]) return; // disjoint
    if (PARTICLE.has(pred.k) || PREP.has(pred.k)) return;
    const covered = new Set<number>([opPos]);
    for (let q = subj.span[0]; q <= subj.span[1]; q++) covered.add(q);
    for (let q = pred.span[0]; q <= pred.span[1]; q++) covered.add(q);
    const adjuncts: [number, number][] = [];
    for (const c of chunks) {
      if (!c.prep) continue;
      const prepPos = c.pos - 1;
      if (prepPos >= 0 && !covered.has(c.pos) && !covered.has(prepPos)) { adjuncts.push([prepPos, c.end]); covered.add(prepPos); for (let q = c.pos; q <= c.end; q++) covered.add(q); }
    }
    const lo = Math.min(opPos, subj.span[0], pred.span[0]), hi = Math.max(opPos, subj.span[1], pred.span[1]);
    const unexplained = t.filter((w, q) => q >= lo && q <= hi && CONTENT(w) && !covered.has(q));
    let score = 6 + bonus - 2 * unexplained.length;
    if (/^ال/.test(subj.k)) score += 1;
    if (topic && subj.k === topic) score += 2;
    if (score < 4) return;
    const atom = mkAtom(predicate, [subj.k, pred.k], sentence, source, tier, pol);
    if (hardReject(atom, atom.args)) return;
    if (!best || score > best.score) {
      best = { atom, score, unexplained, verbForm: 'nominal', morphology: 'template',
        spans: { verb: [opPos, opPos], subject: subj.span, object: pred.span, governedPP: null, adjuncts } };
    }
  };
  // أن / لكن / bare في are NOT nominal operators: أن opens a
  // complement clause, لكن a contrast clause, في a PP adjunct —
  // firing nominal() on them inside verbal clauses outscored
  // real verbs (garbage 4->12). And nominal() never runs beside
  // a non-copula verb in the same segment, except explicit
  // هو/هي, جزء من, مثل.
  const COPULA_FIRST = /^(كان|كانت|يكون|تكون|أصبح|أصبحت|صار|صارت|إن|ليس|ليست|يعد|تعد|يعتبر|تعتبر|يُعد|تُعد)$/;
  const COPULA_VERB = /^(كان|كانت|يكون|تكون|أصبح|أصبحت|صار|صارت|يعد|تعد|يعتبر|تعتبر|يُعد|تُعد)$/;
  const hasNonCopulaVerb = t.some((w) => verbInfo(w) && !COPULA_VERB.test(w.replace(/^و/, '')));
  for (let i = 0; i < t.length; i++) {
    const w = t[i].replace(/^و/, '');
    if (/^(هو|هي)$/.test(w)) nominal(i, npBefore(i), npAfter(i), 'is_a', negBefore(i) ? 'NEGATIVE' : 'POSITIVE', 1);
    else if (w === 'مثل') nominal(i, npBefore(i), npAfter(i), 'simile', 'POSITIVE');
    else if (w === 'جزء' && t[i + 1]?.replace(/^و/, '') === 'من') {
      const o = npAfter(i + 1); // object NP immediately after من
      nominal(i, npBefore(i), o, 'part_of', negBefore(i) ? 'NEGATIVE' : 'POSITIVE', 1);
    } else if (hasNonCopulaVerb) continue; // verbal clause: verbs own it
    else if (/^(إنه|أنها|انه|انها)$/.test(w) && topic) nominal(i, { k: topic, span: [i, i] }, npAfter(i), 'is_a', 'POSITIVE');
    else if (COPULA_FIRST.test(w)) {
      const before = npBefore(i);
      const pol = /^(ليس|ليست)$/.test(w) || negBefore(i) ? 'NEGATIVE' as const : 'POSITIVE' as const;
      if (before && before.span[1] === i - 1) nominal(i, before, npAfter(i), 'is_a', pol, 1); // NP كان/يعد NP
      else { const subj = npAfter(i); if (subj) nominal(i, subj, npAfter(subj.span[1]), 'is_a', pol, 1); } // كان/إنّ/يعد NP NP
    }
  }
  // Bare nominal: definite subject NP + predicate NP, no verb.
  if (!t.some((w) => verbInfo(w)) && chunks.length) {
    const subjC = chunks.find((c) => !c.prep && t.slice(0, c.pos).every((w) => PARTICLE.has(w.replace(/^و/, '')))); // sentence-initial, or after لأن/حيث subordinator
    if (subjC && /^ال/.test(subjC.k)) {
      const pred = npAfter(subjC.end);
      if (pred && pred.span[0] === subjC.end + 1) nominal(subjC.end, { k: subjC.k, span: [subjC.pos, subjC.end] }, pred, 'is_a', 'POSITIVE');
    }
  }
  return best && best.score >= 4 ? best : null;
}

/** Partitioner primary; skeleton fallback only on clauses the
 *  partitioner does not cover (nominal definitions etc.). */
export function parseDocumentClaimsPartition(text: string, source: string, tier: ProvenanceTier = 'WEB_PROSE'): SoilAtom[] {
  const out: SoilAtom[] = [];
  let topic = '';
  const sentences = text.split(/(?<=[.!?؟])\s+/).filter((s) => s.trim().length > 2);
  for (const sentence of sentences) {
    if (/^\s*(هل|أ)\s/.test(sentence) || sentence.includes('؟')) continue;
    // clause segments: comma / و+verb / relative boundaries
    const rawToks = sentence.split(/\s+/).filter(Boolean);
    const segments: string[] = []; let cur: string[] = [];
    for (let q = 0; q < rawToks.length; q++) {
      const w = rawToks[q].replace(/[.,;:!?؟،؛()«»""]/g, '');
      const isBoundary = q > 0 && (/[،؛]$/.test(rawToks[q - 1]) || (/^و/.test(w) && verbInfo(w)) || /^(الذي|التي|الذين)$/.test(w)
        || /^(عندما|حيث|لأن|لأنها|لأنه|بينما|إذا|اذ|إذ)$/.test(w.replace(/^و/, ''))); // subordinator opens its own clause
      if (isBoundary && cur.length >= 2) { segments.push(cur.join(' ')); cur = []; }
      cur.push(rawToks[q]);
    }
    if (cur.length) segments.push(cur.join(' '));
    for (const seg of segments) {
      const part = partitionClause(seg, topic, source, tier);
      if (part) {
        out.push(part.atom);
        topic = part.atom.args[0] || topic; // running topic for next segment/fallback
      } else if (toks(seg).some((w) => verbInfo(w) || /^(هو|هي|كان|كانت|يكون|تكون|إن|أن|لكن|ليس|ليست|يعد|تعد|يعتبر|تعتبر|ليت|لعل|كأن)$/.test(w.replace(/^و/, '')))) {
        // Partitioner saw a verb/copula and rejected the clause:
        // NEVER fall back — skeleton fallback re-injects exactly
        // the garbage the partition just rejected. Mint nothing.
        continue;
      } else {
        const fb = parseDocumentClaims(seg, source, tier, topic);
        out.push(...fb);
        if (!topic && fb.length) topic = fb[0].args[0];
      }
    }
  }
  const seen = new Set<string>();
  return out.filter((a) => { const k = `${a.predicate}|${a.args.join(',')}|${a.polarity}`; if (seen.has(k)) return false; seen.add(k); return true; });
}
