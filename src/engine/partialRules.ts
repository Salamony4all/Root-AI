import type { SoilAtom } from './soilIr';
import { extractRootFromBareStem } from './unzipper';
import { DEFAULT_LEXICON } from './lexicon';
import { hasIstiaara } from './ontology';

/**
 * Coverage-matrix partials as equations (Arabic as code), the last
 * 14 partial rules of coverageMatrix.ts:
 *  NA-18 الظرف        temporal/locative clause head + nominal locative
 *  NA-26 العدد        number agreement classes + count atom
 *  AL-03 الشدة        Cّ = C+C expand/contract
 *  AL-05 الهمزة       hamza seat by vowel strength kasra>damma>fatha
 *  AL-06 الشمسية      ال + sun letter assimilation, moon retained
 *  AL-07 ة/ى          surface variant canonicalization
 *  BA-08 الطباق       antonym pairs (seed fields, soil-extendable)
 *  BA-09 الجناس       same root, different wazn/surface
 *  BA-11 الالتفات     person shift sequence
 *  BA-15 الإيجاز      brevity/expansion ratio + itnab markers
 *  FA-03 تنافر        adjacent same-root / letter-cluster penalty
 *  FA-05 مخالفة القياس weak letter retained where i'lal is due
 *  FA-06 التكرار      repetition + idafa stacking penalty
 *  FA-07 التعقيد المعنوي type-mismatch (isti'ara) obscurity score
 * Closed classes + morphology + seed antonym fields only.
 * Invariants: root/tier/verified:false never promoted; question
 * mints nothing; ضرب موسى عيسى no role pair. Rhetoric/fasaha
 * equations score/detect only — they mint no document fact, so
 * sealed atom precision is not polluted by form atoms.
 */
