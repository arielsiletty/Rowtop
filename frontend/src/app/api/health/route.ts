import { NextResponse } from "next/server";
import { getPublicConfig, isRelayerConfigured } from "@/lib/config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(): Promise<NextResponse> {
  try {
    const config = getPublicConfig();
    return NextResponse.json(
      {
        ok: true,
        network: "testnet",
        config: {
          rpcUrl: config.rpcUrl,
          networkPassphrase: config.networkPassphrase,
          rowtopContractId: config.rowtopContractId,
          usdcContractId: config.usdcContractId,
          walletWasmHash: config.walletWasmHash,
          appOrigin: config.appOrigin,
          rpId: config.rpId,
        },
        relayerConfigured: isRelayerConfigured(),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return NextResponse.json(
      { ok: false, error: "Konfigurasi testnet server tidak valid." },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
