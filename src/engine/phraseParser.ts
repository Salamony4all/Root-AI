import { resolveNominalAgreementTarget, resolveVerbAgreementGender } from './arabicOntology';
import { Gender, GrammaticalCase } from './lexicon';
import { GrammaticalNumber } from './morphology';
import { CandidateTuple, UnzippedToken } from './unzipper';

export type PhraseNodeKind =
  | 'NP_SIMPLE'
  | 'NP_IDAFAH'
  | 'NP_NAT'
  | 'PP'
  | 'VP'
  | 'CLAUSE_VERBAL'
  | 'CLAUSE_NOMINAL'
  | 'CLAUSE_KANA'
  | 'CLAUSE_INNA'
  | 'CLAUSE_PREPOSITIONAL'
  | 'CLAUSE_NEGATED';

export interface PhraseNode {
  kind: PhraseNodeKind;
  surface: string;
  startIdx: number;
  endIdx: number;
  head: CandidateTuple;
  gender: Gender;
  number: GrammaticalNumber;
  case: GrammaticalCase;
  definite: boolean;
  hasTanwin: boolean;
  ruleLabel: string;
  cost: number;
  isBrokenPlural?: boolean;
  isHuman?: boolean;
  children?: PhraseNode[];
}

export interface ClausePhraseParse {
  kind:
    | 'KANA'
    | 'INNA'
    | 'NOMINAL'
    | 'VERBAL_VSO'
    | 'VERBAL_VOS'
    | 'VERBAL_CLITIC_OBJ'
    | 'VERBAL_INTRANS'
    | 'PREP_CLAUSE'
    | 'PHRASE_IDAFAH'
    | 'PHRASE_NAT';
  polarity: 'POSITIVE' | 'NEGATIVE';
  negationParticle?: string;
  cost: number;
  valid: boolean;
  verb: CandidateTuple;
  subject: CandidateTuple;
  object: CandidateTuple;
  tree: PhraseNode;
  violations: string[];
}

export interface PhraseGrammarResult {
  parses: ClausePhraseParse[];
  diagnostics: string[];
}

function getNumber(c: CandidateTuple): GrammaticalNumber {
  return c.number ?? 'SG';
}

function joinSurfaces(tokens: UnzippedToken[], start: number, end: number): string {
  return tokens
    .slice(start, end)
    .map((t) => t.surface)
    .join(' ');
}

function makeSyntheticCandidate(
  surface: string,
  root: string,
  pattern: string,
  pos: CandidateTuple['pos'],
  gender: Gender,
  grammaticalCase: GrammaticalCase,
  definite: boolean,
  role: string,
  gloss: string,
  number: GrammaticalNumber = 'SG'
): CandidateTuple {
  return {
    surface,
    root,
    pattern,
    pos,
    gender,
    case: grammaticalCase,
    case_type: grammaticalCase === 'None' ? 'unmarked' : 'explicit',
    definite,
    role,
    gloss,
    number,
  };
}

/**
 * Builds a bottom-up chart of valid Noun Phrases (NP_SIMPLE, NP_IDAFAH, NP_NAT)
 * and Prepositional Phrases (PP) across all contiguous token spans [i, j).
 */
