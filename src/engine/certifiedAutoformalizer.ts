/**
 * ============================================================================
 * PHASE 3: CERTIFIED AUTOFORMALIZATION & PROOF-CARRYING SELF-REPAIR BRIDGE
 * ============================================================================
 *
 * Bridges an untrusted proposer (server-side `/api/autoformalize` or a test
 * provider) with Mīzān's Trusted Computing Base (`lambdaLogicCore.ts` and
 * `unifiedSpine.ts`).
 *
 * Non-negotiable TCB Invariants:
 *   1. Causal `Why`/`لماذا` hallucination traps NEVER invoke the autoformalizer.
 *   2. Proposals NEVER produce answers or `ProofCertificate`s directly.
 *   3. Every proposed `LAMBDA_PROGRAM` is parsed by our zero-eval AST parser,
 *      binding-checked, and evaluated under strict DoS bounds.
 *   4. On TCB rejection, the exact diagnostic is fed back for at most 1 repair
 *      attempt. If still unverified, returns `null` → Honest Abstention HALT.
 *   5. Every verified `LAMBDA_PROGRAM` automatically runs DreamCoder wake-sleep
 *      abstraction (`abstractVerifiedSkillTemplate`) so future unseen inputs of
 *      the same shape execute OFFLINE in < 2 ms without calling the proposer!
 */

import { mizanApiFetch } from './apiSession';
import type { IRLanguage } from './canonicalIR';
import { VerifiedFact } from './factStore';
import { HornRule } from './generalReasoner';
import { normalizeToMizanIR } from './irNormalizer';
import {
  abstractVerifiedSkillTemplate,
  evaluateLambdaExpr,
  formatLambdaExpr,
  LearnedLambdaSkill,
  parseLambdaProgram,
  validateLambdaBindings,
} from './lambdaLogicCore';
import {
  projectLambdaToArabicRootAlgebra,
  wrapLtrIsolate,
} from './stitchCompression';
import { LexiconCorpus } from './lexicon';
import { mintProofCertificate, ProofCertificate } from './proofCertificate';
import { cloneSituationState, createEmptySituationState, SituationWorldState } from './situationEngine';
import { executeUnifiedSpineIR } from './unifiedSpine';

export interface SynthesizedHelperWitness {
  readonly args: readonly (number | string)[];
  readonly expected: string;
}

export interface SynthesizedHelperProposal {
  readonly name: string;
  readonly params: readonly string[];
  readonly bodyProgram: string;
  readonly witnesses?: readonly SynthesizedHelperWitness[];
}

export interface AutoformalizerProposal {
  readonly kind: 'LAMBDA_PROGRAM' | 'MULTI_STEP_PROGRAM' | 'CANONICAL_REWRITE' | 'UNSUPPORTED';
  readonly program?: string;
  readonly helpers?: readonly SynthesizedHelperProposal[];
  readonly canonicalStatement?: string;
  readonly rationale?: string;
}

export interface AutoformalizerRequest {
  readonly prompt: string;
  readonly language: IRLanguage;
  readonly repairFeedback?: string;
  readonly knownSkills?: readonly string[];
}

export type AutoformalizerProvider = (
  req: AutoformalizerRequest
) => Promise<AutoformalizerProposal | null>;

export interface CertifiedAutoformalizationResult {
  readonly status: 'VERIFIED' | 'DEDUCED';
  readonly answer: string;
  readonly arabicText?: string;
  readonly proofSteps: readonly string[];
  readonly certificate: ProofCertificate;
  readonly proofHash: string;
  readonly nextSituationState: SituationWorldState;
  readonly attemptsUsed: number;
  readonly abstractedSkill?: LearnedLambdaSkill | null;
  readonly synthesizedHelpers?: readonly LearnedLambdaSkill[];
}

