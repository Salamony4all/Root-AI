import { VerifiedFact } from './factStore';
import { inflectEntityForCase, normalizeEntityKey } from './generalReasoner';
import { Gender, LexiconCorpus } from './lexicon';
import { SynthesizedAnswerItem } from './synthesizer';
import { stripDiacritics, synthesizeWord } from './unzipper';

export type NlgFocusMode = 'neutral' | 'causal' | 'participial';

export interface AnaphoraBinding {
  language: 'AR' | 'EN';
  pronoun: string;
  referent: string;
  gender: Gender;
  animacy: 'animate' | 'inanimate';
}

export interface NlgLinearization {
  mode: NlgFocusMode;
  modeLabel: string;
  arabicText: string;
  englishText: string;
  connectives: string[];
  anaphora: AnaphoraBinding[];
  premiseIds: string[];
  appliedRuleIds: string[];
  proofHash: string;
  isDerived: boolean;
}

interface EnglishVerbLexeme {
  root: string;
  past: string;
  present: string;
  base: string;
  participle: string;
}

const ENGLISH_VERB_LEXEMES: ReadonlyArray<EnglishVerbLexeme> = [
  { root: 'ض-ر-ب', past: 'struck', present: 'strikes', base: 'strike', participle: 'struck' },
  { root: 'ك-ت-ب', past: 'wrote', present: 'writes', base: 'write', participle: 'written' },
  { root: 'ع-ل-م', past: 'knows', present: 'knows', base: 'know', participle: 'known' },
  { root: 'د-ر-س', past: 'studied', present: 'studies', base: 'study', participle: 'studied' },
  { root: 'ط-ل-ب', past: 'sought', present: 'seeks', base: 'seek', participle: 'sought' },
  { root: 'ف-ل-ق', past: 'split', present: 'splits', base: 'split', participle: 'split' },
  { root: 'س-ل-م', past: 'spared', present: 'spares', base: 'spare', participle: 'spared' },
  { root: 'أ-ذ-ى', past: 'harmed', present: 'harms', base: 'harm', participle: 'harmed' },
];

interface EntityDiscourseInfo {
  arabicBase: string;
  englishDefinite: string;
  englishIndefinite: string;
  gender: Gender;
  animacy: 'animate' | 'inanimate';
  isProper: boolean;
}

const ENTITY_DISCOURSE_MAP: Record<string, EntityDiscourseInfo> = {
  موسى: {
    arabicBase: 'مُوسَى',
    englishDefinite: 'Musa',
    englishIndefinite: 'Musa',
    gender: 'M',
    animacy: 'animate',
    isProper: true,
  },
  عيسى: {
    arabicBase: 'عِيسَى',
    englishDefinite: 'Isa',
    englishIndefinite: 'Isa',
    gender: 'M',
    animacy: 'animate',
    isProper: true,
  },
  سلمى: {
    arabicBase: 'سَلْمَى',
    englishDefinite: 'Salma',
    englishIndefinite: 'Salma',
    gender: 'F',
    animacy: 'animate',
    isProper: true,
  },
  طالب: {
    arabicBase: 'طَالِب',
    englishDefinite: 'the student',
    englishIndefinite: 'a student',
    gender: 'M',
    animacy: 'animate',
    isProper: false,
  },
  درس: {
    arabicBase: 'دَرْس',
    englishDefinite: 'the lesson',
    englishIndefinite: 'a lesson',
    gender: 'M',
    animacy: 'inanimate',
    isProper: false,
  },
  فلق: {
    arabicBase: 'فَلَق',
    englishDefinite: 'the dawn',
    englishIndefinite: 'a dawn',
    gender: 'M',
    animacy: 'inanimate',
    isProper: false,
  },
  كاتب: {
    arabicBase: 'كَاتِب',
    englishDefinite: 'the writer',
    englishIndefinite: 'a writer',
    gender: 'M',
    animacy: 'animate',
    isProper: false,
  },
  عالم: {
    arabicBase: 'عَالِم',
    englishDefinite: 'the scholar',
    englishIndefinite: 'a scholar',
    gender: 'M',
    animacy: 'animate',
    isProper: false,
  },
  انسان: {
    arabicBase: 'إِنْسَان',
    englishDefinite: 'the human',
    englishIndefinite: 'a human',
    gender: 'M',
    animacy: 'animate',
    isProper: false,
  },
  مسقط: {
    arabicBase: 'مَسْقَط',
    englishDefinite: 'Muscat',
    englishIndefinite: 'Muscat',
    gender: 'M',
    animacy: 'inanimate',
    isProper: true,
  },
  عمان: {
    arabicBase: 'عُمَان',
    englishDefinite: 'Oman',
    englishIndefinite: 'Oman',
    gender: 'M',
    animacy: 'inanimate',
    isProper: true,
  },
};

