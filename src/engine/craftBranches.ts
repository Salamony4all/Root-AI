/**
 * craftBranches.ts — Part B exact branches: finance ledger/NPV,
 * beam simulation, finite-domain assignment.
 *
 * Same honesty contract as craftSolvers/craftSim: proof-bearing
 * arithmetic is exact BigInt rational arithmetic, malformed input
 * HALTs (never throws, never fabricates), every result carries
 * `verified: false` (Mohamed is the verifier) plus
 * `exactMathVerified` for the narrow recomputed-certificate claim,
 * and a SHA-256 proof seal over the canonical result core.
 * Floats appear only when rendering SVG pixel coordinates from
 * exact rationals (derived display, excluded from the proof core
 * values themselves). No randomness anywhere.
 */

import {
  Rational, rational, parseRational, normalizeNumerals,
  addRational, subRational, mulRational, divRational, cmpRational,
  rationalToString, R_ZERO, R_ONE, ExactHalt,
} from './exactAlgebraSolver';
import { sha256HexSync } from './craftBrainBridge';

// ---------------------------------------------------------------- helpers
const neg = (a: Rational): Rational => subRational(R_ZERO, a);
const isZero = (a: Rational): boolean => a.num === 0n;
const absR = (a: Rational): Rational => (a.num < 0n ? neg(a) : a);
const rs = rationalToString;
const proofOf = (core: unknown): string => sha256HexSync(JSON.stringify(core));
const haltMsg = (e: unknown): string =>
  e instanceof Error ? e.message : `unexpected branch failure: ${String(e)} (HALT)`;

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** Parse an exact user number (string|number|bigint); else HALT. */
function parseValue(v: unknown, what: string): Rational {
  if (typeof v !== 'string' && typeof v !== 'number' && typeof v !== 'bigint') {
    throw new ExactHalt(`${what} must be a string or number, got ${v === null ? 'null' : typeof v} (HALT)`);
  }
  if (typeof v === 'string') {
    if (v.length > 10000) throw new ExactHalt(`${what} is unreasonably long (HALT)`);
    const exp = v.match(/[eE](-?\d+)\s*$/);
    if (exp && Math.abs(Number(exp[1])) > 999) {
      throw new ExactHalt(`${what} exponent out of exact range (HALT)`);
    }
  }
  try {
    return parseRational(typeof v === 'string' ? v.replace(/,/g, '') : v);
  } catch (e) {
    if (e instanceof ExactHalt) throw new ExactHalt(`${what}: ${e.message}`);
    throw e;
  }
}

/** Rate fields: `xPercent: 5` means 5/100; `xRate: "5%"|"0.05"` is a
 *  fraction. A bare rate is never guessed to be a percent. */
function parseRate(
  obj: Rec, rateKeys: string[], percentKeys: string[], what: string,
): Rational | undefined {
  for (const k of percentKeys) {
    if (obj[k] !== undefined) return divRational(parseValue(obj[k], `${what} percent`), rational(100n));
  }
  for (const k of rateKeys) {
    if (obj[k] !== undefined) return parseValue(obj[k], `${what} rate`);
  }
  return undefined;
}

export type RoundingMode = 'half-up' | 'half-even' | 'down' | 'up' | 'none';

/** Round an exact rational to integer minor units (cents), BigInt only.
 *  'down' truncates toward zero, 'up' away from zero, 'none' keeps the
 *  exact value only when it is already a whole number of cents. */
function roundToCents(r: Rational, mode: RoundingMode, what: string): bigint {
  const scaled = mulRational(r, rational(100n)); // exact cents
  const { num, den } = scaled;
  const q = num / den; // truncates toward zero
  const rem = num % den;
  if (rem === 0n) return q;
  if (mode === 'none') {
    throw new ExactHalt(`${what} = ${rs(r)} is not a whole number of cents and rounding is 'none' (HALT)`);
  }
  const sign = num < 0n ? -1n : 1n;
  const absRem = rem < 0n ? -rem : rem;
  if (mode === 'down') return q;
  if (mode === 'up') return q + sign;
  const twice = 2n * absRem;
  if (twice > den) return q + sign;
  if (twice < den) return q;
  // exact half-cent tie
  if (mode === 'half-up') return q + sign;
  return q % 2n === 0n ? q : q + sign; // half-even
}

const centsToRational = (c: bigint): Rational => rational(c, 100n);
const centsStr = (c: bigint): string => c.toString();

function escapeXml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

/** Exact rational -> decimal string rounded half-up at `places`, BigInt only. */
function ratDecimal(r: Rational, places = 2): string {
  const scale = 10n ** BigInt(places);
  const negSign = r.num < 0n;
  const absNum = negSign ? -r.num : r.num;
  let q = (absNum * scale) / r.den;
  const rem = (absNum * scale) % r.den;
  if (2n * rem >= r.den) q += 1n;
  const intPart = q / scale;
  const fracPart = (q % scale).toString().padStart(places, '0').replace(/0+$/, '');
  const body = fracPart ? `${intPart}.${fracPart}` : `${intPart}`;
  return negSign && q !== 0n ? `-${body}` : body;
}

// ===========================================================================
// 1) solve.finance — exact invoice/tax/discount ledger + NPV
// ===========================================================================

export interface FinanceLineInput {
  id?: string; label?: string; description?: string; name?: string;
  qty?: string | number; quantity?: string | number;
  unitPrice?: string | number; price?: string | number; rate?: string | number;
  /** Claimed line amount (checked, never trusted). */
  amount?: string | number; claimedAmount?: string | number;
  discountRate?: string | number; discountPercent?: string | number;
  taxRate?: string | number; taxPercent?: string | number;
  currency?: string;
}

export interface FinanceCashflowInput {
  period?: number | string; time?: number | string; t?: number | string;
  amount: string | number;
}

export interface FinanceInput {
  currency?: string;
  lines?: FinanceLineInput[]; items?: FinanceLineInput[];
  discountRate?: string | number; discountPercent?: string | number;
  taxRate?: string | number; taxPercent?: string | number;
  vatRate?: string | number; vatPercent?: string | number;
  rounding?: RoundingMode;
  claimedSubtotal?: string | number;
  claimedGrossSubtotal?: string | number;
  claimedNetSubtotal?: string | number;
  claimedDiscount?: string | number;
  claimedTax?: string | number;
  claimedTotal?: string | number;
  /** NPV: cashflows by integer period + per-period discount rate. */
  cashflows?: Array<FinanceCashflowInput | string | number>;
  cashFlows?: Array<FinanceCashflowInput | string | number>;
  npvRate?: string | number; npvPercent?: string | number;
  discountRatePerPeriod?: string | number;
  initialInvestment?: string | number;
}

export interface FinanceLineResult {
  id: string; label: string;
  qty: string; unitPrice: string;
  grossExact: string; discountExact: string; netExact: string;
  netCents: string; taxExact: string;
  claimedAmount?: string; claimedDelta?: string;
}

export interface FinanceDiscrepancy {
  field: string;
  claimed: string; computed: string;
  /** Exact claimed − computed, major units. */
  delta: string;
  deltaCents: string;
  isOneCent: boolean;
}

export interface FinanceCertificate {
  exactGrossIdentity: boolean;
  exactNetIdentity: boolean;
  centLedgerBalanced: boolean;
  claimedChecks: Array<{ field: string; ok: boolean; delta: string }>;
  npvRecomputed: boolean;
  roundingMode: RoundingMode;
  minorUnit: '1/100';
}

export interface FinanceResult {
  status: 'OK' | 'TAARUD' | 'HALT';
  verdict: 'MUHKAM' | 'TAARUD' | 'HALT';
  haltReason?: string;
  currency: string;
  lines: FinanceLineResult[];
  grossSubtotalExact: string; grossSubtotalCents: string;
  lineDiscountExact: string;
  netSubtotalExact: string; netSubtotalCents: string;
  globalDiscountExact: string; globalDiscountCents: string;
  totalDiscountCents: string;
  taxableCents: string;
  taxExact: string; taxCents: string;
  totalExact: string; totalCents: string; totalRounded: string;
  discountRate: string; taxRate: string;
  npv?: {
    rate: string;
    cashflows: Array<{ period: number; amount: string; presentValueExact: string }>;
    npvExact: string; npvCents: string; npvRounded: string;
  };
  discrepancies: FinanceDiscrepancy[];
  furqan?: { questionEn: string; questionAr: string; field: string; delta: string };
  certificate: FinanceCertificate;
  proofSha256: string;
  exactMathVerified: boolean;
  verified: false;
}

function financeHalt(reason: string, currency = 'UNSPECIFIED'): FinanceResult {
  const base = {
    status: 'HALT' as const, verdict: 'HALT' as const, haltReason: reason,
    currency, lines: [] as FinanceLineResult[],
    grossSubtotalExact: '0', grossSubtotalCents: '0', lineDiscountExact: '0',
    netSubtotalExact: '0', netSubtotalCents: '0',
    globalDiscountExact: '0', globalDiscountCents: '0', totalDiscountCents: '0',
    taxableCents: '0', taxExact: '0', taxCents: '0',
    totalExact: '0', totalCents: '0', totalRounded: '0',
    discountRate: '0', taxRate: '0',
    discrepancies: [] as FinanceDiscrepancy[],
    certificate: {
      exactGrossIdentity: false, exactNetIdentity: false,
      centLedgerBalanced: false, claimedChecks: [], npvRecomputed: false,
      roundingMode: 'half-up' as RoundingMode, minorUnit: '1/100' as const,
    },
    exactMathVerified: false, verified: false as const,
  };
  return { ...base, proofSha256: proofOf(base) };
}

