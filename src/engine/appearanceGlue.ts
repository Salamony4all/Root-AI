import type { SoilAtom } from './soilIr';

/**
 * Appearance / simile glue: تبدو/يبدو (ب-د-و) and يظهر (ظ-ه-ر) are
 * evidential operators, وكأنّها/كأنّه is simile composition — neither
 * is clause material nor literal fact. Finite closed class + morphology:
 *
 *   AppearSimile := (لا)? V[بدو] NP (و|ف)?كأنّ+enclitic NP
 *                   -> simile(NP, NP2)        [never is_a, never تبدو]
 *   AppearProp   := V[بدو] NP Property
 *                   -> appears(NP, Property)  [hedged, not literal]
 *   KaannaClause := (و|ف)?كأنّ+enclitic NP   (subject = discourse topic)
 *                   -> simile(topic, NP)      [no topic: mint nothing]
 *   Evidential   := يظهر/تظهر أنّ Clause     [hedge over inner atom;
 *                   duplicate subset atoms from the hedge are dropped]
 *
 * The enclitic on كأنّ is the simile subject pronoun (ها/ه/هما/هم/هن),
 * resolved to the explicit NP before it or the discourse topic — never
 * glued into an argument (كأنها_قرص). Negation scopes over the simile.
 * Root/tier/verified:false invariants preserved; English untouched.
 */

