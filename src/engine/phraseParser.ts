import { resolveNominalAgreementTarget, resolveVerbAgreementGender } from './arabicOntology';
import { Gender, GrammaticalCase } from './lexicon';
import { GrammaticalNumber } from './morphology';
import { CandidateTuple, UnzippedToken } from './unzipper';

export type PhraseNodeKind =
  | 'NP_SIMPLE'
  | 'NP_IDAFAH'
  | 'NP_NAT'
  | 'NP_BADAL'
  | 'NP_COORD'
  | 'NP_DEM'
  | 'NP_REL'
  | 'NP_COMP'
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
  isConstructBare?: boolean;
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
    | 'PHRASE_NAT'
    | 'VSO';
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

// Month names are definite by reference (سبتمبر الماضي) even without الـ,
// and head dateline fragments (ماكاو أول مايو).
const MONTH_NAMES = new Set([
  'يناير', 'فبراير', 'مارس', 'أبريل', 'ابريل', 'مايو', 'يونيو', 'يوليو',
  'أغسطس', 'اغسطس', 'سبتمبر', 'أكتوبر', 'اكتوبر', 'نوفمبر', 'ديسمبر',
  'محرم', 'صفر', 'ربيع', 'جمادى', 'رجب', 'شعبان', 'رمضان', 'شوال',
]);
// Constant sets hoisted to module scope (latency round 2026-12-30):
// previously rebuilt inside chart span loops on every verifySentence.
const TITLE_BARE_SET = new Set([
  'سيد', 'مهندس', 'دكتور', 'أستاذ', 'استاذ', 'شيخ', 'لواء', 'عميد',
  'عقيد', 'وزير', 'رئيس', 'مدير', 'محافظ', 'سفير', 'قاضي', 'إمام',
  'امام', 'حاج', 'سيدة', 'آنسة', 'انسة', 'ملك', 'أمير', 'امير',
]);
const CONCRETE_HUMAN_ENTITY_NOUNS_SET = new Set([
  'طالب', 'طالبة', 'طلاب', 'معلم', 'معلمة', 'معلمون', 'معلمين',
  'طبيب', 'طبيبة', 'ولد', 'بنت', 'طفل', 'رجل', 'مرأة', 'امرأة',
  'فلاح', 'مسافر', 'مدير', 'مهندس', 'موظف', 'صديق', 'عميل', 'ملك', 'إنسان', 'انسان',
]);
const LEADING_PARTICLE_ROOTS_SET = new Set([
    'QUESTION', 'ALREADY', 'FUTURE', 'IF', 'WHERE', 'WHEN', 'WHILE', 'IF_COUNTERFACTUAL', 'WHENEVER', 'THEN', 'AND', 'AS_ALSO',
  ]);
const SUBORD_ROOTS_SET = new Set(['IF','WHERE','WHEN','WHILE','IF_COUNTERFACTUAL','WHENEVER','AFTER_WHAT','WHEN2']);
const WH_ROOTS_SET = new Set(['WHO_Q','WHAT_Q','WHAT','WHEN_Q','WHERE_Q','HOW_Q','WHY_Q','HOW_MANY_Q']);
const TIME_NOUNS_SET = new Set(['عام', 'يوم', 'شهر', 'سنة', 'أسبوع', 'اسبوع', 'ليلة', 'صباح', 'مساء', 'ظهر', 'عصر']);
// bareOfSurface is a pure function of the surface; memoize (bounded).
const bareOfSurfaceMemo = new Map<string, string>();
const bareOfSurface = (surface: string): string => {
  const hit = bareOfSurfaceMemo.get(surface);
  if (hit !== undefined) return hit;
  const bare = surface
    .replace(/[\u064B-\u0652\u0670]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/^ال/, '');
  if (bareOfSurfaceMemo.size >= 8192) bareOfSurfaceMemo.clear();
  bareOfSurfaceMemo.set(surface, bare);
  return bare;
};
const isMonthHeaded = (np: PhraseNode) =>
  MONTH_NAMES.has(bareOfSurface(np.head.surface)) ||
  (np.kind === 'NP_IDAFAH' &&
    MONTH_NAMES.has(bareOfSurface(np.surface).split(/\s+/).pop() ?? ''));

