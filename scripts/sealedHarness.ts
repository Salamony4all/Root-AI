/**
 * Canonical sealed-measurement harness (documented 2026-12-30).
 *
 * Instrument definition — do not change silently; any change is a new
 * instrument and numbers are not like-for-like with prior rounds.
 *
 * Pool: UD Arabic PADT CoNLL-U sentences, input = `# text` field cleaned by
 * stripping every character outside Arabic letters U+0621–U+064A and space
 * (strip, not replace), collapsing whitespace. Band = cleaned token count.
 * (Train 9–14 pool = 769 under this definition; syntactic-token counting
 * gives 661 and is a DIFFERENT instrument — that was the 2026-12-30
 * discrepancy.)
 *
 * Corpus (canonical full soil, load order pinned): dictionary-enriched seed
 * -> v6 roots -> full nouns (v6-nouns) -> v7 names -> v8 noun attestation
 * -> v8 verb attestation.
 *
 * Alignment: a sentence is aligned iff its cleaned tokens partition the
 * gold syntactic tokens (digit ids; MWT range lines excluded, punct/digit
 * gold tokens dropped) such that each cleaned token's skeleton equals the
 * concatenation of its gold span's skeletons (diacritics stripped, hamza
 * seats folded to ا, ة/ه and ى/ي NOT folded). Unaligned sentences are
 * excluded from root/POS/case denominators and counted.
 *
 * Scoring unit: one pair per aligned span whose span contains exactly the
 * content gold tokens scored individually when a span holds >1 content
 * token is NOT done — instead the span's LAST content gold token is the
 * scored pair (clitic/pronoun/prep gold tokens in the span are not scored;
 * e.g. ل+تصنيع scores تصنيع, عدد+ها scores عدد, و+يبذل scores يبذل).
 * Content = gold UPOS in {NOUN,VERB,ADJ,ADV,AUX} AND gold Root= triliteral
 * (3 space-separated Buckwalter-ish radicals). Candidate = contextual top
 * candidate (rerankCandidatesByContext) for the cleaned token.
 * Root match: candidate root radicals, hamza-folded, equal gold radicals.
 * POS match: candidate V~VERB/AUX, N~NOUN/ADJ/ADV.
 * Case/composite denominators: scored pairs where gold Case= present;
 * composite = root+POS+case all correct.
 * Beam DIS/TIE/HALT over ALL slice sentences (aligned or not).
 *
 * Usage: npx tsx scripts/sealedHarness.ts <conllu> <lo> <hi> <offset> <n>
 */
import { readFileSync } from 'node:fs';
import { DEFAULT_LEXICON } from '../src/engine/lexicon';
import { buildDictionaryEnrichedCorpus } from '../src/engine/dictionary';
import { validateAndImportBulkRootPack } from '../src/engine/lexiconIndex';
import { disambiguateUnvoweledSentence } from '../src/engine/unvoweledBeam';
import { rerankCandidatesByContext } from '../src/engine/unzipper';
import { composeClauseProof } from '../src/engine/clauseProof';

const [file, loS, hiS, offS, nS] = process.argv.slice(2);
const lo = +loS, hi = +hiS, offset = +offS, n = +nS;

interface Gold { form: string; upos: string; feats: string; misc: string }
interface Sent { text: string; gold: Gold[] }
const sents: Sent[] = [];
{
  let text = ''; let gold: Gold[] = [];
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (line.startsWith('# text = ')) text = line.slice(9);
    else if (!line.trim()) { if (gold.length) sents.push({ text, gold }); text = ''; gold = []; }
    else if (!line.startsWith('#')) {
      const p = line.split('\t');
      if (/^\d+$/.test(p[0])) gold.push({ form: p[1], upos: p[3], feats: p[5], misc: p[9] ?? '' });
    }
  }
  if (gold.length) sents.push({ text, gold });
}
export const clean = (s: string) =>
  s.replace(/[^\u0621-\u064A ]/g, '').replace(/\s+/g, ' ').trim();
const pool = sents
  .map((s) => ({ ...s, cleaned: clean(s.text), toks: clean(s.text).split(' ').filter(Boolean) }))
  .filter((s) => s.toks.length >= lo && s.toks.length <= hi);
