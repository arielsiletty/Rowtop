/**
 * Published testnet configuration and server-only relayer configuration.
 *
 * This module is safe to import from both server and browser code: public
 * values only use NEXT_PUBLIC_* variables. The relayer key is read lazily only
 * in server code through `getRelayerConfig`, and is never returned by health
 * endpoints or serialized into client props.
 */

export const TESTNET_NETWORK_PASSPHRASE = "Test SDF Network ; September 2015";
export const MAINNET_NETWORK_PASSPHRASE = "Public Global Stellar Network ; September 2015";

export const DEFAULT_TESTNET_CONFIG = {
  rpcUrl: "https://soroban-testnet.stellar.org",
  networkPassphrase: TESTNET_NETWORK_PASSPHRASE,
  rowtopContractId: "CDKWC5RSF4J6ZFL3II2ASPDE7WTPAEAQYKJQBRF3AU7N3733DCWOFULD",
  oracleContractId: "CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W",
  usdcContractId: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
  walletWasmHash: "97ce047884106b1c6c3bb40b8973cc48db1c4dad95c9e20462bf2c701daa764e",
  appOrigin: "http://localhost:3000",
  rpId: "localhost",
  deploymentLedger: 6_281_232,
  repaySlippageBps: 100,
  relayerTimeoutMs: 45_000,
} as const;

export const MAX_REPAY_SLIPPAGE_BPS = 5_000;

export interface PublicConfig {
  rpcUrl: string;
  networkPassphrase: string;
  rowtopContractId: string;
  oracleContractId: string;
  usdcContractId: string;
  walletWasmHash: string;
  appOrigin: string;
  rpId: string;
  deploymentLedger: number;
  repaySlippageBps: number;
  timeoutInSeconds: number;
}

export interface RelayerConfig {
  baseUrl: string;
  apiKey: string;
  timeoutMs: number;
}

export type EnvLike = Record<string, string | undefined>;

/**
 * Next.js only inlines NEXT_PUBLIC_* variables that are referenced statically.
 * Build this explicit map so the client bundle receives the configured testnet
 * values instead of falling back to defaults at runtime.
 */
const browserSafeEnv: EnvLike = {
  NEXT_PUBLIC_RPC_URL: process.env.NEXT_PUBLIC_RPC_URL,
  NEXT_PUBLIC_NETWORK_PASSPHRASE: process.env.NEXT_PUBLIC_NETWORK_PASSPHRASE,
  NEXT_PUBLIC_ROWTOP_CONTRACT_ID: process.env.NEXT_PUBLIC_ROWTOP_CONTRACT_ID,
  NEXT_PUBLIC_ORACLE_CONTRACT_ID: process.env.NEXT_PUBLIC_ORACLE_CONTRACT_ID,
  NEXT_PUBLIC_USDC_CONTRACT_ID: process.env.NEXT_PUBLIC_USDC_CONTRACT_ID,
  NEXT_PUBLIC_WALLET_WASM_HASH: process.env.NEXT_PUBLIC_WALLET_WASM_HASH,
  NEXT_PUBLIC_APP_ORIGIN: process.env.NEXT_PUBLIC_APP_ORIGIN,
  NEXT_PUBLIC_RP_ID: process.env.NEXT_PUBLIC_RP_ID,
  NEXT_PUBLIC_DEPLOYMENT_LEDGER: process.env.NEXT_PUBLIC_DEPLOYMENT_LEDGER,
  NEXT_PUBLIC_REPAY_SLIPPAGE_BPS: process.env.NEXT_PUBLIC_REPAY_SLIPPAGE_BPS,
};

export class ConfigError extends Error {
  readonly field: string;
  constructor(field: string, message: string) {
    super(message);
    this.name = "ConfigError";
    this.field = field;
  }
}

function readNonEmpty(env: EnvLike, key: string, fallback: string): string {
  const value = env[key]?.trim();
  return value ? value : fallback;
}

function assertHttpsUrl(field: string, value: string, allowLocalHttp = false): URL {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new ConfigError(field, `${field} harus berupa URL yang valid`);
  }
  if (url.username || url.password) {
    throw new ConfigError(field, `${field} tidak boleh memuat kredensial`);
  }
  const localHttp =
    allowLocalHttp &&
    url.protocol === "http:" &&
    (url.hostname === "localhost" || url.hostname === "127.0.0.1");
  if (url.protocol !== "https:" && !localHttp) {
    throw new ConfigError(field, `${field} harus memakai HTTPS (kecuali localhost untuk pengembangan)`);
  }
  return url;
}