const strip = (s: string) => s.replace(/[\u064b-\u0652\u0640]/g, '');
const toks = (s: string) => strip(s).replace(/[.,;:!?؟،؛()«»"]/g, ' ').split(/\s+/).filter(Boolean);
const key = (ws: string[]) => ws.join('_');
const APPEAR = /^(تبدو|يبدو|بدا|بدت|يبدون|تبدون)$/;
const EVID = /^(يظهر|تظهر|ظهر|ظهرت)$/;
const KAANNA = /^(و|ف)?كأن(ها|ه|هما|هم|هن|ني|نا)?$/;
const PREP = /^(في|على|من|إلى|عن|عند|بعد|قبل|بين|مع|لدى|نحو|حول|أمام|خلف|تحت|فوق)$/;
const isVerbTok = (t: string) => /^[يتنأ][\u0621-\u064a]{3,}$/.test(t) && !/^ال/.test(t) && !/ة$/.test(t);

/** Object NP after كأنّ: head + optional modifier, stops at verb/prep. */
function objectNP(ws: string[], i: number): string {
  const out: string[] = [];
  for (let j = i; j < ws.length && out.length < 2; j++) {
    const w = ws[j];
    if (PREP.test(w) || isVerbTok(w) || KAANNA.test(w) || APPEAR.test(w)) break;
    out.push(w);
    if (/^ال/.test(w) && out.length >= 2) break;
  }
  return key(out);
}

export function applyAppearanceGlue(atoms: SoilAtom[], text = ''): SoilAtom[] {
  if (!text || !/[\u0621-\u064a]/.test(text)) return atoms;
  // discourse topic: first clean subject in document order
  const topic = atoms.map((a) => a.args[0]).find((s) => s && /[\u0621-\u064a]/.test(s) && !/كأن/.test(s)) ?? '';
  const mintClaims = new Map<string, SoilAtom[]>();
  const supersedeClaims = new Set<string>();
  let n = 0;
  const tier = atoms[0]?.provenance.tier ?? 'WEB_PROSE';
  const source = atoms[0]?.provenance.source ?? 'appearance';
  const mk = (predicate: string, args: string[], claim: string, root: string, neg: boolean): SoilAtom => ({
    id: `appearance-${n++}-${predicate}-${args.join('-')}`, root, wazn: 'FORM_I_ACTION',
    predicate, args, polarity: neg ? 'NEGATIVE' : 'POSITIVE',
    provenance: { tier, source, claim }, verified: false,
  });

  for (const raw of text.split(/(?<=[.!?؟])\s+/)) {
    const s = raw.replace(/[.!?؟]+$/, '').trim();
    if (!s || /؟\s*$/.test(raw)) continue;
    const t = toks(s);
    const ki = t.findIndex((w) => KAANNA.test(w));
    const ai = t.findIndex((w) => APPEAR.test(w));
    const neg = t.some((w) => /^(لا|لم|لن|ما|ليس|ليست)$/.test(w));
    if (ki >= 0 && ai >= 0 && ai < ki) {
      // تبدو الشمس وكأنها قرص مضيء -> simile(الشمس, قرص_مضيء)
      const subj = key(t.slice(ai + 1, ki).filter((w) => !PREP.test(w)).slice(0, 2));
      const obj = objectNP(t, ki + 1);
      if (subj && obj && subj !== obj) {
        mintClaims.set(s, [mk('simile', [subj, obj], s, 'ش-ب-ه', neg)]);
        supersedeClaims.add(s);
      }
      continue;
    }
    if (ki >= 0 && ai < 0 && (/كأن(ها|ه|هما|هم|هن|ني|نا)$/.test(t[ki]) || ki > 0)) {
      // وكأنها نجمة / الشمس كأنها قرص: enclitic subject = topic or prior NP
      const prior = ki > 0 ? key(t.slice(Math.max(0, ki - 2), ki).filter((w) => !PREP.test(w) && !isVerbTok(w))) : '';
      const subj = prior || topic;
      const obj = objectNP(t, ki + 1);
      if (subj && obj && subj !== obj && !/كأن/.test(subj)) {
        mintClaims.set(s, [mk('simile', [subj, obj], s, 'ش-ب-ه', neg)]);
        supersedeClaims.add(s);
      } else if (!subj) {
        supersedeClaims.add(s); // unresolved enclitic: mint nothing, drop glue atoms
      }
      continue;
    }
    if (ai >= 0 && ki < 0) {
      // يبدو الماء صافياً -> appears(الماء, صافيا), hedged not literal
      const rest = t.slice(ai + 1).filter((w) => !/^(أن|ان|بأن)$/.test(w));
      if (rest.length >= 2 && !isVerbTok(rest[0])) {
        const subj = rest[0];
        const prop = objectNP(rest, 1);
        if (prop && subj !== prop) {
          mintClaims.set(s, [mk('appears', [subj, prop], s, 'ب-د-و', neg)]);
          supersedeClaims.add(s);
        }
      }
      continue;
    }
  }

  const out: SoilAtom[] = [];
  const minted = new Set<string>();
  for (const a of atoms) {
    const claim = a.provenance.claim.trim();
    const norm = (x: string) => strip(x).replace(/[.!?؟]+$/, '').trim();
    const matchClaim = [...supersedeClaims].find((c) => norm(c) === norm(claim) || (norm(claim).length > 3 && norm(c).includes(norm(claim))) || (norm(c).length > 3 && norm(claim).includes(norm(c))));
    if (matchClaim) {
      // keep non-appearance core atoms of the claim (inner verb facts),
      // drop appearance/simile glue atoms superseded by the mint
      const gluey = APPEAR.test(a.predicate) || EVID.test(a.predicate) || a.predicate === 'appears'
        || /كأن/.test(a.predicate) || a.args.some((x) => /كأن/.test(x))
        || a.predicate === 'simile' || a.predicate === 'is_a';
      if (gluey) {
        if (!minted.has(matchClaim)) { out.push(...(mintClaims.get(matchClaim) ?? [])); minted.add(matchClaim); }
        continue;
      }
    }
    // evidential يظهر أن: drop subset duplicates of a fuller same-predicate atom
    if (EVID.test(toks(claim)[0] ?? '') || /^(يظهر|تظهر)\s+(أن|ان)/.test(claim)) {
      const fuller = atoms.some((b) => b !== a && b.predicate === a.predicate
        && b.args.length > a.args.length
        && a.args.every((x) => b.args.includes(x)));
      if (fuller) continue;
    }
    // stray كأنّ glue inside an arg of an unhandled claim: strip token
    const args = a.args.map((x) => x.split('_').filter((w) => !KAANNA.test(w)).join('_'));
    if (args.some((x) => !x)) continue;
    out.push(args.join() === a.args.join() ? a : { ...a, args });
  }
  // claims with a mint but no glue atom to supersede
  for (const [claim, ms] of mintClaims) if (!minted.has(claim)) out.push(...ms);
  return out;
}
