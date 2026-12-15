/**
 * ============================================================================
 * BROWSER-LOCAL TCB-VERIFIED LONG-TERM SKILL & ABSTRACTION MEMORY
 * ============================================================================
 *
 * Persists Mīzān's learned functional skills, DreamCoder wake-sleep templates,
 * Stitch anti-unification abstractions, and verified Lambda-Logic program
 * history in `localStorage` so intelligence genuinely compounds across reloads.
 *
 * Zero-Trust TCB Hydration Rule:
 *   `localStorage` is treated as UNTRUSTED storage. Every loaded skill AST and
 *   verified program is re-parsed through the zero-eval `parseLambdaProgram`
 *   and checked via `validateLambdaBindings` before entering `SituationWorldState`.
 */

import type { IRAtom, IRAttrFactNode, IRFormulaLawNode, IRRuleNode } from './canonicalIR';
import {
  LearnedLambdaSkill,
  parseLambdaProgram,
  validateLambdaBindings,
} from './lambdaLogicCore';
import type { LearnedEquivalenceLink, LearnedLexicalEntry } from './selfResearch';

const STORAGE_KEY = 'mizan.longTermSkills.v1';
const AUTO_RESEARCH_PREF_KEY = 'mizan.autoResearch.v1';
const MAX_PERSISTED_SKILLS = 128;
const MAX_PERSISTED_HISTORY = 64;
const MAX_PERSISTED_IR_RULES = 64;
const MAX_PERSISTED_FORMULA_LAWS = 64;
const MAX_PERSISTED_ATTR_FACTS = 128;
const MAX_PERSISTED_EQUIVALENCES = 128;
const MAX_PERSISTED_LEXICON = 128;

export interface PersistedSkillMemory {
  readonly learnedSkills: LearnedLambdaSkill[];
  readonly verifiedLambdaHistory: string[];
  readonly synthesizedIRRules?: IRRuleNode[];
  readonly synthesizedFormulaLaws?: IRFormulaLawNode[];
  readonly learnedAttrFacts?: IRAttrFactNode[];
  readonly learnedEquivalences?: LearnedEquivalenceLink[];
  readonly learnedLexicon?: LearnedLexicalEntry[];
}

function isValidIRAtom(atom: unknown): atom is IRAtom {
  if (!atom || typeof atom !== 'object') return false;
  const a = atom as Partial<IRAtom>;
  if (a.kind === 'IS_A') {
    return typeof a.typeKey === 'string' && a.typeKey.length > 0 && Boolean(a.subject);
  }
  if (a.kind === 'PRED') {
    return typeof a.predKey === 'string' && a.predKey.length > 0 && Array.isArray(a.args) && a.args.length > 0;
  }
  if (a.kind === 'COMP') {
    return typeof a.op === 'string' && typeof a.rhs === 'number' && Boolean(a.lhs);
  }
  if (a.kind === 'ATTR_COMP') {
    return typeof a.attr === 'string' && typeof a.op === 'string' && Boolean(a.lhs) && Boolean(a.rhs);
  }
  return false;
}

function isValidPersistedIRRule(item: unknown): item is IRRuleNode {
  if (!item || typeof item !== 'object') return false;
  const r = item as Partial<IRRuleNode>;
  if (r.kind !== 'RULE') return false;
  if (!Array.isArray(r.forallVars) || r.forallVars.length === 0) return false;
  if (!r.forallVars.every((v) => typeof v === 'string' && v.length > 0 && v.length <= 24)) return false;
  if (!Array.isArray(r.premises)) return false;
  if (!r.premises.every(isValidIRAtom)) return false;
  const hasAttr = Array.isArray(r.attrConstraints) && r.attrConstraints.length > 0;
  if (r.premises.length === 0 && !hasAttr) return false;
  if (!isValidIRAtom(r.conclusion)) return false;
  if (typeof r.rawText !== 'string' || !r.rawText.trim()) return false;
  return true;
}

function isValidPersistedFormulaLaw(item: unknown): item is IRFormulaLawNode {
  if (!item || typeof item !== 'object') return false;
  const fl = item as Partial<IRFormulaLawNode>;
  if (fl.kind !== 'FORMULA_LAW') return false;
  if (typeof fl.targetAttr !== 'string' || !fl.targetAttr.trim()) return false;
  if (typeof fl.expression !== 'string' || !fl.expression.trim()) return false;
  if (!Array.isArray(fl.inputBindings) || fl.inputBindings.length === 0) return false;
  if (
    !fl.inputBindings.every(
      (b) =>
        b &&
        typeof b.attr === 'string' &&
        b.attr.length > 0 &&
        typeof b.varName === 'string' &&
        b.varName.length > 0
    )
  ) {
    return false;
  }
  if (typeof fl.rawText !== 'string' || !fl.rawText.trim()) return false;
  return true;
}

