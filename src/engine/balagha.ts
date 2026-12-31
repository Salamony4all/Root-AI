import type { SoilAtom } from './soilIr';
import { extractRootFromBareStem } from './unzipper';
import { DEFAULT_LEXICON } from './lexicon';
import { hasIstiaara, hasKinaya, hasMajaz, sajPairs } from './ontology';
import { hasHusnTalil, gharabaOf } from './remainingRules';
import { tibaqPairs, jinasPairs, iltifatShift, ijazItnaab, tanafurOf, repetitionOf, taqidManawiOf, qiyasViolation } from './partialRules';
const rootOf = (w: string) => { try { return extractRootFromBareStem(w, DEFAULT_LEXICON); } catch { return ''; } };

/**
 * Balagha / fasaha operators: Arabic dealt with as code.
 * Fasaha = surface well-formedness (no تنافر/غرابة/ضعف تأليف/تعقيد):
 * a score over the atom's surface shape, garbage below the floor is
 * dropped, never minted as growth.
 * Balagha = meaning-preserving transforms over the core atom —
 * تشبيه (simile is not is_a), قصر (ما...إلا restriction is positive),
 * توكيد (إنّ/لقد emphasis particles are not arguments), تقديم
 * (fronted object / fronted خبر canonicalize to the same core),
 * حذف (ellipsis), استفهام (a question asserts no fact), طباق،
 * جناس (same root, different wazn), التفات (person shift), إيجاز.
 * The rhetoric vector is a dimension beside material/time/place:
 * paraphrases that differ only rhetorically must keep the same core
 * key (predicate/args/polarity) while the vector changes.
 * Invariants: root/tier/verified:false never promoted by rhetoric.
 */
