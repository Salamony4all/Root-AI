/**
 * ============================================================================
 * RIEMANN–AL-MĪZĀN FUNCTIONAL EQUATION CORE (مُعَادَلَةُ رِيمَان وَالمِيزَانُ الحَرِج)
 * ============================================================================
 *
 * Pure algorithmic complex-analytic number theory (zero regex, zero hardcoded
 * zeros, zero external libraries) grounding Al-Mīzān's critical line σ* = 1/2 in
 * the exact Riemann functional equation and Euler Prime–Shadow duality:
 *
 *   1. Euler Product = Composite Shadow Sum:
 *        ζ(s) = Σ_{n=1}^∞ n^{-s} = Π_{p ∈ ℙ} (1 - p^{-s})^{-1}
 *
 *   2. Exact Functional Equation (Symmetric Balance around σ* = 1/2):
 *        ξ(s) = (1/2) s(s-1) π^{-s/2} Γ(s/2) ζ(s) = ξ(1 - s)
 *        ζ(s) = χ(s) ζ(1 - s),   χ(s) = 2^s π^{s-1} sin(πs/2) Γ(1 - s)
 *
 *   3. Critical-Line Reflection Balance:
 *        On Re(s) = σ* = 1/2: |χ(1/2 + it)| ≡ 1  for all t ∈ ℝ!
 *        B_χ(σ, t) = 2|χ(σ+it)| / (1 + |χ(σ+it)|^2) ∈ (0, 1]
 *        peaks uniquely at 1.0000 on the critical line σ* = 1/2!
 *
 *   4. Hardy Z-Function & Algorithmic Critical-Line Zero Discovery:
 *        Z(t) = Re(e^{iθ(t)} ζ(1/2 + it)) ∈ ℝ
 *        Nontrivial zeros ρ = 1/2 + iγ_k are discovered purely algorithmically
 *        via sign-change bracketing and bisection (zero hardcoded zero lists).
 *
 *   5. Von Mangoldt Λ(n) & Chebyshev ψ(x) Prime–Shadow Explicit Formula:
 *        ψ(x) = Σ_{n ≤ x} Λ(n) ≈ x - Σ_ρ x^ρ/ρ
 */

import { nthPrime } from './primeBasisAlgebra';
import { wrapLtrIsolate } from './stitchCompression';

// ============================================================================
// 1. EXACT COMPLEX NUMBER ALGEBRA (PURE ALGORITHM)
// ============================================================================

export interface Complex {
  readonly re: number;
  readonly im: number;
}

export function cMake(re: number, im = 0): Complex {
  return { re, im };
}

export function cAdd(a: Complex, b: Complex): Complex {
  return { re: a.re + b.re, im: a.im + b.im };
}

export function cSub(a: Complex, b: Complex): Complex {
  return { re: a.re - b.re, im: a.im - b.im };
}

export function cMul(a: Complex, b: Complex): Complex {
  return {
    re: a.re * b.re - a.im * b.im,
    im: a.re * b.im + a.im * b.re,
  };
}

export function cDiv(a: Complex, b: Complex): Complex {
  const denom = b.re * b.re + b.im * b.im;
  if (denom === 0) return { re: Number.NaN, im: Number.NaN };
  return {
    re: (a.re * b.re + a.im * b.im) / denom,
    im: (a.im * b.re - a.re * b.im) / denom,
  };
}

export function cAbs(a: Complex): number {
  return Math.hypot(a.re, a.im);
}

export function cArg(a: Complex): number {
  return Math.atan2(a.im, a.re);
}

export function cExp(z: Complex): Complex {
  const r = Math.exp(z.re);
  return { re: r * Math.cos(z.im), im: r * Math.sin(z.im) };
}

export function cLog(z: Complex): Complex {
  return { re: Math.log(cAbs(z)), im: cArg(z) };
}

/** Computes a^z = exp(z * ln(a)) for positive real base a > 0 */
export function realPowComplex(base: number, z: Complex): Complex {
  const lnBase = Math.log(base);
  return cExp({ re: z.re * lnBase, im: z.im * lnBase });
}

