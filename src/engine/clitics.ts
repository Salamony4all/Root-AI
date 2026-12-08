import { stripDiacritics } from './lexicon';

export type ProcliticKind = 'CONJ' | 'PREP' | 'DEF';

export interface ProcliticSegment {
  surface: string;
  bare: string;
  kind: ProcliticKind;
  label: string;
  forcesGenitive: boolean;
  makesDefinite: boolean;
}

export interface EncliticPronoun {
  surface: string;
  bare: string;
  person: 1 | 2 | 3;
  gender: 'M' | 'F' | 'ANY';
  number: 'SG' | 'DU' | 'PL';
  roleOnVerb: 'OBJ';
  roleOnNoun: 'GEN_POSS';
  label: string;
}

export interface CliticSegmentation {
  original: string;
  proclitics: ProcliticSegment[];
  stem: string;
  enclitic: EncliticPronoun | null;
  hasDefiniteArticle: boolean;
  hasPrepositionProclitic: boolean;
  hasConjunctionProclitic: boolean;
  forcesGenitive: boolean;
  makesDefiniteByPossessive: boolean;
  peelSteps: string[];
}

const DIACRITICS_CLASS = /[\u064B-\u0652\u0670]/;
const DIACRITICS_RE = /[\u064B-\u0652\u0670]/g;

interface LetterSlot {
  letter: string;
  diacritics: string;
  raw: string;
}

/**
 * Splits an Arabic word into base letters paired with their trailing diacritics
 * so proclitics/enclitics can be peeled cleanly without losing stem harakat.
 */
function splitLettersWithDiacritics(word: string): LetterSlot[] {
  const slots: LetterSlot[] = [];
  for (const ch of word) {
    if (DIACRITICS_CLASS.test(ch)) {
      if (slots.length > 0) {
        slots[slots.length - 1].diacritics += ch;
        slots[slots.length - 1].raw += ch;
      }
    } else {
      slots.push({ letter: ch, diacritics: '', raw: ch });
    }
  }
  return slots;
}

function joinSlots(slots: LetterSlot[]): string {
  return slots.map((s) => s.raw).join('');
}

const CONJUNCTION_MAP: Record<string, { surface: string; label: string }> = {
  و: { surface: 'وَ', label: 'Conjunction (وَ / and)' },
  ف: { surface: 'فَ', label: 'Conjunction (فَ / then)' },
};

const PREPOSITION_MAP: Record<string, { surface: string; label: string }> = {
  ب: { surface: 'بِ', label: 'Preposition (بِ / with, by)' },
  ل: { surface: 'لِ', label: 'Preposition (لِ / to, for)' },
  ك: { surface: 'كَ', label: 'Preposition (كَ / like, as)' },
};

interface EncliticSpec {
  bare: string;
  person: 1 | 2 | 3;
  gender: 'M' | 'F' | 'ANY';
  number: 'SG' | 'DU' | 'PL';
  /** Optional diacritic check on the suffix's first letter to disambiguate كَ vs كِ */
  requiredFirstDiacritic?: string;
  defaultSurface: string;
  label: string;
}

