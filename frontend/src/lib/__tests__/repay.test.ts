import { describe, expect, it } from "vitest";
import {
  formatTolerancePercent,
  formatUsdPricePerGram,
  formatUsdPricePerOunce,
  ugToUsdcCeil,
} from "@/lib/rowtop/grams";
import {
  MAX_PRICE_AGE_SECONDS_LOCAL,
  computeMinUg,
  computeRepayPreview,
  isRepayQuoteExpired,
  repayQuoteAgeSeconds,
  repayQuoteSecondsRemaining,
  type RepayPreviewInput,
} from "@/lib/rowtop/repay";

const PRICE = 369_002_034_817_566_606n;
const DECIMALS = 14;
const PRICE_TS = 1_797_429_900n;
const LEDGER_TIME = 1_797_430_019n;

function baseInput(overrides: Partial<RepayPreviewInput> = {}): RepayPreviewInput {
  return {
    amount: 1_000_000_000n,
    remainingUg: 5_000_000n,
    quotedUg: 842_908n,
    simulatedUgPaid: 842_908n,
    price: PRICE,
    decimals: DECIMALS,
    priceTs: PRICE_TS,
    ledgerSequence: 6_284_646,
    ledgerTime: LEDGER_TIME,
    fetchedAtMs: 1_000_000,
    toleranceBps: 100,
    ...overrides,
  };
}

describe("repayment preview rules", () => {
  it("matches the live 100 USDC repayment event and remaining balance", () => {
    const result = computeRepayPreview(baseInput());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const { preview } = result;
    expect(preview.actualAmount).toBe(1_000_000_000n);
    expect(preview.ugPaid).toBe(842_908n);
    expect(preview.remainingAfterUg).toBe(4_157_092n);
    expect(preview.statusAfter).toBe("Active");
    expect(preview.capped).toBe(false);
    expect(preview.endsLoan).toBe(false);
    expect(preview.ageSeconds).toBe(119n);
    expect(preview.minUg).toBe(834_478n);
    expect(computeMinUg(preview.ugPaid, 100)).toBe(834_478n);
  });

  it("caps an overpayment at payoff and closes the loan", () => {
    const payoff = ugToUsdcCeil(5_000_000n, PRICE, DECIMALS);
    const result = computeRepayPreview(
      baseInput({
        amount: 10_000_000_000n,
        quotedUg: 5_000_000n,
        simulatedUgPaid: 5_000_000n,
      }),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(payoff).toBe(5_931_845_453n);
    expect(result.preview.capped).toBe(true);
    expect(result.preview.actualAmount).toBe(payoff);
    expect(result.preview.remainingAfterUg).toBe(0n);
    expect(result.preview.statusAfter).toBe("Repaid");
    expect(result.preview.endsLoan).toBe(true);
    expect(result.preview.minUg).toBe(4_950_000n);
  });

  it("rejects too-small, zero and stale inputs with matching failure reasons", () => {
    const tooSmall = computeRepayPreview(
      baseInput({ quotedUg: 0n, simulatedUgPaid: 0n }),
    );
    expect(tooSmall).toEqual({ ok: false, failure: { kind: "too_small" } });

    const zeroRemaining = computeRepayPreview(baseInput({ remainingUg: 0n }));
    expect(zeroRemaining).toEqual({ ok: false, failure: { kind: "remaining_zero" } });

    const stale = computeRepayPreview(
      baseInput({ ledgerTime: PRICE_TS + MAX_PRICE_AGE_SECONDS_LOCAL + 1n }),
    );
    expect(stale).toEqual({ ok: false, failure: { kind: "price", reason: "stale" } });

    const future = computeRepayPreview(baseInput({ priceTs: LEDGER_TIME + 1n }));
    expect(future).toEqual({ ok: false, failure: { kind: "price", reason: "future" } });

    const invalidTolerance = computeRepayPreview(baseInput({ toleranceBps: 10_000 }));
    expect(invalidTolerance).toEqual({ ok: false, failure: { kind: "invalid_snapshot" } });

    const overPaid = computeRepayPreview(baseInput({ simulatedUgPaid: 5_000_001n }));
    expect(overPaid).toEqual({ ok: false, failure: { kind: "invalid_snapshot" } });
  });

  it("tracks quote age and the contract 15-minute expiry", () => {
    const result = computeRepayPreview(baseInput());
    if (!result.ok) throw new Error("expected preview");
    const preview = result.preview;
    expect(repayQuoteAgeSeconds(preview, 1_000_000)).toBe(119);
    expect(repayQuoteAgeSeconds(preview, 1_005_000)).toBe(124);
    expect(repayQuoteSecondsRemaining(preview, 1_000_000)).toBe(900 - 119);
    const almostExpired = 1_000_000 + (900 - 119) * 1000;
    expect(isRepayQuoteExpired(preview, almostExpired)).toBe(false);
    expect(isRepayQuoteExpired(preview, almostExpired + 1000)).toBe(true);
    expect(isRepayQuoteExpired(preview, almostExpired - 4000, 5)).toBe(true);
  });

  it("computes tolerance minima for every supported bps", () => {
    expect(computeMinUg(1_000_000n, 0)).toBe(1_000_000n);
    expect(computeMinUg(1_000_000n, 100)).toBe(990_000n);
    expect(computeMinUg(1_000_000n, 5_000)).toBe(500_000n);
    expect(computeMinUg(1n, 100)).toBe(0n);
    expect(computeMinUg(0n, 100)).toBe(0n);
    expect(() => computeMinUg(1n, -1)).toThrow();
    expect(() => computeMinUg(1n, 10_000)).toThrow();
  });
});

describe("price and tolerance formatters", () => {
  it("formats oracle price per troy ounce and per gram", () => {
    expect(formatUsdPricePerOunce(PRICE, DECIMALS)).toBe("3690.02");
    expect(formatUsdPricePerGram(PRICE, DECIMALS)).toBe("118.64");
    expect(formatUsdPricePerOunce(0n, DECIMALS)).toBe("0.00");
    expect(() => formatUsdPricePerOunce(PRICE, 19)).toThrow();
    expect(() => formatUsdPricePerGram(-1n, DECIMALS)).toThrow();
  });

  it("formats basis point tolerances compactly", () => {
    expect(formatTolerancePercent(100)).toBe("1");
    expect(formatTolerancePercent(250)).toBe("2.5");
    expect(formatTolerancePercent(125)).toBe("1.25");
    expect(formatTolerancePercent(0)).toBe("0");
    expect(formatTolerancePercent(-1)).toBe("0");
  });
});