export function solveFinanceExact(input: FinanceInput): FinanceResult {
  try {
    if (!isRec(input)) throw new ExactHalt('finance input must be an object (HALT)');
    const rawLines = (input.lines ?? input.items ?? []) as unknown;
    if (!Array.isArray(rawLines)) throw new ExactHalt('finance lines must be an array (HALT)');
    if (rawLines.length > 10000) throw new ExactHalt('finance lines exceed 10000 (HALT)');
    const rawFlows = (input.cashflows ?? input.cashFlows ?? []) as unknown;
    if (!Array.isArray(rawFlows)) throw new ExactHalt('finance cashflows must be an array (HALT)');
    if (rawLines.length === 0 && rawFlows.length === 0
      && input.initialInvestment === undefined) {
      throw new ExactHalt('finance needs invoice lines or cashflows — nothing to compute, nothing fabricated (HALT)');
    }
    const rounding = (input.rounding ?? 'half-up') as RoundingMode;
    if (!['half-up', 'half-even', 'down', 'up', 'none'].includes(rounding)) {
      throw new ExactHalt(`unknown rounding mode "${String(input.rounding)}" (HALT)`);
    }
    const headerCurrency = typeof input.currency === 'string' && input.currency.trim()
      ? input.currency.trim().toUpperCase() : undefined;
    let currency = headerCurrency;
    const globalDiscountRate = parseRate(input as Rec,
      ['discountRate'], ['discountPercent'], 'discount') ?? R_ZERO;
    const globalTaxRate = parseRate(input as Rec,
      ['taxRate', 'vatRate'], ['taxPercent', 'vatPercent'], 'tax') ?? R_ZERO;
    if (cmpRational(globalDiscountRate, R_ZERO) < 0
      || cmpRational(globalDiscountRate, R_ONE) > 0) {
      throw new ExactHalt(`discount rate ${rs(globalDiscountRate)} outside [0,1] (HALT)`);
    }
    if (cmpRational(globalTaxRate, R_ZERO) < 0) {
      throw new ExactHalt(`tax rate ${rs(globalTaxRate)} is negative (HALT)`);
    }

    // --- lines: exact gross/discount/net, cent-rounded net per line.
    const lines: FinanceLineResult[] = [];
    let grossExact = R_ZERO, lineDiscountExact = R_ZERO, netExact = R_ZERO;
    let grossCents = 0n, netCents = 0n;
    let lineTaxExact = R_ZERO;
    const discrepancies: FinanceDiscrepancy[] = [];
    const claimedChecks: FinanceCertificate['claimedChecks'] = [];
    const addClaim = (field: string, claimedRaw: unknown, computedCents: bigint) => {
      if (claimedRaw === undefined) return;
      const claimed = parseValue(claimedRaw, `claimed ${field}`);
      const computed = centsToRational(computedCents);
      const delta = subRational(claimed, computed);
      claimedChecks.push({ field, ok: isZero(delta), delta: rs(delta) });
      if (!isZero(delta)) {
        const deltaCents = mulRational(delta, rational(100n));
        discrepancies.push({
          field, claimed: rs(claimed), computed: rs(computed),
          delta: rs(delta), deltaCents: rs(deltaCents),
          isOneCent: rs(absR(delta)) === '1/100',
        });
      }
    };

    rawLines.forEach((raw, i) => {
      if (!isRec(raw)) throw new ExactHalt(`finance line ${i + 1} must be an object (HALT)`);
      const label = String(raw.label ?? raw.description ?? raw.name ?? raw.id ?? `line-${i + 1}`);
      const id = String(raw.id ?? label);
      const lineCurrency = typeof raw.currency === 'string' && raw.currency.trim()
        ? raw.currency.trim().toUpperCase() : undefined;
      if (lineCurrency) {
        if (currency && currency !== lineCurrency) {
          throw new ExactHalt(
            `currency mismatch on line "${label}": ${lineCurrency} vs ${currency} — distinct currencies are never added or converted (HALT)`);
        }
        currency = lineCurrency;
      }
      const qtyRaw = raw.qty ?? raw.quantity;
      const priceRaw = raw.unitPrice ?? raw.price ?? raw.rate;
      if (qtyRaw === undefined || priceRaw === undefined) {
        throw new ExactHalt(`finance line "${label}" needs qty and unitPrice — missing quantity is named, never guessed (HALT)`);
      }
      const qty = parseValue(qtyRaw, `qty of "${label}"`);
      const unitPrice = parseValue(priceRaw, `unitPrice of "${label}"`);
      const dRate = parseRate(raw, ['discountRate'], ['discountPercent'],
        `discount of "${label}"`) ?? R_ZERO;
      if (cmpRational(dRate, R_ZERO) < 0 || cmpRational(dRate, R_ONE) > 0) {
        throw new ExactHalt(`discount rate of "${label}" outside [0,1] (HALT)`);
      }
      const tRate = parseRate(raw, ['taxRate'], ['taxPercent'],
        `tax of "${label}"`) ?? R_ZERO;
      if (cmpRational(tRate, R_ZERO) < 0) {
        throw new ExactHalt(`tax rate of "${label}" is negative (HALT)`);
      }
      const gross = mulRational(qty, unitPrice);
      const discount = mulRational(gross, dRate);
      const net = subRational(gross, discount);
      const tax = mulRational(net, tRate);
      const lineNetCents = roundToCents(net, rounding, `net of "${label}"`);
      grossExact = addRational(grossExact, gross);
      lineDiscountExact = addRational(lineDiscountExact, discount);
      netExact = addRational(netExact, net);
      lineTaxExact = addRational(lineTaxExact, tax);
      grossCents += roundToCents(gross, rounding, `gross of "${label}"`);
      netCents += lineNetCents;
      const claimedRaw = raw.claimedAmount ?? raw.amount;
      const line: FinanceLineResult = {
        id, label, qty: rs(qty), unitPrice: rs(unitPrice),
        grossExact: rs(gross), discountExact: rs(discount),
        netExact: rs(net), netCents: centsStr(lineNetCents),
        taxExact: rs(tax),
      };
      if (claimedRaw !== undefined) {
        const claimed = parseValue(claimedRaw, `claimed amount of "${label}"`);
        const delta = subRational(claimed, centsToRational(lineNetCents));
        line.claimedAmount = rs(claimed);
        line.claimedDelta = rs(delta);
        claimedChecks.push({ field: `line:${label}`, ok: isZero(delta), delta: rs(delta) });
        if (!isZero(delta)) {
          discrepancies.push({
            field: `line:${label}`, claimed: rs(claimed),
            computed: rs(centsToRational(lineNetCents)), delta: rs(delta),
            deltaCents: rs(mulRational(delta, rational(100n))),
            isOneCent: rs(absR(delta)) === '1/100',
          });
        }
      }
      lines.push(line);
    });

    // --- global discount on exact net, tax on cent taxable base +
    //     per-line tax exact; cent ledger balances by construction and
    //     is re-verified below from the emitted cent fields.
    const globalDiscountExact = mulRational(netExact, globalDiscountRate);
    const globalDiscountCents = roundToCents(globalDiscountExact, rounding, 'global discount');
    const taxableCents = netCents - globalDiscountCents;
    const globalTaxExact = mulRational(centsToRational(taxableCents), globalTaxRate);
    const taxExact = addRational(lineTaxExact, globalTaxExact);
    const taxCents = roundToCents(taxExact, rounding, 'tax');
    const totalCents = taxableCents + taxCents;
    const totalExact = addRational(
      subRational(netExact, globalDiscountExact), taxExact);
    const totalDiscountCents = (grossCents - netCents) + globalDiscountCents;

    addClaim('grossSubtotal', input.claimedGrossSubtotal ?? input.claimedSubtotal, grossCents);
    addClaim('netSubtotal', input.claimedNetSubtotal, netCents);
    addClaim('discount', input.claimedDiscount, totalDiscountCents);
    addClaim('tax', input.claimedTax, taxCents);
    addClaim('total', input.claimedTotal, totalCents);

    // --- NPV in exact rationals: PV = amount / (1+r)^period.
    let npv: FinanceResult['npv'];
    let npvRecomputed = rawFlows.length === 0 && input.initialInvestment === undefined;
    if (rawFlows.length > 0 || input.initialInvestment !== undefined) {
      const rate = parseRate(input as Rec,
        ['npvRate', 'discountRatePerPeriod'], ['npvPercent'], 'NPV discount');
      if (rate === undefined) {
        throw new ExactHalt('NPV needs an explicit per-period discount rate (npvRate as fraction or npvPercent) — never guessed (HALT)');
      }
      if (cmpRational(rate, neg(R_ONE)) <= 0) {
        throw new ExactHalt(`NPV discount rate ${rs(rate)} must exceed -1 (HALT)`);
      }
      const flows: Array<{ period: number; amount: Rational }> = [];
      if (input.initialInvestment !== undefined) {
        const inv = parseValue(input.initialInvestment, 'initialInvestment');
        flows.push({ period: 0, amount: cmpRational(inv, R_ZERO) > 0 ? neg(inv) : inv });
      }
      rawFlows.forEach((raw, i) => {
        if (isRec(raw)) {
          const pRaw = raw.period ?? raw.time ?? raw.t ?? i;
          const p = parseValue(pRaw, `cashflow ${i + 1} period`);
          if (p.den !== 1n || p.num < 0n || p.num > 1000n) {
            throw new ExactHalt(`cashflow period ${rs(p)} must be an integer in [0,1000] for exact rational discounting (HALT)`);
          }
          if (raw.amount === undefined) {
            throw new ExactHalt(`cashflow ${i + 1} needs an amount (HALT)`);
          }
          flows.push({ period: Number(p.num), amount: parseValue(raw.amount, `cashflow ${i + 1} amount`) });
        } else {
          flows.push({ period: i, amount: parseValue(raw, `cashflow ${i + 1} amount`) });
        }
      });
      const base = addRational(R_ONE, rate);
      const powRat = (b: Rational, e: number): Rational => {
        let acc = R_ONE;
        for (let k = 0; k < e; k++) acc = mulRational(acc, b);
        return acc;
      };
      let npvExact = R_ZERO;
      const flowResults = flows.map((f) => {
        const pv = divRational(f.amount, powRat(base, f.period));
        npvExact = addRational(npvExact, pv);
        return { period: f.period, amount: rs(f.amount), presentValueExact: rs(pv) };
      });
      // Independent recomputation in reverse order (exact addition is
      // associative, so any mismatch exposes an implementation bug).
      let check = R_ZERO;
      for (let i = flowResults.length - 1; i >= 0; i--) {
        check = addRational(check, parseRational(flowResults[i].presentValueExact));
      }
      npvRecomputed = rs(check) === rs(npvExact);
      const npvCents = roundToCents(npvExact, rounding, 'NPV');
      npv = {
        rate: rs(rate), cashflows: flowResults,
        npvExact: rs(npvExact), npvCents: centsStr(npvCents),
        npvRounded: rs(centsToRational(npvCents)),
      };
    }

    const certificate: FinanceCertificate = {
      exactGrossIdentity: rs(subRational(grossExact, lineDiscountExact)) === rs(netExact),
      exactNetIdentity: rs(addRational(
        subRational(netExact, globalDiscountExact), taxExact)) === rs(totalExact),
      centLedgerBalanced:
        netCents - globalDiscountCents + taxCents === totalCents
        && taxableCents === netCents - globalDiscountCents,
      claimedChecks, npvRecomputed, roundingMode: rounding, minorUnit: '1/100',
    };
    const exactMathVerified = certificate.exactGrossIdentity
      && certificate.exactNetIdentity && certificate.centLedgerBalanced
      && certificate.npvRecomputed;
    const taarud = discrepancies.length > 0;
    const first = discrepancies[0];
    const core = {
      status: taarud ? 'TAARUD' as const : 'OK' as const,
      verdict: taarud ? 'TAARUD' as const : 'MUHKAM' as const,
      currency: currency ?? 'UNSPECIFIED',
      lines,
      grossSubtotalExact: rs(grossExact), grossSubtotalCents: centsStr(grossCents),
      lineDiscountExact: rs(lineDiscountExact),
      netSubtotalExact: rs(netExact), netSubtotalCents: centsStr(netCents),
      globalDiscountExact: rs(globalDiscountExact),
      globalDiscountCents: centsStr(globalDiscountCents),
      totalDiscountCents: centsStr(totalDiscountCents),
      taxableCents: centsStr(taxableCents),
      taxExact: rs(taxExact), taxCents: centsStr(taxCents),
      totalExact: rs(totalExact), totalCents: centsStr(totalCents),
      totalRounded: rs(centsToRational(totalCents)),
      discountRate: rs(globalDiscountRate), taxRate: rs(globalTaxRate),
      ...(npv ? { npv } : {}),
      discrepancies,
      ...(first ? {
        furqan: {
          field: first.field, delta: first.delta,
          questionEn: `TAARUD on ${first.field}: claimed ${first.claimed} vs exact computed ${first.computed} (delta ${first.delta}${first.isOneCent ? ', exactly one cent' : ''}). Which source is authoritative — the claimed figure or the line-by-line ledger?`,
          questionAr: `تَعَارُض في ${first.field}: المُدَّعى ${first.claimed} مقابل المحسوب الدقيق ${first.computed} (الفرق ${first.delta}${first.isOneCent ? '، سنت واحد بالضبط' : ''}). أيّ المصدرين هو الحَكَم — الرقم المُدَّعى أم دفتر البنود بندًا بندًا؟`,
        },
      } : {}),
      certificate, exactMathVerified, verified: false as const,
    };
    return { ...core, proofSha256: proofOf(core) };
  } catch (e) {
    return financeHalt(haltMsg(e),
      typeof (input as Rec)?.currency === 'string'
        ? String((input as Rec).currency).toUpperCase() : 'UNSPECIFIED');
  }
}
export const solveFinance = solveFinanceExact;

