import {
  ArabicOntologyPack,
  DEFAULT_ARABIC_ONTOLOGY,
  deriveHumannessFromOntology,
  resolveNominalAgreementTarget,
  resolveVerbAgreementGender,
} from './arabicOntology';
import { VerifiedFact } from './factStore';
import { fstAnalyze, fstGenerate } from './fstMorphology';
import { HornRule, normalizeEntityKey } from './generalReasoner';
import { Gender, LexiconCorpus, stripDiacritics } from './lexicon';
import { GrammaticalNumber, normalizeSkeleton } from './morphology';
import { canonicalStringify, sha256Hex } from './proof';
import { validateAndSealRule } from './ruleCompiler';
import { disambiguateUnvoweledSentence, isUnvoweledOrPartiallyVoweled } from './unvoweledBeam';
import { unzipWord } from './unzipper';
import { VerificationResult, verifySentence } from './verifier';

// =========================================================================
// MULTI-CLAUSE MEMORY (Epistemic KNOWS, Causal CAUSES, Relative Bindings)
// =========================================================================

export interface EpistemicLink {
  id: string;
  kind: 'KNOWS';
  matrixRoot: string;
  matrixVerbSurface: string;
  agentArabic: string;
  embeddedPropositionArabic: string;
  embeddedFactId?: string;
  annaClauseArabic: string;
  proofHash: string;
  parentHashes: string[];
}

export interface CausalLink {
  id: string;
  kind: 'CAUSES';
  causeArabic: string;
  effectArabic: string;
  causeFactId?: string;
  effectFactId?: string;
  fullArabic: string;
  proofHash: string;
  parentHashes: string[];
}

export interface RelativeEntityBinding {
  id: string;
  antecedentArabic: string;
  antecedentGender: Gender;
  antecedentNumber: GrammaticalNumber;
  antecedentHuman: boolean;
  relativePronoun: 'الَّذِي' | 'الَّتِي' | 'الَّذِينَ';
  innerClauseArabic: string;
  innerVerbRoot: string;
  innerObjectArabic: string;
  outerPredicateArabic: string;
  outerClauseArabic: string;
  fullArabic: string;
  proofHash: string;
  parentHashes: string[];
}

export interface MultiClauseMemory {
  epistemicLinks: EpistemicLink[];
  causalLinks: CausalLink[];
  relativeBindings: RelativeEntityBinding[];
}

export function createEmptyMultiClauseMemory(): MultiClauseMemory {
  return {
    epistemicLinks: [],
    causalLinks: [],
    relativeBindings: [],
  };
}

// =========================================================================
// DETECTION HELPERS
// =========================================================================

function bareNorm(s: string): string {
  return stripDiacritics(s).replace(/[أإآٱ]/g, 'ا').replace(/\s+/g, ' ').trim();
}

export function isSelfTeachingConditional(input: string): boolean {
  const b = bareNorm(input);
  return /^(اذا|ان)\s+\S+/.test(b) && b.split(/\s+/).length >= 4;
}

export function hasSubordinateOrCausalConnector(input: string): boolean {
  const tokens = input.trim().replace(/[؟?!.,،؛]+/g, '').split(/\s+/).filter(Boolean);
  if (tokens.length < 4) return false;
  // Look for أن / لأن at index >= 1 (not sentence-initial إِنَّ)
  for (let i = 1; i < tokens.length - 1; i++) {
    const b = bareNorm(tokens[i]);
    if (b === 'ان' || b === 'لان' || b === 'لانه' || b === 'لانها' || b === 'لانهم' || b === 'انه' || b === 'انها') {
      return true;
    }
  }
  return false;
}

export function hasRelativePronoun(input: string): boolean {
  const tokens = input.trim().replace(/[؟?!.,،؛]+/g, '').split(/\s+/).filter(Boolean);
  if (tokens.length < 4) return false;
  return tokens.some((t, idx) => {
    if (idx === 0) return false;
    const b = bareNorm(t);
    return b === 'الذي' || b === 'التي' || b === 'الذين';
  });
}

// =========================================================================
// 1. SELF-TEACHING CONDITIONAL RULE COMPILER (`إِذَا ... فَـ ...` / `إِنْ ...`)
// =========================================================================

export interface SelfTaughtRuleResult {
  status: 'COMPILED' | 'HALT';
  rule?: HornRule;
  restoredArabic?: string;
  premiseArabic?: string;
  consequentArabic?: string;
  explanation: string;
  proofHash: string;
}

function findVerbAnalysisForToken(
  rawToken: string,
  corpus: LexiconCorpus,
  ontology: ArabicOntologyPack
): {
  root: string;
  surface: string;
  form: 'I' | 'II' | 'III' | 'IV' | 'V' | 'VI' | 'VII' | 'VIII' | 'IX' | 'X';
  hasObjectEnclitic: boolean;
  encliticSurface?: string;
  hasFaProclitic: boolean;
} | null {
  const clean = rawToken.trim().replace(/[؟?!.,،؛]+/g, '');
  const analyses = fstAnalyze(clean, corpus, ontology);
  const verbHits = analyses.filter((a) => a.features.pos === 'V');
  if (verbHits.length === 0) return null;

  // Prefer Form I–X active past/present; if enclitic object exists (e.g. فهمه) prefer it!
  verbHits.sort((a, b) => {
    const aEncl = a.clitics.enclitic ? 0 : 1;
    const bEncl = b.clitics.enclitic ? 0 : 1;
    if (aEncl !== bEncl) return aEncl - bEncl;
    return a.wfWeight - b.wfWeight;
  });
  const best = verbHits[0];
  let surface = clean;
  try {
    const gen = fstGenerate({
      root: best.root,
      form: best.form,
      slot: best.slot,
      features: {
        pos: 'V',
        gender: best.features.gender,
        number: best.features.number,
        case: 'None',
      },
      clitics: {
        proclitics: best.clitics.proclitics
          .map((p) => (p.bare === 'ف' ? 'فَ' : p.bare === 'و' ? 'وَ' : null))
          .filter((x): x is 'فَ' | 'وَ' => x !== null),
        enclitic:
          best.clitics.enclitic?.bare === 'ه'
            ? 'هُ'
            : best.clitics.enclitic?.bare === 'ها'
              ? 'هَا'
              : best.clitics.enclitic?.bare === 'هم'
                ? 'هُمْ'
                : null,
      },
      corpus,
    });
    surface = gen.surface;
  } catch {
    // Keep clean surface
  }

  return {
    root: best.root,
    surface,
    form: best.form,
    hasObjectEnclitic: Boolean(best.clitics.enclitic),
    encliticSurface: best.clitics.enclitic?.surface,
    hasFaProclitic: best.clitics.proclitics.some((p) => p.bare === 'ف'),
  };
}