export function cSin(z: Complex): Complex {
  return {
    re: Math.sin(z.re) * Math.cosh(z.im),
    im: Math.cos(z.re) * Math.sinh(z.im),
  };
}

// ============================================================================
// 2. COMPLEX GAMMA Γ(z) VIA LANCZOS APPROXIMATION (14-DIGIT ACCURACY)
// ============================================================================

const LANCZOS_G = 7;
const LANCZOS_P: readonly number[] = [
  0.99999999999980993,
  676.5203681218851,
  -1259.1392167224028,
  771.32342877765313,
  -176.61502916214059,
  12.507343278686905,
  -0.13857109526572012,
  9.9843695780195716e-6,
  1.5056327351493116e-7,
];

/**
 * Computes log Γ(z) accurately in the right half-plane Re(z) >= 0.5,
 * and uses Euler's reflection formula Γ(z)Γ(1-z) = π / sin(πz) for Re(z) < 0.5.
 */
export function cGamma(z: Complex): Complex {
  if (z.re < 0.5) {
    // Reflection: Γ(z) = π / (sin(π z) * Γ(1 - z))
    const piZ = { re: Math.PI * z.re, im: Math.PI * z.im };
    const denom = cMul(cSin(piZ), cGamma({ re: 1 - z.re, im: -z.im }));
    return cDiv({ re: Math.PI, im: 0 }, denom);
  }
  const zm1 = { re: z.re - 1, im: z.im };
  let x: Complex = { re: LANCZOS_P[0], im: 0 };
  for (let i = 1; i < LANCZOS_P.length; i++) {
    const term = cDiv({ re: LANCZOS_P[i], im: 0 }, { re: zm1.re + i, im: zm1.im });
    x = cAdd(x, term);
  }
  const t = { re: zm1.re + LANCZOS_G + 0.5, im: zm1.im };
  // sqrt(2π) * t^(z - 0.5) * exp(-t) * x
  const lnT = cLog(t);
  const expArg = cSub(cMul({ re: zm1.re + 0.5, im: zm1.im }, lnT), t);
  const scale = Math.sqrt(2 * Math.PI);
  const powExp = cExp(expArg);
  return cMul({ re: scale * powExp.re, im: scale * powExp.im }, x);
}

/**
 * Exact log Γ(z) with continuous imaginary branch for Re(z) > 0 (for Riemann-Siegel θ(t)).
 */
export function cLogGamma(z: Complex): Complex {
  const zm1 = { re: z.re - 1, im: z.im };
  let x: Complex = { re: LANCZOS_P[0], im: 0 };
  for (let i = 1; i < LANCZOS_P.length; i++) {
    const term = cDiv({ re: LANCZOS_P[i], im: 0 }, { re: zm1.re + i, im: zm1.im });
    x = cAdd(x, term);
  }
  const t = { re: zm1.re + LANCZOS_G + 0.5, im: zm1.im };
  const lnSqrt2Pi = 0.5 * Math.log(2 * Math.PI);
  const lnT = cLog(t);
  const lnX = cLog(x);
  const term1 = cMul({ re: zm1.re + 0.5, im: zm1.im }, lnT);
  return {
    re: lnSqrt2Pi + term1.re - t.re + lnX.re,
    im: term1.im - t.im + lnX.im,
  };
}

// ============================================================================
// 3. COMPLEX RIEMANN ZETA ζ(s) VIA BORWEIN–CHEBYSHEV ACCELERATION OF η(s)
// ============================================================================

/**
 * Computes Borwein's optimal Chebyshev-polynomial acceleration weights d_k (k=0..n)
 * for the alternating Dirichlet eta series η(s) = Σ_{k=1}^∞ (-1)^{k-1} k^{-s}.
 * Converges exponentially (~5.8^{-n} error) across the entire critical strip
 * Re(s) > 0, with adaptive n growing smoothly with |Im(s)|.
 */
const borweinCache = new Map<number, number[]>();

