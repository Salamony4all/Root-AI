import { resolveNominalAgreementTarget, resolveVerbAgreementGender } from './arabicOntology';
import { LexiconCorpus, stripDiacritics } from './lexicon';
import { ClausePhraseParse, parseWithPhraseGrammar, PhraseNode } from './phraseParser';
import { CandidateTuple, unzipSentence, UnzippedToken } from './unzipper';

export type WordOrder =
  | 'VSO'
  | 'VOS'
  | 'NOMINAL_IS_A'
  | 'PREP_IN'
  | 'NEG_VSO'
  | 'NEG_VOS'
  | 'KANA'
  | 'INNA'
  | 'VERBAL_INTRANS'
  | 'VERBAL_CLITIC_OBJ'
  | 'PHRASE_IDAFAH'
  | 'PHRASE_NAT';

export type ClauseType = 'VERBAL' | 'IS_A' | 'IN' | 'NEGATED' | 'KANA' | 'INNA' | 'PHRASE';
export type ClausePolarity = 'POSITIVE' | 'NEGATIVE';
export type HaltCategory =
  | 'UNGRAMMATICAL'
  | 'UNSUPPORTED_CONSTRUCTION'
  | 'OOV_LEXICON'
  | 'AMBIGUOUS_TIE';

export const BASE_ORDER_COST: Record<WordOrder, number> = {
  VSO: 1,
  VOS: 5,
  NOMINAL_IS_A: 1,
  PREP_IN: 1,
  NEG_VSO: 1,
  NEG_VOS: 5,
  KANA: 1,
  INNA: 1,
  VERBAL_INTRANS: 2,
  VERBAL_CLITIC_OBJ: 1,
  PHRASE_IDAFAH: 2,
  PHRASE_NAT: 2,
};

export interface EvaluatedParse {
  id: string;
  order: WordOrder;
  clauseType: ClauseType;
  polarity: ClausePolarity;
  negationParticle?: string;
  baseCost: number;
  cost: number; // finite number when valid, Infinity when rejected
  valid: boolean;
  isWinner: boolean;
  verb: CandidateTuple;
  subject: CandidateTuple;
  object: CandidateTuple;
  violations: string[];
  /** Recursive syntactic phrase tree when parsed via Sprint 3 phrase grammar */
  phraseTree?: PhraseNode;
}

export interface AmbiguityTieReading {
  order: WordOrder;
  sentence: string;
  subject: string;
  object: string;
  verb: string;
  cost: number;
  label: string;
}

export interface VerificationResult {
  sentence: string;
  tokens: UnzippedToken[];
  clauseType: ClauseType;
  polarity: ClausePolarity;
  status: 'VERIFIED' | 'HALT';
  haltReason: string | null;
  /** Additive fine-grained diagnostic taxonomy when status === 'HALT' */
  haltCategory?: HaltCategory;
  /** True when >= 2 valid parses tied at exact minimum Tropical cost (e.g. Maqṣūr identical-gender tie) */
  ambiguityTie?: boolean;
  /** All distinct tied readings when ambiguityTie === true */
    tiedReadings?: AmbiguityTieReading[];
    /** Set when a tie was resolved by direct evidence in the input (e.g. definiteness), not by a coin flip */
    disambiguation?: string;
  evaluatedCount: number;
  survivingCount: number;
  minCost: number;
  parses: EvaluatedParse[];
  winner: EvaluatedParse | null;
  /** Winning recursive phrase tree when available */
  phraseTree?: PhraseNode;
}

/**
 * Evaluates hard syntactic & morphological guards on a 3-slot verbal hypothesis (VSO/VOS/NEG_VSO/NEG_VOS).
 */
