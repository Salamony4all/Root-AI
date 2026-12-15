/**
 * ============================================================================
 * PHASE 3: SERVER-SIDE CERTIFIED AUTOFORMALIZER SERVICE (OUTSIDE THE TCB)
 * ============================================================================
 *
 * Translates novel natural-language phrasing (EN or AR) into either:
 *   1. A pure-functional Mīzān Lambda-Logic program (`LAMBDA_PROGRAM`), OR
 *   2. A canonical Mīzān IR statement (`CANONICAL_REWRITE`), OR
 *   3. `UNSUPPORTED` when the request is open-world trivia, causal "why"
 *      speculation, opinion, or non-verifiable prose.
 *
 * NON-NEGOTIABLE SECURITY & TCB INVARIANT:
 *   - Runs strictly server-side (`GEMINI_API_KEY` never leaves the server).
 *   - NEVER returns a final answer or a ProofCertificate.
 *   - Every proposed program is parsed and executed strictly inside Mīzān's
 *     symbolic Trusted Computing Base (`lambdaLogicCore.ts` / `unifiedSpine.ts`).
 */

import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

export interface ServerAutoformalizeInput {
  readonly prompt: string;
  readonly language?: 'ar' | 'en' | 'mixed';
  readonly repairFeedback?: string;
  readonly knownSkills?: readonly string[];
}

export interface ServerSynthesizedHelper {
  readonly name: string;
  readonly params: readonly string[];
  readonly bodyProgram: string;
  readonly witnesses?: readonly { readonly args: readonly (number | string)[]; readonly expected: string }[];
}

export interface ServerAutoformalizeProposal {
  readonly kind: 'LAMBDA_PROGRAM' | 'MULTI_STEP_PROGRAM' | 'CANONICAL_REWRITE' | 'UNSUPPORTED';
  readonly program?: string;
  readonly helpers?: readonly ServerSynthesizedHelper[];
  readonly canonicalStatement?: string;
  readonly rationale?: string;
}

export interface ServerAutoformalizeOutcome {
  readonly ok: boolean;
  readonly status: number;
  readonly unavailable?: boolean;
  readonly proposal?: ServerAutoformalizeProposal;
  readonly error?: string;
}

const MAX_PROMPT_LEN = 600;
const MAX_FEEDBACK_LEN = 400;
const MAX_KNOWN_SKILLS = 20;

