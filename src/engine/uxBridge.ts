import { VerifiedFact } from './factStore';
import {
  computeInferenceClosure,
  DerivedFact,
  HornRule,
  InferenceClosureResult,
} from './generalReasoner';
import { Gender, LexiconCorpus } from './lexicon';
import {
  linearizeAllModes,
  linearizeVerifiedFact,
  NlgFocusMode,
  NlgLinearization,
} from './nlg';
import { PipelineRunResult, ProofCache, runVerificationPipeline } from './proof';
import { QAPipelineResult, runSymbolicQA } from './synthesizer';
import { stripDiacritics, synthesizeWord } from './unzipper';
import {
  buildDictionaryEnrichedCorpus,
  EXPANDED_BILINGUAL_ENTITIES,
  EXPANDED_BILINGUAL_VERBS,
} from './dictionary';

export interface BilingualVerbEntry {
  root: string;
  englishForms: string[];
  egressPast: string;
  egressPresent: string;
  egressBase: string;
  agentNoun: string;
  patientNoun: string;
}

export interface BilingualEntityEntry {
  id: string;
  englishAliases: string[];
  egressLabel: string;
  egressIndefinite?: string;
  gender: Gender;
  definite: boolean;
  /** Proper/Maqsur/Location/Common non-derived surface */
  properSurface?: string;
  diptote?: boolean;
  isCommon?: boolean;
  /** Or derived (root, pattern) noun synthesized via unzipper.ts */
  root?: string;
  pattern?: string;
}

export const BILINGUAL_VERBS: BilingualVerbEntry[] = [
  {
    root: 'ض-ر-ب',
    englishForms: ['struck', 'strike', 'strikes', 'hit', 'hits', 'beat', 'beats'],
    egressPast: 'struck',
    egressPresent: 'strikes',
    egressBase: 'strike',
    agentNoun: 'striker',
    patientNoun: 'struck person',
  },
  {
    root: 'ك-ت-ب',
    englishForms: ['wrote', 'write', 'writes', 'authored', 'author', 'authors'],
    egressPast: 'wrote',
    egressPresent: 'writes',
    egressBase: 'write',
    agentNoun: 'writer',
    patientNoun: 'written work',
  },
  {
    root: 'ع-ل-م',
    englishForms: ['knows', 'know', 'knew', 'learned', 'learn', 'learns'],
    egressPast: 'knows',
    egressPresent: 'knows',
    egressBase: 'know',
    agentNoun: 'knower',
    patientNoun: 'known object',
  },
  {
    root: 'د-ر-س',
    englishForms: ['studied', 'study', 'studies'],
    egressPast: 'studied',
    egressPresent: 'studies',
    egressBase: 'study',
    agentNoun: 'studier',
    patientNoun: 'studied subject',
  },
  {
    root: 'ط-ل-ب',
    englishForms: ['sought', 'seek', 'seeks', 'requested', 'request', 'requests'],
    egressPast: 'sought',
    egressPresent: 'seeks',
    egressBase: 'seek',
    agentNoun: 'seeker',
    patientNoun: 'sought object',
  },
  {
    root: 'ف-ل-ق',
    englishForms: ['split', 'splits', 'cleaved', 'cleave', 'cleaves'],
    egressPast: 'split',
    egressPresent: 'splits',
    egressBase: 'split',
    agentNoun: 'splitter',
    patientNoun: 'split object',
  },
  {
    root: 'س-ل-م',
    englishForms: ['spared', 'spare', 'spares', 'greeted', 'greet', 'greets'],
    egressPast: 'spared',
    egressPresent: 'spares',
    egressBase: 'spare',
    agentNoun: 'peacekeeper',
    patientNoun: 'spared one',
  },
  {
    root: 'أ-ذ-ى',
    englishForms: ['harmed', 'harm', 'harms', 'hurt', 'hurts', 'injured', 'injure', 'injures'],
    egressPast: 'harmed',
    egressPresent: 'harms',
    egressBase: 'harm',
    agentNoun: 'harmer',
    patientNoun: 'harmed person',
  },
];

export const BILINGUAL_ENTITIES: BilingualEntityEntry[] = [
  {
    id: 'musa',
    englishAliases: ['musa', 'moses'],
    egressLabel: 'Musa',
    gender: 'M',
    definite: true,
    properSurface: 'مُوسَى',
  },
  {
    id: 'isa',
    englishAliases: ['isa', 'jesus'],
    egressLabel: 'Isa',
    gender: 'M',
    definite: true,
    properSurface: 'عِيسَى',
  },
  {
    id: 'salma',
    englishAliases: ['salma'],
    egressLabel: 'Salma',
    gender: 'F',
    definite: true,
    properSurface: 'سَلْمَى',
  },
  {
    id: 'muscat',
    englishAliases: ['muscat'],
    egressLabel: 'Muscat',
    gender: 'M',
    definite: true,
    properSurface: 'مَسْقَط',
    diptote: true,
  },
  {
    id: 'oman',
    englishAliases: ['oman'],
    egressLabel: 'Oman',
    gender: 'M',
    definite: true,
    properSurface: 'عُمَان',
    diptote: true,
  },
  {
    id: 'human-indef',
    englishAliases: ['a human', 'human'],
    egressLabel: 'a human',
    egressIndefinite: 'a human',
    gender: 'M',
    definite: false,
    properSurface: 'إِنْسَان',
    isCommon: true,
  },
  {
    id: 'human-def',
    englishAliases: ['the human'],
    egressLabel: 'the human',
    egressIndefinite: 'a human',
    gender: 'M',
    definite: true,
    properSurface: 'إِنْسَان',
    isCommon: true,
  },
  {
    id: 'student-indef',
    englishAliases: ['a student', 'a seeker'],
    egressLabel: 'a student',
    egressIndefinite: 'a student',
    gender: 'M',
    definite: false,
    root: 'ط-ل-ب',
    pattern: 'فَاعِل',
  },
  {
    id: 'student',
    englishAliases: ['student', 'the student', 'seeker', 'the seeker'],
    egressLabel: 'the student',
    egressIndefinite: 'a student',
    gender: 'M',
    definite: true,
    root: 'ط-ل-ب',
    pattern: 'فَاعِل',
  },
  {
    id: 'lesson',
    englishAliases: ['lesson', 'the lesson', 'a lesson'],
    egressLabel: 'the lesson',
    egressIndefinite: 'a lesson',
    gender: 'M',
    definite: true,
    root: 'د-ر-س',
    pattern: 'فَعْل',
  },
  {
    id: 'dawn',
    englishAliases: ['dawn', 'the dawn'],
    egressLabel: 'the dawn',
    gender: 'M',
    definite: true,
    root: 'ف-ل-ق',
    pattern: 'فَعَل',
  },
  {
    id: 'writer-indef',
    englishAliases: ['a writer', 'an author'],
    egressLabel: 'a writer',
    egressIndefinite: 'a writer',
    gender: 'M',
    definite: false,
    root: 'ك-ت-ب',
    pattern: 'فَاعِل',
  },
  {
    id: 'writer',
    englishAliases: ['writer', 'the writer', 'author', 'the author'],
    egressLabel: 'the writer',
    egressIndefinite: 'a writer',
    gender: 'M',
    definite: true,
    root: 'ك-ت-ب',
    pattern: 'فَاعِل',
  },
  {
    id: 'scholar-indef',
    englishAliases: ['a scholar', 'a knower'],
    egressLabel: 'a scholar',
    egressIndefinite: 'a scholar',
    gender: 'M',
    definite: false,
    root: 'ع-ل-م',
    pattern: 'فَاعِل',
  },
  {
    id: 'scholar',
    englishAliases: ['scholar', 'the scholar', 'knower', 'the knower'],
    egressLabel: 'the scholar',
    egressIndefinite: 'a scholar',
    gender: 'M',
    definite: true,
    root: 'ع-ل-م',
    pattern: 'فَاعِل',
  },
  // Web Source-of-Truth Real-World Gazetteer (grounded dynamically in Arabic Lexicon)
  {
    id: 'cairo',
    englishAliases: ['cairo'],
    egressLabel: 'Cairo',
    gender: 'M',
    definite: true,
    properSurface: 'قَاهِرَة',
    isCommon: true,
  },
  {
    id: 'egypt',
    englishAliases: ['egypt'],
    egressLabel: 'Egypt',
    gender: 'M',
    definite: true,
    properSurface: 'مِصْر',
    diptote: true,
  },
  {
    id: 'riyadh',
    englishAliases: ['riyadh'],
    egressLabel: 'Riyadh',
    gender: 'M',
    definite: true,
    properSurface: 'رِيَاض',
    isCommon: true,
  },
  {
    id: 'saudi-arabia',
    englishAliases: ['saudi arabia'],
    egressLabel: 'Saudi Arabia',
    gender: 'M',
    definite: true,
    properSurface: 'سُعُودِيَّة',
    isCommon: true,
  },
  {
    id: 'baghdad',
    englishAliases: ['baghdad'],
    egressLabel: 'Baghdad',
    gender: 'M',
    definite: true,
    properSurface: 'بَغْدَاد',
    diptote: true,
  },
  {
    id: 'iraq',
    englishAliases: ['iraq'],
    egressLabel: 'Iraq',
    gender: 'M',
    definite: true,
    properSurface: 'عِرَاق',
    isCommon: true,
  },
  {
    id: 'damascus',
    englishAliases: ['damascus'],
    egressLabel: 'Damascus',
    gender: 'M',
    definite: true,
    properSurface: 'دِمَشْق',
    diptote: true,
  },
  {
    id: 'syria',
    englishAliases: ['syria'],
    egressLabel: 'Syria',
    gender: 'M',
    definite: true,
    properSurface: 'سُورِيَا',
  },
  {
    id: 'london',
    englishAliases: ['london'],
    egressLabel: 'London',
    gender: 'M',
    definite: true,
    properSurface: 'لَنْدَن',
    diptote: true,
  },
  {
    id: 'britain',
    englishAliases: ['united kingdom', 'britain', 'england', 'uk'],
    egressLabel: 'United Kingdom',
    gender: 'M',
    definite: true,
    properSurface: 'بِرِيطَانِيَا',
  },
  {
    id: 'paris',
    englishAliases: ['paris'],
    egressLabel: 'Paris',
    gender: 'M',
    definite: true,
    properSurface: 'بَارِيس',
    diptote: true,
  },
  {
    id: 'france',
    englishAliases: ['france'],
    egressLabel: 'France',
    gender: 'M',
    definite: true,
    properSurface: 'فَرَنْسَا',
  },
  {
    id: 'tokyo',
    englishAliases: ['tokyo'],
    egressLabel: 'Tokyo',
    gender: 'M',
    definite: true,
    properSurface: 'طُوكْيُو',
  },
  {
    id: 'japan',
    englishAliases: ['japan'],
    egressLabel: 'Japan',
    gender: 'M',
    definite: true,
    properSurface: 'يَابَان',
    isCommon: true,
  },
  {
    id: 'dubai',
    englishAliases: ['dubai'],
    egressLabel: 'Dubai',
    gender: 'M',
    definite: true,
    properSurface: 'دُبَي',
    diptote: true,
  },
  {
    id: 'uae',
    englishAliases: ['united arab emirates', 'uae'],
    egressLabel: 'United Arab Emirates',
    gender: 'M',
    definite: true,
    properSurface: 'إِمَارَات',
    isCommon: true,
  },
  {
    id: 'asia',
    englishAliases: ['asia', 'western asia', 'middle east'],
    egressLabel: 'Asia',
    gender: 'M',
    definite: true,
    properSurface: 'آسِيَا',
  },
  {
    id: 'africa',
    englishAliases: ['africa', 'north africa'],
    egressLabel: 'Africa',
    gender: 'M',
    definite: true,
    properSurface: 'إِفْرِيقْيَا',
  },
  {
    id: 'europe',
    englishAliases: ['europe', 'western europe'],
    egressLabel: 'Europe',
    gender: 'M',
    definite: true,
    properSurface: 'أُورُوبَّا',
  },
  {
    id: 'socrates',
    englishAliases: ['socrates'],
    egressLabel: 'Socrates',
    gender: 'M',
    definite: true,
    properSurface: 'سُقْرَاط',
    diptote: true,
  },
  {
    id: 'aristotle',
    englishAliases: ['aristotle'],
    egressLabel: 'Aristotle',
    gender: 'M',
    definite: true,
    properSurface: 'أَرِسْطُو',
  },
  {
    id: 'plato',
    englishAliases: ['plato'],
    egressLabel: 'Plato',
    gender: 'M',
    definite: true,
    properSurface: 'أَفْلَاطُون',
    diptote: true,
  },
  {
    id: 'philosopher-indef',
    englishAliases: ['a philosopher', 'philosopher'],
    egressLabel: 'a philosopher',
    egressIndefinite: 'a philosopher',
    gender: 'M',
    definite: false,
    properSurface: 'فَيْلَسُوف',
    isCommon: true,
  },
  {
    id: 'philosopher-def',
    englishAliases: ['the philosopher'],
    egressLabel: 'the philosopher',
    egressIndefinite: 'a philosopher',
    gender: 'M',
    definite: true,
    properSurface: 'فَيْلَسُوف',
    isCommon: true,
  },
];