function isStrictQid(s: unknown): s is string {
  if (typeof s !== 'string' || s.length < 2 || s.length > 16 || s[0] !== 'Q') return false;
  for (let i = 1; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 48 || c > 57) return false;
  }
  return true;
}

function isValidPersistedWebAttrFact(item: unknown): item is IRAttrFactNode {
  if (!item || typeof item !== 'object') return false;
  const af = item as Partial<IRAttrFactNode>;
  if (af.kind !== 'ATTR_FACT') return false;
  if (typeof af.attr !== 'string' || !af.attr.trim() || af.attr.length > 40) return false;
  if (typeof af.value !== 'number' || !Number.isFinite(af.value)) return false;
  if (typeof af.unit !== 'string' || af.unit.length > 24) return false;
  if (typeof af.rawText !== 'string' || !af.rawText.trim() || af.rawText.length > 300) return false;
  if (typeof af.provenance !== 'string' || !af.provenance.startsWith('WIKIDATA_SOT(')) return false;
  if (!af.entity || af.entity.kind !== 'CONST' || typeof af.entity.key !== 'string' || !af.entity.key.trim()) {
    return false;
  }
  if (af.attr === 'density' && (af.value <= 0 || af.value > 30)) return false;
  if ((af.attr === 'melting_point' || af.attr === 'boiling_point') && (af.value < -273.2 || af.value > 10000)) {
    return false;
  }
  if (af.attr === 'atomic_number' && (!Number.isInteger(af.value) || af.value < 1 || af.value > 118)) {
    return false;
  }
  return true;
}

function isValidPersistedEquivalence(item: unknown): item is LearnedEquivalenceLink {
  if (!item || typeof item !== 'object') return false;
  const eq = item as Partial<LearnedEquivalenceLink>;
  if (typeof eq.en !== 'string' || !eq.en.trim() || eq.en.length > 80) return false;
  if (typeof eq.ar !== 'string' || !eq.ar.trim() || eq.ar.length > 80) return false;
  if (!isStrictQid(eq.qid)) return false;
  if (typeof eq.sourceHost !== 'string' || typeof eq.sourceUrl !== 'string' || typeof eq.sourceSha256 !== 'string') {
    return false;
  }
  if (!eq.sourceUrl.startsWith('https://')) return false;
  return true;
}

function isValidPersistedLexiconEntry(item: unknown): item is LearnedLexicalEntry {
  if (!item || typeof item !== 'object') return false;
  const lx = item as Partial<LearnedLexicalEntry>;
  if (typeof lx.surface !== 'string' || !lx.surface.trim() || lx.surface.length > 80) return false;
  if (typeof lx.lemma !== 'string' || !lx.lemma.trim() || lx.lemma.length > 80) return false;
  if (lx.pos !== 'V' && lx.pos !== 'N' && lx.pos !== 'ADJ') return false;
  if (lx.valence !== 0 && lx.valence !== 1 && lx.valence !== 2) return false;
  if (typeof lx.ccgCategory !== 'string' || !lx.ccgCategory.trim()) return false;
  if (typeof lx.sourceSha256 !== 'string' || !lx.sourceSha256.trim()) return false;
  if (typeof lx.sourceUrl !== 'string' || !lx.sourceUrl.startsWith('https://')) return false;
  return true;
}

function hasBrowserLocalStorage(): boolean {
  try {
    return typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';
  } catch {
    return false;
  }
}

function isValidIdent(s: string): boolean {
  if (!s || s.length > 64) return false;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    const isAsciiLetter = (c >= 65 && c <= 90) || (c >= 97 && c <= 122);
    const isDigit = c >= 48 && c <= 57;
    const isAr = c >= 0x0600 && c <= 0x06ff;
    const isUnder = c === 95;
    if (i === 0) {
      if (!isAsciiLetter && !isAr && !isUnder) return false;
    } else if (!isAsciiLetter && !isDigit && !isAr && !isUnder) {
      return false;
    }
  }
  return true;
}

function emptyPersistedMemory(): PersistedSkillMemory {
  return {
    learnedSkills: [],
    verifiedLambdaHistory: [],
    synthesizedIRRules: [],
    synthesizedFormulaLaws: [],
    learnedAttrFacts: [],
    learnedEquivalences: [],
    learnedLexicon: [],
  };
}

/**
 * Loads and TCB-verifies persisted skills, rules, Web SOT grounded facts & program history from browser `localStorage`.
 * Any corrupted, tampered, or unbound entry is silently discarded.
 */