function canonicalLookupKey(surface: string): string {
  return normalizeEntityKey(surface).replace(/[إأآٱ]/g, 'ا');
}

export function resolveEntityDiscourse(
  surface: string,
  gender: Gender,
  definite: boolean
): EntityDiscourseInfo {
  const key = canonicalLookupKey(surface);
  const found = ENTITY_DISCOURSE_MAP[key];
  if (found) {
    return found;
  }
  return {
    arabicBase: surface,
    englishDefinite: definite ? surface : surface,
    englishIndefinite: surface,
    gender,
    animacy: 'inanimate',
    isProper: false,
  };
}

function getEnglishEntityPhrase(
  surface: string,
  gender: Gender,
  definite: boolean,
  asPredicate = false
): string {
  const info = resolveEntityDiscourse(surface, gender, definite);
  if (info.isProper) {
    return info.englishDefinite;
  }
  if (asPredicate && !definite) {
    return info.englishIndefinite;
  }
  return definite ? info.englishDefinite : info.englishIndefinite;
}

function getEnglishSubjectPronoun(gender: Gender, animacy: 'animate' | 'inanimate'): string {
  if (animacy === 'inanimate') return 'it';
  return gender === 'F' ? 'she' : 'he';
}

function getEnglishObjectPronoun(gender: Gender, animacy: 'animate' | 'inanimate'): string {
  if (animacy === 'inanimate') return 'it';
  return gender === 'F' ? 'her' : 'him';
}

function getArabicBecausePronoun(gender: Gender): string {
  return gender === 'F' ? 'لِأَنَّهَا' : 'لِأَنَّهُ';
}

function getArabicObjectSuffix(gender: Gender): string {
  return gender === 'F' ? 'هَا' : 'هُ';
}

/**
 * Attaches an Arabic enclitic object pronoun (ـهُ / ـهَا) to a past verb cleanly:
 * - Converts final alif maqsura (ى) to regular alif (ا) before suffix (e.g. أَذَى -> أَذَاهُ)
 * - Keeps feminine تْ / ضَرَبَتْ -> ضَرَبَتْهُ / ضَرَبَتْهَا
 */
function attachArabicObjectPronoun(verbSurface: string, objGender: Gender): string {
  const suffix = getArabicObjectSuffix(objGender);
  const trimmed = verbSurface.trim();
  if (trimmed.endsWith('ى')) {
    return `${trimmed.slice(0, -1)}ا${suffix}`.normalize('NFC');
  }
  return `${trimmed}${suffix}`.normalize('NFC');
}

function capitalize(text: string): string {
  if (!text) return text;
  return text[0].toUpperCase() + text.slice(1);
}

function getVerbLexeme(verbRoot: string, corpus: LexiconCorpus): EnglishVerbLexeme {
  const found = ENGLISH_VERB_LEXEMES.find((v) => v.root === verbRoot);
  if (found) return found;
  const rootMeaning =
    corpus.roots.find((r) => r.root === verbRoot)?.core_meaning.split('/')[0].trim() ?? verbRoot;
  return {
    root: verbRoot,
    past: rootMeaning,
    present: rootMeaning,
    base: rootMeaning,
    participle: `${rootMeaning}ed`,
  };
}

function linearizeFactEnglish(
  fact: VerifiedFact,
  corpus: LexiconCorpus,
  overrides?: { subjectText?: string; objectText?: string }
): string {
  const subj =
    overrides?.subjectText ??
    getEnglishEntityPhrase(fact.subject, fact.subjectGender, fact.subjectDefinite, false);

  if (fact.verbRoot === 'IS_A') {
    const pred =
      overrides?.objectText ??
      getEnglishEntityPhrase(fact.object, fact.objectGender, fact.objectDefinite, true);
    return `${subj} is ${pred}`;
  }

  if (fact.verbRoot === 'IN') {
    const loc =
      overrides?.objectText ??
      getEnglishEntityPhrase(fact.object, fact.objectGender, fact.objectDefinite, false);
    return `${subj} is in ${loc}`;
  }

  const lex = getVerbLexeme(fact.verbRoot, corpus);
  const obj =
    overrides?.objectText ??
    getEnglishEntityPhrase(fact.object, fact.objectGender, fact.objectDefinite, false);

  if (fact.polarity === 'NEGATIVE') {
    return `${subj} did not ${lex.base} ${obj}`;
  }
  return `${subj} ${lex.past} ${obj}`;
}

