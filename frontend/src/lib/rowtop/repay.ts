/**
 * Pure repayment preview rules mirroring the Rowtop contract (task 05) on top
 * of a task-02 quote snapshot. All amounts stay integer bigint values.
 */

import { isValidOracleDecimals, ugToUsdcCeil } from "./grams";

export const MAX_PRICE_AGE_SECONDS_LOCAL = 900n;
export const BPS_DENOMINATOR = 10_000n;

export type RepayPriceFailureReason =
  | "missing"
  | "invalid"
  | "unsupported"
  | "future"
  | "stale"
  | "unavailable";

export interface RepayPreview {
  /** Requested USDC limit in 10^-7 units; the signed `amount` argument. */
  amount: bigint;
  /** USDC actually pulled: `min(amount, payoff)`. */
  actualAmount: bigint;
  /** Micrograms the contract will reduce for this amount. */
  ugPaid: bigint;
  remainingBeforeUg: bigint;
  remainingAfterUg: bigint;
  /** Result of the contract `quote(amount)` simulation. */
  quotedUg: bigint;
  price: bigint;
  decimals: number;
  priceTs: bigint;
  ledgerSequence: number;
  ledgerTime: bigint;
  ageSeconds: bigint;
  fetchedAtMs: number;
  toleranceBps: number;
  /** Minimum micrograms that will be signed as `min_ug`. */
  minUg: bigint;
  /** Full-payoff USDC amount (ceil) at this price snapshot. */
  payoffUsdc: bigint;
  /** True when the requested amount reached or exceeded the payoff cap. */
  capped: boolean;
  /** True when the balance reaches 0 g and the loan becomes Repaid. */
  endsLoan: boolean;
  statusAfter: "Active" | "Repaid";
}

export type RepayPreviewFailure =
  | { kind: "price"; reason: RepayPriceFailureReason }
  | { kind: "too_small" }
  | { kind: "invalid_amount" }
  | { kind: "remaining_zero" }
  | { kind: "invalid_snapshot" };

export interface RepayPreviewInput {
  amount: bigint;
  remainingUg: bigint;
  quotedUg: bigint;
  simulatedUgPaid: bigint;
  price: bigint;
  decimals: number;
  priceTs: bigint;
  ledgerSequence: number;
  ledgerTime: bigint;
  fetchedAtMs: number;
  toleranceBps: number;
}

/** 1% (100 bps) below the simulated grams paid, floored to whole micrograms. */
export function computeMinUg(ugPaid: bigint, toleranceBps: number): bigint {
  if (ugPaid <= 0n) return 0n;
  if (!Number.isInteger(toleranceBps) || toleranceBps < 0 || toleranceBps >= 10_000) {
    throw new Error("Invalid tolerance bps");
  }
  const keep = BPS_DENOMINATOR - BigInt(toleranceBps);
  return (ugPaid * keep) / BPS_DENOMINATOR;
}

export function computeRepayPreview(
  input: RepayPreviewInput,
): { ok: true; preview: RepayPreview } | { ok: false; failure: RepayPreviewFailure } {
  const {
    amount,
    remainingUg,
    quotedUg,
    simulatedUgPaid,
    price,
    decimals,
    priceTs,
    ledgerSequence,
    ledgerTime,
    fetchedAtMs,
    toleranceBps,
  } = input;
  if (amount <= 0n) return { ok: false, failure: { kind: "invalid_amount" } };
  if (remainingUg <= 0n) return { ok: false, failure: { kind: "remaining_zero" } };
  if (price <= 0n) return { ok: false, failure: { kind: "price", reason: "invalid" } };
  if (!isValidOracleDecimals(decimals)) {
    return { ok: false, failure: { kind: "price", reason: "unsupported" } };
  }
  if (
    !Number.isInteger(toleranceBps) ||
    toleranceBps < 0 ||
    toleranceBps >= 10_000 ||
    !Number.isInteger(ledgerSequence) ||
    ledgerSequence <= 0
  ) {
    return { ok: false, failure: { kind: "invalid_snapshot" } };
  }
  const ageSeconds = ledgerTime - priceTs;
  if (ageSeconds < 0n) return { ok: false, failure: { kind: "price", reason: "future" } };
  if (ageSeconds > MAX_PRICE_AGE_SECONDS_LOCAL) {
    return { ok: false, failure: { kind: "price", reason: "stale" } };
  }
  if (simulatedUgPaid < 0n || simulatedUgPaid > remainingUg) {
    return { ok: false, failure: { kind: "invalid_snapshot" } };
  }
  if (simulatedUgPaid === 0n) return { ok: false, failure: { kind: "too_small" } };

  const payoffUsdc = ugToUsdcCeil(remainingUg, price, decimals);
  const capped = amount >= payoffUsdc;
  const actualAmount = capped ? payoffUsdc : amount;
  const ugPaid = simulatedUgPaid;
  const remainingAfterUg = remainingUg - ugPaid;
  const minUg = computeMinUg(ugPaid, toleranceBps);
  const statusAfter = remainingAfterUg === 0n ? "Repaid" : "Active";

  return {
    ok: true,
    preview: {
      amount,
      actualAmount,
      ugPaid,
      remainingBeforeUg: remainingUg,
      remainingAfterUg,
      quotedUg,
      price,
      decimals,
      priceTs,
      ledgerSequence,
      ledgerTime,
      ageSeconds,
      fetchedAtMs,
      toleranceBps,
      minUg,
      payoffUsdc,
      capped,
      endsLoan: remainingAfterUg === 0n,
      statusAfter,
    },
  };
}

/** Live quote age in whole seconds given a ledger-anchored snapshot. */
export function repayQuoteAgeSeconds(preview: RepayPreview, nowMs: number = Date.now()): number {
  const elapsed = Math.max(0, Math.floor((nowMs - preview.fetchedAtMs) / 1000));
  return Number(preview.ageSeconds) + elapsed;
}

/**
 * A quote is expired when the contract's 15-minute age limit would be
 * exceeded. `marginSeconds` lets the signing path refresh slightly early.
 */
export function isRepayQuoteExpired(
  preview: RepayPreview,
  nowMs: number = Date.now(),
  marginSeconds = 0,
): boolean {
  const age = repayQuoteAgeSeconds(preview, nowMs) + marginSeconds;
  return BigInt(age) > MAX_PRICE_AGE_SECONDS_LOCAL;
}

export function repayQuoteSecondsRemaining(
  preview: RepayPreview,
  nowMs: number = Date.now(),
): number {
  const age = repayQuoteAgeSeconds(preview, nowMs);
  const remaining = Number(MAX_PRICE_AGE_SECONDS_LOCAL) - age;
  return remaining > 0 ? remaining : 0;
}
