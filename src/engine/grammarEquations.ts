import type { SoilAtom } from './soilIr';
import { extractRootFromBareStem } from './unzipper';
import { DEFAULT_LEXICON } from './lexicon';
const rootOf = (w: string) => { try { return extractRootFromBareStem(w.replace(/^ال/, ''), DEFAULT_LEXICON); } catch { return ''; } };

/**
 * Grammar equations layer (nahw as code), filling the highest-
 * frequency missing/partial rules of coverageMatrix.ts:
 *  NA-11 الشرط   إن/إذا/من/مهما/كلما/لولا/لو -> implies(cond, result)
 *  NA-12 الاستثناء إلا/عدا/خلا/حاشا/غير/سوى -> except(main, excepted)
 *  NA-13 الحال   V NP Adj-ا -> hal(subject, adj), main verb restored
 *  NA-15 المفعول المطلق cognate masdar-ا -> manner(main, masdar)
 *  NA-16 المفعول لأجله masdar-ا لNP -> purpose(main, masdar)
 *  NA-18 الظرف   عند NP V / عندها V -> when(NP|topic, verb-core)
 *  NA-19 لا النافية للجنس لا NP PP -> NEGATIVE existence/PP
 *  NA-20 التعجب  ما أفعل NP -> elative property
 *  NA-21 المدح/الذم نعم/بئس NP NP -> praise/blame
 *  NA-22 الشروع/المقاربة أخذ/بدأ/كاد/عسى NP V -> aspect + inner verb
 *  NA-23 ظن وأخواتها ظن NP NP-ا -> belief(is_a(NP, NP2))
 *  NA-24 البدل/التوكيد نفسه/نصفه apposition, never predicate
 *  NA-25 النداء  يا NP addressee stripped from arguments
 * Equations over closed classes + morphology only, no verb lists
 * beyond the closed grammatical classes themselves (kana/zanna/
 * shuru' sisters are finite closed classes by definition).
 * Invariants: root/tier/verified:false never promoted; a question
 * mints nothing; ضرب موسى عيسى (indeclinable tie) mints no role pair.
 */
