/**
 * ============================================================================
 * PRIME–SHADOW ARABIC-ROOT ALGEBRA (جَبْرُ الأُصُولِ الأَوَّلِيَّةِ وَالظِّلالِ)
 * ============================================================================
 *
 * Pure mathematical algebra (zero regex, zero hardcoding, zero LLM) establishing
 * an exact algebraic isomorphism between:
 *   - Irreducible Arabic roots & canonical IR predicates  <-->  Primes p_i ∈ ℙ
 *   - Compound rules, facts, & derived expressions        <-->  Composite products Π p_i^{e_i}
 *   - Minimal symbolic generator kernel                   <-->  Squarefree radical rad(g) = Π p_i
 *   - Shared semantic overlap                             <-->  Exact BigInt gcd(g_1, g_2)
 *   - Structural subsumption (leaner premise basis)       <-->  Exact BigInt divisibility g_1 | g_2
 *   - Exponent inflation (redundancy pressure)            <-->  Ω(g) - ω(g)
 *
 * All primes are generated algorithmically via exact trial division on demand.
 */

import type { IRAtom, IRFactNode, IRFormulaLawNode, IRRuleNode } from './canonicalIR';
import type { VerifiedFact } from './factStore';
import type { HornRule } from './generalReasoner';
import { wrapLtrIsolate } from './stitchCompression';

// ============================================================================
// 1. PURE ALGORITHMIC BIGINT NUMBER THEORY (ZERO HARDCODED PRIME TABLES)
// ============================================================================

const computedPrimes: bigint[] = [];

function isPrimeAlgorithmic(candidate: bigint): boolean {
  if (candidate < 2n) return false;
  if (candidate === 2n || candidate === 3n) return true;
  if (candidate % 2n === 0n || candidate % 3n === 0n) return false;
  for (let d = 5n; d * d <= candidate; d += 6n) {
    if (candidate % d === 0n || candidate % (d + 2n) === 0n) return false;
  }
  return true;
}

/**
 * Computes the k-th prime (0-indexed: k=0 -> 2n, k=1 -> 3n, k=2 -> 5n, ...)
 * purely algorithmically with memoized incremental extension.
 */
export function nthPrime(index: number): bigint {
  const target = Math.max(0, Math.floor(index));
  if (computedPrimes.length === 0) {
    computedPrimes.push(2n);
  }
  let probe = computedPrimes[computedPrimes.length - 1] === 2n
    ? 3n
    : computedPrimes[computedPrimes.length - 1] + 2n;

  while (computedPrimes.length <= target) {
    if (isPrimeAlgorithmic(probe)) {
      computedPrimes.push(probe);
    }
    probe += 2n;
  }
  return computedPrimes[target];
}

/** Exact Euclidean BigInt Greatest Common Divisor: gcd(a, b) */
export function bigIntGcd(a: bigint, b: bigint): bigint {
  let x = a < 0n ? -a : a;
  let y = b < 0n ? -b : b;
  while (y !== 0n) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x;
}

/** Exact BigInt Least Common Multiple: lcm(a, b) */
export function bigIntLcm(a: bigint, b: bigint): bigint {
  if (a === 0n || b === 0n) return 0n;
  const g = bigIntGcd(a, b);
  return (a / g) * b;
}

/** Exact BigInt divisibility test: does `divisor` divide `multiple` (a | b)? */
export function bigIntDivides(divisor: bigint, multiple: bigint): boolean {
  if (divisor <= 0n || multiple <= 0n) return false;
  return multiple % divisor === 0n;
}

/** Exact bit-length of a positive BigInt (floor(log2(n)) + 1) */
export function bigIntBitLength(n: bigint): number {
  const v = n < 0n ? -n : n;
  if (v === 0n) return 0;
  return v.toString(2).length;
}

// ============================================================================
// 2. CANONICAL SYMBOL NORMALIZATION (ZERO REGEX)
// ============================================================================

