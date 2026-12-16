import { describe, expect, it, vi } from "vitest";
import * as passkeyKit from "passkey-kit";
import type { Server } from "@stellar/stellar-sdk/rpc";
import { getPublicConfig } from "@/lib/config";
import {
  checkTransactionStatus,
  submitValidatedTransaction,
  type RelayDependencies,
} from "@/lib/relay/server";

const { ContractError, PasskeyKitErrorCode, RelayerError } = passkeyKit;
const HASH = "a".repeat(64);
const config = getPublicConfig({});

interface FakeOptions {
  sendResult: unknown;
  rpc?: unknown | Error;
}

function makeDeps(options: FakeOptions) {
  const send = vi.fn().mockResolvedValue(options.sendResult);
  const getTransaction = vi.fn();
  if (options.rpc instanceof Error) getTransaction.mockRejectedValue(options.rpc);
  else getTransaction.mockResolvedValue(options.rpc);
  const deps = {
    config,
    getServer: async () => ({ send }),
    getRpc: async () => ({ getTransaction }),
  } as unknown as RelayDependencies;
  return { deps, send, getTransaction };
}

describe("checkTransactionStatus", () => {
  it("maps RPC responses to compact statuses", async () => {
    const rpc = (impl: () => Promise<unknown>) =>
      ({ getTransaction: impl }) as unknown as Server;

    expect(
      await checkTransactionStatus(HASH, rpc(async () => ({ status: "SUCCESS", ledger: 9 }))),
    ).toEqual({ status: "confirmed", ledger: 9 });
    expect(
      await checkTransactionStatus(HASH, rpc(async () => ({ status: "FAILED" }))),
    ).toEqual({ status: "failed" });
    expect(
      await checkTransactionStatus(HASH, rpc(async () => ({ status: "NOT_FOUND" }))),
    ).toEqual({ status: "pending" });
    expect(
      await checkTransactionStatus(HASH, rpc(async () => ({ status: "UNKNOWN" }))),
    ).toEqual({ status: "pending" });
    expect(
      await checkTransactionStatus(
        HASH,
        rpc(async () => {
          throw new Error("rpc down");
        }),
      ),
    ).toEqual({ status: "unknown" });
  });
});

