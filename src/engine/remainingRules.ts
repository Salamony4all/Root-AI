import type { SoilAtom } from './soilIr';
import { extractRootFromBareStem } from './unzipper';
import { DEFAULT_LEXICON } from './lexicon';
import { semTypeOf, isAnimateVerb } from './ontology';

/**
 * Remaining coverage-matrix equations (Arabic as code), the last
 * missing rules of coverageMatrix.ts:
 *  AL-10 الوصل والقطع  hamzat wasl elision vs qata' retention
 *  SA-13 التصغير       diminutive فعيل/فعيعيل generation + inverse
 *  SA-14 المرة/الهيئة  فعلة one-instance / manner, unvoweled ambiguity
 *  NA-17 المفعول معه   و المعية accompaniment, not coordination/object
 *  NA-29 الإغراء/التحذير urge/warn frames mint no fact
 *  NA-30 الاختصاص      pronoun + definite class + verbal predicate
 *  BA-13 التورية       double sense from SOIL senses, intended unresolved
 *  BA-14 حسن التعليل   poetic causation, figurative never literal cause
 *  FA-04 الغرابة       rarity vs soil/seed frequency, fasaha penalty
 * Closed classes + morphology + soil-supplied senses only; no
 * hardcoded sense/trait maps. Invariants: root/tier/verified:false
 * never promoted; question mints nothing; ضرب موسى عيسى no role pair.
 */