export interface UxBridgePreset {
  id: string;
  english: string;
  kind: 'STATEMENT' | 'QUESTION';
  label: string;
}

export const UX_BRIDGE_PRESETS: UxBridgePreset[] = [
  {
    id: 'en-musa-is-student',
    english: 'Musa is a student',
    kind: 'STATEMENT',
    label: 'IS-A Nominal Fact',
  },
  {
    id: 'en-student-is-human',
    english: 'The student is a human',
    kind: 'STATEMENT',
    label: 'IS-A Class Hierarchy',
  },
  {
    id: 'en-is-musa-human',
    english: 'Is Musa a human?',
    kind: 'QUESTION',
    label: 'Multi-Hop IS-A Query',
  },
  {
    id: 'en-musa-in-muscat',
    english: 'Musa is in Muscat',
    kind: 'STATEMENT',
    label: 'Spatial IN Fact',
  },
  {
    id: 'en-muscat-in-oman',
    english: 'Muscat is in Oman',
    kind: 'STATEMENT',
    label: 'Spatial IN Containment',
  },
  {
    id: 'en-where-is-musa',
    english: 'Where is Musa?',
    kind: 'QUESTION',
    label: 'Spatial IN Transitive Query',
  },
  {
    id: 'en-student-wrote-lesson',
    english: 'The student wrote the lesson',
    kind: 'STATEMENT',
    label: 'SVO Statement (Triggers R1)',
  },
  {
    id: 'en-who-knows-lesson',
    english: 'Who knows the lesson?',
    kind: 'QUESTION',
    label: 'Causal Anaphora Deduction',
  },
  {
    id: 'en-salma-struck-musa',
    english: 'Salma struck Musa',
    kind: 'STATEMENT',
    label: 'SVO Fem. Agreement',
  },
  {
    id: 'en-musa-did-not-strike-isa',
    english: 'Musa did not strike Isa',
    kind: 'STATEMENT',
    label: 'Negation Guard (لَمْ)',
  },
];

export interface RoleMappingNote {
  slot:
    | 'Verb'
    | 'Subject'
    | 'Object'
    | 'Interrogative'
    | 'MorphRole'
    | 'Predicate'
    | 'Preposition'
    | 'Location'
    | 'Negation';
  english: string;
  arabic: string;
  grammar: string;
}

export interface IngressCompilationResult {
  ok: boolean;
  intent: 'STATEMENT' | 'QUESTION' | 'UNKNOWN';
  englishInput: string;
  arabicIR: string;
  roleMappings: RoleMappingNote[];
  error?: string;
}

export interface EnglishEntailedSummary {
  id: string;
  ruleId: string;
  arabicSentence: string;
  englishSentence: string;
  derivationHash: string;
}

export interface UxBridgePipelineResult {
  englishInput: string;
  ingress: IngressCompilationResult;
  coreMode: 'VERIFIER' | 'REASONER' | 'HALTED_INGRESS';
  verificationRun?: PipelineRunResult;
  committedFactId?: string;
  qaRun?: QAPipelineResult;
  egress: {
    status: 'VERIFIED' | 'DEDUCED' | 'UNKNOWN' | 'HALTED';
    contradictionHalt?: boolean;
    headline: string;
    englishAnswer: string;
    arabicCoreOutput: string;
    proofHash: string | null;
    parentFactHashes: string[];
    appliedRuleIds: string[];
    roleSummary: string[];
    entailedSummaries: EnglishEntailedSummary[];
    diagnostics: string[];
    nlgByMode?: Record<NlgFocusMode, NlgLinearization>;
  };
  executionMs: number;
}

const SUN_LETTERS = new Set<string>([
  'ت', 'ث', 'د', 'ذ', 'ر', 'ز', 'س', 'ش', 'ص', 'ض', 'ط', 'ظ', 'ل', 'ن',
]);

function capitalizeSentence(text: string): string {
  if (!text) return text;
  return text[0].toUpperCase() + text.slice(1);
}

/**
 * Dynamically conjugates an Arabic past verb from (root × gender-matched V pattern)
 * using unzipper.ts so gender agreement is preserved losslessly across EN -> AR ingress.
 */
