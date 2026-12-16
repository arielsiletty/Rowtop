import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { getPublicConfig } from "@/lib/config";
import { relayIdempotency } from "@/lib/relay/idempotency";
import {
  extractClientIp,
  relayGlobalLimiter,
  relayIpLimiter,
} from "@/lib/relay/rate-limit";
import { getRelayDependencies, submitValidatedTransaction } from "@/lib/relay/server";
import {
  MAX_XDR_LENGTH,
  RelayValidationError,
  relayErrorMessageFor,
  validateRelayRequest,
} from "@/lib/relay/validate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BODY_CHARS = 200_000;

function jsonError(
  status: number,
  code: string,
  message: string,
  extraHeaders?: Record<string, string>,
): NextResponse {
  return NextResponse.json(
    { ok: false, error: { code, message, retryable: false } },
    { status, headers: { "Cache-Control": "no-store", ...extraHeaders } },
  );
}

export async function POST(request: Request): Promise<NextResponse> {
  const ip = extractClientIp(request);
  const ipLimit = relayIpLimiter.check(ip);
  if (!ipLimit.allowed) {
    return jsonError(429, "RATE_LIMITED", "Terlalu banyak permintaan. Coba lagi sebentar lagi.", {
      "Retry-After": String(ipLimit.retryAfterSeconds),
    });
  }
  const globalLimit = relayGlobalLimiter.check("global");
  if (!globalLimit.allowed) {
    return jsonError(429, "RATE_LIMITED", "Relayer sedang sibuk. Coba lagi sebentar lagi.", {
      "Retry-After": String(globalLimit.retryAfterSeconds),
    });
  }

  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().startsWith("application/json")) {
    return jsonError(415, "UNSUPPORTED_MEDIA_TYPE", "Gunakan Content-Type application/json.");
  }

  let raw: string;
  try {
    raw = await request.text();
  } catch {
    return jsonError(400, "INVALID_BODY", "Body permintaan tidak dapat dibaca.");
  }
  if (raw.length === 0 || raw.length > MAX_BODY_CHARS) {
    return jsonError(413, "BODY_TOO_LARGE", "Body permintaan terlalu besar atau kosong.");
  }

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return jsonError(400, "INVALID_JSON", "Body harus berupa JSON yang valid.");
  }

  let config;
  try {
    config = getPublicConfig();
  } catch {
    return jsonError(503, "CONFIG_INVALID", "Konfigurasi testnet server tidak valid.");
  }

  let validated;
  try {
    validated = validateRelayRequest(body, config);
  } catch (error) {
    if (error instanceof RelayValidationError) {
      return jsonError(error.status, error.code, relayErrorMessageFor(error.code));
    }
    return jsonError(400, "INVALID_REQUEST", "Permintaan relayer tidak valid.");
  }

  if (validated.xdr.length > MAX_XDR_LENGTH) {
    return jsonError(413, "BODY_TOO_LARGE", "Transaksi XDR terlalu besar.");
  }

  let deps;
  try {
    deps = await getRelayDependencies();
  } catch {
    return jsonError(503, "RELAYER_NOT_CONFIGURED", "Relayer testnet belum dikonfigurasi di server.");
  }

  const fingerprint = createHash("sha256")
    .update(`${validated.action}\n${validated.xdr}`)
    .digest("hex");
  const acquired = relayIdempotency.acquire(validated.idempotencyKey, fingerprint);
  if (acquired.kind === "in-flight") {
    return jsonError(
      409,
      "DUPLICATE_SUBMIT",
      "Pengiriman dengan kunci yang sama sedang diproses. Tunggu hasilnya sebelum mencoba lagi.",
    );
  }
  if (acquired.kind === "mismatch") {
    return jsonError(
      409,
      "IDEMPOTENCY_MISMATCH",
      "Kunci idempotensi sudah dipakai untuk transaksi berbeda.",
    );
  }
  if (acquired.kind === "cached") {
    return NextResponse.json(acquired.body, {
      status: acquired.status,
      headers: {
        "Cache-Control": "no-store",
        "Idempotent-Replayed": "true",
      },
    });
  }

  let responseBody;
  try {
    responseBody = await submitValidatedTransaction(validated.xdr, deps);
  } catch {
    // Unexpected failure before/around relayer submission: outcome is unknown.
    responseBody = {
      ok: false as const,
      outcome: "uncertain" as const,
      error: {
        code: "RELAY_OUTCOME_UNKNOWN",
        message:
          "Hasil pengiriman belum diketahui. Jangan kirim ulang sebelum memeriksa status transaksi.",
        retryable: false,
      },
    };
  }
  const status = responseBody.ok
    ? responseBody.outcome === "confirmed"
      ? 200
      : 202
    : responseBody.outcome === "uncertain"
      ? 504
      : 422;
  relayIdempotency.complete(validated.idempotencyKey, fingerprint, status, responseBody);
  return NextResponse.json(responseBody, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}