console.log(`pool=${pool.length} band=${lo}-${hi} offset=${offset} n=${n}`);
const slice = pool.slice(offset, offset + n);

let corpus = buildDictionaryEnrichedCorpus(DEFAULT_LEXICON);
for (const pack of ['v6-roots', 'v6-nouns', 'v7-names', 'v8-attestation-1', 'v8-attestation-2', 'v8-verb-attestation']) {
  const raw = readFileSync(new URL(`../public/data/${pack}.pack.json`, import.meta.url), 'utf8');
  const res = validateAndImportBulkRootPack(raw, corpus);
  if (!res.valid || !res.corpus) throw new Error(`pack ${pack} rejected`);
  corpus = res.corpus;
}

const skel = (s: string) =>
  s.replace(/[\u064B-\u0652\u0670\u0640]/g, '').replace(/[أإآٱ]/g, 'ا');
const RAD: Record<string, string> = {
  "'": 'ا', b: 'ب', t: 'ت', '_t': 'ث', j: 'ج', '.h': 'ح', '_h': 'خ', d: 'د',
  '_d': 'ذ', r: 'ر', z: 'ز', s: 'س', '^s': 'ش', '.s': 'ص', '.d': 'ض',
  '.t': 'ط', '.z': 'ظ', '`': 'ع', '.g': 'غ', f: 'ف', q: 'ق', k: 'ك',
  l: 'ل', m: 'م', n: 'ن', h: 'ه', w: 'و', y: 'ي', 'p': 'ة', 'Y': 'ى',
  'A': 'ا', 'I': 'ي', 'U': 'و', 'O': 'ؤ', '&': 'ئ', '}': 'ئ', '{': 'ا',
};
function goldRoot(g: Gold): string[] | null {
  const m = g.misc.match(/(?:^|\|)Root=([^|]+)/);
  if (!m) return null;
  const parts = m[1].trim().split(/\s+/);
  if (parts.length !== 3) return null;
  const rads = parts.map((p) => RAD[p]);
  return rads.every(Boolean) ? rads : null;
}

/** Partition cleaned toks over gold spans; return spans or null. */
function align(toks: string[], goldAll: Gold[]): Gold[][] | null {
  const gold = goldAll.filter((g) => g.upos !== 'PUNCT' && !/^\d+$/.test(g.form));
  const memo = new Map<string, Gold[][] | null>();
  const go = (ti: number, gi: number): Gold[][] | null => {
    if (ti === toks.length) return gi === gold.length ? [] : null;
    const key = `${ti},${gi}`;
    if (memo.has(key)) return memo.get(key)!;
    let out: Gold[][] | null = null;
    let concat = '';
    for (let gj = gi; gj < gold.length && gj < gi + 4; gj++) {
      concat += skel(gold[gj].form);
      if (concat === skel(toks[ti])) {
        const rest = go(ti + 1, gj + 1);
        if (rest) { out = [gold.slice(gi, gj + 1), ...rest]; break; }
      }
      if (concat.length > skel(toks[ti]).length) break;
    }
    memo.set(key, out);
    return out;
  };
  return go(0, 0);
}