function synthesizeArabicVerb(
  root: string,
  gender: Gender,
  corpus: LexiconCorpus
): { surface: string; pattern: string } | null {
  const rootEntry = corpus.roots.find((r) => r.root === root);
  if (!rootEntry) return null;
  const preferredRole = rootEntry.verb_class === 'fa3ila' ? 'past_verb_fa3ila' : 'past_verb';
  const patternEntry =
    corpus.patterns.find(
      (p) => p.pos === 'V' && p.gender === gender && p.role === preferredRole
    ) ?? corpus.patterns.find((p) => p.pos === 'V' && p.gender === gender);
  if (!patternEntry) return null;

  const synth = synthesizeWord(rootEntry, patternEntry);
  return {
    surface: synth.word.normalize('NFC'),
    pattern: patternEntry.pattern,
  };
}

/**
 * Dynamically conjugates an Arabic jussive verb (مضارع مجزوم after لَمْ)
 * using the root's jussive_vowel class and subject gender.
 */
function synthesizeArabicJussiveVerb(
  root: string,
  gender: Gender,
  corpus: LexiconCorpus
): { surface: string; pattern: string } | null {
  const rootEntry = corpus.roots.find((r) => r.root === root);
  if (!rootEntry) return null;
  const jussVowel = rootEntry.jussive_vowel ?? 'kasra';
  const roleMap: Record<'kasra' | 'damma' | 'fatha', string> = {
    kasra: 'jussive_verb_i',
    damma: 'jussive_verb_u',
    fatha: 'jussive_verb_a',
  };
  const preferredRole = roleMap[jussVowel];
  const patternEntry =
    corpus.patterns.find(
      (p) => p.pos === 'V' && p.gender === gender && p.role === preferredRole
    ) ??
    corpus.patterns.find(
      (p) => p.pos === 'V' && p.gender === gender && p.role.startsWith('jussive_verb')
    );
  if (!patternEntry) return null;

  const synth = synthesizeWord(rootEntry, patternEntry);
  return {
    surface: synth.word.normalize('NFC'),
    pattern: patternEntry.pattern,
  };
}

/**
 * Dynamically inflects an Arabic nominal entity with definite الـ (and sun-letter shadda)
 * or indefinite tanwīn, handling Maqsur (taqdīrī), Diptote (ممنوع من الصرف), and Common nouns.
 */
function synthesizeArabicEntity(
  entity: BilingualEntityEntry,
  targetCase: 'Nom' | 'Acc' | 'Gen',
  corpus: LexiconCorpus
): { surface: string; grammar: string } | null {
  if (entity.properSurface) {
    if (entity.diptote) {
      const base = entity.properSurface.replace(/[\u064B-\u0650]$/, '');
      const vowel = targetCase === 'Nom' ? '\u064F' : '\u064E';
      return {
        surface: `${base}${vowel}`.normalize('NFC'),
        grammar: `${entity.gender} · ${targetCase} (diptote / ممنوع من الصرف)`,
      };
    }
    if (entity.isCommon) {
      const base = entity.properSurface.replace(/[\u064B-\u0650]$/, '');
      if (entity.definite) {
        const first = base[0];
        const pref = first && SUN_LETTERS.has(first) ? `ال${first}\u0651${base.slice(1)}` : `ال${base}`;
        const vowel = targetCase === 'Nom' ? '\u064F' : targetCase === 'Acc' ? '\u064E' : '\u0650';
        return {
          surface: `${pref}${vowel}`.normalize('NFC'),
          grammar: `Common Noun · ${entity.gender} · ${targetCase} (definite)`,
        };
      }
      const tanwin = targetCase === 'Nom' ? '\u064C' : targetCase === 'Acc' ? '\u064B' : '\u064D';
      return {
        surface: `${base}${tanwin}`.normalize('NFC'),
        grammar: `Common Noun · ${entity.gender} · ${targetCase} (indefinite tanwīn)`,
      };
    }
    return {
      surface: entity.properSurface.normalize('NFC'),
      grammar: `${entity.gender} · ${targetCase} (taqdīrī Maqsur)`,
    };
  }

  if (!entity.root || !entity.pattern) return null;
  const rootEntry = corpus.roots.find((r) => r.root === entity.root);
  const patternEntry = corpus.patterns.find(
    (p) => p.pattern === entity.pattern && p.pos === 'N'
  );
  if (!rootEntry || !patternEntry) return null;

  const synth = synthesizeWord(rootEntry, patternEntry);
  let form = synth.word;
  if (entity.definite) {
    const first = form[0];
    form = first && SUN_LETTERS.has(first) ? `ال${first}\u0651${form.slice(1)}` : `ال${form}`;
    const vowel = targetCase === 'Nom' ? '\u064F' : targetCase === 'Acc' ? '\u064E' : '\u0650';
    return {
      surface: `${form}${vowel}`.normalize('NFC'),
      grammar: `${entity.root} × ${entity.pattern} · ${entity.gender} · ${targetCase} (explicit)`,
    };
  }
  const tanwin = targetCase === 'Nom' ? '\u064C' : targetCase === 'Acc' ? '\u064B' : '\u064D';
  return {
    surface: `${form}${tanwin}`.normalize('NFC'),
    grammar: `${entity.root} × ${entity.pattern} · ${entity.gender} · ${targetCase} (indefinite)`,
  };
}

function findEnglishVerb(word: string, corpus: LexiconCorpus): BilingualVerbEntry | null {
  const lower = word.toLowerCase().trim();
  const allVerbs = [...BILINGUAL_VERBS, ...EXPANDED_BILINGUAL_VERBS];
  const direct = allVerbs.find(
    (v) =>
      v.englishForms.includes(lower) && corpus.roots.some((r) => r.root === v.root)
  );
  if (direct) return direct;

  // Extensible fallback: match custom corpus roots by core_meaning
  const customRoot = corpus.roots.find((r) =>
    r.core_meaning
      .toLowerCase()
      .split(/[\s/,]+/)
      .some((m) => m === lower || `${m}s` === lower || `${m}ed` === lower)
  );
  if (customRoot) {
    return {
      root: customRoot.root,
      englishForms: [lower],
      egressPast: lower,
      egressPresent: lower,
      egressBase: customRoot.core_meaning.split('/')[0].trim(),
      agentNoun: `${customRoot.core_meaning.split('/')[0].trim()} agent`,
      patientNoun: `${customRoot.core_meaning.split('/')[0].trim()} patient`,
    };
  }
  return null;
}

function findEnglishEntity(phrase: string): BilingualEntityEntry | null {
  const normalized = phrase.toLowerCase().replace(/\s+/g, ' ').trim();
  return (
    BILINGUAL_ENTITIES.find((e) => e.englishAliases.includes(normalized)) ??
    EXPANDED_BILINGUAL_ENTITIES.find((e) => e.englishAliases.includes(normalized)) ??
    null
  );
}

/**
 * Translates an Arabic entity surface from the core back into English using the bilingual dictionary.
 */
export function translateArabicEntityToEnglish(
  arabicSurface: string,
  preferIndefinite = false
): string {
  const stripped = stripDiacritics(arabicSurface).replace(/[إأآٱ]/g, 'ا');
  const strippedNoAl = stripped.replace(/^ال/, '');
  for (const e of [...BILINGUAL_ENTITIES, ...EXPANDED_BILINGUAL_ENTITIES]) {
    if (e.properSurface) {
      const targetNorm = stripDiacritics(e.properSurface).replace(/[إأآٱ]/g, 'ا');
      if (targetNorm === stripped || targetNorm === strippedNoAl) {
        if (e.id === 'human-indef' || e.id === 'human-def') {
          return preferIndefinite ? 'a human' : stripped.startsWith('ال') ? 'the human' : 'a human';
        }
        if (e.id === 'philosopher-indef' || e.id === 'philosopher-def') {
          return preferIndefinite
            ? 'a philosopher'
            : stripped.startsWith('ال')
              ? 'the philosopher'
              : 'a philosopher';
        }
        return e.egressLabel;
      }
    }
  }
  if (stripped === 'الانسان') return 'the human';
  if (stripped === 'انسان') return preferIndefinite ? 'a human' : 'a human';
  if (stripped === 'مسقط') return 'Muscat';
  if (stripped === 'عمان') return 'Oman';
  if (stripped === 'الطالب') return 'the student';
  if (stripped === 'طالب') return preferIndefinite ? 'a student' : 'the student';
  if (stripped === 'الدرس' || stripped === 'درس') return 'the lesson';
  if (stripped === 'الفلق' || stripped === 'فلق') return 'the dawn';
  if (stripped === 'الكاتب') return 'the writer';
  if (stripped === 'كاتب') return preferIndefinite ? 'a writer' : 'the writer';
  if (stripped === 'العالم') return 'the scholar';
  if (stripped === 'عالم') return preferIndefinite ? 'a scholar' : 'the scholar';
  if (stripped === 'الضارب' || stripped === 'ضارب') return 'the striker';
  if (stripped === 'المضروب' || stripped === 'مضروب') return 'the struck person';
  if (stripped === 'مجتهدا' || stripped === 'مجتهد' || stripped === 'المجتهد') return 'diligent';
  if (stripped === 'ناجحا' || stripped === 'ناجح' || stripped === 'الناجح') return 'successful';
  if (stripped === 'جديد' || stripped === 'جديدا' || stripped === 'الجديد') return 'new';
  if (stripped === 'الحق' || stripped === 'حق') return 'the truth';
  if (stripped === 'الكتاب' || stripped === 'كتاب') return 'the book';
  if (stripped === 'العلم' || stripped === 'علم') return 'knowledge';
  if (stripped === 'المعلم' || stripped === 'معلم') return 'the teacher';
  if (stripped === 'الحكم' || stripped === 'حكم') return 'the ruling';
  return arabicSurface;
}

