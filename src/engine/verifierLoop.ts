import type { LexiconCorpus } from './lexicon';
import { composeClauseProof, type ClauseCompositionResult } from './clauseProof';
import { generateRootFamily, parseRootSeed, type RootFamilyEntry } from './rootFamily';
import { growOpenWorldAnswer, type GroundedGrowth, type SoilFetcher } from './groundedGrowth';
import { compileSoilClaims, parseSoilGoal, solveSoilGoal, type SoilAtom, type SoilSolveResult } from './soilIr';
import { parseDocumentClaims } from './clauseParser';
import { analyzeTabayyun, type TabayyunReport } from './tabayyun';
import { looksLikeExactQuery, solveExactSystem, type ExactSolveResult } from './exactAlgebraSolver';
import {
  compareMeaning, parseCompareMeaningRequest, rewriteWithProof,
  type EquivalenceResult, type RewriteProof,
} from './roundTripEquivalence';
import { atomsFromClauseProof } from './beamAtoms';
import { buildApprovalCard, type ApprovalCard } from './omnideskVerifier';
import { compressSchema, instantiateSchema, planToGoal, reviseBeliefs, type RevisionReport, type Schema, type Transition } from './awzanAlgebra';
import { compileSpec, looksLikeSpec, type CompiledSpec } from './specCompiler';
import {
  adaptExistingRepo,
  compileSystem,
  looksLikeSystem,
  type AdaptedRepo,
  type CompiledSystem,
  type EmittedFile,
} from './systemCompiler';
import {
  composeFluentTextFromRoot,
  composeFluentTextFromSoilAtoms,
  parseAlgebraicTextRequest,
  runAlgebraicTextGeneration,
  type AlgebraicTextBundle,
} from './algebraicTextGenerator';
import {
  parseUnifiedPipelineRequest, runUnifiedPipeline,
  type UnifiedPipelineResult,
} from './unifiedPipeline';

/**
 * Verifier loop — bigger-picture transfer of the crossed algebra.
 *
 * Finite rules/algebra live in the engine; knowledge grows through web
 * soil. Soil proposes, algebra checks structure, Mohamed verifies.
 * A packet is never a truth claim: growth + partial proof + named
 * unresolved + one choice. The verifier's choice becomes the next
 * seed; it does not retroactively verify the growth it came from.
 */
export interface VerifierChoice {
  id: string;
  label: string;
  /** Seed text fed to the next growth round if chosen. */
  nextSeed: string;
}

export interface VerifierPacket {
  seed: string;
  /**
   * Clean standard-AI-style prose answer shown first in chat.
   * Mechanism (chunks, coverage, sources, unresolved, verified:false)
   * lives in the collapsed card, not in this text. Still unverified
   * growth — the card and a small marker carry that honesty.
   */
  prose: string;
  /** Unverified growth material for the verifier. Never empty. */
  growth: string;
  partialProof: ClauseCompositionResult | null;
  family: RootFamilyEntry[];
  soil: GroundedGrowth | null;
  soilAtoms: SoilAtom[];
  reasoning: SoilSolveResult | null;
  schema: Schema | null;
  revision: RevisionReport | null;
  plan: { path: Transition[]; reached: boolean; missing: string[]; verified: false } | null;
  schemaInstance: SoilAtom[];
  /** OmniDesk command-spec approval card, when the seed is a command. */
  commandCard: ApprovalCard | null;
  /** Mīzān Coding compiled spec (audit+code+tests in card), when seed is a spec. */
  specCode: CompiledSpec | null;
  /** Mīzān Coding multi-entity system (project tree in card). */
  systemCode: CompiledSystem | null;
  /** Mīzān Coding adapted existing repo (Prisma / OpenAPI / TS + merged rules). */
  adaptedRepo?: AdaptedRepo | null;
  /** Original schema files + rules for live server-side verification of an adapted repo. */
  adaptSource?: { existingFiles: EmittedFile[]; rulesSpec: string } | null;
  /** Pure algorithmic Arabic-core fluent text generation bundle (5 Balagha registers, AR + EN). */
  algebraicText?: AlgebraicTextBundle | null;
  /** Tabayyun multi-source partition of soil atoms (unverified). */
  tabayyun?: TabayyunReport | null;
  /** Exact rational/dimensional/temporal solver result (unverified). */
  exactAlgebra?: ExactSolveResult | null;
  /** Round-trip meaning-preservation check (unverified). */
  roundTrip?: EquivalenceResult | null;
  /** Self-verifying rewrite proof across 5 Balagha registers (unverified). */
  rewriteProof?: RewriteProof | null;
  /** Unified 4-pillar pipeline (explicit Unified:/وحّد: route only, unverified). */
  unified?: UnifiedPipelineResult | null;
  unresolved: string[];
  choices: VerifierChoice[];
  /** Soil/growth never marks anything verified. */
  verified: false;
  sources: string[];
}