function isArabicDiacriticCode(code: number): boolean {
  return (
    (code >= 0x064b && code <= 0x065f) ||
    code === 0x0670 ||
    code === 0x0640 // tatweel
  );
}

/**
 * Strips Arabic tashkeel/tatweel and lowercases ASCII without any regex.
 */
export function normalizeBasisSymbol(raw: string): string {
  const trimmed = raw.trim();
  let out = '';
  for (let i = 0; i < trimmed.length; i++) {
    const code = trimmed.charCodeAt(i);
    if (isArabicDiacriticCode(code)) continue;
    if (code >= 65 && code <= 90) {
      out += String.fromCharCode(code + 32);
    } else if (code === 0x0622 || code === 0x0623 || code === 0x0625) {
      // Unify hamza-bearing alifs (آ/أ/إ -> ا) for canonical root/token identity
      out += 'ا';
    } else {
      out += trimmed[i];
    }
  }
  return out;
}

/**
 * Tokenizes a raw Arabic or English phrase into canonical non-empty symbols
 * purely via character classification (zero regex).
 */
export function extractCanonicalSymbolsFromText(text: string): string[] {
  const symbols: string[] = [];
  let cur = '';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const code = text.charCodeAt(i);
    if (isArabicDiacriticCode(code)) continue;
    const isAsciiAlphaNum =
      (code >= 48 && code <= 57) ||
      (code >= 65 && code <= 90) ||
      (code >= 97 && code <= 122) ||
      code === 95 || // _
      code === 45;   // - (preserves Arabic hyphenated roots like ك-ت-ب)
    const isArabicLetter = code >= 0x0621 && code <= 0x064a;
    if (isAsciiAlphaNum || isArabicLetter) {
      cur += ch;
    } else if (cur.length > 0) {
      const norm = normalizeBasisSymbol(cur);
      if (norm.length > 0 && norm !== '-') symbols.push(norm);
      cur = '';
    }
  }
  if (cur.length > 0) {
    const norm = normalizeBasisSymbol(cur);
    if (norm.length > 0 && norm !== '-') symbols.push(norm);
  }
  return symbols;
}

// ============================================================================
// 3. DETERMINISTIC PRIME BASIS SPACE (IRREDUCIBLE SYMBOL <-> PRIME BIJECTION)
// ============================================================================

export interface PrimeBasisMapping {
  readonly symbol: string;
  readonly prime: string;
}

export interface PrimeSignature {
  /** Exact composite BigInt product Π p_i^{e_i} */
  readonly product: bigint;
  /** Exact squarefree radical rad(g) = Π p_i */
  readonly radical: bigint;
  /** Distinct prime generator count ω(g) */
  readonly distinctCount: number;
  /** Total prime multiplicity Ω(g) = Σ e_i */
  readonly totalMultiplicity: number;
  /** Canonical sorted symbols present in this signature */
  readonly symbols: readonly string[];
}

export interface RulePrimeProfile {
  readonly id: string;
  readonly kind: 'HORN' | 'IR' | 'LAW';
  readonly modality: string;
  readonly premiseSig: PrimeSignature;
  readonly consequentSig: PrimeSignature;
  /** Combined product of premise and consequent primes */
  readonly totalSig: PrimeSignature;
}

export interface AlgebraicSubsumption {
  readonly kind: 'SUBSUMED_HORN_RULE' | 'SUBSUMED_IR_RULE';
  readonly strongerRuleId: string;
  readonly subsumedRuleId: string;
  readonly sharedConsequentProduct: string;
  readonly premiseQuotient: string;
}

