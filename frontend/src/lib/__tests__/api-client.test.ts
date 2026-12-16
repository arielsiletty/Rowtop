import { describe, expect, it, vi } from "vitest";
import {
  checkTransactionHash,
  pollTransactionHash,
  submitViaRelay,
  type RelayRequestPayload,
} from "@/lib/api-client";

const HASH = "a".repeat(64);
const PAYLOAD: RelayRequestPayload = {
  action: "usdc-transfer",
  xdr: "AAAA",
  idempotencyKey: "idem-key-12345678",
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("submitViaRelay", () => {
  it("sends only the public payload and returns confirmed results", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(jsonResponse({ ok: true, outcome: "confirmed", hash: HASH, ledger: 42 }));
    const result = await submitViaRelay(PAYLOAD, "id");

    expect(result).toEqual({ ok: true, outcome: "confirmed", hash: HASH, ledger: 42 });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toBe("/api/relay");
    expect(init?.method).toBe("POST");
    expect(init?.cache).toBe("no-store");
    expect(init?.headers).toEqual({ "Content-Type": "application/json" });
    expect(JSON.parse(String(init?.body))).toEqual(PAYLOAD);
  });

  it("returns submitted (non-final) results without claiming confirmation", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      jsonResponse({ ok: true, outcome: "submitted", hash: HASH }, 202),
    );
    const result = await submitViaRelay(PAYLOAD);
    expect(result).toEqual({ ok: true, outcome: "submitted", hash: HASH });
  });

  it("normalizes uppercase hashes and ignores non-numeric ledger values", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      jsonResponse({ ok: true, outcome: "confirmed", hash: HASH.toUpperCase(), ledger: "42" }),
    );
    const result = await submitViaRelay(PAYLOAD);
    expect(result).toEqual({ ok: true, outcome: "confirmed", hash: HASH });
  });

  it("rejects success responses without a valid hash as uncertain", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      jsonResponse({ ok: true, outcome: "confirmed", hash: "not-a-hash" }),
    );
    const result = await submitViaRelay(PAYLOAD);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.outcome).toBe("uncertain");
      expect(result.error.code).toBe("RELAY_INVALID_HASH");
    }
  });

  it("classifies structured failed and uncertain responses", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      jsonResponse(
        {
          ok: false,
          outcome: "failed",
          error: { code: "TX_FAILED", message: "gagal on-chain", retryable: false },
        },
        422,
      ),
    );
    const failed = await submitViaRelay(PAYLOAD);
    expect(failed.ok).toBe(false);
    if (!failed.ok) {
      expect(failed.outcome).toBe("failed");
      expect(failed.error.code).toBe("TX_FAILED");
      expect(failed.error.message).not.toContain("gagal on-chain");
      expect(failed.error.message).toContain("Stellar testnet");
    }

    vi.mocked(globalThis.fetch).mockResolvedValue(
      jsonResponse(
        {
          ok: false,
          outcome: "uncertain",
          hash: HASH,
          error: { code: "RELAY_OUTCOME_UNKNOWN" },
        },
        504,
      ),
    );
    const uncertain = await submitViaRelay(PAYLOAD, "en");
    expect(uncertain.ok).toBe(false);
    if (!uncertain.ok) {
      expect(uncertain.outcome).toBe("uncertain");
      expect(uncertain.hash).toBe(HASH);
      expect(uncertain.error.code).toBe("RELAY_OUTCOME_UNKNOWN");
    }
  });

  it("maps plain 5xx, 4xx and duplicate-submit statuses safely", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response("upstream unavailable", { status: 502 }),
    );
    const gateway = await submitViaRelay(PAYLOAD);
    expect(gateway.ok).toBe(false);
    if (!gateway.ok) {
      expect(gateway.outcome).toBe("uncertain");
      expect(gateway.error.code).toBe("RELAY_OUTCOME_UNKNOWN");
    }

    vi.mocked(globalThis.fetch).mockResolvedValue(
      jsonResponse({ error: { code: "INVALID_REQUEST", message: "bad" } }, 400),
    );
    const bad = await submitViaRelay(PAYLOAD);
    expect(bad.ok).toBe(false);
    if (!bad.ok) {
      expect(bad.outcome).toBe("failed");
      expect(bad.error.code).toBe("INVALID_REQUEST");
    }

    vi.mocked(globalThis.fetch).mockResolvedValue(
      jsonResponse({ error: { code: "DUPLICATE_SUBMIT" } }, 409),
    );
    const duplicate = await submitViaRelay(PAYLOAD);
    expect(duplicate.ok).toBe(false);
    if (!duplicate.ok) {
      expect(duplicate.outcome).toBe("uncertain");
      expect(duplicate.error.code).toBe("DUPLICATE_SUBMIT");
      expect(duplicate.error.kind).toBe("pending");
    }

    vi.mocked(globalThis.fetch).mockResolvedValue(
      jsonResponse({ ok: false, error: { code: "ENVELOPE_EXPIRED" } }, 409),
    );
    const expired = await submitViaRelay(PAYLOAD);
    expect(expired.ok).toBe(false);
    if (!expired.ok) {
      expect(expired.error.code).toBe("ENVELOPE_EXPIRED");
      expect(expired.error.kind).toBe("validation");
    }
  });

  it("treats network errors and invalid JSON as uncertain or failed appropriately", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("fetch failed"));
    const offline = await submitViaRelay(PAYLOAD);
    expect(offline.ok).toBe(false);
    if (!offline.ok) {
      expect(offline.outcome).toBe("uncertain");
      expect(offline.error.code).toBe("RELAY_OUTCOME_UNKNOWN");
    }

    vi.mocked(globalThis.fetch).mockResolvedValue(
      new Response("not json", { status: 200 }),
    );
    const badJson200 = await submitViaRelay(PAYLOAD);
    expect(badJson200.ok).toBe(false);
    if (!badJson200.ok) {
      expect(badJson200.outcome).toBe("failed");
      expect(badJson200.error.code).toBe("REQUEST_REJECTED");
    }

    vi.mocked(globalThis.fetch).mockResolvedValue(
      new Response("not json", { status: 500 }),
    );
    const badJson500 = await submitViaRelay(PAYLOAD);
    expect(badJson500.ok).toBe(false);
    if (!badJson500.ok) expect(badJson500.outcome).toBe("uncertain");
  });
});