function evaluateVerbalGuards(
  order: 'VSO' | 'VOS' | 'NEG_VSO' | 'NEG_VOS',
  verb: CandidateTuple,
  subject: CandidateTuple,
  object: CandidateTuple,
  id: string,
  polarity: ClausePolarity,
  negationParticle?: string
): EvaluatedParse {
  const violations: string[] = [];

  if (verb.pos !== 'V') {
    violations.push(
      `Verb POS violation: "${verb.surface}" (${verb.pattern}) has POS "${verb.pos}", expected "V"`
    );
  }

  if (subject.pos !== 'N') {
    violations.push(
      `Subject POS violation: "${subject.surface}" (${subject.pattern}) has POS "${subject.pos}", expected "N"`
    );
  }

  if (object.pos !== 'N') {
    violations.push(
      `Object POS violation: "${object.surface}" (${object.pattern}) has POS "${object.pos}", expected "N"`
    );
  }

  // Bare construct heads (خمسةُ، أبو) cannot stand as subject/object
  // without their muḍāf ilayh (حَضَرَ خَمْسُ طَالِبَاتٍ is not VSO).
  for (const [roleName, cand] of [['Subject', subject], ['Object', object]] as const) {
    if (cand.role === 'number_construct' || cand.role === 'kinship_construct'
        || (roleName === 'Subject' && /^(ثلاث|أربع|خمس|ست|سبع|ثماني|تسع|عشر)$/.test(stripDiacritics(cand.surface)))
        || (roleName === 'Subject' && (cand.root === 'MA_REL' || cand.pattern === 'REL' || cand.pattern === 'COMP'))) {
      violations.push(
        `${roleName} bare-construct violation: "${cand.surface}" requires a following Genitive muḍāf ilayh.`
      );
    }
  }

  if (/ت[َُ]$/.test(verb.surface.replace(/(هُ|هَا|هُمْ|نِي)$/, ''))) {
    violations.push(`Person-marked verb "${verb.surface}" cannot take an overt subject "${subject.surface}".`);
  }
  const verbTarget = resolveVerbAgreementGender(subject);
  if (verb.gender !== verbTarget.expectedGender) {
    violations.push(
      verbTarget.nonHumanPluralRuleApplied
        ? `Non-human plural verb agreement mismatch: [-human] plural "${subject.surface}" requires Feminine (F) verb, got "${verb.surface}" (${verb.gender})`
        : `Verb-Subject gender mismatch: verb "${verb.surface}" is ${verb.gender}, subject "${subject.surface}" is ${subject.gender}`
    );
  }

  if (subject.case !== 'Nom') {
    violations.push(
      `Subject case violation: "${subject.surface}" has case "${subject.case}", expected "Nom"`
    );
  }

  if (object.case !== 'Acc') {
    violations.push(
      `Object case violation: "${object.surface}" has case "${object.case}", expected "Acc"`
    );
  }

  const bareNeg = negationParticle ? stripDiacritics(negationParticle) : '';
  if (bareNeg === 'لم') {
    if (verb.mood && verb.mood !== 'jussive') {
      violations.push(
        `Jussive mood violation: "${negationParticle}" requires a jussive verb (مجزوم), got "${verb.surface}" (${verb.mood})`
      );
    }
  } else if (bareNeg === 'لن') {
    if (verb.mood && verb.mood !== 'subjunctive') {
      violations.push(
        `Subjunctive mood violation: "${negationParticle}" requires a subjunctive verb (منصوب), got "${verb.surface}" (${verb.mood})`
      );
    }
  } else if (bareNeg === 'ما') {
    if (verb.mood && verb.mood !== 'past') {
      violations.push(
        `Past negation violation: "${negationParticle}" requires a past-tense verb (ماضٍ), got "${verb.surface}" (${verb.mood})`
      );
    }
  } else if (verb.mood === 'jussive' || verb.mood === 'subjunctive') {
    violations.push(
      `Unlicensed verb mood violation: "${verb.surface}" (${verb.mood}) requires a governing particle (لَمْ / لَنْ)`
    );
  }

  // Maqṣūr AMBIGUOUS_TIE Fix: when both nouns carry hidden taqdīrī case with identical
  // gender and humanness (e.g. ضَرَبَ مُوسَى عِيسَى), neither morphology nor agreement
  // distinguishes VSO from VOS, so VSO and VOS MUST tie at identical Tropical cost.
  const isSymmetricMaqsurPair =
    subject.case_type === 'taqdiri' &&
    object.case_type === 'taqdiri' &&
    subject.gender === object.gender &&
    Boolean(subject.isHuman ?? true) === Boolean(object.isHuman ?? true);

  const baseCost = isSymmetricMaqsurPair
    ? polarity === 'NEGATIVE'
      ? BASE_ORDER_COST.NEG_VSO
      : BASE_ORDER_COST.VSO
    : BASE_ORDER_COST[order];
  const valid = violations.length === 0;

  return {
    id,
    order,
    clauseType: polarity === 'NEGATIVE' ? 'NEGATED' : 'VERBAL',
    polarity,
    ...(negationParticle ? { negationParticle } : {}),
    baseCost,
    cost: valid ? baseCost : Infinity,
    valid,
    isWinner: false,
    verb,
    subject,
    object,
    violations,
  };
}

/**
 * Evaluates hard guards for 2-token Nominal IS-A / Property clauses (مبتدأ وخبر).
 * Enforces: Subject POS=N, Predicate POS=N, Subject Case=Nom, Predicate Case=Nom, Gender agreement.
 */