export function translateArabicTripleToEnglish(
  verbRoot: string,
  subjectArabic: string,
  objectArabic: string,
  corpus: LexiconCorpus,
  polarity: 'POSITIVE' | 'NEGATIVE' = 'POSITIVE'
): string {
  const subjEn = translateArabicEntityToEnglish(subjectArabic, false);
  if (verbRoot === 'IS_A') {
    const predEn = translateArabicEntityToEnglish(objectArabic, true);
    return capitalizeSentence(`${subjEn} is ${predEn}`);
  }
  if (verbRoot === 'ك-و-ن') {
    const predEn = translateArabicEntityToEnglish(objectArabic, true);
    return capitalizeSentence(
      polarity === 'NEGATIVE' ? `${subjEn} was not ${predEn}` : `${subjEn} was ${predEn}`
    );
  }
  if (verbRoot === 'INNA') {
    const predEn = translateArabicEntityToEnglish(objectArabic, true);
    return capitalizeSentence(`Indeed, ${subjEn} is ${predEn}`);
  }
  if (verbRoot === 'IN') {
    const locEn = translateArabicEntityToEnglish(objectArabic, false);
    return capitalizeSentence(`${subjEn} is in ${locEn}`);
  }
  if (verbRoot === 'ق-و-ل') {
    const objEn = translateArabicEntityToEnglish(objectArabic, false);
    return capitalizeSentence(
      polarity === 'NEGATIVE' ? `${subjEn} did not say ${objEn}` : `${subjEn} said ${objEn}`
    );
  }

  const verbEntry =
    BILINGUAL_VERBS.find((v) => v.root === verbRoot) ??
    EXPANDED_BILINGUAL_VERBS.find((v) => v.root === verbRoot);
  const objEn = translateArabicEntityToEnglish(objectArabic, false);

  if (polarity === 'NEGATIVE') {
    const baseWord =
      verbEntry?.egressBase ??
      corpus.roots.find((r) => r.root === verbRoot)?.core_meaning.split('/')[0].trim() ??
      verbRoot;
    return capitalizeSentence(`${subjEn} did not ${baseWord} ${objEn}`);
  }

  const verbWord =
    verbEntry?.egressPast ??
    corpus.roots.find((r) => r.root === verbRoot)?.core_meaning.split('/')[0].trim() ??
    verbRoot;
  return capitalizeSentence(`${subjEn} ${verbWord} ${objEn}`);
}

/**
 * INGRESS ADAPTER: Deterministically compiles English SVO, IS-A, IN, Negation, and Wh/Boolean/Spatial/Role
 * queries into lossless, vocalized Classical Arabic IR preserving Subject=Nom, Object=Acc,
 * Location=Gen/Diptote, Jussive Negation, and Verb-Subject gender agreement.
 */