export interface RhetoricVector {
  tashbih: boolean; qasr: boolean; tawkeed: boolean; taqdim: boolean;
  hadhf: boolean; istifham: boolean; tibaq: boolean; jinas: boolean;
  iltifat: boolean; fasaha: number; ijaz: number;
  istiaara: boolean; kinaya: boolean; saj: boolean; majaz: boolean;
  tawriya: boolean; husnTalil: boolean; gharaba: number;
}
const strip = (s: string) => s.replace(/[\u064b-\u0652\u0640]/g, '');
const toks = (s: string) => strip(s).replace(/[.,;:!?؟،؛()«»"]/g, ' ').split(/\s+/).filter(Boolean);
const key = (s: string) => strip(s).replace(/\s+/g, '_');
const PARTICLE_ARG = /^(مثل|كأن|كان|إنما|إن|أن|إلا|هل|لقد|قد)_/;
const SIMILE_PRED = /^(مثل|يشبه|تشبه|شبيه|شبيهة|كأن|كأنما)$/;
const QASR = /(^|\s)(ما|لا|ليس|ليست)\s[^.؟]*\sإلا\s/;
const INTERROGATIVE = /؟\s*$|(^|\s)(هل|أ)\s/;

export function rhetoricVector(claim: string): RhetoricVector {
  const t = toks(claim);
  const roots = t.filter((w) => /^[\u0621-\u064a]{3,}$/.test(w)).map((w) => rootOf(w.replace(/^ال/, '')));
  const persons = new Set(t.filter((w) => /^(أنا|نحن|أنت|أنتم|هو|هي|هم|هن)$/.test(w)).map((w) => /^(أنا|نحن)$/.test(w) ? '1' : /^أنت/.test(w) ? '2' : '3'));
  return {
    tashbih: t.some((w) => /^(مثل|كأن|كأنما|يشبه|تشبه|شبيه|شبيهة)$/.test(w) || /^(و|ف)?كأن(ها|ه|هما|هم|هن)$/.test(w) || /^كال[\u0621-\u064a]{2,}$/.test(w)),
    qasr: QASR.test(claim) || t.includes('إنما'),
    tawkeed: t.some((w) => /^(إن|إنما|لقد|قد|نفس|عين|كل|أجمع|جميع)$/.test(w)) || /[\u0621-\u064a]نّ/.test(claim),
    taqdim: /^(إياك|إياه|إياها|إياكم)\s/.test(claim.trim()) || /^(في|على|عند|لدى)\s+ال[\u0621-\u064a]+\s+[\u0621-\u064a]/.test(claim.trim()),
    hadhf: /^[يتنأ][\u0621-\u064a]{2,}\s/.test(claim.trim()) || /(^|\s)أما\s/.test(claim),
    istifham: INTERROGATIVE.test(claim),
    tibaq: tibaqPairs(claim).length > 0 || t.some((w) => /^(عكس|ضد|بينما|أما)$/.test(w)),
    jinas: jinasPairs(claim).length > 0,
    iltifat: iltifatShift(claim) !== null || persons.size > 1,
    fasaha: fasahaOf(claim),
    ijaz: ijazItnaab(claim).ijaz,
    istiaara: hasIstiaara(claim), kinaya: hasKinaya(claim), saj: sajPairs(claim) > 0, majaz: hasMajaz(claim),
    tawriya: false, husnTalil: hasHusnTalil(claim), gharaba: gharabaOf(claim),
  };
}
/** Fasaha floor: تعقيد (long idafa glue), تنافر (adjacent same-root
 *  repetition), ضعف تأليف (particle glued into an argument). */
export function fasahaOf(surface: string): number {
  const t = toks(surface); let score = 1;
  for (const w of t) if (w.split('_').length > 4) score -= 0.25;
  for (let i = 1; i < t.length; i++) {
    const a = rootOf(t[i - 1].replace(/^ال/, ''));
    if (a && a === rootOf(t[i].replace(/^ال/, '')) && t[i - 1] !== t[i]) score -= 0.1;
  }
  if (t.some((w) => PARTICLE_ARG.test(w))) score -= 0.3;
  score -= Math.min(0.15, gharabaOf(surface) * 0.15); // FA-04 غرابة
  score -= tanafurOf(surface) * 0.5; // FA-03 تنافر الحروف
  score -= repetitionOf(surface) * 0.5; // FA-06 تكرار/تتابع إضافات
  score -= taqidManawiOf(surface) * 0.4; // FA-07 تعقيد معنوي
  if (t.some((w) => qiyasViolation(w))) score -= 0.15; // FA-05 مخالفة القياس
  return Math.max(0, Math.min(1, score));
}
export const coreKey = (a: SoilAtom) => `${a.predicate}|${a.args.join(',')}|${a.polarity}`;

const cleanArg = (s: string) => s.replace(/^(إنما|كأن|كان|إلا|هل|لقد)_/, '');
function repairAtom(a: SoilAtom): SoilAtom | null {
  const claim = a.provenance.claim;
  // استفهام: a question asserts no fact — mint nothing from it.
  if (/[\u0621-\u064a]/.test(claim) && INTERROGATIVE.test(claim.trim())) return null;
  let { predicate, args, polarity, root } = a;
  args = args.map(cleanArg);
  // تشبيه: simile is property-sharing, never is_a / literal identity.
  if (SIMILE_PRED.test(predicate) || /^كال[\u0621-\u064a]{2,}$/.test(predicate)) {
    const obj = SIMILE_PRED.test(predicate) ? args[1] : predicate.replace(/^كال/, 'ال');
    if (!args[0] || !obj) return null;
    return { ...a, predicate: 'simile', root: 'ش-ب-ه', args: [args[0], obj], polarity: 'POSITIVE' };
  }
  // كأنّ X Y: figurative predication, subject was glued to the particle.
  const ct = toks(claim);
  if (/^(كأن|كأنما)$/.test(ct[0] ?? '') && ct[1] && ct[2]) {
    return { ...a, predicate: 'simile', root: 'ش-ب-ه', args: [ct[1], ct[2]], polarity: 'POSITIVE' };
  }
  // قصر ما/لا ... إلا: restriction, the excepted term is affirmed.
  if (QASR.test(claim) && polarity === 'NEGATIVE') polarity = 'POSITIVE';
  predicate = predicate.replace(/^(لقد|قد)_/, '');
  if (/^(إياك|إياه|إياها|إياكم)$/.test(predicate) || PARTICLE_ARG.test(predicate) || args.some((x) => PARTICLE_ARG.test(x) || /_كال[\u0621-\u064a]/.test(x))) return null;
  if (fasahaOf(args.join(' ')) < 0.4) return null;
  return { ...a, predicate, args, polarity, root };
}

/** Minting operators for rhetorical sentences the skeleton leaves ∅:
 *  قصر verb frame, تقديم الخبر (PP-fronted nominal), تقديم المفعول. */
function mintRhetorical(text: string, atoms: SoilAtom[]): SoilAtom[] {
  const covered = new Set(atoms.map((a) => a.provenance.claim.trim()));
  const out: SoilAtom[] = [];
  const tier = atoms[0]?.provenance.tier ?? 'WEB_PROSE';
  const source = atoms[0]?.provenance.source ?? 'balagha';
  let n = 0;
  const mk = (predicate: string, args: string[], claim: string, root: string): SoilAtom => ({
    id: `balagha-${n++}-${predicate}-${args.join('-')}`, root, wazn: 'FORM_I_ACTION',
    predicate, args, polarity: 'POSITIVE', provenance: { tier, source, claim }, verified: false,
  });
  for (const raw of text.split(/(?<=[.!?؟])\s+/)) {
    const s = raw.replace(/[.!?؟]+$/, '').trim();
    if (!s || covered.has(s) || INTERROGATIVE.test(s)) continue;
    if (/(^|\s)(مثل|كأن|كأنما|يشبه|تشبه)\s/.test(s) || /(^|\s)كال[\u0621-\u064a]/.test(s)) continue; // simile handled in repair, not PP mint
    const t = toks(s);
    // قصر: ما/لا VERB NP إلا NP  ->  VERB(excepted, object), affirmed
    const qi = t.indexOf('إلا');
    if (qi > 2 && /^(ما|لا|ليس|ليست)$/.test(t[0]) && /^[يتنأ]?[\u0621-\u064a]{3,}$/.test(t[1])) {
      const obj = key(t.slice(2, qi).join(' ')); const subj = key(t.slice(qi + 1, qi + 3).join(' '));
      if (subj) { out.push(mk(t[1], obj ? [subj, obj] : [subj], s, rootOf(t[1].replace(/^[يتنأ]/, '')) || t[1])); continue; }
    }
    // تقديم المفعول: إياك نعبد -> نعبد(إياك), subject محذوف
    if (/^(إياك|إياه|إياها|إياكم)$/.test(t[0]) && t[1] && /^[يتنأ][\u0621-\u064a]{2,}$/.test(t[1])) {
      out.push(mk(t[1], [t[0]], s, rootOf(t[1].replace(/^[يتنأ]/, '')) || t[1])); continue;
    }
    // تقديم الخبر / nominal PP: في الدار رجل == الرجل في الدار -> في(entity, place)
    if (t.length >= 3 && t.length <= 5 && !t.some((w) => /^[يتنأ][\u0621-\u064a]{3,}$/.test(w) && !/^ال/.test(w))) {
      if (/^(في|على|عند|لدى)$/.test(t[0]) && /^ال/.test(t[1]) && t[2]) {
        out.push(mk(t[0], [key(t.slice(2, 4).join(' ')), key(t[1])], s, 'ك-و-ن')); continue;
      }
      const pi = t.findIndex((w, i) => i >= 1 && /^(في|على|عند|لدى)$/.test(w));
      if (pi >= 1 && t[pi + 1] && /^ال/.test(t[pi + 1])) {
        out.push(mk(t[pi], [key(t.slice(0, pi).join(' ')), key(t[pi + 1])], s, 'ك-و-ن')); continue;
      }
    }
  }
  return out;
}

export function applyBalagha(atoms: SoilAtom[], text = ''): SoilAtom[] {
  const repaired = atoms.map(repairAtom).filter((a): a is SoilAtom => !!a);
  return text ? [...repaired, ...mintRhetorical(text, repaired)] : repaired;
}