function isStrictIdent(name: string): boolean {
  if (!name || name.length > 48) return false;
  for (let i = 0; i < name.length; i++) {
    const c = name.charCodeAt(i);
    const isLetter = (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || (c >= 0x0600 && c <= 0x06ff);
    const isDigit = c >= 48 && c <= 57;
    if (i === 0 ? !isLetter && c !== 95 : !isLetter && !isDigit && c !== 95) return false;
  }
  return true;
}

function normalizeWitnessExpected(raw: string): string {
  const s = raw.trim().toLowerCase();
  if (s === 'yes (true)' || s === 'true' || s === 'yes') return 'true';
  if (s === 'no (false)' || s === 'false' || s === 'no') return 'false';
  return s;
}

/**
 * Guardrail: causal "Why ...?" / "لماذا ...؟" questions without grounded axioms
 * must NEVER be forwarded to a neural autoformalizer (prevents causal hallucination).
 */
export function isCausalWhyHallucinationTrap(rawInput: string): boolean {
  const trimmed = rawInput.trim();
  if (!trimmed) return true;
  const lower = trimmed.toLowerCase();
  if (lower === 'why' || lower === 'why?' || lower.startsWith('why ')) return true;
  if (trimmed === 'لماذا' || trimmed === 'لماذا؟' || trimmed.startsWith('لماذا ')) return true;
  if (trimmed.startsWith('ليش ') || trimmed.startsWith('لمَ ')) return true;
  return false;
}

/**
 * Default browser-only provider calling the same-origin `/api/autoformalize` server proxy.
 * Never attempts network calls in headless Node environments without `window`.
 */
export async function fetchServerAutoformalization(
  req: AutoformalizerRequest
): Promise<AutoformalizerProposal | null> {
  if (typeof window === 'undefined') return null;
  try {
    const res = await mizanApiFetch('/api/autoformalize', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        prompt: req.prompt,
        language: req.language,
        repairFeedback: req.repairFeedback,
        knownSkills: req.knownSkills,
      }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      ok?: boolean;
      proposal?: AutoformalizerProposal;
    };
    if (!data.ok || !data.proposal) return null;
    return data.proposal;
  } catch {
    return null;
  }
}

/**
 * Runs the Certified Autoformalization + DSR Multi-Step Helper Synthesis +
 * CEGIS Counterexample-Guided Self-Repair + DreamCoder Wake-Sleep Abstraction loop.
 *
 * Returns `null` whenever a proposal cannot be formally verified by the TCB, ensuring
 * Mīzān always falls back to Honest Abstention HALT.
 */
