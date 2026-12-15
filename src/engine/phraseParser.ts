import { resolveNominalAgreementTarget, resolveVerbAgreementGender } from './arabicOntology';
import { Gender, GrammaticalCase } from './lexicon';
import { GrammaticalNumber } from './morphology';
import { CandidateTuple, UnzippedToken } from './unzipper';

export type PhraseNodeKind =
  | 'NP_SIMPLE'
  | 'NP_IDAFAH'
  | 'NP_NAT'
  | 'NP_DEM'
  | 'NP_REL'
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
      if (c.pos === 'OP' && c.operatorFamily === 'DEM') {
        for (const demCase of ['Nom', 'Acc', 'Gen'] as GrammaticalCase[]) {
          addNP(i, i + 1, {
            kind: 'NP_SIMPLE',
            surface: tok.surface,
            startIdx: i,
            endIdx: i + 1,
            head: {
              ...c,
              pos: 'N',
              case: demCase,
              case_type: 'taqdiri',
            },
            gender: c.gender,
            number: getNumber(c),
            case: demCase,
            definite: true,
            hasTanwin: false,
            ruleLabel: `Demonstrative NP (${tok.surface})`,
            cost: 0,
          });
        }
        continue;
      }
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

      // A2. Demonstrative + Definite NP -> NP_DEM (هَذَا الطَّالِبُ / هَذِهِ الْمَدْرَسَةُ / هَذَا الْكِتَابَ)
      const demCands = firstTok.candidates.filter(
        (c) => c.pos === 'OP' && c.operatorFamily === 'DEM'
      );
      if (demCands.length > 0) {
        const rightNPs = npChart.get(spanKey(i + 1, j)) ?? [];
        for (const dem of demCands) {
          for (const right of rightNPs) {
            if (!right.definite) continue;
            const target = resolveNominalAgreementTarget(right);
            const demNum = getNumber(dem);
            if (dem.gender === target.expectedGender && demNum === target.expectedNumber) {
              addNP(i, j, {
                kind: 'NP_DEM',
                surface: joinSurfaces(tokens, i, j),
                startIdx: i,
                endIdx: j,
                head: {
                  ...right.head,
                  surface: joinSurfaces(tokens, i, j),
                },
                gender: right.gender,
                number: right.number,
                case: right.case,
                definite: true,
                hasTanwin: false,
                ...(right.isBrokenPlural ? { isBrokenPlural: true } : {}),
                ...(typeof right.isHuman === 'boolean' ? { isHuman: right.isHuman } : {}),
                ruleLabel: `Demonstrative NP (${dem.surface} + ${right.surface})`,
                cost: right.cost,
                children: [right],
              });
            } else {
              rejectedNotes.push(
                `Demonstrative agreement mismatch: "${dem.surface}" (${dem.gender}/${demNum}) vs "${right.surface}" (${target.expectedGender}/${target.expectedNumber}).`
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
                const leftBare = left.head.surface.replace(/[\u064B-\u0652\u0670]/g, '').replace(/^ال/, '');
                const rightBare = right.head.surface.replace(/[\u064B-\u0652\u0670]/g, '').replace(/^ال/, '');
                const CONCRETE_HUMAN_ENTITY_NOUNS = new Set([
                  'طالب', 'طالبة', 'طلاب', 'معلم', 'معلمة', 'معلمون', 'معلمين',
                  'طبيب', 'طبيبة', 'ولد', 'بنت', 'طفل', 'رجل', 'مرأة', 'امرأة',
                  'فلاح', 'مسافر', 'مدير', 'مهندس', 'موظف', 'صديق', 'عميل', 'ملك', 'إنسان', 'انسان',
                ]);
                const bothDistinctHumanEntities =
                  leftBare !== rightBare &&
                  CONCRETE_HUMAN_ENTITY_NOUNS.has(leftBare) &&
                  CONCRETE_HUMAN_ENTITY_NOUNS.has(rightBare);
                const isConcreteNonAdjTemplate =
                  right.head.role === 'noun_template' &&
                  (right.head.pattern === 'فِعَال' ||
                    right.head.pattern === 'فُعَال' ||
                    right.head.pattern === 'فَعَّال' ||
                    right.head.pattern === 'مَفْعَل' ||
                    right.head.pattern === 'مَفْعَلَة' ||
                    right.head.pattern === 'فُعْل');
                const invalidNatModifier =
                  bothProper ||
                  bothDistinctHumanEntities ||
                  right.head.operatorFamily === 'DEM' ||
                  right.head.role === 'common_noun' ||
                  right.head.role === 'location' ||
                  right.head.role === 'action' ||
                  right.head.role === 'result' ||
                  right.head.role === 'masdar' ||
                  right.head.pattern === 'فَعْل' ||
                  isConcreteNonAdjTemplate;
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
      // C. Relative Clause NP (الاسم الموصول + الصلة): Antecedent NP(Def) + REL_PRON + Relative Clause -> NP_REL
      for (let r = i + 1; r < j - 1; r++) {
        const antNPs = npChart.get(spanKey(i, r)) ?? [];
        const relCands = tokens[r].candidates.filter(
          (c) => c.pos === 'OP' && c.operatorFamily === 'REL'
        );
        if (antNPs.length === 0 || relCands.length === 0) continue;

        const relStart = r + 1;
        const relSpanLen = j - relStart;
        const innerPPs = ppChart.get(spanKey(relStart, j)) ?? [];
        const innerVerbCands = tokens[relStart].candidates.filter((c) => c.pos === 'V');

        for (const ant of antNPs) {
          for (const rel of relCands) {
            if (!ant.definite) {
              rejectedNotes.push(
                `Relative clause violation: antecedent "${ant.surface}" must be definite before "${rel.surface}".`
              );
              continue;
            }
            const relTarget = resolveNominalAgreementTarget(ant);
            if (rel.gender !== relTarget.expectedGender || rel.number !== relTarget.expectedNumber) {
              rejectedNotes.push(
                `Relative pronoun agreement mismatch: "${ant.surface}" (${relTarget.expectedGender}/${relTarget.expectedNumber}) vs "${rel.surface}" (${rel.gender}/${rel.number}).`
              );
              continue;
            }
            if (rel.case !== 'None' && ant.case !== 'None' && rel.case !== ant.case) {
              rejectedNotes.push(
                `Dual relative pronoun case mismatch: "${ant.surface}" (${ant.case}) vs "${rel.surface}" (${rel.case}).`
              );
              continue;
            }

            const pushRelNP = (clauseCost: number, clauseRule: string, clauseChildren: PhraseNode[]) => {
              addNP(i, j, {
                kind: 'NP_REL',
                surface: joinSurfaces(tokens, i, j),
                startIdx: i,
                endIdx: j,
                head: {
                  ...ant.head,
                  surface: joinSurfaces(tokens, i, j),
                },
                gender: ant.gender,
                number: ant.number,
                case: ant.case,
                definite: true,
                hasTanwin: false,
                ...(ant.isBrokenPlural ? { isBrokenPlural: true } : {}),
                ...(typeof ant.isHuman === 'boolean' ? { isHuman: ant.isHuman } : {}),
                ruleLabel: `Relative NP (${ant.surface} + ${rel.surface} + ${clauseRule})`,
                cost: ant.cost + clauseCost,
                children: [ant, ...clauseChildren],
              });
            };

            // 1. Prepositional relative clause: الطالب الذي في المدرسة
            for (const pp of innerPPs) {
              pushRelNP(pp.cost, `PP(${pp.head.surface})`, [pp]);
            }

            // 2. Verbal relative clauses:
            const antVerbTarget = resolveVerbAgreementGender(ant);
            for (const v of innerVerbCands) {
              const vNum = getNumber(v);
              const enclitic = v.clitics?.enclitic ?? null;

              // 2a. Resumptive object enclitic + overt nominative subject: الكتاب الذي قرأه الطالب
              if (enclitic && relSpanLen >= 2) {
                const subjNPs = npChart.get(spanKey(relStart + 1, j)) ?? [];
                for (const subj of subjNPs) {
                  const vViol = checkVerbSubjectAgreement(v, subj);
                  if (vViol.length === 0) {
                    pushRelNP(subj.cost, `V+ObjClitic+Subj`, [subj]);
                  }
                }
                continue;
              }

              // Subject-gap relative verb must agree with antecedent
              if (v.gender !== antVerbTarget.expectedGender) {
                rejectedNotes.push(
                  `Relative verb gender mismatch: antecedent "${ant.surface}" expects ${antVerbTarget.expectedGender}, got verb "${v.surface}" (${v.gender}).`
                );
                continue;
              }
              if (vNum !== 'SG' && vNum !== ant.number) {
                rejectedNotes.push(
                  `Relative verb number mismatch: antecedent "${ant.surface}" (${ant.number}) vs verb "${v.surface}" (${vNum}).`
                );
                continue;
              }

              if (relSpanLen === 1) {
                // Intransitive V: الطالب الذي نجح
                pushRelNP(0, `V(${v.surface})`, []);
              } else {
                // V + ObjNP(Acc): الطالب الذي كتب الدرس
                const objNPs = npChart.get(spanKey(relStart + 1, j)) ?? [];
                for (const obj of objNPs) {
                  if (obj.case === 'Acc') {
                    pushRelNP(obj.cost, `V+Obj(${obj.surface})`, [obj]);
                  } else {
                    rejectedNotes.push(
                      `Relative clause object case violation: "${obj.surface}" is "${obj.case}", expected "Acc".`
                    );
                  }
                }
                // V + PP: الطالب الذي ذهب إلى المدرسة
                const tailPPs = ppChart.get(spanKey(relStart + 1, j)) ?? [];
                for (const pp of tailPPs) {
                  pushRelNP(pp.cost, `V+PP(${pp.head.surface})`, [pp]);
                }
                // V + ObjNP(Acc) + PP: الطالب الذي كتب الدرس في المدرسة
                for (let m = relStart + 2; m < j; m++) {
                  const midObjs = npChart.get(spanKey(relStart + 1, m)) ?? [];
                  const endPPs = ppChart.get(spanKey(m, j)) ?? [];
                  for (const obj of midObjs) {
                    if (obj.case !== 'Acc') continue;
                    for (const pp of endPPs) {
                      pushRelNP(obj.cost + pp.cost, `V+Obj+PP`, [obj, pp]);
                    }
                  }
                }
              }
            }
          }
        }
      }
    }
  }

  return { npChart, ppChart, rejectedNotes };
}

const DITRANSITIVE_ROOTS = new Set([
  'ع-ط-و', 'ع-ط-ي', 'م-ن-ح', 'و-ه-ب', 'ع-ل-م', 'س-أ-ل', 'ك-س-و', 'ل-ب-س',
  'ج-ع-ل', 'ظ-ن-ن', 'ح-س-ب', 'ع-د-د', 'و-ج-د', 'ص-ي-ر', 'ط-ع-م', 'س-ق-ي',
  'ر-ز-ق', 'ز-و-د', 'خ-ب-ر',
]);

function checkVerbMoodGuard(verb: CandidateTuple, negSurface?: string): string[] {
  const bareNeg = negSurface ? negSurface.replace(/[\u064B-\u0652\u0670]/g, '').trim() : '';
  const mood = verb.mood;
  if (bareNeg === 'لم') {
    if (mood && mood !== 'jussive') {
      return [`Jussive negation "لَمْ" requires a jussive verb (مجزوم), got "${verb.surface}" (${mood}).`];
    }
    return [];
  }
  if (bareNeg === 'لن') {
    if (mood && mood !== 'subjunctive') {
      return [`Subjunctive negation "لَنْ" requires a subjunctive verb (منصوب), got "${verb.surface}" (${mood}).`];
    }
    return [];
  }
  if (bareNeg === 'ما') {
    if (mood && mood !== 'past') {
      return [`Past negation "مَا" requires a past-tense verb (ماضٍ), got "${verb.surface}" (${mood}).`];
    }
    return [];
  }
  if (mood === 'jussive' || mood === 'subjunctive') {
    return [`Verb "${verb.surface}" (${mood}) requires a governing jussive/subjunctive particle (لَمْ / لَنْ).`];
  }
  return [];
}

function checkVerbSubjectAgreement(
  verb: CandidateTuple,
  subjectNP: PhraseNode,
  negSurface?: string
): string[] {
  const violations: string[] = [...checkVerbMoodGuard(verb, negSurface)];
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
          const violations = checkVerbSubjectAgreement(verb, subj, negSurface);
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
                ...checkVerbSubjectAgreement(verb, np1, negSurface),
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
                ...checkVerbSubjectAgreement(verb, np2, negSurface),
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
              const violations = checkVerbSubjectAgreement(verb, subj, negSurface);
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
            if (objNPs.length > 0 && endPPs.length > 0) {
              for (const subj of firstNPs) {
                for (const obj of objNPs) {
                  for (const pp of endPPs) {
                    const violations = [
                      ...checkVerbSubjectAgreement(verb, subj, negSurface),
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

            // Case 4: Ditransitive Double-Accusative Clause (أفعال العطاء والظن والتصيير):
            // V + SubjNP(Nom) + Obj1NP(Acc) + Obj2NP(Acc) (e.g. أَعْطَى الْمُعَلِّمُ الطَّالِبَ كِتَابًا)
            if (DITRANSITIVE_ROOTS.has(verb.root) && objNPs.length > 0) {
              const obj2NPs = npChart.get(spanKey(s2, n)) ?? [];
              for (const subj of firstNPs) {
                for (const obj1 of objNPs) {
                  for (const obj2 of obj2NPs) {
                    const violations = [
                      ...checkVerbSubjectAgreement(verb, subj, negSurface),
                      ...(obj1.case !== 'Acc'
                        ? [`First object (مفعول به أول) case violation: "${obj1.surface}" is "${obj1.case}", expected "Acc"`]
                        : []),
                      ...(obj2.case !== 'Acc'
                        ? [`Second object (مفعول به ثانٍ) case violation: "${obj2.surface}" is "${obj2.case}", expected "Acc"`]
                        : []),
                    ];
                    const valid = violations.length === 0;
                    parses.push({
                      kind: 'VERBAL_VSO',
                      polarity,
                      ...(negSurface ? { negationParticle: negSurface } : {}),
                      cost: valid ? 1 + subj.cost + obj1.cost + obj2.cost : Infinity,
                      valid,
                      verb,
                      subject: subj.head,
                      object: obj2.head,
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
                        ruleLabel: `Ditransitive VSO2 Clause (V + Subj + Obj1(Acc) + Obj2(Acc))`,
                        cost: valid ? 1 : Infinity,
                        children: [subj, obj1, obj2],
                      },
                    });
                  }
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
          const violations = checkVerbSubjectAgreement(verb, subj, negSurface);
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

        // 3D. Pro-drop Intransitive V + PP (e.g. ذَهَبَ إِلَى مَدْرَسَتِهِ / دَخَلَ فِي الْبَيْتِ)
        const directPPs = ppChart.get(spanKey(argStart, n)) ?? [];
        if (directPPs.length > 0) {
          const moodViolations = checkVerbMoodGuard(verb, negSurface);
          const implicitSubj = makeSyntheticCandidate(
            verb.gender === 'F' ? 'هِيَ' : 'هُوَ',
            'PRON',
            'PRO_DROP_SUBJ',
            'N',
            verb.gender,
            'Nom',
            true,
            'implicit_subject',
            'Implicit pro-drop subject pronoun (ضمير مستتر)',
            getNumber(verb)
          );
          for (const pp of directPPs) {
            const valid = moodViolations.length === 0;
            parses.push({
              kind: 'VERBAL_INTRANS',
              polarity,
              ...(negSurface ? { negationParticle: negSurface } : {}),
              cost: valid ? 2 + pp.cost : Infinity,
              valid,
              verb,
              subject: implicitSubj,
              object: pp.children?.[0]?.head ?? pp.head,
              violations: moodViolations,
              tree: {
                kind: hasLeadingNeg ? 'CLAUSE_NEGATED' : 'CLAUSE_VERBAL',
                surface: joinSurfaces(tokens, 0, n),
                startIdx: 0,
                endIdx: n,
                head: verb,
                gender: verb.gender,
                number: getNumber(verb),
                case: 'None',
                definite: true,
                hasTanwin: false,
                ruleLabel: `Pro-drop Verbal Clause (V + PP ${pp.head.surface})`,
                cost: valid ? 2 : Infinity,
                children: [pp],
              },
            });
          }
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
          const subjDef = subj.definite || Boolean(subj.head.clitics?.enclitic);
          const predDef = pred.definite || Boolean(pred.head.clitics?.enclitic);
          if (subjDef && predDef && subj.kind === 'NP_SIMPLE' && pred.kind === 'NP_SIMPLE') {
            // Two definite simple nouns with matching gender/number/case form an NP_NAT phrase, not an IS_A clause
            continue;
          }
          if (!subjDef && predDef && subj.kind === 'NP_SIMPLE' && pred.kind === 'NP_SIMPLE') {
            // Classical Arabic forbids a bare indefinite Mubtada with a definite Khabar
            continue;
          }
          // In Classical Arabic nominal predication (مبتدأ وخبر), a [+human] subject
          // (e.g. الطَّالِبُ / الطَّالِبُ الَّذِي كَتَبَ الدَّرْسَ) cannot take a bare Form I
          // event/action/result maṣdar (فَعْل / فَعَل) as an IS_A identity predicate
          // (e.g. "الطالبُ نَجْحٌ" / "الطالبُ نَجَحٌ"), separating verbs like نَجَحَ from maṣdar homographs.
          const subjectIsHuman =
            subj.isHuman === true ||
            subj.head.role === 'doer' ||
            subj.head.role === 'proper_noun' ||
            subj.head.pattern === 'فَاعِل';
          const predIsBareMasdar =
            pred.kind === 'NP_SIMPLE' &&
            !pred.definite &&
            (pred.head.role === 'action' || pred.head.role === 'result') &&
            (pred.head.pattern === 'فَعْل' || pred.head.pattern === 'فَعَل');
          if (subjectIsHuman && predIsBareMasdar) {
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
          const indefMubtadaPenalty = subj.definite || Boolean(subj.head.clitics?.enclitic) ? 0 : 1.2;
          parses.push({
            kind: 'PREP_CLAUSE',
            polarity: 'POSITIVE',
            cost: valid ? 1 + subj.cost + pp.cost + indefMubtadaPenalty : Infinity,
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

        // Topic-Comment Verbal Predicate (مبتدأ + خبر جملة فعلية: e.g. الطَّالِبُ الَّذِي كَتَبَ الدَّرْسَ نَجَحَ)
        const predVerbs = tokens[split].candidates.filter((c) => c.pos === 'V');
        if (predVerbs.length > 0) {
          const predSpanLen = n - split;
          for (const pv of predVerbs) {
            const subjViol = checkVerbSubjectAgreement(pv, subj);
            if (predSpanLen === 1) {
              const valid = subjViol.length === 0;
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
                polarity: 'POSITIVE',
                cost: valid ? 1 + subj.cost : Infinity,
                valid,
                verb: pv,
                subject: subj.head,
                object: emptyObj,
                violations: subjViol,
                tree: {
                  kind: 'CLAUSE_VERBAL',
                  surface: joinSurfaces(tokens, 0, n),
                  startIdx: 0,
                  endIdx: n,
                  head: pv,
                  gender: pv.gender,
                  number: subj.number,
                  case: 'None',
                  definite: subj.definite,
                  hasTanwin: false,
                  ruleLabel: 'Topic-Comment Verbal Clause (Subj NP + Intransitive V)',
                  cost: valid ? 1 : Infinity,
                  children: [subj],
                },
              });
            } else {
              const predObjs = npChart.get(spanKey(split + 1, n)) ?? [];
              for (const obj of predObjs) {
                const violations = [
                  ...subjViol,
                  ...(obj.case !== 'Acc'
                    ? [`Object case violation: "${obj.surface}" is "${obj.case}", expected "Acc"`]
                    : []),
                ];
                const valid = violations.length === 0;
                parses.push({
                  kind: 'VERBAL_VSO',
                  polarity: 'POSITIVE',
                  cost: valid ? 1 + subj.cost + obj.cost : Infinity,
                  valid,
                  verb: pv,
                  subject: subj.head,
                  object: obj.head,
                  violations,
                  tree: {
                    kind: 'CLAUSE_VERBAL',
                    surface: joinSurfaces(tokens, 0, n),
                    startIdx: 0,
                    endIdx: n,
                    head: pv,
                    gender: pv.gender,
                    number: subj.number,
                    case: 'None',
                    definite: subj.definite,
                    hasTanwin: false,
                    ruleLabel: 'Topic-Comment Verbal Clause (Subj NP + V + Obj NP)',
                    cost: valid ? 1 : Infinity,
                    children: [subj, obj],
                  },
                });
              }

              const predTrailingPPs = ppChart.get(spanKey(split + 1, n)) ?? [];
              for (const pp of predTrailingPPs) {
                const valid = subjViol.length === 0;
                parses.push({
                  kind: 'VERBAL_INTRANS',
                  polarity: 'POSITIVE',
                  cost: valid ? 1 + subj.cost + pp.cost : Infinity,
                  valid,
                  verb: pv,
                  subject: subj.head,
                  object: pp.children?.[0]?.head ?? pp.head,
                  violations: subjViol,
                  tree: {
                    kind: 'CLAUSE_VERBAL',
                    surface: joinSurfaces(tokens, 0, n),
                    startIdx: 0,
                    endIdx: n,
                    head: pv,
                    gender: pv.gender,
                    number: subj.number,
                    case: 'None',
                    definite: subj.definite,
                    hasTanwin: false,
                    ruleLabel: `Topic-Comment Verbal + PP Clause (Subj NP + V + ${pp.head.surface} PP)`,
                    cost: valid ? 1 : Infinity,
                    children: [subj, pp],
                  },
                });
              }

              // Topic-Comment V + ObjNP + PP (e.g. الطَّالِبُ كَتَبَ الدَّرْسَ فِي الْمَدْرَسَةِ)
              for (let s2 = split + 2; s2 < n; s2++) {
                const tcObjs = npChart.get(spanKey(split + 1, s2)) ?? [];
                const tcEndPPs = ppChart.get(spanKey(s2, n)) ?? [];
                if (tcObjs.length === 0 || tcEndPPs.length === 0) continue;
                for (const obj of tcObjs) {
                  for (const pp of tcEndPPs) {
                    const violations = [
                      ...subjViol,
                      ...(obj.case !== 'Acc'
                        ? [`Object case violation: "${obj.surface}" is "${obj.case}", expected "Acc"`]
                        : []),
                    ];
                    const valid = violations.length === 0;
                    parses.push({
                      kind: 'VERBAL_VSO',
                      polarity: 'POSITIVE',
                      cost: valid ? 1 + subj.cost + obj.cost + pp.cost : Infinity,
                      valid,
                      verb: pv,
                      subject: subj.head,
                      object: obj.head,
                      violations,
                      tree: {
                        kind: 'CLAUSE_VERBAL',
                        surface: joinSurfaces(tokens, 0, n),
                        startIdx: 0,
                        endIdx: n,
                        head: pv,
                        gender: pv.gender,
                        number: subj.number,
                        case: 'None',
                        definite: subj.definite,
                        hasTanwin: false,
                        ruleLabel: 'Topic-Comment Extended Clause (Subj NP + V + Obj + PP)',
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
