/**
 * executableRuleComposer.ts — STUB (2026-12-28)
 *
 * This module was imported by dialogue.ts, livingReasoningTrace.ts, and
 * TestsKbDrawer.tsx but never committed to the repository, so a fresh
 * clone could not start the engine or the app.
 *
 * This stub restores runnability WITHOUT fabricating behavior:
 * - parseOpenUnseenArabicQuestion always returns null, so the fluent
 *   answer composition path in dialogue.ts never triggers and no answer
 *   is ever marked VERIFIED by this module.
 * - composeAndSynthesizeFluentArabicAnswer throws if called directly,
 *   rather than forging a ProofCertificate (the TCB brand in
 *   proofCertificate.ts exists precisely to prevent that).
 * - compileLearnedRulesToOperators returns an empty pool.
 *
 * Replace with the real implementation when it is committed.
 */
import type { ProofCertificate } from './proofCertificate';

export type OpenUnseenQuestionKind =
  | 'WHY_CAUSE'
  | 'WHAT'
  | 'HOW'
  | 'WHEN'
  | 'WHERE'
  | 'WHO'
  | 'OTHER';

export interface OpenUnseenArabicQuestion {
  topicAr: string;
  questionKind: OpenUnseenQuestionKind;
}

export interface ExecutableOperator {
  operatorId: string;
  sourceRuleId: string;
  nameAr: string;
  nameEn: string;
  effectAr: string;
  effectEn: string;
  origin: 'BUILTIN' | 'WEB_LEARNED' | 'AUTO_LEARNED';
}

export interface ComposedGroundedSource {
  title: string;
  sourceHost: string;
  url: string;
}

export interface ComposedFluentAnswerResult {
  topicAr: string;
  synthesizedAnswerAr: string;
  executedOperators: ExecutableOperator[];
  compiledOperatorPoolCount: number;
  groundedSources: ComposedGroundedSource[];
  livingRootsUsed: string[];
  finalFluencyScore: number;
  certificate: ProofCertificate;
}

export function parseOpenUnseenArabicQuestion(
  _input: string,
): OpenUnseenArabicQuestion | null {
  return null;
}

export async function composeAndSynthesizeFluentArabicAnswer(_params: {
  questionAr: string;
  topicAr: string;
  questionKind: OpenUnseenQuestionKind;
  webArabicRules: unknown[];
  learningState: unknown;
  autoResearchEnabled: boolean;
  searchProvider?: unknown;
  tracer?: unknown;
}): Promise<ComposedFluentAnswerResult> {
  throw new Error(
    'executableRuleComposer is a stub: fluent answer composition is not implemented in this checkout.',
  );
}

export function compileLearnedRulesToOperators(
  _webArabicRules: unknown[],
  _learningState?: unknown,
): ExecutableOperator[] {
  return [];
}
