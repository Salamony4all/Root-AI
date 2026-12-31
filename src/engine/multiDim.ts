import type { SoilAtom, ProvenanceTier } from './soilIr';
import { parseDocumentClaims, normalizeSoilKey, arFormOf, arEncliticObject } from './clauseParser';

/**
 * Multidimensional pattern algebra + analysis-by-synthesis.
 * A reading is not root alone: it is a vector over >=12 finite
 * dimensions — material (root), wazn/form, time (tense/aspect),
 * place (PP adjunct), voice, person, number, gender, definiteness,
 * case-role, polarity, modality, valency, provenance tier.
 * Generation is forward algebra (seed -> surface); reading is the
 * inverse. So: generate alternative readings of an atom (subject /
 * object candidates from the claim's own noun phrases), regenerate
 * the expected surface order/agreement for each, and keep the
 * reading whose dimensions best regenerate the observed claim.
 * Conservative: the skeleton reading stands unless a rival beats it
 * by a margin. Growth stays verified:false, tier inherited.
 */
export interface DimVector {
  material: string; wazn: string; time: string; place: string;
  voice: string; person: string; number: string; gender: string;
  definiteness: string; caseRole: string; polarity: string;
  modality: string; valency: number; tier: string;
}
export interface ScoredReading { atom: SoilAtom; dims: DimVector; score: number; repaired: boolean }

const PREP = new Set(['في','على','من','إلى','الى','عن','عند','لدى','بين','حول','نحو','ضد','دون','خلال','أمام','خلف','فوق','تحت','in','on','at','from','to','by','with']);
const PARTICLE = new Set(['أن','إن','ان','ما','لا','لم','لن','هو','هي','هذا','هذه','ذلك','التي','الذي','كان','يكون','يعد','تعد','يعتبر','ذو','ذات','أي','كل','بعد','قبل','عندما','حيث','بينما','لذا','لذلك','كما','قد','لقد','سوف','يمكن','يتم','تم','التي','الذي','اللذان','اللتان','أيضا','مثلا','مثلاً','جدا','جدآ','أيضاً','نحو','ذات']);
const REL_OK = new Set(['is_a','contains','part_of','في','على','من','إلى','عن','غير','property','comparative']);
const strip = (s: string) => s.replace(/[\u064b-\u0652\u0640]/g, '');
const toks = (claim: string) => strip(claim).replace(/[.,;:!?؟،؛()«»""]/g, ' ').split(/\s+/).filter(Boolean);
const key = (s: string) => normalizeSoilKey(strip(s));
const isDef = (s: string) => /(^|_)ال/.test(key(s)) || /^(the|this|that)_/.test(key(s));
const isFem = (s: string) => /(ة|ات)(_|$)/.test(key(s));
const isPlural = (s: string) => /(ات|ون|ين)(_|$)/.test(key(s));
const isDual = (s: string) => /(ان|ين)(_|$)/.test(key(s)) && !isPlural(s);

/** NP chunks in claim: ال-headed runs (head + idafa/modifier, <=3)
 *  plus bare content tokens; each with surface position + prep flag. */
function npChunks(claim: string): { k: string; pos: number; prep: boolean }[] {
  const t = toks(claim); const out: { k: string; pos: number; prep: boolean }[] = [];
  for (let i = 0; i < t.length; i++) {
    const w = t[i].replace(/^و(?=ال)/, '');
    if (/^ال[\u0621-\u064a]{2,}$/.test(w)) {
      const parts = [w];
      for (let j = i + 1; j < Math.min(i + 3, t.length); j++) {
        const n = t[j].replace(/^و(?=ال)/, '');
        if (/^ال[\u0621-\u064a]{2,}$/.test(n)) parts.push(n);
        else break;
      }
      out.push({ k: key(parts.join(' ')), pos: i, prep: i > 0 && PREP.has(t[i - 1].replace(/^و/, '')) });
      // also head-only chunk (idafa head can be the true subject)
      if (parts.length > 1) out.push({ k: key(parts[0]), pos: i, prep: i > 0 && PREP.has(t[i - 1].replace(/^و/, '')) });
    } else if (/^[\u0621-\u064a]{3,}$/.test(w) && !PARTICLE.has(w) && !PREP.has(w) && i + 1 < t.length && /^ال[\u0621-\u064a]{2,}$/.test(t[i + 1].replace(/^و(?=ال)/, ''))) {
      // bare idafa head + definite annex: قرص الشمس
      out.push({ k: key(`${w} ${t[i + 1].replace(/^و(?=ال)/, '')}`), pos: i, prep: i > 0 && PREP.has(t[i - 1].replace(/^و/, '')) });
    }
  }
  return out.filter((c) => c.k && !PARTICLE.has(c.k));
}

