import { describe, expect, it } from "vitest";
import {
  AppWalletError,
  classifyWalletError,
  describeRelayErrorCode,
  makeWalletError,
} from "@/lib/passkey/errors";

function dom(name: string, message: string): DOMException {
  return new DOMException(message, name);
}

function kitError(code: number, message = "kit error", extra: Record<string, unknown> = {}) {
  return Object.assign(new Error(message), { name: "PasskeyKitError", code, ...extra });
}

describe("classifyWalletError", () => {
  it("classifies declined passkey prompts as cancelled, not timeout", () => {
    const generic = dom(
      "NotAllowedError",
      "The operation either timed out or was not allowed. See https://www.w3.org/TR/webauthn-2/#sctn-privacy-considerations-client.",
    );
    const info = classifyWalletError(generic, "id");
    expect(info.kind).toBe("cancelled");
    expect(info.code).toBe("WEBAUTHN_CANCELLED");
    expect(info.retryable).toBe(true);
    expect(info.title).toBe("Prompt passkey ditolak");
  });

  it("distinguishes real prompt timeouts", () => {
    const timeout = dom("NotAllowedError", "Operation timed out after 30000ms");
    const info = classifyWalletError(timeout);
    expect(info.kind).toBe("prompt_timeout");
    expect(info.code).toBe("WEBAUTHN_TIMEOUT");
  });

  it("classifies prompt timeouts wrapped by Passkey Kit validation errors", () => {
    const wrapped = kitError(8003, "WebAuthn authentication failed", {
      cause: "Operation timed out after 30000ms",
    });
    const info = classifyWalletError(wrapped, "id");
    expect(info.kind).toBe("prompt_timeout");
    expect(info.code).toBe("WEBAUTHN_TIMEOUT");
    expect(info.title).toBe("Waktu prompt passkey habis");
  });

  it("handles AbortError and user denial text", () => {
    expect(classifyWalletError(dom("AbortError", "The user aborted a request.")).kind).toBe(
      "cancelled",
    );
    expect(classifyWalletError(new Error("user denied the prompt")).kind).toBe("cancelled");
  });

  it("classifies unsupported browsers and invalid state", () => {
    expect(classifyWalletError(dom("NotSupportedError", "WebAuthn is not supported")).kind).toBe(
      "unsupported",
    );
    expect(classifyWalletError(kitError(3003, "unsupported")).code).toBe("WEBAUTHN_NOT_SUPPORTED");
    expect(classifyWalletError(dom("InvalidStateError", "credential exists")).kind).toBe(
      "already_exists",
    );
  });

  it("maps passkey-kit error codes to wallet error kinds", () => {
    const cases: Array<[number, string, string]> = [
      [2001, "not_connected", "WALLET_NOT_CONNECTED"],
      [2003, "not_found", "WALLET_NOT_FOUND"],
      [2004, "ownership", "WALLET_OWNERSHIP_MISMATCH"],
      [2006, "legacy", "WALLET_LEGACY_CODE"],
      [3001, "cancelled", "WEBAUTHN_CANCELLED"],
      [3002, "cancelled", "WEBAUTHN_CANCELLED"],
      [3004, "cancelled", "WEBAUTHN_CANCELLED"],
      [4001, "signing", "SIGNING_4001"],
      [5001, "simulation", "SIMULATION_FAILED"],
      [5002, "relayer", "SUBMISSION_FAILED"],
      [7003, "pending", "RELAYER_PENDING"],
      [8001, "validation", "VALIDATION_ERROR"],
      [9001, "storage", "STORAGE_ERROR"],
    ];
    for (const [code, kind, label] of cases) {
      const info = classifyWalletError(kitError(code));
      expect(info.kind, String(code)).toBe(kind);
      expect(info.code, String(code)).toBe(label);
    }
  });

  it("preserves explicit AppWalletError kinds", () => {
    const error = new AppWalletError("validation", "INVALID_RECIPIENT");
    const info = classifyWalletError(error, "en");
    expect(info.kind).toBe("validation");
    expect(info.code).toBe("INVALID_RECIPIENT");
    expect(info.title).toBe("Invalid input");
    expect(makeWalletError("simulation", "X", "id").code).toBe("X");
  });

  it("walks nested causes and context objects", () => {
    const root = dom("NotAllowedError", "The operation either timed out or was not allowed.");
    const wrapped = new Error("outer", { cause: root });
    expect(classifyWalletError(wrapped).kind).toBe("cancelled");

    const sim = new Error("outer", {
      cause: kitError(5001, "simulation failed"),
    });
    expect(classifyWalletError(sim).kind).toBe("simulation");

    const circular: Record<string, unknown> = { name: "WeirdError", message: "boom" };
    circular.cause = circular;
    expect(classifyWalletError(circular).kind).toBe("unknown");
  });

  it("classifies contract errors and network failures", () => {
    const contract = kitError(10000, "contract failed", { contractErrorName: "InsufficientBalance" });
    const info = classifyWalletError(contract);
    expect(info.kind).toBe("simulation");
    expect(info.code).toBe("CONTRACT_InsufficientBalance");

    expect(classifyWalletError(new TypeError("fetch failed")).kind).toBe("network");
    expect(classifyWalletError(new Error("ECONNREFUSED")).kind).toBe("network");
    expect(classifyWalletError(new Error("totally unexpected")).kind).toBe("unknown");
    expect(classifyWalletError(undefined).kind).toBe("unknown");
  });
});

describe("describeRelayErrorCode", () => {
  it("maps known relay codes to spec copy", () => {
    const expired = describeRelayErrorCode("ENVELOPE_EXPIRED", "id");
    expect(expired.kind).toBe("validation");
    expect(expired.code).toBe("ENVELOPE_EXPIRED");
    expect(expired.title).toBe("Envelope kedaluwarsa");
    expect(expired.retryable).toBe(true);
    expect(describeRelayErrorCode("ENVELOPE_EXPIRED", "en").title).toBe("Envelope expired");

    expect(describeRelayErrorCode("RATE_LIMITED").retryable).toBe(true);
    expect(describeRelayErrorCode("DUPLICATE_SUBMIT").kind).toBe("pending");
    expect(describeRelayErrorCode("DUPLICATE_SUBMIT").retryable).toBe(false);
    expect(describeRelayErrorCode("CONFIRMATION_TIMEOUT").kind).toBe("pending");
    expect(describeRelayErrorCode("RPC_UNAVAILABLE", "en").kind).toBe("pending");
    expect(describeRelayErrorCode("TX_FAILED").kind).toBe("relayer");
    expect(describeRelayErrorCode("TX_FAILED").retryable).toBe(false);
    expect(describeRelayErrorCode("RELAYER_NOT_CONFIGURED").code).toBe("RELAYER_NOT_CONFIGURED");
    expect(describeRelayErrorCode("CONTRACT_7", "id").title).toBe("Kontrak menolak transaksi");
  });

  it("uses fallback messages only when provided", () => {
    const withFallback = describeRelayErrorCode("CUSTOM_CODE", "id", "Pesan dari server");
    expect(withFallback.code).toBe("CUSTOM_CODE");
    expect(withFallback.message).toBe("Pesan dari server");
    const withoutFallback = describeRelayErrorCode("CUSTOM_CODE", "id");
    expect(withoutFallback.message).not.toBe("Pesan dari server");
    expect(withoutFallback.kind).toBe("relayer");
  });
});
