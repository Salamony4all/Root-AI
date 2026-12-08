import { LexiconCorpus, stripDiacritics } from './lexicon';
import { peelCliticHypotheses } from './clitics';
import { analyzeTokenMorphology, normalizeSkeleton } from './morphology';
import { canonicalStringify, sha256Hex } from './proof';
import { VerificationResult, verifySentence, WordOrder } from './verifier';

export type BottleneckCategory =
  | 'UNKNOWN_ROOT'
  | 'UNMATCHED_PATTERN'
  | 'AGREEMENT_CASE_HALT';

export interface TokenCoverageBreakdown {
  surface: string;
  matched: boolean;
  candidateCount: number;
  topRoot: string | null;
  topPattern: string | null;
  topPos: string | null;
  verbForm: string | null;
  number: string | null;
  case: string | null;
  definite: boolean;
  cliticsSummary: string | null;
  phonologyRules: string[];
  failureCategory: 'UNKNOWN_ROOT' | 'UNMATCHED_PATTERN' | null;
}

export interface SentenceCoverageResult {
  index: number;
  sentence: string;
  status: 'VERIFIED' | 'HALT';
  order: WordOrder | null;
  clauseType: string;
  minCost: number;
  executionMs: number;
  haltReason: string | null;
  bottleneck: BottleneckCategory | null;
  tokens: TokenCoverageBreakdown[];
  verification: VerificationResult;
}

export interface BottleneckSummaryItem {
  category: BottleneckCategory;
  label: string;
  count: number;
  examples: string[];
}

export interface BatchCoverageReport {
  totalSentences: number;
  verifiedCount: number;
  haltedCount: number;
  coveragePct: number;
  totalTokens: number;
  matchedTokens: number;
  tokenCoveragePct: number;
  totalExecutionMs: number;
  bottlenecks: BottleneckSummaryItem[];
  sentences: SentenceCoverageResult[];
  reportSha256: string;
}

export interface SampleArabicPassage {
  id: string;
  label: string;
  description: string;
  text: string;
}

export const SAMPLE_ARABIC_PASSAGES: SampleArabicPassage[] = [
  {
    id: 'classical-showcase',
    label: '4-Sprint Classical Showcase (12 sentences)',
    description:
      'Covers VSO/VOS, Forms I–X, clitics, hollow/defective/assimilated/doubled roots, dual/plural, Iḍāfah, 4-way Naʿt, and Kāna/Inna.',
    text: [
      'ضَرَبَ الطَّالِبُ عِيسَى.',
      'ضَرَبَتْ مُوسَى سَلْمَى.',
      'قَالَ الطَّالِبُ الدَّرْسَ.',
      'دَعَا مُوسَى سَلْمَى.',
      'يَصِلُ الطَّالِبُ إِلَى مَسْقَطَ.',
      'مَدَّ الطَّالِبُ الْكِتَابَ.',
      'وَكَتَبَهُ الطَّالِبُ.',
      'كَتَبَ الطَّالِبُ الدَّرْسَ بِكِتَابِهِ.',
      'كِتَابُ الطَّالِبِ جَدِيدٌ.',
      'الطَّالِبُ الْمُجْتَهِدُ نَاجِحٌ.',
      'كَانَ الطَّالِبُ مُجْتَهِدًا.',
      'إِنَّ الطَّالِبَ مُجْتَهِدٌ.',
    ].join('\n'),
  },
  {
    id: 'forms-and-inflection',
    label: 'Forms I–X & Dual/Plural Agreement',
    description:
      'Exercises derived Verb Forms (II, IV, V, VIII, X), dual (انِ/يْنِ), and sound masculine/feminine plurals (ونَ/اتٌ).',
    text: [
      'عَلَّمَ الْمُعَلِّمُ الطَّالِبَ.',
      'تَعَلَّمَ الطَّالِبُ الْعِلْمَ.',
      'اِجْتَهَدَ الطَّالِبُ الْمُجْتَهِدُ.',
      'اِسْتَخْرَجَ الْعَالِمُ الْحُكْمَ.',
      'الطَّالِبَانِ مُجْتَهِدَانِ.',
      'الطَّالِبُونَ مُجْتَهِدُونَ.',
      'الطَّالِبَاتُ مُجْتَهِدَاتٌ.',
      'قَرَأَ الطَّالِبَانِ كِتَابَ الْعِلْمِ.',
    ].join('\n'),
  },
  {
    id: 'diagnostic-mixed',
    label: 'Diagnostic Stress Test (Valid + Intentional Traps)',
    description:
      'Mixes valid MSA clauses with intentional Agreement/Case HALTs, Kāna/Inna case violations, and an OOV root to inspect bottleneck classification.',
    text: [
      'كَانَ الطَّالِبُ مُجْتَهِدًا.',
      'كَانَ الطَّالِبُ مُجْتَهِدٌ.',
      'إِنَّ الطَّالِبَ مُجْتَهِدٌ.',
      'إِنَّ الطَّالِبُ مُجْتَهِدٌ.',
      'كِتَابُ الطَّالِبِ.',
      'الْكِتَابُ الطَّالِبِ.',
      'الطَّالِبُ الْمُجْتَهِدُ.',
      'الطَّالِبُ الْمُجْتَهِدَةُ.',
      'زَقْزَقَ الْعُصْفُورُ صَبَاحًا.',
    ].join('\n'),
  },
];

