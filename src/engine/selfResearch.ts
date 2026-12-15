import {
  IRAttrFactNode,
  IRFactNode,
  IRRuleNode,
} from './canonicalIR';
import { LexiconCorpus, RootEntry, stripDiacritics } from './lexicon';
import {
  analyzeTokenMorphology,
  normalizeSkeleton,
  splitRootRadicals,
  synthesizeFormParadigm,
} from './morphology';
import { VerbFormId } from './phonology';
import {
  mintProofCertificate,
  ProofCertificate,
  ProofDerivationStep,
} from './proofCertificate';
import { mizanApiFetch } from './apiSession';
import type {
  RawEquivalenceCandidate,
  RawLexicalCandidate,
  RawNumericAttrCandidate,
  RawTaxonomyCandidate,
  ServerResearchPayload,
  ServerResearchResponse,
} from '../server/lexicalResearchService';
import type {
  BroadWebSearchResponse,
  RawRelationalTripleCandidate,
  WikidataGraphResponse,
} from '../server/broadKnowledgeService';

/**
 * ============================================================================
 * STRUCTURED SELF-RESEARCH & FST VERIFICATION GATEKEEPER
 * ============================================================================
 *
 * Bridges allowlisted structured Web SOT responses (Wiktionary + Wikidata) into
 * Mīzān's Trusted Computing Base (TCB) WITHOUT compromising zero-hallucination:
 *
 *   1. Arabic Root & Form FST Gatekeeper:
 *      Any candidate Arabic triliteral root fetched from Wiktionary MUST pass
 *      Mīzān's algebraic FST morphology check (`synthesizeRootParadigm` /
 *      `analyzeTokenMorphology`) confirming the root genuinely produces the
 *      observed Arabic surface word. Poisoned or mismatched roots are REJECTED.
 *   2. Lexical CCG Valence Compiler:
 *      Verified verbs/nouns/adjectives compile into `LearnedLexicalEntry` items
 *      carrying explicit CCG categories (`S\NP`, `(S\NP)/NP`, `N`, `ADJ`).
 *   3. Contradiction & Bounds Gatekeeper:
 *      Wikidata numeric attributes (`density`, `melting_point`, `boiling_point`)
 *      and taxonomy edges (`IS_A`) are bounds-checked and checked for conflicts
 *      against committed facts before being accepted.
 *   4. TCB Provenance Sealing:
 *      Every committed self-research bundle mints a `ProofCertificate` of kind
 *      `WEB_LEXICAL_GROUNDING` binding the server's `sourceSha256` and exact
 *      FST/consistency verification steps.
 *
 * Zero regex routing; pure deterministic validation; injectable provider for tests.
 */

export interface LearnedLexicalEntry {
  readonly surface: string;
  readonly lemma: string;
  readonly pos: 'V' | 'N' | 'ADJ';
  readonly valence: 0 | 1 | 2;
  readonly ccgCategory: string;
  readonly arabicRoot?: string;
  readonly verbForm?: VerbFormId;
  readonly fstVerified: boolean;
  readonly gloss: string;
  readonly sourceHost: string;
  readonly sourceUrl: string;
  readonly sourceSha256: string;
}

export interface LearnedEquivalenceLink {
  readonly en: string;
  readonly ar: string;
  readonly qid: string;
  readonly sourceHost: string;
  readonly sourceUrl: string;
  readonly sourceSha256: string;
}

export interface FstGatekeeperResult {
  readonly verified: boolean;
  readonly root: string;
  readonly matchedForm?: VerbFormId;
  readonly matchedSurface?: string;
  readonly reason: string;
}

export interface SelfResearchCommitResult {
  readonly ok: boolean;
  readonly term: string;
  readonly acceptedLexicon: readonly LearnedLexicalEntry[];
  readonly rejectedLexicon: readonly { candidate: RawLexicalCandidate; reason: string }[];
  readonly acceptedEquivalences: readonly LearnedEquivalenceLink[];
  readonly acceptedFacts: readonly IRFactNode[];
  readonly acceptedRules: readonly IRRuleNode[];
  readonly acceptedAttrFacts: readonly IRAttrFactNode[];
  readonly rejectedClaims: readonly { claim: string; reason: string }[];
  readonly addedCorpusRoots: readonly RootEntry[];
  readonly nextCorpus: LexiconCorpus;
  readonly certificate?: ProofCertificate;
  readonly summaryEn: string;
  readonly summaryAr: string;
}