function evaluateNominalIsAGuards(
  subject: CandidateTuple,
  predicate: CandidateTuple,
  id: string
): EvaluatedParse {
  const violations: string[] = [];

  if (subject.pos !== 'N') {
    violations.push(
      `Mubtada (Subject) POS violation: "${subject.surface}" has POS "${subject.pos}", expected "N"`
    );
  }
  if (predicate.pos !== 'N') {
    violations.push(
      `Khabar (Predicate) POS violation: "${predicate.surface}" has POS "${predicate.pos}", expected "N"`
    );
  }
  if (subject.case !== 'Nom') {
    violations.push(
      `Mubtada case violation: "${subject.surface}" has case "${subject.case}", expected "Nom"`
    );
  }
  if (predicate.case !== 'Nom') {
    violations.push(
      `Khabar case violation: "${predicate.surface}" has case "${predicate.case}", expected "Nom"`
    );
  }
  const target = resolveNominalAgreementTarget(subject);
  const predNum = predicate.number ?? 'SG';
  if (target.expectedGender !== predicate.gender) {
    violations.push(
      target.nonHumanPluralRuleApplied
        ? `Non-human plural gender violation: [-human] plural "${subject.surface}" requires Feminine Singular (F/SG) predicate, got "${predicate.surface}" (${predicate.gender}/${predNum})`
        : `Nominal gender mismatch: subject "${subject.surface}" is ${subject.gender}, predicate "${predicate.surface}" is ${predicate.gender}`
    );
  }
  if (target.expectedNumber !== predNum) {
    violations.push(
      target.nonHumanPluralRuleApplied
        ? `Non-human plural number violation: [-human] plural "${subject.surface}" requires Feminine Singular (F/SG) predicate, got "${predicate.surface}" (${predicate.gender}/${predNum})`
        : `Nominal number mismatch: subject "${subject.surface}" is ${subject.number ?? 'SG'}, predicate "${predicate.surface}" is ${predNum}`
    );
  }
  const subjectIsHuman =
    subject.isHuman === true ||
    subject.role === 'doer' ||
    subject.role === 'proper_noun' ||
    subject.pattern === 'فَاعِل';
  const predIsBareMasdar =
    !predicate.definite &&
    (predicate.role === 'action' || predicate.role === 'result') &&
    (predicate.pattern === 'فَعْل' || predicate.pattern === 'فَعَل');
  if (subjectIsHuman && predIsBareMasdar) {
    violations.push(
      `Semantic predication violation: [+human] subject "${subject.surface}" cannot take bare Form I maṣdar "${predicate.surface}" as an IS_A predicate`
    );
  }
  const subjDefinite = subject.definite || Boolean(subject.clitics?.enclitic);
  const predDefinite = predicate.definite || Boolean(predicate.clitics?.enclitic);
  if (subjDefinite && predDefinite) {
    violations.push(
      `Definiteness predication violation: two definite simple nouns ("${subject.surface}" + "${predicate.surface}") form an attributive Naʿt phrase, not an indefinite IS_A predicate`
    );
  }
  if (!subjDefinite && predDefinite) {
    violations.push(
      `Mubtada definiteness violation: bare indefinite subject "${subject.surface}" cannot take definite predicate "${predicate.surface}" in an IS_A clause`
    );
  }

  const copula: CandidateTuple = {
    surface: 'IS_A',
    root: 'IS_A',
    pattern: 'NOMINAL_COPULA',
    pos: 'V',
    gender: subject.gender,
    case: 'None',
    case_type: 'unmarked',
    definite: false,
    role: 'copula',
    gloss: 'Nominal predication IS_A (مبتدأ وخبر)',
  };

  const baseCost = BASE_ORDER_COST.NOMINAL_IS_A;
  const valid = violations.length === 0;

  return {
    id,
    order: 'NOMINAL_IS_A',
    clauseType: 'IS_A',
    polarity: 'POSITIVE',
    baseCost,
    cost: valid ? baseCost : Infinity,
    valid,
    isWinner: false,
    verb: copula,
    subject,
    object: predicate,
    violations,
  };
}

/**
 * Evaluates hard guards for 3-token Prepositional Location/Relation clauses (جار ومجرور):
 * `<Subject (Nom)> فِي <Location (Gen / Diptote)>`.
 */
function evaluatePrepositionalInGuards(
  subject: CandidateTuple,
  prep: CandidateTuple,
  location: CandidateTuple,
  id: string
): EvaluatedParse {
  const violations: string[] = [];

  if (subject.pos !== 'N') {
    violations.push(
      `Subject POS violation: "${subject.surface}" has POS "${subject.pos}", expected "N"`
    );
  }
  if (prep.pos !== 'P' || prep.root !== 'IN') {
    violations.push(
      `Preposition violation: "${prep.surface}" has POS "${prep.pos}", expected preposition "فِي"`
    );
  }
  if (location.pos !== 'N') {
    violations.push(
      `Location POS violation: "${location.surface}" has POS "${location.pos}", expected "N"`
    );
  }
  if (subject.case !== 'Nom') {
    violations.push(
      `Subject case violation: "${subject.surface}" has case "${subject.case}", expected "Nom"`
    );
  }
  if (location.case !== 'Gen') {
    violations.push(
      `Prepositional object case violation: "${location.surface}" has case "${location.case}", expected "Gen" after "فِي"`
    );
  }

  const baseCost = BASE_ORDER_COST.PREP_IN;
  const valid = violations.length === 0;

  return {
    id,
    order: 'PREP_IN',
    clauseType: 'IN',
    polarity: 'POSITIVE',
    baseCost,
    cost: valid ? baseCost : Infinity,
    valid,
    isWinner: false,
    verb: prep,
    subject,
    object: location,
    violations,
  };
}