// ===========================================================================
// 2) sim.beam — simply-supported / cantilever, point + UDL loads.
//    Canonical SI (m, N, Pa); every proof-bearing value is an exact
//    rational string. Downward load positive, upward reaction
//    positive, sagging moment positive, deflection downward positive.
//    Cantilever is fixed at x=0, free at x=L.
// ===========================================================================

export type BeamSupport = 'simply-supported' | 'cantilever';

export interface BeamPointLoadInput {
  id?: string;
  force?: string | number; forceN?: string | number; load?: string | number;
  position?: string | number; at?: string | number; x?: string | number;
  unit?: string; positionUnit?: string;
}
export interface BeamUdlInput {
  id?: string;
  intensity?: string | number; w?: string | number; load?: string | number;
  from?: string | number; start?: string | number;
  to?: string | number; end?: string | number;
  unit?: string;
}
export interface BeamInput {
  support?: string; type?: string;
  length?: string | number; span?: string | number;
  lengthM?: string | number; lengthMm?: string | number;
  unit?: string; lengthUnit?: string;
  pointLoads?: BeamPointLoadInput[]; loads?: BeamPointLoadInput[];
  udl?: BeamUdlInput | BeamUdlInput[] | string | number;
  udls?: BeamUdlInput[];
  section?: {
    width?: string | number; height?: string | number; depth?: string | number;
    unit?: string;
    momentOfInertia?: string | number; I?: string | number; inertiaUnit?: string;
    c?: string | number; sectionModulus?: string | number;
  };
  youngsModulus?: string | number; E?: string | number; elasticModulus?: string | number;
  modulusUnit?: string;
  yieldStress?: string | number; yieldUnit?: string;
  deflectionAt?: Array<string | number>;
}

export interface BeamResult {
  status: 'OK' | 'HALT';
  haltReason?: string;
  support: BeamSupport;
  lengthM: string;
  reactions: {
    leftN?: string; rightN?: string; fixedN?: string;
    /** Internal fixed-end moment, sagging-positive (negative under gravity load). */
    fixedEndMomentNm?: string;
    /** Wall reaction moment, counter-clockwise positive. */
    reactionMomentNm?: string;
  };
  totalLoadN: string;
  shear: { maxN: string; minN: string; maxAbsN: string; maxAbsAtM: string };
  moment: { maxNm: string; minNm: string; maxAbsNm: string; maxAbsAtM: string };
  section: {
    momentOfInertiaM4?: string; cM?: string; sectionModulusM3?: string;
  };
  stress?: {
    maxAbsPa: string; maxAbsMPa: string;
    yieldPa?: string; utilization?: string; withinYield?: boolean;
  };
  deflection?: {
    maxAbsDownwardM: string; maxAbsAtM: string; maxAbsDownwardMm: string;
    characteristic: Array<{ label: string; xM: string; deflectionDownwardM: string }>;
  };
  equilibrium: { sumFyN: string; sumMomentNm: string; residual: string; ok: boolean };
  certificate: {
    equilibriumExact: boolean;
    boundaryMomentsExact: boolean;
    deflectionBoundaryExact: boolean | null;
    dimensional: boolean;
  };
  beamSvg: string;
  proofSha256: string;
  exactMathVerified: boolean;
  verified: false;
}

// Exact unit factors to canonical SI, by dimension category.
const LENGTH_UNITS: Record<string, Rational> = {
  m: R_ONE, meter: R_ONE, meters: R_ONE, metre: R_ONE, metres: R_ONE,
  'متر': R_ONE, 'أمتار': R_ONE, 'امتار': R_ONE, 'م': R_ONE,
  mm: rational(1n, 1000n), 'مم': rational(1n, 1000n), millimeter: rational(1n, 1000n), millimeters: rational(1n, 1000n),
  cm: rational(1n, 100n), 'سم': rational(1n, 100n), centimeter: rational(1n, 100n), centimeters: rational(1n, 100n),
  km: rational(1000n), 'كم': rational(1000n),
  in: rational(254n, 10000n), inch: rational(254n, 10000n), inches: rational(254n, 10000n), 'بوصة': rational(254n, 10000n),
  ft: rational(3048n, 10000n), foot: rational(3048n, 10000n), feet: rational(3048n, 10000n), 'قدم': rational(3048n, 10000n),
};
const FORCE_UNITS: Record<string, Rational> = {
  n: R_ONE, newton: R_ONE, newtons: R_ONE, 'نيوتن': R_ONE,
  kn: rational(1000n), 'كيلونيوتن': rational(1000n),
  mn: rational(1000000n),
  lbf: rational(44482216152605n, 10000000000000n),
  kgf: rational(980665n, 100000n),
};
const PRESSURE_UNITS: Record<string, Rational> = {
  pa: R_ONE, pascal: R_ONE, 'باسكال': R_ONE,
  kpa: rational(1000n), mpa: rational(1000000n), gpa: rational(1000000000n),
  'ميجاباسكال': rational(1000000n), 'جيجاباسكال': rational(1000000000n),
  'n/mm2': rational(1000000n), 'n/mm^2': rational(1000000n),
  'kn/m2': rational(1000n), 'kn/m^2': rational(1000n),
};
const INERTIA_UNITS: Record<string, Rational> = {
  'm4': R_ONE, 'm^4': R_ONE,
  'mm4': rational(1n, 1000000000000n), 'mm^4': rational(1n, 1000000000000n),
  'cm4': rational(1n, 100000000n), 'cm^4': rational(1n, 100000000n),
  'in4': rational(4162314256n, 100000000000000n), 'in^4': rational(4162314256n, 100000000000000n),
};

/** Parse "<number> <unit>" or a bare number with a default unit into
 *  canonical SI exact rational. Wrong-dimension units HALT. */
function parseDimensional(
  raw: unknown, table: Record<string, Rational>, defaultUnit: string,
  what: string, extraTables?: Array<[string, Record<string, Rational>]>,
): Rational {
  if (typeof raw === 'number' || typeof raw === 'bigint') {
    const f = table[defaultUnit.toLowerCase()];
    if (!f) throw new ExactHalt(`${what}: unknown default unit "${defaultUnit}" (HALT)`);
    return mulRational(parseValue(raw, what), f);
  }
  if (typeof raw !== 'string') {
    throw new ExactHalt(`${what} must be a number or "<number> <unit>" string (HALT)`);
  }
  const s = normalizeNumerals(raw.trim()).replace(/,/g, '');
  const m = s.match(/^(-?(?:\d+(?:\.\d*)?|\.\d+)(?:\s*\/\s*\d+)?)\s*(.*)$/);
  if (!m) throw new ExactHalt(`${what}: unparseable quantity "${raw}" (HALT)`);
  const value = parseValue(m[1].replace(/\s+/g, ''), what);
  const unitRaw = (m[2] ?? '').trim();
  if (!unitRaw) {
    const f = table[defaultUnit.toLowerCase()];
    if (!f) throw new ExactHalt(`${what}: unknown default unit "${defaultUnit}" (HALT)`);
    return mulRational(value, f);
  }
  const unit = unitRaw.toLowerCase().replace(/\s+/g, '');
  const f = table[unit] ?? table[unitRaw];
  if (f) return mulRational(value, f);
  for (const [dimName, other] of extraTables ?? []) {
    if (other[unit] || other[unitRaw]) {
      throw new ExactHalt(
        `${what}: unit "${unitRaw}" is ${dimName}, dimensionally incompatible here — no silent coercion (HALT)`);
    }
  }
  throw new ExactHalt(`${what}: unknown unit "${unitRaw}" (HALT)`);
}