export function compileEnglishToArabicIR(
  rawEnglish: string,
  corpus: LexiconCorpus
): IngressCompilationResult {
  const trimmed = rawEnglish.trim();
  if (!trimmed) {
    return {
      ok: false,
      intent: 'UNKNOWN',
      englishInput: '',
      arabicIR: '',
      roleMappings: [],
      error:
        'Enter an English statement or question (e.g. "Musa is a student", "Musa is in Muscat", "Is Musa a human?", or "Where is Musa?").',
    };
  }

  const isQuestion =
    trimmed.endsWith('?') || /^(who|what|where|does|did|is)\b/i.test(trimmed);
  const clean = trimmed.replace(/[?.!,]+$/g, '').replace(/\s+/g, ' ').trim();

  // Pattern 0: Spatial Query — "Where is <Entity>?"
  const whereMatch = clean.match(/^where\s+is\s+(.+)$/i);
  if (whereMatch) {
    const subjText = whereMatch[1].trim();
    const subj = findEnglishEntity(subjText);
    if (!subj) {
      return {
        ok: false,
        intent: 'QUESTION',
        englishInput: trimmed,
        arabicIR: '',
        roleMappings: [],
        error: `Unknown entity "${subjText}" in spatial query.`,
      };
    }
    const arSubj = synthesizeArabicEntity(subj, 'Nom', corpus);
    if (!arSubj) {
      return {
        ok: false,
        intent: 'QUESTION',
        englishInput: trimmed,
        arabicIR: '',
        roleMappings: [],
        error: 'Failed to synthesize Arabic IR for spatial query.',
      };
    }
    return {
      ok: true,
      intent: 'QUESTION',
      englishInput: trimmed,
      arabicIR: `أَيْنَ ${arSubj.surface}؟`,
      roleMappings: [
        {
          slot: 'Interrogative',
          english: 'Where is',
          arabic: 'أَيْنَ',
          grammar: 'Spatial Wh-interrogative (queries IN closure)',
        },
        {
          slot: 'Subject',
          english: subjText,
          arabic: arSubj.surface,
          grammar: arSubj.grammar,
        },
      ],
    };
  }

  // Pattern 0B: Boolean Spatial Query — "Is <Subject> in <Location>?"
  const isInQueryMatch = clean.match(/^is\s+(.+?)\s+in\s+(.+)$/i);
  if (isInQueryMatch) {
    const [, subjText, locText] = isInQueryMatch;
    const subj = findEnglishEntity(subjText);
    const loc = findEnglishEntity(locText);
    if (!subj || !loc) {
      return {
        ok: false,
        intent: 'QUESTION',
        englishInput: trimmed,
        arabicIR: '',
        roleMappings: [],
        error: `Unknown lexical item in spatial Boolean query: ${
          !subj ? `subject "${subjText}"` : `location "${locText}"`
        }.`,
      };
    }
    const arSubj = synthesizeArabicEntity(subj, 'Nom', corpus);
    const arLoc = synthesizeArabicEntity(loc, 'Gen', corpus);
    if (!arSubj || !arLoc) {
      return {
        ok: false,
        intent: 'QUESTION',
        englishInput: trimmed,
        arabicIR: '',
        roleMappings: [],
        error: 'Failed to synthesize Arabic IR for spatial Boolean query.',
      };
    }
    return {
      ok: true,
      intent: 'QUESTION',
      englishInput: trimmed,
      arabicIR: `هَلْ ${arSubj.surface} فِي ${arLoc.surface}؟`,
      roleMappings: [
        {
          slot: 'Interrogative',
          english: 'Is',
          arabic: 'هَلْ',
          grammar: 'Boolean entailment particle',
        },
        {
          slot: 'Subject',
          english: subjText,
          arabic: arSubj.surface,
          grammar: arSubj.grammar,
        },
        {
          slot: 'Preposition',
          english: 'in',
          arabic: 'فِي',
          grammar: 'Preposition (حرف جر → requires Gen)',
        },
        {
          slot: 'Location',
          english: locText,
          arabic: arLoc.surface,
          grammar: arLoc.grammar,
        },
      ],
    };
  }

  // Pattern 0C: Boolean IS-A Query — "Is <Subject> <Predicate>?"
  const isAQueryMatch = clean.match(/^is\s+(.+)$/i);
  if (isAQueryMatch) {
    const restWords = isAQueryMatch[1].trim().split(' ');
    let subj: BilingualEntityEntry | null = null;
    let pred: BilingualEntityEntry | null = null;
    let splitAt = -1;

    for (let i = 1; i < restWords.length; i++) {
      const s = findEnglishEntity(restWords.slice(0, i).join(' '));
      const p = findEnglishEntity(restWords.slice(i).join(' '));
      if (s && p) {
        subj = s;
        pred = p;
        splitAt = i;
        break;
      }
    }

    if (!subj || !pred || splitAt === -1) {
      return {
        ok: false,
        intent: 'QUESTION',
        englishInput: trimmed,
        arabicIR: '',
        roleMappings: [],
        error: `Could not resolve subject and predicate in IS-A query "${trimmed}".`,
      };
    }

    const subjText = restWords.slice(0, splitAt).join(' ');
    const predText = restWords.slice(splitAt).join(' ');
    const arSubj = synthesizeArabicEntity(subj, 'Nom', corpus);
    const arPred = synthesizeArabicEntity(pred, 'Nom', corpus);
    if (!arSubj || !arPred) {
      return {
        ok: false,
        intent: 'QUESTION',
        englishInput: trimmed,
        arabicIR: '',
        roleMappings: [],
        error: 'Failed to synthesize Arabic IR for IS-A query.',
      };
    }

    return {
      ok: true,
      intent: 'QUESTION',
      englishInput: trimmed,
      arabicIR: `هَلْ ${arSubj.surface} ${arPred.surface}؟`,
      roleMappings: [
        {
          slot: 'Interrogative',
          english: 'Is',
          arabic: 'هَلْ',
          grammar: 'Boolean IS-A entailment particle',
        },
        {
          slot: 'Subject',
          english: subjText,
          arabic: arSubj.surface,
          grammar: `${arSubj.grammar} (مبتدأ)`,
        },
        {
          slot: 'Predicate',
          english: predText,
          arabic: arPred.surface,
          grammar: `${arPred.grammar} (خبر)`,
        },
      ],
    };
  }

  // Pattern 1: Role Query — "Who is the <striker/struck/writer/knower>?"
  const roleMatch = clean.match(/^who\s+is\s+(?:the\s+)?(.+)$/i);
  if (roleMatch) {
    const nounPhrase = roleMatch[1].trim().toLowerCase();
    for (const v of [...BILINGUAL_VERBS, ...EXPANDED_BILINGUAL_VERBS]) {
      const isAgent =
        nounPhrase === v.agentNoun ||
        (v.root === 'ض-ر-ب' && nounPhrase === 'striker') ||
        (v.root === 'ك-ت-ب' && nounPhrase === 'writer') ||
        (v.root === 'ع-ل-م' && nounPhrase === 'knower');
      const isPatient =
        nounPhrase === v.patientNoun ||
        (v.root === 'ض-ر-ب' && (nounPhrase === 'struck' || nounPhrase === 'struck person')) ||
        (v.root === 'ك-ت-ب' && (nounPhrase === 'written' || nounPhrase === 'written work'));

      if (isAgent || isPatient) {
        const rootEntry = corpus.roots.find((r) => r.root === v.root);
        const patEntry = corpus.patterns.find(
          (p) => p.pos === 'N' && (isAgent ? p.pattern === 'فَاعِل' : p.pattern === 'مَفْعُول')
        );
        if (rootEntry && patEntry) {
          const synth = synthesizeWord(rootEntry, patEntry);
          const first = synth.word[0];
          const definiteForm =
            first && SUN_LETTERS.has(first)
              ? `ال${first}\u0651${synth.word.slice(1)}\u064F`.normalize('NFC')
              : `ال${synth.word}\u064F`.normalize('NFC');
          const arabicIR = `مَنْ ${definiteForm}؟`;
          return {
            ok: true,
            intent: 'QUESTION',
            englishInput: trimmed,
            arabicIR,
            roleMappings: [
              {
                slot: 'Interrogative',
                english: 'Who is',
                arabic: 'مَنْ',
                grammar: 'Role Wh-interrogative',
              },
              {
                slot: 'MorphRole',
                english: `the ${nounPhrase}`,
                arabic: definiteForm,
                grammar: `${v.root} × ${patEntry.pattern} (${isAgent ? 'Agent' : 'Patient'})`,
              },
            ],
          };
        }
      }
    }
  }

  // Pattern 2: Boolean Verbal Entailment — "Does/Did <Subject> <Verb> <Object>?"
  const boolLeadMatch = clean.match(/^(does|did)\s+(.+)$/i);
  if (boolLeadMatch) {
    const [, auxWord, restClause] = boolLeadMatch;
    const clauseWords = restClause.split(' ');
    let bPivot = -1;
    let subj: BilingualEntityEntry | null = null;
    let verb: BilingualVerbEntry | null = null;
    let obj: BilingualEntityEntry | null = null;

    for (let i = 1; i < clauseWords.length - 1; i++) {
      const candidateVerb = findEnglishVerb(clauseWords[i], corpus);
      if (!candidateVerb) continue;
      const candidateSubj = findEnglishEntity(clauseWords.slice(0, i).join(' '));
      const candidateObj = findEnglishEntity(clauseWords.slice(i + 1).join(' '));
      if (candidateSubj && candidateObj) {
        bPivot = i;
        subj = candidateSubj;
        verb = candidateVerb;
        obj = candidateObj;
        break;
      }
    }

    if (bPivot === -1 || !subj || !verb || !obj) {
      return {
        ok: false,
        intent: 'QUESTION',
        englishInput: trimmed,
        arabicIR: '',
        roleMappings: [],
        error: `Could not resolve subject, verb, and object in Boolean query "${trimmed}".`,
      };
    }

    const subjText = clauseWords.slice(0, bPivot).join(' ');
    const verbText = clauseWords[bPivot];
    const objText = clauseWords.slice(bPivot + 1).join(' ');

    const arVerb = synthesizeArabicVerb(verb.root, subj.gender, corpus);
    const arSubj = synthesizeArabicEntity(subj, 'Nom', corpus);
    const arObj = synthesizeArabicEntity(obj, 'Acc', corpus);

    if (!arVerb || !arSubj || !arObj) {
      return {
        ok: false,
        intent: 'QUESTION',
        englishInput: trimmed,
        arabicIR: '',
        roleMappings: [],
        error: 'Failed to synthesize vocalized Arabic IR from active lexicon.',
      };
    }

    const arabicIR = `هَلْ ${arVerb.surface} ${arSubj.surface} ${arObj.surface}؟`;
    return {
      ok: true,
      intent: 'QUESTION',
      englishInput: trimmed,
      arabicIR,
      roleMappings: [
        {
          slot: 'Interrogative',
          english: auxWord,
          arabic: 'هَلْ',
          grammar: 'Boolean entailment particle',
        },
        {
          slot: 'Verb',
          english: verbText,
          arabic: arVerb.surface,
          grammar: `${verb.root} × ${arVerb.pattern} (${subj.gender} agreement)`,
        },
        {
          slot: 'Subject',
          english: subjText,
          arabic: arSubj.surface,
          grammar: arSubj.grammar,
        },
        {
          slot: 'Object',
          english: objText,
          arabic: arObj.surface,
          grammar: arObj.grammar,
        },
      ],
    };
  }

  // Pattern 3: Wh-Object Question — "What/Who did <Subject> <Verb>?"
  const whatObjMatch = clean.match(/^(?:what|who)\s+did\s+(.+?)\s+([a-z]+)$/i);
  if (whatObjMatch) {
    const [, subjText, verbText] = whatObjMatch;
    const subj = findEnglishEntity(subjText);
    const verb = findEnglishVerb(verbText, corpus);

    if (!subj || !verb) {
      return {
        ok: false,
        intent: 'QUESTION',
        englishInput: trimmed,
        arabicIR: '',
        roleMappings: [],
        error: `Unknown lexical item in Wh-Object query: ${
          !subj ? `subject "${subjText}"` : `verb "${verbText}"`
        }.`,
      };
    }

    const arVerb = synthesizeArabicVerb(verb.root, subj.gender, corpus);
    const arSubj = synthesizeArabicEntity(subj, 'Nom', corpus);
    if (!arVerb || !arSubj) {
      return {
        ok: false,
        intent: 'QUESTION',
        englishInput: trimmed,
        arabicIR: '',
        roleMappings: [],
        error: 'Failed to synthesize Arabic IR for Wh-Object question.',
      };
    }

    const arabicIR = `مَاذَا ${arVerb.surface} ${arSubj.surface}؟`;
    return {
      ok: true,
      intent: 'QUESTION',
      englishInput: trimmed,
      arabicIR,
      roleMappings: [
        {
          slot: 'Interrogative',
          english: `${clean.split(' ')[0]} did`,
          arabic: 'مَاذَا',
          grammar: 'Object-slot Wh-interrogative (Acc target)',
        },
        {
          slot: 'Verb',
          english: verbText,
          arabic: arVerb.surface,
          grammar: `${verb.root} × ${arVerb.pattern} (${subj.gender} agreement)`,
        },
        {
          slot: 'Subject',
          english: subjText,
          arabic: arSubj.surface,
          grammar: arSubj.grammar,
        },
      ],
    };
  }

  // Pattern 4: Wh-Subject Question — "Who <Verb> <Object>?"
  const whoSubjMatch = clean.match(/^who\s+([a-z]+)\s+(.+)$/i);
  if (whoSubjMatch) {
    const [, verbText, objText] = whoSubjMatch;
    const verb = findEnglishVerb(verbText, corpus);
    const obj = findEnglishEntity(objText);

    if (!verb || !obj) {
      return {
        ok: false,
        intent: 'QUESTION',
        englishInput: trimmed,
        arabicIR: '',
        roleMappings: [],
        error: `Unknown lexical item in Wh-Subject query: ${
          !verb ? `verb "${verbText}"` : `object "${objText}"`
        }.`,
      };
    }

    const arVerb = synthesizeArabicVerb(verb.root, 'M', corpus);
    const arObj = synthesizeArabicEntity(obj, 'Acc', corpus);
    if (!arVerb || !arObj) {
      return {
        ok: false,
        intent: 'QUESTION',
        englishInput: trimmed,
        arabicIR: '',
        roleMappings: [],
        error: 'Failed to synthesize Arabic IR for Wh-Subject question.',
      };
    }

    const arabicIR = `مَنْ ${arVerb.surface} ${arObj.surface}؟`;
    return {
      ok: true,
      intent: 'QUESTION',
      englishInput: trimmed,
      arabicIR,
      roleMappings: [
        {
          slot: 'Interrogative',
          english: 'Who',
          arabic: 'مَنْ',
          grammar: 'Subject-slot Wh-interrogative (Nom target)',
        },
        {
          slot: 'Verb',
          english: verbText,
          arabic: arVerb.surface,
          grammar: `${verb.root} × ${arVerb.pattern}`,
        },
        {
          slot: 'Object',
          english: objText,
          arabic: arObj.surface,
          grammar: arObj.grammar,
        },
      ],
    };
  }

  if (isQuestion) {
    return {
      ok: false,
      intent: 'QUESTION',
      englishInput: trimmed,
      arabicIR: '',
      roleMappings: [],
      error:
        'Unsupported English question pattern. Try: "Is Musa a human?", "Where is Musa?", "Is Musa in Oman?", "Who knows the lesson?", or "Does the student know the lesson?".',
    };
  }

  // Pattern 5A: Negated Statement — "<Subject> did not <Verb> <Object>" / "<Subject> does not <Verb> <Object>"
  const negMatch = clean.match(/^(.+?)\s+(?:did|does)\s+not\s+([a-z]+)\s+(.+)$/i);
  if (negMatch) {
    const [, subjText, verbText, objText] = negMatch;
    const subj = findEnglishEntity(subjText);
    const verb = findEnglishVerb(verbText, corpus);
    const obj = findEnglishEntity(objText);

    if (!subj || !verb || !obj) {
      return {
        ok: false,
        intent: 'STATEMENT',
        englishInput: trimmed,
        arabicIR: '',
        roleMappings: [],
        error: `Could not resolve negated statement "${trimmed}".`,
      };
    }

    const arJuss = synthesizeArabicJussiveVerb(verb.root, subj.gender, corpus);
    const arSubj = synthesizeArabicEntity(subj, 'Nom', corpus);
    const arObj = synthesizeArabicEntity(obj, 'Acc', corpus);
    if (!arJuss || !arSubj || !arObj) {
      return {
        ok: false,
        intent: 'STATEMENT',
        englishInput: trimmed,
        arabicIR: '',
        roleMappings: [],
        error: 'Failed to synthesize Arabic jussive negation IR.',
      };
    }

    const arabicIR = `لَمْ ${arJuss.surface} ${arSubj.surface} ${arObj.surface}`;
    return {
      ok: true,
      intent: 'STATEMENT',
      englishInput: trimmed,
      arabicIR,
      roleMappings: [
        {
          slot: 'Negation',
          english: 'did not',
          arabic: 'لَمْ',
          grammar: 'Negation particle (NOT guard + Jussive)',
        },
        {
          slot: 'Verb',
          english: verbText,
          arabic: arJuss.surface,
          grammar: `${verb.root} × ${arJuss.pattern} (Jussive ${subj.gender})`,
        },
        {
          slot: 'Subject',
          english: subjText,
          arabic: arSubj.surface,
          grammar: arSubj.grammar,
        },
        {
          slot: 'Object',
          english: objText,
          arabic: arObj.surface,
          grammar: arObj.grammar,
        },
      ],
    };
  }

  // Pattern 5B: Prepositional Location Statement — "<Subject> is in <Location>"
  const inStmtMatch = clean.match(/^(.+?)\s+is\s+in\s+(.+)$/i);
  if (inStmtMatch) {
    const [, subjText, locText] = inStmtMatch;
    const subj = findEnglishEntity(subjText);
    const loc = findEnglishEntity(locText);

    if (!subj || !loc) {
      return {
        ok: false,
        intent: 'STATEMENT',
        englishInput: trimmed,
        arabicIR: '',
        roleMappings: [],
        error: `Unknown entity in location statement: ${
          !subj ? `subject "${subjText}"` : `location "${locText}"`
        }.`,
      };
    }

    const arSubj = synthesizeArabicEntity(subj, 'Nom', corpus);
    const arLoc = synthesizeArabicEntity(loc, 'Gen', corpus);
    if (!arSubj || !arLoc) {
      return {
        ok: false,
        intent: 'STATEMENT',
        englishInput: trimmed,
        arabicIR: '',
        roleMappings: [],
        error: 'Failed to synthesize Arabic prepositional IN clause.',
      };
    }

    return {
      ok: true,
      intent: 'STATEMENT',
      englishInput: trimmed,
      arabicIR: `${arSubj.surface} فِي ${arLoc.surface}`,
      roleMappings: [
        {
          slot: 'Subject',
          english: subjText,
          arabic: arSubj.surface,
          grammar: `${arSubj.grammar} (مبتدأ)`,
        },
        {
          slot: 'Preposition',
          english: 'is in',
          arabic: 'فِي',
          grammar: 'Spatial preposition (جار → requires Gen)',
        },
        {
          slot: 'Location',
          english: locText,
          arabic: arLoc.surface,
          grammar: `${arLoc.grammar} (مجرور)`,
        },
      ],
    };
  }

  // Pattern 5C: Nominal IS-A Statement — "<Subject> is <Predicate>"
  const isAStmtMatch = clean.match(/^(.+?)\s+is\s+(.+)$/i);
  if (isAStmtMatch) {
    const [, subjText, predText] = isAStmtMatch;
    const subj = findEnglishEntity(subjText);
    const pred = findEnglishEntity(predText);

    if (!subj || !pred) {
      return {
        ok: false,
        intent: 'STATEMENT',
        englishInput: trimmed,
        arabicIR: '',
        roleMappings: [],
        error: `Unknown entity in IS-A statement: ${
          !subj ? `subject "${subjText}"` : `predicate "${predText}"`
        }.`,
      };
    }

    const arSubj = synthesizeArabicEntity(subj, 'Nom', corpus);
    const arPred = synthesizeArabicEntity(pred, 'Nom', corpus);
    if (!arSubj || !arPred) {
      return {
        ok: false,
        intent: 'STATEMENT',
        englishInput: trimmed,
        arabicIR: '',
        roleMappings: [],
        error: 'Failed to synthesize Arabic nominal IS-A clause.',
      };
    }

    return {
      ok: true,
      intent: 'STATEMENT',
      englishInput: trimmed,
      arabicIR: `${arSubj.surface} ${arPred.surface}`,
      roleMappings: [
        {
          slot: 'Subject',
          english: subjText,
          arabic: arSubj.surface,
          grammar: `${arSubj.grammar} (مبتدأ / Nom)`,
        },
        {
          slot: 'Predicate',
          english: predText,
          arabic: arPred.surface,
          grammar: `${arPred.grammar} (خبر / Nom · ${subj.gender} agreement)`,
        },
      ],
    };
  }

  // Pattern 5D: Declarative SVO Statement — "<Subject> <Verb> <Object>"
  const words = clean.split(' ');
  let pivotIndex = -1;
  let matchedVerb: BilingualVerbEntry | null = null;
  let matchedSubj: BilingualEntityEntry | null = null;
  let matchedObj: BilingualEntityEntry | null = null;

  for (let i = 1; i < words.length - 1; i++) {
    const v = findEnglishVerb(words[i], corpus);
    if (!v) continue;
    const subjPhrase = words.slice(0, i).join(' ');
    const objPhrase = words.slice(i + 1).join(' ');
    const s = findEnglishEntity(subjPhrase);
    const o = findEnglishEntity(objPhrase);
    if (s && o) {
      pivotIndex = i;
      matchedVerb = v;
      matchedSubj = s;
      matchedObj = o;
      break;
    }
  }

  if (pivotIndex === -1 || !matchedVerb || !matchedSubj || !matchedObj) {
    return {
      ok: false,
      intent: 'STATEMENT',
      englishInput: trimmed,
      arabicIR: '',
      roleMappings: [],
      error:
        'Could not compile English statement. Try SVO ("Salma struck Musa"), IS-A ("Musa is a student"), IN ("Musa is in Muscat"), or Negation ("Musa did not strike Isa").',
    };
  }

  const subjText = words.slice(0, pivotIndex).join(' ');
  const verbText = words[pivotIndex];
  const objText = words.slice(pivotIndex + 1).join(' ');

  const arVerb = synthesizeArabicVerb(matchedVerb.root, matchedSubj.gender, corpus);
  const arSubj = synthesizeArabicEntity(matchedSubj, 'Nom', corpus);
  const arObj = synthesizeArabicEntity(matchedObj, 'Acc', corpus);

  if (!arVerb || !arSubj || !arObj) {
    return {
      ok: false,
      intent: 'STATEMENT',
      englishInput: trimmed,
      arabicIR: '',
      roleMappings: [],
      error: 'Failed to synthesize vocalized Arabic IR from active lexicon.',
    };
  }

  const arabicIR = `${arVerb.surface} ${arSubj.surface} ${arObj.surface}`;

  return {
    ok: true,
    intent: 'STATEMENT',
    englishInput: trimmed,
    arabicIR,
    roleMappings: [
      {
        slot: 'Verb',
        english: verbText,
        arabic: arVerb.surface,
        grammar: `${matchedVerb.root} × ${arVerb.pattern} (${matchedSubj.gender} subject agreement)`,
      },
      {
        slot: 'Subject',
        english: subjText,
        arabic: arSubj.surface,
        grammar: arSubj.grammar,
      },
      {
        slot: 'Object',
        english: objText,
        arabic: arObj.surface,
        grammar: arObj.grammar,
      },
    ],
  };
}