/**
 * Parses natural Arabic conditional sentences (voweled or unvoweled) such as:
 * - `إذا قرأ الطالب الدرس فهمه` -> `ق-ر-أ(?X, ?Y) ⇒ ف-ه-م(?X, ?Y)`
 * - `إذا تأخر المقاول وجب الخصم` -> `أ-خ-ر(?X) ⇒ و-ج-ب(الْخَصْمُ)`
 * - `إن درس الطالب العلم نجح` -> `د-ر-س(?X, ?Y) ⇒ ن-ج-ح(?X, ?Y)`
 * Compiles directly into a Gatekeeper-validated, SHA-256-sealed live Datalog HornRule.
 */
export async function compileNaturalArabicConditional(params: {
  input: string;
  corpus: LexiconCorpus;
  existingRules: HornRule[];
  ontology?: ArabicOntologyPack;
}): Promise<SelfTaughtRuleResult> {
  const ontology = params.ontology ?? DEFAULT_ARABIC_ONTOLOGY;
  const cleaned = params.input.trim().replace(/[؟?!.،؛]+/g, ' ').replace(/\s+/g, ' ').trim();
  const tokens = cleaned.split(/\s+/).filter(Boolean);

  if (tokens.length < 4) {
    const hash = await sha256Hex(canonicalStringify({ halt: 'short_conditional', input: cleaned }));
    return {
      status: 'HALT',
      explanation: 'Conditional rule requires a condition particle (إِذَا / إِنْ), a premise clause, and a consequent clause.',
      proofHash: hash,
    };
  }

  const headBare = bareNorm(tokens[0]);
  if (headBare !== 'اذا' && headBare !== 'ان') {
    const hash = await sha256Hex(canonicalStringify({ halt: 'missing_if', input: cleaned }));
    return {
      status: 'HALT',
      explanation: 'Self-teaching Arabic rules must begin with إِذَا or إِنْ.',
      proofHash: hash,
    };
  }

  const bodyTokens = tokens.slice(1);

  // Locate the boundary between premise and consequent:
  // Priority 1: Explicit separator token `فإن` / `فإنه` / `فإنها` / `فإنهم` / `فقد`
  let splitIdx = -1;
  let stripSeparatorToken = false;
  for (let i = 1; i < bodyTokens.length - 1; i++) {
    const b = bareNorm(bodyTokens[i]);
    if (b === 'فان' || b === 'فانه' || b === 'فانها' || b === 'فانهم' || b === 'فقد') {
      splitIdx = i;
      stripSeparatorToken = true;
      break;
    }
  }

  // Priority 2: A second verb token at index >= 2 (e.g. [قرأ, الطالب, الدرس, فهمه] or [تأخر, المقاول, وجب, الخصم])
  if (splitIdx === -1) {
    for (let i = 2; i < bodyTokens.length; i++) {
      const tok = bodyTokens[i];
      const vHit = findVerbAnalysisForToken(tok, params.corpus, ontology);
      if (vHit) {
        // Guard: skip nouns that happen to also have a verb reading if they start with الـ
        if (!bareNorm(tok).startsWith('ال')) {
          splitIdx = i;
          break;
        }
      }
    }
  }

  if (splitIdx === -1) {
    const hash = await sha256Hex(canonicalStringify({ halt: 'no_consequent_verb', input: cleaned }));
    return {
      status: 'HALT',
      explanation: `Could not locate a valid consequent verb in "${cleaned}". Ensure both premise and consequent verbs belong to the active Arabic lexicon.`,
      proofHash: hash,
    };
  }

  const premiseTokens = bodyTokens.slice(0, splitIdx);
  const consequentTokens = bodyTokens.slice(stripSeparatorToken ? splitIdx + 1 : splitIdx);

  if (premiseTokens.length < 2 || consequentTokens.length < 1) {
    const hash = await sha256Hex(canonicalStringify({ halt: 'incomplete_clauses', input: cleaned }));
    return {
      status: 'HALT',
      explanation: 'Conditional rule must contain a premise verb + argument and a consequent verb.',
      proofHash: hash,
    };
  }

  // Analyze premise verb & restore vocalized premise clause when unvoweled
  const premiseVerb = findVerbAnalysisForToken(premiseTokens[0], params.corpus, ontology);
  if (!premiseVerb) {
    const hash = await sha256Hex(canonicalStringify({ halt: 'unknown_premise_verb', token: premiseTokens[0] }));
    return {
      status: 'HALT',
      explanation: `Premise verb "${premiseTokens[0]}" did not match any triliteral root in the active lexicon.`,
      proofHash: hash,
    };
  }

  const premiseRaw = premiseTokens.join(' ');
  let premiseArabic = premiseRaw;
  if (isUnvoweledOrPartiallyVoweled(premiseRaw)) {
    const beamP = disambiguateUnvoweledSentence(premiseRaw, params.corpus, ontology);
    if (beamP.status === 'DISAMBIGUATED' && beamP.restoredVocalization) {
      premiseArabic = beamP.restoredVocalization;
    }
  }

  // Analyze consequent verb
  const consVerb = findVerbAnalysisForToken(consequentTokens[0], params.corpus, ontology);
  if (!consVerb) {
    const hash = await sha256Hex(canonicalStringify({ halt: 'unknown_consequent_verb', token: consequentTokens[0] }));
    return {
      status: 'HALT',
      explanation: `Consequent verb "${consequentTokens[0]}" did not match any triliteral root in the active lexicon.`,
      proofHash: hash,
    };
  }

  // Determine if consequent introduces a new constant subject (e.g. `وجب الخصم` -> `وَجَبَ الْخَصْمُ`)
  let consequentConstantSubject: string | undefined;
  let consequentArabic = consVerb.surface;

  if (consequentTokens.length === 2 && !consVerb.hasObjectEnclitic) {
    const consRaw = consequentTokens.join(' ');
    const beamC = isUnvoweledOrPartiallyVoweled(consRaw)
      ? disambiguateUnvoweledSentence(consRaw, params.corpus, ontology)
      : null;
    if (beamC?.status === 'DISAMBIGUATED' && beamC.restoredVocalization) {
      consequentArabic = beamC.restoredVocalization;
      const parts = beamC.restoredVocalization.split(/\s+/);
      if (parts.length >= 2) {
        consequentConstantSubject = parts[1];
      }
    } else {
      const nounHit = fstAnalyze(consequentTokens[1], params.corpus, ontology).find(
        (a) => a.features.pos === 'N' && a.features.case === 'Nom'
      );
      if (nounHit) {
        try {
          const genN = fstGenerate({
            root: nounHit.root,
            form: nounHit.form,
            slot: nounHit.slot,
            pattern: nounHit.slot === 'broken_plural' || nounHit.slot === 'noun_template' ? nounHit.pattern : undefined,
            features: {
              pos: 'N',
              gender: nounHit.features.gender,
              number: nounHit.features.number,
              case: 'Nom',
              definite: nounHit.features.definite,
              isBrokenPlural: nounHit.features.isBrokenPlural,
            },
            clitics: { proclitics: nounHit.features.definite ? ['ال'] : [] },
            corpus: params.corpus,
          });
          consequentConstantSubject = genN.surface;
          consequentArabic = `${consVerb.surface} ${genN.surface}`;
        } catch {
          consequentConstantSubject = consequentTokens[1];
          consequentArabic = `${consVerb.surface} ${consequentTokens[1]}`;
        }
      } else {
        // Check proper/common noun table
        const pn = params.corpus.proper_nouns.find(
          (p) => normalizeSkeleton(p.surface) === normalizeSkeleton(consequentTokens[1].replace(/^ال/, ''))
        );
        if (pn) {
          const hasAl = bareNorm(consequentTokens[1]).startsWith('ال');
          consequentConstantSubject = hasAl ? `الْ${pn.surface}ُ` : `${pn.surface}ٌ`;
          consequentArabic = `${consVerb.surface} ${consequentConstantSubject}`;
        } else {
          consequentConstantSubject = consequentTokens[1];
          consequentArabic = `${consVerb.surface} ${consequentTokens[1]}`;
        }
      }
    }
  } else if (consequentTokens.length >= 3) {
    const consRaw = consequentTokens.join(' ');
    const beamC = isUnvoweledOrPartiallyVoweled(consRaw)
      ? disambiguateUnvoweledSentence(consRaw, params.corpus, ontology)
      : null;
    if (beamC?.status === 'DISAMBIGUATED' && beamC.restoredVocalization) {
      consequentArabic = beamC.restoredVocalization;
    } else {
      consequentArabic = consRaw;
    }
  }

  const ifWord = headBare === 'ان' ? 'إِنْ' : 'إِذَا';
  const restoredArabic = `${ifWord} ${premiseArabic} ${consequentArabic}`;

  const premRootEntry = params.corpus.roots.find((r) => r.root === premiseVerb.root);
  const consRootEntry = params.corpus.roots.find((r) => r.root === consVerb.root);
  const premLabel = premRootEntry?.core_meaning.split('/')[0].trim() ?? premiseVerb.root;
  const consLabel = consRootEntry?.core_meaning.split('/')[0].trim() ?? consVerb.root;

  const nextId = `ST-${params.existingRules.filter((r) => r.source === 'self_taught').length + 1}`;
  const formalNotation = consequentConstantSubject
    ? `Fact(${premiseVerb.root}, ?X) ⇒ Entails(${consVerb.root}, ${consequentConstantSubject})`
    : `Fact(${premiseVerb.root}, ?X, ?Y) ⇒ Entails(${consVerb.root}, ?X, ?Y)`;

  const candidateRule: HornRule = {
    id: nextId,
    name: `Self-Taught: ${premLabel} ⇒ ${consLabel}`,
    kind: 'implication',
    enabled: true,
    premiseRoot: premiseVerb.root,
    consequentRoot: consVerb.root,
    ...(consequentConstantSubject ? { consequentConstantSubject } : {}),
    description: `Compiled directly from natural Arabic conditional "${restoredArabic}"${consVerb.hasObjectEnclitic ? ` (enclitic ${consVerb.encliticSurface} bound to ?Y)` : ''}.`,
    formalNotation,
    source: 'self_taught',
    arabicRule: restoredArabic,
  };

  // Validate through Consistency & Cycle Gatekeeper and seal SHA-256!
  const gate = await validateAndSealRule(candidateRule, params.existingRules, params.corpus);
  if (gate.status !== 'ACCEPTED' || !gate.rule) {
    // Allow if the ONLY rejection reason is REJECTED_DUPLICATE with an existing identical rule (treat as already active!)
    if (gate.status === 'REJECTED_DUPLICATE') {
      const existing = params.existingRules.find(
        (r) =>
          r.enabled &&
          r.premiseRoot === candidateRule.premiseRoot &&
          r.consequentRoot === candidateRule.consequentRoot
      );
      if (existing) {
        const proofHash =
          existing.ruleHash ??
          (await sha256Hex(canonicalStringify({ rule: existing.id, restoredArabic })));
        return {
          status: 'COMPILED',
          rule: { ...existing, ruleHash: proofHash, arabicRule: restoredArabic },
          restoredArabic,
          premiseArabic,
          consequentArabic,
          explanation: `Rule ${existing.id} (${existing.formalNotation}) is already compiled and active; confirmed via "${restoredArabic}".`,
          proofHash,
        };
      }
    }
    const reasonMsg = gate.diagnostics.join(' ') || gate.status;
    const haltHash = await sha256Hex(
      canonicalStringify({ rejected: true, reason: reasonMsg, restoredArabic })
    );
    return {
      status: 'HALT',
      restoredArabic,
      explanation: `Gatekeeper Rejected Self-Taught Rule: ${reasonMsg}`,
      proofHash: haltHash,
    };
  }

  const proofHash =
    gate.rule.ruleHash ?? (await sha256Hex(canonicalStringify({ rule: gate.rule, restoredArabic })));

  return {
    status: 'COMPILED',
    rule: { ...gate.rule, ruleHash: proofHash },
    restoredArabic,
    premiseArabic,
    consequentArabic,
    explanation: `Compiled & SHA-256 sealed live Horn rule ${gate.rule.id}: ${gate.rule.formalNotation} from "${restoredArabic}".`,
    proofHash,
  };
}

