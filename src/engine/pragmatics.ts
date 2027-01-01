/**
 * ============================================================================
 * PHASE 5: DISCOURSE COREFERENCE & PRAGMATICS LAYER
 *          (المقام والقصد / مقتضى الحال · الفصل والوصل · التقديم والتأخير)
 * ============================================================================
 *
 * Pure deterministic, zero-LLM, browser + Node compatible discourse engine:
 *   1. Entity & Salience Register:
 *      Tracks active discourse entities across sentences and turns with gender,
 *      animacy, grammatical role, recency, and mention count.
 *   2. Deterministic Coreference Resolution:
 *      - Attached pronouns on connectors (`لكنه`, `لكنها`, `لكنهما`, `فإنه`) &
 *        verbs (`فتحه`, `كسرها`, `أغلقه`)
 *      - Independent pronouns (`هو`, `هي`, `هما`)
 *      - Null-subject / pro-drop derived verbs (`استعان بعلي` -> `استعان زيد بعلي`)
 *      - Dual past verbs (`دخلا الغرفة` -> `دخل زيد الغرفة` + `دخل علي الغرفة`)
 *      - Strict AMBIGUOUS_TIE halt whenever two entities tie on gender + number
 *        + animacy + salience with no selectional tiebreaker.
 *   3. Direct Speech & Narrative Clause Splitting:
 *      - Extracts reported claims (`قال زيد: «الباب ما زال مغلقًا»`) while
 *        preserving exact speaker attribution and raw clause for contradiction pairs.
 *      - Splits comma/connector-linked narrative clauses cleanly (`، لكنه ...`,
 *        `، ففتح ...`, `، ثم ...`, `ودخلا ...`, `ومن ...`).
 *   4. Communicative Intent Classification (المقام والقصد):
 *      - FACT_CHECK | AGENT_QUERY | STATE_SUMMARY | CHALLENGE_CONTRADICTION
 *        | DISAMBIGUATE | CONFIRM_HYPOTHESIS | ASSERT_NARRATIVE
 *   5. Theme/Rheme Focus & al-Faṣl wal-Waṣl Arabic Linearization:
 *      - Foregrounds the queried element (التقديم والتأخير), applies natural
 *        conjunction/separation (الفصل والوصل), and omits verbose morphological
 *        boilerplate when the user asks a direct question.
 */

import { stripDiacritics } from './unzipper';
import {
  decomposeArabicVerb,
  inferArabicEntityGender,
  synthesizeMorphWord,
} from './morphologicalAlgebra';
import {
  isSituationQuery,
  isSituationStatement,
  lookupStateAdjective,
  normalizeEntityKey,
  parseSituationQuery,
  parseSituationStatement,
  SituationQueryResult,
  SituationWorldState,
} from './situationEngine';
import { getRootDimension } from './rootDimensions';
import {
  inferCanonicalEntityProfile,
  inflectArabicAdjectiveForGender,
  lookupBilingualVerbByEnglish,
  toArabicEntitySurface,
  toEnglishEntitySurface,
} from './canonicalEntity';

// ============================================================================
// 1. ENTITY & SALIENCE REGISTER
// ============================================================================

export type EntityAnimacy = 'animate' | 'inanimate';
export type DiscourseRole = 'subject' | 'object' | 'location' | 'mentioned';

export interface EntitySalienceEntry {
  key: string;
  display: string;
  gender: 'M' | 'F';
  animacy: EntityAnimacy;
  role: DiscourseRole;
  lastMentionStep: number;
  mentionCount: number;
}

export interface EntitySalienceRegister {
  step: number;
  entities: EntitySalienceEntry[];
}

export function createEmptySalienceRegister(): EntitySalienceRegister {
  return { step: 0, entities: [] };
}

export function cloneSalienceRegister(reg: EntitySalienceRegister): EntitySalienceRegister {
  return {
    step: reg.step,
    entities: reg.entities.map((e) => ({ ...e })),
  };
}

const KNOWN_INANIMATE_KEYS = new Set<string>([
  'باب', 'زجاج', 'غرفة', 'غرفه', 'نافذة', 'نافذه', 'شباك', 'مفتاح',
  'كتاب', 'درس', 'خبر', 'رسالة', 'رساله', 'لوحة', 'لوحه', 'جهاز',
  'مطبخ', 'حمام', 'صالة', 'صاله', 'حديقة', 'حديقه', 'بستان', 'بيت',
  'منزل', 'مدرسة', 'مدرسه', 'مسجد', 'سوق', 'مدينة', 'مدينه', 'مكتب',
  'قلم', 'دفتر', 'ورقة', 'ورقه', 'طعام', 'ماء', 'تفاحة', 'تفاحه',
  'قميص', 'ثوب', 'كرسي', 'طاولة', 'طاوله', 'سيارة', 'سياره', 'كرة', 'كره',
  'نار', 'مصباح', 'شمعة', 'شمعه', 'حبل', 'كوب', 'كأس', 'كاس', 'صحن',
  'حقيبة', 'حقيبه', 'صندوق', 'مال', 'نقود', 'قصر', 'شارع', 'طريق',
]);

const KNOWN_ANIMATE_FEMALE_KEYS = new Set<string>([
  'سلمى', 'سلمي', 'فاطمة', 'فاطمه', 'ليلى', 'ليلي', 'هند', 'زينب',
  'مريم', 'نورة', 'نوره', 'عائشة', 'عائشه', 'سارة', 'ساره', 'أمينة', 'امينه',
  'طالبة', 'طالبه', 'معلمة', 'معلمه', 'بنت', 'فتاة', 'امرأة', 'امراه', 'أم', 'ام',
]);

const KNOWN_ANIMATE_MALE_KEYS = new Set<string>([
  'زيد', 'علي', 'موسى', 'موسي', 'عيسى', 'عيسي', 'خالد', 'عمر', 'طارق',
  'عمرو', 'سالم', 'أحمد', 'احمد', 'محمد', 'سعيد', 'حسن', 'حسين', 'يوسف',
  'طالب', 'معلم', 'أستاذ', 'استاذ', 'رجل', 'ولد', 'طفل', 'عامل', 'طبيب',
  'قاضي', 'كاتب', 'عالم', 'شخص', 'الفاعل', 'فاعل', 'أب', 'اب', 'أخ', 'اخ',
]);

export function inferEntityProfile(
  surface: string,
  hintAnimacy?: EntityAnimacy
): { gender: 'M' | 'F'; animacy: EntityAnimacy } {
  const key = normalizeEntityKey(surface);
  const canonical = inferCanonicalEntityProfile(surface, hintAnimacy);

  if (KNOWN_INANIMATE_KEYS.has(key)) {
    return { gender: canonical.gender, animacy: 'inanimate' };
  }
  if (KNOWN_ANIMATE_FEMALE_KEYS.has(key)) {
    return { gender: 'F', animacy: 'animate' };
  }
  if (KNOWN_ANIMATE_MALE_KEYS.has(key)) {
    return { gender: 'M', animacy: 'animate' };
  }
  return canonical;
}

export interface MentionRegistrationItem {
  surface: string;
  role: DiscourseRole;
  animacyHint?: EntityAnimacy;
}

