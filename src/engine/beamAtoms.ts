/**
 * Beam-algebra document atoms (2026-12-31, other-POV round).
 *
 * Instead of surface clause templates, document atoms come from the
 * beam itself: every token root×wazn candidates, grammar chooses the
 * global coherent reading per clause chunk, and only a DISAMBIGUATED
 * winner parse (verb/subject/object candidates) mints an atom.
 * TIE chunks mint nothing (tie named unresolved, never collapsed);
 * HALT chunks mint nothing (growth, not atoms). Soil/attestation is
 * evidence inside candidate generation only — atoms stay
 * verified:false with provenance tier preserved, never promoted.
 */
import { LexiconCorpus, stripDiacritics } from './lexicon';
import { segmentClauses, type ClauseCompositionResult } from './clauseProof';
import { disambiguateUnvoweledSentence } from './unvoweledBeam';
import { normalizeSoilKey, preprocessDocument } from './clauseParser';
import type { SoilAtom, ProvenanceTier, WaznOperator } from './soilIr';
import type { CandidateTuple } from './unzipper';

let seq = 0;

const RELATION_BY_ROOT: Record<string, string> = {
  'ح-و-ي': 'contains', 'ض-م-م': 'contains', 'ش-م-ل': 'contains',
  'ك-و-ن': 'contains', 'أ-ل-ف': 'contains', 'ن-م-ي': 'part_of',
};

function waznOf(verb: CandidateTuple): WaznOperator {
  if (verb.isPassive) return 'FORM_VII_RESULTANT';
  switch (verb.verbForm) {
    case 'IV': return 'FORM_IV_CAUSATIVE';
    case 'VI': return 'FORM_VI_MUTUAL';
    case 'VII': return 'FORM_VII_RESULTANT';
    default: return 'FORM_I_ACTION';
  }
}

const headKey = (c: CandidateTuple): string => {
  // Phrase candidates carry the whole NP surface; the atom argument
  // is its head (first content token), not the full phrase.
  const toks = stripDiacritics(c.surface).split(/\s+/).filter(Boolean);
  const head = toks.find((t) => !/^(و|ف|في|من|إلى|على|عن|ب|ل)$/.test(t)) ?? toks[0] ?? '';
  return normalizeSoilKey(head.replace(/^[وف](?=ال)/, '').replace(/^ال/, ''));
};
const isPPLike = (c: CandidateTuple): boolean =>
  /^[بل]/.test(stripDiacritics(c.surface).trim()) && c.case !== 'Nom';

export interface BeamAtomResult {
  atoms: SoilAtom[];
  /** Clause chunks by beam verdict — denominator honesty. */
  chunks: { dis: number; tie: number; halt: number };
  unresolved: string[];
}