// Span surfaces repeat across chart nodes for the same token array;
// cache per array identity (exact same strings).
const joinSurfacesCache = new WeakMap<UnzippedToken[], Map<number, string>>();
function joinSurfaces(tokens: UnzippedToken[], start: number, end: number): string {
  let cache = joinSurfacesCache.get(tokens);
  if (!cache) { cache = new Map(); joinSurfacesCache.set(tokens, cache); }
  const k = start * (tokens.length + 1) + end;
  const hit = cache.get(k);
  if (hit !== undefined) return hit;
  const joined = tokens
    .slice(start, end)
    .map((t) => t.surface)
    .join(' ');
  cache.set(k, joined);
  return joined;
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
  npChart: Map<number, PhraseNode[]>;
  ppChart: Map<number, PhraseNode[]>;
  rejectedNotes: string[];
} {
  const n = tokens.length;
  const npChart = new Map<number, PhraseNode[]>();
  const npSeen = new Map<number, Set<string>>();
  const ppChart = new Map<number, PhraseNode[]>();
  const ppSeen = new Map<number, Set<string>>();
  const rejectedNotes: string[] = [];

  // Numeric span key (latency round 2026-12-30): string keys were ~7% of
  // profiled HALT-sentence time. Exact: i*(n+1)+j is injective for 0<=i,j<=n.
  const spanKey = (i: number, j: number) => i * (n + 1) + j;


  const addNP = (i: number, j: number, node: PhraseNode) => {
    const k = spanKey(i, j);
    // Dedup Set mirrors the previous linear-scan predicate
    // (kind|head.root|case|gender|number|definite|surface). Surface is
    // omitted: every chart node surface equals its span surface
    // (joinSurfaces(tokens,i,j) or tok.surface for span 1), constant
    // within one span list, so it cannot distinguish dedup entries.
    const dedupKey = `${node.kind}|${node.head.root}|${node.case}|${node.gender}|${node.number}|${node.definite ? 1 : 0}`;
    let seen = npSeen.get(k);
    if (!seen) { seen = new Set(); npSeen.set(k, seen); }
    if (seen.has(dedupKey)) return;
    seen.add(dedupKey);
    const list = npChart.get(k) ?? [];
    list.push(node);
    npChart.set(k, list);
  };

  const addPP = (i: number, j: number, node: PhraseNode) => {
    const k = spanKey(i, j);
    const dedupKey = node.head.root; // surface constant per span, see addNP
    let seen = ppSeen.get(k);
    if (!seen) { seen = new Set(); ppSeen.set(k, seen); }
    if (seen.has(dedupKey)) return;
    seen.add(dedupKey);
    const list = ppChart.get(k) ?? [];
    list.push(node);
    ppChart.set(k, list);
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
        // Bare construct heads (خمسةُ، أبو، بنُ) are incomplete alone:
        // they cannot stand as a clause argument without their muḍāf
        // ilayh. The penalty is refunded when idafa completes them.
        cost:
          c.role === 'number_construct' || c.role === 'kinship_construct' ? 2 : 0,
        ...(c.isBrokenPlural ? { isBrokenPlural: true } : {}),
        ...(typeof c.isHuman === 'boolean' ? { isHuman: c.isHuman } : {}),
      });
    }
  }


  // Ṣila (relative clause) parses for span [start, j): verbal
  // (subject-gap, resumptive enclitic, negated), prepositional,
  // nominal (pronoun/enclitic-linked subject + predicate), and kāna.
  // `target` is the antecedent NP or, for a free relative, the
  // relative pronoun itself as a pseudo-NP.
  // Adjunct tail sequences inside embedded clauses: PP stacking and
  // indefinite Acc adjuncts (حال/ظرف/مفعول لأجله: جيدًا، صباحًا، تقديرًا)
  // in any order, bounded. Identical consecutive PPs stay unlicensed.
  const adjunctTails = (start: number, j: number): Array<{cost:number;label:string;children:PhraseNode[]}> => {
    const out: Array<{cost:number;label:string;children:PhraseNode[]}> = [];
    const bare = (x:string)=>x.replace(/[\u064B-\u0652\u0670]/g,'').replace(/[أإآٱ]/g,'ا');
    const walk=(pos:number,acc:PhraseNode[],cost:number)=>{
      if(out.length>=24) return;
      if(pos===j){ if(acc.length) out.push({cost:cost+0.1*acc.length,label:'AdjunctTail',children:[...acc]}); return; }
      if(acc.length>=4) return;
      for(let e=pos+1;e<=j;e++){
        for(const pp of ppChart.get(spanKey(pos,e))??[]){
          const prev=acc[acc.length-1];
          if(prev&&prev.kind==='PP'&&bare(prev.surface)===bare(pp.surface)) continue;
          acc.push(pp); walk(e,acc,cost+pp.cost); acc.pop();
        }
        for(const np of npChart.get(spanKey(pos,e))??[]){
          if(np.case!=='Acc') continue;
          const timeAcc = TIME_NOUNS_SET.has(bareOfSurface(np.head.surface)) || np.kind==='NP_DEM' || np.head.pattern==='TIME_ADV' || np.head.pattern==='ADVERB';
          if(!((!np.definite&&np.hasTanwin)||timeAcc)) continue;
          if(np.head.role==='number_construct') continue;
          acc.push(np); walk(e,acc,cost+np.cost+0.2); acc.pop();
        }
      }
    };
    walk(start,[],0);
    return out.sort((a,b)=>a.cost-b.cost).slice(0,12);
  };

  const silaParses = (
    start: number,
    j: number,
    target: PhraseNode
  ): Array<{ cost: number; label: string; children: PhraseNode[] }> => {
    const out: Array<{ cost: number; label: string; children: PhraseNode[] }> = [];
    if (start >= j) return out;
    for (const pp of ppChart.get(spanKey(start, j)) ?? []) {
      out.push({ cost: pp.cost, label: `PP(${pp.head.surface})`, children: [pp] });
    }
    const verbTarget = resolveVerbAgreementGender(target);
    const verbAgrees = (v: CandidateTuple) => {
      if (v.gender !== verbTarget.expectedGender) return false;
      const vNum = getNumber(v);
      return vNum === 'SG' || vNum === target.number;
    };
    const verbTail = (vIdx: number, v: CandidateTuple, label: string) => {
      if (vIdx + 1 === j) {
        out.push({ cost: 0, label: `${label}(${v.surface})`, children: [] });
        return;
      }
      for (const t of adjunctTails(vIdx + 1, j)) {
        out.push({ cost: t.cost, label: `${label}+Adjunct`, children: t.children });
      }
      for (let m = vIdx + 2; m <= j; m++) {
        for (const obj of npChart.get(spanKey(vIdx + 1, m)) ?? []) {
          if (obj.case !== 'Acc') continue;
          if (m === j) out.push({ cost: obj.cost, label: `${label}+Obj`, children: [obj] });
          for (const t of adjunctTails(m, j)) {
            out.push({ cost: obj.cost + t.cost, label: `${label}+Obj+Adjunct`, children: [obj, ...t.children] });
          }
        }
      }
    };
    // Negated verbal ṣila: الذي لم يكتب الدرس / الذي لن يذهب / الذي لا يكتب
    const negCand = tokens[start].candidates.find((c) => c.pos === 'NEG');
    if (negCand && start + 1 < j) {
      const negBare = negCand.surface.replace(/[\u064B-\u0652\u0670]/g, '');
      for (const v of tokens[start + 1].candidates.filter((c) => c.pos === 'V')) {
        const moodOk =
          negBare === 'لم' ? v.mood === 'jussive'
          : negBare === 'لن' ? v.mood === 'subjunctive'
          : negBare === 'لا' ? v.mood !== 'jussive' && v.mood !== 'subjunctive'
          : false;
        if (!moodOk || !verbAgrees(v)) continue;
        if (v.clitics?.enclitic) {
          if (start + 2 === j) out.push({ cost: 0, label: 'NEG+V+ObjClitic', children: [] });
          for (const subj of npChart.get(spanKey(start + 2, j)) ?? []) {
            if (subj.case === 'Nom' && checkVerbSubjectAgreement(v, subj, negCand.surface).length === 0) {
              out.push({ cost: subj.cost, label: 'NEG+V+ObjClitic+Subj', children: [subj] });
            }
          }
        } else {
          verbTail(start + 1, v, 'NEG+V');
        }
      }
    }
    // Kāna ṣila: الذي كان طالبًا / الذي كان الطالبُ مجتهدًا
    const kanaCand = tokens[start].candidates.find(
      (c) => c.pos === 'OP' && c.operatorFamily === 'KANA'
    );
    if (kanaCand && kanaCand.gender === verbTarget.expectedGender && start + 1 < j) {
      for (const pred of npChart.get(spanKey(start + 1, j)) ?? []) {
        if (pred.case === 'Acc') out.push({ cost: pred.cost, label: 'KANA+Pred', children: [pred] });
      }
      for (let m = start + 2; m < j; m++) {
        for (const subj of npChart.get(spanKey(start + 1, m)) ?? []) {
          if (subj.case !== 'Nom') continue;
          for (const pred of npChart.get(spanKey(m, j)) ?? []) {
            if (pred.case === 'Acc') {
              out.push({ cost: subj.cost + pred.cost, label: 'KANA+Subj+Pred', children: [subj, pred] });
            }
          }
        }
      }
      for (const pp of ppChart.get(spanKey(start + 1, j)) ?? []) {
        out.push({ cost: pp.cost, label: 'KANA+PP', children: [pp] });
      }
    }
    // Verbal ṣila
    for (const v of tokens[start].candidates.filter((c) => c.pos === 'V')) {
      if (v.mood === 'jussive' || v.mood === 'subjunctive') continue;
      const enclitic = v.clitics?.enclitic ?? null;
      if (enclitic) {
        // Resumptive object: الذي كتبه (pro-drop subject) or
        // الكتاب الذي قرأه الطالب (overt nominative subject).
        if (start + 1 === j) out.push({ cost: 0, label: 'V+ObjClitic', children: [] });
        for (const subj of npChart.get(spanKey(start + 1, j)) ?? []) {
          if (subj.case === 'Nom' && checkVerbSubjectAgreement(v, subj).length === 0) {
            out.push({ cost: subj.cost, label: 'V+ObjClitic+Subj', children: [subj] });
          }
        }
        continue;
      }
      if (!verbAgrees(v)) continue;
      verbTail(start, v, 'V');
    }
    // Nominal ṣila: الذي هو مجتهد / الذي أخوه طالب / التي أخوها في المدرسة.
    // The subject must carry the resumptive link (independent pronoun
    // or possessive enclitic); a bare definite subject is not a ṣila.
    for (let m = start + 1; m < j; m++) {
      for (const subj of npChart.get(spanKey(start, m)) ?? []) {
        if (subj.case !== 'Nom') continue;
        const linked =
          subj.head.pattern === 'PRON' ||
          Boolean(subj.head.clitics?.enclitic) ||
          (subj.kind === 'NP_IDAFAH' &&
            Boolean(subj.children?.[1]?.head.clitics?.enclitic));
        if (!linked) continue;
        const nomTarget = resolveNominalAgreementTarget(subj);
        for (const pred of npChart.get(spanKey(m, j)) ?? []) {
          if (
            pred.case === 'Nom' &&
            pred.gender === nomTarget.expectedGender &&
            pred.number === nomTarget.expectedNumber
          ) {
            out.push({ cost: subj.cost + pred.cost, label: 'NominalSila', children: [subj, pred] });
          }
        }
        for (const pp of ppChart.get(spanKey(m, j)) ?? []) {
          out.push({ cost: subj.cost + pp.cost, label: 'NominalSila+PP', children: [subj, pp] });
        }
      }
    }
    return out;
  };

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

      // A1. Proclitic-preposition noun extended by a following Genitive NP:
      // construct head + muḍāf ilayh inside the PP (بِإِنْتَاجِ حَدِيدِ
      // التَّسْلِيحِ), or definite noun + agreeing naʿt (لِلتُّرْبَةِ
      // الرَّطْبَةِ). Without this, a بِـ/لِـ token could only form a
      // one-token PP, so any idafa/naʿt inside it was unparseable.
      for (const c of firstTok.candidates) {
        if (c.pos !== 'N' || !c.clitics?.hasPrepositionProclitic || c.case !== 'Gen') continue;
        const prepSeg = c.clitics.proclitics.find((p) => p.kind === 'PREP')!;
        const constructLike = !c.hasTanwin && !c.definite && !c.clitics?.enclitic;
        const rightNPs = (npChart.get(spanKey(i + 1, j)) ?? []).filter(
          (np) => np.case === 'Gen'
        );
        for (const right of rightNPs) {
          let licensed = false;
          let label = '';
          const TITLE_BARE = TITLE_BARE_SET;
          const cBare = c.surface
            .replace(/[\u064B-\u0652\u0670]/g, '')
            .replace(/^[بل]/, '')
            .replace(/^ال/, '');
          const nameLike = (role: string | undefined, bare: string) =>
            role === 'proper_noun' || TITLE_BARE.has(bare);
          if (
            right.kind === 'NP_SIMPLE' &&
            right.gender === c.gender &&
            nameLike(c.role, cBare) &&
            nameLike(right.head.role, bareOfSurface(right.head.surface))
          ) {
            // Badal name sequence inside a proclitic PP (بمحمدٍ صلاحٍ،
            // بالسيدِ محمدٍ): apposition, not idafa/na't.
            licensed = true;
            label = 'Proclitic PP with badal name sequence (بِـ/لِـ + name + name)';
          } else if (
            right.kind === 'NP_SIMPLE' &&
            right.head.pattern === 'NISBA' &&
            right.definite &&
            right.gender === c.gender &&
            right.number === getNumber(c)
          ) {
            licensed = true;
            label = 'Proclitic PP with nisba na\u02bft (بمحمدٍ المصريِّ)';
          } else if (constructLike) {
            licensed = true;
            label = `Proclitic PP with idafa (بِـ/لِـ + construct + Gen)`;
          } else if (
            c.definite &&
            right.kind === 'NP_SIMPLE' &&
            right.definite &&
            ((right.gender === c.gender && right.number === getNumber(c)) ||
              (getNumber(c) === 'PL' && right.gender === 'F' && right.number === 'SG'))
          ) {
            // Naʿt inside PP: same adjective guard as NP_NAT, plus the
            // فَعْلَة adjective shape (رَطْبَة، صَعْبَة) which the unzipper
            // labels masdar/فَعْل.
            const rightBare = right.head.surface.replace(/[ً-ٰٟ]/g, '');
            const fa3laAdjective = rightBare.endsWith('ة') && c.gender === 'F';
            const invalidNat =
              right.head.role === 'common_noun' ||
              right.head.role === 'location' ||
              right.head.role === 'proper_noun' ||
              ((right.head.role === 'masdar' ||
                right.head.role === 'action' ||
                right.head.role === 'result' ||
                right.head.pattern === 'فَعْل') &&
                !fa3laAdjective);
            licensed = !invalidNat;
            label = `Proclitic PP with naʿt (بِـ/لِـ + definite + agreeing Gen)`;
          }
          if (!licensed) continue;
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
          addPP(i, j, {
            kind: 'PP',
            surface: joinSurfaces(tokens, i, j),
            startIdx: i,
            endIdx: j,
            head: prepHead,
            gender: c.gender,
            number: getNumber(c),
            case: 'Gen',
            definite: c.definite || right.definite,
            hasTanwin: false,
            ruleLabel: label,
            cost: right.cost,
            children: [
              {
                kind: constructLike ? 'NP_IDAFAH' : 'NP_NAT',
                surface: joinSurfaces(tokens, i, j),
                startIdx: i,
                endIdx: j,
                head: c,
                gender: c.gender,
                number: getNumber(c),
                case: 'Gen',
                definite: c.definite || right.definite,
                hasTanwin: false,
                ruleLabel: label,
                cost: right.cost,
                children: [right],
              },
            ],
          });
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
            if (
              left.kind === 'NP_SIMPLE' &&
              left.case !== 'None' &&
              right.case === 'Gen' &&
              // A proper name is not a mudaf (محمدُ المصريِّ is name +
              // nisba na't, not idafa); kinship construct heads
              // (أبو/عبد/بن) carry role kinship_construct, not proper.
              left.head.role !== 'proper_noun'
            ) {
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
              } else if (
                // Number polarity (3-10): form gender is opposite the
                // counted noun's gender (خمسةُ طلابٍ / خمسُ طالباتٍ);
                // same-gender pairing is ungrammatical.
                left.head.root === 'NUMBER' &&
                right.number === 'PL' &&
                left.gender === right.gender
              ) {
                rejectedNotes.push(
                  `Number polarity violation: "${left.surface}" (${left.gender} form) cannot count ${right.gender} plural "${right.surface}".`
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
                  // Number construct NP (خمسةُ طلابٍ): agreement comes
                  // from the counted noun (gender/number/human), so
                  // حضرَ خمسةُ طلابٍ takes a masculine verb; case from
                  // the number head.
                  gender: left.head.root === 'NUMBER' ? right.gender : left.gender,
                  number: left.head.root === 'NUMBER' ? right.number : left.number,
                  case: left.case,
                  definite: right.definite,
                  hasTanwin: false,
                  ...(left.head.root === 'NUMBER'
                    ? typeof right.isHuman === 'boolean'
                      ? { isHuman: right.isHuman }
                      : {}
                    : typeof left.isHuman === 'boolean'
                      ? { isHuman: left.isHuman }
                      : {}),
                  ruleLabel: `Iḍāfah (مضاف + مضاف إليه · def=${right.definite ? 'true' : 'false'})`,
                  cost:
                    left.cost +
                    right.cost -
                    (left.head.role === 'number_construct' ||
                    left.head.role === 'kinship_construct'
                      ? 2
                      : 0),
                  children: [left, right],
                });
              }
            }

            // 1b. NUMBER + TAMYIZ (عشرين كتابًا، أحد عشر طالبًا): tens/
            // compound number head + indefinite Acc singular counted noun.
            if (
              left.head.root === 'NUMBER' &&
              left.case !== 'None' &&
              right.kind === 'NP_SIMPLE' &&
              right.case === 'Acc' &&
              !right.definite &&
              right.number === 'SG'
            ) {
              addNP(i, j, {
                kind: 'NP_IDAFAH',
                surface: joinSurfaces(tokens, i, j),
                startIdx: i,
                endIdx: j,
                head: { ...left.head, surface: joinSurfaces(tokens, i, j), definite: false },
                gender: right.gender,
                number: right.number,
                case: left.case,
                definite: false,
                hasTanwin: false,
                ...(typeof right.isHuman === 'boolean' ? { isHuman: right.isHuman } : {}),
                ruleLabel: 'Number + tamyiz (عدد + تمييز)',
                cost: left.cost + right.cost,
                children: [left, right],
              });
            }

            // 2. NAʿT / ADJECTIVE (النعت): 4-way agreement (explicit/taqdīrī case, humanness-adjusted gender & number, definiteness)
            if (right.kind === 'NP_SIMPLE') {
              const natTarget = resolveNominalAgreementTarget(left);
              const hasValidCase = left.case !== 'None' && right.case !== 'None';
              const caseMatch = hasValidCase && left.case === right.case;
              // Non-human plural naʿt: PL noun + F SG adjective
              // (الاحتياطيات الدولية، الصناعات الصغيرة) when the plural is
              // not known [+human]; exact agreement remains preferred.
              const nonHumanPluralNat =
                left.number === 'PL' &&
                left.isHuman !== true &&
                right.gender === 'F' &&
                right.number === 'SG';
              const genderMatch =
                natTarget.expectedGender === right.gender || nonHumanPluralNat;
              const numberMatch =
                natTarget.expectedNumber === right.number || nonHumanPluralNat;
              const defMatch =
                left.definite === right.definite ||
                (MONTH_NAMES.has(bareOfSurface(left.head.surface)) && right.definite);

              if (caseMatch && genderMatch && numberMatch && defMatch) {
                // Guard against non-adjectival Naʿt modifiers: two proper nouns (e.g. مُوسَى عِيسَى),
                // locations, and Form I verbal nouns/maṣdars (e.g. الدَّرْسُ modifying الطَّبِيبُ in double-Nom clauses),
                // while preserving Badal apposition (e.g. الطَّالِبُ مُوسَى).
                const bothProper =
                  left.head.role === 'proper_noun' && right.head.role === 'proper_noun';
                const leftBare = left.head.surface.replace(/[\u064B-\u0652\u0670]/g, '').replace(/^ال/, '');
                const rightBare = right.head.surface.replace(/[\u064B-\u0652\u0670]/g, '').replace(/^ال/, '');
                const CONCRETE_HUMAN_ENTITY_NOUNS = CONCRETE_HUMAN_ENTITY_NOUNS_SET;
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
                    right.head.pattern === 'فُعْل' ||
                    right.head.pattern === 'فِعْل' ||
                    right.head.pattern === 'فَعَل');
                // Nisba-shaped modifiers (ـيّة/ـيّ) are adjectives by
                // derivation even when the lexicon lists them as common
                // nouns (الأجنبية، المدرسية).
                const nisbaShaped =
                  rightBare.endsWith('ية') || /ي[\u064B-\u0650]?\u0651/.test(right.head.surface);
                const invalidNatModifier =
                  !nisbaShaped &&
                  (bothProper ||
                  bothDistinctHumanEntities ||
                  right.head.operatorFamily === 'DEM' ||
                  right.head.role === 'common_noun' ||
                  right.head.role === 'location' ||
                  right.head.role === 'action' ||
                  right.head.role === 'result' ||
                  right.head.role === 'masdar' ||
                  right.head.pattern === 'فَعْل' ||
                  isConcreteNonAdjTemplate);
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
                    cost: left.cost + right.cost + (nonHumanPluralNat && right.number !== left.number ? 0.15 : 0),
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
      // B2. BADAL apposition (البدل): title + proper name, or name + title,
      // agreeing in case and gender (السيد محمد / الدكتور محمد صلاح).
      for (let k = i + 1; k < j; k++) {
        const leftNPs = npChart.get(spanKey(i, k)) ?? [];
        const rightNPs = npChart.get(spanKey(k, j)) ?? [];
        for (const left of leftNPs) {
          for (const right of rightNPs) {
            if (left.case === 'None' || left.case !== right.case) continue;
            if (left.gender !== right.gender) continue;
            const nameIdafa = (np: PhraseNode) =>
              np.kind === 'NP_IDAFAH' &&
              (np.head.pattern === 'IBN' || np.head.pattern === 'KUNYA');
            const leftProper = left.head.role === 'proper_noun' || nameIdafa(left);
            const rightProper =
              right.head.role === 'proper_noun' || nameIdafa(right);
            const TITLE_NOUNS = TITLE_BARE_SET;
            const bareOf = (np: PhraseNode) =>
              np.head.surface
                .replace(/[\u064B-\u0652\u0670]/g, '')
                .replace(/^ال/, '')
                .split(/\s+/)[0];
            const leftTitle =
              left.definite && !leftProper && TITLE_NOUNS.has(bareOf(left));
            const rightTitle =
              right.definite && !rightProper && TITLE_NOUNS.has(bareOf(right));
            // Title+name, name+title, multi-part proper name (محمد صلاح),
            // or stacked titles (السيد المهندس الدكتور).
            if (
              !(
                (leftTitle && rightProper) ||
                (leftProper && rightTitle) ||
                (leftProper && rightProper) ||
                (leftTitle && rightTitle)
              )
            )
              continue;
            addNP(i, j, {
              kind: 'NP_BADAL',
              surface: joinSurfaces(tokens, i, j),
              startIdx: i,
              endIdx: j,
              head: {
                ...(rightProper ? right.head : left.head),
                surface: joinSurfaces(tokens, i, j),
              },
              gender: left.gender,
              number: left.number,
              case: left.case,
              definite: true,
              hasTanwin: false,
              isHuman: true,
              ruleLabel: `Badal apposition (${left.surface} + ${right.surface})`,
              cost: left.cost + right.cost,
              children: [left, right],
            });
          }
        }
      }

      // B3. NP COORDINATION (العطف): NP + attached-و/ف NP with matching
      // case (بين البرلمان والحكومة, الأزمة السياسية والاقتصادية as NP).
      // The conjunct head must carry a conjunction proclitic; case must
      // match the first conjunct exactly (no case loosening).
      for (let k = i + 1; k < j; k++) {
        const leftNPs = npChart.get(spanKey(i, k)) ?? [];
        const rightNPs = npChart.get(spanKey(k, j)) ?? [];
        for (const left of leftNPs) {
          if (left.case === 'None' || left.head.clitics?.hasConjunctionProclitic) continue;
          for (const right of rightNPs) {
            if (right.case !== left.case) continue;
            if (!right.head.clitics?.hasConjunctionProclitic) continue;
            addNP(i, j, {
              kind: 'NP_COORD',
              surface: joinSurfaces(tokens, i, j),
              startIdx: i,
              endIdx: j,
              head: { ...left.head, surface: joinSurfaces(tokens, i, j) },
              // Two singular conjuncts form a dual subject for verb
              // agreement (أمريكا وأوروبا تبحثان); mixed gender resolves M.
              gender: left.gender === right.gender ? left.gender : 'M',
              number:
                left.number === 'SG' && right.number === 'SG'
                  ? 'DU'
                  : left.number === 'PL' || right.number === 'PL'
                    ? 'PL'
                    : left.number,
              case: left.case,
              definite: left.definite && right.definite,
              hasTanwin: false,
              ...(left.isHuman || right.isHuman ? { isHuman: true } : {}),
              ruleLabel: `NP coordination (عطف: ${left.surface} + ${right.surface})`,
              cost: left.cost + right.cost,
              children: [left, right],
            });
          }
        }
      }

      // B3b. NA'T OF MUDAF ILAYH: idafa + adjective agreeing with the
      // genitive second term (انخفاض الاحتياطيات الدولية في مصر).
      for (let k = i + 1; k < j; k++) {
        const leftNPs = npChart.get(spanKey(i, k)) ?? [];
        const rightNPs = npChart.get(spanKey(k, j)) ?? [];
        for (const left of leftNPs) {
          if (left.kind !== 'NP_IDAFAH' || !left.children?.[1]) continue;
          const mudafIlayh = left.children[1];
          const target = resolveNominalAgreementTarget(mudafIlayh);
          for (const right of rightNPs) {
            if (right.kind !== 'NP_SIMPLE') continue;
            if (right.case !== mudafIlayh.case) continue;
            const nonHumanPluralNat =
              mudafIlayh.number === 'PL' &&
              mudafIlayh.isHuman !== true &&
              right.gender === 'F' &&
              right.number === 'SG';
            if (!nonHumanPluralNat && (right.gender !== target.expectedGender || right.number !== target.expectedNumber)) continue;
            if (right.definite !== mudafIlayh.definite) continue;
            addNP(i, j, {
              kind: 'NP_IDAFAH',
              surface: joinSurfaces(tokens, i, j),
              startIdx: i, endIdx: j,
              head: { ...left.head, surface: joinSurfaces(tokens, i, j) },
              gender: left.gender, number: left.number, case: left.case,
              definite: left.definite, hasTanwin: false,
              ruleLabel: `Idafa + na't of mudaf ilayh (${left.surface} + ${right.surface})`,
              cost: left.cost + right.cost + 0.1 + (nonHumanPluralNat && right.number !== mudafIlayh.number ? 0.15 : 0),
              children: [left, right],
            });
          }
        }
      }

      // B4. NP + PP ADJUNCT (التيار الإصلاحي في الحزب الحاكم يحقق...,
      // فجوة في التمويل): NP with PP modifier, case/gender/definiteness
      // from head NP.
      for (let k = i + 1; k < j; k++) {
        const leftNPs = npChart.get(spanKey(i, k)) ?? [];
        const pps = ppChart.get(spanKey(k, j)) ?? [];
        for (const left of leftNPs) {
          if (left.case === 'None' || left.kind === 'NP_REL') continue;
          for (const pp of pps) {
            // Identical PP repetition is not adjunct stacking
            // (وزيرًا للصحة للصحة stays unlicensed).
            if (
              bareOfSurface(left.surface).endsWith(bareOfSurface(pp.surface)) ||
              (left.definite &&
                pp.children?.[0]?.definite &&
                bareOfSurface(left.head.surface) ===
                  bareOfSurface(pp.children[0].head.surface))
            )
              continue;
            addNP(i, j, {
              kind: 'NP_NAT',
              surface: joinSurfaces(tokens, i, j),
              startIdx: i, endIdx: j,
              head: { ...left.head, surface: joinSurfaces(tokens, i, j) },
              gender: left.gender, number: left.number, case: left.case,
              definite: left.definite, hasTanwin: false,
              ...(typeof left.isHuman === 'boolean' ? { isHuman: left.isHuman } : {}),
              ruleLabel: `NP+PP adjunct (${left.surface} + ${pp.surface})`,
              cost: left.cost + pp.cost + 0.6,
              children: [left, pp],
            });
          }
        }
      }

      // C. Relative Clause NP (الاسم الموصول + الصلة): Antecedent NP(Def) + REL_PRON + Ṣila -> NP_REL
      for (let r = i + 1; r < j - 1; r++) {
        const antNPs = npChart.get(spanKey(i, r)) ?? [];
        const relCands = tokens[r].candidates.filter(
          (c) => c.pos === 'OP' && c.operatorFamily === 'REL'
        );
        if (antNPs.length === 0 || relCands.length === 0) continue;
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
              continue;
            }
            if (rel.case !== 'None' && ant.case !== 'None' && rel.case !== ant.case) {
              continue;
            }
            for (const sila of silaParses(r + 1, j, ant)) {
              addNP(i, j, {
                kind: 'NP_REL',
                surface: joinSurfaces(tokens, i, j),
                startIdx: i,
                endIdx: j,
                head: { ...ant.head, surface: joinSurfaces(tokens, i, j) },
                gender: ant.gender,
                number: ant.number,
                case: ant.case,
                definite: true,
                hasTanwin: false,
                ...(ant.isBrokenPlural ? { isBrokenPlural: true } : {}),
                ...(typeof ant.isHuman === 'boolean' ? { isHuman: ant.isHuman } : {}),
                ruleLabel: `Relative NP (${ant.surface} + ${rel.surface} + ${sila.label})`,
                cost: ant.cost + sila.cost,
                children: [ant, ...sila.children],
              });
            }
          }
        }
      }

      // C1b. PP antecedent + relative (لِلطُّلَّابِ الَّذِينَ يَدْرُسُونَ):
      // proclitic/standalone PP whose noun is relativized.
      for (let r = i + 1; r < j - 1; r++) {
        const antPPs = ppChart.get(spanKey(i, r)) ?? [];
        const relCands = tokens[r].candidates.filter((c) => c.pos === 'OP' && c.operatorFamily === 'REL');
        if (!antPPs.length || !relCands.length) continue;
        for (const ant of antPPs) {
          for (const rel of relCands) {
            const target: PhraseNode = { ...ant, case: 'Gen', definite: true };
            const relTarget = resolveNominalAgreementTarget(target);
            if (rel.gender !== relTarget.expectedGender || rel.number !== relTarget.expectedNumber) continue;
            for (const sila of silaParses(r + 1, j, target)) {
              addPP(i, j, {
                kind: 'PP', surface: joinSurfaces(tokens, i, j), startIdx: i, endIdx: j,
                head: ant.head, gender: ant.gender, number: ant.number, case: 'Gen',
                definite: true, hasTanwin: false,
                ruleLabel: `PP + relative (${ant.surface} + ${rel.surface} + ${sila.label})`,
                cost: ant.cost + sila.cost, children: [ant, ...sila.children],
              });
            }
          }
        }
      }

      // C2. FREE RELATIVE NP (الموصول الاسمي بلا سابق): REL_PRON + Ṣila
      // as subject/topic/object/genitive argument (الذي كتب الدرس نجح،
      // جاء الذي كتب الدرس، رأيت الذي كتب الدرس، من الذي كتب الدرس).
      // Case is assigned by the governing position, so unmarked
      // pronouns yield Nom/Acc/Gen variants; dual forms keep theirs.
      {
        const relCands = tokens[i].candidates.filter(
          (c) => c.pos === 'OP' && c.operatorFamily === 'REL'
        );
        for (const rel of relCands) {
          const pseudo: PhraseNode = {
            kind: 'NP_REL',
            surface: rel.surface,
            startIdx: i,
            endIdx: i + 1,
            head: { ...rel, pos: 'N', role: 'relative_pronoun' },
            gender: rel.gender,
            number: getNumber(rel),
            case: 'Nom',
            definite: true,
            hasTanwin: false,
            isHuman: true,
            ruleLabel: 'Free relative pronoun',
            cost: 0,
          };
          for (const sila of silaParses(i + 1, j, pseudo)) {
            const cases: GrammaticalCase[] =
              rel.case === 'None' ? ['Nom', 'Acc', 'Gen'] : [rel.case];
            for (const relCase of cases) {
              addNP(i, j, {
                kind: 'NP_REL',
                surface: joinSurfaces(tokens, i, j),
                startIdx: i,
                endIdx: j,
                head: {
                  ...rel,
                  pos: 'N',
                  case: relCase,
                  case_type: 'taqdiri',
                  role: 'relative_pronoun',
                  surface: joinSurfaces(tokens, i, j),
                },
                gender: rel.gender,
                number: getNumber(rel),
                case: relCase,
                definite: true,
                hasTanwin: false,
                isHuman: true,
                ruleLabel: `Free relative NP (${rel.surface} + ${sila.label})`,
                cost: sila.cost + 0.2,
                children: sila.children,
              });
            }
          }
        }
      }

      // C3. COMPLEMENT NP (المصدر المؤول): أنْ + subjunctive clause,
      // أنّ + nominal clause, ما + past clause, as a case-bearing NP
      // argument (يريد أن يكتب الدرس، علمت أنّ الطالب مجتهد،
      // ما كتبه الطالب مفيد، أن تكتب الدرس مهم، قبل أن يذهب).
      {
        const compHeads = tokens[i].candidates.filter(
          (c) =>
            c.pos === 'OP' &&
            (c.pattern === 'AN_OP' || c.root === 'ANNA' || c.root === 'MA_REL')
        );
        for (const head of compHeads) {
          const tails: Array<{ cost: number; label: string; children: PhraseNode[] }> = [];
          if (head.pattern === 'AN_OP') {
            // Optional لا/لن between أنْ and the subjunctive verb.
            const negTok =
              i + 2 < j &&
              tokens[i + 1].candidates.some(
                (c) => c.pos === 'NEG' && ['لا', 'لن'].includes(c.surface.replace(/[\u064B-\u0652\u0670]/g, ''))
              )
                ? tokens[i + 1]
                : null;
            const vIdx = negTok ? i + 2 : i + 1;
            if (vIdx < j) {
              for (const v of tokens[vIdx].candidates.filter((c) => c.pos === 'V')) {
                if (v.mood !== 'subjunctive') continue;
                if (vIdx + 1 === j) tails.push({ cost: 0, label: 'AN+Vsubj', children: [] });
                for (const obj of npChart.get(spanKey(vIdx + 1, j)) ?? []) {
                  if (obj.case === 'Acc') tails.push({ cost: obj.cost, label: 'AN+V+Obj', children: [obj] });
                  if (
                    obj.case === 'Nom' &&
                    checkVerbSubjectAgreement(v, obj, 'لن', true).length === 0
                  )
                    tails.push({ cost: obj.cost, label: 'AN+V+Subj', children: [obj] });
                }
                for (const t of adjunctTails(vIdx + 1, j)) {
                  tails.push({ cost: t.cost, label: 'AN+V+Adjunct', children: t.children });
                }
                for (let m = vIdx + 2; m < j; m++) {
                  for (const a of npChart.get(spanKey(vIdx + 1, m)) ?? []) {
                    for (const b of npChart.get(spanKey(m, j)) ?? []) {
                      if (
                        a.case === 'Nom' &&
                        b.case === 'Acc' &&
                        checkVerbSubjectAgreement(v, a, 'لن', true).length === 0
                      )
                        tails.push({ cost: a.cost + b.cost, label: 'AN+V+Subj+Obj', children: [a, b] });
                    }
                    for (const t of adjunctTails(m, j)) {
                      if (a.case === 'Acc')
                        tails.push({ cost: a.cost + t.cost, label: 'AN+V+Obj+Adjunct', children: [a, ...t.children] });
                      if (
                        a.case === 'Nom' &&
                        checkVerbSubjectAgreement(v, a, 'لن', true).length === 0
                      )
                        tails.push({ cost: a.cost + t.cost, label: 'AN+V+Subj+Adjunct', children: [a, ...t.children] });
                    }
                    // Subj + Obj + adjunct stacking
                    if (a.case === 'Nom' && checkVerbSubjectAgreement(v, a, 'لن', true).length === 0) {
                      for (let q = m + 1; q < j; q++) {
                        for (const b of npChart.get(spanKey(m, q)) ?? []) {
                          if (b.case !== 'Acc') continue;
                          for (const t of adjunctTails(q, j)) {
                            tails.push({ cost: a.cost + b.cost + t.cost, label: 'AN+V+Subj+Obj+Adjunct', children: [a, b, ...t.children] });
                          }
                        }
                      }
                    }
                  }
                }
              }
            }
          } else if (head.root === 'MA_REL') {
            const vIdx = i + 1;
            if (vIdx < j) {
              for (const v of tokens[vIdx].candidates.filter((c) => c.pos === 'V')) {
                if (v.mood === 'jussive' || v.mood === 'subjunctive') continue;
                const enclitic = v.clitics?.enclitic ?? null;
                if (vIdx + 1 === j) tails.push({ cost: 0, label: 'MA+V', children: [] });
                for (const a of npChart.get(spanKey(vIdx + 1, j)) ?? []) {
                  if (a.case === 'Acc' && !enclitic)
                    tails.push({ cost: a.cost, label: 'MA+V+Obj', children: [a] });
                  if (
                    a.case === 'Nom' &&
                    checkVerbSubjectAgreement(v, a).length === 0
                  )
                    tails.push({ cost: a.cost, label: 'MA+V+Subj', children: [a] });
                }
                for (const t of adjunctTails(vIdx + 1, j)) {
                  tails.push({ cost: t.cost, label: 'MA+V+Adjunct', children: t.children });
                }
                for (let m = vIdx + 2; m < j; m++) {
                  for (const a of npChart.get(spanKey(vIdx + 1, m)) ?? []) {
                    if (a.case !== 'Acc' || enclitic) continue;
                    for (const t of adjunctTails(m, j)) {
                      tails.push({ cost: a.cost + t.cost, label: 'MA+V+Obj+Adjunct', children: [a, ...t.children] });
                    }
                  }
                }
                for (let m = vIdx + 2; m < j; m++) {
                  for (const a of npChart.get(spanKey(vIdx + 1, m)) ?? []) {
                    if (a.case !== 'Nom') continue;
                    if (checkVerbSubjectAgreement(v, a).length !== 0) continue;
                    for (const b of npChart.get(spanKey(m, j)) ?? []) {
                      if (b.case === 'Acc' && !enclitic)
                        tails.push({ cost: a.cost + b.cost, label: 'MA+V+Subj+Obj', children: [a, b] });
                    }
                    for (const t of adjunctTails(m, j)) {
                      tails.push({ cost: a.cost + t.cost, label: 'MA+V+Subj+Adjunct', children: [a, ...t.children] });
                    }
                    for (let q = m + 1; q < j; q++) {
                      for (const b of npChart.get(spanKey(m, q)) ?? []) {
                        if (b.case !== 'Acc' || enclitic) continue;
                        for (const t of adjunctTails(q, j)) {
                          tails.push({ cost: a.cost + b.cost + t.cost, label: 'MA+V+Subj+Obj+Adjunct', children: [a, b, ...t.children] });
                        }
                      }
                    }
                  }
                }
              }
            }
          } else {
            // أنّ + Acc subject + Nom/PP/verbal predicate
            for (let m = i + 2; m <= j; m++) {
              for (const subj of npChart.get(spanKey(i + 1, m)) ?? []) {
                if (subj.case !== 'Acc') continue;
                const target = resolveNominalAgreementTarget(subj);
                for (let q = m + 1; q <= j; q++) for (const pred of npChart.get(spanKey(m, q)) ?? []) {
                  if (
                    pred.case === 'Nom' &&
                    pred.gender === target.expectedGender &&
                    pred.number === target.expectedNumber
                  ) {
                    // Bare masdar predicate after a human subject is
                    // marked vs the verbal predicate (أنّ الطالبَ نجحَ,
                    // not نَجْحٌ), mirroring the nominal-clause agency cost.
                    const masdarPredPenalty =
                      ['فَعْل', 'فَعَل', 'فُعْل', 'فِعْل'].includes(pred.head.pattern) &&
                      (subj.isHuman === true || subj.head.role === 'doer' || subj.head.pattern === 'فَاعِل')
                        ? 0.3
                        : 0;
                    if (q === j) tails.push({ cost: subj.cost + pred.cost + masdarPredPenalty, label: 'ANNA+Subj+Pred', children: [subj, pred] });
                    for (const t of adjunctTails(q, j)) {
                      tails.push({ cost: subj.cost + pred.cost + masdarPredPenalty + t.cost, label: 'ANNA+Subj+Pred+Adjunct', children: [subj, pred, ...t.children] });
                    }
                  }
                }
                for (const t of adjunctTails(m, j)) {
                  if (t.children[0]?.kind === 'PP')
                    tails.push({ cost: subj.cost + t.cost, label: 'ANNA+Subj+Adjunct', children: [subj, ...t.children] });
                }
                if (m < j) {
                  for (const v of tokens[m].candidates.filter((c) => c.pos === 'V')) {
                    if (v.mood === 'jussive' || v.mood === 'subjunctive') continue;
                    const agree = checkVerbSubjectAgreement(
                      v,
                      { ...subj, case: 'Nom' },
                      undefined,
                      true
                    ).length === 0;
                    if (!agree) continue;
                    if (m + 1 === j) tails.push({ cost: subj.cost, label: 'ANNA+Subj+V', children: [subj] });
                    for (const obj of npChart.get(spanKey(m + 1, j)) ?? []) {
                      if (obj.case === 'Acc')
                        tails.push({ cost: subj.cost + obj.cost, label: 'ANNA+Subj+V+Obj', children: [subj, obj] });
                    }
                    for (const t of adjunctTails(m + 1, j)) {
                      tails.push({ cost: subj.cost + t.cost, label: 'ANNA+Subj+V+Adjunct', children: [subj, ...t.children] });
                    }
                    for (let q = m + 2; q < j; q++) {
                      for (const obj of npChart.get(spanKey(m + 1, q)) ?? []) {
                        if (obj.case !== 'Acc') continue;
                        for (const t of adjunctTails(q, j)) {
                          tails.push({ cost: subj.cost + obj.cost + t.cost, label: 'ANNA+Subj+V+Obj+Adjunct', children: [subj, obj, ...t.children] });
                        }
                      }
                    }
                  }
                }
              }
            }
          }
          for (const tail of tails) {
            for (const compCase of ['Nom', 'Acc', 'Gen'] as GrammaticalCase[]) {
              addNP(i, j, {
                kind: 'NP_COMP',
                surface: joinSurfaces(tokens, i, j),
                startIdx: i,
                endIdx: j,
                head: {
                  ...head,
                  pos: 'N',
                  case: compCase,
                  case_type: 'taqdiri',
                  role: 'complement_np',
                  surface: joinSurfaces(tokens, i, j),
                },
                gender: 'M',
                number: 'SG',
                case: compCase,
                definite: true,
                hasTanwin: false,
                isHuman: false,
                ruleLabel: `Complement NP (${head.surface} + ${tail.label})`,
                cost: tail.cost + 0.2,
                children: tail.children,
              });
            }
          }
        }
      }
    }
  }

  // D. NP + VERB-CLAUSE NA'T (نعت جملة): indefinite antecedent modified
  // by a verb clause agreeing with it (فجوة في التمويل تعادل...,
  // تعديل وزاري يشمل حقائب as predicate NP). Definite antecedents take
  // الذي instead, so this is restricted to indefinite NPs.
  for (let len = 2; len <= n; len++) {
    for (let i = 0; i + len <= n; i++) {
      const j = i + len;
      for (let k = i + 1; k < j; k++) {
        const leftNPs = (npChart.get(spanKey(i, k)) ?? []).filter(
          (np) => !np.definite && np.case !== 'None' && np.kind !== 'NP_REL'
        );
        if (leftNPs.length === 0) continue;
        const verbs = tokens[k].candidates.filter(
          (c) => c.pos === 'V' && c.mood !== 'jussive' && c.mood !== 'subjunctive'
        );
        if (verbs.length === 0) continue;
        // Tail after verb: nothing, Acc NP, PP sequence, Acc NP + PP.
        const tails: Array<{ cost: number; nodes: PhraseNode[] }> = [];
        if (k + 1 === j) tails.push({ cost: 0, nodes: [] });
        for (const obj of npChart.get(spanKey(k + 1, j)) ?? []) {
          if (obj.case === 'Acc') tails.push({ cost: obj.cost, nodes: [obj] });
        }
        for (let m = k + 1; m < j; m++) {
          const pps = ppChart.get(spanKey(m, j)) ?? [];
          if (m === k + 1) {
            for (const pp of pps) tails.push({ cost: pp.cost, nodes: [pp] });
          } else {
            for (const obj of npChart.get(spanKey(k + 1, m)) ?? []) {
              if (obj.case !== 'Acc') continue;
              for (const pp of pps) {
                if (bareOfSurface(obj.surface).endsWith(bareOfSurface(pp.surface))) continue;
                tails.push({ cost: obj.cost + pp.cost, nodes: [obj, pp] });
              }
            }
          }
        }
        if (tails.length === 0) continue;
        for (const left of leftNPs) {
          const target = resolveVerbAgreementGender(left);
          for (const verb of verbs) {
            if (verb.gender !== target.expectedGender) continue;
            const vNum = getNumber(verb);
            // Subject-gap verb: number matches antecedent, except
            // non-human plural takes F SG (already in gender target).
            if (vNum !== left.number && !(left.number === 'PL' && vNum === 'SG')) continue;
            for (const tail of tails) {
              addNP(i, j, {
                kind: 'NP_NAT',
                surface: joinSurfaces(tokens, i, j),
                startIdx: i, endIdx: j,
                head: { ...left.head, surface: joinSurfaces(tokens, i, j) },
                gender: left.gender, number: left.number, case: left.case,
                definite: false, hasTanwin: false,
                ...(typeof left.isHuman === 'boolean' ? { isHuman: left.isHuman } : {}),
                ruleLabel: `NP + verb-clause na't (${left.surface} + ${verb.surface})`,
                cost: left.cost + tail.cost + 0.4,
                children: [left, ...tail.nodes],
              });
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
  if (bareNeg === 'لا') {
    // لا النافية + indicative, لا الناهية + jussive (لا تكتبْ).
    if (mood === 'subjunctive') return [`Prohibitive/negative "لَا" does not govern subjunctive "${verb.surface}".`];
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
  negSurface?: string,
  subjectInitial = false
): string[] {
  const violations: string[] = [...checkVerbMoodGuard(verb, negSurface)];
  // Person-marked past (كتبتُ/كتبتَ) already encodes its subject;
  // an overt nominative subject is ungrammatical (رأيتُ الطالبَ
  // المجتهدَ, not *رأيتُ الطالبُ). تِ is exempt: 3fs liaison kasra
  // (كتبتِ الطالبةُ) shares the surface.
  if (/ت[َُ]$/.test(verb.surface.replace(/(هُ|هَا|هُمْ|نِي)$/, ''))) {
    violations.push(`Person-marked verb "${verb.surface}" cannot take an overt subject "${subjectNP.surface}".`);
  }
  if (subjectNP.kind === 'NP_COMP') {
    violations.push(`Complement clause "${subjectNP.surface}" cannot be the subject of a verbal clause here.`);
  }
  if (subjectNP.kind === 'NP_SIMPLE' && (subjectNP.head.role === 'number_construct' || subjectNP.head.role === 'kinship_construct'
      || /^(ثلاث|أربع|خمس|ست|سبع|ثماني|تسع|عشر)$/.test(subjectNP.surface.replace(/[\u064B-\u0652\u0670]/g, '')))) {
    violations.push(`Bare construct subject "${subjectNP.surface}" requires a following Genitive mudaf ilayh.`);
  }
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
  // Subject-initial order: verb number must match the subject exactly
  // (الكتاب وشربٌ قرأَ is not a coordinated-subject clause), except the
  // non-human plural F SG rule.
  if (
    subjectInitial &&
    verbNum !== subjectNP.number &&
    !(subjectNP.number === 'PL' && verbNum === 'SG' && subjectNP.isHuman !== true)
  ) {
    violations.push(
      `Subject-initial verb number mismatch: verb "${verb.surface}" is ${verbNum}, subject "${subjectNP.surface}" is ${subjectNP.number}`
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
// Per-top-call memo for slice recursion (latency round 2026-12-30):
// subordinate/vocative/interrogative/coordination paths re-parse the
// same token slices repeatedly within one verifySentence. Key is the
// token-object identity sequence (slices share objects; distinct
// verifies build distinct token objects and a fresh cache). Results
// are treated read-only by callers (filter/map/spread).
const phraseTokenIds = new WeakMap<UnzippedToken, number>();
let phraseTokenIdSeq = 0;
export function parseWithPhraseGrammar(
  tokens: UnzippedToken[],
  cache: Map<string, PhraseGrammarResult> = new Map()
): PhraseGrammarResult {
  const key = tokens
    .map((t) => {
      let id = phraseTokenIds.get(t);
      if (id === undefined) { id = ++phraseTokenIdSeq; phraseTokenIds.set(t, id); }
      return id;
    })
    .join(',');
  const hit = cache.get(key);
  if (hit) return hit;
  const result = parseWithPhraseGrammarInner(tokens, cache);
  cache.set(key, result);
  return result;
}

function parseWithPhraseGrammarInner(
  tokens: UnzippedToken[],
  cache: Map<string, PhraseGrammarResult>
): PhraseGrammarResult {
  const n = tokens.length;
  const parses: ClausePhraseParse[] = [];
  const diagnostics: string[] = [];

  if (n < 2) {
    return { parses, diagnostics: ['Input requires at least 2 tokens for phrase/clause verification.'] };
  }

  // Subordinate clause composition: إذا/عندما/حيث/بينما/لو/كلما + clause
  // + main clause, and main clause + particle + clause. Both clauses must
  // parse validly on their own; the particle is an adjunct head.
  const SUBORD_ROOTS = SUBORD_ROOTS_SET;
  const subordAt = (i:number)=>tokens[i]?.candidates.find(c=>c.pos==='OP'&&SUBORD_ROOTS.has(c.root));
  const composeSubord=(particleIdx:number,left:[number,number],right:[number,number])=>{
    const lp=parseWithPhraseGrammar(tokens.slice(left[0],left[1]), cache).parses.filter(x=>x.valid);
    let rp=parseWithPhraseGrammar(tokens.slice(right[0],right[1]), cache).parses.filter(x=>x.valid);
    // Conditional apodosis (particle-initial إذا/لو/كلما): a nominal
    // main clause requires فاء الجزاء, so bare nominal/phrase right
    // clauses are not licensed apodoses (إذا كتب الطالب الدرسُ نجحٌ
    // must not beat إذا كتب الطالب الدرسَ نجحَ).
    const particleRoot=subordAt(particleIdx)?.root;
    if(particleIdx===0 && (particleRoot==='IF'||particleRoot==='IF_COUNTERFACTUAL'||particleRoot==='WHENEVER')){
      rp=rp.filter(x=>(x.kind.startsWith('VERBAL')||x.kind==='KANA'||x.kind==='INNA')&&!x.tree.ruleLabel.startsWith('Topic-Comment'));
    }
    // Pro-drop main clause: single verb (إذا كتب الطالب الدرس نجحَ)
    if(rp.length===0 && right[1]-right[0]===1){
      const v=tokens[right[0]].candidates.find(c=>c.pos==='V'||c.pattern==='LAWLA_LAM');
      if(v) rp=[{kind:'VERBAL_INTRANS',polarity:'POSITIVE',cost:1.5,valid:true,verb:v,subject:v,object:v,violations:[],tree:{kind:'CLAUSE_VERBAL',surface:v.surface,startIdx:right[0],endIdx:right[1],head:v,gender:v.gender,number:v.number??'SG',case:'None',definite:false,hasTanwin:false,ruleLabel:'Pro-drop main verb',cost:1.5}} as ClausePhraseParse];
    }
    const out:ClausePhraseParse[]=[];
    for(const a of lp.slice(0,4))for(const b of rp.slice(0,4)){
      out.push({...b,cost:a.cost+b.cost+0.2,tree:{...b.tree,surface:joinSurfaces(tokens,0,n),startIdx:0,endIdx:n,ruleLabel:`Subordinate clause (${tokens[particleIdx].surface} + clause + clause)`,cost:a.cost+b.cost+0.2}});
    }
    return out;
  };
  if(n>=4 && subordAt(0)){
    const out:ClausePhraseParse[]=[];
    for(let split=3;split<n;split++) out.push(...composeSubord(0,[1,split],[split,n]));
    if(out.length>0) return {parses:out,diagnostics:[]};
  }
  for(let i=2;i<n-2;i++){
    if(!subordAt(i)) continue;
    const out=composeSubord(i,[0,i],[i+1,n]);
    if(out.length>0) return {parses:out,diagnostics:[]};
  }

  // Adjunct clause composition (prose embedding): causal لأنّ + INNA
  // clause, concessive رغم/مع + أنّ clause, temporal بعد/قبل/منذ + أنْ
  // clause, purpose من أجل أنْ clause. Fronted adjunct + main clause, or
  // main clause + trailing adjunct. Both sides must parse validly;
  // main must be verbal/kana/inna (no headline licensing).
  {
    const bareTok=(i:number)=>tokens[i]?.surface.replace(/[\u064B-\u0652\u0670]/g,'').replace(/[أإآٱ]/g,'ا');
    const hasRoot=(i:number,r:string)=>tokens[i]?.candidates.some(c=>c.root===r);
    // adjunct head at i: returns {clauseStart, kind} where clauseStart is
    // first token of subordinate clause (أنّ token included for INNA).
    const adjunctHead=(i:number):{clauseStart:number,kind:'INNA'|'AN'}|null=>{
      if(hasRoot(i,'BECAUSE')) return {clauseStart:i,kind:'INNA'};
      if((bareTok(i)==='رغم'||bareTok(i)==='مع'||bareTok(i)==='بما'||bareTok(i)==='غير'||bareTok(i)==='الا'||bareTok(i)==='حيث') && hasRoot(i+1,'ANNA')) return {clauseStart:i+1,kind:'INNA'};
      if(bareTok(i)==='نظرا' && hasRoot(i+1,'BECAUSE')) return {clauseStart:i+1,kind:'INNA'};
      if((bareTok(i)==='بعد'||bareTok(i)==='قبل'||bareTok(i)==='منذ') && hasRoot(i+1,'AN_MASDARIYYA')) return {clauseStart:i+1,kind:'AN'};
      if(bareTok(i)==='من' && bareTok(i+1)==='اجل' && /^أَجْلِ$/.test(tokens[i+1].surface) && hasRoot(i+2,'AN_MASDARIYYA')) return {clauseStart:i+2,kind:'AN'};
      return null;
    };
    const mainParses=(a:number,b:number)=>{
      // Apodosis فَـ (فقد نجح / فإنّ...): ف is a linker, main clause
      // follows it; فقد must carry the ALREADY particle candidate.
      if(b-a>=3 && bareTok(a)==='فقد' && hasRoot(a,'ALREADY')) a=a+1;
      const ps=parseWithPhraseGrammar(tokens.slice(a,b),cache).parses.filter(x=>x.valid&&(x.kind.startsWith('VERBAL')||x.kind==='KANA'||x.kind==='INNA'));
      if(ps.length>0) return ps;
      // Pro-drop main: single verb, or NEG + verb (رغم أنّ... لم يفرحْ),
      // optionally + PP/Acc tail parsed by recursion on verb+tail.
      const neg=tokens[a]?.candidates.find(c=>c.pos==='NEG');
      const vIdx=neg?a+1:a;
      const v=tokens[vIdx]?.candidates.find(c=>c.pos==='V');
      if(!v) return ps;
      if(neg){const nb=neg.surface.replace(/[\u064B-\u0652\u0670]/g,'');
        if(nb==='لم'&&v.mood!=='jussive')return ps;
        if(nb==='لن'&&v.mood!=='subjunctive')return ps;}
      if(b-vIdx>1){
        const tail=parseWithPhraseGrammar(tokens.slice(vIdx,b),cache).parses.filter(x=>x.valid&&x.kind.startsWith('VERBAL'));
        if(tail.length===0 && !(neg&&b-vIdx===1)) {
          // verb + PP tail: check PP chart via full-slice parse of verb..b already failed; reject
          if(b-vIdx>1) return ps;
        }
      }
      return [{kind:'VERBAL_INTRANS',polarity:neg?'NEGATIVE':'POSITIVE',cost:1.5,valid:true,verb:v,subject:v,object:v,violations:[],tree:{kind:'CLAUSE_VERBAL',surface:joinSurfaces(tokens,a,b),startIdx:a,endIdx:b,head:v,gender:v.gender,number:v.number??'SG',case:'None',definite:false,hasTanwin:false,ruleLabel:'Pro-drop main clause (adjunct)',cost:1.5}} as ClausePhraseParse];
    };
    const subParses=(a:number,b:number,kind:'INNA'|'AN')=>{
      if(b-a<2) return [];
      const ps=parseWithPhraseGrammar(tokens.slice(a,b),cache).parses.filter(x=>x.valid);
      if(kind==='INNA') return ps.filter(x=>x.kind==='INNA');
      // أنْ + past: masdar complement nominal parse can steal the
      // object as predicate (أن كتب الطالبُ الدرسُ); require verbal.
      const verbAfterAn=tokens[a+1]?.candidates.some(c=>c.pos==='V'&&c.mood==='past');
      if(ps.length>0 && !verbAfterAn) return ps;
      // أنْ + past (بعد أن كتبَ): complement parse may reject past;
      // the clause after أنْ must still parse verbal on its own.
      return parseWithPhraseGrammar(tokens.slice(a+1,b),cache).parses.filter(x=>x.valid&&x.kind.startsWith('VERBAL'));
    };
    const composeAdjunct=(main:[number,number],sub:[number,number],kind:'INNA'|'AN',label:string)=>{
      const mp=mainParses(main[0],main[1]); if(mp.length===0) return [];
      const sp=subParses(sub[0],sub[1],kind); if(sp.length===0) return [];
      const out:ClausePhraseParse[]=[];
      for(const a of mp.slice(0,3))for(const b of sp.slice(0,3)){
        out.push({...a,cost:a.cost+b.cost+0.2,tree:{...a.tree,surface:joinSurfaces(tokens,0,n),startIdx:0,endIdx:n,ruleLabel:label,cost:a.cost+b.cost+0.2}});
      }
      return out;
    };
    // Fronted adjunct: head at 0, subordinate clause, then main clause.
    const front=adjunctHead(0);
    if(front && n>=6){
      // Longest subordinate clause wins: a shorter split can steal the
      // subordinate object as a spurious topic subject (بعد أن كتب
      // الطالبُ | الدرسُ ذهبَ...).
      for(let split=n-1;split>=front.clauseStart+2;split--){
        const out=composeAdjunct([split,n],[front.clauseStart,split],front.kind,'Fronted adjunct clause + main clause');
        if(out.length>0) return {parses:out,diagnostics:[]};
      }
    }
    // Trailing adjunct: main clause + adjunct head + subordinate clause.
    for(let i=2;i<n-2;i++){
      const head=adjunctHead(i); if(!head) continue;
      const out=composeAdjunct([0,i],[head.clauseStart,n],head.kind,'Main clause + adjunct clause');
      if(out.length>0) return {parses:out,diagnostics:[]};
    }
  }

  // Leading clause particle (هل، قد، سوف، إذا، ثم): parse the remainder
  // as a clause; the particle scopes over it without changing case roles.
  const LEADING_PARTICLE_ROOTS = LEADING_PARTICLE_ROOTS_SET;
  if (
    n >= 3 &&
    tokens[0].candidates.some(
      (c) => c.pos === 'OP' && LEADING_PARTICLE_ROOTS.has(c.root)
    )
  ) {
    const inner = parseWithPhraseGrammar(tokens.slice(1), cache);
    // Conditional protasis fragment (إذا كتب الطالب الدرس) must be a
    // verbal/kana/inna clause, not a headline topic+clause fragment
    // (إذا كُتُبُ الطالبِ الدرسُ نجحَ).
    const conditional = tokens[0].candidates.some(
      (c) => c.root === 'IF' || c.root === 'IF_COUNTERFACTUAL' || c.root === 'WHENEVER'
    );
    const innerParses = conditional
      ? inner.parses.filter(
          (p) =>
            (p.kind.startsWith('VERBAL') || p.kind === 'KANA' || p.kind === 'INNA') &&
            !p.tree.ruleLabel.includes('headline')
        )
      : inner.parses;
    return {
      parses: innerParses.map((p) => ({ ...p, cost: p.cost + 0.1 })),
      diagnostics: inner.diagnostics,
    };
  }

  const { npChart, ppChart, rejectedNotes } = buildPhraseChart(tokens);
  diagnostics.push(...rejectedNotes);
  // Numeric span key (latency round 2026-12-30): string keys were ~7% of
  // profiled HALT-sentence time. Exact: i*(n+1)+j is injective for 0<=i,j<=n.
  const spanKey = (i: number, j: number) => i * (n + 1) + j;

  // PP adjunct sequences: consecutive chart PPs (بمساعدة الصين في محاربة
  // السارس). Consecutive identical PPs are repetition, not stacking
  // (للصناعة للصناعة stays unlicensed).
  const ppSequences = (start: number, end: number): PhraseNode[][] => {
    const out: PhraseNode[][] = [];
    const bare = (x: string) => x.replace(/[ً-ٰٟ]/g, '').replace(/[أإآٱ]/g, 'ا');
    const walk = (pos: number, acc: PhraseNode[]) => {
      if (out.length >= 64) return;
      if (pos === end) {
        if (acc.length > 0) out.push([...acc]);
        return;
      }
      for (let j = pos + 1; j <= end; j++) {
        for (const pp of ppChart.get(spanKey(pos, j)) ?? []) {
          const prev = acc[acc.length - 1];
          if (prev && bare(prev.surface) === bare(pp.surface)) continue;
          acc.push(pp);
          walk(j, acc);
          acc.pop();
        }
      }
    };
    walk(start, []);
    return out;
  };

  // Clause-level adjunct sequences + demonstrative topic + لا يزال +
  // object حال clause. Adjunct = PP stacking / indefinite Acc
  // (حال/ظرف/مفعول لأجله) after a complete clause; identical
  // consecutive PPs stay unlicensed (dup-PP negative).
  const adjunctSeqs = (start:number,end:number): PhraseNode[][] => {
    const out: PhraseNode[][]=[]; const bare=(x:string)=>x.replace(/[\u064B-\u0652\u0670]/g,'').replace(/[أإآٱ]/g,'ا');
    const walk=(pos:number,acc:PhraseNode[])=>{
      if(out.length>=32) return;
      if(pos===end){ if(acc.length) out.push([...acc]); return; }
      if(acc.length>=4) return;
      for(let e=pos+1;e<=end;e++){
        for(const pp of ppChart.get(spanKey(pos,e))??[]){
          const prev=acc[acc.length-1];
          if(prev&&prev.kind==='PP'&&bare(prev.surface)===bare(pp.surface)) continue;
          acc.push(pp); walk(e,acc); acc.pop();
        }
        for(const np of npChart.get(spanKey(pos,e))??[]){
          if(np.case!=='Acc') continue;
          const timeAcc=TIME_NOUNS_SET.has(bareOfSurface(np.head.surface))||np.kind==='NP_DEM'||np.head.pattern==='TIME_ADV'||np.head.pattern==='ADVERB';
          // حال participle + its object: عاد الفريق حاملا الكأسَ —
          // definite Acc NP licensed only right after an indefinite
          // Acc participle adjunct (فاعل/مفعول-type), never after a
          // definite object (درسا الكتاب stays unlicensed: فَعْل).
          const prevAdj=acc[acc.length-1];
          const halObject=np.definite&&prevAdj&&prevAdj.kind!=='PP'&&prevAdj.case==='Acc'
            &&!prevAdj.definite&&prevAdj.hasTanwin
            &&/^(فَاعِل|مُفْعِل|مُفَعِّل|مُتَفَعِّل|مُسْتَفْعِل|فَعِيل)$/.test(prevAdj.head.pattern);
          if(!((!np.definite&&np.hasTanwin)||timeAcc||halObject)) continue;
          if(np.head.role==='number_construct') continue;
          if(['فَعْل','فَعَل','فُعْل','فِعْل','فُعُل','فَعِل','فُعَل','فِعَل'].includes(np.head.pattern)) continue;
          acc.push(np); walk(e,acc); acc.pop();
        }
      }
    };
    walk(start,[]); return out;
  };
  const mkClause=(base:ClausePhraseParse|undefined,label:string,cost:number,subj?:PhraseNode)=>{
    const head=base?.verb??subj?.head??tokens[0].candidates[0];
    parses.push({kind:base?.kind??'NOMINAL',polarity:base?.polarity??'POSITIVE',cost,valid:true,
      verb:head,subject:base?.subject??subj?.head??head,object:base?.object??subj?.head??head,violations:[],
      tree:{kind:'CLAUSE_NOMINAL',surface:joinSurfaces(tokens,0,n),startIdx:0,endIdx:n,head,
        gender:subj?.gender??'M',number:subj?.number??'SG',case:'None',definite:subj?.definite??false,hasTanwin:false,
        ruleLabel:label,cost,children:subj?[subj]:[]}});
  };
  // Complete clause + adjunct sequence containing an Acc adjunct
  // (منح المدير الموظف جائزة تقديرًا لجهده، لن يسافر غدًا بسبب اجتماع).
  for(let i=3;i<n;i++){
    // Subordinate-initial clauses license their own apodosis; an Acc
    // adjunct must not steal it (إذا كتب الطالب الدرس نجحًا).
    if(/^(إذا|لو|كلما|عندما|حيث|بينما|الذي|التي|الذين)$/.test(tokens[0].surface.replace(/[\u064B-\u0652\u0670]/g,''))) break;
    const seqs=adjunctSeqs(i,n).filter(q=>q.some(x=>x.kind!=='PP'));
    if(!seqs.length) continue;
    const left=parseWithPhraseGrammar(tokens.slice(0,i),cache).parses.filter(x=>x.valid&&(x.kind.startsWith('VERBAL')||x.kind==='KANA'||x.kind==='INNA'));
    for(const lp of left.slice(0,3)) mkClause(lp,'Clause + adjunct sequence (PP/Acc حال-ظرف)',lp.cost+0.5);
    if(parses.length) return {parses,diagnostics};
  }
  // لا يزال / ما زال / لم يزل + Nom subject + verbal/Acc/PP predicate
  // (كان-sister continuity): لا يزال المعلم يشرح الدرس للطلاب.
  {
    const bare0=tokens[0].surface.replace(/[\u064B-\u0652\u0670]/g,'');
    const bare1=tokens[1]?.surface.replace(/[\u064B-\u0652\u0670]/g,'')??'';
    if(n>=4&&['لا','ما','لم'].includes(bare0)&&/^(يزال|تزال|زال|زالت|يزل|تزل)$/.test(bare1)){
      for(let k=3;k<n;k++){
        for(const subj of (npChart.get(spanKey(2,k))??[]).filter(x=>x.case==='Nom').slice(0,3)){
          const rest=parseWithPhraseGrammar(tokens.slice(k),cache).parses.filter(x=>x.valid&&x.kind.startsWith('VERBAL'));
          const accPred=(npChart.get(spanKey(k,n))??[]).some(x=>x.case==='Acc');
          const ppPred=adjunctSeqs(k,n).some(q=>q[0]?.kind==='PP');
          if(rest.length||accPred||ppPred) mkClause(rest[0],'La yazal continuity (لا يزال + Nom subj + predicate)',1.2+subj.cost,subj);
        }
      }
      if(parses.length) return {parses,diagnostics};
    }
  }
  // Demonstrative topic: هذا الكتاب الجديد مفيد جدًا للطلاب /
  // هذه المدرسة الكبيرة تقع في وسط المدينة.
  for(let k=2;k<n;k++){
    const topics=(npChart.get(spanKey(0,k))??[]).filter(x=>x.kind==='NP_DEM'&&x.case==='Nom');
    if(!topics.length) continue;
    const rest=parseWithPhraseGrammar(tokens.slice(k),cache).parses.filter(x=>x.valid&&(x.kind.startsWith('VERBAL')||x.kind==='NOMINAL'||x.kind==='KANA'||x.kind==='INNA'));
    // Nominal predicate + adjunct tail (مفيد جدًا للطلاب)
    let predOk=rest.length>0;
    if(!predOk) for(let q=k+1;q<=n&&!predOk;q++){
      if((npChart.get(spanKey(k,q))??[]).some(x=>x.case==='Nom')&&(q===n||adjunctSeqs(q,n).length)) predOk=true;
    }
    if(!predOk&&adjunctSeqs(k,n).some(q=>q[0]?.kind==='PP')) predOk=true;
    if(predOk) for(const t of topics.slice(0,3)) mkClause(rest[0],'Demonstrative topic (هذا + NP + predicate)',1.1+t.cost,t);
    if(parses.length) return {parses,diagnostics};
  }
  // Topic + kāna predicate: NP(Nom) + كان + Acc pred/PP/verb clause
  // + adjunct tail (الكتاب الذي اشتراه الطالب كان مفيدًا جدًّا).
  for(let k=1;k<n-1;k++){
    const topics=(npChart.get(spanKey(0,k))??[]).filter(x=>x.case==='Nom'&&!x.isConstructBare);
    if(!topics.length) continue;
    const kana=tokens[k].candidates.find(c=>c.pos==='OP'&&c.pattern==='KANA_OP');
    if(!kana) continue;
    let predOk=false;
    for(let q=k+2;q<=n&&!predOk;q++){
      if((npChart.get(spanKey(k+1,q))??[]).some(x=>x.case==='Acc')&&(q===n||adjunctSeqs(q,n).length)) predOk=true;
    }
    if(!predOk&&adjunctSeqs(k+1,n).some(q=>q[0]?.kind==='PP')) predOk=true;
    if(!predOk){
      const rest=parseWithPhraseGrammar(tokens.slice(k),cache).parses.filter(x=>x.valid&&x.kind==='KANA');
      predOk=rest.length>0;
    }
    if(predOk) for(const t of topics.slice(0,3)) mkClause(undefined,'Topic + kana predicate (NP + كان + predicate)',1.2+t.cost,t);
    if(parses.length) return {parses,diagnostics};
  }
  // Verb + PP adjunct + أنْ-complement subject (يجب على الطالب أنْ
  // يدرسَ، يمكن للطالب أنْ يقرأَ): complement NP is Nom subject.
  if(n>=4 && tokens[0].candidates.some(c=>c.pos==='V')){
    for(let k=1;k<n;k++){
      const comps=(npChart.get(spanKey(k,n))??[]).filter(x=>x.kind==='NP_COMP'&&x.case==='Nom');
      if(!comps.length) continue;
      const ppOk=k===1||adjunctSeqs(1,k).some(q=>q.every(x=>x.kind==='PP'));
      if(!ppOk) continue;
      for(const c of comps.slice(0,3)) mkClause(undefined,'Verb + PP + complement subject (يجب/يمكن أنْ)',1.2+c.cost,c);
      if(parses.length) return {parses,diagnostics};
    }
  }
  // Object حال clause: V + Acc NP + imperfect clause agreeing with
  // object (رأيت الطالب يكتب الدرس، سمعت المعلم يشرح الدرس).
  if(n>=4){
    const v0=tokens[0].candidates.find(c=>c.pos==='V'&&c.mood!=='jussive'&&c.mood!=='subjunctive');
    if(v0) for(let k=2;k<n;k++){
      const objs=(npChart.get(spanKey(1,k))??[]).filter(x=>x.case==='Acc');
      if(!objs.length) continue;
      const hv=tokens[k].candidates.find(c=>c.pos==='V'&&(c.mood==='indicative'||!c.mood));
      if(!hv) continue;
      const tailOk=k+1===n||adjunctSeqs(k+1,n).length>0||(()=>{
        for(let q=k+2;q<=n;q++){
          if((npChart.get(spanKey(k+1,q))??[]).some(x=>x.case==='Acc')&&(q===n||adjunctSeqs(q,n).length)) return true;
          if((npChart.get(spanKey(k+1,q))??[]).some(x=>x.case==='Nom')&&(q===n||adjunctSeqs(q,n).length)) return true;
        } return false; })();
      if(!tailOk) continue;
      for(const obj of objs.slice(0,3)){
        const target=resolveVerbAgreementGender(obj);
        if(hv.gender!==target.expectedGender) continue;
        mkClause(undefined,'Object hal clause (V + Acc NP + imperfect clause)',1.3+obj.cost,obj);
      }
      if(parses.length) return {parses,diagnostics};
    }
  }

  // Fronted adjunct phrase + main clause (news prose): على الرغم من
  // NP، بالرغم من NP، بالإضافة إلى NP، إضافة إلى NP، فضلا عن NP،
  // وفقا/طبقا/نظرا لNP، استنادا إلى NP، نتيجة لNP، بسبب NP، رغم NP،
  // من جانب آخر، من جهته، في إطار NP، على صعيد NP. The adjunct NP
  // must chart Genitive (or PP span) and the main clause must parse
  // verbal/kana/inna/topic on its own — no headline licensing, so a
  // fragment tail cannot steal the adjunct as its subject.
  {
    const bareAt=(i:number)=>(tokens[i]?.surface??'').replace(/[\u064B-\u0652\u0670]/g,'').replace(/[أإآٱ]/g,'ا');
    const mainParses=(a:number,b:number)=>parseWithPhraseGrammar(tokens.slice(a,b),cache).parses
      .filter(x=>x.valid&&(x.kind.startsWith('VERBAL')||x.kind==='KANA'||x.kind==='INNA'||x.kind==='NOMINAL')
        &&!x.tree.ruleLabel.includes('headline'));
    const npGen=(a:number,b:number)=>(npChart.get(spanKey(a,b))??[]).some(x=>x.case==='Gen');
    const ppSpan=(a:number,b:number)=>(ppChart.get(spanKey(a,b))??[]).length>0;
    const adjunctPrefix=(k:number):boolean=>{
      const b0=bareAt(0),b1=bareAt(1),b2=bareAt(2);
      if(b0==='على'&&b1==='الرغم'&&b2==='من') return npGen(3,k);
      if(b0==='بالرغم'&&b1==='من') return npGen(2,k);
      if(b0==='بالاضافة'&&b1==='الى') return npGen(2,k)||ppSpan(1,k);
      if(b0==='اضافة'&&b1==='الى') return npGen(2,k);
      if(b0==='فضلا'&&b1==='عن') return npGen(2,k);
      if(['وفقا','طبقا','نظرا'].includes(b0)) return ppSpan(1,k);
      if(b0==='استنادا'&&b1==='الى') return npGen(2,k);
      if(b0==='نتيجة') return k===2&&/^ل/.test(b1)||ppSpan(1,k);
      if(b0==='بسبب'||b0==='رغم') return npGen(1,k);
      if(b0==='من'&&b1==='جانب'&&b2==='اخر') return k===3;
      if(b0==='من'&&b1==='جهة'&&b2==='اخرى') return k===3;
      if(b0==='من'&&/^(جهته|جهتها|جانبه|جانبها)$/.test(b1)) return k===2;
      if(b0==='في'&&b1==='اطار') return npGen(2,k);
      if(b0==='على'&&b1==='صعيد') return npGen(2,k)||(k===3&&b2==='اخر');
      // Discourse adjunct phrases (prose): مع ذلك، في المقابل، بعد/قبل
      // ذلك، في الوقت نفسه، على العكس من ذلك، علاوة/إضافة على ذلك،
      // إلى جانب ذلك، بناء على NP/ذلك، ومن ثم. Fixed extent, main
      // clause must still parse verbal/kana/inna/topic on its own.
      if(b0==='مع'&&b1==='ذلك') return k===2;
      if(b0==='في'&&b1==='المقابل') return k===2;
      if((b0==='بعد'||b0==='قبل')&&b1==='ذلك') return k===2;
      if(b0==='في'&&b1==='الوقت'&&b2==='نفسه') return k===3;
      if(b0==='على'&&b1==='العكس'&&b2==='من') return k===4&&bareAt(3)==='ذلك';
      if((b0==='علاوة'||b0==='اضافة')&&b1==='على'&&b2==='ذلك') return k===3;
      if(b0==='الى'&&b1==='جانب'&&b2==='ذلك') return k===3;
      if(b0==='بناء'&&b1==='على') return npGen(2,k);
      if(b0==='و'&&b1==='من'&&b2==='ثم') return k===3;
      if(b0==='ومن'&&b1==='ثم') return k===2;
      return false;
    };
    for(let k=2;k<=n-2;k++){
      if(!adjunctPrefix(k)) continue;
      const mains=mainParses(k,n);
      for(const m of mains.slice(0,3)) mkClause(m,'Fronted adjunct phrase + main clause',m.cost+0.3);
      if(parses.length) return {parses,diagnostics};
    }
    // Adjunct phrase fragment alone (chunk material, like PP
    // fragments): وفقا للتقرير، من جانب آخر، في إطار التعاون.
    if(n>=2&&adjunctPrefix(n)){
      mkClause(undefined,'Fronted adjunct phrase fragment',1.2);
      return {parses,diagnostics};
    }
    // في حين + clause + clause (contrastive embedding).
    if(n>=7&&bareAt(0)==='في'&&bareAt(1)==='حين'){
      for(let s=5;s<=n-3;s++){
        const left=mainParses(2,s), right=mainParses(s,n);
        if(left.length&&right.length){
          mkClause(right[0],'Fi hin clause + main clause (في حين)',right[0].cost+left[0].cost+0.3);
          return {parses,diagnostics};
        }
      }
    }
    // تم/تمت/جرى/جرت + masdar Nom subject + adjunct tail
    // (تمت الموافقة على المشروع، تم توقيع الاتفاق بين البلدين).
    if(n>=3&&['تم','تمت','جرى','جرت','يتم','تتم','يجري','تجري'].includes(bareAt(0))){
      const fem=/ت$/.test(bareAt(0))||bareAt(0)==='تتم'||bareAt(0)==='تجري';
      // Optional adverb insertion (يتم حاليا دراسة المشروع).
      const subjStart=(n>=4&&['حاليا','أيضا','ايضا','فورا','تدريجيا'].includes(bareAt(1)))?2:1;
      for(let k=subjStart+1;k<=n;k++){
        const subjs=(npChart.get(spanKey(subjStart,k))??[]).filter(x=>x.case==='Nom'&&x.gender===(fem?'F':'M'));
        if(!subjs.length) continue;
        if(k<n&&!adjunctSeqs(k,n).length&&!ppSequences(k,n).length) continue;
        for(const s of subjs.slice(0,3)) mkClause(undefined,'Tamma masdar subject (تم/تمت + مصدر)',1.1+s.cost,s);
        if(parses.length) return {parses,diagnostics};
      }
    }
    // يمكن/يجب/ينبغي/يتعين + (PP) + masdar Nom subject + tail
    // (يمكن للطلاب التسجيل في الجامعة، ينبغي على الحكومة اتخاذ...).
    if(n>=3&&['يمكن','يجب','ينبغي','يتعين'].includes(bareAt(0))){
      for(let k=1;k<n;k++){
        const ppOk=k===1||ppSpan(1,k)||(k===2&&/^(لل|بال|كال)/.test(bareAt(1)));
        if(!ppOk) continue;
        for(let j=k+1;j<=n;j++){
          const subjs=(npChart.get(spanKey(k,j))??[]).filter(x=>x.case==='Nom');
          if(!subjs.length) continue;
          if(j<n&&!adjunctSeqs(j,n).length&&!ppSequences(j,n).length) continue;
          for(const s of subjs.slice(0,3)) mkClause(undefined,'Yumkin masdar subject (يمكن/ينبغي + مصدر)',1.1+s.cost,s);
          if(parses.length) return {parses,diagnostics};
        }
      }
    }
    // من المتوقع/المقرر/الضروري/الواضح أنْ + clause, optionally under
    // كان/بات/أصبح/ليس (بات من الواضح أنّ...، كان من المقرر أنْ...).
    // Governed: أنْ/أنّ clause must parse verbal/INNA on its own.
    {
      const kanaHeads=['كان','بات','اصبح','أصبح','ليس','صار','ظل'];
      const start=kanaHeads.includes(bareAt(0))?1:0;
      if(n>=start+4&&bareAt(start)==='من'&&/^(المتوقع|المقرر|الضروري|الواضح|المحتمل|المؤكد|المعروف|المهم)$/.test(bareAt(start+1))){
        const comp=parseWithPhraseGrammar(tokens.slice(start+2),cache).parses
          .filter(x=>x.valid&&(x.kind==='INNA'||x.kind.startsWith('VERBAL')));
        const anClause=tokens[start+2]?.candidates.some(c=>c.root==='AN_MASDARIYYA'||c.root==='ANNA');
        if(anClause&&comp.length){mkClause(comp[0],'Min al-mutawaqqa an (من المتوقع أن)',comp[0].cost+0.3);return {parses,diagnostics};}
        // أنْ + subjunctive clause may parse only without أنْ.
        if(anClause){
          const inner=parseWithPhraseGrammar(tokens.slice(start+3),cache).parses
            .filter(x=>x.valid&&x.kind.startsWith('VERBAL'));
          if(inner.length){mkClause(inner[0],'Min al-mutawaqqa an (من المتوقع أن)',inner[0].cost+0.3);return {parses,diagnostics};}
        }
      }
    }
    // Adverb insertion: clause + بعد/أيضا + PP tail (لم يعلن الوزير
    // بعد عن موعد الاجتماع). Removing the adverb must leave a valid
    // verbal clause; بعد before a bare NP (بعد الاجتماع) is a prep
    // and never removed.
    for(let i=2;i<n;i++){
      if(!['بعد','ايضا'].includes(bareAt(i))) continue;
      if(i<n-1&&!['عن','في','على','الى','من'].includes(bareAt(i+1))) continue;
      if(!tokens[i-1].candidates.some(c=>c.pos==='N')) continue;
      const rest=parseWithPhraseGrammar([...tokens.slice(0,i),...tokens.slice(i+1)],cache).parses
        .filter(x=>x.valid&&x.kind.startsWith('VERBAL'));
      for(const m of rest.slice(0,3)) mkClause(m,'Clause + adverb insertion (بعد/أيضا)',m.cost+0.2);
      if(parses.length) return {parses,diagnostics};
    }
  }

  // Clause + vocative tail (اكتب الدرسَ يا طالبُ) and imperative +
  // vocative + object (اكتب يا طالبُ الدرسَ).
  {
    const vocAt = tokens.findIndex((t, i) => i >= 1 && t.candidates.some((c) => c.root === 'VOCATIVE'));
    if (vocAt >= 1) {
      const ayyuha = vocAt + 1 < n && tokens[vocAt + 1].candidates.some((c) => c.root === 'AYYUHA');
      const npStart = ayyuha ? vocAt + 2 : vocAt + 1;
      // Tail: complete clause before يا, vocative NP to end.
      const left = parseWithPhraseGrammar(tokens.slice(0, vocAt), cache).parses
        .filter((x) => x.valid && (x.kind.startsWith('VERBAL') || x.kind === 'KANA' || x.kind === 'INNA' || x.kind === 'NOMINAL'));
      const tailNps = (npChart.get(spanKey(npStart, n)) ?? [])
        .filter((x) => ayyuha ? (x.case === 'Nom' && x.definite) : (x.case === 'Nom' || x.case === 'Acc'));
      if (left.length && tailNps.length) {
        for (const lp of left.slice(0, 3)) mkClause(lp, 'Clause + vocative tail (يا + منادى)', lp.cost + 0.3);
        return { parses, diagnostics };
      }
      // Imperative + vocative NP + Acc object / PP tail.
      const imp = tokens[0].candidates.find((c) => c.pos === 'V' && c.mood === 'imperative');
      if (imp && vocAt === 1) {
        for (let k = npStart + 1; k < n; k++) {
          const vocNps = (npChart.get(spanKey(npStart, k)) ?? [])
            .filter((x) => ayyuha ? (x.case === 'Nom' && x.definite) : (x.case === 'Nom' || x.case === 'Acc'));
          if (!vocNps.length) continue;
          const objOk = (npChart.get(spanKey(k, n)) ?? []).some((x) => x.case === 'Acc')
            || ppSequences(k, n).length > 0;
          if (objOk) {
            for (const v of vocNps.slice(0, 3)) mkClause(undefined, 'Imperative + vocative + object', 1.2 + v.cost, v);
            return { parses, diagnostics };
          }
        }
      }
    }
  }
  // Verb of saying + (Nom subject) + إنّ quotation complement
  // (قال الوزيرُ إنّ الحكومةَ تعملُ، قال إنّ الحكومةَ تعملُ).
  if (n >= 4 && tokens[0].candidates.some((c) => c.pos === 'V' && c.root === 'ق-و-ل')) {
    for (let k = 1; k < n - 1; k++) {
      if (!tokens[k].candidates.some((c) => c.pattern === 'INNA_OP')) continue;
      const subjOk = k === 1 || (npChart.get(spanKey(1, k)) ?? []).some((x) => x.case === 'Nom');
      if (!subjOk) continue;
      const rest = parseWithPhraseGrammar(tokens.slice(k), cache).parses
        .filter((x) => x.valid && x.kind === 'INNA');
      if (rest.length) {
        for (const r of rest.slice(0, 3)) mkClause(r, 'Qala + inna quotation (قال + إنّ)', r.cost + 0.1);
        return { parses, diagnostics };
      }
    }
  }

  // Vocative (يا + منادى) and لولا: Classical/prose heads.
  // Vocative NP: Nom (نكرة مقصودة/علم) or Acc (مضاف/نكرة غير مقصودة);
  // يا أيها + definite Nom NP. Remainder: clause, imperative verb, or
  // empty (vocative fragment). Governed: NP case is checked, remainder
  // must parse on its own.
  if (n >= 2 && tokens[0].candidates.some((c) => c.root === 'VOCATIVE')) {
    const ayyuha = n >= 3 && tokens[1].candidates.some((c) => c.root === 'AYYUHA');
    const npStart = ayyuha ? 2 : 1;
    for (let k = npStart + 1; k <= n; k++) {
      const nps = (npChart.get(spanKey(npStart, k)) ?? []).filter(
        (x) => ayyuha ? (x.case === 'Nom' && x.definite) : (x.case === 'Nom' || x.case === 'Acc')
      );
      if (nps.length === 0) continue;
      const rest = tokens.slice(k);
      const restParses = rest.length === 0 ? []
        : parseWithPhraseGrammar(rest).parses.filter((x) => x.valid
            && (x.kind.startsWith('VERBAL') || x.kind === 'KANA' || x.kind === 'INNA' || x.kind === 'NOMINAL'));
      const imperative = rest.length >= 1
        && rest[0].candidates.some((c) => c.pos === 'V')
        && (rest.length === 1
          || (npChart.get(spanKey(k + 1, n)) ?? []).some((x) => x.case === 'Acc')
          || ppSequences(k + 1, n).length > 0);
      if (rest.length > 0 && restParses.length === 0 && !imperative) continue;
      for (const np of nps.slice(0, 3)) {
        const base = restParses[0];
        parses.push({
          kind: base?.kind ?? 'NOMINAL', polarity: 'POSITIVE',
          cost: np.cost + (base?.cost ?? 0.5) + 0.2, valid: true,
          verb: base?.verb ?? np.head, subject: np.head,
          object: base?.object ?? np.head, violations: [],
          tree: { kind: 'CLAUSE_NOMINAL', surface: joinSurfaces(tokens, 0, n), startIdx: 0, endIdx: n, head: np.head, gender: np.gender, number: np.number, case: 'None', definite: np.definite, hasTanwin: false, ruleLabel: `Vocative (يا + ${np.surface} منادى)`, cost: np.cost + 0.2, children: [np] },
        });
      }
    }
    if (parses.length > 0) return { parses, diagnostics };
  }

  // لولا + Nom NP (مبتدأ، خبره محذوف) + apodosis clause, typically
  // لَ + past verb (لولا العلمُ لَضَاعَ الإنسانُ). Apodosis must parse
  // or be لام-verb + Nom subject (+ Acc/PP tail).
  if (n >= 4 && tokens[0].candidates.some((c) => c.root === 'LAWLA')) {
    for (let k = 2; k < n; k++) {
      const nps = (npChart.get(spanKey(1, k)) ?? []).filter((x) => x.case === 'Nom');
      if (nps.length === 0) continue;
      const restParses = parseWithPhraseGrammar(tokens.slice(k), cache).parses.filter((x) => x.valid
        && (x.kind.startsWith('VERBAL') || x.kind === 'KANA' || x.kind === 'INNA')
        && (x.verb.pattern !== 'LAWLA_LAM' || x.subject.case === 'Nom'));
      const lamVerb = tokens[k].candidates.some((c) => c.pattern === 'LAWLA_LAM');
      const lamOk = lamVerb && (k + 1 === n
        || (npChart.get(spanKey(k + 1, n)) ?? []).some((x) => x.case === 'Nom')
        || ppSequences(k + 1, n).length > 0
        || (() => { for (let j = k + 2; j < n; j++) {
            if ((npChart.get(spanKey(k + 1, j)) ?? []).some((x) => x.case === 'Nom')
              && ((npChart.get(spanKey(j, n)) ?? []).some((x) => x.case === 'Acc') || ppSequences(j, n).length > 0)) return true;
          } return false; })());
      if (restParses.length === 0 && !lamOk) continue;
      for (const np of nps.slice(0, 3)) {
        const base = restParses[0];
        parses.push({
          kind: base?.kind ?? 'VERBAL_INTRANS', polarity: 'POSITIVE',
          cost: np.cost + (base?.cost ?? 0.8) + 0.2, valid: true,
          verb: base?.verb ?? np.head, subject: np.head,
          object: base?.object ?? np.head, violations: [],
          tree: { kind: 'CLAUSE_NOMINAL', surface: joinSurfaces(tokens, 0, n), startIdx: 0, endIdx: n, head: np.head, gender: np.gender, number: np.number, case: 'None', definite: np.definite, hasTanwin: false, ruleLabel: `Lawla (لولا + ${np.surface} + apodosis)`, cost: np.cost + 0.2, children: [np] },
        });
      }
    }
    if (parses.length > 0) return { parses, diagnostics };
  }


  // Interrogative clause (الاستفهام): من/ماذا/ما/أين/متى/كيف/لماذا +
  // clause or Nom NP; كم + Acc tamyiz + clause/PP. The wh-word fills
  // a gap (subject/object/adjunct) or is fronted predicate; the rest
  // must parse validly on its own. Cost above negation readings so
  // ما كتبَ الطالبُ stays negation, not a question.
  {
    const WH_ROOTS = WH_ROOTS_SET;
    const wh = tokens[0].candidates.find((c) => c.pos === 'OP' && WH_ROOTS.has(c.root))
      // من أجل أنْ is purpose adjunct, not interrogative منْ + أجلُ.
      && !(tokens[1]?.surface.replace(/[\u064B-\u0652\u0670]/g,'').replace(/[أإآ]/g,'ا')==='اجل'
        && tokens[2]?.candidates.some(c=>c.pattern==='AN_OP'))
      ? tokens[0].candidates.find((c) => c.pos === 'OP' && WH_ROOTS.has(c.root)) : undefined;
    if (wh && n >= 2) {
      const mkParse = (base: ClausePhraseParse | undefined, np: PhraseNode | undefined, label: string, extra = 0.15) => {
        parses.push({
          kind: base?.kind ?? 'NOMINAL', polarity: 'POSITIVE',
          cost: (base ? Math.min(base.cost, 1) : np?.cost ?? 0.5) + extra, valid: true,
          verb: base?.verb ?? np!.head, subject: base?.subject ?? np!.head,
          object: base?.object ?? np!.head, violations: [],
          tree: { kind: 'CLAUSE_NOMINAL', surface: joinSurfaces(tokens, 0, n), startIdx: 0, endIdx: n, head: wh, gender: np?.gender ?? 'M', number: np?.number ?? 'SG', case: 'None', definite: true, hasTanwin: false, ruleLabel: label, cost: (base?.cost ?? 0.5) + extra, children: np ? [np] : [] },
        });
      };
      if (wh.root === 'HOW_MANY_Q') {
        // كم + تمييز منصوب + verb clause / PP (كم كتابًا قرأتَ؟)
        for (let k = 2; k <= n; k++) {
          const tamyiz = (npChart.get(spanKey(1, k)) ?? []).filter((x) => x.case === 'Acc' && !x.definite);
          if (tamyiz.length === 0) continue;
          if (k === n) { mkParse(undefined, tamyiz[0], 'Interrogative kam + tamyiz (كم + تمييز)'); continue; }
          const rest = parseWithPhraseGrammar(tokens.slice(k), cache).parses.filter((x) => x.valid);
          for (const rp of rest.slice(0, 3)) mkParse(rp, tamyiz[0], 'Interrogative kam + tamyiz + clause (كم كتابًا قرأتَ)');
          if (ppSequences(k, n).length > 0) mkParse(undefined, tamyiz[0], 'Interrogative kam + tamyiz + PP');
          // Single person-marked verb tail (كم كتابًا قرأتَ)
          if (k === n - 1 && tokens[k].candidates.some((c) => c.pos === 'V')) mkParse(undefined, tamyiz[0], 'Interrogative kam + tamyiz + verb');
        }
      } else {
        const restParses = n >= 3
          ? parseWithPhraseGrammar(tokens.slice(1), cache).parses.filter((x) => x.valid && (x.kind.startsWith('VERBAL') || (x.kind as string) === 'VSO' || (x.kind as string) === 'VOS' || x.kind === 'KANA' || x.kind === 'INNA'))
          : [];
        for (const rp of restParses.slice(0, 4)) mkParse(rp, undefined, `Interrogative (${wh.surface} + clause)`, wh.root === 'WHAT_Q' ? 0.35 : 0.15);
        // wh + Nom NP (أين الطالبُ؟ كيف حالُ الطالبِ؟ ما اسمُ الطالبِ؟ من الطالبُ؟)
        for (const np of (npChart.get(spanKey(1, n)) ?? []).filter((x) => x.case === 'Nom')) {
          // من/ماذا/لماذا/متى + idafa NP is a misread verbal clause
          // (من كتب الدرس = مَنْ كَتَبَ, not مَنْ كُتُبُ الدرسِ).
          if (!['WHERE_Q','HOW_Q','WHAT_Q'].includes(wh.root) && np.kind !== 'NP_SIMPLE') continue;
          // ما/من + long idafa chain is a misread negated verbal clause
          // (ما كتب الطالب الدرس, not ما كُتُبُ الطالبِ الدرسِ).
          if (['WHAT_Q','WHO_Q'].includes(wh.root) && np.endIdx - np.startIdx > 2) continue;
          mkParse(undefined, np, `Interrogative (${wh.surface} + Nom NP)`);
        }
        // ما/من + demonstrative (ما هذا؟)
        if (n === 2 && tokens[1].candidates.some((c) => c.operatorFamily === 'DEM')) {
          const dem = tokens[1].candidates.find((c) => c.operatorFamily === 'DEM')!;
          mkParse(undefined, { kind: 'NP_SIMPLE', surface: tokens[1].surface, startIdx: 1, endIdx: 2, head: dem, gender: dem.gender, number: dem.number ?? 'SG', case: 'Nom', definite: true, hasTanwin: false, ruleLabel: 'DEM', cost: 0 }, `Interrogative (${wh.surface} + demonstrative)`);
        }
      }
      if (parses.length > 0 && wh.root !== 'WHAT_Q') return { parses, diagnostics };
    }
  }

  // ما الحجازية (ما + Nom subj + Acc pred, عمل ليس) and حصر
  // (ما + Nom NP + إلا + Nom NP/PP: ما العلمُ إلا نورٌ).
  if (n >= 3 && tokens[0].candidates.some((c) => c.pos === 'NEG' && c.root === 'NOT_PAST')) {
    for (let k = 2; k < n; k++) {
      const subjs = (npChart.get(spanKey(1, k)) ?? []).filter((x) => x.case === 'Nom' && x.definite);
      if (subjs.length === 0) continue;
      const exceptIdx = tokens[k].candidates.some((c) => c.root === 'EXCEPT') ? k : -1;
      for (const subj of subjs.slice(0, 3)) {
        if (exceptIdx !== -1) {
          const preds = (npChart.get(spanKey(k + 1, n)) ?? []).filter((x) => x.case === 'Nom');
          const ppOk = ppSequences(k + 1, n).length > 0;
          for (const pred of preds.slice(0, 3)) {
            parses.push({ kind: 'NOMINAL', polarity: 'NEGATIVE', cost: 0.85 + subj.cost + pred.cost, valid: true, verb: tokens[0].candidates[0], subject: subj.head, object: pred.head, violations: [], tree: { kind: 'CLAUSE_NEGATED', surface: joinSurfaces(tokens, 0, n), startIdx: 0, endIdx: n, head: subj.head, gender: subj.gender, number: subj.number, case: 'None', definite: subj.definite, hasTanwin: false, ruleLabel: 'Ma hasr (ما + Nom + إلا + Nom)', cost: 1, children: [subj, pred] } });
          }
          if (ppOk) parses.push({ kind: 'NOMINAL', polarity: 'NEGATIVE', cost: 1.1 + subj.cost, valid: true, verb: tokens[0].candidates[0], subject: subj.head, object: subj.head, violations: [], tree: { kind: 'CLAUSE_NEGATED', surface: joinSurfaces(tokens, 0, n), startIdx: 0, endIdx: n, head: subj.head, gender: subj.gender, number: subj.number, case: 'None', definite: subj.definite, hasTanwin: false, ruleLabel: 'Ma hasr (ما + Nom + إلا + PP)', cost: 1.1, children: [subj] } });
        } else {
          const preds = (npChart.get(spanKey(k, n)) ?? []).filter((x) => x.case === 'Acc');
          for (const pred of preds.slice(0, 3)) {
            const target = resolveNominalAgreementTarget(subj);
            if (target.expectedGender !== pred.gender || target.expectedNumber !== pred.number) continue;
            parses.push({ kind: 'NOMINAL', polarity: 'NEGATIVE', cost: 1.1 + subj.cost + pred.cost, valid: true, verb: tokens[0].candidates[0], subject: subj.head, object: pred.head, violations: [], tree: { kind: 'CLAUSE_NEGATED', surface: joinSurfaces(tokens, 0, n), startIdx: 0, endIdx: n, head: subj.head, gender: subj.gender, number: subj.number, case: 'None', definite: subj.definite, hasTanwin: false, ruleLabel: 'Ma hijaziyya (ما + Nom subj + Acc pred)', cost: 1, children: [subj, pred] } });
          }
        }
      }
    }
    // no early return: negated verbal ما كتبَ الطالبُ الدرسَ must compete
  }

  // لا النافية للجنس (لا + Acc indefinite, no tanwin, + PP/Nom pred:
  // لا طالبَ في المدرسةِ، لا كتابَ على المكتبِ) and لا النافية للوحدة
  // (لا + Nom + Nom at higher cost).
  if (n >= 3 && tokens[0].candidates.some((c) => c.pos === 'NEG' && c.surface.replace(/[ً-ٰٟ]/g, '') === 'لا')
      && !tokens[1].candidates.some((c) => c.pos === 'V' && c.mood === 'jussive')) {
    for (let k = 2; k < n; k++) {
      const accSubjs = (npChart.get(spanKey(1, k)) ?? []).filter(
        (x) => x.case === 'Acc' && !x.definite && !x.hasTanwin && (x.kind === 'NP_SIMPLE' || x.kind === 'NP_IDAFAH') && x.head.pattern !== 'تَفَعُّل'
      );
      for (const subj of accSubjs.slice(0, 3)) {
        const ppOk = ppSequences(k, n).length > 0;
        const nomPreds = (npChart.get(spanKey(k, n)) ?? []).filter((x) => x.case === 'Nom');
        if (!ppOk && nomPreds.length === 0) continue;
        parses.push({ kind: 'NOMINAL', polarity: 'NEGATIVE', cost: 0.85 + subj.cost, valid: true, verb: tokens[0].candidates[0], subject: subj.head, object: nomPreds[0]?.head ?? subj.head, violations: [], tree: { kind: 'CLAUSE_NEGATED', surface: joinSurfaces(tokens, 0, n), startIdx: 0, endIdx: n, head: subj.head, gender: subj.gender, number: subj.number, case: 'None', definite: false, hasTanwin: false, ruleLabel: 'La nafiyat al-jins (لا + Acc indefinite + predicate)', cost: 1, children: [subj] } });
      }
    }
    if (parses.length > 0) return { parses, diagnostics };
  }

  // Fronted PP predicate under إنّ/كان (إنّ في المدرسةِ طالبًا،
  // كان في المدرسةِ طالبٌ): PP first, subject case by operator.
  {
    const op = tokens[0].candidates.find((c) => c.pos === 'OP' && (c.operatorFamily === 'INNA' || c.operatorFamily === 'KANA'));
    if (op && n >= 4) {
      const subjCase = op.operatorFamily === 'INNA' ? 'Acc' : 'Nom';
      for (let k = 2; k < n; k++) {
        if ((ppChart.get(spanKey(1, k)) ?? []).length === 0) continue;
        for (const subj of (npChart.get(spanKey(k, n)) ?? []).filter((x) => x.case === subjCase).slice(0, 3)) {
          parses.push({ kind: op.operatorFamily === 'INNA' ? 'INNA' : 'KANA', polarity: 'POSITIVE', cost: 1.2 + subj.cost, valid: true, verb: op, subject: subj.head, object: subj.head, violations: [], tree: { kind: op.operatorFamily === 'INNA' ? 'CLAUSE_INNA' : 'CLAUSE_KANA', surface: joinSurfaces(tokens, 0, n), startIdx: 0, endIdx: n, head: op, gender: subj.gender, number: subj.number, case: 'None', definite: subj.definite, hasTanwin: false, ruleLabel: `Fronted PP predicate (${op.surface} + PP + ${subjCase} subj)`, cost: 1.2, children: [subj] } });
        }
      }
      if (parses.length > 0) return { parses, diagnostics };
    }
  }

  // Imperative clause (اُكْتُبِ الدرسَ، اجتهدْ في دروسِكَ): imperative
  // verb + Acc object and/or PP tail; subject is implicit 2nd person.
  {
    const imp = tokens[0].candidates.find((c) => c.pos === 'V' && c.mood === 'imperative');
    if (imp && n >= 2) {
      const tailOk = ppSequences(1, n).length > 0
        || (npChart.get(spanKey(1, n)) ?? []).some((x) => x.case === 'Acc')
        || (() => { for (let k = 2; k < n; k++) {
            if ((npChart.get(spanKey(1, k)) ?? []).some((x) => x.case === 'Acc') && ppSequences(k, n).length > 0) return true;
          } return false; })();
      if (tailOk) {
        parses.push({ kind: 'VERBAL_INTRANS', polarity: 'POSITIVE', cost: 1, valid: true, verb: imp, subject: imp, object: imp, violations: [], tree: { kind: 'CLAUSE_VERBAL', surface: joinSurfaces(tokens, 0, n), startIdx: 0, endIdx: n, head: imp, gender: imp.gender, number: imp.number ?? 'SG', case: 'None', definite: false, hasTanwin: false, ruleLabel: 'Imperative clause (فعل أمر + object/PP)', cost: 1 } });
        return { parses, diagnostics };
      }
    }
  }

  // Purpose adjunct (لكي/كي/حتى + subjunctive clause) and exception
  // adjunct (إلا + Acc NP): main clause must parse validly on its own;
  // the adjunct is governed (subjunctive mood / Acc case), never free.
  for (let i = 2; i < n - 1; i++) {
    const purpose = tokens[i].candidates.find(
      (c) => c.root === 'PURPOSE' || (c.pos === 'P' && c.root === 'UNTIL')
    );
    const except = tokens[i].candidates.find((c) => c.pos === 'OP' && c.root === 'EXCEPT');
    if (!purpose && !except) continue;
    const leftParses = parseWithPhraseGrammar(tokens.slice(0, i), cache).parses.filter((x) => x.valid);
    if (leftParses.length === 0) continue;
    const adjunctOk = ((): boolean => {
      if (except) {
        return (npChart.get(spanKey(i + 1, n)) ?? []).some(
          (x) => x.case === 'Acc' && !(x.kind === 'NP_SIMPLE' && x.head.role === 'number_construct')
        );
      }
      // Subjunctive verb + optional Nom subject / Acc object / PP tail.
      for (const v of tokens[i + 1].candidates.filter(
        (c) => c.pos === 'V' && c.mood === 'subjunctive'
      )) {
        const tail = (from: number, subj?: PhraseNode): boolean => {
          if (from === n) return true;
          if (ppSequences(from, n).length > 0) return true;
          for (let k = from + 1; k <= n; k++) {
            for (const np of npChart.get(spanKey(from, k)) ?? []) {
              if (!subj && np.case === 'Nom') {
                const viol = checkVerbSubjectAgreement(v, np).filter(
                  (x) => !x.includes('requires a governing')
                );
                if (viol.length === 0 && tail(k, np)) return true;
              }
              if (np.case === 'Acc' && tail(k, subj)) return true;
            }
          }
          return false;
        };
        if (tail(i + 2)) return true;
      }
      return false;
    })();
    if (!adjunctOk) continue;
    for (const lp of leftParses.slice(0, 4)) {
      parses.push({
        ...lp,
        cost: lp.cost + 0.3,
        tree: {
          ...lp.tree,
          surface: joinSurfaces(tokens, 0, n),
          startIdx: 0,
          endIdx: n,
          ruleLabel: except
            ? `Exception adjunct (clause + إِلَّا + Acc NP)`
            : `Purpose adjunct (clause + ${tokens[i].surface} + subjunctive clause)`,
          cost: lp.cost + 0.3,
        },
      });
    }
    if (parses.length > 0) return { parses, diagnostics };
  }

  // Lam-purpose adjunct: clause + لِ+subjunctive verb (+ Nom subj/Acc obj/PP)
  for (let i = 2; i < n; i++) {
    const lamVerbs = tokens[i].candidates.filter((c) => c.pattern === 'PURPOSE_LAM');
    if (lamVerbs.length === 0) continue;
    const leftParses = parseWithPhraseGrammar(tokens.slice(0, i), cache).parses.filter((x) => x.valid && (x.kind.startsWith('VERBAL') || x.kind === 'KANA' || x.kind === 'INNA' || x.kind === 'NOMINAL'));
    if (leftParses.length === 0) continue;
    let adjunctOk = i === n - 1 || ppSequences(i + 1, n).length > 0;
    if (!adjunctOk) {
      for (let k = i + 2; k <= n && !adjunctOk; k++) {
        const npOk = (npChart.get(spanKey(i + 1, k)) ?? []).some((x) => x.case === 'Nom' || x.case === 'Acc');
        if (npOk && (k === n || ppSequences(k, n).length > 0)) adjunctOk = true;
      }
    }
    if (!adjunctOk) continue;
    for (const lp of leftParses.slice(0, 4)) {
      parses.push({ ...lp, cost: lp.cost + 0.3, tree: { ...lp.tree, surface: joinSurfaces(tokens, 0, n), startIdx: 0, endIdx: n, ruleLabel: 'Purpose adjunct (clause + لام التعليل + subjunctive)', cost: lp.cost + 0.3 } });
    }
    if (parses.length > 0) return { parses, diagnostics };
  }

  // Hal clause adjunct: clause + و + pronoun + Nom predicate (وهو مسرعٌ)
  for (let i = 2; i + 2 < n; i++) {
    const waw = tokens[i].candidates.some((c) => c.pos === 'OP' && c.root === 'AND');
    const pron = tokens[i + 1].candidates.some((c) => /^(هو|هي|هم|هن|أنا|نحن)$/.test(c.surface.replace(/[ً-ٰٟ]/g, '')));
    if (!waw || !pron) continue;
    const leftParses = parseWithPhraseGrammar(tokens.slice(0, i), cache).parses.filter((x) => x.valid);
    if (leftParses.length === 0) continue;
    const predOk = (npChart.get(spanKey(i + 2, n)) ?? []).some((x) => x.case === 'Nom')
      || tokens.slice(i + 2).every((t) => t.candidates.some((c) => c.pos === 'N' && c.case === 'Nom'));
    if (!predOk) continue;
    for (const lp of leftParses.slice(0, 4)) {
      parses.push({ ...lp, cost: lp.cost + 0.3, tree: { ...lp.tree, surface: joinSurfaces(tokens, 0, n), startIdx: 0, endIdx: n, ruleLabel: 'Hal clause adjunct (clause + و + pronoun + Nom predicate)', cost: lp.cost + 0.3 } });
    }
    if (parses.length > 0) return { parses, diagnostics };
  }

  // Time adjunct (ظرف زمان): clause + هذا/هذه + time noun, or bare
  // اليوم/غدًا/أمس/الآن. Headline SVO + هذا العام.
  for (let i = 2; i < n; i++) {
    const bareTok = (t: number) => tokens[t].surface.replace(/[ً-ٰٟ]/g, '');
    const isTime = (i + 1 === n && /^(اليوم|غدا|أمس|امس|الآن|الان|صباحا|مساء)$/.test(bareTok(i)))
      || (i + 2 === n && /^(هذا|هذه)$/.test(bareTok(i)) && /^(العام|السنة|الشهر|الأسبوع|اليوم|الصباح|المساء|الليلة)$/.test(bareTok(i + 1)))
      // Time idafa ظرف (يوم أمس، ليلة أمس، صباح اليوم): head Acc construct
      || (i + 2 === n && /^(يوم|ليلة|صباح|مساء|ظهر|عصر)$/.test(bareTok(i)) && /^(أمس|امس|اليوم|غدا)$/.test(bareTok(i + 1)));
    if (!isTime) continue;
    // ظرف زمان is Accusative: هذا العامَ, not هذا العامُ. Time-idafa
    // head (يومَ أمسِ) carries Acc; أمس itself is indeclinable.
    if (!tokens[i].candidates.some((c) => c.pos === 'N' && c.case === 'Acc')
      && !tokens[n - 1].candidates.some((c) => c.pos === 'N' && c.case === 'Acc')) continue;
    const leftParses = parseWithPhraseGrammar(tokens.slice(0, i), cache).parses.filter((x) => x.valid);
    if (leftParses.length === 0) continue;
    for (const lp of leftParses.slice(0, 4)) {
      parses.push({ ...lp, cost: lp.cost + 0.3, tree: { ...lp.tree, surface: joinSurfaces(tokens, 0, n), startIdx: 0, endIdx: n, ruleLabel: 'Time adjunct (clause + ظرف زمان)', cost: lp.cost + 0.3 } });
    }
    if (parses.length > 0) return { parses, diagnostics };
  }

  // Hal muf rada (حال مفردة): clause + indefinite Acc participle/adjective
  // (جاء الطالبُ راكبًا). Governed Acc, never free: left clause must parse
  // alone; higher cost so a true object parse wins when one exists.
  if (n >= 3) {
    const last = tokens[n - 1];
    const halSkeleton = last.surface.replace(/[ً-ٰٟ]/g, '');
    const participleShape = /^.ا/.test(halSkeleton) || /^م/.test(halSkeleton);
    const leftStartsSubordinate = /^(إذا|لو|كلما|عندما|حيث|بينما|الذي|التي|الذين)$/.test(tokens[0].surface.replace(/[ً-ٰٟ]/g, ''));
    const halOk = participleShape && !leftStartsSubordinate
      && last.candidates.some((c) => c.pos === 'N' && c.case === 'Acc' && !c.definite && (c.number ?? 'SG') === 'SG' && (c.role === 'active_participle' || c.role === 'passive_participle' || /^(فَاعِل|مَفْعُول|مُفْعِل|مُسْتَفْعِل|مُتَفَعِّل|مُنْفَعِل)$/.test(c.pattern)));
    if (halOk) {
      const leftParses = parseWithPhraseGrammar(tokens.slice(0, n - 1), cache).parses.filter((x) => x.valid);
      for (const lp of leftParses.slice(0, 4)) {
        parses.push({ ...lp, cost: lp.cost + 0.6, tree: { ...lp.tree, surface: joinSurfaces(tokens, 0, n), startIdx: 0, endIdx: n, ruleLabel: 'Hal adjunct (clause + indefinite Acc حال)', cost: lp.cost + 0.6 } });
      }
    }
  }

  // Adverb tail adjunct: clause + indefinite Acc adverb (اجتهد كثيرًا،
  // يعمل دائمًا). Closed adverb list, governed Acc, left clause valid.
  if (n >= 3) {
    const advBare = tokens[n-1].surface.replace(/[\u064B-\u0652\u0670]/g,'');
    if (/^(كثيرا|قليلا|دائما|ابدا|أبدا|غالبا|احيانا|أحيانا|فورا|ايضا|أيضا|جدا|تماما|تقريبا|خصوصا|عموما|حاليا|سابقا|لاحقا|مباشرة|تدريجيا|نهائيا|فعلا|حقا|طبعا|ربما)$/.test(advBare)
        && tokens[n-1].candidates.some(c=>c.pos==='N'&&c.case==='Acc'&&!c.definite)) {
      const leftParses = parseWithPhraseGrammar(tokens.slice(0,n-1),cache).parses.filter(x=>x.valid&&(x.kind.startsWith('VERBAL')||x.kind==='KANA'||x.kind==='INNA'));
      for (const lp of leftParses.slice(0,4)) {
        parses.push({ ...lp, cost: lp.cost + 0.4, tree: { ...lp.tree, surface: joinSurfaces(tokens,0,n), startIdx:0, endIdx:n, ruleLabel:'Adverb adjunct (clause + Acc adverb)', cost: lp.cost + 0.4 } });
      }
    }
  }

  // Clausal predicate: كان/إنّ + subject + verb clause (كان الطالبُ يكتبُ
  // الدرسَ، إنّ الطالبَ كتبَ الدرسَ). Predicate clause is pro-drop verbal
  // (verb + optional Acc object / PP), verb agrees with subject.
  for (const op of tokens[0].candidates.filter(c=>c.pos==='OP'&&(c.operatorFamily==='KANA'||c.operatorFamily==='INNA'))) {
    const subjCase = op.operatorFamily==='KANA' ? 'Nom' : 'Acc';
    for (let split=2; split<n; split++) {
      for (const subj of (npChart.get(spanKey(1,split))??[]).filter(x=>x.case===subjCase)) {
        for (const v of tokens[split].candidates.filter(c=>c.pos==='V')) {
          if (checkVerbSubjectAgreement(v,subj,undefined,true).filter(x=>!x.startsWith('Subject case')).length>0) continue;
          // predicate span: verb alone, verb+AccNP, verb+PP, verb+AccNP+PP
          const bareAt=(t:number)=>tokens[t].surface.replace(/[\u064B-\u0652\u0670]/g,'');
          const timeTail=(from:number)=>from===n
            || (from===n-1&&/^(اليوم|غدا|أمس|امس|الآن|الان)$/.test(bareAt(from)))
            || (from===n-2&&/^(يوم|ليلة|صباح|مساء)$/.test(bareAt(from))&&/^(أمس|امس|اليوم|غدا)$/.test(bareAt(from+1)));
          const restOk = split===n-1
            || (npChart.get(spanKey(split+1,n))??[]).some(x=>x.case==='Acc')
            || (ppChart.get(spanKey(split+1,n))??[]).length>0
            || (()=>{for(let k=split+2;k<n;k++){if((npChart.get(spanKey(split+1,k))??[]).some(x=>x.case==='Acc')&&((ppChart.get(spanKey(k,n))??[]).length>0||timeTail(k)))return true;}return false;})()
            || (()=>{for(let k=split+2;k<n;k++){for(let q=k+1;q<n;q++){if((npChart.get(spanKey(split+1,k))??[]).some(x=>x.case==='Acc')&&(ppChart.get(spanKey(k,q))??[]).length>0&&timeTail(q))return true;}}return false;})();
          if(!restOk) continue;
          parses.push({kind:op.operatorFamily==='KANA'?'KANA':'INNA',polarity:'POSITIVE',cost:1.1+subj.cost,valid:true,verb:op,subject:subj.head,object:v,violations:[],tree:{kind:op.operatorFamily==='KANA'?'CLAUSE_KANA':'CLAUSE_INNA',surface:joinSurfaces(tokens,0,n),startIdx:0,endIdx:n,head:op,gender:subj.gender,number:subj.number,case:'None',definite:subj.definite,hasTanwin:false,ruleLabel:`Clausal predicate (${op.surface} + ${subj.surface} + ${v.surface} clause)`,cost:1.1,children:[subj]}});
        }
      }
    }
  }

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

  // 1b. KĀNA with fronted predicate (تقديم خبر كان): OP + Acc NP + Nom NP
  // (كان مقرراً صرفُها). Agreement is between subject and predicate.
  if (kanaOps.length > 0 && n >= 3) {
    for (const op of kanaOps) {
      for (let split = 2; split < n; split++) {
        const predNPs = (npChart.get(spanKey(1, split)) ?? []).filter(
          (np) => np.case === 'Acc' && (np.kind === 'NP_SIMPLE' || np.kind === 'NP_IDAFAH')
        );
        const subjNPs = (npChart.get(spanKey(split, n)) ?? []).filter(
          (np) => np.case === 'Nom' && (np.kind === 'NP_SIMPLE' || np.kind === 'NP_IDAFAH')
        );
        for (const pred of predNPs) {
          for (const subj of subjNPs) {
            const target = resolveNominalAgreementTarget(subj);
            if (target.expectedGender !== pred.gender || target.expectedNumber !== pred.number) continue;
            if (op.gender !== resolveVerbAgreementGender(subj).expectedGender) continue;
            parses.push({
              kind: 'KANA',
              polarity: op.root === 'ل-ي-س' ? 'NEGATIVE' : 'POSITIVE',
              cost: 1.2 + subj.cost + pred.cost,
              valid: true,
              verb: op,
              subject: subj.head,
              object: pred.head,
              violations: [],
              tree: {
                kind: 'CLAUSE_KANA',
                surface: joinSurfaces(tokens, 0, n),
                startIdx: 0, endIdx: n,
                head: op,
                gender: subj.gender, number: subj.number, case: 'None',
                definite: subj.definite, hasTanwin: false,
                ruleLabel: `Kāna fronted predicate (${op.surface} + Acc Pred + Nom Subj)`,
                cost: 1.2,
                children: [pred, subj],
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

          // Verbal predicate: إنّ الأسعارَ ارتفعتْ (verb agrees with subj)
          if (split === n - 1) {
            for (const v of tokens[split].candidates.filter((c) => c.pos === 'V')) {
              const violations: string[] = [];
              if (subj.case !== 'Acc') violations.push('Inna subject case');
              violations.push(...checkVerbSubjectAgreement(v, subj, undefined, true).filter((x) => !x.startsWith('Subject case')));
              const valid = violations.length === 0;
              parses.push({
                kind: 'INNA', polarity: 'POSITIVE',
                cost: valid ? 1 + subj.cost : Infinity, valid,
                verb: op, subject: subj.head, object: v, violations,
                tree: { kind: 'CLAUSE_INNA', surface: joinSurfaces(tokens,0,n), startIdx:0, endIdx:n, head: op, gender: subj.gender, number: subj.number, case:'None', definite: subj.definite, hasTanwin:false, ruleLabel:`Inna verbal predicate (${op.surface} + ${subj.surface} + ${v.surface})`, cost: valid?1:Infinity, children:[subj] },
              });
            }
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


      // 3A2. Verb+enclitic + Acc object (ditransitive أعطيتُهُ الكتابَ,
      // subject implicit/person-marked on the verb).
      if (enclitic && argStart < n) {
        for (const obj of (npChart.get(spanKey(argStart, n)) ?? []).filter((x) => x.case === 'Acc')) {
          parses.push({
            kind: 'VERBAL_CLITIC_OBJ', polarity,
            ...(negSurface ? { negationParticle: negSurface } : {}),
            cost: 1.1 + obj.cost, valid: true, verb, subject: verb, object: obj.head,
            violations: [],
            tree: { kind: 'CLAUSE_VERBAL', surface: joinSurfaces(tokens, 0, n), startIdx: 0, endIdx: n, head: verb, gender: verb.gender, number: verb.number ?? 'SG', case: 'None', definite: false, hasTanwin: false, ruleLabel: 'Ditransitive clitic clause (V+ObjClitic + Acc object)', cost: 1.1, children: [obj] },
          });
        }
      }

      // 3A3. Ditransitive verb + Obj1(Acc) + Obj2(Acc), subject
      // implicit/person-marked (ظننتُ الطالبَ مجتهدًا، ظنَّ الطالبَ
      // مجتهدًا). Root-gated: كتبتُ الطالبَ الدرسَ stays unlicensed.
      if (!enclitic && DITRANSITIVE_ROOTS.has(verb.root) && argStart + 1 < n
        && checkVerbMoodGuard(verb, negSurface).length === 0) {
        for (let s1 = argStart + 1; s1 < n; s1++) {
          const obj1s = (npChart.get(spanKey(argStart, s1)) ?? []).filter((x) => x.case === 'Acc');
          const obj2s = (npChart.get(spanKey(s1, n)) ?? []).filter((x) => x.case === 'Acc');
          for (const obj1 of obj1s) for (const obj2 of obj2s) {
            const implicitSubj = makeSyntheticCandidate('∅', 'implicit_subject', 'IMPLICIT', 'N', verb.gender, 'Nom', true, 'implicit_subject', 'Implicit subject');
            parses.push({
              kind: 'VERBAL_VSO', polarity,
              ...(negSurface ? { negationParticle: negSurface } : {}),
              cost: 1.1 + obj1.cost + obj2.cost, valid: true, verb,
              subject: implicitSubj, object: obj2.head, violations: [],
              tree: { kind: hasLeadingNeg ? 'CLAUSE_NEGATED' : 'CLAUSE_VERBAL', surface: joinSurfaces(tokens, 0, n), startIdx: 0, endIdx: n, head: verb, gender: verb.gender, number: verb.number ?? 'SG', case: 'None', definite: false, hasTanwin: false, ruleLabel: 'Ditransitive implicit-subject clause (V + Obj1 Acc + Obj2 Acc)', cost: 1.1, children: [obj1, obj2] },
            });
          }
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
          const trailingSeqs = ppSequences(s1, n);
          for (const subj of firstNPs) {
            for (const seq of trailingSeqs) {
              if (bareOfSurface(subj.surface).endsWith(bareOfSurface(seq[0].surface))) continue;
              const pp = seq[0];
              const ppCost = seq.reduce((a, x) => a + x.cost, 0);
              const violations = checkVerbSubjectAgreement(verb, subj, negSurface);
              const valid = violations.length === 0;
              parses.push({
                kind: 'VERBAL_INTRANS',
                polarity,
                ...(negSurface ? { negationParticle: negSurface } : {}),
                cost: valid ? 1 + subj.cost + ppCost : Infinity,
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
                  children: [subj, ...seq],
                },
              });
            }
          }

          // Case 3: V + SubjNP + ObjNP + PP (e.g. كَتَبَ الطَّالِبُ الدَّرْسَ بِكِتَابِهِ / فِي الْمَدْرَسَةِ)
          for (let s2 = s1 + 1; s2 < n; s2++) {
            const objNPs = npChart.get(spanKey(s1, s2)) ?? [];
            const endSeqs = ppSequences(s2, n);
            if (objNPs.length > 0 && endSeqs.length > 0) {
              for (const subj of firstNPs) {
                for (const obj of objNPs) {
                  for (const seq of endSeqs) {
                    if (bareOfSurface(obj.surface).endsWith(bareOfSurface(seq[0].surface))) continue;
                    const ppCost = seq.reduce((a, x) => a + x.cost, 0);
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
                      cost: valid ? 1 + subj.cost + obj.cost + ppCost : Infinity,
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
                        children: [subj, obj, ...seq],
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
            cost: valid ? (subj.head.root === 'NUMBER' ? 1 : 2) + subj.cost : Infinity,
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
              cost: valid ? (subj.head.root === 'NUMBER' ? 1 : 2) : Infinity,
              children: [subj],
            },
          });
        }

        // 3E. Pro-drop Transitive V + AccNP (+ PP): أكد حرص بلاده على نقل...
        for (let split = argStart + 1; split <= n; split++) {
          const objNPs = (npChart.get(spanKey(argStart, split)) ?? []).filter(
            (np) => np.case === 'Acc'
          );
          const tailPPs: Array<PhraseNode | null> =
            split === n
              ? [null]
              : [
                  ...(ppChart.get(spanKey(split, n)) ?? []),
                  // Two-PP tail: على نقل خبراتها إلى السعودية
                  ...Array.from({ length: n - split - 1 }, (_, k) => split + 1 + k).flatMap(
                    (mid) => {
                      const first = ppChart.get(spanKey(split, mid)) ?? [];
                      const second = ppChart.get(spanKey(mid, n)) ?? [];
                      return first.flatMap((a) =>
                        second
                          .filter((b) => bareOfSurface(a.surface) !== bareOfSurface(b.surface))
                          .map((b) => ({
                            ...a,
                            surface: `${a.surface} ${b.surface}`,
                            endIdx: n,
                            cost: a.cost + b.cost,
                            children: [...(a.children ?? []), b],
                          }))
                      );
                    }
                  ),
                ];
          for (const obj of objNPs) {
            for (const pp of tailPPs) {
              // Identical PP inside object NP + tail is repetition
              // (الدرس في المدرسة في المدرسة), not adjunct stacking.
              if (pp && bareOfSurface(obj.surface).endsWith(bareOfSurface(pp.surface))) continue;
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
              const valid = moodViolations.length === 0;
              parses.push({
                kind: 'VSO',
                polarity,
                ...(negSurface ? { negationParticle: negSurface } : {}),
                cost: valid ? (obj.kind === 'NP_COMP' || obj.kind === 'NP_REL' ? 1.2 : 2.2) + obj.cost + (pp?.cost ?? 0) : Infinity,
                valid,
                verb,
                subject: implicitSubj,
                object: obj.head,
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
                  ruleLabel: `Pro-drop Transitive Clause (V + Acc ${obj.surface})`,
                  cost: valid ? 2.2 : Infinity,
                  children: pp ? [obj, pp] : [obj],
                },
              });
            }
          }
        }

        // 3D. Pro-drop Intransitive V + PP (e.g. ذَهَبَ إِلَى مَدْرَسَتِهِ / دَخَلَ فِي الْبَيْتِ)
        const directSeqs = ppSequences(argStart, n);
        if (directSeqs.length > 0) {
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
          for (const seq of directSeqs) {
            const pp = seq[0];
            const ppCost = seq.reduce((a, x) => a + x.cost, 0);
            const valid = moodViolations.length === 0;
            parses.push({
              kind: 'VERBAL_INTRANS',
              polarity,
              ...(negSurface ? { negationParticle: negSurface } : {}),
              cost: valid ? 2 + ppCost : Infinity,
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
                children: seq,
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
        // Verb-homograph head (قرأتْ/قرأتُ) cannot head a mubtada'.
        if (/ت[َُْ]$/.test(subj.head.surface) && (tokens[0].candidates.some((c) => c.pos === 'V') || subj.head.role === 'noun_template')) continue;
        // ما الموصولة cannot be mudaf ilayh (قرأتْ ما كتبَ is not a topic).
        if (subj.kind === 'NP_IDAFAH' && subj.surface.split(' ').some((w) => w.replace(/[\u064B-\u0652\u0670]/g, '') === 'ما')) continue;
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
          if (!subjDef && predDef) {
            // Classical Arabic forbids a bare indefinite Mubtada with a
            // definite Khabar (incl. definite-by-idafa predicate:
            // أسرارٌ إقالةُ محافظِ... is a headline idafa chain, not IS_A).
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
            (pred.head.role === 'action' ||
              pred.head.role === 'result' ||
              pred.head.role === 'masdar' ||
              pred.head.role === 'noun_template') &&
            (pred.head.pattern === 'فَعْل' ||
              pred.head.pattern === 'فَعَل' ||
              pred.head.pattern === 'فُعْل' ||
              pred.head.pattern === 'فِعْل');
          if (subjectIsHuman && predIsBareMasdar) {
            continue;
          }
          // Person-marked verb homograph as mubtada' head
          // (قَرَأْتُ مَا كَتَبَ الطَّالِبُ is verbal, not nominal idafa).
          if (/ت[َُ]$/.test(subj.head.surface) && tokens[0].candidates.some((c) => c.pos === 'V')) {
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
            // Bare indefinite mubtada' needs justification (fronted PP,
            // negation, adjective); unmarked nominal clause has a
            // definite topic. Same penalty as PP predicate below —
            // stops حَضَرٌ خَمْسَةُ طُلَّابٍ beating the verbal clause.
            cost: valid ? 1 + subj.cost + pred.cost + (subjDef ? 0 : 1.2) : Infinity,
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
          if (bareOfSurface(subj.surface).endsWith(bareOfSurface(pp.surface))) continue;
          const violations: string[] = [];
          if (subj.case !== 'Nom') {
            violations.push(
              `Subject case violation: "${subj.surface}" is "${subj.case}", expected "Nom".`
            );
          }
          const valid = violations.length === 0;
          const indefMubtadaPenalty = subj.definite || Boolean(subj.head.clitics?.enclitic) ? 0 : 1.2;
          // Subject already PP-modified taking a PP predicate is the
          // marked bracketing ((زيادة في صادرات) إلى تركيا).
          const hasPPDescendant = (nd: PhraseNode): boolean =>
            nd.kind === 'PP' || (nd.children?.some(hasPPDescendant) ?? false);
          const ppModifiedSubjPenalty = subj.children?.some(hasPPDescendant) ? 0.3 : 0;
          parses.push({
            kind: 'PREP_CLAUSE',
            polarity: 'POSITIVE',
            cost: valid ? 1 + subj.cost + pp.cost + indefMubtadaPenalty + ppModifiedSubjPenalty : Infinity,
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
        // Optional negation particle between topic and verb
        // (سورية لن تضيق على...): mood guard applies via negSurface.
        const topicNeg =
          split + 1 < n && tokens[split].candidates.some((c) => c.pos === 'NEG')
            ? tokens[split].surface
            : undefined;
        const verbSplit = topicNeg ? split + 1 : split;
        const predVerbs =
          verbSplit < n
            ? tokens[verbSplit].candidates.filter((c) => c.pos === 'V')
            : [];
        if (predVerbs.length > 0) {
          const predSpanLen = n - verbSplit;
          for (const pv of predVerbs) {
            const subjViol = checkVerbSubjectAgreement(pv, subj, topicNeg, true);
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
              const predObjs = npChart.get(spanKey(verbSplit + 1, n)) ?? [];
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

              const predTrailingSeqs = ppSequences(verbSplit + 1, n);
              for (const seq of predTrailingSeqs) {
                if (bareOfSurface(subj.surface).endsWith(bareOfSurface(seq[0].surface))) continue;
                const pp = seq[0];
                const ppCost = seq.reduce((a, x) => a + x.cost, 0);
                const valid = subjViol.length === 0;
                parses.push({
                  kind: 'VERBAL_INTRANS',
                  polarity: 'POSITIVE',
                  cost: valid ? 1 + subj.cost + ppCost : Infinity,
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
                    children: [subj, ...seq],
                  },
                });
              }

              // Topic-Comment V + ObjNP + PP (e.g. الطَّالِبُ كَتَبَ الدَّرْسَ فِي الْمَدْرَسَةِ)
              for (let s2 = verbSplit + 2; s2 < n; s2++) {
                const tcObjs = npChart.get(spanKey(verbSplit + 1, s2)) ?? [];
                const tcEndSeqs = ppSequences(s2, n);
                if (tcObjs.length === 0 || tcEndSeqs.length === 0) continue;
                for (const obj of tcObjs) {
                  for (const seq of tcEndSeqs) {
                    if (bareOfSurface(obj.surface).endsWith(bareOfSurface(seq[0].surface))) continue;
                    const ppCost = seq.reduce((a, x) => a + x.cost, 0);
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
                      cost: valid ? 1 + subj.cost + obj.cost + ppCost : Infinity,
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
                        children: [subj, obj, ...seq],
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
      if (np.kind === 'NP_IDAFAH' || np.kind === 'NP_NAT' || np.kind === 'NP_BADAL' || np.kind === 'NP_COORD' || np.kind === 'NP_REL' || np.kind === 'NP_COMP') {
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

  // 6. HEADLINE / LIST FRAGMENT: Nom NP (title+name apposition) + Accusative
  // role NP + optional PP (السيد محمد وزيرا للصحة). No verb is present; the
  // accusative is the appointed role, as in cabinet/news lists.
  if (!parses.some((p) => p.valid)) {
    for (let split = 1; split < n; split++) {
      // Appointment-list subject is a named person (title+name badal or a
      // proper name), not a common definite noun: الطَّالِبُ إِنْسَانًا is a
      // case-violating nominal clause, not a headline fragment.
      const subjNPs = (npChart.get(spanKey(0, split)) ?? []).filter(
        (np) =>
          np.case === 'Nom' &&
          (np.kind === 'NP_BADAL' ||
            np.head.role === 'proper_noun' ||
            // Headline idafa subject headed by a title/role noun
            // (رئيس الشركة مديرا للمصنع): appointment-list shape,
            // still not a common definite noun (الطالب إنسانا HALTs).
            (np.kind === 'NP_IDAFAH' &&
              TITLE_BARE_SET.has(bareOfSurface(np.head.surface.split(' ')[0]))))
      );
      if (subjNPs.length === 0) continue;
      for (let split2 = split + 1; split2 <= n; split2++) {
        const roleNPs = (npChart.get(spanKey(split, split2)) ?? []).filter(
          (np) => np.case === 'Acc' && !np.definite
        );
        const tailSeqs: PhraseNode[][] =
          split2 === n ? [[]] : ppSequences(split2, n);
        for (const subj of subjNPs) {
          for (const role of roleNPs) {
            for (const tailPPs of tailSeqs) {
              // Role NP already ending in the same PP: repetition,
              // not adjunct stacking (وزيرًا للصحة للصحة).
              if (
                tailPPs.length > 0 &&
                bareOfSurface(role.surface).endsWith(bareOfSurface(tailPPs[0].surface))
              )
                continue;
              const pp = tailPPs[0] ?? null;
              const tailCost = tailPPs.reduce((a, p) => a + p.cost, 0);
              const synthOp = makeSyntheticCandidate(
                'HEADLINE_ROLE',
                'HEADLINE_ROLE',
                'NP_BADAL',
                'N',
                subj.gender,
                'Nom',
                true,
                'headline_role',
                'Headline/list fragment (Nom NP + Acc role NP + PP)',
                subj.number
              );
              parses.push({
                kind: 'PHRASE_IDAFAH',
                polarity: 'POSITIVE',
                cost: 2.5 + subj.cost + role.cost + tailCost,
                valid: true,
                verb: synthOp,
                subject: subj.head,
                object: role.head,
                violations: [],
                tree: {
                  kind: 'NP_BADAL',
                  surface: joinSurfaces(tokens, 0, n),
                  startIdx: 0,
                  endIdx: n,
                  head: subj.head,
                  gender: subj.gender,
                  number: subj.number,
                  case: 'Nom',
                  definite: true,
                  hasTanwin: false,
                  isHuman: true,
                  ruleLabel: `Headline fragment (${subj.surface} + ${role.surface}${tailPPs.map((p) => ` + ${p.surface}`).join('')})`,
                  cost: 2.5,
                  children: [subj, role, ...tailPPs],
                },
              });
            }
          }
        }
      }
    }
  }

  // 7. HEADLINE NP + PP / PP FRAGMENT (ارتفاع بإنتاج حديد التسليح,
  // بعد استقالة الحريري, وفد من الوكالة الدولية في ايران).
  if (!parses.some((p) => p.valid)) {
    const fullPPs = ppChart.get(spanKey(0, n)) ?? [];
    // Multi-PP fragment (PP + PP adjunct sequence with no head NP).
    for (const seq of ppSequences(0, n).filter((s) => s.length > 1)) {
      const pp = seq[0];
      const synthOp = makeSyntheticCandidate(
        'PP_FRAGMENT',
        'PP_FRAGMENT',
        'PP',
        'P',
        pp.gender,
        'Gen',
        pp.definite,
        'pp_fragment',
        'Standalone prepositional phrase sequence fragment',
        pp.number
      );
      parses.push({
        kind: 'PREP_CLAUSE',
        polarity: 'POSITIVE',
        cost: 2.5 + seq.reduce((a, p) => a + p.cost, 0),
        valid: true,
        verb: synthOp,
        subject: pp.head,
        object: pp.children?.[0]?.head ?? pp.head,
        violations: [],
        tree: {
          kind: 'CLAUSE_PREPOSITIONAL',
          surface: joinSurfaces(tokens, 0, n),
          startIdx: 0,
          endIdx: n,
          head: pp.head,
          gender: pp.gender,
          number: pp.number,
          case: 'Gen',
          definite: pp.definite,
          hasTanwin: false,
          ruleLabel: `PP sequence fragment (${seq.map((p) => p.surface).join(' + ')})`,
          cost: 2.5,
          children: seq,
        },
      });
    }
    for (const pp of fullPPs) {
      const synthOp = makeSyntheticCandidate(
        'PP_FRAGMENT',
        'PP_FRAGMENT',
        'PP',
        'P',
        pp.gender,
        'Gen',
        pp.definite,
        'pp_fragment',
        'Standalone prepositional phrase fragment',
        pp.number
      );
      parses.push({
        kind: 'PREP_CLAUSE',
        polarity: 'POSITIVE',
        cost: 2.5 + pp.cost,
        valid: true,
        verb: synthOp,
        subject: pp.head,
        object: pp.children?.[0]?.head ?? pp.head,
        violations: [],
        tree: pp,
      });
    }
    for (let split = 1; split < n; split++) {
      const subjNPs = (npChart.get(spanKey(0, split)) ?? []).filter(
        (np) => np.case === 'Nom'
      );
      const tailSeqs = ppSequences(split, n);
      for (const subj of subjNPs) {
        for (const tailPPs of tailSeqs) {
          if (bareOfSurface(subj.surface).endsWith(bareOfSurface(tailPPs[0].surface))) continue;
          const pp = tailPPs[0];
          const tailCost = tailPPs.reduce((a, p) => a + p.cost, 0);
          const synthOp = makeSyntheticCandidate(
            'HEADLINE_PP',
            'HEADLINE_PP',
            'PP',
            'P',
            subj.gender,
            'Nom',
            subj.definite,
            'headline_pp',
            'Headline NP + PP fragment',
            subj.number
          );
          parses.push({
            kind: 'PREP_CLAUSE',
            polarity: 'POSITIVE',
            cost: 2.5 + subj.cost + tailCost,
            valid: true,
            verb: synthOp,
            subject: subj.head,
            object: pp.children?.[0]?.head ?? pp.head,
            violations: [],
            tree: {
              kind: 'CLAUSE_PREPOSITIONAL',
              surface: joinSurfaces(tokens, 0, n),
              startIdx: 0,
              endIdx: n,
              head: pp.head,
              gender: subj.gender,
              number: subj.number,
              case: 'Nom',
              definite: subj.definite,
              hasTanwin: false,
              ruleLabel: `Headline NP+PP (${subj.surface}${tailPPs.map((p) => ` + ${p.surface}`).join('')})`,
              cost: 2.5,
              children: [subj, ...tailPPs],
            },
          });
        }
      }
    }
  }

  // =========================================================================
  // 8. HEADLINE / FRAGMENT CONSTRUCTIONS (only when no clause survived):
  // place-topic datelines, fronted PP, مما clause, complex NP+NP topic-
  // predicate, NP + إذا conditional fragment, adjunct tails. These are
  // news-headline grammar, costed above full clauses, and never license
  // duplicated PP repetition (cabinet artifacts stay HALT).
  // =========================================================================
  if (!parses.some((p) => p.valid)) {
    const bare = (x: string) => x.replace(/[\u064B-\u0652\u0670]/g, '').replace(/[أإآٱ]/g, 'ا');
    const wrap = (
      inner: ClausePhraseParse,
      label: string,
      extraCost: number,
      children: PhraseNode[],
      subject: CandidateTuple,
      object: CandidateTuple
    ) => {
      parses.push({
        kind: inner.kind,
        polarity: inner.polarity,
        cost: inner.cost + extraCost,
        valid: true,
        verb: inner.verb,
        subject,
        object,
        violations: [],
        tree: {
          kind: inner.tree.kind,
          surface: joinSurfaces(tokens, 0, n),
          startIdx: 0, endIdx: n,
          head: inner.tree.head,
          gender: inner.tree.gender, number: inner.tree.number, case: 'None',
          definite: inner.tree.definite, hasTanwin: false,
          ruleLabel: label,
          cost: inner.cost + extraCost,
          children,
        },
      });
    };

    // 8a. مما/فيما + clause (مما أوجد فجوة في التمويل تعادل).
    const mimma = tokens[0].candidates.find(
      (c) => (c.pos === 'P' || c.pos === 'OP') && (c.root === 'FROM_WHAT' || c.root === 'IN_WHAT' || c.root === 'AND_IN_WHAT')
    );
    if (mimma && n >= 3) {
      const inner = parseWithPhraseGrammar(tokens.slice(1), cache);
      for (const ip of inner.parses.filter((x) => x.valid)) {
        wrap(ip, `مما/فيما clause (${mimma.surface} + clause)`, 0.6, [ip.tree], ip.subject, ip.object);
      }
    }

    // 8b. Fronted PP + clause (باعتراف الحكومة هروب مليار دولار من مصر).
    for (let split = 1; split < n - 1; split++) {
      const frontPPs = ppChart.get(spanKey(0, split)) ?? [];
      if (frontPPs.length === 0) continue;
      const inner = parseWithPhraseGrammar(tokens.slice(split), cache);
      for (const pp of frontPPs) {
        for (const ip of inner.parses.filter((x) => x.valid)) {
          wrap(ip, `Fronted PP + clause (${pp.surface} + clause)`, 0.8 + pp.cost, [pp, ip.tree], ip.subject, ip.object);
        }
      }
    }

    // 8c. Topic/dateline NP + clause (سوريا تعديل وزاري واسع يشمل حقائب,
    // القاهرة ضرب الفساد يبدأ بمحاكمة...). The topic NP is definite or
    // place/proper; the following clause has its own subject, so no
    // agreement is required between topic and clause.
    for (let split = 1; split < n - 1 && split <= 2; split++) {
      const topics = (npChart.get(spanKey(0, split)) ?? []).filter(
        (np) =>
          np.case === 'Nom' &&
          (np.definite ||
            np.head.role === 'location' ||
            np.head.role === 'proper_noun' ||
            np.head.pattern === 'DIPTOTE' ||
            np.head.pattern === 'LOCATION_NOUN')
      );
      if (topics.length === 0) continue;
      const inner = parseWithPhraseGrammar(tokens.slice(split), cache);
      for (const topic of topics) {
        for (const ip of inner.parses.filter((x) => x.valid)) {
          // Inner must be a verbal/kana/inna clause with its own
          // subject, not a phrase or PP fragment (لإيران لإيران).
          if (
            ip.kind !== 'VERBAL_VSO' &&
            ip.kind !== 'VERBAL_VOS' &&
            ip.kind !== 'VERBAL_INTRANS' &&
            ip.kind !== 'VERBAL_CLITIC_OBJ' &&
            ip.kind !== 'KANA' &&
            ip.kind !== 'INNA'
          )
            continue;
          wrap(ip, `Topic/dateline headline (${topic.surface} + clause)`, 1.2 + topic.cost, [topic, ip.tree], topic.head, ip.object);
        }
      }
    }

    // 8d. Dateline place NP + date NP (ماكاو أول مايو, نيو دلهى مايو) and
    // complex NP + complex NP headline topic-predicate (مليارات دولار
    // إجمالي أذون الخزانة المصرية). Simple NP + simple NP is NOT licensed
    // here (موسى عيسى stays a tie, الطالب إنسانا stays HALT).
    for (let split = 1; split < n; split++) {
      const leftNPs = (npChart.get(spanKey(0, split)) ?? []).filter((np) => np.case === 'Nom');
      const rightNPs = (npChart.get(spanKey(split, n)) ?? []).filter((np) => np.case === 'Nom');
      for (const left of leftNPs) {
        for (const right of rightNPs) {
          const dateline =
            isMonthHeaded(right) &&
            (left.definite ||
              left.kind === 'NP_NAT' ||
              left.kind === 'NP_BADAL' ||
              left.head.role === 'location' ||
              left.head.role === 'proper_noun' ||
              left.head.pattern === 'DIPTOTE' ||
              left.head.pattern === 'LOCATION_NOUN');
          const complexPair =
            left.kind === 'NP_IDAFAH' &&
            (right.kind === 'NP_IDAFAH' || right.kind === 'NP_NAT');
          if (!dateline && !complexPair) continue;
          const synthOp = makeSyntheticCandidate(
            dateline ? 'DATELINE' : 'HEADLINE_TOPIC',
            dateline ? 'DATELINE' : 'HEADLINE_TOPIC',
            'NP_BADAL', 'N', left.gender, 'Nom', left.definite,
            dateline ? 'dateline' : 'headline_topic',
            dateline ? 'Dateline fragment (place + date)' : 'Headline topic-predicate (complex NP + complex NP)',
            left.number
          );
          parses.push({
            kind: 'PHRASE_NAT',
            polarity: 'POSITIVE',
            cost: 2.8 + left.cost + right.cost,
            valid: true,
            verb: synthOp,
            subject: left.head,
            object: right.head,
            violations: [],
            tree: {
              kind: 'NP_BADAL',
              surface: joinSurfaces(tokens, 0, n),
              startIdx: 0, endIdx: n,
              head: left.head,
              gender: left.gender, number: left.number, case: 'Nom',
              definite: left.definite, hasTanwin: false,
              ruleLabel: dateline
                ? `Dateline fragment (${left.surface} + ${right.surface})`
                : `Headline topic-predicate (${left.surface} + ${right.surface})`,
              cost: 2.8,
              children: [left, right],
            },
          });
        }
      }
    }

    // 8e. NP + إذا conditional fragment (مرشحو الإخوان إذا لم يعتقلوا):
    // topic NP + إذا + (negation +) verb agreeing with the topic.
    for (let split = 1; split < n - 1; split++) {
      const ifCand = tokens[split].candidates.find((c) => c.pos === 'OP' && c.root === 'IF');
      if (!ifCand) continue;
      const topics = (npChart.get(spanKey(0, split)) ?? []).filter((np) => np.case === 'Nom');
      const negTok =
        split + 1 < n - 1 && tokens[split + 1].candidates.some((c) => c.pos === 'NEG')
          ? tokens[split + 1]
          : null;
      const verbIdx = negTok ? split + 2 : split + 1;
      if (verbIdx !== n - 1) continue;
      const verbs = tokens[verbIdx].candidates.filter((c) => c.pos === 'V');
      for (const topic of topics) {
        for (const verb of verbs) {
          const violations = checkVerbSubjectAgreement(verb, topic, negTok?.surface, true);
          if (violations.length > 0) continue;
          const emptyObj = makeSyntheticCandidate(
            '∅', 'INTRANS', 'INTRANS', 'N', topic.gender, 'None', false,
            'intransitive_none', 'Conditional fragment (no object)'
          );
          parses.push({
            kind: 'VERBAL_INTRANS',
            polarity: negTok ? 'NEGATIVE' : 'POSITIVE',
            cost: 2.8 + topic.cost,
            valid: true,
            verb,
            subject: topic.head,
            object: emptyObj,
            violations: [],
            tree: {
              kind: 'CLAUSE_VERBAL',
              surface: joinSurfaces(tokens, 0, n),
              startIdx: 0, endIdx: n,
              head: verb,
              gender: verb.gender, number: topic.number, case: 'None',
              definite: topic.definite, hasTanwin: false,
              ruleLabel: `Conditional fragment (${topic.surface} + إذا + ${verb.surface})`,
              cost: 2.8,
              children: [topic],
            },
          });
        }
      }
    }

    // 8e2. Clause + أنّ complement (الحكومة تعلن أن الأسعار ارتفعت),
    // incl. prep-governed أنّ (أشار الوزير إلى أنّ...، أكد على أنّ):
    // prep + أنّ-clause is a governed complement, inner clause must
    // parse validly without the prep.
    for (let split = 2; split < n - 1; split++) {
      if (!tokens[split].candidates.some((c) => c.pos === 'OP' && c.operatorFamily === 'INNA')) continue;
      const prepBefore = split >= 3 && tokens[split - 1].candidates.some((c) => c.pos === 'P');
      const inner = parseWithPhraseGrammar(tokens.slice(0, prepBefore ? split - 1 : split), cache);
      const comp = parseWithPhraseGrammar(tokens.slice(split), cache);
      for (const ip of inner.parses.filter((x) => x.valid)) {
        for (const cp of comp.parses.filter((x) => x.valid && x.kind === 'INNA')) {
          wrap(ip, `Clause + anna complement`, 0.8 + cp.cost, [ip.tree, cp.tree], ip.subject, cp.subject);
        }
      }
    }

    // 8f. Clause + PP adjunct tail / time-Acc adjunct tail (وكان مقرراً
    // صرفها في سبتمبر الماضي; ثم ارتفعت إلى مليون دولار عامَ). A tail PP
    // identical to a PP already ending the inner clause is repetition,
    // not adjunct stacking, and stays unlicensed.
    const TIME_NOUNS = TIME_NOUNS_SET;
    for (let split = 2; split < n; split++) {
      const tailSeqs = ppSequences(split, n);
      const timeNPs = (npChart.get(spanKey(split, n)) ?? []).filter(
        (np) => np.case === 'Acc' && TIME_NOUNS.has(bareOfSurface(np.head.surface))
      );
      if (tailSeqs.length === 0 && timeNPs.length === 0) continue;
      const inner = parseWithPhraseGrammar(tokens.slice(0, split), cache);
      const innerBare = bare(joinSurfaces(tokens, 0, split));
      for (const ip of inner.parses.filter((x) => x.valid)) {
        for (const seq of tailSeqs) {
          const tailBare = bare(seq.map((pp) => pp.surface).join(' '));
          if (innerBare.endsWith(tailBare)) continue;
          wrap(
            ip,
            `Clause + PP adjunct (${seq.map((pp) => pp.surface).join(' + ')})`,
            0.8 + seq.reduce((a, pp) => a + pp.cost, 0),
            [ip.tree, ...seq],
            ip.subject, ip.object
          );
        }
        for (const tnp of timeNPs) {
          wrap(ip, `Clause + time adjunct (${tnp.surface})`, 0.8 + tnp.cost, [ip.tree, tnp], ip.subject, ip.object);
        }
      }
    }
  }

  // A bare construct head (خمسةُ، أبو، بنُ) as a direct clause argument
  // is an incomplete idafa, not a subject/object/predicate — invalid,
  // however cheap. Completed idafa NPs nest it below NP_IDAFAH.
  for (const p of parses) {
    if (!p.valid) continue;
    const bareArg = (p.tree.children ?? []).some(
      (ch) =>
        ch.kind === 'NP_SIMPLE' &&
        (ch.head.role === 'number_construct' || ch.head.role === 'kinship_construct')
    );
    if (bareArg) {
      p.valid = false;
      p.cost = Infinity;
      p.violations = [...p.violations, 'Bare construct head without muḍāf ilayh as clause argument.'];
    }
  }

  return { parses, diagnostics };
}