export function registerDiscourseMentions(
  register: EntitySalienceRegister,
  mentions: MentionRegistrationItem[]
): EntitySalienceRegister {
  if (mentions.length === 0) return register;
  const next = cloneSalienceRegister(register);
  next.step += 1;
  const currentStep = next.step;

  for (const m of mentions) {
    const clean = m.surface.trim().replace(/[.,،؛؟?!«»"']+$/g, '').trim();
    if (!clean || clean.length < 2) continue;
    const key = normalizeEntityKey(clean);
    if (!key) continue;
    const prof = inferEntityProfile(clean, m.animacyHint);
    const existing = next.entities.find((e) => e.key === key);
    if (existing) {
      existing.lastMentionStep = currentStep;
      existing.mentionCount += 1;
      // Preserve higher grammatical prominence within the same step
      if (m.role === 'subject' || existing.role !== 'subject') {
        existing.role = m.role;
      }
      if (m.animacyHint === 'animate' && !KNOWN_INANIMATE_KEYS.has(key)) {
        existing.animacy = 'animate';
      }
      if (clean.length >= existing.display.length) {
        existing.display = clean;
      }
    } else {
      next.entities.push({
        key,
        display: clean,
        gender: prof.gender,
        animacy: prof.animacy,
        role: m.role,
        lastMentionStep: currentStep,
        mentionCount: 1,
      });
    }
  }
  return next;
}

/**
 * Extracts mentions from a parsed situation statement or clause and registers them
 * in the Entity & Salience Register (upgrading active verb subjects to `animate`
 * unless the verb is medio-passive Form V/VII).
 */
export function updateSalienceFromClause(
  register: EntitySalienceRegister,
  clause: string
): EntitySalienceRegister {
  // Check coordinated subject clauses FIRST (e.g. "جاء زيد وعلي" / "دخل زيد وعلي الغرفة")
  // so both subjects share the exact same salience step & role rather than falling into 1-subject frames.
  const bare = stripDiacritics(clause.trim()).replace(/[.۔؛;!؟?]+$/, '').trim();
  const coordSubj = bare.match(
    /^(?:جاء|جاءت|حضر|حضرت|دخل|دخلت|خرج|خرجت|ذهب|ذهبت|تحدث|تحدثت|رأى|رأت|التقى|التقت)\s+([^\s]+)\s+و([^\s]+)(?:\s+([^\s]+))?$/
  );
  if (coordSubj) {
    const items: MentionRegistrationItem[] = [
      { surface: coordSubj[1], role: 'subject', animacyHint: 'animate' },
      { surface: coordSubj[2], role: 'subject', animacyHint: 'animate' },
    ];
    if (coordSubj[3]) {
      items.push({ surface: coordSubj[3], role: 'location', animacyHint: 'inanimate' });
    }
    return registerDiscourseMentions(register, items);
  }

  const coordSubjEn = bare.match(
    /^([A-Za-z][A-Za-z0-9'-]{0,20})\s+and\s+([A-Za-z][A-Za-z0-9'-]{0,20})\s+(?:entered|left|went\s+to|went\s+into|arrived\s+at)\s+(?:the\s+)?([A-Za-z][A-Za-z0-9 _'-]{1,25})$/i
  );
  if (coordSubjEn) {
    return registerDiscourseMentions(register, [
      { surface: coordSubjEn[1], role: 'subject', animacyHint: 'animate' },
      { surface: coordSubjEn[2], role: 'subject', animacyHint: 'animate' },
      { surface: coordSubjEn[3], role: 'location', animacyHint: 'inanimate' },
    ]);
  }

  const parsed = parseSituationStatement(clause);
  if (parsed) {
    const items: MentionRegistrationItem[] = [];
    if (parsed.kind === 'FRAME_EVENT') {
      const isMedioPassive =
        parsed.verbClass === 'morph_action' &&
        (parsed.morphForm === 'V' || parsed.morphForm === 'VII');
      if (parsed.agent) {
        items.push({
          surface: parsed.agent,
          role: 'subject',
          animacyHint: isMedioPassive ? 'inanimate' : 'animate',
        });
      }
      if (parsed.patient) {
        const isAnimateTarget =
          parsed.verbClass === 'morph_action' &&
          parsed.morphForm === 'X' &&
          parsed.morphRoot === 'ع-و-ن';
        items.push({
          surface: parsed.patient,
          role: 'object',
          animacyHint: isAnimateTarget ? 'animate' : undefined,
        });
      }
      if (parsed.recipient) {
        items.push({ surface: parsed.recipient, role: 'object', animacyHint: 'animate' });
      }
      if (parsed.companion) {
        items.push({ surface: parsed.companion, role: 'object', animacyHint: 'animate' });
      }
      if (parsed.place) {
        items.push({ surface: parsed.place, role: 'location', animacyHint: 'inanimate' });
      }
    } else if (parsed.kind === 'STATE_ASSIGN') {
      items.push({ surface: parsed.entity, role: 'subject' });
    } else if (parsed.kind === 'COMPARATIVE') {
      items.push({ surface: parsed.subject, role: 'subject' });
      items.push({ surface: parsed.object, role: 'object' });
    } else if (parsed.kind === 'INVENTORY_INIT') {
      items.push({ surface: parsed.owner, role: 'subject', animacyHint: 'animate' });
    } else if (parsed.kind === 'INVENTORY_DELTA') {
      items.push({ surface: parsed.actor, role: 'subject', animacyHint: 'animate' });
      if (parsed.recipient) {
        items.push({ surface: parsed.recipient, role: 'object', animacyHint: 'animate' });
      }
    }
    if (items.length > 0) {
      return registerDiscourseMentions(register, items);
    }
  }

  const parsedQ = parseSituationQuery(clause);
  if (parsedQ) {
    const qItems: MentionRegistrationItem[] = [];
    if ('entity' in parsedQ && parsedQ.entity) {
      qItems.push({ surface: parsedQ.entity, role: 'subject' });
    }
    if ('agent' in parsedQ && parsedQ.agent) {
      qItems.push({ surface: parsedQ.agent, role: 'subject', animacyHint: 'animate' });
    }
    if ('owner' in parsedQ && parsedQ.owner) {
      qItems.push({ surface: parsedQ.owner, role: 'subject', animacyHint: 'animate' });
    }
    if ('patient' in parsedQ && parsedQ.patient) {
      qItems.push({ surface: parsedQ.patient, role: 'object' });
    }
    if ('object' in parsedQ && parsedQ.object) {
      qItems.push({ surface: parsedQ.object, role: 'object' });
    }
    if ('topic' in parsedQ && parsedQ.topic) {
      qItems.push({ surface: parsedQ.topic, role: 'object' });
    }
    if ('targetEntity' in parsedQ && parsedQ.targetEntity) {
      qItems.push({ surface: parsedQ.targetEntity, role: 'object' });
    }
    if ('place' in parsedQ && parsedQ.place) {
      qItems.push({ surface: parsedQ.place, role: 'location', animacyHint: 'inanimate' });
    }
    if (qItems.length > 0) {
      return registerDiscourseMentions(register, qItems);
    }
  }

  return register;
}

// ============================================================================
// 2. DETERMINISTIC PRONOUN & DUAL COREFERENCE RESOLVER (WITH AMBIGUOUS_TIE)
// ============================================================================

export type CoreferenceLookupResult =
  | { status: 'RESOLVED'; entities: EntitySalienceEntry[]; proofNote: string }
  | { status: 'AMBIGUOUS_TIE'; tiedEntities: EntitySalienceEntry[]; reason: string }
  | { status: 'UNRESOLVED'; reason: string };

export interface PronounResolutionSpec {
  gender: 'M' | 'F' | 'ANY';
  number: 'singular' | 'dual';
  preferredAnimacy?: EntityAnimacy;
  excludeKeys?: string[];
  /** Optional target entity from an immediately preceding Form X seek or verb frame */
  preferTargetKey?: string;
  /** Optional state dimension (e.g. 'openness', 'cleanliness') preferring entities holding that state */
  preferDimension?: string;
  /** Live world state used with `preferDimension` for selectional narrowing */
  situationState?: SituationWorldState;
}

function preferredAnimacyForStateDimension(dimension: string): EntityAnimacy | undefined {
  if (
    [
      'openness',
      'intact',
      'cleanliness',
      'fullness',
      'burned',
      'lit',
      'temperature',
      'dryness',
      'moisture',
    ].includes(dimension)
  ) {
    return 'inanimate';
  }
  if (['alive', 'awake', 'health', 'posture', 'happiness', 'knowledge', 'praise'].includes(dimension)) {
    return 'animate';
  }
  return undefined;
}

function rolePriority(role: DiscourseRole): number {
  switch (role) {
    case 'subject':
      return 3;
    case 'object':
      return 2;
    case 'location':
      return 1;
    default:
      return 0;
  }
}

/**
 * Resolves a singular or dual pronoun deterministically against the active
 * Entity & Salience Register by gender, number, animacy/selectional fit, and
 * recency. Strictly halts with `AMBIGUOUS_TIE` when two candidates tie on
 * gender + number + salience + selectional fit.
 */
export function resolvePronounCoreference(
  register: EntitySalienceRegister,
  spec: PronounResolutionSpec
): CoreferenceLookupResult {
  const excluded = new Set((spec.excludeKeys ?? []).map((k) => normalizeEntityKey(k)));
  const pool = register.entities.filter((e) => !excluded.has(e.key));

  if (spec.number === 'singular') {
    const genderMatches =
      spec.gender === 'ANY' ? pool : pool.filter((e) => e.gender === spec.gender);

    if (genderMatches.length === 0) {
      return {
        status: 'UNRESOLVED',
        reason: `No active discourse entity matches (${spec.gender}, singular).`,
      };
    }

    // 1. Direct selectional target match (e.g. `استفتح زيد الباب، لكنه لم ينفتح` -> `الباب`)
    if (spec.preferTargetKey) {
      const targetKey = normalizeEntityKey(spec.preferTargetKey);
      const exactTarget = genderMatches.find((e) => e.key === targetKey);
      if (exactTarget) {
        return {
          status: 'RESOLVED',
          entities: [exactTarget],
          proofNote: `Coreference resolved to "${exactTarget.display}" (${exactTarget.gender}, ${exactTarget.animacy}) via immediate predicate-target binding.`,
        };
      }
    }

    // 2. Selectional dimension narrowing (e.g. `مفتوحًا` prefers entities carrying an `openness` state)
    let candidates = genderMatches;
    if (spec.preferDimension && spec.situationState?.states) {
      const dimMatches = candidates.filter((e) =>
        Boolean(spec.situationState?.states?.[e.key]?.[spec.preferDimension!])
      );
      if (dimMatches.length > 0) {
        candidates = dimMatches;
      }
    }

    // 3. Selectional animacy filter (only narrow if at least one remaining candidate satisfies it)
    if (spec.preferredAnimacy) {
      const animFiltered = candidates.filter((e) => e.animacy === spec.preferredAnimacy);
      if (animFiltered.length > 0) {
        candidates = animFiltered;
      }
    }

    // 3. Rank by recency (`lastMentionStep DESC`), then grammatical role (`subject > object > location`)
    const ranked = [...candidates].sort((a, b) => {
      if (b.lastMentionStep !== a.lastMentionStep) return b.lastMentionStep - a.lastMentionStep;
      const rDiff = rolePriority(b.role) - rolePriority(a.role);
      if (rDiff !== 0) return rDiff;
      return b.mentionCount - a.mentionCount;
    });

    if (ranked.length >= 2) {
      const top = ranked[0];
      const runnerUp = ranked[1];
      // Strict AMBIGUOUS_TIE when two entities of the same gender & animacy share the exact same
      // recency step AND grammatical prominence (e.g. `جاء زيد وعلي. لكنه غادر` / `دخلت سلمى وفاطمة. هي سعيدة`).
      if (
        top.lastMentionStep === runnerUp.lastMentionStep &&
        rolePriority(top.role) === rolePriority(runnerUp.role) &&
        top.animacy === runnerUp.animacy
      ) {
        return {
          status: 'AMBIGUOUS_TIE',
          tiedEntities: [top, runnerUp],
          reason: `Ambiguous pronoun (${spec.gender}, singular): "${top.display}" and "${runnerUp.display}" tie on gender, animacy, role (${top.role}), and recency (step #${top.lastMentionStep}).`,
        };
      }
    }

    const best = ranked[0];
    return {
      status: 'RESOLVED',
      entities: [best],
      proofNote: `Coreference resolved to "${best.display}" (${best.gender}, ${best.animacy}, step #${best.lastMentionStep}, role=${best.role}).`,
    };
  }

  // Dual resolution (`دخلا`, `خرجا`, `ذهبا`, `ـهما`, `هما`):
  // In Classical Arabic, masculine dual (`ا` / `هما`) covers (M+M) or mixed (M+F),
  // whereas feminine dual (`تا`) requires (F+F).
  let candidates =
    spec.gender === 'F' ? pool.filter((e) => e.gender === 'F') : [...pool];
  if (spec.preferredAnimacy) {
    const animFiltered = candidates.filter((e) => e.animacy === spec.preferredAnimacy);
    if (animFiltered.length >= 2) {
      candidates = animFiltered;
    }
  }
  if (candidates.length < 2) {
    return {
      status: 'UNRESOLVED',
      reason: `Dual coreference requires 2 matching entities (${spec.gender}, dual), found ${candidates.length}.`,
    };
  }

  const ranked = [...candidates].sort((a, b) => {
    if (b.lastMentionStep !== a.lastMentionStep) return b.lastMentionStep - a.lastMentionStep;
    const rDiff = rolePriority(b.role) - rolePriority(a.role);
    if (rDiff !== 0) return rDiff;
    return b.mentionCount - a.mentionCount;
  });

  // Check if there is a 3-way tie at the boundary of the top 2 slots
  if (
    ranked.length >= 3 &&
    ranked[1].lastMentionStep === ranked[2].lastMentionStep &&
    rolePriority(ranked[1].role) === rolePriority(ranked[2].role) &&
    ranked[1].animacy === ranked[2].animacy
  ) {
    return {
      status: 'AMBIGUOUS_TIE',
      tiedEntities: ranked.slice(0, 3),
      reason: `Ambiguous dual pronoun: 3 entities (${ranked.slice(0, 3).map((e) => e.display).join(', ')}) compete for the dual slots.`,
    };
  }

  const pair = [ranked[0], ranked[1]];
  return {
    status: 'RESOLVED',
    entities: pair,
    proofNote: `Dual coreference resolved to [${pair[0].display}, ${pair[1].display}] (${spec.preferredAnimacy ?? 'any'}).`,
  };
}

// ============================================================================
// 3. NARRATIVE CLAUSE SPLITTING, DIRECT SPEECH & COREFERENCE REWRITER
// ============================================================================

export interface DirectSpeechExtraction {
  speaker: string;
  quotedClause: string;
  rawClause: string;
}

/**
 * Extracts direct speech attribution such as:
 *   `قال زيد: «الباب ما زال مغلقًا»`
 *   `قالت سلمى: "الغرفة نظيفة"`
 */
export function extractDirectSpeechClaim(clause: string): DirectSpeechExtraction | null {
  const trimmed = clause.trim();
  const m = trimmed.match(
    /^(?:و|ف)?(?:قال|قالت|أجاب|أجابت|صرّح|صرح|ادّعى|ادعى|زعم|زعمت|ذكر|ذكرت)\s+([^\s:«"']+?)\s*:?\s*[«"“']([^»"”']+)[»"”']\.?$/
  );
  if (!m) return null;
  const speaker = m[1].trim();
  const quotedClause = m[2].trim();
  if (!speaker || !quotedClause) return null;
  return { speaker, quotedClause, rawClause: trimmed };
}

/**
 * Splits a multi-clause Arabic narrative into ordered atomic clauses while
 * keeping quoted speech `«...»` intact, splitting on `.`, `؛`, `\n`, `?`, `؟`,
 * AND Arabic comma `،` / inline discourse connectors (`لكنه`, `ففتح`, `ودخلا`, `ثم`, `ومن`, `وهل`).
 */
export function splitNarrativeParagraph(input: string): string[] {
  const trimmed = input.trim();
  if (!trimmed || trimmed.startsWith('/')) {
    return trimmed ? [trimmed] : [];
  }

  const primaryClauses: string[] = [];
  let buf = '';
  let quoteDepth = 0;

  const flush = () => {
    const clean = buf.trim().replace(/^[.۔؛;،,]+|[.۔؛;،,]+$/g, '').trim();
    if (clean) primaryClauses.push(clean);
    buf = '';
  };

  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if (ch === '«' || ch === '“') {
      quoteDepth++;
      buf += ch;
      continue;
    }
    if (ch === '»' || ch === '”') {
      quoteDepth = Math.max(0, quoteDepth - 1);
      buf += ch;
      continue;
    }
    if (quoteDepth === 0) {
      if (ch === '\n' || ch === '\r' || ch === '۔' || ch === '؛' || ch === ';') {
        flush();
        continue;
      }
      if (ch === '،') {
        // Split on Arabic comma when the right side begins a clause connector or new verb/query
        const rest = trimmed.slice(i + 1).trim();
        if (
          /^(?:لكن|لكنه|لكنها|لكنهما|ولكن|ثم|ف|و|بل|إلا|الا|حيث|هل|من|أين|اين|ما\s)/.test(rest) ||
          isSituationStatement(rest.split(/[،.؟?]/)[0] ?? '')
        ) {
          flush();
          continue;
        }
      }
      if (ch === '.') {
        const prev = i > 0 ? trimmed[i - 1] : '';
        const next = i + 1 < trimmed.length ? trimmed[i + 1] : '';
        const isDecimal = /\d/.test(prev) && /\d/.test(next);
        const isUrlDot = /[A-Za-z0-9]/.test(prev) && /[A-Za-z0-9]/.test(next);
        if (isDecimal || isUrlDot) {
          buf += ch;
        } else {
          flush();
        }
        continue;
      }
      buf += ch;
      if (ch === '؟' || ch === '?') {
        const next = i + 1 < trimmed.length ? trimmed[i + 1] : '';
        if (!next || /\s/.test(next)) {
          flush();
        }
      }
    } else {
      buf += ch;
    }
  }
  flush();

  // Secondary split for inline coordinated narrative verbs/clauses (e.g. `ففتح علي الباب ودخلا الغرفة`, `انفتح الباب وانكسر الزجاج`)
  const expanded: string[] = [];
  for (const clause of primaryClauses) {
    if (extractDirectSpeechClaim(clause)) {
      expanded.push(clause);
      continue;
    }
    const subParts = splitInlineNarrativeConjunctions(clause);
    expanded.push(...subParts);
  }
  return expanded;
}

const KNOWN_DUAL_PAST_VERBS: Readonly<Record<string, { singularBase: string; gender: 'M' | 'F'; animacy: EntityAnimacy }>> = {
  'دخلا': { singularBase: 'دخل', gender: 'M', animacy: 'animate' },
  'دخلتا': { singularBase: 'دخلت', gender: 'F', animacy: 'animate' },
  'خرجا': { singularBase: 'خرج', gender: 'M', animacy: 'animate' },
  'خرجتا': { singularBase: 'خرجت', gender: 'F', animacy: 'animate' },
  'ذهبا': { singularBase: 'ذهب', gender: 'M', animacy: 'animate' },
  'ذهبتا': { singularBase: 'ذهبت', gender: 'F', animacy: 'animate' },
  'غادرا': { singularBase: 'غادر', gender: 'M', animacy: 'animate' },
  'غادرتا': { singularBase: 'غادرت', gender: 'F', animacy: 'animate' },
  'فتحا': { singularBase: 'فتح', gender: 'M', animacy: 'animate' },
  'فتحتا': { singularBase: 'فتحت', gender: 'F', animacy: 'animate' },
  'أغلقا': { singularBase: 'أغلق', gender: 'M', animacy: 'animate' },
  'اغلقا': { singularBase: 'أغلق', gender: 'M', animacy: 'animate' },
  'كسرا': { singularBase: 'كسر', gender: 'M', animacy: 'animate' },
  'جلسا': { singularBase: 'جلس', gender: 'M', animacy: 'animate' },
  'وقفا': { singularBase: 'وقف', gender: 'M', animacy: 'animate' },
  'أكلا': { singularBase: 'أكل', gender: 'M', animacy: 'animate' },
  'اكلا': { singularBase: 'أكل', gender: 'M', animacy: 'animate' },
  'كتبا': { singularBase: 'كتب', gender: 'M', animacy: 'animate' },
  'علما': { singularBase: 'علم', gender: 'M', animacy: 'animate' },
  'تعلما': { singularBase: 'تعلّم', gender: 'M', animacy: 'animate' },
  'اقتربا': { singularBase: 'اقترب', gender: 'M', animacy: 'animate' },
};

function looksLikeDualOrPronounClause(part: string): boolean {
  const bare = stripDiacritics(part.trim()).replace(/^(?:ثم|لكن|ولكن|ف)\s+/, '').trim();
  const firstTok = bare.split(/\s+/)[0] ?? '';
  if (KNOWN_DUAL_PAST_VERBS[firstTok]) return true;
  if (/^(?:لكنه|لكنها|لكنهما|ولكنه|ولكنها|ولكنهما|انه|انها|هو|هي|هما)\b/.test(firstTok)) return true;
  // Also match pro-drop Form X like `استعان بعلي`
  const tokens = bare.split(/\s+/);
  if (tokens.length === 2 && /^(?:است|اِسْت)/.test(firstTok) && /^(?:ب|عن|في|من|الى|إلى)/.test(tokens[1])) {
    return true;
  }
  return false;
}

function canStripLeadingConjunctionPrefix(origClause: string, strippedClause: string): boolean {
  const bareOrig0 = stripDiacritics(origClause.trim().split(/\s+/)[0] ?? '');
  const bareStripped0 = stripDiacritics(strippedClause.trim().split(/\s+/)[0] ?? '');
  // Never strip into a <3-letter stem (prevents `فتح` -> `تح`, `وقف` -> `قف`),
  // nor strip from a clause whose original leading token is already a valid verb or statement/query.
  if (bareStripped0.length < 3) return false;
  if (
    decomposeArabicVerb(bareOrig0) ||
    isSituationStatement(origClause) ||
    isSituationQuery(origClause)
  ) {
    return false;
  }
  return true;
}

function stripLeadingConnectorForTest(part: string): string {
  const trimmed = part.trim();
  const bare = stripDiacritics(trimmed);
  if (/^(?:ثم)\s+/.test(bare)) {
    return trimmed.replace(/^ث[\u064B-\u0652]?م[\u064B-\u0652]?\s+/, '').trim();
  }
  // Strip single-letter sequential `ف` or coordinating `و` ONLY when safe and yielding a valid clause
  if (/^[فو]/.test(bare) && bare.length >= 4) {
    const candidate = trimmed.replace(/^[فو][\u064B-\u0652]?/, '').trim();
    if (
      canStripLeadingConjunctionPrefix(trimmed, candidate) &&
      (isSituationStatement(candidate) ||
        isSituationQuery(candidate) ||
        looksLikeDualOrPronounClause(candidate))
    ) {
      return candidate;
    }
  }
  return trimmed;
}

function splitInlineNarrativeConjunctions(clause: string): string[] {
  const trimmed = clause.trim();
  if (!trimmed) return [];
  // Split on ` و<verb/clause>` or ` ثم ` or ` ف<verb>` ONLY when every part is a valid atomic clause
  const rawParts = trimmed
    .split(/\s+(?=(?:و(?=\S)|ثم\s+|ف(?=(?:فتح|انفتح|انكسر|دخل|خرج|ذهب|غادر|أغلق|اغلق|كسر|تنظف|استعان|استفتح|استعلم|لم\s))))/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (rawParts.length < 2) return [trimmed];

  const allValid = rawParts.every((p, idx) => {
    const clean = stripLeadingConnectorForTest(p);
    if (idx < rawParts.length - 1) {
      return isSituationStatement(clean) || looksLikeDualOrPronounClause(clean);
    }
    return isSituationStatement(clean) || isSituationQuery(clean) || looksLikeDualOrPronounClause(clean);
  });
  return allValid ? rawParts : [trimmed];
}

export interface CoreferenceResolutionOutcome {
  status: 'RESOLVED' | 'AMBIGUOUS_TIE' | 'UNCHANGED';
  /** One or more atomic resolved Arabic clauses ready for situationEngine (2 clauses for dual verbs like `دخلا الغرفة`) */
  resolvedClauses: string[];
  /** Optional direct speech attribution metadata (speaker + raw quoted clause) */
  reportedSpeech?: DirectSpeechExtraction;
  /** Trace notes explaining every coreference resolution */
  corefNotes: string[];
  /** Populated ONLY on AMBIGUOUS_TIE */
  tiedEntities?: EntitySalienceEntry[];
  tieReason?: string;
  /** Candidate premises for bounded abduction if AMBIGUOUS_TIE */
  disambiguationPremises?: Array<{ premiseAr: string; premiseEn: string; entityDisplay: string }>;
  /** Tracks pronouns replaced in this clause so response rendering can mirror natural pronouns */
  replacedPronouns?: Array<{ original: string; replacement: string; role: 'subject' | 'object' }>;
}

/**
 * Finds the most recent target entity from a Form X desiderative goal matching a verb root
 * (e.g. after `استفتح زيد الباب`, `لم ينفتح` has root `ف-ت-ح`, binding directly to `الباب`!).
 */
function findRecentGoalTargetForRoot(
  root: string | undefined,
  situationState?: SituationWorldState
): string | undefined {
  if (!root || !situationState?.goals) return undefined;
  let bestStep = -1;
  let bestTarget: string | undefined;
  for (const agentGoals of Object.values(situationState.goals)) {
    for (const g of Object.values(agentGoals)) {
      if (g.root === root && g.targetEntityKey && g.step > bestStep) {
        bestStep = g.step;
        bestTarget = g.targetEntityKey;
      }
    }
  }
  return bestTarget;
}

/**
 * Resolves pronouns (`ـه`, `ـها`, `ـهما`, `هو`, `هي`, `هما`), null-subject Form X verbs
 * (`استعان بعلي`), dual verbs (`دخلا الغرفة`), and direct speech (`قال زيد: «...»`)
 * deterministically against the Entity & Salience Register.
 */
export function resolveNarrativeClauseCoreference(
  rawClause: string,
  register: EntitySalienceRegister,
  situationState?: SituationWorldState
): CoreferenceResolutionOutcome {
  const trimmed = rawClause.trim();
  if (!trimmed) {
    return { status: 'UNCHANGED', resolvedClauses: [], corefNotes: [] };
  }

  // 1. Direct speech attribution (`قال زيد: «الباب ما زال مغلقًا»`)
  const speech = extractDirectSpeechClaim(trimmed);
  if (speech) {
    const inner = resolveNarrativeClauseCoreference(speech.quotedClause, register, situationState);
    if (inner.status === 'AMBIGUOUS_TIE') return inner;
    return {
      status: 'RESOLVED',
      resolvedClauses: inner.resolvedClauses.length > 0 ? inner.resolvedClauses : [speech.quotedClause],
      reportedSpeech: speech,
      corefNotes: [
        `Direct speech extracted: speaker="${speech.speaker}", claim="«${speech.quotedClause}»".`,
        ...inner.corefNotes,
      ],
    };
  }

  // Strip leading discourse connectors (`ثم`, `و`, `ف`) safely
  let work = trimmed;
  let connectorNote: string | undefined;
  const bareWork = stripDiacritics(work);

  // 2. Contrastive connector with attached pronoun: `لكنه ...` / `لكنها ...` / `لكنهما ...` / `ولكنه ...`
  const mLakin = bareWork.match(/^(?:و)?(?:لكن|ان|فان)(ه|ها|هما)\s+(.+)$/);
  if (mLakin) {
    const pron = mLakin[1];
    const predOrig = work.replace(/^(?:و)?(?:ل[\u064B-\u0652]?ك[\u064B-\u0652]?ن[\u064B-\u0652]?|إ?أ?ا?ن[\u064B-\u0652]?|فإ?ا?ن[\u064B-\u0652]?)(?:هُ|هَ|هِ|ه|ها|هما)\s+/, '').trim();
    const predTokens = predOrig.split(/\s+/);
    const isNegatedVerb = ['لم', 'لا', 'ما'].includes(stripDiacritics(predTokens[0] ?? ''));
    const verbTok = isNegatedVerb ? predTokens[1] : predTokens[0];
    const decomp = verbTok ? decomposeArabicVerb(verbTok, { jussiveContext: isNegatedVerb }) : null;
    const isMedioPassive = Boolean(decomp && (decomp.form === 'V' || decomp.form === 'VII'));
    const rootDim = decomp ? getRootDimension(decomp.root) : undefined;
    const preferredAnimacy: EntityAnimacy | undefined =
      isMedioPassive || rootDim?.domain === 'physical' ? 'inanimate' : 'animate';
    const preferTargetKey = decomp ? findRecentGoalTargetForRoot(decomp.root, situationState) : undefined;

    const pronGender: 'M' | 'F' = pron === 'ها' ? 'F' : 'M';
    const pronNumber: 'singular' | 'dual' = pron === 'هما' ? 'dual' : 'singular';

    const lookup = resolvePronounCoreference(register, {
      gender: pronGender,
      number: pronNumber,
      preferredAnimacy,
      preferTargetKey,
    });

    const buildRewrittenClause = (entityDisp: string): string => {
      if (isNegatedVerb && verbTok && predTokens.length >= 2) {
        // VSO negated: `لم ينفتح الباب`
        const rest = predTokens.slice(2).join(' ');
        return `${predTokens[0]} ${verbTok} ${entityDisp}${rest ? ` ${rest}` : ''}`;
      }
      if (decomp && predTokens.length >= 1) {
        // VSO positive: `غادر زيد` / `فتح زيد الباب`
        const rest = predTokens.slice(1).join(' ');
        return `${predTokens[0]} ${entityDisp}${rest ? ` ${rest}` : ''}`;
      }
      // Nominal/state predicate: `الباب ما زال مغلقًا` / `الغرفة نظيفة`
      return `${entityDisp} ${predOrig}`;
    };

    if (lookup.status === 'AMBIGUOUS_TIE') {
      return {
        status: 'AMBIGUOUS_TIE',
        resolvedClauses: [trimmed],
        corefNotes: [lookup.reason],
        tiedEntities: lookup.tiedEntities,
        tieReason: lookup.reason,
        disambiguationPremises: lookup.tiedEntities.map((e) => ({
          premiseAr: buildRewrittenClause(e.display),
          premiseEn: `Resolve "${pron}" → ${e.display}: ${buildRewrittenClause(e.display)}`,
          entityDisplay: e.display,
        })),
      };
    }

    if (lookup.status === 'RESOLVED') {
      const clauses = lookup.entities.map((e) => buildRewrittenClause(e.display));
      return {
        status: 'RESOLVED',
        resolvedClauses: clauses,
        corefNotes: [
          `Attached pronoun «ـ${pron}» in «${trimmed}» → ${lookup.entities.map((e) => e.display).join(' + ')} (${lookup.proofNote})`,
        ],
      };
    }
  }

  // Strip leading `ثم ` or single-letter `و` / `ف` connector
  if (/^ثم\s+/.test(bareWork)) {
    work = work.replace(/^ث[\u064B-\u0652]?م[\u064B-\u0652]?\s+/, '').trim();
    connectorNote = 'Temporal connector «ثم» sequenced clause.';
  } else if (/^[فو]/.test(bareWork) && bareWork.length >= 4) {
    const stripped = work.replace(/^[فو][\u064B-\u0652]?/, '').trim();
    const bareStripped = stripDiacritics(stripped);
    const firstStripped = bareStripped.split(/\s+/)[0] ?? '';
    if (
      canStripLeadingConjunctionPrefix(work, stripped) &&
      (isSituationStatement(stripped) ||
        isSituationQuery(stripped) ||
        Boolean(KNOWN_DUAL_PAST_VERBS[firstStripped]) ||
        /^(?:هو|هي|هما)\s+/.test(bareStripped) ||
        /^هل\s+(?:ما\s*زال|ما\s*زالت|لا\s*يزال|لا\s*تزال|ما\s*يزال|ما\s*تزال|لايزال|لاتزال)\s+/.test(bareStripped))
    ) {
      work = stripped;
      connectorNote = `Connector «${bareWork[0]}» stripped before atomic clause.`;
    }
  }

  const workBare = stripDiacritics(work);
  const workTokens = work.split(/\s+/).filter(Boolean);
  const workBareTokens = workBare.split(/\s+/).filter(Boolean);

  // 2B. Null-subject temporal persistence question (`هل ما زال مفتوحًا؟`, `هل ما زالت نظيفة؟`, `هل لا يزال في الغرفة؟`)
  if (workBareTokens[0] === 'هل' && workTokens.length >= 3) {
    const lastTok = workTokens[workTokens.length - 1] ?? '';
    const qPunct = /[؟?]$/.test(lastTok) ? lastTok.slice(-1) : '';
    const cleanedOrigToks = workTokens.map((t) => t.replace(/[؟?!.,،]+$/g, ''));
    const cleanedBareToks = workBareTokens.map((t) => t.replace(/[؟?!.,،]+$/g, ''));
    const hasTrailingNow =
      cleanedBareToks.length >= 4 &&
      (cleanedBareToks[cleanedBareToks.length - 1] === 'الان' ||
        cleanedBareToks[cleanedBareToks.length - 1] === 'الآن');
    const coreEndIdx = hasTrailingNow ? cleanedOrigToks.length - 1 : cleanedOrigToks.length;

    let markerTokenCount = 0;
    let markerOrig = '';
    let markerBare = '';
    const twoWord = `${cleanedBareToks[1] ?? ''} ${cleanedBareToks[2] ?? ''}`.trim();
    if (
      coreEndIdx >= 4 &&
      ['ما زال', 'ما زالت', 'لا يزال', 'لا تزال', 'ما يزال', 'ما تزال'].includes(twoWord)
    ) {
      markerTokenCount = 2;
      markerOrig = `${cleanedOrigToks[1]} ${cleanedOrigToks[2]}`;
      markerBare = twoWord;
    } else if (
      coreEndIdx >= 3 &&
      ['مازال', 'مازالت', 'لايزال', 'لاتزال'].includes(cleanedBareToks[1] ?? '')
    ) {
      markerTokenCount = 1;
      markerOrig = cleanedOrigToks[1];
      markerBare = cleanedBareToks[1];
    }

    if (markerTokenCount > 0) {
      const restOrig = cleanedOrigToks.slice(1 + markerTokenCount, coreEndIdx);
      const restBare = cleanedBareToks.slice(1 + markerTokenCount, coreEndIdx);
      const reqGender: 'M' | 'F' = /(?:زالت|تزال)$/.test(markerBare) ? 'F' : 'M';
      const nowSuffix = hasTrailingNow ? ` ${cleanedOrigToks[coreEndIdx]}` : '';

      // Null-subject state adjective: `هل ما زال مفتوحًا؟` / `هل ما زالت نظيفة؟`
      if (restOrig.length === 1) {
        const adjOrig = restOrig[0];
        const adjInfo = lookupStateAdjective(adjOrig);
        if (adjInfo) {
          const lookup = resolvePronounCoreference(register, {
            gender: reqGender,
            number: 'singular',
            preferredAnimacy: preferredAnimacyForStateDimension(adjInfo.dimension),
            preferDimension: adjInfo.dimension,
            situationState,
          });
          const buildNullQuery = (entityDisp: string): string =>
            `هل ${toArabicEntitySurface(entityDisp, situationState?.entityDisplays)} ${markerOrig} ${adjOrig}${nowSuffix}${qPunct}`;

          if (lookup.status === 'AMBIGUOUS_TIE') {
            return {
              status: 'AMBIGUOUS_TIE',
              resolvedClauses: [trimmed],
              corefNotes: [lookup.reason],
              tiedEntities: lookup.tiedEntities,
              tieReason: lookup.reason,
              disambiguationPremises: lookup.tiedEntities.map((e) => ({
                premiseAr: buildNullQuery(e.display),
                premiseEn: `Resolve null subject of "${markerOrig} ${adjOrig}" → ${toEnglishEntitySurface(e.display)}`,
                entityDisplay: e.display,
              })),
            };
          }
          if (lookup.status === 'RESOLVED') {
            const entity = lookup.entities[0];
            const rewritten = buildNullQuery(entity.display);
            return {
              status: 'RESOLVED',
              resolvedClauses: [rewritten],
              corefNotes: [
                ...(connectorNote ? [connectorNote] : []),
                `Null subject of temporal «${markerOrig} ${adjOrig}» → ${entity.display} (${lookup.proofNote}) ⇒ «${rewritten}»`,
              ],
            };
          }
        }
      }

      // Null-subject locative persistence: `هل ما زال في الغرفة؟`
      if (restOrig.length >= 2 && restBare[0] === 'في') {
        const placePhrase = restOrig.slice(1).join(' ');
        const lookup = resolvePronounCoreference(register, {
          gender: reqGender,
          number: 'singular',
          preferredAnimacy: 'animate',
          situationState,
        });
        const buildLocQuery = (entityDisp: string): string =>
          `هل ${toArabicEntitySurface(entityDisp, situationState?.entityDisplays)} ${markerOrig} في ${placePhrase}${nowSuffix}${qPunct}`;
        if (lookup.status === 'AMBIGUOUS_TIE') {
          return {
            status: 'AMBIGUOUS_TIE',
            resolvedClauses: [trimmed],
            corefNotes: [lookup.reason],
            tiedEntities: lookup.tiedEntities,
            tieReason: lookup.reason,
            disambiguationPremises: lookup.tiedEntities.map((e) => ({
              premiseAr: buildLocQuery(e.display),
              premiseEn: `Resolve null subject → ${toEnglishEntitySurface(e.display)}`,
              entityDisplay: e.display,
            })),
          };
        }
        if (lookup.status === 'RESOLVED') {
          const entity = lookup.entities[0];
          const rewritten = buildLocQuery(entity.display);
          return {
            status: 'RESOLVED',
            resolvedClauses: [rewritten],
            corefNotes: [
              ...(connectorNote ? [connectorNote] : []),
              `Null subject of locative «${markerOrig} في ${placePhrase}» → ${entity.display} (${lookup.proofNote})`,
            ],
          };
        }
      }
    }
  }

  // 3. Independent subject pronoun (`هو طويل`, `هي سعيدة`, `هو في المطبخ`, `هما في الغرفة`, `هل هو في المطبخ؟`, `هل هو مفتوح الآن؟`, `أين هي؟`)
  const pronIdx =
    workTokens.length >= 2 && ['هو', 'هي', 'هما'].includes(workBareTokens[0])
      ? 0
      : workTokens.length >= 2 &&
          ['هل', 'أين', 'اين', 'ما'].includes(workBareTokens[0]) &&
          ['هو', 'هي', 'هما'].includes(workBareTokens[1].replace(/[؟?!.,،]+$/g, ''))
        ? 1
        : -1;
  if (pronIdx >= 0) {
    const rawPronTok = workTokens[pronIdx];
    const trailingPunct = /[؟?]$/.test(rawPronTok) ? rawPronTok.slice(-1) : '';
    const pron = workBareTokens[pronIdx].replace(/[؟?!.,،]+$/g, '');
    const pronGender: 'M' | 'F' = pron === 'هي' ? 'F' : 'M';
    const pronNumber: 'singular' | 'dual' = pron === 'هما' ? 'dual' : 'singular';

    // Inspect predicate after `هو/هي/هما` for state-adjective selectional constraints
    // so `هل هو مفتوح الآن؟` binds `هو` to inanimate `الباب` rather than animate `زيد`.
    let preferredAnimacy: EntityAnimacy | undefined;
    let preferDimension: string | undefined;
    const afterPronTokens = workTokens.slice(pronIdx + 1);
    for (const tok of afterPronTokens) {
      const cleanTok = tok.replace(/[؟?!.,،]+$/g, '');
      const bareClean = stripDiacritics(cleanTok);
      if (
        !cleanTok ||
        ['ما', 'زال', 'زالت', 'لا', 'يزال', 'تزال', 'مازال', 'مازالت', 'الان', 'الآن'].includes(
          bareClean
        )
      ) {
        continue;
      }
      const predAdj = lookupStateAdjective(cleanTok);
      if (predAdj) {
        preferDimension = predAdj.dimension;
        preferredAnimacy = preferredAnimacyForStateDimension(predAdj.dimension);
      }
      break;
    }

    const lookup = resolvePronounCoreference(register, {
      gender: pronGender,
      number: pronNumber,
      preferredAnimacy,
      preferDimension,
      situationState,
    });

    const replacePron = (entityDisp: string): string => {
      const nextToks = [...workTokens];
      const arDisp = toArabicEntitySurface(entityDisp, situationState?.entityDisplays);
      nextToks[pronIdx] = `${arDisp}${trailingPunct}`;
      return nextToks.join(' ');
    };

    if (lookup.status === 'AMBIGUOUS_TIE') {
      return {
        status: 'AMBIGUOUS_TIE',
        resolvedClauses: [trimmed],
        corefNotes: [lookup.reason],
        tiedEntities: lookup.tiedEntities,
        tieReason: lookup.reason,
        disambiguationPremises: lookup.tiedEntities.map((e) => ({
          premiseAr: replacePron(e.display),
          premiseEn: `Resolve "${pron}" → ${toEnglishEntitySurface(e.display)}: ${replacePron(e.display)}`,
          entityDisplay: e.display,
        })),
      };
    }
    if (lookup.status === 'RESOLVED') {
      return {
        status: 'RESOLVED',
        resolvedClauses: lookup.entities.map((e) => replacePron(e.display)),
        corefNotes: [
          ...(connectorNote ? [connectorNote] : []),
          `Pronoun «${pron}» → ${lookup.entities.map((e) => e.display).join(' + ')} (${lookup.proofNote})`,
        ],
        replacedPronouns: [{ original: pron, replacement: lookup.entities[0].display, role: 'subject' }],
      };
    }
  }

  // 3B. Coordinated subject clause (`دخل زيد وعلي الغرفة`, `دخلت سلمى وفاطمة المطبخ`)
  const mCoordSubj = work.match(
    /^(دخل|دخلت|خرج|خرجت|ذهب|ذهبت|غادر|غادرت)\s+([^\s]+)\s+و([^\s]+)\s+(.+)$/
  );
  if (mCoordSubj) {
    const [, verbTok, subj1, subj2, restLoc] = mCoordSubj;
    const c1 = `${verbTok} ${subj1} ${restLoc}`;
    const c2 = `${verbTok} ${subj2} ${restLoc}`;
    if (isSituationStatement(c1) && isSituationStatement(c2)) {
      return {
        status: 'RESOLVED',
        resolvedClauses: [c1, c2],
        corefNotes: [
          ...(connectorNote ? [connectorNote] : []),
          `Coordinated subjects [${subj1}, ${subj2}] expanded to [${c1} · ${c2}] at equal salience.`,
        ],
      };
    }
  }

  // 4. Dual past verb (`دخلا الغرفة`, `خرجا من المطبخ`, `فتحا الباب`)
  const dualMeta = KNOWN_DUAL_PAST_VERBS[workBareTokens[0] ?? ''];
  if (dualMeta) {
    const restOrig = workTokens.slice(1).join(' ');
    const lookup = resolvePronounCoreference(register, {
      gender: dualMeta.gender,
      number: 'dual',
      preferredAnimacy: dualMeta.animacy,
    });
    if (lookup.status === 'AMBIGUOUS_TIE') {
      return {
        status: 'AMBIGUOUS_TIE',
        resolvedClauses: [trimmed],
        corefNotes: [lookup.reason],
        tiedEntities: lookup.tiedEntities,
        tieReason: lookup.reason,
      };
    }
    if (lookup.status === 'RESOLVED' && lookup.entities.length === 2) {
      const clauses = lookup.entities.map(
        (e) => `${dualMeta.singularBase} ${e.display}${restOrig ? ` ${restOrig}` : ''}`
      );
      return {
        status: 'RESOLVED',
        resolvedClauses: clauses,
        corefNotes: [
          ...(connectorNote ? [connectorNote] : []),
          `Dual verb «${workTokens[0]}» → [${lookup.entities[0].display}, ${lookup.entities[1].display}] (${clauses.join(' · ')})`,
        ],
      };
    }
  }

  // 5. Pro-drop / null-subject derived Form X verb with prepositional object (`استعان بعلي`, `استعلم عن الخبر`)
  if (workTokens.length === 2 || (workTokens.length === 3 && ['عن', 'ب', 'في', 'من', 'إلى', 'الى'].includes(workBareTokens[1]))) {
    const vDecomp = decomposeArabicVerb(workTokens[0]);
    if (vDecomp && vDecomp.form === 'X') {
      const objRaw = workTokens.length === 2 ? workTokens[1] : workTokens[2];
      const objBare = stripDiacritics(objRaw);
      const hasAttachedB = workTokens.length === 2 && objBare.startsWith('ب') && objBare.length >= 3;
      const isPrep3 = workTokens.length === 3;
      if (hasAttachedB || isPrep3) {
        const cleanedObjKey = normalizeEntityKey(hasAttachedB ? objRaw.replace(/^ب[\u064B-\u0652]?/, '') : objRaw);
        const lookup = resolvePronounCoreference(register, {
          gender: vDecomp.gender,
          number: 'singular',
          preferredAnimacy: 'animate',
          excludeKeys: [cleanedObjKey],
        });
        if (lookup.status === 'AMBIGUOUS_TIE') {
          return {
            status: 'AMBIGUOUS_TIE',
            resolvedClauses: [trimmed],
            corefNotes: [lookup.reason],
            tiedEntities: lookup.tiedEntities,
            tieReason: lookup.reason,
            disambiguationPremises: lookup.tiedEntities.map((e) => ({
              premiseAr: `${workTokens[0]} ${e.display} ${workTokens.slice(1).join(' ')}`,
              premiseEn: `Resolve null subject → ${e.display}`,
              entityDisplay: e.display,
            })),
          };
        }
        if (lookup.status === 'RESOLVED') {
          const agent = lookup.entities[0];
          const rewritten = `${workTokens[0]} ${agent.display} ${workTokens.slice(1).join(' ')}`;
          return {
            status: 'RESOLVED',
            resolvedClauses: [rewritten],
            corefNotes: [
              ...(connectorNote ? [connectorNote] : []),
              `Null subject (الضمير المستتر) in «${work}» → ${agent.display} ⇒ «${rewritten}»`,
            ],
          };
        }
      }
    }
  }

  // 6. Verb with attached object pronoun (`فتحه زيد`, `كسرها علي`, AND `من فتحه؟` / `من كسرها؟`)
  if (workTokens.length === 2) {
    // 6A. `من فتحه؟` / `من كسرها؟`
    if (workBareTokens[0] === 'من') {
      const qPunct = workTokens[1].endsWith('؟') ? '؟' : workTokens[1].endsWith('?') ? '?' : '';
      const rawSecond = workBareTokens[1].replace(/[؟?!.,،]+$/g, '');
      const mWhoPron = rawSecond.match(/^([\u0600-\u06FF]{3,})(ه|ها)$/);
      if (mWhoPron) {
        const baseVerb = mWhoPron[1];
        const pron = mWhoPron[2];
        const decompBase = decomposeArabicVerb(baseVerb);
        if (decompBase) {
          const preferDimension = getRootDimension(decompBase.root)?.dimension;
          const preferTargetKey = findRecentGoalTargetForRoot(decompBase.root, situationState);
          const lookup = resolvePronounCoreference(register, {
            gender: pron === 'ها' ? 'F' : 'M',
            number: 'singular',
            preferredAnimacy:
              (preferDimension ? preferredAnimacyForStateDimension(preferDimension) : undefined) ??
              'inanimate',
            preferDimension,
            preferTargetKey,
            situationState,
          });
          if (lookup.status === 'AMBIGUOUS_TIE') {
            return {
              status: 'AMBIGUOUS_TIE',
              resolvedClauses: [trimmed],
              corefNotes: [lookup.reason],
              tiedEntities: lookup.tiedEntities,
              tieReason: lookup.reason,
              disambiguationPremises: lookup.tiedEntities.map((e) => {
                const arDisp = toArabicEntitySurface(e.display, situationState?.entityDisplays);
                return {
                  premiseAr: `من ${baseVerb} ${arDisp}${qPunct}`,
                  premiseEn: `Resolve "ـ${pron}" → ${toEnglishEntitySurface(e.display)}`,
                  entityDisplay: e.display,
                };
              }),
            };
          }
          if (lookup.status === 'RESOLVED') {
            const arDisp = toArabicEntitySurface(lookup.entities[0].display, situationState?.entityDisplays);
            const rewritten = `من ${baseVerb} ${arDisp}${qPunct}`;
            return {
              status: 'RESOLVED',
              resolvedClauses: [rewritten],
              corefNotes: [
                ...(connectorNote ? [connectorNote] : []),
                `Attached object pronoun in query «ـ${pron}» → ${arDisp} ⇒ «${rewritten}»`,
              ],
              replacedPronouns: [{ original: pron, replacement: arDisp, role: 'object' }],
            };
          }
        }
      }
    }

    // 6B. `<verb><pron> <subject>` (e.g. `فتحه علي`, `أغلقها زيد`)
    const mVO = workBareTokens[0].match(/^([\u0600-\u06FF]{3,})(ه|ها)$/);
    if (mVO) {
      const baseVerb = mVO[1];
      const pron = mVO[2];
      const decompBase = decomposeArabicVerb(baseVerb);
      if (decompBase) {
        const subjDisp = workTokens[1];
        const lookup = resolvePronounCoreference(register, {
          gender: pron === 'ها' ? 'F' : 'M',
          number: 'singular',
          preferredAnimacy: 'inanimate',
          excludeKeys: [normalizeEntityKey(subjDisp)],
          situationState,
        });
        if (lookup.status === 'RESOLVED') {
          const arObj = toArabicEntitySurface(lookup.entities[0].display, situationState?.entityDisplays);
          const rewritten = `${baseVerb} ${subjDisp} ${arObj}`;
          return {
            status: 'RESOLVED',
            resolvedClauses: [rewritten],
            corefNotes: [
              ...(connectorNote ? [connectorNote] : []),
              `Attached object pronoun «ـ${pron}» → ${arObj} ⇒ «${rewritten}»`,
            ],
            replacedPronouns: [{ original: pron, replacement: arObj, role: 'object' }],
          };
        }
      }
    }
  }

  // 7. CROSS-LINGUAL ENGLISH SUBJECT COORDINATION & PRONOUN COREFERENCE
  //    ("Zayd and Ali entered the room", "Is it open?", "Who opened it?", "Is he in the room?")
  if (!/[\u0600-\u06FF]/.test(work)) {
    const bareEn = work.replace(/[.?!]+$/, '').trim();
    const mCoordEn = bareEn.match(
      /^([A-Za-z][A-Za-z0-9'-]{0,20})\s+and\s+([A-Za-z][A-Za-z0-9'-]{0,20})\s+(.+)$/i
    );
    if (mCoordEn) {
      const c1 = `${mCoordEn[1]} ${mCoordEn[3]}`;
      const c2 = `${mCoordEn[2]} ${mCoordEn[3]}`;
      if (isSituationStatement(c1) && isSituationStatement(c2)) {
        return {
          status: 'RESOLVED',
          resolvedClauses: [c1, c2],
          corefNotes: [
            `Coordinated English subjects [${mCoordEn[1]}, ${mCoordEn[2]}] expanded to [${c1} · ${c2}] at equal salience.`,
          ],
        };
      }
    }

    const pronMatch = work.match(/\b(it|he|him|she|her|they|them)\b/i);
    if (pronMatch && register.entities.length > 0) {
      const origPron = pronMatch[1];
      const lowerPron = origPron.toLowerCase();
      const pronSpec: PronounResolutionSpec =
        lowerPron === 'it'
          ? { gender: 'ANY', number: 'singular', preferredAnimacy: 'inanimate', situationState }
          : lowerPron === 'he' || lowerPron === 'him'
            ? { gender: 'M', number: 'singular', preferredAnimacy: 'animate', situationState }
            : lowerPron === 'she' || lowerPron === 'her'
              ? { gender: 'F', number: 'singular', preferredAnimacy: 'animate', situationState }
              : { gender: 'ANY', number: 'dual', preferredAnimacy: 'animate', situationState };

      // Extract selectional dimension + verb target hints from English tokens
      const enWords = bareEn.split(/\s+/).map((w) => w.replace(/[^A-Za-z0-9'-]/g, ''));
      const excludeKeys: string[] = [];
      for (const w of enWords) {
        if (!w || /^(is|was|are|were|did|does|who|where|what|still|now|in|to|from|the|a|an|it|he|him|she|her|they|them)$/i.test(w)) {
          continue;
        }
        const adj = lookupStateAdjective(w);
        if (adj) {
          pronSpec.preferDimension = adj.dimension;
          const dimAnimacy = preferredAnimacyForStateDimension(adj.dimension);
          if (dimAnimacy) pronSpec.preferredAnimacy = dimAnimacy;
          continue;
        }
        const verbEntry = lookupBilingualVerbByEnglish(w);
        if (verbEntry) {
          pronSpec.preferTargetKey = findRecentGoalTargetForRoot(verbEntry.root, situationState) ?? pronSpec.preferTargetKey;
          pronSpec.preferDimension = getRootDimension(verbEntry.root)?.dimension ?? pronSpec.preferDimension;
          continue;
        }
        const wKey = normalizeEntityKey(w);
        if (wKey) excludeKeys.push(wKey);
      }
      if (excludeKeys.length > 0) {
        pronSpec.excludeKeys = excludeKeys;
      }

      const lookup = resolvePronounCoreference(register, pronSpec);
      const replaceEnPron = (entDisp: string): string => {
        const enSurf = toEnglishEntitySurface(entDisp);
        return work.replace(/\b(?:it|he|him|she|her|they|them)\b/i, enSurf).replace(/\bthe\s+the\s+/gi, 'the ');
      };

      if (lookup.status === 'AMBIGUOUS_TIE') {
        return {
          status: 'AMBIGUOUS_TIE',
          resolvedClauses: [trimmed],
          corefNotes: [lookup.reason],
          tiedEntities: lookup.tiedEntities,
          tieReason: lookup.reason,
          disambiguationPremises: lookup.tiedEntities.map((e) => {
            const enDisp = toEnglishEntitySurface(e.display);
            const arDisp = toArabicEntitySurface(e.display, situationState?.entityDisplays);
            return {
              premiseAr: arDisp,
              premiseEn: replaceEnPron(e.display),
              entityDisplay: enDisp,
            };
          }),
        };
      }
      if (lookup.status === 'RESOLVED') {
        const resolved = lookup.entities[0];
        const enSurf = toEnglishEntitySurface(resolved.display);
        const rewritten = replaceEnPron(resolved.display);
        const role: 'subject' | 'object' =
          lowerPron === 'him' ||
          lowerPron === 'her' ||
          lowerPron === 'them' ||
          (lowerPron === 'it' && !/^(?:is|was)\s+it\b/i.test(bareEn) && !/^it\s+/i.test(bareEn))
            ? 'object'
            : 'subject';
        return {
          status: 'RESOLVED',
          resolvedClauses: [rewritten],
          corefNotes: [
            `English pronoun "${origPron}" → ${enSurf} (${lookup.proofNote}) ⇒ "${rewritten}"`,
          ],
          replacedPronouns: [{ original: origPron, replacement: enSurf, role }],
        };
      }
    }
  }

  if (work !== trimmed) {
    return {
      status: 'RESOLVED',
      resolvedClauses: [work],
      corefNotes: connectorNote ? [connectorNote] : [],
    };
  }

  return { status: 'UNCHANGED', resolvedClauses: [trimmed], corefNotes: [] };
}

// ============================================================================
// 4. COMMUNICATIVE INTENT CLASSIFIER (المقام والقصد)
// ============================================================================

export type CommunicativeIntent =
  | 'FACT_CHECK'
  | 'AGENT_QUERY'
  | 'STATE_SUMMARY'
  | 'CHALLENGE_CONTRADICTION'
  | 'DISAMBIGUATE'
  | 'CONFIRM_HYPOTHESIS'
  | 'ASSERT_NARRATIVE';

export interface PragmaticIntentAnalysis {
  intent: CommunicativeIntent;
  /** Focus element requested by the user (المسند / البؤرة) */
  focusElement?: string;
  /** Theme / topic entity (المسند إليه / المبتدأ) */
  themeEntity?: string;
  /** Arabic classical rhetoric label */
  maqamLabelAr: string;
}

export function classifyCommunicativeIntent(
  rawInput: string,
  options?: {
    hasPendingAbduction?: boolean;
    isConfirmation?: boolean;
    isAmbiguousTie?: boolean;
    hasContradiction?: boolean;
  }
): PragmaticIntentAnalysis {
  const trimmed = rawInput.trim();
  const bare = stripDiacritics(trimmed)
    .replace(/^[وف]\s*(?=(?:هل|من|أين|اين|ما|ماذا))/, '')
    .trim();

  if (options?.isConfirmation) {
    return {
      intent: 'CONFIRM_HYPOTHESIS',
      maqamLabelAr: 'اعتماد فرضية مُثبتة',
    };
  }
  if (options?.isAmbiguousTie) {
    return {
      intent: 'DISAMBIGUATE',
      focusElement: trimmed,
      maqamLabelAr: 'رفع اللبس الصرفي والدلالي',
    };
  }
  if (
    options?.hasContradiction ||
    /^\/challenge\b/i.test(trimmed) ||
    /^(?:هل\s+(?:يوجد|هناك)\s+تناقض|أين\s+التناقض|اين\s+التناقض|تحقق\s+من\s+التناقض)/i.test(bare) ||
    /\b(?:contradiction|consistent|conflict)\b/i.test(trimmed)
  ) {
    return {
      intent: 'CHALLENGE_CONTRADICTION',
      maqamLabelAr: 'كشف التناقض والتحقق من الاتساق',
    };
  }

  const parsedQ = parseSituationQuery(trimmed);
  if (parsedQ) {
    if (
      parsedQ.kind === 'YES_NO_STATE' ||
      parsedQ.kind === 'YES_NO_LOCATION' ||
      parsedQ.kind === 'YES_NO_KNOWS' ||
      parsedQ.kind === 'YES_NO_HAS' ||
      parsedQ.kind === 'YES_NO_COMPARATIVE' ||
      parsedQ.kind === 'YES_NO_MORPH_VERB' ||
      parsedQ.kind === 'YES_NO_MORPH_STATE' ||
      parsedQ.kind === 'YES_NO_GOAL_SEEK'
    ) {
      const themeEntity =
        'entity' in parsedQ
          ? parsedQ.entity
          : 'agent' in parsedQ
            ? parsedQ.agent
            : 'left' in parsedQ
              ? parsedQ.left
              : undefined;
      const focusElement =
        'labelAr' in parsedQ
          ? parsedQ.labelAr
          : 'place' in parsedQ
            ? parsedQ.place
            : 'topic' in parsedQ
              ? parsedQ.topic
              : undefined;
      return {
        intent: 'FACT_CHECK',
        themeEntity,
        focusElement,
        maqamLabelAr: 'التصديق (استفهام هل)',
      };
    }

    if (
      parsedQ.kind === 'WHO_MORPH_AGENT' ||
      parsedQ.kind === 'WHO_HAS' ||
      parsedQ.kind === 'SUPERLATIVE'
    ) {
      return {
        intent: 'AGENT_QUERY',
        themeEntity: 'patient' in parsedQ ? parsedQ.patient : undefined,
        focusElement: 'rawParticiple' in parsedQ ? parsedQ.rawParticiple : 'الفاعل',
        maqamLabelAr: 'تعيين الفاعل (استفهام من)',
      };
    }

    if (
      parsedQ.kind === 'WHAT_STATE' ||
      parsedQ.kind === 'WHAT_SEEKS' ||
      parsedQ.kind === 'WHERE' ||
      parsedQ.kind === 'HOW_MANY_INVENTORY' ||
      parsedQ.kind === 'HOW_MANY_PARTITION'
    ) {
      return {
        intent: 'STATE_SUMMARY',
        themeEntity:
          'entity' in parsedQ
            ? parsedQ.entity
            : 'agent' in parsedQ
              ? parsedQ.agent
              : 'owner' in parsedQ
                ? parsedQ.owner
                : undefined,
        maqamLabelAr: 'بيان الحال والموضع',
      };
    }
  }

  // Surface Arabic/English fallbacks
  if (/^(?:هل\s|does\s|is\s|did\s|has\s)/i.test(bare)) {
    return { intent: 'FACT_CHECK', maqamLabelAr: 'التصديق (استفهام هل)' };
  }
  if (/^(?:من\s|who\s)/i.test(bare)) {
    return { intent: 'AGENT_QUERY', maqamLabelAr: 'تعيين الفاعل (استفهام من)' };
  }
  if (/^(?:ما\s+(?:حالة|وضع)|أين\s|اين\s|ماذا\s|what\s|where\s)/i.test(bare)) {
    return { intent: 'STATE_SUMMARY', maqamLabelAr: 'بيان الحال والموضع' };
  }

  return {
    intent: 'ASSERT_NARRATIVE',
    maqamLabelAr: 'الإخبار وبناء السياق',
  };
}

// ============================================================================
// 5. PRAGMATIC ARABIC LINEARIZER (التقديم والتأخير + الفصل والوصل)
// ============================================================================

/**
 * Linearizes a `SituationQueryResult` according to communicative intent (المقام والقصد),
 * applying Theme/Rheme focus (التقديم والتأخير) and al-Faṣl wal-Waṣl (الفصل والوصل)
 * so Mīzān foregrounds the asked element in natural Arabic instead of dumping verbose
 * raw morphological boilerplate when the user only asked a direct question.
 */
function formatCausalClauseWithPronominalObject(
  agentClause: string | undefined,
  entityKey: string,
  entityDisplay: string
): string | undefined {
  if (!agentClause) return undefined;
  const prefix = 'بعد أن ';
  if (!agentClause.startsWith(prefix)) return agentClause;
  const body = agentClause.slice(prefix.length).trim();
  const toks = body.split(/\s+/);
  if (toks.length === 3 && normalizeEntityKey(toks[2]) === entityKey) {
    const bareDisp = stripDiacritics(entityDisplay.trim()).replace(/^ال/, '');
    const g = inferArabicEntityGender(bareDisp);
    const pronSuffix = g === 'F' ? 'ها' : 'ه';
    return `${prefix}${toks[0]}${pronSuffix} ${toks[1]}`;
  }
  return agentClause;
}

export function linearizePragmaticQueryArabic(
  query: string,
  result: SituationQueryResult,
  intentInfo: PragmaticIntentAnalysis,
  state?: SituationWorldState
): string {
  const parsed = parseSituationQuery(query);
  if (!parsed) return result.arabicAnswer;

  // 1. FACT_CHECK (`هل الباب مفتوح؟`, `هل ما زال مفتوحًا؟`, `هل الغرفة ما زالت نظيفة؟`, `هل الباب مفتوح الآن؟`)
  if (intentInfo.intent === 'FACT_CHECK') {
    if (parsed.kind === 'YES_NO_STATE' && (result.status === 'PROVEN_YES' || result.status === 'PROVEN_NO')) {
      const eKey = normalizeEntityKey(parsed.entity);
      const st = state?.states?.[eKey]?.[parsed.dimension];
      if (st) {
        // Check if an explicit causal agent produced the CURRENT state (matching st.step)
        const rawAgentClause = findCausalAgentForEntityState(eKey, parsed.dimension, state);
        const agentClause = parsed.nowMarker
          ? formatCausalClauseWithPronominalObject(rawAgentClause, eKey, st.entityDisplay)
          : rawAgentClause;
        const rawArAdj =
          parsed.rawAdjective && /[\u0600-\u06FF]/.test(parsed.rawAdjective)
            ? parsed.rawAdjective
            : undefined;
        const nowToken = parsed.nowMarker ? ' الآن' : '';
        const agreedStLabelAr = inflectArabicAdjectiveForGender(st.labelAr, st.entityDisplay);
        const agreedParsedLabelAr = inflectArabicAdjectiveForGender(parsed.labelAr, st.entityDisplay);

        if (result.status === 'PROVEN_YES') {
          if (parsed.stillMarker) {
            const adj = rawArAdj ?? agreedStLabelAr;
            return agentClause
              ? `نعم، ${st.entityDisplay} ${parsed.stillMarker} ${adj}${nowToken} (${agentClause}).`
              : `نعم، ${st.entityDisplay} ${parsed.stillMarker} ${adj}${nowToken}.`;
          }
          return agentClause
            ? `نعم، ${st.entityDisplay} ${agreedStLabelAr}${nowToken} (${agentClause}).`
            : `نعم، ${st.entityDisplay} ${agreedStLabelAr}${nowToken}.`;
        }

        // PROVEN_NO
        if (parsed.nowMarker) {
          return agentClause
            ? `لا، ${st.entityDisplay} ${agreedStLabelAr} الآن (${agentClause}).`
            : `لا، ${st.entityDisplay} ${agreedStLabelAr} الآن.`;
        }
        if (parsed.stillMarker) {
          const askedAdj = rawArAdj ?? agreedParsedLabelAr;
          return agentClause
            ? `لا، ${st.entityDisplay} لم يعد ${askedAdj}، بل ${agreedStLabelAr} (${agentClause}).`
            : `لا، ${st.entityDisplay} لم يعد ${askedAdj}، بل ${agreedStLabelAr}.`;
        }
        return agentClause
          ? `لا، ${st.entityDisplay} ${agreedStLabelAr} وليس ${agreedParsedLabelAr} (${agentClause}).`
          : `لا، ${st.entityDisplay} ${agreedStLabelAr} وليس ${agreedParsedLabelAr}.`;
      }
    }
    if (parsed.kind === 'YES_NO_KNOWS' && result.status === 'INSUFFICIENT_EVIDENCE') {
      const aKey = normalizeEntityKey(parsed.agent);
      const goalList = Object.values(state?.goals?.[aKey] ?? {});
      if (goalList.length > 0) {
        return `لا يوجد دليل يثبت معرفة ${parsed.agent} بـ«${parsed.topic}»؛ فقد ورد طلبه للمعرفة فقط دون تحقّقها.`;
      }
      return `لا يوجد دليل كافٍ حول معرفة ${parsed.agent} بـ«${parsed.topic}».`;
    }
  }

  // 2. AGENT_QUERY (`من فتح الباب؟`, `من كسر الزجاج؟`, `Who opened it?`) — Foreground the Agent (التقديم والتأخير)!
  if (intentInfo.intent === 'AGENT_QUERY' && parsed.kind === 'WHO_MORPH_AGENT') {
    const verbFormForAr =
      parsed.form === 'II' || parsed.form === 'IV' ? parsed.form : 'I';
    const rawPartIsLatin = /[A-Za-z]/.test(parsed.rawParticiple);
    const verbAr = rawPartIsLatin
      ? stripDiacritics(
          synthesizeMorphWord(parsed.root, verbFormForAr, 'verb_active', 'M') ?? parsed.rawParticiple
        )
      : parsed.rawParticiple;
    const patientAr = parsed.patient
      ? /[A-Za-z]/.test(parsed.patient)
        ? toArabicEntitySurface(parsed.patient, state?.entityDisplays)
        : parsed.patient
      : undefined;
    const actionPhrase = patientAr ? `${verbAr} ${patientAr}` : verbAr;

    if (result.status === 'PROVEN_VALUE' && result.value) {
      const agentAr = /[A-Za-z]/.test(result.value)
        ? toArabicEntitySurface(result.value, state?.entityDisplays)
        : result.value;
      return `${agentAr} هو من ${actionPhrase}.`;
    }
    if (result.status === 'INSUFFICIENT_EVIDENCE') {
      // Check if a medio-passive event occurred on the patient (e.g. `انكسر الزجاج`)
      const pKey = parsed.patient ? normalizeEntityKey(parsed.patient) : undefined;
      const stateEvent = pKey ? Object.values(state?.states?.[pKey] ?? {})[0] : undefined;
      if (stateEvent?.premise) {
        return `لا يوجد دليل يحدّد من ${actionPhrase}؛ فقد ورد «${stateEvent.premise}» دون ذكر فاعل.`;
      }
      return `لا يوجد دليل يحدّد من ${actionPhrase} (يمتنع الميزان عن افتراض فاعل غير مذكور).`;
    }
  }

  // 3. STATE_SUMMARY (`ما حالة الباب؟`, `أين زيد؟`)
  if (intentInfo.intent === 'STATE_SUMMARY') {
    return result.arabicAnswer;
  }

  return result.arabicAnswer;
}

function stripLeadingConjunctionFromClause(clause: string): string {
  const clean = clause.trim();
  const m = clean.match(/^(\S+)(\s+[\s\S]*)?$/);
  if (!m) return clean;
  const t0 = m[1];
  const rest = m[2] ?? '';
  const bare0 = stripDiacritics(t0);
  if (!/^[فو]/.test(bare0)) return clean;
  const t0Stripped = t0.replace(/^[فو]\u064E?/, '');
  const bareAfter = stripDiacritics(t0Stripped);
  // A bare Arabic past/derived verb stem cannot drop below 3 letters (prevents `فتح` -> `تح`, `وقف` -> `قف`).
  if (bareAfter.length < 3) return clean;
  const candidate = `${t0Stripped}${rest}`.trim();
  const origVerb = decomposeArabicVerb(bare0);
  const strippedVerb = decomposeArabicVerb(bareAfter);
  if (!origVerb && (strippedVerb || parseSituationStatement(candidate))) {
    return candidate;
  }
  if (!parseSituationStatement(clean) && parseSituationStatement(candidate)) {
    return candidate;
  }
  return clean;
}

function findCausalAgentForEntityState(
  entityKey: string,
  dimension: string,
  state?: SituationWorldState
): string | undefined {
  const st = state?.states?.[entityKey]?.[dimension];
  if (state?.morphFacts) {
    let bestStep = -1;
    let bestPremise: string | undefined;
    for (const roleMap of Object.values(state.morphFacts)) {
      for (const mf of Object.values(roleMap)) {
        if (
          mf.slot === 'active_participle' &&
          mf.relatedEntityKey === entityKey &&
          mf.form !== 'V' &&
          mf.form !== 'VII' &&
          mf.form !== 'X'
        ) {
          const rd = getRootDimension(mf.root);
          if (rd && rd.dimension === dimension) {
            if (st && (mf.step < st.step || rd.polarity !== st.value)) {
              continue;
            }
            if (mf.step > bestStep) {
              bestStep = mf.step;
              bestPremise = mf.premise;
            }
          }
        }
      }
    }
    if (bestPremise) {
      return `بعد أن ${stripLeadingConjunctionFromClause(bestPremise)}`;
    }
  }
  if (st?.premise) {
    const cleanPrem = stripLeadingConjunctionFromClause(st.premise);
    const toks = cleanPrem.split(/\s+/);
    if (toks.length >= 3 && !/^(?:ان|اِن|ت|كان|كانت|ما\s+زال|أصبح|اصبح)/.test(stripDiacritics(toks[0]))) {
      return `بعد أن ${cleanPrem}`;
    }
  }
  return undefined;
}

/**
 * Applies al-Faṣl wal-Waṣl (الفصل والوصل) to synthesize a concise, intent-focused
 * Arabic headline summary for a multi-clause narrative that ends with direct questions
 * and/or detected a contradiction — foregrounding contradictions and direct answers
 * instead of dumping raw morphological analyses of every intermediate setup clause.
 */
export function synthesizeNarrativePragmaticSummary(items: Array<{
  input: string;
  resolvedInput?: string;
  intent: CommunicativeIntent;
  status: 'VERIFIED' | 'DEDUCED' | 'HALTED';
  answer: string;
  isContradiction?: boolean;
}>): string | undefined {
  const contradictions = items.filter((it) => it.isContradiction);
  const directQueries = items.filter(
    (it) => it.intent === 'FACT_CHECK' || it.intent === 'AGENT_QUERY' || it.intent === 'STATE_SUMMARY'
  );
  if (contradictions.length === 0 && directQueries.length === 0) {
    return undefined;
  }

  const segments: string[] = [];
  // 1. Contradiction first (المقام يقتضي التنبيه على التناقض أولًا)
  for (const c of contradictions) {
    segments.push(c.answer.trim());
  }
  // 2. Direct answers joined cleanly via al-Faṣl wal-Waṣl (الفصل والوصل)
  for (let i = 0; i < directQueries.length; i++) {
    const q = directQueries[i];
    const cleanAns = q.answer.trim();
    if (i === 0) {
      segments.push(cleanAns);
    } else {
      // Contrastive/halted follow-up uses `أما ...` / clean separation; parallel verified uses `و`
      const prev = directQueries[i - 1];
      if (prev.status !== 'HALTED' && q.status === 'HALTED') {
        segments.push(`أمّا عن «${q.input.replace(/^[وف]\s*/, '')}»: ${cleanAns}`);
      } else {
        segments.push(cleanAns);
      }
    }
  }

  return segments.join(' ');
}

// ============================================================================
// 6. BIDI DIRECTION & MIXED-SCRIPT RENDERING GUARDS
// ============================================================================

/**
 * Wraps embedded Latin tokens (e.g. Roman numerals `I`, `VII`, `X`, or `FST` / `AMBIGUOUS_TIE`)
 * in Unicode LTR Isolates (`\u2066...\u2069`) so RTL Arabic lines never reverse clause order
 * or flip trailing punctuation.
 */
export function isolateLatinInRtl(text: string): string {
  // Sentence-final punctuation stays outside the LTR isolate so RTL line
  // endings align (VIEW_BUILDER_NOTES BiDi bottleneck).
  return text.replace(/[A-Za-z][A-Za-z0-9_./:-]*/g, (match) => {
    const trail = match.match(/[.,;:!?]+$/)?.[0] ?? '';
    const core = trail ? match.slice(0, -trail.length) : match;
    return core ? `\u2066${core}\u2069${trail}` : match;
  });
}

/**
 * Returns true when a diagnostic/error banner is framed in English even if it quotes
 * long Arabic tokens inside (e.g. `UNKNOWN (No verified fact...)`, `Lexical OOV halt: ...`,
 * `Arabic Core HALT: ...`, `CONTRADICTION HALT: ...`). Prevents English banners from
 * rendering backwards inside `dir="rtl"` containers.
 */
export function isEnglishDiagnosticText(text: string): boolean {
  const trimmed = text.trim();
  const stripped = trimmed.replace(/^(?:\d+\.\s*)?(?:\[(?:VERIFIED|HALTED|DEDUCED)\]\s*)?/, '');
  return /^(?:(?:STRICT\s+)?UNKNOWN\b|REFUTED\b|Arabic Core HALT:|Unvoweled OOV halt:|Lexical OOV halt:|CONTRADICTION(?:_|\s+)HALT:|AMBIGUOUS_TIE HALT:|Self-Teaching Rule HALT:|Paragraph Execution\b|Insufficient evidence\b|No matching\b|I cannot\b|Cannot\b|Error:|Warning:)/i.test(
    stripped
  );
}

/**
 * Returns true when a text block is predominantly Arabic (and NOT an English diagnostic
 * banner) so it should be rendered inside a `dir="rtl" lang="ar"` container.
 */
export function isPrimarilyArabic(text: string): boolean {
  if (isEnglishDiagnosticText(text)) return false;
  const arMatches = text.match(/[\u0600-\u06FF]/g);
  if (!arMatches || arMatches.length === 0) return false;
  const latinMatches = text.match(/[A-Za-z]/g);
  const latinCount = latinMatches ? latinMatches.length : 0;
  return arMatches.length >= latinCount;
}

export function resolveTextDirection(text: string): 'rtl' | 'ltr' {
  return isPrimarilyArabic(text) ? 'rtl' : 'ltr';
}