const ENCLITIC_SPECS: EncliticSpec[] = [
  {
    bare: 'هما',
    person: 3,
    gender: 'ANY',
    number: 'DU',
    defaultSurface: 'هُمَا',
    label: '3du pronoun (ـهُمَا)',
  },
  {
    bare: 'هم',
    person: 3,
    gender: 'M',
    number: 'PL',
    defaultSurface: 'هُمْ',
    label: '3mp pronoun (ـهُمْ)',
  },
  {
    bare: 'هن',
    person: 3,
    gender: 'F',
    number: 'PL',
    defaultSurface: 'هُنَّ',
    label: '3fp pronoun (ـهُنَّ)',
  },
  {
    bare: 'كم',
    person: 2,
    gender: 'M',
    number: 'PL',
    defaultSurface: 'كُمْ',
    label: '2mp pronoun (ـكُمْ)',
  },
  {
    bare: 'ها',
    person: 3,
    gender: 'F',
    number: 'SG',
    defaultSurface: 'هَا',
    label: '3fs pronoun (ـهَا)',
  },
  {
    bare: 'نا',
    person: 1,
    gender: 'ANY',
    number: 'PL',
    defaultSurface: 'نَا',
    label: '1pl pronoun (ـنَا)',
  },
  {
    bare: 'ني',
    person: 1,
    gender: 'ANY',
    number: 'SG',
    defaultSurface: 'نِي',
    label: '1sg object pronoun (ـنِي)',
  },
  {
    bare: 'ه',
    person: 3,
    gender: 'M',
    number: 'SG',
    defaultSurface: 'هُ',
    label: '3ms pronoun (ـهُ)',
  },
  {
    bare: 'ك',
    person: 2,
    gender: 'F',
    number: 'SG',
    requiredFirstDiacritic: '\u0650', // kasra -> ـكِ
    defaultSurface: 'كِ',
    label: '2fs pronoun (ـكِ)',
  },
  {
    bare: 'ك',
    person: 2,
    gender: 'M',
    number: 'SG',
    defaultSurface: 'كَ',
    label: '2ms pronoun (ـكَ)',
  },
  {
    bare: 'ي',
    person: 1,
    gender: 'ANY',
    number: 'SG',
    defaultSurface: 'ي',
    label: '1sg pronoun (ـي)',
  },
];

interface ProcliticChain {
  proclitics: ProcliticSegment[];
  remaining: LetterSlot[];
  steps: string[];
}

function stripSunLetterShadda(slots: LetterSlot[]): LetterSlot[] {
  if (slots.length === 0) return slots;
  const first = slots[0];
  if (first.diacritics.includes('\u0651')) {
    const cleanedDiac = first.diacritics.replace(/\u0651/g, '');
    return [
      { letter: first.letter, diacritics: cleanedDiac, raw: first.letter + cleanedDiac },
      ...slots.slice(1),
    ];
  }
  return slots;
}