let dis = 0, tie = 0, halt = 0, aligned = 0;
const CLAUSE = process.env.CLAUSE === '1';
let chunks = 0, chunkDis = 0, chunkTie = 0, chunkHalt = 0;
let sentComposed = 0, sentPartial = 0, sentTie = 0, sentHalt = 0;
let tokTotal = 0, tokDis = 0, tokResolved = 0;
const clauseAudit: string[] = [];
let rootOk = 0, rootN = 0, posOk = 0, caseOk = 0, caseN = 0, compOk = 0;
const cats: Record<string, number> = {};
const disReadings: string[] = [];
const t0 = Date.now();
let done = 0;
for (const s of slice) {
  if (++done % 20 === 0) console.log(`...${done}/${slice.length} ${((Date.now() - t0) / 1000).toFixed(0)}s`);
  if (CLAUSE) {
    const r = composeClauseProof(s.cleaned, corpus);
    chunks += r.clauses.length;
    chunkDis += r.provenClauses; chunkTie += r.tiedClauses;
    chunkHalt += r.unresolvedClauses.length;
    tokTotal += s.toks.length;
    tokDis += Math.round(r.tokenCoverageDis * s.toks.length);
    tokResolved += Math.round(r.tokenCoverageResolved * s.toks.length);
    if (r.status === 'COMPOSED_DISAMBIGUATED') sentComposed++;
    else if (r.status === 'COMPOSED_TIE') sentTie++;
    else if (r.status === 'PARTIAL_PROOF') sentPartial++;
    else sentHalt++;
    for (const c of r.clauses) {
      if (c.status === 'DISAMBIGUATED' && clauseAudit.length < 15)
        clauseAudit.push(`${c.text} => ${c.reading}`);
      if (c.status === 'HALT') cats[c.haltCategory ?? '?'] = (cats[c.haltCategory ?? '?'] ?? 0) + 1;
    }
  } else {
    const r = disambiguateUnvoweledSentence(s.cleaned, corpus);
    if (r.status === 'DISAMBIGUATED') { dis++; disReadings.push(`${s.cleaned} => ${r.restoredVocalization}`); }
    else if (r.status === 'AMBIGUOUS_TIE') tie++;
    else { halt++; cats[r.haltCategory ?? '?'] = (cats[r.haltCategory ?? '?'] ?? 0) + 1; }
  }
  const spans = align(s.toks, s.gold);
  if (!spans) continue;
  aligned++;
  const ctx = rerankCandidatesByContext(s.toks, corpus);
  spans.forEach((span, i) => {
    const content = span.filter(
      (g) => ['NOUN', 'VERB', 'ADJ', 'ADV', 'AUX'].includes(g.upos) && goldRoot(g),
    );
    if (!content.length) return;
    const g = content[content.length - 1];
    const cand = ctx[i]?.candidates[0];
    if (!cand) return;
    rootN++;
    const candRads = (cand.root ?? '').split('-').map((x) => x.replace(/[أإآٱ]/g, 'ا'));
    const rOk = candRads.join('') === goldRoot(g)!.join('');
    if (rOk) rootOk++;
    const pOk = (cand.pos === 'V' && ['VERB', 'AUX'].includes(g.upos)) ||
      (cand.pos === 'N' && ['NOUN', 'ADJ', 'ADV'].includes(g.upos));
    if (pOk) posOk++;
    const cm = g.feats.match(/Case=(Nom|Acc|Gen)/);
    if (cm) {
      caseN++;
      const cOk = cand.case === cm[1];
      if (cOk) caseOk++;
      if (rOk && pOk && cOk) compOk++;
    }
  });
}
const pct = (a: number, b: number) => (b ? `${a}/${b} (${(100 * a / b).toFixed(1)}%)` : 'n/a');
if (CLAUSE) {
  console.log(`CLAUSE chunks=${chunks} chunkDIS=${chunkDis} chunkTIE=${chunkTie} chunkHALT=${chunkHalt} chunkResolved=${chunkDis + chunkTie}/${chunks} (${(100*(chunkDis+chunkTie)/chunks).toFixed(1)}%) cats=${JSON.stringify(cats)}`);
  console.log(`sentences composed=${sentComposed} tie=${sentTie} partial=${sentPartial} haltGrowth=${sentHalt} /${slice.length}`);
  console.log(`tokenCoverage DIS=${tokDis}/${tokTotal} (${(100*tokDis/tokTotal).toFixed(1)}%) resolved=${tokResolved}/${tokTotal} (${(100*tokResolved/tokTotal).toFixed(1)}%)`);
  console.log('DIS clause audit sample:\n' + clauseAudit.join('\n'));
} else console.log(`DIS=${dis} TIE=${tie} HALT=${halt} resolved=${dis + tie}/${slice.length} cats=${JSON.stringify(cats)}`);
console.log(`aligned=${aligned}/${slice.length} root=${pct(rootOk, rootN)} POS=${pct(posOk, rootN)} case=${pct(caseOk, caseN)} composite=${pct(compOk, caseN)}`);
console.log(`avg=${((Date.now() - t0) / slice.length / 1000).toFixed(2)}s/sent`);
if (process.env.SHOW_DIS) console.log(disReadings.join('\n'));