/**
 * Synthesizes a Classical Arabic passive participle (اسم مفعول — pattern مَفْعُول)
 * inflected for nominative predicate agreement (مَضْرُوبٌ / مَضْرُوبَةٌ).
 */
function synthesizePassiveParticiple(
  verbRoot: string,
  patientGender: Gender,
  corpus: LexiconCorpus
): string | null {
  const rootEntry = corpus.roots.find((r) => r.root === verbRoot);
  const maf3ool = corpus.patterns.find(
    (p) => p.pos === 'N' && (p.pattern === 'مَفْعُول' || p.role === 'patient')
  );
  if (!rootEntry || !maf3ool) return null;
  const synth = synthesizeWord(rootEntry, maf3ool);
  const stem = synth.word;
  if (patientGender === 'F') {
    return `${stem}َةٌ`.normalize('NFC');
  }
  return `${stem}\u064C`.normalize('NFC');
}

/**
 * Orders a 2-premise transitive chain (IS_A or IN) so premise1.subject matches the conclusion subject
 * and premise1.object bridges to premise2.subject.
 */
function orderTransitivePremises(
  premises: VerifiedFact[],
  conclusion: VerifiedFact
): [VerifiedFact, VerifiedFact] | null {
  if (premises.length < 2) return null;
  const conclSubjKey = canonicalLookupKey(conclusion.subject);
  const conclObjKey = canonicalLookupKey(conclusion.object);

  const first = premises.find((p) => canonicalLookupKey(p.subject) === conclSubjKey);
  const second = premises.find(
    (p) => p !== first && canonicalLookupKey(p.object) === conclObjKey
  );
  if (first && second) {
    return [first, second];
  }
  return [premises[0], premises[1]];
}

/**
 * Deterministic Fluency Linearizer (ZERO-LLM):
 * Reads a verified deduction proof tree (premise facts -> applied Horn rules -> conclusion)
 * and synthesizes fluent, proof-sealed Classical Arabic AND English explanations across 3 Focus Modes:
 *   1. Neutral Active
 *   2. Causal Explanation (with لِأَنَّ / Because connectives + Arabic & English Anaphora)
 *   3. Participial / State (مَفْعُول passive state e.g. مُوسَى مَضْرُوبٌ / "Musa is struck.")
 */