export function loadPersistedSkillMemory(): PersistedSkillMemory {
  if (!hasBrowserLocalStorage()) {
    return emptyPersistedMemory();
  }

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return emptyPersistedMemory();
    }

    const parsed = JSON.parse(raw) as {
      version?: number;
      learnedSkills?: unknown[];
      verifiedLambdaHistory?: unknown[];
      synthesizedIRRules?: unknown[];
      synthesizedFormulaLaws?: unknown[];
      learnedAttrFacts?: unknown[];
      learnedEquivalences?: unknown[];
      learnedLexicon?: unknown[];
    };
    if (!parsed || parsed.version !== 1) {
      return emptyPersistedMemory();
    }

    const verifiedSkills: LearnedLambdaSkill[] = [];
    const rawSkills = Array.isArray(parsed.learnedSkills)
      ? parsed.learnedSkills.slice(0, MAX_PERSISTED_SKILLS)
      : [];

    for (const item of rawSkills) {
      if (!item || typeof item !== 'object') continue;
      const cand = item as Partial<LearnedLambdaSkill>;
      if (cand.kind !== 'FUNCTION' && cand.kind !== 'TEMPLATE') continue;
      if (typeof cand.id !== 'string' || !cand.id.trim()) continue;
      if (typeof cand.name !== 'string' || !isValidIdent(cand.name)) continue;
      if (!Array.isArray(cand.params) || !cand.params.every((p) => typeof p === 'string' && isValidIdent(p))) {
        continue;
      }
      if (typeof cand.bodyProgram !== 'string' || !cand.bodyProgram.trim()) continue;

      const bodyAst = parseLambdaProgram(cand.bodyProgram);
      if (!bodyAst) continue;

      const bindCheck = validateLambdaBindings(bodyAst, new Set(cand.params), verifiedSkills);
      if (!bindCheck.valid) continue;

      const language = cand.language === 'ar' || cand.language === 'mixed' ? cand.language : 'en';
      const origin =
        cand.origin === 'STITCH_SLEEP' || cand.origin === 'AUTOFORMALIZER' || cand.origin === 'USER'
          ? cand.origin
          : undefined;

      verifiedSkills.push({
        id: cand.id.trim().slice(0, 64),
        kind: cand.kind,
        ...(origin ? { origin } : {}),
        name: cand.name,
        params: [...cand.params],
        bodyProgram: cand.bodyProgram.trim(),
        ...(Array.isArray(cand.templateTokens)
          ? { templateTokens: cand.templateTokens.filter((t): t is string => typeof t === 'string') }
          : {}),
        sourceRaw: typeof cand.sourceRaw === 'string' ? cand.sourceRaw.slice(0, 300) : cand.bodyProgram.trim(),
        language,
        ...(typeof cand.verifiedAtStep === 'number' ? { verifiedAtStep: cand.verifiedAtStep } : {}),
      });
    }

    const verifiedHistory: string[] = [];
    const seen = new Set<string>();
    const rawHist = Array.isArray(parsed.verifiedLambdaHistory)
      ? parsed.verifiedLambdaHistory.slice(-MAX_PERSISTED_HISTORY)
      : [];
    for (const prog of rawHist) {
      if (typeof prog !== 'string') continue;
      const trimmed = prog.trim();
      if (!trimmed || seen.has(trimmed)) continue;
      if (!parseLambdaProgram(trimmed)) continue;
      seen.add(trimmed);
      verifiedHistory.push(trimmed);
    }

    const verifiedIRRules: IRRuleNode[] = [];
    const seenRuleRaw = new Set<string>();
    const rawRules = Array.isArray(parsed.synthesizedIRRules)
      ? parsed.synthesizedIRRules.slice(-MAX_PERSISTED_IR_RULES)
      : [];
    for (const r of rawRules) {
      if (!isValidPersistedIRRule(r)) continue;
      const sig = `${r.id ?? ''}:${r.rawText.trim()}`;
      if (seenRuleRaw.has(sig)) continue;
      seenRuleRaw.add(sig);
      verifiedIRRules.push(r);
    }

    const verifiedFormulaLaws: IRFormulaLawNode[] = [];
    const seenLawRaw = new Set<string>();
    const rawLaws = Array.isArray(parsed.synthesizedFormulaLaws)
      ? parsed.synthesizedFormulaLaws.slice(-MAX_PERSISTED_FORMULA_LAWS)
      : [];
    for (const fl of rawLaws) {
      if (!isValidPersistedFormulaLaw(fl)) continue;
      const sig = `${fl.id ?? ''}:${fl.rawText.trim()}`;
      if (seenLawRaw.has(sig)) continue;
      seenLawRaw.add(sig);
      verifiedFormulaLaws.push(fl);
    }

    const verifiedAttrFacts: IRAttrFactNode[] = [];
    const seenAttr = new Set<string>();
    const rawAttrFacts = Array.isArray(parsed.learnedAttrFacts)
      ? parsed.learnedAttrFacts.slice(-MAX_PERSISTED_ATTR_FACTS)
      : [];
    for (const af of rawAttrFacts) {
      if (!isValidPersistedWebAttrFact(af)) continue;
      const entKey = af.entity.kind === 'CONST' ? af.entity.key.toLowerCase() : '';
      const sig = `${af.attr}:${entKey}`;
      if (seenAttr.has(sig)) continue;
      seenAttr.add(sig);
      verifiedAttrFacts.push(af);
    }

    const verifiedEquivs: LearnedEquivalenceLink[] = [];
    const seenEq = new Set<string>();
    const rawEquivs = Array.isArray(parsed.learnedEquivalences)
      ? parsed.learnedEquivalences.slice(-MAX_PERSISTED_EQUIVALENCES)
      : [];
    for (const eq of rawEquivs) {
      if (!isValidPersistedEquivalence(eq)) continue;
      const sig = `${eq.en.toLowerCase()}|${eq.ar}`;
      if (seenEq.has(sig)) continue;
      seenEq.add(sig);
      verifiedEquivs.push(eq);
    }

    const verifiedLexicon: LearnedLexicalEntry[] = [];
    const seenLex = new Set<string>();
    const rawLex = Array.isArray(parsed.learnedLexicon)
      ? parsed.learnedLexicon.slice(-MAX_PERSISTED_LEXICON)
      : [];
    for (const lx of rawLex) {
      if (!isValidPersistedLexiconEntry(lx)) continue;
      const sig = `${lx.lemma.toLowerCase()}|${lx.pos}|${lx.ccgCategory}`;
      if (seenLex.has(sig)) continue;
      seenLex.add(sig);
      verifiedLexicon.push(lx);
    }

    return {
      learnedSkills: verifiedSkills,
      verifiedLambdaHistory: verifiedHistory,
      synthesizedIRRules: verifiedIRRules,
      synthesizedFormulaLaws: verifiedFormulaLaws,
      learnedAttrFacts: verifiedAttrFacts,
      learnedEquivalences: verifiedEquivs,
      learnedLexicon: verifiedLexicon,
    };
  } catch {
    return emptyPersistedMemory();
  }
}

