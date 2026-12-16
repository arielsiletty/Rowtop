import type { WalletErrorInfo, MessageLanguage } from "./passkey/errors";
import { describeRelayErrorCode } from "./passkey/errors";

export interface RelayApiSuccess {
  ok: true;
  outcome: "confirmed" | "submitted";
  hash: string;
  ledger?: number;
}

export interface RelayApiFailure {
  ok: false;
  outcome: "failed" | "uncertain";
  hash?: string;
  error: WalletErrorInfo;
}

export type RelayApiResult = RelayApiSuccess | RelayApiFailure;

export interface RelayRequestPayload {
  action: "wallet-deploy" | "usdc-transfer" | "rowtop-action";
  xdr: string;
  idempotencyKey: string;
}

const HASH_PATTERN = /^[0-9a-f]{64}$/i;

function isHexHash(value: unknown): value is string {
  return typeof value === "string" && HASH_PATTERN.test(value);
}

function relayError(
  code: string,
  language: MessageLanguage,
  outcome: "failed" | "uncertain",
  hash?: string,
  fallbackMessage?: string,
): RelayApiFailure {
  return {
    ok: false,
    outcome,
    ...(hash && isHexHash(hash) ? { hash: hash.toLowerCase() } : {}),
    error: describeRelayErrorCode(code, language, fallbackMessage),
  };
}

/**
 * Submit through our server-side relayer route. Network/timeout failures after
 * a request may have reached the relayer are classified as `uncertain`, never
 * as a definite failure, and are never retried here.
 */
export async function submitViaRelay(
  payload: RelayRequestPayload,
  language: MessageLanguage = "id",
  timeoutMs = 65_000,
): Promise<RelayApiResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let response: Response;
  try {
    response = await fetch("/api/relay", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: controller.signal,
      cache: "no-store",
    });
  } catch {
    clearTimeout(timer);
    return relayError("RELAY_OUTCOME_UNKNOWN", language, "uncertain");
  }
  clearTimeout(timer);

  let data: unknown = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  if (data && typeof data === "object") {
    const record = data as Record<string, unknown>;
    if (record.ok === true) {
      if (
        isHexHash(record.hash) &&
        (record.outcome === "confirmed" || record.outcome === "submitted")
      ) {
        return {
          ok: true,
          outcome: record.outcome,
          hash: record.hash.toLowerCase(),
          ...(typeof record.ledger === "number" && Number.isFinite(record.ledger)
            ? { ledger: record.ledger }
            : {}),
        };
      }
      return relayError("RELAY_INVALID_HASH", language, "uncertain");
    }
    if (record.ok === false && (record.outcome === "failed" || record.outcome === "uncertain")) {
      const outcome = record.outcome;
      const errorRecord =
        record.error && typeof record.error === "object"
          ? (record.error as Record<string, unknown>)
          : {};
      const code = typeof errorRecord.code === "string" ? errorRecord.code : "RELAYER_UNKNOWN";
      const message = typeof errorRecord.message === "string" ? errorRecord.message : undefined;
      return relayError(
        code,
        language,
        outcome,
        typeof record.hash === "string" ? record.hash : undefined,
        message,
      );
    }
    const errorRecord =
      record.error && typeof record.error === "object"
        ? (record.error as Record<string, unknown>)
        : {};
    const code = typeof errorRecord.code === "string" ? errorRecord.code : "REQUEST_REJECTED";
    const message = typeof errorRecord.message === "string" ? errorRecord.message : undefined;
    if (response.status === 409 && (code === "DUPLICATE_SUBMIT" || code === "IDEMPOTENCY_MISMATCH")) {
      return relayError("DUPLICATE_SUBMIT", language, "uncertain", undefined, message);
    }
    if (response.status === 504 || response.status === 502 || response.status === 500) {
      return relayError("RELAY_OUTCOME_UNKNOWN", language, "uncertain", undefined, message);
    }
    return relayError(code, language, "failed", undefined, message);
  }

  if (response.status >= 500) {
    return relayError("RELAY_OUTCOME_UNKNOWN", language, "uncertain");
  }
  return relayError("REQUEST_REJECTED", language, "failed");
}

export type HashCheckResult =
  | { status: "confirmed"; hash: string; ledger?: number }
  | { status: "pending"; hash: string }
  | { status: "failed"; hash: string }
  | { status: "unknown"; hash: string };

export interface PollOptions {
  attempts?: number;
  intervalMs?: number;
  signal?: AbortSignal;
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve();
      return;
    }
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
  });
}

export async function pollTransactionHash(
  hash: string,
  options: PollOptions = {},
): Promise<{ result: HashCheckResult; timedOut: boolean }> {
  const attempts = Math.max(1, options.attempts ?? 10);
  const intervalMs = Math.max(250, options.intervalMs ?? 1500);
  let last: HashCheckResult = { status: "unknown", hash };
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    if (options.signal?.aborted) break;
    last = await checkTransactionHash(hash);
    if (last.status === "confirmed" || last.status === "failed") {
      return { result: last, timedOut: false };
    }
    if (attempt < attempts - 1) await sleep(intervalMs, options.signal);
  }
  return { result: last, timedOut: true };
}

export async function checkTransactionHash(hash: string): Promise<HashCheckResult> {
  if (!isHexHash(hash)) return { status: "unknown", hash };
  const normalized = hash.toLowerCase();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const response = await fetch(`/api/tx/${normalized}`, {
      cache: "no-store",
      signal: controller.signal,
    });
    let data: unknown = null;
    try {
      data = await response.json();
    } catch {
      data = null;
    }
    if (data && typeof data === "object") {
      const record = data as Record<string, unknown>;
      if (record.status === "confirmed") {
        return {
          status: "confirmed",
          hash: normalized,
          ...(typeof record.ledger === "number" ? { ledger: record.ledger } : {}),
        };
      }
      if (record.status === "failed") return { status: "failed", hash: normalized };
      if (record.status === "pending") return { status: "pending", hash: normalized };
    }
    return { status: "unknown", hash: normalized };
  } catch {
    return { status: "unknown", hash: normalized };
  } finally {
    clearTimeout(timer);
  }
}
