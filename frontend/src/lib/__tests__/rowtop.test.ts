import { describe, expect, it } from "vitest";
import { Address, xdr } from "@stellar/stellar-sdk";
import { getPublicConfig } from "@/lib/config";
import {
  extractSimulationContractError,
  isValidContractAddress,
  simulationErrorInfo,
} from "@/lib/rowtop/client";
import { normalizeLoan, normalizeLoanStatus } from "@/lib/rowtop/abi";
import {
  describeActionFailure,
  describePriceStatus,
  describeRowtopError,
  describeUsdcError,
} from "@/lib/rowtop/errors";
import {
  TROY_OUNCE_FACTOR,
  UG_PER_GRAM,
  formatGrams,
  formatGramsForInput,
  isValidOracleDecimals,
  parseForgiveGramsInput,
  parseGramsInput,
  parseLoanId,
  parseLocalDateTimeInput,
  ugToUsdcCeil,
  usdcToUgFloor,
} from "@/lib/rowtop/grams";

const config = getPublicConfig({});

function fakeEvent(topics: xdr.ScVal[], data?: xdr.ScVal) {
  return {
    event: () => ({
      body: () => ({
        v0: () => ({
          topics: () => topics,
          data: () => data ?? xdr.ScVal.scvVoid(),
        }),
      }),
    }),
  };
}

function contractTopic(contractId: string): xdr.ScVal {
  return Address.fromString(contractId).toScVal();
}

describe("gram and USDC amount helpers", () => {
  it("parses gram input into integer micrograms without floats", () => {
    expect(parseGramsInput("1")).toEqual({ ok: true, ug: 1_000_000n });
    expect(parseGramsInput("0.01")).toEqual({ ok: true, ug: 10_000n });
    expect(parseGramsInput("0.000001")).toEqual({ ok: false, reason: "too_small" });
    expect(parseGramsInput("5.123456")).toEqual({ ok: true, ug: 5_123_456n });
    expect(UG_PER_GRAM).toBe(1_000_000n);
  });

  it("rejects malformed, too small and oversized gram input", () => {
    expect(parseGramsInput("")).toEqual({ ok: false, reason: "format" });
    expect(parseGramsInput("0")).toEqual({ ok: false, reason: "format" });
    expect(parseGramsInput("0.009999")).toEqual({ ok: false, reason: "too_small" });
    expect(parseGramsInput("1.1234567")).toEqual({ ok: false, reason: "format" });
    expect(parseGramsInput("-1")).toEqual({ ok: false, reason: "format" });
    expect(parseGramsInput("1000000000.000001")).toEqual({
      ok: false,
      reason: "too_large",
    });
  });

  it("parses forgiveness amounts without the principal minimum", () => {
    expect(parseForgiveGramsInput("0.000001")).toBe(1n);
    expect(parseForgiveGramsInput("2.5")).toBe(2_500_000n);
    for (const bad of ["", "0", "-1", "abc", "1.1234567"]) {
      expect(parseForgiveGramsInput(bad), bad).toBeNull();
    }
  });

  it("formats grams to 4 decimals with consistent half-up rounding", () => {
    expect(formatGrams(1_000_000n)).toBe("1.0000");
    expect(formatGrams(1_234_500n)).toBe("1.2345");
    expect(formatGrams(1_234_550n)).toBe("1.2346");
    expect(formatGrams(1_234_549n)).toBe("1.2345");
    expect(formatGrams(10_000n)).toBe("0.0100");
    expect(formatGrams(1n)).toBe("0.0000");
    expect(formatGrams(0n)).toBe("0.0000");
    expect(formatGrams(-1_234_500n)).toBe("-1.2345");
  });

  it("formats exact input strings up to 6 decimals", () => {
    expect(formatGramsForInput(5_123_456n)).toBe("5.123456");
    expect(formatGramsForInput(1_000_000n)).toBe("1");
    expect(formatGramsForInput(10_000n)).toBe("0.01");
    expect(formatGramsForInput(-1n)).toBe("");
  });

  it("mirrors the contract ceiling conversion from µg to USDC units", () => {
    expect(isValidOracleDecimals(14)).toBe(true);
    expect(isValidOracleDecimals(19)).toBe(false);
    expect(isValidOracleDecimals(-1)).toBe(false);
    // At 8 decimals and price=1, gold factor = TROY_OUNCE_FACTOR.
    expect(ugToUsdcCeil(TROY_OUNCE_FACTOR, 1n, 8)).toBe(1n);
    expect(ugToUsdcCeil(TROY_OUNCE_FACTOR + 1n, 1n, 8)).toBe(2n);
    expect(ugToUsdcCeil(0n, 1n, 8)).toBe(0n);
    expect(() => ugToUsdcCeil(-1n, 1n, 8)).toThrow();
    expect(() => ugToUsdcCeil(1n, 0n, 8)).toThrow();
    expect(() => ugToUsdcCeil(1n, 1n, 20)).toThrow();
  });

  it("mirrors the contract floor conversion from USDC units to µg", () => {
    expect(usdcToUgFloor(1n, 1n, 8)).toBe(TROY_OUNCE_FACTOR);
    expect(usdcToUgFloor(2n, 1n, 8)).toBe(TROY_OUNCE_FACTOR * 2n);
    expect(usdcToUgFloor(0n, 1n, 8)).toBe(0n);
    expect(() => usdcToUgFloor(-1n, 1n, 8)).toThrow();
  });

  it("round-trips the probe price scale consistently", () => {
    const price = 369_002_034_817_566_606n;
    const decimals = 14;
    const ug = 5_000_000n;
    const usdc = ugToUsdcCeil(ug, price, decimals);
    // 5 g at ~118.64 USDC/g is ~593.2 USDC in 1e-7 units.
    expect(usdc > 5_000_000_000n && usdc < 7_000_000_000n).toBe(true);
    // Ceiling means the converted amount is never below the input grams.
    expect(usdcToUgFloor(usdc, price, decimals) >= ug).toBe(true);
  });
});