function rankAndFinalize(
  normalized: string,
  tokens: UnzippedToken[],
  parses: EvaluatedParse[],
  clauseType: ClauseType,
  polarity: ClausePolarity,
  hasNearMissDiagnostics = false
): VerificationResult {
  const surviving = parses.filter((p) => p.valid);
  const minCost = surviving.reduce((acc, p) => Math.min(acc, p.cost), Infinity);

  parses.sort((a, b) => {
    if (a.valid !== b.valid) {
      return a.valid ? -1 : 1;
    }
    if (a.valid && b.valid) {
      if (a.cost !== b.cost) {
        return a.cost - b.cost;
      }
      return a.order === 'VSO' || a.order === 'NEG_VSO' ? -1 : 1;
    }
    if (a.violations.length !== b.violations.length) {
      return a.violations.length - b.violations.length;
    }
    return a.baseCost - b.baseCost;
  });

  if (surviving.length === 0) {
    const haltCategory: HaltCategory =
      parses.length > 0 || hasNearMissDiagnostics
        ? 'UNGRAMMATICAL'
        : 'UNSUPPORTED_CONSTRUCTION';
    return {
      sentence: normalized,
      tokens,
      clauseType,
      polarity,
      status: 'HALT',
      haltCategory,
      haltReason: `All ${parses.length} Cartesian parse hypotheses violated one or more hard syntactic constraints (min cost = ∞).`,
      evaluatedCount: parses.length,
      survivingCount: 0,
      minCost: Infinity,
      parses,
      winner: null,
    };
  }

  const minCostSurvivors = surviving.filter((p) => p.cost === minCost);
  if (minCostSurvivors.length > 1) {
    // Deduplicate tied parses by (order, verb, subject, object)
    const uniqueTies: AmbiguityTieReading[] = [];
    const seenTie = new Set<string>();
    for (const p of minCostSurvivors) {
      const k = `${p.order}|${p.verb.surface}|${p.subject.surface}|${p.object.surface}`;
      if (seenTie.has(k)) continue;
      seenTie.add(k);
      uniqueTies.push({
        order: p.order,
        sentence: normalized,
        subject: p.subject.surface,
        object: p.object.surface,
        verb: p.verb.surface,
        cost: p.cost,
        label: `${p.order}: ${p.subject.surface} (Agent) → ${p.object.surface} (Patient)`,
      });
    }

    if (uniqueTies.length > 1) {
          // Evidence-based resolution: if the input's own definiteness marking picks
          // out exactly one reading (e.g. "الطبيب" vs "طبيب"), use it; otherwise halt.
          const inputTokens = new Set(
            normalized
              .split(/\s+/)
              .map((t) => stripDiacritics(t.replace(/[؟?!.,،:;()«»"']/g, '')).trim())
              .filter(Boolean),
          );
          const supported = uniqueTies.filter(
            (t) => inputTokens.has(stripDiacritics(t.subject)) && inputTokens.has(stripDiacritics(t.object)),
          );
          if (supported.length === 1) {
            const key = `${supported[0].order}|${supported[0].verb}|${supported[0].subject}|${supported[0].object}`;
            const parse = minCostSurvivors.find(
              (p) => `${p.order}|${p.verb.surface}|${p.subject.surface}|${p.object.surface}` === key,
            );
            if (parse) {
              parse.isWinner = true;
              return {
                sentence: normalized,
                tokens,
                clauseType: parse.clauseType,
                polarity,
                status: 'VERIFIED',
                disambiguation: 'input definiteness matches this reading',
                haltReason: null,
                evaluatedCount: parses.length,
                survivingCount: surviving.length,
                minCost,
                parses,
                winner: parse,
              };
            }
          }
          return {
            sentence: normalized,
            tokens,
            clauseType,
            polarity,
            status: 'HALT',
            haltCategory: 'AMBIGUOUS_TIE',
            ambiguityTie: true,
            tiedReadings: uniqueTies,
            haltReason: `AMBIGUOUS_TIE: ${uniqueTies.length} distinct readings tied at minimum Tropical cost ${minCost} (${uniqueTies.map((t) => t.label).join(' vs ')}); Mīzān refuses to guess.`,
            evaluatedCount: parses.length,
            survivingCount: surviving.length,
            minCost,
            parses,
            winner: null,
          };
        }
  }

  let winner = minCostSurvivors[0];
  // Prefer a VALID real verbal parse over an NP_NAT phrase placeholder when both survive
  // with finite cost; NEVER promote an invalid (cost = Infinity) verbal parse to VERIFIED.
  if (winner.clauseType === 'PHRASE' && winner.verb?.root === 'NAT') {
    const verbal = parses
      .filter((p) => p.valid && Number.isFinite(p.cost) && p.clauseType === 'VERBAL' && p.verb?.root && p.verb.root !== 'NAT')
      .sort((a, b) => a.cost - b.cost)[0];
    if (verbal) winner = verbal;
  }
  winner.isWinner = true;

  return {
    sentence: normalized,
    tokens,
    clauseType: winner.clauseType,
    polarity,
    status: 'VERIFIED',
    haltReason: null,
    evaluatedCount: parses.length,
    survivingCount: surviving.length,
    minCost,
    parses,
    winner,
  };
}

/**
 * Generalized Classical Arabic Syntactic Verifier supporting:
 * 1. 2-token Nominal IS-A / Property clauses (مبتدأ وخبر)
 * 2. 3-token Prepositional IN clauses (جار ومجرور: S فِي Loc)
 * 3. 3-token Verbal VSO / VOS clauses (Tropical Semiring min, +)
 * 4. 4-token Negated Verbal clauses (لَمْ / لَا + V + S + O)
 */
export function verifySentence(sentence: string, corpus: LexiconCorpus): VerificationResult {
  const normalized = sentence.trim().replace(/\s+/g, ' ');
  const tokens = unzipSentence(normalized, corpus);

  if (tokens.length === 0) {
    return {
      sentence: normalized,
      tokens: [],
      clauseType: 'VERBAL',
      polarity: 'POSITIVE',
      status: 'HALT',
      haltCategory: 'UNSUPPORTED_CONSTRUCTION',
      haltReason:
        'Empty input: enter a Classical Arabic verbal, nominal (IS-A), prepositional (فِي), or negated (لَمْ/لَا) clause.',
      evaluatedCount: 0,
      survivingCount: 0,
      minCost: Infinity,
      parses: [],
      winner: null,
    };
  }

  if (tokens.length < 2) {
    return {
      sentence: normalized,
      tokens,
      clauseType: 'VERBAL',
      polarity: 'POSITIVE',
      status: 'HALT',
      haltCategory: 'UNSUPPORTED_CONSTRUCTION',
      haltReason: `Arity violation: Arabic clause or phrase verification requires at least 2 tokens; received ${tokens.length}.`,
      evaluatedCount: 0,
      survivingCount: 0,
      minCost: Infinity,
      parses: [],
      winner: null,
    };
  }

  const missingTokens = tokens.filter((t) => t.candidates.length === 0);
  if (missingTokens.length > 0) {
    const names = missingTokens.map((t) => `"${t.surface}"`).join(', ');
    return {
      sentence: normalized,
      tokens,
      clauseType: 'VERBAL',
      polarity: 'POSITIVE',
      status: 'HALT',
      haltCategory: 'OOV_LEXICON',
      haltReason: `Lexical OOV halt: token ${names} produced 0 morphological candidates in the active corpus.`,
      evaluatedCount: 0,
      survivingCount: 0,
      minCost: Infinity,
      parses: [],
      winner: null,
    };
  }

  const finalizePhraseGrammar = (): VerificationResult => {
    const pg = parseWithPhraseGrammar(tokens);
    let pSeq = 1;
    const mapped: EvaluatedParse[] = pg.parses.map((cp: ClausePhraseParse) => {
      let order: WordOrder = 'VSO';
      let clauseType: ClauseType = 'VERBAL';
      switch (cp.kind) {
        case 'KANA':
          order = 'KANA';
          clauseType = 'KANA';
          break;
        case 'INNA':
          order = 'INNA';
          clauseType = 'INNA';
          break;
        case 'NOMINAL':
          order = 'NOMINAL_IS_A';
          clauseType = 'IS_A';
          break;
        case 'PREP_CLAUSE':
          order = 'PREP_IN';
          clauseType = 'IN';
          break;
        case 'VERBAL_VSO':
          order = cp.polarity === 'NEGATIVE' ? 'NEG_VSO' : 'VSO';
          clauseType = cp.polarity === 'NEGATIVE' ? 'NEGATED' : 'VERBAL';
          break;
        case 'VERBAL_VOS':
          order = cp.polarity === 'NEGATIVE' ? 'NEG_VOS' : 'VOS';
          clauseType = cp.polarity === 'NEGATIVE' ? 'NEGATED' : 'VERBAL';
          break;
        case 'VERBAL_CLITIC_OBJ':
          order = 'VERBAL_CLITIC_OBJ';
          clauseType = cp.polarity === 'NEGATIVE' ? 'NEGATED' : 'VERBAL';
          break;
        case 'VERBAL_INTRANS':
          order = 'VERBAL_INTRANS';
          clauseType = cp.polarity === 'NEGATIVE' ? 'NEGATED' : 'VERBAL';
          break;
        case 'PHRASE_IDAFAH':
          order = 'PHRASE_IDAFAH';
          clauseType = 'PHRASE';
          break;
        case 'PHRASE_NAT':
          order = 'PHRASE_NAT';
          clauseType = 'PHRASE';
          break;
      }

      return {
        id: `P${pSeq++}`,
        order,
        clauseType,
        polarity: cp.polarity,
        ...(cp.negationParticle ? { negationParticle: cp.negationParticle } : {}),
        baseCost: BASE_ORDER_COST[order],
        cost: cp.cost,
        valid: cp.valid,
        isWinner: false,
        verb: cp.verb,
        subject: cp.subject,
        object: cp.object,
        violations: cp.violations,
        phraseTree: cp.tree,
      };
    });

    const surviving = mapped.filter((p) => p.valid);
    const defaultClauseType: ClauseType =
      surviving[0]?.clauseType ?? mapped[0]?.clauseType ?? 'VERBAL';
    const defaultPolarity: ClausePolarity =
      surviving[0]?.polarity ?? mapped[0]?.polarity ?? 'POSITIVE';

    const finalized = rankAndFinalize(
      normalized,
      tokens,
      mapped,
      defaultClauseType,
      defaultPolarity,
      pg.diagnostics.length > 0
    );

    if (finalized.status === 'HALT' && pg.diagnostics.length > 0 && mapped.length === 0) {
      finalized.haltReason = pg.diagnostics[0];
    }
    if (finalized.winner?.phraseTree) {
      finalized.phraseTree = finalized.winner.phraseTree;
    }
    return finalized;
  };

  // Clause Coordination (العطف بين الجمل: ثم / و) with optional pro-drop shared subject
  const conjIdx = tokens.findIndex(
    (t, idx) =>
      idx >= 2 &&
      idx < tokens.length - 1 &&
      t.candidates.some((c) => c.pos === 'OP' && c.operatorFamily === 'CONJ' && c.root !== 'EXCEPT')
  );
  if (conjIdx !== -1) {
    const leftSurface = tokens
      .slice(0, conjIdx)
      .map((t) => t.surface)
      .join(' ');
    const rightTokens = tokens.slice(conjIdx + 1);
    const leftRes = verifySentence(leftSurface, corpus);
    if (leftRes.status !== 'VERIFIED' || !leftRes.winner) {
      return {
        ...leftRes,
        sentence: normalized,
        tokens,
      };
    }

    const leftSubj = leftRes.winner.subject;
    if (rightTokens.length === 1) {
      const verbTarget = resolveVerbAgreementGender(leftSubj);
      const expectedNum = verbTarget.nonHumanPluralRuleApplied
        ? 'SG'
        : leftSubj.number ?? 'SG';
      const validRightVerbs = rightTokens[0].candidates.filter((c) => {
        if (c.pos !== 'V') return false;
        if (c.mood === 'jussive' || c.mood === 'subjunctive') return false;
        if (c.gender !== verbTarget.expectedGender) return false;
        if (c.number && c.number !== expectedNum) return false;
        return true;
      });
      if (validRightVerbs.length > 0) {
        return {
          ...leftRes,
          sentence: normalized,
          tokens,
          evaluatedCount: leftRes.evaluatedCount + rightTokens[0].candidates.length,
        };
      }
      return {
        sentence: normalized,
        tokens,
        clauseType: leftRes.clauseType,
        polarity: leftRes.polarity,
        status: 'HALT',
        haltCategory: 'UNGRAMMATICAL',
        haltReason: `Coordinated pro-drop verb agreement violation: "${rightTokens[0].surface}" does not agree with shared subject "${leftSubj.surface}" (${verbTarget.expectedGender}/${expectedNum}).`,
        evaluatedCount: leftRes.evaluatedCount + rightTokens[0].candidates.length,
        survivingCount: 0,
        minCost: Infinity,
        parses: leftRes.parses,
        winner: null,
      };
    }

    const rightSurface = rightTokens.map((t) => t.surface).join(' ');
    const rightRes = verifySentence(rightSurface, corpus);
    if (rightRes.status === 'VERIFIED' && rightRes.winner) {
      return {
        ...leftRes,
        sentence: normalized,
        tokens,
        evaluatedCount: leftRes.evaluatedCount + rightRes.evaluatedCount,
      };
    }

    // Pro-drop multi-token second clause (e.g. ثُمَّ قَرَأَ الْكِتَابَ / ثُمَّ ذَهَبَ إِلَى الْمَدْرَسَةِ)
    if (rightTokens[0].candidates.some((c) => c.pos === 'V')) {
      const proDropSurface = [
        rightTokens[0].surface,
        leftSubj.surface,
        ...rightTokens.slice(1).map((t) => t.surface),
      ].join(' ');
      const proDropRes = verifySentence(proDropSurface, corpus);
      if (proDropRes.status === 'VERIFIED' && proDropRes.winner) {
        return {
          ...leftRes,
          sentence: normalized,
          tokens,
          evaluatedCount:
            leftRes.evaluatedCount + rightRes.evaluatedCount + proDropRes.evaluatedCount,
        };
      }
      return {
        sentence: normalized,
        tokens,
        clauseType: leftRes.clauseType,
        polarity: leftRes.polarity,
        status: 'HALT',
        haltCategory:
          proDropRes.haltCategory === 'UNGRAMMATICAL' || rightRes.haltCategory === 'UNGRAMMATICAL'
            ? 'UNGRAMMATICAL'
            : rightRes.haltCategory ?? 'UNGRAMMATICAL',
        haltReason:
          proDropRes.haltReason ??
          rightRes.haltReason ??
          `Coordinated clause "${rightSurface}" failed syntactic verification.`,
        evaluatedCount:
          leftRes.evaluatedCount + rightRes.evaluatedCount + proDropRes.evaluatedCount,
        survivingCount: 0,
        minCost: Infinity,
        parses: [...leftRes.parses, ...proDropRes.parses],
        winner: null,
      };
    }

    return {
      ...rightRes,
      sentence: normalized,
      tokens,
    };
  }

  // Detect Sprint 3 operators (Kāna / Inna / Relative / Demonstrative), multi-token clauses (>4), or clitic-attached objects/prepositions
  const startsWithOperator = tokens[0].candidates.some(
    (c) => c.pos === 'OP' && (c.operatorFamily === 'KANA' || c.operatorFamily === 'INNA')
  );
  const hasRelativePronoun = tokens.some((t) =>
    t.candidates.some((c) => c.pos === 'OP' && c.operatorFamily === 'REL')
  );
  const hasDemonstrative = tokens.some((t) =>
    t.candidates.some((c) => c.pos === 'OP' && c.operatorFamily === 'DEM')
  );
  const hasCliticObjectOrPrep = tokens.some((t) =>
    t.candidates.some(
      (c) => (c.pos === 'V' && Boolean(c.clitics?.enclitic)) || Boolean(c.clitics?.hasPrepositionProclitic)
    )
  );

  const startsWithInterrogativeOrImperative = tokens[0].candidates.some(
    (c) =>
      c.pattern === 'INTERROG' ||
      c.mood === 'imperative' ||
      ['WHO_Q','WHAT_Q','WHAT','WHEN_Q','WHERE_Q','HOW_Q','WHY_Q','HOW_MANY_Q'].includes(c.root)
  );
  if (
    startsWithOperator ||
    startsWithInterrogativeOrImperative ||
    hasRelativePronoun ||
    hasDemonstrative ||
    hasCliticObjectOrPrep ||
    tokens.length > 4
  ) {
    return finalizePhraseGrammar();
  }

  const parses: EvaluatedParse[] = [];
  let seq = 1;

  // MODE 1: 2-Token Clauses & Phrases
  if (tokens.length === 2) {
    const [t0, t1] = tokens;
    const t0IsVerbOnly = t0.candidates.every((c) => c.pos === 'V');
    const bothDefiniteNouns =
      t0.candidates.some((c) => c.pos === 'N' && (c.definite || Boolean(c.clitics?.enclitic))) &&
      t1.candidates.some((c) => c.pos === 'N' && (c.definite || Boolean(c.clitics?.enclitic))) &&
      !t1.candidates.some((c) => c.pos === 'N' && !c.definite && !c.clitics?.enclitic);

    // Intransitive V + S (e.g. يَصِلُ الطَّالِبُ) or Definite + Definite Na't (الطَّالِبُ الْمُجْتَهِدُ)
    if (t0IsVerbOnly || bothDefiniteNouns) {
      return finalizePhraseGrammar();
    }

    for (const c0 of t0.candidates) {
      for (const c1 of t1.candidates) {
        parses.push(evaluateNominalIsAGuards(c0, c1, `P${seq++}`));
      }
    }
    const nominalRes = rankAndFinalize(normalized, tokens, parses, 'IS_A', 'POSITIVE');
    if (nominalRes.status === 'VERIFIED') {
      return nominalRes;
    }
    // Fallback to phrase grammar for 2-token Iḍāfah (e.g. كِتَابُ الطَّالِبِ) or V+S
    const phraseRes = finalizePhraseGrammar();
    return phraseRes.status === 'VERIFIED' || phraseRes.evaluatedCount > 0 ? phraseRes : nominalRes;
  }

  // MODE 2: 4-Token Clauses (Classic Negated لَمْ/لَا + V + S + O OR Composable Phrase Clauses)
  if (tokens.length === 4) {
    const [tNeg, t0, t1, t2] = tokens;
    const negCand = tNeg.candidates.find((c) => c.pos === 'NEG');
    if (negCand) {
      const negOrders: Array<'NEG_VSO' | 'NEG_VOS'> = ['NEG_VSO', 'NEG_VOS'];
      for (const order of negOrders) {
        for (const c0 of t0.candidates) {
          for (const c1 of t1.candidates) {
            for (const c2 of t2.candidates) {
              const verb = c0;
              const subject = order === 'NEG_VSO' ? c1 : c2;
              const object = order === 'NEG_VSO' ? c2 : c1;
              parses.push(
                evaluateVerbalGuards(
                  order,
                  verb,
                  subject,
                  object,
                  `P${seq++}`,
                  'NEGATIVE',
                  tNeg.surface
                )
              );
            }
          }
        }
      }
      const negRes = rankAndFinalize(normalized, tokens, parses, 'NEGATED', 'NEGATIVE');
      if (negRes.status === 'VERIFIED' || negRes.ambiguityTie) {
        return negRes;
      }
      const phraseFallback = finalizePhraseGrammar();
      return phraseFallback.status === 'VERIFIED' ? phraseFallback : negRes;
    }

    // 4-token non-negated clauses (e.g. V + S + PP, V + S + Iḍāfah, NP_NAT + Pred, etc.)
    return finalizePhraseGrammar();
  }

  // MODE 3: 3-Token Prepositional IN Clause (جار ومجرور: S فِي Location)
  const [t0, t1, t2] = tokens;
  const isPrepInClause = t1.candidates.some((c) => c.pos === 'P' && c.root === 'IN');
  if (isPrepInClause) {
    for (const c0 of t0.candidates) {
      for (const c1 of t1.candidates) {
        for (const c2 of t2.candidates) {
          parses.push(evaluatePrepositionalInGuards(c0, c1, c2, `P${seq++}`));
        }
      }
    }
    const prepRes = rankAndFinalize(normalized, tokens, parses, 'IN', 'POSITIVE');
    if (prepRes.status === 'VERIFIED' || prepRes.ambiguityTie) return prepRes;
    const phraseFallback = finalizePhraseGrammar();
    return phraseFallback.status === 'VERIFIED' ? phraseFallback : prepRes;
  }

  // Check if token 0 has NO verb candidate at all -> nominal/phrase 3-token clause (e.g. كِتَابُ الطَّالِبِ جَدِيدٌ / الطَّالِبُ الْمُجْتَهِدُ نَاجِحٌ)
  const t0HasVerb = t0.candidates.some((c) => c.pos === 'V');
  if (!t0HasVerb) {
    return finalizePhraseGrammar();
  }

  // MODE 4: Standard 3-Token Transitive Verbal Clause (VSO / VOS)
  const orders: Array<'VSO' | 'VOS'> = ['VSO', 'VOS'];
  for (const order of orders) {
    for (const c0 of t0.candidates) {
      for (const c1 of t1.candidates) {
        for (const c2 of t2.candidates) {
          const verb = c0;
          const subject = order === 'VSO' ? c1 : c2;
          const object = order === 'VSO' ? c2 : c1;
          parses.push(evaluateVerbalGuards(order, verb, subject, object, `P${seq++}`, 'POSITIVE'));
        }
      }
    }
  }

  const verbalRes = rankAndFinalize(normalized, tokens, parses, 'VERBAL', 'POSITIVE');
  if (verbalRes.status === 'VERIFIED' || verbalRes.ambiguityTie) {
    return verbalRes;
  }

  // Fallback for 3-token V + NP_IDAFAH / V + NP_NAT intransitive (e.g. يَصِلُ طَالِبُ الْعِلْمِ)
  // Guard: do NOT override genuine VSO/VOS agreement HALT (like كَتَبَتْ الطَّالِبُ الدَّرْسَ) unless phrase parser finds a valid parse!
  const phraseFallback = finalizePhraseGrammar();
  return phraseFallback.status === 'VERIFIED' ? phraseFallback : verbalRes;
}