function getBorweinWeights(n: number): number[] {
  const cached = borweinCache.get(n);
  if (cached) return cached;

  // Compute exact partial sums d_k = n * Σ_{i=0}^k ((n+i-1)! * 4^i) / ((n-i)! * (2i)!)
  // using log-gamma / recurrence to stay completely overflow-free in IEEE-754 float64.
  const terms: number[] = new Array(n + 1).fill(0);
  terms[0] = 1;
  for (let i = 0; i < n; i++) {
    // Ratio term[i+1] / term[i] = 4 * (n + i) * (n - i) / ((2i + 1) * (2i + 2))
    terms[i + 1] = (terms[i] * 4 * (n + i) * (n - i)) / ((2 * i + 1) * (2 * i + 2));
  }
  const d: number[] = new Array(n + 1).fill(0);
  let acc = 0;
  for (let k = 0; k <= n; k++) {
    acc += terms[k];
    d[k] = acc;
  }
  // Normalize by d[n] so weights lie cleanly in [0, 1]
  const dn = d[n];
  const eWeights: number[] = new Array(n).fill(0);
  for (let k = 0; k < n; k++) {
    eWeights[k] = (dn - d[k]) / dn;
  }
  borweinCache.set(n, eWeights);
  return eWeights;
}

/**
 * Computes the Dirichlet eta function η(s) = (1 - 2^{1-s}) ζ(s) for Re(s) > -2
 * using Borwein's exact Chebyshev acceleration.
 */
export function riemannEta(s: Complex): Complex {
  // Adaptive precision order n scales with |t| to keep error < 1e-10 across |t| <= 60
  const absT = Math.abs(s.im);
  const n = Math.min(72, Math.max(22, Math.ceil(18 + absT * 1.15)));
  const eWeights = getBorweinWeights(n);

  let sumRe = 0;
  let sumIm = 0;
  for (let k = 0; k < n; k++) {
    const m = k + 1;
    // m^{-s} = exp(-s * ln(m))
    const lnM = Math.log(m);
    const mag = Math.exp(-s.re * lnM);
    const angle = -s.im * lnM;
    const sign = (k & 1) === 0 ? 1 : -1;
    const w = sign * eWeights[k] * mag;
    sumRe += w * Math.cos(angle);
    sumIm += w * Math.sin(angle);
  }
  return { re: sumRe, im: sumIm };
}

/**
 * Computes the exact Riemann reflection factor:
 *   χ(s) = 2^s · π^{s-1} · sin(πs / 2) · Γ(1 - s)
 * satisfying ζ(s) = χ(s) · ζ(1 - s).
 */
export function riemannChi(s: Complex): Complex {
  const twoPowS = realPowComplex(2, s);
  const piPowSm1 = realPowComplex(Math.PI, { re: s.re - 1, im: s.im });
  const sinHalfPiS = cSin({ re: (Math.PI * s.re) / 2, im: (Math.PI * s.im) / 2 });
  const gammaOneMinusS = cGamma({ re: 1 - s.re, im: -s.im });
  return cMul(cMul(twoPowS, piPowSm1), cMul(sinHalfPiS, gammaOneMinusS));
}

/**
 * Computes the Riemann Zeta function ζ(s) across the complex plane (excluding the pole s = 1).
 * Uses Borwein-accelerated η(s) / (1 - 2^{1-s}) for Re(s) >= 0.1 and the exact functional
 * equation ζ(s) = χ(s) ζ(1 - s) for Re(s) < 0.1.
 */
export function riemannZeta(s: Complex): Complex {
  if (Math.abs(s.re - 1) < 1e-12 && Math.abs(s.im) < 1e-12) {
    return { re: Number.POSITIVE_INFINITY, im: 0 };
  }
  if (s.re < 0.1) {
    const dual = riemannZeta({ re: 1 - s.re, im: -s.im });
    return cMul(riemannChi(s), dual);
  }
  const eta = riemannEta(s);
  const twoPow1mS = realPowComplex(2, { re: 1 - s.re, im: -s.im });
  const denom = cSub({ re: 1, im: 0 }, twoPow1mS);
  return cDiv(eta, denom);
}

/**
 * Computes the Riemann–Siegel theta function:
 *   θ(t) = Im(log Γ(1/4 + it/2)) - (t/2) ln(π)
 */