const strip = (s: string) => s.replace(/[\u064b-\u0652\u0640]/g, '');
const toks = (s: string) => strip(s).replace(/[.,;:!?؟،؛()«»"]/g, ' ').split(/\s+/).filter(Boolean);
const key = (ts: string[]) => ts.join('_');
const DEF = (w: string) => /^ال[\u0621-\u064a]{2,}$/.test(w);
const VERB = (w: string) => /^س?[يتنأ][\u0621-\u064a]{2,}$/.test(w) && !DEF(w);
const KANA = /^(كان|كانت|أصبح|أصبحت|صار|صارت|ظل|ظلت|بات|أمسى|أضحى|ليس|ليست|مازال|يزال|تزال|يكون|تكون)$/;
const PAST = (w: string) => /^[\u0621-\u064a]{3,}(ت|نا|وا)?$/.test(w) && !DEF(w) && !/^(في|على|من|إلى|عن|عند|بعد|قبل|بين|لدى|مع|حتى|إذا|إن|ما|لا|لم|لن|يا|إلا|غير|سوى|عدا|خلا|حاشا|نعم|بئس|لولا|لو|كلما|مهما|حيثما|أينما|متى|لكن|بل)$/.test(w);
const ACC_ADJ = (w: string) => /^[\u0621-\u064a]{3,}ا$/.test(w) && !DEF(w) && !/(ها|نا|ما)$/.test(w);
const GARBAGE_PRED = /^(إلا|حيثما|أينما|مهما|نفسه|نفسها|عينه|عينها|كله|كلها|نصفه|نصفها|يا|عدا|خلا|حاشا|غير|سوى|لولا|لو|نعم|بئس)$/;

let n = 0;
function mint(atoms: SoilAtom[], predicate: string, args: string[], claim: string, root: string, polarity: SoilAtom['polarity'] = 'POSITIVE'): SoilAtom {
  const tier = atoms[0]?.provenance.tier ?? 'WEB_PROSE';
  const source = atoms[0]?.provenance.source ?? 'grammarEquations';
  return { id: `nahw-${n++}-${predicate}-${args.join('-')}`, root: root || rootOf(predicate), wazn: 'FORM_I_ACTION',
    predicate, args, polarity, provenance: { tier, source, claim }, verified: false };
}
/** Clause core: verb_subject or definite NP, bounded. */
function core(ts: string[]): string {
  const t = ts.filter((w) => !/^(ف|و)?(إن|أن)$/.test(w));
  if (!t.length) return '';
  if (VERB(t[0]) || PAST(t[0])) {
    const subj = t[1] && (DEF(t[1]) || /^[ء-ي]{3,}$/.test(t[1])) && !VERB(t[1]) ? t[1] : '';
    return subj ? `${t[0]}_${subj}` : t[0];
  }
  if (DEF(t[0])) return key(t.slice(0, t[1] && DEF(t[1]) ? 2 : 1));
  return key(t.slice(0, 2));
}

function mintEquations(text: string, atoms: SoilAtom[]): SoilAtom[] {
  const out: SoilAtom[] = [];
  const topic = atoms.find((a) => a.predicate === 'is_a')?.args[0] ?? atoms[0]?.args[0] ?? '';
  for (const raw of text.split(/(?<=[.!?؟])\s+/)) {
    const s = raw.replace(/[.!?؟]+$/, '').trim();
    if (!s || /؟\s*$/.test(raw)) continue; // question asserts no fact
    const t = toks(s);
    if (t.length < 2) continue;
    // NA-11 الشرط: إن/إذا/من/ما/مهما/متى/أينما/حيثما COND RESULT
    if (/^(إن|إذا|من|مهما|متى|أينما|حيثما)$/.test(t[0]) && t.length >= 3 && !(t[0] === 'إن' && DEF(t[1]))) {
      // result = last verb clause; cond = between particle and result verb
      let ri = -1;
      for (let i = t.length - 1; i >= 2; i--) if (VERB(t[i]) || /^ف[يتنأ][ء-ي]{2,}$/.test(t[i])) { ri = i; break; }
      if (ri >= 2 && t.slice(1, ri).some((w) => VERB(w) || PAST(w))) {
        const cond = core(t.slice(1, ri)); const res = core(t.slice(ri).map((w, i) => i === 0 ? w.replace(/^ف/, '') : w));
        if (cond && res && cond !== res) { out.push(mint(atoms, 'implies', [cond, res], s, 'ش-ر-ط')); continue; }
      }
    }
    // NA-11 لولا X لY: implies(not X, Y)
    if (t[0] === 'لولا' && t.length >= 3) {
      const li = t.findIndex((w, i) => i >= 2 && /^ل[ء-ي]{3,}$/.test(w));
      if (li >= 2) { out.push(mint(atoms, 'implies', [`لا_${key(t.slice(1, li))}`, core(t.slice(li).map((w, i) => i === 0 ? w.slice(1) : w))], s, 'ش-ر-ط')); continue; }
    }
    // NA-18 الظرف عند NP V / عندها V
    if (/^(عند|وعند|فعند)$/.test(t[0]) && t.length >= 3) {
      const vi = t.findIndex((w, i) => i >= 2 && VERB(w));
      if (vi >= 2) { out.push(mint(atoms, 'when', [key(t.slice(1, vi)), core(t.slice(vi))], s, 'ز-م-ن')); continue; }
    }
    if (/^(عندها|عنده|حينها|حينئذ)$/.test(t[0]) && t[1] && VERB(t[1])) {
      out.push(mint(atoms, 'when', [topic || t[0], core(t.slice(1))], s, 'ز-م-ن')); continue;
    }
    // NA-19 لا النافية للجنس: لا NP-indef PP
    if (t[0] === 'لا' && t[1] && !DEF(t[1]) && !VERB(t[1]) && /^(في|على|عند|لدى|بين)$/.test(t[2] ?? '') && t[3]) {
      out.push(mint(atoms, t[2], [t[1], key(t.slice(3, 5))], s, 'ك-و-ن', 'NEGATIVE')); continue;
    }
    // NA-20 التعجب ما أفعل NP
    if (t[0] === 'ما' && /^أ[ء-ي]{3}$/.test(t[1] ?? '') && t[2]) {
      out.push(mint(atoms, t[1], [key(t.slice(2, 4))], s, rootOf(t[1].slice(1)))); continue;
    }
    // NA-21 المدح/الذم نعم/بئس NP NP
    if (/^(نعم|بئس)$/.test(t[0]) && t[1] && t[2]) {
      out.push(mint(atoms, t[0] === 'نعم' ? 'praise' : 'blame', [key(t.slice(2, 4)), t[1]], s, t[0] === 'نعم' ? 'ن-ع-م' : 'ب-أ-س')); continue;
    }
    // NA-22 الشروع/المقاربة: أخذ/بدأ/شرع/كاد/عسى/أوشك NP V...
    if (/^(أخذ|بدأ|بدأت|شرع|كاد|كادت|عسى|أوشك|طفق|جعل)$/.test(t[0]) && t.length >= 3) {
      const vi = t.findIndex((w, i) => i >= 1 && VERB(w));
      if (vi >= 1) {
        const subj = vi > 1 ? key(t.slice(1, vi)) : topic;
        out.push(mint(atoms, 'aspect', [subj || core(t.slice(vi)), t[0]], s, rootOf(t[0])));
        if (subj) out.push(mint(atoms, t[vi], [subj, ...(t[vi + 1] && DEF(t[vi + 1]) ? [t[vi + 1]] : [])], s, rootOf(t[vi].replace(/^[يتنأ]/, ''))));
        continue;
      }
      if (t[0] === 'عسى' && t[1] && t[2]) { // عسى الفرج قريب: hoped property
        out.push(mint(atoms, 'hope', [t[1], t[2]], s, 'ع-س-ي')); continue;
      }
    }
    // NA-23 ظن وأخواتها: ظن(ت) NP NP-ا -> belief(is_a NP NP2)
    if (/^(ظن|ظننت|حسب|حسبت|علمت|وجدت|رأيت|خلت|زعمت)$/.test(t[0]) && t[1] && t[2] && ACC_ADJ(t[2])) {
      out.push(mint(atoms, 'belief', [t[1], t[2].replace(/ا$/, '')], s, rootOf(t[0].replace(/ت$/, '')))); continue;
    }
    // NA-24 البدل/التوكيد: V NP نفسه/نصفه -> V(NP), apposition not predicate
    if ((VERB(t[0]) || PAST(t[0])) && t.length === 3 && /^(نفسه|نفسها|عينه|عينها|كله|كلها|نصفه|نصفها|جميعه|جميعها)$/.test(t[2])) {
      out.push(mint(atoms, t[0], [t[1]], s, rootOf(t[0].replace(/^[يتنأ]/, '')))); continue;
    }
    // NA-25 النداء: يا NP V -> V(NP) addressee is subject, not glued arg
    if (t[0] === 'يا' && t.length >= 3) {
      const vi = t.findIndex((w, i) => i >= 2 && (VERB(w) || PAST(w)));
      if (vi >= 2) { out.push(mint(atoms, t[vi], [key(t.slice(1, vi))], s, rootOf(t[vi]))); continue; }
    }
    // NA-12 الاستثناء: main إلا/عدا/خلا/حاشا/غير/سوى excepted
    const ei = t.findIndex((w, i) => i >= 2 && /^(إلا|عدا|خلا|حاشا|غير|سوى)$/.test(w));
    if (ei >= 2 && t[ei + 1] && !/^(ما|لا|ليس|ليست)$/.test(t[0])) {
      const main = core(t.slice(0, ei));
      if (main) { out.push(mint(atoms, 'except', [main, key(t.slice(ei + 1, ei + 3))], s, 'ث-ن-ي')); continue; }
    }
    // NA-15/16/13 verb-final accusative: V NP X-ا
    if ((VERB(t[0]) || PAST(t[0])) && !KANA.test(t[0]) && t.length >= 3) {
      const last = t[t.length - 1]; const prev = t[t.length - 2];
      const subj = t[1] && DEF(t[1]) ? t[1] : '';
      // maf'ul li-ajlihi: masdar-ا لNP
      const pi = t.findIndex((w, i) => i >= 1 && ACC_ADJ(w) && /^ل[ء-ي]{2,}$/.test(t[i + 1] ?? ''));
      if (pi >= 1) { out.push(mint(atoms, 'purpose', [core(t.slice(0, pi)), t[pi].replace(/ا$/, '')], s, rootOf(t[pi]))); continue; }
      if (ACC_ADJ(last) && subj) {
        const verbRoot = rootOf(t[0].replace(/^[يتنأ]/, '').replace(/(ت|نا)$/, ''));
        const accRoot = rootOf(last.replace(/ا$/, ''));
        if (verbRoot && verbRoot === accRoot) { // cognate masdar = manner
          out.push(mint(atoms, 'manner', [`${t[0]}_${subj}`, last.replace(/ا$/, '')], s, verbRoot)); continue;
        }
        if (t.length === 3) { // hal: circumstance of subject
          out.push(mint(atoms, t[0], [subj], s, verbRoot));
          out.push(mint(atoms, 'hal', [subj, last.replace(/ا$/, '')], s, accRoot)); continue;
        }
      }
      if (ACC_ADJ(prev) && t.length === 4 && subj && rootOf(t[0].replace(/(ت|نا)$/, '')) === rootOf(prev.replace(/ا$/, ''))) {
        out.push(mint(atoms, 'manner', [`${t[0]}_${subj}`, `${prev.replace(/ا$/, '')}_${last}`], s, rootOf(prev))); continue;
      }
    }
    // SVO hal: NP V Adj-ا (الجيش عاد منتصرا) / cognate
    if (DEF(t[0]) && t.length === 3 && (VERB(t[1]) || PAST(t[1])) && !KANA.test(t[1]) && ACC_ADJ(t[2])) {
      out.push(mint(atoms, t[1], [t[0]], s, rootOf(t[1].replace(/^[يتنأ]/, ''))));
      out.push(mint(atoms, 'hal', [t[0], t[2].replace(/ا$/, '')], s, rootOf(t[2]))); continue;
    }
  }
  return out;
}

function repair(atoms: SoilAtom[]): SoilAtom[] {
  const out: SoilAtom[] = [];
  for (const a of atoms) {
    if (GARBAGE_PRED.test(a.predicate)) continue; // particle/apposition never predicate
    // NA-25 nida: يا NP glued into arg -> strip addressee
    const args = a.args.map((x) => x.replace(/^يا_[^_]+(_[^_]+)?$/, '').replace(/_يا_[^_]+$/, '')).filter(Boolean);
    if (!args.length) continue;
    // NA-24 badal/tawkeed suffix glued: الطالب_نفسه -> الطالب
    const cleanArgs = args.map((x) => x.replace(/_(نفسه|نفسها|عينه|عينها|كله|كلها|نصفه|نصفها|جميعه|جميعها)$/, ''));
    out.push(cleanArgs.join() === a.args.join() ? a : { ...a, args: cleanArgs });
  }
  return out;
}

export function applyGrammarEquations(atoms: SoilAtom[], text = ''): SoilAtom[] {
  const repaired = repair(atoms);
  if (!text || !/[\u0621-\u064a]/.test(text)) return repaired;
  const minted = mintEquations(text, repaired);
  if (!minted.length) return repaired;
  // Minted equation for a claim supersedes garbage-shaped atoms of
  // that same claim (reversed hal/mutlaq/zanna shapes).
  const normClaim = (c: string) => c.trim().replace(/[.!?؟]+$/, '');
  const mintedClaims = new Set(minted.map((m) => normClaim(m.provenance.claim)));
  const kept = repaired.filter((a) => {
    if (!mintedClaims.has(normClaim(a.provenance.claim))) return true;
    const predRoot = rootOf(a.predicate.replace(/ا$/, ''));
    const mintedArgs = minted.filter((m) => normClaim(m.provenance.claim) === normClaim(a.provenance.claim)).flatMap((m) => m.args);
    const garbageShape = ACC_ADJ(a.predicate) || /^ل[ء-ي]{3,}$/.test(a.predicate) && mintedArgs.some((x) => x.startsWith(a.predicate.slice(1)))
      || /^(كاد|كادت|عسى|أخذ|بدأ|بدأت|شرع|نعم|بئس|لولا|حيثما|أينما|مهما)$/.test(a.predicate)
      || mintedArgs.includes(a.predicate) || mintedArgs.some((x) => x.split('_').includes(a.predicate))
      || a.args.some((x) => /^(كاد|كادت|عسى|أخذ|بدأ|بدأت|شرع|لولا|يا|عدا|خلا|حاشا|غير|سوى)_/.test(x) || /_(عدا|خلا|غير|سوى|إلا)_/.test(x) || ACC_ADJ(x));
    return !garbageShape;
  });
  return [...kept, ...minted];
}