function assertContractId(field: string, value: string): string {
  if (!/^C[A-Z2-7]{55}$/.test(value)) {
    throw new ConfigError(field, `${field} harus berupa alamat kontrak Stellar (C…)`);
  }
  return value;
}

function assertWasmHash(field: string, value: string): string {
  const normalized = value.toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(normalized)) {
    throw new ConfigError(field, `${field} harus berupa hash WASM 32 byte (64 heksadesimal)`);
  }
  return normalized;
}

function parseIntegerInRange(
  field: string,
  raw: string,
  fallback: number,
  min: number,
  max: number,
): number {
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  if (!/^\d+$/.test(trimmed)) {
    throw new ConfigError(field, `${field} harus berupa bilangan bulat`);
  }
  const value = Number(trimmed);
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new ConfigError(field, `${field} harus di antara ${min} dan ${max}`);
  }
  return value;
}

/**
 * Resolve and validate public configuration. Safe to call at module/boot time
 * on the server and inside the browser.
 */
export function getPublicConfig(env: EnvLike = browserSafeEnv): PublicConfig {
  const rpcUrl = readNonEmpty(env, "NEXT_PUBLIC_RPC_URL", DEFAULT_TESTNET_CONFIG.rpcUrl);
  const networkPassphrase = readNonEmpty(
    env,
    "NEXT_PUBLIC_NETWORK_PASSPHRASE",
    DEFAULT_TESTNET_CONFIG.networkPassphrase,
  );
  const rowtopContractId = readNonEmpty(
    env,
    "NEXT_PUBLIC_ROWTOP_CONTRACT_ID",
    DEFAULT_TESTNET_CONFIG.rowtopContractId,
  );
  const oracleContractId = readNonEmpty(
    env,
    "NEXT_PUBLIC_ORACLE_CONTRACT_ID",
    DEFAULT_TESTNET_CONFIG.oracleContractId,
  );
  const usdcContractId = readNonEmpty(
    env,
    "NEXT_PUBLIC_USDC_CONTRACT_ID",
    DEFAULT_TESTNET_CONFIG.usdcContractId,
  );
  const walletWasmHashRaw = readNonEmpty(
    env,
    "NEXT_PUBLIC_WALLET_WASM_HASH",
    DEFAULT_TESTNET_CONFIG.walletWasmHash,
  );
  const appOriginRaw = readNonEmpty(
    env,
    "NEXT_PUBLIC_APP_ORIGIN",
    DEFAULT_TESTNET_CONFIG.appOrigin,
  ).replace(/\/+$/, "");
  const rpId = readNonEmpty(env, "NEXT_PUBLIC_RP_ID", DEFAULT_TESTNET_CONFIG.rpId).toLowerCase();
  const deploymentLedger = parseIntegerInRange(
    "NEXT_PUBLIC_DEPLOYMENT_LEDGER",
    env.NEXT_PUBLIC_DEPLOYMENT_LEDGER ?? "",
    DEFAULT_TESTNET_CONFIG.deploymentLedger,
    1,
    9_999_999_999,
  );
  const repaySlippageBps = parseIntegerInRange(
    "NEXT_PUBLIC_REPAY_SLIPPAGE_BPS",
    env.NEXT_PUBLIC_REPAY_SLIPPAGE_BPS ?? "",
    DEFAULT_TESTNET_CONFIG.repaySlippageBps,
    0,
    MAX_REPAY_SLIPPAGE_BPS,
  );

  const rpc = assertHttpsUrl("NEXT_PUBLIC_RPC_URL", rpcUrl);
  if (rpc.pathname !== "/" || rpc.search || rpc.hash) {
    throw new ConfigError("NEXT_PUBLIC_RPC_URL", "NEXT_PUBLIC_RPC_URL harus berupa origin RPC tanpa path");
  }
  if (rpc.hostname !== "soroban-testnet.stellar.org") {
    throw new ConfigError("NEXT_PUBLIC_RPC_URL", "RPC harus mengarah ke Soroban testnet resmi untuk MVP Rowtop");
  }
  if (networkPassphrase !== TESTNET_NETWORK_PASSPHRASE) {
    if (networkPassphrase === MAINNET_NETWORK_PASSPHRASE) {
      throw new ConfigError(
        "NEXT_PUBLIC_NETWORK_PASSPHRASE",
        "Mainnet ditolak: MVP Rowtop hanya boleh memakai Stellar testnet",
      );
    }
    throw new ConfigError(
      "NEXT_PUBLIC_NETWORK_PASSPHRASE",
      "Network passphrase harus Test SDF Network ; September 2015",
    );
  }

  const origin = assertHttpsUrl("NEXT_PUBLIC_APP_ORIGIN", appOriginRaw, true);
  if (origin.pathname !== "/" || origin.search || origin.hash) {
    throw new ConfigError("NEXT_PUBLIC_APP_ORIGIN", "NEXT_PUBLIC_APP_ORIGIN harus berupa origin tanpa path");
  }
  if (
    !/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(
      rpId,
    )
  ) {
    throw new ConfigError("NEXT_PUBLIC_RP_ID", "WebAuthn RP ID tidak valid");
  }
  if (origin.hostname.toLowerCase() !== rpId) {
    throw new ConfigError(
      "NEXT_PUBLIC_RP_ID",
      "WebAuthn RP ID harus sama dengan hostname origin demo agar passkey tidak berpindah domain",
    );
  }

  return {
    rpcUrl: rpc.origin,
    networkPassphrase,
    rowtopContractId: assertContractId("NEXT_PUBLIC_ROWTOP_CONTRACT_ID", rowtopContractId),
    oracleContractId: assertContractId("NEXT_PUBLIC_ORACLE_CONTRACT_ID", oracleContractId),
    usdcContractId: assertContractId("NEXT_PUBLIC_USDC_CONTRACT_ID", usdcContractId),
    walletWasmHash: assertWasmHash("NEXT_PUBLIC_WALLET_WASM_HASH", walletWasmHashRaw),
    appOrigin: origin.origin,
    rpId,
    deploymentLedger,
    repaySlippageBps,
    timeoutInSeconds: 30,
  };
}