export function buildPhraseChart(tokens: UnzippedToken[]): {
  npChart: Map<string, PhraseNode[]>;
  ppChart: Map<string, PhraseNode[]>;
  rejectedNotes: string[];
} {
  const n = tokens.length;
  const npChart = new Map<string, PhraseNode[]>();
  const ppChart = new Map<string, PhraseNode[]>();
  const rejectedNotes: string[] = [];

  const spanKey = (i: number, j: number) => `${i}:${j}`;

  const addNP = (i: number, j: number, node: PhraseNode) => {
    const k = spanKey(i, j);
    const list = npChart.get(k) ?? [];
    const dup = list.some(
      (x) =>
        x.kind === node.kind &&
        x.head.root === node.head.root &&
        x.case === node.case &&
        x.gender === node.gender &&
        x.number === node.number &&
        x.definite === node.definite &&
        x.surface === node.surface
    );
    if (!dup) {
      list.push(node);
      npChart.set(k, list);
    }
  };

  const addPP = (i: number, j: number, node: PhraseNode) => {
    const k = spanKey(i, j);
    const list = ppChart.get(k) ?? [];
    const dup = list.some(
      (x) => x.head.root === node.head.root && x.surface === node.surface
    );
    if (!dup) {
      list.push(node);
      ppChart.set(k, list);
    }
  };

  // Span length 1: base NP_SIMPLE and proclitic-attached PP (e.g. بِكِتَابِهِ / لِلطَّالِبِ)
  for (let i = 0; i < n; i++) {
    const tok = tokens[i];
    for (const c of tok.candidates) {
      if (c.pos !== 'N') continue;

      if (c.clitics?.hasPrepositionProclitic) {
        if (c.case === 'Gen') {
          const prepSeg = c.clitics.proclitics.find((p) => p.kind === 'PREP')!;
          const prepHead = makeSyntheticCandidate(
            prepSeg.surface,
            prepSeg.bare === 'ب' ? 'WITH' : prepSeg.bare === 'ل' ? 'FOR' : 'LIKE',
            'PREP_CLITIC',
            'P',
            'M',
            'None',
            false,
            'preposition_proclitic',
            prepSeg.label
          );
          addPP(i, i + 1, {
            kind: 'PP',
            surface: tok.surface,
            startIdx: i,
            endIdx: i + 1,
            head: prepHead,
            gender: c.gender,
            number: getNumber(c),
            case: 'Gen',
            definite: c.definite,
            hasTanwin: Boolean(c.hasTanwin),
            ruleLabel: `Proclitic PP (${prepSeg.surface} + Gen)`,
            cost: 0,
            children: [
              {
                kind: 'NP_SIMPLE',
                surface: tok.surface,
                startIdx: i,
                endIdx: i + 1,
                head: c,
                gender: c.gender,
                number: getNumber(c),
                case: 'Gen',
                definite: c.definite,
                hasTanwin: Boolean(c.hasTanwin),
                ruleLabel: 'Genitive NP (مجرور)',
                cost: 0,
              },
            ],
          });
        } else {
          rejectedNotes.push(
            `Proclitic preposition on "${tok.surface}" requires Genitive case, got "${c.case}".`
          );
        }
        continue;
      }

      addNP(i, i + 1, {
        kind: 'NP_SIMPLE',
        surface: tok.surface,
        startIdx: i,
        endIdx: i + 1,
        head: c,
        gender: c.gender,
        number: getNumber(c),
        case: c.case,
        definite: c.definite,
        hasTanwin: Boolean(c.hasTanwin),
        ruleLabel: c.isBrokenPlural
          ? `Broken Plural NP (${c.isHuman === false ? '-human' : '+human'})`
          : c.definite
            ? 'Definite NP'
            : 'Indefinite NP',
        cost: 0,
        ...(c.isBrokenPlural ? { isBrokenPlural: true } : {}),
        ...(typeof c.isHuman === 'boolean' ? { isHuman: c.isHuman } : {}),
      });
    }
  }

  // Recursive spans of length 2..n
  for (let len = 2; len <= n; len++) {
    for (let i = 0; i + len <= n; i++) {
      const j = i + len;

      // A. Standalone Preposition + NP -> PP (e.g. فِي مَسْقَطَ, إِلَى الْمَدْرَسَةِ الْجَدِيدَةِ)
      const firstTok = tokens[i];
      const prepCands = firstTok.candidates.filter((c) => c.pos === 'P');
      if (prepCands.length > 0) {
        const objNPs = npChart.get(spanKey(i + 1, j)) ?? [];
        for (const prep of prepCands) {
          for (const obj of objNPs) {
            if (obj.case === 'Gen') {
              addPP(i, j, {
                kind: 'PP',
                surface: joinSurfaces(tokens, i, j),
                startIdx: i,
                endIdx: j,
                head: prep,
                gender: obj.gender,
                number: obj.number,
                case: 'Gen',
                definite: obj.definite,
                hasTanwin: false,
                ruleLabel: `Prepositional Phrase (${prep.surface} + Gen)`,
                cost: obj.cost,
                children: [obj],
              });
            } else {
              rejectedNotes.push(
                `Preposition "${prep.surface}" requires Genitive object, got "${obj.surface}" (${obj.case}).`
              );
            }
          }
        }
      }

      // B. Binary NP composition: Iḍāfah (الإضافة) and Naʿt (النعت)
      for (let k = i + 1; k < j; k++) {
        const leftNPs = npChart.get(spanKey(i, k)) ?? [];
        const rightNPs = npChart.get(spanKey(k, j)) ?? [];
        if (leftNPs.length === 0 || rightNPs.length === 0) continue;

        for (const left of leftNPs) {
          for (const right of rightNPs) {
            // 1. IḌĀFAH (الإضافة): left (المضاف) + right (المضاف إليه)
            // Strict guards:
            //   - left must be a simple noun (not already modified by Na't) with explicit/taqdīrī case
            //   - left must NOT have الـ (definite === false) and NOT have possessive enclitic
            //   - left must NOT have tanwīn (hasTanwin === false)
            //   - right MUST be strictly Genitive (case === 'Gen')
            //   - Resulting NP inherits definiteness from right, and case/gender/number from left!
            if (left.kind === 'NP_SIMPLE' && left.case !== 'None' && right.case === 'Gen') {
              const leftHasAl = left.definite || Boolean(left.head.clitics?.hasDefiniteArticle);
              const leftHasEnclitic = Boolean(left.head.clitics?.enclitic);
              if (leftHasAl) {
                rejectedNotes.push(
                  `Iḍāfah violation: construct head "${left.surface}" cannot carry definite article الـ.`
                );
              } else if (left.hasTanwin) {
                rejectedNotes.push(
                  `Iḍāfah violation: construct head "${left.surface}" cannot carry tanwīn.`
                );
              } else if (leftHasEnclitic) {
                rejectedNotes.push(
                  `Iḍāfah violation: construct head "${left.surface}" already has a possessive enclitic.`
                );
              } else {
                addNP(i, j, {
                  kind: 'NP_IDAFAH',
                  surface: joinSurfaces(tokens, i, j),
                  startIdx: i,
                  endIdx: j,
                  head: {
                    ...left.head,
                    surface: joinSurfaces(tokens, i, j),
                    definite: right.definite,
                  },
                  gender: left.gender,
                  number: left.number,
                  case: left.case,
                  definite: right.definite,
                  hasTanwin: false,
                  ruleLabel: `Iḍāfah (مضاف + مضاف إليه · def=${right.definite ? 'true' : 'false'})`,
                  cost: left.cost + right.cost,
                  children: [left, right],
                });
              }
            }

            // 2. NAʿT / ADJECTIVE (النعت): 4-way agreement (explicit/taqdīrī case, humanness-adjusted gender & number, definiteness)
            if (right.kind === 'NP_SIMPLE') {
              const natTarget = resolveNominalAgreementTarget(left);
              const hasValidCase = left.case !== 'None' && right.case !== 'None';
              const caseMatch = hasValidCase && left.case === right.case;
              const genderMatch = natTarget.expectedGender === right.gender;
              const numberMatch = natTarget.expectedNumber === right.number;
              const defMatch = left.definite === right.definite;

              if (caseMatch && genderMatch && numberMatch && defMatch) {
                // Guard against non-adjectival Naʿt modifiers: two proper nouns (e.g. مُوسَى عِيسَى),
                // locations, and Form I verbal nouns/maṣdars (e.g. الدَّرْسُ modifying الطَّبِيبُ in double-Nom clauses),
                // while preserving Badal apposition (e.g. الطَّالِبُ مُوسَى).
                const bothProper =
                  left.head.role === 'proper_noun' && right.head.role === 'proper_noun';
                const invalidNatModifier =
                  bothProper ||
                  right.head.role === 'location' ||
                  right.head.role === 'action' ||
                  right.head.pattern === 'فَعْل';
                if (!invalidNatModifier) {
                  addNP(i, j, {
                    kind: 'NP_NAT',
                    surface: joinSurfaces(tokens, i, j),
                    startIdx: i,
                    endIdx: j,
                    head: {
                      ...left.head,
                      surface: joinSurfaces(tokens, i, j),
                    },
                    gender: left.gender,
                    number: left.number,
                    case: left.case,
                    definite: left.definite,
                    hasTanwin: left.hasTanwin,
                    ...(left.isBrokenPlural ? { isBrokenPlural: true } : {}),
                    ...(typeof left.isHuman === 'boolean' ? { isHuman: left.isHuman } : {}),
                    ruleLabel: `Naʿt (4-way: ${left.case}/${natTarget.expectedGender}/${natTarget.expectedNumber}/${left.definite ? 'Def' : 'Indef'})`,
                    cost: left.cost + right.cost,
                    children: [left, right],
                  });
                }
              } else if (hasValidCase && defMatch && (caseMatch || genderMatch || numberMatch)) {
                // Record near-miss adjective disagreement for crisp HALT diagnostics
                const diffs: string[] = [];
                if (!caseMatch) diffs.push(`case ${left.case}≠${right.case}`);
                if (!genderMatch) diffs.push(`gender ${natTarget.expectedGender}≠${right.gender}`);
                if (!numberMatch) diffs.push(`number ${natTarget.expectedNumber}≠${right.number}`);
                rejectedNotes.push(
                  `Naʿt 4-way agreement mismatch between "${left.surface}" and "${right.surface}" (${diffs.join(', ')}).`
                );
              }
            }
          }
        }
      }
    }
  }

  return { npChart, ppChart, rejectedNotes };
}