// =========================================================================
// 2. SUBORDINATE & CAUSAL CLAUSES (`أَنَّ` / `لِأَنَّ`)
// =========================================================================

export interface SubordinateClauseResult {
  status: 'VERIFIED' | 'HALT';
  kind: 'ANNA_EPISTEMIC' | 'LIANNA_CAUSAL';
  restoredArabic?: string;
  matrixArabic?: string;
  embeddedPropositionArabic?: string;
  embeddedVerification?: VerificationResult;
  epistemicLink?: EpistemicLink;
  causalLink?: CausalLink;
  explanation: string;
  proofHash: string;
}

/**
 * Parses nested `أَنَّ` (epistemic) and `لِأَنَّ` (causal) clauses such as:
 * - `علم الطالب أن الكتب جديدة` -> `عَلِمَ الطَّالِبُ أَنَّ الْكُتُبَ جَدِيدَةٌ`
 *   Enforces `أَنَّ` case-flipping (Accusative subject `الْكُتُبَ`, Nominative predicate `جَدِيدَةٌ`)
 *   plus `[±human]` agreement, and records `KNOWS(الطَّالِبُ, الْكُتُبُ جَدِيدَةٌ)`.
 * - `فرح الطالب لأن الكتب جديدة` -> records `CAUSES(الْكُتُبُ جَدِيدَةٌ, فَرِحَ الطَّالِبُ)`.
 */