export type LexicalResearchProvider = (params: {
  term: string;
  lang?: 'en' | 'ar';
  attrs?: readonly string[];
  expectedType?: string;
  qid?: string;
}) => Promise<ServerResearchResponse>;

export type BroadWebSearchProvider = (params: {
  query: string;
  lang?: 'en' | 'ar';
}) => Promise<BroadWebSearchResponse>;

export type WikidataGraphProvider = (params: {
  topics: string;
  lang?: 'en' | 'ar';
  hops?: 1 | 2;
}) => Promise<WikidataGraphResponse>;

const ARABIC_CHAR_MIN = 0x0621;
const ARABIC_CHAR_MAX = 0x064a;

function isSingleArabicLetter(ch: string): boolean {
  if (ch.length !== 1) return false;
  const code = ch.charCodeAt(0);
  return code >= ARABIC_CHAR_MIN && code <= ARABIC_CHAR_MAX;
}

/**
 * FST Verification Gatekeeper for Web-Researched Arabic Roots:
 * Verifies mathematically that `candidateRoot` (C1-C2-C3) algebraically generates
 * or analyzes `surface` under Mīzān's phonological & morphological FST rules.
 * Rejects malformed, non-triliteral, or mismatched web root claims.
 */
export function verifyCandidateArabicRootWithFST(params: {
  surface: string;
  candidateRoot: string;
  candidateForm?: VerbFormId;
  baseCorpus: LexiconCorpus;
}): FstGatekeeperResult {
  const radicals = splitRootRadicals(params.candidateRoot);
  if (!radicals || !radicals.every(isSingleArabicLetter)) {
    return {
      verified: false,
      root: params.candidateRoot,
      reason: `Rejected malformed Arabic root "${params.candidateRoot}" (must be 3 Arabic radicals C1-C2-C3).`,
    };
  }

  const targetSkel = normalizeSkeleton(stripDiacritics(params.surface));
  if (!targetSkel) {
    return {
      verified: false,
      root: params.candidateRoot,
      reason: 'Empty Arabic surface token.',
    };
  }

  // Build an isolated single-root probe corpus so no existing root can mask a mismatch
  const probeRootEntry: RootEntry = {
    root: params.candidateRoot,
    core_meaning: `Web-researched candidate root ${params.candidateRoot}`,
    human: false,
  };
  const probeCorpus: LexiconCorpus = {
    ...params.baseCorpus,
    roots: [probeRootEntry],
    proper_nouns: [],
  };

  // 1. Direct morphological analysis with clitic peeling over the isolated probe root
  const analyses = analyzeTokenMorphology(params.surface, probeCorpus);
  const directHit = analyses.find(
    (a) =>
      a.root === params.candidateRoot &&
      (!params.candidateForm || a.verbForm === params.candidateForm)
  );
  if (directHit) {
    return {
      verified: true,
      root: params.candidateRoot,
      matchedForm: directHit.verbForm,
      matchedSurface: directHit.surface,
      reason: `FST verified: ${params.candidateRoot} (Form ${directHit.verbForm}) analyzes "${params.surface}" (${directHit.inflectionLabel}).`,
    };
  }

  // 2. Exhaustive paradigm generation across candidateForm (or Forms I–X)
  const formsToCheck: VerbFormId[] = params.candidateForm
    ? [params.candidateForm]
    : ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];

  for (const form of formsToCheck) {
    const paradigm = synthesizeFormParadigm(params.candidateRoot, form);
    if (!paradigm) continue;
    const generatedSurfaces = [
      paradigm.pastActive.surface,
      paradigm.pastPassive.surface,
      paradigm.presentActive.surface,
      paradigm.presentPassive.surface,
      paradigm.activeParticiple.surface,
      paradigm.passiveParticiple.surface,
      paradigm.masdar.surface,
    ];
    for (const surf of generatedSurfaces) {
      if (normalizeSkeleton(surf) === targetSkel) {
        return {
          verified: true,
          root: params.candidateRoot,
          matchedForm: form,
          matchedSurface: surf,
          reason: `FST verified: ${params.candidateRoot} (Form ${form}) generates "${surf}" matching "${params.surface}".`,
        };
      }
    }
  }

  return {
    verified: false,
    root: params.candidateRoot,
    reason: `FST rejected: root ${params.candidateRoot} does not algebraically generate or analyze "${params.surface}".`,
  };
}