function checkVerbSubjectAgreement(
  verb: CandidateTuple,
  subjectNP: PhraseNode
): string[] {
  const violations: string[] = [];
  const verbTarget = resolveVerbAgreementGender(subjectNP);
  if (verb.gender !== verbTarget.expectedGender) {
    violations.push(
      verbTarget.nonHumanPluralRuleApplied
        ? `Non-human plural verb agreement mismatch: [-human] plural "${subjectNP.surface}" requires Feminine (F) verb, got "${verb.surface}" (${verb.gender})`
        : `Verb-Subject gender mismatch: verb "${verb.surface}" is ${verb.gender}, subject "${subjectNP.surface}" is ${subjectNP.gender}`
    );
  }
  const verbNum = getNumber(verb);
  // Classical Arabic rule: in V-initial order, singular verb agrees with SG/DU/PL overt subject,
  // while explicitly dual/plural verb must match subject number.
  if (verbNum !== 'SG' && verbNum !== subjectNP.number) {
    violations.push(
      `Verb-Subject number mismatch: verb "${verb.surface}" is ${verbNum}, subject "${subjectNP.surface}" is ${subjectNP.number}`
    );
  }
  if (subjectNP.case !== 'Nom') {
    violations.push(
      `Subject case violation: "${subjectNP.surface}" has case "${subjectNP.case}", expected "Nom"`
    );
  }
  return violations;
}

/**
 * Recursive Clause & Phrase Grammar Verifier (Sprint 3):
 * Supports:
 *  - Kāna & Sisters (كان وأخواتها): Nom subject + Acc predicate (or PP)
 *  - Inna & Sisters (إنّ وأخواتها): Acc subject + Nom predicate (or PP)
 *  - Composable Nominal Clauses (مبتدأ وخبر) with Iḍāfah, Naʿt, Dual/Plural, and PP predicates
 *  - Composable Verbal Clauses (VSO, VOS, V+ObjClitic+S, V+S, V+S+PP, V+S+O+PP, Negated)
 *  - Standalone verified Iḍāfah / Naʿt Noun Phrases (when full-span NP is well-formed)
 */