describe("transaction hash checks", () => {
  it("rejects malformed hashes without network calls", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    expect(await checkTransactionHash("bad")).toEqual({ status: "unknown", hash: "bad" });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("maps RPC statuses from /api/tx/[hash]", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse({ status: "confirmed", ledger: 7 }))
      .mockResolvedValueOnce(jsonResponse({ status: "pending" }))
      .mockResolvedValueOnce(jsonResponse({ status: "failed" }))
      .mockResolvedValueOnce(new Response("oops", { status: 500 }));

    expect(await checkTransactionHash(HASH)).toEqual({ status: "confirmed", hash: HASH, ledger: 7 });
    expect(await checkTransactionHash(HASH)).toEqual({ status: "pending", hash: HASH });
    expect(await checkTransactionHash(HASH)).toEqual({ status: "failed", hash: HASH });
    expect(await checkTransactionHash(HASH)).toEqual({ status: "unknown", hash: HASH });
    expect(fetchSpy.mock.calls[0][0]).toBe(`/api/tx/${HASH}`);
  });

  it("returns unknown when fetching the status endpoint throws", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("offline"));
    expect(await checkTransactionHash(HASH)).toEqual({ status: "unknown", hash: HASH });
  });

  it("polls until a final status or the attempt budget is exhausted", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse({ status: "pending" }))
      .mockResolvedValueOnce(jsonResponse({ status: "confirmed", ledger: 12 }));

    const confirmed = await pollTransactionHash(HASH, { attempts: 3, intervalMs: 250 });
    expect(confirmed).toEqual({
      result: { status: "confirmed", hash: HASH, ledger: 12 },
      timedOut: false,
    });
    expect(fetchSpy).toHaveBeenCalledTimes(2);

    fetchSpy.mockReset();
    fetchSpy.mockImplementation(async () => jsonResponse({ status: "pending" }));
    const pending = await pollTransactionHash(HASH, { attempts: 2, intervalMs: 250 });
    expect(pending).toEqual({
      result: { status: "pending", hash: HASH },
      timedOut: true,
    });
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it("stops immediately on failed status", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(jsonResponse({ status: "failed" }));
    const result = await pollTransactionHash(HASH, { attempts: 5, intervalMs: 250 });
    expect(result).toEqual({
      result: { status: "failed", hash: HASH },
      timedOut: false,
    });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("honors an already-aborted signal", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const controller = new AbortController();
    controller.abort();
    const result = await pollTransactionHash(HASH, { signal: controller.signal });
    expect(result).toEqual({
      result: { status: "unknown", hash: HASH },
      timedOut: true,
    });
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