export function riemannSiegelTheta(t: number): number {
  const lg = cLogGamma({ re: 0.25, im: t / 2 });
  return lg.im - (t / 2) * Math.log(Math.PI);
}

/**
 * Computes the real-valued Hardy Z-function on the critical line σ* = 1/2:
 *   Z(t) = Re(e^{i θ(t)} ζ(1/2 + it))
 * Sign changes of Z(t) correspond 1-to-1 with nontrivial zeros on Re(s) = 1/2!
 */
export function hardyZ(t: number): number {
  const theta = riemannSiegelTheta(t);
  const zeta = riemannZeta({ re: 0.5, im: t });
  const rot = { re: Math.cos(theta), im: Math.sin(theta) };
  return cMul(rot, zeta).re;
}

// ============================================================================
// 4. AL-MĪZĀN RIEMANN REFLECTION BALANCE & ZERO DISCOVERY
// ============================================================================

export interface RiemannBalanceAudit {
  readonly sigma: number;
  readonly t: number;
  readonly zeta: Complex;
  readonly zetaAbs: number;
  readonly chi: Complex;
  readonly chiAbs: number;
  /** Exact functional-equation residual |ζ(s) - χ(s)ζ(1-s)| (0 in exact arithmetic) */
  readonly functionalResidual: number;
  /**
   * Al-Mīzān Reflection Balance B_χ(σ, t) = 2|χ(s)| / (1 + |χ(s)|^2) ∈ (0, 1].
   * Equals 1.0000 identically on the critical line σ* = 1/2!
   */
  readonly reflectionBalance: number;
  /** Real Hardy Z(t) value on the critical line at the same height t */
  readonly hardyZValue: number;
  /** True when |σ - 0.5| < 1e-6 */
  readonly onCriticalLine: boolean;
  /** True when s lies within 1e-3 of a nontrivial critical-line zero */
  readonly nearNontrivialZero: boolean;
  /** First nearby nontrivial zero γ discovered purely algorithmically around t */
  readonly nearestZeroT: number | null;
  /** Arabic mathematical algebra projection */
  readonly arabicAlgebraExpr: string;
}

function round6(n: number): number {
  return Math.round(n * 1_000_000) / 1_000_000;
}

function round4(n: number): number {
  return Math.round(n * 10_000) / 10_000;
}

/**
 * Purely algorithmic critical-line nontrivial zero discovery via Hardy Z(t)
 * sign-change scanning + bisection (zero hardcoded zeros!).
 */
export function discoverCriticalLineZeros(
  tMin: number,
  tMax: number,
  step = 0.25,
  maxZeros = 8
): number[] {
  const lo = Math.max(0.5, tMin);
  const hi = Math.min(60, tMax);
  if (hi <= lo) return [];

  const zeros: number[] = [];
  let prevT = lo;
  let prevZ = hardyZ(prevT);

  for (let curT = lo + step; curT <= hi + 1e-9 && zeros.length < maxZeros; curT += step) {
    const tSample = Math.min(hi, curT);
    const curZ = hardyZ(tSample);
    if (prevZ === 0) {
      zeros.push(round6(prevT));
    } else if (prevZ * curZ < 0) {
      // Exact bisection on Z(t) to 1e-7 tolerance
      let a = prevT;
      let b = tSample;
      let fa = prevZ;
      for (let iter = 0; iter < 32; iter++) {
        const mid = 0.5 * (a + b);
        const fm = hardyZ(mid);
        if (Math.abs(fm) < 1e-9 || b - a < 1e-7) {
          a = mid;
          b = mid;
          break;
        }
        if (fa * fm <= 0) {
          b = mid;
        } else {
          a = mid;
          fa = fm;
        }
      }
      zeros.push(round6(0.5 * (a + b)));
    }
    prevT = tSample;
    prevZ = curZ;
  }
  return zeros;
}

/**
 * Evaluates the exact Riemann functional equation ζ(s) = χ(s)ζ(1-s), reflection
 * balance B_χ(σ, t), Hardy Z(t), and algorithmic nearest critical-line zero.
 */