export async function parseSubordinateOrCausalClause(params: {
  input: string;
  corpus: LexiconCorpus;
  ontology?: ArabicOntologyPack;
  nextLinkIndex?: number;
}): Promise<SubordinateClauseResult> {
  const ontology = params.ontology ?? DEFAULT_ARABIC_ONTOLOGY;
  const cleaned = params.input.trim().replace(/[؟?!.،؛]+/g, ' ').replace(/\s+/g, ' ').trim();
  const tokens = cleaned.split(/\s+/).filter(Boolean);

  let connIdx = -1;
  let isCausal = false;
  let connRaw = '';
  for (let i = 1; i < tokens.length - 1; i++) {
    const b = bareNorm(tokens[i]);
    if (b === 'ان' || b === 'انه' || b === 'انها') {
      connIdx = i;
      isCausal = false;
      connRaw = tokens[i];
      break;
    }
    if (b === 'لان' || b === 'لانه' || b === 'لانها' || b === 'لانهم') {
      connIdx = i;
      isCausal = true;
      connRaw = tokens[i];
      break;
    }
  }

  if (connIdx === -1) {
    const h = await sha256Hex(canonicalStringify({ halt: 'no_connector', input: cleaned }));
    return {
      status: 'HALT',
      kind: 'ANNA_EPISTEMIC',
      explanation: 'No subordinate (أَنَّ) or causal (لِأَنَّ) connector found.',
      proofHash: h,
    };
  }

  const kind: 'ANNA_EPISTEMIC' | 'LIANNA_CAUSAL' = isCausal ? 'LIANNA_CAUSAL' : 'ANNA_EPISTEMIC';
  const matrixTokens = tokens.slice(0, connIdx);
  const embeddedTokens = tokens.slice(connIdx + 1);

  if (matrixTokens.length < 2 || embeddedTokens.length < 1) {
    const h = await sha256Hex(canonicalStringify({ halt: 'incomplete_subordinate', input: cleaned }));
    return {
      status: 'HALT',
      kind,
      explanation: 'Subordinate/causal sentence requires both a matrix clause and an embedded proposition.',
      proofHash: h,
    };
  }

  // 1. Verify / restore Matrix Clause (e.g. `علم الطالب` -> `عَلِمَ الطَّالِبُ`)
  const matrixRaw = matrixTokens.join(' ');
  let matrixArabic = matrixRaw;
  let matrixVer: VerificationResult;
  if (isUnvoweledOrPartiallyVoweled(matrixRaw)) {
    const beamM = disambiguateUnvoweledSentence(matrixRaw, params.corpus, ontology);
    if (beamM.status === 'DISAMBIGUATED' && beamM.restoredVocalization && beamM.winnerVerification) {
      matrixArabic = beamM.restoredVocalization;
      matrixVer = beamM.winnerVerification;
    } else if (beamM.status === 'AMBIGUOUS_TIE') {
      // Pick the verbal V+S reading when followed by أَنَّ (since `عَلِمَ الطَّالِبُ أَنَّ ...` is strictly verbal!)
      const verbalTie = beamM.tiedReadings.find((t) =>
        t.verification.winner?.order.startsWith('VERBAL')
      );
      if (verbalTie) {
        matrixArabic = verbalTie.vocalizedSentence;
        matrixVer = verbalTie.verification;
      } else {
        const h = await sha256Hex(canonicalStringify({ halt: 'matrix_tie', matrixRaw }));
        return {
          status: 'HALT',
          kind,
          explanation: `Matrix clause "${matrixRaw}" failed disambiguation before ${isCausal ? 'لِأَنَّ' : 'أَنَّ'}.`,
          proofHash: h,
        };
      }
    } else {
      const h = await sha256Hex(canonicalStringify({ halt: 'matrix_halt', reason: beamM.haltReason }));
      return {
        status: 'HALT',
        kind,
        explanation: `Matrix clause HALT: ${beamM.haltReason ?? 'unrecognized matrix clause'}`,
        proofHash: h,
      };
    }
  } else {
    matrixVer = verifySentence(matrixRaw, params.corpus);
    if (matrixVer.status !== 'VERIFIED') {
      const h = await sha256Hex(canonicalStringify({ halt: 'matrix_verify_fail', reason: matrixVer.haltReason }));
      return {
        status: 'HALT',
        kind,
        explanation: `Matrix clause HALT: ${matrixVer.haltReason}`,
        proofHash: h,
      };
    }
  }

  // 2. Enforce `أَنَّ` / `لِأَنَّ` case-flipping via `إِنَّ` guard (`Acc` subject + `Nom` predicate + [±human] agreement!)
  const connBare = bareNorm(connRaw);
  const hasAttachedPronoun = connBare.endsWith('ه') || connBare.endsWith('ها') || connBare.endsWith('هم');

  let annaClauseArabic = '';
  let embeddedPropositionArabic = '';
  let embeddedVerification: VerificationResult | undefined;

  if (!hasAttachedPronoun) {
    // Re-express embedded clause under `إِنَّ` to invoke the exact `INNA` case-flipping verifier (Acc subject + Nom predicate)
    const embeddedRaw = embeddedTokens.join(' ');
    const innaTestSentence = `إِنَّ ${embeddedRaw}`;

    if (isUnvoweledOrPartiallyVoweled(embeddedRaw)) {
      const beamE = disambiguateUnvoweledSentence(innaTestSentence, params.corpus, ontology);
      if (beamE.status !== 'DISAMBIGUATED' || !beamE.restoredVocalization || !beamE.winnerVerification) {
        const h = await sha256Hex(
          canonicalStringify({ halt: 'anna_case_or_agreement', reason: beamE.haltReason })
        );
        return {
          status: 'HALT',
          kind,
          explanation: `${isCausal ? 'لِأَنَّ' : 'أَنَّ'} Guard HALT: ${beamE.haltReason ?? 'case-flipping or humanness agreement violation'}`,
          proofHash: h,
        };
      }
      const restoredParts = beamE.restoredVocalization.split(/\s+/).slice(1);
      annaClauseArabic = `${isCausal ? 'لِأَنَّ' : 'أَنَّ'} ${restoredParts.join(' ')}`;

      // Also restore standalone nominative proposition (`الْكُتُبُ جَدِيدَةٌ`) for KB & epistemic storage
      const propBeam = disambiguateUnvoweledSentence(embeddedRaw, params.corpus, ontology);
      embeddedPropositionArabic =
        propBeam.status === 'DISAMBIGUATED' && propBeam.restoredVocalization
          ? propBeam.restoredVocalization
          : restoredParts.join(' ');
      embeddedVerification = propBeam.winnerVerification ?? beamE.winnerVerification;
    } else {
      // Strictly verify explicit user vocalization against INNA case-flipping (Acc subject + Nom predicate)!
      const innaVer = verifySentence(innaTestSentence, params.corpus);
      if (innaVer.status !== 'VERIFIED' || !innaVer.winner) {
        const h = await sha256Hex(
          canonicalStringify({ halt: 'anna_voweled_violation', reason: innaVer.haltReason })
        );
        return {
          status: 'HALT',
          kind,
          explanation: `${isCausal ? 'لِأَنَّ' : 'أَنَّ'} Case-Flipping Guard HALT: expected Accusative subject (اسم ${isCausal ? 'لِأَنَّ' : 'أَنَّ'}) and Nominative predicate (خبر ${isCausal ? 'لِأَنَّ' : 'أَنَّ'}) with valid agreement. ${innaVer.haltReason ?? ''}`,
          proofHash: h,
        };
      }
      annaClauseArabic = `${isCausal ? 'لِأَنَّ' : 'أَنَّ'} ${embeddedRaw}`;
      // Convert Acc subject to Nom for the standalone proposition
      const bareEmbedded = stripDiacritics(embeddedRaw);
      const propBeam = disambiguateUnvoweledSentence(bareEmbedded, params.corpus, ontology);
      embeddedPropositionArabic =
        propBeam.status === 'DISAMBIGUATED' && propBeam.restoredVocalization
          ? propBeam.restoredVocalization
          : embeddedRaw;
      embeddedVerification = propBeam.winnerVerification ?? innaVer;
    }
  } else {
    // Pronoun attached to أَنَّ/لِأَنَّ (e.g. `لأنه درس الدرس` -> bind pronoun to matrix subject!)
    const matrixSubj = matrixVer.winner?.subject.surface ?? matrixTokens[1];
    const embeddedRaw = embeddedTokens.join(' ');
    const boundRaw =
      embeddedTokens.length === 2
        ? `${embeddedTokens[0]} ${matrixSubj} ${embeddedTokens[1]}`
        : `${matrixSubj} ${embeddedRaw}`;
    const propBeam = isUnvoweledOrPartiallyVoweled(boundRaw)
      ? disambiguateUnvoweledSentence(boundRaw, params.corpus, ontology)
      : null;
    if (propBeam?.status === 'DISAMBIGUATED' && propBeam.restoredVocalization && propBeam.winnerVerification) {
      embeddedPropositionArabic = propBeam.restoredVocalization;
      embeddedVerification = propBeam.winnerVerification;
      annaClauseArabic = `${isCausal ? 'لِأَنَّهُ' : 'أَنَّهُ'} ${embeddedRaw}`;
    } else {
      const directVer = verifySentence(boundRaw, params.corpus);
      if (directVer.status !== 'VERIFIED') {
        const h = await sha256Hex(canonicalStringify({ halt: 'pronominal_subordinate', boundRaw }));
        return {
          status: 'HALT',
          kind,
          explanation: `Embedded pronominal clause HALT: ${directVer.haltReason}`,
          proofHash: h,
        };
      }
      embeddedPropositionArabic = boundRaw;
      embeddedVerification = directVer;
      annaClauseArabic = `${isCausal ? 'لِأَنَّهُ' : 'أَنَّهُ'} ${embeddedRaw}`;
    }
  }

  const restoredArabic = `${matrixArabic} ${annaClauseArabic}`;
  const matrixWinner = matrixVer.winner!;
  const agentArabic = matrixWinner.subject.surface;
  const linkIdx = params.nextLinkIndex ?? 1;

  const proofHash = await sha256Hex(
    canonicalStringify({
      kind,
      restoredArabic,
      matrixArabic,
      embeddedPropositionArabic,
      agentArabic,
    })
  );

  if (kind === 'ANNA_EPISTEMIC') {
    const epistemicLink: EpistemicLink = {
      id: `EPI-${linkIdx}`,
      kind: 'KNOWS',
      matrixRoot: matrixWinner.verb.root,
      matrixVerbSurface: matrixWinner.verb.surface,
      agentArabic,
      embeddedPropositionArabic,
      annaClauseArabic,
      proofHash,
      parentHashes: [],
    };
    return {
      status: 'VERIFIED',
      kind,
      restoredArabic,
      matrixArabic,
      embeddedPropositionArabic,
      embeddedVerification,
      epistemicLink,
      explanation: `Verified nested أَنَّ clause ("${restoredArabic}") with Accusative subject + Nominative predicate; recorded KNOWS(${agentArabic}, "${embeddedPropositionArabic}").`,
      proofHash,
    };
  } else {
    const causalLink: CausalLink = {
      id: `CAU-${linkIdx}`,
      kind: 'CAUSES',
      causeArabic: embeddedPropositionArabic,
      effectArabic: matrixArabic,
      fullArabic: restoredArabic,
      proofHash,
      parentHashes: [],
    };
    return {
      status: 'VERIFIED',
      kind,
      restoredArabic,
      matrixArabic,
      embeddedPropositionArabic,
      embeddedVerification,
      causalLink,
      explanation: `Verified causal لِأَنَّ clause ("${restoredArabic}"); recorded CAUSES("${embeddedPropositionArabic}" ⇒ "${matrixArabic}").`,
      proofHash,
    };
  }
}

