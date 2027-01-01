import type { SoilAtom, ProvenanceTier } from './soilIr';
import { parseDocumentClaims, normalizeSoilKey, arFormOf, arVerbRoot, arRelationOf, arEncliticObject, soilRootOf } from './clauseParser';
import { equationScore, coherence } from './compositionSolver';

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
const PREP = new Set(['في','على','من','إلى','الى','عن','عند','لدى','بين','حول','نحو','ضد','دون','خلال','أمام','خلف','فوق','تحت']);
const PARTICLE = new Set(['أن','إن','ان','أنها','أنه','أنهم','ما','لا','لم','لن','هو','هي','هذا','هذه','ذلك','تلك','التي','الذي','كان','يكون','تكون','أي','كل','بعد','قبل','عندما','حيث','بينما','لذا','لذلك','كما','قد','لقد','سوف','يمكن','يتم','تم','أيضا','مثلا','جدا','ذات','نتيجة','بسبب','عندها','فيها','فيه','منها','منه','بها','به','عليها','عليه','إليها','إليه','أو','و','ثم','بل','لكن','حتى','إذا','لو','هل','غير','نحو','حوالي','ذو','ذات','أيضا','عادة','غالبا']);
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
  return /ي[ة]?$/.test(m) && m.length >= 3 // nisba الزاوي/الدورانية/الخطي
    || (head.endsWith('ة') && mod.endsWith('ة')) // ة-agreement
    || /^[\u0621-\u064a]{2}ي[\u0621-\u064a][ة]?$/.test(m); // فعيل الكبير/الجديد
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
    } else if (/^[\u0621-\u064a]{3,}$/.test(w) && !PARTICLE.has(w) && !PREP.has(w)
      && i + 1 < t.length && /^ال[\u0621-\u064a]{2,}$/.test(t[i + 1].replace(/^و(?=ال)/, ''))
      && !/^[يتنأ][\u0621-\u064a]{2,}$/.test(w)) {
      out.push({ k: key(`${w} ${t[i + 1].replace(/^و(?=ال)/, '')}`), pos: i, end: i + 1, prep });
    }
  }
  return out.filter((c) => c.k && !PARTICLE.has(c.k));
}

const isVerb = (w: string) => {
  const v = w.replace(/^و(?=[يتنأ])/, '');
  return /^[يتنأ][\u0621-\u064a]{2,}$/.test(v) && !PARTICLE.has(v) && !/^ال/.test(v)
    && !/^(يكون|تكون|يمكن|يتم|يجب|ينبغي|يبدو|تبدو)$/.test(v) && !/ة$/.test(v) && !/^أ[ء-ي]{3}$/.test(v);
};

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
      const verb = t[i].replace(/^و(?=[يتنأ])/, '');
      const pol = negBefore(i) ? 'NEGATIVE' as const : 'POSITIVE' as const;
      const form = arFormOf(verb);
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
      } else if (/^و[يتنأ]/.test(t[i]) && boundSubj) {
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
  const groups: Cand[][] = skeleton.map((a) => [{ atom: a, score: equationScore(a, a.args) + 2, original: true }, { atom: null, score: 0, original: false }]);
  const groupOf = (a: SoilAtom) => skeleton.findIndex((s) => s.provenance.claim === a.provenance.claim && (s.predicate === a.predicate || s.root === a.root));
  const novelGroups = new Map<string, Cand[]>();
  const OPPORTUNITY = 4; // score of minting nothing for a novel slot
  for (const g of novel) {
    const sc = equationScore(g, g.args) - 2; // generation penalty vs skeleton prior
    if (sc < 4) continue; // weak equation: never adopted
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
      if (sc <= OPPORTUNITY + 1) continue;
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
  const origScore = skeleton.reduce((s, a) => s + equationScore(a, a.args) + 2, 0)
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