const DIM_TABLES: Array<[string, Record<string, Rational>]> = [
  ['a length', LENGTH_UNITS], ['a force', FORCE_UNITS],
  ['a pressure/stress', PRESSURE_UNITS], ['a moment of inertia', INERTIA_UNITS],
];

/** Distributed load intensity -> N/m exact. Units: N/m, kN/m, N/mm, kN/mm. */
function parseUdlIntensity(raw: unknown, defaultUnit: string, what: string): Rational {
  if (typeof raw === 'string') {
    const s = normalizeNumerals(raw.trim()).replace(/,/g, '');
    const m = s.match(/^(-?(?:\d+(?:\.\d*)?|\.\d+)(?:\s*\/\s*\d+)?)\s*(.*)$/);
    if (!m) throw new ExactHalt(`${what}: unparseable quantity "${raw}" (HALT)`);
    const unit = (m[2] ?? '').trim().toLowerCase().replace(/\s+/g, '');
    if (unit) {
      const parts = unit.split('/');
      if (parts.length !== 2) {
        throw new ExactHalt(`${what}: unit "${m[2]}" is not force/length (e.g. kN/m) — dimensionally incompatible (HALT)`);
      }
      const ff = FORCE_UNITS[parts[0]];
      const lf = LENGTH_UNITS[parts[1]];
      if (!ff || !lf) throw new ExactHalt(`${what}: unknown distributed-load unit "${m[2]}" (HALT)`);
      return mulRational(parseValue(m[1].replace(/\s+/g, ''), what), divRational(ff, lf));
    }
    raw = m[1];
  }
  const parts = defaultUnit.toLowerCase().replace(/\s+/g, '').split('/');
  if (parts.length !== 2 || !FORCE_UNITS[parts[0]] || !LENGTH_UNITS[parts[1]]) {
    throw new ExactHalt(`${what}: unknown default unit "${defaultUnit}" (HALT)`);
  }
  return mulRational(parseValue(raw, what),
    divRational(FORCE_UNITS[parts[0]], LENGTH_UNITS[parts[1]]));
}

// Exact polynomial in x, coefficients ascending.
type Poly = Rational[];
const polyEval = (p: Poly, x: Rational): Rational => {
  let acc = R_ZERO, pow = R_ONE;
  for (const c of p) { acc = addRational(acc, mulRational(c, pow)); pow = mulRational(pow, x); }
  return acc;
};
const polyAdd = (a: Poly, b: Poly): Poly => {
  const out: Poly = [];
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    out.push(addRational(a[i] ?? R_ZERO, b[i] ?? R_ZERO));
  }
  return out;
};
const polyScale = (a: Poly, k: Rational): Poly => a.map((c) => mulRational(c, k));
/** Integral with zero constant: ∫p dx. */
const polyIntegral = (p: Poly): Poly =>
  [R_ZERO, ...p.map((c, i) => divRational(c, rational(BigInt(i + 1))))];

function beamHalt(reason: string, support: BeamSupport = 'simply-supported'): BeamResult {
  const core = {
    status: 'HALT' as const, haltReason: reason, support, lengthM: '0',
    reactions: {}, totalLoadN: '0',
    shear: { maxN: '0', minN: '0', maxAbsN: '0', maxAbsAtM: '0' },
    moment: { maxNm: '0', minNm: '0', maxAbsNm: '0', maxAbsAtM: '0' },
    section: {},
    equilibrium: { sumFyN: '0', sumMomentNm: '0', residual: '0', ok: false },
    certificate: {
      equilibriumExact: false, boundaryMomentsExact: false,
      deflectionBoundaryExact: null, dimensional: false,
    },
    exactMathVerified: false, verified: false as const,
  };
  const svg = [
    '<svg xmlns="http://www.w3.org/2000/svg" width="900" height="200" viewBox="0 0 900 200">',
    '<rect x="0" y="0" width="900" height="200" fill="#ffffff"/>',
    '<text x="20" y="34" font-family="sans-serif" font-size="17" fill="#16324f">Beam — HALT</text>',
    `<text x="20" y="70" font-family="sans-serif" font-size="13" fill="#b91c1c">${escapeXml(reason)}</text>`,
    '<text x="20" y="100" font-family="sans-serif" font-size="11" fill="#5a6b7a">No result fabricated · verified: false</text>',
    '</svg>',
  ].join('\n') + '\n';
  return { ...core, beamSvg: svg, proofSha256: proofOf(core) };
}