export interface PrimeBasisSummary {
  /** Distinct irreducible prime generators ω(KB) */
  readonly basisPrimeCount: number;
  /** Total prime factor occurrences Ω(KB) across active rules & facts */
  readonly totalMultiplicity: number;
  /** Prime exponent inflation ratio (Ω - ω) / max(1, ω) */
  readonly exponentInflation: number;
  /** Bit-length of the squarefree KB radical rad(KB) = Π p_i */
  readonly radicalBitLength: number;
  /** Number of rules algebraically subsumed via exact divisibility (G_prem1 | G_prem2) */
  readonly subsumedRuleCount: number;
  /** Exact algebraic subsumptions discovered */
  readonly subsumptions: readonly AlgebraicSubsumption[];
  /** Sample of active irreducible symbol -> prime bindings */
  readonly sampleBindings: readonly PrimeBasisMapping[];
  /** Arabic root-algebra projection of the prime basis */
  readonly arabicBasisExpr: string;
}

export class PrimeBasisSpace {
  private readonly symbolToPrime = new Map<string, bigint>();
  private readonly primeToSymbol = new Map<bigint, string>();
  private nextIndex = 0;

  constructor(initialSymbols: Iterable<string> = []) {
    const normalized = new Set<string>();
    for (const s of initialSymbols) {
      const n = normalizeBasisSymbol(s);
      if (n.length > 0) normalized.add(n);
    }
    // Canonical deterministic ordering by codepoint so prime assignment is order-independent
    const sorted = Array.from(normalized).sort();
    for (const sym of sorted) {
      this.intern(sym);
    }
  }

  intern(rawSymbol: string): bigint {
    const sym = normalizeBasisSymbol(rawSymbol);
    if (sym.length === 0) return 1n;
    const existing = this.symbolToPrime.get(sym);
    if (existing !== undefined) return existing;
    const p = nthPrime(this.nextIndex++);
    this.symbolToPrime.set(sym, p);
    this.primeToSymbol.set(p, sym);
    return p;
  }

  getPrime(rawSymbol: string): bigint | undefined {
    return this.symbolToPrime.get(normalizeBasisSymbol(rawSymbol));
  }

  getSymbol(prime: bigint): string | undefined {
    return this.primeToSymbol.get(prime);
  }

  size(): number {
    return this.symbolToPrime.size;
  }

  /**
   * Encodes a multiset of canonical symbols into an exact BigInt composite product
   * g = Π p_i^{e_i} and squarefree radical rad(g) = Π p_i.
   */
  encodeSymbols(rawSymbols: Iterable<string>): PrimeSignature {
    let product = 1n;
    let radical = 1n;
    const seen = new Set<string>();
    let totalMultiplicity = 0;

    for (const raw of rawSymbols) {
      const sym = normalizeBasisSymbol(raw);
      if (sym.length === 0) continue;
      const p = this.intern(sym);
      product *= p;
      totalMultiplicity++;
      if (!seen.has(sym)) {
        seen.add(sym);
        radical *= p;
      }
    }

    return {
      product,
      radical,
      distinctCount: seen.size,
      totalMultiplicity,
      symbols: Array.from(seen).sort(),
    };
  }

  /**
   * Decodes any positive BigInt product in this basis back into its exact
   * irreducible symbol factors and multiplicities.
   */
  decodeProduct(product: bigint): Array<{ symbol: string; prime: bigint; exponent: number }> {
    const out: Array<{ symbol: string; prime: bigint; exponent: number }> = [];
    if (product <= 1n) return out;
    let rem = product;
    for (const [prime, symbol] of this.primeToSymbol.entries()) {
      if (rem === 1n) break;
      if (rem % prime === 0n) {
        let exponent = 0;
        while (rem % prime === 0n) {
          rem /= prime;
          exponent++;
        }
        out.push({ symbol, prime, exponent });
      }
    }
    return out;
  }

  /**
   * Computes exact shared prime kernel between two signatures via BigInt gcd(a, b).
   */
  sharedKernel(a: PrimeSignature, b: PrimeSignature): {
    gcdProduct: bigint;
    sharedSymbols: string[];
    jaccardPrimeOverlap: number;
  } {
    const gcdRad = bigIntGcd(a.radical, b.radical);
    const sharedSymbols = this.decodeProduct(gcdRad).map((f) => f.symbol);
    const unionCount = a.distinctCount + b.distinctCount - sharedSymbols.length;
    const jaccardPrimeOverlap = unionCount > 0 ? sharedSymbols.length / unionCount : 0;
    return {
      gcdProduct: gcdRad,
      sharedSymbols,
      jaccardPrimeOverlap,
    };
  }