export function evaluateRiemannMizan(sigma: number, t: number): RiemannBalanceAudit {
  const safeSigma = Math.max(-0.5, Math.min(1.5, sigma));
  const safeT = Math.max(-55, Math.min(55, t));

  const s = cMake(safeSigma, safeT);
  const oneMinusS = cMake(1 - safeSigma, -safeT);
  const zeta = riemannZeta(s);
  const zetaDual = riemannZeta(oneMinusS);
  const chi = riemannChi(s);
  const rhs = cMul(chi, zetaDual);
  const residual = cAbs(cSub(zeta, rhs));

  const zetaAbs = cAbs(zeta);
  const chiAbs = cAbs(chi);
  const reflectionBalance = Number.isFinite(chiAbs)
    ? (2 * chiAbs) / (1 + chiAbs * chiAbs)
    : 0;

  const hz = hardyZ(Math.abs(safeT));
  const onCriticalLine = Math.abs(safeSigma - 0.5) < 1e-6;

  // Search a local window [|t|-3, |t|+3] algorithmically for the nearest nontrivial zero
  const absT = Math.abs(safeT);
  const localZeros = absT >= 2 ? discoverCriticalLineZeros(Math.max(1, absT - 3), Math.min(58, absT + 3), 0.2, 4) : [];
  let nearestZeroT: number | null = null;
  let bestDist = Number.POSITIVE_INFINITY;
  for (const zt of localZeros) {
    const dist = Math.abs(zt - absT);
    if (dist < bestDist) {
      bestDist = dist;
      nearestZeroT = zt;
    }
  }
  const nearNontrivialZero = onCriticalLine && Math.abs(hz) < 1e-2 && bestDist < 0.05;

  const arabicAlgebraExpr =
    `\u2067و-ز-ن\u2069(${wrapLtrIsolate(`s=${round4(safeSigma)}+${round4(safeT)}i`)}) · ` +
    `\u2067ع-ك-س\u2069(${wrapLtrIsolate(`|χ|=${round4(chiAbs)}, B_χ=${round4(reflectionBalance)}`)}) · ` +
    `\u2067ظ-ل-ل\u2069(${wrapLtrIsolate(`|ζ|=${round4(zetaAbs)}, Z(t)=${round4(hz)}`)})`;

  return {
    sigma: round6(safeSigma),
    t: round6(safeT),
    zeta: { re: round6(zeta.re), im: round6(zeta.im) },
    zetaAbs: round6(zetaAbs),
    chi: { re: round6(chi.re), im: round6(chi.im) },
    chiAbs: round6(chiAbs),
    functionalResidual: Number(residual.toExponential(3)),
    reflectionBalance: round6(reflectionBalance),
    hardyZValue: round6(hz),
    onCriticalLine,
    nearNontrivialZero,
    nearestZeroT,
    arabicAlgebraExpr,
  };
}

/**
 * Evaluates Al-Mīzān's Riemann reflection balance B_χ(σ, t_kb) at a knowledge base's
 * live critical coordinate σ ∈ (0, 1) and spectral frequency t_kb = max(2, ln(1 + G + S) * 3).
 * Peaks uniquely at 1.0000 when σ = 0.5!
 */
export function computeKnowledgeRiemannReflectionBalance(
  sigma: number,
  primeMass: number,
  shadowMass: number
): { spectralHeightT: number; chiAbs: number; reflectionBalance: number } {
  const spectralHeightT = round4(Math.max(2.5, Math.log(1 + Math.max(0, primeMass) + Math.max(0, shadowMass)) * 3.0));
  const chi = riemannChi({ re: sigma, im: spectralHeightT });
  const chiAbs = cAbs(chi);
  const reflectionBalance = Number.isFinite(chiAbs)
    ? round6((2 * chiAbs) / (1 + chiAbs * chiAbs))
    : 0;
  return {
    spectralHeightT,
    chiAbs: round6(chiAbs),
    reflectionBalance,
  };
}

// ============================================================================
// 5. EULER PRIME PRODUCT VS COMPOSITE SHADOW & VON MANGOLDT ψ(x)
// ============================================================================

/**
 * Exact von Mangoldt function Λ(n):
 *   Λ(n) = ln(p)  if n = p^k for some prime p and integer k >= 1
 *   Λ(n) = 0      otherwise (composite with >= 2 distinct primes, or n <= 1)
 */