export function simulateBeam(input: BeamInput): BeamResult {
  let support: BeamSupport = 'simply-supported';
  try {
    if (!isRec(input)) throw new ExactHalt('beam input must be an object (HALT)');
    const supportRaw = String(input.support ?? input.type ?? '').toLowerCase()
      .replace(/[\s_]+/g, '-');
    if (['simply-supported', 'simple', 'ss', 'pin-roller', ''].includes(supportRaw)) {
      support = 'simply-supported';
    } else if (['cantilever', 'fixed-free', 'fixed'].includes(supportRaw)) {
      support = 'cantilever';
    } else {
      throw new ExactHalt(`unknown beam support "${String(input.support ?? input.type)}" — supported: simply-supported, cantilever (HALT)`);
    }
    const lengthUnit = String(input.lengthUnit ?? input.unit ?? 'm');
    const L = input.lengthM !== undefined
      ? parseDimensional(input.lengthM, LENGTH_UNITS, 'm', 'beam length', DIM_TABLES)
      : input.lengthMm !== undefined
        ? parseDimensional(input.lengthMm, LENGTH_UNITS, 'mm', 'beam length', DIM_TABLES)
        : parseDimensional(input.length ?? input.span, LENGTH_UNITS, lengthUnit,
          'beam length (span)', DIM_TABLES);
    if (cmpRational(L, R_ZERO) <= 0) {
      throw new ExactHalt(`beam length must be positive, got ${rs(L)} m (HALT)`);
    }

    const rawPoints = (input.pointLoads ?? input.loads ?? []) as unknown;
    if (!Array.isArray(rawPoints)) throw new ExactHalt('beam pointLoads must be an array (HALT)');
    const points = rawPoints.map((raw, i) => {
      if (!isRec(raw)) throw new ExactHalt(`point load ${i + 1} must be an object (HALT)`);
      const forceRaw = raw.force ?? raw.forceN ?? raw.load;
      const posRaw = raw.position ?? raw.at ?? raw.x;
      if (forceRaw === undefined) throw new ExactHalt(`point load ${i + 1} needs a force (HALT)`);
      if (posRaw === undefined) {
        throw new ExactHalt(`point load ${i + 1} needs a position along the span — missing quantity named, never guessed (HALT)`);
      }
      const force = parseDimensional(forceRaw, FORCE_UNITS,
        String(raw.unit ?? 'N'), `point load ${i + 1} force`, DIM_TABLES);
      const pos = parseDimensional(posRaw, LENGTH_UNITS,
        String(raw.positionUnit ?? lengthUnit), `point load ${i + 1} position`, DIM_TABLES);
      if (cmpRational(pos, R_ZERO) < 0 || cmpRational(pos, L) > 0) {
        throw new ExactHalt(`point load ${i + 1} at ${rs(pos)} m is outside the span [0, ${rs(L)}] m (HALT)`);
      }
      return { id: String(raw.id ?? `P${i + 1}`), force, pos };
    });

    const rawUdls: unknown[] = [];
    if (Array.isArray(input.udls)) rawUdls.push(...input.udls);
    if (Array.isArray(input.udl)) rawUdls.push(...input.udl);
    else if (input.udl !== undefined) {
      rawUdls.push(isRec(input.udl) ? input.udl : { intensity: input.udl });
    }
    const udls = rawUdls.map((raw, i) => {
      if (!isRec(raw)) throw new ExactHalt(`UDL ${i + 1} must be an object (HALT)`);
      const intRaw = raw.intensity ?? raw.w ?? raw.load;
      if (intRaw === undefined) throw new ExactHalt(`UDL ${i + 1} needs an intensity (HALT)`);
      const w = parseUdlIntensity(intRaw, String(raw.unit ?? 'N/m'), `UDL ${i + 1} intensity`);
      const from = raw.from ?? raw.start;
      const to = raw.to ?? raw.end;
      const start = from === undefined ? R_ZERO
        : parseDimensional(from, LENGTH_UNITS, lengthUnit, `UDL ${i + 1} start`, DIM_TABLES);
      const end = to === undefined ? L
        : parseDimensional(to, LENGTH_UNITS, lengthUnit, `UDL ${i + 1} end`, DIM_TABLES);
      if (cmpRational(start, R_ZERO) < 0 || cmpRational(end, L) > 0
        || cmpRational(end, start) <= 0) {
        throw new ExactHalt(`UDL ${i + 1} extent [${rs(start)}, ${rs(end)}] m must satisfy 0 <= start < end <= ${rs(L)} (HALT)`);
      }
      return { id: String(raw.id ?? `w${i + 1}`), w, start, end };
    });
    if (points.length === 0 && udls.length === 0) {
      throw new ExactHalt('beam needs at least one point load or UDL — nothing fabricated (HALT)');
    }

    // --- reactions by exact equilibrium.
    let totalLoad = R_ZERO;
    let loadMomentAboutLeft = R_ZERO; // Σ P·a + Σ w·len·centroid
    for (const p of points) {
      totalLoad = addRational(totalLoad, p.force);
      loadMomentAboutLeft = addRational(loadMomentAboutLeft, mulRational(p.force, p.pos));
    }
    for (const u of udls) {
      const len = subRational(u.end, u.start);
      const resultant = mulRational(u.w, len);
      const centroid = divRational(addRational(u.start, u.end), rational(2n));
      totalLoad = addRational(totalLoad, resultant);
      loadMomentAboutLeft = addRational(loadMomentAboutLeft, mulRational(resultant, centroid));
    }
    let reactionLeft = R_ZERO, reactionRight = R_ZERO, fixedMomentInternal = R_ZERO;
    if (support === 'simply-supported') {
      reactionRight = divRational(loadMomentAboutLeft, L);
      reactionLeft = subRational(totalLoad, reactionRight);
    } else {
      reactionLeft = totalLoad;
      fixedMomentInternal = neg(loadMomentAboutLeft);
    }
    const sumFy = subRational(
      support === 'simply-supported'
        ? addRational(reactionLeft, reactionRight) : reactionLeft,
      totalLoad);
    // ΣM about left support, counter-clockwise positive: reactions
    // R_B·L (SS) or wall moment −M_fixed_internal (cantilever), minus
    // clockwise load moment.
    const sumMoment = subRational(
      support === 'simply-supported'
        ? mulRational(reactionRight, L) : neg(fixedMomentInternal),
      loadMomentAboutLeft);

    // --- shear / moment exact piecewise evaluation.
    const shearAt = (x: Rational, side: 'left' | 'right'): Rational => {
      let v = reactionLeft;
      for (const p of points) {
        const c = cmpRational(p.pos, x);
        if (c < 0 || (c === 0 && side === 'right')) v = subRational(v, p.force);
      }
      for (const u of udls) {
        const covered = cmpRational(x, u.start) <= 0 ? R_ZERO
          : cmpRational(x, u.end) >= 0 ? subRational(u.end, u.start)
            : subRational(x, u.start);
        v = subRational(v, mulRational(u.w, covered));
      }
      return v;
    };
    const momentAt = (x: Rational): Rational => {
      let m = addRational(fixedMomentInternal, mulRational(reactionLeft, x));
      for (const p of points) {
        if (cmpRational(x, p.pos) > 0) {
          m = subRational(m, mulRational(p.force, subRational(x, p.pos)));
        }
      }
      for (const u of udls) {
        const a = subRational(x, u.start);
        const b = subRational(x, u.end);
        const term = (t: Rational) => cmpRational(t, R_ZERO) > 0
          ? mulRational(u.w, divRational(mulRational(t, t), rational(2n))) : R_ZERO;
        m = subRational(m, subRational(term(a), term(b)));
      }
      return m;
    };

    const breakpoints = new Map<string, Rational>();
    const addBp = (x: Rational) => breakpoints.set(rs(x), x);
    addBp(R_ZERO); addBp(L);
    points.forEach((p) => addBp(p.pos));
    udls.forEach((u) => { addBp(u.start); addBp(u.end); });
    const sortedBp = [...breakpoints.values()]
      .sort((a, b) => cmpRational(a, b));

    // Moment extrema candidates: breakpoints + shear-zero crossings
    // inside UDL segments (V linear there, exact rational root).
    const momentCandidates = [...sortedBp];
    for (let i = 0; i + 1 < sortedBp.length; i++) {
      const x0 = sortedBp[i], x1 = sortedBp[i + 1];
      const v0 = shearAt(x0, 'right'), v1 = shearAt(x1, 'left');
      if (!isZero(subRational(v0, v1))
        && cmpRational(v0, R_ZERO) * cmpRational(v1, R_ZERO) < 0) {
        // V(x) = v0 - w_eff (x-x0); root x0 + v0/w_eff, w_eff=(v0-v1)/(x1-x0)
        const wEff = divRational(subRational(v0, v1), subRational(x1, x0));
        momentCandidates.push(addRational(x0, divRational(v0, wEff)));
      }
    }
    let shearMax = shearAt(R_ZERO, 'right'), shearMin = shearMax;
    let shearMaxAbs = absR(shearMax), shearMaxAbsAt = R_ZERO;
    for (const x of sortedBp) {
      for (const side of ['left', 'right'] as const) {
        const v = shearAt(x, side);
        if (cmpRational(v, shearMax) > 0) shearMax = v;
        if (cmpRational(v, shearMin) < 0) shearMin = v;
        if (cmpRational(absR(v), shearMaxAbs) > 0) {
          shearMaxAbs = absR(v); shearMaxAbsAt = x;
        }
      }
    }
    let momentMax = momentAt(R_ZERO), momentMin = momentMax;
    let momentMaxAbs = absR(momentMax), momentMaxAbsAt = R_ZERO;
    for (const x of momentCandidates) {
      const m = momentAt(x);
      if (cmpRational(m, momentMax) > 0) momentMax = m;
      if (cmpRational(m, momentMin) < 0) momentMin = m;
      if (cmpRational(absR(m), momentMaxAbs) > 0) {
        momentMaxAbs = absR(m); momentMaxAbsAt = x;
      }
    }

    // --- section properties (rectangular b×h, or explicit I / c / S).
    const sec = isRec(input.section) ? input.section : {};
    const secUnit = String(sec.unit ?? 'mm');
    let inertia: Rational | undefined;
    let cDist: Rational | undefined;
    let sectionModulus: Rational | undefined;
    if (sec.width !== undefined && (sec.height !== undefined || sec.depth !== undefined)) {
      const b = parseDimensional(sec.width, LENGTH_UNITS, secUnit, 'section width', DIM_TABLES);
      const h = parseDimensional(sec.height ?? sec.depth, LENGTH_UNITS, secUnit, 'section depth', DIM_TABLES);
      if (cmpRational(b, R_ZERO) <= 0 || cmpRational(h, R_ZERO) <= 0) {
        throw new ExactHalt('section width/depth must be positive (HALT)');
      }
      inertia = divRational(mulRational(b, mulRational(h, mulRational(h, h))), rational(12n));
      cDist = divRational(h, rational(2n));
    }
    const inertiaRaw = sec.momentOfInertia ?? sec.I;
    if (inertiaRaw !== undefined) {
      inertia = parseDimensional(inertiaRaw, INERTIA_UNITS,
        String(sec.inertiaUnit ?? 'mm4'), 'moment of inertia', DIM_TABLES);
      if (cmpRational(inertia, R_ZERO) <= 0) {
        throw new ExactHalt('moment of inertia must be positive (HALT)');
      }
    }
    if (sec.c !== undefined) {
      cDist = parseDimensional(sec.c, LENGTH_UNITS, secUnit, 'section c', DIM_TABLES);
    } else if ((sec.height !== undefined || sec.depth !== undefined) && cDist === undefined) {
      const h = parseDimensional(sec.height ?? sec.depth, LENGTH_UNITS, secUnit, 'section depth', DIM_TABLES);
      cDist = divRational(h, rational(2n));
    }
    if (sec.sectionModulus !== undefined) {
      // m^3 / mm^3 section modulus via length^3 factors.
      const sRaw = sec.sectionModulus;
      const sUnit = String(sec.inertiaUnit ?? 'mm3').toLowerCase();
      const cube: Record<string, Rational> = {
        'm3': R_ONE, 'm^3': R_ONE,
        'mm3': rational(1n, 1000000000n), 'mm^3': rational(1n, 1000000000n),
        'cm3': rational(1n, 1000000n), 'cm^3': rational(1n, 1000000n),
      };
      if (typeof sRaw === 'string' && /[a-z]/i.test(sRaw)) {
        const m = normalizeNumerals(sRaw.trim()).match(/^(-?[\d./]+)\s*(.+)$/);
        const f = m ? cube[m[2].trim().toLowerCase().replace(/\s+/g, '')] : undefined;
        if (!m || !f) throw new ExactHalt(`section modulus: unknown unit in "${sRaw}" (HALT)`);
        sectionModulus = mulRational(parseValue(m[1], 'section modulus'), f);
      } else {
        const f = cube[sUnit];
        if (!f) throw new ExactHalt(`section modulus: unknown unit "${sUnit}" (HALT)`);
        sectionModulus = mulRational(parseValue(sRaw, 'section modulus'), f);
      }
    } else if (inertia && cDist && !isZero(cDist)) {
      sectionModulus = divRational(inertia, cDist);
    }

    let stress: BeamResult['stress'];
    if (sectionModulus && !isZero(sectionModulus)) {
      const maxStress = divRational(momentMaxAbs, sectionModulus);
      stress = {
        maxAbsPa: rs(maxStress),
        maxAbsMPa: rs(divRational(maxStress, rational(1000000n))),
      };
      if (input.yieldStress !== undefined) {
        const yieldPa = parseDimensional(input.yieldStress, PRESSURE_UNITS,
          String(input.yieldUnit ?? 'MPa'), 'yield stress', DIM_TABLES);
        if (cmpRational(yieldPa, R_ZERO) <= 0) {
          throw new ExactHalt('yield stress must be positive (HALT)');
        }
        stress.yieldPa = rs(yieldPa);
        stress.utilization = rs(divRational(maxStress, yieldPa));
        stress.withinYield = cmpRational(maxStress, yieldPa) <= 0;
      }
    }

    // --- deflection by exact piecewise polynomial integration of
    //     EI·v'' = M(x) (v upward); reported downward-positive.
    const eRaw = input.youngsModulus ?? input.E ?? input.elasticModulus;
    let deflection: BeamResult['deflection'];
    let deflectionBoundaryExact: boolean | null = null;
    let deflectionPoly: Array<{ x0: Rational; x1: Rational; v: Poly }> | null = null;
    if (eRaw !== undefined && inertia) {
      const E = parseDimensional(eRaw, PRESSURE_UNITS,
        String(input.modulusUnit ?? 'GPa'), "Young's modulus", DIM_TABLES);
      if (cmpRational(E, R_ZERO) <= 0) {
        throw new ExactHalt("Young's modulus must be positive (HALT)");
      }
      const EI = mulRational(E, inertia);
      // Moment polynomial on each segment (global x coefficients):
      // M(x) = M0 + R x − Σ P<x−a> − Σ (w/2)(<x−s>² − <x−e>²)
      const momentPoly = (x0: Rational): Poly => {
        let p: Poly = [fixedMomentInternal, reactionLeft];
        for (const pt of points) {
          if (cmpRational(pt.pos, x0) <= 0) {
            p = polyAdd(p, [mulRational(pt.force, pt.pos), neg(pt.force)]);
          }
        }
        for (const u of udls) {
          const half = divRational(u.w, rational(2n));
          if (cmpRational(u.start, x0) <= 0) {
            p = polyAdd(p, polyScale(
              [mulRational(u.start, u.start), neg(mulRational(rational(2n), u.start)), R_ONE],
              neg(half)));
          }
          if (cmpRational(u.end, x0) <= 0) {
            p = polyAdd(p, polyScale(
              [mulRational(u.end, u.end), neg(mulRational(rational(2n), u.end)), R_ONE],
              half));
          }
        }
        return p;
      };
      // Propagate slope/deflection polynomials with unknown initial
      // slope θ0 (SS) — v = v0 + θ0·x + particular, linear in θ0.
      const buildWithTheta0 = (theta0: Rational) => {
        const segs: Array<{ x0: Rational; x1: Rational; v: Poly }> = [];
        let slopeAtStart = theta0; // cantilever: θ(0)=0 enforced by caller
        let vAtStart = R_ZERO;
        for (let i = 0; i + 1 < sortedBp.length; i++) {
          const x0 = sortedBp[i], x1 = sortedBp[i + 1];
          const curvature = polyScale(momentPoly(x0), divRational(R_ONE, EI));
          const slopePart = polyIntegral(curvature);
          const slope: Poly = polyAdd(slopePart,
            [subRational(slopeAtStart, polyEval(slopePart, x0))]);
          const vPart = polyIntegral(slope);
          const v: Poly = polyAdd(vPart, [subRational(vAtStart, polyEval(vPart, x0))]);
          segs.push({ x0, x1, v });
          slopeAtStart = polyEval(slope, x1);
          vAtStart = polyEval(v, x1);
        }
        return { segs, vEnd: vAtStart };
      };
      let theta0 = R_ZERO;
      if (support === 'simply-supported') {
        // v(L) is affine in θ0 with slope L: θ0 = −v(L;θ0=0)/L.
        const probe = buildWithTheta0(R_ZERO);
        theta0 = neg(divRational(probe.vEnd, L));
      }
      const built = buildWithTheta0(theta0);
      deflectionPoly = built.segs;
      const vAt = (x: Rational): Rational => {
        const seg = built.segs.find((s) => cmpRational(x, s.x1) <= 0)
          ?? built.segs[built.segs.length - 1];
        return polyEval(seg.v, x);
      };
      deflectionBoundaryExact = support === 'simply-supported'
        ? isZero(vAt(R_ZERO)) && isZero(vAt(L))
        : isZero(vAt(R_ZERO)) && isZero(theta0);
      const characteristic: NonNullable<BeamResult['deflection']>['characteristic'] = [];
      const addChar = (label: string, x: Rational) => {
        characteristic.push({
          label, xM: rs(x),
          deflectionDownwardM: rs(neg(vAt(x))),
        });
      };
      if (support === 'simply-supported') addChar('midspan', divRational(L, rational(2n)));
      else addChar('tip', L);
      for (const p of points) addChar(`under ${p.id}`, p.pos);
      for (const u of udls) {
        addChar(`UDL ${u.id} centroid`, divRational(addRational(u.start, u.end), rational(2n)));
      }
      if (Array.isArray(input.deflectionAt)) {
        input.deflectionAt.forEach((raw, i) => {
          const x = parseDimensional(raw, LENGTH_UNITS, lengthUnit,
            `deflectionAt ${i + 1}`, DIM_TABLES);
          if (cmpRational(x, R_ZERO) < 0 || cmpRational(x, L) > 0) {
            throw new ExactHalt(`deflectionAt ${rs(x)} m outside span (HALT)`);
          }
          addChar(`x=${rs(x)} m`, x);
        });
      }
      // Max over characteristic points + breakpoints + exact rational
      // sample grid (denominator 40) — labelled sampled maximum; the
      // characteristic values themselves are exact closed-form.
      let maxDown = R_ZERO, maxAt = R_ZERO;
      const consider = (x: Rational) => {
        const d = neg(vAt(x));
        if (cmpRational(absR(d), absR(maxDown)) > 0) { maxDown = d; maxAt = x; }
      };
      characteristic.forEach((ch) => consider(parseRational(ch.xM)));
      sortedBp.forEach(consider);
      for (let k = 0; k <= 40; k++) {
        consider(divRational(mulRational(L, rational(BigInt(k))), rational(40n)));
      }
      deflection = {
        maxAbsDownwardM: rs(absR(maxDown)),
        maxAbsAtM: rs(maxAt),
        maxAbsDownwardMm: rs(mulRational(absR(maxDown), rational(1000n))),
        characteristic,
      };
    }

    const boundaryMomentsExact = support === 'simply-supported'
      ? isZero(momentAt(R_ZERO)) && isZero(momentAt(L))
      : isZero(momentAt(L)) && isZero(shearAt(L, 'right'));
    const equilibriumExact = isZero(sumFy) && isZero(sumMoment);
    const certificate = {
      equilibriumExact, boundaryMomentsExact, deflectionBoundaryExact,
      dimensional: true,
    };
    const exactMathVerified = equilibriumExact && boundaryMomentsExact
      && deflectionBoundaryExact !== false;

    const core = {
      status: 'OK' as const, support, lengthM: rs(L),
      reactions: support === 'simply-supported'
        ? { leftN: rs(reactionLeft), rightN: rs(reactionRight) }
        : {
          fixedN: rs(reactionLeft),
          fixedEndMomentNm: rs(fixedMomentInternal),
          reactionMomentNm: rs(neg(fixedMomentInternal)),
        },
      totalLoadN: rs(totalLoad),
      shear: {
        maxN: rs(shearMax), minN: rs(shearMin),
        maxAbsN: rs(shearMaxAbs), maxAbsAtM: rs(shearMaxAbsAt),
      },
      moment: {
        maxNm: rs(momentMax), minNm: rs(momentMin),
        maxAbsNm: rs(momentMaxAbs), maxAbsAtM: rs(momentMaxAbsAt),
      },
      section: {
        ...(inertia ? { momentOfInertiaM4: rs(inertia) } : {}),
        ...(cDist ? { cM: rs(cDist) } : {}),
        ...(sectionModulus ? { sectionModulusM3: rs(sectionModulus) } : {}),
      },
      ...(stress ? { stress } : {}),
      ...(deflection ? { deflection } : {}),
      equilibrium: {
        sumFyN: rs(sumFy), sumMomentNm: rs(sumMoment),
        residual: rs(addRational(absR(sumFy), absR(sumMoment))),
        ok: equilibriumExact,
      },
      certificate, exactMathVerified, verified: false as const,
    };

    // --- SVG: beam + shear + bending, generous right padding (labels
    //     live in x ∈ [680, 880] of a 900-wide canvas; plot ends 660).
    const toNum = (r: Rational): number => Number(r.num) / Number(r.den);
    const W = 900, H = 600, plotL = 70, plotR = 660;
    const xPx = (x: Rational): number =>
      plotL + (toNum(x) / Math.max(toNum(L), 1e-12)) * (plotR - plotL);
    const fmt = (n: number): string => {
      const s = n.toFixed(2);
      return Number(s) === 0 ? '0.00' : s;
    };
    const diagram = (
      title: string, top: number, height: number,
      valueAt: (x: Rational) => Rational, unit: string, color: string,
      maxAbs: Rational, maxLabel: string,
    ): string[] => {
      const midY = top + height / 2;
      const scale = toNum(maxAbs) > 0 ? (height / 2 - 14) / toNum(maxAbs) : 0;
      const pts: string[] = [];
      const N = 80;
      for (let k = 0; k <= N; k++) {
        const x = divRational(mulRational(L, rational(BigInt(k))), rational(BigInt(N)));
        const y = midY - toNum(valueAt(x)) * scale;
        pts.push(`${fmt(xPx(x))},${fmt(y)}`);
      }
      return [
        `<text x="${plotL}" y="${top - 8}" font-family="sans-serif" font-size="13" fill="#16324f">${escapeXml(title)}</text>`,
        `<line x1="${plotL}" y1="${fmt(midY)}" x2="${plotR}" y2="${fmt(midY)}" stroke="#94a3b8" stroke-width="1"/>`,
        `<polyline points="${pts.join(' ')}" fill="none" stroke="${color}" stroke-width="2"/>`,
        `<text x="680" y="${fmt(midY - 6)}" font-family="sans-serif" font-size="12" fill="${color}">max |${escapeXml(title.split(' ')[0])}| = ${escapeXml(maxLabel)} ${unit}</text>`,
        `<text x="680" y="${fmt(midY + 14)}" font-family="sans-serif" font-size="11" fill="#5a6b7a">exact rational, SI</text>`,
      ];
    };
    const svgParts: string[] = [
      `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`,
      `<rect x="0" y="0" width="${W}" height="${H}" fill="#ffffff"/>`,
      `<text x="20" y="32" font-family="sans-serif" font-size="17" fill="#16324f">Beam (${support}) — shear &amp; bending</text>`,
      `<text x="20" y="52" font-family="sans-serif" font-size="11" fill="#5a6b7a">span ${escapeXml(ratDecimal(L, 4))} m · total load ${escapeXml(ratDecimal(totalLoad, 2))} N · equilibrium residual ${escapeXml(core.equilibrium.residual)} · verified: false</text>`,
      // beam schematic
      `<line x1="${plotL}" y1="110" x2="${plotR}" y2="110" stroke="#16324f" stroke-width="4"/>`,
    ];
    if (support === 'simply-supported') {
      svgParts.push(
        `<polygon points="${plotL - 12},132 ${plotL + 12},132 ${plotL},114" fill="none" stroke="#24507a" stroke-width="2"/>`,
        `<polygon points="${plotR - 12},132 ${plotR + 12},132 ${plotR},114" fill="none" stroke="#24507a" stroke-width="2"/>`,
        `<text x="680" y="104" font-family="sans-serif" font-size="12" fill="#24507a">R_left = ${escapeXml(ratDecimal(reactionLeft, 2))} N</text>`,
        `<text x="680" y="124" font-family="sans-serif" font-size="12" fill="#24507a">R_right = ${escapeXml(ratDecimal(reactionRight, 2))} N</text>`,
      );
    } else {
      svgParts.push(
        `<line x1="${plotL}" y1="78" x2="${plotL}" y2="142" stroke="#24507a" stroke-width="5"/>`,
        ...[84, 100, 116, 132].map((y) =>
          `<line x1="${plotL}" y1="${y}" x2="${plotL - 14}" y2="${y + 10}" stroke="#24507a" stroke-width="1.5"/>`),
        `<text x="680" y="104" font-family="sans-serif" font-size="12" fill="#24507a">R_fixed = ${escapeXml(ratDecimal(reactionLeft, 2))} N</text>`,
        `<text x="680" y="124" font-family="sans-serif" font-size="12" fill="#24507a">M_fixed = ${escapeXml(ratDecimal(fixedMomentInternal, 2))} N·m</text>`,
      );
    }
    for (const p of points) {
      const x = xPx(p.pos);
      svgParts.push(
        `<line x1="${fmt(x)}" y1="72" x2="${fmt(x)}" y2="104" stroke="#b91c1c" stroke-width="2"/>`,
        `<polygon points="${fmt(x - 5)},96 ${fmt(x + 5)},96 ${fmt(x)},108" fill="#b91c1c"/>`,
        `<text x="${fmt(x + 6)}" y="76" font-family="sans-serif" font-size="11" fill="#b91c1c">${escapeXml(p.id)} ${escapeXml(ratDecimal(p.force, 2))} N @ ${escapeXml(ratDecimal(p.pos, 3))} m</text>`,
      );
    }
    for (const u of udls) {
      const x0 = xPx(u.start), x1 = xPx(u.end);
      svgParts.push(
        `<rect x="${fmt(x0)}" y="84" width="${fmt(Math.max(x1 - x0, 1))}" height="20" fill="#f59e0b" opacity="0.35"/>`,
        `<text x="${fmt(x0 + 4)}" y="80" font-family="sans-serif" font-size="11" fill="#92400e">${escapeXml(u.id)} ${escapeXml(ratDecimal(u.w, 2))} N/m</text>`,
      );
    }
    svgParts.push(...diagram('Shear V(x)', 190, 150,
      (x) => shearAt(x, 'right'), 'N', '#2563eb', shearMaxAbs, ratDecimal(shearMaxAbs, 2)));
    svgParts.push(...diagram('Moment M(x)', 390, 150,
      momentAt, 'N·m', '#15803d', momentMaxAbs, ratDecimal(momentMaxAbs, 2)));
    if (deflection) {
      svgParts.push(
        `<text x="680" y="560" font-family="sans-serif" font-size="12" fill="#5a6b7a">max deflection ≈ ${escapeXml(ratDecimal(parseRational(deflection.maxAbsDownwardMm), 4))} mm</text>`);
    }
    if (stress) {
      svgParts.push(
        `<text x="680" y="580" font-family="sans-serif" font-size="12" fill="#5a6b7a">max stress = ${escapeXml(ratDecimal(parseRational(stress.maxAbsMPa), 3))} MPa</text>`);
    }
    svgParts.push('</svg>');
    void deflectionPoly;
    return { ...core, beamSvg: svgParts.join('\n') + '\n', proofSha256: proofOf(core) };
  } catch (e) {
    return beamHalt(haltMsg(e), support);
  }
}
export const simulateBeamExact = simulateBeam;