export function parseDocumentClaimsBeam(
  text: string,
  source: string,
  tier: ProvenanceTier,
  corpus: LexiconCorpus,
): BeamAtomResult {
  const atoms: SoilAtom[] = [];
  const unresolved: string[] = [];
  const chunks = { dis: 0, tie: 0, halt: 0 };
  const doc = preprocessDocument(text);
  let topic = normalizeSoilKey((doc.match(/ال[\u0621-\u064a]{2,}/)?.[0] ?? '').replace(/^ال/, ''));
  const sentences = doc.split(/(?<=[.!?؟])\s+/)
    .map((s) => s.replace(/\u0001/g, '.'))
    .filter((s) => /[\u0621-\u064a]/.test(s) && s.trim().split(/\s+/).length >= 3);
  for (const sentence of sentences) {
    const clean = sentence.replace(/[.!?؟،؛:()«»"\[\]]/g, ' ').replace(/\s+/g, ' ').trim();
    for (const seg of segmentClauses(clean, corpus)) {
      if (seg.tokens.length < 3) continue;
      const r = disambiguateUnvoweledSentence(seg.text, corpus);
      if (r.status === 'AMBIGUOUS_TIE') { chunks.tie++; unresolved.push(seg.text); continue; }
      const winner = r.winnerVerification?.winner;
      if (r.status !== 'DISAMBIGUATED' || !winner) {
        chunks.halt++; unresolved.push(seg.text); continue;
      }
      chunks.dis++;
      const { verb, subject, object } = winner;
      let subj = headKey(subject);
      // Pro-drop chunk (وتشتهر بدورها…): PP-like subject means the
      // real subject is the document topic, carried by coreference.
      if (isPPLike(subject) && topic) subj = topic;
      if (!subj) continue;
      if (!topic && !isPPLike(subject)) topic = subj;
      const prov = { tier, source, claim: sentence.trim().slice(0, 300) };
      const polarity = winner.polarity === 'NEGATIVE' ? 'NEGATIVE' as const : 'POSITIVE' as const;
      if (winner.clauseType === 'IS_A' || winner.order === 'NOMINAL_IS_A') {
        const obj = headKey(object);
        if (obj && obj !== subj) {
          atoms.push({
            id: `BEAM-${++seq}`, root: object.root, wazn: 'IS_A',
            predicate: 'is_a', args: [subj, obj], polarity,
            provenance: prov, verified: false,
          });
        }
        continue;
      }
      if (verb.pos !== 'V') continue;
      const relation = RELATION_BY_ROOT[verb.root];
      const obj = object.pos === 'N' ? headKey(object) : '';
      atoms.push({
        id: `BEAM-${++seq}`,
        root: verb.root,
        wazn: relation ? 'IS_A' : waznOf(verb),
        predicate: relation ?? normalizeSoilKey(stripDiacritics(verb.surface).replace(/^[وف](?=[\u0621-\u064a]{3,})/, '')),
        args: [subj, ...(obj && obj !== subj ? [obj] : [])],
        polarity,
        provenance: prov,
        verified: false,
      });
    }
  }
  const seen = new Set<string>();
  return {
    atoms: atoms.filter((a) => {
      const k = `${a.predicate}|${a.args.join(',')}|${a.polarity}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    }),
    chunks,
    unresolved,
  };
}

/** Atoms from an already-computed clause proof: zero extra beam
 * cost, only DIS winners mint atoms. This is the live wiring;
 * whole-document beam atoms measured worse than clauseParser on
 * sealed fresh Arabic (see results log) and stay opt-in. */
export function atomsFromClauseProof(
  proof: ClauseCompositionResult,
  source: string,
  tier: ProvenanceTier,
): SoilAtom[] {
  const out: SoilAtom[] = [];
  for (const c of proof.clauses) {
    if (!c.winner) continue;
    const { verb, subject, object } = c.winner;
    const subj = headKey(subject);
    if (!subj) continue;
    const prov = { tier, source, claim: c.text.slice(0, 300) };
    const polarity = c.winner.polarity === 'NEGATIVE' ? 'NEGATIVE' as const : 'POSITIVE' as const;
    if (c.winner.clauseType === 'IS_A' || c.winner.order === 'NOMINAL_IS_A') {
      const obj = headKey(object);
      if (obj && obj !== subj) out.push({
        id: `BEAM-${++seq}`, root: object.root, wazn: 'IS_A', predicate: 'is_a',
        args: [subj, obj], polarity, provenance: prov, verified: false,
      });
      continue;
    }
    if (verb.pos !== 'V') continue;
    const relation = RELATION_BY_ROOT[verb.root];
    const obj = object.pos === 'N' ? headKey(object) : '';
    out.push({
      id: `BEAM-${++seq}`, root: verb.root,
      wazn: relation ? 'IS_A' : waznOf(verb),
      predicate: relation ?? normalizeSoilKey(stripDiacritics(verb.surface).replace(/^[وف](?=[\u0621-\u064a]{3,})/, '')),
      args: [subj, ...(obj && obj !== subj ? [obj] : [])],
      polarity, provenance: prov, verified: false,
    });
  }
  return out;
}