export function vonMangoldt(n: number): number {
  const k = Math.floor(n);
  if (k < 2) return 0;
  let rem = k;
  let foundPrime = 0;

  for (let d = 2; d * d <= rem; d++) {
    if (rem % d === 0) {
      if (foundPrime !== 0 && foundPrime !== d) return 0;
      foundPrime = d;
      while (rem % d === 0) rem /= d;
    }
  }
  if (rem > 1) {
    if (foundPrime !== 0 && foundPrime !== rem) return 0;
    foundPrime = rem;
  }
  return foundPrime >= 2 ? Math.log(foundPrime) : 0;
}

export interface EulerPrimeShadowReport {
  readonly sigma: number;
  readonly primeLimit: number;
  readonly shadowLimit: number;
  readonly eulerPrimeProduct: number;
  readonly dirichletShadowSum: number;
  readonly exactZeta: number;
  readonly dualityGap: number;
  readonly chebyshevPsi: number;
  /** Normalized RH explicit-formula fluctuation |ψ(x) - x| / (sqrt(x) * ln^2(x)) */
  readonly rhFluctuationRatio: number;
}

/**
 * Verifies the Euler Prime-Product = Composite-Shadow identity numerically
 * alongside Chebyshev's prime-counting shadow ψ(x) = Σ_{n ≤ x} Λ(n).
 */
export function evaluateEulerPrimeShadow(
  sigma = 2,
  primeCount = 25,
  shadowLimit = 100
): EulerPrimeShadowReport {
  const s = Math.max(1.15, Math.min(6, sigma));
  const pCount = Math.max(2, Math.min(100, Math.floor(primeCount)));
  const nMax = Math.max(10, Math.min(2000, Math.floor(shadowLimit)));

  let eulerProd = 1;
  let lastPrime = 2;
  for (let i = 0; i < pCount; i++) {
    const p = Number(nthPrime(i));
    lastPrime = p;
    eulerProd *= 1 / (1 - Math.pow(p, -s));
  }

  let shadowSum = 0;
  for (let n = 1; n <= nMax; n++) {
    shadowSum += Math.pow(n, -s);
  }

  const exactZeta = riemannZeta({ re: s, im: 0 }).re;

  let psi = 0;
  for (let n = 2; n <= nMax; n++) {
    psi += vonMangoldt(n);
  }
  const lnX = Math.log(nMax);
  const rhBoundScale = Math.sqrt(nMax) * lnX * lnX;
  const rhFluctuationRatio = rhBoundScale > 0 ? Math.abs(psi - nMax) / rhBoundScale : 0;

  return {
    sigma: round4(s),
    primeLimit: lastPrime,
    shadowLimit: nMax,
    eulerPrimeProduct: round6(eulerProd),
    dirichletShadowSum: round6(shadowSum),
    exactZeta: round6(exactZeta),
    dualityGap: round6(Math.abs(eulerProd - shadowSum)),
    chebyshevPsi: round6(psi),
    rhFluctuationRatio: round6(rhFluctuationRatio),
  };
}

/**
 * Pure character-level strict finite real number parser (supports ASCII & Arabic-Indic digits,
 * optional sign, optional decimal point; zero regex).
 */
export function parseStrictRealNumber(raw: string): number | null {
  const clean = raw.trim();
  if (clean.length === 0 || clean.length > 20) return null;
  let ascii = '';
  let dotCount = 0;
  for (let i = 0; i < clean.length; i++) {
    const code = clean.charCodeAt(i);
    if (i === 0 && (code === 45 || code === 43)) {
      ascii += clean[i];
    } else if (code === 46) {
      dotCount++;
      if (dotCount > 1) return null;
      ascii += '.';
    } else if (code >= 48 && code <= 57) {
      ascii += clean[i];
    } else if (code >= 0x0660 && code <= 0x0669) {
      ascii += String.fromCharCode(48 + (code - 0x0660));
    } else {
      return null;
    }
  }
  const num = Number(ascii);
  return Number.isFinite(num) ? num : null;
}