describe("loan ID and due date helpers", () => {
  it("accepts only positive whole loan IDs", () => {
    expect(parseLoanId("1")).toBe(1n);
    expect(parseLoanId(" 42 ")).toBe(42n);
    for (const bad of ["", "0", "-1", "1.5", "abc", "01", "99999999999999999999"]) {
      expect(parseLoanId(bad), bad).toBeNull();
    }
  });

  it("parses datetime-local values in the local timezone", () => {
    const parsed = parseLocalDateTimeInput("2030-05-17T14:30");
    expect(parsed).not.toBeNull();
    expect(parsed?.date.getFullYear()).toBe(2030);
    expect(parsed?.date.getMonth()).toBe(4);
    expect(parsed?.date.getDate()).toBe(17);
    expect(parsed?.date.getHours()).toBe(14);
    expect(parsed?.date.getMinutes()).toBe(30);
    expect(parsed?.unixSeconds).toBe(BigInt(Math.floor(parsed!.date.getTime() / 1000)));
  });

  it("rejects malformed or non-existent calendar values", () => {
    for (const bad of [
      "",
      "2030-05-17",
      "2030-02-30T10:00",
      "2030-13-01T10:00",
      "2030-05-17T24:00",
      "2030-05-17T10:60",
      "not-a-date",
    ]) {
      expect(parseLocalDateTimeInput(bad), bad).toBeNull();
    }
  });
});

describe("contract ABI normalization", () => {
  it("normalizes on-chain loan fields into bigint domain values", () => {
    const loan = normalizeLoan(
      {
        lender: "CBIJTFBQEE62QKJURFJP25ORBQFSW44HUJ4IALWLPNX4WH57X6GR7OK5",
        borrower: "CC5PTD3H4GHD4A4UEVKGCIFAXQMP2E4Z47YW4CRGTISZYQSJUB54UJQ4",
        principal_ug: 5_000_000n,
        remaining_ug: 4_157_092n,
        due_ts: 1_800_000_000n,
        status: { tag: "Active" },
      },
      7n,
    );
    expect(loan.loanId).toBe(7n);
    expect(loan.principalUg).toBe(5_000_000n);
    expect(loan.remainingUg).toBe(4_157_092n);
    expect(loan.dueTs).toBe(1_800_000_000n);
    expect(loan.status).toBe("Active");
  });

  it("accepts every contract loan status and rejects unknown tags", () => {
    for (const status of ["Proposed", "Accepted", "Active", "Repaid", "Cancelled"] as const) {
      expect(normalizeLoanStatus(status)).toBe(status);
      expect(normalizeLoanStatus({ tag: status })).toBe(status);
    }
    expect(() => normalizeLoanStatus({ tag: "Unknown" })).toThrow();
  });

  it("validates Stellar contract addresses with checksum rules", () => {
    expect(
      isValidContractAddress("CBIJTFBQEE62QKJURFJP25ORBQFSW44HUJ4IALWLPNX4WH57X6GR7OK5"),
    ).toBe(true);
    expect(
      isValidContractAddress("CBIJTFBQEE62QKJURFJP25ORBQFSW44HUJ4IALWLPNX4WH57X6GR7OK4"),
    ).toBe(false);
    expect(isValidContractAddress("G" + "A".repeat(55))).toBe(false);
    expect(isValidContractAddress("")).toBe(false);
  });
});