/**
 * Resolve and validate server-only relayer environment. Must never be imported
 * by a Client Component or exposed through NEXT_PUBLIC_ variables.
 */
export function getRelayerConfig(env: EnvLike = process.env as EnvLike): RelayerConfig {
  const baseUrlRaw = readNonEmpty(
    env,
    "RELAYER_BASE_URL",
    "https://channels.openzeppelin.com/testnet",
  );
  const apiKey = env.RELAYER_API_KEY?.trim();
  if (!apiKey) {
    throw new ConfigError("RELAYER_API_KEY", "RELAYER_API_KEY server belum dikonfigurasi");
  }
  if (apiKey.length < 20 || /\s/.test(apiKey)) {
    throw new ConfigError("RELAYER_API_KEY", "RELAYER_API_KEY server tidak valid");
  }

  const base = assertHttpsUrl("RELAYER_BASE_URL", baseUrlRaw);
  const expectedHost = "channels.openzeppelin.com";
  // Only the managed testnet Channels endpoint is in scope for this MVP.
  if (base.hostname !== expectedHost || base.pathname.replace(/\/+$/, "") !== "/testnet") {
    throw new ConfigError(
      "RELAYER_BASE_URL",
      "RELAYER_BASE_URL harus https://channels.openzeppelin.com/testnet",
    );
  }

  const timeoutRaw = env.RELAYER_TIMEOUT_MS?.trim();
  const timeoutMs = timeoutRaw ? Number(timeoutRaw) : DEFAULT_TESTNET_CONFIG.relayerTimeoutMs;
  if (!Number.isInteger(timeoutMs) || timeoutMs < 5_000 || timeoutMs > 120_000) {
    throw new ConfigError("RELAYER_TIMEOUT_MS", "RELAYER_TIMEOUT_MS harus bilangan bulat 5000–120000");
  }

  return {
    baseUrl: `${base.origin}${base.pathname.replace(/\/+$/, "")}`,
    apiKey,
    timeoutMs,
  };
}

/** Whether server relayer configuration is present and valid. Never returns the key. */
export function isRelayerConfigured(env: EnvLike = process.env as EnvLike): boolean {
  try {
    getRelayerConfig(env);
    return true;
  } catch {
    return false;
  }
}