  /**
   * Exact algebraic divisibility test: true iff every prime generator (with multiplicity)
   * of `a` is contained in `b` (a.product | b.product).
   */
  subsumes(a: PrimeSignature, b: PrimeSignature): boolean {
    return bigIntDivides(a.product, b.product);
  }

  /**
   * Computes the squarefree radical product of all registered primes in the basis.
   */
  basisRadical(): bigint {
    let rad = 1n;
    for (const p of this.primeToSymbol.keys()) {
      rad *= p;
    }
    return rad;
  }

  listBindings(limit = 12): PrimeBasisMapping[] {
    const out: PrimeBasisMapping[] = [];
    for (const [symbol, prime] of this.symbolToPrime.entries()) {
      if (out.length >= limit) break;
      out.push({ symbol, prime: prime.toString() });
    }
    return out;
  }
}

// ============================================================================
// 4. IR / HORN / FACT ATOM EXTRACTION INTO PRIME BASIS
// ============================================================================

export function extractIRAtomPrimeSymbols(atom: IRAtom): string[] {
  const pol = atom.polarity === 'NEGATIVE' ? 'neg' : 'pos';
  if (atom.kind === 'IS_A') {
    const subj = atom.subject.kind === 'CONST' ? `e:${atom.subject.key}` : `v:${atom.subject.name}`;
    return [`op:is_a:${pol}`, `t:${atom.typeKey}`, subj];
  }
  if (atom.kind === 'PRED') {
    const args = atom.args.map((a) => (a.kind === 'CONST' ? `e:${a.key}` : `v:${a.name}`));
    return [`p:${atom.predKey}:${pol}`, ...args];
  }
  if (atom.kind === 'ATTR_COMP') {
    const lhs = atom.lhs.kind === 'CONST' ? `e:${atom.lhs.key}` : `v:${atom.lhs.name}`;
    const rhs = atom.rhs.kind === 'CONST' ? `e:${atom.rhs.key}` : `v:${atom.rhs.name}`;
    return [`attr:${atom.attr}:${atom.op}:${pol}`, lhs, rhs];
  }
  if (atom.kind === 'COMP') {
    const lhs = atom.lhs.kind === 'CONST' ? `e:${atom.lhs.key}` : `v:${atom.lhs.name}`;
    return [`num:${atom.op}:${atom.rhs}:${pol}`, lhs];
  }
  return [];
}

function extractHornPremiseSymbols(rule: HornRule): string[] {
  const syms: string[] = [`hk:${rule.kind ?? 'implication'}`];
  if (rule.premiseRoot) syms.push(`r:${rule.premiseRoot}`);
  if (rule.secondPremiseRoot) syms.push(`r2:${rule.secondPremiseRoot}`);
  return syms;
}

function extractHornConsequentSymbols(rule: HornRule): string[] {
  const syms: string[] = [];
  if (rule.consequentRoot) syms.push(`rc:${rule.consequentRoot}`);
  if (rule.consequentConstantSubject) syms.push(`cs:${rule.consequentConstantSubject}`);
  if (rule.consequentConstantObject) syms.push(`co:${rule.consequentConstantObject}`);
  return syms;
}

function extractFormulaLawPremiseSymbols(law: IRFormulaLawNode): string[] {
  const syms: string[] = [];
  if (law.entityTypeKey) syms.push(`t:${law.entityTypeKey}`);
  for (const b of law.inputBindings ?? []) {
    syms.push(`attr:${b.attr}`);
  }
  return syms;
}

function extractFormulaLawConsequentSymbols(law: IRFormulaLawNode): string[] {
  return [`target:${law.targetAttr}`, `expr:${law.expression}`];
}