export function parseWithPhraseGrammar(tokens: UnzippedToken[]): PhraseGrammarResult {
  const n = tokens.length;
  const parses: ClausePhraseParse[] = [];
  const diagnostics: string[] = [];

  if (n < 2) {
    return { parses, diagnostics: ['Input requires at least 2 tokens for phrase/clause verification.'] };
  }

  const { npChart, ppChart, rejectedNotes } = buildPhraseChart(tokens);
  diagnostics.push(...rejectedNotes);
  const spanKey = (i: number, j: number) => `${i}:${j}`;

  // =========================================================================
  // 1. KĀNA & SISTERS (كان وأخواتها): OP(KANA) + SubjectNP(Nom) + Pred(Acc NP or PP)
  // =========================================================================
  const kanaOps = tokens[0].candidates.filter(
    (c) => c.pos === 'OP' && c.operatorFamily === 'KANA'
  );
  if (kanaOps.length > 0 && n >= 3) {
    for (const op of kanaOps) {
      for (let split = 2; split < n; split++) {
        const subjNPs = npChart.get(spanKey(1, split)) ?? [];
        const predNPs = npChart.get(spanKey(split, n)) ?? [];
        const predPPs = ppChart.get(spanKey(split, n)) ?? [];

        for (const subj of subjNPs) {
          for (const pred of predNPs) {
            const violations: string[] = [];
            const kanaVerbTarget = resolveVerbAgreementGender(subj);
            const kanaPredTarget = resolveNominalAgreementTarget(subj);
            if (op.gender !== kanaVerbTarget.expectedGender) {
              violations.push(
                `Kāna gender mismatch: "${op.surface}" (${op.gender}) vs subject "${subj.surface}" (expected ${kanaVerbTarget.expectedGender}).`
              );
            }
            if (subj.case !== 'Nom') {
              violations.push(
                `Kāna subject (اسم كان) case violation: "${subj.surface}" is "${subj.case}", expected "Nom".`
              );
            }
            if (pred.case !== 'Acc') {
              violations.push(
                `Kāna predicate (خبر كان) case violation: "${pred.surface}" is "${pred.case}", expected "Acc".`
              );
            }
            if (kanaPredTarget.expectedGender !== pred.gender) {
              violations.push(
                `Kāna subject-predicate gender mismatch: "${subj.surface}" expects ${kanaPredTarget.expectedGender}, got "${pred.surface}" (${pred.gender}).`
              );
            }
            if (kanaPredTarget.expectedNumber !== pred.number) {
              violations.push(
                `Kāna subject-predicate number mismatch: "${subj.surface}" expects ${kanaPredTarget.expectedNumber}, got "${pred.surface}" (${pred.number}).`
              );
            }

            const valid = violations.length === 0;
            parses.push({
              kind: 'KANA',
              polarity: op.root === 'ل-ي-س' ? 'NEGATIVE' : 'POSITIVE',
              cost: valid ? 1 + subj.cost + pred.cost : Infinity,
              valid,
              verb: op,
              subject: subj.head,
              object: pred.head,
              violations,
              tree: {
                kind: 'CLAUSE_KANA',
                surface: joinSurfaces(tokens, 0, n),
                startIdx: 0,
                endIdx: n,
                head: op,
                gender: subj.gender,
                number: subj.number,
                case: 'None',
                definite: subj.definite,
                hasTanwin: false,
                ruleLabel: `Kāna Clause (${op.surface} + Nom Subj + Acc Pred)`,
                cost: valid ? 1 : Infinity,
                children: [subj, pred],
              },
            });
          }

          for (const pp of predPPs) {
            const violations: string[] = [];
            const kanaPpTarget = resolveVerbAgreementGender(subj);
            if (op.gender !== kanaPpTarget.expectedGender) {
              violations.push(
                `Kāna gender mismatch: "${op.surface}" (${op.gender}) vs subject "${subj.surface}" (expected ${kanaPpTarget.expectedGender}).`
              );
            }
            if (subj.case !== 'Nom') {
              violations.push(
                `Kāna subject (اسم كان) case violation: "${subj.surface}" is "${subj.case}", expected "Nom".`
              );
            }
            const valid = violations.length === 0;
            parses.push({
              kind: 'KANA',
              polarity: op.root === 'ل-ي-س' ? 'NEGATIVE' : 'POSITIVE',
              cost: valid ? 1 + subj.cost + pp.cost : Infinity,
              valid,
              verb: op,
              subject: subj.head,
              object: pp.children?.[0]?.head ?? pp.head,
              violations,
              tree: {
                kind: 'CLAUSE_KANA',
                surface: joinSurfaces(tokens, 0, n),
                startIdx: 0,
                endIdx: n,
                head: op,
                gender: subj.gender,
                number: subj.number,
                case: 'None',
                definite: subj.definite,
                hasTanwin: false,
                ruleLabel: `Kāna Clause (${op.surface} + Nom Subj + PP Pred)`,
                cost: valid ? 1 : Infinity,
                children: [subj, pp],
              },
            });
          }
        }
      }
    }
  }

  // =========================================================================
  // 2. INNA & SISTERS (إنّ وأخواتها): OP(INNA) + SubjectNP(Acc) + Pred(Nom NP or PP)
  // =========================================================================
  const innaOps = tokens[0].candidates.filter(
    (c) => c.pos === 'OP' && c.operatorFamily === 'INNA'
  );
  if (innaOps.length > 0 && n >= 3) {
    for (const op of innaOps) {
      for (let split = 2; split < n; split++) {
        const subjNPs = npChart.get(spanKey(1, split)) ?? [];
        const predNPs = npChart.get(spanKey(split, n)) ?? [];
        const predPPs = ppChart.get(spanKey(split, n)) ?? [];

        for (const subj of subjNPs) {
          for (const pred of predNPs) {
            const violations: string[] = [];
            if (subj.case !== 'Acc') {
              violations.push(
                `Inna subject (اسم إنّ) case violation: "${subj.surface}" is "${subj.case}", expected "Acc".`
              );
            }
            if (pred.case !== 'Nom') {
              violations.push(
                `Inna predicate (خبر إنّ) case violation: "${pred.surface}" is "${pred.case}", expected "Nom".`
              );
            }
            const innaTarget = resolveNominalAgreementTarget(subj);
            if (innaTarget.expectedGender !== pred.gender) {
              violations.push(
                `Inna subject-predicate gender mismatch: "${subj.surface}" expects ${innaTarget.expectedGender}, got "${pred.surface}" (${pred.gender}).`
              );
            }
            if (innaTarget.expectedNumber !== pred.number) {
              violations.push(
                `Inna subject-predicate number mismatch: "${subj.surface}" expects ${innaTarget.expectedNumber}, got "${pred.surface}" (${pred.number}).`
              );
            }

            const valid = violations.length === 0;
            parses.push({
              kind: 'INNA',
              polarity: 'POSITIVE',
              cost: valid ? 1 + subj.cost + pred.cost : Infinity,
              valid,
              verb: op,
              subject: subj.head,
              object: pred.head,
              violations,
              tree: {
                kind: 'CLAUSE_INNA',
                surface: joinSurfaces(tokens, 0, n),
                startIdx: 0,
                endIdx: n,
                head: op,
                gender: subj.gender,
                number: subj.number,
                case: 'None',
                definite: subj.definite,
                hasTanwin: false,
                ruleLabel: `Inna Clause (${op.surface} + Acc Subj + Nom Pred)`,
                cost: valid ? 1 : Infinity,
                children: [subj, pred],
              },
            });
          }

          for (const pp of predPPs) {
            const violations: string[] = [];
            if (subj.case !== 'Acc') {
              violations.push(
                `Inna subject (اسم إنّ) case violation: "${subj.surface}" is "${subj.case}", expected "Acc".`
              );
            }
            const valid = violations.length === 0;
            parses.push({
              kind: 'INNA',
              polarity: 'POSITIVE',
              cost: valid ? 1 + subj.cost + pp.cost : Infinity,
              valid,
              verb: op,
              subject: subj.head,
              object: pp.children?.[0]?.head ?? pp.head,
              violations,
              tree: {
                kind: 'CLAUSE_INNA',
                surface: joinSurfaces(tokens, 0, n),
                startIdx: 0,
                endIdx: n,
                head: op,
                gender: subj.gender,
                number: subj.number,
                case: 'None',
                definite: subj.definite,
                hasTanwin: false,
                ruleLabel: `Inna Clause (${op.surface} + Acc Subj + PP Pred)`,
                cost: valid ? 1 : Infinity,
                children: [subj, pp],
              },
            });
          }
        }
      }
    }
  }

  // =========================================================================
  // 3. COMPOSABLE VERBAL CLAUSES (optional NEG + V + NP/PP arguments)
  // =========================================================================
  const hasLeadingNeg = tokens[0].candidates.some((c) => c.pos === 'NEG');
  const verbIdx = hasLeadingNeg ? 1 : 0;
  const polarity: 'POSITIVE' | 'NEGATIVE' = hasLeadingNeg ? 'NEGATIVE' : 'POSITIVE';
  const negSurface = hasLeadingNeg ? tokens[0].surface : undefined;

  if (verbIdx < n) {
    const verbCands = tokens[verbIdx].candidates.filter((c) => c.pos === 'V');
    const argStart = verbIdx + 1;

    for (const verb of verbCands) {
      const enclitic = verb.clitics?.enclitic ?? null;

      // 3A. Verb WITH attached Object Enclitic Pronoun (e.g. وَكَتَبَهُ الطَّالِبُ / كَتَبَهُ الطَّالِبُ الْمُجْتَهِدُ)
      if (enclitic && argStart < n) {
        const subjNPs = npChart.get(spanKey(argStart, n)) ?? [];
        const objPronounCand = makeSyntheticCandidate(
          enclitic.surface,
          'PRON',
          'ENCLITIC_OBJ',
          'N',
          enclitic.gender === 'F' ? 'F' : 'M',
          'Acc',
          true,
          'object_pronoun',
          enclitic.label,
          enclitic.number
        );

        for (const subj of subjNPs) {
          const violations = checkVerbSubjectAgreement(verb, subj);
          const valid = violations.length === 0;
          parses.push({
            kind: 'VERBAL_CLITIC_OBJ',
            polarity,
            ...(negSurface ? { negationParticle: negSurface } : {}),
            cost: valid ? 1 + subj.cost : Infinity,
            valid,
            verb,
            subject: subj.head,
            object: objPronounCand,
            violations,
            tree: {
              kind: hasLeadingNeg ? 'CLAUSE_NEGATED' : 'CLAUSE_VERBAL',
              surface: joinSurfaces(tokens, 0, n),
              startIdx: 0,
              endIdx: n,
              head: verb,
              gender: verb.gender,
              number: subj.number,
              case: 'None',
              definite: subj.definite,
              hasTanwin: false,
              ruleLabel: `Verbal Clause (V+ObjClitic ${enclitic.surface} + Subj NP)`,
              cost: valid ? 1 : Infinity,
              children: [subj],
            },
          });
        }
      }

      // 3B. Transitive V + NP1 + NP2 (VSO cost 1 / VOS cost 5), optionally followed by trailing PP
      if (!enclitic && argStart + 2 <= n) {
        for (let s1 = argStart + 1; s1 < n; s1++) {
          const firstNPs = npChart.get(spanKey(argStart, s1)) ?? [];
          if (firstNPs.length === 0) continue;

          // Case 1: V + NP1 + NP2 (exact span end = n)
          const secondNPs = npChart.get(spanKey(s1, n)) ?? [];
          for (const np1 of firstNPs) {
            for (const np2 of secondNPs) {
              // VSO: subject = np1, object = np2
              const vsoViolations = [
                ...checkVerbSubjectAgreement(verb, np1),
                ...(np2.case !== 'Acc'
                  ? [`Object case violation: "${np2.surface}" is "${np2.case}", expected "Acc"`]
                  : []),
              ];
              const vsoValid = vsoViolations.length === 0;
              parses.push({
                kind: 'VERBAL_VSO',
                polarity,
                ...(negSurface ? { negationParticle: negSurface } : {}),
                cost: vsoValid ? 1 + np1.cost + np2.cost : Infinity,
                valid: vsoValid,
                verb,
                subject: np1.head,
                object: np2.head,
                violations: vsoViolations,
                tree: {
                  kind: hasLeadingNeg ? 'CLAUSE_NEGATED' : 'CLAUSE_VERBAL',
                  surface: joinSurfaces(tokens, 0, n),
                  startIdx: 0,
                  endIdx: n,
                  head: verb,
                  gender: verb.gender,
                  number: np1.number,
                  case: 'None',
                  definite: np1.definite,
                  hasTanwin: false,
                  ruleLabel: 'Composable VSO Clause (V + Subj NP + Obj NP)',
                  cost: vsoValid ? 1 : Infinity,
                  children: [np1, np2],
                },
              });

              // VOS: object = np1, subject = np2
              const vosViolations = [
                ...checkVerbSubjectAgreement(verb, np2),
                ...(np1.case !== 'Acc'
                  ? [`Object case violation: "${np1.surface}" is "${np1.case}", expected "Acc"`]
                  : []),
              ];
              const vosValid = vosViolations.length === 0;
              parses.push({
                kind: 'VERBAL_VOS',
                polarity,
                ...(negSurface ? { negationParticle: negSurface } : {}),
                cost: vosValid ? 5 + np1.cost + np2.cost : Infinity,
                valid: vosValid,
                verb,
                subject: np2.head,
                object: np1.head,
                violations: vosViolations,
                tree: {
                  kind: hasLeadingNeg ? 'CLAUSE_NEGATED' : 'CLAUSE_VERBAL',
                  surface: joinSurfaces(tokens, 0, n),
                  startIdx: 0,
                  endIdx: n,
                  head: verb,
                  gender: verb.gender,
                  number: np2.number,
                  case: 'None',
                  definite: np2.definite,
                  hasTanwin: false,
                  ruleLabel: 'Composable VOS Clause (V + Obj NP + Subj NP)',
                  cost: vosValid ? 5 : Infinity,
                  children: [np1, np2],
                },
              });
            }
          }

          // Case 2: V + SubjNP + PP (e.g. يَصِلُ الطَّالِبُ إِلَى مَسْقَطَ / ذَهَبَ الطَّالِبُ إِلَى الْمَدْرَسَةِ)
          const trailingPPs = ppChart.get(spanKey(s1, n)) ?? [];
          for (const subj of firstNPs) {
            for (const pp of trailingPPs) {
              const violations = checkVerbSubjectAgreement(verb, subj);
              const valid = violations.length === 0;
              parses.push({
                kind: 'VERBAL_INTRANS',
                polarity,
                ...(negSurface ? { negationParticle: negSurface } : {}),
                cost: valid ? 1 + subj.cost + pp.cost : Infinity,
                valid,
                verb,
                subject: subj.head,
                object: pp.children?.[0]?.head ?? pp.head,
                violations,
                tree: {
                  kind: hasLeadingNeg ? 'CLAUSE_NEGATED' : 'CLAUSE_VERBAL',
                  surface: joinSurfaces(tokens, 0, n),
                  startIdx: 0,
                  endIdx: n,
                  head: verb,
                  gender: verb.gender,
                  number: subj.number,
                  case: 'None',
                  definite: subj.definite,
                  hasTanwin: false,
                  ruleLabel: `Verbal + PP Clause (V + Subj NP + ${pp.head.surface} PP)`,
                  cost: valid ? 1 : Infinity,
                  children: [subj, pp],
                },
              });
            }
          }

          // Case 3: V + SubjNP + ObjNP + PP (e.g. كَتَبَ الطَّالِبُ الدَّرْسَ بِكِتَابِهِ / فِي الْمَدْرَسَةِ)
          for (let s2 = s1 + 1; s2 < n; s2++) {
            const objNPs = npChart.get(spanKey(s1, s2)) ?? [];
            const endPPs = ppChart.get(spanKey(s2, n)) ?? [];
            if (objNPs.length === 0 || endPPs.length === 0) continue;

            for (const subj of firstNPs) {
              for (const obj of objNPs) {
                for (const pp of endPPs) {
                  const violations = [
                    ...checkVerbSubjectAgreement(verb, subj),
                    ...(obj.case !== 'Acc'
                      ? [`Object case violation: "${obj.surface}" is "${obj.case}", expected "Acc"`]
                      : []),
                  ];
                  const valid = violations.length === 0;
                  parses.push({
                    kind: 'VERBAL_VSO',
                    polarity,
                    ...(negSurface ? { negationParticle: negSurface } : {}),
                    cost: valid ? 1 + subj.cost + obj.cost + pp.cost : Infinity,
                    valid,
                    verb,
                    subject: subj.head,
                    object: obj.head,
                    violations,
                    tree: {
                      kind: hasLeadingNeg ? 'CLAUSE_NEGATED' : 'CLAUSE_VERBAL',
                      surface: joinSurfaces(tokens, 0, n),
                      startIdx: 0,
                      endIdx: n,
                      head: verb,
                      gender: verb.gender,
                      number: subj.number,
                      case: 'None',
                      definite: subj.definite,
                      hasTanwin: false,
                      ruleLabel: `Extended VSO + PP Clause (V + Subj + Obj + PP)`,
                      cost: valid ? 1 : Infinity,
                      children: [subj, obj, pp],
                    },
                  });
                }
              }
            }
          }
        }
      }

      // 3C. Intransitive V + SubjectNP (e.g. يَصِلُ الطَّالِبُ / اِجْتَهَدَ الطَّالِبُ الْمُجْتَهِدُ)
      if (!enclitic && argStart < n) {
        const subjNPs = npChart.get(spanKey(argStart, n)) ?? [];
        for (const subj of subjNPs) {
          const violations = checkVerbSubjectAgreement(verb, subj);
          const valid = violations.length === 0;
          const emptyObj = makeSyntheticCandidate(
            '∅',
            'INTRANS',
            'INTRANS',
            'N',
            subj.gender,
            'None',
            false,
            'intransitive_none',
            'Intransitive verb (no direct object)'
          );
          parses.push({
            kind: 'VERBAL_INTRANS',
            polarity,
            ...(negSurface ? { negationParticle: negSurface } : {}),
            cost: valid ? 2 + subj.cost : Infinity,
            valid,
            verb,
            subject: subj.head,
            object: emptyObj,
            violations,
            tree: {
              kind: hasLeadingNeg ? 'CLAUSE_NEGATED' : 'CLAUSE_VERBAL',
              surface: joinSurfaces(tokens, 0, n),
              startIdx: 0,
              endIdx: n,
              head: verb,
              gender: verb.gender,
              number: subj.number,
              case: 'None',
              definite: subj.definite,
              hasTanwin: false,
              ruleLabel: 'Intransitive Verbal Clause (V + Subj NP)',
              cost: valid ? 2 : Infinity,
              children: [subj],
            },
          });
        }
      }
    }
  }

  // =========================================================================
  // 4. COMPOSABLE NOMINAL CLAUSES (مبتدأ وخبر: SubjNP + PredNP or PP)
  // =========================================================================
  if (kanaOps.length === 0 && innaOps.length === 0 && !hasLeadingNeg) {
    for (let split = 1; split < n; split++) {
      const subjNPs = npChart.get(spanKey(0, split)) ?? [];
      const predNPs = npChart.get(spanKey(split, n)) ?? [];
      const predPPs = ppChart.get(spanKey(split, n)) ?? [];

      for (const subj of subjNPs) {
        // Nominal NP predicate: require Subject Nom + Predicate Nom + Gender + Number agreement.
        // Crucially, distinguish Definite + Indefinite (الطَّالِبُ مُجْتَهِدٌ -> IS_A) from
        // Definite + Definite (الطَّالِبُ الْمُجْتَهِدُ -> Na't phrase, handled in section 5!).
        for (const pred of predNPs) {
          if (subj.definite && pred.definite && subj.kind === 'NP_SIMPLE' && pred.kind === 'NP_SIMPLE') {
            // Two definite simple nouns with matching gender/number/case form an NP_NAT phrase, not an IS_A clause
            continue;
          }
          const violations: string[] = [];
          if (subj.case !== 'Nom') {
            violations.push(
              `Subject (مبتدأ) case violation: "${subj.surface}" is "${subj.case}", expected "Nom".`
            );
          }
          if (pred.case !== 'Nom') {
            violations.push(
              `Predicate (خبر) case violation: "${pred.surface}" is "${pred.case}", expected "Nom".`
            );
          }
          const nomTarget = resolveNominalAgreementTarget(subj);
          if (nomTarget.expectedGender !== pred.gender) {
            violations.push(
              nomTarget.nonHumanPluralRuleApplied
                ? `Non-human plural gender violation: [-human] plural "${subj.surface}" requires Feminine Singular (F/SG) predicate, got "${pred.surface}" (${pred.gender}/${pred.number}).`
                : `Nominal gender mismatch: "${subj.surface}" (${subj.gender}) vs "${pred.surface}" (${pred.gender}).`
            );
          }
          if (nomTarget.expectedNumber !== pred.number) {
            violations.push(
              nomTarget.nonHumanPluralRuleApplied
                ? `Non-human plural number violation: [-human] plural "${subj.surface}" requires Feminine Singular (F/SG) predicate, got "${pred.surface}" (${pred.gender}/${pred.number}).`
                : `Nominal number mismatch: "${subj.surface}" (${subj.number}) vs "${pred.surface}" (${pred.number}).`
            );
          }
          const valid = violations.length === 0;
          const copula = makeSyntheticCandidate(
            'IS_A',
            'IS_A',
            'NOMINAL_COPULA',
            'V',
            subj.gender,
            'None',
            false,
            'nominal_copula',
            'Implicit Arabic nominal copula (مبتدأ وخبر)',
            subj.number
          );
          parses.push({
            kind: 'NOMINAL',
            polarity: 'POSITIVE',
            cost: valid ? 1 + subj.cost + pred.cost : Infinity,
            valid,
            verb: copula,
            subject: subj.head,
            object: pred.head,
            violations,
            tree: {
              kind: 'CLAUSE_NOMINAL',
              surface: joinSurfaces(tokens, 0, n),
              startIdx: 0,
              endIdx: n,
              head: copula,
              gender: subj.gender,
              number: subj.number,
              case: 'Nom',
              definite: subj.definite,
              hasTanwin: false,
              ruleLabel: `Nominal Clause (مبتدأ + خبر · ${subj.gender}/${subj.number})`,
              cost: valid ? 1 : Infinity,
              children: [subj, pred],
            },
          });
        }

        // Prepositional predicate: SubjNP(Nom) + PP (e.g. كِتَابُ الطَّالِبِ فِي الْمَدْرَسَةِ)
        for (const pp of predPPs) {
          const violations: string[] = [];
          if (subj.case !== 'Nom') {
            violations.push(
              `Subject case violation: "${subj.surface}" is "${subj.case}", expected "Nom".`
            );
          }
          const valid = violations.length === 0;
          parses.push({
            kind: 'PREP_CLAUSE',
            polarity: 'POSITIVE',
            cost: valid ? 1 + subj.cost + pp.cost : Infinity,
            valid,
            verb: pp.head,
            subject: subj.head,
            object: pp.children?.[0]?.head ?? pp.head,
            violations,
            tree: {
              kind: 'CLAUSE_PREPOSITIONAL',
              surface: joinSurfaces(tokens, 0, n),
              startIdx: 0,
              endIdx: n,
              head: pp.head,
              gender: subj.gender,
              number: subj.number,
              case: 'None',
              definite: subj.definite,
              hasTanwin: false,
              ruleLabel: `Prepositional Nominal Clause (Subj NP + ${pp.head.surface} PP)`,
              cost: valid ? 1 : Infinity,
              children: [subj, pp],
            },
          });
        }
      }
    }
  }

  // =========================================================================
  // 5. STANDALONE VERIFIED PHRASES (Iḍāfah / Naʿt full-span NP when no full clause survived)
  // =========================================================================
  const hasSurvivingClause = parses.some((p) => p.valid);
  if (!hasSurvivingClause) {
    const fullNPs = npChart.get(spanKey(0, n)) ?? [];
    for (const np of fullNPs) {
      if (np.kind === 'NP_IDAFAH' || np.kind === 'NP_NAT') {
        const leftChild = np.children?.[0];
        const rightChild = np.children?.[1];
        const synthOp = makeSyntheticCandidate(
          np.kind === 'NP_IDAFAH' ? 'IDAFAH' : 'NAT',
          np.kind === 'NP_IDAFAH' ? 'IDAFAH' : 'NAT',
          np.kind,
          'N',
          np.gender,
          np.case,
          np.definite,
          np.kind === 'NP_IDAFAH' ? 'idafah_construct' : 'nat_modifier',
          np.ruleLabel,
          np.number
        );
        parses.push({
          kind: np.kind === 'NP_IDAFAH' ? 'PHRASE_IDAFAH' : 'PHRASE_NAT',
          polarity: 'POSITIVE',
          cost: 2 + np.cost,
          valid: true,
          verb: synthOp,
          subject: leftChild?.head ?? np.head,
          object: rightChild?.head ?? np.head,
          violations: [],
          tree: np,
        });
      }
    }
  }

  return { parses, diagnostics };
}