export function linearizeDeduction(
  item: SynthesizedAnswerItem,
  corpus: LexiconCorpus,
  mode: NlgFocusMode
): NlgLinearization {
  const { deduction, parentFacts, generatedSentence, displayAnswer, deductionCertificate } = item;
  const fact = deduction.fact;
  const isBooleanYes = deduction.deducedRole === 'entailment';
  const isDerived = Boolean(deduction.derivedFrom);
  const premiseIds = parentFacts.map((p) => p.id);
  const appliedRuleIds = [...deductionCertificate.appliedRuleIds];
  const proofHash = deductionCertificate.deductionHash;

  // MODE 1: NEUTRAL ACTIVE
  if (mode === 'neutral') {
    const enClause = linearizeFactEnglish(fact, corpus);
    const englishText = isBooleanYes
      ? `Yes, ${enClause}.`
      : `${capitalize(enClause)}.`;

    return {
      mode: 'neutral',
      modeLabel: 'Neutral Active',
      arabicText: displayAnswer,
      englishText,
      connectives: [],
      anaphora: [],
      premiseIds,
      appliedRuleIds,
      proofHash,
      isDerived,
    };
  }

  // MODE 3: PARTICIPIAL / STATE FOCUS
  if (mode === 'participial') {
    const anaphora: AnaphoraBinding[] = [];
    const connectives: string[] = [];

    if (fact.verbRoot === 'IS_A') {
      const enSubj = getEnglishEntityPhrase(
        fact.subject,
        fact.subjectGender,
        fact.subjectDefinite
      );
      const enPred = getEnglishEntityPhrase(
        fact.object,
        fact.objectGender,
        fact.objectDefinite,
        true
      );
      return {
        mode: 'participial',
        modeLabel: 'Participial / State',
        arabicText: `${isBooleanYes ? 'نَعَمْ، ' : ''}${generatedSentence}`,
        englishText: `${capitalize(enSubj)} is categorized as ${enPred}.`,
        connectives,
        anaphora,
        premiseIds,
        appliedRuleIds,
        proofHash,
        isDerived,
      };
    }

    if (fact.verbRoot === 'IN') {
      const enSubj = getEnglishEntityPhrase(
        fact.subject,
        fact.subjectGender,
        fact.subjectDefinite
      );
      const enLoc = getEnglishEntityPhrase(fact.object, fact.objectGender, fact.objectDefinite);
      return {
        mode: 'participial',
        modeLabel: 'Participial / State',
        arabicText: `${isBooleanYes ? 'نَعَمْ، ' : ''}${generatedSentence}`,
        englishText: `${capitalize(enSubj)} is located in ${enLoc}.`,
        connectives,
        anaphora,
        premiseIds,
        appliedRuleIds,
        proofHash,
        isDerived,
      };
    }

    // Verbal fact -> Passive Participle (مَفْعُول): e.g. مُوسَى مَضْرُوبٌ / "Musa is struck."
    const patientNom = inflectEntityForCase(
      fact.object,
      fact.objectRoot,
      fact.objectPattern,
      fact.objectDefinite,
      fact.objectCaseType,
      'Nom',
      corpus
    );
    const participleAr = synthesizePassiveParticiple(fact.verbRoot, fact.objectGender, corpus);
    const lex = getVerbLexeme(fact.verbRoot, corpus);
    const patientEn = getEnglishEntityPhrase(
      fact.object,
      fact.objectGender,
      fact.objectDefinite
    );

    const arabicState = participleAr
      ? `${patientNom} ${participleAr}`
      : generatedSentence;
    const englishState = `${capitalize(patientEn)} is ${lex.participle}.`;

    return {
      mode: 'participial',
      modeLabel: 'Participial / State',
      arabicText: isBooleanYes ? `نَعَمْ، ${arabicState}` : arabicState,
      englishText: englishState,
      connectives: [],
      anaphora: [],
      premiseIds,
      appliedRuleIds,
      proofHash,
      isDerived,
    };
  }

  // MODE 2: CAUSAL EXPLANATION (with لِأَنَّ / Because + Gender/Animacy Anaphora!)
  const connectives: string[] = [];
  const anaphora: AnaphoraBinding[] = [];

  // Case 2A: Direct (non-derived) verified fact
  if (!isDerived || parentFacts.length === 0) {
    const enClause = linearizeFactEnglish(fact, corpus);
    return {
      mode: 'causal',
      modeLabel: 'Causal Explanation',
      arabicText: `${displayAnswer} (ثَابِتٌ مُبَاشَرَةً فِي السِّجِلِّ الْمُوَثَّقِ ${fact.id})`,
      englishText: `Directly verified in the knowledge base (${fact.id}): ${enClause}.`,
      connectives: [],
      anaphora: [],
      premiseIds,
      appliedRuleIds,
      proofHash,
      isDerived: false,
    };
  }

  // Case 2B: Multi-premise Ontology / Spatial Transitive Chain (IS_A or IN)
  if ((fact.verbRoot === 'IS_A' || fact.verbRoot === 'IN') && parentFacts.length >= 2) {
    const ordered = orderTransitivePremises(parentFacts, fact);
    if (ordered) {
      const [p1, p2] = ordered;
      const subjInfo = resolveEntityDiscourse(
        fact.subject,
        fact.subjectGender,
        fact.subjectDefinite
      );
      const arBecause = getArabicBecausePronoun(fact.subjectGender);
      const enSubjPron = getEnglishSubjectPronoun(subjInfo.gender, subjInfo.animacy);

      // Arabic causal with anaphora:
      // IS_A: مُوسَى إِنْسَانٌ لِأَنَّهُ طَالِبٌ وَالطَّالِبُ إِنْسَانٌ
      // IN:   مُوسَى فِي عُمَانَ لِأَنَّهُ فِي مَسْقَطَ وَمَسْقَطُ فِي عُمَانَ
      const p1TailAr = p1.verbRoot === 'IN' ? `فِي ${p1.object}` : p1.object;
      const arabicCausal = `${isBooleanYes ? 'نَعَمْ، ' : ''}${generatedSentence} ${arBecause} ${p1TailAr} وَ${p2.sentence}`;

      // English causal with anaphora:
      // "Because Musa is a student and the student is a human, he is a human."
      const p1En = linearizeFactEnglish(p1, corpus);
      const p2En = linearizeFactEnglish(p2, corpus);
      const conclEnWithPron = linearizeFactEnglish(fact, corpus, { subjectText: enSubjPron });
      const englishCausal = `Because ${p1En} and ${p2En}, ${conclEnWithPron}.`;

      connectives.push('لِأَنَّ', 'وَ', 'Because', 'and');
      anaphora.push(
        {
          language: 'AR',
          pronoun: fact.subjectGender === 'F' ? 'ـهَا' : 'ـهُ',
          referent: fact.subject,
          gender: fact.subjectGender,
          animacy: subjInfo.animacy,
        },
        {
          language: 'EN',
          pronoun: enSubjPron,
          referent: getEnglishEntityPhrase(fact.subject, fact.subjectGender, fact.subjectDefinite),
          gender: subjInfo.gender,
          animacy: subjInfo.animacy,
        }
      );

      return {
        mode: 'causal',
        modeLabel: 'Causal Explanation',
        arabicText: arabicCausal,
        englishText: englishCausal,
        connectives,
        anaphora,
        premiseIds,
        appliedRuleIds,
        proofHash,
        isDerived: true,
      };
    }
  }

  // Case 2C: Single-premise Verbal Horn Implication (e.g. R1: كَتَبَ -> عَلِمَ, or ضَرَبَ -> أَذَى)
  const premise = parentFacts[0];
  const subjInfo = resolveEntityDiscourse(
    fact.subject,
    fact.subjectGender,
    fact.subjectDefinite
  );
  const objInfo = resolveEntityDiscourse(
    fact.object,
    fact.objectGender,
    fact.objectDefinite
  );

  const sameSubj = canonicalLookupKey(premise.subject) === canonicalLookupKey(fact.subject);
  const sameObj = canonicalLookupKey(premise.object) === canonicalLookupKey(fact.object);

  const arBecause = getArabicBecausePronoun(fact.subjectGender);
  const enSubjPron = getEnglishSubjectPronoun(subjInfo.gender, subjInfo.animacy);
  const enObjPron = getEnglishObjectPronoun(objInfo.gender, objInfo.animacy);

  // Arabic: عَلِمَ الطَّالِبُ الدَّرْسَ لِأَنَّهُ كَتَبَهُ
  let arabicCausal: string;
  if (sameSubj && sameObj) {
    const verbWithObjPron = attachArabicObjectPronoun(premise.verbSurface, fact.objectGender);
    arabicCausal = `${isBooleanYes ? 'نَعَمْ، ' : ''}${generatedSentence} ${arBecause} ${verbWithObjPron}`;
    anaphora.push(
      {
        language: 'AR',
        pronoun: fact.subjectGender === 'F' ? 'ـهَا (subject)' : 'ـهُ (subject)',
        referent: fact.subject,
        gender: fact.subjectGender,
        animacy: subjInfo.animacy,
      },
      {
        language: 'AR',
        pronoun: fact.objectGender === 'F' ? 'ـهَا (object)' : 'ـهُ (object)',
        referent: fact.object,
        gender: fact.objectGender,
        animacy: objInfo.animacy,
      }
    );
  } else {
    arabicCausal = `${isBooleanYes ? 'نَعَمْ، ' : ''}${generatedSentence} لِأَنَّ ${premise.sentence}`;
  }

  // English: "Because the student wrote the lesson, he knows it."
  const premiseEn = linearizeFactEnglish(premise, corpus);
  const conclEn = linearizeFactEnglish(fact, corpus, {
    ...(sameSubj ? { subjectText: enSubjPron } : {}),
    ...(sameObj ? { objectText: enObjPron } : {}),
  });
  const englishCausal = `Because ${premiseEn}, ${conclEn}.`;

  connectives.push('لِأَنَّ', 'Because');
  if (sameSubj) {
    anaphora.push({
      language: 'EN',
      pronoun: enSubjPron,
      referent: getEnglishEntityPhrase(fact.subject, fact.subjectGender, fact.subjectDefinite),
      gender: subjInfo.gender,
      animacy: subjInfo.animacy,
    });
  }
  if (sameObj) {
    anaphora.push({
      language: 'EN',
      pronoun: enObjPron,
      referent: getEnglishEntityPhrase(fact.object, fact.objectGender, fact.objectDefinite),
      gender: objInfo.gender,
      animacy: objInfo.animacy,
    });
  }

  return {
    mode: 'causal',
    modeLabel: 'Causal Explanation',
    arabicText: arabicCausal,
    englishText: englishCausal,
    connectives,
    anaphora,
    premiseIds,
    appliedRuleIds,
    proofHash,
    isDerived: true,
  };
}