export async function buildVerifierPacket(
  seed: string,
  corpus: LexiconCorpus,
  soilFetcher?: SoilFetcher,
  priorSoilAtoms: readonly SoilAtom[] = [],
): Promise<VerifierPacket> {
  // Explicit unified route only (prefix or multi-source+spec); it never
  // hijacks the lone spec/exact/root/compare routes below.
  const unifiedReq = parseUnifiedPipelineRequest(seed);
  const unified = unifiedReq ? runUnifiedPipeline(unifiedReq) : null;
  const isCodingSeed = !unified && (looksLikeSystem(seed) || looksLikeSpec(seed));
  const compareReq = !unified && !isCodingSeed ? parseCompareMeaningRequest(seed) : null;
  const roundTrip = compareReq ? compareMeaning(compareReq.source, compareReq.target) : null;
  const exactAlgebra = !unified && !isCodingSeed && !compareReq && looksLikeExactQuery(seed) ? solveExactSystem(seed) : null;
  const seedWordCount = seed.trim().split(/\s+/).filter(Boolean).length;
  // A pasted long document that merely contains a URL is a document,
  // not a direct-URL fetch turn (builder e2dc0a1 regression: hugeDoc).
  const hasPublicUrl = seedWordCount < 60 && /https?:\/\/[^\s<>"'`)\]]+/i.test(seed);
  const isExplicitArabicWebQuery = /^(?:لماذا|ابحث\s+عن|ابحث\s+في\s+الويب|اقرأ\s+الرابط|افتح\s+الرابط)\b/.test(seed.trim());
  const algebraicTextReq = !unified && !isCodingSeed && !compareReq && !exactAlgebra && !hasPublicUrl ? parseAlgebraicTextRequest(seed) : null;
  const algebraicTextRun = algebraicTextReq ? runAlgebraicTextGeneration(algebraicTextReq, corpus) : null;
  const root = !unified && !isCodingSeed && !hasPublicUrl && (algebraicTextReq?.root ?? parseRootSeed(seed) ?? seed.match(/^([\u0621-\u064A])[-ـ]([\u0621-\u064A])[-ـ]([\u0621-\u064A])$/))
    ? (algebraicTextReq?.root ?? parseRootSeed(seed) ?? seed.replace(/ـ/g, '-'))
    : null;
  const family = root ? generateRootFamily(root, corpus) : [];
  const wordCount = seed.trim().split(/\s+/).filter(Boolean).length;
  const isDocument = !unified && !isCodingSeed && !compareReq && !exactAlgebra && !hasPublicUrl && !algebraicTextReq && wordCount >= 60 && !/^---\s*\n[\s\S]*?\n---/.test(seed.trim()) && !seed.trim().endsWith('?') && !seed.trim().endsWith('؟');
  const isArabicSentence = !unified && !isCodingSeed && !compareReq && !exactAlgebra && !hasPublicUrl && !algebraicTextReq && !isExplicitArabicWebQuery && !isDocument && /[\u0621-\u064A]/.test(seed) && wordCount >= 3 && !root;
  const partialProof = isArabicSentence ? composeClauseProof(seed, corpus) : null;
  const soil = !unified && !isCodingSeed && !compareReq && !exactAlgebra && !algebraicTextReq && soilFetcher ? await growOpenWorldAnswer(seed, soilFetcher) : null;
  const documentAtoms = isDocument ? parseDocumentClaims(seed, 'pasted document', 'STRUCTURED') : [];
  const beamAtoms = partialProof ? atomsFromClauseProof(partialProof, 'beam reading', 'STRUCTURED') : [];
  const soilAtoms = algebraicTextRun?.atoms.length
    ? algebraicTextRun.atoms
    : documentAtoms.length
      ? documentAtoms
      : soil?.claims.length
        ? compileSoilClaims(soil.claims, soil.sources[0] ?? 'web soil', 'WEB_PROSE', corpus)
        : beamAtoms;
  // compileSpec never throws (malformed spec -> audit error packet);
  // the try/catch is belt-and-braces so a spec seed can never crash a turn.
  let specCode: CompiledSpec | null = null;
  let systemCode: CompiledSystem | null = null;
  if (!unified && looksLikeSystem(seed)) { try { systemCode = compileSystem(seed); } catch { systemCode = null; } }
  else if (!unified && looksLikeSpec(seed)) { try { specCode = compileSpec(seed); } catch { specCode = null; } }
  const commandCard0 = !unified && !isCodingSeed && !compareReq && !exactAlgebra && !algebraicTextReq ? buildApprovalCard(seed) : null;
  const commandCard = commandCard0 && ['SPECIFIED','PARTIAL','BLOCKED'].includes(commandCard0.spec.status) ? commandCard0 : null;
  const goal = !unified && !isCodingSeed && !compareReq && !exactAlgebra && !algebraicTextReq ? parseSoilGoal(seed) : null;
  const reasoning = goal && priorSoilAtoms.length ? solveSoilGoal(goal, priorSoilAtoms) : null;
  const algebraicText: AlgebraicTextBundle | null = unified ? null :
    algebraicTextRun?.bundle ??
    (root
      ? composeFluentTextFromRoot(root, corpus, { preferredLanguage: 'bilingual', preferredRegister: 'neutral' })
      : !isCodingSeed && soilAtoms.length > 0
        ? composeFluentTextFromSoilAtoms(soilAtoms, {
            reasoning,
            corpus,
            mode: 'SOIL_DISCOURSE',
            preferredLanguage: /[\u0600-\u06FF]/.test(seed) ? 'ar' : 'en',
          })
        : null);
  // Live wiring: revision of prior beliefs by new soil, planning to the
  // goal's resultant state, schema transfer to seed-named entities.
  const revision = !isCodingSeed && priorSoilAtoms.length && soilAtoms.length ? reviseBeliefs(priorSoilAtoms, soilAtoms) : null;
  const plan = goal && priorSoilAtoms.length
    ? planToGoal(priorSoilAtoms, `resultant(${goal.args[goal.args.length - 1]})`) : null;
  const schema0 = !isCodingSeed
    ? (soilAtoms.length ? compressSchema(soilAtoms) : (priorSoilAtoms.length ? compressSchema(priorSoilAtoms) : null))
    : null;
  const transfer = !isCodingSeed ? seed.match(/apply (?:the )?schema to ([a-z]+)(?: and ([a-z]+))?/i) : null;
  const schemaInstance = schema0 && transfer
    ? instantiateSchema(schema0, { '?x1': transfer[1].toLowerCase(), '?x2': (transfer[2] ?? transfer[1]).toLowerCase() }) : [];

  const unresolved = [
    ...(unified?.furqanQuestions.map((f) => f.questionEn) ?? []),
    ...(unified?.unknowns ?? []),
    ...(partialProof?.unresolvedClauses ?? []),
    ...(partialProof?.clauses.flatMap((c) => c.unresolved) ?? []),
    ...(soil?.unresolved ?? []),
  ].filter((v, i, a) => a.indexOf(v) === i);

  const growthParts: string[] = [];
  if (unified) growthParts.push(`Unified 4-pillar pipeline (unverified):\n${unified.traceEn.join('\n')}`);
  if (family.length) {
    growthParts.push(
      `Family of ${root} (unverified growth): ` +
        family.slice(0, 15).map((f) => `${f.word}${f.attested ? ' ✓attested' : ''}`).join('، '),
    );
  }
  if (partialProof) growthParts.push(`Partial proof: ${partialProof.composedReading}`);
  if (soil) growthParts.push(soil.text);
  if (documentAtoms.length) growthParts.push(`Document atoms (unverified): ${documentAtoms.slice(0, 40).map((a) => `${a.predicate}(${a.args.join(', ')}) [${a.root}/${a.wazn}]`).join('; ')}`);
  else if (soilAtoms.length) growthParts.push(`Soil atoms (unverified): ${soilAtoms.map((a) => `${a.predicate}(${a.args.join(', ')}) [${a.root}/${a.wazn}]`).join('; ')}`);
  if (systemCode) growthParts.push(`System audit (unverified): ${systemCode.audit.contradictions.length} contradiction(s), ${systemCode.files.length} generated file(s). Project tree in card.`);
  if (specCode) growthParts.push(`Spec audit (unverified): ${specCode.audit.contradictions.length} contradiction(s), ${specCode.audit.questions.length} abduced question(s). Code+tests in card.`);
  if (exactAlgebra) growthParts.push(`Exact algebra (unverified): ${exactAlgebra.status}; trace ${exactAlgebra.trace.length} step(s) in card.`);
  if (roundTrip) growthParts.push(`Round-trip equivalence (unverified): equivalent=${roundTrip.equivalent}, semanticDiff=${roundTrip.semanticDiff}; diffs in card.`);
  const rewriteProof = algebraicText ? rewriteWithProof(algebraicText) : null;
  if (rewriteProof) growthParts.push(`Rewrite proof (unverified): semanticDiff=${rewriteProof.semanticDiff} across 5 registers; per-register diffs in card.`);
  if (reasoning) growthParts.push(`Reasoning over soil atoms (unverified): ${reasoning.status} ${reasoning.explanation || reasoning.abduction?.question || ''}`);
  if (!growthParts.length) {
    // Never give nothing: name the seed and what is unresolved.
    growthParts.push(`Growth (unverified): seed "${seed}" received; no derivation yet.`);
    if (!unresolved.length) unresolved.push(seed);
  }

  const choices: VerifierChoice[] = [];
  if (reasoning?.abduction) choices.push({ id: 'abduct:lookup', label: `Fetch missing premise: ${reasoning.abduction.lookupQuery}`, nextSeed: `Why does ${reasoning.abduction.lookupQuery} happen?` });
  for (const u of unresolved.slice(0, 3)) {
    choices.push({ id: `seed:${u}`, label: `Grow from unresolved: ${u}`, nextSeed: u });
  }
  for (const f of family.filter((x) => x.attested).slice(0, 2)) {
    choices.push({ id: `family:${f.word}`, label: `Seed sentence from ${f.word}`, nextSeed: f.word });
  }
  if (!choices.length && !isCodingSeed) {
    choices.push({ id: 'reseed', label: 'Seed a root (e.g. ك-ت-ب) or a why-question for web soil', nextSeed: seed });
  }

  // Clean prose answer, standard AI chat style. No mechanism jargon:
  // no verified:false, no chunk/coverage/status vocabulary. The
  // collapsed card carries all of that, plus the unverified marker.
  const proseParts: string[] = [];
  if (unified) proseParts.push(/وحّد|وحد|المسار الموح/.test(seed) ? unified.summaryAr : unified.summaryEn);
  if (exactAlgebra) proseParts.push(/[؀-ۿ]/.test(seed) ? exactAlgebra.proseAr : exactAlgebra.prose);
  if (roundTrip) proseParts.push(/[؀-ۿ]/.test(seed) ? roundTrip.summaryAr : roundTrip.summaryEn);
  if (systemCode) proseParts.push(systemCode.prose);
  if (specCode) proseParts.push(specCode.prose);
  if (algebraicTextRun) {
    proseParts.push(algebraicTextRun.prose);
  } else if (family.length) {
    const attested = family.filter((f) => f.attested).length;
    const sample = algebraicText?.registers[algebraicText.defaultRegister];
    proseParts.push(
      `From the root ${root}, the pattern family grows ${family.length} forms: ` +
        `${family.slice(0, 15).map((f) => f.word).join('، ')}.\n\n` +
        `${attested} of these are attested in the lexicon; the rest are regular ` +
        `derivations from the same root-and-pattern rules.` +
        (sample ? `\n\n${sample.arabicText}\n${sample.englishText}` : ''),
    );
  }
  if (partialProof) {
    const proven = partialProof.clauses.filter((c) => c.status === 'DISAMBIGUATED').length;
    proseParts.push(
      `Here's my reading:\n\n${partialProof.composedReading}\n\n` +
        (proven === partialProof.clauses.length
          ? `Each piece of the sentence checks out on its own; the whole is yours to verify.`
          : `I could fully check ${proven} of ${partialProof.clauses.length} pieces of this ` +
            `sentence; the bracketed parts are my best reading, for you to verify.`),
    );
  }
  if (documentAtoms.length) {
    const topics = [...new Set(documentAtoms.flatMap((a) => a.args))].slice(0, 5).map((t) => t.replace(/_/g, ' '));
    proseParts.push(`I've absorbed your document — ${documentAtoms.length} statements about ${topics.join(', ')}. Ask me about any of them and I'll reason from what you pasted; the details are in the card below, for you to verify.`);
  }
  if (reasoning) {
    proseParts.push(reasoning.status === 'UNPROVED'
      ? reasoning.abduction!.question
      : reasoning.status === 'PROVED_FALSE'
        ? `No — that contradicts what we gathered earlier. Still yours to verify.`
        : `Yes — that follows from what we gathered earlier. Still yours to verify.`);
  } else if (soil?.claims.length) {
    proseParts.push(soil.claims.join(' '));
  } else if (soil) {
    proseParts.push(
      `I couldn't find grounded material for that yet — the seed terms are ` +
        `${unresolved.join(', ') || seed}. Try seeding a root or a narrower question.`,
    );
  }
  if (commandCard && !family.length && !partialProof && !documentAtoms.length) proseParts.push(commandCard.prose);
  if (!proseParts.length) {
    proseParts.push(
      `I don't have a derivation for "${seed}" yet. Seed a root like ك-ت-ب, ` +
        `or ask a why-question and I'll grow an answer from web soil.`,
    );
  }

  return {
    seed,
    prose: proseParts.join('\n\n'),
    growth: growthParts.join('\n'),
    partialProof,
    family,
    soil,
    soilAtoms,
    reasoning,
    schema: schema0,
    revision,
    plan,
    schemaInstance,
    commandCard,
    specCode,
    systemCode,
    algebraicText,
    tabayyun: soilAtoms.length ? analyzeTabayyun(soilAtoms) : null,
    exactAlgebra,
    roundTrip,
    rewriteProof,
    unified,
    unresolved,
    choices,
    verified: false,
    sources: soil?.sources ?? (unifiedReq?.sources?.map((s) => s.name ?? s.source ?? '').filter(Boolean) ?? []),
  };
}

/** Verifier choice -> next seed. Choice seeds growth; it verifies nothing. */
export function applyVerifierChoice(packet: VerifierPacket, choiceId: string): string | null {
  return packet.choices.find((c) => c.id === choiceId)?.nextSeed ?? null;
}

/** Build a VerifierPacket for an existing-repo adaptation turn (Prisma / OpenAPI / TS + rules). */
export function buildAdaptedRepoPacket(
  existingFiles: EmittedFile[],
  rulesSpec: string,
  label = 'Adapt existing schema'
): VerifierPacket {
  const adapted = adaptExistingRepo(existingFiles, rulesSpec);
  return {
    seed: label,
    prose: adapted.prose,
    growth: `Adapted existing schema (${adapted.ingested.join(', ') || 'none'}): ${adapted.added.length} added, ${adapted.kept.length} kept, ${adapted.conflicts.length} conflict(s).`,
    partialProof: null,
    family: [],
    soil: null,
    soilAtoms: [],
    reasoning: null,
    schema: null,
    revision: null,
    plan: null,
    schemaInstance: [],
    commandCard: null,
    specCode: null,
    systemCode: null,
    adaptedRepo: adapted,
    adaptSource: { existingFiles, rulesSpec },
    unresolved: [],
    choices: [],
    verified: false,
    sources: [],
  };
}
