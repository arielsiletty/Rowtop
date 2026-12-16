import { describe, expect, it } from "vitest";
import type { AssembledTransaction } from "@stellar/stellar-sdk/contract";
import {
  createIdempotencyKey,
  getSimulationError,
  isEnvelopeExpired,
  serializeSignedTransaction,
} from "@/lib/passkey/transactions";

function fakeTx(simulation: unknown): AssembledTransaction<null> {
  return { simulation } as unknown as AssembledTransaction<null>;
}

describe("getSimulationError", () => {
  it("returns null when simulation is missing or has no error", () => {
    expect(getSimulationError(fakeTx(undefined))).toBeNull();
    expect(getSimulationError(fakeTx({}))).toBeNull();
    expect(getSimulationError(fakeTx({ error: null }))).toBeNull();
  });

  it("maps contract host errors to CONTRACT_<n>", () => {
    const error = getSimulationError(
      fakeTx({ error: new Error("HostError: Error(Contract, #10)") }),
    );
    expect(error).not.toBeNull();
    expect(error?.kind).toBe("simulation");
    expect(error?.code).toBe("CONTRACT_10");
  });

  it("falls back to SIMULATION_FAILED for generic failures", () => {
    const error = getSimulationError(fakeTx({ error: "simulation failed: budget" }));
    expect(error?.kind).toBe("simulation");
    expect(error?.code).toBe("SIMULATION_FAILED");
  });
});

describe("envelope helpers", () => {
  function builtTx(built: unknown): AssembledTransaction<null> {
    return { built } as unknown as AssembledTransaction<null>;
  }

  it("detects expired time bounds and treats maxTime 0 as no expiry", () => {
    expect(isEnvelopeExpired(builtTx(undefined), 1_000_000)).toBe(false);
    expect(
      isEnvelopeExpired(
        builtTx({ timeBounds: { minTime: "0", maxTime: "0" }, signatures: [] }),
        1_000_000,
      ),
    ).toBe(false);
    expect(
      isEnvelopeExpired(
        builtTx({ timeBounds: { minTime: "0", maxTime: "900" }, signatures: [] }),
        900_000,
      ),
    ).toBe(true);
    expect(
      isEnvelopeExpired(
        builtTx({ timeBounds: { minTime: "0", maxTime: "901" }, signatures: [] }),
        900_000,
      ),
    ).toBe(false);
  });

  it("serializes only unsigned envelopes", () => {
    const unsigned = builtTx({
      timeBounds: { minTime: "0", maxTime: "9999999999" },
      signatures: [],
      toXDR: () => "unsigned-xdr",
    });
    expect(serializeSignedTransaction(unsigned)).toBe("unsigned-xdr");

    expect(() => serializeSignedTransaction(builtTx(undefined))).toThrow(/NOT_BUILT/);
    expect(() =>
      serializeSignedTransaction(
        builtTx({ timeBounds: { minTime: "0", maxTime: "1" }, signatures: [{ hint: "x" }], toXDR: () => "x" }),
      ),
    ).toThrow(/ENVELOPE_SIGNATURE_DISALLOWED/);
  });

  it("creates URL-safe idempotency keys", () => {
    const key = createIdempotencyKey();
    expect(key).toMatch(/^[A-Za-z0-9_-]{16,128}$/);
    expect(createIdempotencyKey()).not.toBe(key);
  });
});