/**
 * Computes all 3 deterministic NLG focus modes (Neutral Active, Causal Explanation, Participial / State)
 * for a synthesized answer so the UI Focus Mode Toggle switches instantaneously with zero recomputation.
 */
export function linearizeAllModes(
  item: SynthesizedAnswerItem,
  corpus: LexiconCorpus
): Record<NlgFocusMode, NlgLinearization> {
  return {
    neutral: linearizeDeduction(item, corpus, 'neutral'),
    causal: linearizeDeduction(item, corpus, 'causal'),
    participial: linearizeDeduction(item, corpus, 'participial'),
  };
}

/**
 * Convenience helper to linearize a directly verified statement (from the Verifier or UX Bridge)
 * into Neutral Active, Causal Explanation, and Participial/State forms.
 */
export function linearizeVerifiedFact(
  fact: VerifiedFact,
  corpus: LexiconCorpus
): Record<NlgFocusMode, NlgLinearization> {
  const enClause = linearizeFactEnglish(fact, corpus);
  const isNeg = fact.polarity === 'NEGATIVE';

  // Neutral
  const neutral: NlgLinearization = {
    mode: 'neutral',
    modeLabel: 'Neutral Active',
    arabicText: fact.sentence,
    englishText: `${capitalize(enClause)}.`,
    connectives: [],
    anaphora: [],
    premiseIds: [fact.id],
    appliedRuleIds: [],
    proofHash: fact.proofHash,
    isDerived: false,
  };

  // Causal
  const causal: NlgLinearization = {
    mode: 'causal',
    modeLabel: 'Causal Explanation',
    arabicText: `${fact.sentence} (حَقِيقَةٌ مُوَثَّقَةٌ مُبَاشَرَةً ${fact.id})`,
    englishText: `Verified directly as ${fact.id}: ${enClause}.`,
    connectives: [],
    anaphora: [],
    premiseIds: [fact.id],
    appliedRuleIds: [],
    proofHash: fact.proofHash,
    isDerived: false,
  };

  // Participial / State
  let participialAr = fact.sentence;
  let participialEn = `${capitalize(enClause)}.`;

  if (fact.verbRoot === 'IS_A') {
    const enSubj = getEnglishEntityPhrase(fact.subject, fact.subjectGender, fact.subjectDefinite);
    const enPred = getEnglishEntityPhrase(
      fact.object,
      fact.objectGender,
      fact.objectDefinite,
      true
    );
    participialEn = `${capitalize(enSubj)} holds the type: ${enPred}.`;
  } else if (fact.verbRoot === 'IN') {
    const enSubj = getEnglishEntityPhrase(fact.subject, fact.subjectGender, fact.subjectDefinite);
    const enLoc = getEnglishEntityPhrase(fact.object, fact.objectGender, fact.objectDefinite);
    participialEn = `${capitalize(enSubj)} is located in ${enLoc}.`;
  } else {
    const patientNom = inflectEntityForCase(
      fact.object,
      fact.objectRoot,
      fact.objectPattern,
      fact.objectDefinite,
      fact.objectCaseType,
      'Nom',
      corpus
    );
    const partAr = synthesizePassiveParticiple(fact.verbRoot, fact.objectGender, corpus);
    const lex = getVerbLexeme(fact.verbRoot, corpus);
    const patientEn = getEnglishEntityPhrase(fact.object, fact.objectGender, fact.objectDefinite);
    if (partAr) {
      participialAr = isNeg
        ? `${patientNom} لَيْسَ ${partAr.replace(/\u064C$/, '\u064B')}`
        : `${patientNom} ${partAr}`;
      participialEn = isNeg
        ? `${capitalize(patientEn)} is not ${lex.participle}.`
        : `${capitalize(patientEn)} is ${lex.participle}.`;
    }
  }

  const participial: NlgLinearization = {
    mode: 'participial',
    modeLabel: 'Participial / State',
    arabicText: participialAr,
    englishText: participialEn,
    connectives: [],
    anaphora: [],
    premiseIds: [fact.id],
    appliedRuleIds: [],
    proofHash: fact.proofHash,
    isDerived: false,
  };

  return { neutral, causal, participial };
}

export function stripArabicText(input: string): string {
  return stripDiacritics(input);
}