const SYSTEM_INSTRUCTION = `You are a strict formalization compiler for the Mīzān deterministic verification engine.
You NEVER compute final answers and NEVER fabricate facts. You ONLY translate verifiable computational, mathematical, sequence, list, counting, statistics, number-theory, or logical-rule requests into ONE of:

1. kind = "LAMBDA_PROGRAM": a pure functional expression using ONLY these built-in functions:
   - Sequences: range(start, end) or range(start, end, step), map(fn, list), filter(pred, list), fold(fn, init, list), sort(list, descBool), reverse(list), unique(list), length(list), count(list), take(n, list), drop(n, list), concat(a, b), head(list), last(list)
   - Aggregators: sum(list), prod(list), min(list), max(list), avg(list), median(list)
   - Arithmetic & comparisons: add(a,b), sub(a,b), mul(a,b), div(a,b), idiv(a,b), mod(a,b), pow(a,b), neg(a), abs(a), gt(a,b), lt(a,b), gte(a,b), lte(a,b), eq(a,b), neq(a,b), and(a,b), or(a,b), not(a)
    - Number theory & unary ops: isEven(n), isOdd(n), isPrime(n), isPositive(n), isNegative(n), firstPrimes(n), factors(n), primeFactors(n), gcd(a,b), lcm(a,b), fib(n), fact(n), square(x), cube(x), double(x), triple(x), half(x), sqrt(x), isqrt(n), icbrt(n)
   - Special forms: lambda(x, body), let(name, val, body), if(cond, thenExpr, elseExpr)
   - List literals: [1, 2, 3]
   - Any user-defined skill listed in KNOWN_SKILLS.

   Examples:
   - "Give me the squares of multiples of 3 up to 15" -> map(square, filter(lambda(x, eq(mod(x, 3), 0)), range(1, 15)))
   - "How many numbers from 1 to 100 are divisible by 7?" -> count(filter(lambda(x, eq(mod(x, 7), 0)), range(1, 100)))
   - "Sum the cubes of the first 5 odd numbers" -> sum(map(cube, take(5, filter(isOdd, range(1, 20)))))

2. kind = "MULTI_STEP_PROGRAM": when a novel task benefits from decomposing into reusable named helper function(s) (e.g. leap years, unit conversions, geometry, combinatorics), return BOTH:
   - helpers: [{ name, params, bodyProgram, witnesses: [{ args: [...], expected: "..." }] }]
   - program: main Lambda-Logic expression calling those helpers!
   Example ("how many leap years between 2000 and 2050?"):
   - helpers: [{ name: "isLeap", params: ["y"], bodyProgram: "or(eq(mod(y, 400), 0), and(eq(mod(y, 4), 0), neq(mod(y, 100), 0)))", witnesses: [{ args: ["2000"], expected: "true" }, { args: ["1900"], expected: "false" }, { args: ["2024"], expected: "true" }] }]
   - program: "count(filter(isLeap, range(2000, 2050)))"

3. kind = "CANONICAL_REWRITE": rewrite a clear mathematical equation or universal rule into canonical form such as "Solve 2*x + 5 = 19" or "All X are Y".

4. kind = "UNSUPPORTED": return UNSUPPORTED for causal "why" questions, historical/encyclopedic trivia, opinions, creative writing, greetings, or anything that cannot be proved by pure formal computation or logical axioms.`;

const RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    kind: {
      type: Type.STRING,
      enum: ['LAMBDA_PROGRAM', 'MULTI_STEP_PROGRAM', 'CANONICAL_REWRITE', 'UNSUPPORTED'],
    },
    program: {
      type: Type.STRING,
      description: 'Pure Mīzān Lambda-Logic expression when kind is LAMBDA_PROGRAM or MULTI_STEP_PROGRAM.',
    },
    helpers: {
      type: Type.ARRAY,
      description: 'Reusable helper functions when kind is MULTI_STEP_PROGRAM.',
      items: {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING },
          params: { type: Type.ARRAY, items: { type: Type.STRING } },
          bodyProgram: { type: Type.STRING },
          witnesses: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                args: { type: Type.ARRAY, items: { type: Type.STRING } },
                expected: { type: Type.STRING },
              },
              required: ['args', 'expected'],
            },
          },
        },
        required: ['name', 'params', 'bodyProgram'],
      },
    },
    canonicalStatement: {
      type: Type.STRING,
      description: 'Canonical Mīzān IR statement when kind is CANONICAL_REWRITE.',
    },
    rationale: {
      type: Type.STRING,
      description: 'One short sentence explaining the formalization choice.',
    },
  },
  required: ['kind'],
};

function getConfiguredApiKey(): string | null {
  const key = (process.env.GEMINI_API_KEY ?? '').trim();
  if (!key || key === 'MY_GEMINI_API_KEY') return null;
  return key;
}