const strip = (s: string) => s.replace(/[ً-ْٰـ]/g, '');
const toks = (s: string) => strip(s).replace(/[.,;:!?؟،؛()«»"]/g, ' ').split(/\s+/).filter(Boolean);
const key = (ts: string[]) => ts.join('_');
const DEF = (w: string) => /^ال[ء-ي]{2,}$/.test(w);
const VERB = (w: string) => /^س?[يتنأ][ء-ي]{2,}$/.test(w) && !DEF(w);
const SEED = new Set(DEFAULT_LEXICON.roots.map((r) => r.root));
const rootOf = (w: string) => { try { const r = extractRootFromBareStem(w.replace(/^ال/, ''), DEFAULT_LEXICON); return r && !r.includes('NON') ? r : ''; } catch { return ''; } };

// ---------- AL-10 hamzat wasl / qata' ----------
const WASL_NOUNS = /^(ابن|ابنة|اسم|امرؤ|امرأة|اثنان|اثنتان|اثنين|اثنتين|ايمن|الله)$/;
export function waslClass(word: string): 'wasl' | 'qata' | null {
  const w = strip(word);
  if (/^أ|^إ|^آ/.test(w)) return 'qata'; // written hamza is retained
  if (!/^ا/.test(w)) return null;
  if (DEF(w) || WASL_NOUNS.test(w)) return 'wasl';
  // Form VII انفعل / VIII افتعل / X استفعل past, masdar, imperative
  if (/^ان[ء-ي]{3,}$/.test(w) || /^است[ء-ي]{3,}$/.test(w) || /^ا[ء-ي]ت[ء-ي]{2,}$/.test(w)) return 'wasl';
  // Form I imperative اكتب/اجلس: alif + 3 consonants, no hamza seat
  if (/^ا[ء-ي]{3}$/.test(w) && !/^(أنا|أنت)$/.test(w)) return 'wasl';
  return null;
}
/** Connected speech: wasl alif elides after a vowel-final word. */
export function elideWasl(prev: string, word: string): string {
  if (waslClass(word) !== 'wasl' || !prev.trim()) return word; // utterance-initial retains
  return word.replace(/^ا/, ''); // connected speech elides (قال الكتاب -> قال لكتاب)
}

// ---------- SA-13 tasghir (diminutive) ----------
export function tasghirOf(root: string, feminine = false): string {
  const c = root.split('-');
  if (c.length === 3) return `${c[0]}${c[1]}ي${c[2]}${feminine ? 'ة' : ''}`; // كتاب->كتيب, شجرة->شجيرة
  if (c.length === 4) return `${c[0]}${c[1]}ي${c[2]}${c[3]}${feminine ? 'ة' : ''}`; // درهم->دريهم
  return '';
}
export interface TasghirAnalysis { root: string; ambiguousWith: string }
export function analyzeTasghir(word: string): TasghirAnalysis[] {
  const w = strip(word).replace(/^ال/, '');
  const fem = /ة$/.test(w); const b = fem ? w.slice(0, -1) : w;
  const out: TasghirAnalysis[] = [];
  // فعيل surface is shared with فعيل adjective (كريم): ambiguity named
  if (/^[ء-ي][ء-ي]ي[ء-ي]$/.test(b)) out.push({ root: `${b[0]}-${b[1]}-${b[3]}`, ambiguousWith: 'faʿīl adjective' });
  if (/^[ء-ي][ء-ي]ي[ء-ي][ء-ي]$/.test(b)) out.push({ root: `${b[0]}-${b[1]}-${b[3]}-${b[4]}`, ambiguousWith: 'faʿīl adjective' });
  return out;
}

// ---------- SA-14 marra / hay'a ----------
export function marraOf(root: string): string { const c = root.split('-'); return c.length === 3 ? `${c.join('')}ة` : ''; } // ضرب->ضربة
export function hayaOf(root: string): string { return marraOf(root); } // جلس->جلسة, kasra unvoweled = same surface
export function analyzeMarraHaya(word: string): { root: string; kinds: string[] }[] {
  const w = strip(word).replace(/^ال/, '');
  if (/^[ء-ي]{3}ة$/.test(w)) return [{ root: `${w[0]}-${w[1]}-${w[2]}`, kinds: ['marra', "hay'a"] }]; // ambiguity returned
  if (/^(ان|است|ا[ء-ي]ت)[ء-ي]{3,}ة$/.test(w)) { const r = rootOf(w.slice(0, -1)); if (r) return [{ root: r, kinds: ['marra'] }]; } // انطلاقة
  return [];
}

// ---------- BA-13 tawriya (soil senses) ----------
export interface SoilSense { near: string; far: string; farCollocates: string[] }
export function tawriyaOf(claim: string, senses: Record<string, SoilSense> = {}):
  { word: string; near: string; far: string; intended: 'unresolved' } | null {
  const t = toks(claim);
  for (const w of t) {
    const s = senses[w] ?? senses[w.replace(/^ال/, '')];
    if (s && s.farCollocates.some((c) => t.includes(c))) return { word: w, near: s.near, far: s.far, intended: 'unresolved' };
  }
  return null;
}

// ---------- BA-14 husn al-ta'lil ----------
const CAUSAL = /^(لأن|لأنه|لأنها|بسبب|لكي|حتى|كي)$/;
const TRAIT_HAL = /^(خجلا|فرحا|حزنا|شوقا|حياء|كرما|جودا)$/;
export function husnTalilOf(claim: string): { subject: string; cause: string } | null {
  const t = toks(claim);
  const causalAt = t.findIndex((w) => CAUSAL.test(w) || TRAIT_HAL.test(w));
  if (causalAt < 0) return null;
  // animate-intention verb predicated of a non-animate subject + cause
  for (let i = 0; i + 1 < t.length; i++) {
    if (isAnimateVerb(t[i]) && DEF(t[i + 1])) {
      const ty = semTypeOf(t[i + 1]);
      if (ty !== 'ANIMATE' && ty !== 'AGENT' && ty !== 'UNKNOWN')
        return { subject: t[i + 1], cause: key(t.slice(causalAt, causalAt + 3)) };
    }
    if (DEF(t[i]) && isAnimateVerb(t[i + 1] ?? '')) {
      const ty = semTypeOf(t[i]);
      if (ty !== 'ANIMATE' && ty !== 'AGENT' && ty !== 'UNKNOWN')
        return { subject: t[i], cause: key(t.slice(causalAt, causalAt + 3)) };
    }
  }
  return null;
}
export const hasHusnTalil = (claim: string) => husnTalilOf(claim) !== null;

// ---------- FA-04 gharaba ----------
/** Rarity score 0..1 over content words: soil frequency when given,
 *  else seed-lexicon attestation of the extracted root. */
export function gharabaOf(claim: string, soilFreq?: Map<string, number>): number {
  const t = toks(claim).filter((w) => /^[ء-ي]{3,}$/.test(w) && !/^(في|على|من|إلى|عن|عند|بين|لدى|مع|حتى|إذا|إن|أن|ما|لا|لم|لن|هو|هي|كان|يكون)$/.test(w));
  if (!t.length) return 0;
  let rare = 0;
  for (const w of t) {
    if (soilFreq) { if ((soilFreq.get(w) ?? soilFreq.get(w.replace(/^ال/, '')) ?? 0) < 3) rare++; }
    else { const r = rootOf(w); if (!r) rare++; } // seed lexicon too small to judge rarity; soil freq is the instrument
  }
  return rare / t.length;
}

// ---------- document layer: NA-17/29/30, SA-14, BA-14 ----------
let n = 0;
function mint(atoms: SoilAtom[], predicate: string, args: string[], claim: string, root: string, polarity: SoilAtom['polarity'] = 'POSITIVE'): SoilAtom {
  return { id: `remaining-${n++}-${predicate}-${args.join('-')}`, root, wazn: 'FORM_I_ACTION', predicate, args,
    polarity, provenance: { tier: atoms[0]?.provenance.tier ?? 'WEB_PROSE', source: atoms[0]?.provenance.source ?? 'remainingRules', claim }, verified: false };
}

export function applyRemainingRules(atoms: SoilAtom[], text = '', senses: Record<string, SoilSense> = {}): SoilAtom[] {
  if (!text || !/[ء-ي]/.test(text)) return atoms;
  const minted: SoilAtom[] = []; const supersede = new Set<string>();
  for (const raw of text.split(/(?<=[.!?؟])\s+/)) {
    const s = raw.replace(/[.!?؟]+$/, '').trim();
    if (!s || /؟\s*$/.test(raw)) continue; // question asserts no fact
    const t = toks(s); if (t.length < 2) continue;
    // NA-29 tahdhir: إياك والكذب / إياك أن تفعل -> warn, no fact
    if (/^(إياك|إياكم|إياكن)$/.test(t[0]) && t[1]) {
      const target = /^و[ء-ي]{2,}$/.test(t[1]) ? t[1].slice(1) : t[1] === 'أن' && t[2] ? key(t.slice(2, 4)) : '';
      if (target) { minted.push(mint(atoms, 'warn', [t[0], target], s, 'ح-ذ-ر')); supersede.add(s); continue; }
    }
    // NA-29 ighra: repeated noun الصدق الصدق / أخاك أخاك -> urge, no fact
    if (t.length <= 4 && t[0] === t[1] && /^[ء-ي]{3,}$/.test(t[0]) && !VERB(t[0])) {
      minted.push(mint(atoms, 'urge', [t[0].replace(/^ال/, '')], s, 'غ-ر-و')); supersede.add(s); continue;
    }
    // NA-30 ikhtisas: نحن العرب نكرم الضيف (pronoun + definite class + verbal predicate)
    if (/^(نحن|أنا|إياك)$/.test(t[0]) && t[1] && (DEF(t[1]) || /^(معشر|أهل|بني)$/.test(t[1]))) {
      const clsEnd = /^(معشر|أهل|بني)$/.test(t[1]) && t[2] ? 3 : 2;
      const negAt = /^(لا|لم|لن|ما)$/.test(t[clsEnd] ?? '') ? clsEnd : -1;
      const verb = t[negAt >= 0 ? clsEnd + 1 : clsEnd];
      if (verb && VERB(verb)) {
        minted.push(mint(atoms, 'specify', [t[0], key(t.slice(1, clsEnd))], s, 'خ-ص-ص'));
        const obj = t.slice(clsEnd + (negAt >= 0 ? 2 : 1)).find((w) => DEF(w));
        minted.push(mint(atoms, verb, [t[0], ...(obj ? [obj] : [])], s, rootOf(verb.replace(/^[يتنأ]/, '')) || verb, negAt >= 0 ? 'NEGATIVE' : 'POSITIVE'));
        supersede.add(s); continue;
      }
    }
    // NA-17 ma'ahu: verb clause + وNP-ا accompaniment (سرت والنيلا).
    // Accusative alif + definite noun distinguishes معية from عطف
    // (جاء زيد وعمرو mints nothing here).
    const mi = t.findIndex((w, i) => i >= 1 && /^وال[ء-ي]{2,}ا$/.test(w));
    if (mi >= 1 && (VERB(t[0]) || (/^[ء-ي]{3,}$/.test(t[0]) && /(ت|نا)$/.test(t[0])))) {
      const core = DEF(t[1] ?? '') ? `${t[0]}_${t[1]}` : t[0];
      minted.push(mint(atoms, core.split('_')[0], [core.includes('_') ? core.split('_')[1] : /نا$/.test(t[0]) ? 'نحن' : /ت$/.test(t[0]) ? 'أنا' : t[0]], s, rootOf(t[0].replace(/(ت|نا)$/, '')) || t[0]));
      minted.push(mint(atoms, 'accompany', [core, t[mi].slice(1, -1)], s, 'ص-ح-ب'));
      supersede.add(s); continue;
    }
    // SA-14 marra: فعلة واحدة -> one instance; hay'a: فعلة NP Adj
    const ri = t.findIndex((w) => analyzeMarraHaya(w).length > 0);
    if (ri >= 0 && /^(واحدة|واحد)$/.test(t[ri + 1] ?? '')) {
      minted.push(mint(atoms, 'marra', [t[0], t[ri]], s, analyzeMarraHaya(t[ri])[0].root)); supersede.add(s); continue;
    }
    if (ri === 0 && t[1] && DEF(t[1]) && t[2] && /^[ء-ي]{3,}ة$/.test(t[2]) && !DEF(t[2])) { // جلسة الأمير حسنة: manner adj agrees ة; كثرة الغذاء بالماء / الوحدة التي تقاس are not hay'a
      minted.push(mint(atoms, "hay'a", [t[0], t[2]], s, analyzeMarraHaya(t[0])[0].root)); supersede.add(s); continue;
    }
    // BA-14 husn ta'lil supersedes generic isti'ara for the claim
    const husn = husnTalilOf(s);
    if (husn) { minted.push(mint(atoms, 'husn_talil', [husn.subject, husn.cause], s, 'ع-ل-ل')); supersede.add(s); continue; }
    // BA-13 tawriya from soil senses: both senses named, intended unresolved
    const taw = tawriyaOf(s, senses);
    if (taw) { minted.push(mint(atoms, 'tawriya', [taw.word, taw.near, taw.far], s, rootOf(taw.word) || taw.word)); supersede.add(s); continue; }
  }
  if (!minted.length) return atoms;
  const norm = (c: string) => c.trim().replace(/[.!?؟]+$/, '');
  const kept = atoms.filter((a) => {
    if (!supersede.has(norm(a.provenance.claim))) return true;
    // keep clean fact atoms of the claim; drop garbage shapes the
    // equation replaces (particle/repeated/pronoun glue, isti'ara
    // when husn_talil is the more specific figurative typing)
    if (/^(warn|urge|specify|accompany|marra|hay'a|husn_talil|tawriya)$/.test(a.predicate)) return false;
    if (minted.some((m) => norm(m.provenance.claim) === norm(a.provenance.claim) && m.predicate === 'husn_talil') && a.predicate === 'istiara') return false;
    const mine = minted.filter((m) => norm(m.provenance.claim) === norm(a.provenance.claim));
    const glue = /^(إياك|إياكم|نحن|أنا)_/.test(a.args[0] ?? '') || a.args.some((x) => /^و?ال[ء-ي]+ا$/.test(x) && x.length > 5)
      || /^(إياك|نحن)$/.test(a.predicate) || mine.some((m) => m.args.includes(a.predicate))
      || /^[ء-ي]{3,}ا$/.test(a.predicate) // accusative hal/marra glue superseded by equation
      || a.args.some((x) => mine.some((m) => m.args.some((y) => x === y || x.startsWith(`${y}_`) || y.startsWith(`${x}_`)) && /^(marra|hay'a|husn_talil|accompany)$/.test(m.predicate)));
    return !glue;
  });
  return [...kept, ...minted];
}