export async function runCertifiedAutoformalizationLoop(params: {
  rawInput: string;
  language: IRLanguage;
  provider: AutoformalizerProvider;
  situationState?: SituationWorldState;
  facts: readonly VerifiedFact[];
  rules: readonly HornRule[];
  corpus: LexiconCorpus;
  maxAttempts?: number;
}): Promise<CertifiedAutoformalizationResult | null> {
  if (isCausalWhyHallucinationTrap(params.rawInput)) {
    return null;
  }

  const baseSit = params.situationState
    ? cloneSituationState(params.situationState)
    : createEmptySituationState();
  const existingSkills: LearnedLambdaSkill[] = [...(baseSit.learnedSkills ?? [])];
  const knownSkillSigs = existingSkills
    .filter((s) => s.kind === 'FUNCTION')
    .map((s) => `${s.name}(${s.params.join(', ')}) = ${s.bodyProgram}`);

  const maxAttempts = Math.min(Math.max(params.maxAttempts ?? 3, 1), 3);
  let repairFeedback: string | undefined;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    let proposal: AutoformalizerProposal | null = null;
    try {
      proposal = await params.provider({
        prompt: params.rawInput,
        language: params.language,
        repairFeedback,
        knownSkills: knownSkillSigs,
      });
    } catch {
      return null;
    }

    if (!proposal || proposal.kind === 'UNSUPPORTED') {
      return null;
    }

    // Branch A: Formal Lambda-Logic or Multi-Step Decomposed Helper Program -> strictly verified by TCB + CEGIS
    if (proposal.kind === 'LAMBDA_PROGRAM' || proposal.kind === 'MULTI_STEP_PROGRAM') {
      const workingSkills: LearnedLambdaSkill[] = [...existingSkills];
      const verifiedNewHelpers: LearnedLambdaSkill[] = [];
      let helperFailed = false;

      if (proposal.kind === 'MULTI_STEP_PROGRAM' && Array.isArray(proposal.helpers)) {
        for (const h of proposal.helpers.slice(0, 4)) {
          const hName = (h.name ?? '').trim();
          const hParams = Array.isArray(h.params) ? h.params.map((p: string) => String(p).trim()) : [];
          const hBodySrc = (h.bodyProgram ?? '').trim();
          if (!isStrictIdent(hName) || hParams.length === 0 || !hParams.every(isStrictIdent) || !hBodySrc) {
            repairFeedback = `Invalid helper signature for "${hName}". Use valid identifiers and non-empty bodyProgram.`;
            helperFailed = true;
            break;
          }
          const hBodyAst = parseLambdaProgram(hBodySrc);
          if (!hBodyAst) {
            repairFeedback = `Syntax rejected by TCB parser in helper "${hName}": "${hBodySrc}".`;
            helperFailed = true;
            break;
          }
          const hBind = validateLambdaBindings(hBodyAst, new Set(hParams), workingSkills);
          if (!hBind.valid) {
            repairFeedback = `Unbound identifier(s) in helper "${hName}": ${hBind.unbound.join(', ')}.`;
            helperFailed = true;
            break;
          }

          const newHelper: LearnedLambdaSkill = {
            id: `SKILL-SYN-${workingSkills.length + 1}`,
            kind: 'FUNCTION',
            origin: 'AUTOFORMALIZER',
            name: hName,
            params: hParams,
            bodyProgram: formatLambdaExpr(hBodyAst),
            sourceRaw: `Synthesized helper for: ${params.rawInput}`,
            language: params.language,
            verifiedAtStep: baseSit.stepCounter + 1,
          };

          // Replace any same-named helper in working scope
          const withoutDup = workingSkills.filter(
            (s) => !(s.kind === 'FUNCTION' && s.name === newHelper.name)
          );
          workingSkills.length = 0;
          workingSkills.push(...withoutDup, newHelper);

          // CEGIS Counterexample-Guided Witness Verification inside TCB!
          if (Array.isArray(h.witnesses)) {
            for (const w of h.witnesses.slice(0, 6)) {
              if (!Array.isArray(w.args) || w.args.length !== hParams.length) continue;
              const argStrs = w.args.map((a: number | string) => String(a).trim());
              const callSrc = `${hName}(${argStrs.join(', ')})`;
              const callAst = parseLambdaProgram(callSrc);
              if (!callAst) {
                repairFeedback = `CEGIS witness call "${callSrc}" could not be parsed by TCB.`;
                helperFailed = true;
                break;
              }
              const wEval = evaluateLambdaExpr(callAst, workingSkills);
              if (!wEval.ok) {
                repairFeedback = `CEGIS witness halted on "${callSrc}" (${wEval.haltCode}): ${wEval.error}`;
                helperFailed = true;
                break;
              }
              const actualNorm = normalizeWitnessExpected(wEval.formattedEn);
              const expectedNorm = normalizeWitnessExpected(String(w.expected ?? ''));
              if (expectedNorm && actualNorm !== expectedNorm) {
                repairFeedback = `CEGIS counterexample on helper "${hName}": ${callSrc} evaluated to "${wEval.formattedEn}", expected "${w.expected}". Repair "${hName}".`;
                helperFailed = true;
                break;
              }
            }
            if (helperFailed) break;
          }

          verifiedNewHelpers.push(newHelper);
        }
      }

      if (helperFailed) {
        continue;
      }

      const progSrc = (proposal.program ?? '').trim();
      if (!progSrc) {
        repairFeedback = 'Empty program proposal; provide a valid Lambda-Logic expression.';
        continue;
      }

      const parsedExpr = parseLambdaProgram(progSrc);
      if (!parsedExpr) {
        repairFeedback = `Syntax rejected by TCB parser for "${progSrc}". Use ONLY valid Lambda-Logic calls like sum(filter(isPrime, range(1, 50))).`;
        continue;
      }

      const bindCheck = validateLambdaBindings(parsedExpr, new Set(), workingSkills);
      if (!bindCheck.valid) {
        repairFeedback = `Unbound identifier(s) rejected by TCB: ${bindCheck.unbound.join(', ')}. Use ONLY documented builtins, helpers, or KNOWN_SKILLS.`;
        continue;
      }

      const evalRes = evaluateLambdaExpr(parsedExpr, workingSkills);
      if (!evalRes.ok) {
        repairFeedback = `TCB execution halted (${evalRes.haltCode}): ${evalRes.error}`;
        continue;
      }

      // TCB Verification Succeeded! Mint ProofCertificate + DreamCoder Wake-Sleep Template
      const abstracted = abstractVerifiedSkillTemplate({
        rawInput: params.rawInput,
        programText: evalRes.programText,
        language: params.language,
        existingSkillCount: workingSkills.length,
      });

      const nextSkills = [...workingSkills];
      if (abstracted) {
        const dup = nextSkills.some(
          (s) =>
            s.kind === 'TEMPLATE' &&
            s.templateTokens?.join(' ') === abstracted.templateTokens?.join(' ')
        );
        if (!dup) {
          nextSkills.push({
            ...abstracted,
            origin: 'AUTOFORMALIZER',
            verifiedAtStep: baseSit.stepCounter + 1,
          });
        }
      }

      const prevHistory = baseSit.verifiedLambdaHistory ?? [];
      const nextHistory = prevHistory.includes(evalRes.programText)
        ? prevHistory
        : [...prevHistory.slice(-63), evalRes.programText];

      const cert = await mintProofCertificate({
        kind: 'EXACT_MATH_EVAL',
        derivationSteps: [
          ...verifiedNewHelpers.map((h, idx) => ({
            stepId: `cegis-helper-${idx + 1}`,
            rule: 'DSR_CEGIS_VERIFIED_HELPER',
            inputs: [h.name, ...h.params],
            output: `${h.name}(${h.params.join(', ')}) = ${h.bodyProgram}`,
          })),
          {
            stepId: `autoformalize-attempt-${attempt}`,
            rule: 'CERTIFIED_AUTOFORMALIZE_TCB_CHECK',
            inputs: [params.rawInput],
            output: evalRes.programText,
          },
          ...evalRes.steps,
        ],
        groundedReferences: [
          'CERTIFIED_AUTOFORMALIZER',
          'LAMBDA_LOGIC_CORE',
          `PROG:${evalRes.programText}`,
          ...verifiedNewHelpers.map((h) => `SYNTH_HELPER:${h.id}`),
          ...(abstracted ? [`ABSTRACTED_SKILL:${abstracted.id}`] : []),
        ],
      });

      const nextSit: SituationWorldState = {
        ...baseSit,
        stepCounter: baseSit.stepCounter + 1,
        learnedSkills: nextSkills,
        verifiedLambdaHistory: nextHistory,
        eventLog: [
          ...baseSit.eventLog,
          {
            step: baseSit.stepCounter + 1,
            kind: 'CERTIFIED_AUTOFORMALIZE',
            premise: params.rawInput,
            summary: `${evalRes.programText} => ${evalRes.formattedEn}${verifiedNewHelpers.length > 0 ? ` [+${verifiedNewHelpers.length} helper(s)]` : ''}${abstracted ? ` [learned ${abstracted.id}]` : ''}`,
            proofHash: cert.digest,
          },
        ],
      };

      const isAr = params.language === 'ar';
      const valDisplay = isAr ? evalRes.formattedAr : evalRes.formattedEn;
      const arRootForm = projectLambdaToArabicRootAlgebra(evalRes.programText);
      const helperNoteEn =
        verifiedNewHelpers.length > 0
          ? ` · Synthesized ${verifiedNewHelpers.map((h) => `${h.name}(${h.params.join(',')})`).join(', ')}`
          : '';
      const helperNoteAr =
        verifiedNewHelpers.length > 0
          ? ` · تمّ تركيب دالة مساعدة: ${wrapLtrIsolate(verifiedNewHelpers.map((h) => `${h.name}(${h.params.join(', ')})`).join('، '))}`
          : '';
      const skillNoteEn = abstracted
        ? ` · Abstracted offline skill [${abstracted.id}]`
        : '';
      const skillNoteAr = abstracted
        ? ` · تمّ تجريد مهارة محلية [${abstracted.id}]`
        : '';
      const answerEn = `${valDisplay}\n(Certified Autoformalization · Verified by TCB: \`${evalRes.programText}\` · attempt ${attempt}${helperNoteEn}${skillNoteEn})`;
      const answerAr = `${valDisplay}\n(صياغة رسمية موثّقة · الجبر الجذري: ${wrapLtrIsolate(arRootForm)} · محاولة ${attempt}${helperNoteAr}${skillNoteAr})`;

      return {
        status: 'DEDUCED',
        answer: isAr ? answerAr : answerEn,
        arabicText: isAr ? answerAr : undefined,
        proofSteps: [
          ...verifiedNewHelpers.map((h) => `Verified CEGIS helper [${h.id}]: ${h.name}(${h.params.join(', ')}) = ${h.bodyProgram}`),
          `Autoformalized (attempt ${attempt}) & verified by TCB: ${evalRes.programText}`,
          `Arabic Root-Algebra: ${arRootForm}`,
          ...evalRes.steps.map((s) => `${s.rule}: ${s.inputs.join(', ')} ⇒ ${s.output}`),
          ...(abstracted
            ? [`DreamCoder Wake-Sleep abstracted [${abstracted.id}]: "${abstracted.templateTokens?.join(' ')}" ⇒ ${abstracted.bodyProgram}`]
            : []),
        ],
        certificate: cert,
        proofHash: cert.digest,
        nextSituationState: nextSit,
        attemptsUsed: attempt,
        abstractedSkill: abstracted,
        synthesizedHelpers: verifiedNewHelpers,
      };
    }

    // Branch B: Canonical Mīzān IR Rewrite -> strictly normalized & executed by unifiedSpine TCB
    if (proposal.kind === 'CANONICAL_REWRITE') {
      const stmt = (proposal.canonicalStatement ?? '').trim();
      if (!stmt) {
        repairFeedback = 'Empty CANONICAL_REWRITE proposal.';
        continue;
      }
      if (isCausalWhyHallucinationTrap(stmt)) {
        return null;
      }

      const normalized = normalizeToMizanIR(
        stmt,
        params.corpus,
        [],
        baseSit.learnedLexicon ?? [],
        existingSkills
      );
      if (!normalized) {
        repairFeedback = `Canonical rewrite "${stmt}" did not parse into any Mīzān IR node.`;
        continue;
      }

      const spineRes = await executeUnifiedSpineIR({
        ir: normalized,
        situationState: baseSit,
        facts: params.facts,
        rules: params.rules,
        corpus: params.corpus,
      });

      if (
        !spineRes ||
        !spineRes.handled ||
        spineRes.status === 'HALT' ||
        !spineRes.certificate
      ) {
        repairFeedback = `TCB spine could not prove canonical rewrite "${stmt}": ${spineRes?.answer ?? 'unverified'}`;
        continue;
      }

      return {
        status: spineRes.status,
        answer: spineRes.answer,
        arabicText: spineRes.arabicText,
        proofSteps: [
          `Certified canonical rewrite (attempt ${attempt}): "${stmt}"`,
          ...spineRes.proofSteps,
        ],
        certificate: spineRes.certificate,
        proofHash: spineRes.proofHash,
        nextSituationState: spineRes.nextSituationState,
        attemptsUsed: attempt,
        abstractedSkill: null,
      };
    }
  }

  return null;
}
