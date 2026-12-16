import { NextResponse } from "next/server";
import { ConfigError, getPublicConfig } from "@/lib/config";
import { extractClientIp, indexLimiter } from "@/lib/relay/rate-limit";
import { parseLoanId } from "@/lib/rowtop/grams";
import {
  getLoanIndexData,
  IndexUnavailableError,
  isValidIndexAddress,
} from "@/lib/rowtop/indexer";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

function jsonError(
  status: number,
  code: string,
  message: string,
  extraHeaders?: Record<string, string>,
): NextResponse {
  return NextResponse.json(
    { ok: false, error: { code, message } },
    { status, headers: { ...NO_STORE, ...extraHeaders } },
  );
}

export async function GET(request: Request): Promise<NextResponse> {
  const ip = extractClientIp(request);
  const limit = indexLimiter.check(`index:${ip}`);
  if (!limit.allowed) {
    return jsonError(429, "RATE_LIMITED", "Too many index requests.", {
      "Retry-After": String(limit.retryAfterSeconds),
    });
  }

  const { searchParams } = new URL(request.url);
  const address = searchParams.get("address")?.trim() || undefined;
  const rawLoanId = searchParams.get("loanId")?.trim() || undefined;
  const force = searchParams.get("refresh") === "1";

  if (address && !isValidIndexAddress(address)) {
    return jsonError(400, "INVALID_ADDRESS", "Address must be a valid Stellar account or contract ID.");
  }
  let loanId: string | undefined;
  if (rawLoanId) {
    const parsed = parseLoanId(rawLoanId);
    if (!parsed) {
      return jsonError(400, "INVALID_LOAN_ID", "Loan ID must be a positive whole number.");
    }
    loanId = parsed.toString();
  }

  try {
    // Validate config before touching storage so a misconfigured server reports
    // a configuration error rather than an empty history.
    getPublicConfig();
    const data = await getLoanIndexData({
      ...(address ? { address } : {}),
      ...(loanId ? { loanId } : {}),
      ...(force ? { force: true } : {}),
    });
    return NextResponse.json(data, { headers: NO_STORE });
  } catch (error) {
    if (error instanceof ConfigError) {
      return jsonError(503, "CONFIG_INVALID", "Testnet server configuration is invalid.");
    }
    if (error instanceof IndexUnavailableError) {
      return jsonError(503, error.code, error.message);
    }
    return jsonError(500, "INDEX_ERROR", "Loan index could not be served.");
  }
}