export function dimVector(a: SoilAtom): DimVector {
  const claim = a.provenance.claim; const t = toks(claim);
  const pred = strip(a.predicate);
  const time = /^(كان|كانت|ظل|أصبح)/.test(claim) || /\b(was|were)\b/.test(claim) ? 'past-state'
    : /(^|\s)(لم|لن)\s/.test(claim) ? 'negated-imperfect'
    : /(^|\s)(سوف|سـ|سي|ست)/.test(claim) || /\bwill\b/.test(claim) ? 'future'
    : /(^|\s)قد\s/.test(claim) ? 'perfective-قد'
    : /^[يتنأ]/.test(pred) ? 'imperfect' : 'nominal/past';
  const placeTok = t.findIndex((w) => PREP.has(w.replace(/^و/, '')));
  const voice = /(^|\s)(تم|يتم)\s/.test(claim) || /\b(is|are|was|were)\s+\w+(ed|en)\b/.test(claim) ? 'passive'
    : arFormOf(pred) === 'VII' ? 'resultant' : 'active';
  const person = /^أ/.test(pred) ? '1' : /^ن/.test(pred) ? '1pl' : /^ت/.test(pred) ? '2/3f' : /^ي/.test(pred) ? '3m' : 'nominal';
  const subj = a.args[0] ?? '';
  return {
    material: a.root, wazn: `${a.wazn}/${arFormOf(pred)}`, time,
    place: placeTok >= 0 ? t.slice(placeTok, placeTok + 3).join(' ') : 'none',
    voice, person,
    number: isDual(subj) ? 'dual' : isPlural(subj) ? 'plural' : 'singular',
    gender: isFem(subj) ? 'feminine' : 'masculine',
    definiteness: isDef(subj) ? 'definite' : 'indefinite',
    caseRole: 'subj=nom,obj=acc,prep/idafa=gen',
    polarity: a.polarity,
    modality: /(إذا|لو|عندما|يمكن|قد)/.test(claim) || /\b(if|can|may)\b/.test(claim) ? 'modal/conditional' : 'categorical',
    valency: a.args.length, tier: a.provenance.tier,
  };
}

/** Score a candidate reading by regenerating the surface:
 *  order (VSO/SVO/topicalized-enclitic/passive), agreement
 *  (person/gender/number), definiteness, case (prep-governed arg
 *  is place, not core), valency by form, material root shape. */
function scoreReading(a: SoilAtom, args: string[]): number {
  const claim = a.provenance.claim; const t = toks(claim);
  const pred = strip(a.predicate).replace(/^و/, '');
  const pPos = t.findIndex((w) => strip(w).replace(/^و/, '') === pred || key(w) === key(pred));
  const chunks = npChunks(claim);
  const posOf = (arg: string) => chunks.find((c) => c.k === arg)?.pos ?? t.findIndex((w) => key(w) === arg.split('_')[0]);
  const prepOf = (arg: string) => chunks.find((c) => c.k === arg)?.prep ?? false;
  let s = 0;
  const [subj, obj] = args;
  const sPos = subj ? posOf(subj) : -1, oPos = obj ? posOf(obj) : -1;
  // material dimension
  if (/^[\u0621-\u064a]-[\u0621-\u064a]-[\u0621-\u064a]$/.test(a.root) || REL_OK.has(a.predicate)) s += 1;
  if (PARTICLE.has(pred)) s -= 4;
  // order regeneration
  if (pPos >= 0 && sPos >= 0) {
    if (arEncliticObject(pred) && oPos >= 0 && oPos < pPos && sPos > pPos) s += 4; // topicalized object
    else if (pPos < sPos && (oPos < 0 || sPos < oPos)) s += 3; // VSO
    else if (sPos < pPos && (oPos < 0 || pPos < oPos)) s += 3; // SVO / nominal
    else if (oPos >= 0 && oPos < sPos && !arEncliticObject(pred)) s -= 2; // object before subject, no license
  }
  if (subj && sPos < 0) s -= 1; // subject not regenerated from surface (topic carry: weak)
  if (obj && oPos < 0) s -= 1;
  // case / place dimensions: prep-governed chunk is adjunct, not core arg
  if (subj && prepOf(subj)) s -= 3;
  if (obj && prepOf(obj) && !REL_OK.has(a.predicate)) s -= 3;
  // definiteness: subjects prefer definite; bare tanwin subject marked
  if (subj) s += isDef(subj) ? 1 : -1;
  // agreement: imperfect prefix vs subject gender/number
  if (subj && /^[يت]/.test(pred)) {
    const femVerb = /^ت/.test(pred);
    if (femVerb === isFem(subj)) s += 1; else if (isPlural(subj) && !isFem(subj)) s -= 1;
    if (/(ون|ين)$/.test(pred) && !isPlural(subj) && !isDual(subj)) s -= 1;
    if (/(ان)$/.test(pred) && isDual(subj)) s += 1;
  }
  // valency by wazn: VII/VI/V resultant/mutual/middle take no direct object
  const form = arFormOf(pred);
  if (['VII', 'VI', 'V'].includes(form)) s += args.length === 1 ? 2 : -2;
  if (arEncliticObject(pred)) s += args.length === 2 ? 1 : -1;
  // garbage shapes
  if (subj && (PARTICLE.has(subj) || /^[يتنأ][\u0621-\u064a]{3,}$/.test(subj))) s -= 4;
  if (obj && PARTICLE.has(obj)) s -= 4;
  if (subj && obj && subj === obj) s -= 4;
  return s;
}