/**
 * Splits a multi-sentence Arabic passage on newlines, periods, Arabic semicolons,
 * question marks, and exclamation marks cleanly.
 */
export function splitArabicPassage(passage: string): string[] {
  return passage
    .split(/[\n\r.۔؛؟!?]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

/**
 * Classifies an OOV token as either UNKNOWN_ROOT (none of its stripped radical triples
 * exist in the active corpus) or UNMATCHED_PATTERN (a root match exists by consonant
 * subsequence, but no template/inflection matched the surface form).
 */
function classifyOovToken(surface: string, corpus: LexiconCorpus): 'UNKNOWN_ROOT' | 'UNMATCHED_PATTERN' {
  const hyps = peelCliticHypotheses(surface);
  const stems = hyps.map((h) => normalizeSkeleton(h.stem));

  for (const rootEntry of corpus.roots) {
    const rads = rootEntry.root.split('-').map((r) => normalizeSkeleton(r));
    if (rads.length !== 3) continue;
    for (const st of stems) {
      let idx = 0;
      for (const ch of st) {
        if (ch === rads[idx]) idx++;
        if (idx === 3) {
          return 'UNMATCHED_PATTERN';
        }
      }
    }
  }
  return 'UNKNOWN_ROOT';
}

/**
 * Runs a multi-sentence Arabic passage through the entire deterministic pipeline:
 * clitics -> morphology/phonology -> phraseParser -> verifier,
 * producing Coverage %, categorized Bottleneck Breakdown, and a SHA-256 report seal.
 */
export async function runBatchCoverage(
  passage: string,
  corpus: LexiconCorpus
): Promise<BatchCoverageReport> {
  const lines = splitArabicPassage(passage);
  const sentences: SentenceCoverageResult[] = [];

  const unknownRootExamples: string[] = [];
  const unmatchedPatternExamples: string[] = [];
  const agreementHaltExamples: string[] = [];

  let totalTokens = 0;
  let matchedTokens = 0;
  let totalExecMs = 0;

  lines.forEach((line, index) => {
    const t0 = performance.now();
    const verification = verifySentence(line, corpus);
    const execMs = Math.max(0.01, Number((performance.now() - t0).toFixed(2)));
    totalExecMs += execMs;

    const tokenBreakdowns: TokenCoverageBreakdown[] = verification.tokens.map((tok) => {
      totalTokens++;
      if (tok.candidates.length > 0) {
        matchedTokens++;
        const top = tok.candidates[0];
        const cliticParts: string[] = [];
        if (top.clitics?.proclitics.length) {
          cliticParts.push(...top.clitics.proclitics.map((p) => `${p.surface}(${p.kind})`));
        }
        if (top.clitics?.enclitic) {
          cliticParts.push(`+${top.clitics.enclitic.surface}(${top.pos === 'V' ? 'OBJ' : 'POSS'})`);
        }
        return {
          surface: tok.surface,
          matched: true,
          candidateCount: tok.candidates.length,
          topRoot: top.root,
          topPattern: top.pattern,
          topPos: top.pos,
          verbForm: top.verbForm ?? null,
          number: top.number ?? 'SG',
          case: top.case,
          definite: top.definite,
          cliticsSummary: cliticParts.length > 0 ? cliticParts.join(' · ') : null,
          phonologyRules: (top.phonologyTrace ?? []).map((r) => `${r.ruleName} (${r.before}→${r.after})`),
          failureCategory: null,
        };
      }

      const failCat = classifyOovToken(tok.surface, corpus);
      if (failCat === 'UNKNOWN_ROOT' && !unknownRootExamples.includes(tok.surface)) {
        unknownRootExamples.push(tok.surface);
      } else if (failCat === 'UNMATCHED_PATTERN' && !unmatchedPatternExamples.includes(tok.surface)) {
        unmatchedPatternExamples.push(tok.surface);
      }

      return {
        surface: tok.surface,
        matched: false,
        candidateCount: 0,
        topRoot: null,
        topPattern: null,
        topPos: null,
        verbForm: null,
        number: null,
        case: null,
        definite: false,
        cliticsSummary: null,
        phonologyRules: [],
        failureCategory: failCat,
      };
    });

    let bottleneck: BottleneckCategory | null = null;
    if (verification.status === 'HALT') {
      const hasUnknownRoot = tokenBreakdowns.some((t) => t.failureCategory === 'UNKNOWN_ROOT');
      const hasUnmatchedPattern = tokenBreakdowns.some(
        (t) => t.failureCategory === 'UNMATCHED_PATTERN'
      );
      if (hasUnknownRoot) {
        bottleneck = 'UNKNOWN_ROOT';
      } else if (hasUnmatchedPattern) {
        bottleneck = 'UNMATCHED_PATTERN';
      } else {
        bottleneck = 'AGREEMENT_CASE_HALT';
        agreementHaltExamples.push(`${line} — ${verification.haltReason ?? 'Agreement/case violation'}`);
      }
    }

    sentences.push({
      index,
      sentence: line,
      status: verification.status,
      order: verification.winner?.order ?? null,
      clauseType: verification.clauseType,
      minCost: verification.minCost,
      executionMs: execMs,
      haltReason: verification.haltReason,
      bottleneck,
      tokens: tokenBreakdowns,
      verification,
    });
  });

  const verifiedCount = sentences.filter((s) => s.status === 'VERIFIED').length;
  const haltedCount = sentences.length - verifiedCount;
  const coveragePct =
    sentences.length > 0 ? Number(((verifiedCount / sentences.length) * 100).toFixed(1)) : 0;
  const tokenCoveragePct =
    totalTokens > 0 ? Number(((matchedTokens / totalTokens) * 100).toFixed(1)) : 0;

  const bottlenecks: BottleneckSummaryItem[] = [
    {
      category: 'UNKNOWN_ROOT',
      label: 'Unknown Roots (OOV)',
      count: sentences.filter((s) => s.bottleneck === 'UNKNOWN_ROOT').length,
      examples: unknownRootExamples.slice(0, 8),
    },
    {
      category: 'UNMATCHED_PATTERN',
      label: 'Unmatched Patterns / Inflections',
      count: sentences.filter((s) => s.bottleneck === 'UNMATCHED_PATTERN').length,
      examples: unmatchedPatternExamples.slice(0, 8),
    },
    {
      category: 'AGREEMENT_CASE_HALT',
      label: 'Agreement / Case HALTs',
      count: sentences.filter((s) => s.bottleneck === 'AGREEMENT_CASE_HALT').length,
      examples: agreementHaltExamples.slice(0, 8),
    },
  ];

  const reportPayload = {
    coveragePct,
    haltedCount,
    sentences: sentences.map((s) => ({
      bottleneck: s.bottleneck,
      order: s.order,
      sentence: s.sentence,
      status: s.status,
    })),
    totalSentences: sentences.length,
    verifiedCount,
  };

  const reportSha256 = await sha256Hex(canonicalStringify(reportPayload));

  return {
    totalSentences: sentences.length,
    verifiedCount,
    haltedCount,
    coveragePct,
    totalTokens,
    matchedTokens,
    tokenCoveragePct,
    totalExecutionMs: Number(totalExecMs.toFixed(2)),
    bottlenecks,
    sentences,
    reportSha256,
  };
}

// =========================================================================
// SPRINT 4: GOLDEN REGRESSION SUITE (24 DETERMINISTIC TESTS)
// =========================================================================

export type GoldenTestCategory =
  | 'Core VSO/VOS'
  | 'Forms I–X & Clitics'
  | 'Weak & Doubled Roots'
  | 'Dual & Plural'
  | 'Phrase Grammar'
  | 'Kāna & Inna'
  | 'Negative HALT Guards';

export interface GoldenRegressionCase {
  id: string;
  name: string;
  category: GoldenTestCategory;
  arabic: string;
  expectedStatus: 'VERIFIED' | 'HALT';
  expectedOrder?: WordOrder;
  expectedRoot?: string;
  expectedPhonologyRule?: string;
  description: string;
}

export interface GoldenTestExecution {
  testCase: GoldenRegressionCase;
  passed: boolean;
  actualStatus: 'VERIFIED' | 'HALT';
  actualOrder: WordOrder | null;
  actualRoot: string | null;
  diagnostics: string;
  executionMs: number;
}

export interface GoldenRegressionReport {
  total: number;
  passed: number;
  failed: number;
  allPassed: boolean;
  totalExecutionMs: number;
  results: GoldenTestExecution[];
  suiteSha256: string;
}

export const GOLDEN_REGRESSION_CASES: GoldenRegressionCase[] = [
  // 1. Core VSO/VOS & Maqsur Preservation
  {
    id: 'G01',
    name: 'Maqsur Symmetric AMBIGUOUS_TIE Guard',
    category: 'Core VSO/VOS',
    arabic: 'ضَرَبَ مُوسَى عِيسَى',
    expectedStatus: 'HALT',
    description: 'Symmetric hidden-case Maqsur nouns strictly emit AMBIGUOUS_TIE (VSO vs VOS tied at cost 1).',
  },
  {
    id: 'G02',
    name: 'Gender-Disambiguated VOS',
    category: 'Core VSO/VOS',
    arabic: 'ضَرَبَتْ مُوسَى سَلْمَى',
    expectedStatus: 'VERIFIED',
    expectedOrder: 'VOS',
    expectedRoot: 'ض-ر-ب',
    description: 'Feminine verb forces VOS with سَلْمَى as subject (cost 5).',
  },
  {
    id: 'G03',
    name: 'Explicit Case VSO',
    category: 'Core VSO/VOS',
    arabic: 'كَتَبَ الطَّالِبُ الدَّرْسَ',
    expectedStatus: 'VERIFIED',
    expectedOrder: 'VSO',
    expectedRoot: 'ك-ت-ب',
    description: 'Explicit Nom/Acc case markings with الـ and sun-letter shadda.',
  },
  {
    id: 'G04',
    name: 'Negated Jussive Clause (لَمْ)',
    category: 'Core VSO/VOS',
    arabic: 'لَمْ يَضْرِبْ الطَّالِبُ عِيسَى',
    expectedStatus: 'VERIFIED',
    expectedOrder: 'NEG_VSO',
    expectedRoot: 'ض-ر-ب',
    description: 'Jussive negation particle لَمْ produces NEG_VSO.',
  },

  // 2. Forms I–X & Clitics
  {
    id: 'G05',
    name: 'Form II Causative + Participle',
    category: 'Forms I–X & Clitics',
    arabic: 'عَلَّمَ الْمُعَلِّمُ الطَّالِبَ',
    expectedStatus: 'VERIFIED',
    expectedOrder: 'VSO',
    expectedRoot: 'ع-ل-م',
    description: 'Derives Form II past عَلَّمَ and active participle مُعَلِّم from ع-ل-م.',
  },
  {
    id: 'G06',
    name: 'Form VIII Effort Verb + Participle',
    category: 'Forms I–X & Clitics',
    arabic: 'اِجْتَهَدَ الطَّالِبُ الْمُجْتَهِدُ',
    expectedStatus: 'VERIFIED',
    expectedOrder: 'VERBAL_INTRANS',
    expectedRoot: 'ج-ه-د',
    description: 'Derives Form VIII اِجْتَهَدَ and مُجْتَهِد from ج-ه-د with Naʿt subject.',
  },
  {
    id: 'G07',
    name: 'Form X Seeking Verb (اِسْتَفْعَلَ)',
    category: 'Forms I–X & Clitics',
    arabic: 'اِسْتَخْرَجَ الْعَالِمُ الْحُكْمَ',
    expectedStatus: 'VERIFIED',
    expectedOrder: 'VSO',
    expectedRoot: 'خ-ر-ج',
    description: 'Derives Form X اِسْتَخْرَجَ dynamically from خ-ر-ج.',
  },
  {
    id: 'G08',
    name: 'Proclitic وَ + Object Enclitic ـهُ',
    category: 'Forms I–X & Clitics',
    arabic: 'وَكَتَبَهُ الطَّالِبُ',
    expectedStatus: 'VERIFIED',
    expectedOrder: 'VERBAL_CLITIC_OBJ',
    expectedRoot: 'ك-ت-ب',
    description: 'Peels conjunction وَ and object enclitic ـهُ, verifying Nom subject.',
  },
  {
    id: 'G09',
    name: 'Preposition Proclitic بِ + Possessive ـهِ',
    category: 'Forms I–X & Clitics',
    arabic: 'كَتَبَ الطَّالِبُ الدَّرْسَ بِكِتَابِهِ',
    expectedStatus: 'VERIFIED',
    expectedOrder: 'VSO',
    expectedRoot: 'ك-ت-ب',
    description: 'Peels بِ (PREP → Gen) and ـهِ (GEN_POSS) into composable PP.',
  },

  // 3. Weak & Doubled Roots (Phonology Rewrite Engine)
  {
    id: 'G10',
    name: 'Hollow Root Contraction (ق-و-ل → قَالَ)',
    category: 'Weak & Doubled Roots',
    arabic: 'قَالَ الطَّالِبُ الدَّرْسَ',
    expectedStatus: 'VERIFIED',
    expectedOrder: 'VSO',
    expectedRoot: 'ق-و-ل',
    expectedPhonologyRule: 'ILAL_HOLLOW_PAST_ALIF',
    description: 'Hollow medial و contracts to alif (قَوَلَ → قَالَ).',
  },
  {
    id: 'G11',
    name: 'Hollow Yāʾ Root (ب-ي-ع → بَاعَ)',
    category: 'Weak & Doubled Roots',
    arabic: 'بَاعَ الطَّالِبُ الْكِتَابَ',
    expectedStatus: 'VERIFIED',
    expectedOrder: 'VSO',
    expectedRoot: 'ب-ي-ع',
    expectedPhonologyRule: 'ILAL_HOLLOW_PAST_ALIF',
    description: 'Hollow medial ي contracts to alif (بَيَعَ → بَاعَ).',
  },
  {
    id: 'G12',
    name: 'Defective Final Wāw (د-ع-و → دَعَا)',
    category: 'Weak & Doubled Roots',
    arabic: 'دَعَا مُوسَى سَلْمَى',
    expectedStatus: 'VERIFIED',
    expectedOrder: 'VSO',
    expectedRoot: 'د-ع-و',
    expectedPhonologyRule: 'ILAL_DEFECTIVE_PAST_FINAL',
    description: 'Defective final و converts to tall alif (دَعَوَ → دَعَا).',
  },
  {
    id: 'G13',
    name: 'Defective Final Yāʾ (ر-م-ي → رَمَى)',
    category: 'Weak & Doubled Roots',
    arabic: 'رَمَى الطَّالِبُ الْكِتَابَ',
    expectedStatus: 'VERIFIED',
    expectedOrder: 'VSO',
    expectedRoot: 'ر-م-ي',
    expectedPhonologyRule: 'ILAL_DEFECTIVE_PAST_FINAL',
    description: 'Defective final ي converts to alif maqṣūra (رَمَيَ → رَمَى).',
  },
  {
    id: 'G14',
    name: 'Assimilated Imperfect Wāw Drop (و-ص-ل → يَصِلُ)',
    category: 'Weak & Doubled Roots',
    arabic: 'يَصِلُ الطَّالِبُ إِلَى مَسْقَطَ',
    expectedStatus: 'VERIFIED',
    expectedOrder: 'VERBAL_INTRANS',
    expectedRoot: 'و-ص-ل',
    expectedPhonologyRule: 'ILAL_ASSIMILATED_WAW_DROP',
    description: 'Assimilated initial و drops in imperfect (يَوْصِلُ → يَصِلُ).',
  },
  {
    id: 'G15',
    name: 'Doubled Root Idghām (م-د-د → مَدَّ)',
    category: 'Weak & Doubled Roots',
    arabic: 'مَدَّ الطَّالِبُ الْكِتَابَ',
    expectedStatus: 'VERIFIED',
    expectedOrder: 'VSO',
    expectedRoot: 'م-د-د',
    expectedPhonologyRule: 'IDGHAM_DOUBLED_PAST',
    description: 'Doubled identical radicals merge via idghām (مَدَدَ → مَدَّ).',
  },

  // 4. Dual & Sound Plural Agreement
  {
    id: 'G16',
    name: 'Dual Nominative Agreement (انِ)',
    category: 'Dual & Plural',
    arabic: 'الطَّالِبَانِ مُجْتَهِدَانِ',
    expectedStatus: 'VERIFIED',
    expectedOrder: 'NOMINAL_IS_A',
    description: 'Dual Masculine Nominative (DU + M + Nom) agreement.',
  },
  {
    id: 'G17',
    name: 'Sound Masculine & Feminine Plural Agreement',
    category: 'Dual & Plural',
    arabic: 'الطَّالِبَاتُ مُجْتَهِدَاتٌ',
    expectedStatus: 'VERIFIED',
    expectedOrder: 'NOMINAL_IS_A',
    description: 'Sound Feminine Plural (PL + F + Nom) agreement.',
  },

  // 5. Recursive Phrase Grammar (Iḍāfah & 4-Way Naʿt)
  {
    id: 'G18',
    name: 'Iḍāfah Construct Chain + Predicate',
    category: 'Phrase Grammar',
    arabic: 'كِتَابُ الطَّالِبِ جَدِيدٌ',
    expectedStatus: 'VERIFIED',
    expectedOrder: 'NOMINAL_IS_A',
    description: 'Iḍāfah (no الـ/tanwīn on head, Gen annex) inherits definiteness as Mubtada.',
  },
  {
    id: 'G19',
    name: '4-Way Adjective (Naʿt) Phrase vs Predicate',
    category: 'Phrase Grammar',
    arabic: 'الطَّالِبُ الْمُجْتَهِدُ',
    expectedStatus: 'VERIFIED',
    expectedOrder: 'PHRASE_NAT',
    description: 'Matching (Nom, M, SG, Def) resolves as NP_NAT (not IS_A).',
  },
  {
    id: 'G20',
    name: 'Definite vs Indefinite Disambiguation (IS_A)',
    category: 'Phrase Grammar',
    arabic: 'الطَّالِبُ مُجْتَهِدٌ',
    expectedStatus: 'VERIFIED',
    expectedOrder: 'NOMINAL_IS_A',
    description: 'Definite subject + indefinite predicate resolves as nominal IS_A clause.',
  },

  // 6. Kāna & Inna Case-Flipping Operators
  {
    id: 'G21',
    name: 'Kāna Operator (Nom Subject + Acc Predicate)',
    category: 'Kāna & Inna',
    arabic: 'كَانَ الطَّالِبُ مُجْتَهِدًا',
    expectedStatus: 'VERIFIED',
    expectedOrder: 'KANA',
    expectedRoot: 'ك-و-ن',
    description: 'كَانَ enforces Nom on اسم كان and Acc on خبر كان.',
  },
  {
    id: 'G22',
    name: 'Inna Operator (Acc Subject + Nom Predicate)',
    category: 'Kāna & Inna',
    arabic: 'إِنَّ الطَّالِبَ مُجْتَهِدٌ',
    expectedStatus: 'VERIFIED',
    expectedOrder: 'INNA',
    expectedRoot: 'INNA',
    description: 'إِنَّ flips case: Acc on اسم إنّ and Nom on خبر إنّ.',
  },

  // 7. Negative HALT Guards (Must Strictly Reject!)
  {
    id: 'G23',
    name: 'Kāna Predicate Case Violation HALT',
    category: 'Negative HALT Guards',
    arabic: 'كَانَ الطَّالِبُ مُجْتَهِدٌ',
    expectedStatus: 'HALT',
    description: 'Rejects Nominative predicate after كَانَ (must be Accusative مُجْتَهِدًا).',
  },
  {
    id: 'G24',
    name: 'Inna Subject Case Violation HALT',
    category: 'Negative HALT Guards',
    arabic: 'إِنَّ الطَّالِبُ مُجْتَهِدٌ',
    expectedStatus: 'HALT',
    description: 'Rejects Nominative subject after إِنَّ (must be Accusative الطَّالِبَ).',
  },
  {
    id: 'G25',
    name: 'Iḍāfah Definite Head Violation HALT',
    category: 'Negative HALT Guards',
    arabic: 'الْكِتَابُ الطَّالِبِ',
    expectedStatus: 'HALT',
    description: 'Rejects definite article الـ on construct head of an Iḍāfah.',
  },
  {
    id: 'G26',
    name: 'Naʿt 4-Way Gender Mismatch HALT',
    category: 'Negative HALT Guards',
    arabic: 'الطَّالِبُ الْمُجْتَهِدَةُ',
    expectedStatus: 'HALT',
    description: 'Rejects feminine adjective modifying masculine noun.',
  },
];

/**
 * Executes all 26 built-in Golden Regression Tests deterministically and seals
 * the aggregate pass/fail matrix with a cryptographic SHA-256 hash.
 */
export async function runGoldenRegressionSuite(
  corpus: LexiconCorpus
): Promise<GoldenRegressionReport> {
  const results: GoldenTestExecution[] = [];
  let totalMs = 0;

  for (const tc of GOLDEN_REGRESSION_CASES) {
    const t0 = performance.now();
    const ver = verifySentence(tc.arabic, corpus);
    const ms = Math.max(0.01, Number((performance.now() - t0).toFixed(2)));
    totalMs += ms;

    const actualStatus = ver.status;
    const actualOrder = ver.winner?.order ?? null;
    const actualRoot = ver.winner?.verb.root ?? null;

    let passed = actualStatus === tc.expectedStatus;
    const issues: string[] = [];

    if (!passed) {
      issues.push(`Expected ${tc.expectedStatus}, got ${actualStatus}`);
    }
    if (passed && tc.expectedOrder && actualOrder !== tc.expectedOrder) {
      passed = false;
      issues.push(`Expected order ${tc.expectedOrder}, got ${actualOrder}`);
    }
    if (passed && tc.expectedRoot && actualRoot !== tc.expectedRoot) {
      passed = false;
      issues.push(`Expected root ${tc.expectedRoot}, got ${actualRoot}`);
    }
    if (passed && tc.expectedPhonologyRule) {
      const rules = ver.winner?.verb.phonologyTrace?.map((r) => r.ruleId) ?? [];
      if (!rules.includes(tc.expectedPhonologyRule)) {
        passed = false;
        issues.push(
          `Expected phonology rule ${tc.expectedPhonologyRule}, got [${rules.join(', ')}]`
        );
      }
    }

    const diagnostics = passed
      ? actualStatus === 'VERIFIED'
        ? `VERIFIED · ${actualOrder} · cost=${ver.minCost}`
        : `HALTED cleanly · ${ver.haltReason ?? 'Guard violation'}`
      : issues.join('; ');

    results.push({
      testCase: tc,
      passed,
      actualStatus,
      actualOrder,
      actualRoot,
      diagnostics,
      executionMs: ms,
    });
  }

  const passedCount = results.filter((r) => r.passed).length;
  const failedCount = results.length - passedCount;

  const sealPayload = {
    failed: failedCount,
    passed: passedCount,
    results: results.map((r) => ({
      actualOrder: r.actualOrder,
      actualStatus: r.actualStatus,
      id: r.testCase.id,
      passed: r.passed,
    })),
    total: results.length,
  };

  const suiteSha256 = await sha256Hex(canonicalStringify(sealPayload));

  return {
    total: results.length,
    passed: passedCount,
    failed: failedCount,
    allPassed: failedCount === 0,
    totalExecutionMs: Number(totalMs.toFixed(2)),
    results,
    suiteSha256,
  };
}

/**
 * Helper for the Morphology & Phonology Inspector panel: inspects any single
 * Arabic word step-by-step across clitic peeling, Forms I–X, inflection, and phonology.
 */
export function inspectSingleWordFull(rawWord: string, corpus: LexiconCorpus) {
  const cleaned = rawWord.trim();
  const cliticHypotheses = peelCliticHypotheses(cleaned);
  const analyses = analyzeTokenMorphology(cleaned, corpus);
  return {
    word: cleaned,
    bare: stripDiacritics(cleaned),
    cliticHypotheses,
    analyses,
  };
}