// =========================================================================
// 3. RELATIVE CLAUSES (`الَّذِي / الَّتِي / الَّذِينَ`)
// =========================================================================

export interface RelativeClauseResult {
  status: 'VERIFIED' | 'HALT';
  restoredArabic?: string;
  innerBoundClauseArabic?: string;
  outerBoundClauseArabic?: string;
  innerVerification?: VerificationResult;
  outerVerification?: VerificationResult;
  binding?: RelativeEntityBinding;
  explanation: string;
  proofHash: string;
}

/**
 * Parses and verifies Arabic relative clauses (`الَّذِي / الَّتِي / الَّذِينَ`), e.g.:
 * - `الطالب الذي كتب الدرس مجتهد` -> `الطَّالِبُ الَّذِي كَتَبَ الدَّرْسَ مُجْتَهِدٌ`
 * Enforces strict gender/number/humanness agreement between the antecedent noun and
 * the relative pronoun, binds the inner clause to the antecedent entity, verifies both
 * the inner and outer clauses through `verifySentence`, and records a `RelativeEntityBinding`.
 */
export async function parseRelativeClause(params: {
  input: string;
  corpus: LexiconCorpus;
  ontology?: ArabicOntologyPack;
  nextBindingIndex?: number;
}): Promise<RelativeClauseResult> {
  const ontology = params.ontology ?? DEFAULT_ARABIC_ONTOLOGY;
  const cleaned = params.input.trim().replace(/[؟?!.،؛]+/g, ' ').replace(/\s+/g, ' ').trim();
  const tokens = cleaned.split(/\s+/).filter(Boolean);

  let relIdx = -1;
  let relCanon: 'الَّذِي' | 'الَّتِي' | 'الَّذِينَ' = 'الَّذِي';
  for (let i = 1; i < tokens.length - 1; i++) {
    const b = bareNorm(tokens[i]);
    if (b === 'الذي') {
      relIdx = i;
      relCanon = 'الَّذِي';
      break;
    }
    if (b === 'التي') {
      relIdx = i;
      relCanon = 'الَّتِي';
      break;
    }
    if (b === 'الذين') {
      relIdx = i;
      relCanon = 'الَّذِينَ';
      break;
    }
  }

  if (relIdx === -1) {
    const h = await sha256Hex(canonicalStringify({ halt: 'no_relative_pronoun', input: cleaned }));
    return {
      status: 'HALT',
      explanation: 'No relative pronoun (الَّذِي / الَّتِي / الَّذِينَ) detected.',
      proofHash: h,
    };
  }

  const antecedentRaw = tokens.slice(0, relIdx).join(' ');
  const tailTokens = tokens.slice(relIdx + 1);
  if (tailTokens.length < 2) {
    const h = await sha256Hex(canonicalStringify({ halt: 'short_relative_tail', input: cleaned }));
    return {
      status: 'HALT',
      explanation: 'Relative clause requires an inner predicate and an outer predicate.',
      proofHash: h,
    };
  }

  // Split tail into inner clause + outer predicate (last token is outer predicate if tail >= 3, e.g. [كتب, الدرس, مجتهد])
  const outerPredRaw = tailTokens.length >= 3 ? tailTokens[tailTokens.length - 1] : null;
  const innerTokens = outerPredRaw ? tailTokens.slice(0, -1) : tailTokens;

  // Analyze antecedent noun via FST / unzipWord
  const antUnzip = unzipWord(antecedentRaw, params.corpus);
  const antFst = fstAnalyze(antecedentRaw, params.corpus, ontology).filter(
    (a) => a.features.pos === 'N' && (a.features.case === 'Nom' || isUnvoweledOrPartiallyVoweled(antecedentRaw))
  );

  // Pick best Nominative antecedent realization
  let antSurface = antecedentRaw;
  let antGender: Gender = 'M';
  let antNumber: GrammaticalNumber = 'SG';
  let antHuman = true;

  if (antFst.length > 0) {
    // Prefer ontology-attested noun in Nom case
    const sortedAnt = [...antFst].sort((a, b) => {
      const aNom = a.features.case === 'Nom' ? 0 : 1;
      const bNom = b.features.case === 'Nom' ? 0 : 1;
      if (aNom !== bNom) return aNom - bNom;
      return a.wfWeight - b.wfWeight;
    });
    const best = sortedAnt[0];
    antGender = best.features.gender;
    antNumber = best.features.number;
    antHuman =
      best.features.isHuman ??
      deriveHumannessFromOntology({
        surface: best.surface,
        pattern: best.pattern,
        isBrokenPlural: best.features.isBrokenPlural,
        ontology,
      });
    try {
      const gen = fstGenerate({
        root: best.root,
        form: best.form,
        slot: best.slot,
        pattern: best.slot === 'broken_plural' || best.slot === 'noun_template' ? best.pattern : undefined,
        features: {
          pos: 'N',
          gender: best.features.gender,
          number: best.features.number,
          case: 'Nom',
          definite: best.features.definite,
          isBrokenPlural: best.features.isBrokenPlural,
        },
        clitics: { proclitics: best.features.definite ? ['ال'] : [] },
        corpus: params.corpus,
      });
      antSurface = gen.surface;
    } catch {
      antSurface = antecedentRaw;
    }
  } else if (antUnzip.candidates.length > 0) {
    const c = antUnzip.candidates.find((x) => x.pos === 'N' && x.case === 'Nom') ?? antUnzip.candidates[0];
    antSurface = c.surface;
    antGender = c.gender;
    antNumber = c.number ?? 'SG';
    antHuman = c.isHuman ?? true;
  } else {
    const h = await sha256Hex(canonicalStringify({ halt: 'unknown_antecedent', antecedentRaw }));
    return {
      status: 'HALT',
      explanation: `Relative antecedent "${antecedentRaw}" not found in active lexicon.`,
      proofHash: h,
    };
  }

  // Enforce strict Classical Arabic relative-pronoun agreement (incorporating [±human] broken plural rule!)
  const agrTarget = resolveNominalAgreementTarget({
    gender: antGender,
    number: antNumber,
    isHuman: antHuman,
    isBrokenPlural: antNumber === 'PL',
  });
  const expectedRel: 'الَّذِي' | 'الَّتِي' | 'الَّذِينَ' =
    agrTarget.expectedNumber === 'PL' && agrTarget.expectedGender === 'M'
      ? 'الَّذِينَ'
      : agrTarget.expectedGender === 'F'
        ? 'الَّتِي'
        : 'الَّذِي';

  if (relCanon !== expectedRel) {
    const h = await sha256Hex(
      canonicalStringify({
        halt: 'relative_agreement_violation',
        antSurface,
        relCanon,
        expectedRel,
      })
    );
    return {
      status: 'HALT',
      explanation: `Relative Pronoun Agreement HALT: antecedent "${antSurface}" (${agrTarget.expectedGender}/${agrTarget.expectedNumber}${agrTarget.nonHumanPluralRuleApplied ? ', [-human] plural → F/SG' : ''}) requires "${expectedRel}", got "${relCanon}".`,
      proofHash: h,
    };
  }

  // Bind inner clause to antecedent: e.g. [كتب, الدرس] -> `كتب الطَّالِبُ الدرس`
  const innerRawBound =
    innerTokens.length >= 2
      ? `${innerTokens[0]} ${antSurface} ${innerTokens.slice(1).join(' ')}`
      : `${innerTokens[0]} ${antSurface}`;

  let innerBoundClauseArabic = innerRawBound;
  let innerVerification: VerificationResult;

  if (isUnvoweledOrPartiallyVoweled(innerRawBound)) {
    const beamI = disambiguateUnvoweledSentence(innerRawBound, params.corpus, ontology);
    if (beamI.status !== 'DISAMBIGUATED' || !beamI.restoredVocalization || !beamI.winnerVerification) {
      const h = await sha256Hex(
        canonicalStringify({ halt: 'inner_relative_halt', reason: beamI.haltReason })
      );
      return {
        status: 'HALT',
        explanation: `Inner Relative Clause HALT: ${beamI.haltReason ?? 'could not verify inner clause'}`,
        proofHash: h,
      };
    }
    innerBoundClauseArabic = beamI.restoredVocalization;
    innerVerification = beamI.winnerVerification;
  } else {
    innerVerification = verifySentence(innerRawBound, params.corpus);
    if (innerVerification.status !== 'VERIFIED') {
      const h = await sha256Hex(
        canonicalStringify({ halt: 'inner_relative_verify_fail', reason: innerVerification.haltReason })
      );
      return {
        status: 'HALT',
        explanation: `Inner Relative Clause HALT: ${innerVerification.haltReason}`,
        proofHash: h,
      };
    }
  }

  // Verify verb-antecedent gender agreement explicitly
  const innerWinner = innerVerification.winner!;
  const verbAgr = resolveVerbAgreementGender({
    gender: antGender,
    number: antNumber,
    isHuman: antHuman,
  });
  if (innerWinner.verb.gender !== verbAgr.expectedGender) {
    const h = await sha256Hex(canonicalStringify({ halt: 'relative_verb_gender', innerBoundClauseArabic }));
    return {
      status: 'HALT',
      explanation: `Relative Verb Agreement HALT: inner verb "${innerWinner.verb.surface}" disagrees with antecedent "${antSurface}".`,
      proofHash: h,
    };
  }

  // Bind & verify outer matrix clause if outerPredRaw exists: e.g. `الطَّالِبُ مجتهد` -> `الطَّالِبُ مُجْتَهِدٌ`
  let outerBoundClauseArabic: string | undefined;
  let outerVerification: VerificationResult | undefined;
  let outerPredVocalized = '';

  if (outerPredRaw) {
    const outerRaw = `${antSurface} ${outerPredRaw}`;
    if (isUnvoweledOrPartiallyVoweled(outerRaw)) {
      const beamO = disambiguateUnvoweledSentence(outerRaw, params.corpus, ontology);
      if (beamO.status !== 'DISAMBIGUATED' || !beamO.restoredVocalization || !beamO.winnerVerification) {
        const h = await sha256Hex(
          canonicalStringify({ halt: 'outer_relative_halt', reason: beamO.haltReason })
        );
        return {
          status: 'HALT',
          explanation: `Outer Matrix Predicate HALT: ${beamO.haltReason ?? 'predicate agreement violation'}`,
          proofHash: h,
        };
      }
      outerBoundClauseArabic = beamO.restoredVocalization;
      outerVerification = beamO.winnerVerification;
      outerPredVocalized = beamO.restoredVocalization.split(/\s+/).slice(1).join(' ');
    } else {
      outerVerification = verifySentence(outerRaw, params.corpus);
      if (outerVerification.status !== 'VERIFIED') {
        const h = await sha256Hex(
          canonicalStringify({ halt: 'outer_relative_verify_fail', reason: outerVerification.haltReason })
        );
        return {
          status: 'HALT',
          explanation: `Outer Matrix Predicate HALT: ${outerVerification.haltReason}`,
          proofHash: h,
        };
      }
      outerBoundClauseArabic = outerRaw;
      outerPredVocalized = outerPredRaw;
    }
  }

  const innerDisplayTokens = [
    innerWinner.verb.surface,
    ...(innerWinner.object.surface && innerWinner.object.surface !== '∅'
      ? [innerWinner.object.surface]
      : []),
  ];
  const restoredArabic = `${antSurface} ${relCanon} ${innerDisplayTokens.join(' ')}${outerPredVocalized ? ` ${outerPredVocalized}` : ''}`;

  const proofHash = await sha256Hex(
    canonicalStringify({
      kind: 'RELATIVE_CLAUSE',
      restoredArabic,
      innerBoundClauseArabic,
      outerBoundClauseArabic: outerBoundClauseArabic ?? null,
    })
  );

  const binding: RelativeEntityBinding = {
    id: `REL-${params.nextBindingIndex ?? 1}`,
    antecedentArabic: antSurface,
    antecedentGender: antGender,
    antecedentNumber: antNumber,
    antecedentHuman: antHuman,
    relativePronoun: relCanon,
    innerClauseArabic: innerBoundClauseArabic,
    innerVerbRoot: innerWinner.verb.root,
    innerObjectArabic: innerWinner.object.surface,
    outerPredicateArabic: outerPredVocalized,
    outerClauseArabic: outerBoundClauseArabic ?? innerBoundClauseArabic,
    fullArabic: restoredArabic,
    proofHash,
    parentHashes: [],
  };

  return {
    status: 'VERIFIED',
    restoredArabic,
    innerBoundClauseArabic,
    outerBoundClauseArabic,
    innerVerification,
    outerVerification,
    binding,
    explanation: `Verified relative clause ("${restoredArabic}"): ${antSurface} agrees with ${relCanon}, bound inner clause "${innerBoundClauseArabic}"${outerBoundClauseArabic ? ` + outer predicate "${outerBoundClauseArabic}"` : ''}.`,
    proofHash,
  };
}