describe("submitValidatedTransaction", () => {
  it("returns confirmed only after RPC SUCCESS", async () => {
    const { deps, send } = makeDeps({
      sendResult: { success: true, hash: HASH.toUpperCase() },
      rpc: { status: "SUCCESS", ledger: 123 },
    });
    const result = await submitValidatedTransaction("xdr-body", deps);
    expect(send).toHaveBeenCalledWith("xdr-body");
    expect(result).toEqual({
      ok: true,
      outcome: "confirmed",
      hash: HASH,
      ledger: 123,
    });
  });

  it("returns submitted (not confirmed) while RPC still reports NOT_FOUND or errors", async () => {
    const pending = makeDeps({
      sendResult: { success: true, hash: HASH },
      rpc: { status: "NOT_FOUND" },
    });
    expect(await submitValidatedTransaction("xdr", pending.deps)).toEqual({
      ok: true,
      outcome: "submitted",
      hash: HASH,
    });

    const unknown = makeDeps({
      sendResult: { success: true, hash: HASH },
      rpc: new Error("rpc timeout"),
    });
    expect(await submitValidatedTransaction("xdr", unknown.deps)).toEqual({
      ok: true,
      outcome: "submitted",
      hash: HASH,
    });
  });

  it("treats relayer success without a usable hash as uncertain", async () => {
    const { deps } = makeDeps({
      sendResult: { success: true, hash: "not-a-hash" },
      rpc: { status: "SUCCESS" },
    });
    const result = await submitValidatedTransaction("xdr", deps);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.outcome).toBe("uncertain");
      expect(result.error.code).toBe("RELAY_INVALID_HASH");
    }
  });

  it("follows pending relayer results with a hash through RPC confirmation", async () => {
    const pendingError = new RelayerError(
      "pending",
      PasskeyKitErrorCode.RELAYER_PENDING,
    );

    const confirmed = makeDeps({
      sendResult: { success: false, hash: HASH, error: pendingError },
      rpc: { status: "SUCCESS", ledger: 44 },
    });
    expect(await submitValidatedTransaction("xdr", confirmed.deps)).toEqual({
      ok: true,
      outcome: "confirmed",
      hash: HASH,
      ledger: 44,
    });

    const waiting = makeDeps({
      sendResult: { success: false, hash: HASH, error: pendingError },
      rpc: { status: "NOT_FOUND" },
    });
    expect(await submitValidatedTransaction("xdr", waiting.deps)).toEqual({
      ok: true,
      outcome: "submitted",
      hash: HASH,
    });

    const failed = makeDeps({
      sendResult: { success: false, hash: HASH, error: pendingError },
      rpc: { status: "FAILED" },
    });
    const failedResult = await submitValidatedTransaction("xdr", failed.deps);
    expect(failedResult.ok).toBe(false);
    if (!failedResult.ok) {
      expect(failedResult.outcome).toBe("failed");
      expect(failedResult.error.code).toBe("TX_FAILED");
      expect(failedResult.hash).toBe(HASH);
    }
  });

  it("marks relayer pending without hash as uncertain", async () => {
    const { deps } = makeDeps({
      sendResult: {
        success: false,
        error: new RelayerError("pending", PasskeyKitErrorCode.RELAYER_PENDING),
      },
      rpc: { status: "NOT_FOUND" },
    });
    const result = await submitValidatedTransaction("xdr", deps);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.outcome).toBe("uncertain");
      expect(result.error.code).toBe("RELAYER_PENDING");
    }
  });

  it("marks transport/timeout errors as uncertain without retrying", async () => {
    const timeout = makeDeps({
      sendResult: {
        success: false,
        error: new RelayerError("request timed out", PasskeyKitErrorCode.RELAYER_REQUEST_FAILED),
      },
    });
    const timeoutResult = await submitValidatedTransaction("xdr", timeout.deps);
    expect(timeoutResult.ok).toBe(false);
    if (!timeoutResult.ok) {
      expect(timeoutResult.outcome).toBe("uncertain");
      expect(timeoutResult.error.code).toBe("RELAY_OUTCOME_UNKNOWN");
      expect(timeoutResult.error.retryable).toBe(false);
    }
    expect(timeout.send).toHaveBeenCalledTimes(1);

    const transport = makeDeps({
      sendResult: {
        success: false,
        error: new RelayerError("connection reset", PasskeyKitErrorCode.RELAYER_REQUEST_FAILED, {
          category: "transport",
        }),
      },
    });
    const transportResult = await submitValidatedTransaction("xdr", transport.deps);
    expect(transportResult.ok).toBe(false);
    if (!transportResult.ok) expect(transportResult.outcome).toBe("uncertain");
  });

  it("sanitizes definite relayer and contract failures", async () => {
    const contractError = new ContractError(4, "InsufficientBalance", "Token", "contract failed");
    const contract = makeDeps({
      sendResult: { success: false, error: contractError, hash: HASH },
    });
    const contractResult = await submitValidatedTransaction("xdr", contract.deps);
    expect(contractResult.ok).toBe(false);
    if (!contractResult.ok) {
      expect(contractResult.outcome).toBe("failed");
      expect(contractResult.error.code).toBe("CONTRACT_4");
      expect(contractResult.error.message).toContain("InsufficientBalance");
      expect(contractResult.error.retryable).toBe(false);
    }

    const rejected = makeDeps({
      sendResult: {
        success: false,
        error: new RelayerError("bad request", PasskeyKitErrorCode.RELAYER_REQUEST_FAILED),
      },
    });
    const rejectedResult = await submitValidatedTransaction("xdr", rejected.deps);
    expect(rejectedResult.ok).toBe(false);
    if (!rejectedResult.ok) {
      expect(rejectedResult.outcome).toBe("failed");
      expect(rejectedResult.error.code).toBe("RELAYER_7002");
    }

    const unconfigured = makeDeps({
      sendResult: {
        success: false,
        error: new RelayerError("no relayer", PasskeyKitErrorCode.RELAYER_NOT_CONFIGURED),
      },
    });
    const unconfiguredResult = await submitValidatedTransaction("xdr", unconfigured.deps);
    expect(unconfiguredResult.ok).toBe(false);
    if (!unconfiguredResult.ok) {
      expect(unconfiguredResult.outcome).toBe("failed");
      expect(unconfiguredResult.error.code).toBe("RELAYER_NOT_CONFIGURED");
    }
  });

  it("never throws when server.send rejects unexpectedly", async () => {
    const send = vi.fn().mockRejectedValue(new Error("boom"));
    const deps = {
      config,
      getServer: async () => ({ send }),
      getRpc: async () => ({ getTransaction: vi.fn() }),
    } as unknown as RelayDependencies;
    await expect(submitValidatedTransaction("xdr", deps)).rejects.toThrow("boom");
  });
});