const MODAL = new Set(['يجب','ينبغي','يمكن','وجب']);
const PRON_ARG = new Set(['إليها','إليه','فيها','فيه','منها','منه','بها','به','عليها','عليه','بينه','بينها','ذلك','هذا','هذه']);
const garbage = (a: SoilAtom): boolean =>
  MODAL.has(strip(a.predicate)) ||
  (PARTICLE.has(strip(a.predicate)) && !REL_OK.has(a.predicate)) ||
  a.args.some((x) => PARTICLE.has(x) || PRON_ARG.has(x)) ||
  /^ت[ء-ي]{2}ي[ء-ي]ها$/.test(strip(a.predicate)) || // tafil masdar+enclitic لتمييزها, not a verb

  (a.args.length >= 2 && a.args[0] === a.args[1]) ||
  (!REL_OK.has(a.predicate) && !/^[\u0621-\u064a]-[\u0621-\u064a](-[\u0621-\u064a])?$/.test(a.root) && /[\u0621-\u064a]/.test(a.predicate));

/** Rerank skeleton atoms by multidimensional analysis-by-synthesis.
 *  Alternatives: swapped args, subject/object from claim NP chunks,
 *  valency-trimmed single arg. Margin >=2 to repair; garbage dropped. */
export function rerankMultiDim(atoms: readonly SoilAtom[]): ScoredReading[] {
  const out: ScoredReading[] = [];
  for (const a of atoms) {
    if (garbage(a)) continue;
    if (/[=µ]/.test(a.provenance.claim) && !REL_OK.has(a.predicate)) continue; // equation/definition list, not prose claim
    if (a.args.some((x) => /^(إما|هناك)/.test(x))) continue;
    const base = scoreReading(a, a.args);
    const claimToks = toks(a.provenance.claim);
    const pPos = claimToks.findIndex((w) => strip(w).replace(/^و/, '') === strip(a.predicate).replace(/^و/, ''));
    const chunkObjs = npChunks(a.provenance.claim).filter((c) => !c.prep);
    const chunks = [...new Set(chunkObjs.map((c) => c.k))].filter((c) => !/^[يتنأ][\u0621-\u064a]{3,}(_|$)/.test(c) && !/^(ففي|وفي|بال|لل|فب|إما)/.test(c) && !/_(التي|الذي)$/.test(c));
    const subjChunks = chunks.filter((c) => pPos < 0 || arFormOf(strip(a.predicate)) === 'VII' || chunkObjs.some((x) => x.k === c && x.pos < pPos));
    const cands: string[][] = [];
    if (a.args.length === 2) cands.push([a.args[1], a.args[0]]);
    for (const c of chunks) {
      if (c !== a.args[0] && subjChunks.includes(c)) cands.push(a.args.length === 2 ? [c, a.args[1]] : [c]);
      if (a.args.length === 2 && c !== a.args[1] && c !== a.args[0]) cands.push([a.args[0], c]);
    }
    if (a.args.length === 2 && !/^(ينطبق|تنطبق|تقاس|يقاس|يتناسب|تتناسب)$/.test(strip(a.predicate)) && !REL_OK.has(a.predicate)) { cands.push([a.args[0]]); for (const c of subjChunks) if (c !== a.args[0]) cands.push([c]); }
    let best = a.args, bestScore = base;
    for (const c of cands) {
      if (c.length === 2 && c[0] === c[1]) continue;
      const sc = scoreReading(a, c);
      if (sc > bestScore) { bestScore = sc; best = c; }
    }
    const repaired = best !== a.args && bestScore >= base + 3;
    const atom = repaired ? { ...a, args: best } : a;
    out.push({ atom, dims: dimVector(atom), score: repaired ? bestScore : base, repaired });
  }
  return out;
}

export function parseDocumentClaimsMultiDim(text: string, source: string, tier: ProvenanceTier = 'WEB_PROSE'): SoilAtom[] {
  return rerankMultiDim(parseDocumentClaims(text, source, tier)).map((r) => r.atom);
}