describe("localized Rowtop error mapping", () => {
  it("maps Rowtop contract codes to status-specific copy and next steps", () => {
    const notFoundId = describeRowtopError(13, "id");
    expect(notFoundId.code).toBe("CONTRACT_13");
    expect(notFoundId.title).toBe("Pinjaman tidak ditemukan");
    expect(notFoundId.nextStep.length).toBeGreaterThan(0);

    const staleEn = describeRowtopError(7, "en");
    expect(staleEn.title).toBe("Gold price is stale");
    expect(staleEn.nextStep).toMatch(/No funds moved/);

    const limit = describeRowtopError(17, "id");
    expect(limit.message).toMatch(/batas maksimum/);
    expect(limit.nextStep).toMatch(/belum ada transfer/i);

    const transfer = describeRowtopError(18, "id");
    expect(transfer.message).toMatch(/USDC testnet/);
    expect(transfer.nextStep).toMatch(/saldo USDC/i);

    const forgive = describeRowtopError(25, "id");
    expect(forgive.title).toMatch(/melebihi sisa utang/i);

    for (let code = 1; code <= 25; code += 1) {
      expect(describeRowtopError(code, "id").title.length).toBeGreaterThan(0);
      expect(describeRowtopError(code, "en").nextStep.length).toBeGreaterThan(0);
    }
  });

  it("falls back safely for unknown contract codes and maps USDC failures", () => {
    const unknown = describeRowtopError(99, "en");
    expect(unknown.code).toBe("CONTRACT_99");
    expect(unknown.retryable).toBe(false);
    expect(unknown.nextStep).toMatch(/Reload/);

    const usdc = describeUsdcError(10, "id");
    expect(usdc.source).toBe("usdc");
    expect(usdc.message).toMatch(/saldo USDC testnet/i);
  });

  it("gives next-step instructions for every unusable price status", () => {
    for (const status of ["stale", "future", "missing", "invalid", "unavailable"] as const) {
      const copy = describePriceStatus(status, "en");
      expect(copy.title.length).toBeGreaterThan(0);
      expect(copy.message.length).toBeGreaterThan(0);
      expect(copy.nextStep.length).toBeGreaterThan(0);
    }
  });

  it("maps contract/replay failure codes through the action mapper", () => {
    expect(describeActionFailure("CONTRACT_14", "id").rowtopCode).toBe(14);
    expect(describeActionFailure("USDC_10", "en").source).toBe("usdc");
    expect(describeActionFailure("ENVELOPE_EXPIRED", "en").code).toBe("ENVELOPE_EXPIRED");
  });
});

describe("simulation error decoding", () => {
  it("decodes top-level Rowtop error codes and events", () => {
    const simulation = {
      error: "Transaction simulation failed: \"HostError: Error(Contract, #13)\"",
      events: [
        fakeEvent([xdr.ScVal.scvSymbol("fn_call"), contractTopic(config.rowtopContractId)]),
        fakeEvent([xdr.ScVal.scvSymbol("error")]),
      ],
    };
    const decoded = extractSimulationContractError(simulation, config);
    expect(decoded).toEqual({ source: "rowtop", code: 13 });
    const info = simulationErrorInfo({ simulation } as never, "id");
    expect(info?.code).toBe("CONTRACT_13");
    expect(info?.title).toBe("Pinjaman tidak ditemukan");
  });

  it("attributes nested calls by their top-level contract", () => {
    const simulation = {
      error: "HostError: Error(Contract, #18)",
      events: [
        fakeEvent([xdr.ScVal.scvSymbol("fn_call"), contractTopic(config.rowtopContractId)]),
        fakeEvent([xdr.ScVal.scvSymbol("fn_call"), contractTopic(config.usdcContractId)]),
        fakeEvent(
          [xdr.ScVal.scvSymbol("error")],
          xdr.ScVal.scvVec([xdr.ScVal.scvString("balance is not sufficient to spend")]),
        ),
      ],
    };
    const decoded = extractSimulationContractError(simulation, config);
    expect(decoded?.source).toBe("rowtop");
    expect(decoded?.code).toBe(18);
    const info = simulationErrorInfo({ simulation } as never, "en");
    expect(info?.code).toBe("CONTRACT_18");
    expect(info?.title).toBe("USDC transfer failed");
  });

  it("maps a direct USDC simulation failure to the USDC table", () => {
    const simulation = {
      error: "HostError: Error(Contract, #10)",
      events: [
        fakeEvent([xdr.ScVal.scvSymbol("fn_call"), contractTopic(config.usdcContractId)]),
        fakeEvent(
          [xdr.ScVal.scvSymbol("error")],
          xdr.ScVal.scvVec([xdr.ScVal.scvString("balance is not sufficient to spend")]),
        ),
      ],
    };
    const info = simulationErrorInfo({ simulation } as never, "en");
    expect(info?.source).toBe("usdc");
    expect(info?.title).toBe("Insufficient testnet USDC balance");
  });

  it("returns null or non-contract failure info when simulation did not fail", () => {
    expect(simulationErrorInfo({ simulation: {} } as never, "id")).toBeNull();
    const info = simulationErrorInfo(
      { simulation: { error: "host function trapped" } } as never,
      "id",
    );
    expect(info?.code).toBe("SIMULATION_FAILED");
  });
});