function generateProcliticChains(slots: LetterSlot[]): ProcliticChain[] {
  const chains: ProcliticChain[] = [
    { proclitics: [], remaining: slots, steps: [] },
  ];

  // Helper to optionally peel definite article الـ from a remaining slot list
  const withOptionalDefinite = (base: ProcliticChain): ProcliticChain[] => {
    const out: ProcliticChain[] = [base];
    const rem = base.remaining;
    // Standard الـ (requires at least 2 stem letters after ال)
    if (rem.length >= 4 && rem[0].letter === 'ا' && rem[1].letter === 'ل') {
      const defSeg: ProcliticSegment = {
        surface: 'الـ',
        bare: 'ال',
        kind: 'DEF',
        label: 'Definite article (الـ)',
        forcesGenitive: false,
        makesDefinite: true,
      };
      out.push({
        proclitics: [...base.proclitics, defSeg],
        remaining: stripSunLetterShadda(rem.slice(2)),
        steps: [...base.steps, `Peel definite proclitic الـ`],
      });
    }
    return out;
  };

  // Helper to optionally peel preposition بِ / لِ / كَ (including لِ + الـ -> لِلـ contraction)
  const withOptionalPrep = (base: ProcliticChain): ProcliticChain[] => {
    const out: ProcliticChain[] = [base];
    const rem = base.remaining;
    if (rem.length >= 3 && rem[0].letter in PREPOSITION_MAP) {
      const letter = rem[0].letter;
      const spec = PREPOSITION_MAP[letter];
      // Guard: if diacritic is explicitly fatha/damma on ب/ل, it's unlikely to be بِ/لِ (except كَ which takes fatha)
      const diac = rem[0].diacritics;
      const vowelOk =
        diac === '' ||
        (letter === 'ك' ? diac.includes('\u064E') : diac.includes('\u0650'));

      if (vowelOk) {
        const prepSeg: ProcliticSegment = {
          surface: spec.surface,
          bare: letter,
          kind: 'PREP',
          label: spec.label,
          forcesGenitive: true,
          makesDefinite: false,
        };
        const afterPrep = rem.slice(1);
        const prepChain: ProcliticChain = {
          proclitics: [...base.proclitics, prepSeg],
          remaining: afterPrep,
          steps: [...base.steps, `Peel preposition proclitic ${spec.surface}`],
        };
        out.push(prepChain);

        // Orthographic contraction: لِ + الـ -> لِلـ (e.g., لِلطَّالِبِ)
        if (letter === 'ل' && afterPrep.length >= 3 && afterPrep[0].letter === 'ل') {
          const defSeg: ProcliticSegment = {
            surface: 'الـ',
            bare: 'ال',
            kind: 'DEF',
            label: 'Definite article (الـ contracted in لِلـ)',
            forcesGenitive: false,
            makesDefinite: true,
          };
          out.push({
            proclitics: [...base.proclitics, prepSeg, defSeg],
            remaining: stripSunLetterShadda(afterPrep.slice(1)),
            steps: [...base.steps, `Peel contracted لِلـ -> لِ (PREP) + الـ (DEF)`],
          });
        }
      }
    }
    return out;
  };

  // Level 1: Optional conjunction (وَ / فَ)
  const afterConj: ProcliticChain[] = [...chains];
  if (slots.length >= 3 && slots[0].letter in CONJUNCTION_MAP) {
    const letter = slots[0].letter;
    const diac = slots[0].diacritics;
    const vowelOk = diac === '' || diac.includes('\u064E');
    if (vowelOk) {
      const spec = CONJUNCTION_MAP[letter];
      afterConj.push({
        proclitics: [
          {
            surface: spec.surface,
            bare: letter,
            kind: 'CONJ',
            label: spec.label,
            forcesGenitive: false,
            makesDefinite: false,
          },
        ],
        remaining: slots.slice(1),
        steps: [`Peel conjunction proclitic ${spec.surface}`],
      });
    }
  }

  // Level 2: Optional preposition
  const afterPrep: ProcliticChain[] = [];
  for (const ch of afterConj) {
    afterPrep.push(...withOptionalPrep(ch));
  }

  // Level 3: Optional definite article (skip if لِلـ already peeled DEF)
  const finalChains: ProcliticChain[] = [];
  for (const ch of afterPrep) {
    if (ch.proclitics.some((p) => p.kind === 'DEF')) {
      finalChains.push(ch);
    } else {
      finalChains.push(...withOptionalDefinite(ch));
    }
  }

  return finalChains;
}