export function savePersistedSkillMemory(memory: PersistedSkillMemory): void {
  if (!hasBrowserLocalStorage()) return;
  try {
    const webGroundedAttrs = (memory.learnedAttrFacts ?? [])
      .filter((af) => isValidPersistedWebAttrFact(af))
      .slice(-MAX_PERSISTED_ATTR_FACTS);
    const payload = {
      version: 1,
      learnedSkills: memory.learnedSkills.slice(-MAX_PERSISTED_SKILLS),
      verifiedLambdaHistory: memory.verifiedLambdaHistory.slice(-MAX_PERSISTED_HISTORY),
      synthesizedIRRules: (memory.synthesizedIRRules ?? []).slice(-MAX_PERSISTED_IR_RULES),
      synthesizedFormulaLaws: (memory.synthesizedFormulaLaws ?? []).slice(-MAX_PERSISTED_FORMULA_LAWS),
      learnedAttrFacts: webGroundedAttrs,
      learnedEquivalences: (memory.learnedEquivalences ?? []).slice(-MAX_PERSISTED_EQUIVALENCES),
      learnedLexicon: (memory.learnedLexicon ?? []).slice(-MAX_PERSISTED_LEXICON),
    };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore quota or private-mode errors gracefully
  }
}

export function clearPersistedSkillMemory(): void {
  if (!hasBrowserLocalStorage()) return;
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore storage errors gracefully
  }
}

export function loadAutoResearchPreference(): boolean {
  if (!hasBrowserLocalStorage()) return true;
  try {
    const raw = window.localStorage.getItem(AUTO_RESEARCH_PREF_KEY);
    if (raw === 'false') return false;
    return true;
  } catch {
    return true;
  }
}

export function saveAutoResearchPreference(enabled: boolean): void {
  if (!hasBrowserLocalStorage()) return;
  try {
    window.localStorage.setItem(AUTO_RESEARCH_PREF_KEY, enabled ? 'true' : 'false');
  } catch {
    // Ignore storage errors gracefully
  }
}
