import { Server } from "@stellar/stellar-sdk/rpc";
import { NextResponse } from "next/server";
import { getPublicConfig } from "@/lib/config";
import { checkTransactionStatus } from "@/lib/relay/server";
import { extractClientIp, statusLimiter } from "@/lib/relay/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ hash: string }> },
): Promise<NextResponse> {
  const ip = extractClientIp(request);
  const limit = statusLimiter.check(`status:${ip}`);
  if (!limit.allowed) {
    return NextResponse.json(
      { status: "unknown", error: "Terlalu banyak permintaan status." },
      { status: 429, headers: { "Cache-Control": "no-store", "Retry-After": String(limit.retryAfterSeconds) } },
    );
  }

  const { hash } = await context.params;
  if (!/^[0-9a-f]{64}$/i.test(hash)) {
    return NextResponse.json(
      { status: "invalid", error: "Hash transaksi tidak valid." },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  let config;
  try {
    config = getPublicConfig();
  } catch {
    return NextResponse.json(
      { status: "unknown", error: "Konfigurasi testnet server tidak valid." },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }

  const normalized = hash.toLowerCase();
  const rpc = new Server(config.rpcUrl);
  const checked = await checkTransactionStatus(normalized, rpc);
  if (checked.status === "confirmed") {
    return NextResponse.json(
      { status: "confirmed", hash: normalized, ...(checked.ledger !== undefined ? { ledger: checked.ledger } : {}) },
      { headers: { "Cache-Control": "no-store" } },
    );
  }
  if (checked.status === "failed") {
    return NextResponse.json(
      { status: "failed", hash: normalized },
      { headers: { "Cache-Control": "no-store" } },
    );
  }
  if (checked.status === "pending") {
    return NextResponse.json(
      { status: "pending", hash: normalized },
      { headers: { "Cache-Control": "no-store" } },
    );
  }
  return NextResponse.json(
    { status: "unknown", hash: normalized, error: "RPC testnet belum dapat dihubungi." },
    { status: 503, headers: { "Cache-Control": "no-store" } },
  );
}
