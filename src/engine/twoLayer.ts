/**
 * Two-layer document atoms (2026-12-31 breakthrough ablation).
 *
 * Layer 1 (skeleton): fast compositional clauseParser atoms.
 * Layer 2 (+beam): beam algebra runs ONLY on Arabic sentences the
 * skeleton minted zero atoms for (ambiguous/uncovered chunks), capped;
 * DIS winners mint atoms, TIE/HALT mint nothing (named unresolved).
 * Layer 3 (+soil): attestation as weakest placement — post-hoc
 * evidence filter only. An atom is dropped only when its root is
 * unattested in the corpus AND no argument is attested. Soil never
 * generates candidates, never promotes tier, never verifies.
 * All atoms verified:false, provenance tier preserved.
 */
import { stripDiacritics, type LexiconCorpus } from './lexicon';
import { normalizeSoilKey, parseDocumentClaims, preprocessDocument } from './clauseParser';
import { parseDocumentClaimsBeam } from './beamAtoms';
import type { SoilAtom, ProvenanceTier } from './soilIr';

export interface TwoLayerResult {
  skeleton: SoilAtom[];
  plusBeam: SoilAtom[];
  plusSoil: SoilAtom[];
  beamSentences: string[];
  unresolved: string[];
  chunks: { dis: number; tie: number; halt: number };
  droppedBySoil: SoilAtom[];
  latencyMs: { skeleton: number; beam: number; soil: number };
}

const keyOf = (a: SoilAtom) => `${a.predicate}|${a.args.join(',')}|${a.polarity}|${a.attr?.value ?? ''}`;

// Closed-class particles: an atom whose predicate/arg is one of these,
// or whose root is not triliteral algebra, is garbage-shaped — the
// skeleton guessed where grammar did not close. Finite closed class,
// not a verb list.
const PARTICLE = new Set(['أو','لا','ما','من','في','على','إلى','عن','أن','إن','أنها','أنه','وبمعنى','بمعنى','أغلب','يجب','يمكن','تكون','يكون','ليست','ليس','هو','هي','هذا','هذه','ذلك','التي','الذي','عندما','لأن','حيث','بينما','قد','لم','لن','غير','بين','بعد','قبل','عند','لدى','نحو','ذو','ذات']);
export function isGarbageShaped(a: SoilAtom): boolean {
  if (a.root.split('-').filter(Boolean).length !== 3) return true;
  if (PARTICLE.has(a.predicate)) return true;
  return a.args.some((x) => PARTICLE.has(x) || x.split('_').some((t) => PARTICLE.has(t) && x.split('_').length <= 2));
}

function sentencesOf(text: string): string[] {
  return preprocessDocument(text)
    .split(/(?<=[.!?؟])\s+/)
    .map((s) => s.replace(/\u0001/g, '.').trim())
    .filter((s) => s.length > 2);
}

/** Attestation score: root attested + each arg head attested. */
export function attestationScore(
  atom: SoilAtom,
  roots: ReadonlySet<string>,
  surfaces: ReadonlySet<string>,
): number {
  let score = roots.has(atom.root) ? 1 : 0;
  for (const arg of atom.args) {
    const head = normalizeSoilKey(stripDiacritics(arg).split('_')[0] ?? '');
    if (head && (surfaces.has(head) || surfaces.has(`ال${head}`))) score++;
  }
  return score;
}

export function parseDocumentTwoLayer(
  text: string,
  source: string,
  tier: ProvenanceTier,
  corpus: LexiconCorpus,
  maxBeamSentences = 4,
): TwoLayerResult {
  const t0 = performance.now();
  const skeleton = parseDocumentClaims(text, source, tier);
  const t1 = performance.now();

  const sentences = sentencesOf(text);
  const atomsOf = (s: string) => skeleton.filter((a) =>
    a.provenance.claim.trim().startsWith(s.slice(0, 60).trim())
    || s.startsWith(a.provenance.claim.trim().slice(0, 60)));
  // Ambiguous = skeleton minted nothing, or at least half its atoms
  // for the sentence are garbage-shaped (grammar did not close).
  const ambiguous = sentences.filter((s) => {
    if (!/[\u0621-\u064a]/.test(s) || s.split(/\s+/).length < 5) return false;
    const mine = atomsOf(s);
    if (!mine.length) return true;
    return mine.filter(isGarbageShaped).length * 2 >= mine.length;
  }).slice(0, maxBeamSentences);
  const ambiguousSet = new Set(ambiguous);

  const beamAtoms: SoilAtom[] = [];
  const unresolved: string[] = [];
  const chunks = { dis: 0, tie: 0, halt: 0 };
  for (const s of ambiguous) {
    const r = parseDocumentClaimsBeam(s, source, tier, corpus);
    beamAtoms.push(...r.atoms);
    unresolved.push(...r.unresolved);
    chunks.dis += r.chunks.dis; chunks.tie += r.chunks.tie; chunks.halt += r.chunks.halt;
  }
  // Beam layer replaces garbage-shaped skeleton atoms of ambiguous
  // sentences; clean skeleton atoms are kept (skeleton is layer 1).
  const keptSkeleton = skeleton.filter((a) =>
    !(isGarbageShaped(a)
      && [...ambiguousSet].some((s) => a.provenance.claim.trim().startsWith(s.slice(0, 60).trim()))));
  const seen = new Set<string>();
  const plusBeam = [...keptSkeleton, ...beamAtoms].filter((a) => {
    const k = keyOf(a);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  const t2 = performance.now();

  const { roots, surfaces } = attestationSets(corpus);
  const droppedBySoil: SoilAtom[] = [];
  const plusSoil = plusBeam.filter((a) => {
    if (attestationScore(a, roots, surfaces) > 0) return true;
    droppedBySoil.push(a);
    return false;
  });
  const t3 = performance.now();

  return {
    skeleton, plusBeam, plusSoil,
    beamSentences: ambiguous, unresolved, chunks, droppedBySoil,
    latencyMs: { skeleton: t1 - t0, beam: t2 - t1, soil: t3 - t2 },
  };
}

const setsCache = new WeakMap<LexiconCorpus, { roots: Set<string>; surfaces: Set<string> }>();
function attestationSets(corpus: LexiconCorpus) {
  let hit = setsCache.get(corpus);
  if (!hit) {
    hit = {
      roots: new Set(corpus.roots.map((r) => r.root)),
      surfaces: new Set(corpus.proper_nouns.map((p) =>
        normalizeSoilKey(stripDiacritics(p.surface)))),
    };
    setsCache.set(corpus, hit);
  }
  return hit;
}