// ===========================================================================
// 3) solve.assign — finite-domain backtracking + forward checking.
//    Feasible: assignment + independently re-checked certificate.
//    UNSAT: inclusion-minimal witness (deletion-based: removing any
//    one witness constraint makes the remainder satisfiable, each
//    removal re-solved and sealed). Budget exhaustion HALTs — an
//    UNSAT claim is never made on an unfinished search.
// ===========================================================================

export type AssignValue = string | number | boolean | null;

export interface AssignVariableInput {
  id?: string; name?: string;
  domain: AssignValue[];
}

export interface AssignConstraintInput {
  id?: string;
  type: string;
  vars?: string[]; variables?: string[];
  a?: string; b?: string; var?: string; variable?: string;
  value?: AssignValue; values?: AssignValue[];
  tuples?: AssignValue[][];
  /** TS-only escape hatch; not JSON/MCP serializable. */
  predicate?: (assignment: Record<string, AssignValue>) => boolean;
}

export interface AssignInput {
  variables?: AssignVariableInput[] | Record<string, AssignValue[]>;
  vars?: AssignVariableInput[] | Record<string, AssignValue[]>;
  domains?: Record<string, AssignValue[]>;
  constraints?: AssignConstraintInput[];
  nodeBudget?: number;
}

export interface AssignResult {
  status: 'FEASIBLE' | 'UNSAT' | 'HALT';
  satisfiable: boolean | null;
  haltReason?: string;
  assignment?: Record<string, AssignValue>;
  certificate?: {
    assignmentChecked: boolean;
    constraintChecks: Array<{ id: string; type: string; ok: boolean }>;
  };
  witness?: {
    /** Inclusion-minimal unsatisfiable constraint subset. */
    constraintIds: string[];
    constraints: Array<Record<string, unknown>>;
    variables: Array<{ id: string; domain: AssignValue[] }>;
    minimal: boolean;
    /** For each witness constraint: hash of a satisfying assignment
     *  of the remainder (proof that removal restores satisfiability). */
    removalProofs: Array<{ removedConstraintId: string; assignmentSha256: string }>;
    emptyDomainVariable?: string;
  };
  search: { nodes: number; backtracks: number; forwardChecks: number };
  proofSha256: string;
  exactMathVerified: boolean;
  verified: false;
}