function generateEncliticVariants(
  chain: ProcliticChain,
  original: string
): CliticSegmentation[] {
  const results: CliticSegmentation[] = [];
  const hasDef = chain.proclitics.some((p) => p.kind === 'DEF');
  const hasPrep = chain.proclitics.some((p) => p.kind === 'PREP');
  const hasConj = chain.proclitics.some((p) => p.kind === 'CONJ');

  const pushSeg = (
    stemSlots: LetterSlot[],
    enclitic: EncliticPronoun | null,
    extraStep?: string
  ) => {
    const stem = joinSlots(stemSlots);
    const bareLen = stem.replace(DIACRITICS_RE, '').length;
    if (bareLen < 2) return;
    results.push({
      original,
      proclitics: chain.proclitics,
      stem,
      enclitic,
      hasDefiniteArticle: hasDef,
      hasPrepositionProclitic: hasPrep,
      hasConjunctionProclitic: hasConj,
      forcesGenitive: hasPrep,
      makesDefiniteByPossessive: enclitic !== null,
      peelSteps: extraStep ? [...chain.steps, extraStep] : [...chain.steps],
    });
  };

  // Hypothesis A: No enclitic
  pushSeg(chain.remaining, null);

  // Hypothesis B: Try enclitic pronouns (only if NOT carrying الـ, since الـ + possessive enclitic is ungrammatical in Classical Arabic)
  if (!hasDef) {
    const rem = chain.remaining;
    const remBare = rem.map((s) => s.letter).join('');

    for (const spec of ENCLITIC_SPECS) {
      const suffixLen = spec.bare.length;
      if (rem.length - suffixLen < 2) continue;
      if (!remBare.endsWith(spec.bare)) continue;

      const suffixSlots = rem.slice(rem.length - suffixLen);
      // Disambiguate كَ vs كِ via kasra
      if (spec.requiredFirstDiacritic) {
        if (!suffixSlots[0].diacritics.includes(spec.requiredFirstDiacritic)) {
          continue;
        }
      } else if (spec.bare === 'ك' && suffixSlots[0].diacritics.includes('\u0650')) {
        // Explicit kasra on ك belongs exclusively to 2fs (ـكِ)
        continue;
      }

      const stemSlots = rem.slice(0, rem.length - suffixLen);
      const encliticObj: EncliticPronoun = {
        surface: joinSlots(suffixSlots) || spec.defaultSurface,
        bare: spec.bare,
        person: spec.person,
        gender: spec.gender,
        number: spec.number,
        roleOnVerb: 'OBJ',
        roleOnNoun: 'GEN_POSS',
        label: spec.label,
      };

      pushSeg(stemSlots, encliticObj, `Peel enclitic pronoun ${spec.label}`);

      // Arabic orthographic rule: taa marbuta (ة) becomes open taa (ت) before attached pronoun (e.g., مَدْرَسَتُهُ -> مَدْرَسَةُ + هُ)
      const lastStem = stemSlots[stemSlots.length - 1];
      if (lastStem && lastStem.letter === 'ت') {
        const restoredSlots: LetterSlot[] = [
          ...stemSlots.slice(0, -1),
          {
            letter: 'ة',
            diacritics: lastStem.diacritics,
            raw: 'ة' + lastStem.diacritics,
          },
        ];
        pushSeg(
          restoredSlots,
          encliticObj,
          `Peel enclitic ${spec.label} & restore ت -> ة`
        );
      }
    }
  }

  return results;
}

/**
 * Deterministically peels Arabic proclitics (وَ/فَ, بِ/لِ/كَ, الـ, لِلـ) and
 * enclitic pronouns (ـهُ, ـهَا, ـهُمْ, ـكَ, ـكِ, ـي, ـنِي, ـنَا) into all valid
 * morphological hypotheses so downstream root-pattern matching picks the exact
 * valid derivation without ever clipping root radicals (e.g. وَصَلَ, فَتَحَ, كَتَبَ).
 */
export function peelCliticHypotheses(rawToken: string): CliticSegmentation[] {
  const cleaned = rawToken.trim().replace(/[؟?!.,،؛:()«»"]/g, '');
  if (!cleaned) return [];

  const slots = splitLettersWithDiacritics(cleaned);
  const chains = generateProcliticChains(slots);

  const seen = new Set<string>();
  const hypotheses: CliticSegmentation[] = [];

  for (const chain of chains) {
    const variants = generateEncliticVariants(chain, cleaned);
    for (const seg of variants) {
      const key = `${seg.proclitics.map((p) => p.bare).join('+')}|${seg.stem}|${seg.enclitic?.bare ?? ''}:${seg.enclitic?.gender ?? ''}`;
      if (!seen.has(key)) {
        seen.add(key);
        hypotheses.push(seg);
      }
    }
  }

  // Prefer simpler segmentations first (fewer clitics), while still exposing all hypotheses
  hypotheses.sort((a, b) => {
    const scoreA = a.proclitics.length + (a.enclitic ? 1 : 0);
    const scoreB = b.proclitics.length + (b.enclitic ? 1 : 0);
    return scoreA - scoreB;
  });

  return hypotheses;
}

/**
 * Convenience inspector helper returning the richest stripped clitic summary
 * for a token (used for diagnostics when no lexicon match exists).
 */
export function inspectTokenClitics(rawToken: string): {
  token: string;
  bare: string;
  hypotheses: CliticSegmentation[];
} {
  return {
    token: rawToken,
    bare: stripDiacritics(rawToken),
    hypotheses: peelCliticHypotheses(rawToken),
  };
}
