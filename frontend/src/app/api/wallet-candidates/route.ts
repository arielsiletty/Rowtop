import { NextResponse } from "next/server";
import { PasskeyServer } from "passkey-kit/server";
import { getPublicConfig } from "@/lib/config";
import { extractClientIp, statusLimiter } from "@/lib/relay/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

let indexerServer: PasskeyServer | undefined;
let indexerConfigKey: string | undefined;

function getIndexerServer(): PasskeyServer {
  const config = getPublicConfig();
  const key = `${config.rpcUrl}|${config.networkPassphrase}`;
  if (!indexerServer || indexerConfigKey !== key) {
    indexerServer = new PasskeyServer({
      networkPassphrase: config.networkPassphrase,
      rpcUrl: config.rpcUrl,
      mercury: {},
    });
    indexerConfigKey = key;
  }
  return indexerServer;
}

export async function POST(request: Request): Promise<NextResponse> {
  const ip = extractClientIp(request);
  const limit = statusLimiter.check(`candidates:${ip}`);
  if (!limit.allowed) {
    return NextResponse.json(
      { error: "RATE_LIMITED" },
      { status: 429, headers: { "Cache-Control": "no-store", "Retry-After": String(limit.retryAfterSeconds) } },
    );
  }
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().startsWith("application/json")) {
    return NextResponse.json({ error: "INVALID_REQUEST" }, { status: 415 });
  }
  let body: unknown;
  try {
    const raw = await request.text();
    if (raw.length === 0 || raw.length > 4096) throw new Error("size");
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "INVALID_REQUEST" }, { status: 400 });
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ error: "INVALID_REQUEST" }, { status: 400 });
  }
  const record = body as Record<string, unknown>;
  const keys = Object.keys(record);
  if (keys.length !== 1 || keys[0] !== "keyId") {
    return NextResponse.json({ error: "INVALID_REQUEST" }, { status: 400 });
  }
  const keyId = record.keyId;
  if (typeof keyId !== "string" || !/^[A-Za-z0-9_-]{8,1024}$/.test(keyId)) {
    return NextResponse.json({ error: "INVALID_REQUEST" }, { status: 400 });
  }
  try {
    const lookup = await getIndexerServer().getWalletCandidates({ keyId });
    if (lookup.complete && lookup.candidates.length === 0) {
      return NextResponse.json(
        { error: "WALLET_NOT_FOUND" },
        { status: 404, headers: { "Cache-Control": "no-store" } },
      );
    }
    return NextResponse.json(
      { lookup },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return NextResponse.json(
      { error: "INDEXER_ERROR" },
      { status: 502, headers: { "Cache-Control": "no-store" } },
    );
  }
}