function lexicalToCcgCategory(pos: 'V' | 'N' | 'ADJ', valence: 0 | 1 | 2, isArabic: boolean): string {
  if (pos === 'N') return 'N';
  if (pos === 'ADJ') return 'ADJ';
  if (isArabic) {
    return valence === 2 ? '(S/NP)/NP' : 'S/NP';
  }
  return valence === 2 ? '(S\\NP)/NP' : 'S\\NP';
}

function isArabicWord(s: string): boolean {
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 0x0600 && c <= 0x06ff) return true;
  }
  return false;
}

/**
 * Default browser/client research provider calling Mīzān's authenticated server route
 * `GET /api/web-sot/research-lexicon` (protected by session, origin, rate limiter, and allowlist).
 */
export const fetchServerLexicalResearch: LexicalResearchProvider = async ({
  term,
  lang,
  attrs,
  expectedType,
  qid,
}) => {
  const qs = new URLSearchParams();
  qs.set('term', term);
  if (lang) qs.set('lang', lang);
  if (attrs && attrs.length > 0) qs.set('attrs', attrs.join(','));
  if (expectedType && expectedType.trim()) qs.set('expectedType', expectedType.trim());
  if (qid && qid.trim()) qs.set('qid', qid.trim());
  try {
    const res = await mizanApiFetch(`/api/web-sot/research-lexicon?${qs.toString()}`);
    const data = (await res.json()) as ServerResearchResponse;
    return data;
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to reach /api/web-sot/research-lexicon.',
    };
  }
};

/**
 * Broad multi-source open-knowledge web search provider calling `/api/web-sot/search`
 * (Wikipedia EN/AR + Wikidata + OpenAlex Scholarly Graph + DuckDuckGo Instant Reference).
 */
export const fetchServerBroadWebSearch: BroadWebSearchProvider = async ({ query, lang }) => {
  const qs = new URLSearchParams();
  qs.set('q', query);
  if (lang) qs.set('lang', lang);
  try {
    const res = await mizanApiFetch(`/api/web-sot/search?${qs.toString()}`);
    return (await res.json()) as BroadWebSearchResponse;
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to reach /api/web-sot/search.',
    };
  }
};

/**
 * Multi-hop Wikidata relational graph harvester calling `/api/web-sot/graph`.
 */
export const fetchServerWikidataGraph: WikidataGraphProvider = async ({ topics, lang, hops }) => {
  const qs = new URLSearchParams();
  qs.set('topics', topics);
  if (lang) qs.set('lang', lang);
  if (hops) qs.set('hops', String(hops));
  try {
    const res = await mizanApiFetch(`/api/web-sot/graph?${qs.toString()}`);
    return (await res.json()) as WikidataGraphResponse;
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to reach /api/web-sot/graph.',
    };
  }
};

/**
 * Verifies a structured `ServerResearchPayload` through Mīzān's FST & consistency
 * gatekeepers, compiles accepted entries into `LearnedLexicalEntry`,
 * `LearnedEquivalenceLink`, `IRFactNode`, `IRRuleNode`, `IRAttrFactNode`, and
 * `LexiconCorpus`, and mints a TCB `ProofCertificate`.
 */