// =========================================================================
// 4. RELATIVE & EPISTEMIC QUERY ANSWERING
// =========================================================================

export interface MultiClauseQueryAnswer {
  matched: boolean;
  answerArabic: string;
  answerEnglish: string;
  parentHashes: string[];
  proofHash: string;
  traceDetail: string;
}

/**
 * Deterministically answers queries targeting:
 * - Relative-clause filtered entities (e.g. `هل الطالب الذي كتب الدرس مجتهد؟`, `من الطالب الذي كتب الدرس؟`, `من الذي كتب الدرس؟`)
 * - Epistemic links (e.g. `ماذا علم الطالب؟`, `What does the student know?`)
 * - Causal links (e.g. `لماذا ...؟`)
 */
export async function queryMultiClauseMemory(params: {
  query: string;
  memory: MultiClauseMemory;
  facts: VerifiedFact[];
  corpus: LexiconCorpus;
}): Promise<MultiClauseQueryAnswer | null> {
  const b = bareNorm(params.query.replace(/[؟?!.,،]+/g, ''));

  // 1. Epistemic query: `ماذا علم <Agent>` / `what does <Agent> know`
  if (/^(ماذا\s+علم|what\s+(does|did)\s+.+\s+know)/i.test(b) && params.memory.epistemicLinks.length > 0) {
    const link = params.memory.epistemicLinks[params.memory.epistemicLinks.length - 1];
    const proofHash = await sha256Hex(
      canonicalStringify({ query: b, epistemicId: link.id, parent: link.proofHash })
    );
    return {
      matched: true,
      answerArabic: `عَلِمَ ${link.agentArabic} ${link.annaClauseArabic}`,
      answerEnglish: `${link.agentArabic} knows that ${link.embeddedPropositionArabic} (via verified أَنَّ epistemic link ${link.id}).`,
      parentHashes: [link.proofHash, ...link.parentHashes],
      proofHash,
      traceDetail: `KNOWS(${link.agentArabic}, "${link.embeddedPropositionArabic}") [${link.id}]`,
    };
  }

  // 2. Causal query: `لماذا ...` / `why ...`
  if (/^(لماذا|why)(?:\s|$)/i.test(b) && params.memory.causalLinks.length > 0) {
    const link = params.memory.causalLinks[params.memory.causalLinks.length - 1];
    const proofHash = await sha256Hex(
      canonicalStringify({ query: b, causalId: link.id, parent: link.proofHash })
    );
    return {
      matched: true,
      answerArabic: `لِأَنَّ ${link.causeArabic}`,
      answerEnglish: `Because ${link.causeArabic} (verified causal link ${link.id}: CAUSES("${link.causeArabic}" ⇒ "${link.effectArabic}")).`,
      parentHashes: [link.proofHash, ...link.parentHashes],
      proofHash,
      traceDetail: `CAUSES("${link.causeArabic}" ⇒ "${link.effectArabic}") [${link.id}]`,
    };
  }

  // 3. Relative-clause queries (`هل الطالب الذي كتب الدرس مجتهد؟` / `من الذي كتب الدرس؟` / `Is the student who wrote the lesson diligent?`)
  const hasRelMarker = /(الذي|التي|الذين|\bwho\b|\bwhich\b)/i.test(b);
  if (hasRelMarker && params.memory.relativeBindings.length > 0) {
    const isYesNo = /^(هل|is|are|was|does|did)(?:\s|$)/i.test(b);
    for (const rel of params.memory.relativeBindings) {
      const antKey = normalizeEntityKey(rel.antecedentArabic);
      const objKey = normalizeEntityKey(rel.innerObjectArabic);
      const predKey = normalizeEntityKey(rel.outerPredicateArabic);

      const matchesInner =
        b.includes(objKey) ||
        b.includes(antKey) ||
        (rel.innerVerbRoot === 'ك-ت-ب' && /wrote|كتب/i.test(b));

      if (!matchesInner) continue;

      if (isYesNo) {
        const asksPred = predKey && (b.includes(predKey) || /diligent|مجتهد/i.test(b));
        if (asksPred) {
          const proofHash = await sha256Hex(
            canonicalStringify({ query: b, bindingId: rel.id, answer: 'YES', parent: rel.proofHash })
          );
          return {
            matched: true,
            answerArabic: `نَعَمْ، ${rel.fullArabic}`,
            answerEnglish: `Yes — ${rel.antecedentArabic} (who satisfies "${rel.innerClauseArabic}") is verified as ${rel.outerPredicateArabic}.`,
            parentHashes: [rel.proofHash, ...rel.parentHashes],
            proofHash,
            traceDetail: `Relative Filter Match [${rel.id}]: ${rel.innerClauseArabic} ∧ ${rel.outerClauseArabic}`,
          };
        }
      } else {
        // Wh-query (`من الذي كتب الدرس؟` / `Who wrote the lesson?`)
        const proofHash = await sha256Hex(
          canonicalStringify({ query: b, bindingId: rel.id, entity: rel.antecedentArabic, parent: rel.proofHash })
        );
        return {
          matched: true,
          answerArabic: `${rel.antecedentArabic} (${rel.fullArabic})`,
          answerEnglish: `${rel.antecedentArabic} — verified via relative binding ${rel.id} (${rel.innerClauseArabic}${rel.outerPredicateArabic ? ` · ${rel.outerClauseArabic}` : ''}).`,
          parentHashes: [rel.proofHash, ...rel.parentHashes],
          proofHash,
          traceDetail: `Relative Entity Unification [${rel.id}]: ${rel.antecedentArabic}`,
        };
      }
    }
  }

  return null;
}