interface NormConstraint {
  id: string; type: string; vars: string[];
  value?: AssignValue; values?: AssignValue[]; tuples?: AssignValue[][];
  predicate?: (assignment: Record<string, AssignValue>) => boolean;
  raw: Record<string, unknown>;
}

const valueKey = (v: AssignValue): string => JSON.stringify(v) ?? 'null';

function assignHalt(reason: string, search = { nodes: 0, backtracks: 0, forwardChecks: 0 }): AssignResult {
  const core = {
    status: 'HALT' as const, satisfiable: null, haltReason: reason,
    search, exactMathVerified: false, verified: false as const,
  };
  return { ...core, proofSha256: proofOf(core) };
}

export function solveAssignmentExact(input: AssignInput): AssignResult {
  const search = { nodes: 0, backtracks: 0, forwardChecks: 0 };
  try {
    if (!isRec(input)) throw new ExactHalt('assign input must be an object (HALT)');
    // --- normalize variables/domains
    const varOrder: string[] = [];
    const domains = new Map<string, AssignValue[]>();
    const addVar = (idRaw: unknown, domainRaw: unknown) => {
      const id = String(idRaw ?? '').trim();
      if (!id) throw new ExactHalt('assign variable needs an id (HALT)');
      if (domains.has(id)) throw new ExactHalt(`duplicate assign variable "${id}" (HALT)`);
      if (!Array.isArray(domainRaw)) {
        throw new ExactHalt(`assign variable "${id}" needs a finite domain array (HALT)`);
      }
      if (domainRaw.length > 256) {
        throw new ExactHalt(`assign variable "${id}" domain exceeds 256 values (HALT)`);
      }
      const seen = new Set<string>();
      const domain: AssignValue[] = [];
      for (const v of domainRaw) {
        if (!(typeof v === 'string' || typeof v === 'number'
          || typeof v === 'boolean' || v === null)) {
          throw new ExactHalt(`assign variable "${id}" domain values must be string|number|boolean|null (HALT)`);
        }
        if (typeof v === 'number' && !Number.isFinite(v)) {
          throw new ExactHalt(`assign variable "${id}" domain has a non-finite number (HALT)`);
        }
        const k = valueKey(v as AssignValue);
        if (!seen.has(k)) { seen.add(k); domain.push(v as AssignValue); }
      }
      varOrder.push(id);
      domains.set(id, domain);
    };
    const varsRaw = input.variables ?? input.vars ?? input.domains;
    if (Array.isArray(varsRaw)) {
      for (const v of varsRaw) {
        if (!isRec(v)) throw new ExactHalt('assign variables must be objects (HALT)');
        addVar(v.id ?? v.name, v.domain);
      }
    } else if (isRec(varsRaw)) {
      for (const [id, domain] of Object.entries(varsRaw)) addVar(id, domain);
    }
    if (varOrder.length === 0) {
      throw new ExactHalt('assign needs at least one variable with a finite domain — nothing fabricated (HALT)');
    }
    if (varOrder.length > 64) throw new ExactHalt('assign variables exceed 64 (HALT)');

    // --- normalize constraints
    const rawConstraints = (input.constraints ?? []) as unknown;
    if (!Array.isArray(rawConstraints)) throw new ExactHalt('assign constraints must be an array (HALT)');
    if (rawConstraints.length > 512) throw new ExactHalt('assign constraints exceed 512 (HALT)');
    const KNOWN = new Set([
      'alldifferent', 'all_different', 'all-different',
      'notequal', 'not_equal', 'neq', 'different',
      'equal', 'eq', 'same',
      'allowed', 'table', 'forbidden',
      'lessthan', 'less_than', 'lt', 'before',
      'lessthanorequal', 'less_than_or_equal', 'lte', 'beforeorequal',
      'greaterthan', 'greater_than', 'gt', 'after',
      'in', 'domain', 'notin', 'not_in', 'excluded',
      'fixed', 'assign', 'equals',
      'predicate', 'custom',
    ]);
    const constraints: NormConstraint[] = rawConstraints.map((raw, i) => {
      if (!isRec(raw)) throw new ExactHalt(`assign constraint ${i + 1} must be an object (HALT)`);
      const type = String(raw.type ?? '').trim();
      if (!KNOWN.has(type.toLowerCase())) {
        throw new ExactHalt(`unknown assign constraint type "${type}" (HALT)`);
      }
      let vars: string[] = [];
      const varsField = raw.vars ?? raw.variables;
      if (Array.isArray(varsField)) vars = varsField.map(String);
      else if (raw.a !== undefined && raw.b !== undefined) vars = [String(raw.a), String(raw.b)];
      else if (raw.var !== undefined || raw.variable !== undefined) {
        vars = [String(raw.var ?? raw.variable)];
      }
      if (vars.length === 0) {
        throw new ExactHalt(`assign constraint ${i + 1} (${type}) names no variables (HALT)`);
      }
      for (const v of vars) {
        if (!domains.has(v)) {
          throw new ExactHalt(`assign constraint ${i + 1} references unknown variable "${v}" — missing domain named, never invented (HALT)`);
        }
      }
      const tuples = Array.isArray(raw.tuples)
        ? (raw.tuples as unknown[]).map((t) => {
          if (!Array.isArray(t) || t.length !== vars.length) {
            throw new ExactHalt(`assign constraint ${i + 1} tuple arity must equal its variable count (HALT)`);
          }
          return t as AssignValue[];
        }) : undefined;
      const { predicate, ...serializable } = raw as Rec & { predicate?: unknown };
      return {
        id: String(raw.id ?? `c${i + 1}`),
        type, vars,
        value: raw.value as AssignValue | undefined,
        values: Array.isArray(raw.values) ? raw.values as AssignValue[] : undefined,
        tuples,
        predicate: typeof predicate === 'function'
          ? predicate as NormConstraint['predicate'] : undefined,
        raw: serializable,
      };
    });
    const budget = typeof input.nodeBudget === 'number' && input.nodeBudget > 0
      ? Math.min(Math.floor(input.nodeBudget), 10000000) : 2000000;

    // Order comparison: numeric values compare as exact rationals;
    // otherwise by position in each variable's own domain (slot order).
    const orderKey = (varId: string, v: AssignValue): Rational | null => {
      if (typeof v === 'number') return parseRational(String(v));
      if (typeof v === 'string' && /^-?\d+(?:\.\d+)?(?:\/\d+)?$/.test(v.trim())) {
        try { return parseRational(v.trim()); } catch { return null; }
      }
      const idx = (domains.get(varId) ?? []).findIndex((d) => valueKey(d) === valueKey(v));
      return idx >= 0 ? rational(BigInt(idx)) : null;
    };

    /** Full check when every involved variable is assigned; partial
     *  check returns false only when already violated. */
    const constraintViolated = (
      c: NormConstraint, assignment: Map<string, AssignValue>,
    ): boolean => {
      const t = c.type.toLowerCase();
      const assigned = c.vars.filter((v) => assignment.has(v));
      const val = (v: string) => assignment.get(v)!;
      switch (t) {
        case 'alldifferent': case 'all_different': case 'all-different': {
          const seen = new Set<string>();
          for (const v of assigned) {
            const k = valueKey(val(v));
            if (seen.has(k)) return true;
            seen.add(k);
          }
          return false;
        }
        case 'notequal': case 'not_equal': case 'neq': case 'different':
          return assigned.length === 2 && valueKey(val(c.vars[0])) === valueKey(val(c.vars[1]));
        case 'equal': case 'eq': case 'same':
          return assigned.length === 2 && valueKey(val(c.vars[0])) !== valueKey(val(c.vars[1]));
        case 'allowed': case 'table': {
          if (assigned.length < c.vars.length) {
            // partial: some tuple must extend the assigned prefix values
            return !(c.tuples ?? []).some((tuple) =>
              c.vars.every((v, i) => !assignment.has(v)
                || valueKey(tuple[i]) === valueKey(val(v))));
          }
          return !(c.tuples ?? []).some((tuple) =>
            c.vars.every((v, i) => valueKey(tuple[i]) === valueKey(val(v))));
        }
        case 'forbidden':
          return assigned.length === c.vars.length
            && (c.tuples ?? []).some((tuple) =>
              c.vars.every((v, i) => valueKey(tuple[i]) === valueKey(val(v))));
        case 'lessthan': case 'less_than': case 'lt': case 'before':
        case 'lessthanorequal': case 'less_than_or_equal': case 'lte': case 'beforeorequal':
        case 'greaterthan': case 'greater_than': case 'gt': case 'after': {
          if (assigned.length < 2) return false;
          const ka = orderKey(c.vars[0], val(c.vars[0]));
          const kb = orderKey(c.vars[1], val(c.vars[1]));
          if (ka === null || kb === null) return true;
          const cmp = cmpRational(ka, kb);
          if (t === 'lessthan' || t === 'less_than' || t === 'lt' || t === 'before') return cmp >= 0;
          if (t === 'greaterthan' || t === 'greater_than' || t === 'gt' || t === 'after') return cmp <= 0;
          return cmp > 0;
        }
        case 'in': case 'domain':
          return assigned.length === 1
            && !(c.values ?? []).some((v) => valueKey(v) === valueKey(val(c.vars[0])));
        case 'notin': case 'not_in': case 'excluded':
          return assigned.length === 1
            && (c.values ?? []).some((v) => valueKey(v) === valueKey(val(c.vars[0])));
        case 'fixed': case 'assign': case 'equals':
          return assigned.length === 1 && valueKey(val(c.vars[0])) !== valueKey(c.value ?? null);
        case 'predicate': case 'custom': {
          if (assigned.length < c.vars.length || !c.predicate) return false;
          return !c.predicate(Object.fromEntries(assignment));
        }
        default:
          return true;
      }
    };

    class BudgetExceeded extends Error {}

    /** MRV backtracking + forward checking over a constraint subset.
     *  Returns a satisfying assignment or null (proven UNSAT). */
    const solveSubset = (
      subset: NormConstraint[],
    ): Map<string, AssignValue> | null => {
      const byVar = new Map<string, NormConstraint[]>();
      for (const c of subset) {
        for (const v of c.vars) {
          if (!byVar.has(v)) byVar.set(v, []);
          byVar.get(v)!.push(c);
        }
      }
      const assignment = new Map<string, AssignValue>();
      // Forward checking: prune each unassigned variable's domain to
      // values consistent with the current partial assignment.
      const forwardDomains = (): Map<string, AssignValue[]> | null => {
        const out = new Map<string, AssignValue[]>();
        for (const v of varOrder) {
          if (assignment.has(v)) continue;
          search.forwardChecks++;
          const kept = (domains.get(v) ?? []).filter((candidate) => {
            assignment.set(v, candidate);
            const ok = (byVar.get(v) ?? []).every(
              (c) => !constraintViolated(c, assignment));
            assignment.delete(v);
            return ok;
          });
          if (kept.length === 0) return null;
          out.set(v, kept);
        }
        return out;
      };
      const recurse = (): boolean => {
        if (assignment.size === varOrder.length) return true;
        if (++search.nodes > budget) throw new BudgetExceeded();
        const fwd = forwardDomains();
        if (!fwd) { search.backtracks++; return false; }
        // MRV, ties by declared variable order (deterministic).
        let chosen: string | null = null;
        let chosenDomain: AssignValue[] = [];
        for (const v of varOrder) {
          const d = fwd.get(v);
          if (d && (chosen === null || d.length < chosenDomain.length)) {
            chosen = v; chosenDomain = d;
            if (d.length === 1) break;
          }
        }
        if (chosen === null) return true;
        for (const candidate of chosenDomain) {
          assignment.set(chosen, candidate);
          if (recurse()) return true;
          assignment.delete(chosen);
          search.backtracks++;
        }
        return false;
      };
      return recurse() ? new Map(assignment) : null;
    };

    const emptyDomainVar = varOrder.find((v) => (domains.get(v) ?? []).length === 0);
    const solution = emptyDomainVar ? null : solveSubset(constraints);

    if (solution) {
      const assignment = Object.fromEntries(
        varOrder.map((v) => [v, solution.get(v)!]));
      const checks = constraints.map((c) => ({
        id: c.id, type: c.type,
        ok: !constraintViolated(c, solution)
          && c.vars.every((v) => solution.has(v)),
      }));
      const allOk = checks.every((c) => c.ok);
      const core = {
        status: 'FEASIBLE' as const, satisfiable: true,
        assignment,
        certificate: { assignmentChecked: allOk, constraintChecks: checks },
        search: { ...search },
        exactMathVerified: allOk, verified: false as const,
      };
      return { ...core, proofSha256: proofOf(core) };
    }

    // UNSAT: deletion-based inclusion-minimal witness.
    let witnessConstraints = [...constraints];
    const removalProofs: Array<{ removedConstraintId: string; assignmentSha256: string }> = [];
    if (!emptyDomainVar) {
      for (const c of [...witnessConstraints]) {
        const trial = witnessConstraints.filter((x) => x !== c);
        const sat = solveSubset(trial);
        if (!sat) {
          witnessConstraints = trial; // c not needed for UNSAT
        }
      }
      // Re-verify minimality + seal a satisfying assignment per removal.
      for (const c of witnessConstraints) {
        const sat = solveSubset(witnessConstraints.filter((x) => x !== c));
        if (!sat) {
          throw new ExactHalt('internal: UNSAT witness failed minimality re-check (HALT)');
        }
        removalProofs.push({
          removedConstraintId: c.id,
          assignmentSha256: proofOf(Object.fromEntries(
            varOrder.map((v) => [v, sat.get(v) ?? null]))),
        });
      }
      if (solveSubset(witnessConstraints) !== null) {
        throw new ExactHalt('internal: UNSAT witness re-solved as satisfiable (HALT)');
      }
    }
    const core = {
      status: 'UNSAT' as const, satisfiable: false,
      witness: {
        constraintIds: witnessConstraints.map((c) => c.id),
        constraints: witnessConstraints.map((c) => c.raw),
        variables: varOrder.map((v) => ({ id: v, domain: domains.get(v) ?? [] })),
        minimal: true,
        removalProofs,
        ...(emptyDomainVar ? { emptyDomainVariable: emptyDomainVar } : {}),
      },
      search: { ...search },
      exactMathVerified: true, verified: false as const,
    };
    return { ...core, proofSha256: proofOf(core) };
  } catch (e) {
    if (e instanceof Error && e.constructor.name === 'BudgetExceeded') {
      return assignHalt(
        'assign search node budget exhausted — satisfiability undecided, no UNSAT claim made (HALT)',
        { ...search });
    }
    return assignHalt(haltMsg(e), { ...search });
  }
}
export const solveAssign = solveAssignmentExact;