function summarizeEntailedFacts(
  derivedFacts: DerivedFact[],
  corpus: LexiconCorpus
): EnglishEntailedSummary[] {
  return derivedFacts.map((df) => ({
    id: df.id,
    ruleId: df.ruleId,
    arabicSentence: df.sentence,
    englishSentence: `${translateArabicTripleToEnglish(df.verbRoot, df.subject, df.object, corpus)} (via ${df.ruleId})`,
    derivationHash: df.derivationHash,
  }));
}

/**
 * Full 4-Step Zero-LLM UX Bridge Pipeline:
 * 1. English Input
 * 2. Compiled Arabic IR (Lossless)
 * 3. Mīzān Core Execution (Arabic-only Verifier / FactStore / Ontology & Horn Reasoner + SHA-256)
 * 4. English & Arabic Fluent NLG Egress (with Focus Modes + exact intermediate Arabic IR + SHA-256 proof chain)
 */
export async function runUxBridgePipeline(params: {
  englishInput: string;
  corpus: LexiconCorpus;
  proofCache: ProofCache;
  facts: VerifiedFact[];
  rules: HornRule[];
  onCommitVerifiedRun?: (run: PipelineRunResult) => {
    committedFact?: VerifiedFact;
    updatedFacts: VerifiedFact[];
    contradiction?: boolean;
    contradictionReason?: string;
  };
}): Promise<UxBridgePipelineResult> {
  const start = performance.now();
  const activeCorpus = buildDictionaryEnrichedCorpus(params.corpus);
  const ingress = compileEnglishToArabicIR(params.englishInput, activeCorpus);

  if (!ingress.ok) {
    const elapsed = Math.max(0.01, Number((performance.now() - start).toFixed(2)));
    return {
      englishInput: params.englishInput,
      ingress,
      coreMode: 'HALTED_INGRESS',
      egress: {
        status: 'HALTED',
        headline: 'English Ingress Compilation Halted',
        englishAnswer: ingress.error ?? 'Unable to compile English input into Classical Arabic IR.',
        arabicCoreOutput: '',
        proofHash: null,
        parentFactHashes: [],
        appliedRuleIds: [],
        roleSummary: [],
        entailedSummaries: [],
        diagnostics: [ingress.error ?? 'Ingress compilation error.'],
      },
      executionMs: elapsed,
    };
  }

  // BRANCH 1: Statement -> Arabic Core Verifier -> Commit to Arabic Fact Store -> Recompute Closure
  if (ingress.intent === 'STATEMENT') {
    const verificationRun = await runVerificationPipeline(
      ingress.arabicIR,
      activeCorpus,
      params.proofCache
    );

    if (
      verificationRun.verification.status !== 'VERIFIED' ||
      !verificationRun.verification.winner ||
      !verificationRun.certificate
    ) {
      const elapsed = Math.max(0.01, Number((performance.now() - start).toFixed(2)));
      const diagMessages = verificationRun.verification.parses
        .flatMap((p) => p.violations)
        .slice(0, 4);
      return {
        englishInput: params.englishInput,
        ingress,
        coreMode: 'VERIFIER',
        verificationRun,
        egress: {
          status: 'HALTED',
          headline: 'Arabic Core Verifier Halted (0 Valid Parses)',
          englishAnswer:
            verificationRun.verification.haltReason ??
            'The compiled Arabic clause failed Mīzān syntactic verification.',
          arabicCoreOutput: ingress.arabicIR,
          proofHash: null,
          parentFactHashes: [],
          appliedRuleIds: [],
          roleSummary: [],
          entailedSummaries: [],
          diagnostics: diagMessages.length > 0 ? diagMessages : ['Syntactic guard violation.'],
        },
        executionMs: elapsed,
      };
    }

    const winner = verificationRun.verification.winner;
    let committedFact: VerifiedFact | undefined;
    let committedFactId: string | undefined;
    let activeFacts = params.facts;

    if (params.onCommitVerifiedRun) {
      const commitOutcome = params.onCommitVerifiedRun(verificationRun);
      if (commitOutcome.contradiction) {
        const elapsed = Math.max(0.01, Number((performance.now() - start).toFixed(2)));
        return {
          englishInput: params.englishInput,
          ingress,
          coreMode: 'VERIFIER',
          verificationRun,
          egress: {
            status: 'HALTED',
            contradictionHalt: true,
            headline: 'CONTRADICTION HALT — Verified Negation Conflict',
            englishAnswer:
              commitOutcome.contradictionReason ??
              'Contradiction detected against an existing verified fact in memory.',
            arabicCoreOutput: verificationRun.verification.sentence,
            proofHash: null,
            parentFactHashes: [],
            appliedRuleIds: [],
            roleSummary: [],
            entailedSummaries: [],
            diagnostics: [
              commitOutcome.contradictionReason ?? 'Polarity conflict: P ∧ NOT(P) blocked.',
            ],
          },
          executionMs: elapsed,
        };
      }
      committedFact = commitOutcome.committedFact;
      committedFactId = committedFact?.id;
      activeFacts = commitOutcome.updatedFacts;
    }

    // Recompute Horn + Ontology closure to surface newly entailed facts in English Egress
    const closure: InferenceClosureResult = await computeInferenceClosure(
      activeFacts,
      params.rules,
      activeCorpus
    );

    const englishVerified = translateArabicTripleToEnglish(
      winner.verb.root,
      winner.subject.surface,
      winner.object.surface,
      activeCorpus,
      winner.polarity ?? 'POSITIVE'
    );

    const relatedEntailed = closure.derivedFacts.filter(
      (df) => !committedFactId || df.parentFactIds.includes(committedFactId)
    );

    const syntheticFactForNlg: VerifiedFact = committedFact ?? {
      id: committedFactId ?? 'V',
      clauseType: winner.clauseType,
      polarity: winner.polarity ?? 'POSITIVE',
      verbRoot: winner.verb.root,
      verbSurface: winner.verb.surface,
      verbPattern: winner.verb.pattern,
      subject: winner.subject.surface,
      subjectRoot: winner.subject.root,
      subjectPattern: winner.subject.pattern,
      subjectGender: winner.subject.gender,
      subjectDefinite: winner.subject.definite,
      subjectCaseType: winner.subject.case_type,
      object: winner.object.surface,
      objectRoot: winner.object.root,
      objectPattern: winner.object.pattern,
      objectGender: winner.object.gender,
      objectDefinite: winner.object.definite,
      objectCaseType: winner.object.case_type,
      order: winner.order,
      sentence: verificationRun.verification.sentence,
      proofHash: verificationRun.certificate.sha256,
      committedAt: Date.now(),
    };

    const nlgByMode = linearizeVerifiedFact(syntheticFactForNlg, params.corpus);
    const elapsed = Math.max(0.01, Number((performance.now() - start).toFixed(2)));

    const roleSummary =
      winner.clauseType === 'IS_A'
        ? [
            `Clause: Nominal IS-A (مبتدأ وخبر)`,
            `Subject (Nom): ${translateArabicEntityToEnglish(winner.subject.surface)} [${winner.subject.surface}]`,
            `Predicate (Nom): ${translateArabicEntityToEnglish(winner.object.surface, true)} [${winner.object.surface}]`,
            `Order: ${winner.order} (Tropical cost ${winner.cost})`,
          ]
        : winner.clauseType === 'IN'
          ? [
              `Clause: Prepositional IN (جار ومجرور)`,
              `Subject (Nom): ${translateArabicEntityToEnglish(winner.subject.surface)} [${winner.subject.surface}]`,
              `Location (Gen): ${translateArabicEntityToEnglish(winner.object.surface)} [${winner.object.surface}]`,
              `Order: ${winner.order} (Tropical cost ${winner.cost})`,
            ]
          : [
              `Verb: ${winner.verb.surface} (${winner.verb.root}${winner.polarity === 'NEGATIVE' ? ' · NEGATED' : ''})`,
              `Subject (Nom): ${translateArabicEntityToEnglish(winner.subject.surface)} [${winner.subject.surface}]`,
              `Object (Acc): ${translateArabicEntityToEnglish(winner.object.surface)} [${winner.object.surface}]`,
              `Order: ${winner.order} (Tropical cost ${winner.cost})`,
            ];

    return {
      englishInput: params.englishInput,
      ingress,
      coreMode: 'VERIFIER',
      verificationRun,
      committedFactId,
      egress: {
        status: 'VERIFIED',
        headline: committedFactId
          ? `Verified by Arabic Core & Committed as ${committedFactId}`
          : 'Verified by Arabic Core',
        englishAnswer: `${englishVerified}.`,
        arabicCoreOutput: verificationRun.verification.sentence,
        proofHash: verificationRun.certificate.sha256,
        parentFactHashes: [],
        appliedRuleIds: relatedEntailed.map((d) => d.ruleId),
        roleSummary,
        entailedSummaries: summarizeEntailedFacts(relatedEntailed, params.corpus),
        diagnostics: [
          `Core verified "${verificationRun.verification.sentence}" via Tropical Semiring (${winner.order}, cost ${winner.cost}).`,
          ...(relatedEntailed.length > 0
            ? [
                `Forward chaining immediately entailed ${relatedEntailed.length} new fact${relatedEntailed.length === 1 ? '' : 's'}.`,
              ]
            : []),
        ],
        nlgByMode,
      },
      executionMs: elapsed,
    };
  }

  // BRANCH 2: Question -> Arabic Core Reasoner + Self-Verified Arabic Synthesizer + Deterministic NLG
  const qaRun = await runSymbolicQA(
    ingress.arabicIR,
    params.facts,
    activeCorpus,
    params.rules
  );

  const elapsed = Math.max(0.01, Number((performance.now() - start).toFixed(2)));

  if (qaRun.reasoning.status === 'UNKNOWN') {
    return {
      englishInput: params.englishInput,
      ingress,
      coreMode: 'REASONER',
      qaRun,
      egress: {
        status: 'UNKNOWN',
        headline: qaRun.reasoning.message.startsWith('REFUTED')
          ? 'REFUTED BY VERIFIED NEGATION'
          : 'UNKNOWN (No Verified Fact in Arabic Knowledge Base)',
        englishAnswer: qaRun.reasoning.message.startsWith('REFUTED')
          ? qaRun.reasoning.message
          : 'Unknown — no verified fact or Horn-clause entailment in memory answers this question. Commit a verified statement first.',
        arabicCoreOutput: ingress.arabicIR,
        proofHash: null,
        parentFactHashes: [],
        appliedRuleIds: [],
        roleSummary: [],
        entailedSummaries: summarizeEntailedFacts(qaRun.closure.derivedFacts, params.corpus),
        diagnostics: qaRun.trace.map((t) => `${t.rule}: ${t.detail}`),
      },
      executionMs: elapsed,
    };
  }

  if (qaRun.reasoning.status !== 'DEDUCED' || qaRun.answers.length === 0) {
    return {
      englishInput: params.englishInput,
      ingress,
      coreMode: 'REASONER',
      qaRun,
      egress: {
        status: 'HALTED',
        headline: 'Arabic Core Reasoner Halted',
        englishAnswer: qaRun.reasoning.message,
        arabicCoreOutput: ingress.arabicIR,
        proofHash: null,
        parentFactHashes: [],
        appliedRuleIds: [],
        roleSummary: [],
        entailedSummaries: [],
        diagnostics: qaRun.trace.map((t) => `${t.rule}: ${t.detail}`),
      },
      executionMs: elapsed,
    };
  }

  // For multi-location spatial queries (Where is Musa? -> Muscat & Oman), prefer the inferred (deepest) answer for Causal NLG while listing all locations in summary!
  const derivedPreferred = qaRun.answers.find((a) => Boolean(a.deduction.derivedFrom));
  const primary =
    qaRun.reasoning.parsedQuestion?.queryType === 'WHERE_LOCATION' && derivedPreferred
      ? derivedPreferred
      : qaRun.answers[0];

  const fact = primary.deduction.fact;
  const fullClauseEn = translateArabicTripleToEnglish(
    fact.verbRoot,
    primary.synthesizedSubject,
    primary.synthesizedObject,
    params.corpus
  );
  const nlgByMode = linearizeAllModes(primary, params.corpus);

  let englishAnswer: string;
  if (primary.deduction.deducedRole === 'entailment') {
    englishAnswer = `Yes — ${fullClauseEn}.`;
  } else if (primary.deduction.deducedRole === 'location' && qaRun.answers.length > 1) {
    const locations = qaRun.answers
      .map((a) => translateArabicEntityToEnglish(a.deduction.deducedEntity))
      .join(' → ');
    englishAnswer = `${locations} (${fullClauseEn}).`;
  } else if (qaRun.answers.length > 1) {
    const entities = qaRun.answers
      .map((a) => translateArabicEntityToEnglish(a.deduction.deducedEntity))
      .join(', ');
    englishAnswer = `${capitalizeSentence(entities)} (${fullClauseEn}).`;
  } else {
    const entityEn = capitalizeSentence(
      translateArabicEntityToEnglish(primary.deduction.deducedEntity)
    );
    englishAnswer = `${entityEn} — ${fullClauseEn}.`;
  }

  const roleSummary: string[] = [];
  if (primary.deduction.agentRole) {
    roleSummary.push(
      `Agent (فَاعِل · ${primary.deduction.agentRole.derivedWord}): ${translateArabicEntityToEnglish(primary.deduction.agentRole.entitySurface)} [${primary.deduction.agentRole.entitySurface}]`
    );
  }
  if (primary.deduction.patientRole) {
    roleSummary.push(
      `Patient (مَفْعُول · ${primary.deduction.patientRole.derivedWord}): ${translateArabicEntityToEnglish(primary.deduction.patientRole.entitySurface)} [${primary.deduction.patientRole.entitySurface}]`
    );
  }
  if (fact.verbRoot === 'IS_A') {
    roleSummary.push(
      `IS-A Ontology: ${translateArabicEntityToEnglish(fact.subject)} ⊂ ${translateArabicEntityToEnglish(fact.object, true)}`
    );
  }
  if (fact.verbRoot === 'IN') {
    roleSummary.push(
      `Spatial IN: ${translateArabicEntityToEnglish(fact.subject)} ∈ ${translateArabicEntityToEnglish(fact.object)}`
    );
  }

  return {
    englishInput: params.englishInput,
    ingress,
    coreMode: 'REASONER',
    qaRun,
    egress: {
      status: 'DEDUCED',
      headline: primary.deduction.derivedFrom
        ? `Deduced via Rule ${primary.deduction.derivedFrom.ruleId} (Hop ${primary.deduction.derivedFrom.depth})`
        : `Deduced Directly from Verified Fact ${fact.id}`,
      englishAnswer,
      arabicCoreOutput: primary.displayAnswer,
      proofHash: primary.deductionCertificate.deductionHash,
      parentFactHashes: primary.deductionCertificate.parentFactHashes,
      appliedRuleIds: primary.deductionCertificate.appliedRuleIds,
      roleSummary,
      entailedSummaries: summarizeEntailedFacts(qaRun.closure.derivedFacts, params.corpus),
      diagnostics: qaRun.trace.map((t) => `${t.rule}: ${t.detail}`),
      nlgByMode,
    },
    executionMs: elapsed,
  };
}