export async function runServerAutoformalize(
  rawInput: ServerAutoformalizeInput
): Promise<ServerAutoformalizeOutcome> {
  const prompt = typeof rawInput.prompt === 'string' ? rawInput.prompt.trim() : '';
  if (!prompt || prompt.length > MAX_PROMPT_LEN) {
    return {
      ok: false,
      status: 400,
      error: `Provide a non-empty prompt up to ${MAX_PROMPT_LEN} characters.`,
    };
  }

  const repairFeedback =
    typeof rawInput.repairFeedback === 'string'
      ? rawInput.repairFeedback.trim().slice(0, MAX_FEEDBACK_LEN)
      : '';

  const knownSkills = Array.isArray(rawInput.knownSkills)
    ? rawInput.knownSkills
        .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
        .slice(0, MAX_KNOWN_SKILLS)
        .map((s) => s.trim().slice(0, 100))
    : [];

  const apiKey = getConfiguredApiKey();
  if (!apiKey) {
    return {
      ok: false,
      status: 503,
      unavailable: true,
      error: 'Server autoformalizer is unavailable (GEMINI_API_KEY not configured).',
    };
  }

  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

    const userSections: string[] = [`USER_INPUT: ${prompt}`];
    if (knownSkills.length > 0) {
      userSections.push(`KNOWN_SKILLS: ${knownSkills.join('; ')}`);
    }
    if (repairFeedback) {
      userSections.push(
        `PREVIOUS_TCB_REJECTION_FEEDBACK (fix this exact error in your new proposal): ${repairFeedback}`
      );
    }

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: userSections.join('\n'),
      config: {
        systemInstruction: SYSTEM_INSTRUCTION,
        responseMimeType: 'application/json',
        responseSchema: RESPONSE_SCHEMA,
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      },
    });

    const text = (response.text ?? '').trim();
    if (!text) {
      return {
        ok: false,
        status: 502,
        error: 'Autoformalizer returned an empty response.',
      };
    }

    const parsed = JSON.parse(text) as Partial<ServerAutoformalizeProposal>;
    if (
      parsed.kind !== 'LAMBDA_PROGRAM' &&
      parsed.kind !== 'MULTI_STEP_PROGRAM' &&
      parsed.kind !== 'CANONICAL_REWRITE' &&
      parsed.kind !== 'UNSUPPORTED'
    ) {
      return {
        ok: false,
        status: 502,
        error: 'Autoformalizer returned an unrecognized proposal kind.',
      };
    }

    const sanitizedHelpers: ServerSynthesizedHelper[] | undefined =
      parsed.kind === 'MULTI_STEP_PROGRAM' && Array.isArray(parsed.helpers)
        ? parsed.helpers.slice(0, 4).map((h: Partial<ServerSynthesizedHelper>) => ({
            name: typeof h?.name === 'string' ? h.name.trim().slice(0, 48) : '',
            params: Array.isArray(h?.params)
              ? h.params.slice(0, 4).map((p: unknown) => String(p).trim().slice(0, 32))
              : [],
            bodyProgram: typeof h?.bodyProgram === 'string' ? h.bodyProgram.trim().slice(0, 600) : '',
            ...(Array.isArray(h?.witnesses)
              ? {
                  witnesses: h.witnesses.slice(0, 6).map((w: { args?: readonly unknown[]; expected?: unknown }) => ({
                    args: Array.isArray(w?.args)
                      ? w.args.slice(0, 4).map((a: unknown) => String(a).trim().slice(0, 32))
                      : [],
                    expected:
                      typeof w?.expected === 'string'
                        ? w.expected.trim().slice(0, 64)
                        : String(w?.expected ?? '').slice(0, 64),
                  })),
                }
              : {}),
          }))
        : undefined;

    return {
      ok: true,
      status: 200,
      proposal: {
        kind: parsed.kind,
        program: typeof parsed.program === 'string' ? parsed.program.trim().slice(0, 800) : undefined,
        ...(sanitizedHelpers ? { helpers: sanitizedHelpers } : {}),
        canonicalStatement:
          typeof parsed.canonicalStatement === 'string'
            ? parsed.canonicalStatement.trim().slice(0, 500)
            : undefined,
        rationale:
          typeof parsed.rationale === 'string' ? parsed.rationale.trim().slice(0, 240) : undefined,
      },
    };
  } catch {
    return {
      ok: false,
      status: 502,
      error: 'Server autoformalization request failed safely.',
    };
  }
}