export async function verifyAndCompileSelfResearch(params: {
  payload: ServerResearchPayload;
  existingFacts: readonly IRFactNode[];
  existingRules: readonly IRRuleNode[];
  existingAttrFacts: readonly IRAttrFactNode[];
  existingLexicon: readonly LearnedLexicalEntry[];
  existingEquivalences: readonly LearnedEquivalenceLink[];
  corpus: LexiconCorpus;
}): Promise<SelfResearchCommitResult> {
  const { payload } = params;
  const acceptedLexicon: LearnedLexicalEntry[] = [];
  const rejectedLexicon: Array<{ candidate: RawLexicalCandidate; reason: string }> = [];
  const acceptedEquivalences: LearnedEquivalenceLink[] = [];
  const acceptedFacts: IRFactNode[] = [];
  const acceptedRules: IRRuleNode[] = [];
  const acceptedAttrFacts: IRAttrFactNode[] = [];
  const rejectedClaims: Array<{ claim: string; reason: string }> = [];
  const addedCorpusRoots: RootEntry[] = [];
  const steps: ProofDerivationStep[] = [];
  const refs: string[] = [`WEB_SOT_SHA256:${payload.sourceSha256.slice(0, 16)}`];

  // 1. Verify Lexical Candidates (Wiktionary POS/Valence + FST Arabic Root Gatekeeper)
  for (const cand of payload.lexicalCandidates) {
    const isAr = isArabicWord(cand.surface);
    let fstVerified = !isAr; // Non-Arabic lexical POS/valence carries Wiktionary provenance
    let verifiedForm: VerbFormId | undefined = cand.verbForm;

    if (isAr && cand.arabicRoot) {
      const fstCheck = verifyCandidateArabicRootWithFST({
        surface: cand.surface,
        candidateRoot: cand.arabicRoot,
        candidateForm: cand.verbForm,
        baseCorpus: params.corpus,
      });
      if (!fstCheck.verified) {
        rejectedLexicon.push({ candidate: cand, reason: fstCheck.reason });
        rejectedClaims.push({
          claim: `${cand.surface} ← root ${cand.arabicRoot}`,
          reason: fstCheck.reason,
        });
        continue;
      }
      fstVerified = true;
      verifiedForm = fstCheck.matchedForm ?? cand.verbForm;
      steps.push({
        stepId: `fst-verify-${cand.arabicRoot}`,
        rule: 'FST_ROOT_GATEKEEPER',
        inputs: [cand.surface, `WIKTIONARY:${cand.arabicRoot}`],
        output: fstCheck.reason,
      });
      refs.push(`FST_VERIFIED_ROOT:${cand.arabicRoot}`);

      // Add newly verified Arabic root to LexiconCorpus if not already present
      const alreadyInCorpus =
        params.corpus.roots.some((r) => r.root === cand.arabicRoot) ||
        addedCorpusRoots.some((r) => r.root === cand.arabicRoot);
      if (!alreadyInCorpus) {
        addedCorpusRoots.push({
          root: cand.arabicRoot,
          core_meaning: `${cand.gloss} [Wiktionary+FST verified]`,
          human: false,
        });
      }
    }

    const ccgCategory = lexicalToCcgCategory(cand.pos, cand.valence, isAr);
    const entry: LearnedLexicalEntry = {
      surface: cand.surface,
      lemma: cand.lemma.toLowerCase(),
      pos: cand.pos,
      valence: cand.valence,
      ccgCategory,
      arabicRoot: cand.arabicRoot,
      verbForm: verifiedForm,
      fstVerified,
      gloss: cand.gloss,
      sourceHost: cand.sourceHost,
      sourceUrl: cand.sourceUrl,
      sourceSha256: payload.sourceSha256,
    };

    const dup =
      params.existingLexicon.some(
        (x) => x.lemma === entry.lemma && x.pos === entry.pos && x.ccgCategory === entry.ccgCategory
      ) ||
      acceptedLexicon.some(
        (x) => x.lemma === entry.lemma && x.pos === entry.pos && x.ccgCategory === entry.ccgCategory
      );
    if (!dup) {
      acceptedLexicon.push(entry);
      steps.push({
        stepId: `lex-${entry.lemma}-${entry.pos}-${entry.valence}`,
        rule: `WIKTIONARY_CCG_COMPILE(${entry.ccgCategory})`,
        inputs: [cand.sourceUrl],
        output: `${entry.lemma} : ${entry.ccgCategory}${entry.arabicRoot ? ` [root ${entry.arabicRoot}]` : ''}`,
      });
      refs.push(`WIKTIONARY_LEX:${entry.lemma}:${entry.ccgCategory}`);
    }
  }

  // 2. Verify Bilingual EN <-> AR Equivalences (Wikidata Q-IDs -> E-Graph unions)
  for (const eq of payload.equivalences) {
    const cleanEn = eq.en.trim().toLowerCase();
    const cleanAr = stripDiacritics(eq.ar.trim());
    if (!cleanEn || !cleanAr) continue;
    const dup =
      params.existingEquivalences.some((x) => x.en === cleanEn && x.ar === cleanAr) ||
      acceptedEquivalences.some((x) => x.en === cleanEn && x.ar === cleanAr);
    if (dup) continue;

    const link: LearnedEquivalenceLink = {
      en: cleanEn,
      ar: cleanAr,
      qid: eq.qid,
      sourceHost: eq.sourceHost,
      sourceUrl: eq.sourceUrl,
      sourceSha256: payload.sourceSha256,
    };
    acceptedEquivalences.push(link);
    steps.push({
      stepId: `eq-${eq.qid}`,
      rule: `WIKIDATA_BILINGUAL_UNION(${eq.qid})`,
      inputs: [eq.sourceUrl],
      output: `${cleanEn} ≡ ${cleanAr} (${eq.qid})`,
    });
    refs.push(`WIKIDATA_SOT:${eq.qid}`);
  }

  // 3. Verify Numeric Physical Attributes (bounds + contradiction check against committed attrs)
  for (const attr of payload.numericAttrs) {
    if (!Number.isFinite(attr.value)) {
      rejectedClaims.push({
        claim: `${attr.attr}(${attr.entity}) = ${attr.value}`,
        reason: 'Non-finite numeric value rejected.',
      });
      continue;
    }
    if (attr.attr === 'density' && (attr.value <= 0 || attr.value > 30)) {
      rejectedClaims.push({
        claim: `density(${attr.entity}) = ${attr.value} ${attr.unit}`,
        reason: `Out-of-bounds physical density (${attr.value}) rejected by consistency guard.`,
      });
      continue;
    }
    if (
      (attr.attr === 'melting_point' || attr.attr === 'boiling_point') &&
      (attr.value < -273.2 || attr.value > 10000)
    ) {
      rejectedClaims.push({
        claim: `${attr.attr}(${attr.entity}) = ${attr.value} ${attr.unit}`,
        reason: `Out-of-bounds temperature (${attr.value} °C) rejected by consistency guard.`,
      });
      continue;
    }
    if (attr.attr === 'atomic_number' && (!Number.isInteger(attr.value) || attr.value < 1 || attr.value > 118)) {
      rejectedClaims.push({
        claim: `atomic_number(${attr.entity}) = ${attr.value}`,
        reason: `Out-of-bounds atomic number (${attr.value}) rejected by consistency guard.`,
      });
      continue;
    }
    if (attr.attr === 'population' && (attr.value < 0 || attr.value > 1e11)) {
      rejectedClaims.push({
        claim: `population(${attr.entity}) = ${attr.value}`,
        reason: `Out-of-bounds population (${attr.value}) rejected by consistency guard.`,
      });
      continue;
    }
    if (attr.attr === 'area' && (attr.value <= 0 || attr.value > 1e12)) {
      rejectedClaims.push({
        claim: `area(${attr.entity}) = ${attr.value} ${attr.unit}`,
        reason: `Out-of-bounds area (${attr.value}) rejected by consistency guard.`,
      });
      continue;
    }
    if (attr.attr === 'mass' && attr.value <= 0) {
      rejectedClaims.push({
        claim: `mass(${attr.entity}) = ${attr.value} ${attr.unit}`,
        reason: `Non-positive mass (${attr.value}) rejected by consistency guard.`,
      });
      continue;
    }
    if (attr.attr === 'elevation' && (attr.value < -12000 || attr.value > 30000)) {
      rejectedClaims.push({
        claim: `elevation(${attr.entity}) = ${attr.value} ${attr.unit}`,
        reason: `Out-of-bounds elevation (${attr.value} m) rejected by consistency guard.`,
      });
      continue;
    }
    // Contradiction check against already committed attribute for the same entity
    const existing = params.existingAttrFacts.find(
      (a) => a.attr === attr.attr && a.entity.kind === 'CONST' && a.entity.key === attr.entity.toLowerCase()
    );
    if (existing) {
      const relDiff = Math.abs(existing.value - attr.value) / Math.max(Math.abs(existing.value), 1e-6);
      if (relDiff > 0.25) {
        rejectedClaims.push({
          claim: `${attr.attr}(${attr.entity}) = ${attr.value} ${attr.unit}`,
          reason: `Contradicts committed ${attr.attr}(${attr.entity}) = ${existing.value} ${existing.unit}.`,
        });
      }
      continue;
    }

    const attrId = `WD-${attr.qid}-${attr.propertyId}`;
    const node: IRAttrFactNode = {
      kind: 'ATTR_FACT',
      id: attrId,
      attr: attr.attr,
      entity: { kind: 'CONST', key: attr.entity.toLowerCase(), display: attr.entity },
      value: attr.value,
      unit: attr.unit,
      provenance: `WIKIDATA_SOT(${attr.qid}:${attr.propertyId})`,
      rawText: `The ${attr.attr} of ${attr.entity} is ${attr.value} ${attr.unit} [${attr.qid}]`,
      language: 'en',
    };
    acceptedAttrFacts.push(node);
    steps.push({
      stepId: `attr-${attrId}`,
      rule: `WIKIDATA_ATTR_GROUNDING(${attr.qid}:${attr.propertyId})`,
      inputs: [attr.sourceUrl],
      output: `${attr.attr}(${attr.entity}) = ${attr.value} ${attr.unit}`,
    });
    refs.push(`WIKIDATA_SOT:${attr.qid}:${attr.propertyId}`);
  }

  // 4. Verify Taxonomy Claims (P279 subclass -> IS_A fact + rule, P31 instance_of -> IS_A fact)
  for (const tax of payload.taxonomy) {
    const subjKey = tax.subject.trim().toLowerCase();
    const parentKey = tax.parentType.trim().toLowerCase();
    if (!subjKey || !parentKey || subjKey === parentKey) continue;

    // Check against explicit negative IS_A contradiction
    const conflict = params.existingFacts.some((f) =>
      f.atoms.some(
        (a) =>
          a.kind === 'IS_A' &&
          a.polarity === 'NEGATIVE' &&
          a.subject.kind === 'CONST' &&
          a.subject.key === subjKey &&
          a.typeKey === parentKey
      )
    );
    if (conflict) {
      rejectedClaims.push({
        claim: `is_a(${subjKey}, ${parentKey})`,
        reason: `Contradicts committed negative fact ¬is_a(${subjKey}, ${parentKey}).`,
      });
      continue;
    }

    const factId = `WD-TAX-${tax.qid}-${tax.parentQid}`;
    const already = params.existingFacts.some((f) => f.id === factId);
    if (!already) {
      acceptedFacts.push({
        kind: 'FACT',
        id: factId,
        atoms: [
          {
            kind: 'IS_A',
            subject: { kind: 'CONST', key: subjKey, display: tax.subject },
            typeKey: parentKey,
            typeDisplay: tax.parentType,
            polarity: 'POSITIVE',
          },
        ],
        provenance: `WIKIDATA_SOT(${tax.qid})`,
        rawText: `${tax.subject} is a ${tax.parentType} [${tax.qid}]`,
        language: 'en',
        anaphora: [],
      });
      steps.push({
        stepId: `tax-${factId}`,
        rule: `WIKIDATA_TAXONOMY(${tax.relation})`,
        inputs: [tax.sourceUrl],
        output: `is_a(${subjKey}, ${parentKey})`,
      });
      refs.push(`WIKIDATA_SOT:${tax.qid}`);
    }

    if (tax.relation === 'SUBCLASS_OF') {
      const ruleId = `WD-SUB-${tax.qid}-${tax.parentQid}`;
      if (!params.existingRules.some((r) => r.id === ruleId)) {
        acceptedRules.push({
          kind: 'RULE',
          id: ruleId,
          modality: 'STRICT',
          forallVars: ['x'],
          premises: [
            {
              kind: 'IS_A',
              subject: { kind: 'VAR', name: 'x' },
              typeKey: subjKey,
              typeDisplay: tax.subject,
              polarity: 'POSITIVE',
            },
          ],
          conclusion: {
            kind: 'IS_A',
            subject: { kind: 'VAR', name: 'x' },
            typeKey: parentKey,
            typeDisplay: tax.parentType,
            polarity: 'POSITIVE',
          },
          rawText: `Every ${tax.subject} is a ${tax.parentType} [${tax.qid}]`,
          language: 'en',
        });
      }
    }
  }

  // 5. Verify Broad Wikidata Relational Triples -> Binary IRFactNode PRED(subject, object)
  const acceptedRelCountStart = acceptedFacts.length;
  const relTriples: readonly RawRelationalTripleCandidate[] = payload.relationalTriples ?? [];
  for (const tr of relTriples) {
    const subjKey = tr.subject.trim().toLowerCase();
    const objKey = tr.object.trim().toLowerCase();
    const predKey = tr.predicate.trim().toLowerCase();
    if (!subjKey || !objKey || !predKey || subjKey === objKey) continue;

    // Contradiction gate: reject if an explicit negative ground fact ¬pred(subj, obj) is already committed
    const negConflict = params.existingFacts.some((f) =>
      f.atoms.some(
        (a) =>
          a.kind === 'PRED' &&
          a.polarity === 'NEGATIVE' &&
          a.predKey.toLowerCase() === predKey &&
          a.args.length >= 2 &&
          a.args[0].kind === 'CONST' &&
          a.args[1].kind === 'CONST' &&
          a.args[0].key.toLowerCase() === subjKey &&
          a.args[1].key.toLowerCase() === objKey
      )
    );
    if (negConflict) {
      rejectedClaims.push({
        claim: `${predKey}(${subjKey}, ${objKey})`,
        reason: `Contradicts committed negative fact ¬${predKey}(${subjKey}, ${objKey}).`,
      });
      continue;
    }

    const factId = `WD-REL-${tr.subjectQid}-${tr.propertyId}-${tr.objectQid}`;
    const alreadyExists =
      params.existingFacts.some((f) => f.id === factId) ||
      acceptedFacts.some((f) => f.id === factId);
    if (alreadyExists) continue;

    acceptedFacts.push({
      kind: 'FACT',
      id: factId,
      atoms: [
        {
          kind: 'PRED',
          predKey,
          predDisplay: tr.predicate,
          arabicRoot: tr.arabicRoot || null,
          grounded: Boolean(tr.arabicRoot),
          args: [
            { kind: 'CONST', key: subjKey, display: tr.subject },
            { kind: 'CONST', key: objKey, display: tr.object },
          ],
          polarity: 'POSITIVE',
        },
      ],
      provenance: `WIKIDATA_GRAPH(${tr.subjectQid}:${tr.propertyId}:${tr.objectQid})`,
      rawText: `${tr.subject} ${predKey} ${tr.object} [${tr.arabicRoot} · ${tr.subjectQid}:${tr.propertyId}]`,
      language: 'en',
      anaphora: [],
    });
    steps.push({
      stepId: `rel-${factId}`,
      rule: `WIKIDATA_RELATIONAL_TRIPLE(${tr.propertyId}:${tr.arabicRoot})`,
      inputs: [tr.sourceUrl],
      output: `${predKey}(${subjKey}, ${objKey}) [${tr.arabicRoot}]`,
    });
    refs.push(`WIKIDATA_GRAPH:${tr.subjectQid}:${tr.propertyId}`);
  }
  const acceptedRelationalCount = acceptedFacts.length - acceptedRelCountStart;

  const nextCorpus: LexiconCorpus =
    addedCorpusRoots.length > 0
      ? {
          ...params.corpus,
          roots: [...params.corpus.roots, ...addedCorpusRoots],
        }
      : params.corpus;

  const totalAccepted =
    acceptedLexicon.length +
    acceptedEquivalences.length +
    acceptedFacts.length +
    acceptedAttrFacts.length;

  if (totalAccepted === 0 || steps.length === 0) {
    const rejText =
      rejectedClaims.length > 0
        ? ` Rejected ${rejectedClaims.length} claim(s): ${rejectedClaims.map((r) => r.reason).join(' | ')}`
        : '';
    return {
      ok: false,
      term: payload.term,
      acceptedLexicon,
      rejectedLexicon,
      acceptedEquivalences,
      acceptedFacts,
      acceptedRules,
      acceptedAttrFacts,
      rejectedClaims,
      addedCorpusRoots,
      nextCorpus,
      summaryEn: `No new verifiable lexical or knowledge entries were committed for "${payload.term}".${rejText}`,
      summaryAr: `لم يتم اعتماد مدخلات معجمية أو معرفية جديدة قابلة للتحقق للمصطلح "${payload.term}".`,
    };
  }

  const cert = await mintProofCertificate({
    kind: 'WEB_LEXICAL_GROUNDING',
    derivationSteps: steps,
    groundedReferences: refs,
  });

  const partsEn: string[] = [];
  const partsAr: string[] = [];
  if (acceptedLexicon.length > 0) {
    const lexDesc = acceptedLexicon
      .map((l) => `${l.lemma}:${l.ccgCategory}${l.arabicRoot ? `[${l.arabicRoot} FST✓]` : ''}`)
      .join(', ');
    partsEn.push(`CCG lexicon (${lexDesc})`);
    partsAr.push(`المعجم النحوي (${lexDesc})`);
  }
  if (acceptedEquivalences.length > 0) {
    const eqDesc = acceptedEquivalences.map((e) => `${e.en} ≡ ${e.ar} (${e.qid})`).join(', ');
    partsEn.push(`E-Graph bilingual links (${eqDesc})`);
    partsAr.push(`روابط التكافؤ الثنائي (${eqDesc})`);
  }
  if (acceptedAttrFacts.length > 0) {
    const attrDesc = acceptedAttrFacts.map((a) => `${a.attr}(${a.entity.kind === 'CONST' ? a.entity.display : ''}) = ${a.value} ${a.unit}`).join(', ');
    partsEn.push(`verified properties (${attrDesc})`);
    partsAr.push(`خصائص عددية موثقة (${attrDesc})`);
  }
  if (acceptedFacts.length > 0) {
    const taxCount = acceptedFacts.length - acceptedRelationalCount;
    if (taxCount > 0) {
      const taxDesc = acceptedFacts
        .slice(0, Math.min(taxCount, 4))
        .map((f) => f.rawText)
        .join('; ');
      partsEn.push(`taxonomy (${taxDesc})`);
      partsAr.push(`التصنيف (${taxDesc})`);
    }
    if (acceptedRelationalCount > 0) {
      const relDesc = acceptedFacts
        .slice(acceptedRelCountStart, acceptedRelCountStart + 4)
        .map((f) => f.rawText)
        .join('; ');
      partsEn.push(
        `${acceptedRelationalCount} relational graph triple(s) (${relDesc}${acceptedRelationalCount > 4 ? '; …' : ''})`
      );
      partsAr.push(
        `${acceptedRelationalCount} علاقة شبكية موثّقة (${relDesc}${acceptedRelationalCount > 4 ? '؛ …' : ''})`
      );
    }
  }

  const rejectedSuffixEn =
    rejectedClaims.length > 0
      ? ` [Gatekeeper rejected ${rejectedClaims.length} unverified/conflicting claim(s).]`
      : '';
  const rejectedSuffixAr =
    rejectedClaims.length > 0
      ? ` [رفض حارس التحقق ${rejectedClaims.length} ادعاءً غير مطابق.]`
      : '';

  return {
    ok: true,
    term: payload.term,
    acceptedLexicon,
    rejectedLexicon,
    acceptedEquivalences,
    acceptedFacts,
    acceptedRules,
    acceptedAttrFacts,
    rejectedClaims,
    addedCorpusRoots,
    nextCorpus,
    certificate: cert,
    summaryEn: `Verified & grounded "${payload.term}" from structured Web SOT: ${partsEn.join('; ')}.${rejectedSuffixEn}`,
    summaryAr: `تم التحقق وتوثيق "${payload.term}" من المصادر المهيكلة: ${partsAr.join('؛ ')}.${rejectedSuffixAr}`,
  };
}