// ============================================================================
// 5. FULL KB PRIME-BASIS ANALYSIS & EXACT ALGEBRAIC SUBSUMPTION ENGINE
// ============================================================================

export function analyzeKnowledgePrimeBasis(params: {
  facts: readonly VerifiedFact[];
  rules: readonly HornRule[];
  irFacts?: readonly IRFactNode[];
  irRules?: readonly IRRuleNode[];
  irFormulaLaws?: readonly IRFormulaLawNode[];
}): {
  space: PrimeBasisSpace;
  ruleProfiles: RulePrimeProfile[];
  summary: PrimeBasisSummary;
} {
  const activeHorn = params.rules.filter((r) => r.enabled && !r.retracted);
  const irFacts = params.irFacts ?? [];
  const irRules = params.irRules ?? [];
  const irLaws = params.irFormulaLaws ?? [];

  // Pass 1: Collect all canonical irreducible symbols so PrimeBasisSpace is order-independent
  const allSymbols: string[] = [];

  for (const f of params.facts) {
    if (f.verbRoot) allSymbols.push(`r:${f.verbRoot}`);
    if (f.subject) allSymbols.push(`e:${f.subject}`);
    if (f.object) allSymbols.push(`e:${f.object}`);
  }
  for (const f of irFacts) {
    for (const atom of f.atoms ?? []) {
      allSymbols.push(...extractIRAtomPrimeSymbols(atom));
    }
  }
  for (const r of activeHorn) {
    allSymbols.push(...extractHornPremiseSymbols(r), ...extractHornConsequentSymbols(r));
  }
  for (const r of irRules) {
    for (const p of r.premises ?? []) {
      allSymbols.push(...extractIRAtomPrimeSymbols(p));
    }
    allSymbols.push(...extractIRAtomPrimeSymbols(r.conclusion));
  }
  for (const law of irLaws) {
    allSymbols.push(
      ...extractFormulaLawPremiseSymbols(law),
      ...extractFormulaLawConsequentSymbols(law)
    );
  }

  const space = new PrimeBasisSpace(allSymbols);

  // Pass 2: Encode every active rule into exact BigInt premise & consequent prime signatures
  const ruleProfiles: RulePrimeProfile[] = [];
  let totalMultiplicity = 0;

  for (const f of params.facts) {
    const syms: string[] = [];
    if (f.verbRoot) syms.push(`r:${f.verbRoot}`);
    if (f.subject) syms.push(`e:${f.subject}`);
    if (f.object) syms.push(`e:${f.object}`);
    totalMultiplicity += space.encodeSymbols(syms).totalMultiplicity;
  }
  for (const f of irFacts) {
    const syms: string[] = [];
    for (const atom of f.atoms ?? []) syms.push(...extractIRAtomPrimeSymbols(atom));
    totalMultiplicity += space.encodeSymbols(syms).totalMultiplicity;
  }

  for (const r of activeHorn) {
    const pSyms = extractHornPremiseSymbols(r);
    const cSyms = extractHornConsequentSymbols(r);
    const premiseSig = space.encodeSymbols(pSyms);
    const consequentSig = space.encodeSymbols(cSyms);
    const totalSig = space.encodeSymbols([...pSyms, ...cSyms]);
    totalMultiplicity += totalSig.totalMultiplicity;
    ruleProfiles.push({
      id: r.id,
      kind: 'HORN',
      modality: r.kind ?? 'implication',
      premiseSig,
      consequentSig,
      totalSig,
    });
  }

  for (let i = 0; i < irRules.length; i++) {
    const r = irRules[i];
    const rId = r.id ?? `IRR-IDX-${i}`;
    const pSyms: string[] = [];
    for (const p of r.premises ?? []) pSyms.push(...extractIRAtomPrimeSymbols(p));
    const cSyms = extractIRAtomPrimeSymbols(r.conclusion);
    const premiseSig = space.encodeSymbols(pSyms);
    const consequentSig = space.encodeSymbols(cSyms);
    const totalSig = space.encodeSymbols([...pSyms, ...cSyms]);
    totalMultiplicity += totalSig.totalMultiplicity;
    ruleProfiles.push({
      id: rId,
      kind: 'IR',
      modality: r.modality ?? 'STRICT',
      premiseSig,
      consequentSig,
      totalSig,
    });
  }

  for (let i = 0; i < irLaws.length; i++) {
    const law = irLaws[i];
    const lId = law.id ?? `LAW-IDX-${i}`;
    const pSyms = extractFormulaLawPremiseSymbols(law);
    const cSyms = extractFormulaLawConsequentSymbols(law);
    const premiseSig = space.encodeSymbols(pSyms);
    const consequentSig = space.encodeSymbols(cSyms);
    const totalSig = space.encodeSymbols([...pSyms, ...cSyms]);
    totalMultiplicity += totalSig.totalMultiplicity;
    ruleProfiles.push({
      id: lId,
      kind: 'LAW',
      modality: 'FORMULA',
      premiseSig,
      consequentSig,
      totalSig,
    });
  }

  // Pass 3: Exact Algebraic Subsumption Detection via BigInt Divisibility (g_prem1 | g_prem2)
  // A rule R1 strictly subsumes R2 iff:
  //   - Same kind (HORN or IR) and same modality
  //   - Identical consequent prime product (consequentSig1.product === consequentSig2.product)
  //   - R1's premise radical strictly divides R2's premise radical (strictly leaner prime basis)
  const subsumptions: AlgebraicSubsumption[] = [];
  const alreadySubsumed = new Set<string>();

  for (let i = 0; i < ruleProfiles.length; i++) {
    const a = ruleProfiles[i];
    if (a.kind === 'LAW' || a.premiseSig.radical <= 1n) continue;
    for (let j = 0; j < ruleProfiles.length; j++) {
      if (i === j) continue;
      const b = ruleProfiles[j];
      if (b.kind !== a.kind || b.modality !== a.modality) continue;
      if (alreadySubsumed.has(b.id)) continue;
      if (a.consequentSig.product !== b.consequentSig.product) continue;

      if (
        a.premiseSig.radical < b.premiseSig.radical &&
        bigIntDivides(a.premiseSig.radical, b.premiseSig.radical)
      ) {
        alreadySubsumed.add(b.id);
        subsumptions.push({
          kind: a.kind === 'HORN' ? 'SUBSUMED_HORN_RULE' : 'SUBSUMED_IR_RULE',
          strongerRuleId: a.id,
          subsumedRuleId: b.id,
          sharedConsequentProduct: a.consequentSig.product.toString(),
          premiseQuotient: (b.premiseSig.radical / a.premiseSig.radical).toString(),
        });
      }
    }
  }

  const basisPrimeCount = space.size();
  const exponentInflation =
    basisPrimeCount > 0
      ? Math.round((Math.max(0, totalMultiplicity - basisPrimeCount) / basisPrimeCount) * 10000) /
        10000
      : 0;
  const radicalBitLength = bigIntBitLength(space.basisRadical());

  const arabicBasisExpr = `\u2067أ-و-ل\u2069(${wrapLtrIsolate(`ω=${basisPrimeCount}, Ω=${totalMultiplicity}`)}) · \u2067ج-ذ-ر\u2069(${wrapLtrIsolate(`rad=${radicalBitLength}b`)}) · \u2067ق-س-م\u2069(${wrapLtrIsolate(`subsumed=${subsumptions.length}`)})`;

  return {
    space,
    ruleProfiles,
    summary: {
      basisPrimeCount,
      totalMultiplicity,
      exponentInflation,
      radicalBitLength,
      subsumedRuleCount: subsumptions.length,
      subsumptions,
      sampleBindings: space.listBindings(10),
      arabicBasisExpr,
    },
  };
}
