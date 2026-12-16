import { Server } from "@stellar/stellar-sdk/rpc";
import {
  ContractError,
  PasskeyKitError,
  PasskeyKitErrorCode,
  RelayerError,
} from "passkey-kit";
import { PasskeyServer } from "passkey-kit/server";
import { getPublicConfig, getRelayerConfig, type PublicConfig, type RelayerConfig } from "../config";

/**
 * Server-only relayer adapter. This module imports `passkey-kit/server`, keeps
 * the Channels API key in server memory and never returns or logs it.
 */
export interface RelaySuccessBody {
  ok: true;
  outcome: "confirmed" | "submitted";
  hash: string;
  ledger?: number;
}

export interface RelayFailureBody {
  ok: false;
  outcome: "failed" | "uncertain";
  hash?: string;
  error: {
    code: string;
    message: string;
    retryable: boolean;
  };
}

export type RelayResponseBody = RelaySuccessBody | RelayFailureBody;

export interface RelayDependencies {
  getServer: () => Promise<PasskeyServer>;
  getRpc: () => Promise<Server>;
  config: PublicConfig;
}

let serverSingleton: PasskeyServer | undefined;
let rpcSingleton: Server | undefined;
let serverConfigFingerprint: string | undefined;

function makeServer(relayer: RelayerConfig, config: PublicConfig): PasskeyServer {
  return new PasskeyServer({
    networkPassphrase: config.networkPassphrase,
    rpcUrl: config.rpcUrl,
    relayer: {
      baseUrl: relayer.baseUrl,
      apiKey: relayer.apiKey,
      timeout: relayer.timeoutMs,
    },
  });
}

export async function getRelayDependencies(): Promise<RelayDependencies> {
  const config = getPublicConfig();
  const relayer = getRelayerConfig();
  const fingerprint = `${relayer.baseUrl}|${relayer.timeoutMs}|${config.rpcUrl}|${config.networkPassphrase}`;
  if (!serverSingleton || !rpcSingleton || serverConfigFingerprint !== fingerprint) {
    serverSingleton = makeServer(relayer, config);
    rpcSingleton = new Server(config.rpcUrl);
    serverConfigFingerprint = fingerprint;
  }
  return {
    config,
    getServer: async () => serverSingleton!,
    getRpc: async () => rpcSingleton!,
  };
}

function isUncertainTransportError(error: unknown): boolean {
  if (!(error instanceof RelayerError)) return false;
  if (error.code === PasskeyKitErrorCode.TRANSACTION_TIMEOUT) return true;
  const category = error.context?.category;
  if (category === "transport") return true;
  return /timeout|timed out|network error|fetch failed|abort/i.test(error.message);
}

function sanitizeError(error: unknown): RelayFailureBody["error"] {
  if (error instanceof ContractError) {
    return {
      code: `CONTRACT_${error.contractCode}`,
      message: `Kontrak menolak transaksi (${error.contractErrorName}). Periksa saldo, izin, atau parameter lalu coba lagi.`,
      retryable: false,
    };
  }
  if (error instanceof PasskeyKitError) {
    if (error.code === PasskeyKitErrorCode.RELAYER_PENDING) {
      return {
        code: "RELAYER_PENDING",
        message: "Relayer belum mengonfirmasi transaksi. Cek status sebelum mengirim ulang.",
        retryable: false,
      };
    }
    if (isUncertainTransportError(error)) {
      return {
        code: "RELAY_OUTCOME_UNKNOWN",
        message:
          "Koneksi ke relayer terputus atau timeout. Hasil transaksi belum diketahui; jangan kirim ulang sebelum memeriksa status.",
        retryable: false,
      };
    }
    if (error.code === PasskeyKitErrorCode.RELAYER_NOT_CONFIGURED) {
      return {
        code: "RELAYER_NOT_CONFIGURED",
        message: "Relayer testnet belum dikonfigurasi di server.",
        retryable: false,
      };
    }
    return {
      code: `RELAYER_${error.code}`,
      message: "Relayer menolak atau gagal memproses transaksi.",
      retryable: false,
    };
  }
  return {
    code: "RELAYER_UNKNOWN",
    message: "Relayer gagal memproses transaksi.",
    retryable: false,
  };
}

/**
 * Confirm a transaction hash through Soroban RPC. We never report a relayer
 * acceptance as final success without checking RPC state.
 */
export async function checkTransactionStatus(
  hash: string,
  rpc: Server,
): Promise<
  | { status: "confirmed"; ledger?: number }
  | { status: "failed" }
  | { status: "pending" }
  | { status: "unknown" }
> {
  try {
    const response = await rpc.getTransaction(hash);
    if (response.status === "SUCCESS") return { status: "confirmed", ledger: response.ledger };
    if (response.status === "FAILED") return { status: "failed" };
    if (response.status === "NOT_FOUND") return { status: "pending" };
    return { status: "pending" };
  } catch {
    return { status: "unknown" };
  }
}

/**
 * Submit a pre-validated transaction via PasskeyServer.send, then verify the
 * returned hash with RPC once. A relayer-reported success without an RPC
 * SUCCESS is returned as `submitted` (non-final) for the client to poll.
 */
export async function submitValidatedTransaction(
  xdrBody: string,
  deps?: RelayDependencies,
): Promise<RelayResponseBody> {
  const resolved = deps ?? (await getRelayDependencies());
  const server = await resolved.getServer();
  const rpc = await resolved.getRpc();

  const result = await server.send(xdrBody);
  if (!result.success) {
    const error = result.error;
    if (
      error.code === PasskeyKitErrorCode.RELAYER_PENDING &&
      result.hash &&
      /^[0-9a-f]{64}$/i.test(result.hash)
    ) {
      return submitHashForConfirmation(result.hash, rpc);
    }
    const uncertain =
      error.code === PasskeyKitErrorCode.RELAYER_PENDING || isUncertainTransportError(error);
    return {
      ok: false,
      outcome: uncertain ? "uncertain" : "failed",
      ...(result.hash ? { hash: result.hash } : {}),
      error: sanitizeError(error),
    };
  }

  const hash = result.hash;
  if (!/^[0-9a-f]{64}$/i.test(hash)) {
    // Relayer accepted without a usable hash: outcome cannot be verified.
    return {
      ok: false,
      outcome: "uncertain",
      error: {
        code: "RELAY_INVALID_HASH",
        message:
          "Relayer tidak mengembalikan hash yang dapat diverifikasi. Jangan kirim ulang sebelum memeriksa riwayat.",
        retryable: false,
      },
    };
  }
  return submitHashForConfirmation(hash, rpc);
}

async function submitHashForConfirmation(hash: string, rpc: Server): Promise<RelayResponseBody> {
  const normalized = hash.toLowerCase();
  const checked = await checkTransactionStatus(normalized, rpc);
  if (checked.status === "confirmed") {
    return {
      ok: true,
      outcome: "confirmed",
      hash: normalized,
      ...(checked.ledger !== undefined ? { ledger: checked.ledger } : {}),
    };
  }
  if (checked.status === "failed") {
    return {
      ok: false,
      outcome: "failed",
      hash: normalized,
      error: {
        code: "TX_FAILED",
        message: "Transaksi gagal di jaringan Stellar testnet.",
        retryable: false,
      },
    };
  }
  return { ok: true, outcome: "submitted", hash: normalized };
}