const strip = (s: string) => s.replace(/[ً-ْٰـ]/g, '');
const toks = (s: string) => strip(s).replace(/[.,;:!?؟،؛()«»"]/g, ' ').split(/\s+/).filter(Boolean);
const key = (ts: string[]) => ts.join('_');
const DEF = (w: string) => /^ال[ء-ي]{2,}$/.test(w);
const VERB = (w: string) => /^س?[يتنأ][ء-ي]{2,}$/.test(w) && !DEF(w);
const rootOf = (w: string) => { try { let r = extractRootFromBareStem(w.replace(/^ال/, ''), DEFAULT_LEXICON); if ((!r || r.includes('NON')) && /^و[ء-ي]{3,}$/.test(w)) r = extractRootFromBareStem(w.slice(1).replace(/^ال/, ''), DEFAULT_LEXICON); return r && !r.includes('NON') ? r : ''; } catch { return ''; } };

// ---------- AL-03 shadda ----------
export const expandShadda = (w: string) => w.replace(/([ء-ي])ّ/g, '$1$1'); // مدّ -> مدد
export const contractShadda = (w: string) => w.replace(/([ء-ي])\1/g, '$1ّ'); // مدد -> مدّ
export const hasShadda = (w: string) => /ّ/.test(w);

// ---------- AL-05 hamza seat ----------
export type Vowel = 'kasra' | 'damma' | 'fatha' | 'sukun';
const STRENGTH: Record<Vowel, number> = { kasra: 3, damma: 2, fatha: 1, sukun: 0 };
/** Seat by stronger of preceding/own vowel: kasra ئ, damma ؤ, fatha أ, else ء. */
export function hamzaSeat(prev: Vowel, own: Vowel): string {
  const win = STRENGTH[prev] >= STRENGTH[own] ? prev : own;
  return win === 'kasra' ? 'ئ' : win === 'damma' ? 'ؤ' : win === 'fatha' ? 'أ' : 'ء';
}
export const hamzaInitial = (own: Vowel) => (own === 'kasra' ? 'إ' : 'أ'); // إنّ / أكرم

// ---------- AL-06 sun / moon ----------
const SUN = new Set('تثدذرزسشصضطظلن'.split(''));
export function sunMoon(word: string): { kind: 'sun' | 'moon' | null; pronounced: string } {
  const w = strip(word);
  if (!DEF(w)) return { kind: null, pronounced: w };
  const c = w[2];
  // الشمس -> اشّمس (lam assimilates, sun letter geminates); القمر retained
  return SUN.has(c) ? { kind: 'sun', pronounced: `ا${c}ّ${w.slice(3)}` } : { kind: 'moon', pronounced: w };
}

// ---------- AL-07 ة / ى variants ----------
export function surfaceVariants(word: string): string[] {
  const w = strip(word); const out = new Set([w]);
  if (/ة$/.test(w)) out.add(`${w.slice(0, -1)}ه`); // مدرسة/مدرسه pause+colloquial
  if (/ه$/.test(w) && w.length > 3) out.add(`${w.slice(0, -1)}ة`);
  if (/ى$/.test(w)) out.add(`${w.slice(0, -1)}ي`); // على/علي, موسى/موسي
  if (/ي$/.test(w) && w.length > 3) out.add(`${w.slice(0, -1)}ى`);
  return [...out];
}
export const canonicalSurface = (w: string) => strip(w).replace(/ة$/, 'ه').replace(/ى$/, 'ي');

// ---------- BA-08 tibaq ----------
const ANTONYM_SEED: [string, string][] = [
  ['نور', 'ظلام'], ['حياة', 'موت'], ['ليل', 'نهار'], ['حق', 'باطل'], ['خير', 'شر'],
  ['كبير', 'صغير'], ['أول', 'آخر'], ['ظاهر', 'باطن'], ['قوة', 'ضعف'], ['علم', 'جهل'],
  ['حار', 'بارد'], ['قريب', 'بعيد'], ['فوق', 'تحت'], ['قبل', 'بعد'], ['داخل', 'خارج'],
];
export function tibaqPairs(claim: string, soilAntonyms: [string, string][] = []): [string, string][] {
  const t = toks(claim).map((w) => w.replace(/^وال/, 'ال').replace(/^ال/, ''));
  const out: [string, string][] = [];
  for (const [a, b] of [...ANTONYM_SEED, ...soilAntonyms])
    if (t.includes(a) && t.includes(b)) out.push([a, b]); // مقابلة: both poles present
  return out;
}

// ---------- BA-09 jinas ----------
export function jinasPairs(claim: string): { a: string; b: string; root: string }[] {
  const t = toks(claim).filter((w) => /^[ء-ي]{3,}$/.test(w));
  const out: { a: string; b: string; root: string }[] = [];
  for (let i = 0; i < t.length; i++) for (let j = i + 1; j < t.length; j++) {
    const a = t[i].replace(/^و(?=ال)/, ''), b = t[j].replace(/^و(?=ال)/, '');
    if (a === b || canonicalSurface(a) === canonicalSurface(b)) continue; // repetition, not jinas
    const ra = rootOf(a), rb = rootOf(b);
    if (ra && ra === rb) out.push({ a, b, root: ra }); // كتب/كاتب same root, diff wazn
  }
  return out;
}

// ---------- BA-11 iltifat ----------
export function iltifatShift(claim: string): { from: string; to: string } | null {
  const person = (w: string) => /^(أنا|نحن|إياي|إيانا)$/.test(w) ? '1'
    : /^(أنت|أنتم|أنتما|إياك|إياكم)$/.test(w) ? '2'
    : /^(هو|هي|هم|هن|إياه|إياها)$/.test(w) ? '3' : '';
  const seq = toks(claim).map((w) => person(w.replace(/^و(?=هو|هي|هم|أنت|أنا|نحن)/, ''))).filter(Boolean);
  for (let i = 1; i < seq.length; i++) if (seq[i] !== seq[i - 1]) return { from: seq[i - 1], to: seq[i] };
  return null;
}

// ---------- BA-15 ijaz / itnab ----------
export function ijazItnaab(claim: string, atomCount = 1): { ijaz: number; itnaab: boolean } {
  const t = toks(claim);
  const itnaab = /(أعني|بعبارة أخرى|أي أن|يعني أن)/.test(claim) || t.some((w, i) => i > 0 && w === t[i - 1]);
  return { ijaz: t.length ? Math.min(1, (atomCount * 4) / t.length) : 0, itnaab };
}

// ---------- FA-03/05/06/07 fasaha equations ----------
export function tanafurOf(claim: string): number {
  const t = toks(claim); let pen = 0;
  for (let i = 1; i < t.length; i++) {
    const a = rootOf(t[i - 1]), b = rootOf(t[i]);
    if (a && a === b && t[i - 1] !== t[i]) pen += 0.1; // adjacent same-root
    if (t[i - 1].slice(-1) === t[i][0] && /[ء-ي]/.test(t[i][0])) pen += 0.03; // letter cluster
  }
  return Math.min(0.4, pen);
}
/** Form violating sarf analogy: weak letter retained where i'lal
 *  converts it (استقوم for استقام, أقوم for أقام, استبيع). */
export function qiyasViolation(word: string): boolean {
  const w = strip(word).replace(/^ال/, '');
  return /^(است|ان|ا)[ء-ي][وي][ء-ي]$/.test(w) && !/^(استوى|انطوى)$/.test(w)
    || /^أ[ء-ي][وي][ء-ي]$/.test(w);
}
export function repetitionOf(claim: string): number {
  const t = toks(claim).filter((w) => /^[ء-ي]{3,}$/.test(w));
  if (!t.length) return 0;
  const seen = new Map<string, number>();
  for (const w of t) seen.set(w, (seen.get(w) ?? 0) + 1);
  const repeated = [...seen.values()].filter((c) => c > 1).reduce((s, c) => s + c - 1, 0);
  const idafaGlue = toks(claim).filter((w) => w.split('_').length > 3).length;
  return Math.min(0.4, (repeated / t.length) * 0.3 + idafaGlue * 0.1);
}
/** Meaning obscurity: figurative type mismatch without simile marker. */
export const taqidManawiOf = (claim: string) => (hasIstiaara(claim) ? 0.25 : 0);

// ---------- NA-26 number agreement ----------
const NUMBERS: Record<string, number> = {
  واحد: 1, واحدة: 1, اثنان: 2, اثنتان: 2, اثنين: 2, ثلاثة: 3, ثلاث: 3, أربعة: 4, أربع: 4,
  خمسة: 5, خمس: 5, ستة: 6, ست: 6, سبعة: 7, سبع: 7, ثمانية: 8, ثماني: 8, تسعة: 9, تسع: 9,
  عشرة: 10, عشر: 10, عشرون: 20, عشرين: 20, ثلاثون: 30, أربعون: 40, خمسون: 50, ستون: 60,
  سبعون: 70, ثمانون: 80, تسعون: 90, مئة: 100, مائة: 100, ألف: 1000,
};
export interface NumberPhrase { value: number; counted: string; agreement: 'gen-plural' | 'tamyiz-acc' | 'gen-singular' | 'dual' | 'agree-adj' }
export function numberPhraseAt(t: string[], i: number): (NumberPhrase & { end: number }) | null {
  // أحد عشر / اثنا عشر compound 11/12 + tamyiz
  if (/^(أحد|إحدى|اثنا|اثنتا)$/.test(t[i] ?? '') && /^(عشر|عشرة)$/.test(t[i + 1] ?? '') && t[i + 2])
    return { value: /^أحد|إحدى$/.test(t[i]) ? 11 : 12, counted: t[i + 2].replace(/ا$/, ''), agreement: 'tamyiz-acc', end: i + 3 };
  const v = NUMBERS[t[i] ?? ''];
  if (v === undefined || !t[i + 1] || !/^[ء-ي]{2,}$/.test(t[i + 1])) return null;
  const counted = t[i + 1];
  const agreement = v === 2 ? 'dual' : v <= 2 ? 'agree-adj' : v <= 10 ? 'gen-plural'
    : v < 100 ? 'tamyiz-acc' : 'gen-singular';
  return { value: v, counted: agreement === 'tamyiz-acc' ? counted.replace(/ا$/, '') : counted, agreement, end: i + 2 };
}

// ---------- document layer: NA-18 ظرف + NA-26 عدد ----------
let n = 0;
function mint(atoms: SoilAtom[], predicate: string, args: string[], claim: string, root: string,
  attr?: SoilAtom['attr']): SoilAtom {
  return { id: `partial-${n++}-${predicate}-${args.join('-')}`, root, wazn: 'FORM_I_ACTION', predicate, args,
    polarity: 'POSITIVE', provenance: { tier: atoms[0]?.provenance.tier ?? 'WEB_PROSE', source: atoms[0]?.provenance.source ?? 'partialRules', claim },
    verified: false, ...(attr ? { attr } : {}) };
}
const ZARF_TIME: Record<string, string> = { عند: 'when', قبل: 'before', بعد: 'after', حين: 'when', أثناء: 'during', خلال: 'during', لدى: 'when' };
const ZARF_PLACE = /^(فوق|تحت|أمام|خلف|بين|حول|داخل|خارج|قرب|نحو)$/;

export function applyPartialRules(atoms: SoilAtom[], text = ''): SoilAtom[] {
  if (!text || !/[ء-ي]/.test(text)) return atoms;
  const minted: SoilAtom[] = []; const supersede = new Set<string>();
  const topic = atoms.find((a) => a.args[0])?.args[0] ?? '';
  for (const raw of text.split(/(?<=[.!?؟])\s+/)) {
    const s = raw.replace(/[.!?؟]+$/, '').trim();
    if (!s || /؟\s*$/.test(raw)) continue; // question asserts no fact
    const t = toks(s); if (t.length < 2) continue;
    // NA-26 count atom: number phrase anywhere; supersede number-as-predicate glue
    for (let i = 0; i < t.length; i++) {
      const np = numberPhraseAt(t, i);
      if (!np || /^(واحد|واحدة)$/.test(t[i])) continue;
      if (!minted.some((m) => m.predicate === 'count' && m.args[0] === np.counted && m.provenance.claim === s))
        minted.push(mint(atoms, 'count', [np.counted, String(np.value)], s, rootOf(np.counted) || np.counted,
          { name: 'count', value: np.value, unit: np.counted }));
      supersede.add(s); // kept-filter drops only number glue / reversed في
      break;
    }
    // NA-18 temporal head: قبل/بعد/حين/أثناء NP main-clause
    const z0 = t[0].replace(/^[وف](?=عند|قبل|بعد|حين|أثناء|خلال)/, '');
    if (ZARF_TIME[z0] && z0 !== 'عند' && t[1] && t[2]) {
      // event NP: masdar/idafa run until main verb or كان
      let ei = 1; while (ei < t.length && ei < 3 && !VERB(t[ei]) && !/^(كان|يكون|ظهرت|ظهر)$/.test(t[ei])) ei++;
      const event = key(t.slice(1, ei));
      const main = t.slice(ei);
      if (event && main.length >= 1) {
        minted.push(mint(atoms, ZARF_TIME[z0], [event, key(main.slice(0, 2))], s, 'ز-م-ن'));
        // main verbal atom when skeleton left ∅ (بعد انتهاء المطر ظهرت الشمس)
        if (main[0] && /^[ء-ي]{3,}$/.test(main[0]) && main[1] && DEF(main[1])
          && !atoms.some((a) => a.provenance.claim === s && a.predicate === main[0]))
          minted.push(mint(atoms, main[0], [main[1]], s, rootOf(main[0]) || main[0]));
        continue;
      }
    }
    // NA-18 عندها/عنده/عندئذ: enclitic time resolves to document topic
    if (/^(عندها|عنده|عندئذ|حينها|حينئذ)$/.test(t[0]) && t[1] && topic && topic !== t[0]) {
      minted.push(mint(atoms, 'when', [topic, key(t.slice(1, 3))], s, 'ز-م-ن'));
      supersede.add(s); continue;
    }
    // NA-18 locative nominal: الكتاب فوق الطاولة (skeleton ∅)
    if (t.length >= 3 && t.length <= 5 && DEF(t[0]) && ZARF_PLACE.test(t[1]) && DEF(t[2])
      && !atoms.some((a) => a.provenance.claim === s)) {
      minted.push(mint(atoms, t[1], [t[0], key(t.slice(2, 4))], s, rootOf(t[1]) || t[1]));
      continue;
    }
    // NA-18 verb + subject + zarf place: جلس الطالب أمام المعلم
    const zi = t.findIndex((w, i) => i >= 2 && ZARF_PLACE.test(w) && DEF(t[i + 1] ?? ''));
    if (zi >= 2 && DEF(t[zi - 1]) && /^[ء-ي]{3,}$/.test(t[0]) && !DEF(t[0])) {
      minted.push(mint(atoms, t[zi], [t[zi - 1], key(t.slice(zi + 1, zi + 3))], s, rootOf(t[zi]) || t[zi]));
      if (!atoms.some((a) => a.provenance.claim === s && a.predicate === t[0] && a.args[0] === t[zi - 1]))
        minted.push(mint(atoms, t[0], [t[zi - 1]], s, rootOf(t[0]) || t[0]));
      supersede.add(s); continue;
    }
  }
  if (!minted.length) return atoms;
  const norm = (c: string) => c.trim().replace(/[.!?؟]+$/, '');
  const kept = atoms.filter((a) => {
    if (!supersede.has(norm(a.provenance.claim))) return true;
    const mine = minted.filter((m) => norm(m.provenance.claim) === norm(a.provenance.claim));
    // drop glue the equation replaces: number predicate, أحد_عشر arg,
    // عندها subject, verb_subject glued subject, reversed في duplicate
    if (NUMBERS[a.predicate] !== undefined) return false;
    if (a.args.some((x) => /^(أحد|إحدى)_عشر/.test(x) || /^(عندها|عنده|حينها)$/.test(x))) return false;
    if (mine.some((m) => a.args[0] === `${m.predicate}_${m.args[0]}`)) return false;
    if (a.predicate === 'في' && mine.some((m) => m.predicate === 'count')
      && atoms.slice(0, atoms.indexOf(a)).some((b) => b.predicate === 'في' && b.args[0] === a.args[1] && b.args[1] === a.args[0]
        && norm(b.provenance.claim) === norm(a.provenance.claim))) return false; // later reversed duplicate only
    return true;
  });
  return [...kept, ...minted];
}
